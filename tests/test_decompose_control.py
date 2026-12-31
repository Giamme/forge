"""`forge control` and a split task (#153): `retry --decide split --subtasks FILE` on a live run and
with no run going, and `show` with the tree of nodes.

The scheduler cases use the stand-in worker from test_control_requests.py; the cases with no run
live drive the real scripts with the fake agent CLI, as test_decompose_run.py does. Fixtures are
borrowed, not inherited.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

import test_control_requests as control_fixtures
import test_decompose_run as split_fixtures

ROOT = Path(__file__).resolve().parents[1]
CONTROL = ROOT / 'scripts/forge-control.py'
sys.path.insert(0, str(ROOT / 'scripts'))

child = split_fixtures.child
block = split_fixtures.block


class LiveSplitTests(control_fixtures.Base):
    """A scheduler is live (or stands in): the request names the stored, checked subtasks."""

    def failed(self, name='x'):
        self.task(name, status='FAIL')
        self.rows[-1] = f'{name}\t-\tlow\ta.txt,b.txt\tsol\topus\tThe whole of X'
        self.write_tasks()

    def subtasks(self, *tasks, name='subtasks.md'):
        path = self.root / name
        path.write_text(block(*(tasks or (child('a'), child('b')))))
        return path

    def split(self, *args, task='x', subtasks=None, decide='split'):
        return self.control('retry', self.plan, task, '--decide', decide, '--subtasks', subtasks or self.subtasks(),
                            '--reason', 'two halves', '--approved', *args)

    def stored(self, task='x'):
        return sorted(p.name for p in (self.plan / 'tasks' / task).glob('split.*'))

    def test_the_request_carries_the_decision_and_names_the_stored_subtasks(self):
        self.failed()
        self.live()
        result = self.split()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        [name] = self.requests()
        request = json.loads((self.plan / 'control.requests' / name).read_text())
        self.assertEqual((request['decide'], request['reason'], request['approved']), ('split', 'two halves', True))
        self.assertEqual(self.stored(), [request['subtasks']])
        proposal = json.loads((self.plan / 'tasks/x' / request['subtasks']).read_text())
        self.assertEqual([t['id'] for t in proposal['tasks']], ['a', 'b'])
        # Nothing of the task changed yet: the scheduler makes the split.
        self.assertEqual(self.status('x'), 'FAIL')
        self.assertFalse((self.plan / 'tasks/x/sub').exists())

    def test_what_control_refuses_before_it_queues_anything(self):
        self.failed()
        self.task('m', status='PASS')
        (self.plan / 'tasks/m/merged').write_text('')
        self.task('r', status='RUNNING')
        self.live()
        (self.plan / 'decomposition.json').write_text(json.dumps({'version': 1, 'nodes': {}, 'limits': {
            'depth': 2, 'children': 2, 'nodes': 24}}))
        cases = (
            ('no subtasks', ('x', '--decide', 'split', '--reason', 'r', '--approved'), 2, '--subtasks FILE'),
            ('no reason', ('x', '--decide', 'split', '--subtasks', self.subtasks(), '--approved'), 2, '--reason'),
            ('no approval', ('x', '--decide', 'split', '--subtasks', self.subtasks(), '--reason', 'r'), 2, '--approved'),
            ('a model', ('x', '--decide', 'split', '--subtasks', self.subtasks(), '--dwarf', 'sol', '--reason', 'r',
                         '--approved'), 2, 'does not take --dwarf'),
            ('subtasks without a split', ('x', '--subtasks', self.subtasks()), 2, 'goes with --decide split'),
            ('a missing file', ('x', '--decide', 'split', '--subtasks', self.root / 'none.md', '--reason', 'r',
                                '--approved'), 2, 'not a readable file'),
            ('a merged task', ('m', '--decide', 'split', '--subtasks', self.subtasks(), '--reason', 'r', '--approved'),
             3, 'MERGED'),
            ('a running task', ('r', '--decide', 'split', '--subtasks', self.subtasks(), '--reason', 'r', '--approved'),
             3, 'RUNNING'),
            ('a file outside the task', ('x', '--decide', 'split', '--subtasks',
                                         self.subtasks(child('a'), child('b', files=['other.txt']), name='out.md'),
                                         '--reason', 'r', '--approved'), 3, "outside its parent's files"),
            ('one task', ('x', '--decide', 'split', '--subtasks',
                          self.subtasks(child('a', files=['a.txt', 'b.txt']), name='one.md'), '--reason', 'r', '--approved'),
             3, 'at least two'),
            ('past a limit', ('x', '--decide', 'split', '--subtasks',
                              self.subtasks(child('a'), child('b'), child('c', files=['b.txt']), name='three.md'),
                              '--reason', 'r', '--approved'), 3, 'the limit is 2 per split'),
        )
        for what, args, code, said in cases:
            with self.subTest(what):
                result = self.control('retry', self.plan, *args)
                self.assertEqual(result.returncode, code, result.stdout + result.stderr)
                self.assertIn(said, result.stderr)
        self.assertEqual(self.requests(), [])
        self.assertEqual(self.stored(), [])
        self.assertEqual(self.status('x'), 'FAIL')

    def run_beside(self, during):
        """A live scheduler with one other task held open while `during` runs."""
        self.task('held')
        (self.plan / 'hooks/held.1').write_text('waitfor "$plan/release"\n')
        proc = self.start()
        self.wait_for(lambda: (self.plan / 'tasks/held/calls').exists(), 'the held task to start')
        during()
        (self.plan / 'release').write_text('')
        proc.communicate(timeout=60)

    def test_the_scheduler_prepares_the_split_from_the_stored_subtasks(self):
        self.failed()
        seen = {}

        def during():
            result = self.split(decide='split=fresh')
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.wait_for(lambda: self.outcomes(), 'the outcome line')
            seen['stored'] = self.stored()

        self.run_beside(during)
        [line] = self.outcomes()
        self.assertEqual((line['task'], line['outcome']), ('x', 'applied'), line)
        self.assertIn('x prepared --decide split=fresh --reason two halves --approved', self.events())
        # The stand-in preparation leaves the proposal where the real one reads it; the request's copy is gone.
        self.assertEqual(seen['stored'], ['split.proposal.json'])
        self.assertEqual(self.requests(), [])

    def test_a_refused_split_leaves_no_subtasks_behind(self):
        self.failed()
        (self.plan / 'tasks/x/escalation.stop').write_text('3\tsol\n')      # the stand-in preparation exits 3 on it

        def during():
            self.assertEqual(self.split().returncode, 0)
            self.wait_for(lambda: self.outcomes(), 'the outcome line')

        self.run_beside(during)
        [line] = self.outcomes()
        self.assertEqual((line['task'], line['outcome']), ('x', 'refused'))
        self.assertIn('was not split', line['reason'])
        self.assertEqual(self.stored(), ['split.suggested'])
        self.assertEqual(self.status('x'), 'FAIL')

    def test_a_request_written_by_hand_without_subtasks_is_refused(self):
        self.failed()

        def during():
            (self.plan / 'control.requests').mkdir(exist_ok=True)
            for n, extra in enumerate((dict(), dict(subtasks='../../tasks.tsv'), dict(subtasks='split.request.1-1.json'))):
                (self.plan / 'control.requests' / ('%d-1.json' % (n + 1))).write_text(json.dumps(dict(
                    verb='retry', task='x', dwarf=None, at=0, actor='cli', decide='split', reason='r', approved=True, **extra)))
            self.wait_for(lambda: len(self.outcomes()) == 3, 'three outcome lines')

        self.run_beside(during)
        self.assertEqual([line['outcome'] for line in self.outcomes()], ['refused'] * 3)
        self.assertTrue((self.plan / 'tasks.tsv').exists())
        self.assertNotIn('x prepared', ' '.join(self.events()))


class WaitingRunTests(control_fixtures.Base):
    """A task that waits for its subtasks, while the rest of the plan is at work or as the run would end."""

    def split_task(self, parts, outcomes, name='x', plan=None):
        """`name` has a sub-plan with `parts` ({id: status}), and waits for those that have not merged."""
        if plan is None:
            self.task(name, outcomes=outcomes)
        root = (plan or self.plan) / 'tasks' / name
        sub = root / 'sub'
        for part, status in parts.items():
            (sub / 'tasks' / part).mkdir(parents=True)
            self.part(sub, part, status)
        (sub / 'tasks.tsv').write_text(''.join(f'{part}\t-\tlow\t{part}.txt\tsol\topus\tPart {part}\n' for part in parts))
        (sub / 'parent.json').write_text(json.dumps({'task': name}))
        waiting = ''.join(f'{part} {status}\n' for part, status in parts.items() if status != 'MERGED')
        (root / 'sub.waiting').write_text(waiting)
        return sub

    def part(self, sub, part, status):
        """What `forge control answer|retry|accept` in the sub-plan leaves: PENDING and prepared, or merged."""
        root = sub / 'tasks' / part
        if status == 'PENDING':
            (root / 'status').unlink(missing_ok=True)
            (root / 'retry.prepared').write_text('')
        else:
            (root / 'status').write_text(('PASS' if status == 'MERGED' else status) + '\n')
        if status == 'MERGED':
            (root / 'merged').write_text('')

    def calls_of(self, name='x'):
        path = self.plan / 'tasks' / name / 'calls'
        return int(path.read_text() or 0) if path.exists() else 0

    def held(self):
        self.task('held')
        (self.plan / 'hooks/held.1').write_text('waitfor "$plan/release"\n')

    def ended(self, proc, code):
        out = proc.communicate(timeout=60)[1]
        self.assertEqual(proc.returncode, code, out)
        return out

    def test_a_subtask_that_was_answered_goes_on_while_the_run_is_at_work(self):
        sub = self.split_task({'a': 'NEEDS_INPUT', 'b': 'MERGED'}, ('BLOCKED', 'PASS'))
        self.task('y', deps='x')
        self.held()
        proc = self.start()
        self.wait_for(lambda: self.calls_of() == 1 and self.status('x') == 'BLOCKED' and self.calls_of('held'), 'x to wait')
        time.sleep(1.3)                                      # a look round, with nothing answered
        self.assertEqual(self.calls_of(), 1)
        self.part(sub, 'a', 'PENDING')
        self.wait_for(lambda: self.status('y') == 'MERGED', 'the task behind x, with held still at work')
        self.assertEqual(self.calls_of(), 2)
        (self.plan / 'release').write_text('')
        out = self.ended(proc, 0)
        self.assertIn(f'forge: needs you: x/a NEEDS_INPUT (a question to answer) -> {sub}/tasks/a/needs_input.md\n', out)
        self.assertIn('forge: x goes on: x/a went on in its sub-plan\n', out)

    def test_two_levels_down_too(self):
        sub = self.split_task({'a': 'BLOCKED'}, ('BLOCKED', 'PASS'))
        deeper = self.split_task({'deep': 'FAIL', 'late': 'BLOCKED'}, (), name='a', plan=sub)
        self.held()
        proc = self.start()
        self.wait_for(lambda: self.calls_of() == 1 and self.status('x') == 'BLOCKED', 'x to wait')
        self.part(deeper, 'deep', 'MERGED')                  # a person took it as it is
        self.wait_for(lambda: self.status('x') == 'MERGED', 'x to go on')
        (self.plan / 'release').write_text('')
        self.assertIn('forge: x goes on: x/a/deep went on in its sub-plan\n', self.ended(proc, 0))

    def test_a_run_ends_when_nothing_moved_and_enters_a_task_once_for_each_move(self):
        sub = self.split_task({'a': 'FAIL', 'b': 'PENDING'}, ('BLOCKED', 'BLOCKED'))
        self.held()
        proc = self.start()
        self.wait_for(lambda: self.calls_of() == 1 and self.status('x') == 'BLOCKED', 'x to wait')
        self.part(sub, 'a', 'PENDING')
        self.wait_for(lambda: self.calls_of() == 2 and self.status('x') == 'BLOCKED', 'x to be entered again')
        time.sleep(1.3)                                      # it came to nothing: the same move is not tried for ever
        (self.plan / 'release').write_text('')
        self.ended(proc, 5)
        self.assertEqual(self.calls_of(), 2)

    def test_a_run_does_not_end_while_a_subtask_is_being_tried_again(self):
        sub = self.split_task({'a': 'FAIL'}, ('BLOCKED', 'PASS'))
        holder = subprocess.Popen([sys.executable, '-c', 'import sys; sys.stdin.read()'], stdin=subprocess.PIPE)
        self.addCleanup(lambda: holder.poll() is None and holder.kill())
        (sub / 'schedule.holder').write_text(json.dumps({'command': 'retry', 'pid': holder.pid, 'at': 0}))
        proc = self.start()                                  # nothing else is in the plan
        self.wait_for(lambda: self.calls_of() == 1 and self.status('x') == 'BLOCKED', 'x to wait')
        time.sleep(1.3)
        self.assertIsNone(proc.poll(), 'the run ended while a command was at work in the sub-plan')
        self.assertEqual(self.calls_of(), 1)
        self.part(sub, 'a', 'MERGED')
        holder.communicate()
        self.ended(proc, 0)
        self.assertEqual(self.status('x'), 'MERGED')


class HeldAboveTests(control_fixtures.Base):
    """The scheduler of a sub-plan, two splits down, while a person holds or stops the run that it is a part of: the
    control files are written in the run's own plan, and the run's scheduler waits for this one."""

    def setUp(self):
        super().setUp()
        self.run_dir = self.plan
        middle = self.run_dir / 'tasks/x/sub'
        self.plan = middle / 'tasks/a/sub'
        for name in ('outcomes', 'hooks', 'hold-merge', 'tasks'):
            (self.plan / name).mkdir(parents=True)
        for sub, task in ((middle, 'x'), (self.plan, 'a')):
            (sub / 'parent.json').write_text(json.dumps({'task': task}))
        (self.plan / 'wt_root').write_text(str(self.root))
        self.task('one')
        self.task('two')
        (self.plan / 'hooks/one.1').write_text('waitfor "$plan/release"\n')

    def above(self, pid):
        (self.run_dir / 'scheduler.live').write_text(json.dumps({'pid': pid, 'started': time.time()}))

    def begun(self, name, text=''):
        """`one` is at work and `two` waits for its place when the run is told to hold, or to stop."""
        self.above(os.getpid())
        proc = self.start(capacity=1)
        self.wait_for(lambda: any(line.startswith('one start') for line in self.events()), 'one to start')
        (self.run_dir / name).write_text(text)
        (self.plan / 'release').write_text('')
        return proc

    def test_a_drain_of_the_run_holds_its_subtasks_until_the_run_goes_on(self):
        proc = self.begun('drain')
        self.wait_for(lambda: self.status('one') == 'MERGED', 'one to finish')
        time.sleep(0.5)
        self.assertIsNone(proc.poll(), 'a drained scheduler must wait, not exit')
        self.assertEqual(self.status('two'), 'PENDING')
        (self.run_dir / 'drain').unlink()
        out = proc.communicate(timeout=60)[1]
        self.assertEqual((proc.returncode, self.status('two')), (0, 'MERGED'), out)
        self.assertIn(f'forge: drained — 1 task(s) waiting; forge control resume {self.run_dir} continues\n', out)

    def test_a_stop_of_the_run_lets_the_subtask_at_work_finish_and_starts_no_other(self):
        proc = self.begun('stop', 'graceful\n')
        out = proc.communicate(timeout=60)[1]
        self.assertEqual((proc.returncode, self.status('one'), self.status('two')), (130, 'MERGED', 'PENDING'), out)
        self.assertIn('stopped by forge control stop; 1 task(s) not started', out)
        self.assertTrue((self.run_dir / 'stop').exists(), 'it is the file of the scheduler above, which still reads it')

    def test_what_a_scheduler_that_was_killed_left_there_holds_nothing(self):
        gone = subprocess.Popen([sys.executable, '-c', 'pass'])
        gone.wait()
        self.above(gone.pid)
        for name, text in (('drain', ''), ('stop', 'now\n')):
            (self.run_dir / name).write_text(text)
        (self.plan / 'release').write_text('')
        proc = self.start(capacity=1)
        out = proc.communicate(timeout=60)[1]
        self.assertEqual((proc.returncode, self.status('one'), self.status('two')), (0, 'MERGED', 'MERGED'), out)


class BudgetTests(unittest.TestCase):
    """run_split_task on its own, with a stand-in for the script that it runs the sub-plan with."""

    def given(self, **files):
        """What a sub-plan's run is told, in a run that began with --retry-failed 1 and --infra-retries 3."""
        with tempfile.TemporaryDirectory() as tmp:
            plan = Path(tmp)
            sub = plan / 'tasks/x/sub'
            sub.mkdir(parents=True)
            for path, text in ((plan / 'repo', tmp), (plan / 'run_id', 'r'), (sub / 'run_id', 'r--x'), (sub / 'waves.tsv', '1'),
                               (sub / 'tasks.tsv', 'a\n'), (plan / 'self.sh', 'printf "%s " "$@" > "${2%/tasks/*}/told"\n'),
                               *((plan / name, value) for name, value in files.items())):
                path.write_text(text + '\n')
            script = ('note() { :; }; all_ids() { :; }; for lib in repos decompose; do source "$1/scripts/forge-lib-$lib.sh"; done; '
                      'git() { :; }; forge_git() { return 1; }; forge_decompose_py() { :; }; SELF="$2/self.sh"; '
                      'run_split_task "$2" x "$2/tasks/x" "$2" base 1')
            subprocess.run(['bash', '-c', script, 'bash', str(ROOT), tmp], timeout=60,
                           env=dict(os.environ, FORGE_TREE_CAP='4', FORGE_RUN_RETRY_FAILED='1', FORGE_RUN_INFRA_RETRIES='3'))
            return (plan / 'told').read_text().split()[2:]

    def test_the_subtasks_get_the_runs_budgets_as_they_are_when_they_begin(self):
        head = ['--no-forecast', '--max-parallel', '4']
        self.assertEqual(self.given(), [*head, '--retry-failed', '1', '--infra-retries', '3'])
        # The files that `forge control set` writes in a run at work.
        self.assertEqual(self.given(retry_budget='5', infra_budget='0'), [*head, '--retry-failed', '5'])


