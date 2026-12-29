"""Where a finished run's work goes: the branch it would be taken into now, and the whole of what it changed.

`forge integrate` merges a run into the branch that is checked out in the run's repository, and refuses while that
has changes nobody committed. A solo run works in the user's own files, and its change is theirs to commit. All of
this can change under a run that lies still, so these answers are read from git when they are asked for and stand in
no run summary."""
import os
import subprocess
import threading
import time
from collections import OrderedDict

from forge_ui import diffs

_TIMEOUT_S = 20
_KEPT = 256
_COMMIT = frozenset('0123456789abcdef')
# forge keeps these two in the repository and `forge integrate` does not count them as your changes
# (scripts/forge-parallel.sh user_tree_changes).
_OURS = (':(exclude).forge/memory.md', ':(exclude).forge/ledger.tsv')
_MEMORY = ('/.forge/memory.md', '/.forge/ledger.tsv')
_MAX_DIRTY = 10
_MAX_OWN = 200      # of a solo run's own files: what a commit of them has to name
_MAX_UNCOMMITTED = 2000  # of a folder's: a goal is searched for them


class _Kept:
    """What git says of two commits stays true: the newest answers are kept."""

    def __init__(self, size):
        self.size, self.lock, self.items = size, threading.Lock(), OrderedDict()

    def get(self, key, ask):
        with self.lock:
            if key in self.items:
                self.items.move_to_end(key)
                return self.items[key]
        value = ask()
        if value is not None:
            with self.lock:
                self.items[key] = value
                while len(self.items) > self.size:
                    self.items.popitem(last=False)
        return value

    def drop(self, key):
        with self.lock:
            self.items.pop(key, None)


_HAS, _FILES, _SIZES, _DIFFS, _MOVED = _Kept(_KEPT), _Kept(_KEPT), _Kept(_KEPT), _Kept(8), _Kept(_KEPT)


def _command(repo, args):
    return ['git', '--no-optional-locks', '-C', repo, *args]


_ENV = dict(GIT_TERMINAL_PROMPT='0', LC_ALL='C')


def _git(repo, *args):
    """(exit code, stdout) of `git -C repo args`; (None, b'') when git could not run or took too long."""
    try:
        done = subprocess.run(_command(repo, args), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, timeout=_TIMEOUT_S, check=False, env=dict(os.environ, **_ENV))
    except (OSError, ValueError, subprocess.SubprocessError):
        return None, b''
    return done.returncode, done.stdout


def commit(value):
    """`value` when it is a commit's whole name, else None: what goes to git as an argument is never anything else."""
    return value if isinstance(value, str) and len(value) in (40, 64) and _COMMIT.issuperset(value) else None


def _has(repo, head, accepted):
    def ask():
        code, _ = _git(repo, 'merge-base', '--is-ancestor', accepted, head)
        return {0: True, 1: False}.get(code)
    return _HAS.get((head, accepted), ask)


# accepted commit -> (the branch that was seen to have it, its commit then): work merged by hand leaves no word in
# forge's own files.
_SEEN = _Kept(_KEPT)
_LOOK_S = 10
_LOOKED = {}        # accepted commit -> when `look` last asked git about it


def seen_in(accepted):
    """The branch this run's work was found in, else None. It is known from when somebody looked."""
    seen = _SEEN.get(accepted, lambda: None) if commit(accepted) else None
    return seen[0] if seen else None


def _files(repo, base, tip):
    """The paths of what the run changed; None when git did not say."""
    def ask():
        code, out = _git(repo, 'diff', '--name-only', '-z', '--no-renames', base, tip, '--', '.', ':(exclude).forge')
        return None if code != 0 else frozenset(name.decode('utf-8', 'replace') for name in out.split(b'\0') if name)
    return _FILES.get((base, tip), ask)


def _find(repo, branch, head, base, accepted):
    """Whether `branch`, now at the commit `head`, has all of a run's work: the commit forge accepted, or each file that
    the run changed as it is there, which is what a merge that squashes leaves. It stays so when they change later on.
    None when git did not say."""
    has = _has(repo, head, accepted)
    if has is False and base:
        then = _SEEN.get(accepted, lambda: None)
        files = _files(repo, base, accepted)
        has = bool(then and _has(repo, head, then[1])) or bool(files) and _moved(repo, accepted, head, files) == frozenset()
    if has and branch:
        _SEEN.get(accepted, lambda: (branch, head))
    elif has is False and seen_in(accepted) == branch:
        _SEEN.drop(accepted)
    return has


