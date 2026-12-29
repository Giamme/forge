"""Where a finished run's work goes: the branch it would be taken into now, and the whole of what it changed.

`forge integrate` merges a run into the branch that is checked out in the run's repository, and refuses while that
has changes nobody committed. A solo run works in the user's own files, and its change is theirs to commit. All of
this can change under a run that lies still, so these answers are read from git when they are asked for and stand in
no run summary. The one thing that the run list goes by, which runs a branch has already, it asks for all the runs of a
repository at once, and only when a branch moved (taken_into)."""
import os
import subprocess
import threading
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
_LIST_TIMEOUT_S = 5     # the run list waits for git no longer than this
_MAX_LOOKED_UP = 500    # commits in one question: Windows takes a command of 32,767 characters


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


_HAS, _FILES, _SIZES = _Kept(_KEPT), _Kept(_KEPT), _Kept(_KEPT)
_MOVED, _COUNTS = _Kept(_KEPT), _Kept(_KEPT)
_DIFFS, _BRINGS = _Kept(8), _Kept(8)    # these can be long


def _command(repo, args):
    return ['git', '--no-optional-locks', '-C', repo, *args]


_ENV = dict(GIT_TERMINAL_PROMPT='0', LC_ALL='C')


def _git(repo, *args, timeout=_TIMEOUT_S):
    """(exit code, stdout) of `git -C repo args`; (None, b'') when git could not run or took too long."""
    try:
        done = subprocess.run(_command(repo, args), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, timeout=timeout, check=False, env=dict(os.environ, **_ENV))
    except (OSError, ValueError, subprocess.SubprocessError):
        return None, b''
    return done.returncode, done.stdout


def commit(value):
    """`value` when it is a commit's whole name, else None: what goes to git as an argument is never anything else."""
    return value if isinstance(value, str) and len(value) in (40, 64) and _COMMIT.issuperset(value) else None


def _commit_of(repo, ref):
    """The commit that a branch is at, None when it is not there."""
    _, out = _git(repo, 'rev-parse', '--verify', '-q', ref)
    return commit(out.decode('utf-8', 'replace').strip())


def _has(repo, head, accepted):
    def ask():
        code, _ = _git(repo, 'merge-base', '--is-ancestor', accepted, head)
        return {0: True, 1: False}.get(code)
    return _HAS.get((head, accepted), ask)


_OWN, _THEIRS = 'refs/heads/', 'refs/remotes/'     # the user's branches, and those of a server as git last fetched them

# accepted commit -> the branch that was seen to have it: work merged by hand, or through a pull request, leaves no word
# in forge's own files.
_SEEN = _Kept(10000)
# accepted commit -> the branch's commit that had each file of the run as the run left it: a merge that squashes leaves
# nothing else to know it by.
_SQUASHED = _Kept(_KEPT)


def _seen_in(accepted):
    return _SEEN.get(accepted, lambda: None) or ''


def seen(accepted):
    """RunSummary's `landed` of a run whose work was found in a branch, else None. It is known from when git was asked."""
    ref = _seen_in(accepted) if commit(accepted) else None
    return _landed(ref) if ref else None


def _saw(accepted, ref):
    """Keep that a branch has this commit; the user's own one counts for more than a server's. Every run is in its own
    branch, which a person may check out to try it, and push for a pull request."""
    if '/forge/' in ref and ref.endswith('-integration'):
        return
    if ref.startswith(_OWN) and _seen_in(accepted).startswith(_THEIRS):
        _SEEN.drop(accepted)
    _SEEN.get(accepted, lambda: ref)


def _landed(ref):
    """RunSummary's `landed` of a run whose work is in this branch."""
    if ref.startswith(_OWN):
        return dict(branch=ref[len(_OWN):], at=None)
    return dict(branch=ref[len(_THEIRS):], at=None, remote=True)


def _line(*parts):
    """The first line of one of git's own files, '' when it cannot be read."""
    try:
        with open(os.path.join(*parts), encoding='utf-8', errors='replace') as stream:
            return stream.readline().strip()
    except (OSError, ValueError):
        return ''


