#!/usr/bin/env python3
"""What an implementer ran on its finished change, copied from its session's log for the reviewer.

  forge-ran.py <log> --worktree DIR --base REV --head REV [--clock FILE]

A reviewer is told not to trust the implementer's account of its checks, so without evidence it runs the same
tests again: on the benches of docs/bench-loop.md, a sixth of a review's time. The log is not an account. It holds
each command the session ran and what came back, and the time of both. The commands that ended after the last
change to a file of the diff ran on the code under review; the last of them are printed, with their output, for the
review prompt, and the reviewer is asked to spend its own runs on what they did not try. Nothing is printed when the
log says nothing (another format, no times, no such command).

Read: claude and openclaude (stream-json) and codex (--json, timed by the clock file forge keeps beside a log).
Best effort: any failure prints nothing and exits 0.
"""
from __future__ import annotations

import argparse
import bisect
import contextlib
import datetime
import json
import os
import re
import subprocess
import sys
from pathlib import Path

NOT_AGAIN = """They count as test evidence, so do not run them again. Spend your own runs on what they did not try: an input
that could break the change, or a fix you made. When they already show the changed code tested and you ran
nothing, that is FORGE_TESTS: NOT NEEDED."""
COMMANDS = 3            # the last ones that say something about the change
HEAD, TAIL = 160, 640   # characters kept of a long command: a script written and run in one call ends with the run
OUTPUT = 1500           # characters kept of an output, from its end
LINE = 240              # characters kept of one line of it: a warning can be a paragraph long
SLACK = 1.0             # seconds: a file's time and the log's come from different clocks
# A command made of these alone looks at things and checks nothing.
_LOOKS = re.compile(r'^\s*(?:(?:cd|ls|cat|head|tail|sed -n|grep|rg|find|wc|echo|printf|pwd|rm|kill|pkill|sleep|wait|true|mkdir|cp|'
                    r'git (?:status|diff|log|show|add|ls-files|rev-parse))\b.*|[})]|do|done|fi|#.*|)$')


def _time(text):
    try:
        return datetime.datetime.fromisoformat(str(text).replace('Z', '+00:00')).timestamp()
    except ValueError:
        return None


def _text(content) -> str:
    if isinstance(content, list):
        return '\n'.join(str(b.get('text') or '') for b in content if isinstance(b, dict))
    return str(content or '')


def _clock(path):
    """The clock file as (sizes, times): when the log had grown to each size."""
    sizes, times = [], []
    try:
        for line in Path(path).read_text().splitlines():
            when, size = line.split()
            sizes.append(int(size)); times.append(float(when))
    except (OSError, ValueError):
        return None
    return (sizes, times) if sizes else None


def commands(log, clock=None) -> list:
    """The session's shell commands in order: dicts of command, output, failed, end (epoch seconds or None)."""
    found, order, at = {}, [], 0
    for raw in open(log, 'rb'):
        at += len(raw)
        if b'tool_use' not in raw and b'tool_result' not in raw and b'command_execution' not in raw:
            continue
        try:
            event = json.loads(raw)
        except ValueError:
            continue
        item = event.get('item') or {}
        if event.get('type') == 'item.completed' and item.get('type') == 'command_execution':
            when = None
            if clock:
                i = bisect.bisect_left(clock[0], at)
                when = clock[1][min(i, len(clock[1]) - 1)]
            command = re.sub(r"^\S*/(?:ba|z)?sh -l?c (['\"])(.*)\1$", r'\2', str(item.get('command') or ''), flags=re.S)
            order.append(dict(command=command, output=str(item.get('aggregated_output') or ''),
                              failed=item.get('exit_code') not in (0, None), end=when))
            continue
        content = (event.get('message') or {}).get('content') if isinstance(event.get('message'), dict) else None
        for block in content if isinstance(content, list) else []:
            if block.get('type') == 'tool_use' and block.get('name') == 'Bash' and event.get('type') == 'assistant':
                call = dict(command=str((block.get('input') or {}).get('command') or ''), output='', failed=False, end=None)
                found[block.get('id')] = call
                order.append(call)
            elif block.get('type') == 'tool_result' and block.get('tool_use_id') in found:
                found[block['tool_use_id']].update(output=_text(block.get('content')), failed=bool(block.get('is_error')),
                                                   end=_time(event.get('timestamp')))
    return order


