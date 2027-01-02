#!/usr/bin/env python3
"""The settings one run of Qwen Code gets from forge: how hard it thinks, and no work of its own beside the task.

  forge-qwen-settings.py OUT [--effort LEVEL] [--with FILE]

qwen 0.35.1 has no flag for the effort. Settings have it, and of their files the system's, which
QWEN_CODE_SYSTEM_SETTINGS_PATH names, is the one that counts before the user's and the project's. So forge-dispatch.sh
points that variable at OUT for the run. What the computer's own system file says (the one the variable named before, else
where its administrator puts it) is kept, under these. FILE has what an agent's skills need (forge_skillset.py).

qwen would also keep a memory of each session, with calls of the model that the task did not ask for: off for a run.

OUT is for its owner alone, for a system file can hold a key, and the dispatch deletes it. Standard library only.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import sys

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_models  # noqa: E402

QUIET = {'memory': {'enableManagedAutoMemory': False, 'enableManagedAutoDream': False, 'enableAutoSkill': False}}


def system_file(env=None) -> Path:
    """Where this computer's own system settings are, if it has any."""
    env = os.environ if env is None else env
    if env.get('QWEN_CODE_SYSTEM_SETTINGS_PATH'):
        return Path(env['QWEN_CODE_SYSTEM_SETTINGS_PATH'])
    if sys.platform == 'darwin':
        return Path('/Library/Application Support/QwenCode/settings.json')
    if os.name == 'nt' or sys.platform in ('cygwin', 'msys'):
        return Path('C:/ProgramData/qwen-code/settings.json')
    return Path('/etc/qwen-code/settings.json')


def read(path: Path) -> dict:
    """A settings file, which may have comments. {} where there is none. ValueError when it is no settings file: a run
    must not go on without what an administrator asks for."""
    try:
        text = path.read_text(encoding='utf-8-sig')
    except FileNotFoundError:
        return {}
    except OSError as exc:
        raise ValueError(f'{path} cannot be read: {exc.strerror or exc}')
    try:
        data = json.loads(forge_models.plain_json(text)) if text.strip() else {}
    except ValueError as exc:
        raise ValueError(f'{path} is not JSON: {exc}')
    if not isinstance(data, dict):
        raise ValueError(f'{path} holds no settings')
    return data


def merged(under: dict, over: dict) -> dict:
    """`over` on `under`, part by part. Two lists become one: both files name folders and skills to add."""
    out = dict(under)
    for key, value in over.items():
        was = out.get(key)
        if isinstance(was, dict) and isinstance(value, dict):
            value = merged(was, value)
        elif isinstance(was, list) and isinstance(value, list):
            value = was + [item for item in value if item not in was]
        out[key] = value
    return out


def main(argv: list) -> int:
    parser = argparse.ArgumentParser(prog='forge-qwen-settings.py')
    parser.add_argument('out')
    parser.add_argument('--effort')
    parser.add_argument('--with', dest='agent')
    args = parser.parse_args(argv)
    try:
        settings = merged(read(system_file()), QUIET)
        if args.effort:
            settings = merged(settings, {'model': {'reasoningEffort': args.effort}})
        if args.agent:
            settings = merged(settings, read(Path(args.agent)))
        handle = os.open(args.out, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(handle, 'w', encoding='utf-8') as out:
            json.dump(settings, out, indent=1)
    except (OSError, ValueError) as exc:
        print(f'forge: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
