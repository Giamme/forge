#!/usr/bin/env python3
"""External steps (#227): tasks.tsv rows forge never runs.

A row whose dwarf cell is `external` is a step done outside forge: a spike that measures and merges
nothing, a sign-off the user owns, a look check against a design, a dependency choice. It takes part
in deps like any task, but the scheduler never dispatches it and no model reviews it. Once its own
deps have merged it is EXTERNAL ("waiting on a person"), and its dependents wait until someone runs

  forge control done <plan> <id> --evidence "<url or text>"

which records the evidence in tasks/<id>/external.json and marks the step MERGED (tasks/<id>/merged),
so every reader that waits for a merged dependency waits for it the same way.

Its tasks/<id>/prompt.md says who does it and when it counts as done, one line each:

  owner: user            (or agent: the agent driving forge)
  done when: the spike note says go or no-go, with the bundle size

  forge_external.py check <plan>          plan time: every external row has an owner and a done-when line
  forge_external.py table <plan>          the approval table's block of external steps
  forge_external.py waiting <plan>        the run summary's block: open steps, owner, since when, the command
  forge_external.py results <plan> <id>   the results.tsv third cell of a done step (`external: <evidence>`)
  forge_external.py line <plan> <id>      the scheduler's `forge: needs you:` line for an open step
  forge_external.py describe <plan> <id>  `owner <who>, done when <what>`, for a refusal that names the step

Standard library only.
"""
from __future__ import annotations

import json
import re
import shlex
import sys
import time
from pathlib import Path

KIND = 'external'          # the dwarf cell
STATUS = 'EXTERNAL'        # tasks/<id>/status while the step waits on its owner
OWNERS = ('user', 'agent')
RECORD = 'external.json'   # tasks/<id>/external.json: evidence, by, at (written by `forge control done`)
SINCE = 'external.since'   # tasks/<id>/external.since: when the step started waiting (epoch seconds)
EVIDENCE_MAX = 4000

_FIELD = re.compile(r'^\s*(?:[-*]\s*)?\**\s*(owner|done[ _-]?when)\s*\**\s*:\s*(.*?)\s*$', re.IGNORECASE)


def rows(plan) -> list:
    try:
        text = (Path(plan) / 'tasks.tsv').read_text(encoding='utf-8', errors='replace')
    except OSError:
        return []
    return [line.split('\t') for line in text.splitlines() if line.strip() and not line.startswith('#')]


def ids(plan) -> list:
    """The external steps of a plan, in row order."""
    return [row[0] for row in rows(plan) if len(row) >= 5 and row[4].strip() == KIND]


def is_external(plan, task: str) -> bool:
    return task in ids(plan)


def parse(text: str) -> dict:
    """{owner, done_when} from a prompt.md: the first `owner:` and `done when:` lines; None when missing."""
    found = {'owner': None, 'done_when': None}
    for line in (text or '').splitlines():
        match = _FIELD.match(line)
        if not match:
            continue
        key = 'owner' if match.group(1).lower() == 'owner' else 'done_when'
        if found[key] is None and match.group(2):
            found[key] = match.group(2).strip()
    if found['owner'] is not None:
        found['owner'] = found['owner'].lower()
    return found


def info(plan, task: str) -> dict:
    """What the step is: owner, done_when, title; and its state: done (the record) or waiting since."""
    root = Path(plan) / 'tasks' / task
    try:
        prompt = (root / 'prompt.md').read_text(encoding='utf-8', errors='replace')
    except OSError:
        prompt = ''
    out = parse(prompt)
    title = next((row[6] for row in rows(plan) if row and row[0] == task and len(row) >= 7), '')
    out.update(id=task, title=title, done=record(plan, task), since=_since(root))
    return out


def problems(plan, task: str) -> list:
    """Why the step's prompt.md does not describe an external step; empty when it does."""
    root = Path(plan) / 'tasks' / task
    if not (root / 'prompt.md').is_file():
        return [f"task '{task}' is an external step but tasks/{task}/prompt.md is missing"]
    found = info(plan, task)
    out = []
    if found['owner'] not in OWNERS:
        out.append(f"task '{task}' is an external step: tasks/{task}/prompt.md needs an 'owner: user' or "
                   f"'owner: agent' line" + (f" (it says '{found['owner']}')" if found['owner'] else ''))
    if not found['done_when']:
        out.append(f"task '{task}' is an external step: tasks/{task}/prompt.md needs a 'done when: ...' line")
    return out


