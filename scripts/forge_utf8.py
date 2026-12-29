"""Letters on Windows, for the commands that an agent starts by itself (`python3 <skill_dir>/scripts/...` in the references).

Up to Python 3.14 it writes to a pipe there, and reads what git and others say, in the alphabet that Windows is set to,
which lacks most letters: a goal with an arrow in it, or a folder called Łukasz, ended a command with a UnicodeEncodeError.
What `forge` and its shell scripts start gets PYTHONUTF8 from forge_ensure_python3 (forge-lib-env.sh).
"""
from __future__ import annotations

import os
import sys


def again() -> None:
    """Goes on as the same command in UTF-8, where this Python on Windows is not in it. A person's PYTHONUTF8 stands."""
    if os.name == 'nt' and not sys.flags.utf8_mode and not os.environ.get('PYTHONUTF8'):
        import forge_proc
        forge_proc.exec_or_exit([sys.executable, *sys.argv], env={**os.environ, 'PYTHONUTF8': '1'})
