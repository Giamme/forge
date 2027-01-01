"""Cross-platform process, signal, and bash resolution adapters for forge.

Keeps POSIX semantics (process groups, signals, /bin/bash, exec) unchanged on
macOS/Linux while providing pure-stdlib Windows equivalents using Win32 kernel32
APIs via ctypes.
"""
from __future__ import annotations

import contextlib
import ctypes
import errno
import os
from pathlib import Path
import select
import shutil
import signal
import stat
import subprocess
import sys
import threading
import time

import forge_posix

IS_WINDOWS = os.name == 'nt'

SIGKILL = getattr(signal, 'SIGKILL', signal.SIGTERM)
SIGUSR1 = getattr(signal, 'SIGUSR1', None)
SIGQUIT = getattr(signal, 'SIGQUIT', None)
SIGBREAK = getattr(signal, 'SIGBREAK', None)

_STILL_ACTIVE = 259
_PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
_PROCESS_SET_QUOTA = 0x0100
_PROCESS_TERMINATE = 0x0001
_SYNCHRONIZE = 0x00100000
_TH32CS_SNAPPROCESS = 0x00000002
_ERROR_ACCESS_DENIED = 5
_JOB_OBJECT_BASIC_PROCESS_ID_LIST = 3
_JOB_OBJECT_EXTENDED_LIMIT_INFO = 9
_JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000
_CREATE_NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0x08000000)


def _is_windows_bash_stub(path: str) -> bool:
    low = path.replace('/', '\\').lower()
    return '\\system32\\bash.exe' in low or '\\syswow64\\bash.exe' in low or '\\windowsapps\\' in low


def bash_executable() -> str:
    """Path to GNU bash (/bin/bash on POSIX; Git Bash avoiding WSL stub on Windows)."""
    if not IS_WINDOWS:
        if os.path.exists('/bin/bash'):
            return '/bin/bash'
        return shutil.which('bash') or '/bin/bash'

    for env_key in ('FORGE_BASH', 'BASH'):
        cand = os.environ.get(env_key, '').strip()
        if cand and os.path.isfile(cand) and not _is_windows_bash_stub(cand):
            return cand

    which_bash = shutil.which('bash')
    if which_bash and not _is_windows_bash_stub(which_bash):
        if which_bash.replace('/', '\\').lower().endswith('\\usr\\bin\\bash.exe'):
            git_bin = Path(which_bash).resolve().parents[2] / 'bin' / 'bash.exe'
            if git_bin.is_file():
                return str(git_bin)
        return which_bash

    candidates: list[Path] = []
    which_git = shutil.which('git')
    if which_git:
        git_path = Path(which_git).resolve()
        for parent in git_path.parents:
            candidates.append(parent / 'bin' / 'bash.exe')
            candidates.append(parent / 'usr' / 'bin' / 'bash.exe')
    for root in (os.environ.get('ProgramFiles'), os.environ.get('ProgramFiles(x86)'),
                 os.environ.get('LocalAppData')):
        if root:
            candidates.append(Path(root) / 'Git' / 'bin' / 'bash.exe')
            candidates.append(Path(root) / 'Git' / 'usr' / 'bin' / 'bash.exe')
            candidates.append(Path(root) / 'Programs' / 'Git' / 'bin' / 'bash.exe')
    candidates.extend((
        Path(r'C:\Program Files\Git\bin\bash.exe'),
        Path(r'C:\Program Files\Git\usr\bin\bash.exe'),
        Path(r'C:\Program Files (x86)\Git\bin\bash.exe'),
    ))
    for cand in candidates:
        if cand.is_file():
            return str(cand)
    return which_bash or 'bash'


def bash_cmd(*args: str | os.PathLike[str]) -> list[str]:
    """Build an argv list starting with the resolved bash executable."""
    return [bash_executable(), *(os.fspath(a) for a in args)]


def resolve_win_command(argv: list[str]) -> tuple[Path, list[str]]:
    """Resolve an executable path and Windows wrapper (.cmd/.bat/shebang) for CreateProcess."""
    raw = argv[0]
    if not IS_WINDOWS:
        return Path(raw).resolve(), list(argv)
    if raw in ('/bin/bash', '/bin/sh'):
        exe = bash_executable()
        return Path(exe), [exe, *argv[1:]]
    if len(raw) >= 2 and raw[0] == '/' and raw[1].isalpha() and (len(raw) == 2 or raw[2] == '/'):
        raw = f'{raw[1].upper()}:/{raw[3:]}'
    found = shutil.which(raw)
    binary = Path(found or raw).resolve()
    # A batch file goes as it is: CreateProcess gives it to cmd.exe by itself, with the quotes around the whole line that
    # cmd takes off. With `cmd.exe /c` named here it took off those of the file's own path, and nothing in a folder with a
    # space in its name (C:\Users\Ada Byron) could be started.
    if binary.suffix.lower() in ('.exe', '.com', '.cmd', '.bat') and (found or binary.is_file()):
        return binary, [str(binary), *argv[1:]]
    if binary.is_file():
        try:
            with binary.open('rb') as handle:
                head = handle.read(256)
        except OSError:
            head = b''
        if head.startswith(b'#!'):
            line = head.splitlines()[0][2:].decode('utf-8', 'replace').strip()
            if 'python' in line:
                return binary, [sys.executable, str(binary), *argv[1:]]
            if 'sh' in line:
                return binary, bash_cmd(str(binary), *argv[1:])
    return binary, [str(binary), *argv[1:]] if found else list(argv)


