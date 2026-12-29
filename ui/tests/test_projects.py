"""The Projects screen (#126): grouping by repository, every finding of every review with its status and repeats,
the dataset for runs that are gone, the memories merged from each checkout, and the /api/projects routes."""
from contextlib import redirect_stderr
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from forge_ui import control, projects as P, reader
from forge_ui.server import _Server
import run_fixture as F

GIT_ENV = dict(os.environ, GIT_AUTHOR_NAME='t', GIT_AUTHOR_EMAIL='t@t', GIT_COMMITTER_NAME='t',
               GIT_COMMITTER_EMAIL='t@t', GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_SYSTEM=os.devnull)
REPEAT = '- [P2][CONFIRMED] ui/again.py:3 — the same bug, reported in both rounds.\n\nFORGE_VERDICT: FAIL\n'
TAG = '- [P1][CONFIRMED] ui/x.py:1 — <img src=x onerror=alert(1)> is shown as text.\n\nFORGE_VERDICT: FAIL\n'
LOOSE = '- **P2** [CONFIRMED] ui/loose.py:4: written in another form.\n\nFORGE_VERDICT: FAIL\n'


def git(cwd, *args):
    return subprocess.run(['git', '-C', str(cwd), *args], check=True, capture_output=True, text=True, env=GIT_ENV).stdout.strip()


