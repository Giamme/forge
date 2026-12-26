"""A check of several commands passes when each of them does.

`.forge/verify`, `--verify` and a verification lane are a text that Bash runs, and a text may hold several commands, one below
the other. Bash gives it the exit code of the last one: tests that failed on the first line passed with the linter on the
second. `every_command` makes of such a text one that runs the same commands in the same shell, names those that failed at the
end of its output, and ends with the exit code of the first of them. A text that says by itself when it fails stays as it is:
one with `exit`, `$?`, `exec` or `set -e`. So does one that is not read for certain, such as one with a here-document.

usage: forge_checks.py < TEXT      prints the text to run
"""
from __future__ import annotations

import re
import shlex
import subprocess
import sys

import forge_proc

# What a text is made of, as Bash reads it: a blank or a line that goes on, a comment, the end of a line, what stands between
# commands, a parenthesis, and a word with the quotes in it.
PIECE = re.compile(r'''
    (?P<blank> [ \t\r]+ | \\\n )
  | (?P<comment> (?<![^\s;&|()]) \#[^\n]* )
  | (?P<line> \n )
  | (?P<between> && | \|\| | \|& | ;;&? | ;& | <<-?(?!<) | [;|] | &(?!>) )
  | (?P<paren> [()] )
  | (?P<word> \[\[\s.*?\s\]\](?=[\s;&|)]|\Z)
            | (?: \$'(?:\\.|[^'\\])*' | '[^']*' | "(?:\\.|[^"\\])*" | `(?:\\.|[^`\\])*` | \\. | <<< | [<>]& | &>>? | <(?!<)
                | [^\s'"`\\;&|()<] )+ )
''', re.X | re.S)
OPENS = {'if': 'fi', 'for': 'done', 'while': 'done', 'until': 'done', 'select': 'done', 'case': 'esac', '{': '}'}
GOES_ON = {'then', 'else', 'elif', 'do', '!', 'time'}      # a command follows them
STRICT = re.compile(r'-[a-zA-Z]*e|errexit')
ASSIGNS = re.compile(r'\w+\+?=')


def statements(text: str) -> list | None:
    """The commands of a text, each with what it takes to say whether it passed. None: the text decides by itself, or is not
    read for certain."""
    if '$?' in text:
        return None
    out, inside, at = [], [], 0
    start = first = joint = last = None         # of the statement that is read: its place, first word, first `&&`, last joint
    either, commands, named = False, True, False
    while at <= len(text):
        piece = PIECE.match(text, at) if at < len(text) else None
        if piece is None and at < len(text):
            return None
        kind, said = (piece.lastgroup, piece.group()) if piece else ('line', '')
        if kind == 'line' and not inside and last not in ('&&', '||', '|', '|&'):
            if start is not None:
                out.append((text[start:at], None if either or joint is None or first not in ('[', 'test') and not first.startswith('[[')
                            else joint - start))
            start = first = joint = last = None
            either, commands = False, True
        elif kind == 'line':
            if not piece:
                return None                     # it ends in the middle of a command
            commands = True
        elif kind not in ('blank', 'comment'):
            if start is None:
                start = at
            if kind == 'between':
                if said.startswith('<<'):
                    return None
                if not inside:
                    joint = at if said == '&&' and joint is None else joint
                    either = either or said == '||'
                last, commands = said, True
            elif kind == 'paren':
                if said == '(':
                    inside.append(')')
                elif inside and inside[-1] == ')':
                    inside.pop()
                elif 'esac' not in inside[-1:]:
                    return None
                last, commands = said, True
            else:
                if first is None:
                    first = said
                    if said in ('exit', 'exec') and not inside:
                        return None
                if named:                       # the name of a function, before its body
                    named, commands = False, True
                elif commands and said in OPENS:
                    inside.append(OPENS[said]); commands = said in ('if', 'while', 'until', '{')
                elif commands and said in OPENS.values():
                    if not inside or inside.pop() != said:
                        return None
                    commands = False
                elif commands and said == 'function':
                    named = True
                elif commands and said == 'set' and STRICT.search(text[at:].split('\n', 1)[0]):
                    return None
                else:
                    commands = commands and (said in GOES_ON or bool(ASSIGNS.match(said)))
                last = said
        at = piece.end() if piece else at + 1
    return None if inside else out


def line_of(command: str) -> str:
    said = ' '.join(re.sub(r'\\\n', ' ', command).split())
    return said if len(said) <= 160 else said[:159] + '…'


def every_command(text: str) -> str:
    """The text to run for a check: its own, or for a list of commands one that passes when each of them does."""
    found = statements(text) if '\n' in text.strip() else None
    if not found or len(found) < 2:
        return text
    lines = ['forge_code=0; forge_count=0; forge_said=',
             'forge_failed() { [ "$forge_code" != 0 ] || forge_code=$1; forge_count=$((forge_count + 1)); forge_said="$forge_said',
             '  $2 (exit code $1)"; }']
    for command, condition in found:
        # `[ -d web ] && npm test`: what is asked first may be no, and nothing failed
        run = command if condition is None else f'if {command[:condition]}; then {command[condition + 2:]}\nfi'
        lines.append(f'{{ {run}\n}} || forge_failed $? {shlex.quote(line_of(command))}')
    lines += [f'[ "$forge_count" = 0 ] || printf \'\\nforge: %s of {len(found)} commands failed:%s\\n\' "$forge_count" "$forge_said"',
              'exit "$forge_code"']
    made = '\n'.join(lines) + '\n'
    try:
        reads = subprocess.run(forge_proc.bash_cmd('-n', '-c', made), stdin=subprocess.DEVNULL, capture_output=True, timeout=20)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return text
    return made if reads.returncode == 0 and not reads.stderr else text


def main() -> int:
    text = sys.stdin.buffer.read().decode('utf-8', 'surrogateescape')
    sys.stdout.buffer.write(every_command(text).encode('utf-8', 'surrogateescape'))
    return 0


if __name__ == '__main__':
    sys.exit(main())