def install_signal(sig: int | None, handler) -> None:
    """Install a signal handler when the signal exists on this platform."""
    if sig is not None:
        signal.signal(sig, handler)


def on_stop(handler) -> None:
    """Have `handler` called for each way in which this process is asked to stop: a TERM, Ctrl-C, on Windows Ctrl-Break and a
    window that closes, elsewhere a terminal that closes. The last one stays ignored where whoever began this had it so, as
    nohup does."""
    hangs_up = getattr(signal, 'SIGHUP', None)
    if hangs_up is not None and signal.getsignal(hangs_up) == signal.SIG_IGN:
        hangs_up = None
    for sig in (signal.SIGTERM, signal.SIGINT, hangs_up, SIGBREAK):
        install_signal(sig, handler)


@contextlib.contextmanager
def mask_sigterm():
    """Block SIGTERM around non-interruptible writes on POSIX; no-op on Windows."""
    if hasattr(signal, 'pthread_sigmask') and hasattr(signal, 'SIG_BLOCK'):
        signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGTERM})
        try:
            yield
        finally:
            signal.pthread_sigmask(signal.SIG_UNBLOCK, {signal.SIGTERM})
    else:
        yield


def popen_group_kwargs(*, detached: bool = False, env: dict[str, str] | None = None) -> dict[str, object]:
    """Keyword arguments placing a subprocess into its own group/session. A detached one goes on when this process has ended, and
    its environment, ``env`` or this one's, says so too (``going_on_alone``)."""
    given: dict[str, object] = {'env': going_on_alone(env)} if detached else {} if env is None else {'env': env}
    if IS_WINDOWS:
        flags = getattr(subprocess, 'CREATE_NEW_PROCESS_GROUP', 0) | _CREATE_NO_WINDOW
        if detached:
            flags |= getattr(subprocess, 'DETACHED_PROCESS', 0)
        return {'creationflags': flags, **given}
    return {'start_new_session': True, **given}


def came_of(other: int) -> bool:
    """Whether ``other`` started this process, or the one that started it, and so on up, as far as this system says it."""
    pid, seen, parents = os.getppid(), set(), {}
    while pid > 0 and pid != other and pid not in seen:
        seen.add(pid)
        stat = _stat(pid)
        if not stat and not parents:        # no /proc, as on a Mac
            with contextlib.suppress(OSError, ValueError, subprocess.SubprocessError):
                said = subprocess.run(['/bin/ps', '-axo', 'pid=,ppid='], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=5).stdout
                parents = dict(tuple(map(int, line.split())) for line in said.splitlines())
        pid = int(stat[1]) if stat else parents.get(pid, 0)
    return 0 < pid == other


def owners() -> list[int]:
    """The commands of forge's that take in what this process does, the nearest one last (``ending_with_this``). Their names can also
    have come here with an environment that something else kept, long after they had ended: so they count only while the nearest one
    is an ancestor of this process."""
    told = [int(number) for number in os.environ.get(ENDS_WITH, '').split() if number.isdigit()]
    above = [number for number in told if number != os.getpid()]       # itself, where a script starts again to get its lock
    return above if above and came_of(above[-1]) else []


ENDS_WITH = 'FORGE_ENDS_WITH'


def ending_with_this(env: dict[str, str] | None = None) -> dict[str, str]:
    """The environment, ``env`` or this process's own, for what this process starts and waits for: a model that is called in it ends
    when this process, or one of its ``owners``, is gone (``forge-guard.py track``). A kill tells nobody but the one it hits. Codex, for
    one, kills a command 50 ms after it has asked it to end, and the model went on at the cost of whoever had stopped it, with nobody left
    to take its work in. On Windows the job of whoever is killed ends all of it (``exec_or_exit``, ``held``)."""
    env = dict(os.environ if env is None else env)
    return env if IS_WINDOWS else {**env, ENDS_WITH: ' '.join(map(str, [*owners(), os.getpid()]))}


def going_on_alone(env: dict[str, str] | None = None) -> dict[str, str]:
    """The same for what goes on when this process has ended: a run in the background, an answer in a chat, a summary."""
    env = dict(os.environ if env is None else env)
    env.pop(ENDS_WITH, None)
    return env


def held(argv: list[str], *, leaves_nothing: bool = False) -> list[str]:
    """``argv``, so that all it starts ends when its process is ended. Elsewhere that is a process group (popen_group_kwargs).
    On Windows what a shell script starts can often not be told from the processes (win_descendants), so there
    ``forge-guard.py session`` holds it in a Job Object, which goes with it. With ``leaves_nothing``, what is left of it once
    it is over ends too, as a caller does elsewhere by ending the group."""
    if not IS_WINDOWS:
        return argv
    return [sys.executable, str(Path(__file__).with_name('forge-guard.py')), 'session',
            *(['--orphans', os.devnull] if leaves_nothing else []), '--', *argv]


def wait_as_it(process: subprocess.Popen) -> int:
    """The exit code of ``process``, which this one stands for. A Ctrl-C in their console reached both, and is its to answer."""
    code, interrupted = None, False
    while code is None:
        try:
            code = as_a_shell_says(process.wait())
        except KeyboardInterrupt:
            interrupted = True
    if interrupted or code == 128 + signal.SIGINT:
        drop_what_was_typed()
    return code


