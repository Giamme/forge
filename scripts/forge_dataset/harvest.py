"""Readers that turn forge's run artifacts into dataset events.

Live capture (capture.py) and the importer share these, so a run captured live and the
same run imported later produce the same rids and the same shapes, and INSERT OR IGNORE
keeps whichever arrived first.

Every reader takes what it needs from IMMUTABLE places whenever one exists: the
per-execution `attempts/<role>-<uuid>/` dir that forge-runtime.py fills at the end of
every dispatch. Task-level files (changes.diff, qa.last, status) are mutable and outlive
the execution that wrote them -- a dwarf that fails returns before changes.diff is
refreshed, so a naive read would credit the previous attempt's diff to the failed one.
begin() therefore snapshots each task file's (inode, mtime, size), and finish() only
attributes a file to this execution when that signature changed.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import re
import subprocess
import time
from pathlib import Path

from . import SCRIPTS, put_blob, put_file, repo_id, sha256
import forge_decompose  # noqa: E402  (scripts/ is on sys.path once the package is imported)
import forge_legacy  # noqa: E402
import forge_repos  # noqa: E402

DISPATCH_ROLES = ('dwarf', 'qa', 'planner', 'side')
# The file role stays `side`. Harvest records side_<kind> (see dispatch_event);
# attempt statistics tell those apart with forge_dataset.is_side_role.
# `script` is tasks/<id>/run, not a model dispatch. Import and live capture treat
# attempts/script-* as a pipeline execution, so events_for records no dispatch for it.
PIPELINE_ROLES = ('task', 'solo', 'verification', 'parallel', 'script')
TASKS_COLS = ('id', 'deps', 'difficulty', 'files', 'dwarf', 'qa', 'title')
STRUCTURED = ('codex', 'claude', 'openclaude', 'grok', 'opencode', 'pi', 'kimi', 'copilot', 'qwen',
              'vibe')   # as forge-runtime.py's: .last is the message, not the log
# Plan files that change what a plan decides, added to its rid only when present (see plan_event).
PLAN_RID_LATER = ('decompose_level', 'shadow_qa', 'shadow_rate', 'explore', 'reviewer_session', 'reviewer_session_rate',
                  'implementer_session', 'pre_review_tests', 'review_fixes', 'retro_mode', 'brief', 'brief_scope', 'brief_model',
                  'summaries', 'summaries_model', 'retry_per_model')

# Files a task or solo execution may write. begin() snapshots their signatures so
# finish() can tell this execution's outputs from what an earlier one left behind.
WATCHED = (
    'status', 'attempt', 'resume', 'noretry', 'changes.diff', 'changes.prev.diff', 'committed.diff',
    'drift.txt', 'guard.txt', 'qa.last', 'dwarf.last', 'qa.gate', 'known_issues.md',
    'retry_findings.md', 'reviewed.commit', 'base_ref', 'infra.txt', 'dwarf.memory', 'qa.memory',
    'baseline.capsule', 'capsule.md', 'subset.jev.txt', 'qa.effort.jev', 'qa.jev.json', 'jev.json',
    'verdict', 'existing.diff', 'start.tree', 'reviewed.tree', 'context.md',
    'verification.status', 'verification.exit', 'verification.command', 'verification.log',
    'verification.retry.log', 'verification.flaky', 'verification.coverage.txt',
    'verification.jev.json', 'verification.runs.tsv', 'verification.commit', 'verification.fingerprint',
    'verification.lanes.json', 'results.tsv',
    'prereview.failed', 'bounced', 'message.failed', 'cutoff.failed', 'needs_input.md', 'lateral.tsv',
    'decision.md', 'decisions.tsv', 'ledger.tsv',
    'prompt.md', 'approach.md', 'prompt.dispatched', 'approach.dispatched', 'stale.diff',
)

# The markers of an attempt forge sent back without a review, and the kind each one records.
SENT_BACK = (('prereview.failed', 'prereview'), ('bounced', 'bounce'), ('message.failed', 'message'),
             ('cutoff.failed', 'cutoff'))

_VERDICT = re.compile(r'^FORGE_VERDICT: (PASS|FAIL)([ \t]+(—|–|-)( .*)?)?[ \t]*$')
_LEARNING = re.compile(r'^\s*FORGE_LEARNING:\s*(.+)$')

_contract = None


def contract():
    """forge-contract.py, loaded by path: its file name is not importable."""
    global _contract
    if _contract is None:
        spec = importlib.util.spec_from_file_location('forge_contract', SCRIPTS / 'forge-contract.py')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        _contract = module
    return _contract


# --- small readers -------------------------------------------------------------------

def text(path: Path, limit: int | None = None) -> str | None:
    try:
        data = Path(path).read_bytes()
    except OSError:
        return None
    if limit is not None:
        data = data[:limit]
    return data.decode('utf-8', 'replace')


def first_line(path: Path) -> str | None:
    value = text(path, 4096)
    if value is None:
        return None
    value = value.strip().splitlines()
    return value[0].strip() if value else ''


def kv(path: Path) -> dict:
    """key=value lines (`.resolved`, `.infra`, `infra.txt`); a repeated key keeps the last."""
    result = {}
    for line in (text(path) or '').splitlines():
        if '=' in line:
            key, _, value = line.partition('=')
            result[key.strip()] = value.strip()
    return result


def read_json(path: Path) -> dict | None:
    try:
        value = json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return None
    return value if isinstance(value, dict) else None


def write_json(path: Path, value: dict) -> None:
    temporary = path.with_name('.%s.%d' % (path.name, os.getpid()))
    temporary.write_text(json.dumps(value, indent=2, sort_keys=True) + '\n')
    temporary.replace(path)


def as_int(value) -> int | None:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return None


def as_text(value) -> str | None:
    """A non-empty string, or None. A missing tier field and a JSON null both land here."""
    if isinstance(value, str):
        value = value.strip()
        return value or None
    return None


def signature(path: Path) -> list | None:
    try:
        st = path.stat()
    except OSError:
        return None
    return [st.st_ino, st.st_mtime_ns, st.st_size]


def snapshot(root: Path) -> dict:
    return {name: signature(root / name) for name in WATCHED if (root / name).exists()}


def produced(root: Path, before: dict | None, name: str) -> bool:
    """Whether this execution wrote `name`. Unknown history (no snapshot) means no."""
    now = signature(root / name)
    if now is None or before is None:
        return False
    return before.get(name) != now


def verdict_of(message: str | None) -> str:
    """forge_verdict (forge-artifact.sh), in Python: only a standalone last line counts."""
    lines = [line for line in (message or '').splitlines() if line.strip()]
    if not lines:
        return 'UNKNOWN'
    match = _VERDICT.match(lines[-1].rstrip('\r'))
    return match.group(1) if match else 'UNKNOWN'


def learnings(message: str | None) -> list:
    out = []
    for line in (message or '').splitlines():
        match = _LEARNING.match(line)
        if match:
            out.append(match.group(1).strip()[:2000])
    return out


def findings(message: str | None) -> list:
    return parse_review(message)[0]


def review_tests(message: str | None) -> dict | None:
    """What a QA reply says about its tests; None when it does not, or the contract cannot load."""
    try:
        return contract().tests_report(message) if message else None
    except Exception:
        return None


def parse_review(message: str | None) -> tuple[list, bool]:
    """(findings, parsed): parsed is False when the contract's parser raised."""
    if not message:
        return [], True
    try:
        module = contract()
        parsed = module.parse_findings(message)
    except Exception:
        return [], False
    out = []
    for f in parsed:
        head = f.text.splitlines()[0] if f.text else ''
        item = dict(status=f.status, severity=f.severity, located=f.located, line=f.line,
                    head=module.split_facts(head)[0][:300])
        # #119: the facts suffix is kept apart, so a head reads as it did before it existed.
        found = module.facts(f.text)
        if found is not None:
            item['facts'] = found
        out.append(item)
    return out, True


