#!/usr/bin/env python3
"""A shadow review: a second, independent review of a sampled task attempt, never consumed.

Nothing in forge has ever reviewed one diff twice, so how often two reviewers agree
-- the noise in every review label -- is unknown. `plan --shadow-qa <spec>[,<spec>...]`
turns this on for a sampled share of reviewed attempts (`--shadow-rate`, default 0.1).

  forge-shadow.py run --plan P --task ID --worktree W --base B --reviewed R --attempt N --qa SPEC [--yolo]
      Started in the background by the task, just before the primary review. Exits at once
      unless this attempt is sampled. Otherwise it builds its own review snapshot and run
      dir under <plan>/shadow/<id>/<attempt>-<k>/, reviews a copy of the primary's qa.input
      (without the instructions of plan --review-fixes: nobody takes a shadow's repairs), and
      returns. Never exits nonzero.
  forge-shadow.py preflight --plan P
      Which listed shadow specs resolve here; writes <plan>/shadow_qa.ok. A spec that
      cannot run here is skipped. A fast-tier refusal stops the run with dispatch's
      own message and exit code, before any model call.

Guarantees, because the task waits for this process before it writes any status:
  - nothing reads the shadow's result in the run path; it changes no status, memory,
    ledger, gate or retry, and its files never share a name or a dir with the primary's
  - it holds no inherited file descriptor (close_fds), so no lock outlives the task
  - it dies with the task: when its parent goes away (an interrupt, a killed scheduler,
    Ctrl-C on a manual retry, which never reaches a background job) it stops the review
  - it is bounded: once the task signals that the primary review finished (SIGUSR1), the
    shadow gets as long again as the primary took, at least SHADOW_GRACE_S, then stops
<shadow dir>/shadow.status (and a `shadow_review` dataset event) says how it ended: done,
timeout, error, invalid (the reviewer changed its snapshot), overtime, stopped, orphaned.
Only a `done` review counts as a second opinion.
Forge never picks a model: the reviewer is one the user listed, preferring a different
model family from the primary reviewer's, so two reviewers do not share one blind spot. A listed
spec that resolves to the primary's own harness, model and effort is picked last, as a `control`:
it measures a reviewer's noise, not what another effort or model buys (#121).
"""
from __future__ import annotations

import argparse
import functools
import hashlib
import importlib.util
import json
import os
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_proc  # noqa: E402
import forge_repos  # noqa: E402

SCRIPTS = Path(__file__).resolve().parent
DISPATCH = SCRIPTS / 'forge-dispatch.sh'
ARTIFACT = SCRIPTS / 'forge-artifact.sh'
SHADOW_GRACE_S = float(os.environ.get('FORGE_SHADOW_GRACE_S') or 300)
STOP_WAIT_S = 10
PREPARE_TIMEOUT_S = 120