def plan_dir(base, name, repo, run_id=None, base_commit=None):
    p = Path(base) / name
    (p / 'tasks').mkdir(parents=True)
    (p / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\n')
    (p / 'run_id').write_text((run_id or name) + '\n')
    (p / 'repo').write_text(str(repo) + '\n')
    if base_commit:
        (p / 'integration.base').write_text(base_commit + '\n')
    return p


class IdTests(unittest.TestCase):
    def test_the_id_is_the_run_clouds(self):
        # cloudmodel.js hashId, computed in node for the same strings (projectsview.test.js checks the JS side)
        for root, expected in (('/Users/ayoub/dev/wizaird/forge', 'f94eba50'), ('/tmp/rèpo ✓', 'eaa95eb2'),
                               ('/example/fixture-repo', 'e4d6488d')):
            self.assertEqual(P.project_id(root), expected, root)


class GroupingTests(unittest.TestCase):
    def test_runs_from_the_root_a_linked_worktree_and_a_removed_one_are_one_project(self):
        tmp = Path(os.path.realpath(tempfile.mkdtemp()))
        self.addCleanup(shutil.rmtree, tmp, True)
        root = tmp / 'app'
        root.mkdir()
        git(root, 'init', '-q', '-b', 'main')
        (root / 'f').write_text('1\n'); git(root, 'add', 'f'); git(root, 'commit', '-qm', 'base')
        head = git(root, 'rev-parse', 'HEAD')
        git(root, 'worktree', 'add', '-q', '-b', 'side', str(tmp / 'side'))
        runs = tmp / 'runs'
        plans = [plan_dir(runs, 'from-root', root), plan_dir(runs, 'from-linked', tmp / 'side'),
                 plan_dir(runs, 'from-gone', tmp / 'gone-worktree', base_commit=head)]
        catalog = reader.Catalog(plans=plans, registry=False)
        found = P.Screen().listing(catalog)['projects']
        self.assertEqual([(p['root'], p['runs']) for p in found], [(str(root), 3)])
        self.assertEqual(found[0]['id'], P.project_id(str(root)))
        detail = P.Screen().detail(catalog, found[0]['id'])
        self.assertEqual([c['path'] for c in detail['checkouts']], [str(root), str(tmp / 'gone-worktree'), str(tmp / 'side')])
        self.assertEqual([c['exists'] for c in detail['checkouts']], [True, False, True])

    @unittest.skipIf(os.name == 'nt', 'Windows takes the space off such a name')
    def test_a_folder_whose_name_ends_with_a_space_is_there(self):
        tmp = Path(os.path.realpath(tempfile.mkdtemp()))
        self.addCleanup(shutil.rmtree, tmp, True)
        root = tmp / 'My app '
        root.mkdir()
        git(root, 'init', '-q', '-b', 'main')
        plan = plan_dir(tmp / 'runs', 'one', root)
        catalog = reader.Catalog(plans=[plan], registry=False)
        found = P.Screen().listing(catalog)['projects']
        self.assertEqual([(p['root'], p['name'], p['exists']) for p in found], [(str(root), 'My app ', True)])
        self.assertEqual(reader.summarize(plan)['repo'], str(root))
        self.assertEqual(control._repo_of(str(plan)), str(root))

    def test_a_checkout_says_the_branch_it_is_on_now_and_one_that_is_gone_that_of_its_runs(self):
        tmp = Path(os.path.realpath(tempfile.mkdtemp()))
        self.addCleanup(shutil.rmtree, tmp, True)
        root = tmp / 'app'
        root.mkdir()
        git(root, 'init', '-q', '-b', 'main')
        (root / 'f').write_text('1\n'); git(root, 'add', 'f'); git(root, 'commit', '-qm', 'base')
        git(root, 'worktree', 'add', '-q', '-b', 'side', str(tmp / 'side'))
        plans = []
        for name, worktree in (('one', root), ('two', tmp / 'side'), ('three', tmp / 'gone')):
            plans.append(plan_dir(tmp / 'runs', name, worktree))
            F.write(plans[-1] / 'repo.identity', dict(root=str(root), worktree=str(worktree), branch='then'))
        catalog = reader.Catalog(plans=plans, registry=False)
        screen = P.Screen()
        pid = P.project_id(str(root))

        def branches():
            return {os.path.basename(c['path']): c['branch'] for c in screen.detail(catalog, pid)['checkouts']}

        self.assertEqual(branches(), {'app': 'main', 'side': 'side', 'gone': 'then'})
        git(root, 'checkout', '-q', '-b', 'fix/refunds')
        self.assertEqual(branches()['app'], 'fix/refunds')
        self.assertEqual([s['branch'] for s in screen.memories(catalog, pid, lambda path: {'memory': []}, dict)['sources']],
                         ['fix/refunds', 'side'])
        git(root, 'checkout', '-q', '--detach')
        self.assertIsNone(branches()['app'])
        # HEAD does not name the branch, and no table does: the run's word stays.
        (root / '.git' / 'HEAD').write_text('ref: refs/heads/.invalid\n')
        shutil.rmtree(root / '.git' / 'reftable', ignore_errors=True)
        self.assertEqual(branches()['app'], 'then')
        self.assertEqual([r['repo_branch'] for r in screen.detail(catalog, pid)['runs']], ['then'] * 3)


class OpenedFolderTests(unittest.TestCase):
    """A folder is a project before any run was in it, once the person opened it as one (FOLDERS_ENV)."""

    def setUp(self):
        self.tmp = Path(os.path.realpath(tempfile.mkdtemp()))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.file = self.tmp / 'projects.json'
        env = patch.dict(os.environ, {P.FOLDERS_ENV: str(self.file)})
        env.start()
        self.addCleanup(env.stop)

    def repository(self, name):
        root = self.tmp / name
        root.mkdir(parents=True)
        git(root, 'init', '-q', '-b', 'main')
        (root / 'f').write_text('1\n'); git(root, 'add', 'f'); git(root, 'commit', '-qm', 'base')
        return root

    def opened(self, *rows):
        self.file.write_text(json.dumps(dict(folders=[dict(root=root.as_posix(), opened=when) for root, when in rows])))

    def test_it_is_listed_and_has_its_folder_and_its_branch(self):
        root = self.repository('app')
        self.opened((root, 1700000000))
        catalog = reader.Catalog(plans=[], registry=False)
        screen = P.Screen()
        found = screen.listing(catalog)['projects']
        self.assertEqual([(p['root'], p['name'], p['exists'], p['git'], p['runs'], p['last'], p['checkouts'], p['opened'], p['open_findings']) for p in found],
                         [(root.as_posix(), 'app', True, True, 0, None, 1, 1700000000, 0)])
        detail = screen.detail(catalog, found[0]['id'])
        self.assertEqual((detail['runs'], detail['live']), ([], 0))
        self.assertEqual(detail['checkouts'], [dict(path=root.as_posix(), exists=True, branch='main', runs=0, root=True)])
        (root / '.git').rename(root / 'not-git')
        self.assertEqual([(p['exists'], p['git']) for p in P.Screen().listing(catalog)['projects']], [(True, False)])
        root.rename(self.tmp / 'elsewhere')
        self.assertEqual([(p['root'], p['exists'], p['git']) for p in P.Screen().listing(catalog)['projects']], [(root.as_posix(), False, None)])

    def test_with_its_first_run_it_is_the_same_project(self):
        root, other = self.repository('app'), self.repository('other')
        plan = plan_dir(self.tmp / 'runs', 'one', root)
        catalog = reader.Catalog(plans=[plan], registry=False)
        self.opened((root, 1700000000), (other, 9999999999))
        found = P.Screen().listing(catalog)['projects']
        # The one opened last comes before one whose newest run is older than that.
        self.assertEqual([(p['name'], p['runs'], p['opened']) for p in found], [('other', 0, 9999999999), ('app', 1, 1700000000)])
        self.assertEqual([c['runs'] for c in P.Screen().detail(catalog, P.project_id(root.as_posix()))['checkouts']], [1])

    def test_a_file_that_is_not_as_expected_adds_nothing(self):
        catalog = reader.Catalog(plans=[], registry=False)
        for text in (None, '', '{', '[]', '{}', '{"folders": 1}', '{"folders": [1]}', '{"folders": [{"root": "app"}, {"root": 4}]}'):
            if text is not None:
                self.file.write_text(text)
            self.assertEqual(P.Screen().listing(catalog)['projects'], [], text)
        self.file.write_text(json.dumps(dict(folders=[dict(root=str(self.tmp), opened='yes')])))
        self.assertEqual([p['opened'] for p in P.Screen().listing(catalog)['projects']], [0])
        with patch.dict(os.environ):
            del os.environ[P.FOLDERS_ENV]
            self.assertEqual(P.Screen().listing(catalog)['projects'], [])

    def test_a_folder_belongs_to_its_repository(self):
        root = self.repository('app')
        (root / 'src' / 'deep').mkdir(parents=True)
        git(root, 'worktree', 'add', '-q', '-b', 'side', str(self.tmp / 'side'))
        whole = dict(id=P.project_id(root.as_posix()), root=root.as_posix(), name='app', git=True)
        for folder in (root, root / 'src' / 'deep', self.tmp / 'side'):
            self.assertEqual(P.of_folder(str(folder)), whole, folder)
        plain = self.tmp / 'notes'
        plain.mkdir()
        self.assertEqual(P.of_folder(str(plain)), dict(id=P.project_id(plain.as_posix()), root=plain.as_posix(), name='notes', git=False))

    def test_a_folder_is_the_same_project_once_it_is_a_repository(self):
        folder = self.tmp / 'notes'
        folder.mkdir()
        reached = folder
        if os.name != 'nt':  # Windows wants a right for a link
            (self.tmp / 'link').symlink_to(self.tmp)
            reached = self.tmp / 'link' / 'notes'
        before = P.of_folder(str(reached))
        self.assertEqual((before['root'], before['git']), (folder.as_posix(), False))
        git(folder, 'init', '-q')
        self.assertEqual(P.of_folder(str(reached)), dict(before, git=True))

    def test_a_folder_in_a_home_that_is_a_repository_or_beside_a_bare_one_is_its_own(self):
        home = self.repository('home')
        (home / 'code').mkdir()
        with patch.dict(os.environ, HOME=str(home), USERPROFILE=str(home)):
            self.assertEqual(P.of_folder(str(home / 'code'))['root'], (home / 'code').as_posix())
        bare = self.tmp / 'store.git'
        git(self.repository('app'), 'clone', '-q', '--bare', '.', str(bare))
        git(self.tmp, '--git-dir', str(bare), 'worktree', 'add', '-q', str(self.tmp / 'work'), 'main')
        (self.tmp / 'work' / 'src').mkdir()
        self.assertEqual(P.of_folder(str(self.tmp / 'work' / 'src'))['root'], (self.tmp / 'work').as_posix())


class MemoryLinesTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root, True)
        (self.root / '.forge').mkdir()
        self.memory = self.root / '.forge' / 'memory.md'

    def test_the_learnings_of_a_project_are_counted(self):
        self.assertIsNone(P._memory_lines(str(self.root)))
        self.memory.write_text('# Memory\n\n## Review findings\n- 2x: one\n- two\n  - under it\n\ntext\n')
        self.assertEqual(P._memory_lines(str(self.root)), 2)

    @unittest.skipUnless(hasattr(os, 'mkfifo'), 'no pipes here')
    def test_a_link_to_what_is_no_file_is_not_read(self):
        # A cloned repository can bring a link to /dev/zero under this name; a pipe stands in for it.
        os.mkfifo(str(self.root / 'device'))
        os.symlink(str(self.root / 'device'), str(self.memory))
        found = []
        reading = threading.Thread(target=lambda: found.append(P._memory_lines(str(self.root))), daemon=True)
        reading.start()
        reading.join(20)
        self.assertEqual(found, [None], 'it waits for the other end of the pipe')


