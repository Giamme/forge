"""Cross-platform process/signal tests for forge_proc and forge-guard.py."""
from __future__ import annotations

import contextlib
import errno
import gc
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS = ROOT / 'scripts'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import forge_flock  # noqa: E402
import forge_proc  # noqa: E402

# A program that starts another one and ends, as an installer does. It prints the other's number.
LAUNCHER = ('import subprocess, sys; print(subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"], creationflags=0x208, '
            'stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).pid, flush=True)')


class ForgeProcTests(unittest.TestCase):
    def test_bash_executable_resolves_real_bash(self) -> None:
        bash = forge_proc.bash_executable()
        done = subprocess.run([bash, '-c', 'echo ok'], capture_output=True, text=True, timeout=10)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(done.stdout.strip(), 'ok')

    def test_pid_alive_and_kill_tree(self) -> None:
        self.assertTrue(forge_proc.pid_alive(os.getpid()))
        self.assertFalse(forge_proc.pid_alive(0))
        self.assertFalse(forge_proc.pid_alive(-1))
        self.assertFalse(forge_proc.pid_alive(1, min_pid=2))
        self.assertFalse(forge_proc.pid_alive('not-a-pid'))  # type: ignore[arg-type]

        proc = subprocess.Popen(
            [sys.executable, '-c', 'import time; time.sleep(30)'],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            **forge_proc.popen_group_kwargs(),
        )
        try:
            self.assertTrue(forge_proc.pid_alive(proc.pid))
            forge_proc.kill_tree(proc.pid, force=True)
            proc.wait(timeout=5)
            self.assertFalse(forge_proc.pid_alive(proc.pid))
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)

    def test_a_process_is_told_from_a_later_one_with_its_number(self) -> None:
        mine = forge_proc.process_identity(os.getpid())
        self.assertTrue(mine)
        self.assertEqual(forge_proc.process_identity(os.getpid()), mine)
        self.assertTrue(forge_proc.still_running(os.getpid(), mine))
        self.assertTrue(forge_proc.still_running(os.getpid()))   # a file an older forge wrote keeps the pid alone
        self.assertFalse(forge_proc.still_running(os.getpid(), 'an-earlier-boot:1'))
        self.assertIsNone(forge_proc.process_identity(-1))

        child = subprocess.Popen([sys.executable, '-c', 'import sys; sys.stdin.read()'], stdin=subprocess.PIPE)
        theirs = forge_proc.process_identity(child.pid)
        self.assertTrue(forge_proc.still_running(child.pid, theirs))
        child.communicate(timeout=10)
        self.assertFalse(forge_proc.still_running(child.pid, theirs))

    @unittest.skipIf(forge_proc.IS_WINDOWS, 'a computer with Windows has one list of processes')
    def test_a_process_of_another_list_is_told_by_the_lock_that_it_holds(self) -> None:
        """Codex and Claude Code can run an agent's commands in a sandbox whose list has no number of what runs outside."""
        outside = dict(pid=2 ** 22 + 12345, id='this-boot:1', space='pid:[1]')
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        lock = Path(temp.name) / 'schedule.lock'
        with patch.object(forge_proc, 'process_space', lambda: 'pid:[2]'), patch.object(forge_proc, '_boot', lambda: 'this-boot'):
            self.assertFalse(forge_proc.record_runs(outside, lock))     # there is no such file
            with open(lock, 'w') as held:
                forge_flock.take(held)
                self.assertTrue(forge_proc.record_runs(outside, lock))
                self.assertTrue(forge_proc.record_runs(outside, lock, group=True))
                self.assertFalse(forge_proc.record_runs(dict(outside, id='an-earlier-boot:1'), lock))
                self.assertFalse(forge_proc.record_runs(dict(outside, id=None), lock))
                # Of this list the number tells, whoever holds the lock: what the command had started can hold it on.
                for mine in (dict(outside, space='pid:[2]'), dict(pid=outside['pid'], id=outside['id'])):
                    self.assertTrue(forge_proc.within_reach(mine))
                    self.assertFalse(forge_proc.record_runs(mine, lock))
            self.assertFalse(forge_proc.record_runs(outside, lock))     # it ended
            self.assertTrue(forge_proc.record_runs(outside))            # nobody can say from here
            self.assertFalse(forge_proc.within_reach(outside))
        self.assertFalse(forge_proc.record_runs(None, lock))

    @unittest.skipIf(forge_proc.IS_WINDOWS, 'a computer with Windows has one list of processes')
    def test_who_asks_for_the_lock_stops_no_command_that_takes_it(self) -> None:
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        lock = Path(temp.name) / 'schedule.lock'
        with open(lock, 'w') as run, open(lock, 'rb') as asks:
            forge_flock.flock(asks, forge_flock.LOCK_SH)
            with patch.object(forge_flock.time, 'sleep', lambda seconds: forge_flock.flock(asks, forge_flock.LOCK_UN)):
                forge_flock.take(run)
            with open(lock, 'w') as another, self.assertRaises(BlockingIOError):
                forge_flock.take(another)

    def test_a_file_keeps_the_list_that_a_number_is_of(self) -> None:
        mine = forge_proc.named(os.getpid())
        self.assertEqual((mine['pid'], mine['id']), (os.getpid(), forge_proc.process_identity(os.getpid())))
        self.assertEqual(mine.get('space'), os.readlink('/proc/self/ns/pid') if sys.platform.startswith('linux') else None)
        self.assertTrue(forge_proc.within_reach(mine))
        self.assertTrue(forge_proc.record_runs(mine))

    @unittest.skipIf(forge_proc.IS_WINDOWS, 'a process that ended leaves no entry on Windows')
    def test_a_process_that_ended_and_waits_for_its_parent_does_not_run(self) -> None:
        child = subprocess.Popen([sys.executable, '-c', 'import sys; sys.stdin.read()'], stdin=subprocess.PIPE)
        self.addCleanup(child.wait)
        theirs = forge_proc.process_identity(child.pid)
        child.stdin.close()
        until = time.time() + 10
        while forge_proc.process_identity(child.pid) != '' and time.time() < until:
            time.sleep(0.02)
        os.kill(child.pid, 0)   # its number is still taken
        self.assertFalse(forge_proc.still_running(child.pid, theirs))
        self.assertFalse(forge_proc.pid_alive(child.pid))
        self.assertFalse(forge_proc.still_running(child.pid))

    @unittest.skipUnless(sys.platform.startswith('linux'), 'the others do not list a thread as if it were the program')
    def test_a_program_runs_on_when_its_first_thread_has_ended(self) -> None:
        child = subprocess.Popen([sys.executable, '-c', 'import ctypes, sys, threading; threading.Thread(target=sys.stdin.read).start(); '
                                  'ctypes.CDLL(None).pthread_exit(None)'], stdin=subprocess.PIPE, preexec_fn=os.setpgrp)
        self.addCleanup(child.wait)
        self.addCleanup(child.stdin.close)
        until = time.time() + 10
        while Path(f'/proc/{child.pid}/stat').read_text().rpartition(')')[2].split()[0] != 'Z' and time.time() < until:
            time.sleep(0.02)
        theirs = forge_proc.process_identity(child.pid)
        self.assertTrue(theirs)
        self.assertTrue(forge_proc.still_running(child.pid, theirs))
        self.assertEqual(self.group_runs(child.pid), (True, True))

    @unittest.skipUnless(sys.platform.startswith('linux'), 'a Mac\'s first program collects what has ended, and Windows lists nothing')
    def test_a_group_runs_while_one_of_it_does_and_not_while_all_have_ended(self) -> None:
        """In a container whose first program is `sleep infinity` nobody ever collects them, and a signal reaches them for ever."""
        # The other one's parent is here too, so that nobody else collects it.
        leader = subprocess.Popen(['sleep', '60'], preexec_fn=os.setpgrp)
        other = subprocess.Popen(['sleep', '60'], preexec_fn=lambda: os.setpgid(0, leader.pid))
        self.addCleanup(lambda: [(one.kill(), one.wait()) for one in (leader, other)])
        self.assertEqual(self.group_runs(leader.pid), (True, True))
        for one, still in ((leader, True), (other, False)):
            one.kill()
            late = time.monotonic() + 10
            while forge_proc.process_identity(one.pid) != '' and time.monotonic() < late:
                time.sleep(0.02)
            os.killpg(leader.pid, 0)   # a signal reaches it all the same
            self.assertEqual(self.group_runs(leader.pid), (still, still))
        leader.wait()
        other.wait()
        self.assertEqual(self.group_runs(leader.pid), (False, False))

    def group_runs(self, group: int) -> tuple[bool, bool]:
        """What forge says of a process group in Python and in a shell."""
        shell = subprocess.run([forge_proc.bash_executable(), '-c', '. "$1"; forge_group_runs "$2"', 'sh',
                                str(SCRIPTS / 'forge-lib-env.sh'), str(group)], capture_output=True, text=True)
        self.assertEqual(shell.stderr, '')
        return forge_proc.group_alive(group), shell.returncode == 0

    def test_win_descendants_ignores_stale_ppid_before_parent_start(self) -> None:
        table = {
            100: (1, '2000', 'parent.exe'),
            200: (100, '2500', 'real-child.exe'),
            300: (100, '1000', 'reused-ppid-older.exe'),
            400: (300, '1500', 'older-grandchild.exe'),
        }
        self.assertEqual(forge_proc.win_descendants(table, {100}), {200})

    def test_what_names_an_ended_windows_process_is_nobodys_child(self) -> None:
        # 40 started 41 and has ended; its number is given out again
        table = {41: (40, '100', 'app.exe'), 42: (41, '120', 'helper.exe')}
        nobody, held = ('', False), ('90', False)
        for others, ended, children in (({}, nobody, set()), ({40: (1, '110', 'later.exe')}, nobody, set()),
                                        ({40: (1, '', 'unknown.exe')}, nobody, set()),
                                        ({40: (1, '90', 'launcher.exe')}, nobody, {41, 42}),
                                        ({}, held, {41, 42}),       # it has ended, and keeps its number while somebody holds it
                                        ({40: (1, '', 'launcher.exe')}, held, {41, 42})):       # a moment after its end
            with self.subTest(others=others, ended=ended), patch.object(forge_proc, '_win_times', return_value=ended):
                self.assertEqual(forge_proc.win_descendants({**table, **others}, {40}), children)

    def test_a_tree_is_told_from_the_top_down(self) -> None:
        table = {41: (48, '3', 'dispatch'), 47: (1, '1', 'chat'), 48: (47, '2', 'wrapper'), 50: (41, '4', 'model'), 9: (3, '1', 'other')}
        self.assertEqual(forge_proc.top_down(table, 47, {41, 47, 48, 50}), [47, 48, 41, 50])
        self.assertEqual(forge_proc.top_down({8: (9, '', ''), 9: (8, '', '')}, 7, {8, 9}), [8, 9])      # numbers in a ring: it ends

    def test_a_group_that_a_file_names_is_ended_only_while_it_is_that_one(self) -> None:
        program = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'], stdin=subprocess.DEVNULL,
                                   **forge_proc.popen_group_kwargs())
        self.addCleanup(program.wait)
        self.addCleanup(program.kill)
        its = forge_proc.process_identity(program.pid)
        self.assertTrue(forge_proc.group_running(program.pid, its))
        self.assertTrue(forge_proc.group_running(program.pid))       # a file an older forge wrote
        self.assertFalse(forge_proc.group_running(program.pid, 'an-earlier-boot:1'))
        forge_proc.end_group(program.pid, 'an-earlier-boot:1', wait=0.1)
        self.assertIsNone(program.poll())
        forge_proc.end_group(program.pid, its, wait=0.1)
        program.wait(timeout=10)
        self.assertFalse(forge_proc.group_running(program.pid, its))
        self.assertFalse(forge_proc.group_running(None, its))

    def test_a_folder_goes_while_an_ended_process_writes_its_last(self) -> None:
        def after(first, call):     # ``first`` is done once, ahead of the first ``call``: the system itself then refuses that one
            left = [first]
            return lambda *args, **kwargs: (left and left.pop()(*args, **kwargs), call(*args, **kwargs))[1]

        def one_more_file(*_args, **_kwargs):
            (folder / 'late.txt').write_text('')

        with tempfile.TemporaryDirectory() as tmp:
            for case, name, first, sleep in (('a file more when all were gone', 'rmdir', one_more_file, time.sleep),
                                             ('a file gone before its turn', 'unlink', os.unlink, time.sleep),
                                             ('all gone meanwhile', 'rmdir', one_more_file, lambda _: shutil.rmtree(folder))):
                folder = Path(tmp) / case
                (folder / 'sub').mkdir(parents=True)
                (folder / 'sub' / 'plan.log').write_text('log')
                with self.subTest(case), patch.object(os, name, after(first, getattr(os, name))), patch.object(time, 'sleep', sleep):
                    forge_proc.remove_tree(folder)
                    self.assertFalse(folder.exists())
            rmdir, folder = os.rmdir, Path(tmp) / 'one that is still written into'
            folder.mkdir()
            with patch.object(os, 'rmdir', lambda *args, **kwargs: (one_more_file(), rmdir(*args, **kwargs))), \
                    self.assertRaises(OSError) as raised:
                forge_proc.remove_tree(folder, wait=0.2)
            self.assertEqual(raised.exception.errno, errno.ENOTEMPTY)

    def test_a_folder_goes_with_the_repository_in_it(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / 'run'
            subprocess.run(['git', 'init', '-q', '--bare', str(folder / 'all')], check=True)
            subprocess.run(['git', '-C', str(folder / 'all'), 'hash-object', '-w', '--stdin'], input=b'one', stdout=subprocess.PIPE, check=True)
            kept = [path for path in (folder / 'all' / 'objects').rglob('*') if path.is_file()]
            self.assertEqual([path.stat().st_mode & 0o222 for path in kept], [0])       # nobody may write into it
            forge_proc.remove_tree(folder)
            self.assertFalse(folder.exists())

    @unittest.skipUnless(forge_proc.IS_WINDOWS, 'only Windows has links that git takes for folders')
    def test_a_link_to_another_folder_goes_and_what_it_leads_to_stays(self) -> None:
        from _winapi import CreateJunction
        with tempfile.TemporaryDirectory() as tmp:
            mine, tree = Path(tmp) / 'mine', '\\\\?\\' + os.path.join(os.path.realpath(tmp), 'tree')
            deep = os.path.join(tree, *['a folder with a long name'] * 12)      # Windows' own limit is 260 letters
            os.makedirs(deep)
            mine.mkdir()
            (mine / 'kept.txt').write_text('mine')
            links = [os.path.join(tree, 'node_modules'), os.path.join(tree, 'a folder with a long name', 'one more'), os.path.join(deep, 'data')]
            for link in links:
                CreateJunction(str(mine), link)
                self.assertEqual(os.listdir(link), ['kept.txt'])
            forge_proc.unlink_junctions(Path(tmp) / 'tree')
            self.assertEqual([link for link in links if os.path.lexists(link)], [])
            self.assertEqual((mine / 'kept.txt').read_text(), 'mine')
            forge_proc.unlink_junctions(Path(tmp) / 'gone already')
            shutil.rmtree(tree)         # the temporary folder's own end does not reach that deep

    def test_mask_sigterm_and_install_signal(self) -> None:
        with forge_proc.mask_sigterm():
            called = True
        self.assertTrue(called)
        prev = signal.getsignal(forge_proc.SIGUSR1) if forge_proc.SIGUSR1 is not None else None
        try:
            forge_proc.install_signal(forge_proc.SIGUSR1, lambda *_: None)
        finally:
            if forge_proc.SIGUSR1 is not None and prev is not None:
                signal.signal(forge_proc.SIGUSR1, prev)

    def said_by(self, code: str, through=(), **how) -> str:
        env = dict(how.pop('env', os.environ), PYTHONPATH=str(SCRIPTS))
        return subprocess.run([*through, sys.executable, '-c', 'import os, signal, time, forge_proc\n' + code], env=env, capture_output=True,
                              text=True, timeout=30, **how).stdout.strip()

    @unittest.skipIf(forge_proc.IS_WINDOWS, 'there a job object ends what a process started')
    def test_what_a_command_starts_is_told_who_waits_for_it(self) -> None:
        env = forge_proc.ending_with_this(forge_proc.going_on_alone())
        who = 'print(*forge_proc.owners())'
        self.assertEqual(env[forge_proc.ENDS_WITH], str(os.getpid()))
        self.assertEqual(self.said_by(who, env=env), str(os.getpid()))
        self.assertEqual(self.said_by('print(forge_proc.ending_with_this()[forge_proc.ENDS_WITH] == f"{os.getppid()} {os.getpid()}")', env=env), 'True')
        self.assertEqual(self.said_by(who, env=forge_proc.going_on_alone(env)), '')
        shells = ('/bin/sh', '-c', '"$@"; exit $?', 'sh') * 2       # in between, as Linux says it and as a Mac does, without /proc
        self.assertEqual(self.said_by(who, shells, env=env), str(os.getpid()))
        self.assertEqual(self.said_by('forge_proc._stat = lambda pid: []\n' + who, shells, env=env), str(os.getpid()))
        # an environment that something else kept: whoever it names did not start this
        other = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'], stdin=subprocess.DEVNULL)
        self.addCleanup(other.wait)
        self.addCleanup(other.kill)
        self.assertEqual(self.said_by(who, env=dict(env, **{forge_proc.ENDS_WITH: f'{os.getpid()} {other.pid}'})), '')

    @unittest.skipIf(forge_proc.IS_WINDOWS, 'it has no such signal')
    def test_a_terminal_that_closes_asks_to_stop_unless_that_is_ignored(self) -> None:
        closes = 'asked = []\nforge_proc.on_stop(lambda *_: asked.append(1))\nos.kill(os.getpid(), signal.SIGHUP)\ntime.sleep(0.05)\nprint(len(asked))'
        self.assertEqual(self.said_by(closes), '1')
        self.assertEqual(self.said_by(closes, preexec_fn=lambda: signal.signal(signal.SIGHUP, signal.SIG_IGN)), '0')     # as under nohup

    def test_guard_ping_identity_session_and_stop_tree(self) -> None:
        guard = SCRIPTS / 'forge-guard.py'
        ping = subprocess.run([sys.executable, str(guard), 'ping'], capture_output=True, text=True, timeout=10)
        self.assertEqual(ping.returncode, 0, ping.stderr)
        self.assertEqual(ping.stdout.strip(), 'ok')

        sess = subprocess.run(
            [sys.executable, str(guard), 'session', '--', sys.executable, '-c', 'import sys; print("hi"); sys.exit(7)'],
            capture_output=True,
            text=True,
            timeout=10,
        )
        self.assertEqual(sess.returncode, 7)
        self.assertEqual(sess.stdout.strip(), 'hi')

        with tempfile.TemporaryDirectory() as tmp:
            pidfile = Path(tmp) / 'child.pid'
            parent = subprocess.Popen(
                [
                    sys.executable,
                    '-c',
                    (
                        'import os, pathlib, subprocess, sys, time\n'
                        'c = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])\n'
                        'p = pathlib.Path(sys.argv[1])\n'
                        'tmp = p.with_suffix(".tmp")\n'
                        'tmp.write_text(str(c.pid))\n'
                        'os.replace(tmp, p)\n'
                        'time.sleep(30)\n'
                    ),
                    str(pidfile),
                ],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                **forge_proc.popen_group_kwargs(),
            )
            try:
                deadline = time.monotonic() + 5.0
                child_text = ''
                while time.monotonic() < deadline:
                    if pidfile.exists():
                        child_text = pidfile.read_text().strip()
                        if child_text.isdigit():
                            break
                    time.sleep(0.05)
                self.assertTrue(child_text.isdigit(), f'child.pid not written cleanly: {child_text!r}')
                child_pid = int(child_text)
                self.assertTrue(forge_proc.pid_alive(child_pid))

                stop = subprocess.run(
                    [sys.executable, str(guard), 'stop-tree', str(parent.pid), '--wait', '0.3'],
                    capture_output=True,
                    text=True,
                    timeout=15,
                )
                self.assertEqual(stop.returncode, 0, stop.stderr)
                self.assertGreaterEqual(int(stop.stdout.strip()), 2)
                parent.wait(timeout=5)
                deadline = time.monotonic() + 3.0
                while forge_proc.pid_alive(child_pid) and time.monotonic() < deadline:
                    time.sleep(0.05)
                self.assertFalse(forge_proc.pid_alive(child_pid))
            finally:
                if parent.poll() is None:
                    forge_proc.kill_tree(parent.pid, force=True)
                    parent.wait(timeout=5)

    @unittest.skipUnless(forge_proc.IS_WINDOWS, 'a terminal is one to every program elsewhere')
    def test_the_window_of_git_bash_is_a_terminal(self) -> None:
        """To a program of Windows' own it is a pipe, and `forge setup` would not ask its questions in it."""
        import _winapi
        asks = ('import sys, time; sys.path.insert(0, sys.argv[1]); import forge_posix, forge_proc; forge_posix.let_words_go()\n'
                'print(forge_posix.is_terminal(sys.stdin), forge_proc._has_a_reader(0))\n'
                'time.sleep(1)\nprint("over")')
        for name, told in ((f'msys-1888ae32e00d56aa-pty{os.getpid()}-to-master-nat', b'True False'), (f'forge-test-{os.getpid()}', b'False True')):
            path = '\\\\.\\pipe\\' + name
            pipe = _winapi.CreateNamedPipe(path, _winapi.PIPE_ACCESS_DUPLEX, 0, 1, 4096, 4096, 0, 0)
            try:
                with open(path, 'r+b', buffering=0) as window:
                    program = subprocess.Popen([sys.executable, '-c', asks, str(SCRIPTS)], stdin=window, stdout=window)
                    first = _winapi.ReadFile(pipe, 4096)[0].split()
                    program.wait(60)
            finally:
                _winapi.CloseHandle(pipe)
            # a line shows there at once, as on a terminal: it is on the way to a question
            self.assertEqual(first, [*told.split(), *([b'over'] if name.startswith('forge') else [])])

    @unittest.skipUnless(forge_proc.IS_WINDOWS, 'a question takes a Ctrl-C everywhere else')
    def test_a_question_in_that_window_takes_answers_and_a_ctrl_c(self) -> None:
        """Windows hands none to a program that waits in a pipe: it would count only after the next Enter."""
        import _winapi
        asks = ('import _thread, os, sys, threading; sys.path.insert(0, sys.argv[1]); import forge_posix\n'
                'threading.Timer(30, os._exit, (1,)).start()\n'
                'said = [forge_posix.typed_line(), forge_posix.typed_line()]\n'
                'threading.Timer(0.5, _thread.interrupt_main).start()\n'
                'try: said.append(forge_posix.typed_line())\n'
                'except KeyboardInterrupt: said.append("stopped")\n'
                'print(said, flush=True); os._exit(0)')
        path = f'\\\\.\\pipe\\msys-1888ae32e00d56aa-pty{os.getpid()}-from-master-nat'
        pipe = _winapi.CreateNamedPipe(path, _winapi.PIPE_ACCESS_DUPLEX, 0, 1, 4096, 4096, 0, 0)
        try:
            with open(path, 'r+b', buffering=0) as window:
                program = subprocess.Popen([sys.executable, '-c', asks, str(SCRIPTS)], stdin=window, stdout=subprocess.PIPE, text=True)
                _winapi.WriteFile(pipe, b'yes\r\nno\n')
                self.assertEqual(program.communicate(timeout=60)[0].strip(), str(['yes\n', 'no\n', 'stopped']))
        finally:
            _winapi.CloseHandle(pipe)

    @unittest.skipUnless(forge_proc.IS_WINDOWS, 'a terminal does it itself everywhere else')
    def test_what_was_typed_before_a_ctrl_c_goes_to_nobody(self) -> None:
        """Git Bash's own window waited for ever over a key that was left there. What is typed ahead of a prompt stays."""
        types = ("import ctypes, msvcrt, os, struct, subprocess, sys; sys.path.insert(0, sys.argv[1]); import forge_proc\n"
                 "kernel32, count, left = ctypes.WinDLL('kernel32'), ctypes.c_ulong(), []\n"
                 "console = ctypes.c_void_p(msvcrt.get_osfhandle(os.open('CONIN$', os.O_RDWR)))\n"
                 "for code in (0, 130):\n"
                 "    kernel32.WriteConsoleInputW(console, struct.pack('<HxxiHHHHI', 1, 1, 1, 88, 45, 120, 0), 1, ctypes.byref(count))\n"
                 "    forge_proc.wait_as_it(subprocess.Popen([sys.executable, '-c', f'raise SystemExit({code})']))\n"
                 "    kernel32.GetNumberOfConsoleInputEvents(console, ctypes.byref(count))\n"
                 "    left.append(count.value > 0)\n"
                 "open(sys.argv[2], 'w').write(str(left))")
        with tempfile.TemporaryDirectory() as folder:
            done = subprocess.run([sys.executable, '-c', types, str(SCRIPTS), os.path.join(folder, 'left')], timeout=60,
                                  creationflags=subprocess.CREATE_NEW_CONSOLE,
                                  startupinfo=subprocess.STARTUPINFO(dwFlags=subprocess.STARTF_USESHOWWINDOW, wShowWindow=subprocess.SW_HIDE))
            self.assertEqual((done.returncode, Path(folder, 'left').read_text()), (0, '[True, False]'))

    @unittest.skipUnless(forge_proc.IS_WINDOWS, 'npm installs a harness as a batch file on Windows only')
    def test_a_batch_file_starts_from_a_folder_with_a_space_in_its_name(self) -> None:
        with tempfile.TemporaryDirectory(prefix='Ada Byr\u00f6n ') as folder:
            (Path(folder) / 'said.py').write_text('import json, sys\nprint(json.dumps(sys.argv[1:]))\n')
            harness = Path(folder) / 'harness.cmd'
            harness.write_bytes(b'@"%s" "%%~dp0said.py" %%*\r\n' % os.fsencode(sys.executable))
            for given in (['--version'], ['--allowedTools', 'Bash(git *)', 'Read'], ['--settings', '{"hooks": {"Stop": []}}'],
                          ['exec', '-c', 'model_reasoning_effort="high"', '-']):
                with self.subTest(given):
                    done = subprocess.run(forge_proc.resolve_win_command([str(harness), *given])[1], capture_output=True, text=True,
                                          errors='replace', timeout=30)
                    self.assertEqual(done.stdout.strip(), json.dumps(given), done.stderr)

    @unittest.skipUnless(forge_proc.IS_WINDOWS, 'Windows command & Job Object tests')
    def test_win_job_object_kills_grandchild_and_maps_bin_bash(self) -> None:
        _, mapped = forge_proc.resolve_win_command(['/bin/bash', '-c', 'echo hi'])
        self.assertTrue(Path(mapped[0]).is_file(), mapped)
        self.assertEqual(mapped[1:], ['-c', 'echo hi'])

        with tempfile.TemporaryDirectory() as tmp:
            child_pid_file = Path(tmp) / 'grandchild.pid'
            guard = SCRIPTS / 'forge-guard.py'
            guardian = subprocess.Popen(
                [
                    sys.executable, str(guard), 'session', '--', sys.executable, '-c',
                    (
                        'import os, pathlib, subprocess, sys, time\n'
                        'g = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"], '
                        'creationflags=subprocess.CREATE_NEW_PROCESS_GROUP)\n'
                        'p = pathlib.Path(sys.argv[1])\n'
                        'tmp_p = p.with_suffix(".tmp")\n'
                        'tmp_p.write_text(str(g.pid))\n'
                        'os.replace(tmp_p, p)\n'
                        'time.sleep(30)\n'
                    ),
                    str(child_pid_file),
                ],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            grandchild_pid = None
            try:
                deadline = time.monotonic() + 8.0
                while time.monotonic() < deadline:
                    if child_pid_file.exists() and child_pid_file.read_text().strip().isdigit():
                        grandchild_pid = int(child_pid_file.read_text().strip())
                        break
                    time.sleep(0.05)
                self.assertIsNotNone(grandchild_pid)
                self.assertTrue(forge_proc.pid_alive(grandchild_pid))

                # Abruptly kill only the guardian: its Job Object must terminate child + grandchild.
                forge_proc.signal_pid(guardian.pid, force=True)
                guardian.wait(timeout=5)
                deadline = time.monotonic() + 5.0
                while forge_proc.pid_alive(grandchild_pid) and time.monotonic() < deadline:
                    time.sleep(0.05)
                self.assertFalse(forge_proc.pid_alive(grandchild_pid))
            finally:
                if guardian.poll() is None:
                    guardian.kill()
                    guardian.wait(timeout=5)
                if grandchild_pid is not None and forge_proc.pid_alive(grandchild_pid):
                    forge_proc.signal_pid(grandchild_pid, force=True)

    @unittest.skipUnless(forge_proc.IS_WINDOWS, 'elsewhere a signal goes to a whole group')
    def test_a_tree_ends_with_what_it_starts_in_that_moment(self) -> None:
        """A list of the processes is old by the time somebody goes by it. What was started since went on, for ever if it was one of
        Git Bash's in the middle of its start."""
        starts = ('import pathlib, subprocess, sys, time\n'
                  'while not pathlib.Path(sys.argv[1]).exists(): pass\n'
                  'for _ in range(40): subprocess.Popen([sys.executable, "-S", "-c", "import time; time.sleep(60)"])\n'
                  'time.sleep(60)')
        with tempfile.TemporaryDirectory() as tmp:
            for number in range(5):
                with self.subTest(number=number):
                    go, job = Path(tmp) / str(number), forge_proc.ProcessJob()
                    self.addCleanup(job.close)          # what is left of them ends with the test
                    program = subprocess.Popen([sys.executable, '-S', '-c', starts, str(go)], stdin=subprocess.DEVNULL,
                                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    self.assertTrue(job.attach(program.pid))
                    go.touch()
                    time.sleep(0.05 * number)
                    forge_proc.kill_tree(program.pid, force=True)
                    program.wait(timeout=30)
                    until = time.monotonic() + 5
                    while job.others() and time.monotonic() < until:
                        time.sleep(0.05)
                    self.assertEqual(job.others(), set())


@unittest.skipUnless(forge_proc.IS_WINDOWS, 'elsewhere what an ended process started has another parent, or a group')
class EndedNumberTests(unittest.TestCase):
    """A program whose launcher has ended, as most of a user's are, and forge asked about the number the launcher had."""

    def setUp(self) -> None:
        self.guard = SCRIPTS / 'forge-guard.py'
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.launcher = subprocess.Popen([sys.executable, '-c', LAUNCHER], stdout=subprocess.PIPE, text=True)
        self.app = int(self.launcher.communicate(timeout=30)[0])
        self.began = forge_proc.process_start_time(self.app)
        self.assertTrue(self.began)
        self.addCleanup(lambda: self.there() and forge_proc.signal_pid(self.app, force=True))

    def there(self) -> bool:
        return forge_proc.process_start_time(self.app) == self.began

    def forget(self) -> int:
        """The launcher's number, once nobody holds it any more: neither this test nor a virus scanner, which looks at each program
        that starts and lets go of it a little later."""
        number = self.launcher.pid
        launched = forge_proc._win_times(number)[0]
        self.launcher = None
        gc.collect()
        until = time.monotonic() + 30
        while launched and forge_proc._win_times(number)[0] == launched and time.monotonic() < until:
            time.sleep(0.05)
        return number

    def ask(self, *words) -> str:
        done = subprocess.run([sys.executable, str(self.guard), *map(str, words)], capture_output=True, text=True, timeout=30)
        self.assertEqual(done.returncode, 0, done.stderr)
        return done.stdout.strip()

    def ask_here(self, *words) -> str:
        """`ask`, in this process. Another program soon has a number that is free, and only a guard that is older than that
        program can tell that it is not the one that was named: one that starts now would end it."""
        spec = importlib.util.spec_from_file_location('forge_guard', self.guard)
        guard = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(guard)
        with contextlib.redirect_stdout(io.StringIO()) as said:
            self.assertEqual(guard.main([str(word) for word in words]), 0)
        return said.getvalue().strip()

    def test_it_is_the_launchers_only_while_the_number_is(self) -> None:
        table = forge_proc.win_ps_table()       # of now, when nobody else can have the number
        self.assertEqual(forge_proc.win_descendants(table, {self.launcher.pid}), {self.app})
        number = self.forget()
        self.assertEqual(forge_proc.win_descendants(table, {number}), set())
        with patch.object(forge_proc, 'win_ps_table', lambda: table):
            forge_proc.kill_tree(number, force=True)
        self.assertTrue(self.there())

    def test_the_guard_ends_nothing_by_an_ended_number(self) -> None:
        number, tracked, record = self.forget(), self.root / 'dwarf.tracked', self.root / 'dwarf.harness'
        record.write_text(f'{number}\t{int(self.began) - 10 ** 7}\n')
        tracker = subprocess.Popen([sys.executable, str(self.guard), 'track', str(number), str(tracked), '--interval', '0.1'])
        time.sleep(1.5)
        tracker.kill()
        tracker.wait()
        self.assertFalse(tracked.exists(), 'the tracker takes it for what the harness started')
        for words, said in ((('reap', number, self.root / 'dwarf.orphans', '--tracked', tracked), '0'),
                            (('stop-tree', number, '--wait', '0.2'), '0'), (('kill-children', number, 'KILL'), ''),
                            (('stop', record), '0')):
            with self.subTest(words[0]):
                self.assertEqual(self.ask_here(*words), said)
                self.assertTrue(self.there(), 'forge ended a program that is not its own')
        self.assertFalse((self.root / 'dwarf.orphans').exists())

    def test_a_tracker_ends_with_its_harness(self) -> None:
        harness = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(3)'])
        (self.root / 'dwarf.harness').write_text(f'{harness.pid}\t{forge_proc.process_start_time(harness.pid)}\n')
        tracker = subprocess.Popen([sys.executable, str(self.guard), 'track', str(harness.pid), str(self.root / 'dwarf.tracked'),
                                    '--interval', '100'])
        self.addCleanup(lambda: tracker.poll() is None and tracker.kill())
        harness.wait(timeout=30)
        self.assertEqual(tracker.wait(timeout=30), 0)

    def test_a_shell_ends_a_native_program_by_forges_own_hand(self) -> None:
        """Git Bash's own kill (it says 143) ends with it all that names its number as the parent's, whoever started that, so
        now and then a program like this one. A shell of forge's still gets the signal, and may answer it."""
        script = self.root / 'ends.sh'
        script.write_bytes(b'''. "$1"
"$2" -c 'import time; time.sleep(100)' &
until forge_runs_native $!; do sleep 0.1; done
forge_kill $!; wait $!; echo "native $?"
( trap 'exit 7' TERM; : > "$3"; while :; do sleep 0.1; done ) &
until [ -e "$3" ]; do sleep 0.1; done
forge_kill $!; wait $!; echo "shell $?"
# A program behind a script that gives its place to it, as forge's own python3 often is: Windows knows no parent of it.
( bash -c 'exec "$0" -c "import time; time.sleep(100)"' "$2"; echo "child $?" ) &
until forge_runs_native "$(ps -ef | awk -v p=$! '$3 == p { print $2 }')"; do sleep 0.1; done
forge_kill_children $!; wait $!
''')
        done = subprocess.run(forge_proc.bash_cmd(script, (SCRIPTS / 'forge-lib-env.sh').as_posix(), Path(sys.executable).as_posix(),
                                                  (self.root / 'ready').as_posix()), capture_output=True, text=True, timeout=60)
        self.assertEqual(done.stdout.splitlines(), ['native 15', 'shell 7', 'child 15'], done.stderr)

    def test_a_session_names_itself_and_ends_what_its_command_left(self) -> None:
        record, orphans, left = self.root / 'dwarf.harness', self.root / 'dwarf.orphans', self.root / 'left'
        with open(left, 'w') as out:
            session = subprocess.Popen([sys.executable, str(self.guard), 'session', '--record', str(record), '--orphans', str(orphans),
                                        '--', sys.executable, '-c', LAUNCHER + '; import time; time.sleep(2)'], stdout=out)
        late = time.monotonic() + 20
        while not record.exists() and time.monotonic() < late:
            time.sleep(0.02)
        pid, started = record.read_text().split()
        self.assertEqual(self.ask('identity', pid), started)
        self.assertEqual(session.wait(timeout=30), 0)
        program = left.read_text().strip()
        self.assertEqual([line.split('\t')[0] for line in orphans.read_text().splitlines()], [program])
        late = time.monotonic() + 10
        while forge_proc.pid_alive(int(program)) and time.monotonic() < late:
            time.sleep(0.05)
        self.assertFalse(forge_proc.pid_alive(int(program)))
        self.assertEqual(self.ask('reap', '0', orphans, '--tracked', self.root / 'dwarf.tracked'), '1')      # counted, for the note
        self.assertTrue(self.there())


if __name__ == '__main__':
    unittest.main()
