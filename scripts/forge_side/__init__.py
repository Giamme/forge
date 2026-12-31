"""Whether a side dispatch (a brief, a brief change or a task summary) may run, and running it.

Retro, brief mode and generated summaries are opt-in. `settings(plan)` resolves the
effective choice for one plan dir. `allowed` says whether one dispatch may go out.
`run` performs it through `forge-dispatch.sh side` (read-only, default effort low) and
never raises on a dispatch failure.

Precedence for each switch, first match wins:

1. `FORGE_RETRO=off`, `FORGE_BRIEF=off` or `FORGE_SUMMARIES=off` forces that switch off.
2. The plan file, when it names a value: `retro_mode` (`on`, `deep` or `off`; not `retro`,
   which is the notes directory), `brief` (the level, or `off`), `brief_scope`, `brief_model`,
   `summaries` (`on` or `off`), `summaries_model`. An `off` file is an explicit off (`plan
   --no-retro`, `--brief off`, `--summaries off`) and beats the user setting.
3. The user `features` object in decide.json (`forge_decide.load_user`), only before the
   plan is planned: once `waves.tsv` exists the plan is frozen and this step is skipped.
4. Off. `brief_scope` defaults to `task`. An env var forces the switch off and leaves
   the resolved scope and model in place.

A `brief-change` dispatch (a wave-scoped proposal, #136) follows the brief settings: the same
level, `FORGE_BRIEF=off`, model, `never-send` floor and its own cap.

A `triage` dispatch reads one repository's open findings from outside any plan. It is a
kind, but it has no plan dir: `allowed` and `run` raise ValueError (`use the triage
functions`). `triage_home` and `allocate_triage` place it at
`${XDG_STATE_HOME:-~/.local/state}/forge/triage/<key>/<n>/`. An empty or relative
`XDG_STATE_HOME` counts as unset. `triage_allowed` and `run_triage` are the entry points.

`allowed` refuses with `env`, `off`, `never-send` (the plan repo's privacy floor),
`no-model` or `cap`, in that order. For a summary, `tasks/<task>/summaries` (`on` or
`off`) overrides the plan's mode and nothing else. The cap is
`max(10, 3 × tasks in tasks.tsv)` dispatches of that kind in the run, counted from
`<plan>/side/<kind>/<task>/<n>/`, including a task id that starts with a dot.
A dispatch that outlives its wait is stopped with its session, so a hung preflight
does not keep running after `run` returns.
"""
from __future__ import annotations

import os
from pathlib import Path
import re
import signal
import stat
import subprocess
import sys

SCRIPTS = Path(__file__).resolve().parent.parent
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))
import forge_flock as fcntl  # noqa: E402
import forge_proc  # noqa: E402
from forge_decide import load_user
from forge_decide.providers import privacy_floor
import forge_repos

DISPATCH = SCRIPTS / 'forge-dispatch.sh'

KINDS = ('brief', 'brief-change', 'summary', 'triage')
# Kinds that follow the brief settings: `FORGE_BRIEF=off`, the plan's brief level and brief model.
BRIEF_KINDS = ('brief', 'brief-change')
# Numbered triage dispatch dirs one repository key may keep. A non-numeric sibling is not one.
_TRIAGE_CAP = 200
_TRIAGE_KEY = re.compile(r'^[0-9a-f]{16}$')
ON_OFF = ('off', 'on')
# Retro's levels (#275): `deep` is `on` plus forge's check of the run's own records.
RETRO_LEVELS = ('off', 'on', 'deep')
BRIEF_LEVELS = ('off', 'advisory', 'gated', 'strict')
BRIEF_SCOPES = ('task', 'wave', 'plan')
SUMMARY_MODES = ON_OFF
FEATURE_KEYS = ('retro', 'brief', 'brief.scope', 'brief.model', 'summaries', 'summaries.model', 'storage.compact', 'storage.warn-gb')
STORAGE_COMPACT = ('auto', 'off')
# Appended in full when a text is cut, so a reader can see the cut happened.
CAP_MARKER = '… (capped)'
# How long `run` waits past the dispatch watchdog for the script to exit and reap.
_DISPATCH_GRACE_S = 30
# How long a timed-out dispatch gets to run its EXIT trap (it sleeps 1s while it reaps a
# harness that moved to its own session) before the session is killed.
_STOP_GRACE_S = 2