def drop_what_was_typed() -> None:
    """For the end of a program that Ctrl-C has stopped: what was typed before that is read by nobody, as in every other terminal.

    In Windows' console the key can stay there itself, when shells were at work in it. In Git Bash's own window it did, and the
    prompt never came back: as a native program ends, Git Bash hands the window what it had not read, holds a lock until the window
    has taken it, and for Ctrl-C the window wants that lock."""
    if not IS_WINDOWS:
        return
    import msvcrt
    with contextlib.suppress(OSError):      # without a console there is nothing to drop
        console = os.open('CONIN$', os.O_RDWR)
        try:
            _kernel32.FlushConsoleInputBuffer(msvcrt.get_osfhandle(console))
        finally:
            os.close(console)


def as_a_shell_says(code: int) -> int:
    """What a program of Git Bash's that a signal ended tells one of Windows' own is the signal times 256. A shell looks at the last
    byte only, and would take that for a success."""
    return 128 + code // 256 if IS_WINDOWS and code % 256 == 0 and 0 < code < 65 * 256 else code


def _has_a_reader(number: int) -> bool:
    """Whether what is written to ``number`` goes to another program, which can end first. A file and a terminal have none."""
    try:
        mode = os.fstat(number).st_mode
    except OSError:
        return False
    return (stat.S_ISFIFO(mode) or stat.S_ISSOCK(mode)) and not forge_posix.in_git_bash_window(number)


def _one_reader() -> bool:
    """Whether standard output and standard error lead to the same place, as with ``2>&1``."""
    if not IS_WINDOWS:
        return os.path.sameopenfile(1, 2)
    import msvcrt
    try:        # a pipe has no number of its own there
        same = ctypes.WinDLL('kernelbase').CompareObjectHandles
        return bool(same(ctypes.c_void_p(msvcrt.get_osfhandle(1)), ctypes.c_void_p(msvcrt.get_osfhandle(2))))
    except (AttributeError, OSError):
        return False


class _Passing(threading.Thread):
    """What comes from ``source`` goes to ``target`` until the last one that writes is gone. Once nobody reads there, the rest is
    let go."""

    def __init__(self, source: int, target: int) -> None:
        super().__init__(daemon=True)
        self._source, self._target = source, target
        self.waits = False      # for its reader, with words that have come
        self.start()

    def run(self) -> None:
        reads = True
        while words := os.read(self._source, 65536):
            self.waits = reads
            while words and reads:
                try:
                    words = words[os.write(self._target, words):]
                except BlockingIOError:     # whoever made the pipe can have said that nobody waits for it
                    select.select([], [self._target], [])
                except OSError:
                    reads = False
            self.waits = False


def outlive_the_reader() -> int | None:
    """From here on what this process prints, and what takes its place and all it starts print, goes through a process of its own.
    That one passes it on for as long as somebody reads it, and lets the rest go. Without it the first line that nobody read ended
    a run: an agent that starts one with ``| head -20`` had the models stopped at work and was not told.

    The number of that process, for whoever must not end before the last line is out (``forge_said`` in forge-lib-env.sh). None
    where nothing needs it, and on Windows, where exec_or_exit stays and does it itself."""
    if IS_WINDOWS:
        return None
    numbers = [number for number in (1, 2) if _has_a_reader(number)]
    places = [numbers] if len(numbers) == 2 and _one_reader() else [[number] for number in numbers]
    if not places:
        return None
    sys.stdout.flush()
    sys.stderr.flush()
    lines: list[tuple[int, int, int]] = []       # what is written now, where it is read again, and where it went before
    try:
        for place in places:
            taken, given = os.pipe()
            lines.append((given, taken, os.dup(place[0])))
        relay = os.fork()
    except OSError:                             # as many files or processes as there may be: then without
        for line in lines:
            for number in line:
                os.close(number)
        return None
    if not relay:
        try:
            for name in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):    # it ends with the last word of who is asked to stop
                signal.signal(name, signal.SIG_IGN)
            needed = {number for _, taken, target in lines for number in (taken, target)}
            try:
                there = [int(name) for name in os.listdir('/dev/fd') if name.isdigit()]
            except OSError:                     # a chroot without /proc
                there = list(range(256))
            for number in there:
                if number not in needed:        # a lock must not stay with it, and its own copy of `given` would keep it for ever
                    with contextlib.suppress(OSError):
                        os.close(number)
            for helper in [_Passing(taken, target) for _, taken, target in lines]:
                helper.join()
        finally:
            os._exit(0)
    for place, (given, taken, target) in zip(places, lines):
        for number in place:
            os.dup2(given, number)
        for number in (given, taken, target):
            os.close(number)
    return relay


def exec_or_exit(argv: list[str], env: dict[str, str] | None = None, *, inherit_fds: bool = False) -> None:
    """Replace the current process on POSIX. On Windows it stays, so that inherited locks remain held, and is what the command
    is elsewhere: ending it ends all that the command started. The command goes on when nobody reads any more what it prints
    (``outlive_the_reader``): FORGE_HEARD_BY names the process that passes it on, 0 where there is none to wait for."""
    env = dict(ending_with_this(env), FORGE_HEARD_BY=str(outlive_the_reader() or 0))
    if not IS_WINDOWS:
        os.execvpe(argv[0], argv, env)
        raise AssertionError('unreachable')
    pipes: dict[str, int] = {}
    if _has_a_reader(1):
        pipes['stdout'] = subprocess.PIPE
    if _has_a_reader(2):
        pipes['stderr'] = subprocess.STDOUT if pipes and _one_reader() else subprocess.PIPE
    job = ProcessJob()
    job.attach(os.getpid())
    try:
        process = subprocess.Popen(argv, env=env, close_fds=not inherit_fds, **pipes)
        helpers = [_Passing(pipe.fileno(), target) for pipe, target in ((process.stdout, 1), (process.stderr, 2)) if pipe is not None]
        code = wait_as_it(process)
        for helper in helpers:
            quiet = 0
            while helper.is_alive() and quiet < 2:  # a program that the command left at work can keep the pipe
                helper.join(0.5)
                quiet = 0 if helper.waits else quiet + 1    # but `| more` gets it all, however slowly a person reads
    finally:
        job.disarm()
    os._exit(ctypes.c_int(code).value)      # as after an exec: Python's own end would wait for a helper that still reads


