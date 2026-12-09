#!/usr/bin/env python3
"""forge skills: the agent skills installed on this machine, and which harnesses load them.

  forge skills scan [--json] [--quiet]        rebuild the catalogue and print it
  forge skills list [--harness H] [--json]    the catalogue (built first when there is none)
  forge skills show NAME [--json]             one skill: where it is, which harnesses load it, under what name
  forge skills doctor                         the skills part of `forge doctor`

The catalogue is <config home>/forge/skills.json (beside setup.json). Scanning reads the skills folders
of claude, openclaude, codex, opencode, antigravity and grok, their installed plugins and, inside a
repository, its own skills folders; it changes nothing outside that file. docs/skills-and-agents.md
says where each harness looks.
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
import forge_skills  # noqa: E402


def repo_for(args) -> str | None:
    if getattr(args, 'no_project', False):
        return None
    return forge_skills.git_top(args.repo or os.getcwd())


def build(args) -> dict:
    catalogue = forge_skills.scan(repo=repo_for(args))
    forge_skills.save(catalogue)
    return catalogue


def current(args) -> tuple:
    """(catalogue, scanned now): the saved one, or a fresh scan saved when there is none."""
    catalogue = forge_skills.load()
    if catalogue is not None:
        return catalogue, False
    return build(args), True


def cmd_scan(args) -> int:
    catalogue = build(args)
    if args.json:
        print(json.dumps(catalogue, indent=1, sort_keys=True))
    elif args.quiet:
        print(f'forge skills: {len(catalogue["skills"])} skills catalogued in {forge_skills.path()}')
    else:
        print('\n'.join(forge_skills.matrix_lines(catalogue)))
    return 0


def cmd_list(args) -> int:
    if args.harness and args.harness not in forge_skills.HARNESSES:
        print(f'forge skills: unknown harness {args.harness} ({", ".join(forge_skills.HARNESSES)})', file=sys.stderr)
        return 2
    catalogue, fresh = current(args)
    if args.json:
        out = dict(catalogue)
        if args.harness:
            out['skills'] = [e for e in catalogue['skills'] if args.harness in e['harnesses']]
        print(json.dumps(out, indent=1, sort_keys=True))
        return 0
    if fresh:
        print('forge skills: no catalogue yet, so this scanned the skills folders first.\n')
    print('\n'.join(forge_skills.matrix_lines(catalogue, harness=args.harness)))
    return 0


def cmd_show(args) -> int:
    catalogue, _fresh = current(args)
    hits = forge_skills.find(catalogue, args.name)
    if not hits:
        near = forge_skills.closest(catalogue, args.name)
        hint = f' (did you mean {", ".join(near)}?)' if near else ''
        print(f'forge skills: no skill named {args.name} in the catalogue{hint}. '
              '`forge skills scan` refreshes it.', file=sys.stderr)
        return 1
    if args.json:
        print(json.dumps(hits if len(hits) > 1 else hits[0], indent=1, sort_keys=True))
        return 0
    blocks = ['\n'.join(forge_skills.show_lines(e, catalogue)) for e in hits]
    print('\n\n'.join(blocks))
    return 0


def cmd_doctor(args) -> int:
    catalogue = forge_skills.load()
    live = catalogue is None
    if live:
        try:
            catalogue = forge_skills.scan(repo=repo_for(args))
        except Exception as exc:  # noqa: BLE001 - doctor reports, it never fails on this
            print(f'skills       could not scan the skills folders: {exc}')
            return 0
    print('\n'.join(forge_skills.doctor_lines(catalogue, live=live)))
    try:
        import forge_agents
        import forge_skillset
        agents = forge_agents.load_all(repo_for(args))
        if agents:
            broken = [n for n, a in agents.items() if forge_agents.check(a, catalogue, rescan=False)['errors']]
            levels = {}
            for agent in agents.values():
                levels[agent.get('level')] = levels.get(agent.get('level'), 0) + 1
            where = ', '.join(f'{n} {"repository" if lvl == "repo" else "user"}' for lvl, n in sorted(levels.items()))
            text = f'{len(agents)} ({where})'
            if broken:
                text += f'; with problems: {", ".join(broken)} (forge agents check)'
            print(f'agents       {text}')
        else:
            print('agents       none yet: `forge agents create NAME --skill S` makes one (optional)')
        print('\n'.join(forge_skillset.doctor_lines()))
    except Exception as exc:  # noqa: BLE001 - doctor reports, it never fails on this
        print(f'agents       could not read the agents: {exc}')
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog='forge skills', description=__doc__.split('\n\n')[0],
                                     formatter_class=argparse.RawDescriptionHelpFormatter,
                                     epilog='\n\n'.join(__doc__.split('\n\n')[1:]))
    sub = parser.add_subparsers(dest='command', metavar='COMMAND')

    def common(p):
        p.add_argument('--repo', help='the repository whose own skills folders count (default: the one you are in)')
        p.add_argument('--no-project', action='store_true', help="leave the repository's own skills folders out")
        return p

    p = common(sub.add_parser('scan', help='rebuild the catalogue and print it'))
    p.add_argument('--json', action='store_true', help='print the catalogue as JSON')
    p.add_argument('--quiet', action='store_true', help='one line instead of the table')
    p.set_defaults(func=cmd_scan)
    p = common(sub.add_parser('list', help='the catalogue: every skill and the harnesses that load it'))
    p.add_argument('--harness', metavar='H', help='only what harness H loads, under the names it uses')
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=cmd_list)
    p = common(sub.add_parser('show', help='one skill in detail'))
    p.add_argument('name', help='the skill: its name, the name one harness calls it, or its id (name#hash)')
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=cmd_show)
    p = common(sub.add_parser('doctor', help='catalogue age, skills no harness loads, broken links, clashes'))
    p.set_defaults(func=cmd_doctor)
    args = parser.parse_args(argv)
    if not getattr(args, 'func', None):
        parser.print_help(sys.stderr)
        return 2
    return args.func(args)


if __name__ == '__main__':
    sys.exit(main())
