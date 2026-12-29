#!/usr/bin/env python3
"""The QA contract: one shared review prompt, a severity vocabulary and a deterministic gate.

Subcommands, stdlib only, no network:

  qa --part head|tail|quick [--kind task|final|solo|sweep|adopt|group|script] [--threshold P0|P1|P2|P3|none]
     [--test-minutes N] [--brief FILE] [--fixes] [--whole-repo]
      Prints one piece of the QA prompt. The caller prints everything between and
      after the pieces itself (scope notes, the diff fence, the memory note and the
      "Place any learning notes before the final FORGE_VERDICT ..." sentence). quick: the
      last words to a reviewer at low effort, after all of that. --brief
      names the task's prompt.md: when it has an `Out of scope` section (#264), the tail
      lists its entries and says they bind (task, script and solo kinds). --fixes tells the
      reviewer to repair small confirmed findings in its own copy (task and solo kinds).
      --whole-repo: the task owns every file, so the tail has no rule about files outside it,
      and with --fixes a small fix may lie in a file that the change does not touch.
  dwarf [--pre-review] [--whole-repo]
      Prints the implementer rules block that callers append to the dwarf prompt;
      --pre-review adds that forge runs the affected tests before the review (#85), and
      --whole-repo leaves out the rule about files outside the task (it owns them all).
  retro --role dwarf|qa|planner|review
      Prints the retro-note instruction. Most tasks have nothing to say. Only the
      dwarf's text mentions writing .forge/retro-inbox.jsonl when a hard blocker hits.
  gate --verdict PASS|FAIL|UNKNOWN --qa-last FILE [--kind KIND] [--threshold Pn|none] [--known-issues OUT]
      Prints ONE tab-separated line
          decision <TAB> worst_confirmed <TAB> n_confirmed <TAB> n_unlabelled <TAB> n_below <TAB> reason
      (reason is findings, tests, or -) and, when findings were tolerated, writes them to OUT. --kind final
      is the gate of a whole run's review (see Final reviews below); every other kind has the same gate.
  unfix --qa-last FILE --why TEXT
      Prints the reply with each finding marked [Pn][FIXED] turned back into CONFIRMED, for a
      reviewer's repair (qa --fixes) that forge did not take.
  outside --qa-last FILE [--threshold Pn|none]
      Prints a JSON list, one object per parsed finding: n (1-based), severity (P0-P3
      or null), status, blocking (the gate's per-finding rule at the threshold) and
      outside (the paths of that finding's last {outside=…} brace).
  blocked --message FILE
      Prints a JSON list of {"path", "why"} from every FORGE_BLOCKED line. The why may
      be empty. A repeated path keeps the first line.

Severity. Reviewers label every finding P0 (data loss, security hole, crash or wrong
result on the main path), P1 (wrong behaviour on realistic input, breaks an existing
contract), P2 (edge-case bug, unusual-timing race, missing hardening) or P3 (minor).
Severity is impact; confidence stays CONFIRMED vs PLAUSIBLE.

Threshold. The threshold is the LEAST severe level that still blocks: `P2` means P0, P1
and P2 block and only P3 is tolerated; `P0` means only P0 blocks; `P3` means everything
blocks (nothing is ever tolerated). There is always one: unset (None or "") means
DEFAULT_THRESHOLD, P2, and `none` (any case) means P3, nothing tolerated.

Final reviews. The review of a whole run (kind `final`) reads work that has passed a review task by task, and its
FAIL holds all of it back. So one of the facts below counts there: a CONFIRMED finding with `reach=unusual` does not
block unless it is a P0 or the threshold is P3. It takes a state that neither ordinary use nor somebody outside
brings about (a file of the project itself damaged by hand, a built-in replaced, timing that hardly ever comes up).
What somebody outside can bring about is `reach=hostile`, a word that only this review's prompt has, and blocks like
any other. Three final reviews in a row refused a run that way, the last a change of 63 lines, for three such P2s.

The gate. A finding is BLOCKING when it is CONFIRMED with a severity at the threshold or
worse, CONFIRMED with no severity, or UNSTATED with a severity at the threshold or worse.
PLAUSIBLE findings never block, and neither do DECISION ones: a fixing reviewer (`qa --fixes`) marks
so what a retry could not settle, because the task leaves the choice open, it or a test that has to pass
asks for what causes it, or the problem was there before the change. They wait for the person who asked,
whatever their severity. A P0 one does not turn the reviewer's own FAIL into a pass, though: see `accept`.
Reported failing tests (`FORGE_TESTS: RAN — FAILED: <names>`,
`FORGE_TESTS: FAILED — <names>`, or `FORGE_TESTS_FAILED: <names>`) also block, regardless of
finding severities. decision is one of:
  - `fail` when the verdict is PASS and at least one finding is blocking or failing tests
    are reported;
  - `accept` when ALL of these hold: the verdict is FAIL; no failing tests are reported;
    at least one CONFIRMED or DECISION finding exists (a FAIL with none stays a FAIL); n_unlabelled == 0;
    every CONFIRMED finding carries a P0-P3 label and none is BLOCKING; and no
    DECISION finding is a P0: data loss or a security hole that the reviewer fails the change for is
    not merged before the person who asked has decided;
  - `keep` otherwise, and always for UNKNOWN.
The decision is a statement about the findings only; wiring it into a verdict is the
caller's job. Fail-safe means blocking: anything the parser cannot read confidently
pushes toward `keep` for a FAIL and toward `fail` for a PASS, never toward `accept`.

Recaps (#254). A retry round's reviewer may recap the last round before its own review. A block
whose first line marks it `(fixed)`, `(resolved)` or `(addressed)`, and every block in the list
under a recap title (a heading, a bold line of its own or a short `Title:` line such as
"Previous findings", "Findings from the last round" or "Recap"), is not a finding of this round
and is skipped. A block that says the finding is not fixed, still present or regressed stays a
finding, and so does a CONFIRMED block under a recap title that never says it was fixed,
resolved, addressed, rejected or withdrawn. `[FIXED]` in a finding with a severity is the reviewer's own
status for it (`qa --fixes`): only "not fixed" or "partially fixed" keeps that one open, not every "still"
in its text. The recap's list ends at the next title or at a flush-left line that is not a bullet.

Fields: worst_confirmed is the most severe label among CONFIRMED labelled findings
(`-` if none); n_confirmed counts CONFIRMED findings; n_unlabelled counts CONFIRMED
findings with no recognisable severity, plus located findings carrying a severity but
no CONFIRMED/PLAUSIBLE tag at all (neither can ever be tolerated); n_below counts
the CONFIRMED labelled findings that do not block, and DECISION ones. They are the tolerated ones,
listed in OUT whenever n_below >= 1, whatever the decision.

Parsing. The reply is cut into finding blocks. A block starts at a bullet (`-`, `*`,
`+`, `1.`, `1)`), a markdown heading, a table row, or a flush line that leads with a
severity/status tag and a file:line; it runs until the next such line at the same or a
lower indentation. Nested bullets and indented or lazy continuation lines belong to the
block; a flush-left paragraph after a blank line does not. A block is CONFIRMED when it
contains the uppercase word CONFIRMED (or a bracketed/bold `[confirmed]` in its first
line); a [DECISION] tag beside the severity beats both; CONFIRMED beats PLAUSIBLE; PLAUSIBLE-only
blocks are ignored; "NOT CONFIRMED" and
lowercase prose do not count. The severity is the first P0-P3 token of the block's first
line (`[P2]`, `(P2)`, `**P2**`, `P2:`, `P2 -` or a standalone `P2`; uppercase only).

Facts (#119). A finding may end its first line (or, wrapped, its last) with
`{reach=main|realistic|unusual origin=new|existing evidence=ran|traced|suspected|seen}` (seen: a UI
task's captures showed it, #272; a final review also has `reach=hostile`). They are
recorded in shadow and decide nothing, but for the reach in a final review (above): no other gate reads
them, and `split_facts` cuts the suffix for readers that show the line. Without one, or with one that
cannot be read, a finding is judged by its severity alone. A group
review may put `{tasks=…}` on that same line; the facts are still read when that brace follows
them, and still when the facts brace is what closes the line. `{outside=…}` is cut the same
way, on its own or beside `{tasks=…}`, in either order.

Out of scope (#264). A brief may hold an `## Out of scope` section (any heading level, closing `#`s
allowed, a heading inside fenced code ignored); `out_of_scope_entries` reads its list items, or its
paragraphs when it has none. When the review prompt carries the entries, the reviewer writes a case one
of them covers as a note, `FORGE_OUT_OF_SCOPE: <entry number> <the entry> — <file:line, the case>`,
and not as a finding. The note is a protocol line: the parser removes it like the others, so it never
blocks, and a finding the entries do not cover is parsed and gated as before. The reviewer decides
what an entry covers; forge does not check it.

Phantom findings. A reviewer may echo the contract it was given. Three layers keep that
from creating findings or blocking: (1) FORGE_VERDICT, FORGE_LEARNING, FORGE_TESTS,
FORGE_TESTS_FAILED, FORGE_RETRO, FORGE_BLOCKED and FORGE_OUT_OF_SCOPE text is removed before parsing (the verdict
line itself says "CONFIRMED"); (2) any line that is a
contiguous fragment of this module's own contract text (all parts, kinds and thresholds,
whitespace-collapsed, at least 25 characters, list marker ignored) is removed, which
covers the example bullet, the severity definitions and the instructions even when
re-wrapped; (3) a block whose first line holds the literal placeholder
`path/file.py:123` is ignored. A leftover false match can only add a finding or a
blocker, and an added CONFIRMED finding without a label blocks.

Exit codes: 0 ok (even for `keep`), 2 usage, 3 unreadable input file or unwritable OUT
file. On any nonzero exit callers must treat the decision as `keep`.
"""
from __future__ import annotations

import argparse
import collections
import functools
import json
import os
import re
import subprocess
import sys

SEVERITIES = ('P0', 'P1', 'P2', 'P3')
PLACEHOLDER = 'path/file.py:123'
KINDS = ('task', 'final', 'solo', 'sweep', 'adopt', 'group', 'script')
DEFAULT_THRESHOLD = 'P2'
QA_TEST_MINUTES = 5        # the reviewer's own test time, beyond which it says the check is too broad (#89)

Finding = collections.namedtuple('Finding', 'status severity located line text')
Finding.__doc__ = (
    'One finding block. status: CONFIRMED, PLAUSIBLE, DECISION or UNSTATED (a located, severity-'
    'tagged block with none of these words). severity: 0-3 or None. line: 1-based '
    'line number of the block start in the original text. text: the block, verbatim.')
GateResult = collections.namedtuple(
    'GateResult', 'decision worst n_confirmed n_unlabelled n_below tolerated reason')
GateResult.__doc__ = (
    'decision accept|fail|keep, worst most severe confirmed label or "-", counters, tolerated '
    'Findings tuple, and reason (findings|tests|-).')


# --- prompt text -----------------------------------------------------------------