def contract():
    """forge-contract.py, loaded by path: its file name is not importable."""
    spec = importlib.util.spec_from_file_location('forge_contract', SCRIPTS / 'forge-contract.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def service_tier_args(plan: Path, role: str) -> list[str]:
    """`--service-tier fast` when <role> is a line of <plan>/fast, and nothing otherwise.
    Specs never change."""
    try:
        text = (plan / 'fast').read_text()
    except OSError:
        return []
    if role not in [line.strip() for line in text.splitlines() if line.strip()]:
        return []
    return ['--service-tier', 'fast']


def rate_of(plan: Path) -> float:
    try:
        rate = float((plan / 'shadow_rate').read_text().strip())
    except (OSError, ValueError):
        rate = 0.1
    return min(max(rate, 0.0), 1.0)


def sampled(plan: Path, task: str, attempt: str, rate: float) -> bool:
    """Deterministic per attempt: a QA-only resume reaches the same answer."""
    run = ''
    for name in ('dataset.uid', 'run_id'):
        try:
            run = (plan / name).read_text().strip()
            break
        except OSError:
            continue
    digest = hashlib.sha256(('%s:%s:%s' % (run, task, attempt)).encode()).digest()
    return int.from_bytes(digest[:8], 'big') < rate * 2 ** 64


def family(model: str) -> str:
    m = (model or '').lower().rsplit('/', 1)[-1]
    if m.startswith(('claude', 'opus', 'sonnet', 'haiku', 'fable')):
        return 'claude'
    if m.startswith(('gpt', 'sol', 'astra', 'luna', 'terra', 'o1', 'o3', 'o4')) or 'gpt-' in m:
        return 'gpt'
    if m.startswith('gemini'):
        return 'gemini'
    if m.startswith('grok'):
        return 'grok'
    if m.startswith(('kimi', 'k3')):
        return 'kimi'
    if m.startswith('qwen'):
        return 'qwen'
    if m.startswith(('mistral', 'devstral')):
        return 'mistral'
    return m


@functools.lru_cache(maxsize=None)
def resolution(spec: str) -> tuple | None:
    """(harness, model, effort) a qa dispatch of `spec` would use, by dispatch's own dry run; None when it fails."""
    with tempfile.TemporaryDirectory(prefix='forge-shadow-resolve-') as tmp:
        prompt = Path(tmp) / 'input'
        prompt.write_text('Offline resolution')
        try:
            out = subprocess.run(forge_proc.bash_cmd(DISPATCH, 'qa', spec, '--run-dir', tmp, '--prompt-file',
                                                     prompt, '--dry-run'),
                                 stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                 timeout=60, text=True)
        except (OSError, subprocess.SubprocessError):
            return None
    fields = dict(line.split('=', 1) for line in out.stdout.splitlines() if '=' in line)
    if not fields.get('model'):
        return None
    return fields.get('harness') or None, fields['model'], fields.get('effort') or None


def candidates(plan: Path) -> list:
    path = plan / 'shadow_qa.ok' if (plan / 'shadow_qa.ok').exists() else plan / 'shadow_qa'
    try:
        text = path.read_text()
    except OSError:
        return []
    return [s.strip() for s in text.replace('\n', ',').split(',') if s.strip()]


def pick(listed: list, primary: str) -> tuple[str | None, str | None]:
    """(spec, why): the first listed spec of another family than the primary's (`other_family`); else the
    first one of its family that does not resolve to the primary's own harness, model and effort
    (`same_model` when only the effort or harness differs, `same_family` for another model); else the
    first listed, labelled `control` (#121). A control reviews the diff with the primary's own settings,
    so it measures noise and never counts as an effort comparison. A spec that does not resolve is
    compared by its text."""
    if not listed:
        return None, None
    me = resolution(primary)
    mine = family(me[1] if me else primary)
    resolved = [(spec, resolution(spec)) for spec in listed]
    for spec, found in resolved:
        if family(found[1] if found else spec) != mine:
            return spec, 'other_family'
    for spec, found in resolved:
        if me and found:
            if found != me:
                return spec, 'same_model' if found[1] == me[1] else 'same_family'
        elif spec.strip().lower() != primary.strip().lower():
            return spec, 'same_family'
    return listed[0], 'control'


def fresh_dir(base: Path, attempt: str) -> Path:
    """A dir no earlier try used: a snapshot refuses an existing destination."""
    base.mkdir(parents=True, exist_ok=True)
    k = 1
    while True:
        candidate = base / ('%s-%d' % (attempt, k))
        try:
            candidate.mkdir()
            return candidate
        except FileExistsError:
            k += 1


def bash(function: str, *args) -> subprocess.CompletedProcess:
    return subprocess.run(forge_proc.bash_cmd('-c', 'source "$1"; shift; "$@"', '_', str(ARTIFACT), function, *args),
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, timeout=PREPARE_TIMEOUT_S)


def write(path: Path, text: str) -> None:
    try:
        path.write_text(text)
    except OSError:
        pass


def dataset_event(out: Path, task: str, values: dict) -> None:
    """How the shadow ended, in the run dataset. Its dispatch was captured when it exited,
    before the snapshot was checked again, so an `invalid` verdict can only be told here."""
    try:
        if str(SCRIPTS) not in sys.path:
            sys.path.insert(0, str(SCRIPTS))
        from forge_dataset.capture import point
        point('shadow_review', str(out), task, values)
    except Exception:
        pass


class Stopped(Exception):
    pass


STATE = dict(child=None, primary_done=None, stop=False, started=time.time())


def _primary_done(_signum, _frame):
    if STATE['primary_done'] is None:
        STATE['primary_done'] = time.time()


def _stop(_signum, _frame):
    # Before the review starts there is nothing to stop but this process; afterwards the
    # watch loop stops the review itself, so the status file is always written.
    if STATE['child'] is None:
        raise Stopped()
    STATE['stop'] = True


def run(args) -> int:
    # First, before anything slow: the task may signal that its review finished at any time,
    # and SIGUSR1's default action would kill a launcher that is still preparing.
    forge_proc.install_signal(forge_proc.SIGUSR1, _primary_done)
    signal.signal(signal.SIGTERM, _stop)
    plan = Path(args.plan)
    parent = os.getppid()
    status, out, spec, why, review = 'skipped', None, None, None, None
    try:
        if not sampled(plan, args.task, args.attempt, rate_of(plan)):
            return 0
        spec, why = pick(candidates(plan), args.qa)
        if not spec:
            return 0
        out = fresh_dir(plan / 'shadow' / args.task, args.attempt)
        meta = dict(task=args.task, attempt=args.attempt, reviewed=args.reviewed, primary=args.qa, spec=spec,
                    pick=why, started=time.time())
        write(out / 'shadow.json', json.dumps(meta, indent=1))
        review = out / 'review-snapshot'        # review-*: the importer never walks into a snapshot
        if bash('forge_review_snapshot', args.worktree, args.base, args.reviewed, str(review)).returncode:
            status = 'error'
            return 0
        # The prompt is the primary's, so this checkout has to hold what it says.
        bash('forge_review_deps', args.worktree, str(review), os.devnull)
        if forge_repos.several(forge_repos.run_of(plan)[0]):
            subprocess.run(forge_proc.bash_cmd('-c', 'SKILL_DIR="$1"; shift; note() { :; }; for lib in lib-env artifact lib-repos; do '
                                               'source "$SKILL_DIR/scripts/forge-$lib.sh"; done; repos_links_beside "$@"', '_',
                                               str(SCRIPTS.parent), str(plan), forge_repos.own(plan, args.task), str(review)),
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=PREPARE_TIMEOUT_S)
        before = bash('forge_fingerprint', str(review), '--tracked').stdout.strip()
        text = (Path(args.tdir) / 'qa.input').read_bytes().decode('utf-8', 'surrogateescape')
        if (plan / 'review_fixes').exists():
            # A primary that fixes what it finds is told so in its prompt. A shadow that did the same would change
            # its snapshot, and its review would not count.
            text = contract().without_fixes(text)
        if not bash('forge_quick_review', spec).stdout.strip():
            # A primary at low effort is told to be quick: that would hide what the shadow's effort buys.
            text = contract().without_quick(text)
        (out / 'qa.input').write_bytes(text.encode('utf-8', 'surrogateescape'))
        env = dict(os.environ, FORGE_SHADOW='1', FORGE_SHADOW_ATTEMPT=args.attempt,
                   FORGE_SHADOW_REVIEWED=args.reviewed, FORGE_SHADOW_FROM=args.qa)
        argv = forge_proc.bash_cmd(DISPATCH, 'qa', spec, '--repo', str(review), '--run-dir', str(out),
                                   '--review-base', (out / 'review.base').read_text().strip(),
                                   '--ripwire-query-file', str(Path(args.tdir) / 'prompt.md'),
                                   '--prompt-file', str(out / 'qa.input'),
                                   '--output', 'summary')
        if args.yolo:
            argv.append('--yolo')
        argv.extend(service_tier_args(plan, 'qa'))
        with open(out / 'shadow.out', 'wb') as log:
            STATE['child'] = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                                              env=env, close_fds=True)
        status = watch(STATE['child'], parent, out / 'qa.harness')
        after = bash('forge_fingerprint', str(review), '--tracked').stdout.strip()
        if status == 'done' and (not before or after != before):
            status = 'invalid'          # the reviewer changed its snapshot: its verdict counts for nothing
    except Stopped:
        status = 'stopped'
    except Exception as error:          # a shadow never fails the task
        status = 'error'
        if out is not None:
            write(out / 'shadow.error', '%s: %s\n' % (type(error).__name__, error))
    finally:
        # The verdict is read and the snapshot checked: nothing uses the snapshot again (#139).
        if review is not None:
            try:
                bash('forge_drop_snapshot', str(review))
            except Exception:           # a leftover snapshot never costs the shadow its status
                pass
        if out is not None:
            write(out / 'shadow.status', status + '\n')
            dataset_event(out, args.task, dict(status=status, attempt=args.attempt, reviewed=args.reviewed,
                                               primary=args.qa, spec=spec, pick=why))
    return 0


