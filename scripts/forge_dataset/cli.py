"""`forge dataset ...`: inspect the run dataset, import old runs, and the shell's capture hooks.

User-facing: status, dump, import, export, outcomes, routing, reviewers, forecast. Internal (called by forge's shell scripts, fail-open,
silent): event, invocation, plan.
"""
from __future__ import annotations

import argparse
import os
from collections import Counter
import json
import sqlite3
import sys
import time
from pathlib import Path

from . import connect, data_home, dataset_dir, enabled, read_blob, refusal, takes_no_files


def _size(path: Path) -> int:
    if path.is_file():
        return path.stat().st_size
    return sum(p.stat().st_size for p in path.rglob('*') if p.is_file()) if path.is_dir() else 0


def _human(n: int) -> str:
    for unit in ('B', 'KB', 'MB', 'GB'):
        if n < 1024 or unit == 'GB':
            return ('%d %s' % (n, unit)) if unit == 'B' else ('%.1f %s' % (n, unit))
        n /= 1024.0
    return str(n)


def _continued_sessions(db) -> dict:
    """How many dispatches asked to continue a session: reviewers' and implementers' apart.

    Counted from the dispatch events themselves. A shadow review is not required, and a
    continue that failed still counts: the file was written because continuing was requested.
    """
    counts = dict(continued_reviews=0, failed_continues=0,
                  continued_implementers=0, failed_implementer_continues=0)
    for (raw,) in db.execute(
            "SELECT data FROM events WHERE kind = 'dispatch' AND data LIKE ?",
            ('%"session_continue": "%',)):
        data = json.loads(raw)
        value = data.get('session_continue')
        dwarf = data.get('role') == 'dwarf'
        if value == 'continued':
            counts['continued_implementers' if dwarf else 'continued_reviews'] += 1
        elif value == 'failed':
            counts['failed_implementer_continues' if dwarf else 'failed_continues'] += 1
    return counts


def _outcomes(db) -> dict:
    """Recorded survival outcomes by status, and what the last harvest that wrote did (#120)."""
    from . import outcomes
    recorded = Counter()
    for (raw,) in db.execute("SELECT data FROM events WHERE kind = 'outcome'"):
        data = json.loads(raw)
        if data.get('name') == 'survival':
            recorded[data.get('status') or 'unknown'] += 1
    return dict(recorded=dict(recorded), last=outcomes.last_harvest())


def _outcomes_line(found) -> str | None:
    recorded, last = found.get('recorded') or {}, found.get('last')
    total = sum(recorded.values())
    line = 'outcomes: %d recorded' % total
    if total:
        line += ' (%s)' % ', '.join('%d %s' % (recorded[k], k.replace('_', ' ')) for k in sorted(recorded))
    if last and isinstance(last.get('at'), (int, float)):
        counts = last.get('counts') or {}
        where = os.path.basename(last['repo']) if last.get('repo') else 'every repo'
        extra = ', '.join('%d %s' % (counts[k], k.replace('_', ' ')) for k in ('not_landed', 'pending', 'deferred', 'git_error')
                          if counts.get(k))
        line += '; last harvested %s for %s: %d recorded%s' % (time.strftime('%Y-%m-%d %H:%M', time.localtime(last['at'])),
                                                               where, last.get('recorded') or 0, ', ' + extra if extra else '')
    else:
        line += '; never harvested (`forge dataset outcomes`, or the end of a run)'
    return line