class _Capped(Exception):
    """The per-kind dispatch cap is already full. Not an error for the caller."""


class TriageCapped(Exception):
    """This repository key already holds 200 triage dispatch dirs."""


def _read(path: Path) -> str | None:
    try:
        text = Path(path).read_text(encoding='utf-8')
    except (OSError, UnicodeError):
        return None
    text = text.strip()
    return text or None


def _choice(value, allowed: tuple) -> str | None:
    if isinstance(value, str) and value.strip() in allowed:
        return value.strip()
    return None


def _model_of(value) -> str:
    if isinstance(value, str) and value.strip():
        return value.strip()
    return ''


def _mapping(value) -> dict:
    return value if isinstance(value, dict) else {}


def _user_features() -> dict:
    data, error = load_user()
    if error or not isinstance(data, dict):
        return {}
    features = data.get('features')
    return features if isinstance(features, dict) else {}


def _env_off(name: str) -> bool:
    return os.environ.get(name, '').strip().lower() == 'off'


def _safe_component(name) -> bool:
    """A single path component. A task id is one; `..` or a slash would leave the plan."""
    return (isinstance(name, str) and bool(name) and name not in ('.', '..')
            and '/' not in name and '\\' not in name and '\0' not in name)


def stored_features() -> dict:
    """The user `features` settings as `forge config show` lists them.

    A missing field is its default (`off`, scope `task`, model None). This is the stored
    user file only: plan files and the off env vars are applied by `settings`.
    """
    features = _user_features()
    brief = _mapping(features.get('brief'))
    summaries = _mapping(features.get('summaries'))
    return {
        'retro': _choice(features.get('retro'), RETRO_LEVELS) or 'off',
        'brief': _choice(brief.get('level'), BRIEF_LEVELS) or 'off',
        'brief.scope': _choice(brief.get('scope'), BRIEF_SCOPES) or 'task',
        'brief.model': _model_of(brief.get('model')) or None,
        'summaries': _choice(summaries.get('mode'), SUMMARY_MODES) or 'off',
        'summaries.model': _model_of(summaries.get('model')) or None,
        # forge_storage.settings reads the same fields; these are the stored words, defaults included
        'storage.compact': _choice(_mapping(features.get('storage')).get('compact'), STORAGE_COMPACT) or 'auto',
        'storage.warn-gb': _model_of(_mapping(features.get('storage')).get('warn_gb')) or '20',
    }


def settings(plan) -> dict:
    """Effective `{retro, brief: {level, scope, model}, summaries: {mode, model}}` for a plan dir.

    `retro` is a bool: true for `on` and for `deep`, so every check for retro being on also
    accepts deep (`retro_level` names which). Levels, scopes and modes are the stored words (`off` when nothing
    turns them on). A model is the spec string, or `''` when none is configured.
    """
    resolved = _resolve(Path(plan))
    resolved.pop('retro_level')
    if _env_off('FORGE_RETRO'):
        resolved['retro'] = False
    if _env_off('FORGE_BRIEF'):
        resolved['brief']['level'] = 'off'
    if _env_off('FORGE_SUMMARIES'):
        resolved['summaries']['mode'] = 'off'
    return resolved


def retro_level(plan) -> str:
    """`off`, `on` or `deep` for a plan dir, as `settings` resolves retro. `FORGE_RETRO=off` is `off`."""
    if _env_off('FORGE_RETRO'):
        return 'off'
    return _resolve(Path(plan))['retro_level']


def fallback_model(plan, feature) -> str:
    """The model `feature` (`brief` or `summaries`) would have without the plan's own `<feature>_model`
    file (#163): the user setting before the plan is planned, `''` once it is (a planned plan is frozen)."""
    if feature not in ('brief', 'summaries'):
        raise ValueError('feature must be brief or summaries, not %r' % (feature,))
    if (Path(plan) / 'waves.tsv').exists():
        return ''
    return _model_of(_mapping(_user_features().get(feature)).get('model'))


