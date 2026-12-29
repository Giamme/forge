"""What a command of forge's leaves behind when it is stopped, with a stand-in for claude at work: by Ctrl-C, by a terminal that
closes, and by a kill, which it hears nothing of. The model must end each time: it costs, and nobody takes its work in any more.

An agent stops a command in these ways too. Codex kills all of its process group 50 ms after it asked it to end, and at once when
the time that it gives a command is up. On Windows a job object ends what a process started (test_harness_processes, test_proc), and a
closed window is a kill."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import ctypes
import os
from pathlib import Path
import signal
import subprocess
import sys
import time
import unittest

from test_harness_processes import SCRIPTS, HarnessCase, until
import forge_proc

DWARF, QA = 'sonnet:low:claude', 'opus:low:claude'


class StopsCase(HarnessCase):
    # A process group of its own, as in a terminal, and somebody who reads what it says.
    where = dict(stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace',
                 start_new_session=True)

    def begins(self, script, *args, **how) -> subprocess.Popen:
        argv = [sys.executable, str(SCRIPTS / script)] if script.endswith('.py') else forge_proc.bash_cmd(SCRIPTS / script)
        command = subprocess.Popen([*argv, *map(str, args)], cwd=self.repo, env=self.env, **self.where, **how)
        self.addCleanup(lambda: command.stdout and command.stdout.close())
        self.addCleanup(command.wait)
        self.addCleanup(lambda: command.poll() is None and forge_proc.kill_tree(command.pid, force=True))
        return command

    def ended(self, command) -> tuple:
        """Its exit code and all that it said."""
        said = command.communicate(timeout=60)[0]
        return command.returncode, said

    def model(self) -> list:
        """The one at work, with the process that follows it: that one starts together with it."""
        told = self.told_of('model')

        def followed():
            said = subprocess.run(['ps', '-axo', 'pid=,pgid=,args='], capture_output=True, text=True).stdout
            return any(line.split()[0] == line.split()[1] for line in said.splitlines() if f'forge-guard.py track {told[0]} ' in line)
        self.assertTrue(until(followed, 20), 'nobody follows the model')
        return told

    def assertGone(self, process, what='the model'):
        self.assertTrue(self.gone(process), f'{what} goes on: {self.log()}')

    def status(self, plan) -> str:
        task = Path(plan) / 'tasks' / 'task'
        return 'MERGED' if (task / 'merged').exists() else (task / 'status').read_text().strip()

    def goes_on(self, plan):
        """At once: nothing of the command that was stopped holds the plan any more."""
        self.does(works=['added.txt'])
        code, said = self.ended(self.begins('forge-parallel.sh', 'retry', plan, 'task'))
        self.assertEqual((code, self.status(plan)), (0, 'MERGED'), said)

    # --- the commands, each with its model at work ---

    def goal(self) -> Path:
        goal = self.root / 'goal.md'
        goal.write_text('Add a file and its test, in two parts.\n')
        return goal

    def plan(self) -> Path:
        """A plan of one task that waits for its run."""
        return Path(self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), '--plan', 'never', '--dwarf', DWARF, '--qa', QA)['plan_dir'])

    def ran(self, **does) -> Path:
        """The plan of a run that is over."""
        self.does(**(does or dict(works=['added.txt'])))
        plan = self.plan()
        self.ended(self.begins('forge-parallel.sh', 'run', plan))
        (self.told / 'model').unlink()
        self.does(works=['added.txt'], sleep=100)
        return plan

    def solo(self):
        self.does(works=['added.txt'], sleep=100)
        run = self.root / 'alone'
        run.mkdir()
        (run / 'prompt.md').write_text('Add a file.\n')
        return run, self.begins('forge-solo.sh', run, '--repo', self.repo, '--dwarf', DWARF, '--qa', QA)

    def run_of_one(self, **how):
        self.does(works=['added.txt'], sleep=100)
        plan = self.plan()
        return plan, self.begins('forge-parallel.sh', 'run', plan, **how)

    def retry(self):
        plan = self.ran(says='Something is wrong.\n\nFORGE_VERDICT: FAIL')
        self.assertNotIn(self.status(plan), ('MERGED', 'RUNNING'))
        return plan, self.begins('forge-parallel.sh', 'retry', plan, 'task')

    def planning(self):
        self.does(sleep=100)
        plan = self.root / 'planned'
        return plan, self.begins('forge-run.py', 'plan', '--repo', self.repo, '--goal-file', self.goal(), '--plan-dir', plan, '--plan', 'always',
                                 '--planner', DWARF)

    def review(self):
        plan = self.ran()
        return plan, self.begins('forge-parallel.sh', 'review', plan, '--qa', QA)

    def integrate(self):
        plan = self.ran()
        return plan, self.begins('forge-parallel.sh', 'integrate', plan, '--approved', '--final-review', QA)


@unittest.skipIf(forge_proc.IS_WINDOWS, 'there a job object ends all that a process started')
class KilledTests(StopsCase):
    """Nobody is asked: the process that follows the model sees that the command is gone."""

    def killed(self, begun, asked=False, alone=False):
        folder, command = begun
        model = self.model()
        send = os.kill if alone else os.killpg
        if asked:
            send(command.pid, signal.SIGTERM)
            time.sleep(0.05)
        send(command.pid, signal.SIGKILL)
        self.assertGone(model)
        return folder, command

    def test_solo(self):
        self.killed(self.solo())

    def test_solo_that_was_asked_to_end_a_moment_before(self):
        self.killed(self.solo(), asked=True)

    def test_a_run(self):
        self.killed(self.run_of_one())

    def test_a_run_that_was_asked_to_end_a_moment_before(self):
        self.killed(self.run_of_one(), asked=True)

    def test_a_run_whose_first_process_alone_was_killed_says_that_it_stopped(self):
        plan, command = self.killed(self.run_of_one(), alone=True)
        self.assertTrue(until(lambda: self.status(plan) == 'INTERRUPTED', 20), self.status(plan))
        self.assertIn('the command that runs this plan was killed', self.ended(command)[1])

    def test_a_retry(self):
        self.killed(self.retry())

    def test_a_planning(self):
        plan, _ = self.killed(self.planning())
        self.assertEqual(self.front('show', plan)['state'], 'stopped')

    def test_a_review(self):
        self.killed(self.review())


@unittest.skipIf(forge_proc.IS_WINDOWS, 'in its console: ConsoleTests')
class StoppedTests(StopsCase):
    def closes(self, command):
        """The terminal: all that runs in it hears so, and again from the shell when that ends."""
        os.killpg(command.pid, signal.SIGHUP)
        time.sleep(0.05)
        os.killpg(command.pid, signal.SIGHUP)

    def test_a_closed_terminal_stops_a_run_whose_task_can_be_done_again(self):
        plan, command = self.run_of_one()
        model = self.model()
        self.closes(command)
        self.assertGone(model)
        self.assertEqual(self.ended(command)[0], 130)
        self.assertEqual(self.status(plan), 'INTERRUPTED')
        self.goes_on(plan)

    def test_a_run_that_was_told_to_outlive_its_terminal_does(self):
        _, command = self.run_of_one(preexec_fn=lambda: signal.signal(signal.SIGHUP, signal.SIG_IGN))      # as nohup does
        model = self.model()
        self.closes(command)
        time.sleep(2)
        self.assertTrue(forge_proc.still_running(*model), 'the model was ended')
        self.assertIsNone(command.poll())
        os.killpg(command.pid, signal.SIGTERM)
        self.assertGone(model)
        self.assertEqual(self.ended(command)[0], 130)

    def test_a_closed_terminal_stops_a_retry_which_can_be_done_again(self):
        plan, command = self.retry()
        model = self.model()
        self.closes(command)
        self.assertGone(model)
        code, said = self.ended(command)
        self.assertEqual((code, self.status(plan)), (129, 'INTERRUPTED'), said)
        self.assertIn(f'it goes on with: forge-parallel.sh retry {plan} task', said)
        self.goes_on(plan)

    def test_a_closed_terminal_stops_a_check(self):
        plan = self.ran()
        (plan / 'verify_cmd').write_text(self.waits('check'))
        command = self.begins('forge-parallel.sh', 'verify', plan)
        check = self.told_of('check')
        self.closes(command)
        self.assertGone(check, 'the check')
        self.assertEqual(self.ended(command)[0], 130)
        self.assertEqual((plan / 'verification.status').read_text().strip(), 'INTERRUPTED')

    def test_a_planning_ends_with_the_command_that_waits_for_it(self):
        plan, command = self.planning()
        model = self.model()
        command.terminate()         # it alone: a Ctrl-C reaches both
        self.assertGone(model)
        code, said = self.ended(command)
        self.assertEqual(code, 143, said)
        self.assertIn('the planning is stopped; nothing was started', said)
        self.assertEqual(self.front('show', plan)['state'], 'stopped')

    def test_nothing_can_lose_a_ctrl_c_while_the_model_is_being_started(self):
        """bash 5.2 loses one that comes in the instant in which it takes in a $(...), and the model would go on. In what a shell
        tells of its steps, those in a $(...) have one more plus. In Git Bash the shell can wait for ever for a small program that
        is just starting then."""
        self.does(works=['added.txt'])
        (self.root / 'prompt.md').write_text('Add a file.\n')
        bash, *dispatch = forge_proc.bash_cmd(SCRIPTS / 'forge-dispatch.sh')
        said = subprocess.run([bash, '-x', *dispatch, 'dwarf', DWARF, '--repo', self.repo, '--run-dir', self.root / 'run', '--prompt-file',
                               self.root / 'prompt.md'], cwd=self.repo, env=dict(self.env, PS4='+ '), stdin=subprocess.DEVNULL,
                              capture_output=True, text=True, timeout=60)
        self.assertEqual(said.returncode, 0, said.stderr[-3000:])
        steps = said.stderr.splitlines()
        starts = steps[steps.index('+ starting=1'):]
        starts = starts[:starts.index('+ starting=0')]
        self.assertGreater(len(starts), 10, starts)
        self.assertEqual([step for step in starts if step.startswith(('++', '+ rm ', '+ cat ', '+ touch ', '+ mkdir '))], [])

    def test_ctrl_c_is_no_failure_and_no_verdict(self):
        for begins, word in ((self.review, 'review: stopped'), (self.integrate, 'integrate: stopped')):
            with self.subTest(word):
                _, command = begins()
                model = self.model()
                os.killpg(command.pid, signal.SIGINT)
                self.assertGone(model)
                code, said = self.ended(command)
                self.assertEqual(code, 130, said)
                self.assertIn(word, said)
                self.assertNotIn('findings', said)


@unittest.skipUnless(forge_proc.IS_WINDOWS, 'a console is Windows\' own')
class ConsoleTests(StopsCase):
    """Each command in a console of its own, as in Windows Terminal, whose windows nobody sees here."""

    # What a person does there, by a program that goes into that console for it.
    DOES = '''import ctypes, sys, time
kernel32, user32 = ctypes.WinDLL('kernel32', use_last_error=True), ctypes.WinDLL('user32', use_last_error=True)
kernel32.GetConsoleWindow.restype = ctypes.c_void_p
user32.PostMessageW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_size_t, ctypes.c_ssize_t]
kernel32.FreeConsole()
if not kernel32.AttachConsole(int(sys.argv[1])):
    raise ctypes.WinError(ctypes.get_last_error())
kernel32.SetConsoleCtrlHandler(None, True)      # Ctrl-C is not for this one
if not (kernel32.GenerateConsoleCtrlEvent(0, 0) if sys.argv[2] == 'ctrl-c' else user32.PostMessageW(kernel32.GetConsoleWindow(), 0x10, 0, 0)):
    raise ctypes.WinError(ctypes.get_last_error())
time.sleep(1)'''

    def setUp(self):
        super().setUp()
        # Whoever runs the tests can have it that Ctrl-C is ignored, as GitHub's runner does, and a program hands that on.
        ctypes.WinDLL('kernel32').SetConsoleCtrlHandler(None, False)
        self.where = dict(creationflags=subprocess.CREATE_NEW_CONSOLE,
                          startupinfo=subprocess.STARTUPINFO(dwFlags=subprocess.STARTF_USESHOWWINDOW, wShowWindow=subprocess.SW_HIDE))

    def ended(self, command) -> tuple:
        """What it says stands in a window that is gone with it."""
        return forge_proc.as_a_shell_says(command.wait(timeout=120)), self.log()

    def model(self) -> list:
        return self.told_of('model')

    def person(self, command, does):
        done = subprocess.run([sys.executable, '-c', self.DOES, str(command.pid), does], capture_output=True, text=True, timeout=60)
        self.assertTrue(done.returncode == 0 or does == 'closes', done.stderr)      # it goes with the window

    def stopped(self, begun) -> tuple:
        folder, command = begun
        model = self.model()
        self.person(command, 'ctrl-c')
        self.assertGone(model)
        return folder, *self.ended(command)

    def test_ctrl_c_stops_a_run_whose_task_can_be_done_again(self):
        plan, code, said = self.stopped(self.run_of_one())
        self.assertEqual((code, self.status(plan)), (130, 'INTERRUPTED'), said)
        self.goes_on(plan)

    def test_ctrl_c_stops_a_retry_which_can_be_done_again(self):
        plan, code, said = self.stopped(self.retry())
        self.assertEqual((code, self.status(plan)), (130, 'INTERRUPTED'), said)
        self.goes_on(plan)

    def test_ctrl_c_stops_a_solo_run(self):
        run, code, said = self.stopped(self.solo())
        self.assertEqual((code, (run / 'status').read_text().strip()), (130, 'INTERRUPTED'), said)

    def test_ctrl_c_stops_a_planning(self):
        plan, code, said = self.stopped(self.planning())
        self.assertEqual((code, self.front('show', plan)['state']), (130, 'stopped'), said)

    def test_a_window_that_is_closed_on_a_run_ends_its_model(self):
        plan, command = self.run_of_one()
        model = self.model()
        self.person(command, 'closes')
        self.assertGone(model)
        self.ended(command)
        self.goes_on(plan)


if __name__ == '__main__':
    unittest.main()
