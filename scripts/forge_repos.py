#!/usr/bin/env python3
"""The repositories of a run that works in several of them.

A plan made with one `--repo` has nothing of what is below and is what it always was. One made with more has:

  repos.tsv                 name<TAB>path, a line for each repository. The first is the plan's own `repo`: its planner starts there.
  tasks/<id>/repo.name      the repository that the task changes, by its name in repos.tsv; the first one where the file is missing.
                            A task changes one repository, and `files` in tasks.tsv is relative to that one.
  repos/<name>/             what the run keeps of a repository beside the first, under the names it has in a plan directory: `repo`,
                            `repo.identity`, `run_id`, `wt_root`, `integration.base`, `accepted.integration`, `integrated`,
                            `setup_cmd`, `verify_cmd`, `verify.d/`, `tasks/_integration/`. Its "home": what reads one of these from a
                            plan directory reads it there as well. The first repository's home is the plan directory.
  repos/<name>/verification.*   what the checks said in that repository, the first one's too, and `integrated`, once its work is in
                            the person's branch there. The plan's own verification.* and `integrated` say it of all of them together:
                            PASS only where each one passed, and `integrated` once each one that has work of the run took it in.

Each repository gets the branches that a run has in its own: forge/<run>-integration and forge/<run>/<task>. The worktrees of the
first one stand where every run's do, and those of another one in a folder of that: `<wt_root>/_repo-<name>/`.

A repository is one here when it is one to git: folders of the same repository are the same one, and the run works in the whole of it.
Two checkouts of one repository are refused, for the run's branches would be the same ones in both.

CLI, for the shell scripts (exit 2 with the reason on stderr where the answer is no):
  forge_repos.py set <plan> <folder>...    makes these the plan's repositories
  forge_repos.py names <folder>...         name<TAB>path for each repository that these folders are in, as `set` would have them
  forge_repos.py check <plan>              every task names one of them; writes tasks/<id>/repo.name where it is missing
  forge_repos.py links <plan> <name>       folder<TAB>name for each repository of the run that stands beside this one on the disk
  forge_repos.py join <plan> [<folder>]    writes the plan's verification.* from those of its repositories; prints the status. With a
                                           folder (of an integrate) both are there: <folder>/repos/<name>/ and <folder>/
  forge_repos.py whole <plan>              reads name<TAB>base<TAB>tip lines (what follows is not read), and puts the repositories together as one, each in a
                                           folder of its name, for a review that reads all of a run: prints git-dir<TAB>base<TAB>tip
"""
from __future__ import annotations

import os
import posixpath
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import NamedTuple

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_git  # noqa: E402
import forge_posix  # noqa: E402

FILE = 'repos.tsv'
FOLDER = 'repos'
TASK_FILE = 'repo.name'
NAME = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,47}')
MOST = 12       # repositories in one run: a bound for what is read from a file, far over what a person would plan together
OWN = ('repo.identity', 'setup_cmd', 'no_memory')      # what a person chose, or forge found, for one repository of the run
TREE = '_repo-'      # the folder of a further repository's worktrees in the run's own; no task id begins with an underscore

# What a repository's checks said, from what stands in the way most to what does least. A repository without a word is not
# in the list: nothing merged there, so there was nothing to check.
WORST = ('FAIL', 'INTERRUPTED', 'STALE', 'UNVERIFIED', 'PASS')


class Refused(Exception):
    """A choice of repositories that a run cannot work in (exit 2)."""


class NotOne(Refused):
    """A folder that git knows no repository in, or that it will not read."""


class Repo(NamedTuple):
    name: str           # '' for the one repository of an ordinary plan
    path: str           # the checkout, as the plan has it
    home: Path          # where the run's state of it is
    results: Path       # where what came of it is: what its checks said, and how it landed

    @property
    def label(self) -> str:
        return self.name or os.path.basename(self.path.rstrip('/\\')) or self.path


def _line(path) -> str:
    if not os.path.isfile(path):        # a pipe of that name would never answer
        return ''
    try:
        with open(path, encoding='utf-8', errors='replace') as handle:
            return handle.readline(1 << 16).strip()
    except OSError:
        return ''