def plan_files(plan) -> dict:
    """The six plan files that freeze `plan`'s choices as they stand, for a plan made from it.

    `{retro_mode, brief, summaries}` are always present: `on`/the level when on, `off` when
    off, so the new plan never falls back to the user setting. A feature that is on adds its
    scope and model (`brief_scope`, `brief_model`, `summaries_model`) when it has one. The env
    off switches are not applied: they are run-time switches, not this plan's choice.
    """
    resolved = _resolve(Path(plan))
    out = {'retro_mode': resolved['retro_level'],
           'brief': resolved['brief']['level'], 'summaries': resolved['summaries']['mode']}
    if out['brief'] != 'off':
        out['brief_scope'] = resolved['brief']['scope']
        if resolved['brief']['model']:
            out['brief_model'] = resolved['brief']['model']
    if out['summaries'] == 'on' and resolved['summaries']['model']:
        out['summaries_model'] = resolved['summaries']['model']
    return out


def _resolve(plan: Path) -> dict:
    """`settings` before the env off switches: plan files, then (unplanned only) the user setting."""
    # A planned plan (its waves.tsv exists) is frozen: `plan` read the user setting once, so
    # a missing plan file now means off, not "ask the user setting again".
    features = {} if (plan / 'waves.tsv').exists() else _user_features()
    brief = _mapping(features.get('brief'))
    summaries = _mapping(features.get('summaries'))

    # An `off` file is a choice of its own (plan --no-retro, --brief off, --summaries off): it
    # is a recognised value, so it beats the user setting even before planning.
    file = _read(plan / 'retro_mode')
    if file is not None:
        retro_level = _choice(file, RETRO_LEVELS) or 'off'
    else:
        retro_level = _choice(features.get('retro'), RETRO_LEVELS) or 'off'
    level = _choice(_read(plan / 'brief'), BRIEF_LEVELS) or _choice(brief.get('level'), BRIEF_LEVELS) or 'off'
    scope = _choice(_read(plan / 'brief_scope'), BRIEF_SCOPES) or _choice(brief.get('scope'), BRIEF_SCOPES) or 'task'
    model = _model_of(_read(plan / 'brief_model')) or _model_of(brief.get('model'))
    mode = (_choice(_read(plan / 'summaries'), SUMMARY_MODES)
            or _choice(summaries.get('mode'), SUMMARY_MODES) or 'off')
    summary_model = _model_of(_read(plan / 'summaries_model')) or _model_of(summaries.get('model'))
    return {
        'retro': retro_level != 'off',
        'retro_level': retro_level,
        'brief': {'level': level, 'scope': scope, 'model': model},
        'summaries': {'mode': mode, 'model': summary_model},
    }


def _summary_mode(plan: Path, task, mode: str) -> str:
    """`tasks/<task>/summaries` (`on` or `off`) overrides the plan mode. Anything else does not."""
    if not _safe_component(task):
        return mode
    override = _choice(_read(plan / 'tasks' / task / 'summaries'), SUMMARY_MODES)
    return override if override is not None else mode


def _task_count(plan: Path) -> int:
    try:
        text = (plan / 'tasks.tsv').read_text(encoding='utf-8')
    except (OSError, UnicodeError):
        return 0
    return sum(1 for line in text.splitlines() if line and not line.startswith('#'))


def _limit(plan: Path) -> int:
    return max(10, 3 * _task_count(plan))


def _count(kind_dir: Path) -> int:
    """Dispatch dirs under `side/<kind>/<task>/<n>/`.

    Every directory counts, including a task id that starts with a dot: `_safe_component`
    accepts one, and skipping it would let that task dispatch past the cap. The lock is a
    file, so it is not a directory and does not count. A task directory itself does not;
    the directories inside it do.
    """
    total = 0
    try:
        children = list(kind_dir.iterdir())
    except OSError:
        return 0
    for task_dir in children:
        if not task_dir.is_dir():
            continue
        try:
            nested = list(task_dir.iterdir())
        except OSError:
            continue
        total += sum(1 for child in nested if child.is_dir())
    return total


