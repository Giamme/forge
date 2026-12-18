#!/usr/bin/env python3
"""The task spec (#356): a task's acceptance criteria as numbered scenarios that its implementer
and its reviewer both read.

Opt-in. `plan --task-spec shadow|on` (or FORGE_TASK_SPEC when the plan is made) writes the mode to
`<plan>/task_spec`; no file means off, and nothing here runs. In `shadow` the spec is written, both
sides use it and every review is tallied, but what blocks is unchanged. In `on` a CONFIRMED finding
the reviewer marks `{spec=none}` at P2 or P3 no longer blocks (forge-contract.py's gate does that).

The format is OpenSpec's: under `## Acceptance criteria`, `### Requirement: <name>` headings, each
with `#### Scenario: <name>` headings and WHEN / THEN lines. forge numbers them `R<n>.<m>`. A brief
whose criteria are a plain list gets one scenario per criterion, and a one-task plan made without a
planner gets one per requirement of the request, so a hand-written plan works too.

Subcommands, stdlib only, no network:

  build --task-dir T [--plan P]
      Writes T/spec.json and T/spec.md from T/prompt.md and prints the number of scenarios.
      With none, both files are removed and 0 is printed.
  plan PLAN
      `build` for every task of the plan that a model implements, then one summary line.
  dwarf --task-dir T
      Prints the implementer's section: the numbered scenarios and the report it must end with.
  claims --task-dir T --reply FILE
      Prints the implementer's spec report for the reviewer, as claims to check. Nothing when
      the reply holds none.
  record --task-dir T --attempt N --mode shadow|on --verdict V [--threshold Pn]
      Appends this review's tallies to T/spec.rounds.tsv, rewrites T/spec.proposals.md (the
      CONFIRMED findings outside the spec) and prints a one-line note when there is one.
  summary PLAN [--json]
      The tallies of every task of the plan, and their totals.

Exit codes: 0 ok, 2 usage, 3 an unreadable or unwritable file. Callers treat any failure as
"no spec": a task without spec.json runs exactly as it does with the switch off.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import re
import sys
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
MODES = ('shadow', 'on')
MAX_SCENARIOS = 40
LABEL_CHARS = 160
BODY_CHARS = 1200
CLAIM_CHARS = 300
# forge-planner.py's ONE_TASK_CRITERION without its list marker: the one criterion of a plan made
# without a planner. It names no behaviour, so the request's own requirements become the scenarios.
ONE_TASK_TEXT = ('Every requirement of the request above is met, and the tests for the files you '
                 'changed pass.')
ROUNDS_HEADER = ('# attempt\tmode\tverdict\tstatus\tscenarios\tmet\tnot_met\tunchecked\tunreported\t'
                 'findings\tin_spec\toutside\tuntagged\tblocking\tblocking_outside\texcusable\t'
                 'would_pass\tclaims_done\tclaims_not_done\tdisputes')
ROUND_KEYS = tuple(ROUNDS_HEADER[2:].split('\t'))

_FENCE = re.compile(r'^ {0,3}(`{3,}|~{3,})(.*)$')
_ATX = re.compile(r'^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$')
_CLOSING = re.compile(r'[ \t]+#+$')
_CRITERIA = re.compile(r'acceptance criteria[ \t]*:?', re.IGNORECASE)
_REQUIREMENT = re.compile(r'requirement[ \t]*:[ \t]*(.*)', re.IGNORECASE)
_SCENARIO = re.compile(r'scenario[ \t]*:[ \t]*(.*)', re.IGNORECASE)
_ITEM = re.compile(r'^( {0,3})(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?(.*)$')
_ID = re.compile(r'R\d{1,3}\.\d{1,3}')
_CLAIM = re.compile(r'^[ \t>*_`+-]*(R\d{1,3}\.\d{1,3})[ \t*_`]*[:=][ \t*_`]*(not[ \t_-]+done|done)\b[ \t*_`]*(.*)$',
                    re.IGNORECASE)
_DISPUTE = re.compile(r'^[ \t>*_`+-]*DISPUTE[ \t*_`]+(R\d{1,3}\.\d{1,3})[ \t*_`]*:?[ \t]*(.*)$', re.IGNORECASE)
_SPEC_LINE = re.compile(r'^[ \t>*_`+-]*FORGE_SPEC:[ \t*_`]*(.*?)[ \t*_`]*$', re.M)
_VERDICT_TOKEN = re.compile(r'(R\d{1,3}\.\d{1,3})[ \t]*[=:][ \t]*(not[ _-]?met|unchecked|not[ _-]?checked|met)\b',
                            re.IGNORECASE)
_TRIM = ' \t—–-:'


def die(message: str, code: int = 2):
    print('forge-spec: ' + message, file=sys.stderr)
    raise SystemExit(code)


def load(name: str):
    """A sibling script as a module (its file name has a hyphen)."""
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), SCRIPTS / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def read(path) -> str:
    try:
        return Path(path).read_bytes().decode('utf-8', 'replace').replace('\r\n', '\n').replace('\r', '\n')
    except OSError:
        return ''


def write_atomic(path: Path, text: str):
    tmp = path.with_name(path.name + '.%d.tmp' % os.getpid())
    try:
        tmp.write_bytes(text.encode('utf-8'))
        os.replace(tmp, path)
    finally:
        try:
            tmp.unlink()
        except OSError:
            pass


def one_line(text: str, limit: int = LABEL_CHARS) -> str:
    flat = ' '.join(text.split())
    return flat if len(flat) <= limit else flat[:limit - 1].rstrip() + '…'


# --- the criteria section and its scenarios -----------------------------------------

def _heading(line: str):
    """(level, title) of an ATX heading, closing hashes dropped; None for any other line."""
    found = _ATX.match(line)
    if not found:
        return None
    title = _CLOSING.sub('', found.group(2) or '').strip()
    if title.strip('#') == '':
        title = ''
    return len(found.group(1)), title


def criteria_lines(text: str) -> list:
    """The lines under the first `Acceptance criteria` heading that has any, fenced code included.

    A heading inside a fence is content. The section ends at the next heading of its level or
    above, so `###` and `####` headings under `## Acceptance criteria` belong to it."""
    out, level, fence = [], None, None
    for line in text.split('\n'):
        found = _FENCE.match(line)
        if fence is None and found and not (found.group(1)[0] == '`' and '`' in found.group(2)):
            fence = (found.group(1)[0], len(found.group(1)))
            if level is not None:
                out.append(line)
            continue
        if fence is not None:
            if found and found.group(1)[0] == fence[0] and len(found.group(1)) >= fence[1] and not found.group(2).strip():
                fence = None
            if level is not None:
                out.append(line)
            continue
        heading = _heading(line)
        if level is not None:
            if heading and heading[0] <= level:
                if any(item.strip() for item in out):
                    return out
                level, out = None, []
            else:
                out.append(line)
                continue
        if heading and _CRITERIA.fullmatch(heading[1]):
            level, out = heading[0], []
    return out if level is not None else []


def _outside_fences(lines: list):
    """(line, fenced) pairs: whether each line is a fence marker or inside one."""
    fence = None
    for line in lines:
        found = _FENCE.match(line)
        if fence is None:
            if found and not (found.group(1)[0] == '`' and '`' in found.group(2)):
                fence = (found.group(1)[0], len(found.group(1)))
                yield line, True
            else:
                yield line, False
        else:
            if found and found.group(1)[0] == fence[0] and len(found.group(1)) >= fence[1] and not found.group(2).strip():
                fence = None
            yield line, True


def scenario_requirements(lines: list) -> list:
    """[{title, body, scenarios: [{title, body}]}] from `Requirement:` and `Scenario:` headings.

    A scenario before any requirement heading opens an unnamed requirement. A requirement with no
    scenario is itself one check: it gets a single scenario that carries its text."""
    reqs, target = [], None
    for line, fenced in _outside_fences(lines):
        heading = None if fenced else _heading(line)
        if heading:
            req, scen = _REQUIREMENT.fullmatch(heading[1]), _SCENARIO.fullmatch(heading[1])
            if req:
                reqs.append({'title': req.group(1).strip(), 'body': [], 'scenarios': []})
                target = reqs[-1]['body']
                continue
            if scen:
                if not reqs:
                    reqs.append({'title': '', 'body': [], 'scenarios': []})
                reqs[-1]['scenarios'].append({'title': scen.group(1).strip(), 'body': []})
                target = reqs[-1]['scenarios'][-1]['body']
                continue
        if target is not None:
            target.append(line)
    if not any(req['scenarios'] for req in reqs):
        return []
    for req in reqs:
        req['body'] = '\n'.join(req['body']).strip()
        for scen in req['scenarios']:
            scen['body'] = '\n'.join(scen['body']).strip()
        if not req['scenarios']:
            req['scenarios'].append({'title': '', 'body': req['body']})
    return reqs


def criteria_items(lines: list) -> list:
    """The criteria of a plain section: its top-level list items, else its paragraphs."""
    items, current, indent = [], None, 0
    for line, fenced in _outside_fences(lines):
        found = None if fenced else _ITEM.match(line)
        if found and (current is None or len(found.group(1)) <= indent):
            if current is not None:
                items.append(current)
            current, indent = [found.group(2)], len(found.group(1))
        elif current is not None:
            if not fenced and not line.strip():
                current.append('')
            elif fenced or line.startswith(' ') or line.startswith('\t') or current[-1] != '':
                current.append(line.strip() if not fenced else line)
            else:                       # a flush-left paragraph after a blank line ends the list
                items.append(current)
                current = None
    if current is not None:
        items.append(current)
    texts = ['\n'.join(item).strip() for item in items]
    texts = [text for text in texts if text]
    if texts:
        return texts
    paragraphs, block = [], []
    for line in lines + ['']:
        if line.strip():
            block.append(line.strip())
        elif block:
            paragraphs.append(' '.join(block))
            block = []
    return paragraphs


def request_requirements(plan) -> list:
    """The request cut into requirements, as the coverage gate cuts it (#47); [] when it cannot be."""
    request = read(Path(plan) / 'request.md') if plan else ''
    if not request.strip():
        return []
    try:
        if str(SCRIPTS) not in sys.path:
            sys.path.insert(0, str(SCRIPTS))
        from forge_jev.coverage import split_requirements
        return [item for item in split_requirements(request) if item.strip()]
    except Exception:           # the spec is optional; a request that cannot be cut keeps one scenario
        return []


def parse_spec(prompt: str, plan=None) -> dict:
    """{source, scenarios: [{id, requirement, title, text, label}]} for one task's prompt.md.

    source: `scenarios` (the brief names them), `criteria` (one per plain criterion), `request` (a
    one-task plan: one per requirement of the request) or `none`."""
    lines = criteria_lines(prompt)
    reqs = scenario_requirements(lines)
    source = 'scenarios'
    if not reqs:
        items = criteria_items(lines)
        source = 'criteria'
        if len(items) == 1 and ' '.join(items[0].split()) == ONE_TASK_TEXT:
            wanted = request_requirements(plan)
            if wanted:
                source = 'request'
                reqs = [{'title': 'The request', 'scenarios': [{'title': '', 'body': item} for item in wanted]},
                        {'title': 'Tests', 'scenarios': [{'title': '', 'body': 'The tests for the files you changed pass.'}]}]
        if not reqs and items:
            reqs = [{'title': 'Acceptance criteria', 'scenarios': [{'title': '', 'body': item} for item in items]}]
    scenarios = []
    for number, req in enumerate(reqs, 1):
        for sub, scen in enumerate(req['scenarios'], 1):
            if len(scenarios) >= MAX_SCENARIOS:
                break
            title, body = scen['title'], scen['body'][:BODY_CHARS]
            named = ' — '.join(part for part in (req['title'] if source == 'scenarios' else '', title) if part)
            scenarios.append({'id': 'R%d.%d' % (number, sub), 'requirement': req['title'], 'title': title,
                              'text': body, 'label': one_line(named or body)})
    total = sum(len(req['scenarios']) for req in reqs)
    return {'version': 1, 'source': source if scenarios else 'none', 'scenarios': scenarios,
            'dropped': max(0, total - len(scenarios))}


def render(spec: dict) -> str:
    """spec.md: the numbered spec, for a person and for forge-ui."""
    out = ['# Task spec', '',
           "forge numbered this task's acceptance criteria (source: %s). The implementer reports on each" % spec['source'],
           'scenario and the reviewer ties each finding to one.', '']
    last = None
    for scen in spec['scenarios']:
        number = scen['id'].split('.')[0]
        if number != last:
            out += ['## %s %s' % (number, scen['requirement'] or 'Requirement'), '']
            last = number
        out += ['### %s %s' % (scen['id'], scen['title']) if scen['title'] else '### %s' % scen['id'], '']
        if scen['text']:
            out += [scen['text'], '']
    if spec.get('dropped'):
        out += ['%d more scenario(s) were left unnumbered: a task has at most %d.' % (spec['dropped'], MAX_SCENARIOS), '']
    return '\n'.join(out)


def load_spec(task_dir) -> dict | None:
    try:
        spec = json.loads((Path(task_dir) / 'spec.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None
    scenarios = spec.get('scenarios') if isinstance(spec, dict) else None
    if not isinstance(scenarios, list) or not scenarios:
        return None
    return spec


def build(task_dir: Path, plan=None) -> int:
    prompt = read(task_dir / 'prompt.md')
    spec = parse_spec(prompt, plan)
    if not spec['scenarios']:
        for name in ('spec.json', 'spec.md'):
            try:
                (task_dir / name).unlink()
            except OSError:
                pass
        return 0
    spec['prompt_sha256'] = hashlib.sha256(prompt.encode('utf-8')).hexdigest()
    write_atomic(task_dir / 'spec.json', json.dumps(spec, indent=1, ensure_ascii=False) + '\n')
    write_atomic(task_dir / 'spec.md', render(spec))
    return len(spec['scenarios'])


def index(spec: dict) -> list:
    width = max(len(scen['id']) for scen in spec['scenarios'])
    return ['  %s  %s' % (scen['id'].ljust(width), scen['label']) for scen in spec['scenarios']]


# --- the implementer's side ---------------------------------------------------------

def dwarf_text(spec: dict) -> str:
    first = spec['scenarios'][0]['id']
    second = spec['scenarios'][1]['id'] if len(spec['scenarios']) > 1 else first
    lines = ['## Task spec',
             "forge numbered this task's acceptance criteria. The reviewer judges the change against",
             'these scenarios and ties every finding to one of them:']
    lines += index(spec)
    lines += ['End your final message with a spec report: one line per scenario, in exactly this form:',
              '  %s: done — <the test, or the file:line, that shows it>' % first,
              '  %s: not done — <why>' % second,
              'When you reject a review finding because a scenario says otherwise, add one line for it:',
              '  DISPUTE %s: <the finding, in a few words> — <what the scenario requires instead>' % first,
              'The report is a claim, not evidence: the reviewer checks every line against the code.']
    return '\n'.join(lines) + '\n'


def claims(reply: str, ids) -> tuple:
    """({id: (done, note)}, [(id, text)]): the last report line per scenario, and every dispute."""
    known = set(ids)
    said, disputes = {}, []
    for raw in reply.split('\n'):
        found = _CLAIM.match(raw)
        if found and found.group(1).upper() in known:
            done = found.group(2).lower() == 'done'
            said[found.group(1).upper()] = (done, one_line(found.group(3).strip(_TRIM + '*_`'), CLAIM_CHARS))
            continue
        found = _DISPUTE.match(raw)
        if found and found.group(1).upper() in known:
            text = one_line(found.group(2).strip(_TRIM + '*_`'), CLAIM_CHARS)
            if text and not text.startswith('<the finding'):
                disputes.append((found.group(1).upper(), text))
    return said, disputes


def claims_text(spec: dict, reply: str) -> str:
    ids = [scen['id'] for scen in spec['scenarios']]
    said, disputes = claims(reply, ids)
    if not said and not disputes:
        return ''
    lines = ["The implementer's spec report (its own claims; verify each one against the code):"]
    for scen_id in ids:
        if scen_id in said:
            done, note = said[scen_id]
            lines.append('  - %s: %s%s' % (scen_id, 'done' if done else 'not done', ' — ' + note if note else ''))
        else:
            lines.append('  - %s: no report' % scen_id)
    if disputes:
        lines.append('The implementer disputes these findings of the last review. A dispute is right only when')
        lines.append('the scenario it names really requires what the finding called wrong:')
        lines += ['  - %s: %s' % pair for pair in disputes]
    return '\n'.join(lines) + '\n'


# --- the reviewer's side, tallied ---------------------------------------------------

def scenario_verdicts(text: str, ids) -> dict:
    """{id: met|not_met|unchecked} from the reviewer's last FORGE_SPEC line."""
    lines = [line for line in _SPEC_LINE.findall(text.replace('\r\n', '\n')) if _ID.search(line)]
    if not lines:
        return {}
    known, out = set(ids), {}
    for scen_id, word in _VERDICT_TOKEN.findall(lines[-1]):
        word = re.sub(r'[ _-]', '', word.lower())
        if scen_id.upper() in known:
            out[scen_id.upper()] = {'met': 'met', 'notmet': 'not_met'}.get(word, 'unchecked')
    return out


def tally(spec: dict, qa_last: str, reply: str, verdict: str, threshold, mode: str, status: str) -> tuple:
    """(row dict, outside findings) for one review."""
    contract = load('forge-contract')
    ids = [scen['id'] for scen in spec['scenarios']]
    findings = contract.parse_findings(qa_last)
    tags = [contract.spec_tag(finding.text, ids) for finding in findings]
    blocks = [contract.finding_blocks(finding, threshold) for finding in findings]
    excusable = [contract.spec_excused(finding, ids) for finding in findings]
    verdicts = scenario_verdicts(qa_last, ids)
    said, disputes = claims(reply, ids)
    counts = {word: sum(1 for value in verdicts.values() if value == word) for word in ('met', 'not_met', 'unchecked')}
    would = contract.gate(verdict, qa_last, threshold, spec_ids=ids).decision
    would_pass = would == 'accept' or (would == 'keep' and verdict == 'PASS')
    row = {
        'mode': mode, 'verdict': verdict or 'UNKNOWN', 'status': status or '-',
        'scenarios': len(ids), 'met': counts['met'], 'not_met': counts['not_met'],
        'unchecked': counts['unchecked'], 'unreported': len(ids) - len(verdicts),
        'findings': len(findings),
        'in_spec': sum(1 for tag in tags if tag not in (None, 'none')),
        'outside': sum(1 for tag in tags if tag == 'none'),
        'untagged': sum(1 for tag in tags if tag is None),
        'blocking': sum(1 for block in blocks if block),
        'blocking_outside': sum(1 for tag, block in zip(tags, blocks) if block and tag == 'none'),
        'excusable': sum(1 for block, excuse in zip(blocks, excusable) if block and excuse),
        'would_pass': 1 if would_pass else 0,
        'claims_done': sum(1 for done, _ in said.values() if done),
        'claims_not_done': sum(1 for done, _ in said.values() if not done),
        'disputes': len(disputes),
    }
    outside = [(finding, block, excuse) for finding, tag, block, excuse in zip(findings, tags, blocks, excusable)
               if tag == 'none' and finding.status == 'CONFIRMED']
    return row, outside


def proposals_text(attempt: str, mode: str, outside: list) -> str:
    lines = ['## Outside the task spec (review of attempt %s)' % attempt, '',
             'The reviewer confirmed these findings and marked them {spec=none}: no scenario of the',
             "task's spec covers them. Each is a candidate for the spec: add a scenario to the brief's",
             'acceptance criteria to require it, or an Out of scope entry to rule it out.']
    if mode == 'on':
        lines.append('With the task spec on, the ones at P2 or P3 did not block this task.')
    else:
        lines.append('The task spec is in shadow, so they blocked as any finding does.')
    for finding, block, excuse in outside:
        state = 'did not block' if (mode == 'on' and excuse) or not block else 'blocked'
        lines += ['', finding.text, '  (%s)' % state]
    return '\n'.join(lines) + '\n'


def record(task_dir: Path, attempt: str, mode: str, verdict: str, threshold) -> str:
    spec = load_spec(task_dir)
    if spec is None:
        return ''
    status = read(task_dir / 'status').strip()
    row, outside = tally(spec, read(task_dir / 'qa.last'), read(task_dir / 'dwarf.last'), verdict, threshold, mode, status)
    rounds = task_dir / 'spec.rounds.tsv'
    fresh = not rounds.is_file()
    with rounds.open('a', encoding='utf-8', newline='\n') as handle:
        if fresh:
            handle.write(ROUNDS_HEADER + '\n')
        handle.write('\t'.join([str(attempt)] + [str(row[key]) for key in ROUND_KEYS[1:]]) + '\n')
    proposals = task_dir / 'spec.proposals.md'
    if outside:
        write_atomic(proposals, proposals_text(attempt, mode, outside))
    else:
        try:
            proposals.unlink()
        except OSError:
            pass
    parts = ['%d of %d scenario(s) met' % (row['met'], row['scenarios'])]
    if row['unreported'] == row['scenarios']:
        parts = ['the reviewer gave no FORGE_SPEC line']
    if row['findings']:
        parts.append('%d finding(s) in the spec, %d outside it, %d untagged' % (row['in_spec'], row['outside'], row['untagged']))
    if mode == 'on' and row['excusable']:
        parts.append('%d outside finding(s) did not block (%s)' % (row['excusable'], proposals))
    elif mode == 'shadow' and row['excusable']:
        parts.append('%d outside finding(s) would not block with --task-spec on%s'
                     % (row['excusable'], ', and the task would pass' if row['would_pass'] and status != 'PASS' else ''))
    return 'task spec: ' + '; '.join(parts)


def rounds_of(task_dir: Path) -> list:
    rows = []
    for line in read(task_dir / 'spec.rounds.tsv').split('\n'):
        if not line.strip() or line.startswith('#'):
            continue
        cells = line.split('\t')
        if len(cells) != len(ROUND_KEYS):
            continue
        row = dict(zip(ROUND_KEYS, cells))
        for key in ROUND_KEYS:
            if key not in ('attempt', 'mode', 'verdict', 'status'):
                row[key] = int(row[key]) if row[key].lstrip('-').isdigit() else 0
        rows.append(row)
    return rows


def task_ids(plan: Path) -> list:
    """(id, dwarf) of every row of tasks.tsv, in order."""
    out = []
    for line in read(plan / 'tasks.tsv').split('\n'):
        if not line.strip() or line.startswith('#'):
            continue
        cells = line.split('\t')
        out.append((cells[0], cells[4] if len(cells) > 4 else ''))
    return out


def summary(plan: Path) -> dict:
    tasks, totals = [], {key: 0 for key in ('reviews', 'findings', 'in_spec', 'outside', 'untagged', 'blocking',
                                            'blocking_outside', 'excusable', 'disputes', 'would_pass_flips')}
    for task_id, _ in task_ids(plan):
        tdir = plan / 'tasks' / task_id
        spec = load_spec(tdir)
        rows = rounds_of(tdir)
        if spec is None and not rows:
            continue
        entry = {'id': task_id, 'source': spec['source'] if spec else '-', 'scenarios': len(spec['scenarios']) if spec else 0,
                 'reviews': len(rows), 'met_per_round': [row['met'] for row in rows], 'rounds': rows}
        tasks.append(entry)
        totals['reviews'] += len(rows)
        for row in rows:
            for key in ('findings', 'in_spec', 'outside', 'untagged', 'blocking', 'blocking_outside', 'excusable', 'disputes'):
                totals[key] += row[key]
            if row['would_pass'] and row['status'] != 'PASS':
                totals['would_pass_flips'] += 1
    mode = read(plan / 'task_spec').strip() or 'off'
    return {'plan': str(plan), 'mode': mode, 'tasks': tasks, 'totals': totals}


def summary_text(data: dict) -> str:
    lines = ['task spec: %s' % data['mode']]
    if not data['tasks']:
        return lines[0] + ' (no task has a spec)\n'
    lines.append('  %-24s %-9s %5s %7s  %s' % ('task', 'source', 'scen.', 'reviews', 'scenarios met per review'))
    for task in data['tasks']:
        lines.append('  %-24s %-9s %5d %7d  %s' % (task['id'], task['source'], task['scenarios'], task['reviews'],
                                                 ' '.join(str(n) for n in task['met_per_round']) or '-'))
    totals = data['totals']
    lines.append('  findings: %d (%d in the spec, %d outside it, %d untagged)'
                 % (totals['findings'], totals['in_spec'], totals['outside'], totals['untagged']))
    lines.append('  blocking findings: %d, of them outside the spec: %d (%d at P2 or P3, which `on` does not block)'
                 % (totals['blocking'], totals['blocking_outside'], totals['excusable']))
    if data['mode'] == 'shadow':
        lines.append('  reviews that failed and would pass with --task-spec on: %d of %d'
                     % (totals['would_pass_flips'], totals['reviews']))
    lines.append('  disputes raised by implementers: %d' % totals['disputes'])
    return '\n'.join(lines) + '\n'


def plan_build(plan: Path) -> str:
    built, scenarios, sources = 0, 0, {}
    for task_id, dwarf in task_ids(plan):
        tdir = plan / 'tasks' / task_id
        if dwarf in ('script', 'external') or not (tdir / 'prompt.md').is_file():
            continue
        count = build(tdir, plan)
        if count:
            built += 1
            scenarios += count
            source = load_spec(tdir)['source']
            sources[source] = sources.get(source, 0) + 1
    if not built:
        return 'no task has acceptance criteria to number'
    where = ', '.join('%d from %s' % (count, {'scenarios': 'scenarios in the brief', 'criteria': 'plain criteria',
                                             'request': "the request's requirements"}[name])
                      for name, count in sorted(sources.items()))
    return '%d scenario(s) over %d task(s) (%s); each is in tasks/<id>/spec.md' % (scenarios, built, where)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog='forge-spec.py', description='The task spec a dwarf and its reviewer share (#356).')
    sub = parser.add_subparsers(dest='command', required=True)
    one = sub.add_parser('build', help='write spec.json and spec.md for one task; prints the scenario count')
    one.add_argument('--task-dir', required=True)
    one.add_argument('--plan', default=None)
    whole = sub.add_parser('plan', help='build every model task of a plan; prints one summary line')
    whole.add_argument('plan')
    dwarf = sub.add_parser('dwarf', help="print the implementer's section")
    dwarf.add_argument('--task-dir', required=True)
    said = sub.add_parser('claims', help="print the implementer's spec report for the reviewer")
    said.add_argument('--task-dir', required=True)
    said.add_argument('--reply', required=True)
    rec = sub.add_parser('record', help='append one review to spec.rounds.tsv')
    rec.add_argument('--task-dir', required=True)
    rec.add_argument('--attempt', required=True)
    rec.add_argument('--mode', required=True, choices=MODES)
    rec.add_argument('--verdict', default='UNKNOWN')
    rec.add_argument('--threshold', default=None)
    total = sub.add_parser('summary', help="a plan's tallies")
    total.add_argument('plan')
    total.add_argument('--json', action='store_true')
    args = parser.parse_args(argv)
    try:
        if args.command == 'build':
            print(build(Path(args.task_dir), args.plan))
        elif args.command == 'plan':
            print(plan_build(Path(args.plan)))
        elif args.command == 'dwarf':
            spec = load_spec(args.task_dir)
            if spec:
                sys.stdout.write(dwarf_text(spec))
        elif args.command == 'claims':
            spec = load_spec(args.task_dir)
            if spec:
                sys.stdout.write(claims_text(spec, read(args.reply)))
        elif args.command == 'record':
            note = record(Path(args.task_dir), args.attempt, args.mode, args.verdict, args.threshold)
            if note:
                print(note)
        else:
            data = summary(Path(args.plan))
            sys.stdout.write(json.dumps(data, indent=1) + '\n' if args.json else summary_text(data))
    except OSError as error:
        die(str(error), 3)
    return 0


if __name__ == '__main__':
    sys.exit(main())
