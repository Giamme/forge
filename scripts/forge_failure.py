"""Why a model's call gave nothing: a sentence for a person, and what is known of it for a program. `forge run chat`
says it of an answer that did not come, `forge run show` of a planning that ended with no plan. Standard library
only.

What it reads is what forge-dispatch.sh leaves in the call's folder (<role>.resolved, <role>.infra and the log), and
of a planning also what `forge-parallel.sh auto` leaves there: plan.log, planner.refused, plan.sendback.md.
"""
from __future__ import annotations

import re
import time
from pathlib import Path

import forge_infra
import forge_posix

LOG_LINES, LOG_TEXT = 12, 2000      # of a log: lines and characters kept
WORDS = 400                         # characters of the line that says why
# What ended a call that has no exit code: nobody was left to write one.
GONE = 'the computer went to sleep or restarted, or something ended it'

_COLOURS = re.compile(r'\x1b\[[0-9;?]*[ -/]*[@-~]')
_SEE = re.compile(r' (\u2014 see |\(see )\S.*$')
_RECORD = re.compile(r'(role|alias|harness|model|effort|yolo|passthrough|timeout|timeout_source|result_grace|delivery'
                     r'|repo|run_dir|clamped|steer|images|skills|service_tier|agent|agent_mode)=')
_QUIET = ('{"', 'forge: Ripwire skipped', 'offline preflight passed')
_FORGE = re.compile(r'forge[\w-]*(\.\w+)?: ')
_BLOCK = re.compile(r'^[ \t]*```+[ \t]*forge-plan\b.*?(^[ \t]*```+[ \t]*$|\Z)', re.S | re.M)


def read_text(path, cap=1 << 20) -> str:
    """A file's text, or '' when it is not there."""
    try:
        with open(path, 'r', encoding='utf-8', errors='replace') as handle:
            return handle.read(cap)
    except OSError:
        return ''


def log_lines(text) -> list:
    """The lines of a log that a person can read: not forge's record of the model it picked, nor the harness's own
    JSON."""
    lines = (_COLOURS.sub('', line).strip() for line in re.split(r'[\r\n]+', text or ''))
    return [line for line in lines if line and not line.startswith(_QUIET) and not _RECORD.match(line)]


def why_of(lines) -> str:
    """The line of a log that says why a call failed: the harness's last error, else its last word, else forge's."""
    own = [line for line in lines if not line.startswith('forge: ')]
    told = [line for line in own if re.match(r'(fatal|\w*error)\b', line, re.I)]
    line = _SEE.sub('', (told or own or lines or [''])[-1])
    line = re.sub(r'^(forge|auto|fatal|error):\s*', '', re.sub(r'^forge:\s*', '', line), flags=re.I)[:WORDS]
    return line[:1].upper() + line[1:]


def forge_said(lines) -> str:
    """The last thing forge itself said in a log, or its last line."""
    return why_of([line for line in lines if _FORGE.match(line)][-1:] or lines)


def end_of(lines) -> str:
    return '\n'.join(lines[-LOG_LINES:])[-LOG_TEXT:]


def _told(text: str, **known) -> dict:
    """A failure, without what is not known of it."""
    return dict({k: v for k, v in known.items() if v or k == 'code'}, text=text)


def of_call(folder: Path, role: str, code: int, log: str, spec: str, limit=None) -> dict:
    """Why the call gave nothing: {text, code, harness?, model?, cause?, reset_at?, hint?, words?, log?}. code is
    forge-dispatch.sh's exit code, log what was printed, spec the model that was asked for, limit its seconds. cause is
    one of forge_infra.py, or `timeout`, `not_installed` (its harness) or `unknown_model`."""
    lines = log_lines(log)
    missing = re.search(r"harness '([\w-]+)' is not installed", log or '') if code == 3 else None
    # The record of the model it picked; the log has it too, and alone where the call was only a preflight.
    resolved = forge_infra.parse_stop(read_text(folder / f'{role}.resolved', 1 << 16) or log or '')
    harness = missing.group(1) if missing else resolved.get('harness') or ''
    who = forge_infra.name_of(harness) or 'The model'
    known = dict(code=code, harness=harness, model=resolved.get('model'), log=end_of(lines))
    if code == 8:
        infra = {'class': 'empty', 'harness': harness, **forge_infra.parse_stop(read_text(folder / f'{role}.infra', 1 << 14))}
        stop, cause = forge_infra.stop_of('', infra, [], time.time()), forge_infra.cause_of(infra['class'])
        text = forge_infra.sentence(cause, infra['harness'])
        # What forge says to do about a usage limit is about a run's pool of models: one call just takes another.
        known.update(cause=cause, reset_at=stop['reset_at'], hint=None if cause == 'usage_limit' else stop['hint'])
    elif code == 7:
        minutes = int(limit or resolved.get('timeout') or 0) // 60
        text = f'{who} was not done after {minutes} minutes, and forge stopped it.'
        known['cause'] = 'timeout'
    elif missing:
        text = f'{who} is not installed.'
        known['cause'] = 'not_installed'
    else:
        known['cause'] = 'unknown_model' if code == 2 else None
        text = {2: f'forge cannot use the model {spec}.', 3: f'{who} cannot run here.'}.get(code, f'{who} stopped with an error.')
        known['words'] = why_of(lines)
    return _told(text, **known)