def status(args) -> int:
    from . import checks
    directory = dataset_dir()
    summary = dict(path=str(directory), enabled=enabled(), exists=(directory / 'dataset.sqlite').exists())
    if summary['exists']:
        db = connect()
        try:
            summary['events'] = dict(db.execute('SELECT kind, COUNT(*) FROM events GROUP BY kind ORDER BY kind'))
            summary['by_source'] = dict(db.execute('SELECT src, COUNT(*) FROM events GROUP BY src'))
            summary['repos'] = [dict(repo=r, path=p, origin=o) for r, p, o in
                                db.execute('SELECT repo, path, origin FROM repos ORDER BY path')]
            summary['runs'] = db.execute('SELECT COUNT(DISTINCT run) FROM events WHERE run IS NOT NULL').fetchone()[0]
            last = db.execute('SELECT MAX(ts) FROM events').fetchone()[0]
            summary['last_event'] = time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(last)) if last else None
            summary['checks'] = checks.run(db, verbose=args.verbose)
            summary.update(_continued_sessions(db))
            summary['outcomes'] = _outcomes(db)
            if summary['events'].get('dispatch'):
                from . import export
                if db.execute("SELECT 1 FROM events WHERE kind = 'dispatch' AND data LIKE '%qa_shadow%' LIMIT 1").fetchone():
                    summary['shadow'] = export.agreement(export.Runs(export.Store(db)))
        finally:
            db.close()
        summary['size'] = dict(database=_size(directory / 'dataset.sqlite') + _size(directory / 'dataset.sqlite-wal'),
                               blobs=_size(directory / 'blobs'))
    errors = directory / 'errors.log'
    summary['errors'] = len(errors.read_text(errors='replace').splitlines()) if errors.exists() else 0
    legacy = data_home() / 'legacy'
    summary['legacy_archives'] = len(list(legacy.glob('*.tar.gz'))) if legacy.is_dir() else 0
    if args.json:
        print(json.dumps(summary, indent=2, sort_keys=True))
        return 0
    print('forge dataset: %s (%s)' % (summary['path'], 'capturing' if summary['enabled'] else 'off: FORGE_DATASET=off'))
    if not summary['exists']:
        print('  nothing captured yet')
    else:
        print('  size:   database %s, blobs %s' % (_human(summary['size']['database']), _human(summary['size']['blobs'])))
        print('  events: %d in %d run(s) across %d repo(s); last %s'
              % (sum(summary['events'].values()), summary['runs'], len(summary['repos']), summary['last_event']))
        print('          ' + ', '.join('%s %d' % kv for kv in summary['events'].items()))
        if summary['by_source'].get('import'):
            print('          %d imported from old run dirs' % summary['by_source']['import'])
        for line in checks.report(summary['checks']):
            print('  ' + line)
        shadow = summary.get('shadow')
        if shadow:
            rate = ' (%.0f%% agree)' % (100.0 * shadow['agree'] / shadow['pairs']) if shadow['pairs'] else ''
            print('  shadow: %d second review(s), %d usable pair(s), %d agree%s'
                  % (shadow['shadow_reviews'], shadow['pairs'], shadow['agree'], rate))
            for pair, n in shadow['by_pair'].items():
                print('          %s: %d of %d agree' % (pair, n['agree'], n['pairs']))
            print('          by effort, model and family: forge dataset pairs')
        line = _outcomes_line(summary.get('outcomes') or {})
        if line:
            print('  ' + line)
        if summary.get('continued_reviews') or summary.get('failed_continues'):
            print('  continued reviews: %d' % summary['continued_reviews'])
            print('  failed continues: %d' % summary['failed_continues'])
        if summary.get('continued_implementers') or summary.get('failed_implementer_continues'):
            print('  continued implementers: %d' % summary['continued_implementers'])
            print('  failed implementer continues: %d' % summary['failed_implementer_continues'])
    if summary['legacy_archives']:
        print('  legacy: %d archived run dir(s) kept in %s (`forge dataset import %s` re-reads them;'
              ' events already stored are skipped)' % (summary['legacy_archives'], legacy, legacy))
    if summary['errors']:
        print('  errors: %d capture failure(s) logged in %s' % (summary['errors'], errors))
    return 0


def dump(args) -> int:
    if not (dataset_dir() / 'dataset.sqlite').exists():
        return 0
    db = connect()
    try:
        where, params = [], []
        for column in ('kind', 'run', 'repo', 'task', 'src'):
            value = getattr(args, column)
            if value:
                where.append('%s = ?' % column)
                params.append(value)
        if args.since:
            where.append('ts >= ?')
            params.append(args.since)
        query = 'SELECT * FROM events%s ORDER BY ts, rid' % (' WHERE ' + ' AND '.join(where) if where else '')
        cursor = db.execute(query, params)
        names = [d[0] for d in cursor.description]
        for row in cursor:
            event = dict(zip(names, row))
            event['data'] = json.loads(event['data'])
            print(json.dumps(event, sort_keys=True))
    finally:
        db.close()
    return 0


def blob(args) -> int:
    sys.stdout.buffer.write(read_blob(args.sha))
    return 0


def _pairs(items: list | None) -> dict:
    out = {}
    for item in items or []:
        key, _, value = item.partition('=')
        if key:
            out[key] = value
    return out


def event(args) -> int:
    from .capture import point
    point(args.name, args.dir, args.task, _pairs(args.set), _pairs(args.file), repo=args.repo)
    return 0


def invocation(args) -> int:
    from .capture import invocation as record_invocation
    record_invocation(args.command, args.dir, args.rc, args.started, args.argv, args.pid)
    return 0


def plan(args) -> int:
    from .capture import plan_snapshot
    plan_snapshot(args.dir)
    return 0


