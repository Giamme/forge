#!/usr/bin/env python3
"""forge control <command> <plan-dir> ...: show and change a plan's live controls.

  show  <plan> [--json]                          every control, per-task overrides, pins and the change log
  set   <plan> <key> <value> [--task ID]         qa-threshold, timeout, escalate-after, escalate-effort,
                                                 verify-retries, retry-budget, infra-retries, infra-backoff
                                                 (none drops it), infra-fallback (on/off), max-parallel (1-64),
                                                 pre-review-tests
                                                 (on/off), pre-review-parallel (1-64), max-attempts (0 = no cap;
                                                 needs --confirm: raising the cap is a person's decision),
                                                 converge-window (reviews the non-converging signal looks at),
                                                 summaries (on/off; with --task also inherit; on for a finished run
                                                 also starts `forge summarize` detached, output in summaries.out;
                                                 refused while the plan has no summaries model),
                                                 summaries-model SPEC|default, brief-model SPEC|default
  pin   <plan> <task> <spec>                     the model the task's next FULL implementer retry uses
  models <plan> <tier> [--dwarf SPECS] [--qa SPECS]
                                                 the implementer and/or reviewer of every task of one difficulty
                                                 (low, medium, high) that has not started yet; SPECS is one spec or
                                                 a comma-separated pool, handed out in row order as `plan` does
  unpin <plan> <task>
  agent <plan> <task> NAME [--role dwarf|qa]    the agent (forge agents) of the task's next attempt (#238): none runs
                                                 it without one, inherit goes back to the plan's agent for the role
  agents <plan> <tier> [--dwarf NAME] [--qa NAME]
                                                 the agent of every task of one difficulty (low, medium, high) that
                                                 has not started yet, per role: NAME, none, or inherit (the plan's)
  skills <plan> <task> [+S] [-S] [=S] [--role dwarf|qa] [--clear]
                                                 force (+S) or block (-S) a skill for the task's next attempt, or
                                                 drop that line (=S); without --role for both roles (#234)
  retry <plan> <task> [--dwarf SPEC] [--steer TEXT]
                                                 queue a retry of a stopped or failed task into the live run; with no
                                                 run live, `forge-parallel.sh retry --no-dispatch` prepares it for the
                                                 next `run`, and `forge handoff resume` starts that; --steer (or
                                                 --steer-file F, - for stdin) tells its implementer something, as
                                                 `steer` does
  retry <plan> <task> --answer TEXT              answer a NEEDS_INPUT task's question (or --answer-file F, - for stdin):
                                                 queued into the live run, which writes tasks/<id>/answer.md and
                                                 requeues the task; with no run live, `forge-parallel.sh retry
                                                 --answer-file --no-dispatch` prepares it for the next `run`
                                                 a NEEDS_DECISION task (reviews that do not converge, or a stop with no
                                                 stronger model) is resumed only by a decision: --decide retry=N or
                                                 threshold=P0..P3, or --dwarf SPEC, each with --reason TEXT --approved
  steer <plan> <task> TEXT|--file F             queue a message for the task's next implementer attempt (1 to 8000
                                                 characters): tasks/<id>/steer.jsonl, given to the next dispatch
                                                 whatever starts it; it starts nothing, and control.log keeps no text
  accept <plan> <task> --reason TEXT --approved  queue an accept of a FAIL, UNKNOWN or NEEDS_DECISION task into the
                                                 live run: its findings become known issues, it merges, its dependents
                                                 start; with no run live it merges now, and the next `run` starts them
  add   <plan> <task>                            queue a row added to tasks.tsv (with its prompt.md) into the live run
                                                 retry, accept and add take --wait: say what the live run made of the
                                                 request, for up to 30 seconds (exit 3 with its reason when it refused);
                                                 before that, wait as long for a run that gets ready or is at its checks
  done  <plan> <task> --evidence TEXT [--by NAME]
                                                 mark an external step (#227, a dwarf cell of `external`) done: its
                                                 evidence (a URL or text, 1 to 4000 characters) goes to
                                                 tasks/<id>/external.json and results.tsv, and the step counts as
                                                 MERGED, so its dependents start (a live run at its next pass, else
                                                 the next `run`). Refused before the step's own deps have merged.
                                                 No run needs to be live; `forge-parallel.sh done` is the same command
  drain <plan>                                   start nothing new; running tasks finish and the scheduler waits
                                                 while tasks remain (with none left to start, the run ends as usual)
  resume <plan>                                  end a drain
  stop  <plan> [--now]                           start nothing new and end the run once running tasks are done
                                                 (exit 130, no verification; when every task has merged by then,
                                                 the run ends as usual: it verifies and exits 0); --now interrupts
                                                 them like SIGTERM, and a planner that `forge run split` asks with them.
                                                 With no scheduler live, --now ends the forge command at work on the
                                                 plan: a run that gets ready or is at its checks, or verify, review,
                                                 attribute, a standalone retry, `forge run split`, or integrate (until
                                                 it merges into your branch); and of a solo run dir, that run

`show` reports escalate-after and verify-retries at their defaults (3 and 1) when unset,
escalate-effort, infra-fallback and pre-review-tests as on or off (off when the file is absent),
pre-review-parallel at its default (2) when unset, each task's attempts used and cap (`9/8`, or `9/-`
with no cap), and the two budgets only while a scheduler is live.

Every change is validated, written atomically under the plan's control lock (`control.lock`),
appended to `control.log` and recorded as a dataset `control` event. This is the only writer of
human changes to a running plan; forge-ui calls it and never writes run files itself. Some
controls can only change while a scheduler is live (`scheduler.live` names a live pid):
retry-budget, infra-retries, max-parallel, drain, resume, stop and add.

On a live run retry, accept and add only queue a request in control.requests/ (one JSON file each):
the scheduler applies or refuses it at its next pass and logs the outcome in control.log, with the
same `request` id, as actor `scheduler`. A request never outlives the scheduler that was live when it
was queued. With no run live, retry and accept act at once, through forge-parallel.sh, and
control.log has one line with `live` false. A task-level change or a pin on a MERGED task is refused.

`models` rewrites the dwarf and qa columns of tasks.tsv for the tasks of that tier that have never
started an attempt: PENDING, or BLOCKED behind one that failed (a running, finished, merged or retried
task keeps its model: a pin or a retry changes that one), and leaves a scripted task's dwarf column alone. It needs no live run, so a plan can
be adjusted before `run`. The file is replaced atomically, and only if no other writer changed it in
between (an escalation rewrites a started task's row).

What is set for a run holds for the subtasks of its split tasks too, at every level (#153): `models` and `agents`
rewrite the subtasks of the tier that have not started, and `set` without --task writes the keys that a sub-plan has
of its own into each one whose work is not in yet. A subtask goes by its path there (`cart/cart-code`), also in the
`log` of `show`, which has what was asked of a subtask in its own plan. `show --json` lists each tier's pending tasks
and their specs (`tiers`), the model each spec of the plan resolves to (`models`) and the registry
(`registry`, {alias: [[harness, model], ...]}, the first row the default), so forge-ui can show what a
spec runs before it is applied (#169, #187).

A pin, a retry's --dwarf, a `models` spec and an added row's specs are checked with `forge-dispatch.sh doctor
--spec <spec> --role <role>`, which spends no quota, before the lock is taken.
FORGE_CONTROL_DOCTOR replaces `bash forge-dispatch.sh doctor` with another command line, which
then gets `--spec <spec> --role <role>`; tests use it.

An answer is 1 to 8000 characters (after stripping), with no NUL byte, and its request must fit the
scheduler's 64 KiB limit. control.log records the retry with the value `answer` and `answer_chars`, never the text.

Exit codes: 0 ok, 2 usage or invalid input (including an unsafe path), 3 refused (not live, MERGED,
a spec that fails doctor, the control lock busy for over 5 s).
"""
from __future__ import annotations

import argparse
import contextlib
import errno
import hashlib
import json
import os
import posixpath
import re
import shlex
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path

# forge_infra.py sits beside this file: the causes table and the wording the run summary shares. As in
# forge-schedule.py, the directory is put on sys.path here, since -I or PYTHONSAFEPATH would leave it off.
SCRIPTS = os.path.dirname(os.path.realpath(__file__))
if SCRIPTS not in sys.path:
    sys.path.insert(0, SCRIPTS)
import forge_decompose  # noqa: E402
import forge_external  # noqa: E402
import forge_flock as fcntl  # noqa: E402
import forge_infra  # noqa: E402
import forge_legacy  # noqa: E402
import forge_models  # noqa: E402
import forge_posix  # noqa: E402
import forge_proc  # noqa: E402
import forge_repos  # noqa: E402
import forge_sandbox  # noqa: E402
import forge_side  # noqa: E402
import forge_split  # noqa: E402

SKILL = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
LOCK_WAIT = 5.0
LOG_SHOWN = 20
LOG_TAIL = 256 * 1024
READ_MAX = 8 * 1024 * 1024
DEFAULT_ESCALATE_AFTER = 3   # forge-route.py
DEFAULT_VERIFY_RETRIES = 1   # forge-parallel.sh
DEFAULT_PRE_REVIEW_PARALLEL = 2   # forge-artifact.sh forge_pre_review
LEVELS = ('P0', 'P1', 'P2', 'P3')
STOP_MARKERS = ('escalation.stop', 'split.suggested', 'escalation.next')

NEXT_ATTEMPT = "at the task's next attempt"
NEXT_DECISION = 'at the next retry decision'
NEXT_RETRY = 'at the next full retry (not QA-only resumes)'
NEXT_START = 'when each task starts'
NEXT_VERIFY = 'at the next verification'
NEXT_INFRA_WAIT = 'at the next infrastructure wait'
NEXT_INFRA_STOP = 'at the next infrastructure stop'
NEXT_DISPATCH = "at the scheduler's next dispatch decision"
NEXT_CHANGE = "at the task's next change"
NEXT_BRIEF = 'at the next brief change proposal'


class Invalid(Exception):
    """Usage or invalid input, an unsafe path included: exit 2."""


class Refused(Exception):
    """A well-formed change the plan's state does not allow: exit 3."""


# ------------------------------------------------------------------------------------ path safety
# Every access walks down from the canonical plan dir one component at a time with O_NOFOLLOW, so
# the parent is a real directory inside the plan by construction, and the leaf is checked to be a
# regular file (or absent). Writes go to a temp file in the same dir and replace the target.

def valid_task_id(name):
    """The scheduler's rule (forge-schedule.py), applied whether or not the id is in tasks.tsv."""
    return bool(name) and name not in ('.', '..') and '/' not in name and '\0' not in name


def _enter(fd, part, create, rel):
    try:
        return forge_posix.enter_dir(fd, part, nofollow=True)
    except FileNotFoundError:
        if not create:
            return None
    except OSError as error:
        if error.errno in (errno.ELOOP, errno.ENOTDIR):
            raise Invalid(f'{rel}: {part} is not a real directory')
        raise
    try:
        forge_posix.mkdir_at(fd, part)
    except FileExistsError:
        pass
    try:
        return forge_posix.enter_dir(fd, part, nofollow=True)
    except OSError as error:
        if error.errno in (errno.ELOOP, errno.ENOTDIR):
            raise Invalid(f'{rel}: {part} is not a real directory')
        raise


def _open_parent(plan, rel, create=False):
    """(fd of rel's parent dir, leaf name); (None, leaf) when a parent does not exist and create is off."""
    *dirs, leaf = rel.split('/')
    fd = forge_posix.open_dir(plan, nofollow=False)
    try:
        for part in dirs:
            nxt = _enter(fd, part, create, rel)
            forge_posix.close_dir(fd)
            fd = nxt
            if fd is None:
                return None, leaf
        return fd, leaf
    except BaseException:
        if fd is not None:
            forge_posix.close_dir(fd)
        raise


def _regular(fd, leaf, rel):
    """The lstat of an existing regular file, None when absent; anything else is unsafe."""
    try:
        st = forge_posix.stat_at(fd, leaf, follow_symlinks=False)
    except FileNotFoundError:
        return None
    if not stat.S_ISREG(st.st_mode):
        raise Invalid(f'{rel} is not a regular file')
    return st


def probe(plan, rel):
    """Whether plan/rel exists as a safe regular file; Invalid when its path or type is unsafe."""
    fd, leaf = _open_parent(plan, rel)
    if fd is None:
        return False
    try:
        return _regular(fd, leaf, rel) is not None
    finally:
        forge_posix.close_dir(fd)


def _read(plan, rel, tail):
    fd, leaf = _open_parent(plan, rel)
    if fd is None:
        return None
    try:
        try:
            rfd = forge_posix.open_at(
                fd,
                leaf,
                os.O_RDONLY | forge_posix.O_NOFOLLOW | forge_posix.O_NONBLOCK | forge_posix.O_CLOEXEC,
            )
        except FileNotFoundError:
            return None
        except OSError as error:
            if error.errno == errno.ELOOP:
                raise Invalid(f'{rel} is not a regular file')
            raise
        try:
            st = os.fstat(rfd)
            if not stat.S_ISREG(st.st_mode):
                raise Invalid(f'{rel} is not a regular file')
            cut = bool(tail) and st.st_size > tail
            if cut:
                os.lseek(rfd, st.st_size - tail, os.SEEK_SET)
            data = os.read(rfd, tail if cut else READ_MAX)
        finally:
            os.close(rfd)
    finally:
        forge_posix.close_dir(fd)
    if cut:
        data = data.partition(b'\n')[2]   # the first line is cut in half
    return data.decode('utf-8', 'replace')


def read_file(plan, rel, strict=False, tail=0):
    """The file's text, None when absent. An unsafe path or type is Invalid when strict, else None."""
    try:
        return _read(plan, rel, tail)
    except Invalid:
        if strict:
            raise
        return None


def text_of(plan, rel, strict=False):
    """The file's stripped text; empty counts as unset."""
    return (read_file(plan, rel, strict) or '').strip() or None


def has(plan, rel):
    try:
        return probe(plan, rel)
    except Invalid:
        return False


def write_atomic(plan, rel, text):
    fd, leaf = _open_parent(plan, rel, create=True)
    tmp = f'.{leaf}.{os.getpid()}.{time.time_ns()}.tmp'
    try:
        _regular(fd, leaf, rel)
        tfd = forge_posix.open_at(
            fd,
            tmp,
            os.O_WRONLY | os.O_CREAT | os.O_EXCL | forge_posix.O_NOFOLLOW | forge_posix.O_CLOEXEC,
            0o644,
        )
        try:
            os.write(tfd, text.encode('utf-8'))
        finally:
            os.close(tfd)
        forge_posix.replace_at(fd, tmp, leaf)
    except BaseException:
        with contextlib.suppress(OSError):
            forge_posix.unlink_at(fd, tmp)
        raise
    finally:
        forge_posix.close_dir(fd)


