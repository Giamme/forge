"""Where a finished run's work goes (GET /api/runs/<key>/landing), the whole of what it changed (/diff) and what the run
list says once forge took it in (RunSummary `landed`), on a real repository."""
import os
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
            'run': self.key, 'gone': False, 'branch': 'main', 'has': False, 'dirty': {'paths': [], 'total': 0},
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
        self.assertNotIn('landed', self.catalog.runs()[0])
        self.git('merge', '-q', '--no-ff', '-m', 'By hand', self.accepted)
        self.assertTrue(self.get('landing')['has'])
        # The list says so too, once somebody looked. It takes it back when the branch has it no more.
        self.assertEqual(self.catalog.runs()[0]['landed'], {'branch': 'main', 'at': None})
        self.git('checkout', '-q', '-b', 'older', self.base)
        self.assertFalse(self.get('landing')['has'])
        self.assertEqual(self.catalog.runs()[0]['landed'], {'branch': 'main', 'at': None})
        self.git('checkout', '-q', 'main')
        self.git('reset', '-q', '--hard', self.base)
        self.assertFalse(self.get('landing')['has'])
        self.assertNotIn('landed', self.catalog.runs()[0])

    def test_it_is_there_after_a_merge_that_squashed(self):
        self.save('Mine', {'mine.txt': 'mine\n'})
        mine = self.git('rev-parse', 'HEAD')
        self.git('merge', '-q', '--squash', self.accepted)
        self.git('commit', '-qm', 'Two, in one commit')
        self.assertTrue(self.get('landing')['has'])
        # Its files are the branch's own from then on, until that commit is gone.
        self.save('Three', {'a.txt': 'one\nTHREE\n'})
        self.assertTrue(self.get('landing')['has'])
        self.git('reset', '-q', '--hard', mine)
        self.assertFalse(self.get('landing')['has'])
        # A part of it is not all of it.
        self.git('checkout', '-q', self.accepted, '--', 'a.txt')
        self.git('commit', '-qm', 'One of its files')
        self.assertFalse(self.get('landing')['has'])

    def test_what_forge_would_refuse_on(self):
        (self.repo / 'a.txt').write_text('mine\n')
        (self.repo / 'caf\u00e9.txt').write_text('mine\n')
        self.git('mv', 'old name.txt', 'new name.txt')
        (self.repo / '.forge').mkdir()
        (self.repo / '.forge/memory.md').write_text("forge's own\n")
        dirty = self.get('landing')['dirty']
        self.assertEqual((sorted(dirty['paths']), dirty['total']), (['a.txt', 'caf\u00e9.txt', 'new name.txt'], 3))
        for n in range(12):
            (self.repo / f'{n}.txt').write_text('mine\n')
        dirty = self.get('landing')['dirty']
        self.assertEqual((len(dirty['paths']), dirty['total']), (10, 15))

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
            self.assertEqual(landing.checkout(str(folder)), {'branch': 'main', 'dirty': {'paths': ['web/page.js', 'design/boards/settings/board.json'], 'total': 2}})
        self.assertFalse(asked.exists())
        with patch.object(landing, '_MAX_UNCOMMITTED', 1):
            self.assertEqual(landing.checkout(str(self.repo))['dirty'], {'paths': ['web/page.js'], 'total': 2})
        self.git('add', '-A')
        self.git('commit', '-qm', 'All of it')
        self.git('checkout', '-q', '--detach')
        self.assertEqual(landing.checkout(str(self.repo)), {'branch': None, 'dirty': {'paths': [], 'total': 0}})
        self.assertEqual(landing.checkout(str(self.repo.parent)), {'branch': None, 'dirty': None})

    def test_no_repository_and_no_work_yet(self):
        F.write(self.plan / 'accepted.integration', '')
        self.assertEqual({k: self.get('landing')[k] for k in ('has', 'change', 'branch')}, {'has': None, 'change': None, 'branch': 'main'})
        self.assertEqual((self.get('diff')['available'], self.get('diff')['reason']), (False, 'no task has merged yet'))
        F.write(self.plan / 'accepted.integration', self.accepted + '\n')
        F.write(self.plan / 'repo', str(self.repo) + '-gone\n')
        self.assertEqual(self.get('landing'), {'run': self.key, 'gone': True, 'branch': None, 'has': None, 'dirty': None, 'change': None, 'hooks': None})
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
        # Merged by hand it is there, which the list finds out by itself, though not at every moment.
        self.git('checkout', '-q', '-b', 'mine')
        self.git('branch', '-f', 'main', self.accepted)
        self.assertEqual(told()['state'], 'checks')
        with patch.object(landing, '_LOOK_S', 0):
            self.assertIsNone(told())
        self.assertEqual(self.catalog.runs()[0]['landed'], {'branch': 'main', 'at': None})
        self.git('checkout', '-q', 'main')
        self.git('reset', '-q', '--hard', self.base)
        self.assertFalse(self.get('landing')['has'])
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
