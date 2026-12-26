"""forge-guard.py: the process-group session wrapper, the reaper, and the promise scan."""
import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import contextlib
import importlib.util
import io
import os
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

# MSYS2's procps-ng installs its ps as procps; /bin/ps there is Cygwin's, which has no -o.
# As test_forge.PS: this module runs on native Windows too, where test_forge (fcntl) cannot load.
PS = '/usr/bin/procps' if os.path.exists('/usr/bin/procps') else '/bin/ps'

ROOT = Path(__file__).resolve().parents[1]
GUARD = ROOT / 'scripts' / 'forge-guard.py'

spec = importlib.util.spec_from_file_location('forge_guard', GUARD)
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)


alive = guard.forge_proc.pid_alive


def running(pid):
    """False once the pid is dead or a zombie; ps knows, kill(0) does not."""
    state = subprocess.run([PS, '-p', str(pid), '-o', 'stat='], stdout=subprocess.PIPE, text=True).stdout.strip()
    return bool(state) and not state.startswith('Z')


def wait_until(predicate, seconds=10.0):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.05)
    return predicate()


def run(*args, **kwargs):
    return subprocess.run([sys.executable, str(GUARD), *map(str, args)], stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, text=True, timeout=30, **kwargs)


# (message, the pattern names that must be reported). Positives are phrased the way an
# implementer's last message actually promises later work.
PROMISES = [
    ("The full suite is running in the background; I'll check the result shortly.", {'background', 'ill_do'}),
    ('Tests are still running.', {'still_running'}),
    ('The migration is still in progress.', {'still_running'}),
    ('It is still running and I will report back when it ends.', {'still_running', 'report_back'}),
    ("I'll report back with the numbers.", {'report_back', 'ill_do'}),
    ("Once it finishes I'll verify the output.", {'once_it_finishes', 'ill_do'}),
    ('Once the build completes, the numbers will be in build.log.', {'once_it_finishes'}),
    ("I'll run the integration tests next.", {'ill_do'}),
    ("Next I'll measure the bundle size.", {'next_ill'}),
    ('Next, I will wire the handler.', {'next_ill'}),
    ('I will continue with the remaining endpoints.', {'will_continue'}),
    ('The import will finish later tonight.', {'will_continue'}),
    ('To be continued.', {'to_be_continued'}),
    ("I'm waiting for the server to come up.", {'waiting_for'}),
    ('I am still waiting on the build.', {'waiting_for'}),
    ('Implemented the feature. Remaining checks:', {'trailing_colon'}),
    ('Done with the parser.\n\nStill to do:\n', {'trailing_colon'}),
    ('I will verify the migration once the DB is up.', {'ill_do'}),
    ("I’ll follow up on the failing case.", {'ill_do'}),
]
# Past-tense reports and descriptions of code, which look similar and must stay quiet.
CLEAN = [
    'I ran the suite in the background and it finished: 120 passed.',
    'It ran in the background and passed.',
    'The dev server was started in the background and exited cleanly once the checks completed.',
    'The job is no longer running; the process completed in 4s.',
    'The change adds a retry to the background job scheduler.',
    'The function will continue to work for existing callers.',
    'This change continues to honour the old flag.',
    'I changed the waiting for lock logic in queue.py.',
    'Implemented the handler and verified with npm test: 42 passed.',
    'Summary:\n- fixed the bug\n- added a test\nAll 12 tests passed.',
    'I checked the output and it matches.',
    'The next step for the team is to deploy.',
    'Remaining work is out of scope.',
    'Result: PASS',
    '',
    '   \n\n',
]


