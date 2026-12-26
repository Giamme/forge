"""Cross-platform POSIX open-flag and directory-handle helpers.

On POSIX, keeps exact kernel-enforced ``O_NOFOLLOW``, ``O_NONBLOCK``,
``O_CLOEXEC``, ``O_DIRECTORY``, and ``dir_fd`` semantics. On Windows, validates
symlinks and NTFS reparse points (junctions) via ``os.lstat`` before opening
(note: the lstat-then-open fallback is best-effort/TOCTOU on Windows).
"""
from __future__ import annotations

import errno
import io
import os
import pathlib
import re
import select
import stat
import sys
import tempfile
import time

IS_WINDOWS = os.name == 'nt'
_MSYS_PATH_RE = re.compile(r'^/([a-zA-Z])(?:/(.*))?$')

O_NOFOLLOW = getattr(os, 'O_NOFOLLOW', 0)
O_NONBLOCK = getattr(os, 'O_NONBLOCK', 0)
O_CLOEXEC = getattr(os, 'O_CLOEXEC', 0)
O_DIRECTORY = getattr(os, 'O_DIRECTORY', 0)

if not hasattr(os, 'fchmod'):
    # Windows has it only since Python 3.13. Its files have no such modes, so nothing is lost without it.
    os.fchmod = lambda fd, mode: None

_REPARSE_ATTR = getattr(stat, 'FILE_ATTRIBUTE_REPARSE_POINT', 0x400)
_JUNCTION = 0xA0000003      # the kind of reparse point that `mklink /J` makes: IO_REPARSE_TAG_MOUNT_POINT

SUPPORTS_DIR_FD = (
    os.open in os.supports_dir_fd
    and os.stat in os.supports_dir_fd
    and os.unlink in os.supports_dir_fd
    and os.mkdir in os.supports_dir_fd
    and os.rename in os.supports_dir_fd
)


def is_terminal(stream) -> bool:
    """Whether a person can answer on stream. On Windows it must be a console too: isatty() takes any
    character device for a terminal, NUL included (bpo-28654), and a question asked there reads end of input.
    Or it is the window of Git Bash, which hands over whole lines."""
    try:
        if stream is None or not IS_WINDOWS:
            return stream is not None and stream.isatty()
        import ctypes
        import msvcrt
        mode = ctypes.c_ulong()
        handle = ctypes.c_void_p(msvcrt.get_osfhandle(stream.fileno()))
        return bool(ctypes.windll.kernel32.GetConsoleMode(handle, ctypes.byref(mode))) or in_git_bash_window(stream.fileno())
    except (AttributeError, OSError, ValueError):
        return False


_typed = b''        # what came with the line that was read last, and is the next one's


def typed_line() -> str:
    """The next line of standard input, '' when none will come: what a person answers. In the window of Git Bash that is a pipe
    (in_git_bash_window) it reads only what has come: Windows hands no Ctrl-C to a program that waits in a pipe, and the question
    would go on until the next Enter."""
    global _typed
    if not in_git_bash_window(0):
        return sys.stdin.readline()
    import ctypes
    import msvcrt
    window, waiting = ctypes.c_void_p(msvcrt.get_osfhandle(0)), ctypes.c_ulong()
    while b'\n' not in _typed and ctypes.windll.kernel32.PeekNamedPipe(window, None, 0, None, ctypes.byref(waiting), None):
        if waiting.value:
            _typed += os.read(0, waiting.value)
        else:
            time.sleep(0.05)
    line, end, _typed = _typed.partition(b'\n')
    return (line + end).decode(sys.stdin.encoding, 'replace').replace('\r\n', '\n')


