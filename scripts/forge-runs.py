#!/usr/bin/env python3
"""forge runs [--repo DIR | --all] [--limit N] [--json]: this repo's recent runs, in the terminal.

Every solo run, `plan` and `run` registers its run dir (forge_registry.py); this lists them newest
first, one line each (run id, kind, age, task states, verification, final review, goal,
`after <run>` when the plan was chained, and `made with Fractal, removed in v0.23` for a run of
that removed backend) with the run dir under it, so you can see what happened
without a browser and get the dir to resume, retry or open with `forge ui open`. The repo is the
Git top level of the current directory unless
`--repo` names one; `--all` lists the runs of every repo. It reads the same run summaries as
forge-ui and never writes anything.

`forge runs rm <run-dir> [--dry-run] [--yes] [--no-archive] [--worktrees] [--branches] [--json]`
deletes a run, after its traces are in the dataset and an archive exists (scripts/forge-runs-rm.py).
`forge runs compact [RUN_DIR ... | --repo DIR | --all] [--logs] [--older-than DAYS] [--dry-run] [--json]`
keeps every run and takes back what it holds for nothing: leftover review snapshots and, with
--logs, gzipped log copies (scripts/forge-runs-compact.py). Both change things; listing never does.

`forge runs tree <run-dir> [--json]` prints a run's tasks and, under each task that was split, its subtasks
through every level, with the decision recorded for each (split, kept whole, or kept whole at a limit) and
the run's limits. A split task's subtasks are a plan of their own under it, `<run-dir>/tasks/<id>/sub`:
the list above counts them on the run's line and never lists them as runs.

`forge runs rerun <run-dir> --dwarf SPEC` and `forge runs compare <run-dir-A> <run-dir-B>` (scripts/forge-compare.py)
run a plan again under another implementer, from the same starting commit and never merging, and set two runs
side by side per task. Starting the rerun spends tokens, so it takes `--run --yes` after it has shown the forecast.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time

SKILL = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SKILL / 'scripts'))
sys.path.insert(0, str(SKILL / 'ui'))

import forge_registry  # noqa: E402
from forge_ui import reader  # noqa: E402

FIELDS = ('key', 'run_id', 'kind', 'goal', 'repo', 'path', 'created', 'updated', 'task_count', 'counts',
          'verification_status', 'final_review', 'after', 'removed', 'decomposition', 'waiting_on')


def repo_of(start: Path) -> Path:
    """The Git top level of `start`, else `start` itself: the key runs are registered under."""
    try:
        out = subprocess.run(['git', '-C', str(start), 'rev-parse', '--show-toplevel'], capture_output=True,
                             text=True, stdin=subprocess.DEVNULL, timeout=10)
        if out.returncode == 0 and out.stdout.strip():
            return Path(out.stdout.strip()).resolve()
    except (OSError, subprocess.SubprocessError):
        pass
    return start.resolve()


def registered(path: Path) -> list[str]:
    """The run dirs one registry file lists (absolute paths, comments skipped)."""
    try:
        lines = path.read_text(encoding='utf-8', errors='replace').splitlines()
    except OSError:
        return []
    return [line.strip() for line in lines if line.strip() and not line.startswith('#') and os.path.isabs(line.strip())]


def runs(repo: Path | None) -> list[dict]:
    if repo is None:
        found = reader.discover(registry=True, registry_dir=forge_registry.registry_dir())
    else:
        found = reader.discover(plans=registered(forge_registry.runs_registry(repo)), registry=False)
    result = []
    for path, source in found:
        try:
            summary = reader.summarize(path, source)
        except Exception:  # one unreadable run dir must not hide the others
            continue
        result.append({k: summary.get(k) for k in FIELDS})
    return sorted(result, key=lambda r: r['updated'] if r['updated'] is not None else float('-inf'), reverse=True)


def age(epoch, now) -> str:
    if epoch is None:
        return '?'
    s = max(0, now - epoch)
    for unit, size in (('d', 86400), ('h', 3600), ('m', 60)):
        if s >= size:
            return f'{int(s // size)}{unit} ago'
    return 'just now'


def line(run: dict, now: float, with_repo: bool = False) -> str:
    counts = ' · '.join(f'{status.lower()} {n}' for status, n in (run['counts'] or {}).items()) or 'no tasks'
    checks = ''.join(f'  {label} {run[key]}' for label, key in (('verify', 'verification_status'), ('review', 'final_review'))
                     if run.get(key))
    previous = run.get('after') or {}
    predecessor = previous.get('run_id') or previous.get('key')
    chain = f'  after {predecessor}' if predecessor else ''
    goal = str(run['goal'] or 'Untitled run').splitlines()[0]
    if len(goal) > 72:
        goal = goal[:71] + '…'
    repo = f"  {Path(run['repo']).name or run['repo']}" if with_repo and run.get('repo') else ''
    # A run of a backend forge no longer has (Fractal): still listed and readable, never run again.
    gone = run.get('removed') or {}
    removed = f"  made with {gone.get('name')}, removed in v{gone.get('since')}" if gone else ''
    # Tasks that were split (#153): their subtasks are plans of their own under the run dir, counted here.
    tree = run.get('decomposition') or {}
    split = f"  {tree['subtasks']} subtasks in {tree['split']} split task{'' if tree['split'] == 1 else 's'}" if tree.get('split') else ''
    # External steps waiting on a person (#227): which, whose, since when.
    waits = ''.join(f"  waiting on {step.get('owner') or '?'}: {step['id']}"
                    + (f" ({age(step['since'], now)})" if isinstance(step.get('since'), (int, float)) else '')
                    for step in run.get('waiting_on') or [])
    return (f"{run['run_id'] or run['key']}  {run['kind']}{repo}  {age(run['updated'], now)}  {counts}{split}{checks}{chain}{removed}"
            f"{waits}  {goal}\n    {run['path']}")


def remove(argv) -> int:
    """`forge runs rm`: loaded on demand, so listing never pays for the dataset package."""
    import importlib.util
    spec = importlib.util.spec_from_file_location('forge_runs_rm', Path(__file__).resolve().with_name('forge-runs-rm.py'))
    module = importlib.util.module_from_spec(spec)
    sys.modules['forge_runs_rm'] = module
    spec.loader.exec_module(module)
    return module.main(argv)


def compact(argv) -> int:
    """`forge runs compact`: loaded on demand, like rm."""
    import importlib.util
    spec = importlib.util.spec_from_file_location('forge_runs_compact', Path(__file__).resolve().with_name('forge-runs-compact.py'))
    module = importlib.util.module_from_spec(spec)
    sys.modules['forge_runs_compact'] = module
    spec.loader.exec_module(module)
    return module.main(argv)


def compare_runs(argv) -> int:
    """`forge runs rerun` and `forge runs compare`: loaded on demand, like rm."""
    import importlib.util
    spec = importlib.util.spec_from_file_location('forge_compare', Path(__file__).resolve().with_name('forge-compare.py'))
    module = importlib.util.module_from_spec(spec)
    sys.modules['forge_compare'] = module
    spec.loader.exec_module(module)
    return module.main(argv)


def tree(argv) -> int:
    """`forge runs tree <run-dir> [--json]`: the run's tasks and, under each task that was split, its
    subtasks through every level (#153), with the decision recorded for each and the run's limits."""
    import forge_decompose
    parser = argparse.ArgumentParser(prog='forge runs tree', description="A run's tasks and the subtasks of every task that was "
                                     'split, through every level, with the decision recorded for each. Read-only.')
    parser.add_argument('run_dir', type=Path, metavar='RUN_DIR', help='the plan dir (the one with tasks.tsv)')
    parser.add_argument('--json', action='store_true', help='print {limits, nodes} as JSON, for scripts and agents')
    args = parser.parse_args(argv)
    if not (args.run_dir / 'tasks.tsv').is_file():
        parser.error(f'{args.run_dir} is not a plan dir (no tasks.tsv); a solo run has one task and no tree')
    nodes = forge_decompose.tree(args.run_dir)
    limits = dict(forge_decompose.limits(args.run_dir), frozen=forge_decompose.is_frozen(args.run_dir))
    if args.json:
        json.dump(dict(limits=limits, nodes=nodes), sys.stdout, indent=2)
        sys.stdout.write('\n')
        return 0
    print('decomposition limits: ' + forge_decompose.describe(limits) + (' (frozen)' if limits['frozen'] else ''))
    print(forge_decompose.render(args.run_dir))
    for node in nodes:
        if node['children']:
            print(f"subtasks of {node['id']}: {forge_decompose.sub_dir(node['plan'], node['task'])}")
    return 0


def main(argv=None) -> int:
    argv = sys.argv[1:] if argv is None else list(argv)
    if argv[:1] == ['rm']:
        return remove(argv[1:])
    if argv[:1] == ['tree']:
        return tree(argv[1:])
    if argv[:1] == ['compact']:
        return compact(argv[1:])
    if argv[:1] in (['rerun'], ['compare']):
        return compare_runs(argv)
    parser = argparse.ArgumentParser(prog='forge runs', description="This repo's recent forge runs, newest first. Listing is read-only.",
                                     epilog='The subtasks of a run\'s split tasks: forge runs tree <run-dir>. '
                                            'Delete a run, keeping its traces: forge runs rm <run-dir> (forge runs rm --help). Take back the space runs '
                                            'hold for nothing, keeping every run: forge runs compact --help. Rerun a plan with another '
                                            'implementer and compare: forge runs rerun --help, forge runs compare --help')
    which = parser.add_mutually_exclusive_group()
    which.add_argument('--repo', type=Path, metavar='DIR', help='the repo whose runs to list (default: the Git top level of the current directory)')
    which.add_argument('--all', action='store_true', help='list the runs of every repo')
    parser.add_argument('--limit', type=int, default=10, metavar='N', help='at most N runs (default 10; 0 lists them all)')
    parser.add_argument('--json', action='store_true', help='print the runs as a JSON array, for scripts and agents')
    args = parser.parse_args(argv)
    if args.limit < 0:
        parser.error('--limit must be 0 or more')
    if args.repo is not None and not args.repo.is_dir():
        parser.error(f'--repo: no such directory: {args.repo}')
    repo = None if args.all else repo_of(args.repo if args.repo is not None else Path.cwd())
    closed = forge_registry.closed(repo)
    if closed:
        print(f'forge runs: {closed}', file=sys.stderr)
        return 1
    found = runs(repo)
    shown = found[:args.limit] if args.limit else found
    if args.json:
        json.dump(shown, sys.stdout, indent=2)
        sys.stdout.write('\n')
        return 0
    where = 'every repo' if repo is None else str(repo)
    if not found:
        print(f'forge runs: no runs registered for {where}')
        print('Runs register when they start (/forge "<goal>" --dwarf <model>); FORGE_RUN_REGISTRY=off turns that off.')
        return 0
    print(f'forge runs for {where}: {len(shown)} of {len(found)}, newest first')
    now = time.time()
    for run in shown:
        print(line(run, now, with_repo=repo is None))
    return 0


if __name__ == '__main__':
    sys.exit(main())
