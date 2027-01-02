#!/usr/bin/env python3
"""The extensions of the dashboard app inside a run: which ones a plan can use, which a task does, and what its agent gets.

An extension that is on in the app brings a skill and tools for one kind of work: Design draws screens, SVG Studio icons. The
planner hears of each what it is for and names, in a task's `extensions`, the ones that the task cannot do well without; the
person takes one away, or gives one, before they approve (`forge control extensions`). A request that stays one task gets the
extension whose files it names, such as the board of its screens.

  <plan>/extensions.json          what the app said as the plan was made, nothing later: {extensions: {id: {name, about, when,
                                  folders, skill, tools}}, first: [{repo, path, files}]}. Missing where no extension is on.
  <plan>/extensions/<id>/<skill>/ a copy of the skill that it brings, so the run has the one that was approved
  <plan>/tasks/<id>/extensions    the ids of those that the task uses, one on a line

The implementer gets the skill, and the tools while the app is open: those that need nobody's yes, working in the task's own
copy of the project. Without the app it goes by the files and the skill. The reviewer is told which files to compare with.

`first` are files of an extension that the request names and no commit has: a run starts from the last commit, so they are
committed, and nothing else with them, when the run starts. The plan says so before.

Without the app none of this is there, and a plan is what it was. FORGE_EXTENSIONS=off leaves it out.

  forge_extensions.py ask PLAN [--follows] REPO...   ask the app and write extensions.json; --follows: the run goes on from
                                              another one's work, so nothing is committed first
  forge_extensions.py settle PLAN             check the tasks' own files against it, asking the app first where nobody did
  forge_extensions.py table PLAN              the approval table's lines
  forge_extensions.py first PLAN REPOSITORY   the paths in `first` that wait for a commit in one repository (`.`: the plan's only one)
  forge_extensions.py commit PLAN             commit what is in `first`; prints a line for each
  forge_extensions.py words PLAN TASK ROLE    what the implementer (dwarf) or the reviewer (qa) is told
Exit codes: 0 done | 2 a task names one that is not there | 3 the files could not be committed
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_decompose  # noqa: E402
import forge_frames  # noqa: E402
import forge_git  # noqa: E402
import forge_posix  # noqa: E402
import forge_repos  # noqa: E402
import forge_utf8  # noqa: E402

FILE, FOLDER, TASK_FILE = 'extensions.json', 'extensions', 'extensions'
ID = re.compile(r'[a-z][a-z0-9-]{1,31}')
ASK_SECONDS, COMMIT_SECONDS = 20, 120
MOST = 4                # extensions of one task
SERVER = 'forge'        # what the harness calls the tools server, as in the app's own chats
PROJECT = '{project}'   # in the server's words: the folder that the agent works in (forge_skillset.py puts it in)


class Refused(Exception):
    """Exit 3: what goes first could not be committed."""


# --- what the app says -------------------------------------------------------------------------------

def _app(*words, folder=None):
    """What `forge dash WORDS --json` answers, or None: no app, one that does not know this, or one that takes too long."""
    if os.environ.get('FORGE_EXTENSIONS') == 'off':
        return None
    program = forge_frames.program()
    if not program:
        return None
    env = dict(os.environ, FORGE_DASH_FORGE=forge_posix.host_path(str(Path(_SCRIPTS).parent)))
    try:
        said = subprocess.run([program, *words, '--json'], stdin=subprocess.DEVNULL, capture_output=True, env=env, timeout=ASK_SECONDS,
                              cwd=folder)
        answer = json.loads(said.stdout.decode('utf-8', 'replace')) if said.returncode == 0 else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None
    return answer if isinstance(answer, dict) else None


def on_offer(repo) -> list:
    """The extensions that are on and have something for a task, as the app says them."""
    answer = _app('ext', 'list', '--for-tasks', '--project', forge_posix.host_path(str(repo))) or {}
    return [one for one in answer.get('extensions') or [] if isinstance(one, dict) and ID.fullmatch(str(one.get('id')))]


def app_is_open() -> bool:
    return bool((_app('status') or {}).get('running'))


# --- what the plan keeps -----------------------------------------------------------------------------

def load(plan) -> dict:
    """The plan's extensions.json, a subtask's from the plan it belongs to; {} where there is none."""
    try:
        data = json.loads((forge_decompose.root_of(plan) / FILE).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) and isinstance(data.get('extensions'), dict) else {}


def offered(plan) -> dict:
    return load(plan).get('extensions') or {}


def _write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + '.tmp')
    tmp.write_text(text, encoding='utf-8')
    forge_posix.replace(tmp, path)


def save(plan, data: dict) -> None:
    _write(Path(plan) / FILE, json.dumps(data, indent=1, ensure_ascii=False) + '\n')


def task_uses(plan, task: str) -> list:
    """The ids of the extensions that a task uses, in the order they were named."""
    try:
        words = (Path(plan) / 'tasks' / task / TASK_FILE).read_text(encoding='utf-8').split()
    except (OSError, UnicodeDecodeError):
        return []
    return [word for at, word in enumerate(words) if ID.fullmatch(word) and word not in words[:at]][:MOST]


def set_task(plan, task: str, ids) -> None:
    path = Path(plan) / 'tasks' / task / TASK_FILE
    if ids:
        _write(path, '\n'.join(ids) + '\n')
    else:
        path.unlink(missing_ok=True)


def ask(plan, repos, request: str = '') -> dict:
    """Ask the app which extensions are on and keep the answer with the plan, and which files go first with this request. {}
    where there is nothing to keep."""
    plan, kept = Path(plan), {}
    for one in on_offer(repos[0]):
        mine = {'name': str(one.get('name') or one['id']), 'about': str(one.get('about') or ''), 'when': str(one.get('when') or ''),
                'folders': [str(folder).strip('/') for folder in one.get('folders') or [] if str(folder).strip('/')],
                'tools': [str(tool.get('name')) for tool in one.get('tools') or [] if isinstance(tool, dict)]}
        skill = one.get('skill') or {}
        if skill.get('path') and os.path.isfile(os.path.join(skill['path'], 'SKILL.md')):
            to = plan / FOLDER / one['id'] / os.path.basename(str(skill['path']))
            shutil.rmtree(to, ignore_errors=True)
            shutil.copytree(skill['path'], to)
            mine['skill'] = {'name': str(skill.get('name') or to.name), 'path': str(to)}
        kept[one['id']] = mine
    (plan / FILE).unlink(missing_ok=True)
    if not kept:
        return {}
    data = {'version': 1, 'extensions': kept, 'first': []}
    for repo in repos if request else []:
        name = next((one.name for one in forge_repos.all_of(plan) if same(one.path, repo)), '') if len(repos) > 1 else ''
        data['first'] += [{'repo': name, 'path': path, 'files': len(files)} for path, files in to_commit(repo, named_paths(data, request, repo))]
    save(plan, data)
    return data


def same(one, other) -> bool:
    return os.path.normcase(os.path.realpath(one)) == os.path.normcase(os.path.realpath(other))


def its_own(one: dict) -> list:
    """The folders of an extension that hold nothing else, by their names: design/boards. One like models or voice may be
    anything in a project, and a word in a sentence."""
    return [folder for folder in one['folders'] if '/' in folder]


def _naming(folder: str):
    """What finds a folder, or a file in it, in a text. As a sentence ends, its full stop is none of the path's."""
    return re.compile(r'(?<![\w.-])' + re.escape(folder) + r'((?:/[\w.-]*\w)*)(?![\w-])')