def remove_safe(plan, rel):
    """Delete plan/rel if it is a safe regular file; whether anything was deleted."""
    fd, leaf = _open_parent(plan, rel)
    if fd is None:
        return False
    try:
        if _regular(fd, leaf, rel) is None:
            return False
        forge_posix.unlink_at(fd, leaf)
        return True
    except FileNotFoundError:
        return False
    finally:
        forge_posix.close_dir(fd)


def append_line(plan, rel, line):
    fd, leaf = _open_parent(plan, rel)
    # A missing parent leaves no directory descriptor. Opening the leaf then would pass
    # dir_fd=None and create it in the process cwd, outside the plan, before the close failed.
    if fd is None:
        raise Invalid(f'{rel}: a parent directory is missing')
    try:
        _regular(fd, leaf, rel)
        afd = forge_posix.open_at(
            fd,
            leaf,
            os.O_WRONLY | os.O_APPEND | os.O_CREAT | forge_posix.O_NOFOLLOW | forge_posix.O_CLOEXEC,
            0o644,
        )
        try:
            if not stat.S_ISREG(os.fstat(afd).st_mode):
                raise Invalid(f'{rel} is not a regular file')
            os.write(afd, line.encode('utf-8'))
        finally:
            os.close(afd)
    finally:
        forge_posix.close_dir(fd)


@contextlib.contextmanager
def control_lock(plan):
    """flock on control.lock, retried for LOCK_WAIT seconds. Never touches schedule.lock."""
    fd, leaf = _open_parent(plan, 'control.lock')
    try:
        _regular(fd, leaf, 'control.lock')   # a FIFO would block the open
        try:
            lock = forge_posix.open_at(
                fd,
                leaf,
                os.O_RDWR | os.O_CREAT | forge_posix.O_NOFOLLOW | forge_posix.O_CLOEXEC,
                0o644,
            )
        except OSError as error:
            if error.errno == errno.ELOOP:
                raise Invalid('control.lock is not a regular file')
            raise
    finally:
        forge_posix.close_dir(fd)
    try:
        deadline = time.monotonic() + LOCK_WAIT
        while True:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError as error:
                if error.errno not in (errno.EAGAIN, errno.EACCES, errno.EWOULDBLOCK):
                    raise
            if time.monotonic() >= deadline:
                raise Refused('another change holds the control lock (busy); try again')
            time.sleep(0.05)
        try:
            yield
        finally:
            fcntl.flock(lock, fcntl.LOCK_UN)
    finally:
        os.close(lock)


# ------------------------------------------------------------------------------------ plan state

def load(plan_arg):
    """(canonical plan dir, tasks.tsv rows); Invalid when this is not a plan dir."""
    plan = os.path.realpath(plan_arg)
    text = read_file(plan, 'tasks.tsv', strict=True) if os.path.isdir(plan) else None
    if text is None:
        raise Invalid(f'{plan_arg}: not a forge plan (no tasks.tsv)')
    rows = [line.split('\t') for line in text.splitlines() if line.strip() and not line.startswith('#')]
    return plan, rows


def below(plan, done=False):
    """[(prefix, sub-plan)] for the tasks of a plan that were split and still wait for their subtasks (with `done`, also
    those whose subtasks are all in), through every level (#153), a parent before its children. What is set for a run
    holds for the subtasks of its tasks too. In the run a subtask goes by its place in the tree, which is the prefix and
    its id: `cart/cart-code`."""
    found = []
    for row in forge_decompose.read_rows(plan):
        if (forge_decompose.is_split if done else forge_decompose.is_open)(plan, row['id']):
            sub = os.path.realpath(forge_decompose.sub_dir(plan, row['id']))
            found.append((row['id'] + '/', sub))
            found += [(f"{row['id']}/{prefix}", inner) for prefix, inner in below(sub, done)]
    return found


def require_task(rows, task):
    if not valid_task_id(task):
        raise Invalid(f'invalid task id: {task!r}')
    if not any(row[0] == task for row in rows):
        raise Invalid(f'task {task!r} is not in this plan')


def is_live(plan):
    """scheduler.live names a live process."""
    try:
        return forge_proc.record_runs(json.loads(read_file(plan, 'scheduler.live') or ''), os.path.join(plan, 'schedule.lock'))
    except ValueError:
        return False


def holder_of(plan, name='schedule.holder'):
    """The forge command at work on the plan, from what each one that takes the plan lock writes down: {command, pid, at,
    id, space}. None when none is. A solo run names itself in pipeline.holder."""
    try:
        holder = json.loads(read_file(plan, name) or '')
        lock = os.path.join(plan, name.partition('.')[0] + '.lock')
        if holder['command'].isidentifier() and forge_proc.record_runs(holder, lock):
            return holder
    except (ValueError, KeyError, TypeError, AttributeError):
        pass
    return None


def goes_on_by(plan, otherwise):
    """What takes up a task that was prepared with no run live, in words: `otherwise` for a plan of its own. A subtask's
    plan is run by the plan it is part of (#153), at once while that one's run is live."""
    root = str(forge_decompose.root_of(plan))
    if forge_decompose.parent_link(plan) is None:
        return otherwise
    if is_live(root):
        return f'the run of {root} goes on with it by itself'
    return f'forge handoff resume {shlex.quote(root)} goes on with the run it is part of'


def held_by(holder):
    script = 'forge-solo.sh' if holder['command'] == 'solo' else f'forge-parallel.sh {holder["command"]}'
    return f'{script} (pid {holder["pid"]})'


def task_status(plan, task, strict=False):
    try:
        if probe(plan, f'tasks/{task}/merged'):
            return 'MERGED'
        words = (read_file(plan, f'tasks/{task}/status', strict) or '').split()
    except Invalid:
        if strict:
            raise
        return 'PENDING'
    return words[0] if words else 'PENDING'


def refuse_task(plan, task, merged_ok=False):
    # merged_ok: a switch that changes no run behaviour (summaries) may still be set on a finished task.
    if task_status(plan, task, strict=True) == 'MERGED' and not merged_ok:
        raise Refused(f'task {task} is MERGED: nothing left to change')


def number(text):
    return int(text) if text and re.fullmatch(r'[0-9]{1,9}', text) else None


def level(text, task_level=False):
    text = text.splitlines()[0].replace(' ', '') if text else ''
    return text if text in LEVELS or (task_level and text == 'none') else None


_CONTRACT = None


def run_threshold(text):
    """(effective level, 'set' | 'default') of the plan file's text; `none` means P3."""
    global _CONTRACT
    if _CONTRACT is None:
        import importlib.util
        spec = importlib.util.spec_from_file_location('forge_contract', os.path.join(SKILL, 'scripts', 'forge-contract.py'))
        _CONTRACT = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(_CONTRACT)
    value = (text.splitlines()[0].replace(' ', '').upper() if text else '')
    if value == 'NONE':
        return LEVELS[-1], 'set'
    if value in LEVELS:
        return value, 'set'
    return _CONTRACT.DEFAULT_THRESHOLD, 'default'


def nullable(value):
    return None if value in (None, '', '-', 'UNASSIGNED') else value


PAUSE_KEYS = ('scope', 'class', 'harness', 'model', 'tasks', 'cycle', 'until', 'exhausted', 'needs_you', 'hint',
              'reset_at')


def paused_scopes(text):
    """The scheduler's infra.paused scopes; [] when nothing is paused or the file is unreadable."""
    try:
        scopes = json.loads(text or '')['scopes']
    except (ValueError, KeyError, TypeError):
        return []
    if not isinstance(scopes, list):
        return []
    return [{key: scope.get(key) for key in PAUSE_KEYS} for scope in scopes if isinstance(scope, dict)]


def show(plan, rows):
    live = is_live(plan)

    def get(rel):
        return text_of(plan, rel)

    def budget(rel):
        return number(get(rel)) if live else None

    threshold, source = run_threshold(get('qa_threshold'))
    run = dict(qa_threshold=threshold, qa_threshold_source=source, timeout=number(get('timeout')),
               escalate_after=number(get('escalate_after')),
               escalate_effort='on' if get('escalate_effort') == 'on' else 'off',
               verify_retries=number(get('verify_retries')),
               retry_budget=budget('retry_budget'), infra_budget=budget('infra_budget'))
    run['infra_backoff'] = get('infra_backoff') or default_backoff()
    run['infra_fallback'] = 'on' if get('infra_fallback') == 'on' else 'off'
    parallel = number(get('max_parallel'))
    run['max_parallel'] = parallel if parallel and parallel <= 64 else None
    stopping = get('stop') if live else None
    run['drained'] = live and has(plan, 'drain')
    run['stopping'] = stopping if stopping in ('graceful', 'now') else None
    run['infra_paused'] = paused_scopes(get('infra.paused')) if live else None
    pauses, now = run['infra_paused'] or [], time.time()
    if run['escalate_after'] is None:
        run['escalate_after'] = DEFAULT_ESCALATE_AFTER
    if run['verify_retries'] is None:
        run['verify_retries'] = DEFAULT_VERIFY_RETRIES
    # Pre-review tests (#85): the plan file's presence turns them on (`plan --pre-review-tests`).
    run['pre_review_tests'] = 'on' if has(plan, 'pre_review_tests') else 'off'
    slots = number(get('pre_review_parallel'))
    run['pre_review_parallel'] = slots if slots and slots <= 64 else DEFAULT_PRE_REVIEW_PARALLEL
    tasks = {}
    for row in rows:
        task = row[0]
        if not valid_task_id(task):
            continue
        base = f'tasks/{task}/'
        tasks[task] = dict(status=task_status(plan, task), difficulty=row[2] if len(row) > 2 and row[2] in DIFFICULTIES else None,
                           dwarf=nullable(row[4] if len(row) > 4 else None),
                           qa=nullable(row[5] if len(row) > 5 else None),
                           qa_threshold=level(get(base + 'qa_threshold'), task_level=True),
                           retry_budget=number(get(base + 'retry_budget')),
                           retries_used=number(get(base + 'retries.used')) or 0,
                           pin=get(base + 'escalation.pin'), escalation_stop=has(plan, base + 'escalation.stop'),
                           escalation_next=get(base + 'escalation.next'))
        if tasks[task]['status'] == 'INFRA':
            # Present on an INFRA task only (#81): its cause, where it stopped, when the limit resets, who must act.
            info = forge_infra.parse_stop(get(base + 'infra.txt'))
            tasks[task]['infra'] = forge_infra.stop_of(task, info, pauses, now)
    agents = agents_view(plan)
    # What was asked of a subtask is in the log of its own plan. Here it goes by its place in the tree.
    log = last_changes(plan)
    for prefix, sub in below(plan, done=True):
        log += [dict(entry, task=f"{prefix}{entry.get('task') or ''}".rstrip('/')) for entry in last_changes(sub)]
        log.sort(key=lambda entry: entry['at'] if isinstance(entry.get('at'), (int, float)) else 0, reverse=True)
    log = log[:LOG_SHOWN]
    return dict(plan=plan, run_id=get('run_id') or os.path.basename(plan).removeprefix('forge-'),
                live=live, removed='Fractal' if forge_legacy.was_fractal(plan) else None, run=run, tasks=tasks, log=log,
                tiers=tier_summary(plan, rows, agents), models=spec_models(tasks), registry=registry_map(),
                decomposition=decomposition(plan), agents=agents, extensions=extensions_view(plan))


def last_changes(plan):
    """The newest LOG_SHOWN entries of a plan's control.log, the newest first."""
    found = []
    for line in reversed((read_file(plan, 'control.log', tail=LOG_TAIL) or '').splitlines()):
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if isinstance(entry, dict):
            found.append(entry)
            if len(found) == LOG_SHOWN:
                break
    return found


def agents_view(plan):
    """The plan's agents and per-task skills (#238, #234), or None when it names none."""
    try:
        return skillset().plan_view(plan)
    except (OSError, ValueError):
        return None


def extensions_view(plan):
    """The dashboard app's extensions that the plan can use and which task works with which, or None when there are none."""
    import forge_extensions
    try:
        return forge_extensions.view(plan)
    except (OSError, ValueError):
        return None


def decomposition(plan):
    """The plan's limits and its tree of nodes, through every level (#153). A subtask is controlled in
    its own plan dir (`plan` in each node): `forge control ... <that dir>`."""
    try:
        nodes = forge_decompose.tree(plan)
        limits = dict(forge_decompose.limits(plan), frozen=forge_decompose.is_frozen(plan))
    except (OSError, ValueError, forge_decompose.Invalid):
        return None
    keys = ('id', 'task', 'parent', 'level', 'plan', 'run', 'title', 'status', 'difficulty', 'model', 'qa', 'decision',
            'reason', 'by', 'children', 'merged')
    return dict(limits=limits, nodes=[{k: n.get(k) for k in keys} for n in nodes])


def registry_map():
    """{alias: [[harness, model], ...]} in registry order (the first row is the alias's default)."""
    out = {}
    for cells in forge_models.registry_rows():
        out.setdefault(cells[0], []).append([cells[1], cells[2]])
    return out


def spec_models(tasks):
    """{spec: label} for every spec the controls show: each task's dwarf, qa, pin and next model."""
    rows = forge_models.registry_rows()
    out = {}
    for info in tasks.values():
        for key in ('dwarf', 'qa', 'pin', 'escalation_next'):
            for spec in forge_models.pool(info.get(key) or ''):
                if spec not in out:
                    out[spec] = forge_models.describe(spec, rows)
    return out


def not_started(plan, task):
    """A task `models` may change: no attempt ever started. A BLOCKED one starts when what it waits for passes."""
    return task_status(plan, task) in ('PENDING', 'BLOCKED') and not has(plan, f'tasks/{task}/attempt')


def tier_summary(plan, rows, agents=None):
    """{tier: {tasks, pending, dwarf: [specs], qa: [specs], agents: {dwarf: [names], qa: [names]}}}: the specs
    and agents (`none` for a task without one) the not-started tasks of the tier use, subtasks included. `agents` is
    plan_view's."""
    out = {tier: dict(tasks=0, pending=0, dwarf=[], qa=[], agents=dict(dwarf=[], qa=[])) for tier in DIFFICULTIES}
    add_tiers(out, plan, rows, agents)
    for _, sub in below(plan, done=True):
        add_tiers(out, sub, load(sub)[1], agents_view(sub))
    return out


def add_tiers(out, plan, rows, agents):
    """The tasks of one plan of the tree, counted into tier_summary's `out`."""
    per_task = (agents or {}).get('tasks') or {}
    for row in rows:
        if len(row) != 7 or row[2] not in out or not valid_task_id(row[0]):
            continue
        entry = out[row[2]]
        entry['tasks'] += 1
        if not not_started(plan, row[0]):
            continue
        entry['pending'] += 1
        for column, key in ((4, 'dwarf'), (5, 'qa')):
            for spec in forge_models.pool(row[column]):
                if spec not in entry[key]:
                    entry[key].append(spec)
            name = ((per_task.get(row[0]) or {}).get(key) or {}).get('agent') or 'none'
            if name not in entry['agents'][key]:
                entry['agents'][key].append(name)


