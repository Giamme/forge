#!/usr/bin/env python3
"""forge run: plan a run, look at its approval table and start it, with no agent session (#328).

usage: forge run plan --repo DIR [--repo DIR...] --goal-file FILE|- [--after PLAN_DIR [--at COMMIT]]
                      [--chat CHAT_DIR [--chat-goal N]] [--plan-dir DIR] [--replace PLAN_DIR] [--detach]
                      [auto flags...] [-- run flags...]
       forge run next PLAN_DIR [--plan-dir DIR] [--replace PLAN_DIR] [--detach] [auto flags...] [-- run flags...]
       forge run show PLAN_DIR [--log-lines N] [--planner-events N]
       forge run start PLAN_DIR [run flags...]
       forge run verify PLAN_DIR [verify flags...]
       forge run review PLAN_DIR [--qa SPEC] [review flags...]
       forge run integrate PLAN_DIR --approved [--final-review SPEC | --no-final-review] [integrate flags...]
       forge run split PLAN_DIR TASK --reason TEXT --approved [--planner SPEC] [--fresh] [--harness H] [--take-over]
       forge run split PLAN_DIR --stop
       forge run discard PLAN_DIR
       forge run chat new|say|goal|show|stop|list|rm ...   (forge run chat --help)

plan     Makes a new plan dir (by default <data home>/plans/<repo name>-<YYYYmmdd-HHMMSS>, the name in plain
         letters, digits, `.`, `_` and `-`: the run's branches and worktrees are named after it) and plans in it
         with `forge-parallel.sh auto`, without --approved: the planner is the only model called, and auto
         stops at the approval table. Every flag but --repo, --goal-file, --chat, --chat-goal, --plan-dir, --replace and
         --detach goes to auto as it is (--planner, --profile, --decompose-level, --plan, plan flags), and the run
         flags after `--` are kept for start. The goal comes from FILE, or from stdin with `-`, and is kept
         verbatim as <plan dir>/request.md. auto's output goes to <plan dir>/plan.log and its exit code to
         <plan dir>/plan.done. Without --detach, plan copies that output to stderr, waits, prints the
         plan's state and exits with auto's code. With --detach it starts auto in the background, prints
         the state (`planning`) at once and exits 0: the planning goes on when the terminal or the program
         that started it closes. --replace names a plan this one takes the place of, one that failed or was
         not approved: it is discarded, as discard does, once the new planning has started. --after names a
         plan whose tasks are all merged: the new one goes on from its work, which its planner reads, whether
         or not that is in the user's branch yet. Taking in the last plan of such a chain brings all of it.
         --at names a commit that has that work in it to start from instead: the merge of the user's branch and
         the run that failed its checks, which integrate writes down as `commit` in its integrate.result.
         With --repo given more than once it is one run that works in several repositories: the planner, which starts in
         the first and reads them all, gives each task the one it changes, one review reads the changes of all, and
         integrate brings them into each repository's branch, or into none. --at is then given for each repository that
         starts elsewhere, as --at NAME=COMMIT.
         --chat names the planning chat (forge run chat) that the goal comes from, and --chat-goal the number of the goal's
         message in it. The plan keeps it as its origin; without --chat that is the agent's session in whose shell plan
         runs, where there is one, or that of the plan it replaces.
next     Plans the next stage of a goal that PLAN_DIR's planner found larger than one plan, once PLAN_DIR has
         merged: `forge-parallel.sh next`, with the planner, the models and the run flags of PLAN_DIR, then the flags
         given here (of a flag given twice, the later wins). It goes on from PLAN_DIR's work as plan --after does, and
         prints, waits and exits as plan does.
show     The plan's state, as below. Works on any plan dir, made here or not.
start    Starts the run of a plan that waits for approval, detached: `forge-parallel.sh run PLAN_DIR` with
         the run flags plan kept, then the ones given here (of a flag given twice, the later wins). Nobody
         watches such a run, so it waits out a usage limit, a rate limit or a lost network up to five times and
         goes on by itself; --infra-retries, or infra_retries in the profile's policy, says otherwise. Its
         output goes to <plan dir>/run-<epoch>.log and its exit code to run-<epoch>.done. The run registers
         itself as every run does, so forge-ui and the dashboard app list it. Prints the state (`started`)
         and exits 0 once the run is started.
verify, review and integrate end a run, and need one that is over: `forge-parallel.sh verify` (the checks again,
         on the run's own branch), `review` (one model reads everything the run changed) and `integrate` (the
         work goes into the branch the repository is on, once it merges and its checks pass there). Each runs
         detached, as start does, with its output in <plan dir>/<command>-<epoch>.log and its exit code in the
         .done file beside it. One that is refused at once (another command works on the plan, the working
         tree has changes of its own) says why on stderr and exits with its code; else the state is printed
         and the exit code is 0, also when it is over already and its answer is no: the checks fail, the
         branches changed the same lines. A run that stopped goes on with `forge handoff resume PLAN_DIR`.
split    Has a planner split one task that has not passed into subtasks, as `forge-parallel.sh retry --decide split
         --planner` does, and the run go on with them. It works detached and does not hold the plan: a run at work goes
         on with its other tasks meanwhile and takes the subtasks up; one that stands still is started again, as
         `forge handoff resume --harness H` does (forge-run by default; --take-over goes to it), unless it was told to
         stop in the meantime. The planner is the plan's own (its --split-planner, else its --planner) unless --planner
         names one; --fresh sets aside the work done on the task so far. TASK is a task, or a subtask by its path
         (cart/cart-code). One task of a run is split at a time. A task that cannot be split says why on stderr with exit
         code 3, and nobody is asked; else the exit code is 0, also when the planner is done at once and gave no subtasks.
         What came of it is in `split`, below: the planner may keep the task in one piece.
         --stop ends the planner that is asked, and nothing else of the run; `forge control stop --now` ends it with the
         run.
discard  Removes a plan dir that `forge run plan` made and that never ran, after stopping its planning
         when that still goes on. A plan that ran is kept: `forge runs rm` removes one.
chat     Talks the run over with a model you choose before planning it (read-only in the repository), then
         drafts the goal for plan from the talk: see `forge run chat --help` (scripts/forge_chat.py).

Each command prints one JSON object on stdout (plan without --detach: once auto has ended):
  plan_dir, state, repo, repos ([], or the repositories of a run that works in several, repo being the first:
  [{name, path}]), goal (the request's first line), made (epoch seconds, when plan made it), follows (null, or
  the plan it goes on from: {plan_dir, goal, stage, at}, stage the number of the stage it is of a larger goal and at
  the commit --at named, [NAME=COMMIT, ...] with several repositories), origin (null where nobody noted it, or what
  started it: {kind: chat, chat, title?, message?, at}, a planning chat; {kind: session, harness, session?, home?, dir?,
  terminal?, at}, an agent's session; or {kind: hand, terminal?, at}, a person: scripts/forge_origin.py), and:
  state "planning"  auto is at work            plan: {pid, log, started}
        "failed"    auto ended without a plan  plan: {exit, log}, log: [its last lines], failure: why, below
        "stopped"   auto was stopped before it ended (it wrote no exit code)   failure
        "waiting"   planned; nothing has run   run_id, planner (its spec), tasks: [{id, title, difficulty,
                    deps, files, dwarf, qa, wave, repo}] (repo: the name in repos, null in a run of one), groups: [{id,
                    title, goal, members, review}], waves,
                    later: [{title, goal}] (the stages of its goal that are planned after it),
                    screens: null, or how the reviews see the project's pages: what `forge screens --json` says, with
                    tasks (those that are looked at, or ought to be where nobody can) and unasked (UI tasks that the
                    project's own .forge/screenshots passes over, without a ## Screens section). With several
                    repositories it is null, and each one in repos has its own,
                    extensions: null, or those of the dashboard app that the plan can use: {extensions: [{id, name, about, skill,
                    tools}] (tools: how many), tasks: {id: [ids]} (what each task works with; forge control extensions
                    changes it), first: [{repo, path, files}] (files of theirs that the goal names and no commit has: start
                    commits them, and nothing else, before the run begins)},
                    start: {argv, line} (this command's start),
                    run_command: {argv, line} (what start runs)
        "started"   the run was started        run: {pid, log, done, exit, alive, at} (null when the plan
                    was run some other way); after: {verify|review|integrate: {pid, log, done, exit, alive,
                    at}}, the last of each this command started; split: null, or the last one this command started:
                    {task, planner, at, state, waits, ended, parts, text, words, failure}. state is `working`,
                    `split` (into so many parts), `whole` (the planner keeps it in one piece, and text is why),
                    `failed` (it gave no subtasks: failure, as below), `refused` (the task went on in the meantime,
                    or the run said no) or `stopped`; waits is the forge command that the subtasks wait for
  failure is {text, code, cause?, harness?, model?, reset_at?, hint?, words?, said?, log?, repo?}: text says in a sentence why
  there is no plan; code is auto's exit code (null: it wrote none); cause is a cause of forge_infra.py, or `timeout`,
  `not_installed` (the planner's harness), `unknown_model`, `no_planner` (nothing names one), `not_git`, `not_yours`
  (another user's repository: words is the command that allows it), `no_commit` (the repository has none), `no_plan`
  (the planner answered without one), `refused` (its plan has a mistake), `sent_back` (the plan gates sent it back
  twice) or `unassigned` (no model is set for some of its tasks); words is the line that says why, said what the planner
  answered instead of a plan or what the gates want, log the last lines a person can read, repo the folder that is not_git,
  not_yours or has no_commit.
  show also gives request (the whole goal) and log (the last --log-lines lines of plan.log, 40 by default) while
  planning, failed or stopped, and planner_events (the planner's transcript, its last --planner-events events, 30 by
  default, read the way forge-ui reads one) in every state but started. A refusal (exit 3) adds error.

Exit codes: 0 ok (plan: the plan waits for approval) | 2 usage, or a path that is not a plan dir |
  3 refused: the plan is not in the state the command needs (start: it does not wait for approval;
  verify, review, integrate, split: it has no run yet; split: the task has passed, runs, is split already, has a
  question or is at a limit, or nobody is asked, of --stop; discard, plan --replace: it ran; next: it has no stage left
  to plan, or tasks that are not merged) | plan without --detach otherwise exits with auto's code (4 the planner failed
  or its reply was refused, 8 the planner stopped on an infrastructure failure: see forge-parallel.sh auto).
"""
from __future__ import annotations

