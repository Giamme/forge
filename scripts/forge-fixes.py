#!/usr/bin/env python3
"""Whether what a fixing reviewer (plan --review-fixes) changed in its own copy is the repair its reply reports.

  forge-fixes.py --reply FILE --diff FILE --snapshot DIR

Prints one line, or nothing when the change can be taken:
  left                 the reply marks no finding [FIXED], so nobody says these changes are a repair: a test run
                       rewrote a lockfile or a snapshot, say. They stay in the copy.
  refused <why>        the change names a new file that the reviewer never added to git, so it would arrive without it.
"""
from __future__ import annotations

import argparse
import importlib.util
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys

# A line that loads or names another file. A module's bare name counts only on such a line: `check` or `test`
# alone is too common a word.
_LOADS = re.compile(r'\b(?:import|from|require|include|use|mod|load|source|extends|extend|render|template|open|read|exec|run|'
                    r'src|href|url|path)\b', re.IGNORECASE)
_GENERIC = ('__init__', '__main__', 'index', 'mod', 'main')     # these are named by their folder


def contract():
    spec = importlib.util.spec_from_file_location('forge_contract', Path(__file__).resolve().parent / 'forge-contract.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def untracked(snapshot) -> list:
    done = subprocess.run(['git', '-C', str(snapshot), 'ls-files', '--others', '--exclude-standard', '-z', '--', '.',
                           ':(exclude).forge'], capture_output=True, check=True, timeout=60)
    return [name for name in done.stdout.decode('utf-8', 'surrogateescape').split('\0') if name]


def named(name: str, added: list) -> bool:
    path = PurePosixPath(name)
    stem = path.name.split('.')[0]
    if stem in _GENERIC and path.parent.name:
        stem = path.parent.name
    whole = re.compile(r'(?<![\w.-])' + re.escape(path.name) + r'(?![\w-])')
    word = re.compile(r'(?<![\w-])' + re.escape(stem) + r'(?![\w-])') if stem else None
    return any((whole.search(line) and path.name not in _GENERIC) or (word and _LOADS.search(line) and word.search(line))
               for line in added)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog='forge-fixes.py')
    for flag in ('--reply', '--diff', '--snapshot'):
        parser.add_argument(flag, required=True)
    args = parser.parse_args(argv)
    reply = Path(args.reply).read_bytes().decode('utf-8', 'replace')
    if not contract().repaired(reply):
        print('left')
        return 0
    added = [line[1:] for line in Path(args.diff).read_bytes().decode('utf-8', 'surrogateescape').split('\n')
             if line.startswith('+') and not line.startswith('+++ ')]
    for name in untracked(args.snapshot):
        if named(name, added):
            shown = ''.join(ch if ch.isprintable() else '?' for ch in name)
            print('refused it needs %s, a new file it did not add to git' % shown)
            break
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (OSError, subprocess.SubprocessError) as error:
        print('forge-fixes: %s' % error, file=sys.stderr)
        sys.exit(3)
