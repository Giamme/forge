"""Named agents (#237): a name, the skills it uses from the catalogue, and how it sees the rest.

An agent is one Markdown file with a frontmatter, the shape harnesses use for their own subagents:

  ---
  name: ui
  description: Builds interfaces that feel right
  skills:
    - impeccable
    - make-interfaces-feel-better
  mode: isolated          # isolated (only these skills, the default) or additive (the harness's own too)
  roles: [dwarf]          # dwarf, qa or both (the default)
  fallback: refuse        # on a harness that cannot hide its own skills: refuse (default) or additive
  ---
  Optional instructions, given to the agent at the top of its prompt.

Agents live at two levels: the user's (<config home>/forge/agents/<name>.md) and a repository's
(<repo>/.forge/agents/<name>.md, which can be committed). On a name clash the repository's agent wins,
like the rest of forge's per-repo config, and `forge agents show` says which one is in use.

A skill is named as the catalogue knows it (forge skills list): its name, the name one harness calls it,
or its id (name#hash) when two different skills share a name. Standard library only.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import sys
import tempfile

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_posix  # noqa: E402
import forge_prefs  # noqa: E402
import forge_skills  # noqa: E402

NAME = re.compile(r'^[a-z0-9][a-z0-9_-]{0,63}$')
MODES = ('isolated', 'additive')
ROLES = ('dwarf', 'qa')
FALLBACKS = ('refuse', 'additive')
LEVELS = ('repo', 'user')
FIELDS = ('name', 'description', 'skills', 'mode', 'roles', 'fallback')
INSTRUCTIONS_MAX = 16 << 10


class AgentError(Exception):
    pass


def user_dir() -> Path:
    return forge_prefs.config_dir() / 'agents'


def repo_dir(repo) -> Path:
    return Path(repo) / '.forge' / 'agents'


def level_dir(level: str, repo=None) -> Path:
    if level == 'user':
        return user_dir()
    if not repo:
        raise AgentError('a repository agent needs a repository: run this inside one, or pass --repo')
    return repo_dir(repo)


def _list_value(value) -> list:
    if value is None:
        return []
    if isinstance(value, list):
        return [str(v).strip() for v in value if str(v).strip()]
    text = str(value).strip()
    return [x.strip() for x in text.split(',') if x.strip()] if text else []


def parse(text: str, file: str = '<agent>') -> dict:
    """An agent from its file's text. Raises AgentError when there is no frontmatter."""
    front, problem = forge_skills.split_frontmatter(text)
    if front is None:
        raise AgentError(f'{file}: {problem or "no frontmatter (--- name, skills, mode ---) at the top"}')
    data, problems = forge_skills.parse_frontmatter(front)
    lines = text.lstrip('﻿').replace('\r\n', '\n').split('\n')
    closing = next(i for i in range(1, len(lines)) if lines[i].rstrip() in ('---', '...'))
    body = '\n'.join(lines[closing + 1:]).strip('\n')
    return {
        'name': forge_skills._text(data.get('name')),
        'description': forge_skills._text(data.get('description')) or '',
        'skills': _list_value(data.get('skills')),
        'mode': forge_skills._text(data.get('mode')) or 'isolated',
        'roles': _list_value(data.get('roles')),
        'fallback': forge_skills._text(data.get('fallback')) or 'refuse',
        'instructions': body.strip(),
        'yaml_problems': problems,
        'extra': sorted(k for k in data if k not in FIELDS),
    }


def _quote(value: str) -> str:
    """value as a YAML scalar every harness's parser reads the same way."""
    if value and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9 _.,()/+\-]*', value) and not value.endswith(' ') \
            and value.lower() not in ('yes', 'no', 'true', 'false', 'null', 'on', 'off'):
        return value
    return json.dumps(value, ensure_ascii=False)