# ------------------------------------------------------------------------------------ changes

def _qa(value, task):
    if value in LEVELS or value == 'none' or (task and value == 'inherit') or (not task and value == 'default'):
        return value
    raise Invalid('qa-threshold needs P0, P1, P2, P3 or none (none means P3)'
                  + (' (or inherit to drop the override)' if task else ', or default to drop the file'))


def _int(value, task):
    if re.fullmatch(r'[0-9]{1,9}', value):
        return str(int(value))
    raise Invalid('needs a non-negative integer (up to 9 digits)')


_SCHEDULE = None


def schedule_module():
    """forge-schedule.py, loaded by path: the one owner of the backoff shape grammar."""
    global _SCHEDULE
    if _SCHEDULE is None:
        import importlib.util
        spec = importlib.util.spec_from_file_location('forge_schedule', os.path.join(SKILL, 'scripts', 'forge-schedule.py'))
        _SCHEDULE = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(_SCHEDULE)
    return _SCHEDULE


_ROUTE = None


def route_module():
    """forge-route.py, loaded by path: the one owner of a task's attempts used and its cap (#69)."""
    global _ROUTE
    if _ROUTE is None:
        import importlib.util
        spec = importlib.util.spec_from_file_location('forge_route', os.path.join(SKILL, 'scripts', 'forge-route.py'))
        _ROUTE = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(_ROUTE)
    return _ROUTE


def _backoff(value, task):
    if value == 'none':
        return value
    try:
        schedule_module().parse_backoff(value)
    except ValueError as error:
        raise Invalid(str(error).replace('backoff ', '', 1))
    return value.strip()


def default_backoff():
    return schedule_module().default_backoff()[1]


def _parallel(value, task):
    if re.fullmatch(r'[0-9]{1,2}', value) and 1 <= int(value) <= 64:
        return str(int(value))
    raise Invalid('needs an integer from 1 to 64')


def _budget(value, task):
    return value if task and value == 'inherit' else _int(value, task)


def _onoff(value, _task):
    if value in ('on', 'off'):
        return value
    raise Invalid('needs on or off')


def _summaries(value, task):
    if value in ('on', 'off') or (task and value == 'inherit'):
        return value
    raise Invalid('needs on or off' + (' (or inherit to drop the override)' if task else ''))


def _summaries_model(value, _task):
    """The model of a plan's task summaries (#162): a spec the doctor accepts, or default to drop the
    plan's own and follow `forge config set summaries.model`."""
    if value == 'default':
        return value
    if not value or re.search(r'[\s,\x00-\x1f\x7f]', value):
        raise Invalid('needs one model spec such as haiku:low, or default')
    doctor(value, 'qa')
    return value


def _brief_model(value, _task):
    """The model of a plan's brief-change dispatches (#163): as summaries-model."""
    return _summaries_model(value, _task)


def summaries_on_anywhere(plan, rows):
    """Whether summaries are on for the plan or for any one task's override."""
    if forge_side.settings(plan)['summaries']['mode'] == 'on':
        return True
    return any(text_of(plan, f'tasks/{row[0]}/summaries') == 'on' for row in rows if valid_task_id(row[0]))


def refuse_model_gap(args, plan, rows, value):
    """#163: summaries switched on, or a side model dropped while its feature is on, with no model left
    for the plan. A planned plan does not read `forge config set ...model` again, so this names the key
    that sets the model for this plan instead of letting every dispatch be skipped with `no-model`."""
    where = shlex.quote(args.plan)
    if args.key == 'summaries' and value == 'on' and not forge_side.settings(plan)['summaries']['model']:
        raise Refused('summaries need a model and this plan has none (a planned plan keeps the settings it was '
                      'planned with, so forge config set summaries.model does not reach it); set one first: '
                      f'forge control set {where} summaries-model SPEC, then switch summaries on')
    if value != 'default':
        return
    if args.key == 'summaries-model' and not forge_side.fallback_model(plan, 'summaries') \
            and summaries_on_anywhere(plan, rows):
        raise Refused('summaries are on and default would leave this plan with no model (a planned plan does not '
                      'read forge config set summaries.model); give another spec, or switch summaries off first: '
                      f'forge control set {where} summaries off')
    if args.key == 'brief-model' and not forge_side.fallback_model(plan, 'brief') \
            and forge_side.settings(plan)['brief']['level'] != 'off':
        raise Refused('brief is on and default would leave this plan with no brief model (a planned plan does not '
                      'read forge config set brief.model); give another spec')


# key -> (plan only or both, validator, file, live only, when it applies)
KEYS = {
    'qa-threshold': ('both', _qa, 'qa_threshold', False, NEXT_ATTEMPT),
    'timeout': ('plan', _int, 'timeout', False, NEXT_ATTEMPT),
    'escalate-after': ('plan', _int, 'escalate_after', False, NEXT_DECISION),
    'escalate-effort': ('plan', _onoff, 'escalate_effort', False, NEXT_DECISION),
    'verify-retries': ('plan', _int, 'verify_retries', False, NEXT_VERIFY),
    'retry-budget': ('both', _budget, 'retry_budget', True, NEXT_DECISION),
    'infra-retries': ('plan', _int, 'infra_budget', True, NEXT_DECISION),
    'infra-backoff': ('plan', _backoff, 'infra_backoff', False, NEXT_INFRA_WAIT),
    'infra-fallback': ('plan', _onoff, 'infra_fallback', False, NEXT_INFRA_STOP),
    'max-parallel': ('plan', _parallel, 'max_parallel', True, NEXT_DISPATCH),
    'pre-review-tests': ('plan', _onoff, 'pre_review_tests', False, NEXT_ATTEMPT),
    'pre-review-parallel': ('plan', _parallel, 'pre_review_parallel', False, NEXT_ATTEMPT),
    'max-attempts': ('plan', _int, 'max_attempts', False, NEXT_DECISION),
    'converge-window': ('plan', _int, 'converge_window', False, NEXT_DECISION),
    'summaries': ('both', _summaries, 'summaries', False, NEXT_CHANGE),
    'summaries-model': ('plan', _summaries_model, 'summaries_model', False, NEXT_CHANGE),
    'brief-model': ('plan', _brief_model, 'brief_model', False, NEXT_BRIEF),
}
# The ones that a sub-plan has as well (forge_decompose.OPTION_FILES, and the budgets its run is given): set for a run,
# they hold for the subtasks of its split tasks too. The others are the whole run's, or judge what it makes.
FOR_SUBTASKS = ('qa-threshold', 'timeout', 'escalate-after', 'escalate-effort', 'retry-budget', 'infra-retries', 'infra-backoff',
                'infra-fallback', 'pre-review-tests', 'pre-review-parallel', 'max-attempts', 'converge-window')


def emit(plan, entry):
    """The dataset `control` event: the log line's fields, the same `at`. Best effort."""
    if os.environ.get('FORGE_DATASET', 'on').lower() in ('off', '0', 'no', 'false'):
        return
    cmd = [sys.executable, os.path.join(SKILL, 'scripts', 'forge-dataset.py'), 'event', 'control', '--dir', plan]
    if entry['task']:
        cmd += ['--task', entry['task']]
    for field in ('at', 'actor', 'action', 'key', 'value', 'previous') + tuple(k for k in ('request',) if k in entry):
        value = entry[field]
        cmd += ['--set', f"{field}={'' if value is None else value}"]
    try:
        subprocess.run(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
    except (OSError, subprocess.SubprocessError):
        pass


def audit(plan, actor, action, task, key, value, previous, **extra):
    entry = dict(at=time.time(), actor=actor, action=action, task=task, key=key, value=value, previous=previous,
                 **extra)
    append_line(plan, 'control.log', json.dumps(entry) + '\n')
    emit(plan, entry)
    return entry


def change(args, plan, rows, action, task, key, work, applies, summary, live_only=False, merged_ok=False):
    """Run work() -> (value, previous, changed) under the control lock, audit a change, report the result."""
    with control_lock(plan):
        probe(plan, 'control.log')   # an unsafe log refuses the change instead of leaving it unaudited
        if live_only and not is_live(plan):
            raise Refused(f'{key or action} can only change while a run is live (no live scheduler for this plan)')
        if task:
            refuse_task(plan, task, merged_ok)
        value, previous, changed = work()
        if changed:   # setting a value it already has, or unpinning nothing, is not a change
            audit(plan, args.actor, action, task, key, value, previous)
    controls = show(plan, rows)
    if args.json:
        record = dict(action=action, task=task, key=key, value=value, previous=previous)
        json.dump(dict(ok=True, changed=record, applies=applies, controls=controls), sys.stdout, indent=2)
        sys.stdout.write('\n')
    else:
        was = '' if key is None else f" (was {'unset' if previous is None else previous})"
        print(f"{summary(value)}{was}; applies {applies}" + ('' if changed else ' (nothing changed, not logged)'))
    return 0


def cmd_set(args):
    plan, rows = load(args.plan)
    scope, check, name, live_only, applies = KEYS[args.key]
    # The cap on a task's attempts is a person's decision: any change to it is given with --confirm.
    if args.key == 'max-attempts' and not args.confirm:
        raise Refused('max-attempts is a person\'s decision: a task at its cap waits for one, and raising the cap '
                      'lets it run more attempts; give --confirm to change it')
    if args.confirm and args.key != 'max-attempts':
        raise Invalid('--confirm applies only to max-attempts')
    task = args.task
    if task is not None:
        require_task(rows, task)
        if scope != 'both':
            raise Invalid(f'{args.key} applies to the whole plan, not to a task')
    try:
        value = check(args.value, task)
    except Invalid as error:
        raise Invalid(f'{args.key}: {error}')
    refuse_model_gap(args, plan, rows, value)
    rel = f'tasks/{task}/{name}' if task else name
    drop = (value in ('inherit', 'default') or (args.key in ('escalate-effort', 'pre-review-tests') and value == 'off')
            or (args.key == 'infra-backoff' and value == 'none'))
    # Plan-wide stop markers go when the policy that wrote them changes: the policy turned off
    # (escalate-after 0), or the effort step turned on, which may yet have a move for them.
    wide = (args.key == 'escalate-after' and value == '0') or (args.key == 'escalate-effort' and value == 'on')

    def put(here, rows):
        previous = text_of(here, rel, strict=True)
        markers = [f'tasks/{row[0]}/{m}' for row in rows if valid_task_id(row[0]) for m in STOP_MARKERS] if wide else []
        for target in markers:   # all checked before the first change: nothing is half done
            probe(here, target)
        if drop:
            changed = remove_safe(here, rel)
        else:
            write_atomic(here, rel, value + '\n')
            changed = previous != value
        swept = [remove_safe(here, target) for target in markers]   # as `run --escalate-after 0` and `--escalate-effort`
        return previous, changed or any(swept)

    def work():
        previous, changed = put(plan, rows)
        for _, sub in below(plan) if task is None and args.key in FOR_SUBTASKS else ():
            if not live_only or is_live(sub):
                with control_lock(sub):
                    changed = put(sub, load(sub)[1])[1] or changed
        return value, previous, changed

    where = f'task {task}' if task else 'the plan'
    done = change(args, plan, rows, 'set', task, args.key, work, applies,
                  lambda v: f'set {args.key} {v} on {where}', live_only=live_only,
                  merged_ok=args.key == 'summaries')
    if args.key == 'summaries' and value == 'on':
        start_summaries(plan, task)
    return done


def start_summaries(plan, task):
    """A finished run has no scheduler to notice a change: `summaries on` starts `forge summarize` itself,
    detached, its output in summaries.out. A live run's scheduler does it at the next change instead.
    Best effort: the switch is already set."""
    if is_live(plan):
        return
    command = [sys.executable, os.path.join(SKILL, 'scripts', 'forge-summarize.py'), plan]
    if task:
        command += ['--task', task]
    try:
        with open(os.path.join(plan, 'summaries.out'), 'ab') as out:
            subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=out, stderr=out,
                             **forge_proc.popen_group_kwargs(detached=True))
    except OSError:
        pass


def doctor(spec, role='dwarf'):
    """Offline capability check of a spec: Refused when it fails, no quota spent."""
    override = os.environ.get('FORGE_CONTROL_DOCTOR')
    if override:
        base = shlex.split(override)
    elif forge_proc.IS_WINDOWS:
        base = forge_proc.bash_cmd(os.path.join(SKILL, 'scripts', 'forge-dispatch.sh'), 'doctor')
    else:
        base = ['bash', os.path.join(SKILL, 'scripts', 'forge-dispatch.sh'), 'doctor']
    try:
        done = subprocess.run(base + ['--spec', spec, '--role', role], capture_output=True, text=True,
                              stdin=subprocess.DEVNULL, timeout=60)
    except (OSError, subprocess.SubprocessError, ValueError) as error:
        raise Refused(f'could not check the spec: {error}')
    if done.returncode != 0:
        lines = [x.strip() for x in (done.stderr + done.stdout).splitlines() if x.strip()]
        raise Refused(f'spec {spec!r} does not pass the doctor check' + (f': {lines[0]}' if lines else ''))


def cmd_pin(args):
    plan, rows = load(args.plan)
    require_task(rows, args.task)
    spec = args.spec
    if not spec or re.search(r'[\s\x00-\x1f\x7f]', spec):
        raise Invalid('a pin is one dwarf spec such as sol:high:codex, without whitespace')
    refuse_task(plan, args.task)
    doctor(spec)   # before the lock: it takes a moment, and the lock is for check-and-write only
    rel = f'tasks/{args.task}/escalation.pin'

    def work():
        previous = text_of(plan, rel, strict=True)
        write_atomic(plan, rel, spec + '\n')
        return spec, previous, previous != spec

    return change(args, plan, rows, 'pin', args.task, 'pin', work, NEXT_RETRY,
                  lambda v: f'pinned task {args.task} to {v} ({forge_models.describe(v)})')


def cmd_unpin(args):
    plan, rows = load(args.plan)
    require_task(rows, args.task)
    rel = f'tasks/{args.task}/escalation.pin'

    def work():
        previous = text_of(plan, rel, strict=True)
        remove_safe(plan, rel)
        return None, previous, previous is not None

    return change(args, plan, rows, 'unpin', args.task, 'pin', work, NEXT_RETRY,
                  lambda v: f'unpinned task {args.task}')


def skillset():
    import forge_skillset
    return forge_skillset


AGENT_NAME = re.compile(r'^[a-z0-9][a-z0-9_-]{0,63}$')


