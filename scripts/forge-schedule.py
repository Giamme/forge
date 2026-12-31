#!/usr/bin/env python3
"""Readiness scheduler. Only the coordinator merges; tasks keep pinned baselines.

Two opt-in behaviours live here, both off by default so a plain `run` is unchanged:

* ``--retry-failed N`` re-queues a task whose reviewer said FAIL/UNKNOWN up to N more
  times *inside the same run*, so one failing task never holds the others back until the
  run exits. Dependents already wait for MERGED, so nothing downstream starts early.
* ``--infra-retries M`` waits out an infrastructure failure (quota, auth, rate limit,
  network, empty output) up to M times instead of stopping. Without it the scheduler
  stops dispatching, lets running tasks drain and exits 8: nothing was the task's fault
  and no attempt was spent, so the next `run` simply resumes.

A third, ``--sweep Pn``, also per invocation: once every task has merged, the open review
findings at Pn or worse become fix tasks (``forge-parallel.sh _sweep``, forge-sweep.py) that
this run then dispatches like any other: one round per invocation, each finding swept once (a
rerun that merged new findings starts the next round; ``forge-sweep.py plan --check`` says whether
there is one). A fix task that fails leaves its findings for ``forge issues`` and does not fail the run.

Both numbers are per invocation, but while the scheduler runs they are mirrored into the
plan dir (retry_budget, infra_budget, tasks/<id>/retry_budget) and re-read at every
decision, so `forge control` can change them mid-run. See "live control files" below.

Group review (#140) is opt-in through groups.tsv: the members of a `review=group` group stop at
IMPLEMENTED, and once all are, the scheduler runs the group as one unit of work (`_group`, keyed
`group:<gid>` in `active`), then merges a PASS (`_merge_group`) or sends the implicated members back
(`_group_settle`, then the ordinary requeue). A plan without such a group never reaches that code.

An external step (#227, a dwarf cell of `external`, forge_external.py) is never dispatched. Once its deps have
merged it is marked EXTERNAL with a `forge: needs you:` line, and its dependents wait until `forge control done`
marks it MERGED. A run that has nothing else to do ends then, leaving those dependents PENDING, not BLOCKED.
"""
from __future__ import annotations

import argparse
import contextlib
import errno
import json
import math
import os
import re
import shlex
from pathlib import Path
import posixpath
import stat
import subprocess
import sys
import tempfile
import threading
import time

# forge_infra.py sits beside this file; forge-control.py loads this module by path.
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
import forge_decompose  # noqa: E402
import forge_external  # noqa: E402
import forge_flock as fcntl  # noqa: E402
import forge_infra  # noqa: E402
import forge_posix  # noqa: E402
import forge_proc  # noqa: E402
import forge_repos  # noqa: E402
import forge_sandbox  # noqa: E402
import forge_split  # noqa: E402


def dataset_event(name: str, plan: Path, task: str, values: dict) -> None:
    """Record a status only the scheduler sets (INTERRUPTED, BLOCKED, ERROR) in the run
    dataset. No task process is alive to record it. Fail-open, like every capture."""
    try:
        scripts = str(Path(__file__).resolve().parent)
        if scripts not in sys.path:
            sys.path.insert(0, scripts)
        from forge_dataset.capture import point
        point(name, str(plan), task, values)
    except Exception:
        pass


def overlap(a: str, b: str) -> bool:
    def paths(value: str) -> list[str]:
        return [posixpath.normpath(p) for p in value.split(',') if p and p != '-']

    return any(
        x == '.' or y == '.' or x == y or x.startswith(y + '/') or y.startswith(x + '/')
        for x in paths(a) for y in paths(b)
    )


INFRA_EXIT = 8
# A parsed retry-after beyond this is not a pause worth waiting for inside one run.
INFRA_WAIT_CAP = forge_infra.WAIT_CAP_S


def infra_info(root: Path) -> dict:
    """key=value lines the task wrote when it stopped on an infrastructure failure."""
    info = {}
    try:
        for line in (root / 'infra.txt').read_text(errors='replace').splitlines():
            key, _, value = line.partition('=')
            if key:
                info[key.strip()] = value.strip()
    except OSError:
        pass
    return info


# --- backoff shapes ----------------------------------------------------------------------
# One parser for the --infra-backoff flag (through `forge-schedule.py backoff-check`), for
# `forge control set infra-backoff` (which loads this file) and for the waits themselves.
BACKOFF_FORMS = 'exp:<base>[,<cap>], linear:<start>,<step>[,<cap>], list:<a>,<b>,... or <a>,<b>,... (seconds, positive)'
_NUMBER = re.compile(r'(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)')
_COUNTS = {'exp': (1, 2), 'linear': (2, 3), 'list': (1, 1000)}


def parse_backoff(text: str) -> tuple:
    """(kind, numbers) for a backoff shape; ValueError naming the forms when malformed."""
    shape = (text or '').strip()
    kind, colon, rest = shape.partition(':')
    if not colon:
        kind, rest = 'list', shape
    if kind not in _COUNTS:
        raise ValueError('unknown backoff shape %r: use %s' % (shape, BACKOFF_FORMS))
    numbers = []
    for part in rest.split(','):
        part = part.strip()
        if not _NUMBER.fullmatch(part) or float(part) <= 0:
            raise ValueError('backoff %r needs positive numbers: use %s' % (shape, BACKOFF_FORMS))
        numbers.append(float(part))
    low, high = _COUNTS[kind]
    if not low <= len(numbers) <= high:
        raise ValueError('backoff %r has the wrong number of values: use %s' % (shape, BACKOFF_FORMS))
    return kind, numbers


def backoff_wait(shape: tuple, cycle: int) -> float:
    """Seconds to wait before resuming for a 0-based wait number."""
    kind, numbers = shape
    if kind == 'exp':
        cap = numbers[1] if len(numbers) > 1 else max(numbers[0], 1800.0)
        return min(numbers[0] * 2 ** min(cycle, 64), cap)
    if kind == 'linear':
        wait = numbers[0] + numbers[1] * cycle
        return min(wait, numbers[2]) if len(numbers) > 2 else wait
    return numbers[min(cycle, len(numbers) - 1)]


def default_backoff() -> tuple:
    """Today's shape: exp with FORGE_INFRA_BACKOFF (60 s) as the base. (shape, its name)"""
    try:
        base = float(os.environ.get('FORGE_INFRA_BACKOFF', '60'))
    except ValueError:
        base = 60.0
    return ('exp', [base]), 'exp:%g' % base


def infra_wait(info: dict, cycle: int, backoff: tuple | None = None) -> tuple:
    """(seconds, what decided it) before re-dispatching after an infrastructure failure. A
    provider's retry-after wins; otherwise the backoff shape (shape, name) for this wait."""
    try:
        hinted = float(info.get('retry_after', ''))
    except ValueError:
        hinted = None
    if hinted is not None and hinted >= 0:
        return min(hinted, INFRA_WAIT_CAP), 'provider retry-after'
    shape, name = backoff or default_backoff()
    return backoff_wait(shape, cycle), 'backoff ' + name


# --- pause scopes ----------------------------------------------------------------------
# What a stop holds back follows its cause (forge_infra.CAUSES): a capacity or rate-limit error
# on one model says nothing about another, a usage limit, budget or auth stop is one harness's
# account, and only the remaining causes (network, ...) stop everything. A stored class from
# before the split (`quota`) is read as the cause it became.
def infra_scope(info: dict) -> tuple:
    """(scope, harness, model) for a stop's infra.txt."""
    harness, model = info.get('harness', ''), info.get('model', '')
    scope = forge_infra.entry(info.get('class'))['scope']
    if scope == 'model' and harness and model:
        return 'model:%s/%s' % (harness, model), harness, model
    if scope == 'harness' and harness:
        return 'harness:' + harness, harness, ''
    return 'all', harness, model


def _epoch(value: object) -> float | int | None:
    """A finite non-negative number from an infra.txt value, else None."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number) or number < 0:
        return None
    return int(number) if number == int(number) else number


def _reset_of(info: dict) -> float | int | None:
    """When a stop's limit resets: its reset_at, else its retry-after from now; None when unknown."""
    at = _epoch(info.get('reset_at'))
    after = _epoch(info.get('retry_after'))
    return at if at is not None or after is None else time.time() + after


def load_registry() -> list:
    path = os.environ.get('FORGE_REGISTRY') or str(Path(__file__).resolve().parent.parent / 'registry.tsv')
    rows = []
    try:
        with open(path, errors='replace') as handle:
            for line in handle:
                columns = line.rstrip('\n').split('\t')
                if not line.startswith('#') and len(columns) >= 3:
                    rows.append(columns)
    except OSError:
        pass
    return rows


def spec_pair(registry: list, spec: str) -> tuple | None:
    """(harness, model) for a spec, resolved the way forge-dispatch.sh's lookup does: an
    alias's first row is its default harness, alias:effort:harness picks that row, and an
    unknown alias with a harness is a literal model id. None when it cannot be resolved.

    `script` is a task kind (it runs tasks/<id>/run), not a model. It is none even when a
    registry alias is named script, so a pause on that alias's harness cannot hold the task
    through its implementer."""
    if not spec or spec in ('-', 'UNASSIGNED', 'script', 'external') or ',' in spec:
        return None
    parts = spec.split(':')
    alias, harness = parts[0], ':'.join(parts[2:])
    if not alias:
        return None
    for row in registry:
        if row[0] == alias and (not harness or row[1] == harness):
            return row[1], row[2]
    return (harness, alias) if harness else None


def holds(pause: dict, pairs: list) -> bool:
    """True when a task whose next dispatch uses these pairs falls under this pause."""
    for pair in pairs:
        if pair is None:
            continue
        if pause['model'] is not None and pair == (pause['harness'], pause['model']):
            return True
        if pause['model'] is None and pair[0] == pause['harness']:
            return True
    return False


# --- live control files ------------------------------------------------------------------
# Created at start and removed at exit, so a later `run` never inherits a budget it did not
# ask for. Writers replace files atomically, so readers need no lock; the control lock only
# orders a lifecycle write against `forge control`'s liveness check. It is never held across
# a model dispatch and never taken together with schedule.lock.
CONTROL_LOCK_WAIT = 5.0   # seconds; a busy lock must never fail a run
SWEEP_EVERY = 1.0         # seconds between looks at tasks that already ended FAIL/UNKNOWN


def _warn(message: str) -> None:
    print('forge: ' + message, file=sys.stderr, flush=True)


def _task_id_ok(name: str) -> bool:
    return bool(name) and name not in ('.', '..') and '/' not in name and '\0' not in name


def _resolve(plan: object, *parts: str) -> str:
    """plan/<parts> if every directory on the way is a real one (no symlink) inside the
    canonical plan dir and an existing target is a regular file. OSError otherwise."""
    if not all(_task_id_ok(part) for part in parts):
        raise OSError(errno.EINVAL, 'invalid path component', '/'.join(parts))
    path = os.path.realpath(plan)
    for part in parts[:-1]:
        path = os.path.join(path, part)
        if not stat.S_ISDIR(os.lstat(path).st_mode):
            raise OSError(errno.ENOTDIR, 'not a real directory', path)
    path = os.path.join(path, parts[-1])
    try:
        if not stat.S_ISREG(os.lstat(path).st_mode):
            raise OSError(errno.EPERM, 'not a regular file', path)
    except FileNotFoundError:
        pass
    return path


def _write_atomic(plan: object, text: str, *parts: str) -> bool:
    """Temp file in the same directory, then rename. A failure warns and returns False."""
    tmp = None
    try:
        path = _resolve(plan, *parts)
        fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix='.' + parts[-1] + '.')
        with os.fdopen(fd, 'w', encoding='utf-8') as handle:
            os.fchmod(handle.fileno(), 0o644)
            handle.write(text)
        forge_posix.replace(tmp, path)
        return True
    except OSError as error:
        _warn('could not write ' + '/'.join(parts) + ': ' + str(error))
        if tmp:
            with contextlib.suppress(OSError):
                os.unlink(tmp)
        return False


def _remove(plan: object, *parts: str) -> None:
    try:
        os.unlink(_resolve(plan, *parts))
    except FileNotFoundError:
        pass
    except OSError as error:
        _warn('could not remove ' + '/'.join(parts) + ': ' + str(error))


def _read_budget(plan: object, *parts: str) -> int | None:
    """A non-negative integer from a control file; None when it is missing, empty, a
    symlink or anything else, so the caller falls through to its next source."""
    try:
        fd = forge_posix.open_nofollow(
            _resolve(plan, *parts),
            os.O_RDONLY | forge_posix.O_NOFOLLOW | forge_posix.O_NONBLOCK,
        )
        try:
            data = os.read(fd, 65)
        finally:
            os.close(fd)
        text = data.decode('ascii').strip()
    except (OSError, UnicodeDecodeError):
        return None
    return int(text) if len(data) <= 64 and text.isdigit() else None


@contextlib.contextmanager
def _control_lock(plan: object):
    """flock on control.lock, retried for CONTROL_LOCK_WAIT seconds. On timeout or any
    error: warn and proceed without it (yielding False), never fail the run."""
    fd = None
    try:
        fd = forge_posix.open_nofollow(
            _resolve(plan, 'control.lock'),
            os.O_RDWR | os.O_CREAT | forge_posix.O_NOFOLLOW,
            0o644,
        )
        deadline = time.monotonic() + CONTROL_LOCK_WAIT
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    raise OSError(errno.EWOULDBLOCK, 'busy for ' + ('%g' % CONTROL_LOCK_WAIT) + 's')
                time.sleep(0.05)
    except OSError as error:
        _warn('control.lock not taken, continuing without it: ' + str(error))
        if fd is not None:
            os.close(fd)
            fd = None
    try:
        yield fd is not None
    finally:
        if fd is not None:
            os.close(fd)


def _task_dirs(plan: object, names: object) -> list[str]:
    """The planned tasks plus any other task dir, since `forge control` accepts an id
    that is not in tasks.tsv and its file must not outlive the invocation either."""
    found = set(names)
    try:
        with os.scandir(os.path.join(os.path.realpath(plan), 'tasks')) as entries:
            found.update(e.name for e in entries if _task_id_ok(e.name) and e.is_dir(follow_symlinks=False))
    except OSError:
        pass
    return sorted(found)


def _read_small(plan: object, name: str) -> str | None:
    """A short plan-level control file's stripped text; None when missing or unsafe."""
    try:
        fd = forge_posix.open_nofollow(
            _resolve(plan, name),
            os.O_RDONLY | forge_posix.O_NOFOLLOW | forge_posix.O_NONBLOCK,
        )
        try:
            return os.read(fd, 65).decode('ascii').strip()
        finally:
            os.close(fd)
    except (OSError, UnicodeDecodeError):
        return None