def _slot_number(name: str) -> int | None:
    """Parse an ASCII base-10 slot directory name, ignoring Unicode digits like `²`."""
    if not (name.isascii() and name.isdigit()):
        return None
    return int(name)


def _next_n(kind_dir: Path, task: str) -> int:
    """1 + the highest numeric `<n>` already under this task. Other tasks have their own count."""
    highest = 0
    task_dir = kind_dir / task
    if task_dir.is_dir():
        try:
            children = list(task_dir.iterdir())
        except OSError:
            children = []
        for child in children:
            number = _slot_number(child.name)
            if number is not None and child.is_dir():
                highest = max(highest, number)
    return highest + 1


def _lock(kind_dir: Path):
    """Exclusive lock on `side/<kind>/.lock`. Closing the fd releases it."""
    kind_dir.mkdir(parents=True, exist_ok=True)
    fd = os.open(kind_dir / '.lock', os.O_CREAT | os.O_RDWR, 0o644)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
    except BaseException:
        os.close(fd)
        raise
    return fd


def _at_cap(plan: Path, kind: str) -> bool:
    kind_dir = plan / 'side' / kind
    if not kind_dir.is_dir():
        return False
    fd = _lock(kind_dir)
    try:
        return _count(kind_dir) >= _limit(plan)
    finally:
        os.close(fd)


def _allocate(plan: Path, kind: str, task: str) -> Path:
    """Create the next `<plan>/side/<kind>/<task>/<n>/` under the kind lock, or raise `_Capped`."""
    kind_dir = plan / 'side' / kind
    fd = _lock(kind_dir)
    try:
        if _count(kind_dir) >= _limit(plan):
            raise _Capped()
        dest = kind_dir / task / str(_next_n(kind_dir, task))
        dest.mkdir(parents=True)
        return dest
    finally:
        os.close(fd)


def _state_root() -> Path:
    """Absolute `XDG_STATE_HOME`, or `~/.local/state`. Empty or relative counts as unset.

    A relative state home would name a directory below the current one, usually the
    repository. The same rule as forge-issues' findings store.
    """
    for candidate in (os.environ.get('XDG_STATE_HOME') or '', '~/.local/state'):
        try:
            base = Path(candidate).expanduser() if candidate else None
        except RuntimeError:  # no home directory to expand "~" against
            base = None
        if base is not None and base.is_absolute():
            return base
    raise ValueError('cannot place the triage home: no home directory and no absolute XDG_STATE_HOME')


def triage_home(key) -> Path:
    """`${XDG_STATE_HOME:-~/.local/state}/forge/triage/<key>`.

    `key` is 16 lowercase hex characters, the repository identity computed elsewhere.
    This does not create the directory and does not import that computation.
    """
    if not isinstance(key, str) or _TRIAGE_KEY.fullmatch(key) is None:
        raise ValueError('triage key must be 16 lowercase hex chars, not %r' % (key,))
    return _state_root() / 'forge' / 'triage' / key


def _refuse_symlink(path: Path, what: str) -> None:
    """Raise ValueError when `path` is a symlink. A path that is not there yet is fine."""
    try:
        info = path.lstat()
    except FileNotFoundError:
        return
    except OSError as exc:
        raise ValueError('%s: %s' % (what, exc.strerror or exc)) from exc
    if stat.S_ISLNK(info.st_mode):
        raise ValueError('%s must be a real directory, not a symlink' % what)


def _triage_slots(home: Path) -> tuple[int, int]:
    """`(highest numeric n, how many real numeric dirs)`.

    A sibling whose name is not numeric takes no number, as `_next_n` does, and is not
    a dispatch dir. A symlinked numeric directory is refused rather than followed.
    """
    highest = 0
    count = 0
    try:
        children = list(home.iterdir())
    except OSError:
        return 0, 0
    for child in children:
        number = _slot_number(child.name)
        if number is None:
            continue
        try:
            info = child.lstat()
        except OSError:
            continue
        if stat.S_ISLNK(info.st_mode):
            raise ValueError('triage dispatch dir must be a real directory, not a symlink')
        if not stat.S_ISDIR(info.st_mode):
            continue
        highest = max(highest, number)
        count += 1
    return highest, count