def in_git_bash_window(number: int) -> bool:
    """Whether this file number leads to the window of Git Bash (mintty), where that is a pipe. Since Git for Windows 2.47 (October 2024) a
    program of Windows' own has a console there. Before, and with MSYS=disable_pcon, nothing but the pipe's name tells it from others:
    ``\\msys-1888ae32e00d56aa-pty0-from-master-nat``."""
    if not IS_WINDOWS:
        return False
    import ctypes
    import msvcrt

    class Name(ctypes.Structure):       # FILE_NAME_INFO
        _fields_ = [('length', ctypes.c_ulong), ('text', ctypes.c_wchar * 260)]
    name = Name()
    try:
        if not stat.S_ISFIFO(os.fstat(number).st_mode):
            return False
        handle = ctypes.c_void_p(msvcrt.get_osfhandle(number))
    except OSError:
        return False
    known = ctypes.windll.kernel32.GetFileInformationByHandleEx(handle, 2, ctypes.byref(name), ctypes.sizeof(name))
    return bool(known) and re.match(r'\\(msys|cygwin)-.*-pty\d+-', name.text[:name.length // 2]) is not None


class _Words(io.RawIOBase):
    """Standard output or standard error of a program that goes on when nobody reads it any more (``let_words_go``)."""

    def __init__(self, number: int, whatever: bool) -> None:
        super().__init__()
        self._number, self._whatever = number, whatever
        self.unread = False

    def fileno(self) -> int:
        return self._number

    def isatty(self) -> bool:
        return os.isatty(self._number)

    def writable(self) -> bool:
        return True

    def write(self, words) -> int:
        rest = memoryview(words).cast('B')
        count = len(rest)
        while len(rest):
            try:
                rest = rest[os.write(self._number, rest):]
            except BlockingIOError:     # a program that shares it can have said that nobody waits for it
                select.select([], [self._number], [])
            except OSError as error:
                # Windows says EINVAL of a pipe that has no reader.
                if isinstance(error, (BrokenPipeError, ConnectionResetError)) or IS_WINDOWS and error.errno == errno.EINVAL:
                    self.unread = True
                    nowhere = os.open(os.devnull, os.O_WRONLY)
                    os.dup2(nowhere, self._number)      # for what is started from here too
                    os.close(nowhere)
                elif not self._whatever:
                    raise
                break
        return count


def let_words_go(whatever: bool = False) -> None:
    """From here on a line that nobody reads any more ends no work. ``forge skills update | head -3`` stopped in the middle, and a
    command that only had more to say answered with a page of Python. With ``whatever``, neither does one that cannot be written
    for another reason: a log on a full disk, a terminal that is gone. That is for a run alone, whose work is worth more than the
    line on it: elsewhere the words are what was asked for."""
    for name in ('stdout', 'stderr'):
        stream = getattr(sys, name)
        try:
            number = stream.fileno()
            if IS_WINDOWS and stream.isatty():
                continue        # a console is written to in another way, and has no reader that could go
            stream.flush()
        except (AttributeError, OSError, ValueError):
            continue            # closed, or no file at all
        raw = _Words(number, whatever)
        setattr(sys, name, io.TextIOWrapper(raw if stream.write_through else io.BufferedWriter(raw), stream.encoding, stream.errors,
                                            line_buffering=stream.line_buffering or in_git_bash_window(number),
                                            write_through=stream.write_through))


def unread() -> bool:
    """Whether the reader of this program's words has gone, for one that would go on for ever. Told after ``let_words_go`` only."""
    words = getattr(sys.stdout, 'buffer', None)
    return getattr(getattr(words, 'raw', words), 'unread', False)


def _is_link_or_reparse(st: os.stat_result) -> bool:
    return stat.S_ISLNK(st.st_mode) or bool(getattr(st, 'st_file_attributes', 0) & _REPARSE_ATTR)


def is_folder(info: os.stat_result) -> bool:
    """Whether what lstat told is a folder, and no link to one. Python takes a junction, the link that anybody may make on
    Windows, for a plain folder (S_ISDIR, os.walk, is_symlink): who goes into one meets what it leads to a second time."""
    return stat.S_ISDIR(info.st_mode) and getattr(info, 'st_reparse_tag', 0) != _JUNCTION


def is_link(path: os.PathLike | str) -> bool:
    """Whether ``path`` itself is a link: a symbolic one, or a junction."""
    try:
        info = os.lstat(path)
    except (OSError, ValueError):
        return False
    return stat.S_ISLNK(info.st_mode) or getattr(info, 'st_reparse_tag', 0) == _JUNCTION


def walk(top: os.PathLike | str, onerror=None):
    """os.walk, which goes into no junction either, as it goes into no symbolic link."""
    for directory, folders, files in os.walk(top, onerror=onerror):
        if IS_WINDOWS:
            folders[:] = [name for name in folders if not is_link(os.path.join(directory, name))]
        yield directory, folders, files


def _reject_symlink(path: os.PathLike | str) -> None:
    """Raise ELOOP if ``path`` is a symlink or reparse point (Windows fallback)."""
    try:
        st = os.lstat(path)
    except FileNotFoundError:
        return
    if _is_link_or_reparse(st):
        raise OSError(errno.ELOOP, 'Too many levels of symbolic links', os.fspath(path))


def _when_free(path: os.PathLike | str, opened, wait: float):
    """What ``opened`` gives. On Windows nobody can open a file in the moment in which another process replaces it or takes
    it away: there it is tried again for ``wait`` seconds, so that a file of a run is not taken for one that is missing,
    nor one that has just gone for one that may not be read."""
    deadline = time.monotonic() + wait
    while True:
        try:
            return opened()
        except PermissionError:
            if not IS_WINDOWS or time.monotonic() >= deadline or os.path.isdir(path):   # a folder is never opened there
                raise
        time.sleep(0.005)


def open_nofollow(path: os.PathLike | str, flags: int, mode: int = 0o777, *, wait: float = 0.3) -> int:
    """Open ``path`` without following symlinks or junctions. One that is only read is waited for, as in open_read."""
    flags |= O_NOFOLLOW

    def opened() -> int:
        if O_NOFOLLOW == 0:
            _reject_symlink(path)
        return os.open(path, flags, mode)

    changes = flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC)
    return opened() if changes else _when_free(path, opened, wait)


def open_dir(path: os.PathLike | str, *, nofollow: bool = True) -> int | str:
    """Open a real directory safely; returns an int dir_fd on POSIX or path str on Windows."""
    flags = os.O_RDONLY | O_DIRECTORY | (O_NOFOLLOW if nofollow else 0) | O_CLOEXEC
    if SUPPORTS_DIR_FD:
        return os.open(path, flags)
    st = os.lstat(path)
    if nofollow and _is_link_or_reparse(st):
        raise OSError(errno.ELOOP, 'Too many levels of symbolic links', os.fspath(path))
    if not stat.S_ISDIR(st.st_mode):
        raise OSError(errno.ENOTDIR, 'Not a directory', os.fspath(path))
    return os.fspath(path)


def close_dir(handle: int | str) -> None:
    if isinstance(handle, int):
        os.close(handle)


def enter_dir(handle: int | str, part: str, *, nofollow: bool = True) -> int | str:
    if isinstance(handle, int):
        flags = os.O_RDONLY | O_DIRECTORY | (O_NOFOLLOW if nofollow else 0) | O_CLOEXEC
        return os.open(part, flags, dir_fd=handle)
    return open_dir(os.path.join(handle, part), nofollow=nofollow)


def mkdir_at(handle: int | str, part: str) -> None:
    if isinstance(handle, int):
        os.mkdir(part, dir_fd=handle)
    else:
        os.mkdir(os.path.join(handle, part))


def stat_at(handle: int | str, leaf: str, *, follow_symlinks: bool = False) -> os.stat_result:
    if isinstance(handle, int):
        return os.stat(leaf, dir_fd=handle, follow_symlinks=follow_symlinks)
    return os.stat(os.path.join(handle, leaf), follow_symlinks=follow_symlinks)


def open_at(handle: int | str, leaf: str, flags: int, mode: int = 0o644) -> int:
    if isinstance(handle, int):
        return os.open(leaf, flags, mode, dir_fd=handle)
    return open_nofollow(os.path.join(handle, leaf), flags, mode)


def replace(src: os.PathLike | str, dst: os.PathLike | str, wait: float = 2) -> None:
    """os.replace. Windows replaces no file that somebody has open, if only to read it (the dashboard reads a run's files
    all the time): there it is tried again for ``wait`` seconds."""
    deadline = time.monotonic() + wait
    while True:
        try:
            return os.replace(src, dst)
        except PermissionError:
            if not IS_WINDOWS or time.monotonic() >= deadline:
                raise
        time.sleep(0.02)


def save_own(path: os.PathLike | str, text: str, shared: bool = False) -> None:
    """Replace a file that a person keeps for themselves, whole or not at all. It may be a link into a folder of dotfiles: a file
    put in the link's place would be cut off from that folder, so the one that it leads to is replaced. Not for a repository's
    files, whose links can lead anywhere. It is for its owner alone; `shared`, for one that is there and that others may read,
    keeps its mode. An OSError names the file that could not be saved."""
    target = pathlib.Path(os.path.realpath(path) if os.path.islink(path) else path)
    tmp = None
    try:
        fd, tmp = tempfile.mkstemp(prefix=f'.{target.name}.', suffix='.tmp', dir=target.parent)      # 0600
        with os.fdopen(fd, 'w', encoding='utf-8') as out:
            if shared:
                os.fchmod(fd, stat.S_IMODE(target.stat().st_mode))
            out.write(text)
            out.flush()
            os.fsync(out.fileno())
        replace(tmp, target)
    except BaseException as error:
        if tmp:
            try:
                os.unlink(tmp)
            except OSError:
                pass
        if isinstance(error, OSError):
            raise OSError(error.errno, error.strerror, os.fspath(target)) from None
        raise


def link_folder(target: os.PathLike | str, at: os.PathLike | str) -> None:
    """Make ``at`` a link to the folder ``target``, in the place of an older link; a relative ``target`` is seen from ``at``'s folder.
    Windows lets a person make a symbolic link only in Developer Mode or as an administrator, which GitHub's computers are: there
    it is always a junction, which needs no such right, so that forge's own checks run what a person's computer runs."""
    target, at = os.fspath(target), os.fspath(at)
    if IS_WINDOWS:
        import _winapi
        try:
            os.unlink(at)        # nothing replaces a link to a folder there; a real folder is not taken away
        except FileNotFoundError:
            pass
        _winapi.CreateJunction(os.path.abspath(os.path.join(os.path.dirname(at), target)), at)
        return
    fresh = '%s.tmp%d' % (at, os.getpid())
    try:
        os.symlink(target, fresh)
        os.replace(fresh, at)
    except OSError:
        try:
            os.unlink(fresh)
        except OSError:
            pass
        raise


def open_read(path: os.PathLike | str, mode: str = 'r', *, wait: float = 0.3, **how):
    """open, to read: on Windows a file that is just being replaced or taken away is waited for (_when_free)."""
    return _when_free(path, lambda: open(path, mode, **how), wait)


def replace_at(handle: int | str, src: str, dst: str) -> None:
    if isinstance(handle, int):
        os.replace(src, dst, src_dir_fd=handle, dst_dir_fd=handle)
    else:
        replace(os.path.join(handle, src), os.path.join(handle, dst))


def unlink_at(handle: int | str, leaf: str) -> None:
    if isinstance(handle, int):
        os.unlink(leaf, dir_fd=handle)
    else:
        os.unlink(os.path.join(handle, leaf))


def host_path(path: os.PathLike | str) -> str:
    """Convert an MSYS/Git-Bash `/c/...` path to `C:/...` on native Windows."""
    text = os.fspath(path)
    if IS_WINDOWS and text:
        if text.startswith('\\\\?\\') and len(text) >= 6 and text[5] == ':':
            text = text[4:]
        m = _MSYS_PATH_RE.fullmatch(text)
        if m:
            rest = m.group(2) or ''
            return f'{m.group(1).upper()}:/{rest}'
    return text


def _other_names(path: str) -> list[str]:
    """On Windows, a place that is there by its long and by its short names (RUNNER~1). None elsewhere."""
    if not IS_WINDOWS:
        return []
    import ctypes
    found = []
    for ask in (ctypes.windll.kernel32.GetLongPathNameW, ctypes.windll.kernel32.GetShortPathNameW):
        size = ask(path, None, 0)
        said = ctypes.create_unicode_buffer(size or 1)
        if size and ask(path, said, size):
            found.append(said.value)
    return found


def path_pattern(path: os.PathLike | str) -> re.Pattern:
    """What finds a path inside a longer text, so that it can be taken out before the text is shared. On Windows a run's
    files name one place in many ways: `C:\\a\\b`, `C:/a/b`, Git Bash's `/c/a/b`, with its backslashes doubled in quoted
    text, in capitals or not, and by its short names. A space may have a shell's backslash before it on any system."""
    def written(name):
        return re.escape(name).replace('\\ ', '\\\\?\\ ')

    text = host_path(path)
    if not re.match(r'[A-Za-z]:[\\/]', text):
        return re.compile(written(text))
    ways = [[part for part in re.split(r'[\\/]+', way) if part] for way in (text, *_other_names(text))]
    ways = [way for way in ways if len(way) == len(ways[0])]
    names = ['|'.join(sorted({written(way[i]) for way in ways}, key=len, reverse=True)) for i in range(1, len(ways[0]))]
    return re.compile(r'(?:%s:|/%s)' % (text[0], text[0]) + ''.join(r'[\\/]+(?:%s)' % name for name in names), re.IGNORECASE)
