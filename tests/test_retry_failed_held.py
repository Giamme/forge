"""run --retry-failed and a task it will not re-queue (#265).

A task whose decided attempts are used up ends FAIL, and no run resumes it by itself: only
`retry <plan> <id>` does. The run says so, naming the task and the reason, and the end-of-run hint
offers `run --retry-failed` only for a task a run would act on. Run cases borrow the fixtures of
test_needs_decision.py."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import test_needs_decision as decision

ROOT = Path(__file__).resolve().parents[1]
SCHEDULE = ROOT / 'scripts' / 'forge-schedule.py'
USED_UP = 'the attempts a decision allowed are used up'


class RunHeldTests(decision.DecisionCase):
    def test_a_task_whose_decided_attempts_are_used_up_is_named_and_not_offered_to_a_run(self):
        p, _ = self.converging_plan()
        r = self.retry(p, '--decide', 'retry=1', '--reason', 'one more', '--approved')
        self.assertEqual(self.read(p, 'status'), 'FAIL', r.stdout)
        self.assertEqual(self.read(p, 'decided.left'), '0')
        before = self.dwarf_count()
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 1)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.dwarf_count(), before, r.stdout)           # nothing dispatched
        self.assertEqual(self.read(p, 'status'), 'FAIL')
        self.assertEqual(self.read(p, 'status', 'b'), 'BLOCKED')
        self.assertIn('forge: a stays FAIL, not re-queued by --retry-failed: ' + USED_UP
                      + '; resume it with: forge-parallel.sh retry ' + str(p) + ' a', r.stdout)
        self.assertIn('retry a failed task with its reviewer', r.stdout)
        self.assertNotIn('or let a run retry them itself', r.stdout)     # a run would not
        self.assertIn('a run does not retry these by itself; use retry:\n  a: ' + USED_UP + '\n', r.stdout)

    def test_an_ordinary_failed_task_keeps_the_run_hint(self):
        p = self.plan_of(window=9)
        self.scenario({'a.qa.1': {'verdict': 'FAIL', 'findings': decision.SAME}, 'a.dwarf.2': {'content': 'fixed'}})
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 0)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.read(p, 'status'), 'FAIL')
        self.assertIn('or let a run retry them itself:  forge-parallel.sh run ' + str(p) + ' --retry-failed 1', r.stdout)
        self.assertNotIn('a run does not retry these', r.stdout)
        self.assertNotIn('not re-queued by --retry-failed', r.stdout)


class HeldReportTests(unittest.TestCase):
    def held(self, plan, *ids):
        r = subprocess.run([sys.executable, str(SCHEDULE), 'held', str(plan), *ids],
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout.splitlines()

    def test_each_reason_and_the_tasks_a_run_would_retry(self):
        with tempfile.TemporaryDirectory() as tmp:
            plan = Path(tmp)
            files = {'ok': {'status': 'FAIL'},
                     'decided': {'status': 'FAIL', 'decided.left': '0'},
                     'more': {'status': 'FAIL', 'decided.left': '2'},
                     'same': {'status': 'UNKNOWN', 'noretry': ''},
                     'top': {'status': 'FAIL', 'escalation.stop': ''},
                     'pinned': {'status': 'FAIL', 'escalation.stop': '', 'escalation.pin': 'sol'},
                     'timeout': {'status': 'TIMEOUT'},
                     'moved': {'status': 'INVALIDATED', 'invalidated.reason': 'integration-moved'},
                     'voided': {'status': 'INVALIDATED', 'invalidated.reason': 'review'},
                     'merged': {'status': 'FAIL', 'merged': ''}}
            for name, entries in files.items():
                (plan / 'tasks' / name).mkdir(parents=True)
                for file, text in entries.items():
                    (plan / 'tasks' / name / file).write_text(text + '\n')
            self.assertEqual(self.held(plan, *files, 'missing'), [
                'auto\tok',
                'held\tdecided\t' + USED_UP,
                'auto\tmore',
                'held\tsame\tits last attempt produced no new work',
                'held\ttop\tthe retry policy found no stronger model to try',
                'auto\tpinned',
                'auto\tvoided'])


if __name__ == '__main__':
    unittest.main()