def _signed(*parts):
    """What tells one of git's own files from what it was, None when it is not there. Git writes each of them anew."""
    try:
        info = os.stat(os.path.join(*parts))
    except (OSError, ValueError):
        return None
    return info.st_mtime_ns, info.st_size, info.st_ino


def _folders(repo):
    """(where git keeps HEAD, where it keeps the branches) of the checkout that `repo` is in, or None when it is in none.
    They are two folders in a linked worktree."""
    top = os.path.abspath(repo)
    while not os.path.lexists(os.path.join(top, '.git')):
        if os.path.dirname(top) == top:
            return None
        top = os.path.dirname(top)
    own = os.path.join(top, '.git')
    if not os.path.isdir(own):      # a file that names the folder
        own = os.path.join(top, _line(own).partition('gitdir:')[2].strip())
    return own, os.path.join(own, _line(own, 'commondir'))


# repository -> (git's own table of its branches, the branch that is checked out)
_HEADS = {}


def _checked_out(repo, own):
    """The branch that is checked out, or None when none is."""
    head = _line(own, 'HEAD').partition('ref: refs/heads/')[2]
    if head != '.invalid':
        return head or None
    # So the file reads where git keeps its branches in tables (reftable).
    at, kept = _signed(own, 'reftable', 'tables.list'), _HEADS.get(repo)
    if kept is None or kept[0] != at:
        _, out = _git(repo, 'symbolic-ref', '--short', '-q', 'HEAD', timeout=_LIST_TIMEOUT_S)
        kept = _HEADS[repo] = at, out.decode('utf-8', 'replace').strip() or None
    return kept[1]


# (repository, branch) -> (what git's settings were, the branch of a server that it follows)
_FOLLOWED = {}


def _follows(repo, common, branch):
    """The branch of a server that a branch of the user's follows, as refs/remotes/origin/main; '' when it follows none."""
    at, kept = _signed(common, 'config'), _FOLLOWED.get((repo, branch))
    if kept is None or kept[0] != at:
        _, out = _git(repo, 'for-each-ref', '--format=%(upstream)', _OWN + branch, timeout=_LIST_TIMEOUT_S)
        ref = out.decode('utf-8', 'replace').strip()
        kept = _FOLLOWED[repo, branch] = at, ref if ref.startswith(_THEIRS) else ''
    return kept[1]


def _tables(common):
    """What tells the files that git keeps several branches in from what they were."""
    return [_signed(common, 'packed-refs'), _signed(common, 'reftable', 'tables.list')]


# (repository, branch) -> (what git's files of it were, the commits that git was asked about then)
_LOOKED = {}


def _look_in(repo, ref, commits, at):
    """Bring _SEEN up to date with what the branch `ref` has of `commits`. `at` changes when the branch moves."""
    kept = _LOOKED.get((repo, ref))
    looked = kept[1] if kept is not None and kept[0] == at else frozenset()
    new = [one for one in commits if one not in looked][:_MAX_LOOKED_UP]
    if not new:
        return
    _LOOKED[repo, ref] = at, looked.union(new)
    # One answer for all of them: "<commit> main~3^2", or "<commit> undefined". One that git threw away has no line.
    code, out = _git(repo, 'name-rev', f'--refs={ref}', *new, timeout=_LIST_TIMEOUT_S)
    if code != 0:
        return
    named = dict(line.split(' ', 1) for line in out.decode('utf-8', 'replace').splitlines() if ' ' in line)
    for one in new:
        if named.get(one, 'undefined') != 'undefined':
            _saw(one, ref)
        elif _seen_in(one) == ref:
            # name-rev goes by the commits' dates, so where a clock was wrong it may miss one that is there.
            there = _SQUASHED.get(one, lambda: None) or one
            if _git(repo, 'merge-base', '--is-ancestor', there, ref, timeout=_LIST_TIMEOUT_S)[0]:
                _SEEN.drop(one)