if IS_WINDOWS:
    import ctypes.wintypes as _wintypes

    _kernel32 = ctypes.WinDLL('kernel32', use_last_error=True)

    class _FILETIME(ctypes.Structure):
        _fields_ = [('dwLowDateTime', _wintypes.DWORD), ('dwHighDateTime', _wintypes.DWORD)]

    class _PROCESSENTRY32W(ctypes.Structure):
        _fields_ = [
            ('dwSize', _wintypes.DWORD),
            ('cntUsage', _wintypes.DWORD),
            ('th32ProcessID', _wintypes.DWORD),
            ('th32DefaultHeapID', ctypes.c_size_t),
            ('th32ModuleID', _wintypes.DWORD),
            ('cntThreads', _wintypes.DWORD),
            ('th32ParentProcessID', _wintypes.DWORD),
            ('pcPriClassBase', _wintypes.LONG),
            ('dwFlags', _wintypes.DWORD),
            ('szExeFile', _wintypes.WCHAR * 260),
        ]

    class _IO_COUNTERS(ctypes.Structure):
        _fields_ = [
            ('ReadOperationCount', ctypes.c_uint64),
            ('WriteOperationCount', ctypes.c_uint64),
            ('OtherOperationCount', ctypes.c_uint64),
            ('ReadTransferCount', ctypes.c_uint64),
            ('WriteTransferCount', ctypes.c_uint64),
            ('OtherTransferCount', ctypes.c_uint64),
        ]

    class _JOBOBJECT_BASIC_LIMIT_INFORMATION(ctypes.Structure):
        _fields_ = [
            ('PerProcessUserTimeLimit', ctypes.c_int64),
            ('PerJobUserTimeLimit', ctypes.c_int64),
            ('LimitFlags', _wintypes.DWORD),
            ('MinimumWorkingSetSize', ctypes.c_size_t),
            ('MaximumWorkingSetSize', ctypes.c_size_t),
            ('ActiveProcessLimit', _wintypes.DWORD),
            ('Affinity', ctypes.c_size_t),
            ('PriorityClass', _wintypes.DWORD),
            ('SchedulingClass', _wintypes.DWORD),
        ]

    class _JOBOBJECT_EXTENDED_LIMIT_INFORMATION(ctypes.Structure):
        _fields_ = [
            ('BasicLimitInformation', _JOBOBJECT_BASIC_LIMIT_INFORMATION),
            ('IoInfo', _IO_COUNTERS),
            ('ProcessMemoryLimit', ctypes.c_size_t),
            ('JobMemoryLimit', ctypes.c_size_t),
            ('PeakProcessMemoryUsed', ctypes.c_size_t),
            ('PeakJobMemoryUsed', ctypes.c_size_t),
        ]

    class _JOBOBJECT_BASIC_PROCESS_ID_LIST(ctypes.Structure):
        _fields_ = [
            ('NumberOfAssignedProcesses', _wintypes.DWORD),
            ('NumberOfProcessIdsInList', _wintypes.DWORD),
            ('ProcessIdList', ctypes.c_size_t * 4096),
        ]

    _kernel32.CreateJobObjectW.argtypes = [ctypes.c_void_p, _wintypes.LPCWSTR]
    _kernel32.CreateJobObjectW.restype = _wintypes.HANDLE
    _kernel32.SetInformationJobObject.argtypes = [_wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, _wintypes.DWORD]
    _kernel32.SetInformationJobObject.restype = _wintypes.BOOL
    _kernel32.QueryInformationJobObject.argtypes = [_wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, _wintypes.DWORD, ctypes.c_void_p]
    _kernel32.QueryInformationJobObject.restype = _wintypes.BOOL
    _kernel32.AssignProcessToJobObject.argtypes = [_wintypes.HANDLE, _wintypes.HANDLE]
    _kernel32.AssignProcessToJobObject.restype = _wintypes.BOOL
    _kernel32.IsProcessInJob.argtypes = [_wintypes.HANDLE, _wintypes.HANDLE, ctypes.POINTER(_wintypes.BOOL)]
    _kernel32.IsProcessInJob.restype = _wintypes.BOOL
    _kernel32.TerminateJobObject.argtypes = [_wintypes.HANDLE, _wintypes.UINT]
    _kernel32.TerminateJobObject.restype = _wintypes.BOOL
    _kernel32.OpenProcess.argtypes = [_wintypes.DWORD, _wintypes.BOOL, _wintypes.DWORD]
    _kernel32.OpenProcess.restype = _wintypes.HANDLE
    _kernel32.CloseHandle.argtypes = [_wintypes.HANDLE]
    _kernel32.CloseHandle.restype = _wintypes.BOOL
    _kernel32.GetExitCodeProcess.argtypes = [_wintypes.HANDLE, ctypes.POINTER(_wintypes.DWORD)]
    _kernel32.GetExitCodeProcess.restype = _wintypes.BOOL
    _kernel32.GetProcessTimes.argtypes = [
        _wintypes.HANDLE,
        ctypes.POINTER(_FILETIME),
        ctypes.POINTER(_FILETIME),
        ctypes.POINTER(_FILETIME),
        ctypes.POINTER(_FILETIME),
    ]
    _kernel32.GetProcessTimes.restype = _wintypes.BOOL
    _kernel32.TerminateProcess.argtypes = [_wintypes.HANDLE, _wintypes.UINT]
    _kernel32.WaitForSingleObject.argtypes = [_wintypes.HANDLE, _wintypes.DWORD]
    _kernel32.WaitForSingleObject.restype = _wintypes.DWORD
    _kernel32.TerminateProcess.restype = _wintypes.BOOL
    _kernel32.FlushConsoleInputBuffer.argtypes = [_wintypes.HANDLE]
    _kernel32.FlushConsoleInputBuffer.restype = _wintypes.BOOL
    _kernel32.CreateToolhelp32Snapshot.argtypes = [_wintypes.DWORD, _wintypes.DWORD]
    _kernel32.CreateToolhelp32Snapshot.restype = _wintypes.HANDLE
    _kernel32.Process32FirstW.argtypes = [_wintypes.HANDLE, ctypes.POINTER(_PROCESSENTRY32W)]
    _kernel32.Process32FirstW.restype = _wintypes.BOOL
    _kernel32.Process32NextW.argtypes = [_wintypes.HANDLE, ctypes.POINTER(_PROCESSENTRY32W)]
    _kernel32.Process32NextW.restype = _wintypes.BOOL