def _rank(threshold) -> int:
    """The threshold's index (P0 = 0): None or "" is the default, `none` is P3."""
    value = str(threshold if threshold is not None else '').strip().upper() or DEFAULT_THRESHOLD
    if value == 'NONE':
        value = SEVERITIES[-1]
    if value not in SEVERITIES:
        raise ValueError('threshold must be one of ' + ', '.join(SEVERITIES) + ' or none')
    return int(value[1])


_NO_TRUST = [
    "Do not trust the implementer's own reports of which checks ran or passed (the task",
    'text may quote them); judge the diff itself.',
]

# The other half of the implementers' _HOSTILE_INPUT.
_HOSTILE_CHECK = [
    'Check what a hostile value can do: follow each value the change takes from outside the program',
    "(a request, a file, a user's text, a template, a model's answer, an argument of a public",
    'function) to where it uses it, such as HTML, SQL, a shell, a header, a URL, a file path, an',
    "expression or a lookup on an object, and try one made to break out, one that holds the format's own",
    'mark (a quote, a separator, a line break), and a broken one: bytes that do not decode, two parts',
    'that contradict each other. One that breaks out is a finding at P1 or worse, whether or not the',
    'task mentions security. Where the change has a guard, try what lies next to the cases it blocks and',
    'every other way in (by attribute and by key, say): a guard that lists known attacks where it could',
    'allow only what the feature needs is a finding. So is one that looks at another form of the value',
    'than its reader will see (not yet decoded or resolved; a browser takes https:x.org and /\\x.org for',
    "another site), or that hands on another form than it checked; and a check that the project's other",
    'code of the same kind makes (its other parsers, views or commands: look at one) and the change does',
    'not. What the task itself asks for, such as running code a user wrote, is not one: say once what it',
    'leaves open, and do not go on looking for ways around it. A guard the implementer added belongs to',
    'the change even when the task did not ask for one: report what is wrong with it, never loosen it.',
    'Then ask what its sender can do, each a finding at P1 or worse too: make the program hang or fill up',
    '(a pattern that backtracks, a part repeated or nested a thousand times, a size without a bound); find',
    'in an answer, an error, a log or a command line a secret or a part of one (a key, a token or an ID',
    'that gives access, even their own or inside a URL, unless handing it out is the task), another',
    "user's data, or whether an account exists (an unknown one must get the answer a known one gets); use",
    'what an ID names without the right to; open what the change creates (a file, a folder, an object, an',
    'address) where the project keeps its own things of that kind to fewer people; have a file they',
    'uploaded run as a page of this site (SVG or HTML that is not sent as a download); choose a name or',
    "receive a secret by redirecting a request; have another website send the request through a user's",
    'browser (a body taken without the content type that the feature reads).',
]

_HEAD = {
    'task': [
        'The implementer was asked to do the task above. Review the diff below for correctness',
        'bugs: logic errors, broken edge cases, behaviour that does not match what was asked.',
        "Also say if it solved a different problem, or touched files outside the task's scope.",
    ] + _HOSTILE_CHECK + _NO_TRUST,
    'solo': [
        'Review the diff below for correctness bugs: logic errors, broken edge cases, wrong',
        'behaviour versus what was asked. Also say if it solved a different problem than the',
        "one stated, or changed files outside the goal's scope.",
    ] + _HOSTILE_CHECK + _NO_TRUST,
    'sweep': [
        'This is a finding sweep. The implementer was asked to fix only the review findings listed in',
        'the task above (S1, S2, ...), which reviews of earlier tasks in this run left open. Your review',
        'is narrow: for each listed finding, decide from the diff below whether it is fixed, or no longer',
        'applies to the code; and check that the change breaks nothing it touches. Do not review code the',
        'diff did not change, and do not report other problems you notice there: they are not this',
        "task's work.",
    ] + _NO_TRUST,
    'adopt': [
        "This range was made outside forge, by a person or another agent, and is about to enter this run's",
        'integration branch. Review the diff below for correctness bugs, and for whether it does what the',
        'reason above says. Also say if it changes anything that reason does not cover.',
        "Do not trust the reason's claims about which checks ran or passed; judge the diff itself.",
    ],
    'final': [
        'This is the final, whole-run review. The diff below is the COMBINED result of several',
        'tasks that were implemented independently and each reviewed on its own slice only.',
        'Review it for correctness bugs, and look especially for what per-task review could not',
        'see: interactions between tasks, contract or interface mismatches between them,',
        'async or ordering races across modules, regressions of existing contracts, and',
        'anything that only breaks when the pieces run together. Also say if the combined',
        "change solved a different problem than the goal and tasks above, or touched files",
        'outside their scope.',
        *_HOSTILE_CHECK,
        "Do not trust the implementers' own reports of which checks ran or passed; judge the",
        'diff itself.',
    ],
}

# A scripted task (#142): its diff is what tasks/<id>/run produced; the reviewer judges the command
# and its result. Same tail as `task`.
_HEAD['script'] = _HEAD['task'] + [
    'This diff was produced by the command below, not written by hand. Check the command and its',
    'result: is the result complete and correct for the requirements, and did the command do only',
    'what it should? When the change is mechanical you need not read every changed file; sample it,',
    'and say what you sampled.',
]
# Group review (#140) is the task contract plus one review over several tasks. The shared
# preamble stays the task one, so a change to it reaches group; these lines are the addition.
_HEAD['group'] = _HEAD['task'] + [
    'This review covers several tasks, listed with their own requirements and acceptance',
    'criteria. Judge each task against its own criteria, and judge the combined change',
    'as a whole, including how the tasks fit together.',
]

_FINDINGS = [
    'Report findings only — do not edit any file. For each finding give the file and line,',
    'what breaks, and a concrete input that triggers it. Mark each CONFIRMED if you traced',
    'it in the code, or PLAUSIBLE if you could not fully verify it.',
]
# Opt-in (--review-fixes): the reviewer repairs what it confirms, in its own copy, and forge takes the repair as
# a commit of the task, or into a solo run's working tree (forge_take_fixes). A finding sent back costs an
# implementation and a second review: on the benches of docs/bench-loop.md, more than the first review itself. A
# repaired finding is written [FIXED], which parse_findings skips like a recap's, so only what is left can block.
_FIX_FINDINGS = [
    'Your working directory is your own copy of this change, and you finish the change there. When',
    'you confirm a finding and its fix is small and local, make the fix in your copy, check that it',
    'works, and report the finding with [FIXED] in place of [CONFIRMED], saying what you changed.',
    'forge takes your changes to tracked files on top of this change; a new file counts once you',
    '`git add` it. Do not commit, and leave no scratch files behind. Fix only what you would',
    'report: no refactoring, no restyling, no features. Leave a finding CONFIRMED when its fix is',
    "large or lies outside the task's files: the implementer gets it back. Mark it [DECISION] in",
    'place of [CONFIRMED], with its severity, when the implementer could not settle it either: the',
    'task leaves the choice open, the task itself or a test that has to pass asks for what causes',
    'it, or the problem was there before this change. It goes to the person who asked, and it does',
    'not fail the change. Two things are never open, also where older code is what breaks them:',
    'what the task says must hold, and what a hostile sender can do through the change, even when',
    'the task is silent about it. Close them, in the way that keeps every use the feature needs and',
    'every test that has to pass. Compatibility with an unsafe way is no reason to leave one: make',
    'the safe way the default, and keep the old one behind a setting.',
    '',
    'For each finding give the file and line, what breaks, and a concrete input that triggers it.',
    'Mark each CONFIRMED if you traced it in the code, or PLAUSIBLE if you could not fully verify',
    'it.',
]
FIX_KINDS = ('task', 'solo')               # a sweep, script or group review changes nothing
# A task that owns the whole repository (one task, a solo run) has no file outside it. Its reviewer was told the same as
# any other, and sent a two-line fix it had worked out back for a second round because the file was not in the change.
_BACK_WHEN_OUTSIDE = [
    'report: no refactoring, no restyling, no features. Leave a finding CONFIRMED when its fix is',
    "large or lies outside the task's files: the implementer gets it back. Mark it [DECISION] in",
]
_FIX_IN_ANY_FILE = [
    'report: no refactoring, no restyling, no features. The task owns the whole repository, so a',
    'small fix is yours in every file, also in one that the change does not touch. Leave a finding',
    'CONFIRMED when its fix is large: the implementer gets it back. Mark it [DECISION] in',
]
_at = _FIX_FINDINGS.index(_BACK_WHEN_OUTSIDE[0])
assert _FIX_FINDINGS[_at:_at + 2] == _BACK_WHEN_OUTSIDE
_FIX_FINDINGS_ANYWHERE = _FIX_FINDINGS[:_at] + _FIX_IN_ANY_FILE + _FIX_FINDINGS[_at + 2:]
# #69: task reviews returned a few findings per round. These two lines follow _FINDINGS for
# task, solo, adopt and group, so the findings rules stay one paragraph. Final and sweep omit them.
_ALL_CONFIRMED = ['List every CONFIRMED finding you find, not only the most important few.']
_SOLO_EXTRA = ['If the diff is correct, say so plainly rather than inventing something to report.']

# The reviewer's own verification, bounded to the change (#89): one reviewer re-ran a whole
# repository suite to review a one-file patch. The evidence is what the caller prints between
# the head and the tail (fail-first, pre-review tests). Checks in a brief's acceptance criteria
# take priority over the default test-minute guideline; stopped/skipped checks report PARTIAL (#223).
def _verify_lines(minutes: int = QA_TEST_MINUTES) -> list:
    if minutes <= 0:
        head = [
            'Verify within the change: run only the tests that touch the changed code (the tests the',
            'diff adds or edits, and the tests of the modules it changes), plus every check named in',
            "the task's acceptance criteria, with no separate test-minute cap (only the review",
            'timeout bounds it). Use any test evidence forge gives you above before running a test',
            'yourself. When a check touches shared infrastructure (a test helper, a build file, a',
            'lockfile) or cannot complete, report what stayed unchecked with PARTIAL instead of RAN.',
            'If a test needs a dependency your checkout does not have, do not look for it elsewhere',
            'and do not install anything: report that it could not run.',
        ]
    else:
        head = [
            'Verify within the change: run only the tests that touch the changed code (the tests the',
            'diff adds or edits, and the tests of the modules it changes), never the whole suite, and',
            "spend at most about %d minutes running tests. Checks named in the task's acceptance" % minutes,
            'criteria take priority over that %d-minute guideline: run them unless the review' % minutes,
            'timeout stops them, and never report an unrun or stopped acceptance check as RAN. Use',
            'any test evidence forge gives you above before running a test yourself. When a targeted',
            'or required check is stopped at a time limit or skipped (such as shared infrastructure),',
            'report what stayed unchecked with PARTIAL instead of RAN. If a test needs a dependency',
            'your checkout does not have, do not look for it elsewhere and do not install anything:',
            'report that it could not run.',
        ]
    return head + [
        'Say whether tests ran, on a line of its own before the verdict, in exactly one of these forms:',
        '  FORGE_TESTS: RAN',
        '  FORGE_TESTS: RAN — FAILED: <names>',
        '  FORGE_TESTS: PARTIAL — <what stopped or was skipped>',
        '  FORGE_TESTS: NOT NEEDED — why',
        '  FORGE_TESTS: COULD NOT RUN — why',
        'Use FAILED only for tests failing because of this change; mention unrelated failures in',
        'prose, like tests that still expect the old behavior and that the task says to leave alone.',
    ]


