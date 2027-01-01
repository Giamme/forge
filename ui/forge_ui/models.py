"""Model leaderboard facts: one row per task (with its attempts) and per review, for every run.

Rows are facts, not scores: the page aggregates them. Outcomes follow forge's own labelling
(scripts/forge_dataset/export.py `_attempts`/`_outcome`): an attempt that says nothing about the
implementer is censored, never counted as a failure.
"""
from __future__ import annotations

from collections import OrderedDict
import importlib.util
import json
import math
import os
from pathlib import Path
import sys
import threading
import time

from forge_ui import executions, findings, reader


_MAX_ROWS = 50000
_MAX_WARNINGS = 500
_RUNNING_S = 120
_SIZE = 4096
_PASS = ('PASS', 'MERGED')
_TIERS = ('low', 'medium', 'high')
_LOCK = threading.Lock()
_ASKED = threading.Lock()
_WAITING = [0]         # who asks for the facts now: one works them out, the others wait for it
_RUNS = OrderedDict()  # realpath -> (signature, computed at, facts)
# realpath -> the balanced profile's recommendation, or None when that file could not be read.
# Kept for the process, including a failure: the next server picks up an edited file, not this one.
_RECOMMENDED = {}
_REC_LOCK = threading.Lock()


def _alias(spec):
    return (spec.split(':', 1)[0] or None) if isinstance(spec, str) else None


_DATASET = Path(__file__).resolve().parents[2] / 'scripts' / 'forge_dataset' / '__init__.py'
_SIDE_LOCK = threading.Lock()
_SIDE_FN = {}


def _is_side_role():
    """forge_dataset.is_side_role, loaded read-only the way reader loads forge_infra. None when it cannot be."""
    with _SIDE_LOCK:
        if 'fn' in _SIDE_FN:
            return _SIDE_FN['fn']
        fn = None
        scripts = str(_DATASET.parents[1])
        inserted = scripts not in sys.path
        if inserted:
            sys.path.insert(0, scripts)
        try:
            spec = importlib.util.spec_from_file_location(
                'forge_dataset_for_ui', _DATASET,
                loader=findings._ReadOnlyLoader('forge_dataset_for_ui', str(_DATASET)))
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            candidate = getattr(module, 'is_side_role', None)
            fn = candidate if callable(candidate) else None
        except Exception:
            fn = None
        finally:
            if inserted and scripts in sys.path:
                sys.path.remove(scripts)
        _SIDE_FN['fn'] = fn
        return fn


_NAMES = _DATASET.parent / 'names.py'
_NAME_FN = {}


def _dispatch_name():
    """forge_dataset.names.dispatch_name, loaded read-only. None when it cannot be."""
    with _SIDE_LOCK:
        if 'fn' in _NAME_FN:
            return _NAME_FN['fn']
        fn = None
        try:
            spec = importlib.util.spec_from_file_location(
                'forge_dataset_names_for_ui', _NAMES,
                loader=findings._ReadOnlyLoader('forge_dataset_names_for_ui', str(_NAMES)))
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            candidate = getattr(module, 'dispatch_name', None)
            fn = candidate if callable(candidate) else None
        except Exception:
            fn = None
        _NAME_FN['fn'] = fn
        return fn


def _named(model):
    """The alias a model row is counted under: an alias that has since moved to a newer model
    names its old dispatches by the alias that resolves to their model today (`terra-5.6`)."""
    if not model:
        return None
    fn = _dispatch_name()
    if fn is None:
        return model.get('alias')
    try:
        return fn(dict(alias=model.get('alias'), model=model.get('model'), harness=model.get('harness'))) or model.get('alias')
    except Exception:
        return model.get('alias')


def side_role(role) -> bool:
    """A side dispatch: harvested `side_*`, or the on-disk role `side` (`is_side_role` rejects the bare name).

    Not an attempt. A shadow review is a separate flag on the execution; this is only the role.
    """
    if role == 'side':
        return True
    fn = _is_side_role()
    if fn is not None:
        return bool(fn(role))
    return isinstance(role, str) and role.startswith('side_')


def _group_scope(item) -> bool:
    """A group review: one QA dispatch for several tasks, not one task's review of record.

    The execution may say so (`scope`, or dataset.json's `scope`). A path under
    `groups/<gid>/` says so too, which is how a scan of that dir is recognized before
    the execution dict carries the field. A task whose id is `groups` lives under `tasks/`.
    """
    if item.get('scope') == 'group':
        return True
    dataset = getattr(item, 'dataset', None)
    if isinstance(dataset, dict) and dataset.get('scope') == 'group':
        return True
    rel = getattr(item, 'rel', None)
    if not isinstance(rel, str) or not rel:
        return False
    head, _, _ = rel.partition('/')
    return head == 'groups'