def _asked(plan: object, above: object, name: str) -> list:
    """(plan, text) for each of these plans that holds the control file `name`. `above` are the plans whose task these
    subtasks are (#153): what holds or stops a run holds or stops the parts of its tasks. A file up there counts while
    a scheduler works there, which removes it as it ends: one that was killed left it behind."""
    found = [(plan, _read_small(plan, name))]
    for other in above:
        text = _read_small(other, name)
        if text is not None:
            live = _json_object(Path(other) / 'scheduler.live') or {}
            if forge_proc.record_runs(live, Path(other) / 'schedule.lock'):
                found.append((other, text))
    return [(asked, text) for asked, text in found if text is not None]


def stop_mode(plan: object, above: object = ()) -> str | None:
    """`forge control stop` wrote `graceful` or `now`, for this plan or one above it; anything else is no stop."""
    modes = [text for _, text in _asked(plan, above, 'stop')]
    return next((mode for mode in ('now', 'graceful') if mode in modes), None)


def drained(plan: object, above: object = ()) -> object | None:
    """The plan `forge control drain` holds: this one, or one above it. None when nothing is held."""
    return next((held for held, _ in _asked(plan, above, 'drain')), None)


def live_capacity(plan: object, default: int) -> int:
    """`forge control set max-parallel` (1-64), else the argument the run started with."""
    text = _read_small(plan, 'max_parallel')
    return int(text) if text and text.isdigit() and 1 <= int(text) <= 64 else default


def _pinned(plan: object, name: str) -> bool:
    try:
        return os.path.lexists(_resolve(plan, 'tasks', name, 'escalation.pin'))
    except OSError:
        return False


# --- interrupted tasks ---------------------------------------------------------------------
# A task's harness leads its own session (forge-guard.py session), so the SIGTERM sent to the
# task's group reaches dispatch but not the harness: dispatch's EXIT trap stops it. The grace
# lets that trap finish; the guard's `stop` then acts on whatever <role>.harness record a
# dispatch that died too early left behind.
GUARD = str(Path(__file__).resolve().parent / 'forge-guard.py')
ROUTE = str(Path(__file__).resolve().parent / 'forge-route.py')
# FORGE_SUMMARIZE names another script for the same job; tests stand a stub in.
SUMMARIZE = str(Path(__file__).resolve().parent / 'forge-summarize.py')
# the dwarf's reply (it ends before the status moves), an attempt ended, a verdict, a retry queued
SUMMARY_FILES = ('dwarf.last', 'attempts.tsv', 'qa.last', 'retries.used')
SUMMARY_JOIN = 3.0   # seconds the scheduler's end waits for admission checks to start their summarize
HARNESS_ROLES = ('dwarf', 'qa')
GUARD_STOP_WAIT = 15.0    # seconds; the guard's own bound is about 3 s plus two ps calls


def interrupt_grace() -> float:
    """Seconds an interrupted task group gets to empty before SIGKILL."""
    try:
        value = float(os.environ.get('FORGE_INTERRUPT_GRACE', '10'))
    except ValueError:
        return 10.0
    return value if 0 <= value < float('inf') else 10.0


def _group_alive(pgid: int) -> bool:
    return forge_proc.group_alive(pgid)


def stop_harnesses(plan: object, names: object, groups: object = ()) -> None:
    """Run the guard's identity-checked `stop` on every harness record of these tasks (and the
    review harness of these groups, #140), all at once, so the bound does not grow with the
    number of tasks. Never raises."""
    stopping = []
    targets = [(name, ('tasks', name), role) for name in names for role in HARNESS_ROLES]
    targets += [('group ' + gid, ('groups', gid), 'qa') for gid in groups]
    for name, where, role in targets:
        try:
            record = _resolve(plan, *where, role + '.harness')
            if not os.path.lexists(record):
                continue
            stopping.append((name, role, subprocess.Popen(
                [sys.executable, GUARD, 'stop', record], stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)))
        except (OSError, ValueError) as error:
            _warn('could not stop the ' + role + ' harness of ' + name + ': ' + str(error))
    deadline = time.monotonic() + GUARD_STOP_WAIT
    for name, role, process in stopping:
        try:
            out, _ = process.communicate(timeout=max(deadline - time.monotonic(), 0.1))
        except subprocess.TimeoutExpired:
            process.kill()
            process.communicate()
            _warn('stopping the ' + role + ' harness of ' + name + ' took too long; gave up')
            continue
        count = (out or '').strip()
        if count.isdigit() and count != '0':
            _warn(name + ': stopped ' + count + ' process(es) its ' + role + ' harness left running')


# --- control requests ----------------------------------------------------------------------
# `forge control retry|add|accept` queue one JSON file each in control.requests/, under control.lock and
# only while scheduler.live says a scheduler reads them. The scheduler applies or refuses each,
# logs one outcome line with the same `request` id, and removes it. live_stop settles whatever
# is left after it withdraws liveness, under the same lock, so no request outlives its run.
GROUP_KEY = 'group:'   # the `active` key of a running group review: a prefix no task id takes (#140)
REQUESTS = 'control.requests'
REQUEST_MAX = 64 * 1024
ANSWER_MAX = 8000   # characters of a NEEDS_INPUT answer a request may carry (#147)
# What `forge control retry --decide` may carry: retry=N (1 to 20) or threshold=Pn.
DECISION = re.compile(r'retry=(?:[1-9]|1[0-9]|20)|threshold=P[0-3]|split(?:=keep|=fresh)?|files\+=[^\s,]+(?:,[^\s,]+)*')
SPLIT_DECISIONS = ('split', 'split=keep', 'split=fresh')   # #153: the task becomes a sub-plan of subtasks
# NEEDS_INPUT is in neither: a task stopped for the user's answer resumes only through
# `retry <plan> <id> --answer`, whose preparation refuses without one. Nor is NEEDS_DECISION (#69):
# a task whose reviews do not converge, or that the retry policy cannot move to a stronger model,
# resumes only through a person's `retry --decide` (or `--dwarf`) with a reason and --approved.
# No budget, pin or sweep reaches it, because every automatic path asks for a status in AUTO_RETRY.
# STALE (the prompt changed while the attempt ran, #150) is retryable by hand, but it is not in AUTO_RETRY:
# its path is prompt_requeue, which spends no retry.
# CONFLICT (#271): a task that passed review and only failed to merge. Its retry re-bases the reviewed commit
# on the integration branch (forge-lib-remerge.sh); like STALE it is retried by hand, never by a budget.
RETRYABLE = ('FAIL', 'UNKNOWN', 'TIMEOUT', 'ERROR', 'INTERRUPTED', 'BLOCKED', 'INVALIDATED', 'STALE', 'CONFLICT')
# What --retry-failed retries on its own. INVALIDATED only for a review voided while the committed
# work stayed as it was (tasks/<id>/invalidated.reason is `review`): that retry is a fresh review.
AUTO_RETRY = ('FAIL', 'UNKNOWN', 'INVALIDATED')


def held_reason(plan: object, name: str) -> str | None:
    """Why no run re-queues this task by itself, whatever its --retry-failed (#265); None when nothing
    on disk holds it. The file checks of the scheduler's `retryable`, shared with the end-of-run hint
    (`forge-schedule.py held`) so the hint offers `run --retry-failed` only where a run would act."""
    if _read_budget(plan, 'tasks', name, 'decided.left') == 0:
        return 'the attempts a decision allowed are used up'
    root = Path(plan) / 'tasks' / name
    if (root / 'noretry').exists():
        return 'its last attempt produced no new work'
    if (root / 'escalation.stop').exists() and not _pinned(plan, name):
        return 'the retry policy found no stronger model to try'
    return None


def held_report(plan: str, names: list) -> None:
    """For each named task a run with --retry-failed would look at (a status in AUTO_RETRY): `auto<TAB>id`
    when it would re-queue it, `held<TAB>id<TAB>reason` when it would not. Other tasks print nothing."""
    for name in names:
        root = Path(plan) / 'tasks' / name
        if (root / 'merged').exists():
            continue
        try:
            state = (root / 'status').read_text().strip()
        except OSError:
            continue
        if state not in AUTO_RETRY:
            continue
        if state == 'INVALIDATED':
            try:
                if (root / 'invalidated.reason').read_text().strip() != 'review':
                    continue
            except OSError:
                continue
        reason = held_reason(plan, name)
        print('held\t' + name + '\t' + reason if reason else 'auto\t' + name)


def list_requests(plan: object) -> list:
    """Request file names in order; temp (dot) files and anything not a regular file are skipped."""
    directory = os.path.join(os.path.realpath(plan), REQUESTS)
    try:
        if not stat.S_ISDIR(os.lstat(directory).st_mode):
            return []
        with os.scandir(directory) as entries:
            return sorted(e.name for e in entries
                          if not e.name.startswith('.') and e.is_file(follow_symlinks=False) and _task_id_ok(e.name))
    except OSError:
        return []


def decision_head(plan: object, name: str) -> str:
    """The first lines of a NEEDS_DECISION task's decision.md, on one line."""
    try:
        lines = (Path(plan) / 'tasks' / name / 'decision.md').read_text().splitlines()
    except OSError:
        return 'see decision.md'
    return ' '.join(line.strip() for line in lines[:3] if line.strip())[:300]


def waiting_line(plan: object, name: str, state: str) -> str | None:
    """The line `run` prints when a task stops for the user while the run goes on (#193), in the form of its
    `dispatched` and `retrying` lines: `forge: needs you: <task> <STATUS> (<why>) -> <file to read>`. An
    INFRA stop needs no one unless its pause says so, so it reads `forge: stopped: …`. None for any other state."""
    root = Path(plan) / 'tasks' / name
    if state == 'NEEDS_DECISION':
        try:
            first = (root / 'decision.md').read_text(errors='replace').splitlines()[:1]
        except OSError:
            first = []
        reasons = first[0][len('reasons: '):].strip() if first and first[0].startswith('reasons: ') else ''
        return 'forge: needs you: %s NEEDS_DECISION (%s) -> %s' % (name, reasons or 'see decision.md', root / 'decision.md')
    if state == 'NEEDS_INPUT':
        return 'forge: needs you: %s NEEDS_INPUT (a question to answer) -> %s' % (name, root / 'needs_input.md')
    if state == forge_external.STATUS:
        return forge_external.waiting_line(plan, name)
    if state == 'CONFLICT' and not (root / 'remerge').exists():
        try:
            files = ', '.join(line for line in (root / 'conflict.files').read_text(errors='replace').splitlines() if line)
        except OSError:
            files = ''
        return ('forge: needs you: %s CONFLICT (passed review; merging onto the integration branch conflicted%s. '
                'forge control retry %s %s re-bases the reviewed commit: no model on a clean re-base, else the implementer '
                'resolves and only the resolution is reviewed) -> %s') % (
                    name, ' in ' + files if files else '', plan, name, root / 'conflict.files')
    if state == 'INFRA':
        cause = forge_infra.cause_of(infra_info(root).get('class'))
        return 'forge: stopped: %s INFRA (%s, no attempt spent) -> %s' % (name, cause, root / 'infra.txt')
    return None


def subtask_lines(plan: object, name: str) -> list:
    """The same lines for the subtasks a task waits for (#153): the run of a sub-plan prints its own into the task's
    folder, where nobody reads them. A subtask goes by its place in the tree, as `cart/cart-code`."""
    sub, lines = forge_decompose.sub_dir(plan, name), []
    for part, _was in forge_decompose.waited_for(plan, name):
        state = forge_decompose.status_of(sub, part)
        found = subtask_lines(sub, part) if state == 'BLOCKED' else [waiting_line(sub, part, state)]
        lines += [re.sub(r'^(forge: [a-z ]+: )', lambda head: head.group(1) + name + '/', line) for line in found if line]
    return lines


def read_request(plan: object, name: str) -> dict | None:
    try:
        fd = forge_posix.open_nofollow(
            _resolve(plan, REQUESTS, name),
            os.O_RDONLY | forge_posix.O_NOFOLLOW | forge_posix.O_NONBLOCK,
        )
        try:
            data = os.read(fd, REQUEST_MAX + 1)
        finally:
            os.close(fd)
        request = json.loads(data.decode('utf-8'))
    except (OSError, ValueError, UnicodeDecodeError):
        return None
    if len(data) > REQUEST_MAX or not isinstance(request, dict) or request.get('verb') not in ('retry', 'add', 'accept'):
        return None
    task, dwarf = request.get('task'), request.get('dwarf')
    if not isinstance(task, str) or not _task_id_ok(task):
        return None
    if dwarf is not None and (not isinstance(dwarf, str) or not dwarf or dwarf.startswith('-')
                              or any(c.isspace() or c == ',' for c in dwarf)):
        return None
    decide, reason = request.get('decide'), request.get('reason')
    if decide is not None and (not isinstance(decide, str) or not DECISION.fullmatch(decide)):
        return None
    if reason is not None and (not isinstance(reason, str) or len(reason) > 2000):
        return None
    if not isinstance(request.get('approved', False), bool):
        return None
    answer = request.get('answer')
    if answer is not None and (not isinstance(answer, str) or not 1 <= len(answer) <= ANSWER_MAX or '\0' in answer):
        return None
    actor = request.get('actor')
    if actor is not None and actor not in ('ui', 'cli'):
        return None
    return request


def settle_request(plan: object, name: str, request: dict | None, outcome: str, reason: str | None) -> None:
    """The outcome line in control.log, then the request goes. Called under control.lock."""
    verb = request.get('verb') if request else None
    task = request.get('task') if request else None
    entry = {'at': time.time(), 'actor': 'scheduler', 'action': verb, 'task': task, 'key': None,
             'value': ('answer' if request.get('answer') is not None else request.get('dwarf')) if request else None,
             'previous': None, 'request': name,
             'outcome': outcome, 'reason': reason}
    try:
        fd = forge_posix.open_nofollow(
            _resolve(plan, 'control.log'),
            os.O_WRONLY | os.O_APPEND | os.O_CREAT | forge_posix.O_NOFOLLOW,
            0o644,
        )
        try:
            os.write(fd, (json.dumps(entry) + '\n').encode('utf-8'))
        finally:
            os.close(fd)
    except OSError as error:
        _warn('could not log the outcome of request ' + name + ': ' + str(error))
    _remove(plan, REQUESTS, name)
    print('forge: control: ' + (verb or 'request') + ' ' + (task or name) + ' '
          + (outcome if outcome == 'applied' else 'refused: ' + (reason or '')), file=sys.stderr, flush=True)


def refuse_requests(plan: object, reason: str) -> None:
    for name in list_requests(plan):
        settle_request(plan, name, read_request(plan, name), 'refused', reason)