def cmd_agent(args):
    """A task's own agent for one role (#238): frozen into agents.json like the plan's own."""
    plan, rows = load(args.plan)
    require_task(rows, args.task)
    name = args.name
    if name not in ('none', 'inherit') and not AGENT_NAME.match(name):
        raise Invalid('an agent name is 1-64 lowercase letters, digits, - or _ (none runs the task without one, '
                      "inherit drops the task's own)")
    refuse_task(plan, args.task)
    ss = skillset()
    frozen = {}
    if name not in ('none', 'inherit'):
        import forge_agents
        found = ss.load_plan(plan)
        problems = ss.keep(ss.freeze_agent, found, name, plan, args.task)   # before the lock: it may scan
        if problems:
            raise Invalid('; '.join(problems))
        agent = ss.kept(found, 'agents', name, forge_repos.own(plan, args.task))
        if not forge_agents.for_role(agent, args.role):
            raise Invalid(f'agent {name} is meant for {", ".join(agent["roles"])}, not {args.role}')
        frozen = ss.every(found, name)

    def work():
        current = ss.read_task_agents(plan, args.task)
        previous = current.get(args.role)
        if name == 'inherit':
            current.pop(args.role, None)
        else:
            current[args.role] = '-' if name == 'none' else name
        value = current.get(args.role)
        data = ss.load_plan(plan)
        data['agents'].update(frozen)
        ss.save_plan(plan, data)
        ss.write_task_agents(plan, args.task, current)
        return value, previous, value != previous

    def said(value):
        if value is None:
            return f"task {args.task}'s {args.role} takes the plan's agent again"
        if value == '-':
            return f"task {args.task}'s {args.role} runs without an agent"
        return f"task {args.task}'s {args.role} runs with agent {value}"

    return change(args, plan, rows, 'agent', args.task, f'agent.{args.role}', work, NEXT_ATTEMPT, said)


def cmd_agents(args):
    """The agent of every not-started task of one difficulty tier, per role (#239), subtasks included: what `models` does
    for the model. Each task gets its own agent file, so tasks already started keep theirs."""
    plan, rows = load(args.plan)
    if args.tier not in DIFFICULTIES:
        raise Invalid('the tier is low, medium or high')
    wanted = {role: getattr(args, role) for role in ('dwarf', 'qa') if getattr(args, role) is not None}
    if not wanted:
        raise Invalid('give --dwarf, --qa or both: an agent name, none, or inherit')
    for role, name in wanted.items():
        if name not in ('none', 'inherit') and not AGENT_NAME.match(name):
            raise Invalid(f'--{role}: an agent name is 1-64 lowercase letters, digits, - or _ (or none, inherit)')
    ss = skillset()
    frozen = {}
    names = {n for n in wanted.values() if n not in ('none', 'inherit')}
    if names:
        import forge_agents
        found = ss.load_plan(plan)
        for name in sorted(names):
            problems = ss.keep(ss.freeze_agent, found, name, plan)   # before the lock: it may scan
            if problems:
                raise Invalid('; '.join(problems))
            frozen.update(ss.every(found, name))
        for role, name in wanted.items():
            for agent in ss.every(found, name).values():
                if not forge_agents.for_role(agent, role):
                    raise Invalid(f'agent {name} is meant for {", ".join(agent["roles"])}, not {role}')
    changed, kept = [], {}

    def rewrite(prefix, here, rows):
        for task in [r[0] for r in rows if len(r) == 7 and r[2] == args.tier and valid_task_id(r[0])]:
            if not not_started(here, task):
                kept[prefix + task] = task_status(here, task)
                continue
            current = ss.read_task_agents(here, task)
            before = dict(current)
            for role, name in wanted.items():
                if name == 'inherit':
                    current.pop(role, None)
                else:
                    current[role] = '-' if name == 'none' else name
            if current != before:
                ss.write_task_agents(here, task, current)
                changed.append(dict(task=prefix + task, **{role: [before.get(role), current.get(role)] for role in wanted}))
        if frozen:
            data = ss.load_plan(here)
            ss.drop(data, names)
            data['agents'].update(frozen)
            ss.save_plan(here, data)

    with control_lock(plan):
        probe(plan, 'control.log')
        rewrite('', plan, rows)
        for prefix, sub in below(plan):
            with control_lock(sub):
                rewrite(prefix, sub, load(sub)[1])
        value = ';'.join(f'{role}={name}' for role, name in wanted.items())
        if changed:
            audit(plan, args.actor, 'agents', None, args.tier, value, None, tasks=[c['task'] for c in changed])
    controls = show(plan, load(args.plan)[1])
    if args.json:
        json.dump(dict(ok=True, changed=dict(action='agents', task=None, key=args.tier, value=value, previous=None),
                       tasks=changed, kept=kept, applies=NEXT_START, controls=controls), sys.stdout, indent=2)
        sys.stdout.write('\n')
    else:
        if not changed:
            print(f'no {args.tier} task that has not started needed a change; nothing logged')
        else:
            print(f'{len(changed)} {args.tier} task{"s" if len(changed) != 1 else ""} '
                  f'({", ".join(c["task"] for c in changed)}) now run with {value.replace(";", ", ")}; applies {NEXT_START}')
        if kept:
            print('kept (already started): ' + ', '.join(f'{t} ({st})' for t, st in sorted(kept.items())))
    return 0


def cmd_extensions(args):
    """Which extensions of the dashboard app a task works with (forge_extensions.py): tasks/<id>/extensions, read at its next attempt."""
    import forge_extensions
    plan, rows = load(args.plan)
    require_task(rows, args.task)
    wanted = [(item[:1], item[1:]) for item in args.items] + [('-', name) for name in args.block or []]
    for sign, name in wanted:
        if sign not in ('+', '-') or not forge_extensions.ID.fullmatch(name):
            raise Invalid(f'{sign + name!r}: +ID gives the task an extension, -ID takes it away')
    if not wanted and not args.clear:
        raise Invalid('name an extension: +ID gives the task one, -ID takes it away (or --clear)')
    refuse_task(plan, args.task)
    root = forge_decompose.root_of(plan)
    given = [name for sign, name in wanted if sign == '+']
    if given and not forge_extensions.load(root):
        forge_extensions.ask(root, [repo.path for repo in forge_repos.all_of(root)])     # before the lock: it asks the app
    gone = [one for one in given if one not in forge_extensions.offered(root)]
    if gone:
        raise Invalid(f'{", ".join(gone)}: no extension that this plan can use. It has '
                      + (', '.join(forge_extensions.offered(root)) or 'none: the dashboard app is not here, or has none turned on'))

    def work():
        before = forge_extensions.task_uses(plan, args.task)
        now = [] if args.clear else list(before)
        for sign, name in wanted:
            now = [one for one in now if one != name] + ([name] if sign == '+' else [])
        if len(now) > forge_extensions.MOST:
            raise Invalid(f'a task works with {forge_extensions.MOST} extensions at most')
        forge_extensions.set_task(plan, args.task, now)
        return ' '.join(now) or None, ' '.join(before) or None, now != before

    return change(args, plan, rows, 'extensions', args.task, 'extensions', work, NEXT_ATTEMPT,
                  lambda v: f"task {args.task} works with {v.replace(' ', ', ')}" if v else f'task {args.task} works without an extension')


def cmd_skills(args):
    """Force or block single skills for a task (#234): tasks/<id>/skills, read at its next attempt."""
    plan, rows = load(args.plan)
    require_task(rows, args.task)
    wanted = []
    for item in args.items or []:
        if item[:1] not in ('+', '-', '=') or not item[1:].strip():
            raise Invalid(f'{item!r}: +SKILL forces it, -SKILL blocks it, =SKILL drops the line')
        wanted.append((item[0], item[1:].strip()))
    wanted += [('-', name) for name in args.block or []]
    if not wanted and not args.clear:
        raise Invalid('name a skill: +SKILL forces it, -SKILL blocks it, =SKILL drops the line (or --clear)')
    for _sign, ref in wanted:
        if re.search(r'[\s\x00-\x1f\x7f,]', ref) or ref.startswith('#'):
            raise Invalid(f'{ref!r} is not a skill name')
    refuse_task(plan, args.task)
    ss = skillset()
    found = ss.load_plan(plan)
    problems = []
    for sign, ref in wanted:
        if sign == '+':
            problems += ss.keep(ss.freeze_skill, found, ref, plan, args.task)   # before the lock: it may scan
    if problems:
        raise Invalid('; '.join(problems))
    role = args.role

    def text(entries):
        return ' '.join(f'{r + ":" if r else ""}{sign}{ref}' for r, sign, ref in entries) or None

    def work():
        entries = ss.read_task_skills(plan, args.task)
        previous = text(entries)
        if args.clear:
            entries = [e for e in entries if e[0] != role]
        for sign, ref in wanted:
            entries = [e for e in entries if not (e[0] == role and e[2] == ref)]
            if sign in ('+', '-'):
                entries.append((role, sign, ref))
        data = ss.load_plan(plan)
        data['skills'].update(found['skills'])
        ss.save_plan(plan, data)
        ss.write_task_skills(plan, args.task, entries)
        value = text(entries)
        return value, previous, value != previous

    return change(args, plan, rows, 'skills', args.task, 'skills', work, NEXT_ATTEMPT,
                  lambda v: f"task {args.task}'s skills: {v or 'as its agent has them'}")


def pool_specs(text, what):
    """The specs of --dwarf/--qa: one spec or a comma-separated pool, each clean; Invalid otherwise."""
    specs = [part.strip() for part in (text or '').split(',')]
    if not specs or any(not s for s in specs):
        raise Invalid(f'{what} must be one spec or a comma-separated pool such as sol:high,astra:xhigh')
    for spec in specs:
        clean_spec(spec, what)
    return specs


def cmd_models(args):
    """The implementer and/or reviewer of every not-started task of one difficulty tier (#169), subtasks included."""
    plan, rows = load(args.plan)
    if args.tier not in DIFFICULTIES:
        raise Invalid('the tier is low, medium or high')
    if args.dwarf is None and args.qa is None:
        raise Invalid('give --dwarf, --qa or both')
    dwarfs = pool_specs(args.dwarf, '--dwarf') if args.dwarf is not None else None
    qas = pool_specs(args.qa, '--qa') if args.qa is not None else None
    for spec in dwarfs or []:
        doctor(spec, 'dwarf')
    for spec in qas or []:
        doctor(spec, 'qa')
    result = dict(changed=[], kept={})
    given = dict(dwarf=0, qa=0)      # how many of each pool's specs are given out: they go round over the whole tree
    models = forge_models.registry_rows()

    def rewrite(prefix, here, text):
        lines, changed, kept, d_i, q_i = text.split('\n'), [], {}, given['dwarf'], given['qa']
        for i, line in enumerate(lines):
            cells = line.split('\t')
            if line.startswith('#') or len(cells) != 7 or cells[2] != args.tier or not valid_task_id(cells[0]):
                continue
            if not not_started(here, cells[0]):
                kept[prefix + cells[0]] = task_status(here, cells[0])
                continue
            before = list(cells)
            if dwarfs and cells[4] != 'script':
                cells[4] = dwarfs[d_i % len(dwarfs)]
                d_i += 1
            if qas:
                cells[5] = forge_models.reviewer_for(qas, q_i, cells[4], models)      # not the model that writes it, as in `plan`
                q_i += 1
            if cells != before:
                lines[i] = '\t'.join(cells)
                changed.append(dict(task=prefix + cells[0], dwarf=[before[4], cells[4]], qa=[before[5], cells[5]]))
        return '\n'.join(lines), changed, kept, dict(dwarf=d_i, qa=q_i)

    def work(prefix, here):
        for _ in range(5):
            text = read_file(here, 'tasks.tsv', strict=True)
            new, changed, kept, now = rewrite(prefix, here, text)
            if changed:
                # Compare and swap: an escalation may rewrite a started task's row meanwhile.
                if read_file(here, 'tasks.tsv', strict=True) != text:
                    continue
                write_atomic(here, 'tasks.tsv', new)
            given.update(now)
            result['changed'] += changed
            result['kept'].update(kept)
            return
        raise Refused('tasks.tsv kept changing under the change; try again')

    value = None
    with control_lock(plan):
        probe(plan, 'control.log')
        work('', plan)
        for prefix, sub in below(plan):
            with control_lock(sub):
                work(prefix, sub)
        if result['changed']:
            value = ';'.join(x for x in (f'dwarf={args.dwarf}' if dwarfs else '', f'qa={args.qa}' if qas else '') if x)
            audit(plan, args.actor, 'models', None, args.tier, value, None, tasks=[c['task'] for c in result['changed']])
    controls = show(plan, load(args.plan)[1])
    labels = {s: forge_models.describe(s, models) for s in (dwarfs or []) + (qas or [])}
    if args.json:
        json.dump(dict(ok=True, changed=dict(action='models', task=None, key=args.tier, value=value, previous=None),
                       tasks=result['changed'], kept=result['kept'], models=labels,
                       applies=NEXT_START, controls=controls), sys.stdout, indent=2)
        sys.stdout.write('\n')
    else:
        n = len(result['changed'])
        if not n:
            print(f'no {args.tier} task that has not started needed a change; nothing logged')
        else:
            roles = ', '.join(f'{role} {" / ".join(f"{s} ({labels[s]})" for s in specs)}'
                              for role, specs in (('dwarf', dwarfs), ('qa', qas)) if specs)
            print(f'{n} {args.tier} task{"s" if n != 1 else ""} ({", ".join(c["task"] for c in result["changed"])}) '
                  f'now use {roles}; applies {NEXT_START}')
        if result['kept']:
            print('kept (already started): ' + ', '.join(f'{t} ({st})' for t, st in sorted(result['kept'].items())))
    return 0


def run_command(args, action, rel, value, summary):
    """drain, resume and stop: a live-only plan file the scheduler reads at every pass.
    value None removes the file; logged with the action and no key."""
    plan, rows = load(args.plan)

    def work():
        previous = text_of(plan, rel, strict=True)
        present = previous is not None or has(plan, rel)
        if value is None:
            return None, previous, remove_safe(plan, rel)
        write_atomic(plan, rel, value + ('\n' if value else ''))
        return value or None, previous, not present or (previous or '') != value

    return change(args, plan, rows, action, None, None, work, NEXT_DISPATCH, summary, live_only=True)


def cmd_drain(args):
    return run_command(args, 'drain', 'drain', '', lambda v: 'drained the plan: nothing new starts')


def cmd_resume(args):
    return run_command(args, 'resume', 'drain', None, lambda v: 'resumed the plan')


# The commands that `stop --now` ends when no scheduler is live. Any other is done in a moment.
STOPPABLE = ('run', 'retry', 'verify', 'review', 'attribute', 'integrate')


def split_at_work(plan):
    """`forge run split` while it works on a task of the run, as split.json has it. It holds no plan: the run goes on
    beside it."""
    asked = forge_split.read(plan)
    return dict(asked, command='split') if asked and asked['state'] == 'working' and asked.get('pid') else None