def _primary_qa(item) -> bool:
    """The review of record for an attempt. A shadow review, a side dispatch and a group review are not one."""
    role = item['role']
    return (role == 'qa' and not item['shadow'] and role != 'qa_shadow' and not side_role(role)
            and not _group_scope(item))


def _builtin_profiles_path():
    """scripts/forge_decide/builtin_profiles.json, located from this package the way reader._forge_infra finds
    scripts/forge_infra.py. Read as data: forge-ui never imports forge_decide."""
    return Path(__file__).resolve().parents[2] / 'scripts' / 'forge_decide' / 'builtin_profiles.json'


def _first_spec(pool):
    """The first spec of a tier's routing pool, or None when the pool does not start with one."""
    if isinstance(pool, list) and pool and isinstance(pool[0], str) and pool[0]:
        return pool[0]
    return None


def _recommended_from(data):
    """balanced's dwarf per tier: the first spec of each routing.dwarf pool. None when that profile is not there."""
    profiles = data.get('profiles') if isinstance(data, dict) else None
    body = profiles.get('balanced') if isinstance(profiles, dict) else None
    routing = body.get('routing') if isinstance(body, dict) else None
    pools = routing.get('dwarf') if isinstance(routing, dict) else None
    if not isinstance(pools, dict):
        return None
    dwarf = {}
    for tier in _TIERS:
        spec = _first_spec(pools.get(tier))
        if spec:
            dwarf[tier] = spec
    if not dwarf:
        return None
    source = body.get('source')
    return dict(profile='balanced', source=source if isinstance(source, str) else '', dwarf=dwarf)


def _load_recommended(path):
    try:
        data = json.loads(Path(path).read_text(encoding='utf-8'))
    except (OSError, ValueError, RecursionError):
        return None
    return _recommended_from(data)


def recommended():
    """The balanced built-in profile's dwarf per tier, or None when its file cannot be read. Cached per process."""
    path = _builtin_profiles_path()
    try:
        key = os.path.realpath(path)
    except OSError:
        key = os.fspath(path)
    with _REC_LOCK:
        if key not in _RECOMMENDED:
            _RECOMMENDED[key] = _load_recommended(path)
        return _RECOMMENDED[key]


def _attempt_rows(rd, name):
    """{n: (status, dwarf spec)} from attempts.tsv, oldest first. Infra-refunded rows spent no
    attempt; a QA-only resume reuses its number, so the number's last row holds its status."""
    rows = {}
    for label, row in rd.rows(name, 3):
        try:
            n = int(row[1])
        except ValueError:
            rd.warn(label, 'invalid attempt')
            continue
        status = row[2].strip()
        if not status or status == 'INFRA' or (len(row) > 3 and reader._nullable(row[3].strip())):
            continue
        rows[n] = (status, (row[4].strip() or None) if len(row) > 4 else None)
    return dict(sorted(rows.items()))


def _outcome(status, dwarfs, reviews):
    if status in _PASS:
        return 'pass', None
    if status == 'FAIL':
        return 'fail', None
    if status in ('TIMEOUT', 'ERROR'):
        # Both come from the implementer, the reviewer or forge's own steps between them; only an
        # implementer that ran out of time failed the task.
        if reviews:
            return 'censored', 'reviewer_' + status.lower()
        last = dwarfs[-1] if dwarfs else None
        if status == 'TIMEOUT' and last is not None and (last['exit_code'] == 7 or last['timed_out']):
            return 'fail', None
        code = last['exit_code'] if last is not None else None
        return 'censored', ('dwarf_' if code not in (0, None) else 'forge_') + status.lower()
    return 'censored', status.lower()


def _attempts(rows, execs, plan_spec):
    result = []
    for n, (status, logged) in rows.items():
        dwarfs = [item for item in execs if item['role'] == 'dwarf' and item['attempt'] == n]
        reviews = [item for item in execs if _primary_qa(item) and item['attempt'] == n]
        outcome, reason = _outcome(status, dwarfs, reviews)
        last = dwarfs[-1] if dwarfs else None
        model = last['model'] if last is not None else None
        if model:
            spec, source = model['spec'], 'execution'
        elif logged:
            spec, source = logged, 'attempts.tsv'
        elif n == 1 and plan_spec:
            spec, source = plan_spec, 'plan'
        else:
            spec = source = None
        verdict = reviews[-1]['verdict'] if reviews else None
        result.append(dict(n=n, alias=_named(model) if model else _alias(spec), spec=spec, source=source,
                           outcome=outcome, reason=reason, gate=outcome == 'pass' and verdict == 'FAIL',
                           gate_fail=outcome == 'fail' and verdict == 'PASS',
                           model_s=last['phases'].get('model') if last is not None else None,
                           duration_s=last['duration_s'] if last is not None else None,
                           tokens=dict(last['tokens']) if last is not None and last['tokens'] else None,
                           timed_out=bool(last is not None and last['timed_out'])))
    return result


