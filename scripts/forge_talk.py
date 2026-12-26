#!/usr/bin/env python3
"""What a task's implementer and the user say to each other.

    forge_talk.py asks FILE                    the first question of an implementer's last message; exit 1 when it asks nothing
    forge_talk.py told TASK_DIR ATTEMPT ROLE   what the user told the task, for the prompt of that attempt's implementer (ROLE
                                               dwarf) or reviewer (qa); prints nothing when the user told it nothing

`told` reads steered.<attempt>.jsonl (forge control steer) and answers.jsonl (retry --answer). forge-ui shows a question with
first_question."""
from __future__ import annotations

import json
from pathlib import Path
import re
import sys

ASKED = 'The implementer asked:'     # needs_input.md starts with it (forge-lib-task.sh stop_for_answer)
EACH = 4 * 1024                      # bytes of one thing that was said on an earlier attempt
BEFORE = 16 * 1024                   # and of all of them: the newest stay

_MARKS = re.compile(r'^(?:[>*+-]+\s+|\d+[.)]\s+)+')
_SENTENCE = re.compile(r'''\S.*?(?:[.!?？؟]+["'”’)*_`]*(?=\s|$)|$)''')
_ASKS = re.compile(r'''[?？؟]["'”’)*_`]*$''')
_STEERED = re.compile(r'steered\.([1-9][0-9]*)\.jsonl')


def unmarked(line: str) -> str:
    """A line without Markdown's marks."""
    return _MARKS.sub('', line).replace('**', '').replace('`', '').strip()


def first_question(text: str | None) -> str | None:
    """The first sentence of a message that asks something, or None. A question mark in code asks nothing."""
    code = False
    for line in map(str.strip, (text or '').splitlines()):
        if line.startswith(('```', '~~~')):
            code = not code
        elif not code:
            sentences = []
            for part in _SENTENCE.findall(line):
                if sentences and part[0].islower():       # "Use a library, e.g. decimal, for this?" is one
                    sentences[-1] += ' ' + part
                else:
                    sentences.append(part)
            for sentence in sentences:
                if _ASKS.search(sentence):
                    return unmarked(sentence)
    return None


def _read(path: Path) -> str:
    try:
        return path.read_text(encoding='utf-8', errors='replace')
    except OSError:
        return ''


def _rows(path: Path, *keys: str) -> list[dict]:
    """The JSON lines of a file that hold text under each of these keys; any other line is skipped."""
    rows = []
    for line in _read(path).splitlines():
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if isinstance(row, dict) and all(isinstance(row.get(key), str) and row[key].strip() for key in keys):
            rows.append(row)
    return rows


def _clip(text: str) -> str:
    raw = text.strip().encode()
    return text.strip() if len(raw) <= EACH else raw[:EACH].decode(errors='ignore') + '\n[... cut here ...]'


def said_before(tdir: Path, attempt: int) -> list[str]:
    """What the user told the task on the attempts before this one, oldest first: each message, and each answer below its
    question. An answer that this attempt's findings hold already is left out."""
    said = []
    for path in tdir.glob('steered.*.jsonl'):
        found = _STEERED.fullmatch(path.name)
        if found and int(found[1]) < attempt:
            said += [(row.get('at'), f'For attempt {found[1]}:\n\n{_clip(row["text"])}') for row in _rows(path, 'text')]
    findings = _read(tdir / 'retry_findings.md')
    for row in _rows(tdir / 'answers.jsonl', 'answer'):
        asked = row.get('attempt')
        if row['answer'].strip() in findings or type(asked) is not int or asked >= attempt:
            continue
        question = _clip(str(row.get('question') or '').strip().removeprefix(ASKED))
        said.append((row.get('at'), f'For attempt {asked + 1}, in answer to a question of the implementer:\n\n'
                     + ''.join(f'> {line}'.rstrip() + '\n' for line in question.splitlines()) + '\n' + _clip(row['answer'])))
    said.sort(key=lambda one: one[0] if isinstance(one[0], (int, float)) else 0)
    kept, size = [], 0
    for _at, text in reversed(said):
        size += len(text.encode())
        if size > BEFORE:
            break
        kept.insert(0, text)
    return kept


def told(tdir: Path, attempt: int, role: str) -> str:
    """The prompt's sections with what the user told the task: for this attempt, and on the ones before it, for a retry
    knows nothing of them by itself. '' when there is nothing."""
    now = [row['text'].strip() for row in _rows(tdir / f'steered.{attempt}.jsonl', 'text')]
    before = said_before(tdir, attempt)
    out = []
    if role == 'qa':
        if before:
            out.append(('What the user told the implementer on earlier attempts',
                        'The oldest first. Treat it as part of the requirements too: work it asked for is in scope, and '
                        'what it decided is no finding. Each was said of the work as it was then; where two conflict, the '
                        'later one holds.', before))
        if now:
            out.append(('Messages the user sent the implementer for this attempt',
                        'The user sent these to the implementer of this attempt. Treat them as part of the requirements: '
                        'work they asked for is in scope, and judge whether the attempt followed them.', now))
    else:
        if before:
            out.append(('What the user told this task on earlier attempts',
                        'The oldest first. It still holds: where a finding above asks for something else, follow the user '
                        'and say so in your reply. Each was said of the work as it was then, so do not do again what is '
                        'done; where two conflict, the later one holds.', before))
        if now:
            out.append(('Messages from the user for this attempt',
                        'The user sent these while the task waited or ran. Follow them. Where one conflicts with the '
                        'requirements above, follow the message and say so in your reply.', now))
    text = ''.join(f'\n## {title}\n\n{note}\n\n' + '\n\n---\n\n'.join(said) + '\n' for title, note, said in out)
    # The dataset and forge-ui take the last ```diff fence of a reviewer's prompt as the reviewed diff.
    return text.replace('```diff', '```text') if role == 'qa' else text


def main(argv: list[str]) -> int:
    if len(argv) == 2 and argv[0] == 'asks':
        found = first_question(_read(Path(argv[1])))
        if found:
            print(found)
        return 0 if found else 1
    if len(argv) == 4 and argv[0] == 'told' and argv[2].isdigit() and argv[3] in ('dwarf', 'qa'):
        sys.stdout.write(told(Path(argv[1]), int(argv[2]), argv[3]))
        return 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