import argparse
import contextlib
import functools
import importlib.util
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import threading
import time
import unicodedata

_SCRIPTS = Path(__file__).resolve().parent
if str(_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS))
import forge_decompose  # noqa: E402
import forge_extensions  # noqa: E402
import forge_failure  # noqa: E402
import forge_infra  # noqa: E402
import forge_origin  # noqa: E402
import forge_posix  # noqa: E402
import forge_proc  # noqa: E402
import forge_repos  # noqa: E402
import forge_sandbox  # noqa: E402
import forge_split  # noqa: E402

ROOT = _SCRIPTS.parent
PARALLEL = _SCRIPTS / 'forge-parallel.sh'
GUARD = _SCRIPTS / 'forge-guard.py'
STATE = 'frontdoor.json'          # what plan and start recorded, in the plan dir
START_MARK = 'run.start'          # made once, by the first start: a second one is refused
PLAN_LOG, PLAN_DONE = 'plan.log', 'plan.done'
READ_CAP = 1 << 20
LOG_LINES, PLANNER_EVENTS = 40, 30
# The wrapper a detached command runs in: the command, then its exit code into the done file, atomically.
WRAPPER = '"${@:2}"; rc=$?; printf "%s\\n" "$rc" > "$1.tmp" && mv -f "$1.tmp" "$1"; exit "$rc"'
# plan's own, with --detach; the others are auto's
VALUE_FLAGS = ('--repo', '--goal-file', '--after', '--at', '--chat', '--chat-goal', '--plan-dir', '--replace')
SEVERAL_FLAGS = ('--repo', '--at')      # of those, the ones a run in several repositories is given more than once
AFTER = ('verify', 'review', 'integrate')   # what ends a run, each a command of forge-parallel.sh
AT_ONCE = 2.0                     # seconds a command that ends a run is watched for a refusal before it is left to work
LOOKS_S = 0.2                     # how often a planning in front looks whether it is asked to stop
FIRST_SIGN = dict(review='final-review-*', integrate='integrate-*/integrate.result')   # what each makes once it is not refused
ANSWERS = (5, 6)                  # how one of them ends that did its work and says no: the checks or the review, a conflict
SPLIT = ('task', 'planner', 'at', 'state', 'waits', 'ended', 'parts', 'text', 'words', 'failure')   # of split.json, forge_split.py
NAME_MAX = 60                     # characters of a repository's name in its plan dirs' names


