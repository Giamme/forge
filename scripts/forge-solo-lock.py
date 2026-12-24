#!/usr/bin/env python3
"""Take a solo run's lock, then run forge-solo.sh under it.

    forge-solo-lock.py <run-dir> <script> [args...]

`<run-dir>/pipeline.lock` is held for the whole run: the re-executed script inherits the open
file, and FORGE_SOLO_LOCK names the run directory so it knows it is the one holding it. A second
run of the same directory, `forge runs rm` and `forge runs compact` find the lock busy. Exit 3
when another process holds it.

`<run-dir>/pipeline.holder` names the run's process, as `schedule.holder` does a plan's, so that a
run that was killed does not read as RUNNING for ever.
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_flock as fcntl  # noqa: E402
import forge_posix  # noqa: E402
import forge_proc  # noqa: E402

HOLDER = 'pipeline.holder'


def name_holder(run: str) -> None:
    """exec keeps this pid. A record that cannot be written stops no run: the lock itself tells as much."""
    record = dict(pid=os.getpid(), command='solo', at=time.time(), id=forge_proc.process_identity(os.getpid()))
    path = Path(run) / HOLDER
    draft = path.with_name('.' + HOLDER + '.tmp')
    try:
        draft.write_text(json.dumps(record) + '\n', encoding='utf-8')
        forge_posix.replace(draft, path)
    except OSError:
        pass


def main(argv: list) -> int:
    if len(argv) < 2:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    run = argv[0]
    try:
        handle = (Path(run) / 'pipeline.lock').open('a')
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print('forge: another forge-solo.sh run of ' + run + ' is still going; wait for it to end, '
              'or use a new run directory', file=sys.stderr)
        return 3
    except OSError as error:
        print('forge: could not take the lock of ' + run + ': ' + str(error), file=sys.stderr)
        return 3
    name_holder(run)
    os.set_inheritable(handle.fileno(), True)
    env = dict(os.environ, FORGE_SOLO_LOCK=run, FORGE_LOCK_FD=str(handle.fileno()))
    forge_proc.exec_or_exit(forge_proc.bash_cmd(*argv[1:]), env=env, inherit_fds=True)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