class CountingTests(unittest.TestCase):
    """The list does not wait for the findings of every run there ever was."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.runs = Path(os.path.realpath(tmp.name))
        F.make_plan(self.runs / 'rich')
        plain = plan_dir(self.runs, 'plain', '/example/plain')
        self.catalog = reader.Catalog(plans=[*self.runs.glob('rich/*'), plain], registry=False)
        self.screen = P.Screen()

    def settled(self):
        """The list once its thread has read every run."""
        for _ in range(500):
            if not self.screen.counting:
                break
            time.sleep(0.01)
        return self.screen.listing(self.catalog, patience=-1)

    def test_the_list_answers_before_the_findings_are_counted_and_has_them_after(self):
        whole = P.Screen().listing(self.catalog)
        self.assertNotIn('counting', whole)
        self.assertGreater(max(p['open_findings'] for p in whole['projects']), 0)
        first = self.screen.listing(self.catalog, patience=-1)
        self.assertIs(first['counting'], True)
        self.assertEqual([p['open_findings'] for p in first['projects']], [None, None])
        self.assertEqual([p['id'] for p in first['projects']], [p['id'] for p in whole['projects']])
        self.assertEqual(self.settled(), whole)

    def test_a_run_that_changed_keeps_its_count_until_it_is_read_again(self):
        whole = self.screen.listing(self.catalog)
        plan = next(iter(self.runs.glob('rich/*')))
        os.utime(plan / 'tasks.tsv')
        again = self.screen.listing(self.catalog, patience=-1)
        self.assertIs(again['counting'], True)
        self.assertEqual({p['id']: p['open_findings'] for p in again['projects']},
                         {p['id']: p['open_findings'] for p in whole['projects']})
        self.assertNotIn('counting', self.settled())

    def test_one_run_that_cannot_be_read_does_not_leave_the_others_uncounted(self):
        real, said = P.run_occurrences, io.StringIO()

        def odd(run, *rest):
            if run['path'].endswith('plain'):
                raise ValueError('odd')
            return real(run, *rest)
        with patch.object(P, 'run_occurrences', odd), redirect_stderr(said):
            self.screen.listing(self.catalog, patience=-1)
            self.assertNotIn('counting', self.settled())
        self.assertIn('cannot read the findings of', said.getvalue())

    def test_the_count_waits_while_a_page_waits_for_something_else(self):
        server = SimpleNamespace(busy=1)
        server.give_way = lambda waiting: _Server.give_way(server, waiting, 30)
        screen = P.Screen(server)
        self.assertIs(screen.listing(self.catalog, patience=-1)['counting'], True)
        counting = screen.counting
        counting.join(0.3)
        self.assertTrue(counting.is_alive())
        self.assertEqual(screen.runs, {})
        server.busy = 0
        counting.join(30)
        self.assertFalse(counting.is_alive())
        self.assertEqual(len(screen.runs), 2)
        # A list that waits for the count is no reason for the count to wait.
        screen, server.busy = P.Screen(server), 1
        self.assertNotIn('counting', screen.listing(self.catalog, patience=20))
        self.assertEqual(screen.waiting, 0)
        # Nor is one that comes to wait for it while it gives way already.
        step = threading.Thread(target=screen._give_way, daemon=True)
        step.start()
        step.join(0.2)
        self.assertTrue(step.is_alive())
        screen.waiting = 1
        step.join(20)
        self.assertFalse(step.is_alive())

    def test_a_run_that_is_gone_is_forgotten(self):
        self.screen.listing(self.catalog)
        self.assertEqual(len(self.screen.runs), 2)
        shutil.rmtree(self.runs / 'plain')
        self.screen.listing(self.catalog)
        self.assertEqual(len(self.screen.runs), 1)


class FindingsCase(unittest.TestCase):
    """The rich plan fixture, plus a task whose two rounds report the same finding."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.plan = F.make_plan(Path(tmp.name) / 'p')
        tsv = self.plan / 'tasks.tsv'
        tsv.write_text(tsv.read_text() + 'again\t-\tlow\tui/again.py\tluna\topus\tFix it again\n'
                       'html\t-\tlow\tui/x.py\tluna\topus\tShow text\n'
                       'loose\t-\tlow\tui/loose.py\tluna\topus\tLoose form\n')
        for task, last in (('again', REPEAT), ('html', TAG), ('loose', LOOSE)):
            tdir = self.plan / 'tasks' / task
            for n in (1, 2) if task == 'again' else (1,):
                parent = 'task-%032x' % (n + {'again': 100, 'html': 200, 'loose': 500}[task])
                F.execution(tdir, parent, 100.0 * n, 100.0 * n + 50, exit_code=1, attempt_start=n - 1, trigger='initial')
                F.execution(tdir, 'qa-%032x' % (n + {'again': 300, 'html': 400, 'loose': 600}[task]), 100.0 * n + 10, 100.0 * n + 40,
                            parent=parent, spec=('opus', None, 'claude'), last=last)
            (tdir / 'status').write_text('FAIL\n')
        self.catalog = reader.Catalog(plans=[self.plan], registry=False)
        self.key = reader.run_key(self.plan)
        self.pid = P.project_id('/example/fixture-repo')

    def findings(self, history=None, issues=None):
        return P.Screen().findings(self.catalog, self.pid, lambda: history, lambda path: issues)

    def entry(self, file, text, task, plan_dir=None, **extra):
        return dict(dict(file=file, text=text, task=task, plan_dir=str(plan_dir or self.plan), origin='tolerated',
                         filed=None, dismissed={'at': 't', 'reason': 'by design'}), **extra)

    def by_summary(self, rows):
        return {r['summary'].split(' — ', 1)[-1][:30]: r for r in rows}


