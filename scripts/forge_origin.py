#!/usr/bin/env python3
"""The chat that started a run: origin.json in the run's folder, so that whoever looks at the run can go back to it.

A run starts in one of three ways: from a planning chat (`forge run plan --chat CHAT_DIR`), by an agent that runs forge
in the shell of its own session, or by hand. Which one it was is only known while the folder is made: the agent's
environment says it, and nobody keeps that. So it is written down then, once: a later start of the same run, from another
session, leaves it as it is, and a folder that an earlier forge made gets none, for nobody can tell any more.

  {"v": 1, "kind": "chat", "chat": <its folder>, "title", "message": <number of the goal in it>, "at"}
  {"v": 1, "kind": "session", "harness", "session": <its id>, "home": <the harness's own folder>, "file", "dir", "terminal", "at"}
  {"v": 1, "kind": "hand", "terminal", "at"}

at is in seconds since 1970; what is not known is left out. session is missing of a harness that does not say it to its
shell, home where it is the harness's usual one, file (the session's own) of one that does not name it. terminal is the dashboard app's
own terminal that all of it happened in.

usage: forge_origin.py note RUN_DIR [OTHER_RUN_DIR]

note writes it, in a new folder that has none. OTHER_RUN_DIR is the run whose work or goal this one goes on with: what
started that one started this one too, unless an agent's session is at work here. The runners call it (forge_note_origin in
forge-ui-options.sh), and forge run plan. It prints nothing, and a folder it cannot write to changes nothing: exit code 0.
"""
from __future__ import annotations

import contextlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_posix  # noqa: E402
import forge_proc  # noqa: E402

ORIGIN = 'origin.json'
MAX_BYTES = 64 << 10
# What a harness puts into the environment of the commands it runs, read from each one's program: the variable with the
# id of its session, and what only says that it is that harness. An agent that codex's own agent started has a thread of its
# own, in the session that the person talks in; an older codex only says the thread.
SESSIONS = {'PI_SESSION_ID': 'pi', 'KIMI_CODE_SESSION_ID': 'kimi', 'CODEX_THREAD_ID': 'codex', 'CODEX_SESSION_ID': 'codex',
            'COPILOT_AGENT_SESSION_ID': 'copilot', 'QWEN_CODE_SESSION_ID': 'qwen', 'CLAUDE_CODE_SESSION_ID': 'claude'}
MARKS = {'PI_CODING_AGENT': 'pi', 'CODEX_CI': 'codex', 'OPENCODE': 'opencode', 'GROK_AGENT': 'grok',
         'ANTIGRAVITY_AGENT': 'antigravity', 'QWEN_CODE': 'qwen', 'VIBE_SESSION': 'vibe', 'CLAUDECODE': 'claude'}
# Where a harness keeps its sessions, when that is not its usual folder. `claude --resume` needs the same one.
HOMES = {'claude': 'CLAUDE_CONFIG_DIR', 'openclaude': 'OPENCLAUDE_CONFIG_DIR', 'codex': 'CODEX_HOME', 'pi': 'PI_CODING_AGENT_DIR',
         'kimi': 'KIMI_CODE_HOME', 'copilot': 'COPILOT_HOME', 'qwen': 'QWEN_HOME', 'vibe': 'VIBE_HOME'}
FILES = {'pi': 'PI_SESSION_FILE'}     # the session's own file, of a harness that keeps it wherever it is told to
# Its program. The app is among them: what stands above it started the app, not what a person does in it. And codex's server
# is: it runs the commands of all its sessions, in whatever terminal they are, with the environment that it was started in.
SERVER = 'codex app-server'
PROGRAMS = {'claude': 'claude', 'openclaude': 'openclaude', 'codex': 'codex', SERVER: 'codex', 'opencode': 'opencode',
            'agy': 'antigravity', 'grok': 'grok', 'pi': 'pi', 'kimi': 'kimi', 'copilot': 'copilot', 'qwen': 'qwen',
            'vibe': 'vibe', 'forge-dash': None}
RUNTIMES = ('node', 'bun', 'deno', 'python', 'python3')
TERMINAL = 'FORGE_DASH_TERMINAL'      # the app says it to every program in one of its terminals
_ID = re.compile(r'[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}')
_NAME = re.compile(r'[a-z][a-z0-9-]{0,39}')


# --- who runs this ------------------------------------------------------------------------------------------------

def _program(words: list) -> str:
    """The name of a program by the first words of its command: of `node /opt/bin/openclaude` it is openclaude."""
    names = [re.sub(r'\.(exe|cmd|js|mjs|cjs)$', '', re.split(r'[/\\]', word)[-1].lower()) for word in words if not word.startswith('-')]
    names = names[1:] if len(names) > 1 and names[0] in RUNTIMES else names
    return SERVER if names[:2] == SERVER.split() else names[0] if names else ''


def _above() -> list:
    """The names of the programs that this one came of, the nearest first, as far as this system says it."""
    pid, seen, names = os.getppid(), set(), []
    if forge_proc.IS_WINDOWS:
        table, child = forge_proc.win_ps_table(), None
        while pid in table and pid not in seen:
            seen.add(pid)
            above, started, name = table[pid]
            if child and not forge_proc.started_not_before(child, started):
                break       # its parent has ended, and another program has that number now
            names.append(_program([name]))
            pid, child = above, started
        return names
    said: dict = {}
    while pid > 1 and pid not in seen:
        seen.add(pid)
        stat = forge_proc._stat(pid)
        if stat:
            try:
                words = Path(f'/proc/{pid}/cmdline').read_bytes().decode('utf-8', 'replace').split('\0')[:8]
            except OSError:
                break
            above = int(stat[1])
        else:                   # no /proc, as on a Mac
            if not said:
                with contextlib.suppress(OSError, ValueError, subprocess.SubprocessError):
                    lines = subprocess.run(['/bin/ps', '-axo', 'pid=,ppid=,args='], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                           timeout=5).stdout.decode('utf-8', 'replace').splitlines()
                    said = {int(cells[0]): (int(cells[1]), cells[2:10]) for cells in map(str.split, lines) if len(cells) > 2}
            if pid not in said:
                break
            above, words = said[pid]
        names.append(_program(words))
        pid = above
    return names


