"""What a plan's agents and a task's own skills are, and what one attempt really had (#239), read from the plan
dir as forge writes it (scripts/forge_skillset.py):

  <plan>/agents.json           the agents the plan names, frozen at `plan`, and its agent per role and tier
  <plan>/tasks/<id>/agent      a task's own agent per role (`dwarf=ui`, `qa=-`)
  <plan>/tasks/<id>/skills     a task's forced (+S) and blocked (-S) skills, `dwarf:` or `qa:` for one role
  attempts/<role>-<id>/<role>.skills
                               one attempt's record: its agent and mode, each skill and how it was given,
                               what was blocked and hidden, notes, and what claude said it loaded

Every file is read through the reader's capped helpers, and only what the page shows is passed on: never a
stage folder, an argv or an environment.
"""
from __future__ import annotations

import json
import re

TIERS = ('high', 'medium', 'low')
ROLES = ('dwarf', 'qa')
RECORD_MAX = 256 << 10
_LIST_MAX = 200


def _json(text):
    try:
        value = json.loads(text) if text else None
    except (ValueError, RecursionError):
        return None
    return value if isinstance(value, dict) else None


def _words(value, limit=_LIST_MAX):
    return [str(v) for v in value[:limit] if isinstance(v, (str, int, float))] if isinstance(value, list) else []


def _text(value):
    return value if isinstance(value, str) and value else None


def skill_lines(text):
    """[(role or None, '+' or '-', skill)] of a task's skills file; a line that is not one is skipped."""
    out = []
    for raw in (text or '').splitlines()[:_LIST_MAX]:
        line = re.sub(r'(^|\s)#.*', '', raw).strip()
        role = None
        head, sep, rest = line.partition(':')
        if sep and head in ROLES and rest[:1] in ('+', '-'):
            role, line = head, rest.strip()
        if line[:1] in ('+', '-') and line[1:].strip():
            out.append((role, line[0], line[1:].strip()))
    return out


def _changes(entries, role):
    forced, blocked = [], []
    for entry_role, sign, name in entries:
        if entry_role in (None, role):
            target = blocked if sign == '-' else forced
            if name not in target:
                target.append(name)
    return [n for n in forced if n not in blocked], blocked


def task_agents(reader, task_id, difficulty, repo=None):
    """TaskDetail.agents: {dwarf: {agent, from, forced, blocked}, qa: {...}, skills: [lines], agents: {name: ...}}
    for a plan task, or None when the plan names no agent and the task no skill. `from` is task, a tier, role
    (the plan's agent for every task) or null. `repo` is the task's repository in a run of several: an agent of its
    own under a name that another one uses too is kept as `<repo>/<name>`."""
    plan = _json(reader.text('agents.json'))
    own = reader.text(f'tasks/{task_id}/agent')
    lines = reader.text(f'tasks/{task_id}/skills')
    if plan is None and own is None and lines is None:
        return None
    roles = plan.get('roles') if plan and isinstance(plan.get('roles'), dict) else {}
    frozen = plan.get('agents') if plan and isinstance(plan.get('agents'), dict) else {}
    per_task = {}
    for line in (own or '').splitlines():
        role, _, name = line.strip().partition('=')
        if role in ROLES and name.strip():
            per_task[role] = name.strip()
    entries = skill_lines(lines)
    out, used = {}, set()
    for role in ROLES:
        name, where = None, None
        if per_task.get(role):
            name, where = (None if per_task[role] == '-' else per_task[role]), 'task'
        else:
            tiers = roles.get(role) if isinstance(roles.get(role), dict) else {}
            if difficulty in TIERS and tiers.get(difficulty):
                name, where = (None if tiers[difficulty] == '-' else tiers[difficulty]), difficulty
            elif tiers.get('any') and tiers['any'] != '-':
                name, where = tiers['any'], 'role'
        name = name if isinstance(name, str) else None
        forced, blocked = _changes(entries, role)
        out[role] = {'agent': name, 'from': where, 'forced': forced, 'blocked': blocked}
        if name:
            used.add(name)
    out['skills'] = [f'{r + ":" if r else ""}{sign}{ref}' for r, sign, ref in entries]
    agents = {}
    for name in sorted(used):
        agent = next((frozen[key] for key in (f'{repo}/{name}', name) if isinstance(frozen.get(key), dict)), {})
        agents[name] = {'mode': _text(agent.get('mode')), 'fallback': _text(agent.get('fallback')),
                        'roles': _words(agent.get('roles')), 'level': _text(agent.get('level')),
                        'description': _text(agent.get('description')),
                        'skills': [s.get('name') for s in agent.get('skills') or [] if isinstance(s, dict)
                                   and isinstance(s.get('name'), str)]}
    out['agents'] = agents
    return out


def attempt_record(reader, rel):
    """ExecutionDetail.skills: the display part of an attempt's `<role>.skills` record, or None without one."""
    record = _json(reader.text(rel, RECORD_MAX + 1) if reader.exists(rel) else None)
    if record is None:
        return None
    skills = []
    for item in record.get('skills') or []:
        if isinstance(item, dict) and isinstance(item.get('name'), str):
            skills.append({k: item[k] for k in ('name', 'id', 'how', 'as', 'why') if isinstance(item.get(k), str)})
        if len(skills) >= _LIST_MAX:
            break
    return {
        'agent': _text(record.get('agent')), 'agent_level': _text(record.get('agent_level')),
        'agent_from': _text(record.get('agent_from')), 'asked_mode': _text(record.get('asked_mode')),
        'mode': _text(record.get('mode')), 'harness': _text(record.get('harness')), 'skills': skills,
        'forced': _words(record.get('forced')), 'blocked': _words(record.get('blocked')),
        'hidden': _words(record.get('hidden')), 'notes': _words(record.get('notes'), 20),
        'instructions': record.get('instructions') is True,
        'loaded': _words(record.get('loaded')) if isinstance(record.get('loaded'), list) else None,
        'unexpected': _words(record.get('unexpected')) if isinstance(record.get('unexpected'), list) else None,
    }