class FindingsTests(FindingsCase):
    def test_every_review_of_every_attempt_appears_with_where_it_came_from(self):
        rows = self.by_summary(self.findings()['rows'])
        first = rows['a missing status file raises i']
        self.assertEqual((first['task'], first['attempt'], first['reviewer'], first['kind'], first['run']), ('reader', 1, 'opus', 'primary', self.key))
        self.assertTrue(first['href'].startswith('#/runs/%s/tasks/reader/diff/finding/' % self.key))
        shadow = rows['the refresh timer is never cle']
        # a shadow review's finding is not worked on: it shows as `shadow`, not `open`
        self.assertEqual((shadow['kind'], shadow['reviewer'], shadow['status']), ('shadow', 'sol:xhigh', 'shadow'))
        final = rows['the task endpoint accepts an e']
        self.assertEqual((final['task'], final['final_review'], final['kind']), (None, F.REVIEW_OLD, 'final'))
        self.assertTrue(final['href'].startswith('#/runs/%s/final-review/%s/diff/finding/' % (self.key, F.REVIEW_OLD)))
        self.assertIn('the documented field name does', rows)        # an unlabelled finding too

    def test_a_finding_a_later_pass_got_past_is_superseded_never_fixed(self):
        rows = self.by_summary(self.findings()['rows'])
        self.assertEqual(rows['a missing status file raises i']['status'], 'superseded')
        self.assertEqual(rows['a huge wave number may allocat']['status'], 'superseded')
        self.assertEqual(rows['the warning could name the fil']['status'], 'open')   # in the passing review itself
        self.assertEqual(rows['the empty-state text is not lo']['status'], 'open')       # tolerated
        self.assertNotIn('fixed', {r['status'] for r in self.findings()['rows']})

    def test_a_finding_repeated_across_rounds_is_one_row_with_a_count(self):
        rows = [r for r in self.findings()['rows'] if r['task'] == 'again']
        self.assertEqual(len(rows), 1)
        self.assertEqual((rows[0]['count'], [o['attempt'] for o in rows[0]['occurrences']]), (2, [1, 2]))
        self.assertEqual(rows[0]['attempt'], 2)                                      # the newest leads

    def test_dismissed_and_filed_come_from_forge_issues(self):
        listing = dict(findings=[self.entry('ui/page.html', 'the empty-state text is not localised.', 'page')])
        rows = self.by_summary(self.findings(issues=listing)['rows'])
        self.assertEqual(rows['the empty-state text is not lo']['status'], 'dismissed')
        self.assertEqual(rows['the empty-state text is not lo']['origin'], 'tolerated')

    def test_an_entry_of_another_run_or_task_is_not_this_findings_state(self):
        text = 'the empty-state text is not localised.'
        for name, entry in (('another run', self.entry('ui/page.html', text, 'page', plan_dir='/elsewhere/other-run')),
                            ('another task', self.entry('ui/page.html', text, 'again'))):
            rows = self.by_summary(self.findings(issues=dict(findings=[entry]))['rows'])
            self.assertEqual(rows['the empty-state text is not lo']['status'], 'open', name)

    def test_a_finding_written_in_another_form_finds_its_entry(self):
        listing = dict(findings=[self.entry('ui/loose.py', 'written in another form.', 'loose')])
        [row] = [r for r in self.findings(issues=listing)['rows'] if r['task'] == 'loose']
        self.assertEqual(row['status'], 'dismissed')

    def test_a_finding_both_reviewers_reported_is_led_by_the_primary_one(self):
        base = dict(source='run', run='k', run_id='r', task='t', final_review=None, attempt=1, reviewer='opus',
                    href=None, fp='abc', superseded=False)
        [row] = P.collapse([dict(base, kind='primary', at=1.0), dict(base, kind='shadow', reviewer='sol', at=2.0)])
        self.assertEqual((row['kind'], row['reviewer'], row['count']), ('primary', 'opus', 2))

    def test_a_run_whose_dir_is_gone_comes_from_the_dataset_labelled(self):
        history = dict(enabled=True, learnings=[], ledger=[], runs=[
            dict(run='gone-uid', run_id='old-run', mode='parallel', repo_path='/example/fixture-repo', base=None, first=1.0, last=2.0)],
            findings=[dict(run='gone-uid', run_id='old-run', task='t', attempt=1, role='qa', scope='task', reviewer='opus',
                           verdict='FAIL', ts=1.5, findings=[dict(head='- [P1][CONFIRMED] lib/old.py:9 — an old bug.',
                                                                  severity=1, status='CONFIRMED', line=1)])])
        found = self.findings(history=history)
        [row] = [r for r in found['rows'] if r['run_id'] == 'old-run']
        self.assertEqual((row['source'], row['href'], row['run'], row['severity'], row['location']),
                         ('dataset', None, None, 'P1', 'lib/old.py:9'))
        self.assertEqual(found['dataset_runs'], 1)

    def test_without_the_dataset_or_forge_issues_the_answer_says_what_is_missing(self):
        notes = self.findings(history=None, issues=None)['notes']
        self.assertTrue(any('dataset could not be read' in n for n in notes))
        self.assertTrue(any('forge issues could not be read' in n for n in notes))
        notes = self.findings(history=dict(enabled=False, runs=[], findings=[], learnings=[], ledger=[]))['notes']
        self.assertTrue(any('FORGE_DATASET=off' in n for n in notes))