def of_planning(plan: Path, code: int, log: str) -> dict:
    """Why `forge-parallel.sh auto` ended with no plan, in of_call's shape: code is auto's exit code, log its plan.log.
    cause can also be `no_plan` (the planner answered without one), `refused` (its plan has a mistake), `sent_back` (the
    plan gates sent it back twice), `unassigned` (tasks that no model is set for), `no_planner` (nothing names one),
    `not_git` (the folder is no repository), `not_yours` (it is another user's, and words is the command that has git read it
    all the same) and `no_commit` (the repository has none). said is what the planner answered instead of a plan, or what the
    gates want."""
    lines = log_lines(log)
    specs = re.findall(r'auto: (checking|dispatching) the planner \(([^)\s]*)\)', log or '')
    spec, asked = specs[-1][1] if specs else '', any(what == 'dispatching' for what, _ in specs)
    resolved = forge_infra.parse_stop(read_text(plan / 'planner.resolved', 1 << 16))
    who = forge_infra.name_of(resolved.get('harness')) or 'The planner'
    known = dict(code=code, harness=resolved.get('harness'), model=resolved.get('model'), log=end_of(lines))
    refused = read_text(plan / 'planner.refused', 1 << 14).strip().split('\n')[0]
    if code == 4 and refused:
        answer = read_text(plan / 'planner.last', 1 << 18)
        said = _BLOCK.sub('', answer).strip()[:LOG_TEXT]
        if refused == 'no forge-plan block in the reply':
            return _told(f'{who} answered without a plan.', cause='no_plan', said=said, **known)
        if refused.startswith('tasks must be a list') and refused.endswith('(0)'):
            return _told(f'{who} wrote a plan with no tasks in it.', cause='no_plan', said=said, **known)
        return _told(f'forge could not use the plan {who} wrote.', cause='refused', words=why_of([refused]), **known)
    if code == 4 and 'sent items back a second time' in (log or ''):
        wanted = read_text(plan / 'plan.sendback.md', 1 << 16).strip()[:LOG_TEXT]
        return _told(f'forge sent the plan back to {who} twice, and it still has gaps.', cause='sent_back', said=wanted, **known)
    unassigned = re.search(r'forge: (\d+) task\(s\) are UNASSIGNED', log or '')
    if unassigned:
        n = int(unassigned.group(1))
        return _told(f'No model is set for {n} of the tasks {who} planned.' if n > 1 else f'No model is set for one of the tasks {who} planned.',
                     cause='unassigned', **known)
    if asked and code in (4, 8):
        role_log = read_text(plan / 'planner.log', 1 << 22)
        if code == 4 and (plan / 'planner.timedout').exists():
            return dict(of_call(plan, 'planner', 7, role_log, spec), code=code)
        return of_call(plan, 'planner', code, role_log, spec)
    if specs and not asked:
        return of_call(plan, 'planner', code, log, spec)
    if asked:
        return _told(f'forge could not make a plan of what {who} answered.', words=forge_said(lines), **known)
    if 'auto needs --planner SPEC' in (log or ''):
        return _told('No planner is set.', cause='no_planner', **known)
    folder = re.search(r"forge: '(.+)' is not a git repository", log or '')
    if folder:
        return _told(f'{Path(folder.group(1)).name} is not a git repository.', cause='not_git', repo=forge_posix.host_path(folder.group(1)), **known)
    folder = re.search(r"forge: '(.+)' belongs to another user of this computer.*?(git config .+)", log or '')
    if folder:
        return _told(f'{Path(folder.group(1)).name} belongs to another user of this computer, so git leaves it alone.',
                     cause='not_yours', words=folder.group(2).strip(), repo=forge_posix.host_path(folder.group(1)), **known)
    folder = re.search(r"forge: '(.+)' has no commit yet", log or '')
    if folder:
        return _told(f'{Path(folder.group(1)).name} has no commit yet.', cause='no_commit', repo=forge_posix.host_path(folder.group(1)), **known)
    return _told('forge could not start the planning.', words=forge_said(lines), **known)


def of_split(folder: Path, code: int, log: str, spec: str) -> dict:
    """Why a planner that was asked to split a task gave no subtasks (`forge run split`), in of_call's shape: folder is
    tasks/<task>/split, code what the asking ended with, log its own words. cause can also be `no_plan` (it answered
    without any; said is its answer) and `refused` (they have a mistake)."""
    resolved = forge_infra.parse_stop(read_text(folder / 'planner.resolved', 1 << 16))
    who = forge_infra.name_of(resolved.get('harness')) or 'The planner'
    known = dict(code=code, harness=resolved.get('harness'), model=resolved.get('model'))
    refused = read_text(folder.parent / 'split.refused', 1 << 14).strip().split('\n')[0]
    answer = read_text(folder / 'planner.last', 1 << 18).strip()
    if refused and not _BLOCK.search(answer) and not answer.startswith('{'):
        return _told(f'{who} answered without parts.', cause='no_plan', said=answer[:LOG_TEXT], **known)
    if refused:
        return _told(f'forge could not use the parts {who} wrote.', cause='refused', words=why_of([refused]), **known)
    ended = re.search(r'the planner failed \(exit (\d+)', log or '')
    if code != 8 and not ended:
        return _told('forge could not ask the planner.', words=forge_said(log_lines(log)), **known)
    ended = 8 if code == 8 else int(ended.group(1))
    # What refuses it before it begins is printed; what stops it at work is in its own log.
    printed = read_text(folder / ('planner.out' if ended in (2, 3) else 'planner.log'), 1 << 22)
    return dict(of_call(folder, 'planner', ended, printed, spec), code=code)


def of_gone(text: str) -> dict:
    """Why something ended that wrote no exit code."""
    return dict(code=None, hint=GONE, text=text)
