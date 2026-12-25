#!/usr/bin/env python3
"""Whether what a fixing reviewer (plan --review-fixes) changed in its own copy is the repair its reply reports.

  forge-fixes.py --reply FILE --diff FILE --snapshot DIR [--dep-dirs 'NAME ...']

Prints one line, or nothing when the change can be taken:
  left                 the reply marks no finding [FIXED], so nobody says these changes are a repair: a test run
                       rewrote a lockfile or a snapshot, say. They stay in the copy.
  refused <why>        the change begins to use a new file that the reviewer never added to git, so it would arrive
                       without it. Folders that a package manager fills (--dep-dirs) are not looked at.
"""
from __future__ import annotations

import argparse
import importlib.util
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys

# What may stand between the word that loads a module and the module's own name: `from .check`, `require('./lib/check')`,
# `import a, check`, `use crate::check`. A bare name anywhere else is a word like any other: `check` or `test` is too common.
_LOADS = (r'\b(?:import|from|require|require_once|include|include_once|extends|use|mod|render)\b[ \t(\'"<]{0,4}'
          r'(?:[\w.]+[ \t]*,[ \t]*)*(?:[\w@$~-]*[./\\:])*')
_BY_FOLDER = ('__init__', '__main__', 'index', 'mod', 'main')     # these are loaded by the name of their folder


def contract():
    spec = importlib.util.spec_from_file_location('forge_contract', Path(__file__).resolve().parent / 'forge-contract.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def untracked(snapshot, dep_dirs) -> list:
    done = subprocess.run(['git', '-C', str(snapshot), 'ls-files', '--others', '--exclude-standard', '-z', '--', '.',
                           ':(exclude).forge'], capture_output=True, check=True, timeout=60)
    skip = {'__pycache__', *dep_dirs}
    return [name for name in done.stdout.decode('utf-8', 'surrogateescape').split('\0')
            if name and not skip.intersection(name.split('/'))]


def uses(name: str, text: str) -> bool:
    """Whether code names this file: with its suffix, or as the module or the class it holds."""
    path = PurePosixPath(name)
    whole, stem = path.name, path.name.split('.')[0]
    if stem in _BY_FOLDER and path.parent.name:
        whole, stem = path.parent.name + '/' + whole, path.parent.name
    if whole in text and re.search(r'(?<![\w.-])' + re.escape(whole) + r'(?![\w-])', text):
        return True
    # A class is found by its name alone in Java, C# or Swift.
    before = r'(?<![\w-])' if stem[:1].isupper() else _LOADS
    return bool(stem) and stem in text and bool(re.search(before + re.escape(stem) + r'(?![\w-])', text))


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog='forge-fixes.py')
    for flag in ('--reply', '--diff', '--snapshot'):
        parser.add_argument(flag, required=True)
    parser.add_argument('--dep-dirs', default='')
    args = parser.parse_args(argv)
    sys.stdout.reconfigure(errors='backslashreplace')  # type: ignore[attr-defined]  # a file's name can hold anything
    reply = Path(args.reply).read_bytes().decode('utf-8', 'replace')
    if not contract().repaired(reply):
        print('left')
        return 0
    lines = Path(args.diff).read_bytes().decode('utf-8', 'surrogateescape').split('\n')
    added, removed = ('\n'.join(line[1:] for line in lines if line.startswith(sign) and not line.startswith(sign * 3 + ' '))
                      for sign in '+-')
    for name in untracked(args.snapshot, args.dep_dirs.split()):
        if uses(name, added) and not uses(name, removed):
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
