"""Deep retro (#275): warning signs in a run's own records. No model call.

Retro notes hold what agents chose to report. Some forge faults look normal to every agent in
the run; the #146 one is the model: a task stopped during its review was sent back to the
implementer, which made no new changes, and the attempt failed as an identical diff. The
records show that sequence. This module reads them and lists each spot that looks like a
fault. A sign is a clue, never a finding: it names the task, the attempt and the record it
came from, and only the orchestrator's review, citing a record, turns it into a retro note.

Signs, in the order they are reviewed (the first ``limit`` are; the rest are left out):

- ``identical-diff``: a task failed because its retry's diff was identical to the previous
  attempt (``tasks/<id>/qa.last``). Says when that previous attempt has no judged row in
  ``attempts.tsv``: it was never reviewed, the #146 shape.
- ``left-running``: a task's status is RUNNING, or ``scheduler.live`` names a pid, while no
  scheduler is alive.
- ``no-verdict``: a review ended without a verdict (an ``UNKNOWN`` row in ``attempts.tsv``).
- ``attempt-mismatch``: the attempt counter (``tasks/<id>/attempt``) and ``attempts.tsv``
  disagree on a task that has finished: the counter is below an attempt that was judged, or
  a finished attempt has no row.
- ``repeated-work``: a retry repeated work that was already judged: an attempt number judged
  twice, or an attempt after a PASS row.
- ``refused-then-worked``: ``control.log`` has a request that forge refused and the same
  request (action, task, key) applied later.

``save`` writes ``retro/signs.json`` and one ``retro_sign`` dataset event per sign. ``review``
records the orchestrator's outcome for one sign in ``retro/signs.reviewed.jsonl``; an outcome
other than ``normal`` also stores a retro note (``source: deep``), but only when the quote it
cites is in the record it names, inside the plan dir.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import tempfile
import time

import forge_posix

KINDS = ('identical-diff', 'left-running', 'no-verdict', 'attempt-mismatch', 'repeated-work',
         'refused-then-worked')
OUTCOMES = ('forge', 'user', 'normal', 'unsure')
DEFAULT_LIMIT = 5
SIGNS = 'signs.json'
REVIEWED = 'signs.reviewed.jsonl'
# The message forge writes to qa.last when it refuses an identical retry (forge-parallel.sh).
IDENTICAL = 'The retry changed nothing: the diff is byte-identical to the previous attempt.'
# Rows of attempts.tsv that a review judged. INFRA, STALE, BOUNCED and the like were not.
JUDGED = ('PASS', 'FAIL', 'UNKNOWN')
# A task that is still in the middle of something, or never started: the counter can lead the rows.
UNFINISHED = ('', 'RUNNING', 'PENDING', 'BLOCKED', 'IMPLEMENTED', 'INFRA', 'INTERRUPTED', 'STALE')
QUOTE_MIN = 8
QUOTE_MAX = 400


class Refused(Exception):
    """The review cannot be recorded: unknown sign, over the limit, or no supporting record."""


# --- the check -------------------------------------------------------------------

def limit() -> int:
    """How many signs the orchestrator reviews. FORGE_RETRO_DEEP_LIMIT, else 5."""
    raw = os.environ.get('FORGE_RETRO_DEEP_LIMIT', '').strip()
    if raw.isdigit():
        return int(raw)
    return DEFAULT_LIMIT


def check(plan) -> list:
    """Every sign in the plan's records, in review order. Reads files only."""
    plan = _require_plan(plan)
    found = []
    tasks = _task_ids(plan)
    for task in tasks:
        tdir = plan / 'tasks' / task
        rows = _attempt_rows(tdir)
        status = _status(tdir)
        counter = _int(_first_line(tdir / 'attempt'))
        found.extend(_identical(task, tdir, rows, counter))
        found.extend(_no_verdict(task, rows))
        found.extend(_mismatch(task, status, rows, counter))
        found.extend(_repeated(task, rows))
    found.extend(_left_running(plan, tasks))
    found.extend(_refused_then_worked(plan))
    order = {kind: index for index, kind in enumerate(KINDS)}
    found.sort(key=lambda sign: (order[sign['kind']], sign.get('task') or '', sign.get('attempt') or 0))
    seen, unique = set(), []
    for sign in found:
        if sign['id'] in seen:
            continue
        seen.add(sign['id'])
        unique.append(sign)
    return unique


