"""The run list keeps each run's summary while the files it was read from are as they were (reader._SUMMARIES).

The list is read every few seconds, so a summary that is kept a moment too long shows a run as it no longer is.
These tests change, remove and add every file a summary was read from, one at a time, and hold the kept answer
against one read from scratch.
"""
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

from forge_ui import projects, reader
from forge_ui.reader import Catalog
import run_fixture as F

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_decompose  # noqa: E402

FIXTURES = Path(__file__).parent / 'fixtures'
RUNS = 6        # what Case.catalog makes


def put(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding='utf-8')


class Case(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(os.path.realpath(temp.name))
        self.runs = self.base / 'runs'
        self.runs.mkdir()
        reader._SUMMARIES.items.clear()
        self.addCleanup(reader._SUMMARIES.items.clear)
        # The files of a test were all written just now. An answer read from a file that young is not kept, so the
        # tests that want one kept say that no file is young.
        self.settle = patch.object(reader, '_SETTLE_S', -1)

    def catalog(self):
        """Every kind of run the list can show: two plans, two solo runs, a plan that follows another, a split one."""
        shutil.copytree(FIXTURES / 'plan-full', self.runs / 'full')
        shutil.copytree(FIXTURES / 'solo-full', self.runs / 'solo')
        shutil.copytree(FIXTURES / 'solo-legacy', self.runs / 'legacy')
        F.make_plan(self.runs)
        follower = self.runs / 'follower'
        put(follower / 'tasks.tsv', 'a\t-\tlow\ta.txt\tsol\topus\tA\nb\t-\tlow\tb.txt\texternal\topus\tB\n')
        put(follower / 'run_id', 'follower\n')
        put(follower / 'after', str(self.runs / 'full') + '\n')
        put(follower / 'run-1760620000.log', '')
        put(follower / 'run-1760620000.done', '0\n')
        put(follower / 'tasks/b/status', 'WAITING_EXTERNAL\n')
        put(follower / 'tasks/b/prompt.md', 'Owner: Ada\nDone when: it is signed\n')
        split = self.runs / 'split'
        put(split / 'tasks.tsv', 'd\t-\thigh\tsrc/,docs/\tsol\topus\tThe whole of D\nc\td\tlow\tc.txt\tsol\topus\tC\n')
        put(split / 'run_id', 'split\n')
        put(split / 'repo', str(self.base) + '\n')
        for task in 'dc':
            put(split / 'tasks' / task / 'prompt.md', 'Do it.\n')
        children = [{'id': tid, 'deps': [], 'difficulty': 'low', 'files': [f'src/{tid}/'], 'title': tid, 'prompt': 'Do it.'}
                    for tid in 'ab']
        forge_decompose.split(split, 'd', {'reason': 'two halves', 'tasks': children}, by='planner')
        forge_decompose.settle(split, by='planner')
        put(split / 'split.json', json.dumps(dict(task='c', planner='sol', at=1760620000, ended=1760620060, outcome='whole', text='One change.')))
        for status in self.runs.rglob('status'):        # a run at work is not kept (see test_a_run_at_work...)
            if status.read_text().split()[:1] == ['RUNNING']:
                status.write_text('FAIL\n')
        # Named one by one: a solo run under a root is not listed.
        return Catalog(plans=sorted(self.runs.iterdir()), registry=False)

    def anew(self, catalog):
        kept = dict(reader._SUMMARIES.items)
        reader._SUMMARIES.items.clear()
        try:
            return catalog.runs()
        finally:
            reader._SUMMARIES.items.clear()
            reader._SUMMARIES.items.update(kept)


class KeptTests(Case):
    def test_a_list_that_did_not_change_is_not_read_again(self):
        catalog = self.catalog()
        with self.settle:
            first = catalog.runs()
            self.assertEqual(len(first), RUNS)
            self.assertEqual(len(reader._SUMMARIES.items), RUNS)

            def refuse(path):
                raise AssertionError(f'{path} was read again')
            with patch.object(reader, '_open', refuse):
                self.assertEqual(catalog.runs(), first)

    def test_every_file_a_summary_was_read_from_counts(self):
        catalog = self.catalog()
        with self.settle:
            catalog.runs()
            changed = 0
            for path in sorted({path for kept in reader._SUMMARIES.items.values() for path, _sign in kept.there}):
                if not os.path.isfile(path) or not path.startswith(str(self.runs)):
                    continue
                before = Path(path).read_bytes()
                for text in (before + b'more\n', b'PASS\n', None):
                    if text is None:
                        os.unlink(path)
                    else:
                        Path(path).write_bytes(text)
                    with self.subTest(path=os.path.relpath(path, self.runs), text=text):
                        self.assertEqual(catalog.runs(), self.anew(catalog))
                Path(path).write_bytes(before)
                self.assertEqual(catalog.runs(), self.anew(catalog))
                changed += 1
            self.assertGreater(changed, 40)

    def test_every_file_a_summary_missed_counts(self):
        catalog = self.catalog()
        with self.settle:
            catalog.runs()
            made = 0
            for path in sorted({path for kept in reader._SUMMARIES.items.values() for path in kept.missing}):
                with self.subTest(path=os.path.relpath(path, self.runs)):
                    fresh = not os.path.isdir(os.path.dirname(path))
                    put(Path(path), '{"nodes": {}}\n' if path.endswith('.json') else 'RUNNING\n')
                    self.assertEqual(catalog.runs(), self.anew(catalog))
                    os.unlink(path)
                    if fresh:
                        shutil.rmtree(os.path.dirname(path))
                    self.assertEqual(catalog.runs(), self.anew(catalog))
                made += 1
            self.assertGreater(made, 40)

    def test_a_summary_writes_down_every_path_it_looks_at(self):
        catalog = self.catalog()
        looked = set()
        real_stat, real_open, real_reads = os.stat, open, reader._open

        def stat(path, *args, **kwargs):
            looked.add(os.fspath(path))
            return real_stat(path, *args, **kwargs)

        def opened(path, *args, **kwargs):
            looked.add(os.fspath(path))
            return real_open(path, *args, **kwargs)

        def reads(path):
            looked.add(path)
            return real_reads(path)
        found = reader.discover(**catalog.options)
        self.assertEqual(len(found), RUNS)
        with self.settle, patch.object(os, 'stat', stat), patch.object(reader, '_open', reads), \
                patch('builtins.open', opened):
            for path, source in found:
                looked.clear()
                reader.summarize(path, source)
                kept = reader._SUMMARIES.items[(str(path), source)]
                known = {name for name, _sign in kept.there} | set(kept.missing)
                self.assertEqual({name for name in looked if name.startswith(str(self.runs))} - known, set())

    def test_a_path_and_its_open_file_have_one_signature(self):
        # Two for one file read as a file that changed meanwhile, and the summary was never kept: Python on Windows
        # answers when a file was made to who asks by its path, and when it was last changed to who has it open.
        path = self.base / 'file'
        put(path, 'one')
        time.sleep(0.1)
        with open(path, 'a', encoding='utf-8') as stream:
            stream.write(' and two')
        with open(path, 'rb') as stream:
            self.assertEqual(reader._sign(os.stat(path)), reader._sign(os.fstat(stream.fileno())))

    def test_a_run_dir_that_goes_leaves_the_list(self):
        catalog = self.catalog()
        with self.settle:
            catalog.runs()
            shutil.rmtree(self.runs / 'full')
            left = catalog.runs()
        self.assertEqual(len(left), RUNS - 1)
        self.assertEqual(left, self.anew(catalog))

    def test_a_file_written_just_now_is_read_again(self):
        catalog = self.catalog()
        for path in self.runs.rglob('*'):       # a copied file has the time of the one it was copied from
            os.utime(path)
        catalog.runs()
        self.assertEqual(reader._SUMMARIES.items, {})
        later = time.time() + 60
        with patch.object(reader.time, 'time', lambda: later):
            catalog.runs()
        self.assertEqual(len(reader._SUMMARIES.items), RUNS)

    def test_a_run_at_work_is_read_every_time(self):
        # Whether its scheduler is alive is no file: the list must see a run whose process died.
        run = self.runs / 'live'
        put(run / 'tasks.tsv', 'a\t-\tlow\ta.txt\tsol\topus\tA\n')
        put(run / 'tasks/a/status', 'RUNNING\n')
        put(run / 'scheduler.live', json.dumps({'pid': os.getpid()}))
        catalog = Catalog(roots=[self.runs], registry=False)
        with self.settle:
            self.assertEqual(catalog.runs()[0]['counts'], {'RUNNING': 1})
            with patch.object(reader.forge_proc, 'pid_alive', lambda pid: False):
                self.assertEqual(catalog.runs()[0]['counts'], {'INTERRUPTED': 1})

    def test_a_command_on_the_whole_run_is_seen_to_end(self):
        # The checks and the final review have no task at work, and one that is killed changes no file.
        run = self.runs / 'checked'
        put(run / 'tasks.tsv', 'a\t-\tlow\ta.txt\tsol\topus\tA\n')
        put(run / 'tasks/a/status', 'MERGED\n')
        put(run / 'schedule.holder', json.dumps({'pid': os.getpid(), 'command': 'verify', 'at': 1760620000}))
        catalog = Catalog(roots=[self.runs], registry=False)
        with self.settle:
            self.assertEqual(catalog.runs()[0]['at_work'], {'command': 'verify', 'at': 1760620000.0})
            with patch.object(reader.forge_proc, 'pid_alive', lambda pid: False):
                self.assertNotIn('at_work', catalog.runs()[0])

    def test_a_planner_that_splits_a_task_is_seen_to_end(self):
        run = self.runs / 'asked'
        put(run / 'tasks.tsv', 'a\t-\tlow\ta.txt\tsol\topus\tA\nb\t-\tlow\tb.txt\tsol\topus\tB\n')
        for task in 'ab':
            put(run / f'tasks/{task}/status', 'FAIL\n')
        put(run / 'split.json', json.dumps(dict(task='a', planner='sol', at=1760620000, pid=os.getpid())))
        put(run / 'tasks/b/split.asked', json.dumps(dict(planner='sol', at=1760620000, pid=os.getpid())))
        catalog = Catalog(roots=[self.runs], registry=False)
        with self.settle:
            [asked] = catalog.runs()
            self.assertEqual((asked['at_work'], asked['counts']), ({'command': 'split', 'at': 1760620000.0}, {'SPLITTING': 2}))
            with patch.object(reader.forge_proc, 'pid_alive', lambda pid: False):
                [asked] = catalog.runs()
                self.assertEqual((asked['split']['state'], asked['counts']), ('stopped', {'FAIL': 2}))

    def test_what_a_reader_of_the_list_adds_stays_out_of_it(self):
        catalog = self.catalog()
        with self.settle:
            first = json.dumps(catalog.runs())
            for run in catalog.runs():
                run['mine'] = True
            self.assertEqual(json.dumps(catalog.runs()), first)


class OnceTests(Case):
    def test_the_findings_of_a_run_read_its_task_table_once(self):
        # Once per task made a run of 300 tasks take nine seconds.
        F.make_plan(self.runs)
        catalog = Catalog(roots=[self.runs], registry=False)
        run = catalog.runs()[0]
        self.assertGreater(run['task_count'], 2)
        opened = []
        real = reader._open

        def reads(path):
            opened.append(os.path.basename(path))
            return real(path)
        with patch.object(reader, '_open', reads):
            self.assertTrue(catalog.findings(run['key'])['tasks'])
            self.assertEqual(opened.count('tasks.tsv'), 1)
            opened.clear()
            self.assertTrue(projects.run_occurrences(run))
            self.assertEqual(opened.count('tasks.tsv'), 1)


if __name__ == '__main__':
    unittest.main()