class PromiseScanTests(unittest.TestCase):
    def test_positives(self):
        for message, expected in PROMISES:
            with self.subTest(message):
                found = {name for name, _ in guard.scan_promises(message)}
                self.assertTrue(expected <= found, (expected, found))

    def test_negatives(self):
        for message in CLEAN:
            with self.subTest(message):
                self.assertEqual(guard.scan_promises(message), [])

    def test_excerpt_is_the_offending_sentence(self):
        text = 'All tests pass. The suite is still running in CI. Nothing else.'
        [(name, excerpt)] = guard.scan_promises(text)
        self.assertEqual((name, excerpt), ('still_running', 'The suite is still running in CI'))

    def test_cli_prints_pattern_tab_excerpt_and_nothing_when_clean(self):
        with tempfile.TemporaryDirectory() as tmp:
            message = Path(tmp) / 'dwarf.last'
            message.write_text("The server keeps running in the background.\n")
            result = run('promises', message)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stdout.splitlines(), ['background\tThe server keeps running in the background'])
            message.write_text('Done. All 3 tests pass.\n')
            self.assertEqual(run('promises', message).stdout, '')
            self.assertEqual(run('promises', Path(tmp) / 'absent').returncode, 0)

    def test_only_the_tail_is_scanned(self):
        with tempfile.TemporaryDirectory() as tmp:
            message = Path(tmp) / 'dwarf.last'
            message.write_text("I'll check the logs next.\n" + 'filler line that says nothing much.\n' * 400 + 'Final answer: all done.\n')
            self.assertEqual(run('promises', message).stdout, '')
            self.assertEqual(run('promises', message, '--tail-bytes', 100000).stdout.split('\t')[0], 'ill_do')
            # A promise inside the window is found, and a cut that lands mid-sentence is not reported.
            message.write_text('x' * 5000 + ' and then the tail ends with I will report back.')
            self.assertEqual(run('promises', message).stdout.split('\t')[0], 'report_back')
            message.write_text('word ' * 2000 + "I'll")
            self.assertEqual(run('promises', message, '--tail-bytes', '50').stdout, '')

    def test_bad_usage(self):
        self.assertEqual(run().returncode, 2)
        self.assertEqual(run('promises').returncode, 2)
        self.assertEqual(run('promises', 'f', '--tail-bytes', 'many').returncode, 2)
        self.assertEqual(run('nonsense').returncode, 2)


class SessionTests(unittest.TestCase):
    def test_ping(self):
        self.assertEqual(run('ping').stdout, 'ok\n')

    def test_same_pid_new_session_and_group(self):
        probe = 'import os; print(os.getpid(), os.getpgrp(), os.getsid(0))'
        process = subprocess.Popen([sys.executable, str(GUARD), 'session', '--', sys.executable, '-c', probe],
                                   stdout=subprocess.PIPE, text=True)
        out, _ = process.communicate(timeout=30)
        pid, pgid, sid = map(int, out.split())
        self.assertEqual(pid, process.pid)                 # exec, not spawn: $! stays the harness pid
        self.assertEqual((pgid, sid), (pid, pid))          # so the pid doubles as the group id

    def test_arguments_and_stdin_reach_the_command_untouched(self):
        script = 'import sys; print(sys.argv[1:], sys.stdin.read())'
        result = subprocess.run([sys.executable, str(GUARD), 'session', '--', sys.executable, '-c', script, '--odd', 'a b', '-'],
                                input='from stdin', stdout=subprocess.PIPE, text=True, timeout=30)
        self.assertEqual(result.stdout, "['--odd', 'a b', '-'] from stdin\n")

    @unittest.skipIf(os.name == 'nt', 'no signals to inherit there')
    def test_the_command_starts_with_the_usual_signals(self):
        # A job of a script ignores Ctrl-C, and so would the project's tests that a model runs in it.
        probe = 'import signal; print(signal.getsignal(signal.SIGINT) == signal.default_int_handler, ' \
                'signal.getsignal(signal.SIGQUIT) == signal.SIG_DFL)'
        ignoring = lambda: [signal.signal(one, signal.SIG_IGN) for one in (signal.SIGINT, signal.SIGQUIT)]
        result = subprocess.run([sys.executable, str(GUARD), 'session', '--', sys.executable, '-c', probe],
                                stdout=subprocess.PIPE, text=True, timeout=30, preexec_fn=ignoring)
        self.assertEqual(result.stdout.strip(), 'True True')

    def test_exit_status_passes_through_and_missing_command_is_127(self):
        self.assertEqual(run('session', '--', sys.executable, '-c', 'import sys; sys.exit(7)').returncode, 7)
        missing = run('session', '--', 'definitely-not-a-command-forge')
        self.assertEqual(missing.returncode, 127)
        self.assertEqual(run('session', '--').returncode, 2)

    def test_works_when_already_a_group_leader(self):
        # setsid() fails for a group leader; the helper must carry on instead of dying.
        probe = 'import os; print(os.getpid() == os.getpgrp())'
        result = subprocess.run([sys.executable, str(GUARD), 'session', '--', sys.executable, '-c', probe],
                                stdout=subprocess.PIPE, text=True, timeout=30, start_new_session=True)
        self.assertEqual(result.stdout.strip(), 'True')


