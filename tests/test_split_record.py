"""forge_split.py: what is known of a planner that splits one task of a run, and what is refused before it is asked.

Pure Python on the files of a plan. `forge run split` with a planner, agents and a run is in test_run_split.py.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
import os
import subprocess
import sys
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import test_decompose as trees

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_decompose  # noqa: E402
import forge_proc  # noqa: E402
import forge_split  # noqa: E402

HERE = dict(pid=os.getpid(), id=forge_proc.process_identity(os.getpid()))


def gone():
    """A process that ended."""
    process = subprocess.Popen([sys.executable, '-c', ''])
    process.wait()
    return dict(pid=process.pid, id='another')


class RecordCase(trees.PlanCase):
    def tell(self, name='split.json', plan=None, **told):
        ((plan or self.plan) / name).write_text(json.dumps(told))


class StateTests(RecordCase):
    def state(self, **told):
        self.tell(**dict(dict(task='a', planner='sol', at=time.time()), **told))
        return forge_split.read(self.plan)['state']

    def test_it_works_as_long_as_its_process_does(self):
        self.assertEqual(self.state(), 'working')                        # it is about to begin
        self.assertEqual(self.state(at=time.time() - 60), 'stopped')     # and never did
        self.assertEqual(self.state(at=time.time() - 3600, **HERE), 'working')
        self.assertEqual(self.state(**gone()), 'stopped')

    def test_what_came_of_it_stays(self):
        for outcome in ('split', 'whole', 'failed', 'refused'):
            self.assertEqual(self.state(outcome=outcome, **gone()), outcome)
        self.assertEqual(self.state(outcome='another', **gone()), 'stopped')

    def test_one_that_ends_while_it_is_looked_at_did_not_stop(self):
        def ends(*_):
            self.tell(task='a', at=1.0, outcome='split', parts=2, **HERE)
            return False
        self.tell(task='a', at=1.0, **HERE)
        with mock.patch.object(forge_proc, 'still_running', ends):
            told = forge_split.read(self.plan)
        self.assertEqual((told['state'], told['parts']), ('split', 2))

    def test_a_record_that_cannot_be_read_is_none(self):
        self.assertIsNone(forge_split.read(self.plan))
        for text in ('', '[]', '{"task": "a"}', '{"task": 1, "at": 1}', '{"task": "a", "at": "soon"}'):
            (self.plan / 'split.json').write_text(text)
            self.assertIsNone(forge_split.read(self.plan), text)

    def test_what_is_not_known_is_not_written(self):
        forge_split.write(self.plan, dict(task='a', at=1.0, waits=None))
        self.assertEqual(json.loads((self.plan / 'split.json').read_text()), dict(task='a', at=1.0))
        self.assertEqual([path.name for path in self.plan.glob('split.json*')], ['split.json'])


class BesideTests(RecordCase):
    """What else works on the plan meanwhile."""

    def test_a_run_at_work_takes_the_subtasks_until_it_is_told_to_stop(self):
        self.assertEqual((forge_split.live(self.plan), forge_split.busy(self.plan)), (False, None))
        self.tell('scheduler.live', **HERE)
        self.tell('schedule.holder', command='run', **HERE)
        self.assertEqual((forge_split.live(self.plan), forge_split.busy(self.plan)), (True, None))
        (self.plan / 'stop').write_text('graceful\n')
        self.assertEqual(forge_split.busy(self.plan), 'run')

    def test_a_run_that_stops_holds_its_split_tasks_too(self):
        sub = forge_decompose.split(self.plan, 'a', dict(tasks=self.kids()))
        self.tell('scheduler.live', sub, **HERE)
        self.assertIsNone(forge_split.busy(sub))
        (self.plan / 'stop').write_text('graceful\n')
        self.assertEqual(forge_split.busy(sub), 'run')

    def test_a_command_that_works_on_the_plan_is_waited_for(self):
        self.tell('schedule.holder', command='verify', **HERE)
        self.assertEqual(forge_split.busy(self.plan), 'verify')
        self.tell('schedule.holder', command='verify', **gone())
        self.assertIsNone(forge_split.busy(self.plan))

    def test_whether_somebody_stopped_the_run_since(self):
        def since(at, **more):
            return forge_split.stopped_since(self.plan, at, **more)
        self.assertFalse(since(1))
        entry = dict(at=10, actor='ui', action='stop', key=None, value='graceful')
        (self.plan / 'control.log').write_text('cut o\n[]\n' + json.dumps(dict(entry, at=20, action='drain')) + '\n' + json.dumps(entry) + '\n')
        self.assertEqual([since(5), since(10), since(15)], [True, True, False])
        self.assertFalse(since(5, now=True))
        (self.plan / 'control.log').write_text(json.dumps(dict(entry, value='now')) + '\n')
        self.assertTrue(since(5, now=True))


class StopTests(RecordCase):
    def test_the_process_at_work_on_it_is_ended(self):
        at_work = subprocess.Popen([sys.executable, '-c', 'input()'], stdin=subprocess.PIPE)
        self.addCleanup(at_work.stdin.close)
        waited = threading.Thread(target=at_work.wait)       # else it stays in the list of processes
        waited.start()
        self.addCleanup(waited.join)
        self.tell(task='a', at=time.time(), pid=at_work.pid, id=forge_proc.process_identity(at_work.pid))
        self.assertEqual(forge_split.stop(self.plan)['state'], 'stopped')
        with self.assertRaisesRegex(forge_split.Refused, 'no planner is asked to split a task of this run'):
            forge_split.stop(self.plan)

    def test_there_is_nothing_to_stop(self):
        for told in (None, dict(task='a', at=1), dict(task='a', at=time.time(), outcome='whole')):
            if told:
                self.tell(**told)
            with self.assertRaises(forge_split.Refused):
                forge_split.stop(self.plan)


class RefusedTests(RecordCase):
    def refused(self, words, task='a', plan=None):
        with self.assertRaises(forge_split.Refused) as error:
            forge_split.check(self.plan, plan or self.plan, task)
        self.assertIn(words, str(error.exception))

    def status(self, text, task='a'):
        (self.plan / 'tasks' / task / 'status').write_text(text + '\n')

    def test_a_task_that_failed_or_never_began_can_be_split(self):
        forge_split.check(self.plan, self.plan, 'a')
        for state in ('FAIL', 'UNKNOWN', 'NEEDS_DECISION', 'BLOCKED'):
            self.status(state)
            forge_split.check(self.plan, self.plan, 'a')

    def test_a_task_that_waits_for_something_else_first(self):
        self.status('NEEDS_INPUT')
        self.refused('task a waits for an answer: a split comes after it')
        self.status('INFRA')
        self.refused('task a waits for its provider')
        self.status('FAIL')
        (self.plan / 'tasks/a/retry.prepared').write_text('')
        self.refused('task a is about to run')

    def test_a_task_that_a_run_at_work_is_about_to_start(self):
        self.tell('scheduler.live', **HERE)
        self.refused('task b is about to run', 'b')
        self.tell('scheduler.live', **gone())
        forge_split.check(self.plan, self.plan, 'b')

    def test_what_forge_never_splits(self):
        self.refused("no task 'z'", 'z')
        self.status('RUNNING')
        self.refused('task a is RUNNING')
        sub = forge_decompose.split(self.plan, 'b', dict(tasks=[trees.child('x', ['lib/b.py']), trees.child('y', ['lib/b.py'], ['x'])]))
        self.refused('already split', 'b')
        forge_split.check(self.plan, sub, 'x')

    def test_one_task_of_a_run_is_split_at_a_time(self):
        self.tell(task='b', at=time.time(), **HERE)
        self.refused('the planner is at work on b: one task of a run is split at a time')
        self.tell(task='b', at=time.time(), **gone())
        forge_split.check(self.plan, self.plan, 'a')
        forge_decompose.ask(self.plan, 'a', 'opus:high', os.getpid())       # by a run that splits its own tasks
        self.refused('the planner (opus:high) is asked about a already')


class WordsTests(unittest.TestCase):
    def test_the_last_thing_a_forge_command_said(self):
        for text, words in (('forge: retry: reading the plan\nforge-control: task d is MERGED\n', 'Task d is MERGED'),
                            ('forge handoff: codex drives this run\n', 'Codex drives this run'), ('\n', '')):
            self.assertEqual(forge_split.last_words(text), words)


if __name__ == '__main__':
    unittest.main()