def review_completeness(verdict: str | None, found: list, parsed: bool = True) -> str | None:
    """How fully a review's findings can be read, so a graded label is never a guess.

    clean        a PASS with no finding blocks: worst severity is none
    graded       every CONFIRMED finding carries P0-P3 and none is UNSTATED
    ungraded     a CONFIRMED finding without a severity, an UNSTATED one, or a FAIL whose
                 reasons are not CONFIRMED findings
    unparseable  no verdict line, or the parser failed: an empty list here means nothing
    """
    if verdict not in ('PASS', 'FAIL') or not parsed:
        return 'unparseable'
    if not found:
        return 'clean' if verdict == 'PASS' else 'ungraded'
    confirmed = [f for f in found if f.get('status') == 'CONFIRMED']
    if any(f.get('status') == 'UNSTATED' for f in found) or any(f.get('severity') is None for f in confirmed):
        return 'ungraded'
    if verdict == 'FAIL' and not confirmed:
        return 'ungraded'
    return 'graded'


def jsonl(path: Path) -> list:
    """The JSON objects of a line-per-record file; a torn or foreign line is skipped, not fatal."""
    out = []
    for line in (text(path) or '').splitlines():
        try:
            value = json.loads(line)
        except ValueError:
            continue
        if isinstance(value, dict):
            out.append(value)
    return out


def tasks_rows(path: Path) -> dict:
    rows = {}
    for line in (text(path) or '').splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        cells = line.split('\t')
        row = {name: (cells[i] if i < len(cells) else '') for i, name in enumerate(TASKS_COLS)}
        if row['id']:
            rows[row['id']] = row
    return rows


def split_list(value: str | None) -> list:
    if not value or value == '-':
        return []
    return [item.strip() for item in value.split(',') if item.strip()]


def diff_summary(diff: str | None) -> dict:
    """Changed files, per-file +/- counts, and a key that survives rebasing.

    The patch key hashes each file's added and removed lines (sorted, stripped), not the
    hunks' positions, so the same change landing on a moved base still matches.
    """
    files, current, binary = {}, None, set()
    for line in (diff or '').splitlines():
        if line.startswith('diff --git '):
            match = re.match(r'diff --git a/(.*) b/(.*)$', line)
            current = match.group(2) if match else line[11:]
            files.setdefault(current, [0, 0, []])
        elif current is None:
            continue
        elif line.startswith('Binary files') or line.startswith('GIT binary patch'):
            binary.add(current)
        elif line.startswith('+') and not line.startswith('+++'):
            files[current][0] += 1
            files[current][2].append('+' + line[1:].strip())
        elif line.startswith('-') and not line.startswith('---'):
            files[current][1] += 1
            files[current][2].append('-' + line[1:].strip())
    key = hashlib.sha256()
    for name in sorted(files):
        key.update(name.encode() + b'\0')
        for changed in sorted(files[name][2]):
            key.update(changed.encode('utf-8', 'replace') + b'\n')
    return dict(changed_files=sorted(files),
                numstat={name: [v[0], v[1]] for name, v in sorted(files.items())},
                binary=sorted(binary), patch_key=key.hexdigest()[:24] if files else None)


def blobs(**refs) -> dict:
    return {name: ref for name, ref in refs.items() if ref}


# --- where an execution belongs ------------------------------------------------------

def checked_in(folder: Path) -> tuple:
    """(plan, the repository, whether an integrate checked it) of a folder where the checks of a run write: the plan dir or one of its
    integrate-*, or in a run of several repositories the folder that one of them has in either, repos/<name>/ (forge_repos.py)."""
    name = None
    if folder.parent.name == forge_repos.FOLDER:
        name, folder = folder.name, folder.parent.parent
    tried = folder.name.startswith('integrate-')
    plan = folder.parent if tried else folder
    return plan, (name and forge_repos.named(plan, name)) or forge_repos.all_of(plan)[0], tried


def repo_of(plan: Path, task: str | None = None, group: str | None = None) -> str | None:
    """The repository that something in a plan is about: the task's own, or that of a group's tasks, where the run works in several of
    them, else the plan's."""
    if forge_repos.several(plan):
        if group and not task:
            import forge_groups
            try:
                task = next((one.members[0] for one in forge_groups.load(plan) if one.id == group), None)
            except (forge_groups.GroupError, OSError, ValueError):
                task = None
        if task:
            return forge_repos.of_task(plan, task).path
    return first_line(plan / 'repo')


def locate(root: str | Path, role: str | None = None) -> dict:
    """Which run, mode and task a dispatch or pipeline root belongs to, from the path alone.

    Env vars cannot carry this reliably (the orchestrator dispatches the planner by hand,
    and the importer has no env at all), so live capture and import both derive it from
    where forge put the files. The steps/nodes shape is an old record: a run made with
    Fractal, which forge 0.23 removed and the importer still reads.
    """
    p = Path(root).resolve()
    parts = p.parts
    ctx = dict(mode='adhoc', scope='run', run_dir=p, plan=None, task=None, repo=None,
               run_id=p.name, link=None)
    if 'steps' in parts and 'nodes' in parts:
        steps = len(parts) - 1 - parts[::-1].index('steps')
        nodes = len(parts) - 1 - parts[::-1].index('nodes')
        task_dir = Path(*parts[:nodes])
        run_dir = task_dir.parent.parent if task_dir.parent.name == 'tasks' else task_dir
        request = read_json(task_dir / 'request.json') or {}
        ctx.update(mode='fractal', scope='step', run_dir=run_dir, run_id=run_dir.name,
                   task='%s/%s' % (task_dir.name, parts[nodes + 1]) if nodes + 1 < steps else task_dir.name,
                   repo=request.get('repo') or request.get('source'), link=request.get('output'))
        return ctx
    plan = None
    if p.parent.parent.name == 'shadow' and (p.parent.parent.parent / 'tasks.tsv').exists():
        # <plan>/shadow/<task>/<attempt>-<k>: a shadow review (forge-shadow.py) of that task.
        plan, ctx['task'], ctx['scope'], ctx['shadow'] = p.parent.parent.parent, p.parent.name, 'task', True
    elif p.parent.parent.parent.name == 'side' and (p.parent.parent.parent.parent / 'tasks.tsv').exists():
        # <plan>/side/<kind>/<task>/<n>: a side dispatch (brief or summary) of that task.
        # The role is recorded as side_<kind> (see dispatch_event), the way a shadow
        # review is recorded as qa_shadow. n counts dispatches; it is not the attempt.
        kind = p.parent.parent.name
        plan, ctx['task'], ctx['scope'], ctx['side'] = (
            p.parent.parent.parent.parent, p.parent.name, 'task', kind)
    elif p.parent.name == 'groups' and (p.parent.parent / 'tasks.tsv').exists():
        # <plan>/groups/<gid>: one QA dispatch for a review=group group. Not a task.
        # Checked after shadow and side, and before a name prefix (final-review-*,
        # integrate-*), so a group id with one of those names stays a group.
        plan, ctx['task'], ctx['scope'], ctx['group'] = p.parent.parent, None, 'group', p.name
    elif p.parent.name == 'tasks' and (p.parent.parent / 'tasks.tsv').exists():
        plan, ctx['task'], ctx['scope'] = p.parent.parent, p.name, 'task'
    elif p.name.startswith('final-review-') and (p.parent / 'tasks.tsv').exists():
        plan, ctx['scope'] = p.parent, 'final_review'
    elif p.name == 'final-review' and p.parent.name.startswith('integrate-'):
        plan, ctx['scope'] = p.parent.parent, 'final_review'
    elif p.name.startswith('integrate-') and (p.parent / 'tasks.tsv').exists():
        plan, ctx['scope'] = p.parent, 'integrate'
    elif p.parent.name == forge_repos.FOLDER and (checked_in(p)[0] / 'tasks.tsv').exists():
        # <plan>/repos/<name>, or the same in an integrate-*: the checks of one repository of the run
        plan, where, tried = checked_in(p)
        ctx.update(scope='integrate' if tried else 'plan', repo=where.path)
    elif p.name.startswith('adopt-') and (p.parent / 'tasks.tsv').exists():
        plan, ctx['scope'] = p.parent, 'adopt'
    elif (p / 'tasks.tsv').exists() or (p / 'run_id').exists():
        plan, ctx['scope'] = p, 'plan'
    if plan is not None:
        ctx.update(mode='parallel', run_dir=plan, plan=plan, repo=ctx['repo'] or repo_of(plan, ctx['task'], ctx.get('group')),
                   run_id=first_line(plan / 'run_id') or plan.name)
        return ctx
    if (p / 'prompt.md').exists() and role != 'planner':
        ctx.update(mode='solo', repo=first_line(p / 'repo'))
    elif role == 'planner':
        ctx['mode'] = 'planning'
    if not ctx['repo']:
        for name in ('dwarf.resolved', 'planner.resolved'):
            repo = kv(p / name).get('repo')
            if repo:
                ctx['repo'] = repo
                break
    return ctx