class ReapTests(unittest.TestCase):
    def leave_orphans(self, count=2):
        """Start a session whose command backgrounds `count` sleeps and exits: classic orphans."""
        script = ' '.join(['sleep 120 >/dev/null 2>&1 </dev/null &'] * count) + ' echo $!'
        leader = subprocess.Popen([sys.executable, str(GUARD), 'session', '--', '/bin/sh', '-c', script],
                                  stdout=subprocess.PIPE, text=True)
        out, _ = leader.communicate(timeout=30)
        last = int(out.split()[-1])
        self.addCleanup(lambda: alive(last) and os.kill(last, signal.SIGKILL))
        self.assertTrue(wait_until(lambda: alive(last), 5))
        return leader.pid, last

    def test_orphans_are_listed_then_killed(self):
        pgid, last = self.leave_orphans(2)
        with tempfile.TemporaryDirectory() as tmp:
            listing = Path(tmp) / 'dwarf.orphans'
            result = run('reap', pgid, listing)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stdout.strip(), '2')
            lines = listing.read_text().splitlines()
            self.assertEqual(len(lines), 2, lines)
            for line in lines:
                pid, _, command = line.partition('\t')
                self.assertTrue(pid.isdigit() and 'sleep 120' in command, line)
            self.assertIn(str(last), [line.split('\t')[0] for line in lines])
        self.assertTrue(wait_until(lambda: not alive(last), 5), 'orphan survived the reaper')
        self.assertEqual(guard.list_group(pgid), [])

    def test_a_term_ignoring_orphan_is_killed_after_the_grace_period(self):
        script = "trap '' TERM; exec sleep 120"
        leader = subprocess.Popen([sys.executable, str(GUARD), 'session', '--', '/bin/sh', '-c',
                                   "/bin/sh -c \"%s\" >/dev/null 2>&1 </dev/null & echo $!" % script], stdout=subprocess.PIPE, text=True)
        out, _ = leader.communicate(timeout=30)
        pid = int(out.split()[-1])
        self.addCleanup(lambda: alive(pid) and os.kill(pid, signal.SIGKILL))
        time.sleep(0.3)      # let the shell install its trap before TERM arrives
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(run('reap', leader.pid, Path(tmp) / 'o').stdout.strip(), '1')
        self.assertTrue(wait_until(lambda: not alive(pid), 5))

    def test_clean_group_prints_zero_and_writes_nothing(self):
        leader = subprocess.Popen([sys.executable, str(GUARD), 'session', '--', sys.executable, '-c', 'pass'])
        leader.wait(timeout=30)
        with tempfile.TemporaryDirectory() as tmp:
            listing = Path(tmp) / 'dwarf.orphans'
            result = run('reap', leader.pid, listing)
            self.assertEqual((result.returncode, result.stdout.strip()), (0, '0'))
            self.assertFalse(listing.exists())

    def test_never_signals_its_own_or_its_callers_group(self):
        # The reaper's own pgid is `$$` of the shell that exec'd it: asking it to reap that
        # group must be refused, or the helper would kill itself and its caller.
        with tempfile.TemporaryDirectory() as tmp:
            listing = Path(tmp) / 'o'
            result = subprocess.run(['/bin/sh', '-c', 'exec "$0" "$1" reap $$ "$2"', sys.executable, str(GUARD), str(listing)],
                                    stdout=subprocess.PIPE, text=True, timeout=30, start_new_session=True)
            self.assertEqual((result.returncode, result.stdout.strip()), (0, '0'))
            self.assertFalse(listing.exists())
        for pgid in ('0', '1', '-5'):
            self.assertEqual(run('reap', pgid, '/dev/null').stdout.strip(), '0', pgid)

    def test_bad_usage(self):
        self.assertEqual(run('reap').returncode, 2)
        self.assertEqual(run('reap', 'notanumber', '/dev/null').returncode, 2)



