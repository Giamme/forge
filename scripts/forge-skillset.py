#!/usr/bin/env python3
"""The skill set of a plan's tasks and of one attempt (#238, #234), for forge's runners.

  forge-skillset.py freeze PLAN [--repo R] [--dwarf-agent N] [--dwarf-agent-high N] [--dwarf-agent-medium N]
                    [--dwarf-agent-low N] [--qa-agent N] [--qa-agent-high N] ... [--task-agent ID[:ROLE]=N]...
                    [--task-skills ID=[ROLE:]+S,-S]...
        keep the agents a plan names (<plan>/agents.json, tasks/<id>/agent, tasks/<id>/skills); N may be
        `none`. Exit 2 when one is unknown or invalid.
  forge-skillset.py check PLAN [--json]
        refuse, before any model is paid for, an agent or a blocked skill that a planned harness cannot
        honour (exit 3); print the table lines otherwise
  forge-skillset.py table PLAN
        the approval table's agents and skills lines (nothing when the plan has none)
  forge-skillset.py spec PLAN TASK ROLE OUT
        write the dispatch spec for one task and role to OUT and print OUT; print nothing when the attempt
        runs without one
  forge-skillset.py prepare --spec FILE --harness H --role R --run-dir D [--repo R] [--prompt FILE]
        build the attempt's skill set (forge-dispatch.sh --agent-spec); exit 3 with the reason when the
        harness cannot do it
  forge-skillset.py show RECORD
        one line for a <role>.skills record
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
import forge_skillset as ss  # noqa: E402
import forge_utf8  # noqa: E402


def fail(text: str, code: int) -> int:
    print(f'forge: {text}', file=sys.stderr)
    return code


def cmd_freeze(args) -> int:
    plan = Path(args.plan)
    if not plan.is_dir():
        return fail(f'plan dir {plan} does not exist', 2)
    repo = args.repo
    if not repo and (plan / 'repo').is_file():
        repo = (plan / 'repo').read_text(encoding='utf-8').strip() or None
    data = ss.load_plan(plan)
    roles = data['roles']
    given = False
    problems = []
    cat = None
    for role in ss.ROLES:
        for tier in ('any',) + ss.TIERS:
            value = getattr(args, f'{role}_agent' if tier == 'any' else f'{role}_agent_{tier}')
            if value is None:
                continue
            given = True
            if value in ('none', 'off', '-'):
                roles.setdefault(role, {})[tier] = '-' if tier != 'any' else None
                roles[role] = {k: v for k, v in roles[role].items() if v}
                continue
            if cat is None:
                cat = forge_agents.catalogue(repo=repo)
            found = ss.freeze_agent(data, value, repo, cat)
            if found:
                problems += found
                continue
            agent = data['agents'][value]
            if not forge_agents.for_role(agent, role):
                problems.append(f'agent {value} is meant for {", ".join(agent["roles"])}, not {role} '
                                f'(--{role}-agent{"" if tier == "any" else "-" + tier})')
                continue
            roles.setdefault(role, {})[tier] = value
    tasks = {r['id'] for r in ss.tasks_of(plan)}
    task_agents, task_skills = {}, {}   # written only once every item checked out
    for item in args.task_agent or []:
        given = True
        head, sep, name = item.partition('=')
        task, _, role = head.partition(':')
        role = role or 'dwarf'
        if not sep or not task or role not in ss.ROLES or not name:
            problems.append(f'--task-agent {item}: write ID=AGENT or ID:qa=AGENT')
            continue
        if task not in tasks:
            problems.append(f'--task-agent {item}: no task {task} in this plan')
            continue
        current = task_agents.get(task) or ss.read_task_agents(plan, task)
        if name in ('none', 'off', '-'):
            current[role] = '-'
        else:
            if cat is None:
                cat = forge_agents.catalogue(repo=repo)
            found = ss.freeze_agent(data, name, repo, cat)
            if found:
                problems += found
                continue
            if not forge_agents.for_role(data['agents'][name], role):
                problems.append(f'agent {name} is meant for {", ".join(data["agents"][name]["roles"])}, not {role}')
                continue
            current[role] = name
        task_agents[task] = current
    for item in args.task_skills or []:
        given = True
        task, sep, rest = item.partition('=')
        if not sep or task not in tasks:
            problems.append(f'--task-skills {item}: write ID=+SKILL,-SKILL (a task of this plan)')
            continue
        try:
            entries = ss.parse_skill_lines(x for x in rest.split(','))
        except ValueError as exc:
            problems.append(f'--task-skills {item}: {exc}')
            continue
        try:
            current = task_skills[task] if task in task_skills else ss.read_task_skills(plan, task)
        except ValueError as exc:
            problems.append(f'{task}: its skills file: {exc}')
            continue
        for _role, sign, ref in entries:
            if sign == '+':
                if cat is None:
                    cat = forge_agents.catalogue(repo=repo)
                problems += [f'{task}: {p}' for p in ss.freeze_skill(data, ref, repo, cat)]
        task_skills[task] = current + entries
    if problems:
        for problem in problems:
            print(f'forge: {problem}', file=sys.stderr)
        return 2
    for task, current in task_agents.items():
        ss.write_task_agents(plan, task, current)
    for task, entries in task_skills.items():
        ss.write_task_skills(plan, task, entries)
    if given or (plan / ss.AGENTS_FILE).exists():
        # an agent already kept is refrozen only when named again: a plan keeps what it was approved with
        if data['roles'] or data['agents'] or data['skills'] or any(
                ss.read_task_agents(plan, t) or ss.read_task_skills(plan, t) for t in tasks):
            ss.save_plan(plan, data)
    return 0


def cmd_table(args) -> int:
    lines = ss.table_lines(args.plan)
    if lines:
        print('agents and skills:')
        print('\n'.join(lines))
    return 0


def cmd_check(args) -> int:
    plan = Path(args.plan)
    if not (plan / ss.AGENTS_FILE).exists() and not any(
            ss.task_file(plan, r['id'], 'agent').exists() or ss.task_file(plan, r['id'], 'skills').exists()
            for r in ss.tasks_of(plan)):
        if args.json:
            print(json.dumps({'errors': [], 'notes': [], 'tasks': {}}))
        return 0
    result = ss.check_plan(plan)
    if args.json:
        print(json.dumps(result, indent=1, sort_keys=True))
    else:
        for note in result['notes']:
            print(f'forge: note: {note}', file=sys.stderr)
        for error in result['errors']:
            print(f'forge: {error}', file=sys.stderr)
    return 3 if result['errors'] else 0


def cmd_spec(args) -> int:
    try:
        data = ss.spec(args.plan, args.task, args.role)
    except ss.Refused as exc:
        return fail(f'{args.task} {args.role}: {exc}', 3)
    if data is None:
        try:
            os.unlink(args.out)
        except OSError:
            pass
        return 0
    ss._write_atomic(Path(args.out), json.dumps(data, indent=1, sort_keys=True) + '\n')
    print(args.out)
    return 0


def cmd_prepare(args) -> int:
    try:
        spec_data = json.loads(Path(args.spec).read_text(encoding='utf-8'))
    except (OSError, ValueError) as exc:
        return fail(f'cannot read the agent spec {args.spec}: {exc}', 2)
    try:
        record = ss.prepare(spec_data, args.harness, args.role, args.run_dir, args.repo, args.prompt, also=args.also or ())
    except ss.Refused as exc:
        what = f'agent {spec_data["agent"]["name"]}' if spec_data.get('agent') else "the task's skills"
        return fail(f'{what} on {args.harness}: {exc}', 3)
    print(ss.summary(record), file=sys.stderr)
    return 0


def cmd_show(args) -> int:
    try:
        record = json.loads(Path(args.record).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return 1
    print(ss.summary(record))
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog='forge-skillset.py', description=__doc__.split('\n\n')[0],
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='command', metavar='COMMAND')
    p = sub.add_parser('freeze')
    p.add_argument('plan')
    p.add_argument('--repo')
    for role in ss.ROLES:
        p.add_argument(f'--{role}-agent', dest=f'{role}_agent')
        for tier in ss.TIERS:
            p.add_argument(f'--{role}-agent-{tier}', dest=f'{role}_agent_{tier}')
    p.add_argument('--task-agent', action='append')
    p.add_argument('--task-skills', action='append')
    p.set_defaults(func=cmd_freeze)
    p = sub.add_parser('check')
    p.add_argument('plan')
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=cmd_check)
    p = sub.add_parser('table')
    p.add_argument('plan')
    p.set_defaults(func=cmd_table)
    p = sub.add_parser('spec')
    p.add_argument('plan')
    p.add_argument('task')
    p.add_argument('role', choices=ss.ROLES)
    p.add_argument('out')
    p.set_defaults(func=cmd_spec)
    p = sub.add_parser('prepare')
    p.add_argument('--spec', required=True)
    p.add_argument('--harness', required=True)
    p.add_argument('--role', required=True)
    p.add_argument('--run-dir', required=True)
    p.add_argument('--repo')
    p.add_argument('--also', action='append', metavar='DIR', help='another repository that the agent reads')
    p.add_argument('--prompt')
    p.set_defaults(func=cmd_prepare)
    p = sub.add_parser('show')
    p.add_argument('record')
    p.set_defaults(func=cmd_show)
    args = parser.parse_args(argv)
    if not getattr(args, 'func', None):
        parser.print_help(sys.stderr)
        return 2
    return args.func(args)


if __name__ == '__main__':
    forge_utf8.again()
    sys.exit(main())