_VERIFY = _verify_lines(QA_TEST_MINUTES)

_SEVERITY = [
    'Label every finding with its severity at the start of its own bullet, in exactly this form:',
    '  - [P1][CONFIRMED] path/file.py:123 — what breaks (trigger input)',
    'One finding per bullet. Severity is about impact, not confidence; confidence is the',
    'CONFIRMED or PLAUSIBLE tag.',
    '  P0  data loss, security hole, crash or wrong result on the main path',
    '  P1  wrong behaviour on realistic input, or breaks an existing contract',
    '  P2  edge-case bug, race that needs unusual timing, missing hardening',
    '  P3  minor: cosmetic, naming, nit-level correctness',
    'End the first line of every finding with three facts about it, in braces, in this form:',
    '  - [P1][CONFIRMED] path/file.py:123 — what breaks {reach=realistic origin=new evidence=traced}',
]
_REACH = [
    '  reach     main (the main path), realistic (realistic input),',
    '            or unusual (an unusual or hostile state)',
]
# In a final review the reach counts (see "Final reviews" above), so what `unusual` stands for comes apart there: what
# somebody outside can do must still hold a run back, and what nobody brings about must not. The refused runs' reviews
# called both unusual, and most of theirs began with a file of the project itself that somebody had damaged by hand.
_REACH_IN_FINAL = [
    '  reach     main (the main path), realistic (realistic input), hostile (somebody outside can',
    '            bring it about: with a request, an upload, a link, a document they send), or',
    "            unusual (neither use nor anybody outside brings it about: one of the project's own",
    '            files damaged or swapped by hand, a built-in replaced, code that calls this against',
    '            its contract, timing that hardly ever comes up)',
]
_OTHER_FACTS = [
    '  origin    new (this change introduced it), or existing (it was there before the change)',
    '  evidence  ran (you ran it and saw it break), traced (you traced it in the code),',
    '            or suspected',
]
_FACTS_RECORDED = ['The facts are recorded for measurement only: they change neither the severity nor what blocks.']
_REACH_COUNTS = [
    'The reach decides together with the severity what blocks, as said below. The other two facts',
    'are recorded for measurement only.',
]

# The three facts of #119, recorded in shadow beside each finding's severity and confidence. They go
# at the END of the first line, never after the tags: `forge issues` would read a third tag as part
# of the location, and forge-ui strips only two.
FACTS = {'reach': ('main', 'realistic', 'hostile', 'unusual'), 'origin': ('new', 'existing'),
         'evidence': ('ran', 'traced', 'suspected', 'seen')}

# Group review (#140) attributes each finding to a member. The facts brace above is a different
# tag and may sit on the same bullet; `{tasks=…}` has to be its own brace or the two are confused.
# The facts brace still closes the line (`split_facts` reads a group that ends it). `{tasks=…}`
# sits immediately before that brace. A tasks brace written after the facts is still parsed, so a
# reviewer who ends on `{tasks=…}` does not drop the shadow measurement, but the prompt names one order.
_GROUP_ATTRIB = [
    'Attribute each finding to the task whose diff changed the file it names.',
    'When a finding is about a different task than the file suggests, or it spans',
    'several tasks, end its bullet with {tasks=a,b}, the ids of the tasks that must',
    'change. A finding with no file needs {tasks=…}.',
    'The {reach=… origin=… evidence=…} facts may sit on the same bullet. They are not',
    'the tasks tag. Write {tasks=…} in its own braces, immediately before the facts',
    'brace, so the facts brace still ends the line:',
    '  - [P1][CONFIRMED] path/file.py:123 — {tasks=a,b} {reach=realistic origin=new evidence=traced}',
]

# #149. The only fix is a file this task did not declare. The brace is its own, immediately
# before the facts, like `{tasks=…}`. Final, sweep and adopt do not say it: those reviews
# are not sending one task back to edit its own files. outside-stop reads the brace.
# The example is one line: tail lines other than the two verdict lines are at most 95
# characters, and it keeps path/file.py:123 so an echoed bullet is not a finding.
_OUTSIDE = [
    'When the only fix for a finding is a change in a file outside the files this task',
    'declared, end the finding\'s first line with {outside=<repo-relative path>},',
    'several paths comma-separated. Write {outside=…} in its own braces,',
    'immediately before the facts brace, like the tasks tag. Use it only when the fix',
    'cannot be made inside the task\'s files:',
    '  - [P1][CONFIRMED] path/file.py:123 — {outside=a.py,b.py} {reach=main origin=new evidence=ran}',
]

_SWEEP_FINDINGS = [
    'Report findings only — do not edit any file. A finding here is a regression the change',
    'introduced: give its file and line, what breaks, and a concrete input that triggers it. Mark it',
    'CONFIRMED if you traced it in the code, or PLAUSIBLE if you could not fully verify it.',
]

_SWEEP_STATUS = [
    'Then give one line for every listed finding, in exactly this form (its own S number):',
    '  - S<n>: FIXED',
    '  - S<n>: NOT FIXED — what is still wrong',
    'FIXED means the diff removes the problem, or the code it pointed at no longer has it. Do not',
    'repeat a NOT FIXED finding as a finding bullet; its line is enough.',
]

_FIXED_FORM = ['A finding you fixed takes the same form, with FIXED for CONFIRMED:',
               '  - [P2][FIXED] path/file.py:123 — what broke, and what you changed (trigger input)',
               'and so does one for the person who asked, with DECISION:',
               '  - [P2][DECISION] path/file.py:123 — what breaks, and what they have to decide']
_CHECKED_FIXES = [
    'forge checks the verdict against your findings: a PASS that lists a blocking CONFIRMED finding',
    'is turned into FAIL. Judge the change as your fixes leave it: a finding you marked [FIXED] is',
    'settled, and neither it nor a [DECISION] blocks.',
]
_CHECKED = [
    'forge checks the verdict against your findings: a PASS that lists a blocking CONFIRMED',
    'finding is turned into FAIL. List only problems still present in the code under review;',
    'never list a fixed problem as a finding.',
]


# #264: a brief's `## Out of scope` entries bind the review. A covered case is a note on a protocol
# line, which the parser removes, so it can never block; anything else is a finding as before. The
# entries follow these lines, numbered, so the note can name one. Lines stay under 96 characters.
OUT_OF_SCOPE_KINDS = ('task', 'solo', 'group', 'script')
_OUT_OF_SCOPE = [
    'The brief lists cases that are out of scope for this task. These entries bind your review:',
    'a case one of them covers is not part of the task, so do not report it as a finding, whatever',
    'its severity, and do not let it decide your verdict. Write it as a note instead, on a line',
    'of its own, naming the entry that covers it:',
    '  FORGE_OUT_OF_SCOPE: <entry number> <the entry, in a few words> — <file:line, the case>',
    'Use a note only for a case an entry plainly covers. A problem no entry covers is a finding',
    'as usual, and blocks at the threshold as usual. The entries:',
]


def _out_of_scope_clause(entries) -> list:
    """The binding paragraph and the numbered entries; [] for none. An entry is a string, or a
    (label, text) pair when the caller numbers them itself (a group review: `<task>.<n>`)."""
    rows = []
    for number, entry in enumerate(entries or (), 1):
        label, text = entry if isinstance(entry, (tuple, list)) else (str(number), entry)
        text = ' '.join(str(text).split())
        if text:
            rows.append('  %s. %s' % (label, text))
    return _OUT_OF_SCOPE + rows if rows else []


def _reach_counts(rank: int, kind: str) -> bool:
    """Whether the gate reads a finding's reach: in a final review, unless its threshold lets nothing through."""
    return kind == 'final' and rank < len(SEVERITIES) - 1


def _severity_clause(rank: int, kind: str) -> list:
    return (_SEVERITY + (_REACH_IN_FINAL if kind == 'final' else _REACH) + _OTHER_FACTS
            + (_REACH_COUNTS if _reach_counts(rank, kind) else _FACTS_RECORDED))


def _threshold_clause(rank: int, kind: str = 'task') -> list:
    name = SEVERITIES[rank]
    blocking = ', '.join(SEVERITIES[:rank + 1])
    if rank == len(SEVERITIES) - 1:
        lines = ['Blocking threshold: %s. Every severity (%s) is BLOCKING, so any CONFIRMED' % (name, blocking),
                 'finding justifies FAIL.']
    else:
        tolerated = ', '.join(SEVERITIES[rank + 1:])
        lines = ['Blocking threshold: %s. Findings at %s or worse (%s) are BLOCKING. A' % (name, name, blocking),
                 'CONFIRMED finding at a lower severity (%s) is recorded as a known issue and does' % tolerated,
                 'not by itself justify FAIL. Give FAIL if and only if at least one CONFIRMED',
                 'finding is blocking.']
        if kind == 'sweep':                 # the verdict lines below say when a sweep fails
            lines[-2:] = ['not by itself justify FAIL.']
        if kind == 'final':
            lines[-2:] = ['not by itself justify FAIL. Neither does one with reach=unusual, unless it is a P0: every',
                          'task had a review of its own, and a state that hardly ever comes up does not hold a',
                          'whole run back. Give FAIL if and only if at least one CONFIRMED finding is blocking.']
    lines += ['File tests that fail with this change (new, or passed without it) as a CONFIRMED',
              'finding at %s or worse (they block); mention unrelated failures, and tests the' % name,
              'task says to leave alone, in prose.']
    return lines + ['A CONFIRMED finding without a severity tag counts as blocking.']


# Behind the head, where the repository held no program: the implementer was told to go beyond the letter of the task.
_NEW_PROGRAM_REVIEW = [
    'The repository held no program before this change, so the implementer was told to work out what the',
    'task leaves open: more than the task names is no finding, and nothing to take away. A thing that the',
    'task names and that a person cannot do from beginning to end is one.',
]


