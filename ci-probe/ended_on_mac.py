"""What a Mac says of a process that has ended and waits for its parent, and of one that runs, and what each question costs."""
import ctypes
import os
import select
import subprocess
import sys
import time


def said(ask):
    try:
        return repr(ask())
    except OSError as error:
        return f'{type(error).__name__} {error.errno}'


def watched(pid):
    queue = select.kqueue()
    try:
        got = queue.control([select.kevent(pid, filter=select.KQ_FILTER_PROC, flags=select.KQ_EV_ADD, fflags=select.KQ_NOTE_EXIT)], 4, 0)
        return [(one.flags & select.KQ_EV_ERROR, one.fflags, one.data) for one in got]
    finally:
        queue.close()


libc = ctypes.CDLL(None, use_errno=True)


def info(pid):
    room = ctypes.create_string_buffer(256)
    size = libc.proc_pidinfo(pid, 13, ctypes.c_uint64(0), room, 64)
    return size, ctypes.get_errno() if size <= 0 else 0


ASKS = {'kill 0': lambda pid: os.kill(pid, 0), 'getpgid': os.getpgid, 'getsid': os.getsid, 'getpriority': lambda pid: os.getpriority(os.PRIO_PROCESS, pid),
        'kqueue': watched, 'proc_pidinfo': info, 'ps': lambda pid: subprocess.run(['/bin/ps', '-o', 'stat=', '-p', str(pid)], capture_output=True, text=True).stdout.strip()}
print(sys.version, os.uname().release)
runs = subprocess.Popen(['/bin/sleep', '60'])
apart = subprocess.Popen(['/bin/sleep', '60'], start_new_session=True)
ended = subprocess.Popen(['/bin/sleep', '60'])
ended.kill()
time.sleep(0.5)
gone = subprocess.Popen(['/usr/bin/true'])
gone.wait()
for what, pid in (('runs', runs.pid), ('runs in another session', apart.pid), ('has ended, not collected', ended.pid), ('collected', gone.pid),
                  ("root's", 1), ('none has this number', 99998)):
    print(f'{what}: ' + ', '.join(f'{name} {said(lambda: ask(pid))}' for name, ask in ASKS.items()))
for name, ask in ASKS.items():
    times = 5 if name == 'ps' else 2000
    began = time.perf_counter()
    for _ in range(times):
        said(lambda: ask(runs.pid))
    print(f'{name}: {(time.perf_counter() - began) * 1e6 / times:.1f} µs')
for one in (runs, apart):
    one.kill()