def _must_write(args) -> None:
    """For the two whose point is what they put in the store. The others only read it, which they can where it takes no files."""
    error = None if args.dry_run else takes_no_files()
    if error:
        raise error


def run_import(args) -> int:
    from . import importer
    _must_write(args)
    return importer.main(args)


def run_export(args) -> int:
    from . import export
    return export.main(args)


def run_outcomes(args) -> int:
    from . import outcomes
    _must_write(args)
    return outcomes.main(args)


def run_routing(args) -> int:
    from . import routing
    return routing.main(args)


def run_reviewers(args) -> int:
    from . import reviewers
    return reviewers.main(args)


def run_facts(args) -> int:
    from . import facts
    return facts.main(args)


def run_pairs(args) -> int:
    from . import pairs
    return pairs.main(args)


def run_risk(args) -> int:
    from . import risk
    return risk.main(args)


def run_tiers(args) -> int:
    from . import tiers
    return tiers.main(args)


def run_history(args) -> int:
    from . import history
    return history.main(args)


def run_worktrees(args) -> int:
    from . import worktrees
    return worktrees.main(args)


def run_forecast(args) -> int:
    from . import forecast
    return forecast.main(args)


def slow_notes(args) -> int:
    from . import efforts
    for line in efforts.plan_notes(args.plan):
        print(line)
    return 0