def _censor_steered(attempts, rd, base):
    """A person's message (#134: `forge control steer`) went into an attempt: from it on, the task's attempts say
    nothing about the implementer alone, so they are censored, as forge dataset leaves them out."""
    marked = [row['n'] for row in attempts if reader._nonempty(rd, f"{base}/steered.{row['n']}.jsonl")]
    if not marked:
        return attempts
    first = min(marked)
    for row in attempts:
        if row['n'] >= first:
            row['outcome'], row['reason'], row['gate'], row['gate_fail'] = 'censored', 'steered', False, False
    return attempts


def _route(rd, base):
    explored, propensity = rd.exists(base + '/route.explored'), None
    for n, line in enumerate((rd.text(base + '/route.jsonl') or '').splitlines(), 1):
        obj = rd.object(f'{base}/route.jsonl line {n}', line) if line.strip() else None
        if obj is None:
            continue
        explored = explored or obj.get('explored') is True
        value = obj.get('propensity')
        # The newest decision is the one the task ran with.
        propensity = float(value) if type(value) in (int, float) and math.isfinite(value) else propensity
    return explored, propensity


def _reviews(key, ident, execs, shadows):
    rows = []
    for item in execs:
        if _primary_qa(item) and item['state'] == 'done':
            model = item['model'] or {}
            rows.append(dict(run=key, task=ident, n=item['attempt'], kind='primary', alias=_named(model),
                             spec=model.get('spec'), verdict=item['verdict'], findings=item['findings'],
                             duration_s=item['duration_s'], tokens=item['tokens'], agreement=None, primary_alias=None))
    for entry, items, _ in shadows:
        if entry['status'] != 'done':
            continue
        model = (items[-1]['model'] if items else None) or {}
        spec = entry['spec'] if isinstance(entry['spec'], str) else model.get('spec')
        primaries = [item for item in execs if _primary_qa(item)
                     and item['attempt'] == entry['attempt'] and item['model']]
        rows.append(dict(run=key, task=ident, n=entry['attempt'], kind='shadow', alias=_named(model) or _alias(spec),
                         spec=spec, verdict=entry['verdict'], findings=entry['findings'],
                         duration_s=entry['duration_s'], tokens=items[-1]['tokens'] if items else None,
                         agreement=entry['agreement'],
                         primary_alias=_named(primaries[-1]['model']) if primaries else _alias(entry['primary'])))
    return rows


def _repos_of(summary, identity):
    """{name: (its checkout, its root)} of the repositories of a run, the first one first; of the one of an ordinary run by ''."""
    run = reader._with_repo(dict(summary), identity)
    return {one['name']: (one['path'], one['root']) for one in run['repos']} if 'repos' in run else {'': (summary['repo'], run['repo_root'])}