def taken_into(repo, runs):
    """{accepted commit: RunSummary's `landed`} for those that a branch has, of `runs`, {accepted commit: the branch its
    run began on, or None}. A commit is looked for in the branch of the user's that it was seen in; where it is in none, in
    the one its run began on and in the one that is checked out; and then in those of a server that these follow, for a
    pull request that was merged there is in origin/main, once git fetched it, before it is in the user's own."""
    folders = _folders(repo) if os.path.isabs(repo) and os.path.isdir(repo) else None
    if folders is None:
        return {}
    own, common = folders
    tables = _tables(common)
    head = _checked_out(repo, own)

    def look_for(places):
        by_ref = {}
        for one, refs in places.items():
            for ref in dict.fromkeys(refs):
                by_ref.setdefault(ref, []).append(one)
        for ref, those in by_ref.items():
            _look_in(repo, ref, those, [*tables, _signed(common, *ref.split('/'))])

    def near(one):
        return [branch for branch in (runs[one], head) if branch]

    def own(one):
        return [_OWN + branch for branch in near(one)]

    seen = {one for one in runs if _seen_in(one).startswith(_OWN)}
    look_for({one: [_seen_in(one)] if one in seen else own(one) for one in runs})
    look_for({one: own(one) for one in seen if not _seen_in(one)})    # the branch that had it has it no more
    look_for({one: filter(None, [_seen_in(one), *(_follows(repo, common, branch) for branch in near(one))])
              for one in runs if not _seen_in(one).startswith(_OWN)})
    return {one: _landed(_seen_in(one)) for one in runs if _seen_in(one)}


def _files(repo, base, tip):
    """The paths of what the run changed; None when git did not say."""
    def ask():
        code, out = _git(repo, 'diff', '--name-only', '-z', '--no-renames', base, tip, '--', '.', ':(exclude).forge')
        return None if code != 0 else frozenset(name.decode('utf-8', 'replace') for name in out.split(b'\0') if name)
    return _FILES.get((base, tip), ask)


def _find(repo, ref, head, base, accepted):
    """Whether the branch `ref` (None: none is checked out), now at the commit `head`, has all of a run's work: the commit
    forge accepted, or each file that the run changed as it is there, which is what a merge that squashes leaves. It stays
    so when they change later on. None when git did not say."""
    has, then = _has(repo, head, accepted), _SQUASHED.get(accepted, lambda: None)
    if has is False and then and _has(repo, head, then):
        has = True
    elif has is False and base:
        files = _files(repo, base, accepted)
        if files and _moved(repo, accepted, head, files) == frozenset():
            has = True
            _SQUASHED.drop(accepted)
            _SQUASHED.get(accepted, lambda: head)
    if has and ref:
        _saw(accepted, ref)
    elif has is False and ref and _seen_in(accepted) == ref:
        _SEEN.drop(accepted)
    return has


def squashed_into(repo, branch, base, accepted):
    """RunSummary's `landed` of a run that `forge integrate` could not take into `branch`, once somebody brought it there in
    a commit of its own, else None: taken_into does not know such a one. Git is asked again when the branch moved."""
    base, accepted, ref = commit(base), commit(accepted), _OWN + (branch or '')
    folders = _folders(repo) if repo and os.path.isabs(repo) and os.path.isdir(repo) else None
    if not accepted or not branch or folders is None:
        return None
    at = [*_tables(folders[1]), _signed(folders[1], *ref.split('/'))]
    if _LOOKED.get((repo, ref, accepted)) != at:
        _LOOKED[repo, ref, accepted] = at
        head = _commit_of(repo, ref)
        if head:
            _find(repo, ref, head, base, accepted)
    return seen(accepted)