def named_paths(data: dict, text: str, repo) -> list:
    """The documents of the plan's extensions that a text names by their path and that the project has: a board, a map."""
    found, text = [], text.replace('\\', '/')
    for one in data['extensions'].values():
        for folder in its_own(one):
            for match in _naming(folder).finditer(text):
                inside = match.group(1)
                if folder == forge_frames.BOARDS:       # a board is its whole folder, whichever frame of it is named
                    inside = '/'.join(inside.split('/')[:2])
                if folder + inside not in found and os.path.lexists(os.path.join(repo, folder + inside)):
                    found.append(folder + inside)
            # A board is drawn with the project's system: its colours, its components.
            if folder == forge_frames.SYSTEM and any(path.startswith(forge_frames.BOARDS) for path in found) and folder not in found \
                    and os.path.isdir(os.path.join(repo, folder)):
                found.append(folder)
    return [path for path in found if not any(path.startswith(other + '/') for other in found)]


def named(plan, text: str) -> list:
    """The ids of the extensions whose folders a text names."""
    text = text.replace('\\', '/')
    return [key for key, one in offered(plan).items() if any(_naming(folder).search(text) for folder in its_own(one))][:MOST]


# --- what goes first ----------------------------------------------------------------------------------

def _git(repo, *words, **more):
    return subprocess.run(forge_git.command('-C', str(repo), *words), capture_output=True,
                          **({} if 'input' in more else {'stdin': subprocess.DEVNULL}), **more)