def qa_text(part: str, kind: str = 'task', threshold=None, test_minutes=None, out_of_scope=None,
            fixes: bool = False, whole_repo: bool = False, new_program: bool = False) -> str:
    """One shared piece of the QA prompt, newline-terminated, no leading/trailing blank.

    out_of_scope: the brief's out-of-scope entries (out_of_scope_entries), for the tail of a task,
    script, solo or group review; other kinds and an empty list print no paragraph.
    fixes: the reviewer repairs what it confirms (FIX_KINDS only).
    whole_repo: the task owns every file, so no fix lies outside it.
    new_program: the repository held no program before the change (head only)."""
    if kind not in KINDS:
        raise ValueError('kind must be one of ' + ', '.join(KINDS))
    if fixes and kind not in FIX_KINDS:
        raise ValueError('fixes goes with the kinds ' + ', '.join(FIX_KINDS))
    rank = _rank(threshold)
    if part == 'head':
        return '\n'.join(_HEAD[kind] + (_NEW_PROGRAM_REVIEW if new_program else [])) + '\n'
    if part == 'quick':
        return '\n'.join(_QUICK) + '\n'
    if part != 'tail':
        raise ValueError('part must be head, tail or quick')
    minutes = QA_TEST_MINUTES if test_minutes is None else int(test_minutes)
    if minutes < 0:
        raise ValueError('test_minutes must be non-negative')
    fixing = _FIX_FINDINGS_ANYWHERE if whole_repo else _FIX_FINDINGS
    lines = list(_SWEEP_FINDINGS if kind == 'sweep' else fixing if fixes else _FINDINGS)
    if kind in ('task', 'solo', 'adopt', 'group', 'script'):
        lines += _ALL_CONFIRMED + _SOLO_EXTRA
    lines += [''] + _verify_lines(minutes)
    lines += [''] + _severity_clause(rank, kind) + (_FIXED_FORM if fixes else [])
    if kind in ('task', 'solo', 'group', 'script') and not whole_repo:
        lines += [''] + _OUTSIDE
    if kind == 'group':
        lines += [''] + _GROUP_ATTRIB
    lines += [''] + _threshold_clause(rank, kind) + (_CHECKED_FIXES if fixes else _CHECKED)
    scope = _out_of_scope_clause(out_of_scope) if kind in OUT_OF_SCOPE_KINDS else []
    if scope:
        lines += [''] + scope
    if kind == 'sweep':
        lines += [''] + _SWEEP_STATUS
        where = ' at the blocking threshold (%s or worse)' % SEVERITIES[rank]
        verdicts = ['  FORGE_VERDICT: PASS   — at least one listed finding is FIXED, and no CONFIRMED regression%s' % where,
                    '  FORGE_VERDICT: FAIL   — no listed finding is FIXED, or a CONFIRMED regression%s' % where]
    else:
        where = '(%s or worse)%s' % (SEVERITIES[rank], ', reach=unusual aside' if _reach_counts(rank, kind) else '')
        verdicts = ['  FORGE_VERDICT: PASS   — no CONFIRMED finding at the blocking threshold ' + where,
                    '  FORGE_VERDICT: FAIL   — at least one CONFIRMED finding at the blocking threshold ' + where]
    lines += ['', 'End your reply with exactly one line:'] + verdicts
    return '\n'.join(lines) + '\n'


# The last words of the prompt of a reviewer at low effort (forge_quick_review). Nearly all of such a review is one long
# thought before its first test. These cut its time at the model by a third and repair about as much; the replays are in
# docs/bench-loop.md, iteration 26. A person who sets a higher effort asks for the long look, and gets it.
_QUICK = [
    'The change waits for this review, so be quick about it. Read the diff once with the points above in',
    'mind, then put the two or three things you trust least to the test, in one script that gives each',
    'of them ten seconds and ends after thirty, instead of working everything out in your head. Where',
    'the change reads data that a stranger may have made, one of them is the input that a hostile one',
    'would try first: nested a thousand deep, broken or contradicting itself. One try settles more than',
    'a long thought, unless it has to build the project first: then read, and go by what the implementer',
    'ran. When they hold, say so and pass the change.',
]


# The implementer's last message, behind the prompt of a reviewer that repairs (forge_review_said). Of 109 lost runs that
# could have been won, ten had named the very hole in it ("files are still served inline, so uploaded HTML can run scripts"),
# and no reviewer saw that. Replayed with the message and with the word on compatibility above, a reviewer closed such a hole
# in five of six tries, in place of one of six. See docs/bench-loop.md, "What an implementer knows".
_SAID = [
    "The implementer's last message, word for word. What it claims to have run or checked is no evidence.",
    'What it says it left open is yours to settle: a hole that someone hostile could use through this',
    'change you close, unless a test that has to pass needs it.',
]
_SAID_TO_NO_FIXER = _SAID[:1]
_SAID_CAP = 8 * 1024
_FORGE_LINE = re.compile(r'^\W*FORGE_[A-Z_]+:')


def said_text(message: str) -> str:
    """The implementer's last message as a reviewer gets it, or '' for none: quoted, without the lines that are for forge.
    No line of it may open a ```diff fence: forge-ui and the dataset take a prompt's last one as the change."""
    kept = '\n'.join(line for line in message.splitlines() if not _FORGE_LINE.match(line)).strip().replace('```diff', '```text')
    if not kept:
        return ''
    raw = kept.encode('utf-8', 'replace')
    if len(raw) > _SAID_CAP:
        kept = raw[:_SAID_CAP].decode('utf-8', 'ignore') + '\n[... the message continues; cut here ...]'
    return '\n'.join(_SAID + [''] + [('> ' + line).rstrip() for line in kept.splitlines()]) + '\n'


# The implementer's rules, short on purpose: a session reads them on every attempt and answers each one in its report.
# docs/bench-loop.md, iterations 8 and 10, has what they earn and what they cost. Cut one only with a bench: the rule on
# hostile input holds in full and fails in a third of its words, the others hold just as well in half of theirs.
# The time limit: of 4,806 commands in 608 runs of the loop, the six that went to the shell's own limit of ten minutes
# were all stuck tests, most of them behind a `tail` that showed nothing, and one session waited half an hour for the same
# one. Of the runs that ended by themselves, only one project's browser tests and one whole suite took over three minutes.
# "Three minutes, or what it is known to need" was not enough: the next session guessed seven and a half, and sat them out.
_VERIFY_SCOPE = (
    '- Run what you built once, then the tests your change affects and any check the task names, not',
    '  the whole suite or repo-wide lint, format or type checks. Give each run three minutes at most,',
    '  longer only when you saw it need longer. One that reaches its limit mostly hangs: stop it and',
    '  run less. Finish every run before your last message. It has 120 words at most, and says what you',
    '  ran and what it returned, or that you could not.',
)

# When the run verifies the repository, a task that names the whole suite in its acceptance criteria
# no longer buys a full run per attempt: forge runs it once at the end of the run.
_VERIFY_SCOPE_AFTER_MERGE = (
    '- Run what you built once, then the tests your change affects. Never run the whole suite or',
    '  repo-wide lint, format or type checks, even when the task or its acceptance criteria name them:',
    "  forge runs the repository's verification once at the end of the run. Report it as left to forge.",
    '  Give each run three minutes at most, longer only when you saw it need longer. One that reaches',
    '  its limit mostly hangs: stop it and run less. Finish every run before your last message. It has',
    '  120 words at most, and says what you ran and what it returned, or that you could not.',
)

# Build what was asked. On 11 Web-Bench projects the implementer lost more hidden tests to things nobody
# asked for (an extra button, a helper class on a named element, a placeholder option, a wrapper around a
# named text) and to one-sided checks of its own work than to requirements it missed. The user-interface
# sentences are the readings most setups got wrong there: a score kept in a second field beside its buttons,
# a checkbox for a number because the task calls the control so, edited text known from events alone, a
# submit button of the page that works before the script has added the form's fields, menu items and links
# that do not apply, a submitted form still in the page. See docs/bench-loop.md.
_BUILD_WHAT_WAS_ASKED = (
    '- Build what the task says and nothing it does not ask for. Never move or change a name, place, size',
    '  or count that it states, not even to make another part fit: work that part out around it. Where',
    '  the task leaves something open, take the plainest reading and name it in your report.',
)

# A repository that holds no program yet. The rule above keeps a change small, and it kept whole programs thin: on the
# pages of ArtifactsBench, each asked for in a few sentences, forge's lay 9 to 16 points behind plain Claude Code's, with
# an upload list where plain had thought of the evening it is used on. Said in a third of the words ("build what they would
# miss on the first day") it lost points again. The last line is for sessions that wrote a page of 130 KB in one command,
# were refused, and wrote it anew. See docs/bench-loop.md, "Whole programs".
_BUILD_THE_PROGRAM = (
    '- Build what the task says. Never move or change a name, place, size or count that it states, not',
    '  even to make another part fit: work that part out around it.',
    '- The repository holds no program yet, so this task asks for a whole one. What it leaves open is',
    '  yours to work out, the way somebody would who has to use the program every day. Take each thing',
    '  that the task names, and the people who do it: what they need to see first, what they want to do',
    '  next, how they change it or take it back, what they see while there is nothing yet and when',
    '  something fails, who may see it and who may not. Where a thing follows a rule (when, for whom,',
    '  how much), let them set the rule. Build what these people would miss on the first day, with',
    '  example data that shows it at work, and leave out what nobody would use twice. Name the choices',
    '  you made in your report.',
    '- Give it the looks of a finished product: an idea of its own for type, colour and layout, the',
    '  first thing to do easy to find, no large empty part, text that is easy to read in a wide window',
    '  and in a narrow one. Look at a picture of every screen and state once, and mend what looks',
    '  unfinished. Write a long file in parts of 60 KB at most: a shell refuses a command of more than',
    '  128 KB.',
)

_IN_AN_INTERFACE = (
    '- In a user interface use native controls that hold the value themselves, not a copy in another',
    '  field (one choice of several, a score or a rating is a radio group; a number is a number field,',
    '  whatever the task calls the control), and read text edited in place from the page when you save',
    '  it. A button, menu item or link stays hidden until it works, also one that the page already has (a',
    "  form's submit button: until the script has added the fields), and shows only when and to whom it",
    '  applies. Leave nothing in the page of a form that was closed or submitted.',
)

# Hostile input. On ten SusVibes tasks (features whose upstream version once shipped a CVE) every setup wrote working
# code, and four in ten or fewer were safe: nothing in the prompts asked what a hostile value could do. The rule
# names where such a value does harm, because "write secure code" alone changes little. See docs/bench-loop.md.
# A list of 15 more kinds, each with the way to build it safely, stood below it for a day. It won nothing on the 17 tasks
# that ran with and without it, it cost more, and new servers got headers and file rights that nobody had asked for. An
# implementer takes a rule at its word: "a cookie: Secure" broke the login of servers that speak plain HTTP.
_HOSTILE_INPUT = (
    "- A value from outside the program (a request, a file, a user's text, a template, a model's answer,",
    '  an argument of a public function) may be hostile, even when the task does not say so. Where one',
    '  goes into HTML, SQL, a shell, a header, a URL, a path, an expression or a lookup on an object:',
    '  escape free text; allow only the names, identifiers and paths the feature needs, on every way in,',
    '  and refuse the rest with the error this program gives for any other bad value. Check it as its',
    '  reader will see it (decoded, resolved; a browser takes https:x.org and /\\x.org for another site),',
    '  and use the form that you checked.',
    '- Its sender may be hostile too. No value may hang the program or fill it up: bound each size, count',
    '  and nesting depth it sets, take a repeated part once or refuse it, and run no pattern over it or',
    '  built from it that can backtrack. No answer, error, log or command line shows a secret (a key, a',
    '  token, an ID that gives access), not even to its owner or inside a URL, unless that is the task;',
    "  nor another user's data, nor whether an account exists (an unknown one gets the answer a known one",
    '  gets). Check that the sender may use what an ID names, and open what you create (a file, an',
    '  object, an address) to no more people than the project does with its own. Send an uploaded file as',
    "  a download unless its type can't run script. A redirect's target is its sender's choice: take no",
    "  name from it and send it no secret. Another website can send a request through a user's browser:",
    '  take a body only when it is declared as the content type the feature reads.',
    '- Where the program already guards a place like the one you build (a check of rights, a limit on',
    '  wrong passwords, an escape), guard yours too, by the same means.',
)