def named(command):
    """A forge command at work, in words."""
    return f'the planner that is asked to split {command["task"]} (pid {command["pid"]})' if command['command'] == 'split' \
        else held_by(command)


def end_command(command):
    """End a forge command with everything it started."""
    if not forge_split.end(command):
        raise Refused(f'{named(command)} was told to end, and still runs')


def stop_commands(args, plan, commands):
    """stop while no scheduler is live but forge commands work on the plan: there is no task to wait for or to cut
    off, and no scheduler to read a stop file."""
    words = ' and '.join(map(named, commands))
    if commands[0]['command'] not in (*STOPPABLE, 'split'):
        raise Refused(f'{named(commands[0])} is done in a moment: there is nothing to stop')
    if not args.now:
        raise Refused(f'no task is at work, only {words}, and it ends when it is done. --now ends it at once')
    integrates = [entry for entry in os.listdir(plan) if re.fullmatch('integrate-[0-9]+-[0-9]+', entry)]
    if commands[0]['command'] == 'integrate' and integrates and has(plan, f'{max(integrates)}/merging'):
        raise Refused(f'{named(commands[0])} is merging into your branch now, and is done in a moment')
    with control_lock(plan):
        probe(plan, 'control.log')
        audit(plan, args.actor, 'stop', None, None, 'now', None, stopped=commands[0]['command'])
    for command in commands:
        end_command(command)
    if args.json:
        json.dump(dict(ok=True, stopped=commands[0]['command']), sys.stdout, indent=2)
        sys.stdout.write('\n')
    else:
        print(f'stopped {words}')
    return 0


def is_solo(run):
    return has(run, 'prompt.md') and has(run, 'repo') and not has(run, 'tasks.tsv')


def stop_solo(args, run):
    """stop of a run of one task. It has nothing else to finish, and writes down itself what it leaves behind."""
    holder = holder_of(run, 'pipeline.holder')
    if holder is None:
        raise Refused('nothing is at work on this solo run, or an older forge started it: stop that one where it was started')
    if not args.now:
        raise Refused('a solo run is one task, and ends when that is done. --now ends it at once')
    end_command(holder)
    if args.json:
        json.dump(dict(ok=True, stopped='solo'), sys.stdout, indent=2)
        sys.stdout.write('\n')
    else:
        print(f'stopped {held_by(holder)}')
    return 0


def cmd_stop(args):
    if is_solo(os.path.realpath(args.plan)):
        return stop_solo(args, os.path.realpath(args.plan))
    plan, _ = load(args.plan)
    commands = [found for found in (None if is_live(plan) else holder_of(plan), split_at_work(plan)) if found]
    if commands and not is_live(plan):
        return stop_commands(args, plan, commands)
    mode = 'now' if args.now else 'graceful'
    done = run_command(args, 'stop', 'stop', mode, lambda v: 'stopping the run now' if args.now else
                       'stopping the run once running tasks are done')
    for command in commands if args.now else []:
        end_command(command)
    return done


# ------------------------------------------------------------------------------------ requests

REQUESTS = 'control.requests'
DIFFICULTIES = ('low', 'medium', 'high')


def clean_spec(spec, what):
    if not spec or re.search(r'[\s\x00-\x1f\x7f,]', spec) or spec in ('-', 'UNASSIGNED') or spec.startswith('-'):
        raise Invalid(f'{what} must be one explicit spec such as sol:high:codex')
    return spec


def check_row(plan, rows, task):
    """The checks `plan` would need before a row may join a live run; Invalid otherwise."""
    if not valid_task_id(task):
        raise Invalid(f'invalid task id: {task!r}')
    found = [row for row in rows if row[0] == task]
    if not found:
        raise Invalid(f'task {task!r} is not in tasks.tsv')
    if len(found) > 1:
        raise Invalid(f'task {task!r} appears more than once in tasks.tsv')
    row = found[0]
    if len(row) != 7:
        raise Invalid(f'task {task!r}: tasks.tsv rows need 7 tab-separated columns, this one has {len(row)}')
    _, deps, difficulty, files, dwarf, qa, _ = row
    if difficulty not in DIFFICULTIES:
        raise Invalid(f'task {task!r}: difficulty must be low, medium or high')
    ids = {r[0] for r in rows}
    wanted = [d for d in deps.split(',') if d and d != '-']
    missing = [d for d in wanted if d not in ids]
    if missing:
        raise Invalid(f'task {task!r} depends on unknown task(s): {", ".join(missing)}')
    graph = {r[0]: [d for d in (r[1].split(',') if len(r) > 1 else []) if d and d != '-'] for r in rows}
    state = {}

    def cyclic(node):
        state[node] = 1
        for dep in graph.get(node, []):
            if state.get(dep) == 1 or (dep not in state and dep in graph and cyclic(dep)):
                return True
        state[node] = 2
        return False

    if cyclic(task):
        raise Invalid(f'task {task!r}: its dependencies form a cycle')
    if not files.strip() or files.strip() == '-':
        raise Invalid(f'task {task!r}: the files column is empty')
    clean_spec(dwarf, f'task {task!r}: the dwarf column')
    clean_spec(qa, f'task {task!r}: the qa column')
    prompt = read_file(plan, f'tasks/{task}/prompt.md', strict=True)
    if not (prompt or '').strip():
        raise Invalid(f'task {task!r}: tasks/{task}/prompt.md is missing or empty')
    return dwarf, qa


def brief_changed(plan, task):
    """#220: whether tasks/<task>/prompt.md or approach.md differs from what its last attempt was given
    (prompt.dispatched, approach.dispatched), or None when no attempt recorded that."""
    root = Path(plan) / 'tasks' / task
    if not (root / 'prompt.dispatched').is_file():
        return None
    for name in ('prompt', 'approach'):
        given = root / (name + '.dispatched')
        if not given.is_file():
            continue
        try:
            now = (root / (name + '.md')).read_bytes() if (root / (name + '.md')).is_file() else b''
            if given.read_bytes() != now:
                return True
        except OSError:
            return None
    return False


WAIT_S = 30        # how long --wait looks for what the run made of a request


def await_turn(plan):
    """--wait before a request: a run that gets ready or is at its checks holds the plan, and has no scheduler to take one.
    Either ends soon, or the person is told what to do."""
    end = time.monotonic() + WAIT_S
    while not is_live(plan) and (holder := holder_of(plan)):
        if time.monotonic() >= end:
            raise Refused(f'{held_by(holder)} is at work on the plan and takes no request now. Try again once it is done, '
                          f'or end it: forge control stop {plan} --now')
        time.sleep(0.05)


def outcome_of(plan, name):
    """What the live run made of the request `name`: (applied or refused, the reason), or None when it did not come to it
    in WAIT_S seconds. It logs the outcome first and removes the request then."""
    end = time.monotonic() + WAIT_S
    while True:
        live = is_live(plan)
        if read_file(plan, f'{REQUESTS}/{name}') is None:
            for line in reversed((read_file(plan, 'control.log', tail=READ_MAX) or '').splitlines()):
                try:
                    entry = json.loads(line)
                except ValueError:
                    continue
                if isinstance(entry, dict) and entry.get('request') == name and entry.get('outcome'):
                    return entry['outcome'], entry.get('reason')
            return None
        if not live:
            return 'refused', 'the run ended before it came to it'
        if time.monotonic() >= end:
            return None
        time.sleep(0.05)


def queue(args, plan, verb, task, dwarf, decision=None, accept_reason=None, answer=None, subtasks=None):
    """Write the request under the control lock, live only; log it with its id. With --wait, say what came of it.
    decision: a retry's (--decide choice or None, reason, approved) for a NEEDS_DECISION task.
    accept_reason: an accept's reason; it is given with --approved (#138).
    answer: a NEEDS_INPUT task's answer (#147); the log records that there was one, never the text.
    subtasks: a split's checked subtasks (#153), as the name of the file they are stored in under the task."""
    with control_lock(plan):
        probe(plan, 'control.log')
        if not is_live(plan):   # retry and accept come here only while one was: it ended meanwhile
            raise Refused(f'{verb} needs a live run (no live scheduler for this plan)'
                          + ('' if verb == 'add' else ': the run ended just now, so try again'))
        if verb == 'retry':
            refuse_task(plan, task)
        name = f'{time.time_ns()}-{os.getpid()}.json'
        request = dict(verb=verb, task=task, dwarf=dwarf, at=time.time(), actor=args.actor)
        if decision:
            request.update(decide=decision[0], reason=decision[1], approved=True)
        if subtasks:
            request['subtasks'] = subtasks
        extra = {}
        if accept_reason is not None:
            request.update(reason=accept_reason, approved=True)
            extra['reason'] = accept_reason
        if answer is not None:
            request['answer'] = answer
            extra['answer_chars'] = len(answer)
        if decision:
            extra['brief_changed'] = brief_changed(plan, task)
        body = json.dumps(request) + '\n'
        if len(body.encode('utf-8')) > REQUEST_MAX:
            raise Refused(f'the answer does not fit in a request ({len(body.encode("utf-8"))} bytes, the scheduler reads '
                          f'at most {REQUEST_MAX}): shorten it')
        write_atomic(plan, f'{REQUESTS}/{name}', body)
        audit(plan, args.actor, verb, task, None,
              'answer' if answer is not None else dwarf or (decision[0] if decision else None), None, request=name, **extra)
    outcome, why = (outcome_of(plan, name) if args.wait else None) or (None, None)
    if outcome == 'refused':
        raise Refused(f'the run refused it: {why}')
    if args.json:
        json.dump(dict(queued=True, request=name, **({'outcome': outcome} if args.wait else {})), sys.stdout)
        sys.stdout.write('\n')
        return 0
    what = f'{verb} of task {task}' + (f' on {dwarf}' if dwarf else '') + (' with an answer' if answer is not None else '')
    if outcome:
        print(f'the run took it: {what}')
    else:
        print(f'queued {what} (request {name}); '
              'the scheduler applies or refuses it at its next pass and logs the outcome in control.log')
    return 0


DECISION = re.compile(r'retry=(?:[1-9]|1[0-9]|20)|threshold=P[0-3]|files\+=[^\s,]+(?:,[^\s,]+)*')
FILES_ADD = 'files+='


def files_paths(decide):
    """#199: the paths of a `files+=<path>[,<path>]` decision, normalized, or Invalid. Repo-relative paths
    only: no absolute path, no `..`, no `.forge`, at most 20."""
    paths = []
    for raw in decide[len(FILES_ADD):].split(','):
        path = posixpath.normpath(raw)
        if raw.startswith('/') or path in ('.', '..') or path.startswith('../') or '\0' in raw \
                or any(c.isspace() for c in raw) or path == '.forge' or path.startswith('.forge/'):
            raise Invalid(f'--decide files+=: {raw!r} is not a path inside the repository')
        if path not in paths:
            paths.append(path)
    if not paths or len(paths) > 20:
        raise Invalid('--decide files+= takes 1 to 20 paths, comma-separated')
    return paths


def files_add(plan, task, decide, reason, check=False):
    """#199: add paths to a stopped task's files in tasks.tsv, the simplest plan choice for reason `plan`, on a live
    run or not. Refused (nothing written) when another task declares a path, or the task already owns every one.
    No path any task declares means no new overlap: the waves `plan` computed stay valid. With check, only checks.
    Logs `files-added` in control.log (the paths, the files before, the reason). Returns the new files column."""
    paths, mine_in = files_paths(decide), forge_repos.own(plan, task)
    for path in paths:
        where, _inside = forge_repos.locate(plan, task, path)
        if where and where != mine_in:
            raise Refused(f'{path} is in {where}, and task {task} changes {mine_in}: a task changes one repository. Another task has to '
                          'make that change')
    schedule = schedule_module()
    for _ in range(5):
        text = read_file(plan, 'tasks.tsv', strict=True) or ''
        lines = text.splitlines()
        rows = [line.split('\t') for line in lines if line.strip() and not line.startswith('#')]
        mine = next((row for row in rows if row[0] == task), None)
        if mine is None or len(mine) < 7:
            raise Invalid(f'task {task!r} is not in this plan')
        for row in rows:
            if row[0] != task and len(row) > 3 and forge_repos.own(plan, row[0]) == mine_in:
                owned = [path for path in paths if schedule.overlap(path, row[3])]
                if owned:
                    raise Refused(f'{", ".join(owned)} overlaps the files of task {row[0]} ({row[3]}): that is a real '
                                  f'ownership conflict and needs the plan (make {task} depend on {row[0]}, or merge the rows)')
        before = mine[3].strip()
        current = [] if before in ('', '-') else [f for f in before.split(',') if f]
        new = [path for path in paths if not any(schedule.overlap(path, f) for f in current)]
        if not new:
            raise Refused(f'task {task} already owns {", ".join(paths)}')
        files = ','.join(current + new)
        if check:
            return files
        out = []
        for line in lines:
            cells = line.split('\t')
            if not line.startswith('#') and cells[0] == task:
                cells[3] = files
                line = '\t'.join(cells)
            out.append(line)
        if read_file(plan, 'tasks.tsv', strict=True) != text:
            continue
        write_atomic(plan, 'tasks.tsv', '\n'.join(out) + '\n')
        audit(plan, 'scheduler', 'files-added', task, 'files', ','.join(new), before or '-', reason=reason)
        return files
    raise Refused('tasks.tsv kept changing under the change; try again')


SPLIT = re.compile(r'split(?:=keep|=fresh)?')   # a split into subtasks (#153): not only for a NEEDS_DECISION task
DECIDE_TAKES = ('--decide takes retry=N (1 to 20), threshold=P0|P1|P2|P3, files+=PATH[,PATH] (paths no task declares), '
                'or split | split=fresh with --subtasks FILE')