class NoRunTests(split_fixtures.SplitCase):
    def control(self, *args):
        return subprocess.run([sys.executable, str(CONTROL), *map(str, args)], capture_output=True, text=True,
                              env=self.env, cwd=self.repo, timeout=300)

    def test_with_no_run_going_the_split_is_made_now_and_the_next_run_runs_it(self):
        p, _ = self.stopped()
        before = self.calls()
        result = self.control('retry', p, 'd', '--decide', 'split', '--subtasks', self.subtasks(), '--reason',
                              split_fixtures.REASON, '--approved', '--json')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(json.loads(result.stdout), {'queued': False, 'prepared': True, 'split': True})
        self.assertEqual(self.calls(), before)
        self.assertEqual(self.children(p / 'tasks/d/sub'), ['a', 'b'])
        self.assertTrue((p / 'tasks/d/retry.prepared').exists())
        r = self.forge('run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.status(p, 'd'), 'MERGED')
        self.assertEqual(self.status(p, 'c'), 'MERGED')

    def test_show_has_the_limits_and_every_node_of_the_tree(self):
        p, _ = self.stopped()
        self.assertEqual(self.split(p, '--no-dispatch').returncode, 0)
        shown = json.loads(self.control('show', p, '--json').stdout)
        tree = shown['decomposition']
        self.assertEqual(tree['limits'], {'depth': 2, 'children': 6, 'nodes': 24, 'frozen': True})
        self.assertEqual([(n['id'], n['level'], n['decision']) for n in tree['nodes']],
                         [('d', 0, 'split'), ('d/a', 1, 'atomic'), ('d/b', 1, 'atomic'), ('c', 0, 'atomic')])
        sub_plan = str((p / 'tasks/d/sub').resolve())   # forge prints the real path: macOS's /var is /private/var
        self.assertEqual(tree['nodes'][1]['plan'], sub_plan)
        text = self.control('show', p).stdout
        self.assertIn('decomposition limits: depth 2', text)
        self.assertIn('[split into 2]', text)
        self.assertIn(sub_plan, text)
        # A subtask is a task of its own plan: its controls are that plan's.
        sub = json.loads(self.control('show', p / 'tasks/d/sub', '--json').stdout)
        self.assertEqual(sorted(sub['tasks']), ['a', 'b'])
        result = self.control('pin', p / 'tasks/d/sub', 'a', 'opus')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_a_subtask_prepared_with_no_run_going_names_the_run_it_is_part_of(self):
        p, _ = self.stopped(more={'a.qa.1': {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] a.txt:1 — wrong'}})
        self.split(p)
        sub, root = p / 'tasks/d/sub', p.resolve()
        self.assertEqual(self.status(sub, 'a'), 'FAIL')
        said = self.control('retry', sub, 'a')
        self.assertEqual(said.returncode, 0, said.stdout + said.stderr)
        self.assertIn(f'forge handoff resume {root} goes on with the run it is part of', said.stdout)
        (sub / 'tasks/a/needs_input.md').write_text('Which one?\n')
        (sub / 'tasks/a/status').write_text('NEEDS_INPUT\n')
        (p / 'scheduler.live').write_text(json.dumps({'pid': os.getpid(), 'started': 0}))
        said = self.control('retry', sub, 'a', '--answer', 'The first.')
        self.assertEqual(said.returncode, 0, said.stdout + said.stderr)
        self.assertIn(f'the run of {root} goes on with it by itself', said.stdout)

    def test_a_plan_with_no_split_shows_only_its_limits(self):
        p = self.planned()
        text = self.control('show', p).stdout
        self.assertIn('decomposition limits: depth 2', text)
        self.assertNotIn('subtasks (', text)


if __name__ == '__main__':
    unittest.main()
