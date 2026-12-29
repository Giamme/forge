#!/usr/bin/env python3
"""forge agents: named agents, each a set of skills from the catalogue that forge loads into a run's
dwarves or reviewers.

  forge agents list [--json [--check]]
  forge agents show NAME [--json]
  forge agents create NAME [--description TEXT] [--skill S]... [--mode isolated|additive]
                      [--role dwarf|qa]... [--fallback refuse|additive]
                      [--instructions TEXT | --instructions-file FILE] [--level user|repo] [--force]
  forge agents edit NAME [the same flags; --skill replaces the list] [--add-skill S]... [--remove-skill S]...
  forge agents remove NAME [--level user|repo]
  forge agents check [NAME]... [--json]

create, edit and remove take --json (forge-ui reads the outcome); --instructions-file - reads the
instructions from stdin; --no-project leaves the repository's agents out.

An agent is a Markdown file: <config home>/forge/agents/NAME.md (--level user, the default) or
.forge/agents/NAME.md in the repository (--level repo, can be committed). A repository agent wins over a
user agent of the same name. isolated (the default) gives the agent only its skills; additive keeps the
harness's own skills as well. docs/skills-and-agents.md has the details.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import sys

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_agents  # noqa: E402
import forge_skills  # noqa: E402
import forge_skillset  # noqa: E402


def say_err(text: str) -> None:
    print(f'forge agents: {text}', file=sys.stderr)


def repo_of(args) -> str | None:
    if getattr(args, 'no_project', False):
        return None
    if args.repo and not os.path.isdir(args.repo):
        say_err(f'{args.repo} is not a folder: no project of its own is in this')
    return forge_skills.git_top(args.repo or os.getcwd())


def emit(args, data: dict) -> None:
    """The outcome of a change as one JSON object, for --json."""
    print(json.dumps(data, indent=1, sort_keys=True))


def where_text(agent: dict) -> str:
    level = 'repository' if agent.get('level') == 'repo' else 'user'
    return f'{level} agent, {forge_skills.short(agent.get("path"))}'


def instructions_from(args) -> str | None:
    if args.instructions is not None and args.instructions_file:
        raise forge_agents.AgentError('--instructions or --instructions-file, not both')
    if args.instructions_file == '-':
        return sys.stdin.read()
    if args.instructions_file:
        try:
            return Path(args.instructions_file).read_text(encoding='utf-8')
        except OSError as exc:
            raise forge_agents.AgentError(f'cannot read {args.instructions_file}: {exc.strerror or exc}')
        except UnicodeDecodeError:
            raise forge_agents.AgentError(f'cannot read {args.instructions_file}: it is not UTF-8 text')
    return args.instructions


def report(checked: dict, out=sys.stderr) -> None:
    for problem in checked['errors']:
        print(f'  error: {problem}', file=out)
    for note in checked['warnings']:
        print(f'  note: {note}', file=out)


def cmd_list(args) -> int:
    repo = repo_of(args)
    agents = forge_agents.load_all(repo)
    if args.json:
        # The user agents a repository agent of the same name hides, listed too: the repository's wins.
        hidden = [dict(a, shadowed_by=agents[n]['path']) for n, a in forge_agents.user_agents().items()
                  if n in agents and agents[n].get('level') == 'repo']
        out = {'repo': repo, 'agents': list(agents.values()), 'shadowed': hidden}
        if args.check:
            cat = forge_agents.catalogue_now(repo=repo)
            for agent in out['agents'] + out['shadowed']:
                if not agent.get('error'):
                    agent['check'] = forge_agents.check(agent, cat, rescan=False, repo=repo)
        print(json.dumps(out, indent=1, sort_keys=True))
        return 0
    if not agents:
        print('No agents yet. `forge agents create NAME --skill S ...` makes one; `forge skills list` shows the skills.')
        return 0
    rows = [('NAME', 'MODE', 'ROLES', 'SKILLS', 'WHERE')]
    for agent in agents.values():
        if agent.get('error'):
            rows.append((agent['name'], '?', '?', 'unreadable: ' + agent['error'], where_text(agent)))
            continue
        where = where_text(agent) + ('; shadows a user agent' if agent.get('shadows') else '')
        rows.append((agent['name'], agent['mode'], ','.join(agent['roles']) or 'dwarf,qa',
                     ', '.join(agent['skills']) or '-', where))
    print('\n'.join(forge_skills._table(rows, indent='')))
    return 0


def describe(agent: dict, checked: dict, cat: dict) -> list:
    lines = [f'{agent["name"]}  ({where_text(agent)})']
    if agent.get('shadows'):
        lines.append(f'  in use       the repository agent; it shadows the user agent at '
                     f'{forge_skills.short(agent["shadows"])}')
    if agent.get('description'):
        lines.append(f'  description  {agent["description"]}')
    lines.append(f'  mode         {agent["mode"]}'
                 + ('  (only these skills)' if agent['mode'] == 'isolated' else "  (the harness's own skills too)"))
    lines.append(f'  roles        {", ".join(agent["roles"]) or "dwarf, qa"}')
    lines.append(f'  fallback     {agent["fallback"]}  (on a harness that cannot hide its own skills)')
    entries = {e['id']: e for e in cat.get('skills') or []}
    first = True
    for skill in checked['skills']:
        entry = entries.get(skill['id']) or {}
        loaded = ', '.join(skill['harnesses']) or 'no harness on its own'
        lines.append(f'  {"skills" if first else "":<12} {skill["name"]:<28} {forge_skills.short(skill["path"])}'
                     f'  (loaded by {loaded})')
        for install in (entry.get('installs') or [])[1:]:
            lines.append(f'  {"":<12} {"":<28} also {forge_skills.short(install["path"])}')
        first = False
    if not agent['skills']:
        lines.append('  skills       none')
    support = forge_skillset.support_rows(agent)
    first = True
    for harness, text in support:
        lines.append(f'  {"harnesses" if first else "":<12} {harness:<12} {text}')
        first = False
    if agent.get('instructions'):
        text = agent['instructions'].strip().split('\n')
        lines.append(f'  instructions {text[0]}')
        lines += [f'  {"":<12} {line}' for line in text[1:8]]
        if len(text) > 8:
            lines.append(f'  {"":<12} ... ({len(text) - 8} more lines in {forge_skills.short(agent["path"])})')
    return [forge_skills._plain(line) for line in lines]


def cmd_show(args) -> int:
    repo = repo_of(args)
    agent = forge_agents.get(args.name, repo)
    if agent is None:
        names = list(forge_agents.load_all(repo))
        import difflib
        near = difflib.get_close_matches(args.name, names, 3, 0.6)
        say_err(f'no agent named {args.name}' + (f' (did you mean {", ".join(near)}?)' if near else ''))
        return 1
    cat = forge_agents.catalogue_now(repo=repo)
    checked = forge_agents.check(agent, cat, rescan=False, repo=repo)
    if args.json:
        print(json.dumps(dict(agent, check=checked), indent=1, sort_keys=True))
        return 0
    print('\n'.join(describe(agent, checked, cat)))
    if checked['errors'] or checked['warnings']:
        print()
        report(checked, out=sys.stdout)
    return 1 if checked['errors'] else 0


def save_checked(agent: dict, level: str, repo, verb: str, args=None) -> int:
    if level == 'repo' and not repo:
        say_err('a repository agent needs a repository: run this inside one, or pass --repo')
        return 2
    checked = forge_agents.check(agent, forge_agents.catalogue_now(repo=repo), rescan=False, repo=repo)
    if checked['errors']:
        say_err(f'{agent["name"]} not saved:')
        report(checked)
        if getattr(args, 'json', False):   # the check on stdout too: forge-ui lists each error by its field
            emit(args, {'ok': False, 'action': verb, 'agent': dict(agent, level=level), 'check': checked})
        return 2
    path = forge_agents.write(agent, forge_agents.level_dir(level, repo))
    other = forge_agents.get(agent['name'], repo, level='user' if level == 'repo' else 'repo') if repo else None
    if getattr(args, 'json', False):
        saved = forge_agents.get(agent['name'], repo, level=level) or dict(agent, level=level, path=str(path))
        emit(args, {'ok': True, 'action': verb, 'agent': saved, 'check': checked,
                    'other': other['path'] if other else None, 'in_use': level if not other or level == 'repo' else 'repo'})
        return 0
    print(f'forge agents: {verb} {agent["name"]} ({"repository" if level == "repo" else "user"} agent, '
          f'{forge_skills.short(str(path))})')
    report(checked, out=sys.stdout)
    if other:
        winner = 'this one' if level == 'repo' else f'the repository agent at {forge_skills.short(other["path"])}'
        print(f'  note: there is also a {"user" if level == "repo" else "repository"} agent named '
              f'{agent["name"]}; {winner} is the one in use in this repository')
    return 0


def cmd_create(args) -> int:
    repo = repo_of(args)
    if not forge_agents.NAME.match(args.name):
        say_err(f'the name {args.name!r} is not 1-64 lowercase letters, digits, - or _')
        return 2
    existing = forge_agents.get(args.name, repo, level=args.level)
    if existing and not args.force:
        say_err(f'{args.name} exists already ({forge_skills.short(existing["path"])}): forge agents edit '
                f'changes it, --force replaces it')
        return 2
    agent = forge_agents.new(args.name, args.description or '', args.skill or [], args.mode or 'isolated',
                             args.role or [], args.fallback or 'refuse', instructions_from(args) or '')
    return save_checked(agent, args.level, repo, 'created', args)


def cmd_edit(args) -> int:
    repo = repo_of(args)
    level = args.level
    agent = forge_agents.get(args.name, repo, level=level) if level else forge_agents.get(args.name, repo)
    if agent is None or agent.get('error'):
        say_err(agent['error'] if agent else f'no agent named {args.name}')
        return 1
    level = agent['level']
    changes = 0
    for field in ('description', 'mode', 'fallback'):
        value = getattr(args, field)
        if value is not None:
            agent[field] = value
            changes += 1
    if args.role is not None:
        agent['roles'] = list(dict.fromkeys(args.role))
        changes += 1
    if args.skill is not None:
        agent['skills'] = list(dict.fromkeys(args.skill))
        changes += 1
    for skill in args.add_skill or []:
        if skill not in agent['skills']:
            agent['skills'].append(skill)
        changes += 1
    for skill in args.remove_skill or []:
        if skill not in agent['skills']:
            say_err(f'{args.name} has no skill {skill} (it has: {", ".join(agent["skills"]) or "none"})')
            return 2
        agent['skills'].remove(skill)
        changes += 1
    instructions = instructions_from(args)
    if instructions is not None:
        agent['instructions'] = instructions.strip()
        changes += 1
    if not changes:
        say_err(f'nothing to change: pass a flag (forge agents edit --help), or edit {agent["path"]}')
        return 2
    return save_checked(agent, level, repo, 'saved', args)


def cmd_remove(args) -> int:
    repo = repo_of(args)
    agent = forge_agents.get(args.name, repo, level=args.level) if args.level else forge_agents.get(args.name, repo)
    if agent is None:
        say_err(f'no agent named {args.name}')
        return 1
    try:
        os.unlink(agent['path'])
    except OSError as exc:
        say_err(f'cannot remove {agent["path"]}: {exc.strerror or exc}')
        return 1
    left = forge_agents.get(args.name, repo)
    if getattr(args, 'json', False):
        emit(args, {'ok': True, 'action': 'removed', 'agent': agent, 'in_use': left})
        return 0
    print(f'forge agents: removed {args.name} ({where_text(agent)})')
    if left:
        print(f'  note: the {"user" if left["level"] == "user" else "repository"} agent {args.name} at '
              f'{forge_skills.short(left["path"])} is the one in use now')
    return 0


def cmd_check(args) -> int:
    repo = repo_of(args)
    agents = forge_agents.load_all(repo)
    names = args.names or list(agents)
    cat = forge_agents.catalogue_now(repo=repo) if agents else None
    results, rc = {}, 0
    for name in names:
        agent = agents.get(name)
        if agent is None:
            results[name] = {'errors': [f'no agent named {name}'], 'warnings': [], 'skills': []}
        else:
            results[name] = forge_agents.check(agent, cat, rescan=False, repo=repo)
        rc = rc or (1 if results[name]['errors'] else 0)
    if args.json:
        print(json.dumps(results, indent=1, sort_keys=True))
        return rc
    if not names:
        print('No agents to check.')
    for name, checked in results.items():
        print(f'{name}: {"ok" if not checked["errors"] else "problems"}')
        report(checked, out=sys.stdout)
    return rc


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog='forge agents', description=__doc__.split('\n\n')[0],
                                     formatter_class=argparse.RawDescriptionHelpFormatter,
                                     epilog='\n\n'.join(__doc__.split('\n\n')[1:]))
    sub = parser.add_subparsers(dest='command', metavar='COMMAND')

    def common(p):
        p.add_argument('--repo', help='the repository whose .forge/agents count (default: the one you are in)')
        p.add_argument('--no-project', action='store_true', help="leave any repository's agents out")
        return p

    def fields(p, editing=False):
        p.add_argument('--description', help='one line on what the agent is for')
        p.add_argument('--skill', action='append', metavar='S',
                       help='a skill from forge skills list (repeat it)' + ('; replaces the list' if editing else ''))
        p.add_argument('--mode', choices=forge_agents.MODES,
                       help='isolated: only its skills (default); additive: the harness\'s own skills too')
        p.add_argument('--role', action='append', choices=forge_agents.ROLES,
                       help='a role it is meant for (repeat for both; default both)')
        p.add_argument('--fallback', choices=forge_agents.FALLBACKS,
                       help='where a harness cannot hide its own skills: refuse (default) or run additive')
        p.add_argument('--instructions', help='text given to the agent at the top of its prompt')
        p.add_argument('--instructions-file', metavar='FILE', help='the instructions from a file (- reads stdin)')
        p.add_argument('--json', action='store_true', help='print the outcome as JSON')
        return p

    p = common(sub.add_parser('list', help='every agent and where it is kept'))
    p.add_argument('--json', action='store_true')
    p.add_argument('--check', action='store_true', help="with --json: each agent's check against the catalogue")
    p.set_defaults(func=cmd_list)
    p = common(sub.add_parser('show', help='one agent: skills, where each is installed, harness support'))
    p.add_argument('name')
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=cmd_show)
    p = fields(common(sub.add_parser('create', help='save a new agent')))
    p.add_argument('name')
    p.add_argument('--level', choices=('user', 'repo'), default='user',
                   help="user (default): your forge config; repo: this repository's .forge/agents")
    p.add_argument('--force', action='store_true', help='replace an agent of that name at that level')
    p.set_defaults(func=cmd_create)
    p = fields(common(sub.add_parser('edit', help='change an agent')), editing=True)
    p.add_argument('name')
    p.add_argument('--add-skill', action='append', metavar='S')
    p.add_argument('--remove-skill', action='append', metavar='S')
    p.add_argument('--level', choices=('user', 'repo'), help='which of two agents with the name (default: the one in use)')
    p.set_defaults(func=cmd_edit)
    p = common(sub.add_parser('remove', help='delete an agent'))
    p.add_argument('name')
    p.add_argument('--level', choices=('user', 'repo'), help='which of two agents with the name (default: the one in use)')
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=cmd_remove)
    p = common(sub.add_parser('check', help='validate agents against the skill catalogue'))
    p.add_argument('names', nargs='*', metavar='NAME')
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=cmd_check)
    args = parser.parse_args(argv)
    if not getattr(args, 'func', None):
        parser.print_help(sys.stderr)
        return 2
    try:
        return args.func(args)
    except forge_agents.AgentError as exc:
        say_err(str(exc))
        return 2
    except OSError as exc:                # a full disk, a folder that takes no files
        say_err(f'{exc.filename}: {exc.strerror}')
        return 1


if __name__ == '__main__':
    sys.exit(main())
