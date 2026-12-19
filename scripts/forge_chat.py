"""forge run chat: talk a run over with a model before planning it, then draft its goal from the talk.

A chat is a folder, by default <data home>/chats/<repo name>-<YYYYmmdd-HHMMSS>, outside the repository. It
keeps chat.json (the repository, the model, the messages) and turns/<n>/, one folder per answer the model
gave: the prompt it got and what forge-dispatch.sh left there (side.log, side.last, ...).

Each answer is one read-only dispatch (`forge-dispatch.sh side`) in the repository: the model may read files
and run read-only commands there, and changes nothing. When the model answered last time on a harness
that keeps sessions (claude, openclaude, codex), the next turn continues that session and sends only
what is new. Otherwise (the first turn, another model, a harness without sessions, or a session the
harness could not continue) the prompt carries the whole conversation (its newest part when it is long),
so any harness forge drives can take part, and the model can be changed between two messages. While the
model writes, show has the text it is writing (claude and openclaude stream it; other harnesses show
each message once it is whole). A model spec with no effort gets `medium` (a side dispatch would default
to low, and a plan is worth thinking about). Nothing is sent from a repository whose
.forge/decide.json says "privacy": "never-send".

usage: forge run chat new --repo DIR --model SPEC [--chat-dir DIR]
       forge run chat say CHAT_DIR --text-file FILE|- [--model SPEC] [--detach] [--timeout S]
       forge run chat goal CHAT_DIR [--model SPEC] [--detach] [--timeout S]
       forge run chat show CHAT_DIR [--events N]
       forge run chat stop CHAT_DIR
       forge run chat list
       forge run chat rm CHAT_DIR

new   Makes a chat and prints it. Nothing is sent.
say   Adds the user's message (FILE, or stdin with `-`) and has the model answer it. --model changes the
      chat's model from this message on. The answer is written by a process of its own, in the background.
      Without --detach, say waits for it and exits 0 when the model answered, 4 when it did not (the chat
      then holds an error message saying why). With --detach say prints the chat at once (state
      `replying`): the answer still comes when the terminal or the program that started it closes.
goal  Has the model draft, from the conversation, the goal forge's planner gets: it lands in the chat as a
      message of kind `goal`, and in <chat dir>/goal.md. `forge run plan --goal-file <chat dir>/goal.md`
      plans it.
show  The chat. While the model works, turn.events holds what it did so far (its last N events, 30 by
      default, read the way forge-ui reads a transcript).
stop  Stops the model's answer, if one is on its way.
list  Every chat under <data home>/chats, newest first, without their messages.
rm    Removes a chat (stopping its answer first).

Each command prints one JSON object (list: {chats: [...]}). A chat is
  chat_dir, id, repo, model, title (the first message's first line), made, updated (epoch seconds),
  state: idle | replying | drafting, messages: [{n, role: user|assistant, kind, text, at, model?}],
  turn: null, or {n, kind: reply|goal, model, started, events, text}
  (text: what the model is writing now, '' before it writes)
A message's kind is `message`, `goal` (the drafted goal), `error` (the model gave no answer; the text says
why) or `stopped` (the user stopped it).

Exit codes: 0 ok | 2 usage, or a path that is not a chat | 3 refused: the model is already answering, the
repository says never-send, or there is nothing to answer | 4 the model gave no answer (say and goal
without --detach).
"""
from __future__ import annotations

import argparse
import contextlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time

_SCRIPTS = Path(__file__).resolve().parent
if str(_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS))
import forge_flock  # noqa: E402
import forge_proc  # noqa: E402

ROOT = _SCRIPTS.parent
DISPATCH = _SCRIPTS / 'forge-dispatch.sh'
FRONT = _SCRIPTS / 'forge-run.py'
CHAT = 'chat.json'
WRAPPER = '"${@:2}"; rc=$?; printf "%s\\n" "$rc" > "$1.tmp" && mv -f "$1.tmp" "$1"; exit "$rc"'
MAX_TEXT = 32000             # characters in one message the user sends
MAX_ANSWER = 64000           # characters kept of one answer
MAX_MESSAGES = 400
HISTORY = 120000             # characters of conversation a prompt carries at most
EVENTS = 30
REPLY_TIMEOUT, GOAL_TIMEOUT = 900, 600
DEFAULT_EFFORT = 'medium'
_SPEC = re.compile(r'[A-Za-z0-9][A-Za-z0-9._@/+:-]{0,199}')