def agent(env=None, above=_above) -> tuple:
    """(harness, session) of the agent that runs this in its shell, session None where it does not say it; (None, None) for
    a person. An agent can have started another one, which has the variables of both: then it is the nearest program."""
    env = os.environ if env is None else env
    sessions = {harness: env[name] for name, harness in SESSIONS.items() if _ID.fullmatch(env.get(name) or '')}
    marked = [*sessions, *(harness for name, harness in MARKS.items() if env.get(name) and harness not in sessions)]
    if len(marked) == 1 and (sessions or marked != ['claude']):     # openclaude calls itself Claude Code there
        return marked[0], sessions.get(marked[0])
    for name in above():
        if name not in PROGRAMS:
            continue
        near = PROGRAMS[name]
        # One that sets nothing (antigravity) is only known by its program.
        if near in marked or near == 'antigravity' or (near == 'openclaude' and 'claude' in marked):
            return near, sessions.get(near)
        if near is None or not marked:
            break
    return (marked[0], sessions.get(marked[0])) if marked else (None, None)


# --- the file -----------------------------------------------------------------------------------------------------

def _text(value, limit=4096):
    return value if isinstance(value, str) and 0 < len(value) <= limit and '\0' not in value else None


def read(folder) -> dict | None:
    """What a run's folder says of the chat that started it, or None: nothing, or nothing that can be used."""
    try:
        with forge_posix.open_read(Path(folder) / ORIGIN, encoding='utf-8', errors='replace') as handle:
            return parse(json.loads(handle.read(MAX_BYTES)))
    except (OSError, ValueError, RecursionError):
        return None


def parse(value) -> dict | None:
    """What origin.json holds, or None: only what is known of it, and only what has the shape it is written in."""
    if not isinstance(value, dict):
        return None
    out = dict(kind=value.get('kind'))
    if type(value.get('at')) in (int, float):
        out['at'] = value['at']
    if out['kind'] == 'chat':
        if not _text(value.get('chat')):
            return None
        out['chat'] = value['chat']
        if _text(value.get('title')):
            out['title'] = value['title']
        if type(value.get('message')) is int:
            out['message'] = value['message']
        return out
    if out['kind'] not in ('session', 'hand'):
        return None
    if _ID.fullmatch(str(value.get('terminal') or '')):
        out['terminal'] = value['terminal']
    if out['kind'] == 'session':
        if not _NAME.fullmatch(str(value.get('harness') or '')):
            return None
        out['harness'] = value['harness']
        if _ID.fullmatch(str(value.get('session') or '')):
            out['session'] = value['session']
        out.update((key, value[key]) for key in ('home', 'file', 'dir') if _text(value.get(key)))
    return out


def of_chat(folder, message=None) -> dict:
    """The origin of a run that is planned from the goal of a planning chat."""
    title = json.loads(Path(folder, 'chat.json').read_text(encoding='utf-8')).get('title')
    return dict(kind='chat', chat=str(folder), **({'title': title} if title else {}), **({} if message is None else {'message': message}))


def here(env=None, above=_above) -> dict:
    """The origin of a run that starts here and now, by what this process was given."""
    env = os.environ if env is None else env
    harness, session = agent(env, above)
    out = dict(kind='session' if harness else 'hand')
    if harness:
        out['harness'] = harness
        if session:
            out['session'] = session
        home = env.get(HOMES.get(harness, ''))
        if home:
            out['home'] = os.path.abspath(os.path.expanduser(home))
        file = env.get(FILES.get(harness, ''))
        if session and file:
            out['file'] = os.path.abspath(file)
        with contextlib.suppress(OSError):
            out['dir'] = os.getcwd()
    if _ID.fullmatch(env.get(TERMINAL) or '') and SERVER not in above():
        out['terminal'] = env[TERMINAL]
    return out


def is_new(folder) -> bool:
    """Whether a run's folder was only made just now: a plan has no name yet, and a run of one task no state."""
    return not any(os.path.lexists(os.path.join(folder, name)) for name in ('run_id', 'status'))


def note(folder, other=None, chat: dict | None = None) -> dict | None:
    """Write down what starts the run in this folder, unless it is known. What is written, or None. chat is `of_chat`."""
    folder = Path(folder)
    if os.path.lexists(folder / ORIGIN) or not is_new(folder):
        return None
    origin = dict(chat or here(), at=round(time.time(), 3))
    if origin['kind'] == 'hand' and other is not None:
        origin = read(other)        # with its own time: that is where in the chat it was asked for
        if origin is None:
            return None
    try:
        forge_posix.save_own(folder / ORIGIN, json.dumps(dict(v=1, **origin), ensure_ascii=False) + '\n')
    except OSError:
        return None
    return origin


def main(argv) -> int:
    if len(argv) not in (2, 3) or argv[0] != 'note':
        print(__doc__.split('usage: ', 1)[1].split('\n', 1)[0], file=sys.stderr)
        return 2
    note(argv[1], *argv[2:])
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