def _remote(repo, branch, head):
    """({branch, behind, ahead}, newest commit) of the branch of a server that `branch` follows, as git last fetched it:
    how many commits the commit `head` lacks of it, and how many it has beside it. (None, None) when it follows none, or
    git did not say."""
    folders = _folders(repo) if branch and head else None
    ref = folders and _follows(repo, folders[1], branch)
    theirs = ref and _commit_of(repo, ref)

    def ask():
        code, out = _git(repo, 'rev-list', '--left-right', '--count', f'{head}...{theirs}')
        return tuple(map(int, out.split())) if code == 0 else None
    counts = _COUNTS.get((head, theirs), ask) if theirs else None
    if counts is None:
        return None, None
    return dict(branch=ref[len(_THEIRS):], behind=counts[1], ahead=counts[0]), theirs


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


def _dirty(repo, head, accepted):
    """The paths `forge integrate` would refuse on, and how many there are (user_tree_in_the_way there): what nobody
    committed of the files that git tracks, else the user's new files that the run brings too, which `new` says. None
    when git did not say."""
    found = _changed(repo, _MAX_DIRTY, 'status', '--porcelain', '-z', '--untracked-files=no', '--', '.', *_OURS)
    if not accepted or found is None or found['total']:
        return found

    def ask():
        code, out = _git(repo, 'diff', '--name-only', '-z', '--no-renames', '--diff-filter=A', head, accepted)
        return None if code != 0 else [name.decode('utf-8', 'replace') for name in out.split(b'\0') if name]
    brings = _BRINGS.get((head, accepted), ask)
    there = [path for path in brings or () if os.path.lexists(os.path.join(repo, path))]
    return dict(paths=there[:_MAX_DIRTY], total=len(there), new=True) if there else found


def checkout(folder, files=True, needs=None):
    """What a run that starts in `folder` begins with, which is the last commit of its repository: {branch, dirty, remote,
    lacks}.

    `branch` is the one that is checked out, None when none is. `dirty`, {paths, total}, is what is not committed, so that
    the run does not see it: each file by its path from the repository's top; None when git did not say, as of a folder
    that is in no repository, and without `files`. The program that its settings may name for a status does not run.
    `remote`, {branch, behind, ahead}, is the branch of a server that it follows, as git last fetched it: how many of its
    commits are not here, and how many are here alone; None when it follows none. `lacks` is whether the commit `needs` is
    not here; None without it, and when there is no commit yet."""
    code, out = _git(folder, 'symbolic-ref', '--short', '-q', 'HEAD')
    branch = out.decode('utf-8', 'replace').strip() or None if code == 0 else None
    dirty = _changed(folder, _MAX_UNCOMMITTED, '-c', 'core.fsmonitor=false', 'status', '--porcelain', '-z',
                     '--untracked-files=all', '--', ':(top)', *(ours.replace('(', '(top,', 1) for ours in _OURS)) if files else None
    head = _commit_of(folder, 'HEAD')
    remote, _ = _remote(folder, branch, head)
    # Git says 1 of a commit that is elsewhere, and 128 of one that it does not know, as it was not fetched yet.
    lacks = _git(folder, 'merge-base', '--is-ancestor', needs, head)[0] if head and commit(needs) else None
    return dict(branch=branch, dirty=dirty, remote=remote, lacks=None if lacks is None else lacks != 0)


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
    """RunLanding (docs/api.md): {branch, has, remote, dirty, change, hooks}, or None when the repository is not there."""
    if not repo or not os.path.isabs(repo) or not os.path.isdir(repo):
        return None
    code, out = _git(repo, 'rev-parse', 'HEAD', '--abbrev-ref', 'HEAD')
    lines = out.decode('utf-8', 'replace').split('\n')
    if code != 0 or len(lines) < 2 or commit(lines[0]) is None:
        return None
    head, branch = lines[0], lines[1]
    base, accepted = commit(base), commit(accepted)
    branch = None if branch == 'HEAD' else branch
    has = _find(repo, branch and _OWN + branch, head, base, accepted) if accepted else None
    remote, theirs = _remote(repo, branch, head) if has is False else (None, None)
    if theirs and not _find(repo, _THEIRS + remote['branch'], theirs, base, accepted):
        remote = None
    return dict(branch=branch, has=has, remote=remote, dirty=_dirty(repo, head, None if has else accepted),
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
