#!/usr/bin/env python3
"""forge-put-back.py REPO FROM TO: a checkout that git stopped bringing from one commit to another is at the first again.

git looks first that none of the files is changed. Then it writes them one by one, then its index, and moves the branch last. Where
it stops in the middle (the disk is full, on Windows another program holds a file open, a filter such as Git LFS fails, the power is
gone) the branch stays where it was, and the files that it had come to are those of the other commit, the last one perhaps cut short.
A person takes them for changes, and so does the next `forge-parallel.sh integrate`, which wants a checkout without any.

What git wrote is put back, and nothing else: a file that is gone, or that is as in TO as far as it goes. Any other changed file is
the person's and stays. What could not be put back is printed, one path a line, and the exit code is 1 then.
"""
from __future__ import annotations

import os
import stat
import subprocess
import sys

import forge_git
import forge_posix

PIECE = 1 << 20


def git(repo: str, *args, **how) -> bytes:
    return subprocess.run(forge_git.command('-C', repo, *args), check=True, stdout=subprocess.PIPE, **how).stdout


def differ(repo: str, *between) -> list[str]:
    """The files that differ, a renamed one as two. Not the submodules: git leaves what is in them alone."""
    said = git(repo, '-c', 'diff.autoRefreshIndex=true', 'diff', '--no-renames', '--ignore-submodules=all', '--name-only', '-z', *between, '--')
    return [os.fsdecode(one) for one in said.split(b'\0') if one]


def wrote(repo: str, commit: str, path: str) -> bool:
    """Whether git has been at this path on its way to the commit: what lies there is the commit's file as far as it goes, or gone."""
    folder = path
    while folder := os.path.dirname(folder):
        if forge_posix.is_link(os.path.join(repo, folder)):     # what is behind a link is no file of the commit's
            return False
    at = os.path.join(repo, path)
    try:
        kind = os.lstat(at).st_mode
    except (FileNotFoundError, NotADirectoryError):
        return True
    if stat.S_ISDIR(kind):      # which the commit has files in
        return not os.listdir(at)
    if not (stat.S_ISREG(kind) or stat.S_ISLNK(kind)):
        return False
    # A file as a checkout writes it, with the filters and the line ends that belong to it. A link's text goes through none.
    words = ('cat-file', 'blob') if stat.S_ISLNK(kind) else ('cat-file', '--filters')
    with subprocess.Popen(forge_git.command('-C', repo, *words, commit + ':' + path), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as its:
        try:
            if stat.S_ISLNK(kind):
                return its.stdout.read() == os.fsencode(os.readlink(at))
            with open(at, 'rb') as file:
                while piece := file.read(PIECE):
                    if its.stdout.read(len(piece)) != piece:
                        return False
                return True
        except OSError as error:        # another program has it for itself
            tell(error)
            return False
        finally:
            its.stdout.close()
            its.kill()


def added(repo: str, start: str, to: str) -> list[str]:
    """The files that only the second commit has, as far as git wrote them. One that .gitignore names may be the person's own."""
    return [path for path in differ(repo, '--diff-filter=A', start, to) if os.path.lexists(os.path.join(repo, path)) and wrote(repo, to, path)]


def changed(repo: str, start: str, to: str) -> list[str]:
    """The files of the first commit that git has written anew, or taken away."""
    now = set(differ(repo, start))
    return [path for path in differ(repo, '--diff-filter=a', start, to) if path in now and wrote(repo, to, path)]


def left(repo: str, start: str, to: str) -> list[str]:
    """What is still as git wrote it."""
    new, its = added(repo, start, to), changed(repo, start, to)
    if new:
        # Where the disk does not tell small letters from large ones, `README.md` is there too as soon as `readme.md` is back.
        now = set(differ(repo, start))
        back = {place(repo, path) for path in differ(repo, '--diff-filter=D', start, to) if path not in now}
        new = [path for path in new if place(repo, path) not in back]
    return new + its


def place(repo: str, path: str) -> tuple[int, int] | None:
    try:
        info = os.lstat(os.path.join(repo, path))
    except OSError:
        return None
    return info.st_dev, info.st_ino


def put_back(repo: str, start: str, to: str) -> None:
    if set(differ(repo, '--cached', start)) & set(differ(repo, start, to)):
        # It had come as far as the index, and only the branch did not move. All files are there: git goes the same way back.
        git(repo, 'read-tree', '-m', '-u', to, start)
        return
    # Those that came go first: for the room that they take, and because a file whose name changed from a small letter to a large
    # one is both of the two where the disk does not tell them apart.
    for path in added(repo, start, to):
        remove(at := os.path.join(repo, path))
        while (at := os.path.dirname(at)) != repo and os.path.isdir(at) and not os.listdir(at):     # git leaves no empty folder either
            os.rmdir(at)
    its = changed(repo, start, to)
    # From the index, which is still that of the first commit. This runs no hook.
    try:
        git(repo, 'checkout-index', '--force', '-z', '--stdin', input=b''.join(os.fsencode(path) + b'\0' for path in its))
    except subprocess.CalledProcessError:       # a filter that fails ends it at that file
        for path in changed(repo, start, to):
            subprocess.run(forge_git.command('-C', repo, 'checkout-index', '--force', '--', path), stdout=subprocess.DEVNULL)
        for path in set(its) & set(differ(repo, start)):
            if not wrote(repo, to, path):       # it is the first commit's again, but cut short: rather none than a part of it
                remove(os.path.join(repo, path))


def remove(at: str) -> None:
    try:
        os.unlink(at)
    except OSError as error:
        tell(error)


def tell(error: OSError) -> None:
    print('forge: %s: %s' % (error.filename, error.strerror), file=sys.stderr)


def main() -> int:
    if len(sys.argv) != 4:
        print(__doc__.partition(':')[0], file=sys.stderr)
        return 2
    repo, start, to = sys.argv[1:]
    try:
        repo = os.fsdecode(git(repo, 'rev-parse', '--show-toplevel')).rstrip('\r\n')
        try:
            put_back(repo, start, to)
        except subprocess.CalledProcessError:       # what is left tells, and git has said why
            pass
        still = left(repo, start, to)
    except subprocess.CalledProcessError:
        return 1
    sys.stdout.buffer.write(b''.join(os.fsencode(path) + b'\n' for path in still))
    return 1 if still else 0


if __name__ == '__main__':
    sys.exit(main())