# What a planner has to know of them, or it writes a design into a task that they forbid: an implementer follows its
# task over these rules. forge-planner.py puts them into its prompts. See docs/bench-loop.md, "One task or a plan".
DESIGN_RULES = (*_BUILD_WHAT_WAS_ASKED, *_IN_AN_INTERFACE, *_HOSTILE_INPUT)


# #149. Do not edit a file the task does not own. outside-stop reads these lines. A task that owns the whole
# repository has no such file, and is not told.
_OWN_FILES = (
    "- When a fix you need is in a file outside your task's files, do not edit that file: finish your",
    '  work, then end your final message with one line per path,',
    '  FORGE_BLOCKED: <path>: <why>',
)

_DWARF = [
    '## Implementer rules',
    _BUILD_WHAT_WAS_ASKED,
    _IN_AN_INTERFACE,
    _HOSTILE_INPUT,
    _VERIFY_SCOPE,
    '- Do not run git commit, checkout, switch, reset, stash or rebase, and leave no process running.',
    _OWN_FILES,
]


_DWARF_PRE_REVIEW = [
    '- forge runs the tests this change affects before the review, and a failure comes back to',
    '  you instead of a review: you need not repeat them exhaustively, but report what you ran.',
]


# Retro notes (#132). Silence is the default: the task being hard is not a note. Only the
# dwarf can be blocked before it has a final message, so only that text mentions the inbox.
RETRO_ROLES = ('dwarf', 'qa', 'planner', 'review')
_RETRO = [
    'Most tasks have nothing to report. Write a retro note only for an obstacle that came',
    'from forge, this machine, or the instructions. The task\'s own difficulty does not',
    'belong here: a hard task is not a note.',
    'When you do have one, put it on a line of its own in your final message, as JSON:',
    '  FORGE_RETRO: {"type":"sandbox","fixable_by":"user","summary":"the sandbox blocked git push","evidence":{"command":"git push","exit":128,"error":"fatal: unable to access"},"blocking":true,"tried":"retried the push once"}',
    'type is one of environment, sandbox, tooling, prompt, forge-bug, other.',
    'fixable_by is one of user, forge, unsure.',
    'summary is one line. evidence is the command, its exit code and the error text',
    '(keep the error under 2 KB). blocking is true when you could not finish without it.',
    'tried is what you did before giving up. Omit the line when there is nothing to say.',
]
_RETRO_INBOX = [
    'If a hard blocker hits before you can finish, append that same JSON object as one',
    'line to .forge/retro-inbox.jsonl in this worktree, at that moment. .forge is already',
    'excluded from diffs and commits.',
]


def retro_text(role: str) -> str:
    """The retro-note instruction for one role, newline-terminated."""
    if role not in RETRO_ROLES:
        raise ValueError('role must be one of ' + ', '.join(RETRO_ROLES))
    lines = list(_RETRO)
    if role == 'dwarf':
        lines += [''] + _RETRO_INBOX
    return '\n'.join(lines) + '\n'


def _swapped(prompt: str, pairs) -> str:
    for told, other in pairs:
        head, found, tail = prompt.rpartition('\n'.join(told) + '\n')     # the last one: a task may quote the text
        if found:
            prompt = head + ''.join(line + '\n' for line in other) + tail
    return prompt


def without_fixes(prompt: str) -> str:
    """A review prompt written with `fixes`, for a second reviewer of the same change that must not repair it
    (forge-shadow.py)."""
    return _swapped(prompt, ((_FIX_FINDINGS, _FINDINGS), (_FIX_FINDINGS_ANYWHERE, _FINDINGS), (_FIXED_FORM, []),
                             (_CHECKED_FIXES, _CHECKED), (_SAID, _SAID_TO_NO_FIXER)))


def without_quick(prompt: str) -> str:
    """A review prompt written for low effort, for a second reviewer at a higher one (forge-shadow.py)."""
    return _swapped(prompt, ((_QUICK, []),))


def dwarf_text(pre_review: bool = False, verify_after_merge: bool = False, whole_repo: bool = False,
               new_program: bool = False) -> str:
    """The implementer rules block, newline-terminated."""
    lines = []
    for line in _DWARF:
        if whole_repo and line is _OWN_FILES:
            continue
        if line is _BUILD_WHAT_WAS_ASKED:
            lines.extend(_BUILD_THE_PROGRAM if new_program else _BUILD_WHAT_WAS_ASKED)
        elif line is _VERIFY_SCOPE:
            lines.extend(_VERIFY_SCOPE_AFTER_MERGE if verify_after_merge else _VERIFY_SCOPE)
        elif isinstance(line, tuple):
            lines.extend(line)
        else:
            lines.append(line)
    return '\n'.join(lines + (_DWARF_PRE_REVIEW if pre_review else [])) + '\n'


# What a repository without a program may hold. Everything else counts as one, so a language that nobody thought of
# here is never told that there is nothing.
_NOTE_NAMES = {'readme', 'license', 'licence', 'copying', 'notice', 'authors', 'contributors', 'contributing', 'codeowners',
               'changelog', 'changes', 'history', 'version', 'requirements', 'spec', 'notes', 'todo', 'prompt'}    # and with .txt
_NOTE_SUFFIXES = {'.md', '.markdown', '.rst', '.adoc', '.pdf', '.docx', '.odt', '.png', '.jpg', '.jpeg', '.gif', '.webp',
                  '.svg', '.ico'}
_SETTING_SUFFIXES = {'.json', '.yaml', '.yml', '.toml', '.lock', '.lockb', '.ini', '.cfg', '.csv', '.mod', '.sum'}    # at the top
_SERVICE_NAMES = ('openapi', 'swagger', 'asyncapi')

# The first line of a service's description: OpenAPI or AsyncAPI, a GraphQL schema, gRPC. It says all that the program takes
# and gives, so little is left open. With the rules for a whole program the small servers of BaxBench cost twice as much and
# took twice as long for the same score, and half of them got a web page that nobody had asked for (docs/bench-loop.md,
# "Whole programs").
_SERVICE = re.compile(r'''^[^\w\n]*(?:(?:%s)["']?[ \t]*:[ \t]*["']?\d|'''
                      r'''(?:(?:extend[ \t]+)?type[ \t]+(?:Query|Mutation)|service[ \t]+\w+)[ \t]*\{)'''
                      % '|'.join(_SERVICE_NAMES), re.MULTILINE)


def holds_program(repo, at=None) -> bool:
    """Whether the repository holds more than notes, pictures, and the settings and manifests of an empty project:
    in the commit `at`, or without one in the checkout, committed or not. The description of a service is more."""
    names = ['ls-tree', '-r', '-z', '--name-only', '--full-tree', at] if at else \
        ['ls-files', '-z', '--full-name', '--cached', '--others', '--exclude-standard', ':/']
    out = subprocess.run(['git', '-C', str(repo), *names], capture_output=True, check=False)
    if out.returncode:
        return True
    for name in out.stdout.decode('utf-8', 'surrogateescape').lower().split('\0'):
        parts = name.split('/')
        stem, suffix = os.path.splitext(parts[-1])
        if not name or any(part.startswith('.') for part in parts) or parts[0] in ('doc', 'docs') \
                or suffix in _NOTE_SUFFIXES or suffix in ('', '.txt') and stem in _NOTE_NAMES \
                or suffix in _SETTING_SUFFIXES and len(parts) == 1 and stem not in _SERVICE_NAMES:
            continue
        return True
    return False


def whole_program(repo, request: str = '', at=None) -> bool:
    """Whether a request is for a whole program with much of it left open: the repository holds none yet (in the commit
    `at`, where one is named), and the request brings no description of a service."""
    return not _SERVICE.search(request) and not holds_program(repo, at)


# --- parsing ---------------------------------------------------------------------

_PROTOCOL = re.compile(r'FORGE_(?:VERDICT|LEARNING|TESTS(?:_FAILED)?|RETRO|BLOCKED|OUT_OF_SCOPE):.*$')
_QUOTE = re.compile(r'^\s*(?:>[ \t]?)+')
_MARKER = re.compile(r'^(?:[-*+•–]|\d{1,3}[.)]|#{1,6})\s+')
_HEADING = re.compile(r'^ {0,3}#{1,6}[ \t]+\S')
_BULLET = re.compile(r'^\s*(?:[-*+•–]|\d{1,3}[.)])[ \t]+\S')
_TABLE = re.compile(r'^\s*\|')
_LEAD = re.compile(r'^\s*[*_\[(]*(?:P[0-3]|CONFIRMED|PLAUSIBLE)(?![\w])')
_LOCATION = re.compile(r'[\w./\\-]+\.\w+:\d+|\b[Ll]ines? \d+')
# P0-P3 as a standalone token: not glued to a word, path or range (P1.py, src/P1/x, P1-P2).
_SEVERITY_TOKEN = re.compile(r'(?<![\w/.\\-])P([0-3])(?![\w/\\])(?!\.\w)(?!-\w)')
_CONFIRMED = re.compile(r'\bCONFIRMED\b')
_NOT_CONFIRMED = re.compile(r'\b(?i:not)\s+CONFIRMED\b|\bNON-CONFIRMED\b')
_CONFIRMED_TAG = re.compile(r'\[\s*confirmed\s*\]|\*\*\s*confirmed\s*\*\*', re.IGNORECASE)
_PLAUSIBLE = re.compile(r'\bPLAUSIBLE\b')
# Only the tag beside the severity: a finding's prose may well speak of a decision.
_DECISION = re.compile(r'\bP[0-3][\]):*_ \t]*[\[(*_]+[ \t]*DECISION\b|\[[ \t]*DECISION[ \t]*\][\[(*_ \t]*P[0-3]\b')
_MIN_ECHO = 25


def _collapse(text: str) -> str:
    return ' '.join(text.split())


@functools.lru_cache(maxsize=None)
def _contract_flat() -> str:
    parts = [dwarf_text(), dwarf_text(verify_after_merge=True), dwarf_text(new_program=True), '\n'.join(_NEW_PROGRAM_REVIEW)]
    for kind in KINDS:
        for part in ('head', 'tail'):
            for threshold in SEVERITIES:    # None and `none` render one of these
                parts.append(qa_text(part, kind, threshold))
                if kind in FIX_KINDS:
                    parts.append(qa_text(part, kind, threshold, fixes=True))
    for role in RETRO_ROLES:                # an echoed retro instruction is not a finding either
        parts.append(retro_text(role))
    parts += ['\n'.join(_OUT_OF_SCOPE), qa_text('quick')]
    return _collapse(' '.join(parts))


def _clean(text: str) -> list:
    """(line number, line) pairs with protocol lines, quotes and echoed contract removed."""
    flat = _contract_flat()
    out = []
    for number, raw in enumerate(text.replace('\r\n', '\n').replace('\r', '\n').split('\n'), 1):
        raw = raw.expandtabs(4)
        line = _PROTOCOL.sub('', raw)
        if line != raw and not line.strip(' \t*_`>+-'):
            continue
        line = _QUOTE.sub('', line).rstrip()
        core = _collapse(_MARKER.sub('', line.strip()))
        # A wrapped finding's facts on a line of their own can match the example's suffix word for word.
        if len(core) >= _MIN_ECHO and core in flat and split_facts(core)[0].strip():
            continue
        out.append((number, line))
    return out


