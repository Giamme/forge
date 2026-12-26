"""Where each task of a run is (RunDetail's task.now and task.waiting, run.scheduler), the checks its agents ran
(/tasks/<id>/checks, /executions/<name>/checks) and the environment problems they met (/environment)."""
import json
import os
import shlex
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch

from forge_ui import control, reader, server, transcripts
import run_fixture as F

BRIEF = '''Read forge run dirs into plain dicts.

## Acceptance criteria

- `python3 -m unittest tests.test_reader` passes.
- `npm run lint` is clean.
'''


def jsonl(*values):
    return ''.join(json.dumps(v) + '\n' for v in values)


def codex_command(ident, command, output, code):
    return jsonl({'type': 'item.started', 'item': {'id': ident, 'type': 'command_execution', 'command': command, 'status': 'in_progress'}},
                 {'type': 'item.completed', 'item': {'id': ident, 'type': 'command_execution', 'command': command,
                                                     'aggregated_output': output, 'exit_code': code,
                                                     'status': 'completed' if code == 0 else 'failed'}})


class Base(unittest.TestCase):
    def setUp(self):
        transcripts._CACHE.clear()
        transcripts._LIVE.clear()
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)


class Now(Base):
    """A running task says which agent is at work, the call it is making and since when, and when its log last moved."""

    def setUp(self):
        super().setUp()
        self.plan = F.make_plan(self.base)
        self.log = self.plan / 'tasks/graph/qa.log'
        stream = (F.TRANSCRIPTS / 'claude-stream.jsonl').read_text().splitlines(keepends=True)
        self.log.write_text(''.join(stream[:3]))                 # Bash called, no result yet
        os.utime(self.log, (F.T0 + 2000, F.T0 + 2000))

    def graph(self):
        return next(t for t in reader.detail(self.plan)['tasks'] if t['id'] == 'graph')

    def test_a_call_on_the_logs_last_line_started_when_the_log_last_moved(self):
        self.assertEqual(self.graph()['now'], {
            'role': 'qa', 'execution': F.GRAPH_QA, 'attempt': 1, 'phase': 'model', 'phase_started': F.T0 + 1715.0,
            'started': F.T0 + 1710.0, 'last_output_at': F.T0 + 2000,
            'call': {'kind': 'command', 'command': 'python3 -m unittest tests.test_reader', 'tool': 'Bash',
                     'started': F.T0 + 2000, 'check': 'test'}})

    def test_the_clock_says_when_the_call_started(self):
        lines = self.log.read_text().splitlines(keepends=True)
        start = len(''.join(lines).encode())
        (self.plan / 'tasks/graph/qa.clock').write_text(f'{F.T0 + 1711} 0\n{F.T0 + 1830} {start}\n')
        self.assertEqual(self.graph()['now']['call']['started'], F.T0 + 1830)

    def test_between_calls_there_is_no_call_and_a_task_not_running_has_no_now(self):
        stream = (F.TRANSCRIPTS / 'claude-stream.jsonl').read_text().splitlines(keepends=True)
        self.log.write_text(''.join(stream[:4]))                 # the Bash call was answered
        self.assertIsNone(self.graph()['now']['call'])
        self.assertIsNone(next(t for t in reader.detail(self.plan)['tasks'] if t['id'] == 'reader')['now'])


class Rows(Base):
    GONE = 2 ** 22 + 12345                                               # above any pid this machine hands out

    def plan(self, rows, live=True, **files):
        plan = self.base / 'plan'
        F.write(plan / 'run_id', 'wait\n')
        F.write(plan / 'tasks.tsv', ''.join('\t'.join([ident, deps, 'low', paths, 'luna', 'opus', ident]) + '\n'
                                            for ident, deps, paths, _ in rows))
        for ident, _, _, status in rows:
            F.write(plan / f'tasks/{ident}/status', status + '\n')
        if live:
            F.write(plan / 'scheduler.live', {'pid': os.getpid()})       # this process: alive
        for name, value in files.items():
            F.write(plan / name.replace('__', '/').replace('_dot_', '.'), value)
        return {t['id']: t['waiting'] for t in reader.detail(plan)['tasks']}, reader.detail(plan)['scheduler']