def allocate_triage(key) -> Path:
    """Create the next `<triage_home(key)>/<n>/` under an flock on `<home>/.lock`.

    n starts at 1. A non-numeric sibling takes no number and does not count toward the
    cap of 200 dispatch dirs. Past the cap this raises `TriageCapped`. A symlinked home
    or numeric directory raises ValueError, and nothing is written through the link.
    """
    home = triage_home(key)
    _refuse_symlink(home, 'triage home')
    fd = _lock(home)
    try:
        _refuse_symlink(home, 'triage home')
        highest, count = _triage_slots(home)
        if count >= _TRIAGE_CAP:
            raise TriageCapped('200 triage dispatch dirs already exist for this repository')
        dest = home / str(highest + 1)
        _refuse_symlink(dest, 'triage dispatch dir')
        dest.mkdir()
        _refuse_symlink(dest, 'triage dispatch dir')
        return dest
    finally:
        os.close(fd)


def allowed(kind, plan, task=None):
    """`(ok, reason)` for a `brief`, `brief-change` or `summary` dispatch. `reason` is None when it may run.

    Reasons, in the order they are decided: `env`, `off`, `never-send`, `no-model`, `cap`.
    `triage` is not a plan dispatch: it raises ValueError (`use the triage functions`).
    """
    if kind == 'triage':
        raise ValueError('use the triage functions')
    if kind not in KINDS:
        raise ValueError('kind must be brief, brief-change or summary, not %r' % (kind,))
    plan = Path(plan)
    if kind in BRIEF_KINDS and _env_off('FORGE_BRIEF'):
        return False, 'env'
    if kind == 'summary' and _env_off('FORGE_SUMMARIES'):
        return False, 'env'
    found = settings(plan)
    if kind in BRIEF_KINDS:
        on = found['brief']['level'] in ('advisory', 'gated', 'strict')
        model = found['brief']['model']
    else:
        on = _summary_mode(plan, task, found['summaries']['mode']) == 'on'
        model = found['summaries']['model']
    if not on:
        return False, 'off'
    if any(privacy_floor(repo) for repo in forge_repos.paths(plan)):
        return False, 'never-send'
    if not model:
        return False, 'no-model'
    if _at_cap(plan, kind):
        return False, 'cap'
    return True, None


def triage_allowed(repo, spec):
    """`(ok, reason)` for a triage dispatch. `reason` is None when it may run.

    Decided in order. No settings file is read: the caller names the spec each time.
    `env` when `FORGE_TRIAGE` is off, `never-send` when `privacy_floor(repo)` says so,
    `no-model` when `spec` is empty.
    """
    if _env_off('FORGE_TRIAGE'):
        return False, 'env'
    if privacy_floor(repo):
        return False, 'never-send'
    if spec is None or (isinstance(spec, str) and not spec.strip()):
        return False, 'no-model'
    return True, None


def _last(dest: Path):
    path = dest / 'side.last'
    try:
        return path.read_text(encoding='utf-8', errors='replace')
    except OSError:
        return None


def _emit(plan, task, kind, spec, result: dict) -> None:
    """One `side_dispatch` point event. Fail-open, like every other capture."""
    try:
        scripts = str(SCRIPTS)
        if scripts not in sys.path:
            sys.path.insert(0, scripts)
        from forge_dataset.capture import point
        point('side_dispatch', str(plan), None if task is None else str(task), {
            'kind': kind,
            'task': None if task is None else str(task),
            'spec': spec,
            'ok': result['ok'],
            'reason': result['reason'],
        })
    except Exception:
        pass


def _finish(plan, task, kind, spec, ok, last, directory, reason) -> dict:
    result = {'ok': bool(ok), 'last': last,
              'dir': None if directory is None else str(directory), 'reason': reason}
    _emit(plan, task, kind, spec, result)
    return result


