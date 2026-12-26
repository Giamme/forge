"""Why forge cannot write, or read its own files, in one line, with the way out where the sandbox of an agent is what refuses.

Codex and Claude Code can run the commands of an agent in a sandbox. It may write in the project and in a temporary folder there,
and nowhere else; Codex keeps the project's .git from it too, and the network. A run needs all of that: its records are in forge's
data folder, its worktrees stand beside the project, its branches are in .git, and the agents that it starts talk to their models.

Refused is only what cannot be written, whoever forbids it: a sandbox that lets forge write is none of its business. Codex's on
Windows also keeps ~/.config from it, where the list of the runs is and what the setup asked: "there is none" would be wrong then.

CLI, for forge_need_writing in forge-lib-env.sh:
  forge_sandbox.py FOLDER    exit 0 where this user can make something in it, else 3 with why on stderr
"""
from __future__ import annotations

import errno
import os
import sys

REFUSED = (errno.EACCES, errno.EPERM, errno.EROFS)
FULL = (errno.ENOSPC, errno.EDQUOT)


def _first() -> str:
    """What the first program of the list of processes that this one sees was started as, on Linux."""
    try:
        with open('/proc/1/cmdline', 'rb') as words:
            return os.path.basename(words.read(4096).split(b'\0', 1)[0]).decode('utf-8', 'replace')
    except OSError:
        return ''


def _account() -> str:
    """The Windows user that this program runs as. The environment names the one who started the sandbox."""
    import ctypes
    name, size = ctypes.create_unicode_buffer(257), ctypes.c_ulong(257)
    return name.value if ctypes.WinDLL('advapi32').GetUserNameW(name, ctypes.byref(size)) else ''


def agents() -> str | None:
    """The sandbox in which Codex or Claude Code runs the commands of its agent, where this program runs in one. What starts in
    there ends with the command. dash/internal/proc/sandbox.go tells the same for the app."""
    if sys.platform == 'darwin':
        return ("Codex's sandbox" if os.environ.get('CODEX_SANDBOX') else
                "Claude Code's sandbox" if os.environ.get('SANDBOX_RUNTIME') else None)
    if sys.platform == 'win32':
        # A user of its own runs the commands there, or nothing of forge's does: in the other two that Codex has no Git Bash starts,
        # which forge's front doors tell (forge.cmd, bin/forge.js).
        return "Codex's sandbox" if _account().startswith('CodexSandbox') else None
    # On Linux it has a list of processes of its own, which begins with the program that made it. What Codex sets there is no sign:
    # CODEX_SANDBOX_NETWORK_DISABLED is there too when the user let a command out of the sandbox, and is not with the network on. Nor
    # is Codex itself, which is the first program of a container that was started for it.
    first = _first()
    return ("Codex's sandbox" if first == 'codex-linux-sandbox' else
            "Claude Code's sandbox" if first == 'bwrap' and os.environ.get('SANDBOX_RUNTIME') else None)


def whose() -> str | None:
    """The sandbox that this program runs in, where one can be told: also one of somebody's own making, around a whole session."""
    return agents() or ('a sandbox' if _first() == 'bwrap' else None)


WRITES = ('. Forge writes outside of the project and in its .git folder, and the agents that it starts need the network: run it again '
          'outside of the sandbox.')


def words(error: OSError, folder: str | os.PathLike[str] | None = None, more: str = WRITES) -> str:
    """What the system said, and what to do about it in a sandbox. ``folder`` is where a file is that the error names without one."""
    path = error.filename if isinstance(error.filename, str) else None
    if path and folder and not os.path.dirname(path):
        path = os.path.join(folder, path)
    said = f'{path}: {error.strerror}' if path and error.strerror else str(error)
    sandbox = whose() if error.errno in REFUSED else None
    return said if sandbox is None else f'{said}. This command runs in {sandbox}{more}'


def refusal(error: OSError, folder: str | os.PathLike[str] | None = None) -> str | None:
    """A line for an error of the disk, or of whoever keeps forge from a file. None for any other: that one is a fault of forge's."""
    if error.errno not in REFUSED + FULL:
        return None
    return ('cannot use ' if error.errno in (errno.EACCES, errno.EPERM) else 'cannot write to ') + words(error, folder)


def unreadable(path: str | os.PathLike[str]) -> str | None:
    """A line for a file or a folder that is kept from this user: whatever is said of what is in it would be wrong. None where it can
    be read, and where there is none."""
    try:
        if os.path.isdir(path):
            os.scandir(path).close()
        else:
            open(path, 'rb').close()
    except PermissionError as error:
        return 'cannot read ' + words(error, more=', which keeps this from it: run it again outside of the sandbox.')
    except OSError:
        pass
    return None


def closed(folder: str | os.PathLike[str]) -> OSError | None:
    """What keeps this user from making something in ``folder``, None where it can."""
    probe = os.path.join(folder, '.forge-%d' % os.getpid())
    try:
        os.mkdir(probe)
        os.rmdir(probe)
    except OSError as error:
        return OSError(error.errno, error.strerror, os.fspath(folder))
    return None


def main(argv) -> int:
    error = closed(argv[0])
    if error:
        print('forge: cannot write in ' + words(error), file=sys.stderr)
        return 3
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