class Waiting(Rows):
    """Why a task that is not running is not: the run dir's state, as the scheduler reads it."""

    ROWS = [('t1', '-', 'ui/app.js', 'RUNNING'),
            ('t2', 't1', 'ui/a.css', 'PENDING'),                         # waits on t1
            ('t3', '-', 'ui', 'PENDING'),                                # shares files with t1
            ('t4', '-', 'docs/x.md', 'PENDING'),                         # nothing holds it
            ('t5', '-', 'docs/y.md', 'FAIL'),
            ('t6', 't5', 'docs/z.md', 'PENDING')]                        # waits on a task that stopped

    def test_each_reason_a_live_run_holds_a_task(self):
        waiting, scheduler = self.plan(self.ROWS)
        self.assertEqual(waiting, {'t1': None, 't2': {'kind': 'deps', 'on': ['t1'], 'stopped': []},
                                   't3': {'kind': 'overlap', 'on': ['t1']}, 't4': {'kind': 'next'}, 't5': None,
                                   't6': {'kind': 'deps', 'on': ['t5'], 'stopped': ['t5']}})
        self.assertEqual(scheduler, {'live': True, 'drained': False, 'stopping': None, 'pauses': [], 'max_parallel': None,
                                     'stale': []})
        self.assertEqual(self.plan(self.ROWS, max_parallel='1\n')[0]['t4'], {'kind': 'slot', 'running': 1, 'max_parallel': 1})
        self.assertEqual(self.plan(self.ROWS, drain='')[0]['t4'], {'kind': 'drained'})
        self.assertEqual(self.plan(self.ROWS, stop='graceful\n')[0]['t4'], {'kind': 'stopping', 'mode': 'graceful'})

    def test_an_infrastructure_pause_holds_its_tasks_with_its_countdown(self):
        pause = {'scope': 'model:codex/gpt-6', 'class': 'rate_limit', 'harness': 'codex', 'model': 'gpt-6', 'tasks': ['t4'],
                 'cycle': 2, 'until': F.T0 + 90, 'exhausted': False}
        waiting, scheduler = self.plan(self.ROWS, infra_dot_paused={'scopes': [pause]})
        # an old pause has none of the keys since added: they read as no, nothing and nothing
        added = dict(needs_you=False, hint=None, reset_at=None)
        self.assertEqual(waiting['t4'], dict(pause, kind='infra', **added))
        self.assertEqual(scheduler['pauses'], [dict(pause, **added)])

    def test_a_task_the_retry_policy_stopped_says_so_even_with_no_scheduler(self):
        files = {'tasks__t5__escalation_dot_stop': '3\tsol:xhigh\n', 'tasks__t5__split_dot_suggested': 'Split the parser from the writer.\n'}
        waiting, scheduler = self.plan(self.ROWS, live=False, **files)
        self.assertEqual(waiting['t5'], {'kind': 'escalation', 'attempts': 3, 'model': 'sol:xhigh', 'split': 'Split the parser from the writer.'})
        self.assertEqual([k for k, v in waiting.items() if v], ['t5'])          # nothing else waits on a scheduler that is gone
        self.assertFalse(scheduler['live'])

    def test_a_dead_scheduler_is_not_live(self):
        _, scheduler = self.plan(self.ROWS, live=False, scheduler_dot_live={'pid': self.GONE})
        self.assertFalse(scheduler['live'])

    def statuses(self):
        return {t['id']: t['status'] for t in reader.detail(self.base / 'plan')['tasks']}

    def test_a_task_a_dead_scheduler_left_running_reads_as_stopped(self):
        # #229: SIGKILL left t1 RUNNING and scheduler.live naming a pid that is gone.
        waiting, scheduler = self.plan(self.ROWS, live=False, scheduler_dot_live={'pid': self.GONE},
                                       schedule_dot_holder={'pid': self.GONE, 'command': 'run', 'at': F.T0})
        plan = self.base / 'plan'
        self.assertEqual(self.statuses()['t1'], 'INTERRUPTED')
        self.assertEqual(waiting['t1'], {'kind': 'stale', 'status': 'RUNNING',
                                         'command': 'forge handoff resume ' + shlex.quote(str(plan.resolve()))})
        self.assertEqual((scheduler['live'], scheduler['stale']), (False, ['t1']))
        summary = reader.summarize(plan, 'plan')
        self.assertEqual(summary['counts'].get('RUNNING'), None)
        self.assertEqual(summary['counts']['INTERRUPTED'], 1)
        self.assertNotIn('stale', next(t for t in reader.detail(plan)['tasks'] if t['id'] == 't1'))
        self.assertEqual((plan / 'tasks/t1/status').read_text(), 'RUNNING\n')     # the reader writes nothing

    def test_a_live_scheduler_or_a_dispatching_lock_holder_keeps_it_running(self):
        self.plan(self.ROWS)                                                           # scheduler.live: this process
        self.assertEqual(self.statuses()['t1'], 'RUNNING')
        # A run that is starting: the lock is held, its scheduler has not written scheduler.live yet (or an
        # earlier one's names a dead pid). No flicker.
        self.plan(self.ROWS, live=False, scheduler_dot_live={'pid': self.GONE},
                  schedule_dot_holder={'pid': os.getpid(), 'command': 'run', 'at': F.T0})
        self.assertEqual(self.statuses()['t1'], 'RUNNING')
        # `forge-parallel.sh retry` dispatches with no scheduler at all.
        (self.base / 'plan' / 'scheduler.live').unlink()
        self.plan(self.ROWS, live=False, schedule_dot_holder={'pid': os.getpid(), 'command': 'retry', 'at': F.T0})
        self.assertEqual(self.statuses()['t1'], 'RUNNING')

    def test_a_lock_holder_that_runs_no_tasks_does_not_keep_it_running(self):
        self.plan(self.ROWS, live=False, scheduler_dot_live={'pid': self.GONE},
                  schedule_dot_holder={'pid': os.getpid(), 'command': 'integrate', 'at': F.T0})
        self.assertEqual(self.statuses()['t1'], 'INTERRUPTED')

    def test_a_run_dir_with_no_record_of_its_process_is_left_as_it_reads(self):
        self.plan(self.ROWS, live=False)
        self.assertEqual(self.statuses()['t1'], 'RUNNING')

    def test_another_program_with_a_dead_schedulers_number_does_not_keep_it_running(self):
        # The computer restarted: this process has the pid the files name, and is not the one they mean.
        gone = {'pid': os.getpid(), 'id': 'an-earlier-boot:1'}
        waiting, scheduler = self.plan(self.ROWS, live=False, scheduler_dot_live=gone,
                                       schedule_dot_holder=dict(gone, command='run', at=F.T0))
        self.assertEqual((scheduler['live'], scheduler['stale'], waiting['t1']['kind']), (False, ['t1'], 'stale'))
        self.assertNotIn('at_work', reader.summarize(self.base / 'plan'))

    @unittest.skipIf(os.name == 'nt', 'a computer with Windows has one list of processes')
    def test_a_run_at_work_reads_so_from_an_agents_sandbox(self):
        """Codex and Claude Code can run an agent's commands with a list of processes of their own: `forge runs` told of a run at
        work that it was interrupted, as its number is in no such list. The lock that it holds tells it there."""
        outside = {'pid': self.GONE, 'id': 'this-boot:1', 'space': 'pid:[1]'}
        proc = reader.forge_proc
        with patch.object(proc, 'process_space', lambda: 'pid:[2]'), patch.object(proc, '_boot', lambda: 'this-boot'):
            for held in (True, False):
                F.write(self.base / 'plan/schedule.lock', '')
                with open(self.base / 'plan/schedule.lock', 'r+') as lock:
                    if held:
                        reader.forge_flock.take(lock)
                    _, scheduler = self.plan(self.ROWS, live=False, scheduler_dot_live=outside,
                                             schedule_dot_holder=dict(outside, command='run', at=F.T0))
                    self.assertEqual((scheduler['live'], self.statuses()['t1']), (held, 'RUNNING' if held else 'INTERRUPTED'))
                    self.assertEqual(control._scheduler_live(self.base / 'plan'), held)