def several(plan) -> bool:
    return len(_listed(plan)) > 1


def parsed(text) -> list[tuple[str, str]]:
    """(name, path) of each line of a repos.tsv that says something that can be used."""
    found, seen = [], set()
    for line in text.splitlines():
        name, tab, path = line.partition('\t')
        if not tab or not NAME.fullmatch(name) or not path.strip() or name.casefold() in seen:
            continue
        seen.add(name.casefold())
        found.append((name, forge_posix.host_path(path.strip())))
    return found[:MOST]


def _listed(plan) -> list[tuple[str, str]]:
    file = Path(plan) / FILE
    return parsed(_text(file)) if file.is_file() else []


def all_of(plan) -> list[Repo]:
    """The repositories of a plan, the first one first. One, without a name, for an ordinary plan."""
    plan = Path(plan)
    listed = _listed(plan)
    if len(listed) < 2:
        return [Repo('', forge_posix.host_path(_line(plan / 'repo')), plan, plan)]
    return [Repo(name, path, plan / FOLDER / name if at else plan, plan / FOLDER / name) for at, (name, path) in enumerate(listed)]


def shown(plan) -> list[dict]:
    """{name, path} of each repository, for a program that shows the run; nothing where it works in one."""
    listed = _listed(plan)
    return [dict(name=name, path=path) for name, path in listed] if len(listed) > 1 else []


def task_name(plan, task) -> str:
    """The name of the repository that a task changes; '' in an ordinary plan."""
    repos = all_of(plan)
    said = _line(Path(plan) / 'tasks' / str(task) / TASK_FILE) if len(repos) > 1 else ''
    return next((repo.name for repo in repos if repo.name == said), repos[0].name)


def of_task(plan, task) -> Repo:
    repos = all_of(plan)
    said = _line(Path(plan) / 'tasks' / str(task) / TASK_FILE) if len(repos) > 1 else ''
    return next((repo for repo in repos if repo.name == said), repos[0])


def spelled(name, path) -> str:
    """A path of a repository as a name in the whole run: of the api, src/a.ts is api/src/a.ts and `.` is api."""
    if not name:
        return path
    path = path[2:] if path.startswith('./') else path
    path = path.rstrip('/')
    return name if path in ('', '.') else f'{name}/{path}'


def files(plan, task, listed) -> str:
    """The files of a task (a comma list) as names in the whole run, so that two tasks never share one across repositories: what
    repos_files says in the shell. An ordinary plan's are as the task has them."""
    name = task_name(plan, task)
    if not name or listed == '-':
        return listed
    return ','.join(spelled(name, one) for one in listed.replace(',', ' ').split())


def named(plan, name) -> Repo | None:
    return next((repo for repo in all_of(plan) if repo.name == (name or '')), None)


def of_path(plan, path) -> Repo | None:
    """The one that has this path, however it is written."""
    real = os.path.normcase(os.path.realpath(path))
    return next((repo for repo in all_of(plan) if repo.path and os.path.normcase(os.path.realpath(repo.path)) == real), None)


# --- in the person's branches ------------------------------------------------------------------------------------------------------

def taken_in(repo) -> dict | None:
    """What `integrate` recorded of the last time that this repository's branch took in all that the run accepted there: target,
    branch, commit, at and more, each a text. None where it did not, or where more was accepted since."""
    told = dict(line.split('=', 1) for line in (_text(repo.results / 'integrated') if (repo.results / 'integrated').is_file() else '')
                .splitlines() if '=' in line)
    return told if told.get('target') and told['target'] == _line(repo.home / 'accepted.integration') else None


def changed(repo) -> bool:
    """Whether work of the run was accepted in this repository. One of several may have none, and there is nothing to take in there."""
    accepted = _line(repo.home / 'accepted.integration')
    return bool(accepted) and accepted != _line(repo.home / 'integration.base')


def landed(plan) -> list[tuple[Repo, dict]]:
    """(repository, its record) for each one that took in the run's work, once all that have work of it did; else nothing: a run in
    several repositories is in none of the person's branches or in all of them."""
    repos = all_of(plan)
    if len(repos) > 1:
        repos = [repo for repo in repos if changed(repo)]
    took = [(repo, taken_in(repo)) for repo in repos]
    return took if took and all(record for _repo, record in took) else []