def _stat(pid: int | str) -> list[bytes]:
    """What Linux says of a process behind its name: its state, its parent, its group... Nothing where it cannot be read."""
    try:
        with open(f'/proc/{pid}/stat', 'rb') as stat:
            return stat.read().rpartition(b')')[2].split()   # the program's name, in brackets, can hold anything
    except OSError:
        return []


def _ended(stat: list[bytes]) -> bool:
    """Whether these are the words (_stat) of a process that has ended and is only still listed, until its parent collects it. Where
    nobody does, as in a container whose first program is `sleep infinity`, that is for ever, and a signal can be sent to it all the while.
    The first thread of a process can end and others go on: then it runs."""
    return stat[:1] in ([b'Z'], [b'X']) and stat[17:18] in ([b'0'], [b'1'])


def pid_alive(pid: int, *, min_pid: int = 1) -> bool:
    """Return True iff ``pid`` names a running OS process (with ``pid >= min_pid``)."""
    if not isinstance(pid, int) or isinstance(pid, bool) or pid < min_pid:
        return False
    if not IS_WINDOWS:
        try:
            os.kill(pid, 0)
            if sys.platform == 'darwin':    # a signal reaches one that has ended and waits for its parent, and there is no /proc
                os.getpgid(pid)             # says of that one that it is not there
        except (ProcessLookupError, OverflowError):
            return False
        except PermissionError:
            pass
        except OSError:
            return False
        return not _ended(_stat(pid))

    if pid > 0xFFFFFFFF:
        return False
    handle = _kernel32.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not handle:
        return ctypes.get_last_error() == _ERROR_ACCESS_DENIED
    try:
        code = _wintypes.DWORD()
        if not _kernel32.GetExitCodeProcess(handle, ctypes.byref(code)):
            return True
        return code.value == _STILL_ACTIVE
    finally:
        _kernel32.CloseHandle(handle)


def _win_times(pid: int) -> tuple[str, bool]:
    """(creation timestamp, whether it still runs) of the Windows process with this PID; ('', False) when there is none.
    One that has ended keeps its number while anybody holds a handle on it, as the Popen that started it does."""
    if not IS_WINDOWS or not isinstance(pid, int) or isinstance(pid, bool) or pid <= 0 or pid > 0xFFFFFFFF:
        return '', False
    handle = _kernel32.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not handle:
        return '', False
    try:
        code = _wintypes.DWORD()
        ended = _kernel32.GetExitCodeProcess(handle, ctypes.byref(code)) and code.value != _STILL_ACTIVE
        c, e, k, u = _FILETIME(), _FILETIME(), _FILETIME(), _FILETIME()
        if not _kernel32.GetProcessTimes(handle, ctypes.byref(c), ctypes.byref(e), ctypes.byref(k), ctypes.byref(u)):
            return '', False
        return str((c.dwHighDateTime << 32) | c.dwLowDateTime), not ended
    finally:
        _kernel32.CloseHandle(handle)


def process_start_time(pid: int) -> str | None:
    """Stable opaque creation timestamp for an active Windows PID (None if exited/unavailable)."""
    started, runs = _win_times(pid)
    return started if runs else None


def _boot() -> str:
    """What Linux calls the time since the computer was started: another text after each start."""
    with open('/proc/sys/kernel/random/boot_id') as boot:
        return boot.read().strip()