def parser() -> argparse.ArgumentParser:
    top = argparse.ArgumentParser(prog='forge dataset', description='The run dataset: every run\'s inputs and outcomes.')
    sub = top.add_subparsers(dest='command', required=True)
    p = sub.add_parser('status', help='where the dataset is, what it holds, and what looks incomplete')
    p.add_argument('--json', action='store_true')
    p.add_argument('--verbose', '-v', action='store_true', help='list every incomplete item, not just counts')
    p.set_defaults(func=status)
    p = sub.add_parser('dump', help='events as JSON lines')
    for column in ('kind', 'run', 'repo', 'task', 'src'):
        p.add_argument('--' + column)
    p.add_argument('--since', type=float, help='unix time')
    p.set_defaults(func=dump)
    p = sub.add_parser('blob', help='print a stored blob by its sha')
    p.add_argument('sha')
    p.set_defaults(func=blob)
    p = sub.add_parser('import', help='capture run dirs, archives and ledgers that predate live capture')
    p.add_argument('paths', nargs='*', help='run/plan dirs, dirs to scan, or .tar.gz archives')
    p.add_argument('--registry', action='store_true', help='every run dir listed in the Jev runs registry')
    p.add_argument('--fractal', action='store_true', help='the state dir of Fractal (removed in forge 0.23): its old runs, to import before deleting it')
    p.add_argument('--ledger', action='append', default=[], metavar='REPO', help="a repo's .forge/ledger.tsv")
    p.add_argument('--include-temp', action='store_true', help='also import runs whose repo is a temp dir (test runs)')
    p.add_argument('--dry-run', action='store_true')
    p.set_defaults(func=run_import)
    p = sub.add_parser('export', help='labeled decision cases (System One JSONL) derived from outcomes')
    p.add_argument('--out', help='output dir (default: <data>/exports/forge-decisions)')
    p.add_argument('--slice', dest='slices', action='append', choices=('routing', 'retry', 'review', 'drift', 'citation', 'memory'),
                   help='only this slice; repeatable (default: all)')
    p.add_argument('--limit', type=int, help='at most this many cases per slice, spread across runs')
    p.add_argument('--seed', type=int, default=7)
    p.add_argument('--include-steered', action='store_true', help='keep attempts a person steered (forge control steer); left out by default')
    p.set_defaults(func=run_export)
    p = sub.add_parser('outcomes', help='what happened to integrated work afterwards (read-only git)')
    p.add_argument('--horizon-days', type=int, default=14, help='how long after integrate to look (default 14)')
    p.add_argument('--repo', action='append', help='only this repo; may be given more than once')
    p.add_argument('--include-temp', action='store_true', help='also repos under temp dirs (test runs)')
    p.add_argument('--dry-run', action='store_true', help='report what would be recorded, write nothing')
    p.add_argument('--deadline', type=float, metavar='SECONDS',
                   help='start no new integration after this long; the rest waits for the next harvest')
    p.add_argument('--quiet', action='store_true', help='print nothing (the automatic harvest at the end of a run)')
    p.set_defaults(func=run_outcomes)
    p = sub.add_parser('routing', help='pass rate and runtime per tier and model, and what the --explore draws say')
    p.add_argument('--repo', help='only this repo')
    p.add_argument('--since', type=float, metavar='DAYS', help='only tasks first attempted in the last DAYS days')
    p.add_argument('--json', action='store_true')
    p.add_argument('--include-steered', action='store_true', help='keep attempts a person steered (forge control steer); left out by default')
    p.set_defaults(func=run_routing)
    p = sub.add_parser('reviewers', help='how often work each reviewer passed was later reverted or rewritten (advisory)')
    p.add_argument('--horizon-days', type=int, default=14, help='the outcomes recorded at this horizon (default 14)')
    p.add_argument('--repo', help='only this repo')
    p.add_argument('--json', action='store_true')
    p.add_argument('--include-steered', action='store_true', help='keep attempts a person steered (forge control steer); left out by default')
    p.set_defaults(func=run_reviewers)
    p = sub.add_parser('facts', help="the reach, origin and evidence reviewers give findings: agreement, and what "
                                     "a gate on them would have changed (advisory)")
    p.add_argument('--repo', help='only this repo')
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=run_facts)
    p = sub.add_parser('pairs', help='two reviewers of one attempt, per pair of settings: effort within one model apart '
                                     'from model and family comparisons and controls (advisory)')
    p.add_argument('--repo', help='only this repo')
    p.add_argument('--json', action='store_true')
    p.add_argument('--include-steered', action='store_true', help='keep attempts a person steered (forge control steer); left out by default')
    p.set_defaults(func=run_pairs)
    p = sub.add_parser('risk', help="tasks by difficulty and risk together: how often they differ, and how each "
                                    "pair fared (advisory)")
    p.add_argument('--repo', help='only this repo')
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=run_risk)
    p = sub.add_parser('tiers', help="what explains results inside each difficulty tier: plan-time facts held out by "
                                     "run and adjusted for the implementer, and blind-rating agreement (advisory)")
    p.add_argument('--repo', help='only this repo')
    p.add_argument('--tier', choices=('low', 'medium', 'high'), help='only this tier')
    p.add_argument('--sample', type=int, metavar='N', help='write N past prompts for blind rating into --out')
    p.add_argument('--out', help='an empty directory for --sample')
    p.add_argument('--blind', metavar='DIR', help='agreement of DIR/ratings.tsv with the recorded tiers')
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=run_tiers)
    p = sub.add_parser('history', help="every review's findings and every learning, for forge-ui's Projects screen")
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=run_history)
    p = sub.add_parser('worktrees', help="the worktrees forge created and removed, for forge-ui's Worktrees screen")
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=run_worktrees)
    p = sub.add_parser('forecast', help="a plan's likely tokens, time and first-try pass rate, from past tasks (advisory)")
    p.add_argument('plan', help='the plan dir')
    p.add_argument('--repo', help='only history from this repo')
    p.add_argument('--json', action='store_true')
    p.add_argument('--run', action='store_true', help=argparse.SUPPRESS)   # forge-parallel.sh run: budgeted, silent, records
    p.add_argument('--notes', action='store_true', help=argparse.SUPPRESS)   # with --run: the slow-effort notes first
    p.add_argument('--spec', action='append', help=argparse.SUPPRESS)   # with --notes: a spec the task table does not have
    p.set_defaults(func=run_forecast)
    p = sub.add_parser('slow-notes', help=argparse.SUPPRESS)   # forge-parallel.sh plan: under the table
    p.add_argument('plan')
    p.set_defaults(func=slow_notes)
    p = sub.add_parser('event', help=argparse.SUPPRESS)
    p.add_argument('name')
    p.add_argument('--dir')
    p.add_argument('--task')
    p.add_argument('--repo')
    p.add_argument('--set', action='append')
    p.add_argument('--file', action='append')
    p.set_defaults(func=event)
    p = sub.add_parser('invocation', help=argparse.SUPPRESS)
    p.add_argument('command')
    p.add_argument('--dir')
    p.add_argument('--rc')
    p.add_argument('--started')
    p.add_argument('--pid')
    p.add_argument('argv', nargs=argparse.REMAINDER)
    p.set_defaults(func=invocation)
    p = sub.add_parser('plan', help=argparse.SUPPRESS)
    p.add_argument('dir')
    p.set_defaults(func=plan)
    return top


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    if getattr(args, 'argv', None) and args.argv[:1] == ['--']:
        args.argv = args.argv[1:]
    try:
        return args.func(args)
    except (OSError, sqlite3.OperationalError) as error:
        why = refusal(error)
        if why is None:
            raise
        print('forge dataset: ' + why, file=sys.stderr)
        return 1
