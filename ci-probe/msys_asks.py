"""What it costs in MSYS2 to ask for a process, and what it is told of one that only begins, and of one that has ended.

    python3 msys_asks.py FORGE/scripts"""
import os
import subprocess
import sys
import time

sys.path.insert(0, sys.argv[1])
import forge_proc

QUIET = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def took(what, ask, times=10):
    began = time.monotonic()
    for _ in range(times):
        try:
            said = ask()
        except OSError as error:
            said = error
    print(f'{(time.monotonic() - began) * 1000 / times:8.1f} ms  {what}: {said!r}'[:230], flush=True)


def rows(*argv):
    return len(subprocess.run(argv, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout.splitlines())


def told(pid):
    try:
        os.kill(pid, 0)
        kill = 'yes'
    except OSError as error:
        kill = error.strerror
    stat = forge_proc._stat(pid)
    return f'kill {kill}, state {stat[:1]}, threads {stat[17:18]}, alive {forge_proc.pid_alive(pid)}'


me, parent = os.getpid(), os.getppid()
print(sys.version, sys.platform, os.name)
took('kill(me, 0)', lambda: os.kill(me, 0))
took('/proc/me/stat', lambda: forge_proc._stat(me))
took('/proc/parent/stat', lambda: forge_proc._stat(parent))
took('pid_alive(parent)', lambda: forge_proc.pid_alive(parent))
took('came_of(parent)', lambda: forge_proc.came_of(parent), 3)
took('came_of(nobody)', lambda: forge_proc.came_of(99999999), 3)
took('/proc', lambda: len(os.listdir('/proc')))
took('/proc/parent/cmdline', lambda: open(f'/proc/{parent}/cmdline', 'rb').read())
took('/proc/parent/ppid', lambda: open(f'/proc/{parent}/ppid', 'rb').read())
took('ps -l -a', lambda: rows('/usr/bin/ps', '-l', '-a'), 3)
took('ps -l -p parent', lambda: rows('/usr/bin/ps', '-l', '-p', str(parent)), 3)
took('ps -ef', lambda: rows('/usr/bin/ps', '-ef'), 3)
took('ps -axo', lambda: rows('/usr/bin/ps', '-axo', 'pid=,pgid=,args='), 3)
took('procps -axo', lambda: rows('/usr/bin/procps', '-axo', 'pid=,pgid=,args='), 1)

for name, argv in (('python', [sys.executable, '-c', 'import time; time.sleep(20)']), ('bash', ['bash', '-c', 'sleep 20; :']),
                   ('bash that becomes a program of Windows', ['bash', '-c', 'exec /c/Windows/System32/PING.EXE -n 20 127.0.0.1'])):
    began, last = time.monotonic(), None
    child = subprocess.Popen(argv, **QUIET)
    asked = 0
    while time.monotonic() - began < 2.5:
        now, asked = told(child.pid), asked + 1
        if now != last:
            print(f'{(time.monotonic() - began) * 1000:8.0f} ms  {name}: {now}', flush=True)
            last = now
        time.sleep(0.002)
    print(f'            asked {asked} times')
    child.kill()
    time.sleep(1)
    print(f'            killed, not collected: {told(child.pid)}')
    child.wait()
    print(f'            collected: {told(child.pid)}', flush=True)