def reviewed(plan, meta) -> tuple[str, str]:
    """(where the run is now, where it was when a review of the whole of it was made), for a run in several repositories: the accepted
    commit of each, as one text. `meta` is what the review's review.meta says, by name. The review is outdated where they differ."""
    repos = all_of(plan)
    return (' '.join(f'{repo.name}={_line(repo.home / "accepted.integration")}' for repo in repos),
            ' '.join(f'{repo.name}={meta.get("integration." + repo.name) or ""}' for repo in repos))


# --- a path that an agent names ----------------------------------------------------------------------------------------------------

OTHERS = 'others.tsv'       # tasks/<id>/: name<TAB>commit, what the task's last review found in each of the run's other repositories


def run_of(plan) -> tuple[Path, str | None]:
    """(the plan that has the run's repositories, the one that `plan` works in). The plan itself and None, but for the subtasks of a
    split task: theirs is an ordinary plan (<plan>/tasks/<id>/sub), and the run is the plan above it. As repos_where in the shell."""
    plan = at = Path(plan)
    while not several(at) and at.name == 'sub' and at.parent.parent.name == 'tasks':
        task, at = at.parent.name, at.parent.parent.parent
        if several(at):
            return at, task_name(at, task)
    return plan, None


def paths(plan) -> list[str]:
    """The folder of each repository of the run, whichever of its plans this is."""
    return [repo.path for repo in all_of(run_of(plan)[0]) if repo.path]


def own(plan, task) -> str:
    """The name that the repository of a task has in the run; '' in a run of one."""
    run, name = run_of(plan)
    return name if name is not None else task_name(run, task)


def locate(plan, task, path) -> tuple[str, str]:
    """(the repository that a path is in, the path there), for a path that an agent at work on this task names; ('', path) in a run of
    one. A file of its own it names from the top of that one. One of another it names with that one's name in front, as it was told
    to (capsule_repos in forge-parallel.sh), or the way it got there: ../api/src/a.ts, or the whole path."""
    path = str(path)
    run, mine = run_of(plan)
    if not several(run):
        return '', path
    mine = task_name(run, task) if mine is None else mine
    repos = all_of(run)
    plain = posixpath.normpath(path.replace('\\', '/'))
    if posixpath.isabs(plain) or re.match('[A-Za-z]:/', plain):
        for repo in repos:
            for root in (os.path.join(_line(repo.home / 'wt_root'), '_integration'), repo.path):
                root = root.replace('\\', '/').rstrip('/')
                if os.path.normcase(plain).startswith(os.path.normcase(root + '/')):
                    return repo.name, plain[len(root) + 1:]
        return mine, path
    names, up = {repo.name: repo.name for repo in repos}, plain.startswith('../')
    if up:
        names.update(beside(run, mine))
    first, _, rest = (plain[3:] if up else plain).partition('/')
    if first not in names:
        return mine, path
    if not up:      # a folder of that name in its own repository is what it means
        home = of_task(plan, task).home
        here = os.path.join(_line(home / 'wt_root'), str(task))
        if os.path.exists(os.path.join(here if os.path.isdir(here) else _line(home / 'repo'), first)):
            return mine, path
    return names[first], rest or '.'


def placed(plan, path) -> tuple[str, str]:
    """(the repository, the path there) of a path that the review of the whole run names: it begins with the repository's name. One
    that does not is of the first."""
    repos, plain = all_of(plan), posixpath.normpath(str(path).replace('\\', '/'))
    if len(repos) < 2:
        return '', str(path)
    first, _, rest = plain.partition('/')
    return (first, rest or '.') if any(repo.name == first for repo in repos) else (repos[0].name, str(path))


def told(plan, task, path) -> str:
    """The path as this task's agents are to name it: its own repository's from the top, another one's with the name in front."""
    name, inside = locate(plan, task, path)
    return spelled(name, inside) if name and name != own(plan, task) else inside