class AtWork(Rows):
    """What forge does with a run now, how the last command started on its own ended, and why a task stopped."""
    ROWS = [('t1', '-', 'a.py', 'MERGED'), ('t2', '-', 'b.py', 'FAIL')]

    def detail(self, rows=None, **files):
        self.plan(rows or self.ROWS, live=False, **files)
        return reader.detail(self.base / 'plan')

    def test_the_command_at_work_is_told_in_the_list_and_in_the_run(self):
        me = {'pid': os.getpid(), 'id': reader.forge_proc.process_identity(os.getpid())}
        data = self.detail(schedule_dot_holder=dict(me, command='review', at=F.T0))
        self.assertEqual(data['at_work'], {'command': 'review', 'at': F.T0})
        self.assertEqual(reader.summarize(self.base / 'plan')['at_work'], data['at_work'])
        # `run` holds the lock until after its scheduler ended, for the checks; the scheduler alone is enough too.
        F.write(self.base / 'plan/schedule.holder', {'pid': self.GONE, 'command': 'run', 'at': F.T0})
        F.write(self.base / 'plan/scheduler.live', dict(me, started=F.T0 + 5))
        self.assertEqual(reader.summarize(self.base / 'plan')['at_work'], {'command': 'run', 'at': F.T0 + 5})
        F.write(self.base / 'plan/scheduler.live', {'pid': self.GONE})
        self.assertNotIn('at_work', reader.summarize(self.base / 'plan'))

    def test_the_newest_launch_and_what_it_said_when_it_failed(self):
        self.assertIsNone(self.detail()['launch'])
        said = '\x1b[31mforge: review: no reviewer\x1b[0m\n\n{"type": "system"}\nuse --qa SPEC\n'
        files = {'run-1760600000_dot_log': 'a run\n', 'run-1760600000_dot_done': '5\n',
                 'review-1760601000_dot_log': said, 'review-1760601000_dot_done': '2\n'}
        launch = self.detail(**files)['launch']
        self.assertEqual({k: v for k, v in launch.items() if k != 'ended'}, {
            'command': 'review', 'at': 1760601000, 'exit': 2, 'said': 'forge: review: no reviewer\nuse --qa SPEC'})
        self.assertAlmostEqual(launch['ended'], (self.base / 'plan/review-1760601000.done').stat().st_mtime)
        F.write(self.base / 'plan/review-1760601000.done', '0\n')
        self.assertIsNone(reader.detail(self.base / 'plan')['launch']['said'])            # it went well

    def test_a_launch_still_at_work_says_nothing_yet_and_one_that_died_its_last_words(self):
        log = {'resume-1760602000_dot_log': 'forge: 3 tasks\n'}
        working = self.detail(schedule_dot_holder={'pid': os.getpid(), 'command': 'run', 'at': F.T0}, **log)['launch']
        self.assertEqual(working, {'command': 'resume', 'at': 1760602000, 'ended': None, 'exit': None, 'said': None})
        died = self.detail(schedule_dot_holder={'pid': self.GONE, 'command': 'run', 'at': F.T0}, **log)['launch']
        self.assertEqual((died['ended'], died['exit'], died['said']), (None, None, 'forge: 3 tasks'))

    def test_a_command_started_a_moment_ago_is_at_work_before_it_says_so(self):
        plan = self.base / 'plan'
        now = int(time.time())
        rows = [('t1', '-', 'a.py', 'PENDING')]
        self.assertEqual(self.detail(rows, **{f'run-{now}_dot_log': ''})['at_work'], {'command': 'run', 'at': float(now)})
        self.assertEqual(reader.summarize(plan)['at_work'], {'command': 'run', 'at': float(now)})
        F.write(plan / f'resume-{now + 1}.log', '')                                             # the newest one tells
        with patch.object(reader.time, 'time', lambda: now + 1.5):
            self.assertEqual(reader.summarize(plan)['at_work'], {'command': 'run', 'at': now + 1.0})
        with patch.object(reader.time, 'time', lambda: now + 1 + reader._START_S):               # it never began
            self.assertNotIn('at_work', reader.summarize(plan))
        F.write(plan / f'resume-{now + 1}.done', '2\n')                                        # it ended
        with patch.object(reader.time, 'time', lambda: now + 1.5):
            self.assertNotIn('at_work', reader.summarize(plan))
        F.write(plan / f'review-{now + 2}.log', '')                                             # it began, and is gone
        F.write(plan / 'schedule.holder', {'pid': self.GONE, 'command': 'review', 'at': now + 2.4})
        with patch.object(reader.time, 'time', lambda: now + 3):
            self.assertNotIn('at_work', reader.summarize(plan))

    def review_state(self):
        review = reader.detail(self.base / 'plan')['final_review']
        return review['state'], reader.execution_detail(self.base / 'plan', review['execution'])['state']

    def test_a_final_review_nothing_works_on_any_more_is_cut_off(self):
        name, qa = 'final-review-1760603000-4343', 'qa-' + F.uid(51)
        self.detail(**{f'{name}__qa.input': 'Review it.\n', f'{name}__review.meta': 'spec=opus\n'})
        plan = self.base / 'plan'
        F.execution(plan / name, qa, 3010.0)                                                   # it has no end
        self.assertEqual(self.review_state(), ('running', 'running'))                           # the dir names no process: left as it reads
        F.write(plan / 'schedule.holder', {'pid': os.getpid(), 'command': 'review', 'at': F.T0 + 3000.4})
        self.assertEqual(self.review_state(), ('running', 'running'))                           # the second its dir is named after
        F.write(plan / 'schedule.holder', {'pid': self.GONE, 'command': 'review', 'at': F.T0 + 2999.0})
        self.assertEqual(self.review_state(), ('orphaned', 'orphaned'))
        F.write(plan / 'schedule.holder', {'pid': os.getpid(), 'command': 'verify', 'at': F.T0 + 3500.0})
        self.assertEqual(self.review_state(), ('orphaned', 'orphaned'))                         # another command came after it

    def test_checks_that_were_stopped_say_so(self):
        plan, name = self.base / 'plan', 'verification-' + F.uid(2)
        held = {'pid': os.getpid(), 'command': 'verify', 'at': F.T0 + 1000}
        said = lambda data: (data['verification']['state'], data['verification']['status'], data['verification_status'])
        self.detail(verification_dot_log='test 1 ok\n', schedule_dot_holder=held)
        F.execution(plan, name, 1250.0)
        self.assertEqual(said(reader.detail(plan))[:2], ('running', 'RUNNING'))
        F.write(plan / 'schedule.holder', dict(held, pid=self.GONE))                            # killed: it wrote no word and no end
        data = reader.detail(plan)
        self.assertEqual(said(data), ('done', 'INTERRUPTED', 'INTERRUPTED'))
        self.assertEqual([item['state'] for item in data['timeline']['verifications']], ['orphaned'])
        F.execution(plan, name, 1250.0, 1290.0)                                                 # a TERM in bash's hand: it ended, with no word
        self.assertEqual(said(reader.detail(plan)), ('done', 'INTERRUPTED', 'INTERRUPTED'))
        F.write(plan / 'verification.status', 'PASS\n')
        self.assertEqual(said(reader.detail(plan)), ('done', 'PASS', 'PASS'))
        # One that ends while the run is read has its word by the time it is looked for.
        (plan / 'verification.status').unlink()
        ends = lambda real: lambda *args: (F.write(plan / 'verification.status', 'PASS\n'), real(*args))[1]
        with patch.object(reader, '_run_execs', ends(reader._run_execs)):
            self.assertEqual(reader.detail(plan)['verification']['status'], 'PASS')

    def test_why_a_task_stopped(self):
        plan = self.base / 'plan'
        rows = [('t1', '-', 'a.py', 'CONFLICT'), ('t2', '-', 'b.py', 'FAIL'), ('t3', '-', 'c.py', 'ERROR'), ('t4', '-', 'd.py', 'FAIL')]
        here = str(plan / 'tasks/t3')
        data = self.detail(rows, **{
            'tasks__t1__conflict_dot_files': 'src/a.py\nsrc/b.py\n', 'tasks__t2__noretry': '', 'tasks__t2__changes_dot_diff': '',
            'tasks__t2__qa_dot_last': 'The dwarf produced no changes at all.\n',
            'tasks__t2__dwarf_dot_last': '## Result\n\n`b.py` has it already.\n',
            'tasks__t3__task_dot_out': f'forge: t3: dwarf dispatch failed \u2014 see {here}/dwarf.out\n',
            'tasks__t3__dwarf_dot_out': f'role=dwarf\nforge: claude exited 134 \u2014 see {here}/dwarf.log\n',
            'tasks__t3__dwarf_dot_log': '{"type": "system"}\nError: out of memory\n'})
        stopped = {t['id']: t.get('stopped') for t in data['tasks']}
        self.assertEqual(stopped, {'t1': {'why': 'conflict', 'files': ['src/a.py', 'src/b.py'], 'tried': False}, 't2': {'why': 'empty', 'said': 'b.py has it already.'},
                                   't3': {'why': 'error', 'said': 'Error: out of memory'}, 't4': None})
        self.assertNotIn('stopped', data['tasks'][3])
        F.write(plan / 'tasks/t2/changes.diff', 'diff --git a/b.py b/b.py\n')                   # its work is as it was before
        F.write(plan / 'tasks/t2/qa.last', 'The retry changed nothing: the diff is byte-identical to the previous attempt.\n')
        self.assertEqual(reader.detail(plan)['tasks'][1]['stopped'], {'why': 'same', 'said': 'b.py has it already.'})
        F.write(plan / 'tasks/t2/dwarf.last', '`b.py` has it already. Do you want a second one?\n')
        self.assertEqual(reader.detail(plan)['tasks'][1]['stopped'], {'why': 'same', 'said': 'b.py has it already. Do you want a second one?',
                                                                      'asks': 'Do you want a second one?'})
        F.write(plan / 'tasks/t2/qa.last', 'The script produced no changes.\n')                 # no model worked on it
        self.assertIsNone(reader.detail(plan)['tasks'][1]['stopped']['said'])
        F.write(plan / 'tasks/t1/remerge.d/dwarf.cmd', 'claude\n')                             # its retry conflicted too
        self.assertIs(reader.detail(plan)['tasks'][0]['stopped']['tried'], True)
        (plan / 'tasks/t3/dwarf.log').unlink()                                               # the last word that is left
        (plan / 'tasks/t3/dwarf.out').unlink()
        self.assertEqual(reader.detail(plan)['tasks'][2]['stopped']['said'], 'forge: t3: dwarf dispatch failed')
        F.write(plan / 'tasks/t3/task.out', f'forge: t3: git could not take up its changes \u2014 see {here}/changes.out\n')
        F.write(plan / 'tasks/t3/changes.out', "error: 'made/' does not have a commit checked out\nfatal: adding files failed\n")
        self.assertEqual(reader.detail(plan)['tasks'][2]['stopped']['said'], "error: 'made/' does not have a commit checked out")

    def test_a_task_that_asked_in_place_of_working_says_what_it_left(self):
        plan, asked = self.base / 'plan', 'The implementer asked:\n\nDollars, or euros?\n'
        [task] = self.detail([('t1', '-', 'a.py', 'NEEDS_INPUT')], tasks__t1__needs_input_dot_md=asked, tasks__t1__changes_dot_diff='')['tasks']
        self.assertEqual(task['stopped'], {'why': 'empty', 'said': None})
        for name in ('changes.diff', 'changes.prev.diff'):
            F.write(plan / 'tasks/t1' / name, 'diff --git a/a.py b/a.py\n')                   # it left what the try before had
        self.assertEqual(reader.detail(plan)['tasks'][0]['stopped'], {'why': 'same', 'said': None})
        F.write(plan / 'tasks/t1/changes.diff', 'diff --git a/a.py b/a.py\n+1\n')
        self.assertNotIn('stopped', reader.detail(plan)['tasks'][0])

    def test_a_task_taken_as_done_with_no_change_says_so(self):
        rows = [('t1', '-', 'a.py', 'MERGED'), ('t2', '-', 'b.py', 'MERGED')]
        tasks = self.detail(rows, tasks__t1__accepted_dot_by='task=t1\nstatus=FAIL\nreason=it is there\nchange=none\n',
                            tasks__t2__accepted_dot_by='task=t2\nstatus=FAIL\nreason=fine\n')['tasks']
        self.assertEqual([(t['accepted'], t.get('unchanged')) for t in tasks], [(True, True), (True, None)])

    def test_a_merge_that_came_later_is_no_try_of_its_own(self):
        rows = [('t1', '-', 'a.py', 'MERGED'), ('t2', '-', 'b.py', 'MERGED')]
        accepted = F.tsv([(10, 1, 'FAIL', '', 'opus'), (20, 2, 'INFRA', 'network', 'opus'), (30, 2, 'FAIL', '', 'opus'), (40, 2, 'MERGED', '', 'opus')])
        tasks = self.detail(rows, tasks__t1__attempts_dot_tsv=accepted,
                            tasks__t2__attempts_dot_tsv=F.tsv([(10, 1, 'FAIL', '', 'opus'), (20, 2, 'MERGED', '', 'opus')]))['tasks']
        self.assertEqual([(t['attempts_total'], len(t['attempts'])) for t in tasks], [(2, 4), (2, 2)])

    def test_tries_are_counted_as_the_cap_counts_them(self):   # forge-route.py attempts_spent
        rows = F.tsv([(10, 1, 'STALE', '', 'opus'), (20, 1, 'UNKNOWN', '', 'opus'), (30, 1, 'PASS', '', 'opus')])
        tasks = self.detail([('t1', '-', 'a.py', 'MERGED')], tasks__t1__attempts_dot_tsv=rows)['tasks']
        self.assertEqual([(t['attempts_total'], len(t['attempts'])) for t in tasks], [(2, 3)])

    def test_a_merge_that_git_did_not_make_says_why(self):
        rows = [('t1', '-', 'a.py', 'CONFLICT')]
        said = 'error: gpg failed to sign the data\nfatal: failed to write commit object\n'
        stopped = self.detail(rows, tasks__t1__conflict_dot_files='', tasks__t1__merge_dot_out=said)['tasks'][0]['stopped']
        self.assertEqual(stopped, {'why': 'conflict', 'files': [], 'tried': False, 'said': 'error: gpg failed to sign the data'})
        F.write(self.base / 'plan/tasks/t1/conflict.files', 'a.py\n')                         # one that collides tells its files
        self.assertNotIn('said', reader.detail(self.base / 'plan')['tasks'][0]['stopped'])

    def test_the_sessions_of_a_merges_retry_are_the_tasks_own(self):
        rows = [('t1', '-', 'a.py', 'MERGED')]
        self.detail(rows)
        plan, owner = self.base / 'plan', self.base / 'plan/tasks/t1'
        spec = ('sonnet', 'medium', 'claude')
        task, dwarf, fixes, reads = (F.uid(n) for n in (1, 2, 3, 4))
        F.execution(owner, f'task-{task}', 0, 100)
        F.execution(owner, f'dwarf-{dwarf}', 10, 60, parent=f'task-{task}', spec=spec, last='done')
        merge = owner / 'remerge.d'
        F.execution(merge, f'dwarf-{fixes}', 500, 520, spec=spec, last='done')
        F.execution(merge, f'qa-{reads}', 520, 540, spec=('opus', 'high', 'claude'), last='VERDICT: PASS\n')
        found = {item['id']: item.get('purpose') for item in reader.detail(plan)['tasks'][0]['executions']}
        self.assertEqual(found, {f'task-{task}': None, f'dwarf-{dwarf}': None, f'dwarf-{fixes}': 'merge', f'qa-{reads}': 'merge'})
        self.assertNotIn('purpose', next(i for i in reader.detail(plan)['tasks'][0]['executions'] if i['id'] == f'dwarf-{dwarf}'))
        # At work: the task says so, and one step of the two runs.
        F.write(owner / 'status', 'RUNNING\n')
        F.execution(merge, f'qa-{reads}', 520)
        now = reader.detail(plan)['tasks'][0]['now']
        self.assertEqual((now['role'], now['execution'], now['purpose']), ('qa', f'qa-{reads}', 'merge'))
        # Its transcript is read from the merge's own folder.
        catalog = reader.Catalog(plans=[plan], registry=False)
        transcript = server.api_get(catalog, f'/api/runs/{reader.run_key(plan)}/executions/dwarf-{fixes}/transcript')
        self.assertEqual((transcript['execution'], transcript['role']), (f'dwarf-{fixes}', 'dwarf'))

    def test_how_an_integrate_went(self):
        name = 'integrate-1760601800-77'
        data = self.detail(integration_dot_base='a' * 40 + '\n', **{
            name + '__integrate_dot_result': 'state=conflict\nbranch=main\nparent=' + 'b' * 40 + '\nat=1760601801\n',
            name + '__conflict_dot_files': 'src/a.py\n'})
        entry = data['integration']['integrations'][0]
        self.assertEqual((entry['state'], entry['branch'], entry['commit'], entry['conflicts']), ('conflict', 'main', None, ['src/a.py']))
        F.write(self.base / 'plan' / name / 'integrate.result', 'state=merged\nbranch=main\ncommit=' + 'c' * 40 + '\n')
        entry = reader.detail(self.base / 'plan')['integration']['integrations'][0]
        self.assertEqual((entry['state'], entry['commit'], entry['checks']), ('merged', 'c' * 40, None))

    def test_the_checks_of_the_last_integrate_are_told_as_the_runs_own_are(self):
        first, last = 'integrate-1760601800-77', 'integrate-1760601900-78'
        self.detail(integration_dot_base='a' * 40 + '\n')
        plan = self.base / 'plan'
        for name, at in ((first, 1760601801), (last, 1760601901)):
            F.write(plan / name / 'integrate.result', f'state=checks\nbranch=main\nat={at}\n')
            F.write(plan / name / 'verification.command', 'make test\n')
            F.write(plan / name / 'verification.log', 'FAILED test_cart: the total is off by one\n')
            F.write(plan / name / 'verification.runs.tsv', '1\tinitial\t1\t0\t2.5\tverification.run-1.log\n')
            F.write(plan / name / 'verification.status', 'FAIL\n')
        data = reader.detail(plan)
        newest, older = data['integration']['integrations']
        self.assertEqual((newest['name'], newest['state'], newest['verification_status']), (last, 'checks', 'FAIL'))
        checks = newest['checks']
        self.assertEqual((checks['status'], checks['command'], checks['mode'], checks['lanes'], checks['failing']), ('FAIL', 'make test', 'single', None, []))
        self.assertEqual(checks['log_tail'].splitlines(), ['FAILED test_cart: the total is off by one'])
        self.assertEqual([(run['kind'], run['exit']) for run in checks['runs']], [('initial', 1)])
        # What an older try met is not what holds the run now, and the run's own checks are another thing.
        self.assertIsNone(older['checks'])
        self.assertIsNone(data['verification'])
        # The failing tests of its lanes.
        F.write(plan / last / 'verification.lanes.json', json.dumps({'lanes': [{'name': 'unit', 'command': 'make unit', 'state': 'fail', 'exit': 1, 'runs': [],
                                                                                'tests': {'fail': 1, 'failing': [{'name': 'cart.test_total', 'message': 'off by one'}]}}]}))
        checks = reader.detail(plan)['integration']['integrations'][0]['checks']
        self.assertEqual((checks['mode'], [(test['name'], test['lane']) for test in checks['failing']]), ('lanes', [('cart.test_total', 'unit')]))