def process_identity(pid: int) -> str | None:
    """What tells a process from a later one with the same number: text that stays the same while it runs, '' for one
    that ended and still waits for its parent, None when this system does not say. A file that names a forge process
    keeps it beside the pid: after the computer restarts, another program can have that number."""
    if IS_WINDOWS:
        return process_start_time(pid)
    if not isinstance(pid, int) or isinstance(pid, bool) or pid <= 0:
        return None
    try:
        boot, stat = _boot(), _stat(pid)
        return '' if _ended(stat) else f'{boot}:{int(stat[19])}'
    except (OSError, ValueError, IndexError):
        pass
    try:
        said = subprocess.run(['/bin/ps', '-p', str(pid), '-o', 'stat=', '-o', 'lstart='], stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, timeout=5, env=dict(os.environ, LC_ALL='C')).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    state, _, started = ' '.join(said.decode(errors='replace').split()).partition(' ')
    return '' if state.startswith('Z') else started or None


def still_running(pid: int, identity: str | None = None) -> bool:
    """pid_alive for a process a file named some time ago: also the same one, when the file kept its
    process_identity."""
    if not pid_alive(pid):
        return False
    if not isinstance(identity, str) or not identity:
        return True
    now = process_identity(pid)
    return now is None or now == identity


def process_space() -> str | None:
    """The list of processes that this program sees, where a computer has several: on Linux a container has one of its own, and so
    has the sandbox in which Codex and Claude Code run the commands of an agent. What runs outside has no number in it. None where
    there is one list for all."""
    try:
        return os.readlink('/proc/self/ns/pid')
    except OSError:
        return None


def named(pid: int) -> dict[str, object]:
    """What a file of forge's keeps of a process, for record_runs."""
    space = process_space()
    return dict(pid=pid, id=process_identity(pid), **({'space': space} if space else {}))


def within_reach(record: dict[str, object]) -> bool:
    """Whether the number in this record (`named`) is of the list of processes that this program sees, and can be ended by it."""
    space, here = record.get('space'), process_space()
    return here is None or not isinstance(space, str) or space == here


def record_runs(record: object, lock: str | os.PathLike[str] | None = None, *, group: bool = False) -> bool:
    """Whether the process that a file names (`named`) still runs; with ``group``, anything of the group that it leads.

    Its number says nothing in another list of processes (process_space): a run at work read as one that was killed when an agent looked
    at it from its sandbox. ``lock`` is the file that the process holds locked for as long as it runs, and tells it there. Without
    one it counts as running, as nobody can say otherwise. In the same list the lock is not asked: what a command that was killed had
    started can hold it on, and whoever asks has it for an instant, in which a run that starts is refused (forge_flock.take)."""
    if not isinstance(record, dict):
        return False
    pid, identity = record.get('pid'), record.get('id')
    if within_reach(record):
        return (group_running if group else still_running)(pid, identity)
    try:
        if not isinstance(identity, str) or identity.partition(':')[0] != _boot():
            return False    # the computer was started again since
    except OSError:
        return False
    return lock is None or _locked(lock)


def _locked(path: str | os.PathLike[str]) -> bool:
    """Whether somebody holds this file locked."""
    import forge_flock
    try:
        with open(path, 'rb') as file:
            forge_flock.flock(file, forge_flock.LOCK_SH | forge_flock.LOCK_NB)
    except BlockingIOError:
        return True
    except OSError:         # not there, or not to be read
        pass
    return False


def win_ps_table() -> dict[int, tuple[int, str, str]]:
    """Windows snapshot matching forge-guard.ps_table(): {pid: (ppid, start_time, exe)}."""
    if not IS_WINDOWS:
        return {}
    snap = _kernel32.CreateToolhelp32Snapshot(_TH32CS_SNAPPROCESS, 0)
    if not snap or snap == _wintypes.HANDLE(-1).value:
        return {}
    table: dict[int, tuple[int, str, str]] = {}
    try:
        entry = _PROCESSENTRY32W()
        entry.dwSize = ctypes.sizeof(entry)
        ok = _kernel32.Process32FirstW(snap, ctypes.byref(entry))
        while ok:
            pid = int(entry.th32ProcessID)
            ppid = int(entry.th32ParentProcessID)
            if pid > 0:
                start = process_start_time(pid) or ''
                table[pid] = (ppid, start, entry.szExeFile)
            ok = _kernel32.Process32NextW(snap, ctypes.byref(entry))
    finally:
        _kernel32.CloseHandle(snap)
    return table


def started_not_before(child_start: str, parent_start: str) -> bool:
    """Of two Windows start times; False when either is not known."""
    return child_start.isdigit() and parent_start.isdigit() and int(child_start) >= int(parent_start)


def win_descendants(table: dict[int, tuple[int, str, str]], roots: set[int]) -> set[int]:
    """Return the PIDs in ``table`` that descend from ``roots``, as far as anybody can tell.

    A Windows process keeps the number of the one that started it after that has ended, and the number is given out again,
    often within seconds. So only a process that still has its number has children, and none that is older than itself:
    those that name another one may be anybody's, the user's own programs too."""
    by_parent: dict[int, list[int]] = {}
    for pid, (ppid, _start, _exe) in table.items():
        if pid != ppid:
            by_parent.setdefault(ppid, []).append(pid)
    found: set[int] = set()
    queue = list(roots)
    while queue:
        parent = queue.pop(0)
        # One that has just ended can stand in the table for a moment longer, without a start.
        parent_start = (table[parent][1] if parent in table else '') or _win_times(parent)[0]
        for child in by_parent.get(parent, ()):
            if child in found or child in roots:
                continue
            child_start = table[child][1]
            if not started_not_before(child_start, parent_start):
                continue
            found.add(child)
            queue.append(child)
    return found