def decision_of(plan, args, dwarf):
    """The decision a retry carries, (choice or None, reason, True), or None for a plain retry.
    A NEEDS_DECISION task is resumed only by a decision: --decide or --dwarf, with --reason and
    --approved. --decide is for no other task."""
    status = task_status(plan, args.task, strict=True)
    if args.decide is not None and SPLIT.fullmatch(args.decide):
        if dwarf is not None:
            raise Invalid("--decide split does not take --dwarf: the subtasks are routed with the plan's pools")
        if status in forge_decompose.NOT_SPLITTABLE or status == 'NEEDS_INPUT':
            raise Refused(f'task {args.task} is {status}: only a task that has not passed, is not running and is not '
                          'waiting for an answer can be split')
        if forge_decompose.is_split(plan, args.task):
            raise Refused(f'task {args.task} is already split into subtasks ({forge_decompose.sub_dir(plan, args.task)}): '
                          'they are kept, never made twice')
        if not args.subtasks:
            raise Invalid('--decide split needs --subtasks FILE: the subtasks, as a forge-plan block or its JSON '
                          '(forge-planner.py node-prompt describes it). To ask a planner instead, with no run live: '
                          f'forge-parallel.sh retry {plan} {args.task} --decide split --planner SPEC --reason TEXT --approved')
        return args.decide, decision_words(args), True
    if args.subtasks:
        raise Invalid('--subtasks goes with --decide split')
    if status != 'NEEDS_DECISION':
        if args.decide is not None:
            hint = ' (retry without --decide)' if status in (
                'FAIL', 'UNKNOWN', 'ERROR', 'TIMEOUT', 'INTERRUPTED', 'INVALIDATED', 'CONFLICT',
            ) else ''
            raise Refused(f'task {args.task} is {status}, not waiting for a decision: --decide only decides a NEEDS_DECISION task{hint}')
        return None
    if args.decide is None and dwarf is None:
        head = ' '.join(line.strip() for line in (read_file(plan, f'tasks/{args.task}/decision.md') or '').splitlines()[:3]
                        if line.strip())
        raise Refused(f'task {args.task} is waiting for your decision, and only a decision resumes it: {head or "see decision.md"} '
                      '(retry --decide retry=N | threshold=Pn | split, or --dwarf SPEC, each with --reason TEXT --approved)')
    if args.decide is not None and not DECISION.fullmatch(args.decide):
        raise Invalid(DECIDE_TAKES)
    if args.decide is not None and args.decide.startswith(FILES_ADD):
        # #199: checked now, so a path another task declares is refused with nothing queued. The scheduler writes
        # the row when it applies the request, and checks again.
        files_add(plan, args.task, args.decide, decision_words(args), check=True)
    return args.decide, decision_words(args), True


def decision_words(args):
    """The reason of a decision, on one line. A decision needs it, and --approved."""
    reason = re.sub(r'\s+', ' ', args.reason or '').strip()
    if not reason:
        raise Invalid('a decision needs --reason TEXT: it is recorded with the task')
    if not args.approved:
        raise Invalid('a decision needs --approved: it resumes a task forge stopped, and is only given on the user\'s instruction')
    return reason


def forge_script(name):
    script = os.path.join(SKILL, 'scripts', name)
    return forge_proc.bash_cmd(script) if forge_proc.IS_WINDOWS else ['bash', script]


def passed_through(args, command, env=None):
    """Run a forge command for this call. With --json, stdout is the JSON: the command's own words go to stderr."""
    if args.json:
        done = subprocess.run(command, stdin=subprocess.DEVNULL, capture_output=True, text=True, env=env)
        sys.stderr.write(done.stdout + done.stderr)
    else:
        done = subprocess.run(command, stdin=subprocess.DEVNULL, env=env)
    return done.returncode


def retry_split(args, plan, decision):
    """A split into subtasks (#153). Live: the subtasks are checked now and stored beside the task, and the
    request names that file; the scheduler makes the sub-plan and runs it. Not live: the split is made
    now, as `forge-parallel.sh retry --decide split --no-dispatch` does, and the next `run` runs it."""
    if not os.path.isfile(args.subtasks):
        raise Invalid(f'--subtasks {args.subtasks}: not a readable file')
    if not is_live(plan):
        rc = passed_through(args, forge_script('forge-parallel.sh') + [
            'retry', plan, args.task, '--decide', decision[0], '--subtasks', args.subtasks,
            '--reason', decision[1], '--approved', '--no-dispatch'])
        if rc == 0 and args.json:
            json.dump(dict(queued=False, prepared=True, split=True), sys.stdout)
            sys.stdout.write('\n')
        elif rc == 0:
            print(f'no run is live: task {args.task} is split; '
                  + goes_on_by(plan, f'the next `forge-parallel.sh run {plan}` runs its subtasks'))
        return rc
    name = f'split.request.{time.time_ns()}-{os.getpid()}.json'
    stored = os.path.join(plan, 'tasks', args.task, name)
    checked = subprocess.run([sys.executable, os.path.join(SKILL, 'scripts', 'forge-planner.py'), 'node-parse', '--plan', plan,
                              '--task', args.task, '--reply', args.subtasks, '--out', stored],
                             stdin=subprocess.DEVNULL, capture_output=True, text=True)
    if checked.returncode != 0:
        raise Refused((checked.stdout + checked.stderr).strip() or 'the subtasks were refused')
    try:
        proposal = json.loads(Path(stored).read_text(encoding='utf-8'))
        forge_decompose.check_split(plan, args.task, proposal.get('tasks'))
    except forge_decompose.Atomic:
        with contextlib.suppress(OSError):
            os.unlink(stored)
        raise Refused('the subtasks are one task, not a split: a split has at least two')
    except forge_decompose.Bounded as limit:
        with contextlib.suppress(OSError):
            os.unlink(stored)
        raise Refused(f'{limit}. {forge_decompose.describe(forge_decompose.limits(plan))}')
    except (OSError, ValueError, forge_decompose.Invalid) as error:
        with contextlib.suppress(OSError):
            os.unlink(stored)
        raise Refused(f'the subtasks were refused: {error}')
    try:
        return queue(args, plan, 'retry', args.task, None, decision, subtasks=name)
    except BaseException:
        with contextlib.suppress(OSError):
            os.unlink(stored)
        raise


ANSWER_MAX = 8000          # characters; the scheduler reads the same limit
REQUEST_MAX = 64 * 1024    # bytes of one request file; the scheduler ignores a larger one
ANSWER_READ = ANSWER_MAX * 4 + 1024  # bytes; one more means the file continues past the read


def read_capped(handle):
    """Up to ANSWER_READ bytes, and whether at least one byte follows."""
    data = handle.read(ANSWER_READ)
    extra = handle.read(1) if len(data) == ANSWER_READ else b''
    return data, extra


def answer_file_text(path):
    """The answer file's text. A file that continues past the read is over the character limit:
    a prefix of only whitespace is not an empty answer, and a character split by the read is not bad UTF-8."""
    try:
        if path == '-':
            data, extra = read_capped(sys.stdin.buffer)
        else:
            with open(path, 'rb') as handle:
                data, extra = read_capped(handle)
    except OSError as error:
        raise Invalid(f'--answer-file {path}: {error.strerror or error}')
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError as error:
        if extra and error.reason == 'unexpected end of data':
            raise Invalid(f'the answer is limited to {ANSWER_MAX} characters')
        raise Invalid('the answer is not valid UTF-8 text')
    if extra and not text.strip():
        raise Invalid(f'the answer is limited to {ANSWER_MAX} characters')
    return text


def answer_of(args):
    """The answer --answer or --answer-file gives (stripped), None when neither is given."""
    if args.answer is None and args.answer_file is None:
        return None
    if args.answer is not None and args.answer_file is not None:
        raise Invalid('give --answer or --answer-file, not both')
    if args.dwarf is not None or args.decide is not None:
        raise Invalid('--answer answers a NEEDS_INPUT task and is not combined with --dwarf or --decide')
    if args.reason is not None or args.approved:
        raise Invalid('--answer answers a NEEDS_INPUT task and is not combined with --reason or --approved')
    text = args.answer
    if args.answer_file is not None:
        text = answer_file_text(args.answer_file)
    text = text.strip()
    if not text:
        raise Invalid('the answer is empty')
    if '\0' in text:
        raise Invalid('the answer contains a NUL byte')
    if len(text) > ANSWER_MAX:
        raise Invalid(f'the answer is limited to {ANSWER_MAX} characters')
    return text


STEER_MAX = 8000            # characters of one message for the next attempt (#134)
STEER_QUEUE = 20           # messages waiting at once for one task
STEER_FILE = 'steer.jsonl'
STEER_LIVE = 'steer.live'           # live steering (#252): the running attempt's feeder, while it takes messages
STEER_INBOX = 'steer.inbox.jsonl'   # messages for that running attempt, until the feeder sends them
STEER_POLL = 0.5                    # seconds between the feeder's looks at the inbox and the log


def steer_text(args):
    """The message --file or TEXT gives (stripped), checked as an answer is."""
    if (args.text is None) == (args.file is None):
        raise Invalid('give the message as TEXT or with --file FILE (- for stdin), not both')
    return steer_message(args.text, args.file)


def steer_message(text, path):
    """One message for an implementer, given as text or in a file (stripped), checked as an answer is."""
    if path is not None:
        text = answer_file_text(path)
    text = text.strip()
    if not text:
        raise Invalid('the message is empty')
    if '\0' in text:
        raise Invalid('the message contains a NUL byte')
    if len(text) > STEER_MAX:
        raise Invalid(f'the message is limited to {STEER_MAX} characters')
    return text


def steer_entries(plan, rel):
    """The JSON lines of a steer file; a line that does not parse is skipped."""
    out = []
    for line in (read_file(plan, rel, strict=True) or '').splitlines():
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if isinstance(entry, dict) and isinstance(entry.get('text'), str):
            out.append(entry)
    return out