class Checks(Base):
    def setUp(self):
        super().setUp()
        self.plan = F.make_plan(self.base)
        F.write(self.plan / 'tasks/reader/prompt.md', BRIEF)
        self.catalog = reader.Catalog(plans=[self.plan], registry=False)
        self.key = reader.run_key(self.plan)

    def get(self, path):
        return server.api_get(self.catalog, f'/api/runs/{self.key}' + path)

    def test_a_tasks_checks_attempt_by_attempt_against_its_acceptance_criteria(self):
        data = self.get('/tasks/reader/checks')
        self.assertEqual(data['criteria'], [{'command': 'python3 -m unittest tests.test_reader', 'kind': 'test'},
                                            {'command': 'npm run lint', 'kind': 'lint'}])
        first, second = data['attempts']
        self.assertEqual([(r['role'], [(c['command'], c['exit'], c['failed']) for c in r['checks']]) for r in first['executions']], [
            ('dwarf', [('python3 -m unittest -q', 1, True)]),
            ('qa', [('python3 -m unittest tests.test_reader', None, True)])])
        self.assertEqual([(c['command'], c['status'], c['by']) for c in first['criteria']], [
            ('python3 -m unittest tests.test_reader', 'ran', {'execution': F.READER_QA1, 'role': 'qa', 'index': 1}),
            ('npm run lint', 'missing', None)])
        self.assertEqual((second['attempt'], [c['status'] for c in second['criteria']]), (2, ['missing', 'missing']))
        self.assertIsNone(self.get('/tasks/nope/checks'))

    def test_an_executions_checks_and_the_roles_that_have_none(self):
        data = self.get(f'/executions/{F.READER_DWARF1}/checks')
        self.assertEqual((data['role'], data['attempt'], data['harness'], data['call']), ('dwarf', 1, 'codex', None))
        self.assertEqual([(c['index'], c['kind']) for c in data['checks']], [(4, 'test')])      # its place in the conversation
        self.assertEqual([c['status'] for c in data['criteria']], ['similar', 'missing'])      # unittest, another module
        self.assertIsNone(self.get(f'/executions/{F.READER_TASK1}/checks'))                     # a task execution runs no agent
        review = self.get(f'/executions/{F.REVIEW_OLD_QA}/checks')
        self.assertEqual((review['owner']['kind'], review['criteria']), ('final_review', []))   # no brief to hold it to


