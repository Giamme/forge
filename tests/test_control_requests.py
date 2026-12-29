"""`forge control retry` and `forge control add` on a live run (#31): the CLI queues one request
file each, the scheduler applies or refuses it and logs one outcome line with the same id,
and no request outlives the scheduler. The scheduler cases use a worker standing in for
forge-parallel.sh, as test_schedule_live.py does; the last case drives a real run."""
import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import textwrap
import threading
import time
import unittest

import test_forge as fixtures

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_proc  # noqa: E402

CONTROL = ROOT / 'scripts/forge-control.py'

WORKER = r'''#!/bin/bash
cmd="$1"; plan="$2"; name="$3"; t="$plan/tasks/$name"
waitfor() { for _ in $(seq 1 1500); do [ -e "$1" ] && return 0; sleep 0.02; done; return 1; }
case "$cmd" in
  _task)
    n=$(( $(cat "$t/calls" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$t/calls"
    echo "$name start $n trigger=${FORGE_DATASET_TRIGGER:-}" >> "$plan/events.log"
    [ -f "$plan/hooks/$name.$n" ] && . "$plan/hooks/$name.$n"
    outcome="$(head -1 "$plan/outcomes/$name")"
    tail -n +2 "$plan/outcomes/$name" > "$plan/outcomes/$name.rest"; mv "$plan/outcomes/$name.rest" "$plan/outcomes/$name"
    echo "$outcome" > "$t/status"
    echo "$name end $outcome" >> "$plan/events.log"
    ;;
  _merge)
    [ -f "$plan/hold-merge/$name" ] && { touch "$plan/merging.$name"; waitfor "$plan/gate"; }
    if [ "$(cat "$t/status" 2>/dev/null)" = PASS ]; then touch "$t/merged"; echo "$name merged" >> "$plan/events.log"; fi
    ;;
  _prepare_retry)
    echo "$name prepared ${*:4}" >> "$plan/events.log"
    # A decision records how many automatic retries follow it, as the real preparation does.
    all="$*"
    case "$all" in *"--decide retry="*) n="${all#*--decide retry=}"; echo $(( ${n%% *} - 1 )) > "$t/decided.left" ;;
                   *"--decide "*) echo 0 > "$t/decided.left" ;; esac
    if [ "${4:-}" = --dwarf ]; then rm -f "$t/escalation.stop"
    elif [ -f "$t/escalation.stop" ]; then echo "split $name, or name a --dwarf" > "$t/split.suggested"; exit 3; fi
    rm -f "$t/status"
    ;;
  _waves)
    echo "waves" >> "$plan/events.log"
    ;;
  _accept)
    echo "$name accepted ${*:4} actor=${FORGE_ACCEPT_ACTOR:-}" >> "$plan/events.log"
    [ -f "$plan/hooks/accept-refuses" ] && { echo "forge: task '$name': the worktree changed since it was reviewed" >&2; exit 3; }
    echo PASS > "$t/status"; touch "$t/merged"; echo "$name merged" >> "$plan/events.log"
    echo "$name accepted by a human and merged"
    ;;
esac
'''