def _signal_group(pgid: int, sig: int, proc: subprocess.Popen) -> None:
    """Signal the dispatch's session. Never this process's own group."""
    if forge_proc.IS_WINDOWS:
        forge_proc.kill_tree(proc.pid, force=(sig == forge_proc.SIGKILL))
        return
    if pgid == os.getpgrp():
        try:
            proc.send_signal(sig)
        except OSError:
            pass
        return
    try:
        os.killpg(pgid, sig)
    except (ProcessLookupError, PermissionError):
        return
    except OSError:
        try:
            proc.send_signal(sig)
        except OSError:
            pass


def _stop_dispatch(proc: subprocess.Popen) -> None:
    """Stop a dispatch that outlived its wait, and everything it started.

    The shell is its own session. SIGTERM lets its EXIT trap reap a harness that moved
    to another session. SIGKILL then takes this session. Killing the shell alone leaves
    a hung preflight running: that child is not the harness, so the trap does not know
    its pid, and SIGKILL of the shell (what `subprocess.run` does on timeout) skips the
    trap as well.
    """
    try:
        if forge_proc.IS_WINDOWS:
            pgid = proc.pid
        else:
            try:
                pgid = os.getpgid(proc.pid)
            except OSError:
                pgid = proc.pid
        _signal_group(pgid, signal.SIGTERM, proc)
        try:
            proc.wait(timeout=_STOP_GRACE_S)
        except subprocess.TimeoutExpired:
            pass
        # The shell can be gone while a preflight child is still in the session.
        _signal_group(pgid, forge_proc.SIGKILL, proc)
        try:
            proc.wait(timeout=_STOP_GRACE_S)
        except subprocess.TimeoutExpired:
            pass
    except Exception:
        pass


def _dispatch_and_wait(dest: Path, repo, prompt, spec, limit: int, event_dir, task, kind) -> dict:
    """Write `prompt.txt` and run `forge-dispatch.sh side` in its own session.

    Shared by `run` and `run_triage`. `event_dir` is the run dir on the `side_dispatch`
    event: the plan, or the triage dest. Returns `{ok, last, dir, reason}` and does not
    raise. A dispatch that outlives `limit` plus `_DISPATCH_GRACE_S` is stopped with
    its session, including a preflight that has not exited.
    """
    try:
        text = prompt if isinstance(prompt, str) else ('' if prompt is None else str(prompt))
        (dest / 'prompt.txt').write_text(text, encoding='utf-8')
    except (OSError, UnicodeError):
        return _finish(event_dir, task, kind, spec, False, None, dest, 'error')
    if not repo:
        return _finish(event_dir, task, kind, spec, False, None, dest, 'error')
    argv = forge_proc.bash_cmd(DISPATCH, 'side', '' if spec is None else str(spec),
                               '--repo', str(repo), '--run-dir', str(dest), '--prompt-file', str(dest / 'prompt.txt'),
                               '--timeout', str(max(0, limit)))
    # Own session, so a timeout can stop the preflight with the shell.
    try:
        proc = subprocess.Popen(
            forge_proc.held(argv), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            close_fds=True, **forge_proc.popen_group_kwargs(env=forge_proc.ending_with_this()))
    except (OSError, subprocess.SubprocessError):
        return _finish(event_dir, task, kind, spec, False, _last(dest), dest, 'error')
    wait = None if limit <= 0 else limit + _DISPATCH_GRACE_S
    try:
        proc.wait(timeout=wait)
    except subprocess.TimeoutExpired:
        _stop_dispatch(proc)
        return _finish(event_dir, task, kind, spec, False, _last(dest), dest, 'timeout')
    except (OSError, subprocess.SubprocessError):
        _stop_dispatch(proc)
        return _finish(event_dir, task, kind, spec, False, _last(dest), dest, 'error')
    ok = proc.returncode == 0
    reason = None if ok else ('timeout' if proc.returncode == 7 else 'error')
    return _finish(event_dir, task, kind, spec, ok, _last(dest), dest, reason)