def steer_digest(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def cmd_steer(args):
    """Queue a message for a task's next implementer attempt (#134): stored in tasks/<id>/steer.jsonl, given to
    the next dispatch of that task, whatever starts it, and logged without its text. It starts nothing."""
    plan, rows = load(args.plan)
    require_task(rows, args.task)
    text = steer_text(args)
    if args.now:
        return steer_now(args, plan, text)
    waiting = steer_queue(args, plan, text)
    live = is_live(plan)
    if args.json:
        json.dump(dict(ok=True, queued=True, task=args.task, waiting=waiting, live=live, chars=len(text)), sys.stdout,
                  indent=2)
        sys.stdout.write('\n')
    else:
        print(f'queued a message for task {args.task}\'s next attempt ({waiting} waiting); it starts nothing: '
              + ('the run gives it at the task\'s next dispatch' if live else
                 'the next run, retry or resume of the task gives it'))
    return 0


def steer_queue(args, plan, text):
    """Puts text among the messages for the task's next implementer attempt, and answers how many wait."""
    rel = f'tasks/{args.task}/{STEER_FILE}'
    with control_lock(plan):
        probe(plan, 'control.log')
        refuse_task(plan, args.task)
        if len(steer_entries(plan, rel)) >= STEER_QUEUE:
            raise Refused(f'task {args.task} already has {STEER_QUEUE} messages waiting for its next attempt')
        entry = dict(at=time.time(), actor=args.actor, text=text, sha256=steer_digest(text), chars=len(text))
        append_line(plan, rel, json.dumps(entry) + '\n')
        waiting = len(steer_entries(plan, rel))
        audit(plan, args.actor, 'steer', args.task, 'steer', 'queued', None, steer_chars=len(text),
              sha256=entry['sha256'], waiting=waiting)
    return waiting


def steer_feeder(plan, task):
    """The live feeder of the task's running attempt, {attempt, pid, harness, at}, or None when none takes
    messages: no steer.live, or its process is gone (a dispatch killed before it cleaned up)."""
    try:
        live = json.loads(read_file(plan, f'tasks/{task}/{STEER_LIVE}', strict=True) or '')
        pid = int(live['pid'])
    except (ValueError, KeyError, TypeError):
        return None
    return live if forge_proc.pid_alive(pid) else None


def steer_now(args, plan, text):
    """--now (#252): the message goes to the running attempt's live feeder, which sends it to the implementer at
    its next tool boundary. Refused when the task's implementer is not running live: nothing is queued instead."""
    rel = f'tasks/{args.task}/{STEER_INBOX}'
    with control_lock(plan):
        probe(plan, 'control.log')
        refuse_task(plan, args.task)
        live = steer_feeder(plan, args.task)
        if live is None:
            raise Refused(f'task {args.task} has no implementer running with live steering (only a claude or '
                          'openclaude implementer runs live); queue the message for its next attempt instead '
                          '(drop --now)')
        if len(steer_entries(plan, rel)) >= STEER_QUEUE:
            raise Refused(f'task {args.task} already has {STEER_QUEUE} messages waiting to be sent')
        entry = dict(at=time.time(), actor=args.actor, text=text, sha256=steer_digest(text), chars=len(text))
        append_line(plan, rel, json.dumps(entry) + '\n')
        waiting = len(steer_entries(plan, rel))
        attempt = live.get('attempt')
        audit(plan, args.actor, 'steer', args.task, 'steer', 'live', None, steer_chars=len(text),
              sha256=entry['sha256'], waiting=waiting, attempt=attempt)
    if args.json:
        json.dump(dict(ok=True, queued=False, sent=True, task=args.task, attempt=attempt, waiting=waiting, live=True,
                       chars=len(text)), sys.stdout, indent=2)
        sys.stdout.write('\n')
    else:
        print(f'sending a message to task {args.task}\'s running implementer (attempt {attempt}); it arrives at '
              'the next tool call. If the attempt ends first, it waits for the next attempt.')
    return 0


def steer_requeue(plan, task, actor):
    """Moves the inbox's unsent messages back to the queue for the next attempt; how many moved. Under the
    control lock."""
    inbox = f'tasks/{task}/{STEER_INBOX}'
    entries = steer_entries(plan, inbox)
    if entries:
        probe(plan, 'control.log')
        for entry in entries:
            append_line(plan, f'tasks/{task}/{STEER_FILE}', json.dumps(entry) + '\n')
        remove_safe(plan, inbox)
        audit(plan, actor, 'steer-requeued', task, 'steer', str(len(entries)), None,
              sha256=[e.get('sha256') for e in entries])
    return len(entries)


def cmd_steer_take(args):
    """forge-parallel.sh, as an implementer attempt starts: move the waiting messages to steered.<attempt>.jsonl
    (appended, so a re-dispatch of the same attempt keeps them) and log the delivery. Prints how many moved."""
    plan, rows = load(args.plan)
    require_task(rows, args.task)
    if not re.fullmatch(r'[1-9][0-9]{0,5}', args.attempt):
        raise Invalid('attempt must be a positive integer')
    rel, dest = f'tasks/{args.task}/{STEER_FILE}', f'tasks/{args.task}/steered.{args.attempt}.jsonl'
    with control_lock(plan):
        # What an earlier attempt's feeder left behind when its dispatch was killed: never sent, so still waiting.
        if steer_feeder(plan, args.task) is None:
            remove_safe(plan, f'tasks/{args.task}/{STEER_LIVE}')
            steer_requeue(plan, args.task, 'scheduler')
        entries = steer_entries(plan, rel)
        if entries:
            probe(plan, 'control.log')
            for entry in entries:
                append_line(plan, dest, json.dumps(entry) + '\n')
            remove_safe(plan, rel)
            audit(plan, 'scheduler', 'steer-delivered', args.task, 'steer', str(len(entries)), None,
                  attempt=int(args.attempt), sha256=[e.get('sha256') for e in entries])
    print(len(entries))
    return 0


class _Turns:
    """Reads a claude/openclaude stream-json log as it grows: whether the model has ended its turn, i.e. the last
    event is a `result` with only background-task events after it (forge-runtime.py's settled_result)."""

    def __init__(self, path):
        self.path, self.offset, self.rest, self.ended = path, 0, b'', False

    def poll(self):
        try:
            with open(self.path, 'rb') as handle:
                handle.seek(self.offset)
                chunk = handle.read()
        except OSError:
            return self.ended
        self.offset += len(chunk)
        *lines, self.rest = (self.rest + chunk).split(b'\n')
        for line in lines:
            try:
                event = json.loads(line)
            except ValueError:
                continue
            if not isinstance(event, dict):
                continue
            if event.get('type') == 'result':
                self.ended = True
            elif not (event.get('type') == 'system' and event.get('subtype') in _runtime().BACKGROUND_EVENTS):
                self.ended = False
        return self.ended


def _runtime():
    import forge_runtime
    return forge_runtime


def user_message(text):
    """One stream-json input line: a user message, as claude and openclaude take it on --input-format stream-json."""
    return (json.dumps(dict(type='user', message=dict(role='user', content=[dict(type='text', text=text)])))
            + '\n').encode('utf-8')


def cmd_steer_feed(args):
    """forge-dispatch.sh, as the stdin of a live claude/openclaude implementer (#252): sends the prompt as the first
    user message, then each message `steer --now` puts in the inbox, until the model ends its turn, the harness is
    gone or the dispatch says stop. Delivered messages join steered.<attempt>.jsonl (mode live). Its stdout is the
    harness's stdin, so it writes nothing else there."""
    plan, rows = load(args.plan)
    require_task(rows, args.task)
    if not re.fullmatch(r'[1-9][0-9]{0,5}', args.attempt):
        raise Invalid('attempt must be a positive integer')
    task, attempt = args.task, int(args.attempt)
    if args.pidfile:
        with contextlib.suppress(OSError):
            Path(args.pidfile).write_text(f'{os.getpid()}\n')
    out = sys.stdout.buffer
    parent = os.getppid()           # the harness: the dispatch execs it with this process as its stdin
    turns = _Turns(args.log)
    with open(args.prompt_file, 'rb') as handle:
        prompt = handle.read().decode('utf-8', errors='replace')

    def gone():
        return os.getppid() != parent or bool(args.stop and os.path.exists(args.stop))

    try:
        out.write(user_message(prompt))   # first, so nothing below can keep the task from its implementer
        out.flush()
    except (BrokenPipeError, ConnectionResetError):
        return 0
    close = True
    try:
        with control_lock(plan):
            write_atomic(plan, f'tasks/{task}/{STEER_LIVE}', json.dumps(dict(
                attempt=attempt, pid=os.getpid(), harness=args.harness, at=time.time())) + '\n')
        while True:
            time.sleep(STEER_POLL)
            if gone() or turns.poll():
                break
            if probe(plan, f'tasks/{task}/{STEER_INBOX}'):
                steer_send(plan, task, attempt, out)
    except (BrokenPipeError, ConnectionResetError):
        pass                        # the harness closed its input: it is ending
    except (Invalid, Refused, OSError) as error:
        # Live steering stops; the implementer does not. Its input stays open, as a close mid-turn could end it.
        print(f'forge control: live steering of task {task} stopped: {error}', file=sys.stderr)
        close = False
    finally:
        with contextlib.suppress(Invalid, Refused, OSError):
            steer_close(plan, task, os.getpid())
    while not close and not gone():
        time.sleep(STEER_POLL)
    with contextlib.suppress(OSError):
        out.close()
    if args.pidfile:                # the dispatch waits for this process while the file is there
        with contextlib.suppress(OSError):
            os.unlink(args.pidfile)
    return 0


def steer_send(plan, task, attempt, out):
    """Sends the inbox's messages to the implementer and records them as this attempt's (mode live)."""
    with control_lock(plan):
        entries = steer_entries(plan, f'tasks/{task}/{STEER_INBOX}')
        if not entries:
            return
        probe(plan, 'control.log')
        for entry in entries:
            out.write(user_message(entry['text']))
        out.flush()                 # a closed input raises here, before anything is recorded as sent
        now = time.time()
        for entry in entries:
            append_line(plan, f'tasks/{task}/steered.{attempt}.jsonl',
                        json.dumps(dict(entry, mode='live', sent_at=now)) + '\n')
        remove_safe(plan, f'tasks/{task}/{STEER_INBOX}')
        audit(plan, 'scheduler', 'steer-sent', task, 'steer', str(len(entries)), None, attempt=attempt,
              sha256=[e.get('sha256') for e in entries])


def steer_close(plan, task, pid=None):
    """Ends live steering of the task's attempt: removes steer.live (only the given feeder's, when pid is set)
    and moves unsent messages back to the queue. Prints nothing; how many went back."""
    with control_lock(plan):
        try:
            current = json.loads(read_file(plan, f'tasks/{task}/{STEER_LIVE}') or '').get('pid')
        except (ValueError, AttributeError):
            current = None
        if pid is None or current in (None, pid):
            remove_safe(plan, f'tasks/{task}/{STEER_LIVE}')
        return steer_requeue(plan, task, 'scheduler')


def cmd_steer_close(args):
    """forge-dispatch.sh, once a live implementer has ended: whatever the feeder left (it may have been killed)."""
    plan, rows = load(args.plan)
    require_task(rows, args.task)
    print(steer_close(plan, args.task))
    return 0


def done_now(args, plan, verb, value, **extra):
    """The change-log line of a retry or an accept made with no run live. It is done already, so it names no
    request and no outcome follows it."""
    try:
        with control_lock(plan):
            audit(plan, args.actor, verb, args.task, None, value, None, live=False, **extra)
    except (Refused, Invalid, OSError) as error:
        print(f'forge control: {verb} {args.task} is done, but control.log does not say so: {error}', file=sys.stderr)


def retry_prepared(args, plan, answer):
    """No scheduler is live: prepare the answered task for the next `run`, as `forge-parallel.sh retry
    --answer-file --no-dispatch` does, and pass its exit code through."""
    probe(plan, 'control.log')
    fd, tmp = tempfile.mkstemp(dir=plan, prefix='.answer-', suffix='.txt')   # 0600
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as handle:
            handle.write(answer + '\n')
        rc = passed_through(args, forge_script('forge-parallel.sh') + [
            'retry', plan, args.task, '--answer-file', tmp, '--no-dispatch'])
    finally:
        with contextlib.suppress(OSError):
            os.unlink(tmp)
    if rc == 0:
        done_now(args, plan, 'retry', 'answer', answer_chars=len(answer))
    if rc == 0 and args.json:
        json.dump(dict(queued=False, prepared=True), sys.stdout)
        sys.stdout.write('\n')
    elif rc == 0:
        print(f'no run is live: task {args.task} is prepared with your answer; '
              + goes_on_by(plan, f'the next `forge-parallel.sh run {plan}` dispatches it'))
    return rc


def retry_ready(args, plan, dwarf, decision):
    """No scheduler is live: prepare the retry for the next `run`, as `forge-parallel.sh retry --no-dispatch`
    does, and pass its exit code through. That command holds the plan lock, so a run that starts meanwhile
    is never changed under its feet."""
    probe(plan, 'control.log')
    command = ['retry', plan, args.task]
    if decision and decision[0]:
        command += ['--decide', decision[0]]
    if dwarf:
        command += ['--dwarf', dwarf]
    if decision:
        command += ['--reason', decision[1], '--approved']
    rc = passed_through(args, forge_script('forge-parallel.sh') + command + ['--no-dispatch'])
    if rc == 0:
        done_now(args, plan, 'retry', dwarf or (decision[0] if decision else None),
                 **({'reason': decision[1]} if decision else {}))
    if rc == 0 and args.json:
        json.dump(dict(queued=False, prepared=True), sys.stdout)
        sys.stdout.write('\n')
    elif rc == 0:
        print(f'no run is live: task {args.task} is prepared; '
              + goes_on_by(plan, f'forge handoff resume {shlex.quote(plan)} goes on with the run'))
    return rc


def retry_message(args):
    """What --steer or --steer-file says to the implementer of this retry, None when neither is given."""
    if args.steer is None and args.steer_file is None:
        return None
    if args.steer is not None and args.steer_file is not None:
        raise Invalid('give --steer or --steer-file, not both')
    if args.answer is not None or args.answer_file is not None:
        raise Invalid('--answer is what the implementer is told: it is not combined with --steer')
    return steer_message(args.steer, args.steer_file)


def cmd_retry(args):
    plan, rows = load(args.plan)
    require_task(rows, args.task)
    message = retry_message(args)
    answer = answer_of(args)
    if args.wait:
        await_turn(plan)
    if answer is not None:
        refuse_task(plan, args.task)
        status = task_status(plan, args.task, strict=True)
        if status != 'NEEDS_INPUT':
            raise Refused(f'task {args.task} is {status}, not waiting for an answer: --answer only answers a NEEDS_INPUT task')
        if not is_live(plan):
            return retry_prepared(args, plan, answer)
        return queue(args, plan, 'retry', args.task, None, answer=answer)
    dwarf = None
    if args.dwarf is not None:
        dwarf = clean_spec(args.dwarf, '--dwarf')
    refuse_task(plan, args.task)   # before the doctor: a MERGED task needs no model check
    decision = decision_of(plan, args, dwarf)
    if decision and decision[0] and SPLIT.fullmatch(decision[0]):
        return retry_split(args, plan, decision)
    live = is_live(plan)
    if not live and task_status(plan, args.task, strict=True) == 'NEEDS_INPUT':
        raise Refused(f'task {args.task} is waiting for your answer, and only an answer resumes it: '
                      f'forge control retry {plan} {args.task} --answer TEXT')
    if dwarf:
        doctor(dwarf)
    if message is not None:   # first: the attempt it is for reads the messages as it starts
        steer_queue(args, plan, message)
    if not live:
        return retry_ready(args, plan, dwarf, decision)
    return queue(args, plan, 'retry', args.task, dwarf, decision)


ACCEPTABLE = ('FAIL', 'UNKNOWN', 'NEEDS_INPUT', 'NEEDS_DECISION')   # what plain `accept` takes


def accept_now(args, plan, reason):
    """No scheduler is live: `forge-parallel.sh accept` itself, which holds the plan lock while it merges the
    work, with who asked for it. Its exit code is passed through."""
    probe(plan, 'control.log')
    command = forge_script('forge-parallel.sh') + ['accept', plan, args.task, '--reason', reason, '--approved']
    rc = passed_through(args, command, env=dict(os.environ, FORGE_ACCEPT_ACTOR=args.actor))
    if rc == 0:
        done_now(args, plan, 'accept', None, reason=reason)
    if rc == 0 and args.json:
        json.dump(dict(queued=False, accepted=True), sys.stdout)
        sys.stdout.write('\n')
    return rc


def cmd_accept(args):
    """Queue an accept into the live run (#138): the scheduler holds the plan lock that plain
    `forge-parallel.sh accept` needs, so it applies the request itself at its next pass. With no live run
    nothing holds that lock, and the work is accepted now."""
    plan, rows = load(args.plan)
    require_task(rows, args.task)
    refuse_task(plan, args.task)
    reason = re.sub(r'\s+', ' ', args.reason or '').strip()
    if not reason:
        raise Invalid('accept needs --reason TEXT: why this work is acceptable despite the reviewer, recorded with the work')
    if len(reason) > 2000:
        raise Invalid('--reason is limited to 2000 characters')
    if not args.approved:
        raise Invalid('accept needs --approved: it overrides the reviewer\'s verdict, and is only given on the user\'s instruction')
    if args.wait:
        await_turn(plan)
    status = task_status(plan, args.task, strict=True)
    if status not in ACCEPTABLE:
        raise Refused(f'task {args.task} is {status}: accept overrides a reviewer\'s verdict, so it takes a FAIL, '
                      'UNKNOWN, NEEDS_INPUT or NEEDS_DECISION task')
    if not is_live(plan):
        return accept_now(args, plan, reason)
    return queue(args, plan, 'accept', args.task, None, accept_reason=reason)


def cmd_done(args):
    """An external step's owner marks it done (#227). Written directly, under the control lock: the scheduler
    never touches a step past EXTERNAL, and it sees the merged marker at its next pass."""
    plan, rows = load(args.plan)
    task = args.task
    require_task(rows, task)
    row = next(r for r in rows if r[0] == task)
    if len(row) < 5 or row[4].strip() != forge_external.KIND:
        raise Refused(f'task {task} is not an external step (its dwarf cell is {row[4] if len(row) > 4 else "-"!r}); '
                      'only a row whose dwarf cell is `external` is marked done by hand')
    evidence = (args.evidence or '').strip()
    if not evidence or '\x00' in evidence or len(evidence) > forge_external.EVIDENCE_MAX:
        raise Invalid(f'--evidence needs 1 to {forge_external.EVIDENCE_MAX} characters: a URL, a path or what was '
                      'decided')
    by = (args.by or '').strip() or None
    if by is not None and (len(by) > 200 or re.search(r'[\x00-\x1f\x7f]', by)):
        raise Invalid('--by needs a short name on one line')
    with control_lock(plan):
        probe(plan, 'control.log')
        state = task_status(plan, task, strict=True)
        if state == 'MERGED':
            done = forge_external.record(plan, task) or {}
            raise Refused(f"external step {task} is already done ({forge_external.one_line(done.get('evidence') or '', 120)})")
        deps = [d for d in row[1].split(',') if d and d != '-']
        waiting = [f'{d} ({task_status(plan, d)})' for d in deps if task_status(plan, d) != 'MERGED']
        if waiting:
            raise Refused(f'external step {task} comes after {", ".join(waiting)}: it can be marked done once '
                          'those have merged')
        found = forge_external.info(plan, task)
        record = dict(evidence=evidence, by=by, actor=args.actor, owner=found['owner'], at=time.time(),
                      waited_since=found['since'])
        write_atomic(plan, f'tasks/{task}/{forge_external.RECORD}', json.dumps(record, indent=2) + '\n')
        write_atomic(plan, f'tasks/{task}/merged', '')
        audit(plan, args.actor, 'done', task, 'evidence', forge_external.one_line(evidence, 200), state)
    live = is_live(plan)
    applies = "at the live run's next pass" if live else 'at the next run'
    if args.json:
        json.dump(dict(ok=True, task=task, done=record, applies=applies), sys.stdout, indent=2)
        sys.stdout.write('\n')
    else:
        print(f'external step {task} is done; its dependents start {applies}'
              + ('' if live else f' (forge-parallel.sh run {shlex.quote(plan)})'))
    return 0


def cmd_add(args):
    plan, rows = load(args.plan)
    if any(r[0] == args.task and len(r) > 4 and r[4].strip() == forge_external.KIND for r in rows):
        raise Refused(f'task {args.task} is an external step: it joins a plan through `forge-parallel.sh plan`, '
                      'not a live add')
    dwarf, qa = check_row(plan, rows, args.task)
    if forge_repos.several(plan):
        try:
            forge_repos.check(plan)
        except forge_repos.Refused as error:
            raise Refused(str(error)) from error
    doctor(dwarf, 'dwarf')
    doctor(qa, 'qa')
    if args.wait:
        await_turn(plan)
    return queue(args, plan, 'add', args.task, None)


# ------------------------------------------------------------------------------------ show

def stamp(epoch):
    try:
        return time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(epoch))
    except (TypeError, ValueError, OverflowError, OSError):
        return '?'