def grace_ends() -> float | None:
    """When the shadow must stop: as long again as the primary took, at least SHADOW_GRACE_S."""
    done = STATE['primary_done']
    if done is None:
        return None
    return done + max(SHADOW_GRACE_S, done - STATE['started'])


def watch(child: subprocess.Popen, parent: int, harness: Path) -> str:
    """Wait for the review; stop it when the task dies or stops it, or its grace runs out. harness is
    the dispatch's record of the harness it started: there as long as the dispatch did not end it."""
    while True:
        try:
            child.wait(timeout=1)
            return 'done' if child.returncode == 0 else ('timeout' if child.returncode == 7 else 'error')
        except subprocess.TimeoutExpired:
            pass
        ends = grace_ends()
        if os.getppid() != parent:
            reason = 'orphaned'         # the task is gone: an interrupt, or a killed scheduler
        elif STATE['stop']:
            reason = 'stopped'
        elif ends is not None and time.time() >= ends:
            reason = 'overtime'
        else:
            continue
        child.terminate()               # dispatch's TERM trap reaps the harness's process group
        try:
            child.wait(timeout=STOP_WAIT_S)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()
            stop_harness(harness)
        return reason


def stop_harness(record: Path) -> None:
    """The harness leads a session of its own, so it outlives a dispatch that had to be killed. As the scheduler
    does for a task's (forge-guard.py stop, matched by its start time). Never raises."""
    if not record.exists():
        return
    try:
        subprocess.run([sys.executable, str(SCRIPTS / 'forge-guard.py'), 'stop', str(record)], stdin=subprocess.DEVNULL,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=PREPARE_TIMEOUT_S)
    except (OSError, subprocess.SubprocessError):
        pass