def _seconds(timeout, default: int) -> int:
    try:
        return int(timeout)
    except (TypeError, ValueError):
        return default


def run(kind, plan, task, prompt, spec, timeout=900) -> dict:
    """Dispatch once. Returns `{ok, last, dir, reason}` and never raises on a failure.

    Creates `<plan>/side/<kind>/<task>/<n>/` (n = 1 + the highest existing n for that
    task), writes the prompt there, and runs `forge-dispatch.sh side`. `last` is the
    text of `side.last` when dispatch wrote one. `reason` is None on success, `cap`
    when this kind is already at its limit, `timeout` when the dispatch times out,
    `missing` when the dispatch script is not there, and `error` otherwise. A timeout
    stops the dispatch's session, including a preflight that has not exited.
    `triage` is not a plan dispatch: it raises ValueError (`use the triage functions`).
    """
    if kind == 'triage':
        raise ValueError('use the triage functions')
    if kind not in KINDS:
        raise ValueError('kind must be brief, brief-change or summary, not %r' % (kind,))
    plan = Path(plan)
    if not _safe_component(task):
        return _finish(plan, task, kind, spec, False, None, None, 'error')
    if not DISPATCH.is_file():
        return _finish(plan, task, kind, spec, False, None, None, 'missing')
    try:
        dest = _allocate(plan, kind, task)
    except _Capped:
        return _finish(plan, task, kind, spec, False, None, None, 'cap')
    except OSError:
        return _finish(plan, task, kind, spec, False, None, None, 'error')
    repo = forge_repos.of_task(plan, task).path if forge_repos.several(plan) else _read(plan / 'repo')
    return _dispatch_and_wait(dest, repo, prompt, spec, _seconds(timeout, 900), plan, task, kind)


def _path_or_none(value):
    try:
        return Path(value)
    except (TypeError, ValueError):
        return None


def _repo_text(repo) -> str:
    if isinstance(repo, Path):
        return str(repo)
    if isinstance(repo, str):
        return repo.strip()
    return '' if repo is None else str(repo).strip()


def run_triage(dest, repo, prompt, spec, timeout=3600) -> dict:
    """Dispatch one triage read into an already allocated `dest`. Never raises.

    The caller writes `findings.json` there first. `triage_allowed` is checked first
    (`env`, `never-send`, `no-model`) and then nothing is started. Otherwise this is
    the same `side` dispatch as `run`: `prompt.txt`, its own session, the grace past
    the watchdog, and a session stop on timeout. `reason` is one of those, or
    `timeout`, `missing` or `error`. The `side_dispatch` event has kind `triage`,
    task None, and `dest` as its run dir.
    """
    directory = _path_or_none(dest)
    try:
        ok, reason = triage_allowed(repo, spec)
    except Exception:
        return _finish(directory, None, 'triage', spec, False, None, None, 'error')
    if not ok:
        return _finish(directory, None, 'triage', spec, False, None, None, reason)
    if directory is None:
        return _finish(None, None, 'triage', spec, False, None, None, 'error')
    if not DISPATCH.is_file():
        return _finish(directory, None, 'triage', spec, False, None, None, 'missing')
    try:
        return _dispatch_and_wait(directory, _repo_text(repo), prompt, spec, _seconds(timeout, 3600),
                                  directory, None, 'triage')
    except Exception:
        return _finish(directory, None, 'triage', spec, False, None, directory, 'error')


def cap(text, limit) -> str:
    """The start of `text`, cut to `limit` characters, with a visible `… (capped)` marker.

    A text that already fits is returned unchanged. The marker is kept whole, so a tiny
    limit still shows it.
    """
    if text is None:
        text = ''
    elif not isinstance(text, str):
        text = str(text)
    try:
        limit = int(limit)
    except (TypeError, ValueError):
        limit = 0
    if limit < 0:
        limit = 0
    if len(text) <= limit:
        return text
    room = limit - len(CAP_MARKER)
    if room <= 0:
        return CAP_MARKER
    return text[:room] + CAP_MARKER