def legacy_uid(run_dir: Path) -> str:
    return legacy_uid_for(run_dir, run_dir)


def legacy_uid_for(run_dir: Path, original: Path) -> str:
    """A stable id for a run captured before dataset.uid existed.

    `original` is where the run lived when it ran: an archive extracted elsewhere must
    get the same id as the dir it was made from. The earliest start is part of the key
    because /tmp plan paths get reused by later, unrelated runs.
    """
    starts = []
    for metrics in run_dir.glob('**/attempts/*/metrics.json'):
        if 'review-' in str(metrics.parent.parent.name):
            continue
        value = (read_json(metrics) or {}).get('wall_started')
        if isinstance(value, (int, float)):
            starts.append(value)
    earliest = '%.0f' % min(starts) if starts else ''
    return 'legacy-' + sha256(('%s\0%s\0%s' % (original, first_line(run_dir / 'run_id') or run_dir.name,
                                               earliest)).encode())[:24]


def run_uid(run_dir: Path, create: bool) -> str:
    path = Path(run_dir) / 'dataset.uid'
    value = first_line(path)
    if value:
        return value
    if create:
        from . import create_once
        import uuid
        return create_once(path, uuid.uuid4().hex)
    return legacy_uid(Path(run_dir))


# --- interventions: a human's (or the policy's) change of course ------------------------
# Escalations and control changes are point events, recorded at the moment they happen, but
# the run dir also keeps them (tasks/<id>/escalations.tsv, control.log). Their rid hangs on
# what they say rather than on when they were captured, so live capture and an import of the
# run dir agree on it and a missed live event is filled in later without a duplicate.

INTERVENTIONS = {
    'escalation': ('after_attempt', 'from', 'to', 'source'),
    'lateral': ('attempt', 'role', 'from', 'to', 'cause'),
    'control': ('at', 'actor', 'action', 'key', 'value', 'previous'),
}


def intervention_data(name: str, values: dict) -> dict:
    """The fields that identify an intervention, as the strings `--set k=v` delivers."""
    return {field: '' if values.get(field) is None else str(values[field]) for field in INTERVENTIONS[name]}


def intervention_rid(name: str, uid: str | None, task: str | None, values: dict) -> str:
    canonical = json.dumps([uid, task, intervention_data(name, values)], sort_keys=True)
    return 'event:%s:%s' % (name, sha256(canonical.encode())[:24])


# --- dispatch: one model call ----------------------------------------------------------

def session_record(attempt: Path, role: str, metrics: dict) -> tuple[str | None, str | None]:
    """The harness session, and whether this dispatch was asked to continue one.

    `<role>.session` is the id live capture published; `metrics.json` fills it in when an
    archive has the id and not the file. `<role>.continue` exists only when continuing was
    requested. `mode=continued` is the success. Any other mode, or a file with no mode, is
    `failed`: the request is what makes the judgment not independent, and a failed continue
    can still have printed a verdict.
    """
    recorded = first_line(attempt / (role + '.session'))
    if not recorded:
        value = metrics.get('session_id')
        recorded = value.strip() if isinstance(value, str) and value.strip() else None
    path = attempt / (role + '.continue')
    if not path.exists():
        return recorded, None
    return recorded, 'continued' if kv(path).get('mode') == 'continued' else 'failed'


def side_kind(root: Path, role: str, prov: dict | None = None) -> str | None:
    """The kind of a side dispatch (`brief`, `summary`), or None when this is not one.

    The files stay `side.*`. The kind lives in the directory `<plan>/side/<kind>/...`
    and, when a caller already knows it, in prov['side'].
    """
    if role != 'side':
        return None
    recorded = (prov or {}).get('side')
    if isinstance(recorded, str) and recorded and '/' not in recorded and recorded not in ('.', '..'):
        return recorded
    return locate(root, role).get('side')


def group_members(plan: Path, gid: str) -> list:
    """Task ids of `gid` in groups.tsv, in file order. Empty when the group is absent."""
    for line in (text(plan / 'groups.tsv') or '').splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        cells = line.split('\t')
        if len(cells) < 4 or cells[0] != gid:
            continue
        raw = cells[3].strip()
        if raw in ('', '-'):
            return []
        return [item.strip() for item in raw.split(',') if item.strip() and item.strip() != '-']
    return []


def member_rows(group_dir: Path) -> list:
    """members.tsv rows: round, task, reviewed commit, attempt. One row per member per round."""
    rows = []
    for line in (text(group_dir / 'members.tsv') or '').splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        cells = line.split('\t')
        if len(cells) < 4 or not cells[0].isdigit():
            continue
        rows.append(dict(round=int(cells[0]), task=cells[1], commit=cells[2], attempt=as_int(cells[3])))
    return rows


def _group_rounds(rows: list) -> list:
    rounds = []
    for row in rows:
        if row['round'] not in rounds:
            rounds.append(row['round'])
    return rounds


def group_qa_attempts(group_dir: Path) -> list:
    """QA attempt dirs under a group root, oldest first."""
    attempts = [path for path in (group_dir / 'attempts').glob('qa-*') if path.is_dir()]

    def started(path: Path):
        return ((read_json(path / 'metrics.json') or {}).get('wall_started') or 0, path.name)

    return sorted(attempts, key=started)


def assign_group_rounds(group_dir: Path) -> dict:
    """qa attempt dir name -> round, for an import. The round file is not the source.

    The file is incremented when the next round starts, so it may already name a round
    this dispatch did not review. members.tsv names the rounds that built a candidate.
    A dispatch that recorded its round (`group.round`, written by `_group` since the
    dispatch ended) is that round's. For the others: a reply copied to qa.round-<n>.last
    is that round's; remaining dispatches zip onto the rounds that have such a file, or
    onto every members.tsv round when none does. An oversized round writes members.tsv
    and no reply, so it takes no dispatch.
    """
    rounds = _group_rounds(member_rows(group_dir))
    assignment = {}
    used = set()
    unmatched = []
    attempts = []
    for attempt in group_qa_attempts(group_dir):
        recorded = (text(attempt / 'group.round') or '').strip()
        if recorded.isdigit():
            assignment[attempt.name] = int(recorded)
            used.add(int(recorded))
        else:
            attempts.append(attempt)
    for attempt in attempts:
        last = text(attempt / 'qa.last')
        matched = None
        if last is not None:
            for number in rounds:
                if number in used:
                    continue
                copy = group_dir / ('qa.round-%d.last' % number)
                if copy.is_file() and text(copy) == last:
                    matched = number
                    break
        if matched is None:
            unmatched.append(attempt)
        else:
            assignment[attempt.name] = matched
            used.add(matched)
    reviewed = [number for number in rounds if (group_dir / ('qa.round-%d.last' % number)).is_file()]
    pool = [number for number in (reviewed or rounds) if number not in used]
    for attempt, number in zip(unmatched, pool):
        assignment[attempt.name] = number
    return assignment