def _facts(path, summary, places):
    rd = reader._Read(path)
    rd.keep = False
    key = summary['key']
    first = next(iter(places.values()))

    def row_of(where):
        return dict(run=key, repo=where[0], repo_root=where[1], created=summary['created'])

    # A review has no repo of its own: its row has the grouping key of its task's repository. That of a whole run in several
    # has the first one's, and all of them.
    def reviewed(rows, where, **more):
        return [dict(row, repo_root=where[1], **more) for row in rows]
    tasks, reviews = [], []
    if summary['kind'] == 'solo':
        execs = reader._solo_execs(rd, reader._solo_status(rd), reader._history(rd, 'attempts.tsv'))
        tasks.append(dict(row_of(first), task='solo', kind='solo', difficulty=None, explored=False, propensity=None,
                          final_status=reader._solo_status(rd), accepted=False,
                          attempts=_attempts(_attempt_rows(rd, 'attempts.tsv'), execs, reader._role_spec(rd, 'dwarf')),
                          escalations=[]))
        reviews += reviewed(_reviews(key, 'solo', execs, []), first)
    else:
        for task in reader._tasks(rd):
            base = f'tasks/{task["id"]}'
            task['attempts'], task['attempt'] = reader._attempt_state(rd, base)
            execs = reader._task_execs(rd, task)
            shadows = reader._shadows(rd, task['id'], execs)
            explored, propensity = _route(rd, base)
            # A scripted task (#142) ran a command, not a model: its attempts are no implementer's result.
            # Its reviews still count for the reviewer.
            scripted = task['dwarf'] in ('script', 'external')
            where = places.get(task.get('repo', ''), first)
            tasks.append(dict(row_of(where), task=task['id'], kind='plan', difficulty=task['difficulty'] or None,
                              explored=explored, propensity=propensity, final_status=task['status'],
                              accepted=reader._nonempty(rd, base + '/accepted.by'),
                              attempts=[] if scripted else _censor_steered(
                                  _attempts(_attempt_rows(rd, base + '/attempts.tsv'), execs, task['dwarf']), rd, base),
                              escalations=[{'n': item['attempt'], 'from': item['from'], 'to': item['to']}
                                           for item in reader._history(rd, base + '/escalations.tsv', True)]))
            reviews += reviewed(_reviews(key, task['id'], execs, shadows), where)
        items = executions.review_dirs(rd)[0]
        published = reader._published(rd)
        for index, item in enumerate(items):
            review, execs, _ = reader._final_review(rd, item, index == 0, published)
            if review['state'] != 'done':
                continue
            run = execs[-1] if execs else None
            model = (run['model'] if run else None) or {}
            spec = review['spec'] or model.get('spec')
            row = dict(run=key, task=None, n=None, kind='final', alias=_named(model) or _alias(spec),
                       spec=spec, verdict=review['verdict'] if review['verdict'] in ('PASS', 'FAIL') else None,
                       findings=review['findings'], duration_s=review['duration_s'],
                       tokens=run['tokens'] if run else None, agreement=None, primary_alias=None)
            reviews += reviewed([row], first, **(dict(repo_roots=[root for _repo, root in places.values()]) if len(places) > 1 else {}))
    order = ('run', 'task', 'kind', 'repo', 'repo_root', 'difficulty', 'created', 'explored', 'propensity',
             'final_status', 'accepted', 'attempts', 'escalations')
    return dict(tasks=[{name: row[name] for name in order} for row in tasks], reviews=reviews,
                warnings=[f'{key}: {item}' for item in rd.warnings])


def _signature(summary, places):
    # The grouping key is part of the signature: a root that appears later must reach the cached rows.
    return (summary['updated'], summary['task_count'], json.dumps(summary['counts'], sort_keys=True),
            summary['final_review'], tuple(root for _repo, root in places.values()))


def _cached(path, summary, now, places, give_way):
    real = os.path.realpath(path)
    sig = _signature(summary, places)
    hit = _RUNS.get(real)
    if hit is not None and hit[0] == sig and not ('RUNNING' in summary['counts'] and now - hit[1] > _RUNNING_S):
        _RUNS.move_to_end(real)
        return hit[2]
    give_way(lambda: _WAITING[0])
    facts = _facts(path, summary, places)
    _RUNS[real] = (sig, now, facts)
    _RUNS.move_to_end(real)
    while len(_RUNS) > _SIZE:
        _RUNS.popitem(last=False)
    return facts


def collect(found, give_way=lambda waiting: None):
    """Models: the facts of every run of `found` ((path, source) pairs), newest run first. `give_way` is called before
    each run that is read, with what says how many requests wait for these facts: a first look at thousands of runs
    takes a while, and the other pages are answered meanwhile."""
    with _ASKED:
        _WAITING[0] += 1
    try:
        return _collect(found, give_way)
    finally:
        with _ASKED:
            _WAITING[0] -= 1


def _collect(found, give_way):
    # One computation at a time: a cold cache reads every run once, not once per request.
    with _LOCK:
        now = time.time()
        runs = [(path, summary, identity) for path, _source, summary, identity in reader.summaries(found)]
        runs.sort(key=lambda item: item[1]['updated'] if item[1]['updated'] is not None else float('-inf'), reverse=True)
        tasks, reviews, warnings, count, truncated = [], [], [], 0, False
        for path, summary, identity in runs:
            if len(tasks) + summary['task_count'] > _MAX_ROWS:
                truncated = True
                break
            facts = _cached(path, summary, now, _repos_of(summary, identity), give_way)
            tasks += facts['tasks']
            reviews += facts['reviews']
            warnings += facts['warnings']
            count += 1
        return dict(generated=now, runs=count, truncated=truncated, tasks=tasks, reviews=reviews,
                    warnings=warnings[:_MAX_WARNINGS], recommended=recommended())