def live_start(plan: object, names: object, retry_failed: int, infra_retries: int, groups: object = ()) -> None:
    """Publish the flags and that this scheduler is live. Stale per-task overrides and
    usage counters from an earlier invocation go first, and so does a review group's."""
    with _control_lock(plan):
        for name in _task_dirs(plan, names):
            _remove(plan, 'tasks', name, 'retry_budget')
            _remove(plan, 'tasks', name, 'retries.used')
        for gid in groups:
            _remove(plan, 'groups', gid, 'retries.used')
        _remove(plan, 'infra.paused')
        _remove(plan, 'infra.last')
        _remove(plan, 'drain')
        _remove(plan, 'stop')
        # Queued for a scheduler that died: never applied to this run.
        refuse_requests(plan, 'left by an earlier run')
        _write_atomic(plan, str(retry_failed), 'retry_budget')
        _write_atomic(plan, str(infra_retries), 'infra_budget')
        _write_atomic(plan, json.dumps(dict(forge_proc.named(os.getpid()), started=time.time())), 'scheduler.live')


def live_stop(plan: object, names: object) -> None:
    """Withdraw liveness first, then every budget. retries.used stays for the UI. A request
    queued before liveness went is settled here: none can arrive once the lock is released."""
    try:
        with _control_lock(plan):
            _remove(plan, 'scheduler.live')
            refuse_requests(plan, 'run ended')
            _remove(plan, 'retry_budget')
            _remove(plan, 'infra_budget')
            _remove(plan, 'infra.paused')
            _remove(plan, 'drain')
            _remove(plan, 'stop')
            for name in _task_dirs(plan, names):
                _remove(plan, 'tasks', name, 'retry_budget')
    except Exception as error:
        _warn('could not withdraw the live control files: ' + str(error))


def brief_level(plan: object) -> str:
    """The plan's effective brief level (off, advisory, gated, strict). Off when settings cannot be read:
    a broken brief must never hold a run."""
    try:
        import forge_side
        return str(forge_side.settings(plan)['brief']['level'])
    except Exception:
        return 'off'


def _json_object(path: Path) -> dict | None:
    try:
        value = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None
    return value if isinstance(value, dict) else None


BRIEF_PID_CHECK = 0.5   # seconds a writer liveness answer is reused


def brief_writer_alive(plan: object) -> bool:
    """Whether the brief writer `run` started is still running: brief.pid names a live process.
    The file is removed when the writer ends, so a missing or unreadable one means it is gone."""
    try:
        pid = int((Path(plan) / 'brief.pid').read_text().split()[0])
    except (OSError, ValueError, IndexError):
        return False
    return forge_proc.pid_alive(pid)


def brief_unanswered(plan: object, name: str) -> list:
    """The ids of the task's `must_answer` questions that have no entry in brief.answers.json."""
    root = Path(plan) / 'tasks' / name
    brief = _json_object(root / 'brief.json')
    if brief is None or not isinstance(brief.get('questions'), list):
        return []
    answers = _json_object(root / 'brief.answers.json') or {}
    return [q['id'] for q in brief['questions']
            if isinstance(q, dict) and q.get('must_answer') is True
            and isinstance(q.get('id'), str) and q['id'] and q['id'] not in answers]