def group_judgments(plan: Path) -> dict:
    """(task id, attempt number) -> {group, round} for attempts a group QA dispatch judged.

    A members.tsv row whose round has no QA dispatch did not judge. The latest judged
    round for a pair wins.
    """
    judged = {}
    groups = Path(plan) / 'groups'
    if not groups.is_dir():
        return judged
    for group_dir in sorted(path for path in groups.iterdir() if path.is_dir()):
        assigned = set(assign_group_rounds(group_dir).values())
        if not assigned:
            continue
        for row in member_rows(group_dir):
            if row['round'] not in assigned or row['attempt'] is None or not row['task']:
                continue
            judged[(row['task'], row['attempt'])] = dict(group=group_dir.name, round=row['round'])
    return judged


def annotate_group_attempt(event: dict, tdir: Path) -> None:
    """Point a member attempt at the group review that judged it, and drop the copied task review.

    Settle and merge write that member's qa.last and qa.gate onto the task dir. Those are
    not a task-level review: the attempt keeps the link (`review_scope`, `group`, `round`)
    and the per-task review fields stay empty. An attempt with its own qa dispatch is
    left unchanged. An attempt no group judged gains no key, so a plan without a group
    review imports the same events as before.
    """
    if event.get('kind') != 'attempt' or Path(tdir).parent.name != 'tasks':
        return
    data = event.get('data')
    if not isinstance(data, dict):
        return
    if any(str(name).startswith('qa-') for name in (data.get('children') or [])):
        return
    plan = Path(tdir).parent.parent
    if not (plan / 'tasks.tsv').is_file():
        return
    link = group_judgments(plan).get((Path(tdir).name, event.get('attempt')))
    if not link:
        return
    data['review_scope'] = 'group'
    data['group'] = link['group']
    data['round'] = link['round']
    data['gate'] = None
    blobs = data.get('blobs')
    if isinstance(blobs, dict):
        blobs.pop('forge_note', None)


def dispatch_event(attempt: Path, root: Path, role: str, harness: str, rc, prov: dict, src: str = 'live') -> dict:
    metrics = read_json(attempt / 'metrics.json') or {}
    resolved = kv(attempt / (role + '.resolved'))
    infra = kv(attempt / (role + '.infra'))
    harness = harness or metrics.get('harness') or resolved.get('harness')
    message = text(attempt / (role + '.last'))
    session_id, session_continue = session_record(attempt, role, metrics)
    final_source = 'structured' if harness in STRUCTURED else 'log_copy'
    delivery = resolved.get('delivery') or 'custom'
    orphans = text(attempt / (role + '.orphans'))
    effort = resolved.get('effort')
    verdict = verdict_of(message) if message is not None else None
    found, parsed = parse_review(message) if role == 'qa' else ([], True)
    shadow = prov.get('shadow')
    kind = side_kind(root, role, prov)
    located = locate(root, role)
    # A group root stays a group even when an older provenance named a task. The dispatch
    # is one review of several tasks, so the event's task stays empty.
    group_root = located.get('scope') == 'group' or prov.get('scope') == 'group'
    scope = 'group' if group_root else prov.get('scope')
    task_id = None if group_root else prov.get('task')
    # A shadow review keeps the qa files and contract but is never a task's review, so it
    # gets its own role: nothing that reads qa dispatches mistakes it for the one that decided.
    # A side dispatch keeps the side files and is recorded as side_<kind>, so attempt
    # statistics can leave it out (forge_dataset.is_side_role). A group review keeps the
    # role qa; scope group is what leaves it out of one task's statistics.
    if kind:
        recorded_role = 'side_' + kind
    elif shadow and role == 'qa':
        recorded_role = 'qa_shadow'
    else:
        recorded_role = role
    data = dict(
        role=recorded_role, alias=resolved.get('alias'), harness=harness, model=resolved.get('model'),
        effort=None if not effort or effort.startswith('<') else effort,
        # metrics.json is the record finish() wrote. A run from before that record falls
        # back to the resolved line, which exists only when a tier was asked.
        service_tier=as_text(metrics.get('service_tier')) or as_text(resolved.get('service_tier')),
        speed=as_text(metrics.get('speed')), speed_reason=as_text(metrics.get('speed_reason')),
        yolo=resolved.get('yolo') == 'ON', passthrough=resolved.get('passthrough') == 'yes',
        clamped=resolved.get('clamped'), timeout=as_int(resolved.get('timeout')),
        timeout_source=resolved.get('timeout_source'), delivery=delivery,
        duration_s=as_int(resolved.get('duration_s')), exit=as_int(rc), exit_code=metrics.get('exit_code'),
        elapsed_s=metrics.get('elapsed_s'), wall_started=metrics.get('wall_started'),
        wall_ended=prov.get('wall_ended'), timed_out=(attempt / (role + '.timedout')).exists(),
        infra=infra or None, orphans=len((orphans or '').splitlines()) or None,
        tokens=dict(input=metrics.get('input_tokens'), cached_input=metrics.get('cached_input_tokens'),
                    output=metrics.get('output_tokens')),
        prompt_bytes=metrics.get('prompt_bytes'), final_source=final_source,
        verdict=verdict, findings=found, learnings=learnings(message),
        findings_parse=review_completeness(verdict, found, parsed) if role == 'qa' else None,
        tests=review_tests(message) if role == 'qa' else None,
        session_id=session_id, session_continue=session_continue,
        root=str(root), scope=scope, trigger=prov.get('trigger'),
        **({'shadow': shadow} if shadow else {}),
    )
    if group_root and role == 'qa':
        gid = located.get('group') or Path(root).name
        plan = located.get('plan') or Path(root).resolve().parent.parent
        # Live capture reads the round file, which holds the round in progress. An import
        # reads members.tsv: the file advances when the next round starts.
        data['group'] = gid
        data['members'] = group_members(plan, gid)
        if src == 'import':
            data['round'] = assign_group_rounds(Path(root)).get(Path(attempt).name)
        else:
            data['round'] = as_int(first_line(Path(root) / 'round'))
    prompt = None if delivery == 'native_review' else put_file(attempt / (role + '.prompt'), 'prompt')
    last = put_file(attempt / (role + '.last'), 'message' if final_source == 'structured' else 'log')
    return dict(rid=attempt.name, kind='dispatch', ts=prov.get('wall_ended') or time.time(), src=src,
                run=prov.get('run'), run_id=prov.get('run_id'), mode=prov.get('mode'),
                task=task_id, attempt=prov.get('attempt_now'), parent=prov.get('parent'),
                inv=prov.get('inv'), data=dict(data, blobs=blobs(prompt=prompt, message=last)))


# --- pipeline: a task attempt, a solo run, a verification, a whole run ----------------