def tree(root, name, first=False) -> str:
    """The folder of a repository's worktrees, in the folder of the run's."""
    return str(root) if first or not name else os.path.join(str(root), TREE + name)


# --- choosing them ---------------------------------------------------------------------------------------------------------------

def _git(folder, *words) -> str:
    done = subprocess.run(forge_git.command('-C', folder, *words), capture_output=True, text=True, encoding='utf-8', errors='replace',
                          stdin=subprocess.DEVNULL)
    return done.stdout.strip() if done.returncode == 0 else ''


def _same(one: str, other: str) -> bool:
    return os.path.normcase(os.path.realpath(one)) == os.path.normcase(os.path.realpath(other))


def _plain(text: str) -> str:
    return re.sub(r'[^A-Za-z0-9._-]+', '-', text).strip('-._')[:40].rstrip('-._') or 'repo'


def top_of(folder: str) -> tuple[str, str]:
    """(the top folder of the checkout, git's own folder for the repository), both real paths."""
    top, common = _git(folder, 'rev-parse', '--show-toplevel'), _git(folder, 'rev-parse', '--git-common-dir')
    if not top or not common:
        raise NotOne(f"'{folder}' is not a git repository with files checked out")
    return os.path.realpath(top), os.path.realpath(os.path.join(folder, common))


def choose(folders) -> tuple[list[tuple[str, str]], list[str]]:
    """The (name, path) of the repositories that these folders are in, and what to tell about it."""
    kept, notes = [], []        # kept: [path as it was given, top folder, git's folder]
    for folder in folders:
        folder = os.path.abspath(folder)
        if not os.path.isdir(folder):
            raise Refused(f"--repo '{folder}' is not a directory")
        top, common = top_of(folder)
        for one in kept:
            if not _same(one[2], common):
                continue
            if not _same(one[1], top):
                raise Refused(f"'{one[1]}' and '{top}' are two checkouts of one repository, and the run's branches would be the same "
                              'ones in both: name one of them')
            if not _same(one[0], folder):
                notes.append(f"'{one[0]}' and '{folder}' are in one repository: the run works in the whole of it, '{top}'")
                one[0] = forge_posix.host_path(top)
            break
        else:
            kept.append([forge_posix.host_path(folder), top, common])
    kinds = {_git(one[0], 'rev-parse', '--show-object-format') or 'sha1' for one in kept}
    if len(kinds) > 1:      # one repository names its commits with SHA-1 and another with SHA-256: no review could read both as one
        raise Refused('these repositories do not name their commits in the same way (' + ' and '.join(sorted(kinds))
                      + '), and git cannot put them side by side for the review of the whole run')
    if len(kept) > MOST:
        raise Refused(f'a run works in {MOST} repositories at most, and these are {len(kept)}')
    names = [_plain(os.path.basename(one[0].rstrip('/\\'))) for one in kept]
    if len({name.casefold() for name in names}) < len(names):       # ~/shop/api and ~/blog/api: shop-api and blog-api
        folded = [name.casefold() for name in names]
        names = [_plain(os.path.basename(os.path.dirname(one[0].rstrip('/\\'))) + '-' + name) if folded.count(name.casefold()) > 1
                 else name for one, name in zip(kept, names)]
    said, unique = set(), []
    for name in names:
        n, own = 1, name
        while own.casefold() in said:
            n, own = n + 1, f'{name}-{n + 1}'
        said.add(own.casefold())
        unique.append(own)
    return [(name, one[0]) for name, one in zip(unique, kept)], notes


def _write(path: Path, text: str) -> None:
    beside = path.with_name(f'.{path.name}.{os.getpid()}.tmp')
    beside.write_bytes(text.encode('utf-8'))        # as it is: git takes the \r that Windows would add for a part of a path
    os.replace(beside, path)


def started(plan) -> bool:
    """Whether a run of this plan has made its branches in any of its repositories."""
    return any((repo.home / 'accepted.integration').is_file() for repo in all_of(plan))


