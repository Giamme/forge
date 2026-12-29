#!/usr/bin/env python3
"""What a package manager or a build put into a checkout, for a server that runs in a throwaway copy of the project.

A copy of a commit has no node_modules: git leaves them out. A link to those of a checkout is enough to run a test or to give
out files. A server that builds the pages needs more. Behind a link Next.js takes the packages for another project's and does
not start. The project's own packages (an npm or pnpm workspace) and PHP's autoloader lead back into that checkout, so that
the page shows other code than the commit's. And a server writes its caches there, where a person's own may be at work.

So `lend` puts folders in the place of these links. The files of packages are hard links, and copies where the disk allows
none. The 22,000 files of a new Next.js project take 6 s so on GitHub's Macs and 14 s on its Windows machines, where more
threads are no help; on Linux it is a fraction of a second. forge-screenshots.py uses it.
"""
from __future__ import annotations

import errno
import json
import os
from pathlib import Path
import shutil
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
import forge_posix  # noqa: E402

PACKAGES = ('node_modules', 'bower_components', 'vendor')
CACHES = ('.cache', '.vite', '.vite-temp')              # among them: made anew where they are missing
STORES = ('.bin', '.pnpm', '.store', '.bun', '.deno')   # among them: packages too. What else has a dot is generated
SECONDS = 60


class TooMuch(Exception):
    """More time or more room than a look at a page is worth."""


def lend(checkout: Path, links, generated=()) -> list:
    """Put folders in the place of `links`, what forge has linked into `checkout`: packages, and what is `generated`. The rest,
    a Python environment for one, stays a link. -> a sentence for each that had to stay one."""
    until, told, parts = time.monotonic() + SECONDS, [], {}
    for name in links:
        if name in generated or Path(name).name in PACKAGES:
            copy = Copy(checkout, name, until)
            try:
                copy.replace(anew=name in generated)
                parts.update(copy.parts)
            except (OSError, TooMuch) as error:
                told.append(f'{name} stays a link to {copy.source}, since a copy of it did not work out: {error}')
    for part, was in parts.items():
        for name in built(checkout / part):
            if (was / name).is_dir() and not os.path.lexists(checkout / part / name):
                try:
                    Copy(checkout, f'{part.as_posix()}/{name}', until, was / name).fill_in()
                except (OSError, TooMuch) as error:
                    told.append(f'{part.as_posix()}/{name} is missing: {error}')
    return told


def built(package: Path) -> list:
    """The folders that the package.json of a project's own package names as its code: `dist`, when a build makes it."""
    try:
        told = json.loads((package / 'package.json').read_text(encoding='utf-8'))
        left = [told.get(key) for key in ('main', 'module', 'browser', 'svelte', 'types', 'exports', 'bin')]
    except (OSError, ValueError, AttributeError):
        return []
    names = set()
    while left:
        item = left.pop()
        if isinstance(item, (dict, list)):
            left += item.values() if isinstance(item, dict) else item
        elif isinstance(item, str):
            names.add(item[2:].split('/')[0] if item.startswith('./') else item.split('/')[0])
    return sorted(name for name in names if name.strip('.') and not set(name) & set('\\:*'))


class Copy:
    """A folder of its own at `name` (`web/node_modules`) in `checkout`, of the one that a link there leads to, or of `source`."""

    def __init__(self, checkout: Path, name: str, until: float, source=None):
        self.checkout, self.there, self.until = checkout, checkout / name, until
        self.source = Path(os.path.realpath(source or self.there))
        self.root = self.source.parents[len(Path(name).parts) - 1]      # of the project that it was put into
        self.room = shutil.disk_usage(checkout).free // 2
        self.linking, self.parts = True, {}

    def replace(self, anew: bool) -> None:
        fresh = self.there.with_name(f'.forge-{self.there.name}')
        self.fill_in(fresh, anew)
        os.unlink(self.there)
        forge_posix.replace(fresh, self.there)

    def fill_in(self, at=None, anew: bool = True) -> None:
        at = at or self.there
        try:
            self.fill(str(self.source), str(at), anew)
        except BaseException:
            shutil.rmtree(at, ignore_errors=True)
            raise

    def fill(self, folder: str, at: str, anew: bool) -> None:
        """`folder` at `at`, `anew` where the server may write into its files: a hard link would pass that on."""
        if time.monotonic() > self.until:
            raise TooMuch(f'it takes more than {SECONDS} s')
        os.mkdir(at)
        among = os.path.basename(folder) in PACKAGES
        with os.scandir(folder) as entries:
            for entry in entries:
                to = os.path.join(at, entry.name)
                if entry.is_symlink() or forge_posix.IS_WINDOWS and forge_posix.is_link(entry.path):
                    self.link(entry.path, to)
                elif entry.is_dir():
                    if not (among and entry.name in CACHES):
                        self.fill(entry.path, to, anew or among and entry.name.startswith('.') and entry.name not in STORES)
                elif entry.is_file():
                    self.file(entry, to, anew)

    def file(self, entry, to: str, anew: bool) -> None:
        if self.linking and not anew:
            try:
                return os.link(entry.path, to)
            except OSError as error:
                self.linking = error.errno not in (errno.EXDEV, errno.EPERM, errno.ENOTSUP)      # else only this one
        self.room -= entry.stat().st_size
        if self.room < 0:
            raise TooMuch('there is not enough room for it')
        shutil.copy2(entry.path, to)

    def link(self, was: str, at: str) -> None:
        """What is a link in there: into the copy where it stayed within the project, else to where it led."""
        where = os.readlink(was)
        target = os.path.normpath(os.path.join(os.path.dirname(was), where[4:] if where.startswith('\\\\?\\') else where))
        own = None
        if below(target, self.source):
            own = self.there / os.path.relpath(target, self.source)
        elif below(target, self.root):
            part = Path(os.path.relpath(target, self.root))
            if (self.checkout / part).exists():
                own, self.parts[part] = self.checkout / part, Path(target)
        if not forge_posix.IS_WINDOWS:
            os.symlink(where if own and not os.path.isabs(where) else own or target, at)
        elif os.path.isdir(target):
            forge_posix.link_folder(own or target, at)
        elif os.path.isfile(target):
            shutil.copy2(target, at)


def below(path: str, folder: Path) -> bool:
    return path == str(folder) or path.startswith(os.path.join(str(folder), ''))