def _starts_block(line: str) -> bool:
    if _HEADING.match(line) or _BULLET.match(line) or _TABLE.match(line):
        return True
    return bool(_LEAD.match(line) and _LOCATION.search(line))


# A retry round's reviewer often recaps the last round before its own review (#254). A recap is
# not a finding of this round: a block under a recap heading ("Previous findings", "Findings from
# the last round", ...) or one whose first line says `(fixed)` is skipped, unless it says the
# finding is still there. Fail-safe: anything that reads as still open stays a finding.
_RECAP_TITLE = re.compile(
    r'^(?:recap\b|(?:previous|prior|earlier|last|past)\s+(?:round\'?s?\s+|review\'?s?\s+)?'
    r'(?:findings?|issues?|round|review|feedback)\b'
    r'|(?:findings?|issues?|feedback)\s+(?:from|of)\s+(?:the\s+)?(?:previous|prior|earlier|last)\b)',
    re.IGNORECASE)
# A bold line of its own, `**Previous findings**` or `__Previous findings:__`, titles a section.
_BOLD_TITLE = re.compile(r'^\s*(\*\*|__)(?P<title>[^*_\n]+?)\1[ \t]*:?[ \t]*$')
_PLAIN_TITLE = re.compile(r'^(?P<title>[^\s*_#|>-][^:\n]{0,60}):[ \t]*$')
_FIXED = re.compile(r'[(\[][ \t]*(?:now[ \t]+|all[ \t]+)?(?:fixed|resolved|addressed)[ \t]*[.!]?[ \t]*[)\]]',
                    re.IGNORECASE)
_NOT_FIXED = re.compile(r'\b(?:not|un|partially|partly)[ \t-]*(?:fixed|resolved|addressed)\b', re.IGNORECASE)
_STILL_OPEN = re.compile(r'\bstill[ \t]+(?:present|open|there|broken|happens|fails|reproduces)\b|\bregress', re.IGNORECASE)


def _section_title(line: str):
    """The title a heading, a bold line of its own or a short `Title:` line gives, else None."""
    if _HEADING.match(line):
        return re.sub(r'^\s*#+\s*', '', line).strip(' \t*_:')
    if _BULLET.match(line):
        return None
    match = _BOLD_TITLE.match(line) or _PLAIN_TITLE.match(line)
    return match.group('title').strip(' \t*_:') if match else None


def _blocks(lines: list) -> list:
    """[start number, indent, [lines], recap] per block; recap: it opened inside a recap section."""
    blocks = []
    current = None
    blank = False
    recap = False
    for number, line in lines:
        if not line.strip():
            blank = True
            if current is not None:
                current[2].append('')
            continue
        indent = len(line) - len(line.lstrip(' '))
        title = _section_title(line)
        if title is not None:
            recap = bool(_RECAP_TITLE.match(title))
            if recap and not _HEADING.match(line):
                current = None      # the recap's title closes the block before it
                blank = False
                continue
        elif recap and indent == 0 and not _BULLET.match(line) and (blank or current is None
                                                                     or _starts_block(line)):
            recap = False           # a flush paragraph or finding ends the recap's list
        if _starts_block(line):
            nested = (current is not None and indent > current[1]
                      and not _HEADING.match(line))
            if nested:
                current[2].append(line)
            else:
                current = [number, indent, [line], recap]
                blocks.append(current)
        elif current is not None:
            if blank and indent <= current[1]:
                current = None
            else:
                current[2].append(line)
        blank = False
    return blocks


_SETTLED = re.compile(r'\b(?:fixed|resolved|addressed|rejected|withdrawn)\b', re.IGNORECASE)


def _own_mark(line: str, mark) -> bool:
    """Whether a match of _FIXED is the status a fixing reviewer gives, [FIXED], and not a word of its prose."""
    return line[mark.start()] == '[' and 'fixed' in mark.group().lower()


def _recap(lines: list, in_recap: bool) -> bool:
    """Whether a block recaps an earlier round instead of reporting a finding of this one.

    A CONFIRMED block under a recap title stays a finding unless it also says it was settled:
    a new finding listed with the recap must not be lost. The reviewer's own [FIXED] is not read
    against its prose: a repair after which "users can still open the picker" is a repair."""
    body = '\n'.join(lines)
    if _NOT_FIXED.search(body):
        return False
    mark = _FIXED.search(lines[0])
    if mark and _own_mark(lines[0], mark) and _severity(lines[0]) is not None:
        return True
    if _STILL_OPEN.search(body):
        return False
    if mark:
        return True
    if not in_recap:
        return False
    confirmed = _CONFIRMED.search(_NOT_CONFIRMED.sub('', body)) or _CONFIRMED_TAG.search(lines[0])
    return not confirmed or bool(_SETTLED.search(body))


def _severity(first_line: str):
    match = _SEVERITY_TOKEN.search(first_line)
    return int(match.group(1)) if match else None


def _finding(number: int, lines: list):
    while lines and not lines[-1].strip():
        lines = lines[:-1]
    first = lines[0]
    if PLACEHOLDER in first:
        return None
    body = _NOT_CONFIRMED.sub('', '\n'.join(lines))
    severity = _severity(first)
    located = bool(_LOCATION.search(first))
    if _DECISION.search(first):
        status = 'DECISION'
    elif _CONFIRMED.search(body) or _CONFIRMED_TAG.search(first):
        status = 'CONFIRMED'
    elif _PLAUSIBLE.search(body):
        status = 'PLAUSIBLE'
    elif severity is not None and located:
        status = 'UNSTATED'
    else:
        return None
    return Finding(status, severity, located, number, '\n'.join(lines))


# A brace group closing a line, markup and a full stop around it forgiven. It is the facts suffix only
# when it names at least one of the three facts: a finding's own text may end in braces (`{}`, `{a=1}`).
_FACTS_SUFFIX = re.compile(r'[ \t]*[`*_]*\{([^{}\n]*)\}[`*_.]*[ \t]*$')
_FACT = re.compile(r'([A-Za-z]+)[ \t]*[=:][ \t]*([A-Za-z]+)')
# `{tasks=…}` and `{outside=…}` are their own braces. When either (or both, in either order)
# follows the facts, the facts group no longer closes the line. Cut every such trailing brace
# and try the facts suffix on what remains. A brace of either kind before the facts stays.
_ATTR_TAIL = re.compile(
    r'(?:[ \t]*[`*_]*\{[ \t]*(?:tasks|outside)[ \t]*=[ \t]*[^{}\n]*\}[`*_.]*)+[ \t]*$',
    re.IGNORECASE)
_OUTSIDE_TAG = re.compile(r'\{[ \t]*outside[ \t]*=[ \t]*([^{}]*)\}', re.IGNORECASE)
_PATH_SPLIT = re.compile(r'[\s,]+')


def split_facts(line: str):
    """(line without its facts suffix, {reach, origin, evidence}) or (line, None) when it has none.

    A fact whose value is not one of its words reads None, and keys other than the three are ignored:
    a malformed suffix is still cut from the line, so it never reaches a location or a title.
    `{tasks=…}` or `{outside=…}` after the facts is not a facts suffix: those braces are cut, in
    either order, and the facts are kept. Either brace before the facts stays on the returned line,
    as it does when it is the only brace."""
    original = line or ''
    bodies = [original]
    tail = _ATTR_TAIL.search(original)
    if tail:
        bodies.append(original[:tail.start()])
    for body in bodies:
        match = _FACTS_SUFFIX.search(body)
        if not match:
            continue
        said = {key.lower(): value.lower() for key, value in _FACT.findall(match.group(1))}
        if not any(key in said for key in FACTS):
            continue
        return body[:match.start()], {key: said[key] if said.get(key) in words else None
                                      for key, words in FACTS.items()}
    return original, None


def facts(text: str):
    """The facts of one finding block: its first line's suffix, else its last line's (a wrapped bullet).

    A `{tasks=…}` or `{outside=…}` brace after the facts does not hide them."""
    lines = [line for line in (text or '').split('\n') if line.strip()]
    for line in lines[:1] + lines[-1:]:
        found = split_facts(line)[1]
        if found is not None:
            return found
    return None


def outside_paths(finding_text: str) -> list:
    """Paths of the last `{outside=…}` brace in a finding block, in the order written.

    Paths are comma or space separated. Backticks and quotes are removed, and a repeated
    path is dropped. No brace, or a brace that names no path, is an empty list."""
    matches = list(_OUTSIDE_TAG.finditer(finding_text or ''))
    if not matches:
        return []
    seen = []
    for part in _PATH_SPLIT.split(matches[-1].group(1).strip()):
        path = part.strip('`"\'')
        if path and path not in seen:
            seen.append(path)
    return seen


# Beside the severity, whatever markup stands between: `[P2] (fixed)`, `**[P2]** **[FIXED]**`, `[FIXED][P2]`.
_BESIDE = re.compile(r'P[0-3][\]):*_` \t]*[\[(]+[ \t]*$')
_BEFORE = re.compile(r'^[ \t]*[\[(*_`]*P[0-3](?![\w/.\\-])')


def repaired(text: str) -> list:
    """(line number, start, end) of the mark of each finding the reply says its reviewer repaired: a block with a
    severity whose first line says [FIXED]. Every such form is skipped by parse_findings, so each has to be found
    here. A recap says `(fixed)` in its prose, or stands under a recap title: neither is a repair of this round."""
    found = []
    lines = text.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    for number, _, block, recap in _blocks(_clean(text)):
        mark = _FIXED.search(lines[number - 1])
        if not mark or _severity(block[0]) is None or PLACEHOLDER in block[0]:
            continue
        line, start, end = lines[number - 1], mark.start(), mark.end()
        beside = _BESIDE.search(line[:start + 1]) or _BEFORE.match(line[end:].lstrip('])*_` \t'))
        if _own_mark(line, mark) or beside and not recap:
            found.append((number, start, end))
    return found


def unfix(text: str, why: str) -> str:
    """The reply for a repair forge did not take: every finding marked as repaired is CONFIRMED again, and a
    first line says so. The verdict line stays last, and the gate reads the reopened findings."""
    marks = repaired(text)
    if not marks:
        return text
    lines = text.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    for number, start, end in marks:
        lines[number - 1] = lines[number - 1][:start] + '[CONFIRMED]' + lines[number - 1][end:]
    reopened = '\n'.join(lines)
    return ('forge did not take the changes the reviewer made in its own copy (%s), so what it had marked fixed is '
            'open again.\n\n' % ' '.join(why.split())) + reopened


def parse_findings(text: str) -> list:
    """Finding blocks of a QA reply, in order; see the module docstring for the rules."""
    found = (_finding(start, lines) for start, _, lines, recap in _blocks(_clean(text))
             if not _recap(lines, recap))
    return [finding for finding in found if finding is not None]