def store(plan, folders) -> list[str]:
    """Makes these the plan's repositories. Returns what to tell about it."""
    plan = Path(plan)
    chosen, notes = choose(folders)
    before = [(repo.name, repo.path) for repo in all_of(plan)] if _line(plan / 'repo') else []
    one = len(chosen) == 1
    now = [('', chosen[0][1])] if one else chosen
    same = len(before) == len(now) and all(a[0] == b[0] and _same(a[1], b[1]) for a, b in zip(before, now))
    if before and not same and started(plan) and (len(before) > 1 or not one):
        raise Refused('this plan has run already in ' + ', '.join(path for _name, path in before)
                      + ': the repositories of a run stay as they are. Make a new plan for these')
    _write(plan / 'repo', now[0][1] + '\n')
    if one:
        (plan / FILE).unlink(missing_ok=True)
    else:
        _write(plan / FILE, ''.join(f'{name}\t{path}\n' for name, path in chosen))
    wanted = {name for name, _path in now[1:]}
    for folder in (plan / FOLDER).iterdir() if (plan / FOLDER).is_dir() else ():
        if not same and folder.name not in wanted and folder.is_dir() and not folder.is_symlink():
            shutil.rmtree(folder)
    for name, path in now[1:]:
        home = plan / FOLDER / name
        home.mkdir(parents=True, exist_ok=True)
        if _line(home / 'repo') and not _same(_line(home / 'repo'), path):
            (home / 'repo.identity').unlink(missing_ok=True)
        _write(home / 'repo', path + '\n')
    return notes


# --- what a plan's tasks say -------------------------------------------------------------------------------------------------------

def _rows(plan) -> list[list[str]]:
    try:
        text = (Path(plan) / 'tasks.tsv').read_text(encoding='utf-8', errors='replace')
    except OSError:
        return []
    return [line.split('\t') for line in text.splitlines() if line.strip() and not line.startswith('#')]


def beside(plan, name) -> list[tuple[str, str]]:
    """(folder name, repository's name) for each repository of the run that stands in the same folder of the disk as this one. What is
    written there as `../api` is then the api of this run (scripts/forge-lib-repos.sh makes the links)."""
    repos = all_of(plan)
    if len(repos) < 2:
        return []
    tops = {}
    for repo in repos:
        try:
            tops[repo.name] = top_of(repo.path)[0]
        except (Refused, OSError):
            continue
    if name not in tops:
        return []
    here = os.path.normcase(os.path.dirname(tops[name]))
    return [(os.path.basename(top), other) for other, top in tops.items()
            if other != name and os.path.normcase(os.path.dirname(top)) == here]


def link_names(plan) -> set[str]:
    """The names that such a link can have beside the worktrees of this run."""
    names = set()
    for repo in all_of(plan):
        names.add(os.path.basename(repo.path.rstrip('/\\')))
        try:
            names.add(os.path.basename(top_of(repo.path)[0]))
        except (Refused, OSError):
            continue
    return names


def drop_links(folder, names) -> None:
    """Takes those links out of a folder of worktrees that has nothing else left. What they lead to stays."""
    with os.scandir(folder) as listing:
        found = [entry.path for entry in listing]
    if all(os.path.basename(path) in names and forge_posix.is_link(path) for path in found):
        for path in found:
            os.unlink(path) if os.path.islink(path) else os.rmdir(path)        # a junction is taken away as an empty folder is


def check(plan) -> None:
    """Every task works in a repository of the plan. Raises Refused with all that is wrong."""
    plan = Path(plan)
    repos, wrong = all_of(plan), []
    names = [repo.name for repo in repos]
    folders = {repo.name: {folder.casefold(): other for folder, other in beside(plan, repo.name)} for repo in repos} if len(repos) > 1 else {}
    missing = []
    for row in _rows(plan):
        task = row[0]
        file = plan / 'tasks' / task / TASK_FILE
        said = _line(file)
        if len(repos) == 1:
            own = os.path.basename(repos[0].path.rstrip('/\\'))
            if said and said.casefold() != own.casefold():
                wrong.append(f"task '{task}' is for the repository '{said}' (tasks/{task}/{TASK_FILE}), and this plan works in one, "
                             f"{repos[0].path}: plan with --repo for each of them")
            continue
        if said and said not in names:
            wrong.append(f"task '{task}' is for '{said}' (tasks/{task}/{TASK_FILE}), which is no repository of this plan: "
                         + ', '.join(names))
            continue
        where = said or names[0]
        if task.casefold() in folders[where]:
            wrong.append(f"task '{task}' has the name of a repository's folder: in the worktrees of '{where}', ../{task} is the "
                         f"repository '{folders[where][task.casefold()]}'. Give the task another id")
        if not said:
            missing.append(file)
    if wrong:
        raise Refused('\n'.join(wrong))
    for file in missing:
        file.parent.mkdir(parents=True, exist_ok=True)
        _write(file, names[0] + '\n')