def preflight(args) -> int:
    plan = Path(args.plan)
    listed = [s.strip() for s in (plan / 'shadow_qa').read_text().replace('\n', ',').split(',') if s.strip()] \
        if (plan / 'shadow_qa').exists() else []
    ok = []
    for spec in listed:
        flags = ['--yolo'] if (plan / 'yolo_qa').exists() else []
        flags.extend(service_tier_args(plan, 'qa'))
        try:
            result = subprocess.run(forge_proc.bash_cmd(DISPATCH, 'doctor', '--spec', spec, '--role', 'qa', *flags),
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=120, text=True)
        except (OSError, subprocess.SubprocessError):
            print('forge: shadow review spec %s is not usable here; it is skipped' % spec, file=sys.stderr)
            continue
        if result.returncode == 0:
            ok.append(spec)
            continue
        # Dispatch refuses a fast tier the harness cannot take (exit 3) before it checks
        # that the binary exists, and both failures share that exit. The message is how
        # they differ. Re-emit it unchanged and stop: skipping the shadow would let the
        # dwarf and the primary review run and be billed.
        text = result.stdout or ''
        if result.returncode == 3 and 'has no per-invocation fast tier' in text:
            sys.stderr.write(text)
            if text and not text.endswith('\n'):
                sys.stderr.write('\n')
            return 3
        print('forge: shadow review spec %s is not usable here; it is skipped' % spec, file=sys.stderr)
    write(plan / 'shadow_qa.ok', ','.join(ok) + '\n')
    if listed and not ok:
        print('forge: no shadow review spec is usable; shadow reviews are off for this run', file=sys.stderr)
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog='forge-shadow.py')
    sub = ap.add_subparsers(dest='command', required=True)
    p = sub.add_parser('run')
    for name in ('plan', 'task', 'worktree', 'base', 'reviewed', 'attempt', 'qa', 'tdir'):
        p.add_argument('--' + name, required=True)
    p.add_argument('--yolo', action='store_true')
    p = sub.add_parser('preflight')
    p.add_argument('--plan', required=True)
    args = ap.parse_args(argv)
    try:
        return run(args) if args.command == 'run' else preflight(args)
    except Exception:
        return 0


if __name__ == '__main__':
    sys.exit(main())