def _sign(kind, task, attempt, record, detail) -> dict:
    parts = [kind, task or 'run']
    if attempt is not None:
        parts.append(str(attempt))
    return {'id': ':'.join(parts), 'kind': kind, 'task': task, 'attempt': attempt,
            'record': record, 'detail': detail}


def _identical(task, tdir: Path, rows, counter) -> list:
    if IDENTICAL not in _text(tdir / 'qa.last'):
        return []
    detail = 'failed as identical to the previous attempt.'
    previous = counter - 1 if counter else None
    if previous and previous >= 1 and not any(row['attempt'] == previous and row['status'] in JUDGED
                                              for row in rows):
        detail += (' Attempt %d has no judged row in attempts.tsv, so its code was never reviewed.'
                   % previous)
    return [_sign('identical-diff', task, counter, 'tasks/%s/qa.last' % task, detail)]


def _no_verdict(task, rows) -> list:
    return [_sign('no-verdict', task, row['attempt'], 'tasks/%s/attempts.tsv' % task,
                  'the review of attempt %s ended without a verdict (UNKNOWN).' % row['attempt'])
            for row in rows if row['status'] == 'UNKNOWN']


def _mismatch(task, status, rows, counter) -> list:
    if counter is None or not rows or status in UNFINISHED:
        return []
    judged = [row['attempt'] for row in rows if row['status'] in JUDGED and row['attempt'] is not None]
    numbers = [row['attempt'] for row in rows if row['attempt'] is not None]
    if judged and counter < max(judged):
        detail = 'the attempt counter is %d, but attempts.tsv judged attempt %d.' % (counter, max(judged))
    elif status in ('PASS', 'FAIL', 'MERGED') and numbers and counter > max(numbers):
        detail = ('the attempt counter is %d, but the last attempt in attempts.tsv is %d.'
                  % (counter, max(numbers)))
    else:
        return []
    return [_sign('attempt-mismatch', task, counter, 'tasks/%s/attempt' % task, detail)]


def _repeated(task, rows) -> list:
    found = []
    judged = {}
    passed = None
    for row in rows:
        number = row['attempt']
        if number is None:
            continue
        if passed is not None and number > passed and row['status'] not in ('INFRA', 'STALE'):
            found.append(_sign('repeated-work', task, number, 'tasks/%s/attempts.tsv' % task,
                               'attempt %d ran after attempt %d had passed review.' % (number, passed)))
            passed = None
        if row['status'] in JUDGED:
            if number in judged:
                found.append(_sign('repeated-work', task, number, 'tasks/%s/attempts.tsv' % task,
                                   'attempt %d was judged twice (%s, then %s).'
                                   % (number, judged[number], row['status'])))
            judged[number] = row['status']
        if row['status'] == 'PASS':
            passed = number
    return found


def _left_running(plan: Path, tasks) -> list:
    if _scheduler_alive(plan):
        return []
    found = []
    live = _json(plan / 'scheduler.live')
    if isinstance(live, dict) and isinstance(live.get('pid'), int):
        found.append(_sign('left-running', None, None, 'scheduler.live',
                           'scheduler.live names pid %d, which is not running.' % live['pid']))
    for task in tasks:
        if _status(plan / 'tasks' / task) == 'RUNNING':
            counter = _int(_first_line(plan / 'tasks' / task / 'attempt'))
            found.append(_sign('left-running', task, counter, 'tasks/%s/status' % task,
                               'the task is still marked RUNNING, and no scheduler is alive.'))
    return found