def render(agent: dict) -> str:
    lines = ['---', f'name: {agent["name"]}']
    if agent.get('description'):
        lines.append(f'description: {_quote(agent["description"])}')
    if agent.get('skills'):
        lines.append('skills:')
        lines += [f'  - {_quote(s)}' for s in agent['skills']]
    else:
        lines.append('skills: []')
    lines.append(f'mode: {agent.get("mode") or "isolated"}')
    if agent.get('roles'):
        lines.append('roles: [' + ', '.join(agent['roles']) + ']')
    lines.append(f'fallback: {agent.get("fallback") or "refuse"}')
    lines.append('---')
    text = '\n'.join(lines) + '\n'
    if agent.get('instructions'):
        text += agent['instructions'].strip('\n') + '\n'
    return text


def read(file: Path) -> dict:
    try:
        text = Path(file).read_text(encoding='utf-8')
    except OSError as exc:
        raise AgentError(f'{file}: cannot be read ({exc.strerror or exc})')
    except UnicodeDecodeError:
        raise AgentError(f'{file}: it is not UTF-8 text')
    agent = parse(text, str(file))
    agent['path'] = str(file)
    return agent


def write(agent: dict, folder: Path) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / f'{agent["name"]}.md'
    if folder == user_dir():
        forge_posix.save_own(target, render(agent))
        return target
    fd, tmp = tempfile.mkstemp(prefix=f'.{agent["name"]}.', suffix='.tmp', dir=str(folder))
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as fh:
            fh.write(render(agent))
        os.replace(tmp, target)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    return target


def _scan_level(folder: Path, level: str) -> dict:
    found = {}
    try:
        files = sorted(p for p in folder.iterdir() if p.suffix == '.md' and p.is_file())
    except OSError:
        return found
    for file in files:
        try:
            agent = read(file)
        except AgentError as exc:
            found[file.stem] = {'name': file.stem, 'level': level, 'path': str(file), 'error': str(exc)}
            continue
        agent['level'] = level
        found[file.stem] = agent
    return found


def user_agents() -> dict:
    """name -> every user agent, shadowed or not."""
    return _scan_level(user_dir(), 'user')


def load_all(repo=None) -> dict:
    """name -> the agent in use, with `level` (repo or user) and, when a repository agent shadows a user
    agent of the same name, `shadows` (the user agent's path)."""
    agents = _scan_level(user_dir(), 'user')
    if repo:
        for name, agent in _scan_level(repo_dir(repo), 'repo').items():
            if name in agents:
                agent['shadows'] = agents[name]['path']
            agents[name] = agent
    return dict(sorted(agents.items()))


def get(name: str, repo=None, level: str | None = None) -> dict | None:
    if level:
        return _scan_level(level_dir(level, repo), level).get(name)
    return load_all(repo).get(name)


def catalogue(refresh: bool = False, repo=None) -> dict:
    """The saved skill catalogue, scanned (and saved) first when there is none or refresh is asked."""
    current = None if refresh else forge_skills.load()
    if current is None:
        current = forge_skills.scan(repo=repo)
        forge_skills.keep(current)
    return current


def catalogue_now(repo=None) -> dict:
    """The skills that are here now, which is what a person is told of an agent: the saved catalogue, scanned again when
    a skill or a harness came, went or was written to since. A repository it does not cover is scanned for this answer
    only, for a repository's agents may use its own skills."""
    current = catalogue(repo=repo)
    if repo and not forge_skills.covers(current, repo):
        return forge_skills.scan(repo=repo)
    if forge_skills.changed(current):
        try:
            return catalogue(refresh=True, repo=current.get('repo'))
        except OSError:   # nowhere to save it: the one there is says most of it
            pass
    return current


def resolve_skill(name: str, cat: dict):
    """(entry, problem): the one catalogue entry `name` means, or why there is none."""
    hits = forge_skills.find(cat, name)
    if len(hits) == 1:
        return hits[0], None
    if not hits:
        near = forge_skills.closest(cat, name)
        return None, f'unknown skill {name}' + (f' (closest: {", ".join(near)})' if near else
                                                 ' (forge skills list shows what is installed)')
    return None, (f'{name} names {len(hits)} different skills ({", ".join(h["id"] for h in hits)}): '
                  'name one by its id')