def looks_only(command: str) -> bool:
    return all(_LOOKS.match(part) for part in re.split(r'\n|;|&&|\|\||\|', command))


def last_change(worktree, base, head):
    """When the diff's files last changed, or None. The later of a file's two times: one that was moved keeps its
    modification time. A deleted file has none, so its folder's stands in, the nearest one that is left."""
    done = subprocess.run(['git', '-C', str(worktree), 'diff', '--name-only', '--no-renames', '-z', base, head, '--', '.', ':(exclude).forge'],
                          capture_output=True, text=True, timeout=60)
    times = []
    for name in done.stdout.split('\0'):
        if not name:
            continue
        path = Path(worktree) / name
        while not os.path.lexists(path) and path != Path(worktree):
            path = path.parent
        with contextlib.suppress(OSError):
            stat = path.lstat()
            times.append(max(stat.st_mtime, stat.st_ctime))
    return max(times, default=0) or None


def _cut(text: str, head: int, tail: int) -> str:
    return text if len(text) <= head + tail + 20 else text[:head] + '\n[...]\n' + text[-tail:]


# A line of a diff, once one has begun.
_DIFF = re.compile(r'(?:[ +\-@\\]|index |new file|deleted file|old mode|new mode|similarity |dissimilarity |rename |copy |Binary files |$)')


def _tidy(text: str) -> str:
    """The output with its long lines cut and without the diffs in it: the reviewer has the diff, and either pushes a
    test's result out of the block."""
    kept, left = [], 0
    for line in text.split('\n'):
        if line.startswith('diff --git ') or left and _DIFF.match(line):
            left += 1
            continue
        if left:
            kept.append(f'[{left} lines of a diff left out]')
            left = 0
        kept.append(line if len(line) <= LINE else line[:LINE] + '...')
    if left:
        kept.append(f'[{left} lines of a diff left out]')
    return '\n'.join(kept)


def _fence(text: str) -> str:
    longest = max((len(m) for m in re.findall(r'`{3,}', text)), default=2)
    return '`' * (longest + 1)


def report(calls, changed) -> str:
    ran = [c for c in calls if c['end'] is not None and c['end'] >= changed - SLACK and not looks_only(c['command'])][-COMMANDS:]
    if not ran:
        return ''
    lines = ["What the implementer ran on the finished change. forge copied it from the session's log; it is not the",
             "implementer's account:"]
    for call in ran:
        body = '$ ' + _cut(call['command'].strip(), HEAD, TAIL) + '\n' + (_cut(_tidy(call['output']).strip(), 0, OUTPUT) or '(no output)')
        fence = _fence(body)
        lines += [fence + 'text', body + ('\n(it failed)' if call['failed'] else ''), fence]
    return '\n'.join(lines)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog='forge-ran.py')
    parser.add_argument('log')
    parser.add_argument('--worktree', required=True)
    parser.add_argument('--base', required=True)
    parser.add_argument('--head', required=True)
    parser.add_argument('--clock')
    args = parser.parse_args(argv)
    try:
        changed = last_change(args.worktree, args.base, args.head)
        text = report(commands(args.log, _clock(args.clock) if args.clock else None), changed) if changed else ''
    except Exception:       # evidence is a help, never a condition of the review
        text = ''
    if text:
        sys.stdout.buffer.write((text + '\n' + NOT_AGAIN + '\n').encode('utf-8', 'replace'))
    return 0


if __name__ == '__main__':
    sys.exit(main())
