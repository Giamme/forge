"""forge run split: a planner splits one task of a run into subtasks, and the run goes on with them.

`forge-parallel.sh retry --decide split --planner` is the same decision for a run that stands still: it holds the plan
while the planner reads. Here the rest of the run goes on meanwhile, and nobody has to wait: forge-run.py starts `work`
on its own, which asks the planner, hands its subtasks to `forge control retry --decide split`, and starts the run
again when nothing works on it by then. A run at work does not end while one of its tasks is asked about.

<run dir>/split.json, in the folder of the whole run, tells of the last one:
  task      the task's path in the run: cart, or cart/cart-code of a subtask
  planner   who is asked, as a spec
  at        when, in epoch seconds; what is printed is in split-<at, in whole seconds>.log
  asked     what else it was asked with: {reason, start, harness, take_over, actor}
  pid, id   the process at work on it, once it has begun
  waits     the forge command that holds the plan, while the subtasks wait for it to end
and once it is over
  ended     when, in epoch seconds
  outcome   `split`: the subtasks are made. `whole`: the planner keeps the task in one piece. `failed`: the planner
            gave no subtasks that forge can use. `refused`: the task went on in the meantime, or the run said no
  parts     of `split`: how many subtasks
  text      why, in a sentence: the planner's own of `whole`; of `split` why the run stands still, when it does
  words     what forge said to it, of `refused` and of a run that stands still
  failure   of `failed`: all that is known of it, as forge_failure.py has it
"""
from __future__ import annotations

import contextlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import time

_SCRIPTS = Path(__file__).resolve().parent
if str(_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS))
import forge_decompose  # noqa: E402
import forge_failure  # noqa: E402
import forge_flock  # noqa: E402
import forge_posix  # noqa: E402
import forge_proc  # noqa: E402

FILE, LOCK = 'split.json', 'split.lock'
BEGINS_S = 15       # how long the process that works on it may take to write down that it does
LOOK_S = 0.5        # between two looks at a command that holds the plan
STOP_S = 30         # how long a command may take to end: stop-tree kills what is left of it after 20 s
EXITS = dict(split=0, refused=3, failed=4, whole=5)     # how the process ends, by the outcome


class Refused(Exception):
    """The task cannot be split now. Nobody was asked."""


# --- what is known of one -------------------------------------------------------------------------------------

def state_of(told) -> str | None:
    """How the one that split.json tells of stands: `working`, an outcome, or `stopped` when it ended without one. None
    when that is no record of one."""
    if not isinstance(told, dict) or not isinstance(told.get('task'), str) or type(told.get('at')) not in (int, float):
        return None
    if told.get('outcome') in EXITS:
        return told['outcome']
    if told.get('pid') is None:
        return 'working' if 0 <= time.time() - told['at'] < BEGINS_S else 'stopped'
    return 'working' if forge_proc.record_runs(told) else 'stopped'


def _told(run):
    try:
        with forge_posix.open_read(Path(run) / FILE, encoding='utf-8') as kept:
            return json.loads(kept.read())
    except (OSError, ValueError):
        return None


def read(run) -> dict | None:
    """What split.json tells, with `state`. The process writes down what came of it and ends, maybe between the two looks:
    one that seems to have stopped is read once more."""
    told = _told(run)
    state = state_of(told)
    if state == 'stopped':
        told = _told(run) or told
        state = state_of(told)
    return dict(told, state=state) if state else None


def write(run, told: dict) -> None:
    path = Path(run) / FILE
    kept = path.with_name(f'{FILE}.tmp-{os.getpid()}')
    kept.write_text(json.dumps({key: value for key, value in told.items() if value is not None}, indent=1) + '\n', encoding='utf-8')
    forge_posix.replace(kept, path)


@contextlib.contextmanager
def alone(run):
    """Held from the look at what goes on in the run until the new one is written down: of two asked for at the same
    moment, the second finds the first."""
    with open(Path(run) / LOCK, 'a') as lock:
        forge_flock.flock(lock, forge_flock.LOCK_EX)
        yield


def _working(plan, name) -> dict | None:
    """The forge process that `name` in the plan's folder names, while it runs."""
    try:
        told = json.loads((Path(plan) / name).read_text(encoding='utf-8'))
        return told if forge_proc.record_runs(told, Path(plan) / 'schedule.lock') else None
    except (OSError, ValueError):
        return None


def live(plan) -> bool:
    """Whether the plan's scheduler is at work, which takes requests."""
    return _working(plan, 'scheduler.live') is not None