def check(agent: dict, cat: dict | None = None, rescan: bool = True, repo=None) -> dict:
    """{errors, warnings, skills}: what is wrong with an agent, what is worth knowing, and each skill it
    names resolved against the catalogue ({name, id, path, hash, harnesses}). A skill the saved
    catalogue lacks triggers one fresh scan before it counts as unknown."""
    errors, warnings, resolved = [], [], []
    if agent.get('error'):
        return {'errors': [agent['error']], 'warnings': [], 'skills': []}
    name = agent.get('name') or ''
    if not NAME.match(name):
        errors.append(f'the name {name!r} is not 1-64 lowercase letters, digits, - or _, starting with a '
                      'letter or digit')
    if agent.get('path') and Path(agent['path']).stem != name:
        errors.append(f'the file is {Path(agent["path"]).name} but the agent is named {name}: they must match')
    if agent.get('mode') not in MODES:
        errors.append(f'mode {agent.get("mode")!r}: isolated or additive')
    if agent.get('fallback') not in FALLBACKS:
        errors.append(f'fallback {agent.get("fallback")!r}: refuse or additive')
    bad_roles = [r for r in agent.get('roles') or [] if r not in ROLES]
    if bad_roles:
        errors.append(f'roles {", ".join(bad_roles)}: dwarf, qa or both')
    for problem in agent.get('yaml_problems') or []:
        warnings.append(f'frontmatter: {problem}')
    if agent.get('extra'):
        warnings.append('unknown fields, ignored: ' + ', '.join(agent['extra']))
    if len(agent.get('instructions') or '') > INSTRUCTIONS_MAX:
        errors.append(f'the instructions are over {INSTRUCTIONS_MAX >> 10} KB')
    skills = agent.get('skills') or []
    if len(set(skills)) != len(skills):
        warnings.append('a skill is listed twice; it counts once')
    if not skills:
        warnings.append('no skills: ' + ('an isolated agent runs with no skills at all' if agent.get('mode') == 'isolated'
                                         else 'an additive agent changes nothing but its instructions'))
    if skills:
        cat = cat if cat is not None else catalogue(repo=repo)
        if rescan and any(resolve_skill(s, cat)[0] is None and not forge_skills.find(cat, s) for s in skills):
            cat = catalogue(refresh=True, repo=repo)
        seen = set()
        for skill in skills:
            entry, problem = resolve_skill(skill, cat)
            if problem:
                errors.append(problem)
                continue
            if entry['id'] in seen:
                continue
            seen.add(entry['id'])
            resolved.append({'name': entry['name'], 'asked': skill, 'id': entry['id'], 'path': entry['paths'][0],
                             'hash': entry['hash'], 'harnesses': sorted(entry['harnesses']),
                             'description': entry.get('description')})
            if not entry['harnesses']:
                warnings.append(f'no harness loads {entry["name"]} on its own; forge hands it to each attempt')
    return {'errors': errors, 'warnings': warnings, 'skills': resolved}


def new(name: str, description='', skills=(), mode='isolated', roles=(), fallback='refuse', instructions='') -> dict:
    return {'name': name, 'description': description or '', 'skills': list(dict.fromkeys(skills)), 'mode': mode,
            'roles': list(dict.fromkeys(roles)), 'fallback': fallback, 'instructions': (instructions or '').strip()}


def frozen(agent: dict, checked: dict) -> dict:
    """The agent as a plan keeps it: every field, where it came from, and its skills resolved to folders
    and hashes, so a later edit or a reinstalled skill does not change a plan already approved."""
    return {'name': agent['name'], 'description': agent.get('description') or '', 'mode': agent['mode'],
            'roles': agent.get('roles') or [], 'fallback': agent['fallback'],
            'instructions': agent.get('instructions') or '', 'level': agent.get('level'), 'path': agent.get('path'),
            'skills': [{k: s[k] for k in ('name', 'id', 'path', 'hash')} for s in checked['skills']]}


def for_role(agent: dict, role: str) -> bool:
    return not agent.get('roles') or role in agent['roles']