class TrackedReapTests(unittest.TestCase):
    """#129: what a harness started in a session of its own leaves its group but not its ancestry."""

    def spawn(self, args, **kwargs):
        process = subprocess.Popen(args, stdin=subprocess.DEVNULL, **kwargs)
        self.addCleanup(lambda: process.poll() is None and (process.kill(), process.wait()))
        return process

    def detached_child(self):
        """A stand-in harness and the tool it started in a session of its own: (harness, tool pid)."""
        harness = self.spawn([sys.executable, '-c', 'import subprocess, time; p = subprocess.Popen(["sleep", "120"], '
                              'start_new_session=True); print(p.pid, flush=True); time.sleep(120)'],
                             stdout=subprocess.PIPE, text=True)
        tool = int(harness.stdout.readline())
        self.addCleanup(lambda: alive(tool) and os.kill(tool, signal.SIGKILL))
        return harness, tool

    def tracked(self, tmp, harness, tool):
        path = Path(tmp) / 'dwarf.tracked'
        tracker = self.spawn([sys.executable, str(GUARD), 'track', str(harness.pid), str(path), '--interval', '0.2'])
        self.assertTrue(wait_until(lambda: path.exists() and str(tool) in path.read_text(), 5), 'the tracker never saw the tool')
        harness.kill(); harness.wait()               # the harness ended: its tool is init's child now
        tracker.terminate(); tracker.wait(timeout=10)
        return path

    def test_a_tracked_tool_in_a_session_of_its_own_is_reaped_and_an_unrelated_one_is_not(self):
        harness, tool = self.detached_child()
        unrelated = self.spawn(['sleep', '120'], start_new_session=True)
        with tempfile.TemporaryDirectory() as tmp:
            path = self.tracked(tmp, harness, tool)
            listing = Path(tmp) / 'dwarf.orphans'
            result = run('reap', harness.pid, listing, '--tracked', path)
            self.assertEqual((result.returncode, result.stdout.strip()), (0, '1'), result.stderr)
            self.assertEqual([line.split('\t')[0] for line in listing.read_text().splitlines()], [str(tool)])
        self.assertTrue(wait_until(lambda: not running(tool), 5), 'the tool survived the reap')
        self.assertIsNone(unrelated.poll())

    def test_a_recorded_pid_with_another_start_time_is_left_alone(self):
        other = self.spawn(['sleep', '120'], start_new_session=True)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'dwarf.tracked'
            path.write_text('%d\tThu Jan  1 00:00:00 1970\tsleep 120\n' % other.pid)
            result = run('reap', 999999, Path(tmp) / 'o', '--tracked', path)
            self.assertEqual(result.stdout.strip(), '0', result.stderr)
        time.sleep(0.3)
        self.assertIsNone(other.poll())

    def test_stop_reaps_the_track_file_beside_a_harness_record(self):
        # A dispatch that died before its EXIT trap: the scheduler's backstop gets the record only.
        harness, tool = self.detached_child()
        with tempfile.TemporaryDirectory() as tmp:
            self.tracked(tmp, harness, tool)
            record = Path(tmp) / 'dwarf.harness'
            record.write_text('%d\trecorded while it ran\n' % harness.pid)
            result = run('stop', record)
            self.assertEqual((result.returncode, result.stdout.strip()), (0, '1'), result.stderr)
        self.assertTrue(wait_until(lambda: not running(tool), 5))

    def test_a_tracker_goes_on_after_a_question_without_an_answer(self):
        asks = '''import importlib.util, sys
spec = importlib.util.spec_from_file_location('forge_guard', sys.argv[1])
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)
asked, answers = guard.ps_table, []
def ps_table():
    answers.append(None if len(answers) % 2 else asked())
    return answers[-1]
guard.ps_table = ps_table
guard.main(['track', *sys.argv[2:]])'''
        harness = self.spawn(['/bin/sh', '-c', 'sleep 1; sleep 120 & echo $!; wait'], start_new_session=True, stdout=subprocess.PIPE, text=True)
        self.addCleanup(harness.stdout.close)
        self.addCleanup(lambda: os.killpg(harness.pid, signal.SIGKILL))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'dwarf.tracked'
            self.spawn([sys.executable, '-c', asks, str(GUARD), str(harness.pid), str(path), '--interval', '0.1'])
            tool = harness.stdout.readline().strip()
            self.assertTrue(wait_until(lambda: path.exists() and f'{tool}\t' in path.read_text(), 10), 'the tracker has ended')

    def test_whoever_takes_in_the_work_must_be_above_the_dispatch(self):
        """An environment can have been kept by something else, a tmux server say: then the one that it names says nothing."""
        other = self.spawn(['sleep', '120'])
        with tempfile.TemporaryDirectory() as tmp:
            dispatch = self.spawn(['/bin/bash', '-c', 'sleep 120 & "$0" "$1" track $! "$2" --interval 0.2 --of $$ --with "$3" & echo $!; wait',
                                   sys.executable, str(GUARD), str(Path(tmp) / 'dwarf.tracked'), str(other.pid)],
                                  stdout=subprocess.PIPE, text=True, start_new_session=True)
            self.addCleanup(dispatch.stdout.close)
            tracker = int(dispatch.stdout.readline())
            time.sleep(0.6)
            other.kill(); other.wait()
            time.sleep(0.6)
            self.assertTrue(running(tracker), 'it ended')
            self.assertIsNone(dispatch.poll(), 'the dispatch was told to end')