def look(repo, branch, base, accepted):
    """The branch that has a run's work by now which `forge integrate` could not take into `branch`, else None: whoever
    brings it there by hand leaves no word of it. A list asks for this, so git is asked every _LOOK_S seconds at most."""
    base, accepted = commit(base), commit(accepted)
    now = time.monotonic()
    if accepted and branch and not seen_in(accepted) and now - _LOOKED.get(accepted, float('-inf')) >= _LOOK_S:
        _LOOKED[accepted] = now
        if repo and os.path.isabs(repo) and os.path.isdir(repo):
            code, out = _git(repo, 'rev-parse', '--verify', '--quiet', f'refs/heads/{branch}^{{commit}}')
            head = commit(out.decode('utf-8', 'replace').strip()) if code == 0 else None
            if head:
                _find(repo, branch, head, base, accepted)
    return seen_in(accepted)


def _changed(repo, most, *args):
    """The paths that `git status` with `args` tells, at most `most`, and how many there are; None when git did not say."""
    code, out = _git(repo, *args)
    if code != 0:
        return None
    paths, fields = [], out.split(b'\0')
    while fields:
        field = fields.pop(0)
        if len(field) < 4:
            continue
        paths.append(field[3:].decode('utf-8', 'replace'))
        if field[0] in b'RC' and fields:
            fields.pop(0)  # a renamed or copied file: its name before
    return dict(paths=paths[:most], total=len(paths))


def _dirty(repo):
    """The paths `forge integrate` would refuse on, and how many there are; None when git did not say."""
    return _changed(repo, _MAX_DIRTY, 'status', '--porcelain', '-z', '--', '.', *_OURS)


def checkout(folder):
    """What a run that starts in `folder` begins with, which is the last commit of its repository: {branch, dirty}.
    `branch` is the one that is checked out, None when none is. `dirty`, {paths, total}, is what is not committed, so that
    the run does not see it: each file by its path from the repository's top; None when git did not say, as of a folder
    that is in no repository. The program that its settings may name for a status does not run."""
    code, out = _git(folder, 'symbolic-ref', '--short', '-q', 'HEAD')
    dirty = _changed(folder, _MAX_UNCOMMITTED, '-c', 'core.fsmonitor=false', 'status', '--porcelain', '-z',
                     '--untracked-files=all', '--', ':(top)', *(ours.replace('(', '(top,', 1) for ours in _OURS))
    return dict(branch=out.decode('utf-8', 'replace').strip() or None if code == 0 else None, dirty=dirty)


def _size(repo, base, tip):
    """{files, added, removed} of what the run changed; None when git did not say."""
    def ask():
        code, out = _git(repo, 'diff', '--numstat', '-z', '--find-renames', base, tip, '--', '.', ':(exclude).forge')
        if code != 0:
            return None
        files = added = removed = 0
        fields = iter(out.split(b'\0'))
        for row in fields:
            parts = row.split(b'\t', 2)
            if len(parts) < 3:
                continue
            files += 1
            added += int(parts[0]) if parts[0].isdigit() else 0
            removed += int(parts[1]) if parts[1].isdigit() else 0
            if not parts[2]:  # a renamed file: its two names follow
                next(fields, None), next(fields, None)
        return dict(files=files, added=added, removed=removed)
    return _SIZES.get((base, tip), ask)


def _uncommitted(repo):
    """Every path of the repository that is changed and not committed, or None when git did not say."""
    code, out = _git(repo, 'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all')
    return None if code != 0 else [field[3:].decode('utf-8', 'replace') for field in out.split(b'\0') if len(field) > 3]


def _moved(repo, base, head, files):
    """Which of `files` are another thing in the commit `head` than in `base`, a commit or a tree; None when git did
    not say, as of a tree it has thrown away since."""
    def ask():
        code, out = _git(repo, 'diff', '--name-only', '-z', '--no-renames', base, head)
        return None if code != 0 else files.intersection(name.decode('utf-8', 'replace') for name in out.split(b'\0'))
    return _MOVED.get((base, head, files), ask)