def _refused_then_worked(plan: Path) -> list:
    refused = {}
    found = []
    for line in _text(plan / 'control.log').splitlines():
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if not isinstance(entry, dict) or entry.get('outcome') not in ('refused', 'applied'):
            continue
        key = (str(entry.get('action')), str(entry.get('task')), str(entry.get('key')))
        if entry['outcome'] == 'refused':
            refused.setdefault(key, str(entry.get('reason') or 'no reason given'))
        elif key in refused:
            action, task, _key = key
            found.append(_sign('refused-then-worked', None if task == 'None' else task, None, 'control.log',
                               '`%s` was refused (%s), then applied.' % (action, refused.pop(key))))
    return found


def _scheduler_alive(plan: Path) -> bool:
    live = _json(plan / 'scheduler.live')
    if not isinstance(live, dict) or not isinstance(live.get('pid'), int):
        return False
    try:
        import forge_proc
        return forge_proc.still_running(live['pid'], live.get('id'))
    except Exception:
        return False


# --- saved check and reviews ------------------------------------------------------

def save(plan) -> dict:
    """Run the check, write retro/signs.json, and emit one retro_sign event per sign."""
    plan = _require_plan(plan)
    signs = check(plan)
    document = {'checked': int(time.time()), 'limit': limit(), 'signs': signs}
    directory = plan / 'retro'
    directory.mkdir(parents=True, exist_ok=True)
    _atomic(directory / SIGNS, json.dumps(document, ensure_ascii=False, indent=2, sort_keys=True) + '\n')
    for sign in signs:
        _event(plan, 'retro_sign', sign)
    return document


def load(plan):
    """The saved check, or None when deep mode has not saved one."""
    data = _json(Path(plan) / 'retro' / SIGNS)
    if not isinstance(data, dict) or not isinstance(data.get('signs'), list):
        return None
    return data


def reviews(plan) -> dict:
    """sign id -> its last recorded review."""
    found = {}
    for line in _text(Path(plan) / 'retro' / REVIEWED).splitlines():
        try:
            item = json.loads(line)
        except ValueError:
            continue
        if isinstance(item, dict) and isinstance(item.get('sign'), str):
            found[item['sign']] = item
    return found


def summary(plan):
    """The saved signs with their outcomes and the counts the report shows, or None."""
    data = load(plan)
    if data is None:
        return None
    cap = data.get('limit') if isinstance(data.get('limit'), int) else DEFAULT_LIMIT
    done = reviews(plan)
    signs = []
    for index, sign in enumerate(data['signs']):
        if not isinstance(sign, dict) or not isinstance(sign.get('id'), str):
            continue
        item = dict(sign)
        item['left_out'] = index >= cap
        review = done.get(sign['id'])
        if review:
            item['outcome'] = review.get('outcome')
        signs.append(item)
    reviewed = sum(1 for item in signs if item.get('outcome'))
    return {'found': len(signs), 'reviewed': reviewed, 'left_out': max(0, len(signs) - cap),
            'pending': sum(1 for item in signs if not item['left_out'] and not item.get('outcome')),
            'limit': cap, 'signs': signs}