# --- the brief's out-of-scope section (#264) ----------------------------------------

_OOS_TITLE = re.compile(r'out[ \t-]+of[ \t-]+scope[ \t]*:?', re.IGNORECASE)
_OOS_FENCE = re.compile(r'^ {0,3}(`{3,}|~{3,})(.*)$')
_OOS_ATX = re.compile(r'^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$')
_OOS_ITEM = re.compile(r'^( *)(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)')
_OOS_NOTE = re.compile(r'^[ \t>*_`+-]*FORGE_OUT_OF_SCOPE:[ \t*_`]*(.*?)[ \t*_`]*$', re.M)


def _atx(line: str):
    """(level, title) of a CommonMark ATX heading, a closing `#` run cut; None for any other line."""
    match = _OOS_ATX.match(line)
    if not match:
        return None
    title = match.group(2) or ''
    cut = re.sub(r'(?:^|[ \t]+)#+$', '', title)
    return len(match.group(1)), cut.strip(' \t')


def out_of_scope_entries(text: str) -> list:
    """The entries of a brief's `Out of scope` sections, in order, each on one line.

    A section is an ATX heading whose title is `Out of scope` (any level, any case, an optional
    colon, a closing `#` run allowed) outside fenced code, up to the next heading of the same or a
    higher level. Its entries are its top-level list items, continuation lines, nested items and
    fenced lines joined to the item they follow; a section with no list item gives one entry per
    paragraph. A heading inside a fence is content, never a section."""
    sections, current, fence, level = [], None, None, None
    for line in (text or '').replace('\r\n', '\n').replace('\r', '\n').split('\n'):
        found = _OOS_FENCE.match(line)
        if fence is not None:
            if found and found.group(1)[0] == fence[0] and len(found.group(1)) >= len(fence) \
                    and not found.group(2).strip():
                fence = None
            if current is not None:
                current.append((line, True))
            continue
        if found and not (found.group(1)[0] == '`' and '`' in found.group(2)):
            fence = found.group(1)
            if current is not None:
                current.append((line, True))
            continue
        heading = _atx(line)
        if heading:
            if current is not None and heading[0] <= level:
                current = None
            if current is None and _OOS_TITLE.fullmatch(heading[1]):
                level, current = heading[0], []
                sections.append(current)
                continue
            if current is not None:
                current.append(None)        # a subheading ends the entry above it
                continue
        if current is not None:
            current.append((line, False))
    entries = []
    for lines in sections:
        items = [_OOS_ITEM.match(row[0]) if row is not None and not row[1] else None for row in lines]
        top = min((len(m.group(1)) for m in items if m), default=None)
        chunk = None
        for row, item in zip(lines, items):
            line = row[0] if row is not None else None
            if line is None:
                chunk = None
            elif top is None:                        # paragraphs
                if line.strip():
                    if chunk is None:
                        chunk = []
                        entries.append(chunk)
                    chunk.append(line)
                else:
                    chunk = None
            elif item and len(item.group(1)) <= top:
                chunk = [line[item.end():]]
                entries.append(chunk)
            elif chunk is not None and line.strip():
                chunk.append(line)
    out = []
    for chunk in entries:
        joined = ' '.join(' '.join(chunk).split())
        if joined:
            out.append(joined)
    return out


def out_of_scope_notes(text: str) -> list:
    """The text of every `FORGE_OUT_OF_SCOPE:` line of a QA reply, in order, empty ones left out."""
    notes = []
    for raw in _OOS_NOTE.findall((text or '').replace('\r\n', '\n')):
        note = ' '.join(raw.split())
        if note and not note.startswith('<entry number>'):
            notes.append(note)
    return notes


# --- the gate --------------------------------------------------------------------

def _hardly_ever(finding, rank: int, kind: str) -> bool:
    """Whether a finding at the threshold or worse is let through for its reach: a final review's `reach=unusual`,
    confirmed and less severe than P0. A reach that is missing or cannot be read lets nothing through."""
    return (_reach_counts(rank, kind) and finding.status == 'CONFIRMED' and bool(finding.severity)
            and finding.severity <= rank and (facts(finding.text) or {}).get('reach') == 'unusual')


def finding_blocks(finding, threshold=None, kind: str = 'task') -> bool:
    """Whether one finding blocks at the threshold: the gate's per-finding rule.

    CONFIRMED or UNSTATED blocks when it has no severity, or a severity at the threshold
    or worse. PLAUSIBLE and DECISION never block. `none` is P3, and an empty threshold is the default.
    In a final review a CONFIRMED one with reach=unusual does not block either, unless it is a P0."""
    rank = _rank(threshold)
    return (finding.status in ('CONFIRMED', 'UNSTATED')
            and (finding.severity is None or finding.severity <= rank)
            and not _hardly_ever(finding, rank, kind))


def gate(verdict: str, text: str, threshold=None, kind: str = 'task') -> GateResult:
    """Check a QA verdict against its findings: a FAIL may be accepted as
    PASS-with-known-issues, a PASS that lists a blocking finding or failing tests fails."""
    if kind not in KINDS:
        raise ValueError('kind must be one of ' + ', '.join(KINDS))
    _rank(threshold)                # a word that is no threshold is an error, also where the reply has no finding
    findings = parse_findings(text)
    confirmed = [f for f in findings if f.status == 'CONFIRMED']
    labelled = [f for f in confirmed if f.severity is not None]
    unlabelled = (len(confirmed) - len(labelled)
                  + sum(1 for f in findings if f.status == 'UNSTATED'))
    worst = 'P%d' % min(f.severity for f in labelled) if labelled else '-'
    below = tuple(f for f in labelled if not finding_blocks(f, threshold, kind))
    # In the reply's order: what the person who asked still has to look at.
    tolerated = tuple(f for f in findings if f.status == 'DECISION' or f in below)
    # What is left to the person may be merged first and decided after, but not a P0 that the reviewer failed it for.
    grave = any(f.status == 'DECISION' and f.severity == 0 for f in findings)
    failed_tests = bool(tests_failed(text))
    blocking = any(finding_blocks(f, threshold, kind) for f in findings)
    if verdict == 'PASS' and (blocking or failed_tests):
        decision = 'fail'
    elif (verdict == 'FAIL' and not failed_tests and (confirmed or tolerated) and unlabelled == 0
          and len(below) == len(confirmed) and not grave):
        decision = 'accept'
    else:
        decision = 'keep'
    reason = 'findings' if blocking else ('tests' if failed_tests else '-')
    return GateResult(decision, worst, len(confirmed), unlabelled, len(tolerated), tolerated, reason)


# A reviewer's own word on whether its tests ran (#117) and whether any failed (#171). Only a
# line of its own counts, the last one when `tests_report` repeats: a quoted example in prose is
# not its report. Plain `RAN`, `NOT NEEDED` and `COULD NOT RUN` change no verdict, while any
# non-echo failing-tests report (`RAN — FAILED: <names>`, `FAILED — <names>`, or
# `FORGE_TESTS_FAILED: <names>`) blocks `accept` and turns `PASS` into `FAIL`.
_TESTS_LINE = re.compile(r'^[ \t>*_`+-]*FORGE_TESTS:[ \t*_`]*(.*?)[ \t*_`]*$', re.M)
_TESTS_FAILED_LINE = re.compile(r'^[ \t>*_`+-]*FORGE_TESTS_FAILED:[ \t*_`]*(.*?)[ \t*_`]*$', re.M)
_TESTS_VALUE = re.compile(r'(RAN|PARTIAL|NOT[ _]NEEDED|COULD[ _]NOT[ _]RUN)\b(.*)$', re.I)
_TESTS_STATUS = {'RAN': 'ran', 'PARTIAL': 'partial', 'NOT NEEDED': 'not_needed', 'COULD NOT RUN': 'could_not_run'}
_TESTS_TRIM = ' \t—–-:()'
_TESTS_REASON_MAX = 300
_TESTS_FAILED_HEAD = re.compile(r'^FAILED(?:\b[ \t—–-]*:?[ \t—–-]*(.*))?$', re.I)
_TESTS_NO_FAIL = re.compile(r'^(?:none|no|0|nothing|<names>|-)$', re.I)


def _tests_reason(text: str) -> str | None:
    return ''.join(ch for ch in text.strip(_TESTS_TRIM) if ch.isprintable())[:_TESTS_REASON_MAX] or None


def _is_echoed_tests_reason(reason: str | None) -> bool:
    low = (reason or '').strip().lower()
    if low in ('why', '<what stopped or was skipped>', 'what stopped or was skipped'):
        return True
    match = _TESTS_FAILED_HEAD.match(low)
    return bool(match and (match.group(1) or '').strip() == '<names>')


# An implementer's report that a fix lives outside the task's files (#149). Same leading
# markdown as a FORGE_TESTS line. The why may be empty; a repeated path keeps the first.
_BLOCKED_LINE = re.compile(r'^[ \t>*_`+-]*FORGE_BLOCKED:[ \t*_`]*(.*?)[ \t*_`]*$', re.M)


def blocked_lines(message: str) -> list:
    """`(path, why)` for every `FORGE_BLOCKED: <path>: <why>` line, in order.

    Leading markdown (`-`, `*`, `>`, backticks) is ignored. The why may be empty.
    A repeated path keeps the first line."""
    found = []
    seen = set()
    text = (message or '').replace('\r\n', '\n').replace('\r', '\n')
    for raw in _BLOCKED_LINE.findall(text):
        if ':' not in raw:
            continue
        path, why = raw.split(':', 1)
        path = path.strip().strip('`"\'')
        why = why.strip()
        if not path or path in seen:
            continue
        seen.add(path)
        found.append((path, why))
    return found


def tests_report(text) -> dict | None:
    """{status: ran|partial|not_needed|could_not_run|unclear, reason} from a QA reply, or None when it does not say."""
    report = None
    for value in _TESTS_LINE.findall((text or '').replace('\r\n', '\n')):
        match = _TESTS_VALUE.match(value)
        if not match:
            report = dict(status='unclear', reason=_tests_reason(value))
            continue
        reason = _tests_reason(match.group(2))
        if not _is_echoed_tests_reason(reason):
            report = dict(status=_TESTS_STATUS[match.group(1).upper().replace('_', ' ')], reason=reason)
    return report


def tests_failed(text) -> str | None:
    """Failing test names (or a short summary) when any non-echo line reports failing tests, else None."""
    normalized = (text or '').replace('\r\n', '\n')
    for value in _TESTS_LINE.findall(normalized):
        match = _TESTS_VALUE.match(value)
        if not match:
            status = 'unclear'
            reason = _tests_reason(value)
        else:
            status = _TESTS_STATUS[match.group(1).upper().replace('_', ' ')]
            reason = _tests_reason(match.group(2))
            if _is_echoed_tests_reason(reason):
                continue
        if status in ('ran', 'partial', 'unclear') and reason:
            failed = _TESTS_FAILED_HEAD.match(reason)
            if failed:
                detail = _tests_reason(failed.group(1) or '')
                if not (detail and _TESTS_NO_FAIL.match(detail)):
                    return detail or 'FAILED'
    for raw in _TESTS_FAILED_LINE.findall(normalized):
        detail = _tests_reason(raw)
        if detail and not _TESTS_NO_FAIL.match(detail):
            return detail
    return None