def attempt_number(prov: dict, end: int | None, status: str | None, infra: dict) -> tuple[int | None, dict]:
    """Which attempt this execution was, and how it was spent.

    The counter is bumped after begin(), refunded on a dwarf-stage infra stop, and left
    alone by a QA-only resume, so the number alone is ambiguous.
    """
    start = prov.get('attempt_start')
    flags = dict(resumed=False, refunded=False)
    if start is None or end is None:
        return end, flags
    if end > start:
        return end, flags
    if status == 'INFRA' and infra.get('stage') == 'dwarf':
        flags['refunded'] = True
        return start + 1, flags
    flags['resumed'] = bool(prov.get('resume'))
    return start, flags


def children(root: Path, parent: str) -> list:
    found = []
    for path in sorted(Path(root).glob('attempts/*/dataset.json')):
        if (read_json(path) or {}).get('parent') == parent:
            found.append(path.parent.name)
    return found


def attempt_prompt_changed(status) -> bool:
    """Whether this attempt stopped unreviewed because its prompt or approach changed (#150).

    A store row from before the field exists reads as false: `.get` of a missing key, and
    this function is what writes the key. No re-import is required.
    """
    return status == 'STALE'


def requirement_blob(tdir: Path, stem: str):
    """The prompt or approach the implementer was dispatched with.

    `<stem>.dispatched` is that text when the attempt recorded it. An attempt from before
    the record falls back to `<stem>.md`. An empty `approach.dispatched` means there was
    no approach, stored the same way as a missing approach.md: no blob.
    """
    dispatched = tdir / (stem + '.dispatched')
    if dispatched.is_file():
        if stem == 'approach' and text(dispatched) == '':
            return None
        return put_file(dispatched, 'prompt')
    return put_file(tdir / (stem + '.md'), 'prompt')


def steered_of(tdir: Path, attempt) -> tuple[list, str | None]:
    """The messages `forge control steer` gave this attempt (#134), as `{actor, at, sha256, chars, mode}`,
    and their texts joined for the blob. An attempt nobody steered has `[]`. mode is `queued` (given with the
    prompt) or `live` (sent while the implementer ran, #252)."""
    if attempt is None:
        return [], None
    found, texts = [], []
    for line in (text(tdir / ('steered.%d.jsonl' % attempt)) or '').splitlines():
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if not isinstance(entry, dict) or not isinstance(entry.get('text'), str):
            continue
        found.append(dict(actor=entry.get('actor'), at=entry.get('at'), sha256=entry.get('sha256'),
                          chars=entry.get('chars'), mode='live' if entry.get('mode') == 'live' else 'queued'))
        texts.append(entry['text'])
    return found, ('\n\n---\n\n'.join(texts) if texts else None)


def task_event(attempt: Path, tdir: Path, rc, prov: dict, src: str = 'live') -> dict:
    before = prov.get('files')
    made = lambda name: produced(tdir, before, name)
    status = first_line(tdir / 'status')
    infra = kv(tdir / 'infra.txt') if made('infra.txt') else {}
    end = as_int(first_line(tdir / 'attempt'))
    number, flags = attempt_number(prov, end, status, infra)
    plan = tdir.parent.parent
    row = tasks_rows(plan / 'tasks.tsv').get(tdir.name, {})
    diff = text(tdir / 'changes.diff') if made('changes.diff') else None
    gate = first_line(tdir / 'qa.gate') if made('qa.gate') else None
    steered, steer_text = steered_of(tdir, end)
    data = dict(
        status=status, exit=as_int(rc), attempt_start=prov.get('attempt_start'), attempt_end=end,
        trigger=prov.get('trigger'), **flags,
        dwarf=row.get('dwarf'), qa=row.get('qa'), difficulty=row.get('difficulty'),
        title=row.get('title'), deps=split_list(row.get('deps')), declared_files=split_list(row.get('files')),
        base_ref=first_line(tdir / 'base_ref'),
        reviewed_commit=first_line(tdir / 'reviewed.commit') if made('reviewed.commit') else None,
        drift=(text(tdir / 'drift.txt') or '').split() if made('drift.txt') else [],
        guard=(text(tdir / 'guard.txt') or '').splitlines() if made('guard.txt') else [],
        noretry=made('noretry'), gate=gate, infra=infra or None,
        sent_back=next((kind for marker, kind in SENT_BACK if made(marker)), None),
        retry_source=first_line(tdir / 'retry_findings.source'),
        identical_retry=bool(diff) and made('changes.prev.diff') and diff == text(tdir / 'changes.prev.diff'),
        prompt_changed=attempt_prompt_changed(status),
        steered=steered,
        produced=sorted(n for n in WATCHED if made(n)),
        carried=sorted(n for n in WATCHED if (tdir / n).exists() and not made(n)),
        children=children(tdir, attempt.name),
        **(diff_summary(diff) if diff is not None else dict(changed_files=[], numstat={}, binary=[], patch_key=None)),
    )
    refs = blobs(
        diff=put_blob(diff, 'diff') if diff is not None else None,
        retry_findings=put_file(tdir / 'retry_findings.md', 'message'),
        forge_note=put_file(tdir / 'qa.last', 'message') if made('qa.last') and not any(
            c.startswith('qa-') for c in data['children']) else None,
        known_issues=put_file(tdir / 'known_issues.md') if made('known_issues.md') else None,
        dwarf_memory=put_file(tdir / 'dwarf.memory') if made('dwarf.memory') else None,
        qa_memory=put_file(tdir / 'qa.memory') if made('qa.memory') else None,
        capsule=put_file(tdir / 'baseline.capsule') if made('baseline.capsule') else None,
        subset=put_file(tdir / 'subset.jev.txt') if made('subset.jev.txt') else None,
        qa_effort_jev=put_file(tdir / 'qa.effort.jev') if made('qa.effort.jev') else None,
        review_triage_jev=put_file(tdir / 'qa.jev.json') if made('qa.jev.json') else None,
        routing_jev=put_file(tdir / 'jev.json'),
        prompt=requirement_blob(tdir, 'prompt'), approach=requirement_blob(tdir, 'approach'),
        steer=put_blob(steer_text, 'message') if steer_text else None,
    )
    data['blobs'] = refs
    return dict(rid=attempt.name, kind='attempt', ts=prov.get('wall_ended') or time.time(), src=src,
                run=prov.get('run'), run_id=prov.get('run_id'), mode=prov.get('mode'), task=tdir.name,
                attempt=number, parent=prov.get('parent'), inv=prov.get('inv'), data=data)


def effective_threshold(plan: Path):
    """The blocking threshold a plan ran with and whether the plan set it: file, else the default."""
    value = (first_line(plan / 'qa_threshold') or '').strip().upper() if (plan / 'qa_threshold').exists() else ''
    if value == 'NONE':
        value = 'P3'
    if value in ('P0', 'P1', 'P2', 'P3'):
        return value, 'set'
    return contract().DEFAULT_THRESHOLD, 'default'


