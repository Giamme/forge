"""Where a finished run's work goes (GET /api/runs/<key>/landing), the whole of what it changed (/diff) and what the run
list says once forge took it in (RunSummary `landed`), on a real repository."""
import json
import os
import shutil
import subprocess
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from forge_ui import landing, reader, server
import run_fixture as F

ENV = dict(os.environ, GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM='1', GIT_AUTHOR_NAME='Ada', GIT_AUTHOR_EMAIL='ada@example.com',
           GIT_COMMITTER_NAME='Ada', GIT_COMMITTER_EMAIL='ada@example.com')


class Landing(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name)
        self.restart()
        self.repo = base / 'shop'
        self.repo.mkdir()
        self.git('init', '-q', '-b', 'main')
        self.git('config', 'core.autocrlf', 'false')
        self.save('One', {'a.txt': 'one\ntwo\n', 'old name.txt': 'the same\nlines\nstay\n'})
        self.base = self.git('rev-parse', 'HEAD')
        self.git('checkout', '-q', '-b', 'forge/r1-integration')
        self.save('Two', {'a.txt': 'one\nTWO\n', 'caf\u00e9.txt': 'new\n'})
        self.accepted = self.git('rev-parse', 'HEAD')
        self.git('checkout', '-q', 'main')
        self.plan = base / 'plan'
        for name, value in {'run_id': 'r1', 'repo': str(self.repo), 'goal.txt': 'Two', 'tasks/t1/status': 'MERGED',
                            'integration.base': self.base, 'accepted.integration': self.accepted}.items():
            F.write(self.plan / name, value + '\n')
        F.write(self.plan / 'tasks.tsv', 't1\t-\tlow\ta.txt\tluna\topus\tTwo\n')
        self.catalog = reader.Catalog(plans=[self.plan], registry=False)
        self.key = reader.run_key(self.plan)

    def restart(self):
        """forge-ui starts again: nothing that it saw before is known."""
        landing._SEEN.items.clear()
        landing._LOOKED.clear()
        landing._HEADS.clear()

    def landed(self):
        """What the list says of the run, and its page too."""
        listed = self.catalog.runs()[0].get('landed')
        self.assertEqual(self.catalog.get(self.key).get('landed'), listed)
        return listed

    def git(self, *args):
        return subprocess.run(['git', '-C', str(self.repo), *args], check=True, capture_output=True, text=True, env=ENV).stdout.strip()

    def save(self, message, files):
        for name, text in files.items():
            (self.repo / name).parent.mkdir(exist_ok=True)
            (self.repo / name).write_bytes(text.encode('utf-8'))
        self.git('add', '-A')
        self.git('commit', '-qm', message)

    def get(self, path):
        return server.api_get(self.catalog, f'/api/runs/{self.key}/{path}')

    def test_the_branch_it_goes_into_and_how_much_it_brings(self):
        self.assertEqual(self.get('landing'), {
            'run': self.key, 'gone': False, 'branch': 'main', 'has': False, 'remote': None, 'dirty': {'paths': [], 'total': 0},
            'change': {'files': 2, 'added': 2, 'removed': 1}, 'hooks': []})
        self.git('checkout', '-q', '-b', 'mine')
        self.assertEqual(self.get('landing')['branch'], 'mine')
        self.git('checkout', '-q', '--detach')
        self.assertIsNone(self.get('landing')['branch'])

    def test_the_commit_hooks_that_do_not_run_on_a_run(self):
        def hook(name, folder):
            path = self.repo / folder / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b'#!/bin/sh\nexit 1\n')
            path.chmod(0o755)
        hook('pre-commit', '.git/hooks')
        hook('pre-push', '.git/hooks')
        self.assertEqual(self.get('landing')['hooks'], ['pre-commit'])
        # husky has a stand-in for each, and the repository's own beside them.
        self.git('config', 'core.hooksPath', '.husky/_')
        self.assertEqual(self.get('landing')['hooks'], [])
        for name in ('pre-commit', 'commit-msg'):
            hook(name, '.husky/_')
        hook('commit-msg', '.husky')
        self.assertEqual(self.get('landing')['hooks'], ['commit-msg'])
        with patch.dict(os.environ, FORGE_COMMIT_HOOKS='on'):
            self.assertEqual(self.get('landing')['hooks'], [])

    def test_a_renamed_file_counts_once_as_in_the_diff(self):
        self.git('checkout', '-q', 'forge/r1-integration')
        self.git('mv', 'old name.txt', 'new name.txt')
        self.save('Three', {})
        F.write(self.plan / 'accepted.integration', self.git('rev-parse', 'HEAD') + '\n')
        self.assertEqual(self.get('landing')['change'], {'files': 3, 'added': 2, 'removed': 1})
        self.assertEqual([f['status'] for f in self.get('diff')['files']], ['modified', 'added', 'renamed'])

    @patch.object(reader, '_SETTLE_S', -1)     # the list keeps what it read, however young the files are
    def test_it_is_there_however_it_got_there(self):
        main = {'branch': 'main', 'at': None}
        self.assertIsNone(self.landed())
        # Nobody has to open the run's page first: not after the merge, and not once forge-ui started again.
        self.git('merge', '-q', '--no-ff', '-m', 'By hand', self.accepted)
        self.assertEqual(self.landed(), main)
        self.restart()
        self.assertEqual(self.landed(), main)
        self.assertTrue(self.get('landing')['has'])
        # It stays in main while another branch is checked out, and is there no more once main has it no more.
        self.git('checkout', '-q', '-b', 'older', self.base)
        self.assertFalse(self.get('landing')['has'])
        self.assertEqual(self.landed(), main)
        self.git('checkout', '-q', 'main')
        self.git('reset', '-q', '--hard', self.base)
        self.assertIsNone(self.landed())
        self.assertFalse(self.get('landing')['has'])

    def server(self):
        """A server that has main, as its branch here follows it: a function that merges the run there and nowhere else."""
        bare = self.repo.with_name('server.git')
        self.git('init', '-q', '--bare', str(bare))
        self.git('remote', 'add', 'origin', str(bare))
        self.git('push', '-q', '--set-upstream', 'origin', 'main', 'forge/r1-integration')

        def merge(*how):
            # In a clone of its own: with git 2.56 a push from here to the server's address moves origin/main here too.
            there = self.repo.with_name('there')
            self.git('clone', '-q', '--branch', 'main', str(bare), str(there))
            self.git('-C', str(there), 'merge', '-q', *(how or ('--no-ff', '-m', 'Merge pull request #1')), self.accepted)
            if how:
                self.git('-C', str(there), 'commit', '-qm', 'Two (#1)')
            self.git('-C', str(there), 'push', '-q', 'origin', 'main')
            return self.git('-C', str(there), 'rev-parse', 'HEAD')
        return merge

    @patch.object(reader, '_SETTLE_S', -1)
    def test_a_pull_request_that_was_merged_on_the_server(self):
        merge = self.server()
        self.assertIsNone(self.landed())    # its own branch is on the server too, for the pull request
        merged = merge()
        # Nobody but git knows, and git was not asked to look yet: the app never goes to the server by itself.
        self.assertIsNone(self.landed())
        self.assertIsNone(self.get('landing')['remote'])
        here = landing.checkout(str(self.repo), files=False, needs=merged)
        self.assertEqual(here, {'branch': 'main', 'dirty': None, 'remote': {'branch': 'origin/main', 'behind': 0, 'ahead': 0}, 'lacks': True})
        self.git('fetch', '-q')
        there = {'branch': 'origin/main', 'behind': 2, 'ahead': 0}
        self.assertEqual(self.landed(), {'branch': 'origin/main', 'at': None, 'remote': True})
        self.assertEqual({k: self.get('landing')[k] for k in ('branch', 'has', 'remote')}, {'branch': 'main', 'has': False, 'remote': there})
        self.assertEqual(landing.checkout(str(self.repo), needs=merged)['remote'], there)
        self.save('Mine', {'mine.txt': 'mine\n'})
        self.assertEqual(self.get('landing')['remote'], {**there, 'ahead': 1})
        # Once main here has it, that is where it is, also after forge-ui started again.
        self.git('merge', '-q', '-m', 'Up to date', 'origin/main')
        for _ in range(2):
            self.assertEqual(self.landed(), {'branch': 'main', 'at': None})
            self.restart()
        self.assertEqual({k: self.get('landing')[k] for k in ('has', 'remote')}, {'has': True, 'remote': None})
        self.assertFalse(landing.checkout(str(self.repo), needs=merged)['lacks'])

    @patch.object(reader, '_SETTLE_S', -1)
    def test_a_pull_request_that_was_squashed_on_the_server(self):
        merge = self.server()
        merge('--squash')
        self.git('fetch', '-q')
        self.assertIsNone(self.landed())    # the list does not look into the files
        there = {'branch': 'origin/main', 'behind': 1, 'ahead': 0}
        self.assertEqual({k: self.get('landing')[k] for k in ('branch', 'has', 'remote')}, {'branch': 'main', 'has': False, 'remote': there})
        self.assertEqual(self.landed(), {'branch': 'origin/main', 'at': None, 'remote': True})
        self.git('merge', '-q', '--ff-only', 'origin/main')
        self.save('Mine', {'a.txt': 'mine\n'})
        self.assertEqual({k: self.get('landing')[k] for k in ('has', 'remote')}, {'has': True, 'remote': None})
        self.assertEqual(self.landed(), {'branch': 'main', 'at': None})

    @patch.object(reader, '_SETTLE_S', -1)
    def test_a_server_that_takes_it_back(self):
        merge = self.server()
        merge()
        self.git('fetch', '-q')
        self.assertEqual(self.landed()['branch'], 'origin/main')
        self.git('push', '-q', '--force', 'origin', 'main')
        self.assertIsNone(self.landed())
        self.assertIsNone(self.get('landing')['remote'])
        # A branch that follows none is behind none.
        self.git('branch', '--unset-upstream', 'main')
        self.assertIsNone(landing.checkout(str(self.repo))['remote'])

    def test_it_is_looked_for_where_the_run_began(self):
        F.write(self.plan / 'repo.identity', json.dumps({'root': str(self.repo), 'worktree': None, 'branch': 'main'}))
        self.git('branch', 'older')
        self.git('merge', '-q', '--ff-only', self.accepted)
        self.git('checkout', '-q', 'older')
        self.git('pack-refs', '--all')
        self.assertEqual(self.landed(), {'branch': 'main', 'at': None})
        # A branch that is deleted has nothing any more: the one that is checked out may have it.
        self.git('merge', '-q', '--ff-only', self.accepted)
        self.git('branch', '-D', '-q', 'main')
        self.assertEqual(self.landed(), {'branch': 'older', 'at': None})

    def test_a_worktree_and_what_it_leaves_behind(self):
        tree = self.repo.parent / 'tree'
        self.git('worktree', 'add', '-q', '-b', 'mine', str(tree))
        F.write(self.plan / 'repo', str(tree) + '\n')
        F.write(self.plan / 'repo.identity', json.dumps({'root': str(self.repo), 'worktree': str(tree), 'branch': 'mine'}))
        self.assertIsNone(self.landed())
        self.git('-C', str(tree), 'merge', '-q', '--ff-only', self.accepted)
        self.assertEqual(self.landed(), {'branch': 'mine', 'at': None})
        self.git('merge', '-q', 'mine')
        self.git('worktree', 'remove', str(tree))
        self.git('branch', '-d', '-q', 'mine')
        self.restart()
        self.assertEqual(self.landed(), {'branch': 'main', 'at': None})

    def test_what_does_not_count_as_taken_in(self):
        # A person tries the run's own branch.
        self.git('checkout', '-q', 'forge/r1-integration')
        self.assertIsNone(self.landed())
        self.assertTrue(self.get('landing')['has'])
        self.assertIsNone(self.landed())
        self.git('checkout', '-q', 'main')
        self.git('merge', '-q', '--ff-only', self.accepted)
        # A task is still to come, and a run that changed nothing.
        for name, value in (('tasks/t1/status', 'PENDING'), ('accepted.integration', self.base)):
            before = (self.plan / name).read_text()
            F.write(self.plan / name, value + '\n')
            self.assertIsNone(self.landed())
            F.write(self.plan / name, before)
        self.assertEqual(self.landed(), {'branch': 'main', 'at': None})

    def test_git_is_asked_once_for_all_the_runs_until_a_branch_moves(self):
        plans = [self.plan]
        for n in range(3):
            self.git('checkout', '-q', '-B', f'forge/r{n + 2}-integration', 'main')
            self.save(f'Run {n}', {f'{n}.txt': 'new\n'})
            plans.append(self.plan.with_name(f'plan{n}'))
            shutil.copytree(self.plan, plans[-1])
            F.write(plans[-1] / 'accepted.integration', self.git('rev-parse', 'HEAD') + '\n')
        self.git('checkout', '-q', 'main')
        catalog, asked, git = reader.Catalog(plans=plans, registry=False), [], landing._git

        def told(*args, **options):
            asked.append(args[1])
            return git(*args, **options)

        def landed():
            asked.clear()
            return [run['path'] for run in catalog.runs() if run.get('landed')]
        with patch.object(landing, '_git', told):
            self.assertEqual((landed(), asked), ([], ['name-rev', 'for-each-ref']))
            self.assertEqual((landed(), asked), ([], []))
            self.git('merge', '-q', '--no-ff', '-m', 'By hand', 'forge/r3-integration')
            self.assertEqual((landed(), asked), ([os.path.realpath(plans[2])], ['name-rev']))
            self.assertEqual((landed(), asked), ([os.path.realpath(plans[2])], []))
            # Git that does not answer is not asked over and over, and takes nothing back.
            self.save('Mine', {'mine.txt': 'mine\n'})
            with patch.object(landing.subprocess, 'run', side_effect=subprocess.TimeoutExpired('git', 5)):
                self.assertEqual((landed(), asked), ([os.path.realpath(plans[2])], ['name-rev']))
                self.assertEqual((landed(), asked), ([os.path.realpath(plans[2])], []))

    def test_a_repository_that_keeps_its_branches_in_tables(self):
        """git's reftable: HEAD is a file that says nothing, and one table lists the tables there are."""
        self.git('merge', '-q', '--ff-only', self.accepted)
        with patch.object(landing, '_line', lambda *parts: 'ref: refs/heads/.invalid' if parts[-1] == 'HEAD' else ''):
            tables = self.repo / '.git/reftable/tables.list'
            F.write(tables, 'one\n')
            self.assertEqual(self.landed(), {'branch': 'main', 'at': None})
            with patch.object(landing, '_git', side_effect=AssertionError('asked again')):
                self.assertEqual(self.landed(), {'branch': 'main', 'at': None})
            self.git('checkout', '-q', '--detach', self.base)
            self.git('branch', '-f', 'main', self.base)
            F.write(tables, 'one\ntwo\n')
            self.assertIsNone(self.landed())

    @patch.object(reader, '_SETTLE_S', -1)
    def test_it_is_there_after_a_merge_that_squashed(self):
        self.save('Mine', {'mine.txt': 'mine\n'})
        mine = self.git('rev-parse', 'HEAD')
        self.git('merge', '-q', '--squash', self.accepted)
        self.git('commit', '-qm', 'Two, in one commit')
        self.assertTrue(self.get('landing')['has'])
        # The list says so from then on. Its files are the branch's own, until that commit is gone.
        self.assertEqual(self.landed(), {'branch': 'main', 'at': None})
        self.save('Three', {'a.txt': 'one\nTHREE\n'})
        self.assertEqual(self.landed(), {'branch': 'main', 'at': None})
        self.assertTrue(self.get('landing')['has'])
        self.git('reset', '-q', '--hard', mine)
        self.assertIsNone(self.landed())
        self.assertFalse(self.get('landing')['has'])
        # A part of it is not all of it.
        self.git('checkout', '-q', self.accepted, '--', 'a.txt')
        self.git('commit', '-qm', 'One of its files')
        self.assertFalse(self.get('landing')['has'])

    def test_what_forge_would_refuse_on(self):
        self.save('More', {f'{n}.txt': 'one\n' for n in range(12)})
        (self.repo / 'a.txt').write_text('mine\n')
        self.git('mv', 'old name.txt', 'new name.txt')
        (self.repo / '.forge').mkdir()
        (self.repo / '.forge/memory.md').write_text("forge's own\n")
        dirty = self.get('landing')['dirty']
        self.assertEqual((sorted(dirty['paths']), dirty['total']), (['a.txt', 'new name.txt'], 2))
        for n in range(12):
            (self.repo / f'{n}.txt').write_text('mine\n')
        dirty = self.get('landing')['dirty']
        self.assertEqual((len(dirty['paths']), dirty['total']), (10, 14))

    def test_a_new_file_of_the_users_own_counts_only_where_the_run_brings_one_of_that_name(self):
        (self.repo / 'notes.txt').write_text('mine\n')
        self.assertEqual(self.get('landing')['dirty'], {'paths': [], 'total': 0})
        (self.repo / 'caf\u00e9.txt').write_text('mine\n')
        self.assertEqual(self.get('landing')['dirty'], {'paths': ['caf\u00e9.txt'], 'total': 1, 'new': True})
        (self.repo / 'a.txt').write_text('mine\n')    # what git tracks comes first, as a stash would take that
        self.assertEqual(self.get('landing')['dirty'], {'paths': ['a.txt'], 'total': 1})

    def test_what_a_run_that_starts_in_a_folder_begins_with(self):
        self.save('More', {'web/page.js': 'one\n'})
        board = self.repo / 'design/boards/settings'
        board.mkdir(parents=True)
        (board / 'board.json').write_text('{}\n')
        (self.repo / 'web/page.js').write_text('two\n')
        (self.repo / '.forge').mkdir()
        (self.repo / '.forge/memory.md').write_text("forge's own\n")
        asked = self.repo / 'asked'
        hook = self.repo.parent / 'hook'
        hook.write_text(f'#!/bin/sh\ntouch "{asked}"\n')
        hook.chmod(0o755)
        self.git('config', 'core.fsmonitor', str(hook))
        # From a folder of the repository all of it is told, named from its top.
        for folder in (self.repo, self.repo / 'web'):
            self.assertEqual(landing.checkout(str(folder)), {
                'branch': 'main', 'dirty': {'paths': ['web/page.js', 'design/boards/settings/board.json'], 'total': 2}, 'remote': None, 'lacks': None})
        self.assertFalse(asked.exists())
        with patch.object(landing, '_MAX_UNCOMMITTED', 1):
            self.assertEqual(landing.checkout(str(self.repo))['dirty'], {'paths': ['web/page.js'], 'total': 2})
        self.git('add', '-A')
        self.git('commit', '-qm', 'All of it')
        self.git('checkout', '-q', '--detach')
        self.assertEqual(landing.checkout(str(self.repo)), {'branch': None, 'dirty': {'paths': [], 'total': 0}, 'remote': None, 'lacks': None})
        self.assertEqual(landing.checkout(str(self.repo.parent)), {'branch': None, 'dirty': None, 'remote': None, 'lacks': None})

    def test_no_repository_and_no_work_yet(self):
        F.write(self.plan / 'accepted.integration', '')
        self.assertEqual({k: self.get('landing')[k] for k in ('has', 'change', 'branch')}, {'has': None, 'change': None, 'branch': 'main'})
        self.assertEqual((self.get('diff')['available'], self.get('diff')['reason']), (False, 'no task has merged yet'))
        F.write(self.plan / 'accepted.integration', self.accepted + '\n')
        F.write(self.plan / 'repo', str(self.repo) + '-gone\n')
        self.assertEqual(self.get('landing'), {
            'run': self.key, 'gone': True, 'branch': None, 'has': None, 'remote': None, 'dirty': None, 'change': None, 'hooks': None})
        F.write(self.plan / 'accepted.integration', 'f' * 40 + '\n')
        self.assertEqual(self.get('diff')['reason'], 'the repository is not there')

    def test_what_is_no_commit_never_reaches_git(self):
        F.write(self.plan / 'accepted.integration', '--output=/tmp/x\n')
        self.assertEqual((self.get('landing')['has'], self.get('landing')['change'], self.get('diff')['available']), (None, None, False))

    def test_the_whole_diff_with_the_final_reviews_findings(self):
        data = self.get('diff')
        self.assertEqual([(f['old'], f['new'], f['additions'], f['deletions']) for f in data['files']],
                         [('a.txt', 'a.txt', 1, 1), (None, 'caf\u00e9.txt', 1, 0)])
        self.assertEqual((data['source'], data['sources'], data['available'], data['findings']),
                         ({'kind': 'run', 'id': self.key, 'which': None, 'execution': None, 'attempt': None, 'file': None}, [], True, []))
        review = 'final-review-1760620000-7'
        F.write(self.plan / review / 'qa.last', 'VERDICT: FAIL\n- [P1] [CONFIRMED] a.txt:2 shouts\n')
        F.write(self.plan / review / 'verdict', 'FAIL\n')
        F.write(self.plan / review / 'review.meta', f'source=review\nintegration={self.accepted}\n')
        F.link_folder(review, self.plan / 'final-review')
        [found] = self.get('diff')['findings']
        self.assertEqual((found['severity'], found['pin']['path'], found['pin']['line']), ('P1', 'a.txt', 2))
        # What is merged since is not what that review read. A file that went shows the lines it had.
        self.git('checkout', '-q', 'forge/r1-integration')
        self.git('rm', '-q', 'old name.txt')
        self.save('Three', {'c.txt': 'three\n'})
        F.write(self.plan / 'accepted.integration', self.git('rev-parse', 'HEAD') + '\n')
        data = self.get('diff')
        self.assertEqual([(f['status'], f['additions'], f['deletions'], len(f['hunks'])) for f in data['files']],
                         [('modified', 1, 1, 1), ('added', 1, 0, 1), ('added', 1, 0, 1), ('deleted', 0, 3, 1)])
        self.assertEqual(data['findings'], [])

    def test_a_persons_own_git_settings_change_nothing_of_the_diff(self):
        mine = self.repo.parent / 'gitconfig'
        for key, value in (('color.ui', 'always'), ('diff.noprefix', 'true'), ('diff.srcPrefix', 'old/'), ('diff.dstPrefix', 'new/')):
            self.git('config', '--file', str(mine), key, value)
        with patch.dict(os.environ, GIT_CONFIG_GLOBAL=str(mine)):
            data = self.get('diff')
        self.assertEqual([(f['old'], f['new'], f['additions'], f['deletions']) for f in data['files']],
                         [('a.txt', 'a.txt', 1, 1), (None, 'caf\u00e9.txt', 1, 0)])

    def test_the_list_says_where_it_landed_until_the_run_does_more(self):
        self.assertNotIn('landed', self.catalog.runs()[0])
        F.write(self.plan / 'integrated', f'state=merged\nbranch=main\nparent={self.base}\ntarget={self.accepted}\ncommit={self.accepted}\nat=1760621000\n')
        self.assertEqual(self.catalog.runs()[0]['landed'], {'branch': 'main', 'at': 1760621000.0})
        self.assertEqual(self.catalog.get(self.key)['landed'], {'branch': 'main', 'at': 1760621000.0})
        F.write(self.plan / 'accepted.integration', 'c' * 40 + '\n')
        self.assertNotIn('landed', self.catalog.runs()[0])

    @patch.object(reader, '_SETTLE_S', -1)     # the list keeps what it read, however young the files are
    def test_the_list_says_that_the_last_try_to_take_it_in_came_to_nothing(self):
        def tried(epoch, state, target=self.accepted):
            F.write(self.plan / f'integrate-{epoch}-7' / 'integrate.result',
                    f'state={state}\nbranch=main\nparent={self.base}\ntarget={target}\nat={epoch + 60}\n')

        def told():
            listed, one = self.catalog.runs()[0], self.catalog.get(self.key)
            self.assertEqual(listed.get('not_taken'), one.get('not_taken'))
            return listed.get('not_taken')

        self.assertIsNone(told())
        (self.plan / 'integrate-1760621000-7').mkdir()
        self.assertIsNone(told())                       # it has only begun
        tried(1760621000, 'trying')
        self.assertIsNone(told())
        for state in ('conflict', 'refused', 'checks', 'review', 'moved'):
            tried(1760621000, state)
            self.assertEqual(told(), {'branch': 'main', 'state': state, 'at': 1760621060.0})
        # Another try stands for how it is now, and so does work that the run took since.
        tried(1760622000, 'trying')
        self.assertIsNone(told())
        tried(1760622000, 'checks')
        self.assertEqual(told()['at'], 1760622060.0)
        F.write(self.plan / 'accepted.integration', 'c' * 40 + '\n')
        self.assertIsNone(told())
        F.write(self.plan / 'accepted.integration', self.accepted + '\n')
        self.assertEqual(told()['state'], 'checks')
        # Merged by hand it is there, which the list finds out by itself, whatever is checked out.
        self.git('checkout', '-q', '-b', 'mine')
        self.git('branch', '-f', 'main', self.accepted)
        self.assertIsNone(told())
        self.assertEqual(self.catalog.runs()[0]['landed'], {'branch': 'main', 'at': None})
        self.git('checkout', '-q', 'main')
        self.git('reset', '-q', '--hard', self.base)
        self.assertEqual(told()['state'], 'checks')
        # A merge that squashes is found too. Its files are the branch's own from then on, until that commit is gone.
        self.git('merge', '-q', '--squash', self.accepted)
        self.git('commit', '-qm', 'Two, in one commit')
        for n in range(2):
            self.assertIsNone(told())
            self.assertEqual(self.catalog.runs()[0]['landed'], {'branch': 'main', 'at': None})
            self.save('More', {'a.txt': f'one\nTHREE {n}\n'})
        self.git('reset', '-q', '--hard', self.base)
        self.assertEqual(told()['state'], 'checks')

    def test_the_runs_before_the_last_of_a_chain_land_with_it(self):
        def stage(name, before, base, accepted):
            plan = self.plan.with_name(name)
            F.write(plan / 'tasks.tsv', (self.plan / 'tasks.tsv').read_text())
            for file, text in (('repo', self.repo), ('after', before), ('integration.base', base), ('accepted.integration', accepted)):
                F.write(plan / file, f'{text}\n')
            return plan

        two, three = 'a' * 40, 'b' * 40
        second = stage('second', self.plan, self.accepted, two)
        third = stage('third', second, two, three)
        failed = stage('failed', self.plan, self.accepted, self.accepted)
        F.write(failed / 'plan.done', '4\n')
        plans = self.plan, second, third
        catalog = reader.Catalog(plans=(*plans, failed), registry=False)
        # A plan that failed goes on from nothing.
        keys = [reader.run_key(plan) for plan in plans]
        listed = {run['key']: run for run in catalog.runs()}
        for key, followers in zip(keys, ([keys[1]], [keys[2]], [])):
            for run in (listed[key], catalog.get(key)):
                self.assertEqual([follower['key'] for follower in run['followed_by']], followers)

        def landed():
            listed = {run['key']: run.get('landed') for run in catalog.runs()}
            self.assertEqual([catalog.get(key).get('landed') for key in keys], [listed[key] for key in keys])
            return [listed[key] for key in keys]

        self.assertEqual(landed(), [None] * 3)
        F.write(self.plan / 'integrate-1760620000-7' / 'integrate.result', f'state=checks\nbranch=main\ntarget={self.accepted}\nat=1760620060\n')
        failed_alone = {'branch': 'main', 'state': 'checks', 'at': 1760620060.0}
        self.assertEqual({run['key']: run['not_taken'] for run in catalog.runs() if 'not_taken' in run}, {keys[0]: failed_alone})
        self.assertEqual(catalog.get(keys[0])['not_taken'], failed_alone)
        F.write(third / 'integrated', f'state=merged\nbranch=main\ntarget={three}\ncommit={three}\nat=1760621000\n')
        taken = {'branch': 'main', 'at': 1760621000.0}
        self.assertEqual(landed(), [taken] * 3)
        # A try of the first one alone is over with that.
        self.assertNotIn('not_taken', catalog.get(keys[0]))
        self.assertEqual([run['key'] for run in catalog.runs() if 'not_taken' in run], [])
        # What the first did after the second began is not in it.
        F.write(self.plan / 'accepted.integration', 'c' * 40 + '\n')
        self.assertEqual(landed(), [None, taken, taken])
        # The second started from a merge of the first with the person's own branch.
        F.write(second / 'integration.base', 'd' * 40 + '\n')
        F.write(second / 'after.accepted', 'c' * 40 + '\n')
        self.assertEqual(landed(), [taken] * 3)


if __name__ == '__main__':
    unittest.main()
