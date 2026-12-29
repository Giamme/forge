"""What a person's own command leaves at work does not keep their run. A set-up can start a server for the checks after it, and a check
one for its tests. Each had the lock of the run that started it, for as long as it ran: `integrate` was refused with "A run is live",
though the run had ended, and with a server that is for ever. git's housekeeping has it too: tests/test_own_git_settings.py."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import os
import signal
import subprocess
import time
import unittest

import test_group_schedule as schedule


class LeftAtWorkTests(schedule.ScheduleCase):
    def setUp(self):
        super().setUp()
        self.servers = self.root / 'servers'
        self.servers.write_text('')
        self.addCleanup(self.end_servers)
        self.leaves_one = 'sleep 60 & echo $! >> "%s"\n' % self.servers

    def running(self):
        """The servers that are at work still."""
        def alive(pid):
            try:
                os.kill(pid, 0)
            except ProcessLookupError:
                return False
            state = subprocess.run(['ps', '-o', 'stat=', '-p', str(pid)], capture_output=True, text=True).stdout
            return bool(state.strip()) and not state.startswith('Z')      # ended, and nobody has collected it
        return [pid for pid in map(int, self.servers.read_text().split()) if alive(pid)]

    def end_servers(self):
        for pid in self.running():
            os.kill(pid, signal.SIGKILL)

    def finished(self, **commands):
        p = self.plan_of([schedule.E], groups=None)
        for name, command in commands.items():
            (p / name).write_text(command)
        self.scenario({})
        r = self.run_plan(p)
        self.assertEqual(r.returncode, 0, self.told(p, r))
        return p

    def assert_free(self, p):
        r = self.run_script('forge-parallel.sh', 'integrate', p, '--approved')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertTrue((self.repo / 'change.txt').exists())
        r = self.run_plan(p)                                  # nor does what the integrate leaves
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_a_server_that_the_setup_starts_is_there_for_the_checks_and_does_not_keep_the_run(self):
        p = self.finished(setup_cmd=self.leaves_one, verify_cmd='kill -0 $(cat "%s")\n' % self.servers)
        self.assertEqual((p / 'verification.status').read_text().strip(), 'PASS')
        self.assertEqual(len(self.running()), 2)              # of the integration worktree and of the task's
        self.assert_free(p)

    def test_a_server_that_a_check_starts_ends_with_it(self):
        p = self.finished(verify_cmd=self.leaves_one)
        self.assertEqual((p / 'verification.status').read_text().strip(), 'PASS')
        self.assertEqual((len(self.servers.read_text().split()), self.running()), (1, []))
        self.assert_free(p)


class StopTests(schedule.ScheduleCase):
    start, wait_for = schedule.ResumeTests.start, schedule.ResumeTests.wait_for

    def test_a_run_ends_after_the_program_of_its_setup_that_did_not_hear_the_stop(self):
        # As one that the shell was just about to start: it went on alone, in a worktree that the next run sets up anew.
        p, log = self.plan_of([schedule.E], groups=None), self.root / 'setups'
        (p / 'setup_cmd').write_text('(trap "" TERM; echo begins >> "%s"; sleep 2; echo over >> "%s"); echo more >> "%s"\n' % (log, log, log))
        self.scenario({})
        run = self.start(p)
        try:
            self.wait_for(lambda: log.exists() and log.read_text())
            time.sleep(0.2)
        finally:
            os.killpg(run.pid, signal.SIGTERM)
            out = run.communicate(timeout=60)[0]
        self.assertEqual((run.returncode, log.read_text()), (130, 'begins\nover\n'), out)
        self.assertTrue((p / 'tasks' / '_integration' / 'setup.unfinished').exists())


if __name__ == '__main__':
    unittest.main()