def solo_event(attempt: Path, run: Path, rc, prov: dict, src: str = 'live') -> dict:
    before = prov.get('files')
    made = lambda name: produced(run, before, name)
    diff = text(run / 'changes.diff') if made('changes.diff') else None
    starts = sorted(((read_json(m) or {}).get('wall_started') or 0, m.parent.name)
                    for m in run.glob('attempts/solo-*/metrics.json'))
    number = next((i + 1 for i, (_, name) in enumerate(starts) if name == attempt.name), None)
    data = dict(
        verdict=first_line(run / 'verdict') if made('verdict') else None, exit=as_int(rc),
        goal=first_line(run / 'goal.txt'), trigger=prov.get('trigger'),
        guard=(text(run / 'guard.txt') or '').splitlines() if made('guard.txt') else [],
        start_tree=first_line(run / 'start.tree') if made('start.tree') else None,
        reviewed_tree=first_line(run / 'reviewed.tree') if made('reviewed.tree') else None,
        gate=first_line(run / 'qa.gate') if made('qa.gate') else None,
        produced=sorted(n for n in WATCHED if made(n)), children=children(run, attempt.name),
        **(diff_summary(diff) if diff is not None else dict(changed_files=[], numstat={}, binary=[], patch_key=None)),
    )
    data['blobs'] = blobs(
        diff=put_blob(diff, 'diff') if diff is not None else None,
        existing_diff=put_file(run / 'existing.diff', 'diff') if made('existing.diff') else None,
        prompt=put_file(run / 'prompt.md', 'prompt'), goal=put_file(run / 'goal.txt'),
        request=put_file(run / 'request.md', 'prompt'),
        dwarf_memory=put_file(run / 'dwarf.memory') if made('dwarf.memory') else None,
        qa_memory=put_file(run / 'qa.memory') if made('qa.memory') else None,
        known_issues=put_file(run / 'known_issues.md') if made('known_issues.md') else None,
    )
    return dict(rid=attempt.name, kind='attempt', ts=prov.get('wall_ended') or time.time(), src=src,
                run=prov.get('run'), run_id=prov.get('run_id'), mode='solo', task=None, attempt=number,
                parent=prov.get('parent'), inv=prov.get('inv'), data=data)


def verification_events(attempt: Path, out: Path, rc, prov: dict, src: str = 'live') -> list:
    before = prov.get('files')
    made = lambda name: produced(out, before, name) if before is not None else (out / name).exists()
    plan, where, tried = checked_in(out)
    home, repo = where.home, where.path if where.name else first_line(plan / 'repo')
    command = first_line(out / 'verification.command') if made('verification.command') else None
    jev = read_json(out / 'verification.jev.json') if made('verification.jev.json') else None
    lanes = made('verification.lanes.json')
    if not command:
        source = None
    elif lanes:
        source = 'lanes:plan' if (home / 'verify.d').is_dir() else 'lanes:repo'
    elif (home / 'verify_cmd').exists():
        source = 'flag'
    elif jev and jev.get('discovered'):
        source = 'jev'
    elif repo and (Path(repo) / '.forge' / 'verify').exists():
        source = 'repo'
    else:
        source = 'unknown'
    runs = []
    if made('verification.runs.tsv'):
        for line in (text(out / 'verification.runs.tsv') or '').splitlines():
            cells = line.split('\t')
            if len(cells) >= 5 and cells[0].isdigit():
                run = dict(n=int(cells[0]), kind=cells[1], exit=as_int(cells[2]),
                           tree_changed=cells[3] == '1', duration_s=as_int(cells[4]),
                           log=cells[5] if len(cells) > 5 else None)
                if len(cells) >= 8:          # a lane's run: n kind exit tree_changed duration_s log lane started
                    run['lane'] = cells[6] or None
                runs.append(run)
    elif command and made('verification.log'):
        runs.append(dict(n=1, kind='initial', exit=as_int(first_line(out / 'verification.exit')),
                         tree_changed=None, duration_s=None, log='verification.log'))
        if made('verification.retry.log'):
            runs.append(dict(n=2, kind='rerun', exit=None, tree_changed=None, duration_s=None,
                             log='verification.retry.log'))
    status = first_line(out / 'verification.status') if made('verification.status') else None
    data = dict(
        scope='integrate' if tried else 'run', status=status, exit=as_int(rc), command=command,
        commit=first_line(out / 'verification.commit') if made('verification.commit') else None,
        command_source=source, retries_allowed=as_int(first_line(plan / 'verify_retries')),
        flaky=kv(out / 'verification.flaky') if made('verification.flaky') else None,
        jev=jev, runs=[{k: v for k, v in r.items() if k != 'log'} for r in runs],
        blobs=blobs(coverage=put_file(out / 'verification.coverage.txt') if made('verification.coverage.txt') else None),
    )
    base = dict(src=src, run=prov.get('run'), run_id=prov.get('run_id'), mode=prov.get('mode'),
                parent=prov.get('parent'), inv=prov.get('inv'))
    events = [dict(base, rid=attempt.name, kind='verification', ts=prov.get('wall_ended') or time.time(), data=data)]
    for r in runs:
        log = put_file(out / r['log'], 'log') if r.get('log') else None
        events.append(dict(base, rid='%s:run:%d' % (attempt.name, r['n']), kind='verify_run',
                           ts=prov.get('wall_ended') or time.time(), parent=attempt.name,
                           data=dict({k: v for k, v in r.items() if k != 'log'}, command=command,
                                     blobs=blobs(log=log))))
    return events


def run_end_event(attempt: Path, plan: Path, rc, prov: dict, src: str = 'live') -> dict:
    results = {}
    for line in (text(plan / 'results.tsv') or '').splitlines():
        cells = line.split('\t')
        if len(cells) >= 2:
            results[cells[0]] = cells[1]
    repo = first_line(plan / 'repo')
    data = dict(exit=as_int(rc), results=results,
                accepted_integration=first_line(plan / 'accepted.integration'),
                blobs=blobs(memory=put_file(_memory_md(repo)) if repo else None))
    if forge_repos.several(plan):
        data['repos'] = {one.name: dict(repo=repo_id(one.path), accepted_integration=first_line(one.home / 'accepted.integration'))
                         for one in forge_repos.all_of(plan)}
    return dict(rid=attempt.name, kind='run_end', ts=prov.get('wall_ended') or time.time(), src=src,
                run=prov.get('run'), run_id=prov.get('run_id'), mode='parallel', parent=prov.get('parent'),
                inv=prov.get('inv'), data=data)


# --- the plan: every decision made before the first dispatch ----------------------------

def _git(repo: str, *args: str, limit: int = 1 << 20) -> str | None:
    """Read-only object-store queries; never touches the working tree or index."""
    try:
        result = subprocess.run(['git', '-C', repo, *args], stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, timeout=5, env=dict(os.environ, GIT_OPTIONAL_LOCKS='0'))
    except (OSError, subprocess.SubprocessError):
        return None
    if result.returncode:
        return None
    return result.stdout[:limit].decode('utf-8', 'replace')


def decision_snapshot(repo: str, rows: dict, head: str | None, at: dict | None = None) -> dict | None:
    """What the declared files looked like when the plan was made.

    Routing, drift and coupling questions are about code as it was at decision time,
    and by the time anyone trains on this the repo has moved on.

    `at` is {task: (its repository's name, path, head)} in a run of several repositories: a file is
    there under its name in the whole run, api/src/a.ts.
    """
    if not repo or not head:
        return None
    excerpts, total = {}, 0
    for task, row in rows.items():
        where, path, commit = (at or {}).get(task) or ('', repo, head)
        for name in split_list(row.get('files')):
            key = forge_repos.spelled(where, name)
            if key in excerpts or len(excerpts) >= 40 or total >= 256 << 10:
                continue
            if name.endswith('/'):
                continue
            body = _git(path, 'show', '%s:%s' % (commit, name), limit=4096) if commit else None
            if body is not None:
                excerpts[key] = body
                total += len(body)
    return excerpts