def top_down(table, root: int, pids) -> list[int]:
    """``pids`` of the tree under ``root``, each before the ones it started. A process that sees what it started end before
    it is told itself takes that for a failure, and may write it down as one."""
    def depth(pid):
        steps = 0
        while pid != root and pid in table and steps < len(table):
            pid, steps = table[pid][0], steps + 1
        return steps
    return sorted(pids, key=depth)


def win_end_tree(root: int) -> int:
    """Ends ``root`` and all that came of it on Windows; how many that were.

    It looks again until nobody new is there: one that is ended in the middle of a start leaves what it has started. Git Bash makes a
    process in two steps, and the new one, when its maker is ended between them, stays there asleep for ever, in the folder that it
    was made in, which cannot be deleted then. Those that have ended are held on to meanwhile. Windows gives no number out again that
    somebody holds, and tells when its process began."""
    ended: dict[int, int] = {}
    strangers = {os.getpid()}
    try:
        for _ in range(20):
            table = win_ps_table()
            found = (({root} if root in table else set()) | win_descendants(table, {root, *ended})) - ended.keys() - strangers
            if not found:
                break
            for pid in top_down(table, root, found):
                handle = _kernel32.OpenProcess(_PROCESS_TERMINATE | _PROCESS_QUERY_LIMITED_INFORMATION | _SYNCHRONIZE, False, pid)
                if handle and _win_times(pid)[0] == table[pid][1]:      # still the one in the list
                    _kernel32.TerminateProcess(handle, signal.SIGTERM)      # its exit code, as os.kill gives it
                    ended[pid] = handle
                    continue
                strangers.add(pid)
                if handle:
                    _kernel32.CloseHandle(handle)
            for handle in ended.values():
                _kernel32.WaitForSingleObject(handle, 1000)
    finally:
        for handle in ended.values():
            _kernel32.CloseHandle(handle)
    return len(ended)


def _win_terminate_pid(pid: int) -> bool:
    if pid <= 0 or pid > 0xFFFFFFFF:
        return False
    handle = _kernel32.OpenProcess(_PROCESS_TERMINATE, False, pid)
    if not handle:
        return False
    try:
        return bool(_kernel32.TerminateProcess(handle, 1))
    finally:
        _kernel32.CloseHandle(handle)


def signal_pid(pid: int, force: bool = False) -> bool:
    """Terminate a single process (`SIGTERM`/`SIGKILL` on POSIX; `TerminateProcess` on Windows)."""
    if not isinstance(pid, int) or isinstance(pid, bool) or pid <= 0:
        return False
    if not IS_WINDOWS:
        sig = SIGKILL if force else signal.SIGTERM
        try:
            os.kill(pid, sig)
            return True
        except PermissionError:
            return True
        except OSError:
            return False

    if not force:
        try:
            os.kill(pid, signal.SIGTERM)
            return True
        except OSError:
            return False
    if _win_terminate_pid(pid):
        return True
    try:
        os.kill(pid, signal.SIGTERM)
        return True
    except OSError:
        return False


def kill_tree(pid: int, force: bool = False) -> None:
    """Signal/terminate a process and its descendant tree (start-time guarded on Windows)."""
    if not isinstance(pid, int) or isinstance(pid, bool) or pid <= 0:
        return
    if not IS_WINDOWS:
        sig = SIGKILL if force else signal.SIGTERM
        try:
            os.killpg(pid, sig)
        except (ProcessLookupError, PermissionError):
            pass
        except OSError:
            try:
                os.kill(pid, sig)
            except OSError:
                pass
        return

    win_end_tree(pid)


def group_alive(pgid: int) -> bool:
    """Return True if process group (POSIX) or root PID (Windows) has live processes."""
    if not isinstance(pgid, int) or isinstance(pgid, bool) or pgid <= 0:
        return False
    if not IS_WINDOWS:
        try:
            os.killpg(pgid, 0)
        except ProcessLookupError:
            return False
        except PermissionError:
            pass
        except OSError:
            return False
        return not _group_ended(pgid)
    return pid_alive(pgid)


def _group_ended(pgid: int) -> bool:
    """Whether every process of this group has ended and is only still listed (_ended)."""
    leader = _stat(pgid)
    if leader and not _ended(leader):
        return False
    try:
        listed = [stat for stat in map(_stat, filter(str.isdigit, os.listdir('/proc'))) if stat[2:3] == [b'%d' % pgid]]
    except OSError:
        return False    # not Linux
    return bool(listed) and all(map(_ended, listed))


def group_running(pid: int, identity: str | None = None) -> bool:
    """still_running for one that leads a process group (popen_group_kwargs): true while anything of the group is there.
    What is left of a group keeps its number from going to another, so only a process with that very number can be one."""
    if not (group_alive(pid) or pid_alive(pid)):
        return False
    now = process_identity(pid) if isinstance(identity, str) and identity else None
    return not now or now == identity


def end_group(pid: int, identity: str | None = None, wait: float = 5) -> None:
    """Ends the process that a file named some time ago, with its group, and kills what is left after ``wait`` seconds."""
    if not group_running(pid, identity):
        return
    kill_tree(pid)
    deadline = time.monotonic() + wait
    while group_running(pid, identity):
        if time.monotonic() >= deadline:
            kill_tree(pid, force=True)
            return
        time.sleep(0.1)