REPLY_BRIEF = """You are talking with someone who is about to start a forge run in the repository at {repo}, your
working directory. forge turns a goal into a plan of small tasks that coding agents then do in parallel, each
checked by a reviewing model. Your part comes before that: help the user work out what the run should do.

- Read the repository whenever it helps: you can read files and run read-only commands. You cannot change
  anything, and you do not need to.
- Ask about what is unclear, suggest how to scope and split the work, and point out risks, code to reuse and
  how the result could be checked.
- Be concise and concrete. Markdown is fine. Do not write the implementation.
- When the user is ready, forge drafts the goal from this conversation and plans it: you do not need to
  write that goal unless they ask you to."""

GOAL_BRIEF = """Below is a conversation about a forge run in the repository at {repo}, your working directory.
Write the goal forge's planner will get for that run. The planner did not see the conversation, so the goal
must stand on its own: what to build or change and why, the decisions taken in the conversation, the
constraints, what is out of scope, and how to check the result. Read the repository if you need to name
files or commands exactly.

Start with the goal's title as a Markdown heading (`# ...`), one line. Write only the goal: no preamble, no
remarks about the conversation, no code fence around it."""

GOAL_AGAIN = """Now write the goal forge's planner will get for this run. The planner did not see our conversation,
so the goal must stand on its own: what to build or change and why, the decisions we took, the constraints,
what is out of scope, and how to check the result. Read the repository if you need to name files or
commands exactly.

Start with the goal's title as a Markdown heading (`# ...`), one line. Write only the goal: no preamble, no
remarks about the conversation, no code fence around it."""


class Usage(Exception):
    """Exit 2."""


class Refused(Exception):
    """Exit 3."""

    def __init__(self, text, chat=None):
        super().__init__(text)
        self.chat = chat


# --- files -------------------------------------------------------------------------------------------

def data_home() -> Path:
    from forge_dataset import data_home
    return data_home()


def chats_home() -> Path:
    return data_home() / 'chats'