class SecondReadTests(FindingsCase):
    """A project's findings are read again each time one of its runs moves on, and it can have tens of thousands."""

    def test_only_what_is_new_is_worked_out_again(self):
        entries = [self.entry(row['location'].rsplit(':', 1)[0], row['summary'].split(' — ', 1)[-1], row['task'])
                   for row in self.findings()['rows'] if row['location']]
        self.assertGreater(len(entries), 3)
        listing, screen = dict(repo='acme/app', findings=entries), P.Screen()
        read = lambda: screen.findings(self.catalog, self.pid, lambda: None, lambda path: listing)
        first = read()
        with patch.object(P, 'parsed_finding', wraps=P.parsed_finding) as parsed, \
                patch.object(P, '_real', wraps=P._real) as real:
            second = read()
        self.assertEqual(second['rows'], first['rows'])
        self.assertIn('dismissed', {row['status'] for row in second['rows']})
        self.assertEqual(parsed.call_count, 0, 'the first line of a finding is parsed once')
        # one run, named by the project and by every entry: its folder is looked up for the one and for the other
        self.assertEqual(real.call_count, 2)

    def test_a_solo_runs_finding_has_the_first_entry_of_its_run(self):
        text = '- [P2][CONFIRMED] a.py:1 — a bug.'
        entry = lambda run, task: dict(file='a.py', text='a bug.', task=task, plan_dir=run, origin=task)
        index = P.issue_index(dict(findings=[entry('/runs/other', 'other'), entry('/runs/solo-1', 'solo-1'),
                                             entry('/runs/solo-1', 'again')]))
        found = lambda task, run='/runs/solo-1': P.issue_for(
            index, dict(fp=P.fingerprint(text), source='run', task=task), os.path.realpath(run))
        self.assertEqual(found('solo')['origin'], 'solo-1')
        self.assertEqual(found('again')['origin'], 'again')
        self.assertIsNone(found('elsewhere'), 'only a solo run has findings without its task')
        self.assertIsNone(found('solo', '/runs/none'))


