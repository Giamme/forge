"""forge-ui's view of a plan that waits for its approval (#328): planned, and nothing has run.

The run summary says so with `approval: "waiting"`, with "failed" when the planning ended badly, and leaves the
field out on every other plan, so the JSON of a plan that ran does not change. The dashboard app's Needs you lists
such plans.
"""
from pathlib import Path
import shutil
import tempfile
import unittest

from forge_ui.reader import summarize

FIXTURE = Path(__file__).parent / 'fixtures' / 'plan-full'
TASKS = ('# id deps difficulty files dwarf qa title\n'
         'reader\t-\thigh\tforge_ui/reader.py\tsol\topus\tRead plan dirs\n'
         'page\treader\tmedium\tindex.html\tsonnet\tsol\tBuild page\n')


class ApprovalViewTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.plan = self.root / 'plan'
        self.plan.mkdir()
        (self.plan / 'tasks.tsv').write_text(TASKS)
        (self.plan / 'waves.tsv').write_text('1\treader\n2\tpage\n')
        (self.plan / 'goal.txt').write_text('Paginate the product search\n')
        (self.plan / 'run_id').write_text('20261217-101500-ab12\n')

    def test_a_planned_plan_that_never_ran_waits_for_approval(self):
        summary = summarize(self.plan)
        self.assertEqual(summary['approval'], 'waiting')
        self.assertEqual(summary['counts'], {'PENDING': 2})

    def test_a_plan_that_started_does_not_wait(self):
        for name in ('run.flags.json', 'results.tsv', 'run.start'):
            with self.subTest(name=name):
                (self.plan / name).write_text('{}\n' if name.endswith('.json') else '1765966500\n')
                self.assertNotIn('approval', summarize(self.plan))
                (self.plan / name).unlink()
        self.assertEqual(summarize(self.plan)['approval'], 'waiting')

    def test_a_planning_that_forge_run_plan_saw_fail_does_not_wait(self):
        (self.plan / 'plan.done').write_text('2\n')
        self.assertEqual(summarize(self.plan)['approval'], 'failed')
        (self.plan / 'plan.done').write_text('0\n')
        self.assertEqual(summarize(self.plan)['approval'], 'waiting')
        # Started all the same (by hand): it is a run like any other.
        (self.plan / 'plan.done').write_text('2\n')
        (self.plan / 'run.start').write_text('1765966500\n')
        self.assertNotIn('approval', summarize(self.plan))

    def test_a_task_that_left_pending_or_merged_means_the_plan_ran(self):
        task = self.plan / 'tasks' / 'reader'
        task.mkdir(parents=True)
        (task / 'status').write_text('RUNNING\n')
        self.assertNotIn('approval', summarize(self.plan))
        (task / 'status').write_text('PENDING\n')
        self.assertEqual(summarize(self.plan)['approval'], 'waiting')
        (task / 'merged').write_text('')
        self.assertNotIn('approval', summarize(self.plan))

    def test_a_plan_with_no_tasks_or_one_that_ran_has_no_approval_field(self):
        (self.plan / 'tasks.tsv').write_text('# id deps difficulty files dwarf qa title\n')
        self.assertNotIn('approval', summarize(self.plan))
        full = Path(shutil.copytree(FIXTURE, self.root / 'full'))
        self.assertNotIn('approval', summarize(full))


if __name__ == '__main__':
    unittest.main()