def decomposition_of(plan: Path) -> tuple:
    """(parent, decomposition, chain) of a plan, each None when the plan has no such record (#153).

    parent: for the sub-plan of a split task (`<plan>/tasks/<id>/sub`), the run and the task it holds the
    subtasks of: {run, run_id, task, level, root, start, by, reason}. `level` is how deep its tasks are
    (1 for the subtasks of a plan's own task), `root` the run at the top of the tree.
    decomposition: {limits, frozen, nodes: {task: {decision, reason, by, children, limit}}}, the decision
    recorded for each task of this plan: atomic, split or bounded.
    chain: {stage, first, previous, later}: where a plan made by `next` stands in its goal, and how many
    stages its planner proposed after it."""
    plan = Path(plan)
    parent = None
    if plan.name == 'sub' and plan.parent.parent.name == 'tasks' and (plan.parents[2] / 'tasks.tsv').exists():
        link = read_json(plan / 'parent.json')
        if isinstance(link, dict):
            above, level, root = plan.parents[2], 1, plan.parents[2]
            while root.name == 'sub' and root.parent.parent.name == 'tasks' and (root.parents[2] / 'tasks.tsv').exists() \
                    and level < 16:
                root, level = root.parents[2], level + 1
            parent = dict(run=run_uid(above, create=False), run_id=first_line(above / 'run_id') or above.name,
                          task=plan.parent.name, level=level, root=run_uid(root, create=False),
                          start=link.get('start'), by=link.get('by'), reason=link.get('reason'))
    decomposition = None
    record = read_json(plan / 'decomposition.json')
    if isinstance(record, dict):
        nodes = {}
        for task, node in (record.get('nodes') or {}).items() if isinstance(record.get('nodes'), dict) else ():
            if isinstance(node, dict):
                used = node.get('limits_used') if isinstance(node.get('limits_used'), dict) else {}
                nodes[task] = dict(decision=node.get('decision'), reason=node.get('reason'), by=node.get('by'),
                                   children=used.get('children'), limit=used.get('limit'))
        # The limits in force are the root plan's, each default where it set none.
        decomposition = dict(limits=forge_decompose.limits(plan), frozen=forge_decompose.is_frozen(plan), nodes=nodes)
    chain = None
    link, later = read_json(plan / 'chain.json'), read_json(plan / 'later.json')
    stages = later.get('later') if isinstance(later, dict) and isinstance(later.get('later'), list) else []
    if isinstance(link, dict) or stages:
        link = link if isinstance(link, dict) else {}
        chain = dict(stage=link.get('stage'), first=link.get('first'), previous=link.get('previous'),
                     later=[s.get('title') for s in stages if isinstance(s, dict)])
    return parent, decomposition, chain


def _repos_of(plan: Path, heads: dict | None, live: bool) -> tuple:
    """({name: {repo, head}}, {task: (name, path, head)}, the files of all) of a run in several repositories; ({}, {}, None) of one."""
    if not forge_repos.several(plan):
        return {}, {}, None
    found, listing = {}, []
    for one in forge_repos.all_of(plan):
        head = (heads or {}).get(one.name) or ((_git(one.path, 'rev-parse', 'HEAD') or '').strip() or None if live else None)
        found[one.name] = (one, head)
        listing += [forge_repos.spelled(one.name, file) for file in
                    ((_git(one.path, 'ls-tree', '-r', '--name-only', head) if head else None) or '').splitlines()]
    at = {}
    for task in tasks_rows(plan / 'tasks.tsv'):
        name = forge_repos.task_name(plan, task)
        at[task] = (name, found[name][0].path, found[name][1])
    return ({name: dict(repo=repo_id(one.path), head=head) for name, (one, head) in found.items()}, at,
            ''.join(line + '\n' for line in listing) or None)


def plan_event(plan: Path, prov: dict, src: str = 'live', inventory: bool = True, head: str | None = None,
               heads: dict | None = None) -> dict:
    rows = tasks_rows(plan / 'tasks.tsv')
    declared_path = plan / 'tasks.declared.tsv'
    declared = tasks_rows(declared_path) if declared_path.exists() else None
    repo = first_line(plan / 'repo')
    # Live, the plan is made against HEAD. An import is not: HEAD has moved on, so the caller
    # passes the commit the tasks branched from.
    if head is None and src == 'live' and repo:
        head = (_git(repo, 'rev-parse', 'HEAD') or '').strip() or None
    repos, at, files = _repos_of(plan, heads, src == 'live')
    per_task = {}
    for tid, row in rows.items():
        tdir = plan / 'tasks' / tid
        routing = read_json(tdir / 'jev.json')
        declared_tier = (declared or {}).get(tid, {}).get('difficulty') or (routing or {}).get('declared')
        # Only an imported plan from before 2026-10-17 can match: Jev no longer rewrites a tier.
        if declared_tier and declared_tier != row.get('difficulty') and routing and routing.get('may_act'):
            source = 'jev-act'
        elif (plan / 'planner').exists() and list(plan.glob('attempts/planner-*')):
            source = 'planner'
        else:
            source = 'orchestrator'
        risk = (text(tdir / 'risk') or '').split()
        per_task[tid] = dict(row, declared_difficulty=declared_tier, difficulty_source=source,
                             # #122: the task's risk, recorded in shadow beside its difficulty (None: not rated)
                             risk=risk[0] if risk and risk[0] in ('low', 'medium', 'high') else None,
                             routing=routing, prompt=put_file(tdir / 'prompt.md', 'prompt'),
                             approach=put_file(tdir / 'approach.md', 'prompt'))
        decisions = jsonl(tdir / 'route.jsonl')
        if decisions:
            per_task[tid]['route'] = decisions   # exploratory routing (forge-route.py), oldest first
        if tid in at:
            per_task[tid]['repo'] = at[tid][0]
    waves = {}
    for line in (text(plan / 'waves.tsv') or '').splitlines():
        cells = line.split('\t')
        if len(cells) >= 2:
            waves[cells[1]] = as_int(cells[0])
    # Inputs that joined the plan after its rid scheme was fixed are hashed only when present,
    # so every plan already in a store keeps its rid and re-importing an archive adds nothing.
    # Options older than that (timeout, qa_threshold, ...) stay out for the same reason.
    later = {name: first_line(plan / name) for name in PLAN_RID_LATER if (plan / name).exists()}
    routes = {tid: [d.get('decision') for d in r['route']] for tid, r in per_task.items() if r.get('route')}
    if routes:
        later['route'] = routes
    # PLAN_RID_LATER hashes a file's first line, which is `{` for any JSON record: hash the content.
    plan_gates = read_json(plan / 'plan-gates.json')
    if plan_gates is not None:
        later['plan_gates'] = plan_gates
    # Same rule as plan_gates: hashed only when the file is there, so a plan from before
    # these records keeps its id. plan-gate.json is the planner's one-task-or-plan record
    # (plan-gates.json, plural, is the decision-model gates).
    plan_shape = read_json(plan / 'plan-shape.json')
    collapsed_record = read_json(plan / 'collapsed.json')
    plan_gate = read_json(plan / 'plan-gate.json')
    if plan_shape is not None:
        later['plan_shape'] = plan_shape
    if collapsed_record is not None:
        later['collapsed'] = collapsed_record
    if plan_gate is not None:
        later['plan_gate'] = plan_gate
    # The decisions about the plan's tasks (#153), hashed without their times: a task split after the
    # plan was first recorded is a new revision of the plan, and reading the same file again is not.
    parent, decomposition, chain = decomposition_of(plan)
    if parent is not None:
        later['parent'] = [parent['run'], parent['task']]
    if decomposition is not None:
        later['decomposition'] = [decomposition['limits'], decomposition['nodes']]
    if chain is not None:
        later['chain'] = chain
    if repos:
        later['repos'] = [{name: one['repo'] for name, one in repos.items()}, {tid: where[0] for tid, where in at.items()}]
    inputs = json.dumps([text(plan / 'goal.txt'), text(plan / 'tasks.tsv'), text(declared_path),
                         {t: [r['prompt'], r['approach']] for t, r in per_task.items()}] + ([later] if later else []),
                        sort_keys=True, default=str)
    threshold, threshold_source = effective_threshold(plan)
    snapshot_excerpts = decision_snapshot(repo, rows, head, at) if repo else None
    listing = files if repos else _git(repo, 'ls-tree', '-r', '--name-only', head) if repo and head else None
    if not inventory:
        listing = None
    data = dict(
        goal=first_line(plan / 'goal.txt'), decompose_level=first_line(plan / 'decompose_level'),
        planner=first_line(plan / 'planner'), author='planner' if list(plan.glob('attempts/planner-*')) else 'orchestrator',
        planner_dispatches=sorted(p.name for p in plan.glob('attempts/planner-*')),
        head=head, tasks=per_task, waves=waves, deferrals=(text(plan / 'deferrals.txt') or '').splitlines(),
        pools=read_json(forge_legacy.pools_path(plan)), jev_selection=read_json(plan / 'jev-selection.json'),
        jev_coupling=read_json(plan / 'jev-coupling.json'),
        options=dict({name: first_line(plan / name) for name in ('verify_retries', 'timeout', 'final_qa',
                                                            'shadow_qa', 'shadow_rate', 'explore', 'reviewer_session', 'reviewer_session_rate',
                                                            'implementer_session', 'retro_mode', 'brief', 'brief_scope',
                                                            'brief_model', 'summaries', 'summaries_model', 'retry_per_model')
                 if (plan / name).exists()}, qa_threshold=threshold, qa_threshold_source=threshold_source),
        flags=sorted(name for name in ('no_memory', 'no_ripwire', 'yolo_dwarf', 'yolo_qa', 'pre_review_tests', 'review_fixes')
                     if (plan / name).exists()),
        blobs=blobs(goal=put_file(plan / 'goal.txt'), request=put_file(plan / 'request.md', 'prompt'),
                    tasks=put_file(plan / 'tasks.tsv'), tasks_declared=put_file(declared_path),
                    jev_routing=put_file(plan / 'jev-routing.tsv'),
                    snapshot=put_blob(json.dumps(snapshot_excerpts, sort_keys=True), 'request') if snapshot_excerpts else None,
                    inventory=put_blob(listing, 'request') if listing else None,
                    memory=put_file(_memory_md(repo)) if repo else None),
    )
    # An old record only: a plan made before forge 0.23 says whether it ran under Fractal, and the
    # routing analysis leaves such a run out. A plan without the file gets no such key.
    old_selection = read_json(plan / forge_legacy.OLD_SELECTION)
    if old_selection is not None:
        data['fractal_selection'] = old_selection
    if plan_gates is not None:
        data['plan_gates'] = plan_gates
    if plan_shape is not None:
        # shape, widest and the count of waves come from plan-shape.json. The count is
        # `wave_count`: `waves` stays the task→wave map on every plan, one type across the store.
        if 'shape' in plan_shape:
            data['shape'] = plan_shape['shape']
        if 'widest' in plan_shape:
            data['widest'] = plan_shape['widest']
        if 'waves' in plan_shape:
            data['wave_count'] = plan_shape['waves']
    if collapsed_record is not None:
        data['collapsed'] = True
        origin = collapsed_record.get('from')
        if isinstance(origin, list):
            data['collapsed_from'] = origin
    if plan_gate is not None:
        data['plan_gate'] = plan_gate
    # Recursive decomposition (#153). Absent on a plan with no such record, so an older plan keeps its shape.
    if parent is not None:
        data['parent'] = parent
    if decomposition is not None:
        data['decomposition'] = decomposition
    if chain is not None:
        data['chain'] = chain
    if repos:
        data['repos'] = repos
    # Who started the plan: `auto` for forge-parallel.sh auto. Absent for a plan built by hand.
    orchestrator = first_line(plan / 'orchestrator')
    if orchestrator:
        data['orchestrator'] = orchestrator
    return dict(rid='plan:%s:%s' % (prov.get('run'), sha256(inputs.encode())[:16]), kind='plan',
                ts=time.time(), src=src, run=prov.get('run'), run_id=prov.get('run_id'), mode='parallel',
                inv=prov.get('inv'), data=data)