class Usage(Exception):
    """Exit 2: a bad command line, or a path that is not a plan dir."""


class Refused(Exception):
    """Exit 3: the plan is not in the state the command needs."""

    def __init__(self, text, plan=None):
        super().__init__(text)
        self.plan = plan


# --- files -------------------------------------------------------------------------------------------

def data_home() -> Path:
    from forge_dataset import data_home
    return data_home()


def read_text(path, cap=READ_CAP):
    try:
        with forge_posix.open_read(path, encoding='utf-8', errors='replace') as handle:
            return handle.read(cap)
    except OSError:
        return None


def repo_line(plan):
    """The repository a plan names, or None. Plans that an earlier forge made on Windows have Git Bash's own form of it."""
    said = first_line(plan / 'repo')
    return said and forge_posix.host_path(said)


def first_line(path):
    text = read_text(path, 4096)
    return text.splitlines()[0].strip() if text and text.splitlines() else None


def read_state(plan: Path) -> dict | None:
    text = read_text(plan / STATE)
    if text is None:
        return None
    try:
        value = json.loads(text)
    except ValueError:
        return None
    return value if isinstance(value, dict) else None


def write_state(plan: Path, state: dict) -> None:
    tmp = plan / (STATE + '.tmp')
    tmp.write_text(json.dumps(state, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    forge_posix.replace(tmp, plan / STATE)


def tail(path, lines):
    if lines <= 0:
        return []
    try:
        size = os.path.getsize(path)
        with open(path, 'rb') as handle:
            handle.seek(max(0, size - 256 * 1024))
            data = handle.read()
    except OSError:
        return []
    return data.decode('utf-8', 'replace').splitlines()[-lines:]


def exit_code(done) -> int | None:
    text = read_text(done, 64)
    try:
        return int(text.strip()) if text is not None else None
    except ValueError:
        return None


def quoted(argv) -> str:
    return ' '.join(shlex.quote(str(arg)) for arg in argv)


# --- the plan's state ----------------------------------------------------------------------------------

def tasks_of(plan: Path) -> list[dict]:
    waves = {}
    for line in (read_text(plan / 'waves.tsv') or '').splitlines():
        cells = line.split('\t')
        if len(cells) >= 2 and cells[0].strip().isdigit():
            waves[cells[1].strip()] = int(cells[0])
    out = []
    for line in (read_text(plan / 'tasks.tsv') or '').splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        cells = (line.split('\t') + [''] * 7)[:7]
        ident, deps, difficulty, files, dwarf, qa, title = (cell.strip() for cell in cells)
        out.append(dict(id=ident, title=title or ident, difficulty=difficulty or None,
                        deps=[] if deps in ('', '-') else [d for d in deps.split(',') if d],
                        files=[] if files in ('', '-') else [f for f in files.split(',') if f],
                        dwarf=dwarf or None, qa=qa or None, wave=waves.get(ident), repo=forge_repos.task_name(plan, ident) or None))
    return out


def groups_of(plan: Path) -> list[dict]:
    """The groups the plan's tasks are in, each with its members, its name and what it makes; [] for none."""
    from forge_groups import GroupError, load
    try:
        return [dict(id=group.id, title=None if group.title == '-' else group.title, goal=None if group.goal == '-' else group.goal,
                     members=list(group.members), review=group.review) for group in load(plan)]
    except (GroupError, OSError, UnicodeDecodeError):
        return []       # start refuses a table forge cannot read, and says what is wrong with it


def screens_of(plan: Path, repo, name=''):
    """How the reviews of this plan see the pages of a project (forge-screenshots.py), or None where no task shows on
    one. `name` is the repository's, in a run of several."""
    try:
        spec = importlib.util.spec_from_file_location('forge_run_screens', _SCRIPTS / 'forge-screenshots.py')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        found = module.plan_screens(plan, Path(repo), name)
    except Exception:   # noqa: BLE001  -- a word beside the plan: what cannot be told is left out
        return None
    return found if found['tasks'] or found['unasked'] else None


def follows(plan: Path, state: dict) -> dict | None:
    """The plan this one goes on from, or None. The state has it from the start, the plan once it is made."""
    before = first_line(plan / 'after') or state.get('follows')
    if not before:
        return None
    before = Path(before)
    chain = {}
    with contextlib.suppress(ValueError):
        chain = json.loads(read_text(plan / 'chain.json') or '{}')
    stage = chain.get('stage') if isinstance(chain, dict) else None
    return dict(plan_dir=str(before), goal=first_line(before / 'goal.txt') or first_line(before / 'request.md'),
                stage=stage if type(stage) is int else None, at=state.get('follows_at'))


def later_of(plan: Path) -> list[dict]:
    """The stages of the plan's goal that are planned after it, in order."""
    if not any((plan / name).is_file() for name in ('later.json', 'chain.json')):
        return []
    return forge_decompose.later(plan)


def ran(plan: Path) -> bool:
    """Whether the plan was ever run: what `run` writes when it starts, or any task that left PENDING."""
    if (plan / 'run.flags.json').exists() or (plan / 'results.tsv').exists() or (plan / START_MARK).exists():
        return True
    tasks = plan / 'tasks'
    if tasks.is_dir():
        for task in tasks.iterdir():
            if (task / 'merged').exists():
                return True
            status = first_line(task / 'status')
            if status and status != 'PENDING':
                return True
    return False


def stands(entry: dict) -> tuple[int | None, bool]:
    """The exit code of a process that was started, and whether it is still at work. It writes the code down and ends, maybe
    between the two looks: when it is gone and had left none, that is read once more."""
    code = exit_code(entry.get('done') or '')
    if code is not None or forge_proc.record_runs(entry, group=True):
        return code, code is None
    return exit_code(entry.get('done') or ''), False


def launched(entry) -> dict | None:
    """What start, or a command that ends a run, recorded of what it started, and how that stands now."""
    if not isinstance(entry, dict):
        return None
    code, lives = stands(entry)
    return dict(pid=entry.get('pid'), log=entry.get('log'), done=entry.get('done'), exit=code, alive=lives, at=entry.get('at'))


def planned_by(plan: Path):
    """The planner's spec. auto asks no planner for a goal it takes for one task, whichever it was given."""
    if first_line(plan / 'orchestrator') == 'auto' and not (plan / 'planner.prompt').is_file():
        return None
    return first_line(plan / 'planner')


def run_flags(plan: Path, given: list) -> list:
    """The flags a run starts with. Nobody watches it, so it waits out a limit unless the ones given say otherwise: of a
    flag given twice, the later wins."""
    return [*forge_infra.unwatched(plan), *given]


def describe(plan: Path, log_lines=LOG_LINES, planner_events=PLANNER_EVENTS) -> dict:
    """The plan's state (see the module doc)."""
    state = read_state(plan) or {}
    has_tasks = (plan / 'tasks.tsv').is_file()
    if not state and not has_tasks:
        raise Usage(f'{plan} is not a plan dir: it has no tasks.tsv, and forge run plan did not make it')
    out = dict(plan_dir=str(plan), state=None, repo=state.get('repo') or repo_line(plan), repos=forge_repos.shown(plan) or state.get('repos') or [],
               goal=first_line(plan / 'goal.txt') or first_line(plan / 'request.md'), made=state.get('made'),
               follows=follows(plan, state), origin=forge_origin.read(plan))
    planning = state.get('plan') or {}
    run = state.get('run')
    if has_tasks and (run or ran(plan)):
        out['state'] = 'started'
        out['run'] = launched(run)
        out['after'] = {verb: launched(entry) for verb, entry in (state.get('after') or {}).items() if verb in AFTER}
        asked = forge_split.read(forge_decompose.root_of(plan))
        out['split'] = {key: asked.get(key) for key in SPLIT} if asked else None
        return out
    code, lives = stands(planning)
    if code in (None, 0) and not lives and (plan / 'tasks.tsv').is_file():      # looked for last: a planning ends after them
        out['state'] = 'waiting'
        out.update(run_id=first_line(plan / 'run_id'), planner=planned_by(plan))
        out['tasks'], out['groups'], out['later'] = tasks_of(plan), groups_of(plan), later_of(plan)
        out['waves'] = len({task['wave'] for task in out['tasks'] if task['wave'] is not None})
        start = ['forge', 'run', 'start', str(plan)]
        out['start'] = dict(argv=start, line=quoted(start))
        command = [str(PARALLEL), 'run', str(plan), *run_flags(plan, state.get('run_args', []))]
        out['run_command'] = dict(argv=command, line=quoted(command))
        out['extensions'] = forge_extensions.view(plan)
        out['screens'] = None if out['repos'] else screens_of(plan, repo_line(plan))
        for repo in out['repos']:
            repo['screens'] = screens_of(plan, repo['path'], repo['name'])
        out['planner_events'] = planner_transcript(plan, planner_events)
        return out
    if not planning:
        raise Usage(f'{plan} has no plan yet, and forge run plan did not make it')
    log = planning.get('log') or str(plan / PLAN_LOG)
    if code is not None:
        out['state'] = 'failed'
        out['plan'] = dict(exit=code, log=log)
        out['failure'] = forge_failure.of_planning(plan, code, read_text(log) or '')
    elif lives:
        out['state'] = 'planning'
        out['plan'] = dict(pid=planning.get('pid'), log=log, started=planning.get('started'))
    else:
        out['state'] = 'stopped'
        out['plan'] = dict(log=log)
        out['failure'] = forge_failure.of_gone('The planning was cut off: its process is gone.')
    out['request'] = read_text(plan / 'request.md')
    out['log'] = tail(log, log_lines)
    out['planner_events'] = planner_transcript(plan, planner_events)
    return out


def planner_transcript(plan: Path, count: int) -> list:
    """The planner's last events, read by forge-ui's transcript reader when it is there; else none."""
    log = plan / 'planner.log'
    if count <= 0 or not log.is_file():
        return []
    reader = ROOT / 'ui' / 'forge_ui' / 'transcripts.py'
    try:
        spec = importlib.util.spec_from_file_location('forge_run_transcripts', reader)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        events = module.transcript(log, harness=None, running=True)
    except Exception:   # noqa: BLE001  -- the transcript is a view: a log it cannot read shows nothing
        return []
    if isinstance(events, dict):
        events = events.get('events') or []
    return list(events)[-count:] if isinstance(events, list) else []


# --- running forge-parallel.sh ---------------------------------------------------------------------------

def detach(argv, plan: Path, log: Path, done: Path) -> dict:
    """Start argv detached (its own session), its output into log and its exit code into done. The process, `named`."""
    with open(log, 'ab') as out:
        process = subprocess.Popen(forge_proc.held(forge_proc.bash_cmd('-c', WRAPPER, 'forge-run', str(done), *map(str, argv))),
                                   stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT, cwd=str(plan),
                                   **forge_proc.popen_group_kwargs(env=forge_proc.going_on_alone()))
    return forge_proc.named(process.pid)


def follow(argv, plan: Path, log: Path, done: Path) -> int:
    """Run argv as detach does, copying its output to stderr until it ends. Its exit code. What asks this process to stop ends the
    planning with it, whoever was asked besides: a Ctrl-C reaches both, a TERM only this one."""
    asked: list[int] = []
    forge_proc.on_stop(lambda number, _frame: asked.append(number))
    with open(log, 'ab') as out:
        process = subprocess.Popen(forge_proc.held(forge_proc.bash_cmd('-c', WRAPPER, 'forge-run', str(done), *map(str, argv))),
                                   stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                   cwd=str(plan), env=forge_proc.ending_with_this())
        state = read_state(plan) or {}
        state.setdefault('plan', {}).update(forge_proc.named(process.pid))
        write_state(plan, state)

        def pass_on() -> None:
            for line in iter(process.stdout.readline, b''):
                out.write(line)
                out.flush()
                with contextlib.suppress(OSError, ValueError):
                    sys.stderr.buffer.write(line)
                    sys.stderr.flush()

        # In a thread: Windows lets nothing through to one that reads a pipe.
        reader = threading.Thread(target=pass_on, daemon=True)
        reader.start()
        while reader.is_alive() and not asked:
            reader.join(LOOKS_S)
        if asked:
            subprocess.run([sys.executable, str(GUARD), 'stop-tree', str(process.pid)], stdin=subprocess.DEVNULL,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            process.wait()
            reader.join(LOOKS_S)
            done.unlink(missing_ok=True)        # a planning that was stopped has no code to go by, whichever of them was faster
            forge_proc.drop_what_was_typed()
            print('forge: the planning is stopped; nothing was started', file=sys.stderr)
            return 128 + asked[0]
        return process.wait()


# --- commands ----------------------------------------------------------------------------------------

def split_plan_args(argv):
    """forge run plan's own flags, auto's flags and the run flags (after `--`)."""
    own, auto, run = {}, [], []

    def keep(flag, value):
        name = flag[2:].replace('-', '_')
        own[name] = [*own.get(name, []), value] if flag in SEVERAL_FLAGS else value

    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == '--':
            run = list(argv[i + 1:])
            break
        if arg == '--detach':
            own['detach'] = True
            i += 1
            continue
        if arg in VALUE_FLAGS:
            if i + 1 >= len(argv):
                raise Usage(f'{arg} needs a value')
            keep(arg, argv[i + 1])
            i += 2
            continue
        for flag in VALUE_FLAGS:
            if arg.startswith(flag + '='):
                keep(flag, arg.split('=', 1)[1])
                break
        else:
            auto.append(arg)
        i += 1
    return own, auto, run


def plain_name(name: str) -> str:
    """A repository's name as its plan dirs carry it. A run is named after its plan's folder, and its branches
    and worktrees after the run, so only what every one of them takes stays: `caffè & crème (v2)` gives
    `caffe-creme-v2`, and a name with nothing left gives `repo`."""
    plain = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode('ascii')
    plain = re.sub(r'\.{2,}', '.', re.sub(r'[^A-Za-z0-9._-]+', '-', plain))
    return plain.strip('-._')[:NAME_MAX].rstrip('-._') or 'repo'


def new_plan_dir(names: list) -> Path:
    """A new folder, named after the repositories: api-web-20261231-190000."""
    stamp = time.strftime('%Y%m%d-%H%M%S')
    base = data_home() / 'plans'
    name = plain_name('-'.join(names if len(names) < 4 else [*names[:2], 'and', str(len(names) - 2), 'more']))
    for n in range(1, 100):
        path = base / (f'{name}-{stamp}' if n == 1 else f'{name}-{stamp}-{n}')
        try:
            path.mkdir(parents=True)
            return path
        except FileExistsError:
            continue
    raise Usage(f'could not make a new plan dir under {base}')


def cmd_plan(argv) -> int:
    own, auto_args, run_args = split_plan_args(argv)
    if not own.get('repo'):
        raise Usage('plan needs --repo DIR')
    if not own.get('goal_file'):
        raise Usage('plan needs --goal-file FILE (or - for stdin)')
    repos, notes = repos_for(own['repo'])
    if own['goal_file'] == '-':
        goal = sys.stdin.read()
    else:
        try:
            goal = Path(own['goal_file']).read_text(encoding='utf-8')
        except (OSError, UnicodeDecodeError) as error:
            raise Usage(f'--goal-file {own["goal_file"]} could not be read: {getattr(error, "strerror", None) or error}') from None
    if not goal.strip():
        raise Usage('the goal is empty')
    after = plan_dir(own['after']) if own.get('after') else None
    if own.get('at') and not after:
        raise Usage('--at goes with --after: it is a commit that has the work of that plan in it')
    chat = chat_of(own)
    old = to_replace(own)
    plan = empty_plan_dir(own, repos)
    (plan / 'request.md').write_text(goal, encoding='utf-8')
    for note in notes:
        print(f'forge run plan: {note}', file=sys.stderr)
    forge_origin.note(plan, old and old['plan_dir'], chat)
    return begin(plan, repos, ['auto', str(plan), *repo_flags(repos), '--goal-file', str(plan / 'request.md'),
                               *(['--after', str(after)] if after else []), *(word for at in own.get('at') or [] for word in ('--at', at)),
                               *auto_args], run_args, own, old, after)


def chat_of(own: dict) -> dict | None:
    """What --chat and --chat-goal say: the planning chat the goal comes from."""
    number = own.get('chat_goal')
    if not own.get('chat'):
        if number:
            raise Usage('--chat-goal goes with --chat: it is a message of that chat')
        return None
    if number and not number.isdecimal():
        raise Usage(f'--chat-goal {number} is not the number of a message')
    try:
        return forge_origin.of_chat(plan_dir(own['chat']), int(number) if number else None)
    except (OSError, ValueError, AttributeError):
        raise Usage(f'--chat {own["chat"]} is not a chat: forge run chat makes one') from None


def repos_for(folders) -> tuple[list, list]:
    """[(name, path)] of the repositories that --repo names, and what to tell about it."""
    found = [Path(folder).expanduser() for folder in folders]
    for folder, path in zip(folders, found):
        if not path.is_dir():
            raise Usage(f'--repo {folder} is not a directory')
    if len(found) == 1:
        repo = found[0].resolve()
        return [(repo.name, repo)], []
    try:
        chosen, notes = forge_repos.choose([path.resolve() for path in found])
    except forge_repos.NotOne:      # the planning says what is wrong with it, as it does of a run in one, and what to do about it
        return [(path.resolve().name, path.resolve()) for path in found], []
    except forge_repos.Refused as error:
        raise Usage(str(error)) from None
    return [(name, Path(path)) for name, path in chosen], notes


def repo_flags(repos) -> list:
    return [word for _name, path in repos for word in ('--repo', str(path))]


def repos_of(plan) -> list:
    """[(name, path)] of the repositories of a plan or a run, refused where the folder of one was moved or deleted since."""
    several = forge_repos.shown(plan)
    one = Path(repo_line(plan) or plan)
    repos = [(repo['name'], Path(repo['path'])) for repo in several] or [(one.resolve().name, one)]
    for _name, path in repos:
        if not path.is_dir():
            raise Refused(f'its repository {path} is not there any more: nothing was started')
    return repos


def cmd_next(argv) -> int:
    if not argv or argv[0].startswith('-'):
        raise Usage('next needs the plan dir of the stage before: forge run next PLAN_DIR [auto flags...]')
    before = plan_dir(argv[0])
    own, auto_args, run_args = split_plan_args(argv[1:])
    for name in ('repo', 'goal_file', 'after', 'at', 'chat', 'chat_goal'):
        if own.get(name):
            raise Usage(f'next takes no --{name.replace("_", "-")}: PLAN_DIR says it')
    repos = [(name, path.resolve()) for name, path in repos_of(before)]
    old = to_replace(own)
    plan = empty_plan_dir(own, repos)
    import forge_decompose
    try:
        forge_decompose.next_stage(before, plan)
    except forge_decompose.Invalid as error:
        plan.rmdir()
        raise Refused(str(error)) from None
    forge_origin.note(plan, before)
    kept = list((read_state(before) or {}).get('run_args') or [])   # of a flag given twice, the later wins
    return begin(plan, repos, ['next', str(before), str(plan), *auto_args], [*kept, *run_args], own, old, before)


def to_replace(own: dict) -> dict | None:
    """The state of the plan --replace names."""
    old = never_ran(plan_dir(own['replace'])) if own.get('replace') else None
    if old and old['state'] == 'planning':
        raise Refused('the plan to replace is still being made: forge run discard stops it', old)
    return old


def empty_plan_dir(own: dict, repos: list) -> Path:
    if own.get('plan_dir'):
        plan = Path(own['plan_dir']).expanduser()
        if plan.exists() and (not plan.is_dir() or any(plan.iterdir())):
            raise Usage(f'--plan-dir {plan} is not empty: plan makes a new plan dir')
        plan.mkdir(parents=True, exist_ok=True)
        plan = plan.resolve()
    else:
        plan = new_plan_dir([name for name, _path in repos])
    for _name, repo in repos:
        with contextlib.suppress(ValueError):
            plan.relative_to(repo)
            shutil.rmtree(plan, ignore_errors=True)
            raise Usage(f'the plan dir {plan} is inside {"the repository" if len(repos) == 1 else repo}: forge would see its own files as changes')
    return plan


def begin(plan: Path, repos: list, argv: list, run_args: list, own: dict, old: dict | None, before: Path | None) -> int:
    """Start the planning, a command of forge-parallel.sh: in the background with --detach, else to its end."""
    log, done = plan / PLAN_LOG, plan / PLAN_DONE
    at, several = own.get('at') or [], len(repos) > 1
    write_state(plan, dict(v=1, made=int(time.time()), repo=str(repos[0][1]), run_args=run_args,
                           **(dict(follows=str(before)) if before else {}),
                           **(dict(follows_at=at if several else at[-1]) if at else {}),
                           **(dict(repos=[dict(name=name, path=str(path)) for name, path in repos]) if several else {}),
                           plan=dict(log=str(log), done=str(done), started=int(time.time()))))
    command = [str(PARALLEL), *argv, *(['--', *run_args] if run_args else [])]
    if own.get('detach'):
        process = detach(command, plan, log, done)
        state = read_state(plan) or {}
        state['plan'].update(process)
        write_state(plan, state)
        replaced(old)
        print_json(describe(plan))
        return 0
    replaced(old)
    code = follow(command, plan, log, done)
    print_json(describe(plan))
    return code


def plan_dir(value) -> Path:
    path = Path(value).expanduser()
    if not path.is_dir():
        raise Usage(f'{value} is not a directory')
    return path.resolve()


def cmd_show(argv) -> int:
    parser = argparse.ArgumentParser(prog='forge run show', description='The plan\'s state, as JSON.')
    parser.add_argument('plan_dir')
    parser.add_argument('--log-lines', type=int, default=LOG_LINES)
    parser.add_argument('--planner-events', type=int, default=PLANNER_EVENTS)
    args = parser.parse_args(argv)
    print_json(describe(plan_dir(args.plan_dir), max(0, args.log_lines), max(0, args.planner_events)))
    return 0


def cmd_start(argv) -> int:
    if not argv or argv[0].startswith('-'):
        raise Usage('start needs a plan dir: forge run start PLAN_DIR [run flags...]')
    plan, extra = plan_dir(argv[0]), list(argv[1:])
    now = describe(plan, 0, 0)
    if now['state'] != 'waiting':
        raise Refused(f'the plan is {now["state"]}, not waiting for approval: nothing was started', now)
    repos_of(plan)
    try:
        fd = os.open(plan / START_MARK, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
    except FileExistsError:
        raise Refused('the plan was started already: nothing was started', describe(plan, 0, 0)) from None
    stamp = int(time.time())
    with os.fdopen(fd, 'w', encoding='utf-8') as handle:
        handle.write(f'{stamp}\n')
    state = read_state(plan) or dict(v=1)
    command = [str(PARALLEL), 'run', str(plan), *run_flags(plan, [*state.get('run_args', []), *extra])]
    log, done = plan / f'run-{stamp}.log', plan / f'run-{stamp}.done'
    process = detach(command, plan, log, done)
    state['run'] = dict(process, log=str(log), done=str(done), at=stamp, argv=command)
    write_state(plan, state)
    print_json(describe(plan, 0, 0))
    return 0


def begun(verb: str, plan, stamp: int) -> bool:
    """True once a command that ends a run left something of its own work: what it is refused for comes before that."""
    try:
        if verb == 'verify':
            holder = json.loads((plan / 'schedule.holder').read_text(encoding='utf-8'))
            return holder['command'] == verb and holder['at'] >= stamp
        return any(kept.stat().st_mtime >= stamp for kept in plan.glob(FIRST_SIGN[verb]))
    except (OSError, ValueError, KeyError, TypeError):
        return False


def cmd_after(verb: str, argv) -> int:
    """verify, review, integrate: one forge-parallel.sh command on a run that is over, started as start starts a run."""
    if not argv or argv[0].startswith('-'):
        raise Usage(f'{verb} needs a plan dir: forge run {verb} PLAN_DIR [{verb} flags...]')
    plan, extra = plan_dir(argv[0]), list(argv[1:])
    if verb == 'integrate' and '--approved' not in extra:
        raise Usage('integrate needs --approved: it merges the run\'s work into the branch your repository is on')
    now = describe(plan, 0, 0)
    if now['state'] != 'started':
        raise Refused(f'the plan is {now["state"]}, and has no run to {verb}: nothing was started', now)
    repos_of(plan)
    stamp = int(time.time())
    log, done = plan / f'{verb}-{stamp}.log', plan / f'{verb}-{stamp}.done'
    command = [str(PARALLEL), verb, str(plan), *extra]
    process = detach(command, plan, log, done)
    state = read_state(plan) or dict(v=1)
    after = state['after'] = state['after'] if isinstance(state.get('after'), dict) else {}
    after[verb] = dict(process, log=str(log), done=str(done), at=stamp, argv=command)
    write_state(plan, state)
    deadline = time.time() + AT_ONCE
    while (code := exit_code(done)) is None and time.time() < deadline and not begun(verb, plan, stamp):
        time.sleep(0.05)
    if code:
        sys.stderr.write('\n'.join(tail(log, LOG_LINES)) + '\n')
    print_json(describe(plan, 0, 0))
    return code if code not in (None, *ANSWERS) else 0


def cmd_split(argv) -> int:
    """A planner splits one task, and the run goes on: forge_split.py does it, started as start starts a run."""
    parser = argparse.ArgumentParser(prog='forge run split', description='Have a planner split a task into subtasks; the run goes on with them.')
    parser.add_argument('plan_dir')
    parser.add_argument('task', nargs='?', help='a task, or a subtask by its path: cart/cart-code')
    parser.add_argument('--stop', action='store_true', help='end the planner that is asked')
    parser.add_argument('--reason', default='')
    parser.add_argument('--approved', action='store_true')
    parser.add_argument('--planner', default='')
    parser.add_argument('--fresh', action='store_true')
    parser.add_argument('--harness', default='forge-run')
    parser.add_argument('--take-over', action='store_true')
    parser.add_argument('--actor', choices=('ui', 'cli'), default='cli')
    args = parser.parse_args(argv)
    reason = ' '.join(args.reason.split())
    if args.stop:
        if args.task:
            raise Usage('split --stop takes no task: one task of a run is split at a time')
        plan = plan_dir(args.plan_dir)
        try:
            forge_split.stop(forge_decompose.root_of(plan))
        except forge_split.Refused as error:
            raise Refused(str(error), describe(plan, 0, 0)) from None
        print_json(describe(plan, 0, 0))
        return 0
    if not args.task:
        raise Usage('split needs a TASK')
    if not reason or not args.approved:
        raise Usage('split needs --reason TEXT and --approved: it is a decision about the task, and it asks a model')
    plan = plan_dir(args.plan_dir)
    now = describe(plan, 0, 0)
    if now['state'] != 'started':
        raise Refused(f'the plan is {now["state"]}: a task is split once its run was started', now)
    repos_of(plan)
    plan, task = forge_decompose.place_of(plan, args.task)
    if not (plan / 'tasks.tsv').is_file():
        raise Refused(f'no task {args.task!r} in {args.plan_dir}', now)
    run = forge_decompose.root_of(plan)
    with forge_split.alone(run):
        try:
            forge_split.check(run, plan, task)
        except forge_split.Refused as error:
            raise Refused(str(error), now) from None
        planner = args.planner or forge_split.planner_of(plan)
        if not planner:
            raise Refused('this plan names no planner to ask: give one with --planner SPEC', now)
        if not forge_split.live(run):
            # Another program may drive the run, which goes on afterwards: that is asked before the planner is paid.
            claim = subprocess.run([sys.executable, str(_SCRIPTS / 'forge-handoff.py'), 'claim', str(run), '--harness', args.harness,
                                    *(['--take-over'] if args.take_over else [])],
                                   stdin=subprocess.DEVNULL, capture_output=True, text=True, encoding='utf-8', errors='replace')
            if claim.returncode:
                raise Refused(re.sub(r'^forge handoff: ', '', claim.stderr.strip()) or 'the run could not be claimed', now)
        at = time.time()
        forge_split.write(run, dict(task=forge_decompose.node_path(plan, task), planner=planner, at=at,
                                    asked=dict(reason=reason, start='fresh' if args.fresh else 'keep', harness=args.harness,
                                               take_over=args.take_over, actor=args.actor)))
    log, done = run / f'split-{int(at)}.log', run / f'split-{int(at)}.done'
    detach([sys.executable, forge_split.__file__, run], run, log, done)
    deadline = time.time() + AT_ONCE
    while (code := exit_code(done)) is None and time.time() < deadline:
        time.sleep(0.05)
    told, now = forge_split.read(run) or {}, describe(plan_dir(args.plan_dir), 0, 0)
    why = ' '.join(filter(None, (told.get('text'), told.get('words'), (told.get('failure') or {}).get('words'))))
    if code == forge_split.EXITS['refused']:
        raise Refused(why, now)
    if code:
        print(f'forge run split: {why or "the planner was cut off"}', file=sys.stderr)
    print_json(now)
    # A planner that gave no subtasks answered all the same: split says what, now or when it is asked for later.
    return 0 if code in (None, *forge_split.EXITS.values()) else code


def never_ran(plan: Path) -> dict:
    """The state of a plan that `forge run plan` made and that can be thrown away: one that ran is kept."""
    if read_state(plan) is None:
        raise Usage(f'{plan} was not made by forge run plan: forge runs rm removes a run dir')
    now = describe(plan, 0, 0)
    if now['state'] == 'started':
        raise Refused('the plan ran: forge runs rm removes it, with an archive', now)
    return now


def throw_away(now: dict) -> None:
    """Remove the plan never_ran described, after stopping its planning when that still goes on."""
    plan = Path(now['plan_dir'])
    if now['state'] == 'planning':
        process = read_state(plan)['plan']
        if not forge_proc.within_reach(process):
            raise Refused('it is being planned by a program that cannot be ended from in here: do this outside of the sandbox', now)
        forge_proc.end_group(process['pid'], process.get('id'))
    repos = forge_repos.all_of(plan)

    def git(repo, *args):
        subprocess.run(['git', '-C', repo.path or str(now['repo']), *args], stdin=subprocess.DEVNULL, capture_output=True)

    if (plan / 'tasks.tsv').is_file():
        run_id, starts = first_line(plan / 'run_id'), [(repo, first_line(repo.home / 'integration.base')) for repo in repos]
        # `plan` registered it and told the dataset: forge runs rm takes all of that back.
        result = subprocess.run([sys.executable, str(_SCRIPTS / 'forge-runs-rm.py'), str(plan), '--yes', '--no-archive', '--json'],
                                stdin=subprocess.DEVNULL, capture_output=True, text=True)
        if result.returncode != 0:
            sys.stderr.write(result.stderr)
            raise Refused('forge runs rm could not remove the plan: ' + (result.stderr.strip().splitlines() or ['?'])[-1], now)
        if now['follows'] and run_id:
            for repo, start in starts:
                # The branch `plan` made for a plan that goes on from another, while it stands where that one ended.
                if start:
                    git(repo, 'update-ref', '-d', f'refs/heads/forge/{run_id}-integration', start)
    else:
        try:
            for repo in repos:
                tree = plan / (f'planner.tree.{repo.name}' if repo.name else 'planner.tree')
                if tree.exists():    # what the planner of such a plan was reading
                    forge_proc.unlink_junctions(tree)
                    git(repo, 'worktree', 'remove', '--force', str(tree))
            forge_proc.remove_tree(plan)
        except OSError as error:
            raise Refused(f'the plan could not be removed: {error}', now) from None


def replaced(old: dict | None) -> None:
    """Throw away the plan a new one takes the place of. One that will not go is no reason to stop the new one."""
    if old is None:
        return
    try:
        throw_away(old)
    except (Refused, OSError) as error:
        print(f'forge run plan: {old["plan_dir"]} stays: {error}', file=sys.stderr)


def cmd_discard(argv) -> int:
    if len(argv) != 1 or argv[0].startswith('-'):
        raise Usage('discard needs a plan dir: forge run discard PLAN_DIR')
    now = never_ran(plan_dir(argv[0]))
    throw_away(now)
    print_json(dict(plan_dir=now['plan_dir'], state='discarded'))
    return 0


def print_json(value) -> None:
    sys.stdout.write(json.dumps(value, indent=2, ensure_ascii=False) + '\n')
    sys.stdout.flush()


COMMANDS = dict(plan=cmd_plan, next=cmd_next, show=cmd_show, start=cmd_start, split=cmd_split, discard=cmd_discard,
                **{verb: functools.partial(cmd_after, verb) for verb in AFTER})


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print(__doc__.strip(), file=sys.stderr)   # a bare command group: its help on stderr, exit 2 (as forge's)
        return 2
    if argv[0] in ('-h', '--help', 'help'):
        print(__doc__.strip())
        return 0
    command, rest = argv[0], argv[1:]
    if command == 'chat':
        import forge_chat
        return forge_chat.main(rest)
    if command not in COMMANDS:
        print(f'forge run: unknown command: {command} (plan, next, show, start, verify, review, integrate, split, discard, chat)', file=sys.stderr)
        return 2
    if rest[:1] in (['-h'], ['--help']) and command != 'show':
        print(__doc__.strip())
        return 0
    try:
        return COMMANDS[command](rest)
    except Usage as error:
        print(f'forge run {command}: {error}', file=sys.stderr)
        return 2
    except Refused as error:
        print(f'forge run {command}: {error}', file=sys.stderr)
        out = dict(error.plan or {}, error=str(error))
        print_json(out)
        return 3
    except OSError as error:
        why = forge_sandbox.refusal(error)
        if why is None:
            raise
        print(f'forge run {command}: {why}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