class MemoriesTests(unittest.TestCase):
    def test_learnings_from_each_checkout_are_merged_and_say_where_they_came_from(self):
        tmp = Path(os.path.realpath(tempfile.mkdtemp()))
        self.addCleanup(shutil.rmtree, tmp, True)
        root, side = tmp / 'app', tmp / 'side'
        root.mkdir(); side.mkdir()
        (root / '.git').mkdir()
        plans = [plan_dir(tmp / 'runs', 'r1', root), plan_dir(tmp / 'runs', 'r2', side)]
        (plans[1] / 'repo.identity').write_text(json.dumps(dict(root=str(root), worktree=str(side), branch='b')))
        catalog = reader.Catalog(plans=plans, registry=False)
        pid = P.project_id(str(root))
        row = lambda run, text: dict(ts='2026-11-0%sT00:00:00Z' % run[-1], run_id=run, task='t', role='dwarf', model='m',
                                     verdict='-', text=text, injectable=True)
        answers = {
            str(root): dict(ledger=True, memory=[dict(category='verify', title='Verify', roles=['planner', 'dwarf'],
                                                      lines=[dict(text='make test', count=None)])],
                            rebuilt_differs=False, max_lines=40,
                            learnings=[dict(category='verify', key='make test', text='make test', count=1, state='in_memory',
                                            first='a', last='2026-11-01T00:00:00Z', rows=[row('r1', 'make test')])]),
            str(side): dict(ledger=True, memory=[], rebuilt_differs=False, max_lines=40,
                            learnings=[dict(category='verify', key='make test', text='make test', count=1, state='in_memory',
                                            first='a', last='2026-11-01T00:00:00Z', rows=[row('r1', 'make test')]),
                                       dict(category='trap', key='x', text='x', count=1, state='capped', first='a',
                                            last='2026-11-02T00:00:00Z', rows=[row('r2', 'x')])])}
        history = dict(enabled=True, findings=[], ledger=[], runs=[
            dict(run='gone', run_id='r0', mode='parallel', repo_path=str(root), base=None, first=1, last=1)],
            learnings=[dict(run='gone', run_id='r0', task='t', role='qa', model='m', ts=1.0, category='trap', text='from a removed worktree [a.py]')])
        got = P.Screen().memories(catalog, pid, lambda path: answers.get(path), lambda: history)
        self.assertEqual([s['path'] for s in got['sources']], [str(root), str(side)])
        self.assertTrue(got['differs'])
        by = {l['text']: l for l in got['learnings']}
        self.assertEqual(by['make test']['states'], {str(root): 'in_memory', str(side): 'in_memory'})
        self.assertEqual([r['from'] for r in by['make test']['rows']], [[str(root), str(side)]])   # one row, both sources
        self.assertEqual(by['x']['states'], {str(side): 'capped'})
        self.assertTrue(by['from a removed worktree [a.py]']['dataset_only'])
        self.assertEqual(by['from a removed worktree [a.py]']['rows'][0]['from'], ['dataset'])


if __name__ == '__main__':
    unittest.main()