# Succeeds for any spec but `bad:spec:x`, and records how it was called.
STUB = textwrap.dedent('''\
    #!/bin/sh
    echo "$@" >> "$0.calls"
    [ "$2" = bad:spec:x ] && { echo "stub: bad:spec:x is not a pairing" >&2; exit 1; }
    exit 0
    ''')


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve(); self.plan = self.root / 'plan'; self.plan.mkdir()
        for sub in ('outcomes', 'hooks', 'hold-merge', 'tasks'):
            (self.plan / sub).mkdir()
        (self.plan / 'wt_root').write_text(str(self.root))
        self.worker = self.root / 'worker.sh'; self.worker.write_text(WORKER)
        self.stub = self.root / 'doctor.sh'; self.stub.write_text(STUB); self.stub.chmod(0o755)
        self.env = dict(os.environ, FORGE_DATASET='off', FORGE_CONTROL_DOCTOR=str(self.stub))
        self.rows = []

    def task(self, name, outcomes=('PASS',), deps='-', status=None, row=True):
        if row:
            self.rows.append(f'{name}\t{deps}\tlow\tf_{name}\tsol\topus\t{name.upper()}')
        (self.plan / 'outcomes' / name).write_text(''.join(o + '\n' for o in outcomes))
        root = self.plan / 'tasks' / name; root.mkdir(parents=True, exist_ok=True)
        (root / 'base_ref').write_text('base\n')
        (root / 'prompt.md').write_text('Do ' + name + '.\n')
        if status:
            (root / 'status').write_text(status + '\n')
        self.write_tasks()

    def write_tasks(self):
        (self.plan / 'tasks.tsv').write_text('\n'.join(self.rows) + '\n')

    def control(self, *args):
        return subprocess.run([sys.executable, str(CONTROL), *map(str, args)], capture_output=True, text=True,
                              env=self.env, timeout=60)

    def live(self):
        (self.plan / 'scheduler.live').write_text(json.dumps({'pid': os.getpid(), 'started': time.time()}))

    def log(self):
        path = self.plan / 'control.log'
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def outcomes(self):
        return [e for e in self.log() if e.get('actor') == 'scheduler']

    def requests(self):
        directory = self.plan / 'control.requests'
        return sorted(p.name for p in directory.iterdir()) if directory.exists() else []

    def events(self):
        f = self.plan / 'events.log'
        return f.read_text().splitlines() if f.exists() else []

    def status(self, name):
        root = self.plan / 'tasks' / name
        if (root / 'merged').exists():
            return 'MERGED'
        f = root / 'status'
        return f.read_text().strip() if f.exists() else 'PENDING'

    def start(self, *extra, capacity=3):
        command = [sys.executable, str(ROOT / 'scripts/forge-schedule.py'), str(self.worker), str(self.plan),
                   str(capacity), *map(str, extra)]
        proc = subprocess.Popen(command, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.addCleanup(lambda: proc.poll() is None and proc.kill())
        return proc

    def wait_for(self, condition, what, timeout=20):
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            if condition():
                return
            time.sleep(0.02)
        self.fail('timed out waiting for ' + what)


class CliTests(Base):
    def test_retry_and_add_write_a_request_and_log_it(self):
        self.task('a', status='FAIL')
        self.task('n')
        self.live()
        result = self.control('retry', self.plan, 'a', '--dwarf', 'sol:xhigh:codex', '--json')
        self.assertEqual(result.returncode, 0, result.stderr)
        first = json.loads(result.stdout)
        self.assertEqual(first['queued'], True)
        self.assertEqual(self.control('add', self.plan, 'n').returncode, 0)
        self.assertEqual(self.control('retry', self.plan, 'a', '--actor', 'ui').returncode, 0)
        names = self.requests()
        self.assertEqual(len(names), 3)
        self.assertEqual(names[0], first['request'])
        bodies = [json.loads((self.plan / 'control.requests' / n).read_text()) for n in names]
        self.assertEqual([(b['verb'], b['task'], b['dwarf'], b['actor']) for b in bodies],
                         [('retry', 'a', 'sol:xhigh:codex', 'cli'), ('add', 'n', None, 'cli'), ('retry', 'a', None, 'ui')])
        self.assertEqual([(e['action'], e['task'], e['value'], e['request']) for e in self.log()],
                         [('retry', 'a', 'sol:xhigh:codex', names[0]), ('add', 'n', None, names[1]),
                          ('retry', 'a', None, names[2])])
        self.assertIn('--spec sol:xhigh:codex --role dwarf', (self.root / 'doctor.sh.calls').read_text())

    def test_retry_refusals(self):
        self.task('a', status='FAIL')
        self.task('m', status='PASS')
        (self.plan / 'tasks/m/merged').write_text('')
        cases = [
            ('not live', 3, ('retry', self.plan, 'a'), False),
            ('merged', 3, ('retry', self.plan, 'm'), True),
            ('unknown task', 2, ('retry', self.plan, 'zz'), True),
            ('bad dwarf', 3, ('retry', self.plan, 'a', '--dwarf', 'bad:spec:x'), True),
            ('dwarf with a space', 2, ('retry', self.plan, 'a', '--dwarf', 'sol high'), True),
        ]
        for what, code, args, live in cases:
            with self.subTest(what):
                (self.plan / 'scheduler.live').unlink(missing_ok=True)
                if live:
                    self.live()
                result = self.control(*args)
                self.assertEqual(result.returncode, code, result.stdout + result.stderr)
        self.live()
        (self.plan / 'fractal-selection.json').write_text('{"enabled": true}')   # made with Fractal, which forge removed
        refused = self.control('retry', self.plan, 'a')
        self.assertEqual(refused.returncode, 3)
        self.assertIn('made with Fractal, which forge 0.23 removed', refused.stderr)
        (self.plan / 'fractal-selection.json').unlink()
        self.assertEqual(self.requests(), [])
        self.assertEqual(self.control('retry', self.plan, 'a').returncode, 0)   # the valid control

    def test_add_validates_the_row_like_plan_would(self):
        self.task('a')
        self.live()
        good = 'n\ta\tmedium\tsrc/n.py\tsol:high:codex\topus:xhigh:claude\tNew'
        (self.plan / 'tasks/n').mkdir()
        (self.plan / 'tasks/n/prompt.md').write_text('Do n.\n')
        mutations = [
            ('six columns', good.rsplit('\t', 1)[0]),
            ('bad difficulty', good.replace('medium', 'huge')),
            ('unknown dep', good.replace('\ta\t', '\tzz\t')),
            ('self cycle', good.replace('\ta\t', '\tn\t')),
            ('empty files', good.replace('src/n.py', '-')),
            ('unassigned dwarf', good.replace('sol:high:codex', 'UNASSIGNED')),
            ('pooled dwarf', good.replace('sol:high:codex', 'sol,astra')),
            ('dash qa', good.replace('opus:xhigh:claude', '-')),
            ('doctor refuses the qa', good.replace('opus:xhigh:claude', 'bad:spec:x')),
        ]
        for what, row in mutations:
            with self.subTest(what):
                (self.plan / 'tasks.tsv').write_text('\n'.join(self.rows + [row]) + '\n')
                result = self.control('add', self.plan, 'n')
                self.assertIn(result.returncode, (2, 3), what)
        with self.subTest('missing prompt'):
            (self.plan / 'tasks.tsv').write_text('\n'.join(self.rows + [good]) + '\n')
            (self.plan / 'tasks/n/prompt.md').write_text('  \n')
            self.assertEqual(self.control('add', self.plan, 'n').returncode, 2)
            (self.plan / 'tasks/n/prompt.md').write_text('Do n.\n')
        with self.subTest('duplicate id'):
            (self.plan / 'tasks.tsv').write_text('\n'.join(self.rows + [good, good]) + '\n')
            self.assertEqual(self.control('add', self.plan, 'n').returncode, 2)
        self.assertEqual(self.requests(), [])
        (self.plan / 'tasks.tsv').write_text('\n'.join(self.rows + [good]) + '\n')
        result = self.control('add', self.plan, 'n')                       # the valid control
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('--spec opus:xhigh:claude --role qa', (self.root / 'doctor.sh.calls').read_text())

    def test_a_cyclic_add_is_refused_and_waves_stay(self):
        self.task('a')
        self.live()
        (self.plan / 'waves.tsv').write_text('1\ta\n')
        rows = self.rows[:]
        rows[0] = rows[0].replace('\t-\t', '\tn\t')          # a now depends on n, and n on a
        rows.append('n\ta\tlow\tf_n\tsol\topus\tN')
        (self.plan / 'tasks.tsv').write_text('\n'.join(rows) + '\n')
        (self.plan / 'tasks/n').mkdir(); (self.plan / 'tasks/n/prompt.md').write_text('Do n.\n')
        result = self.control('add', self.plan, 'n')
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertIn('cycle', result.stderr)
        self.assertEqual((self.plan / 'waves.tsv').read_text(), '1\ta\n')
        # And the waves entry the scheduler calls fails without touching them either.
        (self.plan / 'deferrals.txt').write_text('kept\n')
        waves = subprocess.run(['bash', str(ROOT / 'scripts/forge-parallel.sh'), '_waves', str(self.plan)],
                               capture_output=True, text=True, timeout=60)
        self.assertNotEqual(waves.returncode, 0)
        self.assertEqual((self.plan / 'waves.tsv').read_text(), '1\ta\n')
        self.assertEqual((self.plan / 'deferrals.txt').read_text(), 'kept\n')
        self.assertEqual(sorted(p.name for p in self.plan.glob('.*')), [])


class AcceptCliTests(Base):
    """forge control accept (#138): a person's override of a reviewer, queued into a live run."""

    def test_accept_writes_a_request_with_its_reason_and_logs_who_asked(self):
        self.task('x', status='NEEDS_DECISION')
        self.live()
        result = self.control('accept', self.plan, 'x', '--reason', '  the  P2 is a  test-only nit ', '--approved',
                              '--actor', 'ui', '--json')
        self.assertEqual(result.returncode, 0, result.stderr)
        [name] = self.requests()
        self.assertEqual(json.loads(result.stdout)['request'], name)
        body = json.loads((self.plan / 'control.requests' / name).read_text())
        self.assertEqual((body['verb'], body['task'], body['reason'], body['approved'], body['actor']),
                         ('accept', 'x', 'the P2 is a test-only nit', True, 'ui'))
        [entry] = self.log()
        self.assertEqual((entry['action'], entry['task'], entry['actor'], entry['reason'], entry['request']),
                         ('accept', 'x', 'ui', 'the P2 is a test-only nit', name))

    def test_accept_refusals(self):
        self.task('x', status='NEEDS_DECISION')
        self.task('f', status='FAIL')
        self.task('p', status='PASS')
        self.task('m', status='PASS')
        (self.plan / 'tasks/m/merged').write_text('')
        good = ('--reason', 'fine as it is', '--approved')
        cases = [
            ('not live', 3, ('x',) + good, False),
            ('no --approved', 2, ('x', '--reason', 'fine as it is'), True),
            ('no --reason', 2, ('x', '--approved'), True),
            ('a blank reason', 2, ('x', '--reason', '   ', '--approved'), True),
            ('a reason over 2000 characters', 2, ('x', '--reason', 'r' * 2001, '--approved'), True),
            ('a task with no verdict to override', 3, ('p',) + good, True),
            ('a merged task', 3, ('m',) + good, True),
            ('an unknown task', 2, ('zz',) + good, True),
        ]
        for what, code, args, live in cases:
            with self.subTest(what):
                (self.plan / 'scheduler.live').unlink(missing_ok=True)
                if live:
                    self.live()
                result = self.control('accept', self.plan, *args)
                self.assertEqual(result.returncode, code, result.stdout + result.stderr)
                if what == 'not live':   # with no run it accepts now (test_control_idle.py): here there is no work yet
                    self.assertIn('no reviewed work to accept', result.stderr)
        self.assertEqual(self.requests(), [])
        self.live()
        for task in ('x', 'f'):                                               # the valid controls
            self.assertEqual(self.control('accept', self.plan, task, *good).returncode, 0)
        self.assertEqual(len(self.requests()), 2)


class SchedulerTests(Base):
    def queue(self, verb, task, dwarf=None):
        """What `forge control` writes; liveness is the scheduler's own."""
        args = [verb, self.plan, task] + (['--dwarf', dwarf] if dwarf else []) + ['--json']
        result = self.control(*args)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)['request']

    def test_a_stopped_task_is_retried_on_the_named_model_while_the_run_goes_on(self):
        self.task('x', status='FAIL')
        (self.plan / 'tasks/x/escalation.stop').write_text('3\tsol\n')
        self.task('a')
        self.task('b')
        (self.plan / 'hooks/a.1').write_text('waitfor "$plan/tasks/x/merged"\n')
        proc = self.start('--retry-failed', 1)
        self.wait_for(lambda: (self.plan / 'scheduler.live').exists(), 'the scheduler to go live')
        request = self.queue('retry', 'x', 'sol:xhigh:codex')
        _, err = proc.communicate(timeout=60)
        self.assertEqual(proc.returncode, 0, err)
        self.assertEqual([self.status(n) for n in 'xab'], ['MERGED'] * 3)
        self.assertIn('x prepared --dwarf sol:xhigh:codex', self.events())
        self.assertIn('x start 1 trigger=human', self.events())
        self.assertFalse((self.plan / 'tasks/x/retries.used').exists())     # no automatic budget spent
        [line] = self.outcomes()
        self.assertEqual((line['request'], line['action'], line['task'], line['value'], line['outcome'], line['reason']),
                         (request, 'retry', 'x', 'sol:xhigh:codex', 'applied', None))
        self.assertIn('forge: control: retry x applied', err)
        self.assertEqual(self.requests(), [])

    def test_without_a_dwarf_the_policy_stop_refuses_the_retry(self):
        self.task('x', status='FAIL')
        (self.plan / 'tasks/x/escalation.stop').write_text('3\tsol\n')
        self.task('a')
        (self.plan / 'hooks/a.1').write_text('waitfor "$plan/tasks/x/split.suggested"; sleep 0.3\n')
        proc = self.start()
        self.wait_for(lambda: (self.plan / 'scheduler.live').exists(), 'the scheduler to go live')
        self.queue('retry', 'x')
        proc.communicate(timeout=60)
        [line] = self.outcomes()
        self.assertEqual((line['outcome'], line['reason']), ('refused', 'split x, or name a --dwarf'))
        self.assertEqual(self.status('x'), 'FAIL')

    def test_a_retry_of_a_running_task_is_refused_and_logged(self):
        self.task('a')
        (self.plan / 'hooks/a.1').write_text('waitfor "$plan/release"\n')
        proc = self.start()
        self.wait_for(lambda: (self.plan / 'tasks/a/calls').exists(), 'a to start')
        request = self.queue('retry', 'a')
        self.wait_for(lambda: self.outcomes(), 'the outcome line')
        told = self.control('retry', self.plan, 'a', '--wait')     # --wait says it to who asked
        (self.plan / 'release').write_text('')
        proc.communicate(timeout=60)
        line = self.outcomes()[0]
        self.assertEqual((line['request'], line['outcome'], line['reason']), (request, 'refused', 'the task is running'))
        self.assertEqual((told.returncode, told.stdout), (3, ''))
        self.assertIn('the run refused it: the task is running', told.stderr)
        self.assertEqual(self.events().count('a start 1 trigger='), 1)

    def test_a_request_waits_for_a_run_that_gets_ready(self):
        self.task('x', status='FAIL')
        self.task('a')
        (self.plan / 'hooks/a.1').write_text('waitfor "$plan/tasks/x/merged"\n')
        (self.plan / 'schedule.holder').write_text(json.dumps({'pid': os.getpid(), 'command': 'run', 'at': time.time()}))
        told = {}
        asks = threading.Thread(target=lambda: told.update(by=self.control('retry', self.plan, 'x', '--wait')))
        asks.start()
        asks.join(1)
        self.assertEqual(told, {})
        proc = self.start()
        asks.join(60)
        _, err = proc.communicate(timeout=60)
        self.assertEqual((told['by'].returncode, told['by'].stdout), (0, 'the run took it: retry of task x\n'), told['by'].stderr)
        self.assertEqual((proc.returncode, self.status('x')), (0, 'MERGED'), err)

    def test_waiting_for_a_run_that_is_gone_ends_with_it(self):
        self.task('x', status='FAIL')
        with subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(1)']) as gone:
            threading.Thread(target=gone.wait).start()     # else it stays in the list of processes
            (self.plan / 'scheduler.live').write_text(json.dumps({'pid': gone.pid, 'started': time.time()}))
            told = self.control('retry', self.plan, 'x', '--wait')
        self.assertEqual(told.returncode, 3, told.stdout)
        self.assertIn('the run ended before it came to it', told.stderr)

    def test_a_row_added_mid_run_runs_after_its_dependency(self):
        self.task('a')
        (self.plan / 'hooks/a.1').write_text('waitfor "$plan/release"\n')
        proc = self.start()
        self.wait_for(lambda: (self.plan / 'tasks/a/calls').exists(), 'a to start')
        self.rows.append('n\ta\tlow\tf_n\tsol:high:codex\topus:xhigh:claude\tN')
        self.task('n', row=False)
        self.write_tasks()
        self.queue('add', 'n')
        self.wait_for(lambda: self.outcomes(), 'the outcome line')
        self.assertEqual(self.status('n'), 'PENDING')        # its dependency is still running
        (self.plan / 'release').write_text('')
        _, err = proc.communicate(timeout=60)
        self.assertEqual(proc.returncode, 0, err)
        self.assertEqual((self.status('a'), self.status('n')), ('MERGED', 'MERGED'))
        events = self.events()
        self.assertLess(events.index('a merged'), events.index('n start 1 trigger='))
        self.assertIn('waves', events)
        self.assertEqual(self.outcomes()[0]['outcome'], 'applied')

    def test_a_request_left_by_a_dead_scheduler_is_refused_at_start(self):
        self.task('x', status='FAIL')
        self.task('a')
        self.live()
        request = self.queue('retry', 'x')
        (self.plan / 'scheduler.live').write_text(json.dumps({'pid': 999999, 'started': 1}))   # it died
        proc = self.start()
        proc.communicate(timeout=60)
        [line] = self.outcomes()
        self.assertEqual((line['request'], line['outcome'], line['reason']), (request, 'refused', 'left by an earlier run'))
        self.assertEqual(self.status('x'), 'FAIL')
        self.assertNotIn('x prepared', ' '.join(self.events()))

    def test_every_request_gets_exactly_one_outcome_even_at_shutdown(self):
        # The scheduler is held in its last merge and interrupted there: it leaves the loop
        # without another pass, so only live_stop can settle the request queued meanwhile.
        self.task('x', status='FAIL')
        self.task('a')
        (self.plan / 'hold-merge/a').write_text('')
        proc = self.start()
        self.wait_for(lambda: (self.plan / 'merging.a').exists(), 'the last merge')
        late = self.queue('retry', 'x')
        proc.send_signal(signal.SIGTERM)
        time.sleep(0.2)
        (self.plan / 'gate').write_text('')
        proc.communicate(timeout=60)
        self.assertEqual(proc.returncode, 130)
        [line] = self.outcomes()
        self.assertEqual((line['request'], line['outcome'], line['reason']), (late, 'refused', 'run ended'))
        self.assertEqual(self.requests(), [])
        # The same at a normal exit: a request queued during the last merge is decided once.
        for f in ('gate', 'merging.a', 'tasks/a/merged', 'tasks/a/status', 'tasks/a/calls', 'control.log'):
            (self.plan / f).unlink(missing_ok=True)
        (self.plan / 'outcomes/a').write_text('PASS\n')
        proc = self.start()
        self.wait_for(lambda: (self.plan / 'merging.a').exists(), 'the last merge')
        ids = [self.queue('retry', 'x'), self.queue('retry', 'a')]
        (self.plan / 'gate').write_text('')
        proc.communicate(timeout=60)
        self.assertEqual(sorted(e['request'] for e in self.outcomes()), sorted(ids))
        self.assertEqual(self.requests(), [])