def cmd_show(args):
    plan, rows = load(args.plan)
    controls = show(plan, rows)
    if args.json:
        json.dump(controls, sys.stdout, indent=2)
        sys.stdout.write('\n')
        return 0
    cell = lambda v: '-' if v is None else str(v)  # noqa: E731
    run = controls['run']
    print(f"{plan}  run {cell(controls['run_id'])}  live {'yes' if controls['live'] else 'no'}")
    if controls['removed']:
        print(f'read-only: {forge_legacy.removed_note()}')
    print('  ' + '  '.join(f"{k.replace('_', '-')} {cell(v)}" + (' (default)' if k == 'qa_threshold' and run['qa_threshold_source'] == 'default' else '')
                           for k, v in run.items() if k not in ('infra_paused', 'qa_threshold_source')))
    now = time.time()
    for p in run['infra_paused'] or []:
        tasks = ','.join(t for t in (p['tasks'] or []) if isinstance(t, str)) or '-'
        if p['exhausted']:
            when = 'waits used up'
        elif isinstance(p['until'], (int, float)):
            when = f"wait {cell(p['cycle'])} until {stamp(p['until'])}"
        else:
            when = 'waiting for running tasks to finish'
        # The reset, and a pause that waits on a person says so with the hint (#81).
        parts = [when] + [text for text in [forge_infra.reset_text(p['reset_at'], now)] if text]
        if p['needs_you']:
            parts.append('needs you' + (f": {p['hint']}" if isinstance(p['hint'], str) and p['hint'] else ''))
        print(f"  paused {p['scope']} ({forge_infra.label(p['class'])})  tasks {tasks}  " + '  '.join(parts))
    columns = ('task', 'status', 'dwarf', 'qa', 'threshold', 'budget', 'used', 'attempts', 'pin', 'stop', 'next')
    table = [columns]
    for task, t in controls['tasks'].items():
        status = f"{t['status']} ({t['infra']['cause']})" if t.get('infra') else t['status']
        # attempts used/cap (#69): 9/8, or 9/- for a plan with no cap. Text only: the JSON keeps its keys.
        used, cap = route_module().attempt_cap(Path(plan), task)
        attempts = f"{used}/{cell(cap)}"
        table.append((task, status, cell(t['dwarf']), cell(t['qa']), cell(t['qa_threshold']), cell(t['retry_budget']),
                      cell(t['retries_used']), attempts, cell(t['pin']), 'yes' if t['escalation_stop'] else '-',
                      cell(t['escalation_next'])))
    widths = [max(len(r[i]) for r in table) for i in range(len(columns))]
    for r in table:
        print('  ' + '  '.join(c.ljust(w) for c, w in zip(r, widths)).rstrip())
    if controls.get('agents'):
        print('agents and skills:')
        for line in skillset().table_lines(plan):
            print(line)
    tree = controls.get('decomposition')
    if tree:
        print('  decomposition limits: ' + forge_decompose.describe(tree['limits']) + (' (frozen)' if tree['limits'].get('frozen') else ''))
        drawn = forge_decompose.render(plan, split_only=True)
        if drawn:
            print('subtasks (each split task has a plan of its own; control a subtask there):')
            for line in drawn.splitlines():
                print('  ' + line)
            for node in tree['nodes']:
                if node['children']:
                    print(f"  {node['id']}: {forge_decompose.sub_dir(node['plan'], node['task'])}")
    if controls['log']:
        print('changes, newest first:')
        for e in controls['log']:
            scope = f" {e['task']}" if e.get('task') else ''
            was = '' if e.get('previous') is None else f" (was {e['previous']})"
            print(f"  {stamp(e.get('at'))}  {e.get('actor')}  {e.get('action')} {e.get('key')}{scope}"
                  f" = {cell(e.get('value'))}{was}")
    return 0


# ------------------------------------------------------------------------------------ entry point

def parser():
    top = argparse.ArgumentParser(prog='forge control', description="Show and change a plan's live controls.")
    sub = top.add_subparsers(dest='command', required=True,
                             metavar='{show,set,pin,unpin,agent,skills,retry,steer,accept,add,done,drain,resume,stop}')

    def common(p, mutator=True):
        p.add_argument('plan', metavar='PLAN_DIR', help="the plan dir (the one with tasks.tsv)")
        p.add_argument('--json', action='store_true', help='print JSON, for scripts and forge-ui')
        if mutator:
            p.add_argument('--actor', choices=('ui', 'cli'), default='cli', help='who is asking, for control.log (default cli)')

    p = sub.add_parser('show', help='every control, per-task overrides, pins and the change log')
    common(p, mutator=False)
    p.set_defaults(func=cmd_show)
    p = sub.add_parser('set', help='change a control', description='Keys: ' + ', '.join(KEYS) + '. '
                       'retry-budget, infra-retries and max-parallel change only while a run is live. '
                       'qa-threshold, retry-budget and summaries also take --task (value inherit drops the override; at run level, default drops the file and none means P3). '
                       'summaries on|off turns generated task summaries on or off; on for a finished run also starts them. '
                       'summaries-model SPEC changes the model they use (default drops the plan\'s own: before planning it '
                       'follows forge config set summaries.model, once planned it leaves none, so it is refused while '
                       'summaries are on; summaries on is refused while the plan has no model). '
                       'brief-model SPEC changes the model of brief change proposals the same way.')
    common(p)
    p.add_argument('key', choices=list(KEYS))
    p.add_argument('value')
    p.add_argument('--task', metavar='ID', help='change this task only (qa-threshold, retry-budget, summaries)')
    p.add_argument('--confirm', action='store_true', help="max-attempts only: the change is a person's decision")
    p.set_defaults(func=cmd_set)
    p = sub.add_parser('pin', help="set the model a task's next full retry uses")
    common(p)
    p.add_argument('task')
    p.add_argument('spec', help='a dwarf spec, e.g. sol:high:codex')
    p.set_defaults(func=cmd_pin)
    p = sub.add_parser('agent', help="the agent of a task's next attempt (none: without one; inherit: the plan's)")
    common(p)
    p.add_argument('task')
    p.add_argument('name', help='an agent from forge agents list, none, or inherit')
    p.add_argument('--role', choices=('dwarf', 'qa'), default='dwarf', help='dwarf (default) or qa')
    p.set_defaults(func=cmd_agent)
    p = sub.add_parser('agents', help='the agent of every not-started task of one difficulty tier, per role')
    common(p)
    p.add_argument('tier', help='low, medium or high')
    p.add_argument('--dwarf', metavar='NAME', help='an agent from forge agents list, none, or inherit')
    p.add_argument('--qa', metavar='NAME', help='an agent from forge agents list, none, or inherit')
    p.set_defaults(func=cmd_agents)
    p = sub.add_parser('skills', help="force (+S) or block (-S) skills for a task's next attempt; =S drops a line")
    common(p)
    p.add_argument('task')
    p.add_argument('items', nargs='*', metavar='+S|-S|=S')
    p.add_argument('--block', action='append', metavar='S', help='block S (the same as -S)')
    p.add_argument('--role', choices=('dwarf', 'qa'), help='only for this role (default: both)')
    p.add_argument('--clear', action='store_true', help="drop the task's lines for the role first")
    p.set_defaults(func=cmd_skills)
    p = sub.add_parser('extensions', help="give a task an extension of the dashboard app (+ID) or take one away (-ID)")
    common(p)
    p.add_argument('task')
    p.add_argument('items', nargs='*', metavar='+ID|-ID', help='an extension of this plan: forge run show lists them')
    p.add_argument('--block', action='append', default=[], metavar='ID', help='take one away (the same as -ID)')
    p.add_argument('--clear', action='store_true', help='take all of them away first')
    p.set_defaults(func=cmd_extensions)
    p = sub.add_parser('models', help='the dwarf and/or qa model of every not-started task of one difficulty tier')
    common(p)
    p.add_argument('tier', help='low, medium or high')
    p.add_argument('--dwarf', metavar='SPECS', help='one spec or a comma-separated pool (handed out in row order)')
    p.add_argument('--qa', metavar='SPECS', help='one spec or a comma-separated pool')
    p.set_defaults(func=cmd_models)
    p = sub.add_parser('unpin', help='drop a task pin')
    common(p)
    p.add_argument('task')
    p.set_defaults(func=cmd_unpin)
    wait = f'say what the live run made of the request, for up to {WAIT_S} seconds; exit 3 with its reason when it refused'
    p = sub.add_parser('retry', help='retry a stopped or failed task: queued into the live run, or prepared for the next one')
    common(p)
    p.add_argument('task')
    p.add_argument('--dwarf', metavar='SPEC', help='the implementer for this retry (an explicit escalation)')
    p.add_argument('--decide', metavar='CHOICE', help='decide a NEEDS_DECISION task: retry=N (1 to 20) or threshold=P0..P3; '
                   'or split | split=fresh, which splits any task that has not passed into subtasks')
    p.add_argument('--subtasks', metavar='FILE', help='with --decide split: the subtasks, a forge-plan block or its JSON')
    p.add_argument('--answer', metavar='TEXT', help="answer a NEEDS_INPUT task's question (1 to 8000 characters)")
    p.add_argument('--answer-file', metavar='FILE', help='the answer, read from FILE (- for stdin)')
    p.add_argument('--steer', metavar='TEXT', help=f'something to tell its implementer on this retry (1 to {STEER_MAX} '
                   'characters), as `steer` does')
    p.add_argument('--steer-file', metavar='FILE', help='that message, read from FILE (- for stdin)')
    p.add_argument('--reason', metavar='TEXT', help='why (a decision needs it)')
    p.add_argument('--approved', action='store_true', help='the decision is the user\'s (a decision needs it)')
    p.add_argument('--wait', action='store_true', help=wait)
    p.set_defaults(func=cmd_retry)
    p = sub.add_parser('steer', help="queue a message for a task's next implementer attempt (it starts nothing)")
    common(p)
    p.add_argument('task')
    p.add_argument('text', nargs='?', help=f'the message (1 to {STEER_MAX} characters)')
    p.add_argument('--file', metavar='FILE', help='the message, read from FILE (- for stdin)')
    p.add_argument('--now', action='store_true', help="send it to the task's running implementer instead, at its "
                   'next tool call (claude and openclaude implementers only; refused when none runs live)')
    p.set_defaults(func=cmd_steer)
    p = sub.add_parser('_steer-take')   # forge-parallel.sh only
    p.add_argument('plan')
    p.add_argument('task')
    p.add_argument('attempt')
    p.set_defaults(func=cmd_steer_take)
    p = sub.add_parser('_steer-feed')   # forge-dispatch.sh only
    p.add_argument('plan')
    p.add_argument('task')
    p.add_argument('attempt')
    p.add_argument('prompt_file')
    p.add_argument('log')
    p.add_argument('--harness', default='claude')
    p.add_argument('--stop', metavar='FILE', help='stop once this file exists')
    p.add_argument('--pidfile', metavar='FILE', help='write this process id here')
    p.set_defaults(func=cmd_steer_feed)
    p = sub.add_parser('_steer-close')   # forge-dispatch.sh only
    p.add_argument('plan')
    p.add_argument('task')
    p.set_defaults(func=cmd_steer_close)
    p = sub.add_parser('accept', help="accept the work of a task that failed or waits for you as it is, queued into the live run "
                       "or now: its findings become known issues and it merges (the user's decision only)")
    common(p)
    p.add_argument('task')
    p.add_argument('--reason', metavar='TEXT', required=False, help='why the work is acceptable despite the reviewer (required)')
    p.add_argument('--approved', action='store_true', help="the decision is the user's (required)")
    p.add_argument('--wait', action='store_true', help=wait)
    p.set_defaults(func=cmd_accept)
    p = sub.add_parser('add', help='queue a row added to tasks.tsv into the live run')
    common(p)
    p.add_argument('task')
    p.add_argument('--wait', action='store_true', help=wait)
    p.set_defaults(func=cmd_add)
    p = sub.add_parser('done', help='mark an external step done, with its evidence: its dependents start')
    common(p)
    p.add_argument('task')
    p.add_argument('--evidence', metavar='TEXT', required=True, help='a URL, a path or what was decided (required)')
    p.add_argument('--by', metavar='NAME', help='who did it (optional)')
    p.set_defaults(func=cmd_done)
    p = sub.add_parser('drain', help='start nothing new; running tasks finish and the scheduler waits while tasks remain (live only)')
    common(p)
    p.set_defaults(func=cmd_drain)
    p = sub.add_parser('resume', help='end a drain (live only)')
    common(p)
    p.set_defaults(func=cmd_resume)
    p = sub.add_parser('stop', help='end the run once running tasks finish, exit 130 without verifying unless every task merged (live only); '
                                    'with --now also a solo run')
    common(p)
    p.add_argument('--now', action='store_true', help='interrupt running tasks, as SIGTERM does')
    p.set_defaults(func=cmd_stop)
    return top


def skills_argv(argv):
    """`forge control skills PLAN TASK -docx`: a -S after the task is a skill to block, not an option. So is an extension's -ID.

    The options go last: Python 3.9's argparse takes no more of the items once an option stood before them (--clear +S)."""
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv or argv[0] not in ('skills', 'extensions'):
        return argv
    known = {'--role', '--json', '--actor', '--clear', '--block', '-h', '--help'}
    words, options, skip = [], [], False
    for item in argv:
        if skip:
            options.append(item)
            skip = False
        elif item in ('--role', '--actor', '--block'):
            options.append(item)
            skip = True
        elif item.startswith('-') and item.split('=', 1)[0] not in known and len(words) >= 3 and len(item) > 1:
            options.append('--block=' + item[1:])
        else:
            (options if item.startswith('-') else words).append(item)
    return words + options


def main(argv=None) -> int:
    args = parser().parse_args(skills_argv(argv))
    try:
        # A plan made with Fractal, which forge removed, can be shown and never changed: nothing runs it again.
        if args.func is not cmd_show and forge_legacy.was_fractal(args.plan):
            raise Refused(forge_legacy.refusal('this plan'))
        return args.func(args)
    except Invalid as error:
        print(f'forge control: {error}', file=sys.stderr)
        return 2
    except Refused as error:
        print(f'forge control: {error}', file=sys.stderr)
        return 3
    except OSError as error:
        print(f'forge control: {forge_sandbox.words(error, args.plan)}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
