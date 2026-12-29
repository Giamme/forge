"""`forge control`: show and change a plan's live controls, under the control lock, with an audit log."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import calendar
import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import textwrap
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / 'scripts/forge-control.py'

TASKS = ('# id\tdeps\tdifficulty\tfiles\tdwarf\tqa\ttitle\n'
         'a\t-\thigh\tsrc\tsol:high:codex\tastra:xhigh:codex\tFirst\n'
         'b\ta\tlow\tsrc\tsol:high:codex\t-\tSecond\n')

# Succeeds for any spec but `bad:spec:x`, and records how it was called.
STUB = textwrap.dedent('''\
    #!/bin/sh
    echo "$@" >> "$0.calls"
    [ "$2" = bad:spec:x ] && { echo "stub: bad:spec:x is not a pairing" >&2; exit 1; }
    exit 0
    ''')


class ControlTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.plan = self.base / 'plan'
        (self.plan / 'tasks').mkdir(parents=True)
        (self.plan / 'tasks.tsv').write_text(TASKS)
        self.stub = self.base / 'doctor.sh'
        self.stub.write_text(STUB); self.stub.chmod(0o755)
        self.env = dict(os.environ, FORGE_DATASET='off', FORGE_CONTROL_DOCTOR=str(self.stub),
                        XDG_CONFIG_HOME=str(self.base / 'config'))   # no user feature settings but a test's own

    def run_control(self, *args, env=None, timeout=60):
        return subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], capture_output=True, text=True,
                              env=env or self.env, timeout=timeout)

    def ok(self, *args):
        result = self.run_control(*args)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result

    def code(self, expected, *args):
        result = self.run_control(*args)
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
        self.assertTrue(result.stderr.startswith('forge control: '), result.stderr)
        return result

    def show(self):
        return json.loads(self.ok('show', self.plan, '--json').stdout)

    def log(self):
        path = self.plan / 'control.log'
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def put(self, rel, text):
        path = self.plan / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)

    def live(self, pid=None):
        self.put('scheduler.live', json.dumps({'pid': os.getpid() if pid is None else pid, 'started': time.time()}))

    def files(self, root):
        return sorted(str(p.relative_to(root)) for p in Path(root).rglob('*'))

    # ------------------------------------------------------------------------------------ show

    def test_show_reports_overrides_pin_retries_log_and_null_budgets_when_not_live(self):
        self.put('run_id', 'r-7\n')
        self.put('qa_threshold', 'P2')
        self.put('timeout', '90')
        self.put('retry_budget', '4')   # left over from a finished run: not live, so not reported
        self.put('infra_budget', '1')
        self.put('tasks/a/qa_threshold', 'none')
        self.put('tasks/a/retry_budget', '2')
        self.put('tasks/a/retries.used', '1')
        self.put('tasks/a/escalation.pin', 'sol:xhigh:codex\n')
        self.put('tasks/a/escalation.stop', '3\tsol:high:codex\n')
        self.put('tasks/a/escalation.next', 'sol:xhigh:codex\n')
        self.put('tasks/a/status', 'FAIL\n')
        self.put('tasks/b/merged', '')
        self.put('control.log', json.dumps({'at': 1.0, 'actor': 'cli', 'task': None}) + '\nnot json\n'
                 + json.dumps({'at': 2.0, 'actor': 'ui', 'task': 'a'}) + '\n')
        shown = self.show()
        self.assertEqual((shown['plan'], shown['run_id'], shown['live'], shown['removed']),
                         (str(self.plan), 'r-7', False, None))
        self.assertEqual(shown['run'], dict(qa_threshold='P2', qa_threshold_source='set', timeout=90, escalate_after=3, escalate_effort='off',
                                            verify_retries=1, retry_budget=None, infra_budget=None, infra_backoff='exp:60',
                                            infra_fallback='off', max_parallel=None, drained=False, stopping=None,
                                            infra_paused=None, pre_review_tests='off', pre_review_parallel=2))
        self.assertEqual(list(shown['tasks']), ['a', 'b'])
        self.assertEqual(shown['tasks']['a'], dict(
            status='FAIL', difficulty='high', dwarf='sol:high:codex', qa='astra:xhigh:codex', qa_threshold='none', retry_budget=2,
            retries_used=1, pin='sol:xhigh:codex', escalation_stop=True, escalation_next='sol:xhigh:codex'))
        self.assertEqual(shown['tasks']['b'], dict(
            status='MERGED', difficulty='low', dwarf='sol:high:codex', qa=None, qa_threshold=None, retry_budget=None, retries_used=0,
            pin=None, escalation_stop=False, escalation_next=None))
        self.assertEqual([e['at'] for e in shown['log']], [2.0, 1.0])   # newest first, the bad line skipped

    def test_show_keeps_only_the_last_twenty_log_entries(self):
        self.put('control.log', ''.join(json.dumps({'at': float(i)}) + '\n' for i in range(30)))
        self.assertEqual([e['at'] for e in self.show()['log']], [float(i) for i in range(29, 9, -1)])

    def test_show_reports_budgets_when_live(self):
        self.live()
        self.put('retry_budget', '3'); self.put('infra_budget', '5')
        run = self.show()['run']
        self.assertEqual((run['retry_budget'], run['infra_budget']), (3, 5))

    def test_show_table_lists_the_tasks(self):
        out = self.ok('show', self.plan).stdout
        self.assertIn('live no', out)
        self.assertIn('sol:high:codex', out)
        self.assertEqual([line.split()[0] for line in out.splitlines() if line.startswith('  ') and line.split()[0] in 'ab'],
                         ['a', 'b'])

    def test_a_directory_without_tasks_tsv_is_not_a_plan(self):
        (self.base / 'empty').mkdir()
        self.code(2, 'show', self.base / 'empty')
        self.code(2, 'set', self.base / 'empty', 'timeout', '5')

    def test_an_infra_task_shows_its_cause_in_the_table_and_its_stop_in_json(self):
        self.put('tasks/a/status', 'INFRA\n')
        self.put('tasks/a/infra.txt', 'class=budget\nharness=codex\nmodel=gpt-6.2-sol\nstage=dwarf\nrc=1\n')
        self.assertRegex(self.ok('show', self.plan).stdout, r'\ba\s+INFRA \(budget\)\s')
        shown = self.show()
        self.assertEqual(shown['tasks']['a']['infra'],
                         dict(cause='budget', harness='codex', model='gpt-6.2-sol', stage='dwarf', reset_at=None,
                              needs_you=True, hint='add credits, or check the billing of codex'))
        self.assertNotIn('infra', shown['tasks']['b'])          # only an INFRA task carries a stop

    def test_a_pause_line_gives_its_reset_and_says_who_must_act(self):
        self.live()
        self.env['TZ'] = 'UTC'                                  # the clock of the reset below is UTC
        reset = calendar.timegm(time.gmtime()[:3] + (12, 34, 0))
        self.put('infra.paused', json.dumps({'scopes': [
            {'scope': 'harness:codex', 'class': 'budget', 'harness': 'codex', 'model': None, 'tasks': ['a'],
             'cycle': 0, 'until': None, 'exhausted': True, 'needs_you': True,
             'hint': 'add credits, or check the billing of codex', 'reset_at': None},
            {'scope': 'harness:claude', 'class': 'usage_limit', 'harness': 'claude', 'model': None, 'tasks': ['b'],
             'cycle': 1, 'until': time.time() + 900, 'exhausted': False, 'needs_you': False, 'hint': None,
             'reset_at': reset}]}))
        out = self.ok('show', self.plan).stdout
        self.assertIn('  paused harness:codex (budget)  tasks a  waits used up  needs you: '
                      'add credits, or check the billing of codex\n', out)
        self.assertRegex(out, r'  paused harness:claude \(usage_limit\)  tasks b  wait 1 until \S+ \S+  resets 12:34\n')

    def test_the_infra_fallback_setting_is_off_until_the_file_says_on(self):
        self.assertIn('infra-fallback off', self.ok('show', self.plan).stdout)
        self.assertEqual(self.show()['run']['infra_fallback'], 'off')
        self.put('infra_fallback', 'on\n')
        self.assertIn('infra-fallback on', self.ok('show', self.plan).stdout)
        self.assertEqual(self.show()['run']['infra_fallback'], 'on')

    # ------------------------------------------------------------------------------------ set

    def test_qa_threshold_at_plan_and_task_level_and_the_log_keeps_previous(self):
        self.ok('set', self.plan, 'qa-threshold', 'P2')
        self.assertEqual((self.plan / 'qa_threshold').read_text().strip(), 'P2')
        self.ok('set', self.plan, 'qa-threshold', 'P1', '--actor', 'ui')
        self.ok('set', self.plan, 'qa-threshold', 'none', '--task', 'a')
        self.assertEqual((self.plan / 'tasks/a/qa_threshold').read_text().strip(), 'none')
        self.assertEqual(self.show()['tasks']['a']['qa_threshold'], 'none')
        self.ok('set', self.plan, 'qa-threshold', 'inherit', '--task', 'a')
        self.assertFalse((self.plan / 'tasks/a/qa_threshold').exists())
        self.ok('set', self.plan, 'qa-threshold', 'P3', '--task', 'b')
        self.ok('set', self.plan, 'qa-threshold', 'none')
        self.assertEqual((self.plan / 'qa_threshold').read_text().strip(), 'none')
        self.assertEqual({k: self.show()['run'][k] for k in ('qa_threshold', 'qa_threshold_source')},
                         dict(qa_threshold='P3', qa_threshold_source='set'))
        self.ok('set', self.plan, 'qa-threshold', 'default')
        self.assertFalse((self.plan / 'qa_threshold').exists())
        self.assertEqual({k: self.show()['run'][k] for k in ('qa_threshold', 'qa_threshold_source')},
                         dict(qa_threshold='P2', qa_threshold_source='default'))
        rows = [(e['actor'], e['action'], e['task'], e['key'], e['value'], e['previous']) for e in self.log()]
        self.assertEqual(rows, [('cli', 'set', None, 'qa-threshold', 'P2', None),
                                ('ui', 'set', None, 'qa-threshold', 'P1', 'P2'),
                                ('cli', 'set', 'a', 'qa-threshold', 'none', None),
                                ('cli', 'set', 'a', 'qa-threshold', 'inherit', 'none'),
                                ('cli', 'set', 'b', 'qa-threshold', 'P3', None),
                                ('cli', 'set', None, 'qa-threshold', 'none', 'P1'),
                                ('cli', 'set', None, 'qa-threshold', 'default', 'none')])
        self.assertTrue(all(isinstance(e['at'], float) for e in self.log()))

    def test_show_gives_the_effective_run_threshold_and_where_it_came_from(self):
        pick = lambda: {k: self.show()['run'][k] for k in ('qa_threshold', 'qa_threshold_source')}  # noqa: E731
        self.assertEqual(pick(), dict(qa_threshold='P2', qa_threshold_source='default'))
        self.put('qa_threshold', 'P1')
        self.assertEqual(pick(), dict(qa_threshold='P1', qa_threshold_source='set'))

    def test_plan_level_numbers_are_written_and_validated(self):
        for key, name in (('timeout', 'timeout'), ('escalate-after', 'escalate_after'), ('verify-retries', 'verify_retries')):
            self.ok('set', self.plan, key, '007')
            self.assertEqual((self.plan / name).read_text().strip(), '7')
        self.assertEqual(self.show()['run']['verify_retries'], 7)
        for key, value in (('timeout', '-1'), ('timeout', 'abc'), ('timeout', '1.5'), ('timeout', ''),
                           ('timeout', '1' * 10), ('qa-threshold', 'P4'), ('qa-threshold', 'inherit'),
                           ('qa-threshold', 'off'), ('retry-budget', 'inherit')):
            self.code(2, 'set', self.plan, key, value)
        self.assertEqual(self.run_control('set', self.plan, 'colour', 'red').returncode, 2)   # argparse
        self.assertEqual(len(self.log()), 3)

    def test_pre_review_tests_turn_on_and_off_and_run_1_to_64_at_a_time(self):
        said = self.ok('set', self.plan, 'pre-review-tests', 'on').stdout
        self.assertIn("at the task's next attempt", said)
        self.assertTrue((self.plan / 'pre_review_tests').exists())
        self.ok('set', self.plan, 'pre-review-parallel', '3')
        self.assertEqual((self.plan / 'pre_review_parallel').read_text().strip(), '3')
        pick = lambda: {k: self.show()['run'][k] for k in ('pre_review_tests', 'pre_review_parallel')}  # noqa: E731
        self.assertEqual(pick(), dict(pre_review_tests='on', pre_review_parallel=3))
        self.ok('set', self.plan, 'pre-review-tests', 'off')
        self.assertFalse((self.plan / 'pre_review_tests').exists())
        for key, value in (('pre-review-parallel', '0'), ('pre-review-parallel', '65'), ('pre-review-tests', 'yes')):
            self.code(2, 'set', self.plan, key, value)
        self.code(2, 'set', self.plan, 'pre-review-tests', 'on', '--task', 'a')
        self.assertEqual(len(self.log()), 3)

    def test_plan_only_keys_refuse_a_task_and_the_task_must_be_a_plan_row(self):
        self.code(2, 'set', self.plan, 'timeout', '5', '--task', 'a')
        self.code(2, 'set', self.plan, 'qa-threshold', 'P1', '--task', 'zzz')
        self.code(2, 'set', self.plan, 'qa-threshold', 'P1', '--task', '')
        self.code(2, 'set', self.plan, 'qa-threshold', 'P1', '--task', '..')
        self.assertEqual(self.log(), [])

    def test_each_change_says_when_it_applies(self):
        self.live()
        self.put('retry_budget', '1')
        said = {key: self.ok('set', self.plan, key, '2').stdout.strip() for key in
                ('timeout', 'escalate-after', 'verify-retries', 'retry-budget', 'infra-retries')}
        self.assertIn("at the task's next attempt", said['timeout'])
        self.assertIn('at the next retry decision', said['escalate-after'])
        self.assertIn('at the next retry decision', said['retry-budget'])
        self.assertIn('at the next retry decision', said['infra-retries'])
        self.assertIn('at the next verification', said['verify-retries'])
        self.assertIn('(was 1)', said['retry-budget'])
        self.assertIn('at the next full retry (not QA-only resumes)', self.ok('pin', self.plan, 'a', 'sol:high:codex').stdout)
        self.assertIn('at the next full retry (not QA-only resumes)', self.ok('unpin', self.plan, 'a').stdout)

    def test_a_change_that_changes_nothing_is_not_logged(self):
        self.ok('set', self.plan, 'timeout', '60')
        self.assertIn('nothing changed', self.ok('set', self.plan, 'timeout', '60').stdout)
        self.ok('unpin', self.plan, 'a')
        self.assertEqual([e['action'] for e in self.log()], ['set'])

    def test_json_shape_of_set(self):
        out = json.loads(self.ok('set', self.plan, 'timeout', '60', '--json').stdout)
        self.assertEqual(out['ok'], True)
        self.assertEqual(out['changed'], dict(action='set', task=None, key='timeout', value='60', previous=None))
        self.assertEqual(out['applies'], "at the task's next attempt")
        self.assertEqual(out['controls']['run']['timeout'], 60)

    def test_writes_leave_no_temp_files(self):
        self.ok('set', self.plan, 'qa-threshold', 'P1', '--task', 'a')
        self.ok('set', self.plan, 'timeout', '5')
        self.assertEqual(self.files(self.plan), ['control.lock', 'control.log', 'tasks', 'tasks.tsv', 'tasks/a',
                                                 'tasks/a/qa_threshold', 'timeout'])

    # ------------------------------------------------------------------------------------ live

    def test_live_only_keys_refuse_when_no_scheduler_is_live(self):
        for key in ('retry-budget', 'infra-retries'):
            self.assertIn('live', self.code(3, 'set', self.plan, key, '2').stderr)
        self.code(3, 'set', self.plan, 'retry-budget', '2', '--task', 'a')
        self.assertFalse((self.plan / 'retry_budget').exists())
        self.assertEqual(self.log(), [])

    def test_a_dead_pid_is_not_live(self):
        child = subprocess.Popen([sys.executable, '-c', 'pass']); child.wait()
        for pid in (child.pid, 0, -1, 'x'):
            self.live(pid)
            self.code(3, 'set', self.plan, 'retry-budget', '2')
        self.put('scheduler.live', 'not json')
        self.code(3, 'set', self.plan, 'retry-budget', '2')
        self.assertFalse(self.show()['live'])
        # Another program has the number the scheduler had before the computer restarted.
        self.put('scheduler.live', json.dumps({'pid': os.getpid(), 'started': 1, 'id': 'an-earlier-boot:1'}))
        self.code(3, 'set', self.plan, 'retry-budget', '2')
        self.assertFalse(self.show()['live'])

    def test_retry_budget_is_written_while_live_at_plan_and_task_level(self):
        self.live()
        self.put('retry_budget', '1')
        self.ok('set', self.plan, 'retry-budget', '4')
        self.assertEqual((self.plan / 'retry_budget').read_text().strip(), '4')
        self.ok('set', self.plan, 'retry-budget', '0', '--task', 'a')
        self.assertEqual((self.plan / 'tasks/a/retry_budget').read_text().strip(), '0')
        self.ok('set', self.plan, 'infra-retries', '3')
        self.assertEqual((self.plan / 'infra_budget').read_text().strip(), '3')
        shown = self.show()
        self.assertEqual((shown['live'], shown['run']['retry_budget'], shown['run']['infra_budget'],
                          shown['tasks']['a']['retry_budget']), (True, 4, 3, 0))
        self.ok('set', self.plan, 'retry-budget', 'inherit', '--task', 'a')
        self.assertFalse((self.plan / 'tasks/a/retry_budget').exists())
        self.assertEqual([(e['task'], e['key'], e['value'], e['previous']) for e in self.log()],
                         [(None, 'retry-budget', '4', '1'), ('a', 'retry-budget', '0', None),
                          (None, 'infra-retries', '3', None), ('a', 'retry-budget', 'inherit', '0')])

    def test_the_liveness_check_is_made_inside_the_lock(self):
        # the lock is held while the scheduler goes away, so the mutation has to see the state after it
        self.live()
        holder = self.hold_lock()
        runner = subprocess.Popen([sys.executable, str(SCRIPT), 'set', str(self.plan), 'retry-budget', '2'], env=self.env,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        time.sleep(0.5)
        (self.plan / 'scheduler.live').unlink()
        holder.stdin.close(); holder.wait()
        _, err = runner.communicate(timeout=30)
        self.assertEqual(runner.returncode, 3, err)
        self.assertFalse((self.plan / 'retry_budget').exists())

    # ------------------------------------------------------------------------------------ lock

    def hold_lock(self):
        """A child that holds control.lock until its stdin closes."""
        code = ('import fcntl, sys\n'
                'fd = open(sys.argv[1], "a")\n'
                'fcntl.flock(fd, fcntl.LOCK_EX)\n'
                'print("held", flush=True)\n'
                'sys.stdin.read()\n')
        child = subprocess.Popen([sys.executable, '-c', code, str(self.plan / 'control.lock')], stdin=subprocess.PIPE,
                                 stdout=subprocess.PIPE, text=True)
        self.addCleanup(child.stdout.close)
        self.addCleanup(child.wait)
        self.addCleanup(child.stdin.close)
        self.assertEqual(child.stdout.readline().strip(), 'held')
        return child

    def test_a_held_control_lock_makes_a_mutation_fail_busy_after_about_five_seconds(self):
        holder = self.hold_lock()
        started = time.monotonic()
        result = self.code(3, 'set', self.plan, 'timeout', '5')
        waited = time.monotonic() - started
        self.assertIn('busy', result.stderr)
        self.assertTrue(4.5 <= waited < 15, waited)
        self.code(3, 'pin', self.plan, 'a', 'sol:high:codex')
        self.assertFalse((self.plan / 'timeout').exists())
        self.assertEqual(self.log(), [])
        holder.stdin.close(); holder.wait()
        self.ok('set', self.plan, 'timeout', '5')

    def test_show_does_not_wait_for_the_lock(self):
        self.hold_lock()
        started = time.monotonic()
        self.show()
        self.assertLess(time.monotonic() - started, 4)

    def test_schedule_lock_is_never_touched(self):
        with open(self.plan / 'schedule.lock', 'w') as held:
            fcntl.flock(held, fcntl.LOCK_EX)   # a running scheduler's lock: a probe or a take would fail or block
            self.ok('set', self.plan, 'timeout', '5')
            self.ok('pin', self.plan, 'a', 'sol:high:codex')
            self.code(3, 'set', self.plan, 'retry-budget', '1')   # not live: and still no probe of schedule.lock
            self.show()
        (self.plan / 'schedule.lock').unlink()
        self.ok('set', self.plan, 'timeout', '6')
        self.assertFalse((self.plan / 'schedule.lock').exists())

    def test_the_lock_file_is_not_followed_through_a_symlink(self):
        target = self.base / 'elsewhere'; target.write_text('keep')
        (self.plan / 'control.lock').symlink_to(target)
        self.code(2, 'set', self.plan, 'timeout', '5')
        self.assertEqual(target.read_text(), 'keep')
        self.assertFalse((self.plan / 'timeout').exists())

    # ------------------------------------------------------------------------------------ escalate-after

    def test_escalate_after_zero_clears_the_stop_markers_of_every_task(self):
        for task in ('a', 'b'):
            for marker in ('escalation.stop', 'split.suggested', 'escalation.next'):
                self.put(f'tasks/{task}/{marker}', 'x\n')
            self.put(f'tasks/{task}/escalation.pin', 'sol:high:codex\n')
        self.put('escalate_after', '3')
        self.ok('set', self.plan, 'escalate-after', '2')
        self.assertTrue((self.plan / 'tasks/a/escalation.stop').exists())   # only 0 means off
        out = json.loads(self.ok('set', self.plan, 'escalate-after', '0', '--json').stdout)
        self.assertEqual((self.plan / 'escalate_after').read_text().strip(), '0')
        for task in ('a', 'b'):
            self.assertEqual(self.files(self.plan / 'tasks' / task), ['escalation.pin'])
            self.assertFalse(out['controls']['tasks'][task]['escalation_stop'])
        self.assertEqual(out['changed']['previous'], '2')

    def test_escalate_after_zero_changes_nothing_when_a_marker_path_is_unsafe(self):
        elsewhere = self.base / 'elsewhere'; elsewhere.mkdir()
        self.put('tasks/a/escalation.stop', 'x\n')
        (self.plan / 'tasks/b').symlink_to(elsewhere)
        self.code(2, 'set', self.plan, 'escalate-after', '0')
        (self.plan / 'tasks/b').unlink()
        (self.plan / 'tasks/b').mkdir()
        os.mkfifo(self.plan / 'tasks/b/split.suggested')
        self.code(2, 'set', self.plan, 'escalate-after', '0')
        self.assertTrue((self.plan / 'tasks/a/escalation.stop').exists())
        self.assertFalse((self.plan / 'escalate_after').exists())

    # ------------------------------------------------------------------------------------ path safety

    def test_a_symlinked_task_dir_is_refused_and_nothing_is_written_outside(self):
        outside = self.base / 'outside'; outside.mkdir()
        (self.plan / 'tasks/a').symlink_to(outside)
        self.code(2, 'set', self.plan, 'qa-threshold', 'P1', '--task', 'a')
        self.code(2, 'pin', self.plan, 'a', 'sol:high:codex')
        self.code(2, 'unpin', self.plan, 'a')
        self.assertEqual(self.files(outside), [])
        self.assertEqual(self.log(), [])

    def test_a_symlinked_tasks_dir_is_refused(self):
        outside = self.base / 'outside'; outside.mkdir()
        (self.plan / 'tasks').rmdir()
        (self.plan / 'tasks').symlink_to(outside)
        self.code(2, 'set', self.plan, 'qa-threshold', 'P1', '--task', 'a')
        self.assertEqual(self.files(outside), [])

    def test_a_task_id_that_escapes_the_plan_is_refused_even_when_tasks_tsv_lists_it(self):
        (self.base / 'x').mkdir()
        (self.plan / 'tasks.tsv').write_text(TASKS + 'x/../../x\t-\thigh\tsrc\tsol:high:codex\t-\tEvil\n'
                                             + '../x\t-\thigh\tsrc\tsol:high:codex\t-\tEvil\n')
        for task in ('../x', 'x/../../x', '.', '..'):
            self.code(2, 'set', self.plan, 'qa-threshold', 'P1', '--task', task)
            self.code(2, 'pin', self.plan, task, 'sol:high:codex')
            self.code(2, 'unpin', self.plan, task)
        self.assertEqual(self.files(self.base / 'x'), [])
        self.assertEqual(sorted(p.name for p in self.base.iterdir()), ['doctor.sh', 'plan', 'x'])
        shown = self.show()   # such a row is not listed either
        self.assertEqual(list(shown['tasks']), ['a', 'b'])

    def test_a_fifo_or_symlink_at_the_target_is_refused(self):
        (self.plan / 'tasks/a').mkdir()
        os.mkfifo(self.plan / 'tasks/a/qa_threshold')
        self.code(2, 'set', self.plan, 'qa-threshold', 'P1', '--task', 'a')
        self.code(2, 'set', self.plan, 'qa-threshold', 'inherit', '--task', 'a')   # nor deleted
        self.assertTrue(os.path.exists(self.plan / 'tasks/a/qa_threshold'))
        self.assertFalse((self.plan / 'tasks/a/qa_threshold').is_file())
        secret = self.base / 'secret'; secret.write_text('keep\n')
        (self.plan / 'tasks/a/escalation.pin').symlink_to(secret)
        self.code(2, 'pin', self.plan, 'a', 'sol:high:codex')
        self.code(2, 'unpin', self.plan, 'a')
        self.assertEqual(secret.read_text(), 'keep\n')
        self.assertTrue((self.plan / 'tasks/a/escalation.pin').is_symlink())
        (self.plan / 'timeout').symlink_to(secret)
        self.code(2, 'set', self.plan, 'timeout', '5')
        self.assertEqual(secret.read_text(), 'keep\n')
        self.assertEqual(self.log(), [])

    def test_an_unsafe_control_log_refuses_the_change_before_it_is_made(self):
        secret = self.base / 'secret'; secret.write_text('keep\n')
        (self.plan / 'control.log').symlink_to(secret)
        self.code(2, 'set', self.plan, 'timeout', '5')
        self.assertFalse((self.plan / 'timeout').exists())
        self.assertEqual(secret.read_text(), 'keep\n')

    def test_show_does_not_read_through_symlinks(self):
        secret = self.base / 'secret'; secret.write_text('P0\n')
        (self.plan / 'qa_threshold').symlink_to(secret)
        run = self.show()['run']   # the symlink is ignored: the default, not P0
        self.assertEqual((run['qa_threshold'], run['qa_threshold_source']), ('P2', 'default'))

    # ------------------------------------------------------------------------------------ pins

    def test_a_pin_on_a_merged_task_is_refused(self):
        self.put('tasks/b/merged', '')
        self.assertIn('MERGED', self.code(3, 'pin', self.plan, 'b', 'sol:high:codex').stderr)
        self.assertIn('MERGED', self.code(3, 'set', self.plan, 'qa-threshold', 'P1', '--task', 'b').stderr)
        self.code(3, 'unpin', self.plan, 'b')
        self.assertFalse((self.plan / 'tasks/b/escalation.pin').exists())

    def test_an_old_fractal_plan_is_shown_and_never_changed(self):
        # A plan made with Fractal, which forge 0.23 removed: `show` reads it, every change is refused.
        self.put('fractal-selection.json', json.dumps({'enabled': True}))
        self.assertEqual(self.show()['removed'], 'Fractal')
        self.assertIn('made with Fractal, which forge 0.23 removed', self.ok('show', self.plan).stdout)
        for args in (('pin', self.plan, 'a', 'sol:high:codex'), ('set', self.plan, 'qa-threshold', 'P1', '--task', 'a'),
                     ('set', self.plan, 'timeout', '60'), ('retry', self.plan, 'a')):
            refused = self.code(3, *args).stderr
            self.assertIn('made with Fractal, which forge 0.23 removed', refused, args)
            self.assertIn('Start a new run', refused, args)
        self.assertFalse((self.plan / 'tasks/a/escalation.pin').exists())
        self.put('fractal-selection.json', json.dumps({'enabled': False}))   # a plan that declined it is an ordinary plan
        self.assertIsNone(self.show()['removed'])
        self.ok('pin', self.plan, 'a', 'sol:high:codex')

    def test_a_valid_pin_is_written_a_failing_one_is_refused_and_unpin_removes_it(self):
        self.ok('pin', self.plan, 'a', 'sol:xhigh:codex')
        pin = self.plan / 'tasks/a/escalation.pin'
        self.assertEqual(pin.read_text(), 'sol:xhigh:codex\n')
        self.assertEqual(Path(str(self.stub) + '.calls').read_text().strip(), '--spec sol:xhigh:codex --role dwarf')
        self.assertEqual(self.show()['tasks']['a']['pin'], 'sol:xhigh:codex')
        failed = self.code(3, 'pin', self.plan, 'a', 'bad:spec:x')
        self.assertIn('bad:spec:x', failed.stderr)
        self.assertEqual(pin.read_text(), 'sol:xhigh:codex\n')   # the earlier pin is untouched
        self.ok('unpin', self.plan, 'a')
        self.assertFalse(pin.exists())
        self.assertEqual([(e['action'], e['key'], e['value'], e['previous']) for e in self.log()],
                         [('pin', 'pin', 'sol:xhigh:codex', None), ('unpin', 'pin', None, 'sol:xhigh:codex')])

    def test_the_real_doctor_refuses_an_unknown_alias(self):
        env = {k: v for k, v in self.env.items() if k != 'FORGE_CONTROL_DOCTOR'}
        result = self.run_control('pin', self.plan, 'a', 'nosuchalias', env=env)
        self.assertEqual(result.returncode, 3, result.stderr)
        self.assertFalse((self.plan / 'tasks/a/escalation.pin').exists())

    def test_a_pin_must_be_one_clean_spec(self):
        for spec in ('', 'sol high', 'sol:high:codex\nx', 'a\tb'):
            self.code(2, 'pin', self.plan, 'a', spec)
        self.assertFalse(Path(str(self.stub) + '.calls').exists())   # never reached the doctor

    def test_pin_and_unpin_print_the_documented_json(self):
        pinned = json.loads(self.ok('pin', self.plan, 'a', 'sol:xhigh:codex', '--actor', 'ui', '--json').stdout)
        self.assertEqual(set(pinned), {'ok', 'changed', 'applies', 'controls'})
        self.assertEqual(pinned['ok'], True)
        self.assertEqual(pinned['changed'], dict(action='pin', task='a', key='pin', value='sol:xhigh:codex', previous=None))
        self.assertEqual(pinned['applies'], 'at the next full retry (not QA-only resumes)')
        self.assertEqual(pinned['controls']['tasks']['a']['pin'], 'sol:xhigh:codex')
        unpinned = json.loads(self.ok('unpin', self.plan, 'a', '--actor', 'ui', '--json').stdout)
        self.assertEqual(set(unpinned), {'ok', 'changed', 'applies', 'controls'})
        self.assertEqual(unpinned['changed'], dict(action='unpin', task='a', key='pin', value=None,
                                                   previous='sol:xhigh:codex'))
        self.assertIsNone(unpinned['controls']['tasks']['a']['pin'])
        self.assertEqual([e['actor'] for e in self.log()], ['ui', 'ui'])

    # ------------------------------------------------------------------------------------ models per tier (#169)

    def tiered(self):
        (self.plan / 'tasks.tsv').write_text(
            '# id\tdeps\tdifficulty\tfiles\tdwarf\tqa\ttitle\n'
            'l1\t-\tlow\tsrc\tsol:high\topus\tOne\n'
            'l2\t-\tlow\tsrc\tscript\topus\tTwo\n'
            'l3\t-\tlow\tsrc\tsol\topus\tThree\n'
            'l4\t-\tlow\tsrc\tsol\topus\tFour\n'
            'm1\t-\tmedium\tsrc\tsol\topus\tFive\n'
            'h1\t-\thigh\tsrc\tsol\topus\tSix\n')
        self.put('tasks/l3/status', 'RUNNING\n')
        self.put('tasks/l3/attempt', '1\n')
        self.put('tasks/l4/merged', '')

    def columns(self):
        rows = [line.split('\t') for line in (self.plan / 'tasks.tsv').read_text().splitlines() if not line.startswith('#')]
        return {r[0]: (r[4], r[5]) for r in rows}

    def test_models_changes_only_the_not_started_tasks_of_the_tier_and_hands_out_a_pool_in_order(self):
        self.tiered()
        done = json.loads(self.ok('models', self.plan, 'low', '--dwarf', 'astra:xhigh,haiku', '--qa', 'sonnet',
                                  '--actor', 'ui', '--json').stdout)
        self.assertEqual(self.columns(), {'l1': ('astra:xhigh', 'sonnet'), 'l2': ('script', 'sonnet'),
                                          'l3': ('sol', 'opus'), 'l4': ('sol', 'opus'),
                                          'm1': ('sol', 'opus'), 'h1': ('sol', 'opus')})
        self.assertEqual([t['task'] for t in done['tasks']], ['l1', 'l2'])
        self.assertEqual(done['kept'], {'l3': 'RUNNING', 'l4': 'MERGED'})
        self.assertEqual(done['changed'], dict(action='models', task=None, key='low', value='dwarf=astra:xhigh,haiku;qa=sonnet',
                                               previous=None))
        self.assertEqual(done['controls']['tiers']['low'], dict(tasks=4, pending=2, dwarf=['astra:xhigh'], qa=['sonnet'],
                                                                 agents=dict(dwarf=['none'], qa=['none'])))
        [entry] = self.log()
        self.assertEqual((entry['actor'], entry['action'], entry['key'], entry['tasks']), ('ui', 'models', 'low', ['l1', 'l2']))
        calls = Path(str(self.stub) + '.calls').read_text().splitlines()
        self.assertEqual(calls, ['--spec astra:xhigh --role dwarf', '--spec haiku --role dwarf', '--spec sonnet --role qa'])

    def test_a_task_blocked_behind_a_failed_one_has_not_started_either(self):
        self.tiered()
        self.put('tasks/m1/status', 'FAIL\n')
        self.put('tasks/m1/attempt', '1\n')
        self.put('tasks/l1/status', 'BLOCKED\n')
        self.assertEqual(self.show()['tiers']['low']['pending'], 2)
        self.ok('models', self.plan, 'low', '--dwarf', 'haiku')
        self.assertEqual(self.columns()['l1'], ('haiku', 'opus'))
        self.put('tasks/l1/attempt', '1\n')
        self.ok('models', self.plan, 'low', '--dwarf', 'astra')
        self.assertEqual(self.columns()['l1'], ('haiku', 'opus'))

    def test_a_pool_alternates_across_the_tier(self):
        self.tiered()
        self.ok('models', self.plan, 'low', '--dwarf', 'astra,haiku')
        (self.plan / 'tasks/l3/status').unlink(); (self.plan / 'tasks/l3/attempt').unlink()
        self.ok('models', self.plan, 'low', '--dwarf', 'astra,haiku')
        self.assertEqual([self.columns()[t][0] for t in ('l1', 'l2', 'l3')], ['astra', 'script', 'haiku'])

    def test_a_reviewer_of_the_pool_is_not_the_model_that_writes_the_task(self):
        self.tiered()
        (self.plan / 'tasks/l3/status').unlink(); (self.plan / 'tasks/l3/attempt').unlink()
        self.ok('models', self.plan, 'low', '--dwarf', 'astra,haiku', '--qa', 'astra,haiku')
        self.assertEqual([self.columns()[t] for t in ('l1', 'l2', 'l3')],
                         [('astra', 'haiku'), ('script', 'haiku'), ('haiku', 'astra')])

    def in_parts(self):
        """l1 was split into p1 and p2, and p1 once more, into q1. Of the others, h1 was split and its subtask is in."""
        self.tiered()
        for sub, task, row in (('tasks/l1/sub', 'l1', 'p1\t-\tmedium\tsrc\tsol\topus\tOne\np2\t-\tlow\tsrc\tsol\topus\tTwo\n'),
                               ('tasks/l1/sub/tasks/p1/sub', 'p1', 'q1\t-\tlow\tsrc\tsol\topus\tDeep\n'),
                               ('tasks/h1/sub', 'h1', 'r1\t-\tlow\tsrc\tsol\topus\tIn\n')):
            self.put(f'{sub}/parent.json', json.dumps({'task': task}))
            self.put(f'{sub}/tasks.tsv', row)
        self.put('tasks/h1/sub.merged', '')
        self.put('tasks/h1/sub/tasks/r1/merged', '')

    def in_sub(self, sub, rel):
        path = self.plan / sub / rel
        return path.read_text() if path.exists() else None

    def test_the_models_of_a_tier_reach_the_subtasks_that_have_not_started(self):
        self.in_parts()
        self.assertEqual({tier: (of['tasks'], of['pending']) for tier, of in self.show()['tiers'].items()},
                         {'low': (7, 4), 'medium': (2, 2), 'high': (1, 1)})
        self.put('tasks/l1/sub/tasks/p2/attempt', '1\n')
        self.put('tasks/l1/sub/tasks/p2/status', 'RUNNING\n')
        done = json.loads(self.ok('models', self.plan, 'low', '--dwarf', 'astra,haiku', '--json').stdout)
        # The pool goes round over the whole tree, and a subtask goes by its place in it.
        self.assertEqual([(t['task'], t['dwarf'][1]) for t in done['tasks']], [('l1', 'astra'), ('l1/p1/q1', 'haiku')])
        self.assertEqual(done['kept'], {'l3': 'RUNNING', 'l4': 'MERGED', 'l1/p2': 'RUNNING'})
        self.assertEqual(done['controls']['tiers']['low']['dwarf'], ['astra', 'haiku'])
        self.assertIn('\thaiku\topus\tDeep', self.in_sub('tasks/l1/sub/tasks/p1/sub', 'tasks.tsv'))
        self.assertIn('p1\t-\tmedium\tsrc\tsol\t', self.in_sub('tasks/l1/sub', 'tasks.tsv'))
        self.assertEqual([entry['tasks'] for entry in self.log()], [['l1', 'l1/p1/q1']])    # one line, in the run's own log
        self.assertIn('2 medium tasks (m1, l1/p1) now use qa opus:high',
                      self.ok('models', self.plan, 'medium', '--qa', 'opus:high').stdout)

    def test_what_is_set_for_a_run_holds_for_its_subtasks(self):
        self.in_parts()
        middle, deep, done = 'tasks/l1/sub', 'tasks/l1/sub/tasks/p1/sub', 'tasks/h1/sub'
        self.put(f'{deep}/tasks/q1/escalation.stop', '3\tsol\n')
        for key, value, name in (('timeout', '90', 'timeout'), ('qa-threshold', 'P1', 'qa_threshold'),
                                 ('escalate-after', '0', 'escalate_after')):
            self.ok('set', self.plan, key, value)
            self.assertEqual([self.in_sub(sub, name) for sub in ('.', middle, deep, done)],
                             [value + '\n', value + '\n', value + '\n', None], key)
        self.assertIsNone(self.in_sub(deep, 'tasks/q1/escalation.stop'))
        # What only a subtask's plan had of its own goes with it, and that is a change of the run.
        self.put(f'{deep}/qa_threshold', 'P3\n')
        self.assertNotIn('nothing changed', self.ok('set', self.plan, 'qa-threshold', 'P1').stdout)
        self.ok('set', self.plan, 'qa-threshold', 'default')
        self.assertEqual([self.in_sub(sub, 'qa_threshold') for sub in ('.', middle, deep)], [None] * 3)
        # The run's verification and its summaries are not for a sub-plan, and a task's own value is that task's.
        self.ok('set', self.plan, 'verify-retries', '2')
        self.ok('set', self.plan, 'qa-threshold', 'P2', '--task', 'l1')
        self.assertEqual([self.in_sub(middle, name) for name in ('verify_retries', 'qa_threshold')], [None, None])

    def test_a_budget_reaches_the_subtasks_that_a_scheduler_works_on(self):
        self.in_parts()
        self.live()
        self.put('tasks/l1/sub/scheduler.live', json.dumps({'pid': os.getpid(), 'started': time.time()}))
        self.ok('set', self.plan, 'retry-budget', '2')
        self.assertEqual([self.in_sub(sub, 'retry_budget') for sub in ('.', 'tasks/l1/sub', 'tasks/l1/sub/tasks/p1/sub')],
                         ['2\n', '2\n', None])

    def test_show_has_what_was_asked_of_a_subtask_by_its_place_in_the_tree(self):
        self.in_parts()
        for sub, at, task in (('.', 1.0, 'l1'), ('tasks/l1/sub', 2.0, 'p2'), ('tasks/l1/sub/tasks/p1/sub', 3.0, 'q1'),
                              ('tasks/h1/sub', 0.5, 'r1'), ('tasks/l1/sub', 4.0, None)):
            before = self.in_sub(sub, 'control.log') or ''
            self.put(f'{sub}/control.log', before + json.dumps({'at': at, 'actor': 'ui', 'task': task}) + '\n')
        self.assertEqual([(e['at'], e['task']) for e in self.show()['log']],
                         [(4.0, 'l1'), (3.0, 'l1/p1/q1'), (2.0, 'l1/p2'), (1.0, 'l1'), (0.5, 'h1/r1')])

    def test_models_refuses_a_bad_tier_a_bad_spec_no_role_and_a_fractal_plan_and_changes_nothing(self):
        self.tiered()
        before = (self.plan / 'tasks.tsv').read_text()
        self.code(2, 'models', self.plan, 'huge', '--dwarf', 'sol')
        self.code(2, 'models', self.plan, 'low')
        self.code(2, 'models', self.plan, 'low', '--dwarf', 'sol,,astra')
        self.code(2, 'models', self.plan, 'low', '--qa', 'sol high')
        self.assertIn('bad:spec:x', self.code(3, 'models', self.plan, 'low', '--dwarf', 'sol,bad:spec:x').stderr)
        self.put('fractal-selection.json', json.dumps({'enabled': True}))
        self.assertIn('Fractal', self.code(3, 'models', self.plan, 'low', '--dwarf', 'sol').stderr)
        self.assertEqual((self.plan / 'tasks.tsv').read_text(), before)
        self.assertEqual(self.log(), [])

    def test_models_that_change_nothing_are_not_logged(self):
        self.tiered()
        out = self.ok('models', self.plan, 'medium', '--dwarf', 'sol').stdout
        self.assertIn('nothing logged', out)
        self.assertEqual(self.log(), [])

    def test_show_names_the_model_each_spec_runs_and_carries_the_registry(self):
        shown = self.show()
        self.assertEqual(shown['models']['astra:xhigh:codex'], 'gpt-6.2-astra on codex')
        self.assertEqual(shown['registry']['sol'][0], ['codex', 'gpt-6.2-sol'])
        self.assertEqual(shown['tiers']['high'], dict(tasks=1, pending=1, dwarf=['sol:high:codex'], qa=['astra:xhigh:codex'],
                                                    agents=dict(dwarf=['none'], qa=['none'])))
        self.assertIn('gpt-6.2-sol on codex', self.ok('pin', self.plan, 'a', 'sol:xhigh:codex').stdout)

    # ------------------------------------------------------------------------------------ dataset

    def test_each_change_emits_a_control_event_with_the_log_lines_fields(self):
        env = {k: v for k, v in self.env.items() if k != 'FORGE_DATASET'}
        self.run_control('set', self.plan, 'qa-threshold', 'P1', '--task', 'a', env=env)
        self.run_control('set', self.plan, 'timeout', '90', env=env)
        events = subprocess.run([sys.executable, str(ROOT / 'scripts/forge-dataset.py'), 'dump', '--kind', 'event'],
                                capture_output=True, text=True, env=env).stdout.splitlines()
        events = [e['data'] for e in map(json.loads, events) if e['data'].get('name') == 'control']
        by_key = {e['key']: e for e in events}
        self.assertEqual(set(by_key), {'qa-threshold', 'timeout'})
        for entry in self.log():
            event = by_key[entry['key']]
            for field in ('at', 'actor', 'action', 'key', 'value', 'previous'):
                self.assertEqual(event[field], '' if entry[field] is None else str(entry[field]), field)
        self.assertEqual(by_key['timeout']['previous'], '')

    # ------------------------------------------------------------------------------------ launcher

    def test_the_launcher_has_control(self):
        helped = subprocess.run([str(ROOT / 'forge'), 'control', '--help'], capture_output=True, text=True)
        self.assertEqual(helped.returncode, 0, helped.stderr)
        self.assertIn('usage: forge control', helped.stdout)
        listed = subprocess.run([str(ROOT / 'forge'), '--help'], capture_output=True, text=True).stdout
        self.assertRegex(listed, r'(?m)^  control  ')
        shown = subprocess.run([str(ROOT / 'forge'), 'control', 'show', str(self.plan), '--json'], capture_output=True,
                               text=True, env=self.env)
        self.assertEqual(json.loads(shown.stdout)['plan'], str(self.plan))

    # ------------------------------------------------------------------------------------ drain, resume, stop, max-parallel

    def test_drain_resume_and_stop_write_and_remove_their_files(self):
        self.live()
        self.ok('drain', self.plan)
        self.assertEqual((self.plan / 'drain').read_text(), '')
        self.assertTrue(self.show()['run']['drained'])
        self.ok('resume', self.plan)
        self.assertFalse((self.plan / 'drain').exists())
        self.assertFalse(self.show()['run']['drained'])
        self.ok('stop', self.plan)
        self.assertEqual((self.plan / 'stop').read_text(), 'graceful\n')
        self.assertEqual(self.show()['run']['stopping'], 'graceful')
        self.ok('stop', self.plan, '--now')
        self.assertEqual((self.plan / 'stop').read_text(), 'now\n')
        self.assertEqual(self.show()['run']['stopping'], 'now')
        self.assertEqual([(e['action'], e['key'], e['value'], e['actor']) for e in self.log()],
                         [('drain', None, None, 'cli'), ('resume', None, None, 'cli'),
                          ('stop', None, 'graceful', 'cli'), ('stop', None, 'now', 'cli')])

    def test_a_repeated_drain_or_a_resume_of_nothing_is_not_logged(self):
        self.live()
        self.ok('drain', self.plan)
        self.assertIn('nothing changed', self.ok('drain', self.plan).stdout)
        self.ok('resume', self.plan)
        self.assertIn('nothing changed', self.ok('resume', self.plan).stdout)
        self.assertEqual([e['action'] for e in self.log()], ['drain', 'resume'])

    def test_each_is_refused_when_no_scheduler_is_live(self):
        for args in (('drain',), ('resume',), ('stop',), ('stop', '--now'), ('set', '{plan}', 'max-parallel', '2')):
            with self.subTest(args):
                argv = [a.replace('{plan}', str(self.plan)) for a in args]
                if args[0] != 'set':
                    argv.append(str(self.plan))
                self.code(3, *argv)
        self.assertEqual(self.files(self.plan), ['control.lock', 'tasks', 'tasks.tsv'])
        self.assertEqual(self.log(), [])

    def test_max_parallel_takes_1_to_64_while_live(self):
        self.live()
        for bad in ('0', '65', 'x', '-1', ''):
            with self.subTest(bad):
                self.code(2, 'set', self.plan, 'max-parallel', bad)
        self.ok('set', self.plan, 'max-parallel', '64')
        self.ok('set', self.plan, 'max-parallel', '1')
        self.assertEqual((self.plan / 'max_parallel').read_text(), '1\n')
        self.assertEqual(self.show()['run']['max_parallel'], 1)
        self.assertEqual([(e['key'], e['value'], e['previous']) for e in self.log()],
                         [('max-parallel', '64', None), ('max-parallel', '1', '64')])

    def test_the_actor_and_json_work_as_on_the_other_commands(self):
        self.live()
        out = json.loads(self.ok('stop', self.plan, '--json', '--actor', 'ui').stdout)
        self.assertEqual(out['changed'], dict(action='stop', task=None, key=None, value='graceful', previous=None))
        self.assertEqual(out['controls']['run']['stopping'], 'graceful')
        self.assertEqual(self.log()[-1]['actor'], 'ui')

    def test_show_reports_no_drain_or_stop_when_not_live(self):
        self.put('drain', ''); self.put('stop', 'now\n'); self.put('max_parallel', '4')
        run = self.show()['run']
        self.assertEqual((run['drained'], run['stopping'], run['max_parallel']), (False, None, 4))

    # ------------------------------------------------------------------------------------ summaries

    def wait_for(self, path, text, seconds=20):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if path.exists() and text in path.read_text():
                return path.read_text()
            time.sleep(0.05)
        self.fail(f'{path.name} never held {text!r}: {path.read_text() if path.exists() else "(no file)"}')

    def test_summaries_at_plan_and_task_level_are_audited(self):
        self.live()   # a live scheduler notices the change itself: nothing is started here
        self.put('summaries_model', 'haiku:low\n')
        self.ok('set', self.plan, 'summaries', 'on')
        self.assertEqual((self.plan / 'summaries').read_text(), 'on\n')
        self.ok('set', self.plan, 'summaries', 'off', '--task', 'a', '--actor', 'ui')
        self.assertEqual((self.plan / 'tasks/a/summaries').read_text(), 'off\n')
        self.ok('set', self.plan, 'summaries', 'inherit', '--task', 'a')
        self.assertFalse((self.plan / 'tasks/a/summaries').exists())
        self.ok('set', self.plan, 'summaries', 'off')
        self.assertEqual((self.plan / 'summaries').read_text(), 'off\n')   # an explicit off, not a missing file
        self.ok('set', self.plan, 'summaries', 'off')                       # no change, not logged
        rows = [(e['actor'], e['task'], e['key'], e['value'], e['previous']) for e in self.log()]
        self.assertEqual(rows, [('cli', None, 'summaries', 'on', None), ('ui', 'a', 'summaries', 'off', None),
                                ('cli', 'a', 'summaries', 'inherit', 'off'), ('cli', None, 'summaries', 'off', 'on')])
        self.assertFalse((self.plan / 'summaries.out').exists())

    def test_summaries_model_changes_a_planned_run_and_default_drops_it(self):
        # #162: summaries.model reached only plans made after it was set; this changes one already planned
        self.ok('set', self.plan, 'summaries-model', 'haiku:low')
        self.assertEqual((self.plan / 'summaries_model').read_text(), 'haiku:low\n')
        self.assertIn('--spec haiku:low --role qa', (self.base / 'doctor.sh.calls').read_text())
        self.code(3, 'set', self.plan, 'summaries-model', 'bad:spec:x')
        for bad in ('two words', 'a,b', ''):
            self.code(2, 'set', self.plan, 'summaries-model', bad)
        self.code(2, 'set', self.plan, 'summaries-model', 'haiku:low', '--task', 'a')
        self.ok('set', self.plan, 'summaries-model', 'default')
        self.assertFalse((self.plan / 'summaries_model').exists())
        rows = [(e['key'], e['value'], e['previous']) for e in self.log()]
        self.assertEqual(rows, [('summaries-model', 'haiku:low', None), ('summaries-model', 'default', 'haiku:low')])

    def test_summaries_refuse_a_bad_value_and_inherit_at_run_level(self):
        for args in (('maybe',), ('inherit',), ('default',), ('maybe', '--task', 'a'), ('on', '--task', 'zz')):
            self.code(2, 'set', self.plan, 'summaries', *args)
        self.assertEqual(self.files(self.plan), ['tasks', 'tasks.tsv'])

    def summaries_env_off(self):
        # a model so the switch is taken, and FORGE_SUMMARIES=off so the summarize it starts dispatches nothing
        self.put('summaries_model', 'haiku:low\n')
        return dict(self.env, FORGE_SUMMARIES='off')

    def test_summaries_on_for_a_finished_run_starts_summarize_detached(self):
        env = self.summaries_env_off()
        self.ok('set', self.plan, 'summaries', 'off', '--task', 'b')
        self.assertEqual(self.run_control('set', self.plan, 'summaries', 'on', env=env).returncode, 0)
        out = self.wait_for(self.plan / 'summaries.out', 'skipped')   # forge summarize ran
        self.assertIn('a skipped env', out)
        self.assertIn('b skipped env', out)
        self.assertEqual([(e['key'], e['value']) for e in self.log()], [('summaries', 'off'), ('summaries', 'on')])

    def test_summaries_on_for_one_task_summarizes_only_that_task(self):
        env = self.summaries_env_off()
        self.assertEqual(self.run_control('set', self.plan, 'summaries', 'on', '--task', 'a', env=env).returncode, 0)
        out = self.wait_for(self.plan / 'summaries.out', 'skipped')
        self.assertIn('a skipped', out)
        self.assertNotIn('b ', out)

    def test_summaries_can_be_set_on_a_merged_task(self):
        # a MERGED task: the switch changes no behaviour of the run, and a finished task is where summaries matter
        self.put('tasks/b/merged', '')
        self.put('summaries_model', 'haiku:low\n')
        self.live()
        self.ok('set', self.plan, 'summaries', 'on', '--task', 'b')
        self.assertEqual((self.plan / 'tasks/b/summaries').read_text(), 'on\n')
        self.ok('set', self.plan, 'summaries', 'off', '--task', 'b')
        self.ok('set', self.plan, 'summaries', 'inherit', '--task', 'b')
        self.assertFalse((self.plan / 'tasks/b/summaries').exists())
        self.code(3, 'set', self.plan, 'qa-threshold', 'P1', '--task', 'b')   # the others still refuse a merged task

    # #163: a planned plan never reads the user's summaries.model again, so the switch needs the plan's own

    def user_features(self, **features):
        path = self.base / 'config' / 'forge' / 'decide.json'
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({'version': 1, 'features': features}))

    def side_settings(self):
        code = ('import json, sys; sys.path.insert(0, sys.argv[1]); import forge_side; '
                'print(json.dumps(forge_side.settings(sys.argv[2])))')
        out = subprocess.run([sys.executable, '-c', code, str(SCRIPT.parent), str(self.plan)], capture_output=True,
                             text=True, env=self.env, timeout=30)
        self.assertEqual(out.returncode, 0, out.stderr)
        return json.loads(out.stdout)

    def test_summaries_on_with_no_model_is_refused_with_the_command_that_sets_one(self):
        self.put('waves.tsv', '1\ta\n')
        self.user_features(summaries={'model': 'haiku:low'})   # set after planning: a planned plan never sees it
        self.live()
        for args in ((), ('--task', 'a')):
            out = self.code(3, 'set', self.plan, 'summaries', 'on', *args)
            self.assertIn('summaries need a model', out.stderr)
            self.assertIn(f'forge control set {self.plan} summaries-model SPEC', out.stderr)
        self.assertEqual(self.log(), [])
        self.assertFalse((self.plan / 'summaries').exists() or (self.plan / 'tasks/a/summaries').exists())
        # the reproduction's way out: the model for this plan, then the switch, and the summaries have their model
        self.ok('set', self.plan, 'summaries-model', 'haiku:low')
        self.ok('set', self.plan, 'summaries', 'on')
        self.assertEqual(self.side_settings()['summaries'], {'mode': 'on', 'model': 'haiku:low'})
        self.assertEqual([(e['key'], e['value']) for e in self.log()], [('summaries-model', 'haiku:low'),
                                                                        ('summaries', 'on')])

    def test_summaries_on_before_planning_takes_the_users_model(self):
        self.user_features(summaries={'model': 'haiku:low'})
        self.live()
        self.ok('set', self.plan, 'summaries', 'on')
        self.assertEqual(self.side_settings()['summaries']['model'], 'haiku:low')

    def test_summaries_model_default_is_refused_while_it_would_leave_no_model(self):
        self.put('waves.tsv', '1\ta\n')
        self.live()
        self.ok('set', self.plan, 'summaries-model', 'haiku:low')
        self.ok('set', self.plan, 'summaries', 'on', '--task', 'a')   # one task's override is enough to need it
        out = self.code(3, 'set', self.plan, 'summaries-model', 'default')
        self.assertIn('would leave this plan with no model', out.stderr)
        self.assertEqual((self.plan / 'summaries_model').read_text(), 'haiku:low\n')
        self.ok('set', self.plan, 'summaries', 'inherit', '--task', 'a')
        self.ok('set', self.plan, 'summaries-model', 'default')        # summaries off everywhere: dropping it is fine
        self.assertFalse((self.plan / 'summaries_model').exists())

    def test_summaries_model_default_before_planning_falls_back_on_the_users_model(self):
        self.user_features(summaries={'model': 'sol'})
        self.put('summaries', 'on\n'); self.put('summaries_model', 'haiku:low\n')
        self.ok('set', self.plan, 'summaries-model', 'default')
        self.assertEqual(self.side_settings()['summaries'], {'mode': 'on', 'model': 'sol'})

    def test_brief_model_changes_a_planned_run_and_default_is_refused_while_brief_is_on(self):
        self.put('waves.tsv', '1\ta\n'); self.put('brief', 'advisory\n'); self.put('brief_model', 'sol\n')
        self.ok('set', self.plan, 'brief-model', 'haiku:low')
        self.assertEqual((self.plan / 'brief_model').read_text(), 'haiku:low\n')
        self.assertIn('--spec haiku:low --role qa', (self.base / 'doctor.sh.calls').read_text())
        self.code(3, 'set', self.plan, 'brief-model', 'bad:spec:x')
        self.code(2, 'set', self.plan, 'brief-model', 'haiku:low', '--task', 'a')
        out = self.code(3, 'set', self.plan, 'brief-model', 'default')
        self.assertIn('no brief model', out.stderr)
        self.assertEqual(self.side_settings()['brief']['model'], 'haiku:low')
        self.put('brief', 'off\n')
        self.ok('set', self.plan, 'brief-model', 'default')
        self.assertEqual([(e['key'], e['value'], e['previous']) for e in self.log()],
                         [('brief-model', 'haiku:low', 'sol'), ('brief-model', 'default', 'haiku:low')])

    def test_summaries_off_starts_nothing(self):
        self.ok('set', self.plan, 'summaries', 'off')
        time.sleep(0.3)
        self.assertFalse((self.plan / 'summaries.out').exists())


if __name__ == '__main__':
    unittest.main()