# --- the checks of them all ----------------------------------------------------------------------------------------------------------

def join(plan, folder=None) -> str:
    """Writes the plan's verification.* from those of its repositories and returns the status, '' where none of them has one. What an
    integrate checked is in a folder of its own, laid out in the same way."""
    repos, plan = all_of(plan), Path(folder or plan)
    if len(repos) < 2:
        return _line(plan / 'verification.status')
    if folder:
        repos = [repo._replace(results=plan / FOLDER / repo.name) for repo in repos]
    for old in plan.glob('verification.*'):
        shutil.rmtree(old, ignore_errors=True) if old.is_dir() and not old.is_symlink() else old.unlink(missing_ok=True)
    said = [(repo, _line(repo.results / 'verification.status')) for repo in repos]
    said = [(repo, word) for repo, word in said if word]
    if not said:
        return ''
    status = next((word for word in WORST if any(own == word for _repo, own in said)), said[0][1])
    first = next(repo for repo, own in said if own == status)
    for name in ('verification.exit', 'verification.stale_setup'):
        line = _line(first.results / name)
        if line:
            _write(plan / name, line + '\n')
    _write(plan / 'verification.command', ''.join(
        f'{repo.name}: {" ; ".join(_text(repo.results / "verification.command").splitlines())}\n'
        for repo, _word in said if _text(repo.results / 'verification.command').strip()) or '')
    if not _text(plan / 'verification.command'):
        (plan / 'verification.command').unlink()
    missed = [f'{repo.name}: {line}\n' for repo, _word in said for line in _text(repo.results / 'verification.coverage.txt').splitlines()]
    if missed:
        _write(plan / 'verification.coverage.txt', ''.join(missed))
    flaky = [f'{repo.name}: {_text(repo.results / "verification.flaky").strip()}\n' for repo, _word in said
             if (repo.results / 'verification.flaky').is_file()]
    if flaky:
        _write(plan / 'verification.flaky', ''.join(flaky))
    with open(plan / '.verification.log.tmp', 'wb') as log:
        for repo, word in said:
            log.write(f'== {repo.name}: {word} ==\n'.encode())
            try:
                with open(repo.results / 'verification.log', 'rb') as own:
                    shutil.copyfileobj(own, log)
            except OSError:
                pass
            log.write(b'\n')
    os.replace(plan / '.verification.log.tmp', plan / 'verification.log')
    commit = _line(repos[0].results / 'verification.commit') or _line(repos[0].home / 'accepted.integration')
    if commit:
        _write(plan / 'verification.commit', commit + '\n')
    _write(plan / 'verification.status', status + '\n')
    return status


# --- all of them as one ----------------------------------------------------------------------------------------------------------------

_WHOLE = '_all'         # in the plan's repos/, beside the folders of names, none of which begins with an underscore


