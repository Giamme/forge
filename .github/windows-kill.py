"""What Git Bash's `kill` ends on Windows beside the program it is told to. Not part of forge; for the probe branch.

    python windows-kill.py children        a native program that has started another one
    python windows-kill.py numbers [N]     N programs of somebody else, whose parents ended long ago, and a native program
                                           of the shell that got the number of one of those parents
"""
import ctypes
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_proc  # noqa: E402

kernel = forge_proc._kernel32
NO_WINDOW = 0x08000000
PING = ['ping', '-n', '1500', '127.0.0.1']
quiet = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

SHELL = r'''
while read -r what arg how; do
  case "$what" in
    start) for ((i = 0; i < arg; i++)); do ping -n 8 127.0.0.1 </dev/null >/dev/null 2>&1 & echo "$!"; done ;;
    names) for p in $(jobs -rp); do echo "$p $(cat "/proc/$p/exename")"; done; sleep 9 & echo "$! $(sleep 0.3; cat "/proc/$!/exename")"; ps -ef | tail -4 ;;
    forge) . "$FORGE_LIB"; forge_kill "$arg"; echo "forge_kill said $?"; wait "$arg"; echo "wait said $?" ;;
    python) "$how" "$arg" </dev/null >/dev/null 2>&1 & echo "$!" ;;
    numbers) for p in $(jobs -rp); do read -r w < "/proc/$p/winpid" && echo "$p ${w%$'\r'}"; done ;;
    kill) kill -TERM "$arg"; echo "kill said $?"; wait "$arg"; echo "wait said $?" ;;
    task) MSYS_NO_PATHCONV=1 taskkill /F /PID "$(cat "/proc/$arg/winpid")" 2>&1; wait "$arg"; echo "wait said $?" ;;
  esac
  echo .
done
'''


class Shell:
    def __init__(self):
        self.script = Path(tempfile.mkdtemp()) / 'shell.sh'
        self.script.write_bytes(SHELL.encode())
        self.bash = subprocess.Popen(forge_proc.bash_cmd(self.script), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     env=dict(os.environ, FORGE_LIB=(ROOT / 'scripts/forge-lib-env.sh').as_posix()))

    def __call__(self, line):
        self.bash.stdin.write((line + '\n').encode())
        self.bash.stdin.flush()
        said = []
        while (line := self.bash.stdout.readline().decode(errors='replace').strip()) != '.':
            said.append(line)
        return said


def handle_of(pid):
    return kernel.OpenProcess(0x1000, False, pid)


def code_of(handle):
    code = ctypes.c_ulong()
    kernel.GetExitCodeProcess(handle, ctypes.byref(code))
    return None if code.value == 259 else code.value


def children():
    folder = Path(tempfile.mkdtemp())
    starts = folder / 'starts.py'
    starts.write_text('import subprocess, sys, time\n'
                      f'child = subprocess.Popen({PING!r}, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, creationflags=0x208)\n'
                      f'open(r"{folder / "child"}", "w").write(str(child.pid))\ntime.sleep(100)\n')
    for how in ('kill', 'task', 'forge'):
        shell = Shell()
        (folder / 'child').unlink(missing_ok=True)
        pid = shell(f'python {starts.as_posix()} {Path(sys.executable).as_posix()}')[0]
        time.sleep(3)
        child = handle_of(int((folder / 'child').read_text()))
        print(how, 'the shell calls it', shell('numbers'), shell('names'), 'and says', shell(f'{how} {pid}'))
        time.sleep(1)
        print(f'  what the program had started, after {how}:', 'still runs' if code_of(child) is None else f'ended with {code_of(child)}')


LAUNCHER = ('import subprocess; print(subprocess.Popen(%r, creationflags=0x208, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, '
            'stderr=subprocess.DEVNULL).pid)' % PING)


def numbers(seconds):
    """A launcher starts a program and ends, the shell starts programs at once, and one of them may get the launcher's number."""
    began = time.monotonic()
    parents, shell, hits, tried, seen, came = {}, Shell(), 0, 0, set(), []
    while time.monotonic() - began < seconds and hits < 14:
        launcher = subprocess.Popen([sys.executable, '-S', '-E', '-c', LAUNCHER], stdout=subprocess.PIPE)
        program = int(launcher.communicate()[0])
        number, handle = launcher.pid, handle_of(program)
        del launcher
        if number in parents:       # the launcher itself got one of an earlier launcher
            came.append(('launcher', len(parents) - list(parents).index(number)))
        parents[number] = (program, handle, time.monotonic())
        shell('start 10')
        time.sleep(0.4)
        tried += 10
        for pid, winpid in (line.split() for line in shell('numbers')):
            if (pid, winpid) in seen:
                continue
            seen.add((pid, winpid))
            if int(winpid) not in parents:
                continue
            program, handle, ended = parents[int(winpid)]
            came.append(('the shell', round(time.monotonic() - ended, 1)))
            if code_of(handle) is not None:
                continue
            before = {n for n, (_, h, _) in parents.items() if code_of(h) is None}
            how = 'kill' if hits % 2 == 0 else 'forge'
            hits += 1
            said = shell(f'{how} {pid}')
            time.sleep(0.5)
            gone = {parents[n][0]: code_of(parents[n][1]) for n in before if code_of(parents[n][1]) is not None}
            print(f'{how}: a program of the shell had the number {winpid}, {time.monotonic() - ended:.0f} s before that of the launcher '
                  f'of {program}; it says {said}. Ended with it: {gone or "none"} of {len(before)}', flush=True)
    left = sum(bool(kernel.OpenProcess(0x1000, False, n)) for n in parents)
    print(f'{len(parents)} programs whose launchers have ended, {tried} programs started by the shell, numbers that came again: {came}; '
          f'{left} of the launchers\' numbers belong to somebody now ({time.monotonic() - began:.0f} s)')


if __name__ == '__main__':
    {'children': children, 'numbers': lambda: numbers(int((sys.argv[2:] or [200])[0]))}[sys.argv[1]]()
    subprocess.run(['taskkill', '/F', '/IM', 'ping.exe'], **quiet)