def to_commit(repo, paths) -> list:
    """[(path, its files that no commit has as they are now)], only for paths that have some."""
    out = []
    for path in paths:
        said = _git(repo, '--literal-pathspecs', 'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', '--', path)
        files = [line[3:] for line in said.stdout.decode('utf-8', 'surrogateescape').split('\0') if line] if said.returncode == 0 else []
        if files:
            out.append((path, files))
    return out


def joined(words) -> str:
    words = list(words)
    return words[0] if len(words) == 1 else ', '.join(words[:-1]) + ' and ' + words[-1]


def commit(plan) -> list:
    """Commit what goes with the request, in each repository, and nothing else that is changed or staged there. Returns a line
    for each commit. Raises Refused where git said no: a run that started without these files would build something else."""
    plan, data, said = Path(plan), load(plan), []
    for repo in forge_repos.all_of(plan) if data.get('first') else []:
        mine = [one for one in data['first'] if one['repo'] == repo.name]
        paths = [path for path, _files in to_commit(repo.path, [one['path'] for one in mine])]
        if not paths:       # the person did it meanwhile
            _settled(plan, data, mine, repo)
            continue
        run = (plan / 'run_id').read_text(encoding='utf-8').strip() if (plan / 'run_id').is_file() else plan.name
        before = _git(repo.path, '--literal-pathspecs', 'ls-tree', '-r', '--name-only', 'HEAD', '--', *paths).stdout.strip()
        message = (f'{"Update" if before else "Add"} {joined(paths)}\n\nThe goal of the run forge/{run} names '
                   f'{"it" if len(paths) == 1 else "them"}, and a run starts from the last commit. Committed by forge as the run began.\n')
        # As forge's other commits: without the repository's hooks and signatures, unless the person wants them (forge-artifact.sh).
        own = [] if os.environ.get('FORGE_COMMIT_HOOKS') == 'on' else ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false']
        added = _git(repo.path, '--literal-pathspecs', 'add', '-A', '--', *paths)
        done = added if added.returncode else _git(repo.path, *own, '--literal-pathspecs', 'commit', '-q', '--only', '-F', '-', '--', *paths,
                                                   input=message.encode('utf-8'), timeout=COMMIT_SECONDS)
        if done.returncode:
            _git(repo.path, '--literal-pathspecs', 'reset', '-q', '--', *paths)
            why = (done.stderr or done.stdout).decode('utf-8', 'replace').strip().splitlines()
            raise Refused(f'{joined(paths)} in {repo.label} could not be committed, and the run starts from the last commit: '
                          f'{why[-1] if why else "git said no"}. Commit {"it" if len(paths) == 1 else "them"}, then start the run again')
        sha = _settled(plan, data, mine, repo)
        branch = _git(repo.path, 'symbolic-ref', '-q', '--short', 'HEAD').stdout.decode('utf-8', 'replace').strip()
        said.append(f'committed {joined(paths)}{" in " + repo.name if repo.name else ""}{" to " + branch if branch else ""} as {sha[:9]}: the goal names '
                    f'{"it" if len(paths) == 1 else "them"}')
    return said


def _settled(plan, data: dict, mine: list, repo) -> str:
    """The commit that these files are in, kept with the plan: nothing of them waits any more."""
    sha = _git(repo.path, 'rev-parse', 'HEAD').stdout.decode().strip()
    for one in mine:
        one['commit'] = sha
    save(plan, data)
    return sha


# --- what the planner, the person and the agents are told --------------------------------------------

def planner_rule(plan) -> str:
    """The planner's rule on extensions, or '' where the plan can use none."""
    here = offered(plan)
    if not here:
        return ''
    lines = '\n'.join(f'   - `{key}` ({one["name"]}): ' + ' '.join(part.rstrip('.') + '.' for part in (one['about'], one['when']) if part)
                      for key, one in here.items())
    return ('**Extensions.** An implementer can work with these programs of the user\'s, each with a skill and tools for one kind '
            'of work:\n' + lines + '\n'
            '   A task names in `extensions` the ones that it cannot do well without: one that draws a screen or an icon, or that '
            'builds a screen from a board which is there. Most tasks need none, and ordinary code never does. What an extension '
            'makes, such as a board or a drawing, is a file of the project: it belongs in the task\'s `files`.')