class AcceptSchedulerTests(Base):
    def accept(self, task):
        result = self.control('accept', self.plan, task, '--reason', 'tolerable', '--approved', '--json')
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)['request']

    def test_an_accept_merges_the_stopped_task_and_its_dependent_runs_in_the_same_run(self):
        self.task('x', status='NEEDS_DECISION')
        self.task('d', deps='x')
        self.task('a')
        (self.plan / 'hooks/a.1').write_text('waitfor "$plan/tasks/d/merged"\n')   # keeps the run live meanwhile
        proc = self.start()
        self.wait_for(lambda: (self.plan / 'tasks/a/calls').exists(), 'a to start')
        request = self.accept('x')
        _, err = proc.communicate(timeout=60)
        self.assertEqual(proc.returncode, 0, err)
        self.assertEqual([self.status(n) for n in 'xda'], ['MERGED'] * 3)
        self.assertIn('x accepted --reason tolerable --approved actor=cli', self.events())
        self.assertLess(self.events().index('x merged'), self.events().index('d start 1 trigger='))
        self.assertEqual(self.events().count('x start 1 trigger='), 0)     # no attempt was spent on it
        [line] = self.outcomes()
        self.assertEqual((line['request'], line['action'], line['task'], line['outcome']), (request, 'accept', 'x', 'applied'))
        self.assertIn('forge: control: accept x applied', err)

    def test_a_refused_accept_logs_why_and_leaves_the_task(self):
        self.task('x', status='NEEDS_DECISION')
        self.task('a')
        (self.plan / 'hooks/accept-refuses').write_text('')
        (self.plan / 'hooks/a.1').write_text('waitfor "$plan/release"\n')
        proc = self.start()
        self.wait_for(lambda: (self.plan / 'tasks/a/calls').exists(), 'a to start')
        self.accept('x')
        self.wait_for(lambda: self.outcomes(), 'the outcome line')
        (self.plan / 'release').write_text('')
        proc.communicate(timeout=60)
        [line] = self.outcomes()
        self.assertEqual((line['outcome'], line['reason']),
                         ('refused', "task 'x': the worktree changed since it was reviewed"))
        self.assertEqual(self.status('x'), 'NEEDS_DECISION')

    def test_an_accept_of_a_task_that_is_ending_waits_for_its_end(self):
        self.task('a', outcomes=('FAIL',))
        (self.plan / 'hooks/a.1').write_text('echo FAIL > "$t/status"; waitfor "$plan/release"\n')
        proc = self.start()
        self.wait_for(lambda: self.status('a') == 'FAIL', 'a to write its verdict')
        told = subprocess.Popen([sys.executable, str(CONTROL), 'accept', str(self.plan), 'a', '--reason', 'tolerable', '--approved', '--wait'],
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=self.env)
        self.wait_for(self.requests, 'the request')
        time.sleep(0.3)
        self.assertEqual((self.outcomes(), told.poll()), ([], None))     # its process is still there
        (self.plan / 'release').write_text('')
        out, err = told.communicate(timeout=60)
        self.assertEqual((told.returncode, out), (0, 'the run took it: accept of task a\n'), err)
        proc.communicate(timeout=60)
        self.assertEqual([(line['outcome'], line['reason']) for line in self.outcomes()], [('applied', None)])
        events = self.events()
        self.assertLess(events.index('a end FAIL'), events.index('a accepted --reason tolerable --approved actor=cli'))