def busy(plan) -> str | None:
    """The forge command that holds the plan and takes no request: a run at its checks or one that was told to stop, a
    review. None when there is none."""
    if live(plan):
        above = (parent for parent, _ in forge_decompose.ancestors(plan))
        return 'run' if any((Path(one) / 'stop').exists() for one in (plan, *above)) else None
    told = _working(plan, 'schedule.holder')
    return None if told is None else str(told.get('command'))


def stopped_since(run, at: float, now: bool = False) -> bool:
    """Whether somebody told the run to stop after `at`; with `now`, to stop at once."""
    try:
        lines = (Path(run) / 'control.log').read_text(encoding='utf-8', errors='replace').splitlines()
    except OSError:
        return False
    for line in lines:
        try:
            entry = json.loads(line)
            if entry['action'] == 'stop' and entry['at'] >= at and (not now or entry['value'] == 'now'):
                return True
        except (ValueError, KeyError, TypeError):
            continue
    return False


def end(told: dict) -> bool:
    """Ends the process that `told` ({pid, id}) names with everything it started; whether it is gone."""
    subprocess.run([sys.executable, str(_SCRIPTS / 'forge-guard.py'), 'stop-tree', str(told['pid'])],
                   stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    late = time.monotonic() + STOP_S
    while forge_proc.still_running(told['pid'], told.get('id')):
        if time.monotonic() >= late:
            return False
        time.sleep(0.05)
    return True


def stop(run) -> dict:
    """Ends the split at work, and nothing else of the run: its record as it is then. Refused when there is none."""
    told, late = read(run), time.monotonic() + BEGINS_S
    while told and told['state'] == 'working' and told.get('pid') is None and time.monotonic() < late:
        time.sleep(0.05)        # it is about to begin
        told = read(run)
    if not told or told['state'] != 'working':
        raise Refused('no planner is asked to split a task of this run')
    if not forge_proc.within_reach(told):
        raise Refused(f"the planner that is asked to split {told['task']} cannot be ended from in here: do this outside of the sandbox")
    if told.get('pid') is None or not end(told):
        raise Refused(f"the planner that is asked to split {told['task']} was told to end, and still runs")
    return read(run)


# --- may it be asked ------------------------------------------------------------------------------------------

def planner_of(plan) -> str:
    """The planner that splits this plan's tasks, or '' when nothing names one."""
    words = forge_proc.bash_cmd(_SCRIPTS / 'forge-parallel.sh', '_split_planner', plan)
    done = subprocess.run(words, stdin=subprocess.DEVNULL, capture_output=True, text=True, encoding='utf-8', errors='replace')
    return done.stdout.strip() if done.returncode == 0 else ''


def check(run, plan, task: str) -> None:
    """Refused when the task cannot be split now, before a planner is paid to look at it."""
    other = read(run)
    if other and other['state'] == 'working':
        raise Refused(f"the planner is at work on {other['task']}: one task of a run is split at a time")
    try:
        forge_decompose.may_split(plan, task)
    except (forge_decompose.Invalid, forge_decompose.Bounded) as error:
        raise Refused(str(error)) from None
    asked = forge_decompose.asked_of(plan, task)
    if asked:
        raise Refused(f"the planner ({asked.get('planner')}) is asked about {task} already")
    state = forge_decompose.status_of(plan, task)
    if state == 'NEEDS_INPUT':
        raise Refused(f'task {task} waits for an answer: a split comes after it')
    if state == 'INFRA':
        raise Refused(f'task {task} waits for its provider: the run takes it up again by itself')
    if live(plan) and state == 'PENDING' or (Path(plan) / 'tasks' / task / 'retry.prepared').exists():
        raise Refused(f'task {task} is about to run: a split comes after it')


# --- at work on one -------------------------------------------------------------------------------------------

def said(argv) -> tuple:
    """Runs a forge command: (its exit code, its output, what it said besides). All of it goes to the log too."""
    done = subprocess.run(list(map(str, argv)), stdin=subprocess.DEVNULL, capture_output=True, text=True, encoding='utf-8',
                          errors='replace', env=forge_proc.ending_with_this())
    print(done.stdout + done.stderr, end='', flush=True)
    return done.returncode, done.stdout, done.stderr


def last_words(text: str) -> str:
    """The last thing a forge command said, as a sentence."""
    line = re.sub(r'^forge[\w.-]*( \w+)?: ', '', (text.strip().splitlines() or [''])[-1])
    return line[:1].upper() + line[1:]


class Split:
    """One split at work: `told` is its record."""

    def __init__(self, run: Path):
        self.run, self.told = run, read(run)
        self.told.pop('state')
        self.asked = self.told['asked']
        self.plan, self.task = forge_decompose.place_of(run, self.told['task'])
        self.folder = self.plan / 'tasks' / self.task / 'split'

    def tell(self, **news) -> None:
        self.told.update(news)
        write(self.run, self.told)

    def when_free(self, plan) -> None:
        """Waits until the plan can take the subtasks. A command that holds it is done in the end, or a person ends it."""
        while command := busy(plan):
            if self.told.get('waits') != command:
                print(f'forge run split: the subtasks wait for `{command}`, which works on the plan', flush=True)
                self.tell(waits=command)
            time.sleep(LOOK_S)
        if self.told.get('waits'):
            self.tell(waits=None)

    def ask(self) -> dict | None:
        """Asks the planner: how it ended when it gave no subtasks, else None and they are in planner.last."""
        code, _, words = said(forge_proc.held(forge_proc.bash_cmd(_SCRIPTS / 'forge-parallel.sh', '_split_ask', self.plan,
                                                                  self.task, self.asked['start'], self.told['planner'])))
        if code:
            failure = forge_failure.of_split(self.folder, code, words, self.told['planner'])
            return dict(outcome='failed', text=failure['text'], failure=failure)
        proposal = json.loads((self.folder / forge_decompose.PROPOSAL).read_text(encoding='utf-8'))
        self.parts = len(proposal['tasks'])
        if self.parts > 1:
            return None
        why = proposal['reason'] or 'It gave no reason.'
        if not live(self.plan):     # a run at work writes that file itself
            forge_decompose.record(self.plan, self.task, 'atomic', why, 'planner')
        return dict(outcome='whole', text=why)

    def hand_over(self) -> dict | None:
        """Has the run take the subtasks: how it ended when it does not, else None."""
        while True:
            self.when_free(self.plan)
            at_work = live(self.plan)
            code, _, words = said([sys.executable, _SCRIPTS / 'forge-control.py', 'retry', self.plan, self.task, '--decide',
                                   'split=fresh' if self.asked['start'] == 'fresh' else 'split', '--subtasks',
                                   self.folder / 'planner.last', '--reason', self.asked['reason'], '--approved', '--wait',
                                   '--actor', self.asked['actor']])
            if code == 0:
                return None
            if busy(self.plan) or at_work and not live(self.plan):
                continue            # it ends, or another command was faster: that says nothing of the subtasks
            state = forge_decompose.status_of(self.plan, self.task)
            if state in forge_decompose.NOT_SPLITTABLE or forge_decompose.is_split(self.plan, self.task):
                return dict(outcome='refused', text=f'{self.task} went on in the meantime.')
            return dict(outcome='refused', text='The run did not take the parts.', words=last_words(words))

    def go_on(self) -> dict:
        """Starts the run again when it stands still, unless somebody stopped it: what there is to say about that."""
        while True:
            self.when_free(self.run)
            if live(self.run) or stopped_since(self.run, self.told['at']):
                return {}
            code, out, words = said([sys.executable, _SCRIPTS / 'forge-handoff.py', 'resume', self.run, '--json', '--harness',
                                     self.asked['harness'], *(['--take-over'] if self.asked['take_over'] else [])])
            if code:
                return dict(text='The run did not go on by itself.', words=last_words(words))
            done = json.loads(out)
            if done['started'] or done['live']:
                return {}
            if not done['locked']:
                return dict(text='The run did not go on by itself.', words=f"This goes on with it: {shlex.join(done['command'])}")

    def work(self) -> int:
        """All of it. The exit code."""
        self.tell(**forge_proc.named(os.getpid()))
        if stopped_since(self.run, self.told['at'], now=True):
            return 130          # by somebody who could not see this process yet
        try:
            ended = self.ask() or self.hand_over() or dict(outcome='split', parts=self.parts, **self.go_on())
        except (OSError, ValueError, KeyError, TypeError) as error:
            print(f'forge run split: {error}', file=sys.stderr, flush=True)
            ended = dict(outcome='failed', text='forge could not split it.', words=str(error))
        self.tell(waits=None, ended=time.time(), **ended)
        return EXITS[ended['outcome']]


if __name__ == '__main__':      # what forge-run.py starts on its own: RUN_DIR
    sys.exit(Split(Path(sys.argv[1])).work())