# --- old records: runs made with Fractal ----------------------------------------------------
# forge 0.23 removed Fractal (#154). Nothing writes these live any more; the importer still reads
# what such a run left on disk, so its history is not lost when its state directory is deleted.

def fractal_context(task_dir: Path, create: bool) -> dict:
    request = read_json(task_dir / 'request.json') or {}
    run_dir = task_dir.parent.parent if task_dir.parent.name == 'tasks' else task_dir
    return dict(run=run_uid(run_dir, create=create), run_id=run_dir.name, repo=request.get('repo'),
                link=request.get('output'))


def fractal_step_event(task_dir: Path, node: dict, step_dir: Path, ctx: dict, *, phase: str | None = None,
                       iteration=None, rc=None, cost=None, resolved=None, src: str = 'live') -> dict:
    request = read_json(step_dir / 'request.json') or {}
    role = request.get('role')
    phase = phase or ('planning' if role == 'planner' else 'implementation')
    decomposition = node.get('decomposition') or {}
    dispatches = sorted(p.name for p in step_dir.glob('attempts/*-*'))
    if rc is None and dispatches:
        rc = (read_json(step_dir / 'attempts' / dispatches[-1] / 'metrics.json') or {}).get('exit_code')
    data = dict(node=node.get('id'), parent_node=node.get('parent'), phase=phase, iteration=iteration,
                exit=as_int(rc), cost=cost, resolved_model=resolved, model=node.get('model'),
                difficulty=node.get('difficulty'), status=node.get('status'), goal=node.get('goal'),
                decision=decomposition.get('decision'), decomposition_attempts=decomposition.get('attempts'),
                link=ctx['link'], dispatches=dispatches)
    return dict(rid='fractal_step:' + step_dir.name, kind='fractal_step', ts=time.time(), src=src, run=ctx['run'],
                run_id=ctx['run_id'], mode='fractal', task='%s/%s' % (task_dir.name, node.get('id')),
                attempt=as_int(iteration), data=data)


def fractal_task_events(task_dir: Path, ctx: dict, src: str = 'live') -> list:
    """Every node's state and the task outcome, keyed by content: once per distinct state."""
    events = []
    for path in sorted(task_dir.glob('nodes/*/node.json')):
        raw = text(path) or ''
        node = read_json(path) or {}
        events.append(dict(rid='fractal_node:%s/%s:%s' % (ctx['run'], node.get('id'), sha256(raw.encode())[:16]),
                           kind='fractal_node', ts=time.time(), src=src, run=ctx['run'], run_id=ctx['run_id'],
                           mode='fractal', task='%s/%s' % (task_dir.name, node.get('id')),
                           attempt=as_int(node.get('iteration')),
                           data=dict(node, blobs=blobs(candidate=put_file(path.parent / 'candidate.diff', 'diff')))))
    outcome = read_json(task_dir / 'outcome.json')
    if outcome is not None:
        raw = json.dumps(outcome, sort_keys=True)
        events.append(dict(rid='fractal_outcome:%s/%s:%s' % (ctx['run'], task_dir.name, sha256(raw.encode())[:16]),
                           kind='event', ts=time.time(), src=src, run=ctx['run'], run_id=ctx['run_id'],
                           mode='fractal', task=task_dir.name,
                           data=dict(outcome, name='fractal_outcome', link=ctx['link'],
                                     blobs=blobs(diff=put_file(task_dir / 'changes.diff', 'diff'),
                                                 qa=put_file(task_dir / 'qa.last', 'message')))))
    return events


def _memory_md(repo) -> Path:
    """repo's .forge/memory.md, in the main checkout when repo is a linked worktree (#159)."""
    try:
        import forge_memory_home
    except ImportError:
        return Path(repo) / '.forge' / 'memory.md'
    return forge_memory_home.memory_file(repo)