def read_chat(folder: Path) -> dict:
    try:
        value = json.loads((folder / CHAT).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        raise Usage(f'{folder} is not a chat: it has no readable {CHAT}') from None
    if not isinstance(value, dict) or not isinstance(value.get('messages'), list):
        raise Usage(f'{folder} is not a chat: its {CHAT} is not one')
    return value


def write_chat(folder: Path, chat: dict) -> None:
    chat['updated'] = int(time.time())
    tmp = folder / (CHAT + '.tmp')
    tmp.write_text(json.dumps(chat, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    os.replace(tmp, folder / CHAT)


@contextlib.contextmanager
def locked(folder: Path):
    """The chat's lock, around each read-change-write of chat.json."""
    fd = os.open(folder / '.lock', os.O_CREAT | os.O_RDWR, 0o644)
    try:
        forge_flock.flock(fd, forge_flock.LOCK_EX)
        yield
    finally:
        os.close(fd)


def chat_dir(value) -> Path:
    path = Path(value).expanduser()
    if not path.is_dir():
        raise Usage(f'{value} is not a directory')
    return path.resolve()


def read_text(path, cap=1 << 20):
    try:
        with open(path, 'r', encoding='utf-8', errors='replace') as handle:
            return handle.read(cap)
    except OSError:
        return None


def alive(pid) -> bool:
    return isinstance(pid, int) and pid > 0 and (forge_proc.group_alive(pid) or forge_proc.pid_alive(pid))


# --- specs and the repository ----------------------------------------------------------------------------

def spec_of(value) -> str:
    """A model spec, as forge-dispatch.sh takes one, with `medium` effort when it names none."""
    spec = (value or '').strip()
    if not spec or not _SPEC.fullmatch(spec):
        raise Usage(f'--model {value!r} is not a model spec (alias[:effort[:harness]])')
    parts = spec.split(':')
    if len(parts) == 1:
        parts.append(DEFAULT_EFFORT)
    elif parts[1] == '':
        parts[1] = DEFAULT_EFFORT
    return ':'.join(parts)


def never_send(repo) -> bool:
    try:
        from forge_decide.providers import privacy_floor
        return bool(privacy_floor(repo))
    except Exception:   # noqa: BLE001 -- an unreadable decide.json is the provider's business, not the chat's
        return False


# --- the chat as show prints it ------------------------------------------------------------------------

def settle(folder: Path, chat: dict) -> dict:
    """A turn whose process is gone with no answer written ends with an error message. Under the lock."""
    turn = chat.get('turn')
    if not isinstance(turn, dict):
        chat['turn'] = None
        return chat
    pid = turn.get('pid')
    if pid is None:
        # say is starting it: a few seconds' grace, then it is lost
        if time.time() - (turn.get('started') or 0) < 30:
            return chat
    elif alive(pid):
        return chat
    add_message(chat, 'assistant', 'error', 'The model stopped before it answered: forge lost the process.',
                turn.get('model'))
    chat['turn'] = None
    write_chat(folder, chat)
    return chat


def describe(folder: Path, chat: dict, events=EVENTS) -> dict:
    out = dict(chat_dir=str(folder), id=folder.name, repo=chat.get('repo'), model=chat.get('model'),
               title=chat.get('title'), made=chat.get('made'), updated=chat.get('updated'), state='idle',
               messages=chat.get('messages', []), turn=None)
    turn = chat.get('turn')
    if isinstance(turn, dict):
        out['state'] = 'drafting' if turn.get('kind') == 'goal' else 'replying'
        log = folder / 'turns' / str(turn.get('n')) / 'side.log'
        seen = transcript(log) if events > 0 else []
        out['turn'] = dict(n=turn.get('n'), kind=turn.get('kind'), model=turn.get('model'),
                           started=turn.get('started'), events=seen[-events:] if events > 0 else [],
                           text=writing(log, seen) if events > 0 else '')
    return out


def writing(log: Path, events: list) -> str:
    """What the model is writing now: the text block claude or openclaude streams (--stream), else the
    last thing it said."""
    partial = partial_text(log)
    if partial is None:
        partial = next((e.get('text') for e in reversed(events)
                        if isinstance(e, dict) and e.get('kind') == 'message' and e.get('text')), '')
    return (partial or '')[:MAX_ANSWER]


def partial_text(log: Path, cap=1 << 20):
    """The text block being written now, from claude's stream_event lines; None when none is."""
    try:
        with open(log, 'rb') as handle:
            size = handle.seek(0, os.SEEK_END)
            handle.seek(max(0, size - cap))
            data = handle.read(cap)
    except OSError:
        return None
    lines = data.decode('utf-8', errors='replace').splitlines()
    if size > cap:
        lines = lines[1:]     # the first line is cut
    partial = None
    for line in lines:
        if '"stream_event"' not in line and '"assistant"' not in line:
            continue
        try:
            value = json.loads(line)
        except ValueError:
            continue
        if not isinstance(value, dict):
            continue
        if value.get('type') == 'assistant':
            partial = None          # the block is whole: the transcript has it
        elif value.get('type') == 'stream_event' and isinstance(value.get('event'), dict):
            event = value['event']
            if event.get('type') == 'content_block_start':
                block = event.get('content_block')
                partial = '' if isinstance(block, dict) and block.get('type') == 'text' else None
            elif event.get('type') == 'content_block_delta' and partial is not None:
                delta = event.get('delta')
                if isinstance(delta, dict) and delta.get('type') == 'text_delta' and isinstance(delta.get('text'), str):
                    partial += delta['text']
    return partial or None


def transcript(log: Path) -> list:
    """The turn's events, read by forge-ui's transcript reader when it is there; else none."""
    if not log.is_file():
        return []
    reader = ROOT / 'ui' / 'forge_ui' / 'transcripts.py'
    try:
        spec = importlib.util.spec_from_file_location('forge_chat_transcripts', reader)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        events = module.transcript(log, harness=None, running=True)
    except Exception:   # noqa: BLE001 -- a view: a log it cannot read shows nothing
        return []
    if isinstance(events, dict):
        events = events.get('events') or []
    return list(events) if isinstance(events, list) else []


def add_message(chat: dict, role: str, kind: str, text: str, model=None) -> dict:
    messages = chat.setdefault('messages', [])
    message = dict(n=(messages[-1]['n'] + 1) if messages else 1, role=role, kind=kind, text=text, at=int(time.time()))
    if model:
        message['model'] = model
    messages.append(message)
    if not chat.get('title') and role == 'user':
        line = next((l.strip().lstrip('#').strip() for l in text.splitlines() if l.strip()), '')
        chat['title'] = line[:80] + ('…' if len(line) > 80 else '')
    return message


# --- the prompt ------------------------------------------------------------------------------------------

def conversation(messages: list, limit=HISTORY) -> str:
    """The messages as the model reads them: the first one, and the newest that fit in limit characters."""
    said = [m for m in messages if m.get('kind') in ('message', 'goal') and m.get('text')]

    def block(m):
        who = 'user' if m['role'] == 'user' else ('assistant (a draft of the goal)' if m['kind'] == 'goal' else 'assistant')
        return f'[{who}]\n{m["text"].strip()}\n'

    if not said:
        return ''
    first, rest = block(said[0]), [block(m) for m in said[1:]]
    kept, room = [], limit - len(first)
    for text in reversed(rest):
        if len(text) > room:
            break
        kept.append(text)
        room -= len(text)
    kept.reverse()
    left = len(rest) - len(kept)
    gap = [f'[... {left} earlier message{"s" if left != 1 else ""} left out ...]\n'] if left else []
    return '\n'.join([first, *gap, *kept])


def prompt_of(kind: str, chat: dict) -> str:
    brief = (GOAL_BRIEF if kind == 'goal' else REPLY_BRIEF).format(repo=chat.get('repo'))
    talk = conversation(chat.get('messages', []))
    ask = ('Write the goal now.' if kind == 'goal' else "Answer the user's last message.")
    return f'{brief}\n\n<conversation>\n{talk}</conversation>\n\n{ask}\n'


def said_after(chat: dict, through: int) -> list:
    """The messages a continued session has not seen: those after message `through`."""
    return [m for m in chat.get('messages', []) if m.get('kind') in ('message', 'goal') and m.get('text')
            and isinstance(m.get('n'), int) and m['n'] > through]


def continued_prompt(kind: str, chat: dict, through: int) -> str | None:
    """The prompt of a turn that continues the model's session: only what is new. None when there is
    nothing new to say and the turn is not a goal (the fresh prompt is sent instead)."""
    new = said_after(chat, through)
    if any(m['role'] != 'user' for m in new):
        return None             # an answer the session did not write: start again with the whole talk
    text = '\n\n'.join(m['text'].strip() for m in new)
    if kind == 'goal':
        return (f'{text}\n\n{GOAL_AGAIN}\n' if text else f'{GOAL_AGAIN}\n')
    return f'{text}\n' if text else None


def session_of(chat: dict, spec: str):
    """The model's session the next turn continues: (id, through), or None."""
    session = chat.get('session')
    if not isinstance(session, dict) or session.get('model') != spec:
        return None
    sid, through = session.get('id'), session.get('through')
    if not isinstance(sid, str) or not re.fullmatch(r'[A-Za-z0-9-]{8,128}', sid) or not isinstance(through, int):
        return None
    return sid, through


def clean_goal(text: str) -> str:
    text = text.strip()
    fenced = re.fullmatch(r'```[A-Za-z]*\n(.*?)\n```', text, re.S)
    return (fenced.group(1) if fenced else text).strip() + '\n'


# --- a turn --------------------------------------------------------------------------------------------

def failure_text(turn_dir: Path, code: int) -> str:
    infra = read_text(turn_dir / 'side.infra', 4096)
    said = [l for l in (read_text(turn_dir / 'dispatch.log', 1 << 16) or '').splitlines() if l.strip()]
    why = {2: 'forge could not resolve the model', 3: "the model's harness is missing or cannot run here",
           7: 'the model took too long and was stopped', 8: 'the model could not be reached'}.get(code, 'the model failed')
    text = f'No answer: {why} (forge-dispatch exit {code}).'
    if infra:
        kind = next((l.split('=', 1)[1] for l in infra.splitlines() if l.startswith('class=')), '')
        if kind:
            text += f' Reason: {kind}.'
    if said:
        text += '\n\n```\n' + '\n'.join(said[-6:])[-1500:] + '\n```'
    return text


def run_turn(folder: Path, n: int) -> int:
    """Dispatch turn n and write its answer into the chat. 0 when the model answered."""
    with locked(folder):
        chat = read_chat(folder)
        turn = chat.get('turn')
        if not isinstance(turn, dict) or turn.get('n') != n:
            return 3
    kind, spec, repo = turn.get('kind'), turn.get('model'), chat.get('repo')
    turn_dir = folder / 'turns' / str(n)
    turn_dir.mkdir(parents=True, exist_ok=True)
    limit = int(turn.get('timeout') or (GOAL_TIMEOUT if kind == 'goal' else REPLY_TIMEOUT))
    session = session_of(chat, spec)
    again = continued_prompt(kind, chat, session[1]) if session else None
    code = None
    if again is not None:
        (turn_dir / 'prompt.txt').write_text(again, encoding='utf-8')
        code = dispatch(turn_dir, spec, repo, limit, session[0])
        if code == 9:
            # The harness could not continue the session: the whole talk goes to a new one.
            with open(turn_dir / 'dispatch.log', 'ab') as log:
                log.write(b'forge run chat: the session was not continued; sending the whole conversation\n')
            code = None
    if code is None:
        (turn_dir / 'prompt.txt').write_text(prompt_of(kind, chat), encoding='utf-8')
        code = dispatch(turn_dir, spec, repo, limit, None)
    answer = (read_text(turn_dir / 'side.last', MAX_ANSWER * 4) or '').strip()
    sid = (read_text(turn_dir / 'side.session', 256) or '').strip()
    with locked(folder):
        chat = read_chat(folder)
        now = chat.get('turn')
        if not isinstance(now, dict) or now.get('n') != n:
            return 3        # stopped meanwhile: stop wrote what happened
        if code == 0 and answer:
            text = answer[:MAX_ANSWER]
            if kind == 'goal':
                text = clean_goal(text)
                (folder / 'goal.md').write_text(text, encoding='utf-8')
            said = add_message(chat, 'assistant', 'goal' if kind == 'goal' else 'message', text, spec)
            # The next turn on this model continues this session, from the message after this answer.
            if sid:
                chat['session'] = dict(id=sid, model=spec, through=said['n'])
            else:
                chat.pop('session', None)
            result = 0
        else:
            add_message(chat, 'assistant', 'error', failure_text(turn_dir, code if code else 8), spec)
            result = 4
        chat['turn'] = None
        write_chat(folder, chat)
    return result


def dispatch(turn_dir: Path, spec: str, repo, limit: int, session) -> int:
    """One side dispatch of turn_dir/prompt.txt; session continues that harness session. Its exit code."""
    argv = forge_proc.bash_cmd(DISPATCH, 'side', spec, '--repo', str(repo), '--run-dir', str(turn_dir),
                               '--prompt-file', str(turn_dir / 'prompt.txt'), '--timeout', str(limit), '--stream',
                               *(['--continue-session', session] if session else []))
    with open(turn_dir / 'dispatch.log', 'ab') as log:
        try:
            return subprocess.run(argv, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                                  cwd=str(turn_dir), timeout=limit + 60).returncode
        except subprocess.TimeoutExpired:
            return 7
        except OSError as error:
            log.write(f'{error}\n'.encode())
            return 4


def begin(folder: Path, kind: str, text: str | None, model, detach: bool, timeout) -> int:
    with locked(folder):
        chat = settle(folder, read_chat(folder))
        if chat.get('turn'):
            raise Refused('the model is still answering: wait, or stop it first', describe(folder, chat, 0))
        repo = chat.get('repo')
        if not repo or not Path(repo).is_dir():
            raise Refused(f'the repository {repo} is not there any more', describe(folder, chat, 0))
        if never_send(repo):
            raise Refused("the repository's .forge/decide.json says never-send: forge sends nothing from it to a model",
                          describe(folder, chat, 0))
        if model:
            chat['model'] = spec_of(model)
        if text is not None:
            add_message(chat, 'user', 'message', text)
        elif not any(m.get('role') == 'user' for m in chat['messages']):
            raise Refused('there is nothing to draft a goal from: say something first', describe(folder, chat, 0))
        turns = folder / 'turns'
        n = 1 + max((int(p.name) for p in turns.iterdir() if p.name.isdigit()), default=0) if turns.is_dir() else 1
        (turns / str(n)).mkdir(parents=True)
        chat['turn'] = dict(n=n, kind=kind, model=chat['model'], started=int(time.time()),
                            **({'timeout': int(timeout)} if timeout else {}))
        write_chat(folder, chat)
    # The answer is always written by a process of its own (its own session, so stop ends it with the
    # dispatch and the harness); without --detach, say waits for it.
    turn_dir = folder / 'turns' / str(n)
    with open(turn_dir / 'turn.log', 'ab') as out:
        process = subprocess.Popen(
            forge_proc.bash_cmd('-c', WRAPPER, 'forge-chat', str(turn_dir / 'turn.done'),
                                sys.executable, str(FRONT), 'chat', '_turn', str(folder), str(n)),
            stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT, cwd=str(folder),
            **forge_proc.popen_group_kwargs(detached=True))
    with locked(folder):
        chat = read_chat(folder)
        if isinstance(chat.get('turn'), dict) and chat['turn'].get('n') == n:
            chat['turn']['pid'] = process.pid
            write_chat(folder, chat)
    if detach:
        print_json(describe(folder, read_chat(folder)))
        return 0
    done = turn_dir / 'turn.done'
    while not done.exists() and process.poll() is None:
        time.sleep(0.2)
    process.wait()
    with locked(folder):
        chat = settle(folder, read_chat(folder))
    print_json(describe(folder, chat))
    last = next((m for m in reversed(chat['messages']) if m['role'] == 'assistant'), None)
    return 0 if last and last['kind'] in ('message', 'goal') and not chat.get('turn') else 4


def stop_turn(folder: Path) -> dict:
    with locked(folder):
        chat = read_chat(folder)
        turn = chat.get('turn')
    if not isinstance(turn, dict):
        return chat
    pid = turn.get('pid')
    if isinstance(pid, int):
        forge_proc.kill_tree(pid)
        deadline = time.time() + 5
        while alive(pid) and time.time() < deadline:
            time.sleep(0.1)
        if alive(pid):
            forge_proc.kill_tree(pid, force=True)
    with locked(folder):
        chat = read_chat(folder)
        if isinstance(chat.get('turn'), dict) and chat['turn'].get('n') == turn.get('n'):
            add_message(chat, 'assistant', 'stopped', 'Stopped before it answered.', turn.get('model'))
            chat['turn'] = None
            write_chat(folder, chat)
    return chat


# --- commands ----------------------------------------------------------------------------------------

def text_of(value) -> str:
    if value == '-':
        text = sys.stdin.read()
    else:
        try:
            text = Path(value).read_text(encoding='utf-8')
        except (OSError, UnicodeDecodeError) as error:
            raise Usage(f'--text-file {value} could not be read: {error}') from None
    text = text.strip()
    if not text:
        raise Usage('the message is empty')
    if len(text) > MAX_TEXT:
        raise Usage(f'the message is over {MAX_TEXT} characters')
    return text


def cmd_new(argv) -> int:
    parser = argparse.ArgumentParser(prog='forge run chat new')
    parser.add_argument('--repo', required=True)
    parser.add_argument('--model', required=True)
    parser.add_argument('--chat-dir')
    args = parser.parse_args(argv)
    repo = Path(args.repo).expanduser()
    if not repo.is_dir():
        raise Usage(f'--repo {args.repo} is not a directory')
    repo = repo.resolve()
    model = spec_of(args.model)
    if args.chat_dir:
        folder = Path(args.chat_dir).expanduser()
        if folder.exists() and (not folder.is_dir() or any(folder.iterdir())):
            raise Usage(f'--chat-dir {folder} is not empty: new makes a new chat')
        folder.mkdir(parents=True, exist_ok=True)
        folder = folder.resolve()
    else:
        stamp, base = time.strftime('%Y%m%d-%H%M%S'), chats_home()
        for i in range(1, 100):
            folder = base / (f'{repo.name or "repo"}-{stamp}' + ('' if i == 1 else f'-{i}'))
            try:
                folder.mkdir(parents=True)
                break
            except FileExistsError:
                continue
        else:
            raise Usage(f'could not make a new chat under {base}')
    with contextlib.suppress(ValueError):
        folder.relative_to(repo)
        shutil.rmtree(folder, ignore_errors=True)
        raise Usage(f'the chat {folder} is inside the repository: keep it outside, where forge keeps its own files')
    chat = dict(v=1, made=int(time.time()), repo=str(repo), model=model, title=None, messages=[], turn=None)
    write_chat(folder, chat)
    print_json(describe(folder, chat))
    return 0


def turn_args(prog, argv, text=True):
    parser = argparse.ArgumentParser(prog=prog)
    parser.add_argument('chat_dir')
    if text:
        parser.add_argument('--text-file', required=True)
    parser.add_argument('--model')
    parser.add_argument('--detach', action='store_true')
    parser.add_argument('--timeout', type=int)
    args = parser.parse_args(argv)
    if args.timeout is not None and not 30 <= args.timeout <= 86400:
        raise Usage('--timeout is seconds, from 30 to 86400')
    return args


def cmd_say(argv) -> int:
    args = turn_args('forge run chat say', argv)
    folder = chat_dir(args.chat_dir)
    read_chat(folder)
    return begin(folder, 'reply', text_of(args.text_file), args.model, args.detach, args.timeout)


def cmd_goal(argv) -> int:
    args = turn_args('forge run chat goal', argv, text=False)
    folder = chat_dir(args.chat_dir)
    read_chat(folder)
    return begin(folder, 'goal', None, args.model, args.detach, args.timeout)


def cmd_show(argv) -> int:
    parser = argparse.ArgumentParser(prog='forge run chat show')
    parser.add_argument('chat_dir')
    parser.add_argument('--events', type=int, default=EVENTS)
    args = parser.parse_args(argv)
    folder = chat_dir(args.chat_dir)
    with locked(folder):
        chat = settle(folder, read_chat(folder))
    print_json(describe(folder, chat, max(0, min(args.events, 300))))
    return 0


def cmd_stop(argv) -> int:
    if len(argv) != 1 or argv[0].startswith('-'):
        raise Usage('stop needs a chat: forge run chat stop CHAT_DIR')
    folder = chat_dir(argv[0])
    print_json(describe(folder, stop_turn(folder), 0))
    return 0


def cmd_list(argv) -> int:
    if argv:
        raise Usage('list takes no arguments')
    out = []
    base = chats_home()
    for folder in base.iterdir() if base.is_dir() else []:
        try:
            chat = read_chat(folder)
        except Usage:
            continue
        shown = describe(folder, chat, 0)
        shown['count'] = len(shown.pop('messages'))
        out.append(shown)
    out.sort(key=lambda c: c.get('updated') or 0, reverse=True)
    print_json(dict(chats=out))
    return 0


def cmd_rm(argv) -> int:
    if len(argv) != 1 or argv[0].startswith('-'):
        raise Usage('rm needs a chat: forge run chat rm CHAT_DIR')
    folder = chat_dir(argv[0])
    read_chat(folder)
    stop_turn(folder)
    shutil.rmtree(folder)
    print_json(dict(chat_dir=str(folder), state='removed'))
    return 0


def cmd_turn(argv) -> int:
    if len(argv) != 2 or not argv[1].isdigit():
        raise Usage('_turn CHAT_DIR N')
    return run_turn(chat_dir(argv[0]), int(argv[1]))


def print_json(value) -> None:
    sys.stdout.write(json.dumps(value, indent=2, ensure_ascii=False) + '\n')
    sys.stdout.flush()


COMMANDS = dict(new=cmd_new, say=cmd_say, goal=cmd_goal, show=cmd_show, stop=cmd_stop, list=cmd_list, rm=cmd_rm,
                _turn=cmd_turn)


def main(argv) -> int:
    if not argv or argv[0] in ('-h', '--help', 'help'):
        print(__doc__.strip(), file=sys.stdout if argv else sys.stderr)
        return 0 if argv else 2
    command, rest = argv[0], argv[1:]
    if command not in COMMANDS:
        print(f'forge run chat: unknown command: {command} (new, say, goal, show, stop, list, rm)', file=sys.stderr)
        return 2
    try:
        return COMMANDS[command](rest)
    except Usage as error:
        print(f'forge run chat {command}: {error}', file=sys.stderr)
        return 2
    except Refused as error:
        print(f'forge run chat {command}: {error}', file=sys.stderr)
        print_json(dict(error.chat or {}, error=str(error)))
        return 3
