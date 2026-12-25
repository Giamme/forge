"""Which phase an execution is in: metrics.json in its attempt dir, and `forge-runtime.py phase`.

Forge writes a phase down at every step of a run, and each one is a process of its own that the run waits for, so
this module imports next to nothing.
"""
from __future__ import annotations

import json
import os
import sys
import time


def write_json(path, value: dict) -> None:
    temporary = '%s.%s' % (path, os.urandom(16).hex())
    with open(temporary, 'w') as handle:
        handle.write(json.dumps(value, indent=2) + '\n')
    os.replace(temporary, path)


def shared_clock() -> float:
    """Seconds from a point every process on this machine shares. begin and each phase run as separate
    processes and subtract each other's readings, which time.monotonic() does not promise: on macOS,
    Python 3.9 starts it at zero in every process, so every phase there measured about 0s."""
    try:
        return time.clock_gettime(time.CLOCK_MONOTONIC)
    except (AttributeError, OSError):   # Windows has no clock_gettime; its monotonic() is system-wide
        return time.monotonic()


def phase(attempt: str, name: str, rc: str | None = None) -> None:
    path = os.path.join(attempt, 'metrics.json')
    with open(path) as handle:
        data = json.load(handle)
    now = shared_clock()
    previous = data['phase']
    duration = now - data['phase_started']
    data['elapsed_s'][previous] = data['elapsed_s'].get(previous, 0) + duration
    data.update(phase=name, phase_started=now)
    if rc is not None:
        data['exit_code'] = int(rc)
        data['elapsed_s']['total'] = now - data['started']
    write_json(path, data)


def main() -> None:
    try:
        phase(*sys.argv[2:])
    except (OSError, ValueError, RuntimeError) as error:
        print('forge: ' + str(error), file=sys.stderr)
        sys.exit(3)
