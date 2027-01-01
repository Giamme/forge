#!/usr/bin/env python3
"""A failed review whose every blocking finding needs a file outside its task (#149), and what came in of those files.

    forge-contract.py outside --qa-last FILE --threshold T | forge_outside.py <plan> <task>

Reads the findings that forge-contract.py lists. Exits 1, and writes nothing, unless at least one of them blocks, every
one that blocks names a file outside the task, and no such file is one of the task's own. Otherwise it writes
tasks/<task>/outside.json, one object per path:

    path          as the finding names it; one of another repository of the run has that one's name in front
    owner         the first task that declares it, or null; owners: all of them (forge_owner.py)
    owner_status  that task's status: MERGED, what its status file says, PENDING without one; null without an owner
    came_in       only where the integration branch has changed the path since the base that this task's work was
                  reviewed on: [{task, commit}], oldest first, task null for a commit that is no merge of a task
    waits         only where nothing came in and the owner has not merged. `task`: the owner starts only once this
                  task has merged. `owner`: forge reviews this task again once the owner's change has merged, which
                  it does where every blocking finding names such a path or one that came in

and `repo`, the name of the repository, where it is another one than the task's. Prints `overtaken` when one path at least of each blocking finding came in. Tasks run side by side: what a review
asks for may be there by the time it ends, done by the task that owns the file. The review is then about a state that is
gone, and forge looks again before it asks a person (overtaken_task in forge-lib-remerge.sh).

    forge_outside.py --describe <plan> <task>    the lines of decision.md about these paths
    forge_outside.py --came-in <plan> <task>     one line for each path that came in, for the reviewer and the run's output
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import forge_owner  # noqa: E402
import forge_posix  # noqa: E402
import forge_repos  # noqa: E402

MERGE = re.compile(r'forge: merge (\S+)$')       # merge_task's message


def _text(path: Path) -> str:
    try:
        return path.read_text(encoding='utf-8').strip()
    except OSError:
        return ''


def _status(plan: Path, task: str) -> str:
    root = plan / 'tasks' / task
    return 'MERGED' if (root / 'merged').exists() else _text(root / 'status') or 'PENDING'


def came_in(plan: Path, task: str, path: str) -> list:
    """What changed the path on the integration branch since the task's base, oldest first. In another repository of the run it is
    since the state that the task's review saw there."""
    where, path = forge_repos.locate(plan, task, path)
    if where and where != forge_repos.own(plan, task):
        home = forge_repos.named(forge_repos.run_of(plan)[0], where).home
        seen = dict(line.split('\t', 1) for line in _text(plan / 'tasks' / task / forge_repos.OTHERS).splitlines() if '\t' in line)
        base = seen.get(where) or _text(home / 'integration.base')
    else:
        home, base = forge_repos.of_task(plan, task).home, _text(plan / 'tasks' / task / 'base_ref')
    root = _text(home / 'wt_root')
    if not root or not base or path.startswith('-'):
        return []
    integration = os.path.join(forge_posix.host_path(root), '_integration')
    # Along the branch's own line: a merge counts as one change, by the task that it brought in.
    # A person's own log.showSignature puts a line about each signature between them.
    log = subprocess.run(['git', '-c', 'log.showSignature=false', '-C', integration, 'log', '--first-parent', '--reverse',
                          '--format=%H%x09%s', f'{base}..HEAD', '--', f':(top,literal){path}'],
                         capture_output=True, text=True, encoding='utf-8', errors='replace')
    if log.returncode:
        return []
    found = []
    for line in log.stdout.splitlines():
        commit, _, subject = line.partition('\t')
        merged = MERGE.match(subject)
        found.append(dict(task=merged.group(1) if merged else None, commit=commit[:12]))
    return found


def _after(plan: Path, task: str) -> set:
    """The tasks that start only once `task` has merged: those that depend on it, and those that depend on them."""
    rows = [line.split('\t') for line in _text(plan / 'tasks.tsv').splitlines() if line and not line.startswith('#')]
    found = {task}
    while True:
        more = {row[0] for row in rows if len(row) > 1 and found & set(row[1].split(','))} - found
        if not more:
            return found - {task}
        found |= more


def report(plan: Path, task: str, findings: list) -> tuple:
    """(outside.json's list, whether it is overtaken), or (None, False) where the stop does not apply."""
    blocking = [f for f in findings if f.get('blocking')]
    if not blocking or any(not f.get('outside') for f in blocking):
        return None, False
    items, later = {}, _after(plan, task)
    blocking = [dict(f, outside=[forge_repos.told(plan, task, path) for path in f['outside']]) for f in blocking]
    for path in dict.fromkeys(p for f in blocking for p in f['outside']):
        if not forge_owner.outside(plan, task, path):
            return None, False
        owners, where = forge_owner.owners(plan, path, task), forge_repos.locate(plan, task, path)[0]
        items[path] = dict(path=path, owner=owners[0] if owners else None, owners=owners,
                           owner_status=_status(plan, owners[0]) if owners else None)
        if where != forge_repos.own(plan, task):
            items[path]['repo'] = where
        changes = came_in(plan, task, path)
        if changes:
            items[path]['came_in'] = changes
        elif owners and items[path]['owner_status'] != 'MERGED':
            items[path]['waits'] = 'task' if owners[0] in later else 'owner'
    if not all(any('came_in' in items[p] or items[p].get('waits') == 'owner' for p in f['outside']) for f in blocking):
        for item in items.values():      # what is still to come in would not be the whole of what the review asks for
            if item.get('waits') == 'owner':
                del item['waits']
    return list(items.values()), all(any('came_in' in items[p] for p in f['outside']) for f in blocking)


def by(changes: list) -> str:
    """`build-deploy (1a2b3c4d5e6f)`, for what changed a path."""
    return ', '.join('%s (%s)' % (c['task'] or 'a commit', c['commit']) for c in changes)


def describe(items: list) -> list:
    lines = []
    for item in items:
        owner, changes = item.get('owner'), item.get('came_in')
        line = '%s \u2014 declared by %s' % (item['path'], '%s (%s)' % (owner, item.get('owner_status') or 'PENDING')
                                             if owner else 'no task')
        if changes:
            line += ', and changed by ' + by(changes) + ' after the copy that was reviewed was made'
        elif item.get('waits') == 'task':
            line += ', which starts only once this task has merged'
        elif item.get('waits') == 'owner':
            line += ': once a change of it has merged, forge reviews this task again by itself'
        elif item.get('owner_status') == 'MERGED':
            line += ', and unchanged since the copy that was reviewed was made'
        elif item.get('repo') and not owner:
            line += f', and this task changes another repository than {item["repo"]}'
        lines.append(line)
    return lines


def main(argv: list) -> int:
    mode = argv.pop(0) if argv and argv[0] in ('--describe', '--came-in') else None
    if len(argv) != 2:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    plan, task = Path(argv[0]), argv[1]
    target = plan / 'tasks' / task / 'outside.json'
    if mode:
        items = json.loads(target.read_text(encoding='utf-8'))
        print('\n'.join(describe(items) if mode == '--describe' else
                        ['%s: changed by %s' % (i['path'], by(i['came_in'])) for i in items if i.get('came_in')]))
        return 0
    items, overtaken = report(plan, task, json.load(sys.stdin))
    if items is None:
        return 1
    draft = target.with_name('.outside.json.tmp')
    draft.write_text(json.dumps(items, indent=1) + '\n', encoding='utf-8')
    forge_posix.replace(draft, target)
    if overtaken:
        print('overtaken')
    return 0


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8', newline='\n')
    sys.exit(main(sys.argv[1:]))
