"""Letters on Windows. forge's own Python goes by UTF-8 there, whichever version it is.

Up to Python 3.14 it writes to a pipe, and reads what git and others say, in the alphabet that Windows is set to. That one
lacks most letters: a goal with an arrow in it, or a folder called Łukasz, ended a command with a UnicodeEncodeError, and
of an é something else was left. Python 3.15 goes by UTF-8 by itself, and PYTHONUTF8=1 has the older ones do the same:

- what `forge` and its shell scripts start gets it from forge_ensure_python3 (forge-lib-env.sh);
- a command that a harness starts by itself (`python3 <skill_dir>/scripts/...` in the references) calls again() first;
- what is the person's own, a harness or their verify command, starts with the environment they have (theirs(), and
  forge_their_env in the shell scripts), so that a project's tests say in a run what they say by hand.
"""
from __future__ import annotations

import os
import sys

MARK = '_FORGE_UTF8'   # set where PYTHONUTF8 is forge's doing, not the person's


def again() -> None:
    """Goes on as the same command in UTF-8, where this Python on Windows is not in it. A person's PYTHONUTF8 stands."""
    if os.name == 'nt' and not sys.flags.utf8_mode and not os.environ.get('PYTHONUTF8'):
        import forge_proc
        forge_proc.exec_or_exit([sys.executable, *sys.argv], env={**os.environ, 'PYTHONUTF8': '1', MARK: '1'})


def theirs() -> dict[str, str] | None:
    """The `env` for what is the person's own: as they have it. None, which is subprocess's own way, where forge changed nothing."""
    if MARK not in os.environ:
        return None
    return {name: value for name, value in os.environ.items() if name not in (MARK, 'PYTHONUTF8')}