def table_lines(plan) -> list:
    """The approval table's lines: which task uses what, and what is committed first."""
    data, lines = load(plan), []
    if not data:
        return lines
    for row in forge_decompose.read_rows(plan):
        used = [data['extensions'][key]['name'] for key in task_uses(plan, row['id']) if key in data['extensions']]
        if used:
            lines.append(f'  task {row["id"]}: {joined(used)}')
    if lines:
        lines.insert(0, 'extensions of the app (their tools work while it is open, else the task goes by files and skill):')
    for one in waits(plan, data):
        where = f' in {one["repo"]}' if one['repo'] else ''
        lines.append(f'committed first: {one["path"]}{where} ({one["files"]} file{"s"[:one["files"] != 1]} that no commit has; the goal names '
                     'it, and the run starts from the last commit)')
    return lines


def waits(plan, data=None) -> list:
    """What of `first` is not committed yet, as it is now."""
    data = load(plan) if data is None else data
    if not any('commit' not in one for one in data.get('first') or []):
        return []
    at = {repo.name: repo.path for repo in forge_repos.all_of(plan)}
    return [dict(one, files=len(files)) for one in data['first'] if 'commit' not in one and one['repo'] in at for _path, files in to_commit(at[one['repo']], [one['path']])]


def view(plan) -> dict | None:
    """For a program that shows the plan: {extensions: [{id, name, about, skill, tools}], tasks: {id: [ids]}, first}; None without any.
    A part of a task that was split goes by its path: cart/cart-code."""
    data = load(plan)
    if not data:
        return None
    tasks: dict = {}

    def look(folder: Path, above: str) -> None:
        for row in forge_decompose.read_rows(folder):
            tasks[above + row['id']] = [key for key in task_uses(folder, row['id']) if key in data['extensions']]
            sub = folder / 'tasks' / row['id'] / 'sub'
            if (sub / 'tasks.tsv').is_file():
                look(sub, f'{above}{row["id"]}/')

    look(Path(plan), '')
    return {'extensions': [{'id': key, 'name': one['name'], 'about': one['about'], 'skill': (one.get('skill') or {}).get('name'), 'tools': len(one['tools'])}
                           for key, one in data['extensions'].items()],
            'tasks': {task: used for task, used in tasks.items() if used}, 'first': waits(plan, data)}


def words(plan, task: str, role: str) -> str:
    """What the implementer or the reviewer of a task is told of the extensions it uses; '' for nothing."""
    here = offered(plan)
    used = [(key, here[key]) for key in task_uses(plan, task) if key in here]
    lines = []
    if role == 'qa':
        for _key, one in used:
            if one['folders']:
                lines.append(f'- {one["name"]} keeps its files in {joined(f"`{folder}`" for folder in one["folders"])}.')
        if not lines:
            return ''
        return ('## Extensions\n\nThe implementer was given these programs to work with:\n\n' + '\n'.join(lines) + '\n\nWhere the task names one of '
                'those files, such as a board of its screens, the file is part of what was asked: read it, and compare what was built '
                'with it. What the diff adds there is part of the change.\n')
    for key, one in used:
        line = f'- **{one["name"]}**' + (f': {one["about"].rstrip(".")}.' if one['about'] else '.')
        if one.get('skill'):
            line += f' Its skill is `{one["skill"]["name"]}`: read it before you begin.'
        if one['tools']:
            line += f' Its tools have names that begin with `{key}__`.'
        if one['folders']:
            line += f' Its files are in {joined(f"`{folder}`" for folder in one["folders"])}.'
        lines.append(line)
    if not lines:
        return ''
    return ('## Extensions\n\nThe plan has this task work with:\n\n' + '\n'.join(lines) + '\n\nA file of theirs that the task names, such as a '
            'board of its screens, is part of what is asked. The tools work in this copy of the project, at once and without '
            'asking anybody, and what they write is part of your change like every other file. Where you do not have them, or one '
            'answers that the app is not open, go by the files and the skill: do not open the app, and do not wait for anyone.\n')


def _repo_of(plan, task: str) -> str:
    """The repository that a task changes, a subtask's being that of the task it is a part of."""
    name, repos = forge_repos.own(plan, task), forge_repos.all_of(forge_decompose.root_of(plan))
    return next((repo.path for repo in repos if repo.name == name), repos[0].path)


