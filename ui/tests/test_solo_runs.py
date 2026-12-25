"""A solo run as the app reads it (docs/api.md, "What a solo run dir looks like"): one that was killed, why one stopped, and
what became of its change, which lies in the user's own files until they commit it."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from forge_ui import reader, server
import run_fixture as F

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
import forge_flock  # noqa: E402
import forge_proc  # noqa: E402

ENV = dict(os.environ, GIT_CONFIG_GLOBAL=os.environ.get("HOSTILE", os.devnull), GIT_CONFIG_NOSYSTEM='1', GIT_AUTHOR_NAME='Ada', GIT_AUTHOR_EMAIL='ada@example.com',
           GIT_COMMITTER_NAME='Ada', GIT_COMMITTER_EMAIL='ada@example.com')
GONE = 2 ** 22 + 7      # no system gives that number to a process


class Solo(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.run_dir = F.make_solo(self.base)
        self.catalog = reader.Catalog(plans=[self.run_dir], registry=False)
        self.key = reader.run_key(self.run_dir)

    def write(self, name, text):
        F.write(self.run_dir / name, text)

    def get(self, path=''):
        return server.api_get(self.catalog, f'/api/runs/{self.key}{path}')

    def task(self):
        return self.get()['tasks'][0]


class KilledTests(Solo):
    """RUNNING is the last word of a run that was killed. It is told from one at work by who holds its lock."""

    def setUp(self):
        super().setUp()
        self.write('status', 'RUNNING\n')
        for name in (F.SOLO_RUN, F.SOLO_QA):
            metrics = self.run_dir / 'attempts' / name / 'metrics.json'
            metrics.write_text(json.dumps(dict(json.loads(metrics.read_text()), exit_code=None)))

    def held(self):
        lock = open(self.run_dir / 'pipeline.lock', 'a')
        self.addCleanup(lock.close)
        forge_flock.flock(lock, forge_flock.LOCK_EX | forge_flock.LOCK_NB)
        return lock

    def status(self):
        [listed], got = self.catalog.runs(), self.get()
        self.assertEqual(listed['counts'], got['counts'])
        self.assertEqual({listed['task_statuses'][0]['status']}, set(got['counts']))
        self.assertEqual(got['tasks'][0]['status'], listed['task_statuses'][0]['status'])
        return got['tasks'][0]['status']

    def test_a_dir_without_a_lock_is_left_as_it_reads(self):
        self.assertEqual(self.status(), 'RUNNING')

    @patch.object(reader, '_SETTLE_S', -1)     # the list keeps what it read, however young the files are
    def test_a_run_of_an_older_forge_is_told_by_its_lock(self):
        lock = self.held()
        self.assertEqual(self.status(), 'RUNNING')
        self.assertEqual(self.task()['executions'][-1]['state'], 'running')
        lock.close()                                           # no file says that it ended
        self.assertEqual(self.status(), 'INTERRUPTED')
        self.assertEqual(self.task()['executions'][-1]['state'], 'orphaned')
        self.assertIsNone(self.task()['now'])

    def test_a_run_that_names_its_process_is_told_by_that(self):
        me = dict(pid=os.getpid(), command='solo', at=F.T0, id=forge_proc.process_identity(os.getpid()))
        self.write('pipeline.lock', '')
        self.write('pipeline.holder', json.dumps(me))
        self.assertEqual(self.status(), 'RUNNING')             # nobody has to try its lock, which could refuse a new start
        self.assertEqual(self.get()['at_work'], {'command': 'solo', 'at': F.T0})
        self.write('pipeline.holder', json.dumps(dict(me, pid=GONE)))
        self.assertEqual(self.status(), 'INTERRUPTED')
        self.assertNotIn('at_work', self.get())
        self.write('pipeline.holder', json.dumps(dict(me, id='another process with its number')))
        self.assertEqual(self.status(), 'INTERRUPTED')

    def test_what_a_killed_run_left_at_work_still_counts(self):
        self.write('pipeline.holder', json.dumps(dict(pid=GONE, command='solo', at=F.T0, id='gone')))
        lock = self.held()                                     # its model has it from the run
        self.assertEqual(self.status(), 'RUNNING')
        self.assertNotIn('at_work', self.get())            # nothing is left that a stop could end
        lock.close()
        self.assertEqual(self.status(), 'INTERRUPTED')


class WhyItStoppedTests(Solo):
    def test_the_stop_of_its_model_and_when_the_limit_lifts(self):
        told = 'class=usage_limit\nretry_after=60\nreset_at=1760630000\ndetail=Claude AI usage limit reached\nrole={}\nharness=claude\nmodel=opus\n'
        self.assertIsNone(self.task()['infra'])
        self.write('dwarf.infra', told.format('dwarf'))
        self.assertIsNone(self.task()['infra'])                # an INFRA run only
        self.write('status', 'INFRA\n')
        self.assertEqual(self.task()['infra'], {
            'cause': 'usage_limit', 'stage': 'dwarf', 'harness': 'claude', 'model': 'opus', 'reset_at': 1760630000.0, 'retry_after': 60.0,
            'detail': 'Claude AI usage limit reached', 'needs_you': False,
            'hint': "wait for the reset, or add another harness to this tier's pool"})
        self.write('qa.infra', told.format('qa'))
        self.assertEqual(self.task()['infra']['stage'], 'qa')

    def test_what_its_model_said_when_it_changed_nothing(self):
        self.write('status', 'NOCHANGES\n')
        self.write('dwarf.last', '# Done\n\n- **Everything** is there already.\n\nMore.\n')
        self.assertEqual(self.task()['stopped'], {'why': 'empty', 'said': 'Everything is there already.'})
        self.write('dwarf.last', '')
        self.assertEqual(self.task()['stopped'], {'why': 'empty', 'said': None})

    def test_what_its_model_asked_when_it_changed_nothing(self):
        self.write('status', 'NOCHANGES\n')
        asks = lambda text: (self.write('dwarf.last', text), self.task()['stopped'].get('asks'))[1]
        self.assertEqual(asks('I can write this in two ways.\n\nShould `total` be rounded for **each line**, or once? 0.335 twice is 0.68 or 0.67.\n'),
                         'Should total be rounded for each line, or once?')
        self.assertEqual(self.task()['stopped']['said'], 'I can write this in two ways.')
        self.assertEqual(asks('1. Should it use a library, e.g. decimal, for this?\n2. And which one?\n'), 'Should it use a library, e.g. decimal, for this?')
        self.assertEqual(asks('It said \u201cwhy?\u201d and went on.\n'), None)
        self.assertEqual(asks('```\nwhat = ok ? 1 : 2\nreally?\n```\nIt is there already.\n'), None)

    def test_the_last_words_of_an_error(self):
        self.assertNotIn('stopped', self.task())
        self.write('status', 'ERROR\n')
        self.write('qa.log', '{"type":"result"}\nsegmentation fault\n')
        self.assertEqual(self.task()['stopped'], {'why': 'error', 'said': 'segmentation fault'})      # the last it started
        self.write('dwarf.log', 'boom\n\n')
        self.write('solo.out', f'forge: the dwarf dispatch failed \u2014 see {self.run_dir}/dwarf.log\n')
        self.assertEqual(self.task()['stopped']['said'], 'boom')
        self.write('solo.out', "forge: harness 'openclaude' is not installed\n")
        self.assertEqual(self.task()['stopped']['said'], "forge: harness 'openclaude' is not installed")


class ChangeTests(Solo):
    """Where its change is, in a repository of its own."""

    def setUp(self):
        super().setUp()
        self.repo = self.base / 'shop'
        self.repo.mkdir()
        self.git('init', '-q', '-b', 'main')
        self.git('config', 'core.autocrlf', 'false')
        self.save({'a.txt': 'one\n', 'gone.txt': 'old\n', 'mine.txt': 'mine\n'})
        self.git('add', '-A')
        self.git('commit', '-qm', 'One')
        self.write('repo', f'{self.repo}\n')
        self.write('dwarf.head.before', self.git('rev-parse', 'HEAD') + '\n')
        start = self.tree()
        self.save({'a.txt': 'one\ntwo\n', 'new/caf\u00e9 one.txt': 'new\n'})
        (self.repo / 'gone.txt').unlink()
        reviewed = self.tree()
        self.write('reviewed.tree', reviewed + '\n')
        (self.run_dir / 'changes.diff').write_bytes(subprocess.run(
            ['git', '-C', str(self.repo), 'diff', '--binary', start, reviewed], check=True, capture_output=True, env=ENV).stdout)
        self.whole = ['a.txt', 'gone.txt', 'new/caf\u00e9 one.txt']

    def git(self, *args, **env):
        return subprocess.run(['git', '-C', str(self.repo), *args], check=True, capture_output=True, text=True,
                              env=dict(ENV, **env)).stdout.strip()

    def tree(self):
        """The files as they are, as forge_tree writes them down, past the user's own index."""
        index = {'GIT_INDEX_FILE': str(self.base / 'index')}
        self.git('add', '-A', **index)
        return self.git('write-tree', **index)

    def save(self, files):
        for name, text in files.items():
            (self.repo / name).parent.mkdir(parents=True, exist_ok=True)
            (self.repo / name).write_bytes(text.encode('utf-8'))

    def landing(self):
        found = self.get('/landing')
        self.assertEqual((found['run'], found['gone'], found['hooks']), (self.key, False, []))
        self.assertEqual(found['change'], {'files': 3, 'added': 2, 'removed': 1})
        return found['has'], sorted(found['dirty']['paths']), found['others']

    def alone(self):
        return self.get('/landing')['alone']

    def test_not_committed_yet(self):
        self.assertEqual(self.landing(), (False, self.whole, 0))
        self.assertEqual(self.get('/landing')['branch'], 'main')
        self.assertTrue(self.alone())
        self.save({'.forge/memory.md': 'forge wrote this\n', '.forge/ledger.tsv': 'and this\n'})
        self.assertEqual(self.landing(), (False, self.whole, 0))
        self.assertFalse(self.alone())
        self.save({'mine.txt': 'more\n', 'other.txt': 'mine too\n'})
        self.git('add', 'a.txt', 'other.txt')
        self.assertEqual(self.landing(), (False, self.whole, 2))
        self.assertFalse(self.alone())

    def test_committed_whole_in_parts_and_changed_first(self):
        self.git('add', 'a.txt')
        self.git('commit', '-qm', 'A part of it')
        self.assertEqual(self.landing(), (False, self.whole[1:], 0))
        self.assertTrue(self.alone())
        self.save({'a.txt': 'written into it later\n', 'new/caf\u00e9 one.txt': 'new, and better\n'})
        self.assertEqual((self.landing(), self.alone()), ((False, self.whole[1:], 0), False))
        self.git('add', '-A')
        self.git('commit', '-qm', 'The rest')
        self.assertEqual(self.landing(), (True, [], 0))
        self.save({'a.txt': 'and once more\n'})
        self.assertEqual(self.landing(), (True, [], 0))

    def test_thrown_away_or_on_another_branch(self):
        self.git('stash', '-u', '-q')
        self.assertEqual(self.landing(), (False, [], 0))
        self.git('stash', 'pop', '-q')
        self.git('checkout', '-q', '-b', 'theirs')
        self.git('add', '-A')
        self.git('commit', '-qm', 'All of it')
        self.assertEqual(self.landing(), (True, [], 0))
        self.git('checkout', '-q', 'main')
        self.assertEqual(self.landing(), (False, [], 0))

    def test_a_tree_that_git_threw_away_since(self):
        self.write('reviewed.tree', 'a' * 40 + '\n')
        self.assertEqual(self.landing(), (False, self.whole, 0))
        self.git('add', '-A')
        self.git('commit', '-qm', 'All of it')
        self.assertEqual(self.landing(), (True, [], 0))
        self.write('dwarf.head.before', '--output=/tmp/x\n')       # no commit: git never sees it
        self.assertEqual(self.landing()[0], None)

    def test_a_run_that_changed_nothing_or_wrote_it_down_nowhere(self):
        self.write('changes.diff', '')
        found = self.get('/landing')
        self.assertEqual((found['change'], found['dirty'], found['has']), ({'files': 0, 'added': 0, 'removed': 0}, None, None))
        (self.run_dir / 'changes.diff').unlink()
        found = self.get('/landing')
        self.assertEqual((found['change'], found['dirty'], found['has'], found['branch']), (None, None, None, 'main'))
        self.write('repo', f'{self.repo}-gone\n')
        self.assertEqual(self.get('/landing'), {'run': self.key, 'gone': True, 'branch': None, 'has': None, 'dirty': None, 'others': None,
                                               'alone': None, 'change': None, 'hooks': []})
        self.assertIsNone(self.get('/diff'))                   # of its one task it is /tasks/solo/diff


if __name__ == '__main__':
    unittest.main()