def record(plan, task: str) -> dict | None:
    try:
        data = json.loads((Path(plan) / 'tasks' / task / RECORD).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _since(root: Path):
    try:
        value = float((root / SINCE).read_text().strip())
    except (OSError, ValueError):
        return None
    return value


def mark_waiting(plan, task: str) -> None:
    """The scheduler's mark: the step's deps have merged and it now waits on its owner."""
    root = Path(plan) / 'tasks' / task
    root.mkdir(parents=True, exist_ok=True)
    if not (root / SINCE).exists():
        (root / SINCE).write_text('%d\n' % int(time.time()))
    (root / 'status').write_text(STATUS + '\n')


def one_line(text: str, limit: int = 300) -> str:
    text = ' '.join((text or '').split())
    return text if len(text) <= limit else text[:limit - 1] + '…'


def owner_word(owner) -> str:
    return 'the agent driving forge' if owner == 'agent' else 'you'


def done_command(plan, task: str) -> str:
    return 'forge control done %s %s --evidence "<url or text>"' % (shlex.quote(str(plan)), shlex.quote(task))


def ago(since, now=None) -> str:
    if since is None:
        return ''
    seconds = max(0, int((now or time.time()) - since))
    for size, word in ((86400, 'd'), (3600, 'h'), (60, 'm')):
        if seconds >= size:
            return '%d%s' % (seconds // size, word)
    return '%ds' % seconds


def waiting_line(plan, task: str) -> str:
    """`forge: needs you: <id> EXTERNAL (<owner>: <done when>) -> <command>`, in the form of the scheduler's
    other waiting lines (#193)."""
    found = info(plan, task)
    return 'forge: needs you: %s %s (owner %s: %s) -> %s' % (
        task, STATUS, found['owner'] or '?', one_line(found['done_when'] or found['title'] or 'see prompt.md', 160),
        done_command(plan, task))


def _status(plan, task: str) -> str:
    root = Path(plan) / 'tasks' / task
    if (root / 'merged').exists():
        return 'MERGED'
    try:
        return (root / 'status').read_text().strip() or 'PENDING'
    except OSError:
        return 'PENDING'


def open_steps(plan) -> list:
    """The steps waiting on their owner now (EXTERNAL), with info."""
    return [info(plan, task) for task in ids(plan) if _status(plan, task) == STATUS]


def cmd_check(plan) -> int:
    found = [line for task in ids(plan) for line in problems(plan, task)]
    for line in found:
        print('forge: ' + line, file=sys.stderr)
    return 2 if found else 0


def cmd_table(plan) -> int:
    steps = ids(plan)
    if not steps:
        return 0
    print('external steps: %d, done outside forge (no model, no review); each waits for '
          '`forge control done <plan> <id> --evidence ...`' % len(steps))
    for task in steps:
        found = info(plan, task)
        print('  %s  owner %s: %s' % (task, found['owner'] or '?', one_line(found['done_when'] or '', 200)))
    return 0


def cmd_waiting(plan) -> int:
    steps = open_steps(plan)
    if not steps:
        return 0
    print('waiting on a person (external steps; their dependents start once each is marked done):')
    for found in steps:
        since = ago(found['since'])
        print('  %s: owner %s%s: %s' % (found['id'], found['owner'] or '?', ' for ' + since if since else '',
                                         one_line(found['done_when'] or found['title'] or '', 200)))
        print('    mark it done with: ' + done_command(plan, found['id']))
    print()
    return 0


def results_cell(plan, task: str) -> str:
    done = record(plan, task)
    if not done or not done.get('evidence'):
        return 'external'
    return 'external: ' + one_line(done['evidence'], 500).replace('\t', ' ')


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if len(argv) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    command, plan = argv[0], argv[1]
    if command == 'check':
        return cmd_check(plan)
    if command == 'table':
        return cmd_table(plan)
    if command == 'waiting':
        return cmd_waiting(plan)
    if command in ('results', 'line', 'describe') and len(argv) == 3:
        if command == 'describe':
            found = info(plan, argv[2])
            print('owner %s, done when %s' % (found['owner'] or '?', one_line(found['done_when'] or '?', 160)))
        else:
            print(results_cell(plan, argv[2]) if command == 'results' else waiting_line(plan, argv[2]))
        return 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == '__main__':
    sys.exit(main())
