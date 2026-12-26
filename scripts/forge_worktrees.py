"""Which worktrees under `.forge-worktrees` are forge's, and what kind each is.

One rule for `forge runs rm` (what it may remove) and forge-ui's Worktrees screen (what it offers to
remove), so the two cannot disagree (#125).

forge-parallel.sh puts a run's worktrees in `<checkout>/../.forge-worktrees/<run id>/`. Where this user cannot make a
folder there they go into forge's own data folder, `worktrees/<project>-<key>/.forge-worktrees/<run id>/`: a dev container
mounts the project in `/workspaces`, which is root's. Both are derived from the checkout (wt_roots), never read from the
run's `wt_root` file. A worktree there is the run's when:

  task         it has the branch forge/<run id>/<task> checked out, for a task of the run
  integration  it has the branch forge/<run id>-integration checked out
  candidate    it is detached, directly in the run's folder, and named `_candidate-<n>` (integrate's
               scratch worktree, left behind when integrate stopped) or `_group-<group id>` (what the review
               of a group reads: there until the group has merged)
  attribute    it is detached, directly in the run's folder, and named `_attribute` or
               `_attribute-<n>` (the culprit search's scratch worktree), and no task has that name

Anything else there, and any worktree of the run's branches outside these folders, is not forge's.

CLI, for forge-lib-plans.sh:
  forge_worktrees.py own <checkout> <run id>    the run's folder in forge's data folder where its worktrees belong there,
                                                nothing where they stand beside the project
"""
from __future__ import annotations

import errno
import os
import re
import sys

FOLDER = '.forge-worktrees'
RUN_ID = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,127}')
_SCRATCH = (('candidate', re.compile(r'_candidate-[0-9]+|_group-[a-z0-9][a-z0-9-]*')),
            ('attribute', re.compile(r'_attribute(?:-[0-9]+)?')))
KINDS = ('task', 'integration', 'candidate', 'attribute')


def contains(parent, child):
    """True when `child` is `parent` or inside it (both real paths)."""
    parent, child = os.path.normcase(parent).rstrip(os.sep), os.path.normcase(child)     # Windows: one case, one slash
    return (child.rstrip(os.sep) + os.sep).startswith(parent + os.sep)


def folders(repo):
    """(beside, own): the two folders that can hold the worktrees of this project's runs, one folder for each run in them.
    `beside` is shared with the projects around it; `own`, in forge's data folder, is this project's alone."""
    scripts = os.path.dirname(os.path.abspath(__file__))
    if scripts not in sys.path:
        sys.path.insert(0, scripts)
    import forge_registry
    name = re.sub(r'[^A-Za-z0-9._-]+', '-', os.path.basename(os.path.realpath(repo))).strip('-._')[:40].rstrip('-._') or 'repo'
    return (os.path.join(os.path.normpath(os.path.join(repo, '..')), FOLDER),
            os.path.join(forge_registry.data_home(), 'worktrees', '%s-%s' % (name, forge_registry.repo_key(repo)[:8]), FOLDER))


def wt_roots(repo, run_id):
    """The two folders where the worktrees of this run can stand, whether they are there or not: (beside, own)."""
    return tuple(os.path.realpath(os.path.join(folder, run_id)) for folder in folders(repo))


def wt_root(repo, run_id):
    """The one of them where the run's worktrees are. The own one goes first: beside the project, a run of the project next
    to it can have the same name."""
    beside, own = wt_roots(repo, run_id)
    return own if os.path.isdir(own) else beside


def wt_root_to_use(repo, run_id):
    """Where the run makes its worktrees: it stays where it has some, and else goes beside the project if it may."""
    root = wt_root(repo, run_id)
    return root if os.path.isdir(root) or _takes_folders(os.path.dirname(root)) else wt_roots(repo, run_id)[1]


def _takes_folders(folder):
    """Whether this user can make folders in `folder`, which need not be there yet. A try tells it for a read-only disk, an
    access list and a sandbox too, which the permission bits do not."""
    while not os.path.isdir(folder):
        if os.path.lexists(folder) or os.path.dirname(folder) == folder:
            return False
        folder = os.path.dirname(folder)
    probe = os.path.join(folder, '.forge-%d' % os.getpid())
    try:
        os.mkdir(probe)
        os.rmdir(probe)
    except OSError as error:
        return error.errno not in (errno.EACCES, errno.EPERM, errno.EROFS)
    return True


def owner(path, branch, run_id, tasks, root):
    """The kind of forge worktree at `path` (one of KINDS), or None when it is not the run's.

    `branch` is the full ref git lists (refs/heads/...), or None for a detached worktree; `tasks` the run's
    task ids; `root` the run's worktree folder, or both that it can have (`wt_roots`).
    """
    real = os.path.realpath(path)
    root = next((r for r in ((root,) if isinstance(root, str) else root) if real != r and contains(r, real)), None)
    if root is None:
        return None
    if branch == 'refs/heads/forge/%s-integration' % run_id:
        return 'integration'
    prefix = 'refs/heads/forge/%s/' % run_id
    if isinstance(branch, str) and branch.startswith(prefix) and branch[len(prefix):] in set(tasks):
        return 'task'
    name = os.path.basename(real)
    if branch is None and os.path.dirname(real) == root and name not in set(tasks):
        for kind, pattern in _SCRATCH:
            if pattern.fullmatch(name):
                return kind
    return None


def listed(git, repo):
    """(git's exit code, the worktrees of this repository as parse_porcelain has them). `git(repo, *words)` answers with its exit
    code and what it wrote. A git before 2.36, such as Ubuntu 22.04's, does not know -z here and says 129."""
    code, out = git(repo, 'worktree', 'list', '--porcelain', '-z')
    z = code != 129
    if not z:
        code, out = git(repo, 'worktree', 'list', '--porcelain')
    return code, parse_porcelain(out, z=z) if code == 0 else []


def parse_porcelain(out, z=True):
    """`git worktree list --porcelain [-z]` output (text) as a list of dicts:
    {path, head, branch (full ref or None), detached, bare, locked (reason or None), prunable (reason or None)}.

    `locked` and `prunable` are '' when git gave no reason. With `z` a path may hold a newline; without it
    such a path is split and its record is malformed, so that output is only for a git too old for -z.
    """
    found, current = [], None
    fields = out.split('\0') if z else out.split('\n')
    for field in fields:
        if not field:
            current = None
            continue
        key, _, value = field.partition(' ')
        if key == 'worktree':
            current = dict(path=value, head=None, branch=None, detached=False, bare=False, locked=None, prunable=None)
            found.append(current)
        elif current is None:
            continue
        elif key == 'HEAD':
            current['head'] = value
        elif key == 'branch':
            current['branch'] = value
        elif key in ('detached', 'bare'):
            current[key] = True
        elif key in ('locked', 'prunable'):
            current[key] = value
    return found


if __name__ == '__main__':
    if len(sys.argv) != 4 or sys.argv[1] != 'own':
        sys.exit(__doc__)
    if wt_root_to_use(*sys.argv[2:]) == wt_roots(*sys.argv[2:])[1]:
        sys.stdout.write(wt_roots(*sys.argv[2:])[1].replace(os.sep, '/'))
