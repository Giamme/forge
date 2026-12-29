"""A solo run that ends before its review (forge-solo.sh).

Its dwarf works in the user's own checkout. One that outlives a stopped run goes on changing the user's files with
nothing left that shows it, so a stop ends the model and what it started, whatever signal it is and however often it
comes; and a run that ended early keeps what there is of its change, and why it ended."""
import fcntl
import json
import os
from pathlib import Path
import shlex
import shutil
import signal
import subprocess
import sys
import time
import unittest

import test_forge as fixtures
import test_interrupt as interrupts

SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
sys.path.insert(0, str(SCRIPTS))
import forge_proc  # noqa: E402

HALF = {'change.dwarf.1': {'half': 'half of it', 'detached': True, 'sleep': 60}}


def usual_signals():
    """As from a terminal. A test runner that is itself a job may ignore some, and what it starts inherits that."""
    for name in ('SIGHUP', 'SIGINT', 'SIGTERM'):
        signal.signal(getattr(signal, name), signal.SIG_DFL)


class StoppedSoloTests(unittest.TestCase):
    setUp = fixtures.ForgeTests.setUp
    git = fixtures.ForgeTests.git
    scenario = fixtures.ForgeTests.scenario
    calls = fixtures.ForgeTests.calls
    solo = fixtures.ForgeTests.solo
    run_script = fixtures.ForgeTests.run_script
    wait_for = interrupts.InterruptTests.wait_for
    finish = interrupts.InterruptTests.finish
    slow_python = interrupts.InterruptTests.slow_python
    running = staticmethod(interrupts.InterruptTests.running)
    kill_pid = staticmethod(interrupts.InterruptTests.kill_pid)
    kill_group = staticmethod(interrupts.InterruptTests.kill_group)

    def start(self, name, *args):
        """The run as a harness or a person starts it: a process of its own, with the usual signals."""
        self.run_dir = self.root / name
        self.run_dir.mkdir(exist_ok=True)
        (self.run_dir / 'prompt.md').write_text('Implement change.\n')
        with (self.root / (name + '.out')).open('w') as out:
            run = subprocess.Popen(['bash', str(SCRIPTS / 'forge-solo.sh'), str(self.run_dir), '--repo', str(self.repo),
                                    '--dwarf', 'sol', *args], cwd=self.repo, env=self.env, stdin=subprocess.DEVNULL,
                                   stdout=out, stderr=subprocess.STDOUT, start_new_session=True, preexec_fn=usual_signals)
        self.addCleanup(self.kill_group, run.pid)
        return run

    def text(self, name):
        return (self.run_dir / name).read_text().strip()

    def output(self):
        return (self.root / (self.run_dir.name + '.out')).read_text()

    def at_work(self, role):
        """The pids of the model at work: the harness and, when the scenario starts one, its tool in a session of its own."""
        record = self.run_dir / (role + '.harness')
        tool = Path(self.env['SCENARIO'] + '.detpid')
        child = Path(str(tool) + '.child')
        self.wait_for(lambda: record.exists() and role in self.calls(), what='the ' + role)
        if role == 'dwarf':
            self.wait_for(lambda: (self.repo / 'change.txt').exists() and child.exists() and child.read_text().strip(),
                          what='its tool')
        pids = [int(record.read_text().split()[0]), *(int(p.read_text()) for p in (tool, child) if p.exists())]
        for pid in pids:
            self.addCleanup(self.kill_pid, pid)
        return pids

    def assert_lock_free(self):
        with open(self.run_dir / 'pipeline.lock', 'a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)

    def assert_ended(self, run, code, pids):
        self.assertEqual(self.finish(run, 60), code, self.output())
        for pid in pids:                             # before the run returned, not some time after it
            self.assertFalse(self.running(pid), 'pid %d outlived the run' % pid)
        self.assertEqual(self.text('status'), 'INTERRUPTED')
        self.assertFalse((self.run_dir / 'verdict').exists())
        self.assertEqual([row.split('\t')[2] for row in (self.run_dir / 'attempts.tsv').read_text().splitlines()],
                         ['INTERRUPTED'])
        [metrics] = self.run_dir.glob('attempts/solo-*/metrics.json')
        self.assertEqual(json.loads(metrics.read_text())['exit_code'], code)
        self.assertEqual(sorted(p.name for p in self.run_dir.glob('*.harness')), [])
        self.assert_lock_free()

    def test_a_stop_ends_the_model_and_says_what_stays_in_the_files(self):
        for name in ('SIGTERM', 'SIGHUP', 'SIGINT'):
            with self.subTest(signal=name):
                number = getattr(signal, name)
                for left in self.root.glob('scenario.json*'):
                    left.unlink()
                self.git('clean', '-qfd')
                self.scenario(HALF)
                (self.root / 'calls').unlink(missing_ok=True)
                run = self.start(name)
                pids = self.at_work('dwarf')
                self.assertEqual(len(pids), 3)
                os.kill(run.pid, number)
                time.sleep(0.3)
                try:
                    os.kill(run.pid, number)         # Ctrl-C twice: the second must not cut the first one short
                except ProcessLookupError:
                    pass
                self.assert_ended(run, 128 + number, pids)
                self.assertEqual((self.repo / 'change.txt').read_text(), 'half of it\n')
                self.assertIn('+half of it', self.text('changes.diff'))
                self.assertIn('stopped; what the dwarf changed so far stays in %s, not reviewed' % self.repo, self.output())

    def test_forge_control_stops_it_from_anywhere(self):
        def ask(*args):
            return subprocess.Popen([sys.executable, str(SCRIPTS / 'forge-control.py'), 'stop', str(self.run_dir), *args], env=self.env,
                                    stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)

        def answer(asked):
            out, err = asked.communicate(timeout=60)
            return asked.returncode, out + err

        self.scenario(HALF)
        run = self.start('asked')
        pids = self.at_work('dwarf')
        code, said = answer(ask())
        self.assertEqual(code, 3)
        self.assertIn('--now ends it at once', said)
        asked = ask('--now')
        self.assert_ended(run, 143, pids)
        self.assertEqual(answer(asked), (0, 'stopped forge-solo.sh (pid %d)\n' % run.pid))
        self.assertIn('+half of it', self.text('changes.diff'))
        code, said = answer(ask('--now'))
        self.assertEqual(code, 3)
        self.assertIn('nothing is at work on this solo run', said)

    def test_a_stop_during_the_review_ends_the_reviewer_and_takes_its_copy_away(self):
        self.scenario({'change.qa.1': {'sleep': 60}})
        run = self.start('review')
        pids = self.at_work('qa')
        os.kill(run.pid, signal.SIGTERM)
        self.assert_ended(run, 143, pids)
        self.assertIn('+implemented', self.text('changes.diff'))
        self.assertEqual(sorted(p.name for p in self.run_dir.glob('review-*')), [])
        self.assertIn('not reviewed', self.output())

    def test_a_stop_while_the_reviewers_repair_is_taken_tells_all_of_the_change(self):
        # With --review-fixes the user's files change once more after the review. Stopped just then, the run must not
        # leave a diff without the repair that is in them.
        self.scenario({'change.qa.1': {'writes': {'change.txt': 'fixed\n'}, 'verdict': 'PASS',
                                       'findings': '- [P2][FIXED] change.txt:1 \u2014 it said implemented, now it says fixed '
                                                   '{reach=main origin=new evidence=ran}'}})
        taken, git = self.root / 'taken', self.bin / 'git'
        git.unlink()                                 # a link to the real one
        git.write_text('#!/bin/sh\n%s "$@"; code=$?\ncase " $* " in *" apply "*) : > %s; sleep 2 ;; esac\nexit $code\n'
                       % (shlex.quote(shutil.which('git')), shlex.quote(str(taken))))
        git.chmod(0o755)
        run = self.start('repaired', '--review-fixes')
        self.wait_for(taken.exists, what='the repair')
        os.kill(run.pid, signal.SIGTERM)
        self.assert_ended(run, 143, [])
        self.assertEqual((self.repo / 'change.txt').read_text(), 'fixed\n')
        self.assertEqual([line for line in self.text('changes.diff').splitlines() if line[:1] == '+'][1:], ['+fixed'])

    def test_a_stop_before_the_model_is_started_starts_none(self):
        self.scenario({})
        marker = self.slow_python("argv[0].endswith('forge-contract.py')")
        run = self.start('early')
        self.wait_for(marker.exists, what='the preparation')
        os.kill(run.pid, signal.SIGTERM)
        self.assert_ended(run, 143, [])
        self.assertEqual(self.calls(), [])
        self.assertIn('stopped before the dwarf began; nothing was changed', self.output())
        self.assertFalse((self.run_dir / 'changes.diff').exists())

    def test_a_run_that_ran_out_of_time_keeps_what_was_changed(self):
        r = self.solo()                              # an earlier invocation of the same directory, reviewed
        self.assertEqual(r.returncode, 0, r.stdout)
        solo = self.root / 'solo'
        self.assertTrue((solo / 'reviewed.tree').exists())
        self.scenario({'change.dwarf.1': {'half': 'half of it', 'sleep': 60}})
        r = self.solo('--timeout', '2')
        self.assertEqual(r.returncode, 7, r.stdout)
        self.assertEqual((solo / 'status').read_text().strip(), 'TIMEOUT')
        self.assertEqual([line for line in (solo / 'changes.diff').read_text().splitlines() if line[:1] in '+-'][2:],
                         ['-implemented', '+half of it'])
        self.assertFalse((solo / 'reviewed.tree').exists())   # nothing of this change was reviewed

    def test_a_killed_run_is_told_by_its_process_and_its_lock(self):
        # Killed outright: no trap runs. What is left then is the timer of its time limit, which holds nothing.
        self.scenario(HALF)
        limit = str(1000 + os.getpid() % 9000)       # tells its timer from anybody else's
        run = self.start('killed', '--timeout', limit)
        self.at_work('dwarf')
        holder = json.loads(self.text('pipeline.holder'))
        self.assertEqual((holder['pid'], holder['command']), (run.pid, 'solo'))
        self.assertTrue(forge_proc.still_running(holder['pid'], holder['id']))
        timer = lambda: self.processes(('sleep ' + limit).__eq__)
        its = lambda: self.processes(lambda args: str(self.run_dir) in args)
        self.addCleanup(lambda: [self.kill_pid(pid) for pid in timer()])
        for pid in its():
            self.kill_pid(pid)
        self.assertEqual(self.finish(run), -signal.SIGKILL)
        self.assertEqual(self.text('status'), 'RUNNING')
        self.assertFalse(forge_proc.still_running(holder['pid'], holder['id']))
        self.assertTrue(timer())
        self.wait_for(lambda: not its(), 20, 'the watchers to end')
        self.assert_lock_free()

    @staticmethod
    def processes(wanted):
        """The pids whose command line is one that is wanted."""
        table = subprocess.run([fixtures.PS, '-A', '-ww', '-o', 'pid=', '-o', 'args='], stdout=subprocess.PIPE, text=True).stdout
        rows = [line.strip().partition(' ') for line in table.splitlines()]
        return [int(pid) for pid, _, args in rows if wanted(args.strip())]

    def test_the_reason_of_an_error_is_kept(self):
        r = self.solo('--qa', 'opus::openclaude')
        self.assertEqual(r.returncode, 3, r.stdout)
        said = self.root / 'solo/solo.out'
        self.assertEqual(said.read_text(), "forge: harness 'openclaude' is not installed\n")
        self.assertIn(said.read_text(), r.stdout)
        self.scenario({'change.dwarf.1': {'rc': 1, 'stderr': 'Traceback: something unrelated broke'}})
        self.assertEqual(self.solo().returncode, 4)
        self.assertEqual(said.read_text(), 'forge: the dwarf dispatch failed \u2014 see %s\n' % (self.root / 'solo/dwarf.log'))
        self.git('clean', '-qfd')
        self.assertEqual(self.solo().returncode, 0)
        self.assertFalse(said.exists())


if __name__ == '__main__':
    unittest.main()