def in_files(repo, files, before, reviewed):
    """RunLanding's {branch, has, dirty, others, alone} of a solo run (docs/api.md), or None when the repository is not there.

    `files` are the (old, new) paths its change touches, None when nobody wrote them down; `before` the commit it
    began on and `reviewed` the tree its review read. A file is committed when the branch has it as it was reviewed,
    or a commit has changed it since the run began."""
    if not repo or not os.path.isabs(repo) or not os.path.isdir(repo):
        return None
    code, out = _git(repo, 'rev-parse', 'HEAD', '--abbrev-ref', 'HEAD')
    lines = out.decode('utf-8', 'replace').split('\n')
    if code != 0 or len(lines) < 2 or commit(lines[0]) is None:
        return None
    head, branch = lines[0], lines[1]
    found = dict(branch=None if branch == 'HEAD' else branch, has=None, dirty=None, others=None, alone=None)
    changed = _uncommitted(repo) if files else None
    if changed is None:
        return found
    names = frozenset(path for pair in files for path in pair if path)
    before, reviewed = commit(before), commit(reviewed)
    away = _moved(repo, reviewed, head, names) if reviewed else None
    since = _moved(repo, before, head, names) if before and _has(repo, head, before) else None
    done = (frozenset() if away is None else names - away) | (since or frozenset())
    own = [path for path in changed if path in names and path not in done]
    has = None if away is None and since is None else bool(done) and not own
    return dict(found, has=has, dirty=dict(paths=own[:_MAX_OWN], total=len(own)), alone=len(own) == len(changed),
                others=sum(path not in names and not f'/{path}'.endswith(_MEMORY) for path in changed))


def _commit_hooks(repo):
    """The commit hooks the repository has, which forge's own commits leave out: as forge_commit_hooks of
    scripts/forge-artifact.sh finds them, and none where the user has forge run them."""
    code, out = _git(repo, 'rev-parse', '--git-path', 'hooks')
    if code != 0 or os.environ.get('FORGE_COMMIT_HOOKS') == 'on':
        return []
    folder = os.path.join(repo, os.fsdecode(out).rstrip('\r\n'))
    # husky puts a stand-in for every hook in .husky/_ and the repository's own beside that folder.
    own = os.path.dirname(folder) if os.path.basename(folder) == '_' else folder
    return [name for name in ('pre-commit', 'prepare-commit-msg', 'commit-msg', 'pre-merge-commit')
            if os.access(os.path.join(folder, name), os.X_OK) and os.path.isfile(os.path.join(own, name))]


def landing(repo, base, accepted):
    """RunLanding (docs/api.md): {branch, has, dirty, change, hooks}, or None when the repository is not there."""
    if not repo or not os.path.isabs(repo) or not os.path.isdir(repo):
        return None
    code, out = _git(repo, 'rev-parse', 'HEAD', '--abbrev-ref', 'HEAD')
    lines = out.decode('utf-8', 'replace').split('\n')
    if code != 0 or len(lines) < 2 or commit(lines[0]) is None:
        return None
    head, branch = lines[0], lines[1]
    base, accepted = commit(base), commit(accepted)
    branch = None if branch == 'HEAD' else branch
    has = _find(repo, branch, head, base, accepted) if accepted else None
    return dict(branch=branch, has=has, dirty=_dirty(repo),
                change=_size(repo, base, accepted) if base and accepted else None, hooks=_commit_hooks(repo))


def whole_diff(repo, base, tip):
    """({bytes, truncated, files}, None) of everything between the two commits, else (None, why there is none)."""
    base, tip = commit(base), commit(tip)
    if base is None or tip is None:
        return None, 'no task has merged yet'
    if not repo or not os.path.isdir(repo):
        return None, 'the repository is not there'

    def ask():
        # As a patch is by git's own defaults, whatever a person has set for the ones that they read themselves.
        args = ('diff', '--no-ext-diff', '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/', '--submodule=short',
                '--find-renames', base, tip, '--', '.', ':(exclude).forge')
        try:
            with subprocess.Popen(_command(repo, args), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                  stderr=subprocess.DEVNULL, env=dict(os.environ, **_ENV)) as run:
                watch = threading.Timer(_TIMEOUT_S, run.kill)
                watch.start()
                try:
                    raw = run.stdout.read(diffs.MAX_BYTES + 1)
                    cut = len(raw) > diffs.MAX_BYTES
                    if cut:
                        run.kill()
                    run.stdout.close()
                    code = run.wait()
                finally:
                    watch.cancel()
        except (OSError, ValueError, subprocess.SubprocessError):
            return None
        if code != 0 and not cut:
            return None
        if cut:
            raw = raw[:raw.rindex(b'\n') + 1] if b'\n' in raw else raw
        return diffs.parsed(raw.decode('utf-8', 'replace'), cut, len(raw))
    loaded = _DIFFS.get((base, tip), ask)
    return (loaded, None) if loaded is not None else (None, 'git could not compare the two commits')