def outside_report(text: str, threshold=None) -> list:
    """One object per parsed finding: n, severity, status, blocking, outside paths."""
    rows = []
    for number, finding in enumerate(parse_findings(text or ''), 1):
        rows.append({
            'n': number,
            'severity': None if finding.severity is None else 'P%d' % finding.severity,
            'status': finding.status,
            'blocking': finding_blocks(finding, threshold),
            'outside': outside_paths(finding.text),
        })
    return rows


def known_issues_text(threshold, tolerated, kind: str = 'task') -> str:
    rank = _rank(threshold)
    name = SEVERITIES[rank]
    lines = ['## Known issues (QA findings below blocking threshold %s)' % name, '',
             'QA confirmed these findings at a severity less than %s, the blocking' % name,
             'threshold (%s and worse block). They are recorded for follow-up and do not' % name,
             'by themselves block the %s.' % ('run' if kind == 'final' else 'task')]
    if any(_hardly_ever(finding, rank, kind) for finding in tolerated):
        lines += ['', 'One with reach=unusual is here at any severity but P0: it takes a state that neither use nor',
                  'anybody outside brings about, and that does not hold a whole run back.']
    if any(finding.status == 'DECISION' for finding in tolerated):
        lines += ['', 'One marked DECISION is for you, at any severity: the task leaves the choice open, it or a test',
                  'that has to pass asks for what causes it, or the problem was there before this change.']
    for finding in tolerated:
        lines += ['', finding.text]
    return '\n'.join(lines) + '\n'


# --- command line ----------------------------------------------------------------

def _threshold_arg(value: str) -> str:
    try:
        return SEVERITIES[_rank(value)]
    except ValueError:
        raise argparse.ArgumentTypeError(
            'invalid threshold %r (choose P0, P1, P2, P3 or none)' % value.strip()) from None


def _emit(text: str) -> None:
    sys.stdout.flush()
    sys.stdout.buffer.write(text.encode('utf-8'))
    sys.stdout.buffer.flush()


def _emit_json(data) -> None:
    _emit(json.dumps(data, indent=2, ensure_ascii=False) + '\n')


def _read_text(path: str):
    """The file's text, or None when it cannot be read (the caller exits 3)."""
    try:
        with open(path, 'rb') as handle:
            return handle.read().decode('utf-8', 'replace')
    except OSError as error:
        sys.stderr.write('forge-contract: cannot read %s: %s\n' % (path, error))
        return None


def _nonneg_int_arg(value: str) -> int:
    try:
        num = int(value)
    except ValueError:
        num = -1
    if num < 0:
        raise argparse.ArgumentTypeError('invalid non-negative integer %r' % value.strip())
    return num


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog='forge-contract.py', formatter_class=argparse.RawDescriptionHelpFormatter,
        description='Shared QA contract, implementer rules and severity gate for forge.',
        epilog='threshold: the LEAST severe level that still blocks. P2 = P0, P1 and P2 '
               'block, only P3 is tolerated; P0 = only P0 blocks; P3 = everything blocks; '
               'none = P3. Unset (or empty) = the default, %s. The gate turns a FAIL whose '
               'findings are all tolerated into accept, and a PASS that lists a blocking '
               'finding into fail.' % DEFAULT_THRESHOLD)
    sub = parser.add_subparsers(dest='command', required=True)
    qa = sub.add_parser('qa', help='print one piece of the QA prompt')
    qa.add_argument('--part', required=True, choices=('head', 'tail', 'quick'),
                    help='head = review preamble, tail = findings format + verdict contract, quick = the last words '
                         'to a reviewer at low effort')
    qa.add_argument('--kind', choices=KINDS, default='task',
                    help='task (default), final (whole-run review), solo (solo wording), sweep (a finding '
                         'sweep task: per-finding FIXED lines, regressions only), adopt (a range made outside '
                         'forge) or group (one review over several tasks; attribute each finding)')
    qa.add_argument('--threshold', type=_threshold_arg, default=None, metavar='P0..P3|none',
                    help='least severe level that still blocks; none = P3 (default: %s)' % DEFAULT_THRESHOLD)
    qa.add_argument('--test-minutes', type=_nonneg_int_arg, default=None, metavar='N',
                    help='reviewer test-time guideline in minutes, 0 = no minute cap (default: %d)'
                         % QA_TEST_MINUTES)
    qa.add_argument('--fixes', action='store_true',
                    help='the reviewer repairs small confirmed findings in its own copy (kinds task and solo)')
    qa.add_argument('--whole-repo', action='store_true',
                    help='the task owns every file, so no rule about files outside it')
    qa.add_argument('--new-program', action='store_true',
                    help='the repository held no program before the change (see new-program): adds a word to the head')
    qa.add_argument('--brief', metavar='FILE', default=None,
                    help="the task's prompt.md: its Out of scope entries bind the review (tail of task, "
                         'script, solo and group); an unreadable file or no section adds nothing')
    dwarf = sub.add_parser('dwarf', help='print the implementer rules block')
    dwarf.add_argument('--pre-review', action='store_true', help='forge runs the affected tests before the review')
    dwarf.add_argument('--verify-after-merge', action='store_true',
                       help='the run verifies the repository once at the end of the run, so the whole suite is left to it')
    dwarf.add_argument('--whole-repo', action='store_true', help='the task owns every file, so no rule about files outside it')
    dwarf.add_argument('--new-program', action='store_true',
                       help='the repository holds no program yet (see new-program), so the task asks for a whole one')
    said = sub.add_parser('said', help="print the implementer's last message for a reviewer that repairs, nothing without one")
    said.add_argument('--message', required=True, metavar='FILE', help='tasks/<id>/dwarf.last')
    new = sub.add_parser('new-program', help='print --new-program when the repository holds no program yet and the '
                                             'request brings no description of a service, else nothing')
    new.add_argument('--repo', required=True, metavar='DIR')
    new.add_argument('--at', metavar='COMMIT', help='look at this commit, where the work starts, not at the checkout')
    new.add_argument('--request', metavar='FILE', help='the request (default: a request without such a description)')
    retro = sub.add_parser('retro', help='print the retro-note instruction for one role')
    retro.add_argument('--role', required=True, choices=RETRO_ROLES,
                       help='dwarf also hears about .forge/retro-inbox.jsonl')
    gate_parser = sub.add_parser(
        'gate', help='print: decision (accept|fail|keep), worst_confirmed, n_confirmed, n_unlabelled, n_below, reason')
    gate_parser.add_argument('--verdict', required=True, choices=('PASS', 'FAIL', 'UNKNOWN'))
    gate_parser.add_argument('--qa-last', required=True, metavar='FILE', help="the QA reply")
    gate_parser.add_argument('--kind', choices=KINDS, default='task',
                             help='final: the review of a whole run, where a finding with reach=unusual blocks only '
                                  'as a P0. Every other kind has the same gate (default: task)')
    gate_parser.add_argument('--threshold', type=_threshold_arg, default=None, metavar='P0..P3|none',
                             help='least severe level that still blocks; none = P3 (default: %s)'
                                  % DEFAULT_THRESHOLD)
    gate_parser.add_argument('--known-issues', metavar='OUT', default=None,
                             help='write tolerated findings here when there are any')
    tests = sub.add_parser('tests', help='print what the reply says about its tests: status, a tab, the reason')
    tests.add_argument('--qa-last', required=True, metavar='FILE', help='the QA reply')
    tests.add_argument('--failed', action='store_true', help='print reported failing test names, if any')
    outside = sub.add_parser('outside', help='print each finding\'s outside paths as JSON')
    outside.add_argument('--qa-last', required=True, metavar='FILE', help='the QA reply')
    outside.add_argument('--threshold', type=_threshold_arg, default=None, metavar='P0..P3|none',
                         help='least severe level that still blocks; none = P3 (default: %s)'
                              % DEFAULT_THRESHOLD)
    unfix = sub.add_parser('unfix', help='print the reply with its own [FIXED] findings open again')
    unfix.add_argument('--qa-last', required=True, metavar='FILE', help='the QA reply')
    unfix.add_argument('--why', required=True, help='why the repair was not taken')
    blocked = sub.add_parser('blocked', help='print FORGE_BLOCKED lines from an implementer message')
    blocked.add_argument('--message', required=True, metavar='FILE', help='the implementer message')
    return parser


def main(argv=None) -> int:
    args = _parser().parse_args(argv)
    if args.command == 'qa':
        entries = None
        if args.brief and args.part == 'tail':
            try:
                with open(args.brief, 'rb') as handle:
                    entries = out_of_scope_entries(handle.read().decode('utf-8', 'replace'))
            except OSError:
                entries = None      # a missing brief binds nothing; the review still runs
        if args.fixes and args.kind not in FIX_KINDS:
            _parser().error('--fixes goes with --kind ' + ' or '.join(FIX_KINDS))
        _emit(qa_text(args.part, args.kind, args.threshold, args.test_minutes, entries, args.fixes, args.whole_repo,
                      args.new_program))
        return 0
    if args.command == 'dwarf':
        _emit(dwarf_text(args.pre_review, args.verify_after_merge, args.whole_repo, args.new_program))
        return 0
    if args.command == 'said':
        _emit(said_text(_read_text(args.message) or ''))
        return 0
    if args.command == 'new-program':
        request = _read_text(args.request) or '' if args.request else ''
        _emit('--new-program\n' if whole_program(args.repo, request, args.at) else '')
        return 0
    if args.command == 'retro':
        _emit(retro_text(args.role))
        return 0
    text = _read_text(args.message if args.command == 'blocked' else args.qa_last)
    if text is None:
        return 3
    if args.command == 'unfix':
        _emit(unfix(text, args.why))
        return 0
    if args.command == 'tests':
        if args.failed:
            failed = tests_failed(text)
            if failed:
                _emit(failed + '\n')
            return 0
        report = tests_report(text)
        if report:
            _emit('%s\t%s\n' % (report['status'], report['reason'] or ''))
        return 0
    if args.command == 'outside':
        _emit_json(outside_report(text, args.threshold))
        return 0
    if args.command == 'blocked':
        _emit_json([{'path': path, 'why': why} for path, why in blocked_lines(text)])
        return 0
    result = gate(args.verdict, text, args.threshold, args.kind)
    if args.known_issues and result.n_below >= 1:
        temporary = args.known_issues + '.%d.tmp' % os.getpid()
        try:
            with open(temporary, 'w', encoding='utf-8', newline='\n') as handle:
                handle.write(known_issues_text(args.threshold, result.tolerated, args.kind))
            os.replace(temporary, args.known_issues)
        except OSError as error:
            sys.stderr.write('forge-contract: cannot write %s: %s\n' % (args.known_issues, error))
            try:
                os.unlink(temporary)
            except OSError:
                pass
            return 3
    _emit('%s\t%s\t%d\t%d\t%d\t%s\n' % (result.decision, result.worst, result.n_confirmed,
                                        result.n_unlabelled, result.n_below, result.reason))
    return 0


if __name__ == '__main__':
    sys.exit(main())