def schedule(script: str, plan: str, capacity: int, retry_failed: int = 0,
             infra_retries: int = 0, sweep: str | None = None, sweep_max: int = 5,
             sweep_plausible: bool = False) -> int:
    if capacity <= 0:
        raise ValueError('capacity must be positive')
    if retry_failed < 0 or infra_retries < 0:
        raise ValueError('retry counts must not be negative')
    plan = Path(plan)
    rows = [
        line.split('\t') for line in (plan / 'tasks.tsv').read_text().splitlines()
        if line and not line.startswith('#')
    ]
    if any(len(row) != 7 for row in rows):
        raise ValueError('tasks.tsv requires seven columns')
    tasks = {row[0]: row for row in rows}
    if len(tasks) != len(rows):
        raise ValueError('duplicate task IDs')
    for name in tasks:
        if not _task_id_ok(name):
            raise ValueError('invalid task ID: ' + name)
        (plan / 'tasks' / name).mkdir(parents=True, exist_ok=True)
    # Opt-in group review (#140): the review=group groups of groups.tsv. Without one, nothing below changes.
    rgroups = {}       # gid -> its Group
    if (plan / 'groups.tsv').is_file():
        import forge_groups
        try:
            rgroups = {g.id: g for g in forge_groups.load(plan) if g.review == 'group'}
        except forge_groups.GroupError as error:
            raise ValueError(str(error))
        for g in rgroups.values():
            absent = [m for m in g.members if m not in tasks]
            if absent:
                raise ValueError('group ' + g.id + ' has members tasks.tsv does not: ' + ', '.join(absent))
            if GROUP_KEY + g.id in tasks:
                raise ValueError('task ' + GROUP_KEY + g.id + ' clashes with group ' + g.id)
    group_of = {m: g.id for g in rgroups.values() for m in g.members}   # member -> its review group
    external = {name for name, row in tasks.items() if row[4] == forge_external.KIND}   # never dispatched (#227)
    active = {}        # task id, or GROUP_KEY + gid for a running group review
    task_jobs: dict[str, forge_proc.ProcessJob] = {}

    def _track_job(key: str, pid: int) -> None:
        job = forge_proc.ProcessJob()
        if job.attach(pid):
            task_jobs[key] = job
    pending = list(tasks)
    interrupted = False
    group_again = set()   # groups to review once more whatever their status says (a resume, an UNKNOWN)
    group_used = {}       # gid -> re-reviews of an UNKNOWN verdict used this run
    retries = {}       # automatic reviewer-driven retries used per task, this run
    per_model_seen = {}  # task -> the per-model answer that allowed its latest automatic retry
    refused = {}       # task -> budget at the time its retry could not be prepared
    retried = set()    # tasks whose next dispatch is a retry
    offsets = {}       # how much of each task.out was already echoed under --output full
    infra_seen = []    # tasks stopped by an infrastructure failure, awaiting resume
    held = set()       # INFRA tasks not resumed: their pin could not be applied
    infra_cycles = 0   # how many times this run already waited out an infrastructure pause
    paused = False     # an `all`-scope infrastructure failure was seen: dispatch nothing new
    resume_at = 0.0
    all_class = ''     # the cause of the first `all`-scope stop, for infra.paused
    all_reset = None   # when that stop said its limit resets, for infra.paused
    retried_stops = set()  # (task, cause) already re-dispatched once at once (the `retry` move)
    pauses = {}        # scope -> its pause, for model: and harness: scopes; `all` is the above
    scope_waits = {}   # scope -> waits it already completed this run
    pairs_cache = {}   # task -> (harness, model) pairs its next dispatch uses
    held_tries = {}    # task -> the paused scopes and its pairs when a sideways move before dispatch was last tried
    registry = load_registry()
    paused_text = None # what infra.paused holds now
    backoff_warned = [] # an invalid infra_backoff file is reported once
    graceful = False   # `forge control stop`: start nothing more, end once running tasks are done
    human = set()      # tasks whose next dispatch is a `forge control retry` (dataset trigger human)
    # One --max-parallel for a run and every sub-plan run under it (#153): each task that works holds
    # a slot of the root plan's tree.slots. A split task waiting for its subtasks holds none.
    try:
        tree_root = forge_decompose.root_of(plan)
    except Exception:
        tree_root = plan
    tree_slots = forge_decompose.Slots(tree_root)
    slot_of = {}       # task -> the slot it holds
    # The plans whose task these subtasks are, the nearest first: a drain or a stop of one is this plan's too.
    try:
        above = [other for other, _ in forge_decompose.ancestors(plan)]
    except Exception:
        above = []

    def split_open(name: str) -> bool:
        try:
            return forge_decompose.is_open(plan, name)
        except Exception:
            return False

    def give_slot(name: str) -> None:
        forge_decompose.Slots.give(slot_of.pop(name, None))
    for name in tasks:  # `retry --no-dispatch` (#118) prepared it for this run: still a person's retry
        if (plan / 'tasks' / name / 'retry.prepared').exists():
            retried.add(name)
            human.add(name)
    split_seen = {}    # a task that waited for its subtasks -> what had moved among them when it was last put back
    split_held = [float('-inf')]  # a command is at work in such a sub-plan: until when that is taken as read
    drain_told = False # the drained message was printed for this drain
    sweep_asked = False  # this invocation already asked for the finding sweep
    sweep_checked = {}   # the answer of this invocation's one `plan --check`
    brief_mode = brief_level(plan)   # advisory never waits; strict was settled before the scheduler started
    brief_told = set()   # (task, qid or '') whose brief wait was already printed
    remerge_told = set()  # (task, other) whose re-merge wait was already printed (#271)
    repo_names = {}       # task -> the repository that it changes, in a run of several
    brief_waiting = set()  # tasks the last dispatch pass held for a brief answer or the brief writer
    # When the writer was last looked at, and what was seen. -inf, not 0.0: time.monotonic() has no
    # defined start, and where it is small (seen with Python 3.9 on a macOS runner) the first look
    # was skipped and a task dispatched as if the writer had already gone.
    brief_alive = [float('-inf'), False]

    def status(name: str) -> str:
        root = plan / 'tasks' / name
        if (root / 'merged').exists():
            return 'MERGED'
        file = root / 'status'
        # A file without a word: the disk was full as the word was written. The task waits, and is started as any other.
        return (file.read_text().strip() if file.exists() else '') or 'PENDING'

    def mark(name: str, state: str) -> None:
        (plan / 'tasks' / name / 'status').write_text(state + '\n')
        dataset_event('sched_terminal', plan, name, dict(status=state))

    def merge(name: str) -> None:
        result = subprocess.run([forge_proc.bash_executable(), script, '_merge', str(plan), name])
        if result.returncode and status(name) == 'PASS':
            mark(name, 'ERROR')
        elif status(name) == 'MERGED':
            if brief_mode != 'off':
                brief_stale(name)
            overtaken()

    def overtaken() -> None:
        """Put back each task that waits for a person because its review asks for files of other tasks (#149), once those
        tasks have changed them: the same work is reviewed again with theirs in it. forge-parallel.sh's _prepare_retry
        --overtaken says whether that is so, and leaves the task as it is where it is not."""
        for name in tasks:
            if interrupted or graceful:
                return
            if name in pending or name in active or status(name) != 'NEEDS_DECISION' \
                    or not (plan / 'tasks' / name / 'outside.json').is_file():
                continue
            if subprocess.run([forge_proc.bash_executable(), script, '_prepare_retry', str(plan), name,
                               '--overtaken']).returncode == 0:
                pairs_cache.pop(name, None)
                pending.insert(0, name)

    def brief_stale(name: str) -> None:
        """Flag the open questions of the tasks that depend on a merge that touched undeclared files.
        A failure is one warning line and changes nothing else."""
        try:
            result = subprocess.run([sys.executable, str(Path(__file__).resolve().with_name('forge-brief.py')),
                                     'stale', str(plan), name], stdin=subprocess.DEVNULL,
                                    stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, timeout=120)
            failed = result.returncode != 0
            detail = result.stderr.strip().splitlines()[-1:] if failed else []
        except (OSError, subprocess.SubprocessError) as error:
            failed, detail = True, [str(error)]
        if failed:
            _warn('brief: could not flag the dependents of ' + name + ' as possibly stale'
                  + (' (' + detail[0] + ')' if detail else ''))

    def same_repo(name: str, other: str) -> bool:
        """Two tasks share files only within one repository (forge_repos.py). It stays the same for a run's whole life."""
        for task in (name, other):
            if task not in repo_names:
                repo_names[task] = forge_repos.task_name(plan, task)
        return repo_names[name] == repo_names[other]

    def remerge_waits(name: str) -> bool:
        """A CONFLICT task's re-merge (#271) waits while a running task declares or has edited (its drift) one
        of the files it conflicted on, the overlap rule of waves: started now, it would conflict again."""
        root = plan / 'tasks' / name
        if not (root / 'remerge').exists():
            return False
        try:
            files = ','.join(line for line in (root / 'conflict.files').read_text(errors='replace').splitlines()
                             if line and ',' not in line)
        except OSError:
            return False
        if not files:
            return False
        for other in active:
            if other not in tasks or other == name or not same_repo(name, other):
                continue
            try:
                drift = ','.join(line for line in (plan / 'tasks' / other / 'drift.txt').read_text(
                    errors='replace').splitlines() if line and ',' not in line)
            except OSError:
                drift = ''
            if overlap(files, tasks[other][3]) or (drift and overlap(files, drift)):
                if (name, other) not in remerge_told:
                    remerge_told.add((name, other))
                    print('forge: ' + name + ' waits for ' + other + ', which works on a file it conflicted on, '
                          'before its re-merge', file=sys.stderr, flush=True)
                return True
        return False

    def brief_held(name: str) -> bool:
        """Under gated only: the task has a must_answer question nobody answered, or no brief.json yet while
        the writer still runs. Prints one line the first time a question holds it."""
        if brief_mode != 'gated':
            return False
        open_ids = brief_unanswered(plan, name)
        if open_ids:
            if (name, open_ids[0]) not in brief_told:
                brief_told.add((name, open_ids[0]))
                print('forge: ' + name + ' waits for your answer to ' + open_ids[0] + ': forge brief answer '
                      + shlex.quote(str(plan)) + ' ' + name + ' ' + open_ids[0] + ' "…"', file=sys.stderr, flush=True)
            return True
        if (plan / 'tasks' / name / 'brief.json').exists():
            return False
        now = time.monotonic()
        if now - brief_alive[0] >= BRIEF_PID_CHECK:
            brief_alive[:] = [now, brief_writer_alive(plan)]
        if not brief_alive[1]:
            return False
        if (name, '') not in brief_told:
            brief_told.add((name, ''))
            print('forge: ' + name + ' waits for its brief questions to be written', file=sys.stderr, flush=True)
        return True

    def budget(name: str) -> int:
        """Automatic retries this task may use. Read at every decision, never cached: the
        task's own file, then the run-wide file, then the flag."""
        for parts in (('tasks', name, 'retry_budget'), ('retry_budget',)):
            value = _read_budget(plan, *parts)
            if value is not None:
                return value
        return retry_failed

    def infra_budget() -> int:
        value = _read_budget(plan, 'infra_budget')
        return infra_retries if value is None else value

    def review_voided(name: str) -> bool:
        file = plan / 'tasks' / name / 'invalidated.reason'
        try:
            return file.read_text().strip() == 'review'
        except OSError:
            return False

    def granted(name: str) -> int | None:
        """Automatic retries left from a person's decision, which replaces the budget; None when no
        decision governs. A file (decided.left), so a run that ended before they were used (a quota
        stop) hands them to the next one."""
        return _read_budget(plan, 'tasks', name, 'decided.left')

    def per_model_limit() -> int | None:
        """<plan>/retry_per_model as an integer from 1 to 99, else None (missing or not that)."""
        try:
            text = (plan / 'retry_per_model').read_text(encoding='utf-8').strip()
        except OSError:
            return None
        if not re.fullmatch(r'[0-9]{1,9}', text):
            return None
        value = int(text)
        return value if 1 <= value <= 99 else None

    def per_model_allows(name: str) -> bool:
        """Whether forge-route.py per-model says this task may be attempted again. A failing or
        unparsable call is a no. The parsed answer is kept for the retry line."""
        try:
            result = subprocess.run(
                [sys.executable, ROUTE, 'per-model', '--plan', str(plan), '--task', name],
                capture_output=True, text=True)
            data = json.loads(result.stdout) if result.stdout.strip() else None
        except (OSError, subprocess.SubprocessError, json.JSONDecodeError, ValueError):
            per_model_seen[name] = None
            return False
        if result.returncode != 0 or not isinstance(data, dict):
            per_model_seen[name] = None
            return False
        per_model_seen[name] = data
        return data.get('retry') is True

    def automatic_retry(name: str) -> bool:
        """Without retry_per_model, the run's retry budget. With it, any budget above 0 and the
        route's answer: N failures on the current rung, then a stronger one, until none is left."""
        if per_model_limit() is not None:
            return budget(name) > 0 and per_model_allows(name)
        return retries.get(name, 0) < budget(name)

    def retryable(name: str) -> bool:
        root = plan / 'tasks' / name
        left = granted(name)
        return (
            status(name) in AUTO_RETRY
            and (status(name) != 'INVALIDATED' or review_voided(name))
            # After a decision the person's count rules, over and under the budget and over a
            # per-model answer of no: `retry=3` is three attempts even with a budget of 0, and
            # `retry=1` is one even with 3.
            and (left > 0 if left is not None else automatic_retry(name))
            # A task that produced no new work (empty diff, byte-identical retry) would
            # only repeat itself; its marker says so and it is left for a human.
            and not (root / 'noretry').exists()
            # The retry policy found no stronger model after repeated failures on one: a
            # split, or an explicit `retry --dwarf`, is the human's call. A pin is exactly
            # that call, made ahead of time: the next full retry applies it.
            and (not (root / 'escalation.stop').exists() or _pinned(plan, name))
        )

    def policy_accept(name: str) -> bool:
        """run --on-decision accept (#263): a FAIL with no retry left, or a task a refused retry stopped
        for a decision, has its last reviewed attempt accepted for merging when nobody is there to
        decide. True when the task is PASS now; forge-parallel.sh says why when it refuses."""
        try:
            policy = (plan / 'on_decision').read_text().strip()
        except OSError:
            return False
        if 'accept' not in policy.split(',') or status(name) not in ('FAIL', 'NEEDS_DECISION'):
            return False
        subprocess.run([forge_proc.bash_executable(), script, '_policy_accept', str(plan), name])
        return status(name) == 'PASS'

    def requeue(name: str) -> bool:
        """Prepare a retry exactly as `retry` does, then put the task at the queue head. A task at its
        attempt cap (#69) is not prepared: _prepare_retry stops it for a decision instead."""
        result = subprocess.run([forge_proc.bash_executable(), script, '_prepare_retry', str(plan), name])
        if result.returncode:
            refused[name] = budget(name)
            return False
        refused.pop(name, None)
        pairs_cache.pop(name, None)   # the preparation may have escalated the implementer
        retries[name] = retries.get(name, 0) + 1
        _write_atomic(plan, str(retries[name]), 'tasks', name, 'retries.used')
        retried.add(name)
        if name not in pending:
            pending.insert(0, name)
        left = granted(name)
        if left is not None:
            left = max(left - 1, 0)
            _write_atomic(plan, str(left), 'tasks', name, 'decided.left')
            print('forge: retrying ' + name + ' (decided retry, ' + str(left) + ' more after this)',
                  file=sys.stderr, flush=True)
        else:
            if per_model_limit() is not None:
                info = per_model_seen.get(name) or {}
                print('forge: retrying ' + name + ' (automatic retry ' + str(retries[name]) + ', '
                      + str(info.get('failed_on_rung', '')) + ' of ' + str(info.get('per_model', ''))
                      + ' failed on ' + str(info.get('rung', '')) + ')',
                      file=sys.stderr, flush=True)
            else:
                print('forge: retrying ' + name + ' (automatic retry ' + str(retries[name]) + '/'
                      + str(budget(name)) + ')', file=sys.stderr, flush=True)
        return True

    def prompt_requeue(name: str) -> bool:
        """Re-dispatch a STALE task (its prompt changed while the attempt ran, #150) with the new text. The stale
        attempt spent nothing, so no retry is counted: retries, retries.used and decided.left stay as they are."""
        result = subprocess.run([forge_proc.bash_executable(), script, '_prepare_retry', str(plan), name, '--prompt'])
        if result.returncode:
            print('forge: ' + name + ' is not re-dispatched: its changed prompt could not be prepared',
                  file=sys.stderr, flush=True)
            return False
        pairs_cache.pop(name, None)
        if name not in pending:
            pending.insert(0, name)
        print('forge: ' + name + ': re-dispatching with the changed prompt (no attempt spent)',
              file=sys.stderr, flush=True)
        return True

    def review_alone(name: str) -> None:
        """An IMPLEMENTED task outside every review=group group: its group reviews each task alone now (`forge group
        set --review task`), or groups.tsv was edited and planned again without it. Its work is in and nobody has
        judged it, so its next entry is a review only. Not a retry: no attempt is spent and nothing is counted."""
        result = subprocess.run([forge_proc.bash_executable(), script, '_prepare_retry', str(plan), name, '--review'])
        if result.returncode:
            print('forge: ' + name + ' stays IMPLEMENTED: its own review could not be prepared',
                  file=sys.stderr, flush=True)

    def at_cap(name: str) -> bool:
        """The task has spent its attempt cap (#69): `forge-route.py attempt-cap` prints "<used> <cap>"."""
        result = subprocess.run([sys.executable, ROUTE, 'attempt-cap', '--plan', str(plan), '--task', name],
                                capture_output=True, text=True)
        used, _, cap = result.stdout.strip().partition(' ')
        return result.returncode == 0 and used.isdigit() and cap.isdigit() and int(used) >= int(cap)

    def resume(name: str) -> bool:
        """Prepare an INFRA task's next entry. Not a retry, so nothing is counted, but a
        pending pin applies when that entry is a full implementer attempt. False when a
        claimed pin could not be put in place: the task then stays INFRA, as `retry` would. A task already
        at its attempt cap (#69; the cap may have been set or lowered after the stop) is not resumed
        either: _prepare_retry --resume stops it for a decision, and it leaves the queue."""
        if not _pinned(plan, name) and not at_cap(name):
            return True
        result = subprocess.run([forge_proc.bash_executable(), script, '_prepare_retry', str(plan), name, '--resume'])
        if result.returncode:
            if status(name) == 'NEEDS_DECISION':
                print('forge: ' + name + ' is not resumed: it is at its attempt cap and waits for your decision',
                      file=sys.stderr, flush=True)
                print(waiting_line(plan, name, 'NEEDS_DECISION'), file=sys.stderr, flush=True)
                return False
            held.add(name)
            print('forge: ' + name + ' is not resumed: its escalation pin could not be applied',
                  file=sys.stderr, flush=True)
            return False
        return True

    def echo_output(name: str, file: Path | None = None) -> None:
        # task.out is opened in append mode, so a retried task's file keeps its earlier
        # attempts; print only what is new. (A group review's own file is group.out.)
        try:
            data = (file or plan / 'tasks' / name / 'task.out').read_bytes()
        except OSError:
            return
        start = offsets.get(name, 0)
        offsets[name] = len(data)
        print(data[start:].decode('utf-8', 'replace'), end='', flush=True)

    def row_now(name: str) -> list:
        """The task's tasks.tsv row as it is now: an escalation rewrites its dwarf column."""
        try:
            for line in (plan / 'tasks.tsv').read_text().splitlines():
                columns = line.split('\t')
                if len(columns) == 7 and columns[0] == name:
                    return columns
        except OSError:
            pass
        return tasks[name]

    def next_pairs(name: str) -> list:
        """The pairs the task's next dispatch uses: QA only when its next entry is a QA-only
        resume (decided by forge-parallel.sh's own check), the implementer and QA otherwise.

        A scripted task has no implementer model, so only its reviewer is in the list: a pause
        holds it only through that reviewer, and a lateral move can only move the reviewer."""
        if name not in pairs_cache:
            row = row_now(name)
            qa_only = (plan / 'tasks' / name / 'resume').exists() and subprocess.run(
                [forge_proc.bash_executable(), script, '_qa_only', str(plan), name],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
            specs = [] if name in external else [row[5]] if qa_only or row[4] == 'script' else [row[4], row[5]]
            pairs_cache[name] = [spec_pair(registry, spec) for spec in specs]
        return pairs_cache[name]

    def scope_held(name: str) -> bool:
        return any(holds(pause, next_pairs(name)) for pause in pauses.values())

    def move_held(name: str) -> bool:
        """A pending task a pause holds back moves sideways before its dispatch, as a stopped one does: the
        implementer to the next healthy model of its tier, or, when only its reviewer is held, the reviewer
        to a peer. Tried once for each set of pauses and models: a move changes the models, so a task with
        both on the paused harness moves its implementer, then its reviewer. True when the task moved."""
        if interrupted or graceful or _read_small(plan, 'infra_fallback') != 'on':
            return False
        pairs = next_pairs(name)
        seen = (frozenset(pauses), tuple(pairs))
        if held_tries.get(name) == seen:
            return False
        held_tries[name] = seen
        holding = [pause for pause in pauses.values() if holds(pause, pairs)]
        moves = [pause for pause in holding if forge_infra.entry(pause['class'])['move'] in ('lateral', 'retry')]
        if not holding or len(moves) < len(holding):
            return False
        # The implementer's pair when it is held (a full dispatch), else the reviewer's.
        role = 'dwarf' if len(pairs) == 2 and any(holds(pause, pairs[:1]) for pause in holding) else 'qa'
        excluded = {(pause['harness'], pause['model'] or '*') for pause in pauses.values()}
        command = [forge_proc.bash_executable(), script, '_prepare_retry', str(plan), name, '--fallback',
                   ','.join(sorted(h + '/' + m for h, m in excluded)), '--cause', holding[0]['class']]
        if role == 'qa':
            command += ['--role', 'qa']
        if subprocess.run(command).returncode:
            return False
        pairs_cache.pop(name, None)
        return True

    def held_record() -> None:
        """infra.last: the pauses still holding work when the scheduler ends, each with the pending tasks it
        holds back (`held`). infra.paused goes with the scheduler; the run summary and forge-ui read this
        one to say who must act. The next run's start removes it."""
        scopes = []
        if paused:
            scopes.append({'scope': 'all', 'class': all_class or None, 'harness': None, 'model': None,
                           'tasks': list(infra_seen), 'held': list(pending), 'needs_you': False, 'hint': None,
                           'reset_at': all_reset})
        for pause in pauses.values():
            if live_pause(pause):
                record = {key: pause[key] for key in ('scope', 'class', 'harness', 'model', 'tasks', 'needs_you',
                                                      'hint', 'reset_at')}
                record['held'] = [name for name in pending if holds(pause, next_pairs(name))]
                scopes.append(record)
        if scopes:
            _write_atomic(plan, json.dumps({'scopes': scopes}), 'infra.last')

    def live_pause(pause: dict) -> bool:
        """A pause still holding something: its own stopped tasks, or a pending task on its pair.
        One whose tasks all fell back to another model holds nothing."""
        return bool(pause['tasks']) or any(holds(pause, next_pairs(name)) for name in pending)

    def waiting_scopes() -> bool:
        return any(not pause['exhausted'] and live_pause(pause) for pause in pauses.values())

    def fall_back(name: str, info: dict, scope: str, cause: str) -> bool:
        """The lateral move: a stop on a model or harness scope moves to the next healthy model of its
        tier pool, when --infra-fallback is on. A dwarf-stage stop takes the implementer pool's next
        model; a QA-stage stop takes a peer reviewer from the plan's qa-routing.json (never the model
        that wrote the work, and none for a plan without that file), keeping its attempt and its
        QA-only resume. The stop was already recorded as its scope's pause, so every paused or
        exhausted pair is excluded (and a harness stop excludes the whole harness); a pool all
        stopped cannot bounce the task forever. True when the task moved, and so left the pause."""
        stage = info.get('stage')
        if interrupted or graceful or _read_small(plan, 'infra_fallback') != 'on':
            return False
        # A pin waits for the next full retry, which a review's move is not.
        if stage not in ('dwarf', 'qa') or (stage == 'dwarf' and _pinned(plan, name)):
            return False
        if not scope.startswith(('model:', 'harness:')):
            return False
        excluded = {(info['harness'], info['model'] if scope.startswith('model:') else '*')}
        excluded.update((p['harness'], p['model'] or '*') for p in pauses.values())
        command = [forge_proc.bash_executable(), script, '_prepare_retry', str(plan), name, '--fallback',
                   ','.join(sorted(h + '/' + m for h, m in excluded)), '--cause', cause]
        if stage == 'qa':
            command += ['--role', 'qa']
        if subprocess.run(command).returncode:
            return False
        pauses[scope]['tasks'].remove(name)
        pairs_cache.pop(name, None)
        pending.insert(0, name)
        return True

    def write_paused(until_all: float | None = None) -> None:
        """infra.paused for forge-ui and `forge control show`; gone when nothing is paused."""
        nonlocal paused_text
        scopes = []
        if paused:
            scopes.append({'scope': 'all', 'class': all_class or None, 'harness': None, 'model': None,
                           'tasks': list(infra_seen), 'cycle': infra_cycles + (1 if until_all else 0),
                           'until': until_all, 'exhausted': not until_all and infra_cycles >= infra_budget(),
                           'needs_you': False, 'hint': None, 'reset_at': all_reset})
        for pause in pauses.values():
            scopes.append({key: pause[key] for key in
                           ('scope', 'class', 'harness', 'model', 'tasks', 'cycle', 'until', 'exhausted',
                            'needs_you', 'hint', 'reset_at')})
        text = json.dumps({'scopes': scopes}) if scopes else None
        if text == paused_text:
            return
        if text is None:
            _remove(plan, 'infra.paused')
        else:
            _write_atomic(plan, text, 'infra.paused')
        paused_text = text

    def backoff() -> tuple:
        """The plan's infra_backoff, read at every wait so a change applies to the next one."""
        try:
            fd = forge_posix.open_nofollow(
                _resolve(plan, 'infra_backoff'),
                os.O_RDONLY | forge_posix.O_NOFOLLOW | forge_posix.O_NONBLOCK,
            )
            try:
                text = os.read(fd, 4097).decode('ascii').strip()
            finally:
                os.close(fd)
        except FileNotFoundError:
            return default_backoff()
        except (OSError, UnicodeDecodeError) as error:
            text, problem = None, str(error)
        else:
            problem = None
        if text is not None:
            try:
                return parse_backoff(text), text
            except ValueError as error:
                problem = str(error)
        if not backoff_warned:
            backoff_warned.append(problem)
            _warn('infra_backoff ignored, using the default: ' + problem)
        return default_backoff()

    def scope_where(pause: dict) -> str:
        return pause['harness'] + ('/' + pause['model'] if pause['model'] else '')

    def start_wait(pause: dict, info: dict, name: str) -> None:
        """Begin the scope's next wait, or mark it exhausted when its budget is spent."""
        done, budget = scope_waits.get(pause['scope'], 0), infra_budget()
        head = 'forge: infrastructure failure (' + pause['class'] + ') on ' + scope_where(pause) + ' for ' + name
        pause.update(needs_you=False, hint=None, reset_at=_epoch(info.get('reset_at')))
        if done >= budget:
            pause.update(cycle=done, until=None, exhausted=True)
            print(head + '; its waits are used up (' + str(done) + ' of ' + str(budget)
                  + '), so it stays paused; other tasks continue (no attempt spent)', file=sys.stderr, flush=True)
            return
        wait, source = infra_wait(info, done, backoff())
        pause.update(cycle=done + 1, until=time.time() + wait, exhausted=False)
        print(head + '; pausing it, waiting ' + ('%g' % wait) + 's before resuming (' + source + ', wait '
              + str(done + 1) + ' of ' + str(budget) + '); other tasks continue (no attempt spent)',
              file=sys.stderr, flush=True)

    def ask(pause: dict, info: dict, cause: str, name: str) -> None:
        """A cause only a person clears: the pause is exhausted at once, with no wait spent. It takes
        over the stop's cause, so a wait it was in is replaced and its hint is the cause's own."""
        hint = forge_infra.hint(cause, pause['harness'])
        pause.update({'class': cause, 'info': info, 'reset_at': _epoch(info.get('reset_at'))})
        pause.update(cycle=scope_waits.get(pause['scope'], 0), until=None, exhausted=True, needs_you=True,
                     hint=hint, asked_at_budget=infra_budget())
        print('forge: infrastructure failure (' + pause['class'] + ') on ' + scope_where(pause) + ' for ' + name
              + '; nothing will be retried until a person acts' + (': ' + hint if hint else '')
              + '; other tasks continue (no attempt spent)', file=sys.stderr, flush=True)

    def join_pause(pause: dict, info: dict, cause: str, how: str, name: str) -> None:
        """A stop on a scope already paused, running or exhausted. The pause takes the stronger
        recovery and the later known reset, and keeps that reset in the info a raised infra-retries
        restarts from. A stop that changes the recovery gives the pause its cause."""
        reset, kept = _reset_of(info), _reset_of(pause['info'])
        later = reset is not None and (kept is None or reset > kept)
        merged = info if later else pause['info']
        if how == 'ask' and not pause['needs_you']:
            # A stop only a person clears, whether its task moved or not, ends a wait the pause was
            # in: the other tasks on this pair or harness must not be dispatched into it again.
            ask(pause, info, cause, name)
            pause['info'] = merged
            return
        pause['info'] = merged
        if later:
            pause['reset_at'] = _epoch(info.get('reset_at'))
        # An asking pause keeps waiting for a person, whatever this stop's own recovery is.
        if pause['needs_you'] or _epoch(info.get('retry_after')) is None:
            return
        where, wait = scope_where(pause), infra_wait(info, 0)[0]
        if pause['exhausted']:
            if later:
                pause['class'] = cause
                print('forge: ' + cause + ' on ' + where + ' for ' + name + ' sets the reset a raised '
                      'infra-retries waits for (' + ('%g' % wait) + 's)', file=sys.stderr, flush=True)
        elif time.time() + wait > pause['until']:
            # A shorter backoff must not release the pause before this stop's reset.
            pause.update({'class': cause, 'until': time.time() + wait})
            print('forge: ' + cause + ' on ' + where + ' for ' + name + ' extends the wait to '
                  + ('%g' % wait) + 's (provider retry-after)', file=sys.stderr, flush=True)

    def without_peer(cause: str, info: dict, moved: bool) -> str:
        """'wait' or 'ask': what the pause does while it holds back the cause's other tasks."""
        how = forge_infra.entry(cause)['without_peer']
        if how != 'wait_if_reset':
            return how
        after = _epoch(info.get('retry_after'))
        return 'wait' if moved or (after is not None and after <= INFRA_WAIT_CAP) else 'ask'

    def infra_stopped(name: str) -> None:
        nonlocal paused, all_class, all_reset
        pairs_cache.pop(name, None)
        info = infra_info(plan / 'tasks' / name)
        cause = forge_infra.cause_of(info.get('class'))
        move = forge_infra.entry(cause)['move']
        if move == 'retry':
            # The first stop of this cause is tried again at once, on the same model, with no wait;
            # a second one goes on as a lateral move.
            if (name, cause) not in retried_stops and not interrupted and not graceful:
                retried_stops.add((name, cause))
                print('forge: infrastructure failure (' + cause + ') for ' + name
                      + '; dispatching it again at once (no attempt spent)', file=sys.stderr, flush=True)
                if resume(name):
                    pending.insert(0, name)
                return
            move = 'lateral'
        scope, harness, model = infra_scope(info)
        if scope == 'all':
            paused = True
            all_class = all_class or cause
            reset = _epoch(info.get('reset_at'))
            all_reset = max(all_reset, reset) if all_reset is not None and reset is not None else all_reset or reset
            if name not in infra_seen:
                infra_seen.append(name)
            write_paused()
            return
        created = scope not in pauses
        if created:
            pauses[scope] = {'scope': scope, 'class': cause, 'harness': harness,
                             'model': model if scope.startswith('model:') else None, 'tasks': [name],
                             'cycle': 0, 'until': None, 'exhausted': False, 'info': info,
                             'needs_you': False, 'hint': None, 'reset_at': _epoch(info.get('reset_at'))}
        elif name not in pauses[scope]['tasks']:
            # A stop in a scope already paused joins its wait and is not counted again.
            pauses[scope]['tasks'].append(name)
        pause = pauses[scope]
        moved = move == 'lateral' and fall_back(name, info, scope, cause)
        how = without_peer(cause, info, moved)
        if created:
            if how == 'ask':
                ask(pause, info, cause, name)
            else:
                start_wait(pause, info, name)
        else:
            join_pause(pause, info, cause, how, name)
        write_paused()

    def end_scoped_waits() -> None:
        """Resume the tasks of every scope whose wait is over; an exhausted scope whose
        budget was raised meanwhile starts its next wait. A pause waiting for a person
        restarts only when the budget goes above what it was when it asked."""
        for scope, pause in list(pauses.items()):
            if interrupted:
                return
            if pause['exhausted']:
                if pause['needs_you']:
                    restart = infra_budget() > pause['asked_at_budget']
                else:
                    restart = scope_waits.get(scope, 0) < infra_budget()
                if restart:
                    start_wait(pause, pause['info'], ', '.join(pause['tasks']))
                continue
            if time.time() < pause['until']:
                continue
            scope_waits[scope] = scope_waits.get(scope, 0) + 1
            del pauses[scope]
            for name in reversed(pause['tasks']):
                pairs_cache.pop(name, None)
                if name not in pending and status(name) == 'INFRA' and resume(name):
                    pending.insert(0, name)
            print('forge: the pause on ' + scope.partition(':')[2] + ' is over'
                  + ('; resuming ' + ', '.join(pause['tasks']) + ' (no attempt spent)' if pause['tasks'] else ''),
                  file=sys.stderr, flush=True)
        write_paused()

    STORED_SUBTASKS = re.compile(r'split\.request\.[0-9]+-[0-9]+\.json')

    def apply_retry(request: dict) -> tuple:
        """_apply_retry, and a split's stored subtasks never outlive a request that was refused."""
        outcome = _apply_retry(request)
        stored = request.get('subtasks')
        if isinstance(stored, str) and STORED_SUBTASKS.fullmatch(stored) and isinstance(request.get('task'), str) \
                and request['task'] in tasks:
            leftovers = [stored] + ([forge_decompose.PROPOSAL] if outcome[0] == 'refused' else [])
            for leftover in leftovers:
                try:
                    (plan / 'tasks' / request['task'] / leftover).unlink()
                except OSError:
                    pass
        return outcome

    def _apply_retry(request: dict) -> tuple:
        name, dwarf = request['task'], request.get('dwarf')
        if name not in tasks:
            return 'refused', 'this run does not know task ' + name
        if name in external:
            return 'refused', name + ' is an external step: forge never runs it; mark it done with forge control done'
        if name in active:
            return 'refused', 'the task is running'
        if name in pending:
            return 'refused', 'the task is already waiting to run'
        state = status(name)
        if state == 'MERGED':
            return 'refused', 'the task is merged'
        if state == 'INFRA':
            return 'refused', 'an infrastructure stop is resumed by the scheduler itself'
        answer = request.get('answer')
        if answer is not None:
            # A NEEDS_INPUT task's answer (#147), the text `forge-parallel.sh retry --answer` takes.
            if state != 'NEEDS_INPUT':
                return 'refused', (name + ' is ' + state + ', not waiting for an answer; an answer only resumes a '
                                   + 'NEEDS_INPUT task')
            if dwarf or request.get('decide'):
                return 'refused', 'an answer is not combined with --dwarf or --decide'
        elif state == 'NEEDS_INPUT':
            return 'refused', (name + ' is waiting for an answer: forge-parallel.sh retry ' + str(plan)
                               + ' ' + name + ' --answer \u2026 (on a live run: forge control retry ' + str(plan)
                               + ' ' + name + ' --answer \u2026)')
        decide, reason, approved = request.get('decide'), request.get('reason'), request.get('approved') is True
        splitting = decide in SPLIT_DECISIONS
        if decide and state != 'NEEDS_DECISION' and not splitting:
            return 'refused', name + ' is ' + state + ', not waiting for a decision; --decide only decides a NEEDS_DECISION task'
        decision = []
        if splitting:
            # A split (#153): any task that has not passed, with a reason and --approved. Its subtasks were
            # checked and stored by `forge control retry --decide split`.
            if dwarf:
                return 'refused', 'a split does not take --dwarf: the subtasks are routed with the plan\'s pools'
            if not (reason or '').strip() or not approved:
                return 'refused', 'a split needs --reason and --approved'
            stored = request.get('subtasks')
            if not isinstance(stored, str) or not STORED_SUBTASKS.fullmatch(stored):
                return 'refused', 'a split needs its subtasks: forge control retry ' + str(plan) + ' ' + name \
                    + ' --decide split --subtasks FILE'
            try:
                forge_posix.replace(plan / 'tasks' / name / stored, plan / 'tasks' / name / forge_decompose.PROPOSAL)
            except OSError:
                return 'refused', 'the subtasks of this split are no longer stored; ask again'
            decision = ['--decide', decide, '--reason', reason, '--approved']
        elif state == 'NEEDS_DECISION':
            # Only a person's explicit decision resumes it: a choice, a reason, and --approved.
            if not decide and not dwarf:
                return 'refused', (name + ' is waiting for your decision, and only a decision resumes it: '
                                   + decision_head(plan, name) + ' (retry --decide retry=N | threshold=Pn | files+=PATH, or --dwarf SPEC,'
                                   + ' with --reason and --approved)')
            if not (reason or '').strip() or not approved:
                return 'refused', name + ' is waiting for your decision: a decision needs --reason and --approved'
            decision = (['--decide', decide] if decide else []) + ['--reason', reason, '--approved']
        elif state != 'NEEDS_INPUT' and state not in RETRYABLE:
            return 'refused', 'a ' + state + ' task is not retried'
        if state == 'STALE' and dwarf:
            return 'refused', name + ' is STALE: it re-runs with the changed prompt on the same implementer; --dwarf does not apply'
        if answer is not None:
            # Atomic, and before the preparation: it takes the answer only when it is newer than the question,
            # and keeps it when it then refuses, so the same answer can be retried.
            if not _write_atomic(plan, answer + '\n', 'tasks', name, 'answer.md'):
                return 'refused', 'the answer could not be written to tasks/' + name + '/answer.md'
        # A STALE task spent no attempt: it is prepared with the new prompt, not as a failed one (#150).
        command = [forge_proc.bash_executable(), script, '_prepare_retry', str(plan), name] + (
            ['--prompt'] if state == 'STALE' else (['--dwarf', dwarf] if dwarf else []) + decision)
        rc = subprocess.run(command).returncode
        if rc and splitting:
            return 'refused', 'the task was not split (exit ' + str(rc) + '; the run output says why)'
        if rc == 6:
            return 'refused', ('the paths were not added to its files: another task declares one, or it owns them '
                               'already (the run output says which); nothing was written')
        if rc == 3:
            try:
                why = (plan / 'tasks' / name / 'split.suggested').read_text().strip()
            except OSError:
                why = ''
            return 'refused', why or 'the retry policy stopped this task: split it or name a --dwarf'
        if rc and status(name) == 'NEEDS_DECISION':
            # The attempt cap (#69) stopped it for a decision just now: say what it waits for.
            return 'refused', name + ' is waiting for your decision: ' + decision_head(plan, name)
        if rc:
            return 'refused', 'the retry could not be prepared (exit ' + str(rc) + '; see the run output)'
        # A human's retry: no automatic budget is spent, and a stop marker the
        # preparation cleared (an explicit --dwarf) no longer holds the task.
        pairs_cache.pop(name, None)
        refused.pop(name, None)
        # A decision sets how many attempts follow it: retry=N is N in all (this one and N-1
        # automatic ones), any other choice is this one. A plain retry leaves the budget in charge.
        # (retry_decided wrote decided.left for a decision.) A plain retry ends what a decision allowed.
        if state not in ('NEEDS_DECISION', 'STALE'):
            _remove(plan, 'tasks', name, 'decided.left')
        retried.add(name)
        human.add(name)
        pending.insert(0, name)
        return 'applied', None

    def apply_add(request: dict) -> tuple:
        name = request['task']
        if name in tasks:
            return 'refused', 'the task is already in this run'
        try:
            rows = [line.split('\t') for line in (plan / 'tasks.tsv').read_text().splitlines()
                    if line and not line.startswith('#')]
        except OSError as error:
            return 'refused', 'tasks.tsv could not be read: ' + str(error)
        if any(len(row) != 7 for row in rows):
            return 'refused', 'tasks.tsv requires seven columns'
        if len({row[0] for row in rows}) != len(rows):
            return 'refused', 'tasks.tsv has duplicate task IDs'
        found = [row for row in rows if row[0] == name]
        if not found:
            return 'refused', 'the row is not in tasks.tsv'
        deps = [d for d in found[0][1].split(',') if d and d != '-']
        unknown = [d for d in deps if d not in tasks]
        if unknown:
            # Every known task was read at start, so a dep among them cannot close a cycle.
            return 'refused', 'it depends on task(s) this run does not know: ' + ', '.join(unknown)
        root = plan / 'tasks' / name
        try:
            root.mkdir(parents=True, exist_ok=True)
            if not stat.S_ISDIR(os.lstat(root).st_mode):
                return 'refused', 'tasks/' + name + ' is not a real directory'
        except OSError as error:
            return 'refused', 'tasks/' + name + ' could not be created: ' + str(error)
        tasks[name] = found[0]
        pending.append(name)
        try:
            summary_seen[name] = summary_signature(name)   # before it runs: its first change must trigger
        except Exception:
            pass
        if subprocess.run([forge_proc.bash_executable(), script, '_waves', str(plan)]).returncode:
            _warn('waves.tsv was not refreshed for ' + name + '; the task still runs')
        return 'applied', None

    def apply_accept(request: dict) -> tuple:
        """A person's accept of a reviewed task (#138): what `forge-parallel.sh accept` does, run
        here because this scheduler holds the plan lock it needs. Its dependents start once it merges."""
        name, reason = request['task'], (request.get('reason') or '').strip()
        if name not in tasks:
            return 'refused', 'this run does not know task ' + name
        if not reason or request.get('approved') is not True:
            return 'refused', 'an accept needs --reason and --approved'
        if name in active:
            return 'refused', 'the task is running'
        if name in pending:
            return 'refused', 'the task is already waiting to run'
        state = status(name)
        if state not in ('FAIL', 'UNKNOWN', 'NEEDS_INPUT', 'NEEDS_DECISION'):
            return 'refused', ('a ' + state + ' task has no reviewer verdict to override: accept takes a FAIL, '
                               'UNKNOWN, NEEDS_INPUT or NEEDS_DECISION task')
        env = dict(os.environ, FORGE_ACCEPT_ACTOR=request.get('actor') or 'cli')
        result = subprocess.run([forge_proc.bash_executable(), script, '_accept', str(plan), name, '--reason', reason, '--approved'],
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env)
        lines = [line for line in result.stdout.splitlines() if line.strip()]
        if result.returncode:
            said = [line[len('forge: '):] for line in lines if line.startswith('forge: ')]
            return 'refused', (said[-1] if said else 'the accept failed (exit ' + str(result.returncode) + ')')
        for line in lines:
            print('forge: ' + line, file=sys.stderr, flush=True)
        pairs_cache.pop(name, None)
        refused.pop(name, None)
        if brief_mode != 'off' and status(name) == 'MERGED':
            brief_stale(name)
        return 'applied', None

    def is_fix(name: str) -> bool:
        """A finding sweep's fix task."""
        return (plan / 'tasks' / name / 'sweep.json').is_file()

    def sweep_rounds() -> list:
        """The sweep rounds this plan has, oldest first: [(number, plan.json path)]."""
        found = {}
        if (plan / 'sweep' / 'plan.json').exists():
            found[1] = plan / 'sweep' / 'plan.json'
        with contextlib.suppress(OSError):
            for path in (plan / 'sweep' / 'rounds').iterdir():
                if path.name.isdigit() and int(path.name) >= 2 and (path / 'plan.json').exists():
                    found[int(path.name)] = path / 'plan.json'
        return sorted(found.items())

    def sweep_check() -> bool:
        """Whether `forge-sweep.py plan --check` finds a finding no round swept yet; asked once per
        invocation. Nothing new is written down for the run summary (sweep/nothing.json). A check that
        fails (the integration branch cannot be read) is not a reason to plan."""
        if 'answer' not in sweep_checked:
            result = subprocess.run([sys.executable, str(Path(__file__).resolve().with_name('forge-sweep.py')), 'plan',
                                     str(plan), '--severity', sweep, '--max', str(sweep_max), '--check']
                                    + (['--plausible'] if sweep_plausible else []),
                                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
            sweep_checked['code'] = result.returncode
            sweep_checked['answer'] = result.returncode == 0
            if result.returncode == 1:
                try:
                    counts = json.loads(result.stdout)
                    note = {'at': time.time(), 'attempted': int(counts['attempted']), 'left': int(counts['left'])}
                    (plan / 'sweep').mkdir(exist_ok=True)
                    fd, tmp = tempfile.mkstemp(dir=str(plan / 'sweep'), prefix='.nothing.json.')
                    with os.fdopen(fd, 'w') as handle:
                        handle.write(json.dumps(note) + '\n')
                    forge_posix.replace(tmp, plan / 'sweep' / 'nothing.json')
                except (ValueError, KeyError, TypeError, OSError) as error:
                    _warn('could not record that the sweep found nothing new: ' + str(error))
        return sweep_checked['answer']

    def sweep_due() -> bool:
        """--sweep was given and nothing stops or holds the run, every task of the plan merged
        (a fix task of an earlier round may have stopped), the last round's queued fix tasks are
        merged or stopped, and `plan --check` finds a finding no round tried. At most one round
        per invocation."""
        if (not sweep or sweep_asked or interrupted or graceful or paused or drained(plan, above)
                or not all(status(name) == 'MERGED' for name in tasks if not is_fix(name))):
            return False
        rounds = sweep_rounds()
        if rounds:
            try:
                last = json.loads((rounds[-1][1]).read_text()).get('tasks') or []
            except (OSError, ValueError, AttributeError):
                last = []
            # A crash between plan.json and the tasks.tsv append leaves the fix task with no row
            # and no status. status() would say PENDING and hold every later round; that round is lost.
            if any(status(item['id']) not in ('MERGED', 'FAIL', 'NEEDS_DECISION', 'INFRA')
                   for item in last if isinstance(item, dict) and isinstance(item.get('id'), str)
                   and (item['id'] in tasks or (plan / 'tasks' / item['id'] / 'status').exists())):
                return False
            return sweep_check()
        # Round 1 asks too, so nothing eligible is recorded and not planned. A check that cannot
        # be answered (the integration branch cannot be read) still starts the round.
        sweep_check()
        return sweep_checked.get('code') != 1

    def start_sweep() -> int:
        """Plan the finding sweep and queue its fix tasks; how many were queued. Whatever goes
        wrong here ends the run without a sweep, never with a failure."""
        nonlocal sweep_asked
        sweep_asked = True
        command = [forge_proc.bash_executable(), script, '_sweep', str(plan), '--severity', sweep, '--max', str(sweep_max)]
        result = subprocess.run(command + (['--plausible'] if sweep_plausible else []),
                                stdout=subprocess.PIPE, text=True)
        if result.returncode:
            _warn('the finding sweep could not be planned (exit ' + str(result.returncode)
                  + '); its findings stay for forge issues')
            return 0
        queued = 0
        for name in result.stdout.split():
            outcome, reason = apply_add({'task': name})
            if outcome == 'applied':
                queued += 1
            else:
                _warn('sweep task ' + name + ' was not queued: ' + str(reason))
        return queued

    def ending(name: str) -> bool:
        """It has written how it ended, and its process is not gone yet: who reads the status can be that quick."""
        return name in active and status(name) not in ('RUNNING', 'PENDING')

    def handle_requests() -> None:
        """Apply or refuse each queued request; the outcome is logged under the control lock. One about a task that is
        ending waits for the next pass."""
        for name in list_requests(plan):
            request = read_request(plan, name)
            if request is None:
                outcome, reason = 'refused', 'not a valid request'
            elif interrupted or graceful:
                outcome, reason = 'refused', 'run is stopping'
            elif ending(request['task']):
                continue
            elif request['verb'] == 'retry':
                outcome, reason = apply_retry(request)
            elif request['verb'] == 'accept':
                outcome, reason = apply_accept(request)
            else:
                outcome, reason = apply_add(request)
            with _control_lock(plan):
                settle_request(plan, name, request, outcome, reason)

    # --- group review (#140) ---------------------------------------------------------------
    # A member of a review=group group ends its attempt IMPLEMENTED. Once every member is, the group is one unit
    # of work: `_group` reviews it, then (by its status) `_merge_group` merges it or `_group_settle` sends the
    # implicated members back through the ordinary retry. Nothing here runs for a plan without such a group.

    def gread(gid: str, name: str) -> str:
        """A short file of the group's dir, stripped; empty when missing or unsafe."""
        try:
            fd = forge_posix.open_nofollow(
                _resolve(plan, 'groups', gid, name),
                os.O_RDONLY | forge_posix.O_NOFOLLOW | forge_posix.O_NONBLOCK,
            )
            try:
                return os.read(fd, 4097).decode('utf-8', 'replace').strip()
            finally:
                os.close(fd)
        except OSError:
            return ''

    def gstate(gid: str) -> str:
        return gread(gid, 'status').split('\n')[0].strip()

    def gmerged(gid: str) -> bool:
        return (plan / 'groups' / gid / 'merged').exists()

    def gsettled(gid: str) -> bool:
        """The group's FAIL of its current round was settled (`_group_settle` wrote settled.round)."""
        rnd = gread(gid, 'round')
        return bool(rnd) and gread(gid, 'settled.round') == rnd

    def gbudget() -> int:
        """Re-reviews of an UNKNOWN verdict a group may use: the run's --retry-failed, as `forge control` has it."""
        value = _read_budget(plan, 'retry_budget')
        return retry_failed if value is None else value

    def group_set(gid: str, state: str) -> None:
        _write_atomic(plan, state + '\n', 'groups', gid, 'status')

    def unread(gid: str) -> bool:
        """The group stopped before a reviewer was asked: its members conflict, or their diff is over the limit. A new
        run looks again, since its members, the limit or the integration branch may have changed. That takes git
        alone: a group that is still stuck ends the same way, with nothing dispatched."""
        state = gstate(gid)
        return state == 'CONFLICT' or (state == 'NEEDS_DECISION' and gread(gid, 'decision.md').startswith('reasons: oversized'))

    def gmembers(gid: str) -> list:
        """The members the group's review is about. A group merges whole: only one that was accepted is merged by itself
        before that, and the review goes on with the others."""
        return [name for name in rgroups[gid].members
                if status(name) != 'MERGED' or not (plan / 'tasks' / name / 'accepted.by').exists()]

    def group_ready(gid: str) -> bool:
        """Every member left is IMPLEMENTED, nothing runs or merged it, and its status does not stop it: a group
        waiting for a person (NEEDS_DECISION, CONFLICT, ERROR) is left, an INFRA or TIMEOUT one is reviewed by the
        next run, a PASS one is merged. A FAIL whose members came back is the next round; one not yet settled
        waits for its settle."""
        if GROUP_KEY + gid in active or gmerged(gid):
            return False
        members = gmembers(gid)
        if not members or any(status(m) != 'IMPLEMENTED' for m in members):
            return False
        if gid in group_again:
            return True
        state = gstate(gid)
        return state in ('', 'WAITING') or (state == 'FAIL' and gsettled(gid))

    def ready_groups() -> list:
        return [gid for gid in rgroups if group_ready(gid)]

    def start_group(gid: str) -> None:
        root = plan / 'groups' / gid
        root.mkdir(parents=True, exist_ok=True)
        log = open(root / 'group.out', 'ab')
        process = subprocess.Popen(
            forge_proc.held(forge_proc.bash_cmd(script, '_group', str(plan), gid)),
            stdout=log, stderr=subprocess.STDOUT, **forge_proc.popen_group_kwargs(env=forge_proc.ending_with_this()),
        )
        active[GROUP_KEY + gid] = process, log
        _track_job(GROUP_KEY + gid, process.pid)
        group_again.discard(gid)
        print('forge: reviewing group ' + gid + ' (' + ', '.join(gmembers(gid)) + ')',
              file=sys.stderr, flush=True)

    def start_ready_groups() -> None:
        """Start the review of every ready group a free slot allows, on the same terms as a task: nothing
        new while stopping, draining or paused for infrastructure. A group takes one slot, and has no file
        overlap with a task: it touches only its own candidate worktree."""
        if not rgroups or interrupted or graceful or paused or drained(plan, above):
            return
        cap = live_capacity(plan, capacity)
        for gid in rgroups:
            if len(active) >= cap:
                return
            if group_ready(gid):
                start_group(gid)

    def group_line(gid: str) -> None:
        """Say what a group that waits for a person (or the next run) waits for: _group_settle's own line."""
        subprocess.run([forge_proc.bash_executable(), script, '_group_settle', str(plan), gid])

    def requeue_members(gid: str) -> None:
        """Every member now in AUTO_RETRY and retryable goes back through the ordinary requeue: its budget,
        escalation, decision and pin apply to it alone, as for a task reviewed by itself."""
        for member in rgroups[gid].members:
            if member not in pending and member not in active and status(member) in AUTO_RETRY and retryable(member):
                requeue(member)

    def merge_group(gid: str, requeue_ok: bool = True) -> None:
        # _merge_group flags each merged member's dependents itself (forge_brief_stale), so a direct call
        # behaves the same; the scheduler does not do it a second time.
        result = subprocess.run([forge_proc.bash_executable(), script, '_merge_group', str(plan), gid])
        if result.returncode != 0 and requeue_ok and not interrupted and not graceful:
            requeue_members(gid)   # a member the merge invalidated, when its review is what was voided
        elif result.returncode == 0:
            overtaken()

    def rereview(gid: str) -> bool:
        """An UNKNOWN verdict is reviewed again once per unit of the group's own budget (--retry-failed N),
        counted in groups/<gid>/retries.used; no member attempt is spent. False when the budget is spent."""
        used = group_used.get(gid, 0)
        if used >= gbudget():
            return False
        group_used[gid] = used + 1
        _write_atomic(plan, str(used + 1), 'groups', gid, 'retries.used')
        group_again.add(gid)
        print('forge: group ' + gid + ' got no verdict; reviewing it again (re-review ' + str(used + 1) + '/'
              + str(gbudget()) + ', no attempt spent)', file=sys.stderr, flush=True)
        return True

    def reap_group(gid: str, allow_requeue: bool) -> None:
        """What a finished group review does, by its status. Like a task, a PASS is merged however the run ends;
        every other outcome is kept once the run is interrupted, and nothing is requeued while it stops."""
        state = gstate(gid)
        going = allow_requeue and not interrupted and not graceful
        if state == 'REVIEWING':
            group_set(gid, 'ERROR')
            print('forge: group ' + gid + ' ended without a result; marked ERROR (see ' + str(plan / 'groups' / gid
                  / 'group.out') + ')', file=sys.stderr, flush=True)
        elif state == 'PASS':
            merge_group(gid, going)
        elif state == 'FAIL':
            if not interrupted:
                result = subprocess.run([forge_proc.bash_executable(), script, '_group_settle', str(plan), gid])
                if result.returncode:
                    _warn('group ' + gid + ' could not be settled (exit ' + str(result.returncode)
                          + '); its members stay IMPLEMENTED')
                elif going:
                    requeue_members(gid)
        elif state in ('NEEDS_DECISION', 'CONFLICT', 'ERROR'):
            group_line(gid)
        elif state == 'UNKNOWN':
            if not (going and rereview(gid)):
                group_line(gid)
        elif state in ('INVALIDATED', 'WAITING') and going:
            requeue_members(gid)

    def report_waiting_groups() -> None:
        """Members left IMPLEMENTED are not failures, and no dependent of theirs ran: say which group each waits for."""
        for gid, group in rgroups.items():
            if gmerged(gid):
                continue
            for member in group.members:
                if status(member) == 'IMPLEMENTED':
                    print('forge: ' + member + ' is implemented, waiting for group ' + gid + ' (' + (gstate(gid) or 'not reviewed')
                          + ')', file=sys.stderr, flush=True)

    def reap_exited(into: set[str] | None = None, *, allow_requeue: bool = True) -> None:
        """Reap every active task whose process has already exited.

        Merging is serial and can take long enough for another task to finish, so
        repeat until a pass finds nothing. PASS is merged and a process that died
        still RUNNING becomes ERROR, or INTERRUPTED when the stop that ends the run had
        ended it too. Once `interrupted` is set, every other status
        is kept and nothing is requeued: the next `run --retry-failed` decides.
        `finally` passes allow_requeue=False for the same reason. It also runs when
        the loop raises, and a retry prepared on the way out would clear a recorded
        failure that nothing is left to dispatch.
        """
        while True:
            reaped = False
            for name, (process, log) in list(active.items()):
                if process.poll() is None:
                    continue
                reaped = True
                if into is not None:
                    into.add(name)
                log.close()
                del active[name]
                give_slot(name)
                job = task_jobs.pop(name, None)
                if job is not None:
                    job.disarm()
                    job.close()
                if name.startswith(GROUP_KEY) and name not in tasks:
                    gid = name[len(GROUP_KEY):]
                    if os.environ.get('FORGE_OUTPUT') == 'full':
                        echo_output(name, plan / 'groups' / gid / 'group.out')
                    reap_group(gid, allow_requeue)
                    continue
                if os.environ.get('FORGE_OUTPUT') == 'full':
                    echo_output(name)
                state = status(name)
                if state == 'PASS':
                    merge(name)
                elif state == 'RUNNING':
                    mark(name, 'INTERRUPTED' if interrupted and process.returncode < 0 else 'ERROR')
                elif state == 'INFRA':
                    infra_stopped(name)
                elif allow_requeue and not interrupted and not graceful \
                        and state in AUTO_RETRY and retryable(name):
                    # A retry the attempt cap refused stopped the task for a decision instead (#69).
                    if not requeue(name) and policy_accept(name):
                        merge(name)
                elif allow_requeue and not interrupted and not graceful and state == 'FAIL' and policy_accept(name):
                    merge(name)
                elif state == 'STALE' and allow_requeue and not interrupted and not graceful:
                    prompt_requeue(name)
                elif state == 'IMPLEMENTED' and allow_requeue and name in group_of:
                    start_ready_groups()   # the last member in: its group is reviewed now, with no wave barrier
                announce_wait(name)
            if not reaped:
                return

    def split_asked() -> bool:
        """Whether `forge run split` is at work on a task of this plan or of one below it: the run goes on with the
        subtasks, so it does not end before they are there."""
        try:
            asked = forge_split.read(tree_root)
            if not asked or asked['state'] != 'working':
                return False
            link = forge_decompose.parent_link(plan)
            return link is None or asked['task'].startswith(forge_decompose.node_path(*link) + '/')
        except Exception:
            return False

    def splits_went_on() -> bool:
        """Put back each task that waits for its subtasks once one of them moved in the sub-plan: a person answered it,
        tried it again or accepted it there (#153), and the run need not end and start again for it. True as well while
        a command is at work in such a sub-plan, or a planner is asked to split a task: the run does not end on what is
        about to go on."""
        if interrupted or graceful:
            return False
        if time.monotonic() < split_held[0]:
            return True
        found = False
        if split_asked():
            split_held[0] = time.monotonic() + SWEEP_EVERY
            found = True
        for name in tasks:
            if name in pending or name in active or status(name) != 'BLOCKED':
                continue
            try:
                moved = forge_decompose.went_on(plan, name)
            except Exception:
                continue
            if moved is None:
                # Looked at again only at the next sweep: telling a live process from a dead one is dear on some systems.
                split_held[0] = time.monotonic() + SWEEP_EVERY
                found = True
            elif moved and moved != split_seen.get(name):
                split_seen[name] = moved
                pending.insert(0, name)
                found = True
                print('forge: ' + name + ' goes on: ' + ', '.join(name + '/' + part for part, _ in moved)
                      + ' went on in its sub-plan', file=sys.stderr, flush=True)
        return found

    def waits_on_person() -> set:
        """The pending tasks that wait, through their deps, on an external step that is EXTERNAL now (#227)."""
        held_by = {name for name in external if status(name) == forge_external.STATUS}
        found = set()
        changed = True
        while changed:
            changed = False
            for name in pending:
                if name in found:
                    continue
                deps = [d for d in tasks[name][1].split(',') if d and d != '-']
                if any(dep in held_by or dep in found for dep in deps):
                    found.add(name)
                    changed = True
        return found

    def announce_wait(name: str) -> None:
        """#193: say at once that a task stopped for the user, so the agent driving the run can put it to them while
        the other tasks go on. An INFRA stop dispatched again at once, or a task already queued again, says nothing."""
        state = status(name)
        if state == 'INFRA' and name in pending:
            return
        line = waiting_line(plan, name, state)
        if line:
            print(line, file=sys.stderr, flush=True)
        if state == 'BLOCKED':
            for line in subtask_lines(plan, name):
                print(line, file=sys.stderr, flush=True)

    summary_seen = {}      # task -> what the scheduler last saw of it (status, attempt trail, verdict, retries)
    summary_due = set()    # tasks that changed and wait for a summarize
    summary_procs = {}     # task -> its detached forge-summarize.py, polled only to reap it
    summary_starters = {}  # task -> the thread that is checking admission and starting one
    summary_checks = {}    # task -> (that thread's abandon flag, the pid it waits for)
    summary_warned = []    # a failure to start one is reported once

    def summary_signature(name: str) -> tuple:
        root = plan / 'tasks' / name
        parts = [status(name)]
        for file in SUMMARY_FILES:
            try:
                found = os.stat(root / file)
                parts.append((found.st_size, found.st_mtime_ns))
            except OSError:
                parts.append(None)
        return tuple(parts)

    def summary_spawn(name: str, after: int | None) -> None:
        """Start the detached summarize of one task, in its own session. With after (a pid), it begins once
        that process is gone: the run is ending and the earlier summarize of this task still holds its lock."""
        command = [sys.executable, os.environ.get('FORGE_SUMMARIZE') or SUMMARIZE, str(plan), '--task', name]
        if after is not None:
            # Not a shell with `kill -0`: that waits for ever where nobody collects what has ended (forge_proc.pid_alive).
            goes_on = ('sys.exit(subprocess.run(sys.argv[3:]).returncode)' if forge_proc.IS_WINDOWS
                       else 'os.execv(sys.argv[3], sys.argv[3:])')
            waiter = ('import os, subprocess, sys, time; sys.path.insert(0, sys.argv[1]); import forge_proc\n'
                      'while forge_proc.pid_alive(int(sys.argv[2])): time.sleep(1)\n' + goes_on)
            command = [sys.executable, '-c', waiter, str(Path(__file__).resolve().parent), str(after), *command]
        out = open(plan / 'summaries.out', 'ab')
        try:
            process = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=out, stderr=out,
                                       **forge_proc.popen_group_kwargs(detached=True))
        finally:
            out.close()
        summary_procs[name] = process

    def summary_run(name: str, after: int | None, abandoned: threading.Event) -> None:
        """Thread body: forge_side.allowed() takes a blocking lock, so it never runs on the scheduler's
        loop. An abandoned check (the scheduler is ending and handed the task on) starts nothing."""
        try:
            import forge_side
            if not forge_side.allowed('summary', plan, name)[0] or abandoned.is_set():
                return
            summary_spawn(name, after)
        except Exception as error:   # a summary is never worth the run
            if not summary_warned:
                summary_warned.append(error)
                _warn('summaries not started: ' + str(error))

    def summaries_on_change(final: bool = False) -> None:
        """Start a detached `forge-summarize.py <plan> --task <id>` for every task whose status, dwarf reply,
        attempt trail, verdict or retry count changed since the last look: once per change, never on a timer,
        one at a time per task, and only where forge_side.allowed() says summaries are on. The first look at a
        task only remembers it. Nothing here can change a task or the run, or wait for one."""
        try:
            for name in list(summary_procs):
                if summary_procs[name].poll() is not None:
                    del summary_procs[name]
            for name in list(summary_starters):
                if not summary_starters[name].is_alive():
                    del summary_starters[name]
            for name in tasks:
                signature = summary_signature(name)
                if name in summary_seen and summary_seen[name] != signature:
                    summary_due.add(name)
                summary_seen[name] = signature
            deadline = time.monotonic() + SUMMARY_JOIN
            if final:   # let the admission checks that are under way finish, for a bounded time
                for starter in list(summary_starters.values()):
                    starter.join(max(0.0, deadline - time.monotonic()))
            for name in sorted(summary_due):
                starter = summary_starters.get(name)
                running = summary_procs.get(name)
                running = running if running is not None and running.poll() is None else None
                if (starter is not None and starter.is_alive()) or (running is not None and not final):
                    continue   # still summarising: the change waits for it to end
                summary_due.discard(name)
                after = running.pid if running else None
                abandoned = threading.Event()
                thread = threading.Thread(target=summary_run, args=(name, after, abandoned), daemon=True)
                summary_starters[name] = thread
                summary_checks[name] = (abandoned, after)
                thread.start()
            if final:
                for starter in list(summary_starters.values()):
                    starter.join(max(0.0, deadline - time.monotonic()))
                # A check still blocked at the deadline (the side lock is held) was past the switch tests,
                # which never block: summaries are on. The thread dies with the scheduler, so the detached
                # summarize takes it over and makes the whole admission check itself.
                for name, starter in list(summary_starters.items()):
                    if starter.is_alive():
                        abandoned, after = summary_checks[name]
                        abandoned.set()
                        summary_spawn(name, after)
        except Exception as error:   # a summary is never worth the run
            if not summary_warned:
                summary_warned.append(error)
                _warn('summaries not started: ' + str(error))

    def stop(signum: int, frame: object) -> None:
        nonlocal interrupted
        interrupted = True

    forge_proc.on_stop(stop)
    runners = forge_proc.owners()       # the command that runs this plan, and what that one is a part of

    def told_to_stop() -> str | None:
        """`now` or `graceful`, from `forge control stop`. A command that was killed could tell nobody, and nobody would take in
        what comes of its run: that is a `now` too."""
        if not all(map(forge_proc.pid_alive, runners)):
            runners.clear()
            print('forge: the command that runs this plan was killed; the run stops here', file=sys.stderr, flush=True)
            return 'now'
        return stop_mode(plan, above)

    try:
        live_start(plan, tasks, retry_failed, infra_retries, rgroups)
        summaries_on_change()
        # Failures require an explicit retry unless this run asked for automatic ones.
        # Saved PASS results use the same fingerprint checks without paying for
        # implementation or QA again; an INFRA stop is not a failure of the work, so it
        # is simply dispatched again.
        # RUNNING at start means a scheduler was killed without its cleanup: its tasks'
        # harnesses may still be running and editing their worktrees.
        stop_harnesses(plan, [name for name in pending if status(name) == 'RUNNING'],
                       [gid for gid in rgroups if gstate(gid) == 'REVIEWING'])
        for name in pending[:]:
            state = status(name)
            if state == 'PASS':
                merge(name)
            if state == 'RUNNING':
                mark(name, 'INTERRUPTED')
            if state in AUTO_RETRY and not interrupted and retryable(name):
                requeue(name)
            elif state in AUTO_RETRY and not interrupted and budget(name) > 0:
                # A run asked for retries does not re-queue this one: say which task and why (#265),
                # rather than end with the same summary and no word.
                why = held_reason(plan, name)
                if why is None and per_model_limit() is not None and per_model_seen.get(name) is not None:
                    why = 'the retry policy allows no further attempt'
                if why is not None:
                    print('forge: ' + name + ' stays ' + state + ', not re-queued by --retry-failed: ' + why
                          + '; resume it with: forge-parallel.sh retry ' + str(plan) + ' ' + name,
                          file=sys.stderr, flush=True)
            if state == 'STALE' and not interrupted:
                prompt_requeue(name)   # left by an interrupted run; the task is PENDING again, so it stays in pending
            if state == 'INFRA' and not interrupted and not resume(name):
                pending.remove(name)
                continue
            if state == 'IMPLEMENTED' and name not in group_of and not interrupted:
                review_alone(name)
            if status(name) not in ('PENDING', 'BLOCKED', 'INFRA'):
                pending.remove(name)   # an IMPLEMENTED member is not implemented again: its group is reviewed
            if name in external and status(name) == forge_external.STATUS:
                print(waiting_line(plan, name, forge_external.STATUS), file=sys.stderr, flush=True)
        for gid in rgroups:
            if gmerged(gid):
                continue
            state = gstate(gid)
            if state == 'REVIEWING':   # a scheduler died mid-review; its harness was stopped above
                group_set(gid, 'INTERRUPTED')
                state = 'INTERRUPTED'
            if state == 'PASS':
                merge_group(gid)
            elif state == 'FAIL' and not gsettled(gid) and not interrupted:
                subprocess.run([forge_proc.bash_executable(), script, '_group_settle', str(plan), gid])
                requeue_members(gid)
            elif state in ('INTERRUPTED', 'INFRA', 'TIMEOUT') or unread(gid):
                group_again.add(gid)
            elif state == 'INVALIDATED' and gread(gid, 'invalidated.reason') not in ('integration-moved', 'integration-dirty'):
                group_again.add(gid)
            elif state == 'UNKNOWN':
                if not rereview(gid):
                    group_line(gid)
        overtaken()     # what a task waits for may have merged with no scheduler there: a `retry` or an `accept` of its owner
        swept = time.monotonic()
        while pending or active or waiting_scopes() or sweep_due() or ready_groups() or splits_went_on():
            # Reap before honouring the stop. A signal during the sleep, and a task
            # that exits while another merge is still running, have already written
            # a result; breaking first used to skip them and mark them INTERRUPTED.
            ended = set()
            # `stop --now` is SIGTERM by another route; a graceful stop lets the running finish.
            mode = told_to_stop()
            if mode == 'now':
                interrupted = True
            graceful = graceful or mode == 'graceful'
            reap_exited(ended)
            summaries_on_change()
            if interrupted:
                break
            draining = drained(plan, above)
            drain_told = drain_told and bool(draining)
            if time.monotonic() - swept >= SWEEP_EVERY:
                # A human can raise a budget after a task already ended FAIL while others
                # still run. The initial pass's predicate, for tasks nothing else will look
                # at again; one whose retry could not be prepared waits for a new budget.
                swept = time.monotonic()
                for name in tasks:
                    if name in pending or name in active or name in ended:
                        continue
                    if not interrupted and not graceful and status(name) in AUTO_RETRY \
                            and retryable(name) and refused.get(name) != budget(name):
                        requeue(name)
                splits_went_on()
            if paused and not active and infra_seen and not graceful and infra_cycles < infra_budget():
                # Everything running has drained. Wait out the outage once for all the
                # tasks it stopped, then dispatch them again.
                shape = backoff()
                wait, source = max(infra_wait(infra_info(plan / 'tasks' / n), infra_cycles, shape) for n in infra_seen)
                infra_cycles += 1
                print('forge: infrastructure failure on ' + ', '.join(infra_seen)
                      + '; waiting ' + ('%g' % wait) + 's before resuming (' + source + ', wait '
                      + str(infra_cycles) + ' of ' + str(infra_budget()) + ') (no attempt spent)',
                      file=sys.stderr, flush=True)
                resume_at = time.time() + wait
                write_paused(resume_at)
                while time.time() < resume_at and not interrupted:
                    # A stop of either kind ends the wait: nothing is active, so it ends the run.
                    mode = told_to_stop()
                    if mode:
                        interrupted = interrupted or mode == 'now'
                        graceful = graceful or mode == 'graceful'
                        break
                    time.sleep(min(0.05, max(resume_at - time.time(), 0)))
                if interrupted or graceful:
                    if graceful:
                        print('forge: stopped by forge control stop; ' + str(len(pending) + len(infra_seen))
                              + ' task(s) not started', file=sys.stderr, flush=True)
                    break
                # A pin set before or during the wait applies to the entries that run the
                # implementer again; a QA-stage stop keeps it for the next full retry.
                for name in reversed(infra_seen):
                    if interrupted:
                        break
                    if name not in pending and resume(name):
                        pending.insert(0, name)
                infra_seen.clear()
                paused = False
                all_class, all_reset = '', None
                write_paused()
            end_scoped_waits()
            handle_requests()
            # A running task that has become a split task (run --auto-split) waits for its subtasks
            # now: they need its slot.
            for name in list(slot_of):
                if name in active and split_open(name):
                    give_slot(name)
            cap = live_capacity(plan, capacity)
            draining = drained(plan, above)   # again: the infrastructure wait above can last minutes
            brief_waiting.clear()
            start_ready_groups()
            crowded = False    # every slot of the tree is taken, and one comes free: whoever has it is at work
            for name in pending[:]:
                if paused or len(active) >= cap or interrupted or graceful or draining:
                    break
                if rgroups and status(name) == 'IMPLEMENTED':
                    pending.remove(name)   # a member waiting for its group is never dispatched again
                    continue
                deps = [d for d in tasks[name][1].split(',') if d and d != '-']
                if any(status(dep) != 'MERGED' for dep in deps):
                    continue
                if name in external:
                    # Done outside forge (#227): no dispatch, no slot. It waits on its owner from now on.
                    pending.remove(name)
                    if status(name) != 'MERGED':
                        forge_external.mark_waiting(plan, name)
                        print(waiting_line(plan, name, forge_external.STATUS), file=sys.stderr, flush=True)
                    continue
                if brief_held(name):
                    # A wait, not a stop: the rest of the plan runs, and the run does not end while it lasts.
                    brief_waiting.add(name)
                    continue
                if any(overlap(tasks[name][3], tasks[other][3]) and same_repo(name, other)
                       for other in active if other in tasks):
                    continue
                if remerge_waits(name):
                    continue
                if pauses and scope_held(name):
                    # Each move changes the models it is held on: the implementer, then the reviewer, in one pass,
                    # before the loop below can end the run on a task only half moved.
                    while move_held(name) and scope_held(name):
                        pass
                    if scope_held(name):
                        continue
                # The tree's bound, last of the checks: a task that will only run its subtasks takes no
                # slot, they do. None means every slot of the tree is taken, here or in another plan of it.
                slot = False if split_open(name) else tree_slots.take(live_capacity(tree_root, capacity))
                if slot is None:
                    crowded = True
                    break
                root = plan / 'tasks' / name
                try:
                    if not (root / 'base_ref').exists():
                        home = forge_repos.of_task(plan, name).home
                        worktree = Path(forge_posix.host_path((home / 'wt_root').read_text().strip())) / '_integration'
                        base = subprocess.check_output(['git', '-C', str(worktree), 'rev-parse', 'HEAD'])
                        (root / 'base_ref').write_bytes(base)
                    log = open(root / 'task.out', 'ab')
                except BaseException:
                    forge_decompose.Slots.give(slot)
                    raise
                if slot:
                    slot_of[name] = slot
                # A retried task runs with the dataset trigger `retry` gives it.
                env = forge_proc.ending_with_this()
                if name in retried:
                    env['FORGE_DATASET_TRIGGER'] = 'human' if name in human else 'auto'
                human.discard(name)
                _remove(plan, 'tasks', name, 'retry.prepared')
                process = subprocess.Popen(
                    forge_proc.held(forge_proc.bash_cmd(script, '_task', str(plan), name)),
                    stdout=log, stderr=subprocess.STDOUT, **forge_proc.popen_group_kwargs(env=env),
                )
                active[name] = process, log
                _track_job(name, process.pid)
                pending.remove(name)
                print('forge: dispatched ' + name + ' -> ' + str(root), file=sys.stderr, flush=True)
            if not active and graceful:
                # Not BLOCKED: a stop is not a dependency failure, so the next run starts them.
                print('forge: stopped by forge control stop; ' + str(len(pending)) + ' task(s) not started',
                      file=sys.stderr, flush=True)
                break
            if not active and draining and (pending or waiting_scopes() or ready_groups()):
                if not drain_told:
                    drain_told = True
                    print('forge: drained — ' + str(len(pending)) + ' task(s) waiting; forge control resume '
                          + str(draining) + ' continues', file=sys.stderr, flush=True)
            elif not active and not crowded and not waiting_scopes() and not brief_waiting and not splits_went_on():
                if paused or held or any(live_pause(pause) for pause in pauses.values()):
                    # Infrastructure stop: leave everything not yet run PENDING. Marking it
                    # BLOCKED would turn "the provider was down" into a recorded failure.
                    # A task held back by its pin is still an infrastructure stop.
                    break
                if not pending and sweep_due() and start_sweep():
                    continue
                person = waits_on_person()
                for name in pending:
                    # Waiting for its group, or for an external step's owner (#227): not blocked.
                    if status(name) != 'IMPLEMENTED' and name not in person:
                        mark(name, 'BLOCKED')
                if person:
                    print('forge: ' + str(len(person)) + ' task(s) wait for an external step: '
                          + ', '.join(sorted(person)) + '; mark it done with forge control done, then run again',
                          file=sys.stderr, flush=True)
                break
            time.sleep(0.05)
        report_waiting_groups()
    finally:
        try:
            held_record()
        except Exception as error:
            _warn('could not record the pauses left: ' + str(error))
        # Not live from here on: a late `forge control` must not edit budgets nobody reads.
        live_stop(plan, tasks)
        # Poll before any signal. A process that has already exited keeps the result
        # it wrote (PASS is merged); only a process that is still alive is stopped.
        # Never requeue here: this block also runs when the loop raises, and a retry
        # prepared then would erase the recorded failure and spend its budget.
        reap_exited(allow_requeue=False)
        stopping = list(active.items())
        for name, (process, log) in stopping:
            forge_proc.kill_tree(process.pid, force=False)
        # The group outlives its leader while dispatch's EXIT trap stops the harness, so wait
        # for the group to empty, not for the leader. Reaping the leader matters too: its
        # zombie would keep the group alive.
        deadline = time.monotonic() + interrupt_grace()
        waiting = {name for name, _ in stopping}
        while waiting:
            for name, (process, log) in stopping:
                if name in waiting:
                    process.poll()
                    if not _group_alive(process.pid):
                        waiting.discard(name)
            if not waiting or time.monotonic() >= deadline:
                break
            time.sleep(0.05)
        for name, (process, log) in stopping:
            if name in waiting:
                forge_proc.kill_tree(process.pid, force=True)
            job = task_jobs.pop(name, None)
            if job is not None:
                job.terminate()
                job.close()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
            log.close()
            give_slot(name)
        stopped_groups = [name[len(GROUP_KEY):] for name, _ in stopping if name.startswith(GROUP_KEY) and name not in tasks]
        stop_harnesses(plan, [name for name, _ in stopping if name in tasks], stopped_groups)
        for name, _ in stopping:
            if name.startswith(GROUP_KEY) and name not in tasks:
                # A group left REVIEWING is INTERRUPTED; one that wrote its outcome before the stop keeps it.
                if gstate(name[len(GROUP_KEY):]) == 'REVIEWING':
                    group_set(name[len(GROUP_KEY):], 'INTERRUPTED')
                continue
            try:
                mark(name, 'INTERRUPTED')
            except OSError as error:
                _warn('could not mark ' + name + ' INTERRUPTED: ' + str(error))
        summaries_on_change(final=True)   # the last merges and stops; the children outlive the scheduler
    if interrupted or (graceful and not all(status(name) == 'MERGED' for name in tasks)):
        return 130
    if paused or any(live_pause(pause) for pause in pauses.values()) \
            or any(status(name) == 'INFRA' for name in tasks):
        return INFRA_EXIT
    # A split task whose subtasks paused on an infrastructure failure (#153): the same pause, one level down.
    if any(status(name) == 'BLOCKED' and (plan / 'tasks' / name / 'sub.infra').exists() for name in tasks):
        return INFRA_EXIT
    # A fix task that did not merge leaves its findings for `forge issues`; the run's own work is done.
    return 0 if all(status(name) == 'MERGED' for name in tasks if not is_fix(name)) else 5


HOLDER = 'schedule.holder'   # the forge command holding schedule.lock: written by each one that takes it


def lock_refusal(plan: Path, command: str) -> str:
    """What a command the plan lock refuses says (#138): who holds the lock, and what to do instead."""
    holder = _json_object(plan / HOLDER) or {}
    pid, held_by, since = holder.get('pid'), holder.get('command'), holder.get('at')
    who = 'another forge command'
    if isinstance(held_by, str) and held_by.isidentifier() and type(pid) is int:
        who = 'forge-parallel.sh ' + held_by + ' (pid ' + str(pid) + ')'
        if isinstance(since, (int, float)):
            try:
                who += ', since ' + time.strftime('%H:%M', time.localtime(since))
            except (ValueError, OverflowError, OSError):
                pass
    text = 'forge: ' + command + ': the plan ' + str(plan) + ' is locked by ' + who + '.'
    if held_by == 'run' or (plan / 'scheduler.live').exists():
        live = ('forge control accept ' + str(plan) + ' <task> --reason TEXT --approved'
                if command == 'accept' else 'forge control (retry, accept, add, set, drain, stop)')
        text += ' A run is live: change it with ' + live + ', or follow it with `forge watch ' + str(plan) + '`, which ends when it does.'
    else:
        text += ' Wait for it to finish, then run forge-parallel.sh ' + command + ' again.'
    return text


def main() -> None:
    try:
        if sys.argv[1] == 'backoff-check':
            # The --infra-backoff flag's validation: one parser for every reader of the shape.
            try:
                parse_backoff(sys.argv[2] if len(sys.argv) > 2 else '')
            except ValueError as error:
                print('forge: --infra-backoff: ' + str(error), file=sys.stderr)
                sys.exit(2)
            sys.exit(0)
        if sys.argv[1] == 'held':
            held_report(sys.argv[2], sys.argv[3:])
            sys.exit(0)
        if sys.argv[1] == 'lock':
            _, script, command, plan, *args = sys.argv[1:]
            # The shell inherits the lock for its entire operation, including
            # preflight, setup, scheduling, verification and cleanup.
            try:
                lock = open(Path(plan) / 'schedule.lock', 'a')
            except OSError as error:
                print(f'forge: {command}: cannot write to {forge_sandbox.words(error)}', file=sys.stderr)
                sys.exit(3)
            try:
                fcntl.take(lock)
            except BlockingIOError:
                print(lock_refusal(Path(plan), command), file=sys.stderr)
                sys.exit(3)
            os.set_inheritable(lock.fileno(), True)
            # Who holds it, for the next command the lock refuses. exec keeps this pid.
            _write_atomic(plan, json.dumps(dict(forge_proc.named(os.getpid()), command=command, at=time.time())) + '\n', HOLDER)
            env = dict(os.environ, FORGE_PLAN_LOCK=plan, FORGE_LOCK_FD=str(lock.fileno()))
            forge_proc.exec_or_exit(forge_proc.bash_cmd(script, command, plan, *args), env=env, inherit_fds=True)
        parser = argparse.ArgumentParser(prog='forge-schedule.py')
        parser.add_argument('script')
        parser.add_argument('plan')
        parser.add_argument('capacity', type=int)
        parser.add_argument('--retry-failed', type=int, default=0, metavar='N')
        parser.add_argument('--infra-retries', type=int, default=0, metavar='M')
        parser.add_argument('--sweep', choices=('P0', 'P1', 'P2', 'P3'))
        parser.add_argument('--sweep-max', type=int, default=5, metavar='N')
        parser.add_argument('--sweep-plausible', action='store_true')
        args = parser.parse_args(sys.argv[1:])
        forge_posix.let_words_go(whatever=True)
        sys.exit(schedule(args.script, args.plan, args.capacity, args.retry_failed,
                          args.infra_retries, args.sweep, args.sweep_max, args.sweep_plausible))
    except (OSError, ValueError, KeyError) as error:
        print('forge scheduler: ' + str(error), file=sys.stderr)
        sys.exit(3)


if __name__ == '__main__':
    main()