def whole(plan, parts) -> tuple[str, str, str]:
    """(a repository, base, tip) for a review that reads all that a run did: a tree with each repository in a folder of its name, as it
    was and as it is, one commit each. So one diff has it all, and every path in it says whose it is. `parts` is (name, base, tip) for
    each. It borrows the objects of the others and holds two small trees for a review. The tip of an earlier review is a parent of this
    one's where each repository went on from there, so what came since can be shown."""
    plan, at = Path(plan), Path(plan) / FOLDER / _WHOLE
    sources = {repo.name: repo.path for repo in all_of(plan)}
    env = {**{key: value for key, value in os.environ.items() if not key.startswith('GIT_')},
           'GIT_AUTHOR_NAME': 'forge', 'GIT_AUTHOR_EMAIL': 'forge@local', 'GIT_AUTHOR_DATE': '@0 +0000',
           'GIT_COMMITTER_NAME': 'forge', 'GIT_COMMITTER_EMAIL': 'forge@local', 'GIT_COMMITTER_DATE': '@0 +0000'}

    def git(*words, text=''):
        done = subprocess.run(forge_git.command('-C', at, *words), input=text.encode('utf-8'), capture_output=True, env=env)
        out, err = (said.decode('utf-8', 'replace').strip() for said in (done.stdout, done.stderr))
        if done.returncode:
            raise Refused('could not put the repositories of the run together to review them: '
                          + (err.splitlines() or [f'git {words[0]} failed'])[-1])
        return out

    if not (at / 'HEAD').is_file():
        at.mkdir(parents=True, exist_ok=True)
        kind = _git(sources[parts[0][0]], 'rev-parse', '--show-object-format')
        git('init', '-q', '--bare', *(['--object-format=' + kind] if kind not in ('', 'sha1') else []))
    stores = [os.path.join(top_of(path)[1], 'objects') for path in sources.values()]
    _write(at / 'objects' / 'info' / 'alternates', ''.join(store.replace(os.sep, '/') + '\n' for store in stores))

    commits = {}
    for name, base, tip in parts:
        commits[name] = [_git(sources[name], 'rev-parse', '--verify', '--quiet', one + '^{commit}') for one in (base, tip)]
        if not all(commits[name]):
            raise Refused(f"'{base}' or '{tip}' is not a commit in {sources[name]}")

    def tree(which):
        return git('mktree', text=''.join(f'040000 tree {_git(sources[name], "rev-parse", pair[which] + "^{tree}")}\t{name}\n'
                                          for name, pair in commits.items()))

    def told(which):
        return ''.join(f'{name} {pair[which]}\n' for name, pair in commits.items())

    base = git('commit-tree', tree(0), text='base\n\n' + told(0))
    parents, words = [base], 'tip\n\n' + told(1)
    for old in git('for-each-ref', '--format=%(objectname)', 'refs/tips').splitlines():
        text = git('log', '-1', '--format=%B', old)
        if text.strip() == words.strip() and git('rev-parse', old + '^1') == base:
            return str(at), base, old       # a review of the very same work
        was = dict(line.split(' ', 1) for line in text.splitlines()[2:] if ' ' in line)
        if was.keys() == commits.keys() and all(_ancestor(sources[name], was[name], pair[1]) for name, pair in commits.items()):
            parents.append(old)
    tip = git('commit-tree', tree(1), *(word for parent in parents for word in ('-p', parent)), text=words)
    git('update-ref', 'refs/tips/' + tip, tip)
    return str(at), base, tip


def _ancestor(folder, old, new) -> bool:
    return subprocess.run(forge_git.command('-C', folder, 'merge-base', '--is-ancestor', old, new), capture_output=True).returncode == 0


def _text(path) -> str:
    try:
        return Path(path).read_text(encoding='utf-8', errors='replace')
    except OSError:
        return ''


def main(argv) -> int:
    if len(argv) < 2 or argv[0] not in ('set', 'names', 'check', 'links', 'join', 'whole'):
        sys.exit(__doc__)
    try:
        if argv[0] == 'set':
            for note in store(argv[1], argv[2:]):
                print(note, file=sys.stderr)
        elif argv[0] == 'names':
            for name, path in choose(argv[1:])[0]:
                print(f'{name}\t{path}')
        elif argv[0] == 'check':
            check(argv[1])
        elif argv[0] == 'links':
            for folder, name in beside(argv[1], argv[2]):
                print(f'{folder}\t{name}')
        elif argv[0] == 'whole':
            print('\t'.join(whole(argv[1], [line.split('\t')[:3] for line in sys.stdin.read().splitlines() if line.strip()])))
        else:
            print(join(*argv[1:3]))
    except Refused as error:
        print(error, file=sys.stderr)
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
