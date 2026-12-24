#!/usr/bin/env python3
"""Retro notes for one plan.

  record PLAN --role ROLE --dir DISPATCH [--task ID] [--attempt N] [--inbox PATH]
      Parse the dispatch's FORGE_RETRO lines (and, for a dwarf, its inbox), check them
      against the log, and store them.
  note PLAN --type T --fixable-by F --summary S [--command C --exit N --error E]
       [--blocking] [--tried TEXT]
      Record one orchestrator note. It is always claimed.
  report PLAN [--json]
      Write PLAN/retro.md from the stored notes and print its path. --json prints the
      structure instead of the path.
  issues PLAN [--json] [--all] [--choice rN=new|comment:N|skip ...] [--apply --approve HASH]
      Draft one redacted issue per forge-group pattern for forge's own repository.
      The dry run prints the text and posts nothing. --apply posts only when HASH is
      the sha256 of those drafts and choices, and remembers each answer in
      retro/handled.jsonl so the pattern is not offered again for this plan (--all does).

  signs PLAN [--json] [--save]
      Deep mode (#275): list the warning signs in the run's own records, with no model
      call. --save writes retro/signs.json (the run does this at its end with retro deep).
      The first FORGE_RETRO_DEEP_LIMIT (5) are for review; the rest are left out.
  review PLAN SIGN --outcome forge|user|normal|unsure [--record FILE --quote TEXT]
         [--summary S] [--type T]
      Record what the orchestrator found for one saved sign. Any outcome but normal also
      stores a retro note (source deep), and needs --summary, and a --record inside the
      plan dir that contains --quote. Without that evidence nothing is stored (exit 3).

Exit codes: 0 stored, reported, drafted or posted, 2 usage, 3 PLAN is not a directory,
never-send, gh is missing or unauthenticated, the approval hash does not match, or a review
has no supporting record.
`record` and `note` print each stored note as one JSON line.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import forge_retro  # noqa: E402
import forge_retro.issues as retro_issues  # noqa: E402
import forge_retro.report as retro_report  # noqa: E402
import forge_retro.signs as retro_signs  # noqa: E402


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog='forge retro',
        description='Notes on what got in a run\'s way. Kept on this machine, never in a prompt.')
    sub = parser.add_subparsers(dest='command', required=True)
    record = sub.add_parser('record', help='parse a dispatch and store its retro notes')
    record.add_argument('plan', help='the plan directory')
    record.add_argument('--role', required=True, help='the dispatch role, e.g. dwarf or qa')
    record.add_argument('--dir', required=True, dest='dispatch_dir',
                        help='the directory that holds <role>.last and <role>.log')
    record.add_argument('--task', help='task id; also writes tasks/<id>/retro.json')
    record.add_argument('--attempt', type=int, help='the attempt number')
    record.add_argument('--inbox', help="the dwarf worktree's .forge/retro-inbox.jsonl")
    note = sub.add_parser('note', help='record an orchestrator note (always claimed)')
    note.add_argument('plan', help='the plan directory')
    note.add_argument('--type', required=True, choices=forge_retro.TYPES)
    note.add_argument('--fixable-by', required=True, dest='fixable_by', choices=forge_retro.FIXABLE)
    note.add_argument('--summary', required=True)
    note.add_argument('--command', dest='command_text', help='the command that failed')
    note.add_argument('--exit', dest='exit_code', type=int, help='that command\'s exit code')
    note.add_argument('--error', help='the error text, kept up to 2 KB')
    note.add_argument('--blocking', action='store_true', help='the run could not finish without this')
    note.add_argument('--tried', help='what was tried before giving up')
    report = sub.add_parser('report', help='write retro.md from the stored notes')
    report.add_argument('plan', help='the plan directory')
    report.add_argument('--json', action='store_true', dest='as_json',
                        help='print the report structure instead of the path')
    issues = sub.add_parser('issues', help='draft redacted issues for forge\'s own repository')
    issues.add_argument('plan', help='the plan directory')
    issues.add_argument('--json', action='store_true', dest='as_json',
                        help='print the drafts as JSON')
    issues.add_argument('--all', action='store_true',
                        help='also offer the patterns already filed, commented or skipped for this plan')
    issues.add_argument('--choice', action='append', default=[],
                        help='rN=new, rN=comment:N or rN=skip; repeatable')
    issues.add_argument('--apply', action='store_true',
                        help='post the chosen drafts; requires a matching --approve hash')
    issues.add_argument('--approve', help='sha256 of the draft texts and choices to post')
    signs = sub.add_parser('signs', help="deep mode: warning signs in the run's own records")
    signs.add_argument('plan', help='the plan directory')
    signs.add_argument('--json', action='store_true', dest='as_json', help='print the signs as JSON')
    signs.add_argument('--save', action='store_true',
                       help='run the check and write retro/signs.json (the run does this with retro deep)')
    review = sub.add_parser('review', help='record the outcome of one reviewed warning sign')
    review.add_argument('plan', help='the plan directory')
    review.add_argument('sign', help='the sign id, as `forge retro signs` lists it')
    review.add_argument('--outcome', required=True, choices=retro_signs.OUTCOMES)
    review.add_argument('--record', help="the run record that shows it, relative to the plan dir")
    review.add_argument('--quote', help='text from that record (whitespace is collapsed)')
    review.add_argument('--summary', help='what the fault is, in one line (needed unless normal)')
    review.add_argument('--type', dest='note_type', choices=forge_retro.TYPES,
                        help='the note type; forge-bug for forge, other otherwise')
    return parser


def _emit(notes: list) -> None:
    if not notes:
        return
    blob = ''.join(json.dumps(note, ensure_ascii=False, sort_keys=True) + '\n' for note in notes)
    sys.stdout.buffer.write(blob.encode('utf-8'))
    sys.stdout.buffer.flush()


def _report(args) -> int:
    document, path = retro_report.write(args.plan)
    if args.as_json:
        text = json.dumps(document, ensure_ascii=False, indent=2, sort_keys=True) + '\n'
    else:
        text = str(path) + '\n'
    sys.stdout.write(text)
    sys.stdout.flush()
    return 0


def _signs(args) -> int:
    if args.save:
        retro_signs.save(args.plan)
    data = retro_signs.summary(args.plan)
    if data is None:
        # Not saved yet: show the check as it stands, written nowhere.
        found = retro_signs.check(args.plan)
        cap = retro_signs.limit()
        data = {'found': len(found), 'reviewed': 0, 'left_out': max(0, len(found) - cap),
                'pending': min(len(found), cap), 'limit': cap, 'saved': False,
                'signs': [dict(sign, left_out=index >= cap) for index, sign in enumerate(found)]}
    else:
        data['saved'] = True
    if args.as_json:
        sys.stdout.write(json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True) + '\n')
        return 0
    lines = ['%d signs: %d reviewed, %d to review, %d left out by the limit of %d%s' % (
        data['found'], data['reviewed'], data['pending'], data['left_out'], data['limit'],
        '' if data['saved'] else ' (not saved)')]
    for sign in data['signs']:
        where = sign.get('task') or 'run'
        if sign.get('attempt') is not None:
            where += ' attempt %s' % sign['attempt']
        state = sign.get('outcome') or ('left out' if sign['left_out'] else 'to review')
        lines.append('%s\t%s\t%s\t%s\t%s' % (sign['id'], state, where, sign['record'], sign['detail']))
    sys.stdout.write('\n'.join(lines) + '\n')
    return 0


def _review(args) -> int:
    try:
        result = retro_signs.review(args.plan, args.sign, args.outcome, record=args.record,
                                    quote=args.quote, summary_text=args.summary, type_=args.note_type)
    except retro_signs.Refused as error:
        sys.stderr.write('forge retro: %s; nothing was stored\n' % error)
        return 3
    retro_report.write(args.plan)
    _emit([result['note']] if result['note'] else [result['review']])
    return 0


def main(argv=None) -> int:
    args = _parser().parse_args(argv)
    try:
        if args.command == 'report':
            return _report(args)
        if args.command == 'signs':
            return _signs(args)
        if args.command == 'review':
            return _review(args)
        if args.command == 'issues':
            return retro_issues.execute(args)
        if args.command == 'record':
            notes = forge_retro.record(args.plan, args.role, args.dispatch_dir, task=args.task,
                                       attempt=args.attempt, inbox=args.inbox)
        else:
            notes = forge_retro.note(args.plan, type=args.type, fixable_by=args.fixable_by,
                                     summary=args.summary, command=args.command_text, exit=args.exit_code,
                                     error=args.error, blocking=args.blocking, tried=args.tried)
    except FileNotFoundError as error:
        sys.stderr.write('forge retro: not a plan dir: %s\n' % error)
        return 3
    _emit(notes)
    return 0


if __name__ == '__main__':
    sys.exit(main())