def review(plan, sign_id, outcome, record=None, quote=None, summary_text=None, type_=None) -> dict:
    """Record the orchestrator's outcome for one sign; store a deep note when it is not `normal`.

    A note needs evidence from the run: `record` is a file inside the plan dir and `quote` a
    piece of it (whitespace collapsed). Without both, or when the quote is not there, nothing
    is stored and Refused says why.
    """
    import forge_retro
    plan = _require_plan(plan)
    if outcome not in OUTCOMES:
        raise Refused('outcome must be one of %s' % ', '.join(OUTCOMES))
    data = summary(plan)
    if data is None:
        raise Refused('no saved check: run `forge retro signs %s --save` first' % plan)
    sign = next((item for item in data['signs'] if item['id'] == sign_id), None)
    if sign is None:
        raise Refused('no sign %s in this run' % sign_id)
    if sign['left_out']:
        raise Refused('sign %s is past the review limit of %d' % (sign_id, data['limit']))
    entry = {'sign': sign_id, 'outcome': outcome, 't': int(time.time())}
    note = None
    if outcome != 'normal':
        if not summary_text or not summary_text.strip():
            raise Refused('a %s outcome needs --summary' % outcome)
        rel, excerpt = _evidence(plan, record, quote)
        entry.update(record=rel, quote=excerpt)
        kind = type_ if type_ in forge_retro.TYPES else ('forge-bug' if outcome == 'forge' else 'other')
        note = forge_retro.deep_note(plan, sign, kind=kind, fixable_by=outcome, summary=summary_text,
                                     record=rel, quote=excerpt)
    elif record:
        rel, excerpt = _evidence(plan, record, quote)
        entry.update(record=rel, quote=excerpt)
    directory = plan / 'retro'
    directory.mkdir(parents=True, exist_ok=True)
    with (directory / REVIEWED).open('a', encoding='utf-8', newline='\n') as handle:
        handle.write(json.dumps(entry, ensure_ascii=False, sort_keys=True) + '\n')
    _event(plan, 'retro_sign_review', dict(entry, kind=sign['kind'], task=sign.get('task'),
                                           attempt=sign.get('attempt')))
    return {'review': entry, 'note': note}


def _evidence(plan: Path, record, quote):
    if not record or not quote:
        raise Refused('cite the run: --record FILE (inside the plan dir) and --quote TEXT from it')
    root = plan.resolve()
    path = (plan / record).resolve()
    try:
        rel = path.relative_to(root)
    except ValueError:
        raise Refused('--record must be a file inside the plan dir: %s' % record) from None
    if not path.is_file():
        raise Refused('no such record in this run: %s' % rel.as_posix())
    collapsed = _collapse(quote)
    if len(collapsed) < QUOTE_MIN:
        raise Refused('--quote must be at least %d characters of the record' % QUOTE_MIN)
    if collapsed not in _collapse(_text(path)):
        raise Refused('the quote is not in %s' % rel.as_posix())
    return rel.as_posix(), collapsed[:QUOTE_MAX]


# --- records ---------------------------------------------------------------------

def _task_ids(plan: Path) -> list:
    found = []
    for line in _text(plan / 'tasks.tsv').splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        name = line.split('\t', 1)[0].strip()
        if _safe(name) and name not in found:
            found.append(name)
    return [name for name in found if (plan / 'tasks' / name).is_dir()]


def _attempt_rows(tdir: Path) -> list:
    rows = []
    for line in _text(tdir / 'attempts.tsv').splitlines():
        cols = line.split('\t')
        if len(cols) < 3:
            continue
        rows.append({'attempt': _int(cols[1]), 'status': cols[2].strip().upper()})
    return rows


def _status(tdir: Path) -> str:
    if (tdir / 'merged').exists():
        return 'MERGED'
    words = _text(tdir / 'status').split()
    return words[0].upper() if words else ''


def _safe(name) -> bool:
    return bool(name) and name not in ('.', '..') and not re.search(r'[/\\\x00]', name)


def _int(value):
    if value is None:
        return None
    text = str(value).strip()
    return int(text) if text.isdigit() else None


def _collapse(text: str) -> str:
    return ' '.join((text or '').split())


def _text(path: Path) -> str:
    try:
        return path.read_text(encoding='utf-8', errors='replace')
    except OSError:
        return ''


def _first_line(path: Path):
    for line in _text(path).splitlines():
        if line.strip():
            return line.strip()
    return None


def _json(path: Path):
    try:
        return json.loads(_text(path) or 'null')
    except ValueError:
        return None


def _require_plan(plan) -> Path:
    path = Path(plan)
    if not path.is_dir():
        raise FileNotFoundError(path)
    return path


def _atomic(path: Path, text: str) -> None:
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix='.' + path.name + '.')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8', newline='\n') as handle:
            handle.write(text)
        forge_posix.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def _event(plan: Path, name: str, values: dict) -> None:
    """One dataset event. Fail-open: retro/signs.json and signs.reviewed.jsonl are the record."""
    try:
        import forge_retro
        forge_retro.event(plan, name, values)
    except Exception:
        return