def given(plan, task: str, repo=None) -> dict | None:
    """What the implementer's attempt gets beside its agent and skills: {skills, servers, notes}; None for a task without any."""
    here = offered(plan)
    used = [(key, here[key]) for key in task_uses(plan, task) if key in here]
    if not used:
        return None
    out = {'skills': [{'name': one['skill']['name'], 'id': f'extension:{key}', 'path': one['skill']['path']} for key, one in used if one.get('skill')],
           'servers': [], 'notes': []}
    wanted = {name for _key, one in used for name in one['tools']}
    if not wanted:
        return out
    if not app_is_open():
        out['notes'].append('the app is not open, so the tools of ' + joined(one['name'] for _key, one in used) + ' are not there: the task goes by files and skill')
        return out
    # As they are now, and of those the ones that the plan was approved with.
    tools = [{'name': tool['name'], 'title': str(tool.get('title') or ''), 'description': str(tool.get('description') or ''), 'input': tool.get('input') or {}}
             for one in on_offer(repo or _repo_of(plan, task)) for tool in one.get('tools') or []
             if isinstance(tool, dict) and tool.get('name') in wanted]
    if not tools:
        out['notes'].append(joined(one['name'] for _key, one in used) + ' is not on in the app any more: the task goes by files and skill')
        return out
    program, of = forge_frames.program(), ['--project', PROJECT, '--by', f'the run\'s task {task}']
    env = {name: os.environ[name] for name in ('XDG_STATE_HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME') if os.environ.get(name)}
    out['servers'] = [{'name': SERVER, 'command': [program, 'mcp', '--tools', ','.join(tool['name'] for tool in tools), *of],
                       'call': [program, 'ext', 'call', '{tool}', '--fields', '-', *of], 'env': env, 'tools': tools}]
    return out


# --- the command line ---------------------------------------------------------------------------------

def settle(plan) -> list:
    """Problems with what the tasks name. Asks the app first where the plan was made by hand and nobody did."""
    plan = Path(plan)
    rows = forge_decompose.read_rows(plan)
    uses = {row['id']: task_uses(plan, row['id']) for row in rows}
    if not any(uses.values()):
        return []
    here = offered(plan)
    if not (plan / FILE).is_file():
        request = ''
        for name in ('request.md', 'goal.txt'):
            if (plan / name).is_file():
                request += (plan / name).read_text(encoding='utf-8', errors='replace') + '\n'
        request += '\n'.join((plan / 'tasks' / task / 'prompt.md').read_text(encoding='utf-8', errors='replace')
                             for task in uses if (plan / 'tasks' / task / 'prompt.md').is_file())
        here = ask(plan, [repo.path for repo in forge_repos.all_of(plan)], request).get('extensions') or {}
    problems = []
    for task, used in uses.items():
        for key in used:
            if key not in here:
                problems.append(f'task {task} uses the extension {key}, and ' + (
                    f'there is {joined(here)} here' if here else 'the dashboard app is not here or has none turned on (forge dash ext list)'))
    return problems


def main(argv) -> int:
    if len(argv) < 2 or argv[0] in ('-h', '--help'):
        print(__doc__.strip(), file=sys.stdout if argv else sys.stderr)
        return 0 if argv else 2
    verb, plan, rest = argv[0], Path(argv[1]), argv[2:]
    if verb == 'ask' and rest:
        request = plan / ('request.md' if rest[0] != '--follows' else '')
        ask(plan, [repo for repo in rest if repo != '--follows'], request.read_text(encoding='utf-8', errors='replace') if request.is_file() else '')
    elif verb == 'settle':
        problems = settle(plan)
        for problem in problems:
            print(f'forge: {problem}', file=sys.stderr)
        return 2 if problems else 0
    elif verb == 'table':
        for line in table_lines(plan):
            print(line)
    elif verb == 'first' and rest:
        for one in waits(plan):
            if one['repo'] == ('' if rest[0] == '.' else rest[0]):
                print(one['path'])
    elif verb == 'commit':
        try:
            for line in commit(plan):
                print(line)
        except (Refused, subprocess.SubprocessError) as error:
            print(f'forge: {error}', file=sys.stderr)
            return 3
    elif verb == 'words' and len(rest) == 2:
        sys.stdout.write(words(plan, *rest))
    else:
        print(f'forge_extensions.py: unknown command {" ".join(argv)}', file=sys.stderr)
        return 2
    return 0


if __name__ == '__main__':
    forge_utf8.again()
    sys.exit(main(sys.argv[1:]))