class IdentityStopTests(unittest.TestCase):
    """`identity` names a pid by its start time; `stop` acts on a `<pid>\t<identity>` record."""

    def session(self, script):
        """A process leading its own group, as dispatch's guarded harness does."""
        process = subprocess.Popen([sys.executable, str(GUARD), 'session', '--', '/bin/sh', '-c', script],
                                   stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True)
        def cleanup():
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
            process.stdout.close()
        self.addCleanup(cleanup)
        return process

    def record(self, tmp, pid, ident):
        path = Path(tmp) / 'dwarf.harness'
        path.write_text('%d\t%s\n' % (pid, ident))
        return path

    def gone(self, process):
        # The test is the parent: a killed child stays a zombie until it is waited for.
        return process.poll() is not None

    def test_identity_is_unchanged_across_an_exec(self):
        process = subprocess.Popen(['/bin/bash', '-c', 'read _; exec sleep 30'], stdin=subprocess.PIPE, text=True)
        self.addCleanup(lambda: process.poll() is None and process.kill())
        before = run('identity', process.pid)
        self.assertEqual(before.returncode, 0, before.stderr)
        process.stdin.write('go\n'); process.stdin.close()
        self.assertTrue(wait_until(lambda: 'sleep' in subprocess.run([PS, '-p', str(process.pid), '-o', 'comm='],
                                                                      stdout=subprocess.PIPE, text=True).stdout, 5))
        after = run('identity', process.pid)
        self.assertEqual((after.returncode, after.stdout), (0, before.stdout))
        self.assertTrue(before.stdout.strip())

    def test_identity_of_a_dead_pid_fails(self):
        process = subprocess.Popen(['/usr/bin/true']); process.wait()
        self.assertEqual(run('identity', process.pid).returncode, 1)

    def test_a_matching_record_stops_a_term_ignoring_harness_after_the_grace(self):
        process = self.session("trap '' TERM; exec sleep 120")
        time.sleep(0.3)
        ident = guard.identity(process.pid)
        with tempfile.TemporaryDirectory() as tmp:
            record = self.record(tmp, process.pid, ident)
            started = time.monotonic()
            result = run('stop', record)
            self.assertEqual((result.returncode, result.stdout.strip()), (0, '1'), result.stderr)
            self.assertGreaterEqual(time.monotonic() - started, guard.TERM_WAIT_S - 0.5)
            self.assertFalse(record.exists())
        self.assertTrue(wait_until(lambda: self.gone(process), 5))
        self.assertEqual(process.returncode, -signal.SIGKILL)

    def test_a_reused_pid_is_left_alone(self):
        process = self.session('exec sleep 120')
        with tempfile.TemporaryDirectory() as tmp:
            record = self.record(tmp, process.pid, 'Thu Jan  1 00:00:00 1970')
            result = run('stop', record)
            self.assertEqual((result.returncode, result.stdout.strip()), (0, '0'), result.stderr)
            self.assertFalse(record.exists())
        time.sleep(0.3)
        self.assertIsNone(process.poll())

    def test_a_pid_recorded_before_setsid_is_signalled_alone(self):
        # The leader's group also holds the recorded child, which is not a group leader yet:
        # only that child may be signalled, never the group it still shares.
        leader = self.session('sleep 120 >/dev/null 2>&1 </dev/null & echo $!; exec sleep 120')
        child = int(leader.stdout.readline())
        self.addCleanup(lambda: alive(child) and os.kill(child, signal.SIGKILL))
        self.assertEqual(os.getpgid(child), leader.pid)
        with tempfile.TemporaryDirectory() as tmp:
            record = self.record(tmp, child, guard.identity(child))
            result = run('stop', record)
            self.assertEqual((result.returncode, result.stdout.strip()), (0, '1'), result.stderr)
            self.assertFalse(record.exists())
        # The leader exec'd a sleep that never waits for it, so the child stays a zombie.
        self.assertTrue(wait_until(lambda: running(child) is False, 5))
        self.assertIsNone(leader.poll())

    def test_a_dead_leaders_group_is_reaped(self):
        # The harness exited but its background job lives on in its group.
        leader = self.session('sleep 120 >/dev/null 2>&1 </dev/null & echo $!')
        orphan = int(leader.stdout.readline())
        self.addCleanup(lambda: alive(orphan) and os.kill(orphan, signal.SIGKILL))
        ident = 'recorded while it ran'
        leader.wait(timeout=30)
        with tempfile.TemporaryDirectory() as tmp:
            record = self.record(tmp, leader.pid, ident)
            result = run('stop', record)
            self.assertEqual((result.returncode, result.stdout.strip()), (0, '1'), result.stderr)
            self.assertFalse(record.exists())
        self.assertTrue(wait_until(lambda: not alive(orphan), 5))

    def test_a_missing_or_malformed_record_prints_zero(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(run('stop', Path(tmp) / 'none').stdout.strip(), '0')
            bad = Path(tmp) / 'bad'; bad.write_text('not a pid\n')
            self.assertEqual(run('stop', bad).stdout.strip(), '0')
            self.assertFalse(bad.exists())
        self.assertEqual(run('stop').returncode, 2)
        self.assertEqual(run('identity').returncode, 2)


class StopTreeTests(unittest.TestCase):
    @unittest.skipIf(guard.forge_proc.IS_WINDOWS, 'there they end at once, and it looks for new ones: test_proc')
    def test_each_process_is_told_to_end_before_the_ones_it_started(self):
        # Told after it, a split's process wrote its planner down as failed when a person had stopped it.
        table = {48: (47, '1', 'its child'), 41: (48, '1', 'the child of that'), 47: (30, '1', 'the one named'),
                 30: (1, '1', 'what started it'), 60: (30, '1', 'another')}
        told = []
        with patch.object(guard, 'ps_table', lambda: table), patch.object(guard, '_never', lambda table: {0, 1}), \
                patch.object(guard.forge_proc, 'signal_pid', lambda pid, force: told.append((pid, force))), \
                contextlib.redirect_stdout(io.StringIO()) as said:
            guard.stop_tree(47, 0)
        self.assertEqual([pid for pid, force in told if not force], [47, 48, 41])
        self.assertEqual(said.getvalue(), '3\n')

    def stops(self, *lists, wait=0):
        """What `stop-tree 47` answers and tells whom, when that is what ps says, None for no answer."""
        said, told, lists = io.StringIO(), [], iter(lists)
        with patch.object(guard, 'ps_table', lambda: next(lists, None)), patch.object(guard, '_never', lambda table: {0, 1}), \
                patch.object(guard.forge_proc, 'signal_pid', lambda pid, force: told.append((pid, force))), \
                contextlib.redirect_stdout(said):
            return guard.stop_tree(47, wait), said.getvalue().strip(), told

    def test_no_list_is_an_error_so_that_its_caller_tells_the_job_itself(self):
        self.assertEqual(self.stops(), (1, '0', []))

    @unittest.skipIf(guard.forge_proc.IS_WINDOWS, 'there they end at once')
    def test_what_nobody_has_seen_end_is_killed(self):
        self.assertEqual(self.stops({47: (30, '1', 'takes no TERM')}, wait=0.3), (0, '1', [(47, False), (47, True)]))


@unittest.skipIf(guard.forge_proc.IS_WINDOWS or sys.platform == 'cygwin', 'its terminals send no signals; MSYS2 ends a program that only begins')
class ClosingTerminalTests(unittest.TestCase):
    """Whoever clears up after a terminal that closed ignores its HUP, which comes twice, and so does all it starts: but for Linux'
    own ps, which ended without a word. Then there was nothing to stop, and the model went on."""

    CLOSES = '''import os, signal, subprocess, sys, threading, time
signal.signal(signal.SIGHUP, signal.SIG_IGN)
def closes():
    while True:
        os.killpg(0, signal.SIGHUP)
        time.sleep(0.001)
threading.Thread(target=closes, daemon=True).start()
sys.exit(subprocess.run([sys.executable, *sys.argv[1:]]).returncode)'''

    session = IdentityStopTests.session

    def ask(self, *words):
        done = subprocess.run([sys.executable, '-c', self.CLOSES, str(GUARD), *map(str, words)], stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE, text=True, timeout=60, start_new_session=True)
        return done.returncode, done.stdout.strip()

    def test_the_guard_still_sees_what_runs(self):
        process = self.session('exec sleep 120')
        self.assertEqual(self.ask('identity', process.pid), (0, guard.identity(process.pid)))
        self.assertEqual(self.ask('stop-tree', process.pid), (0, '1'))
        self.assertEqual(process.wait(timeout=10), -signal.SIGTERM)

    def test_what_a_command_left_in_its_group_is_reaped(self):
        leader = self.session('sleep 120 >/dev/null 2>&1 </dev/null & echo $!')
        orphan = int(leader.stdout.readline())
        self.addCleanup(lambda: alive(orphan) and os.kill(orphan, signal.SIGKILL))
        leader.wait(timeout=30)
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(self.ask('reap', leader.pid, Path(tmp) / 'orphans'), (0, '1'))
        self.assertTrue(wait_until(lambda: not running(orphan), 5))


class CygwinStartTests(unittest.TestCase):
    """Windows MSYS2 mode: Cygwin ps's STIME made absolute, so a start older than a day still
    matches the one recorded before (to the day). Pure functions, checked on every platform."""

    NOON = time.mktime((2026, 11, 20, 12, 0, 0, 0, 0, -1))      # local time

    def test_a_time_of_day_is_today_or_yesterday(self):
        self.assertEqual(guard._cygwin_start('09:30:00', self.NOON), '2026-11-20 09:30:00')
        self.assertEqual(guard._cygwin_start('18:55:19', self.NOON), '2026-11-19 18:55:19')
        new_year = time.mktime((2027, 1, 1, 0, 30, 0, 0, 0, -1))
        self.assertEqual(guard._cygwin_start('23:59:00', new_year), '2026-12-31 23:59:00')

    @unittest.skipUnless(hasattr(time, 'tzset'), 'needs time.tzset')
    def test_yesterday_after_the_spring_clock_change_is_the_day_before(self):
        # 29 March 2026 has 23 hours in Rome: 24 hours before 00:30 on the 30th is the 28th.
        saved = os.environ.get('TZ')
        os.environ['TZ'] = 'Europe/Rome'
        time.tzset()
        try:
            now = time.mktime((2026, 3, 30, 0, 30, 0, 0, 0, -1))
            self.assertEqual(guard._cygwin_start('23:00:00', now), '2026-03-29 23:00:00')
        finally:
            if saved is None:
                os.environ.pop('TZ', None)
            else:
                os.environ['TZ'] = saved
            time.tzset()

    def test_a_date_is_this_year_or_the_last(self):
        self.assertEqual(guard._cygwin_start('Nov 19', self.NOON), '2026-11-19')
        self.assertEqual(guard._cygwin_start('Nov  9', self.NOON), '2026-11-09')
        new_year = time.mktime((2027, 1, 2, 12, 0, 0, 0, 0, -1))
        self.assertEqual(guard._cygwin_start('Dec 31', new_year), '2026-12-31')

    def test_other_text_is_left_as_it_is(self):
        for text in ('', 'nov 19', '9:30', 'Nov', '2026-11-19'):
            with self.subTest(text=text):
                self.assertEqual(guard._cygwin_start(text, self.NOON), text)

    def test_a_start_known_to_the_day_matches_that_day_only(self):
        same = guard._cygwin_same_start
        self.assertTrue(same('2026-11-19 18:55:19', '2026-11-19 18:55:19'))
        self.assertTrue(same('2026-11-19 18:55:19', '2026-11-19'))
        self.assertTrue(same('2026-11-19', '2026-11-19 18:55:19'))
        self.assertFalse(same('2026-11-19 18:55:19', '2026-11-20'))
        self.assertFalse(same('2026-11-19 18:55:19', '2026-11-19 18:55:20'))

    def test_only_cygwin_compares_to_the_day(self):
        self.assertEqual(guard._same_start('2026-11-19 18:55:19', '2026-11-19'), sys.platform == 'cygwin')
        self.assertTrue(guard._same_start('Thu Nov 19 18:55:19 2026', 'Thu Nov 19 18:55:19 2026'))


if __name__ == '__main__':
    unittest.main()