def unlink_junctions(folder: str | os.PathLike[str]) -> None:
    """Takes the links to other folders out of a worktree that git is about to remove. A junction (`mklink /J`, as a set-up or an
    agent gives a worktree the project's node_modules) is a folder like any other to git for Windows: before 2.54 it deleted what the
    link leads to, and a later one leaves the link where it is, and so the worktree's folder too."""
    if not IS_WINDOWS:
        return
    top = os.path.abspath(folder)
    folders = [top if top.startswith('\\\\') else '\\\\?\\' + top]       # so written, a path may have more than 260 letters
    while folders:
        try:
            with os.scandir(folders.pop()) as listing:
                entries = list(listing)
        except FileNotFoundError:
            continue        # it is gone already
        for entry in entries:
            if entry.stat(follow_symlinks=False).st_reparse_tag == stat.IO_REPARSE_TAG_MOUNT_POINT:
                os.rmdir(entry.path)        # the link alone
            elif entry.is_dir(follow_symlinks=False):
                folders.append(entry.path)


def remove_tree(path: str | os.PathLike[str], wait: float = 5) -> None:
    """Removes a folder with all in it, or a file; of a link only the link. A process that was ended a moment ago may still
    write into the folder, and Windows deletes no file that is open: it is tried again for ``wait`` seconds."""
    def refused(remove, at, _told):     # nor one that is only to be read, as git makes the objects of a repository
        if not IS_WINDOWS or os.access(at, os.W_OK):
            raise
        os.chmod(at, stat.S_IWRITE)
        remove(at)

    folder = os.path.isdir(path) and not forge_posix.is_link(path)
    deadline = time.monotonic() + wait
    while True:
        try:
            return shutil.rmtree(path, onerror=refused) if folder else os.unlink(path)
        except OSError as error:
            missing = isinstance(error, FileNotFoundError)
            if missing and not os.path.lexists(path):
                return      # somebody else was quicker
            passes = missing or error.errno == errno.ENOTEMPTY or IS_WINDOWS and isinstance(error, PermissionError)
            if not passes or time.monotonic() >= deadline:
                raise
        time.sleep(0.1)


class ProcessJob:
    """Win32 Job Object binding child/grandchild processes to this guardian handle.

    Configures ``JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`` so an abrupt kill of the
    guardian cleans up the entire descendant tree atomically; ``disarm()`` clears
    the flag after a clean wait. A guardian that attaches itself before it starts
    anything holds all of it from the first moment, and must disarm before it ends.
    ``others()`` is then what the command left running: no list of processes tells
    that, for it goes by numbers (see win_descendants).
    """

    def __init__(self) -> None:
        self._handle: int | None = None

    def attach(self, pid: int, *, kill_on_close: bool = True) -> bool:
        if not IS_WINDOWS or not isinstance(pid, int) or pid <= 0 or pid > 0xFFFFFFFF:
            return False
        job = _kernel32.CreateJobObjectW(None, None)
        if not job:
            return False
        if kill_on_close and not self._set_limit_flags(job, _JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE):
            _kernel32.CloseHandle(job)
            return False
        proc = _kernel32.OpenProcess(_PROCESS_SET_QUOTA | _PROCESS_TERMINATE, False, pid)
        if not proc:
            _kernel32.CloseHandle(job)
            return False
        try:
            if not _kernel32.AssignProcessToJobObject(job, proc):
                _kernel32.CloseHandle(job)
                return False
        finally:
            _kernel32.CloseHandle(proc)
        self._handle = job
        return True

    def _set_limit_flags(self, handle: int, flags: int) -> bool:
        info = _JOBOBJECT_EXTENDED_LIMIT_INFORMATION()
        info.BasicLimitInformation.LimitFlags = flags
        return bool(_kernel32.SetInformationJobObject(
            handle,
            _JOB_OBJECT_EXTENDED_LIMIT_INFO,
            ctypes.byref(info),
            ctypes.sizeof(info),
        ))

    def disarm(self) -> None:
        if self._handle:
            self._set_limit_flags(self._handle, 0)

    def others(self) -> set[int]:
        """The PIDs in the job now but this process: all that came of what was attached, whatever has ended in between."""
        if not self._handle:
            return set()
        listed = _JOBOBJECT_BASIC_PROCESS_ID_LIST()
        _kernel32.QueryInformationJobObject(self._handle, _JOB_OBJECT_BASIC_PROCESS_ID_LIST, ctypes.byref(listed),
                                            ctypes.sizeof(listed), None)      # False when there are more: the first ones then
        return set(listed.ProcessIdList[:listed.NumberOfProcessIdsInList]) - {os.getpid()}

    def end_others(self, wait: float = 2) -> None:
        """Terminates them, and what they start meanwhile."""
        deadline = time.monotonic() + wait
        while (left := self.others()) and time.monotonic() < deadline:
            for pid in left:
                handle = _kernel32.OpenProcess(_PROCESS_TERMINATE | _PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
                if not handle:
                    continue
                inside = _wintypes.BOOL()       # it may have ended by now, and its number be another's
                if _kernel32.IsProcessInJob(handle, self._handle, ctypes.byref(inside)) and inside:
                    _kernel32.TerminateProcess(handle, 1)
                _kernel32.CloseHandle(handle)
            time.sleep(0.02)

    def terminate(self, exit_code: int = 1) -> bool:
        if self._handle:
            return bool(_kernel32.TerminateJobObject(self._handle, exit_code))
        return False

    def close(self) -> None:
        if self._handle:
            _kernel32.CloseHandle(self._handle)
            self._handle = None
