"""git, as forge reads it.

What git prints is for forge here, for the page and for the agents that forge hands it to, and a person's own settings change it.
`diff.mnemonicPrefix` writes one patch in two ways, so that a task's work looked changed after its review. `color.ui = always` puts
colour codes into a patch, and a diff viewer of one's own (`diff.external`, a `textconv`) prints something that is no patch.
`log.showSignature` prints a line about the signature between two lines of a log, and `status.showUntrackedFiles = no` leaves a new
file out.

So a git whose words forge reads goes by git's own defaults for these, and for these only: what a person chose for their commits,
their merges, their signature, their hooks and their network stays as it is. forge-lib-git.sh has the same for the shell scripts
(`git`), and tests/test_own_git_settings.py holds the two lists together.

git's housekeeping (`git gc --auto`) is left to the person's own next commit: a commit begins it in the background where it is due,
and it keeps every file open that the shell has, the lock of the run among them.

And `add` and `rm` take a file that a sparse checkout left out as any other: git passes over a change there, or stops at it.
"""
from __future__ import annotations

import functools
import os
from pathlib import Path
import shutil
import subprocess
import sys

DEFAULTS = (
    'color.ui=auto', 'color.diff=auto', 'diff.mnemonicPrefix=false', 'diff.noprefix=false', 'diff.srcPrefix=a/', 'diff.dstPrefix=b/',
    'diff.context=3', 'diff.interHunkContext=0', 'diff.renames=true', 'diff.relative=false', 'diff.submodule=short',
    'diff.ignoreSubmodules=untracked', 'log.showSignature=false', 'status.showUntrackedFiles=normal', 'submodule.recurse=false',
    'gc.auto=0', 'maintenance.auto=false',
)
_WITH_A_VALUE = ('-C', '-c', '--git-dir', '--work-tree', '--namespace')


def command(*args) -> list[str]:
    """The words of `git ARGS...`. ARGS may begin with options of git's own, such as `-C DIR`."""
    words, at = [str(arg) for arg in args], 0
    while at < len(words) and words[at].startswith('-'):
        at += 2 if words[at] in _WITH_A_VALUE else 1
    if words[at:at + 1] == ['diff']:
        words[at + 1:at + 1] = ['--no-ext-diff', '--no-textconv']     # no setting can turn these off
    elif words[at:at + 1] in (['add'], ['rm']) and _knows_sparse():
        words.insert(at + 1, '--sparse')
    return ['git', *(word for one in DEFAULTS for word in ('-c', one)), *words]


@functools.lru_cache(maxsize=None)
def _knows_sparse() -> bool:
    """Since 2.34; before it, git took them by itself."""
    said = subprocess.run(['git', 'add', '-h'], capture_output=True)
    return b'sparse' in said.stdout + said.stderr


def index_to_fill(checkout, to: str, env: dict | None = None) -> None:
    """Makes `to` an index in which all of a checkout can be staged (GIT_INDEX_FILE) while its own is left alone. It is a copy of that
    one, where git has marked what a sparse checkout left out: on top of nothing but HEAD, `add -A` would take those files for deleted."""
    env = dict(os.environ if env is None else env)
    said = subprocess.run(command('-C', checkout, 'rev-parse', '--git-path', 'index'), check=True, capture_output=True, text=True, env=env)
    own = Path(checkout, said.stdout.strip())
    if own.is_file():
        shutil.copy2(own, to)       # with its time, by which git knows a file that was written in the same second
    else:
        subprocess.run(command('-C', checkout, 'read-tree', 'HEAD'), check=True, capture_output=True, env=dict(env, GIT_INDEX_FILE=to))


def left_out(listed: bytes) -> tuple[list[bytes], bool]:
    """From the words of `git ls-files -v -z` in a sparse checkout: the files that it left out, which are marked so and are not there,
    and whether git was told not to look at any other, whose change it would hide."""
    names, hides = [], False
    for entry in listed.split(b'\0'):
        if entry[:2] == b'S ' and not os.path.lexists(entry[2:]):
            names.append(entry[2:])
        elif entry and entry[:2] != b'H ':
            hides = True
    return names, hides


if __name__ == '__main__':          # forge_tree in forge-artifact.sh: `git ls-files -v -z | python3 forge_git.py`
    files, more = left_out(sys.stdin.buffer.read())
    sys.stdout.buffer.write(b''.join(name + b'\0' for name in files))
    sys.exit(more)