class Environment(Base):
    def test_a_problem_met_in_several_tasks_is_listed_once_with_each_task(self):
        plan = F.make_plan(self.base)
        pools = 'Error response from daemon: all predefined address pools have been fully subnetted\n'
        F.write(plan / f'tasks/reader/attempts/{F.READER_DWARF1}/dwarf.log', codex_command('c1', 'npm run db:up', pools, 1))
        F.write(plan / f'tasks/docs/attempts/{F.DOCS_DWARF}/dwarf.log',
                codex_command('c1', 'docker compose up -d db', pools, 1)
                + codex_command('c2', 'npm test', 'Error: listen EADDRINUSE: address already in use :::5432\n', 1))
        data = server.api_get(reader.Catalog(plans=[plan], registry=False), f'/api/runs/{reader.run_key(plan)}/environment')
        self.assertEqual([(p['problem'], p['tasks'], p['count']) for p in data['problems']],
                         [('docker-pools', ['reader', 'docs'], 2), ('port', ['docs'], 1)])
        self.assertEqual(data['problems'][0]['hits'][0], {
            'task': 'reader', 'attempt': 1, 'role': 'dwarf', 'execution': F.READER_DWARF1, 'index': 0,
            'command': 'npm run db:up', 'line': pools.strip()})


if __name__ == '__main__':
    unittest.main()
