#!/usr/bin/env python3
"""Take a solo run's lock, then run forge-solo.sh under it.

    forge-solo-lock.py [--request FILE|-] <run-dir> <script> [args...]
    forge-solo-lock.py --request FILE|- --new <repo> <script> [args...]

`<run-dir>/pipeline.lock` is held for the whole run: the re-executed script inherits the open
file, and FORGE_SOLO_LOCK names the run directory so it knows it is the one holding it. A second
run of the same directory, `forge runs rm` and `forge runs compact` find the lock busy. Exit 3
when another process holds it.

`<run-dir>/pipeline.holder` names the run's process, as `schedule.holder` does a plan's, so that a
run that was killed does not read as RUNNING for ever.

With --request the request is written first, under the lock, so a refused second start changes
nothing of an active run: request.md as it was given (`-` reads stdin), prompt.md with the
acceptance criterion of a one-task plan, and goal.txt, its first line. With --new forge makes the
run directory, where `forge run plan` makes its own, and hands it to the script as its first
argument. Exit 2 when there is no request to read.
"""
from __future__ import annotations

import importlib.util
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
import forge_sandbox  # noqa: E402

HOLDER = 'pipeline.holder'


def name_holder(run: str) -> None:
    """exec keeps this pid. A record that cannot be written stops no run: the lock itself tells as much."""
    record = dict(forge_proc.named(os.getpid()), command='solo', at=time.time())
    path = Path(run) / HOLDER
    draft = path.with_name('.' + HOLDER + '.tmp')
    try:
        draft.write_text(json.dumps(record) + '\n', encoding='utf-8')
        forge_posix.replace(draft, path)
    except OSError:
        pass


class Stop(Exception):
    """One line for the person, and exit 2."""


def script(name: str):
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), Path(_SCRIPTS) / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def read_request(source: str) -> str:
    try:
        data = sys.stdin.buffer.read() if source == '-' else Path(source).read_bytes()
        text = data.decode('utf-8')
    except (OSError, UnicodeDecodeError) as error:
        raise Stop(f'--request {source} could not be read: {getattr(error, "strerror", None) or error}') from None
    if not text.strip():
        raise Stop('the request is empty' + (': --request - reads it from stdin' if source == '-' else ''))
    return text


def new_run(repo: str) -> str:
    front = script('forge-run')
    try:
        run = os.path.abspath(front.new_plan_dir([Path(repo).resolve().name]))
    except OSError as error:
        raise Stop(f'could not make a run directory: {forge_sandbox.words(error)}') from None
    except front.Usage as error:
        raise Stop(f'could not make a run directory: {error}') from None
    print('forge: run directory ' + run, file=sys.stderr)
    return run


def write_request(run: Path, request: str) -> None:
    planner = script('forge-planner')
    (run / 'new_program').unlink(missing_ok=True)   # what the last request found (forge-solo.sh)
    planner.write_atomic(run / 'request.md', request)
    planner.write_atomic(run / 'goal.txt', planner.request_title(request, 200) + '\n')
    planner.write_atomic(run / 'prompt.md', planner.one_task_prompt(request))


def main(argv: list) -> int:
    request = repo = None
    argv = list(argv)
    if argv[:1] == ['--request'] and len(argv) > 1:
        request, argv = argv[1], argv[2:]
        if argv[:1] == ['--new'] and len(argv) > 1:
            repo, argv = argv[1], argv[2:]
    if len(argv) < (1 if repo else 2):
        print(__doc__.strip(), file=sys.stderr)
        return 2
    try:
        text = None if request is None else read_request(request)
        if repo:
            run = new_run(repo)
            argv.insert(1, run)
        else:
            run, argv = argv[0], argv[1:]
    except Stop as error:
        print(f'forge: {error}', file=sys.stderr)
        return 2
    try:
        handle = (Path(run) / 'pipeline.lock').open('a')
        fcntl.take(handle)
    except BlockingIOError:
        print('forge: another forge-solo.sh run of ' + run + ' is still going; wait for it to end, '
              'or use a new run directory', file=sys.stderr)
        return 3
    except OSError as error:
        print('forge: could not take the lock of ' + run + ': ' + forge_sandbox.words(error), file=sys.stderr)
        return 3
    name_holder(run)
    if text is not None:
        write_request(Path(run), text)
    os.set_inheritable(handle.fileno(), True)
    env = dict(os.environ, FORGE_SOLO_LOCK=run, FORGE_LOCK_FD=str(handle.fileno()))
    forge_proc.exec_or_exit(forge_proc.bash_cmd(*argv), env=env, inherit_fds=True)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