class LockMessageTests(unittest.TestCase):
    """A command the plan lock refuses names the holder and what to run instead (#138)."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.plan = Path(tmp.name).resolve() / 'plan'; self.plan.mkdir()
        (self.plan / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\n')
        holder = subprocess.Popen([sys.executable, '-c', textwrap.dedent('''
            import fcntl, sys, time
            lock = open(sys.argv[1], "a"); fcntl.flock(lock, fcntl.LOCK_EX); print("held", flush=True); time.sleep(60)
            '''), str(self.plan / 'schedule.lock')], stdout=subprocess.PIPE, text=True)
        self.addCleanup(lambda: (holder.kill(), holder.wait(), holder.stdout.close()))
        self.assertEqual(holder.stdout.readline().strip(), 'held')
        self.holder = holder.pid

    def accept(self):
        return subprocess.run(['bash', str(ROOT / 'scripts/forge-parallel.sh'), 'accept', str(self.plan), 'a',
                               '--reason', 'r', '--approved'], capture_output=True, text=True, timeout=60,
                              env=dict(os.environ, FORGE_DATASET='off'))

    def test_a_live_run_holding_the_lock_is_named_with_the_live_accept(self):
        (self.plan / 'schedule.holder').write_text(json.dumps({'pid': self.holder, 'command': 'run', 'at': time.time()}))
        (self.plan / 'scheduler.live').write_text(json.dumps({'pid': self.holder}))
        result = self.accept()
        self.assertEqual(result.returncode, 3, result.stderr)
        self.assertIn('locked by forge-parallel.sh run (pid %d' % self.holder, result.stderr)
        self.assertIn('forge control accept %s <task> --reason TEXT --approved' % self.plan, result.stderr)
        self.assertIn('`forge watch %s`, which ends when it does' % self.plan, result.stderr)
        self.assertNotIn('Errno', result.stderr)

    def test_another_command_holding_the_lock_is_waited_for(self):
        (self.plan / 'schedule.holder').write_text(json.dumps({'pid': self.holder, 'command': 'integrate'}))
        result = self.accept()
        self.assertEqual(result.returncode, 3, result.stderr)
        self.assertIn('locked by forge-parallel.sh integrate (pid %d)' % self.holder, result.stderr)
        self.assertIn('Wait for it to finish', result.stderr)
        self.assertNotIn('forge control', result.stderr)

    def test_stop_now_leaves_an_integrate_alone_once_it_merges(self):
        def stop(command):
            (self.plan / 'schedule.holder').write_text(json.dumps(
                {'pid': self.holder, 'command': command, 'id': forge_proc.process_identity(self.holder)}))
            told = subprocess.run([sys.executable, str(CONTROL), 'stop', str(self.plan), '--now'], capture_output=True,
                                  text=True, env=dict(os.environ, FORGE_DATASET='off'), timeout=60)
            return told.returncode, told.stderr

        merging = self.plan / 'integrate-1700000000-7/merging'
        merging.parent.mkdir()
        merging.touch()
        (self.plan / 'integrate-1700000000.log').touch()     # of one that was started on its own
        for command, why in (('integrate', 'is merging into your branch now'), ('accept', 'there is nothing to stop')):
            code, said = stop(command)
            self.assertEqual(code, 3)
            self.assertIn(why, said)
        self.assertTrue(forge_proc.pid_alive(self.holder))
        merging.unlink()
        self.assertEqual(stop('integrate'), (0, ''))

    def test_without_a_holder_record_it_still_says_the_plan_is_locked(self):
        result = self.accept()
        self.assertEqual(result.returncode, 3, result.stderr)
        self.assertIn('is locked by another forge command', result.stderr)
        self.assertNotIn('Errno', result.stderr)


class EndToEndTests(unittest.TestCase):
    git = fixtures.ForgeTests.git
    run_script = fixtures.ForgeTests.run_script
    plan = fixtures.ForgeTests.plan
    scenario = fixtures.ForgeTests.scenario

    def setUp(self):
        fixtures.ForgeTests.setUp(self)

    def test_control_retry_with_a_dwarf_against_a_live_run(self):
        p = self.plan('-')
        # a's first review fails; b keeps the run busy long enough to ask for the retry.
        self.scenario({'a.qa.1': {'verdict': 'FAIL', 'findings': '- [P2] the change is wrong'},
                       'a.dwarf.2': {'content': 'fixed'}, 'b.dwarf.1': {'sleep': 8}})
        out = {}
        runner = threading.Thread(target=lambda: out.update(r=self.run_script('forge-parallel.sh', 'run', p)))
        runner.start()
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline and not ((p / 'tasks/a/status').exists()
                                                   and (p / 'tasks/a/status').read_text().strip() == 'FAIL'):
            time.sleep(0.05)
        # The status is written before the task's process is done; a retry of a running task is refused.
        while time.monotonic() < deadline and subprocess.run(['/usr/bin/pgrep', '-f', f'_task {p} a$'],
                                                             stdout=subprocess.DEVNULL).returncode == 0:
            time.sleep(0.05)
        time.sleep(0.3)
        result = subprocess.run([sys.executable, str(CONTROL), 'retry', str(p), 'a', '--dwarf', 'opus:high:claude'],
                                capture_output=True, text=True, env=self.env, timeout=60)
        self.assertEqual(result.returncode, 0, result.stderr)
        runner.join(120)
        self.assertEqual(out['r'].returncode, 0, out['r'].stdout)
        self.assertTrue((p / 'tasks/a/merged').exists())
        self.assertEqual([line.split('\t')[4] for line in (p / 'tasks.tsv').read_text().splitlines()
                          if line.startswith('a\t')], ['opus:high:claude'])
        record = (p / 'tasks/a/escalations.tsv').read_text().splitlines()[-1].split('\t')
        self.assertEqual(record[2:], ['sol', 'opus:high:claude', 'retry'])


    def test_control_accept_merges_a_failed_task_into_the_live_run(self):
        p = self.plan('-')
        self.scenario({'a.qa.1': {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] a.txt:1 — a nit the user accepts'},
                       'b.dwarf.1': {'sleep': 8}})
        out = {}
        runner = threading.Thread(target=lambda: out.update(r=self.run_script('forge-parallel.sh', 'run', p)))
        runner.start()
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline and not ((p / 'tasks/a/status').exists()
                                                   and (p / 'tasks/a/status').read_text().strip() == 'FAIL'):
            time.sleep(0.05)
        while time.monotonic() < deadline and subprocess.run(['/usr/bin/pgrep', '-f', f'_task {p} a$'],
                                                             stdout=subprocess.DEVNULL).returncode == 0:
            time.sleep(0.05)
        time.sleep(0.3)
        result = subprocess.run([sys.executable, str(CONTROL), 'accept', str(p), 'a', '--reason', 'the nit can wait',
                                 '--approved'], capture_output=True, text=True, env=self.env, timeout=60)
        self.assertEqual(result.returncode, 0, result.stderr)
        runner.join(120)
        self.assertEqual(out['r'].returncode, 0, out['r'].stdout)
        self.assertTrue((p / 'tasks/a/merged').exists())
        accepted = (p / 'tasks/a/accepted.by').read_text()
        self.assertIn('reason=the nit can wait', accepted)
        self.assertIn('actor=cli', accepted)
        self.assertIn('a nit the user accepts', (p / 'tasks/a/known_issues.md').read_text())
        self.assertIn('forge: control: accept a applied', out['r'].stdout)


if __name__ == '__main__':
    unittest.main()
