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

A chat can have an agent of its own instead of the planning brief: --setup FILE (JSON) names who answers
and with what, for a program that keeps a chat of its own (the dashboard app does for its extensions):
  {brief, agent: {name, instructions, skills: [{path, name}], mode, fallback},
   servers: [{name, command: [...], call: [...], env: {...}, tools: [{name, title, description, input}]}],
   commands: "any" | "read", about}
brief stands in the place of the planning brief. The agent's skills load for this chat alone. Each server
is an MCP program the harness starts for it (grok and kimi call its tools from the shell, with `call`; antigravity
cannot have one, so a chat with servers fails there). about is kept and shown as it is. The model still
changes nothing in the repository: what it may change is what the servers let it. commands says which
commands it may run: any (the default), or read, only those its harness knows to change nothing, for an
agent whose instructions and skills somebody else wrote (forge_skillset.py says how each harness is held to it).

What forge itself is told besides its planning brief, while it is the one who answers, comes with --knows FILE (JSON):
  {text, servers}
text stands below the brief (the dashboard app says there which extensions it has, and how to suggest one), and servers are
tools servers as above, for what forge looks up by itself. A harness that takes none answers without them. A session is told
the text once, and again when it has changed. Neither says who answers: the chat stays forge's own, or the agent's who has it.

One talk can go from one to another and back: hand says who answers from then on. Whoever answers reads all that was
said, with whose answer each was. A harness that keeps sessions keeps one for each of them, so who answers again goes on
where they were and is sent only what was said meanwhile.

usage: forge run chat new --repo DIR [--repo DIR]... --model SPEC [--chat-dir DIR] [--setup FILE]
       forge run chat say CHAT_DIR --text-file FILE|- [--context-file FILE] [--image FILE]... [--read NAME=DIR]...
                          [--setup FILE] [--knows FILE] [--model SPEC] [--repo DIR]... [--detach] [--timeout S]
       forge run chat goal CHAT_DIR [--model SPEC] [--repo DIR]... [--detach] [--timeout S]
       forge run chat retry CHAT_DIR [--setup FILE] [--knows FILE] [--model SPEC] [--repo DIR]... [--detach] [--timeout S]
       forge run chat hand CHAT_DIR [--setup FILE]
       forge run chat show CHAT_DIR [--events N]
       forge run chat stop CHAT_DIR
       forge run chat list
       forge run chat rm CHAT_DIR

new   Makes a chat and prints it. Nothing is sent. --repo given more than once makes it a talk about a run that works in
      several repositories: the model is started in the first and reads them all.
say   Adds the user's message (FILE, or stdin with `-`) and has the model answer it. --model changes the
      chat's model from this message on. The answer is written by a process of its own, in the background.
      Without --detach, say waits for it and exits 0 when the model answered, 4 when it did not (the chat
      then holds an error message saying why). With --detach say prints the chat at once (state
      `replying`): the answer still comes when the terminal or the program that started it closes.
      --context-file is what the message is about, a JSON list of {title, text} (8 at most, 8,000 characters
      in all), and --image a picture that goes with it (4 at most, 5 MB each); the chat keeps both. --read is a folder
      outside the repositories that the message points at, by the name that it has there (`@shop/src`): the model may
      read it from then on.
      --setup takes the place of the chat's setup from this message on, --knows of what forge itself is told besides, and
      --repo, given for each one, that of its repositories: a talk about one can become one about several.
goal  Has the model draft, from the conversation, the goal forge's planner gets: it lands in the chat as a
      message of kind `goal`, and in <chat dir>/goal.md. `forge run plan --goal-file <chat dir>/goal.md`
      plans it.
retry Has the model do the last thing again after it failed or was stopped: answer the user's last message,
      or draft the goal. What failed leaves the chat; its files stay in turns/<n>.
hand  Says who answers from now on: who --setup names, or forge itself without it. Nothing is sent, and it is no message
      of the talk. Refused while an answer is on its way.
show  The chat. While the model works, turn.events holds what it did so far (its last N events, 30 by
      default, read the way forge-ui reads a transcript).
stop  Stops the model's answer, if one is on its way. What it wrote until then stays in the chat.
list  Every chat under <data home>/chats, newest first, without their messages.
rm    Removes a chat (stopping its answer first).

Each command prints one JSON object (list: {chats: [...]}). A chat is
  chat_dir, id, repo, repos ([], or those of a run in several, repo being the first: [{name, path}]), model,
  title (the first message's first line), made, updated (epoch seconds),
  about (the setup's, or null), hands (how often it was handed on), state: idle | replying | drafting,
  messages: [{n, role: user|assistant, kind, text, at, model?, context?, images?, reads?, steps?, seconds?,
              failure?, wrote?, asked?, by?}],
  turn: null, or {n, kind: reply|goal, model, started, events, steps, text}
  (text: what the model is writing now, '' while it does something else)
A message's steps are what the model did and said on the way to it, in that order: {kind, title, text, tool?, error?},
kind being tool (one of the setup's tools), read, search, command, edit, web or other, one line each, or say: what it
wrote before it went on, all of it, in text. So nothing that a model said goes from a chat as it says something else. Its
images are paths in the chat's folder.
by is who gave an answer: the about of the setup it was given with. An answer without it is forge's own.
A message's kind is `message`, `goal` (the drafted goal), `error` (the model gave no answer; the text says
why, in a sentence) or `stopped` (the user stopped it; wrote is what the model had written until then).
asked is `goal` on an error or a stop of a draft of the goal. An error's failure has what is known of it:
  {code, cause?, harness?, model?, reset_at?, hint?, words?, log?}
code is the exit code of forge-dispatch.sh, cause and hint are forge_infra.py's where a provider stopped
the call, reset_at is when its limit lifts, words is the line of the log that says why, log its last lines.

Exit codes: 0 ok | 2 usage, or a path that is not a chat | 3 refused: the model is already answering, the
repository says never-send, there is nothing to answer, or nothing failed | 4 the model gave no answer
(say, goal and retry without --detach).
"""
from __future__ import annotations

import argparse
import contextlib
import hashlib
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
import forge_failure  # noqa: E402
import forge_flock  # noqa: E402
import forge_posix  # noqa: E402
import forge_proc  # noqa: E402
import forge_repos  # noqa: E402
import forge_sandbox  # noqa: E402

ROOT = _SCRIPTS.parent
DISPATCH = _SCRIPTS / 'forge-dispatch.sh'
FRONT = _SCRIPTS / 'forge-run.py'
CHAT = 'chat.json'
WRAPPER = '"${@:2}"; rc=$?; printf "%s\\n" "$rc" > "$1.tmp" && mv -f "$1.tmp" "$1"; exit "$rc"'
MAX_TEXT = 32000             # characters in one message the user sends
MAX_ANSWER = 64000           # characters kept of one answer
MAX_SAID = 200000            # and of what was said on the way to it: past that, the oldest of it is a line each
MAX_MESSAGES = 400
HISTORY = 120000             # characters of conversation a prompt carries at most
EVENTS = 30
STEPS = 500                  # steps kept of one answer, the newest
STEP_TEXT = 200              # characters of one
MAX_SETUP = 1 << 20          # bytes of a setup
MAX_CONTEXT, MAX_ITEMS = 8000, 8            # characters and items of context one message carries
MAX_IMAGES, MAX_IMAGE = 4, 5 << 20          # pictures with one message, bytes of one
MAX_READS = 12               # folders outside the repositories that one message points at, and that one prompt opens
KEPT_SESSIONS = 4            # sessions a chat keeps, one for each who answered in it
SENT_IMAGES = 8              # pictures one prompt names: a new session gets the newest ones of the talk
IMAGE_KINDS = {b'\x89PNG': '.png', b'\xff\xd8\xff': '.jpg', b'GIF8': '.gif', b'RIFF': '.webp'}
REPLY_TIMEOUT, GOAL_TIMEOUT = 900, 600
PLANNING = 'FORGE_PLANNING_CHAT'      # read by `forge dash ext call` (dash/internal/cli/tools.go)
MEND_S = 2.0                 # how long an older chat's logs are read for what it lost
DEFAULT_EFFORT = 'medium'
_SPEC = re.compile(r'[A-Za-z0-9][A-Za-z0-9._@/+:-]{0,199}')

REPLY_BRIEF = """You are talking with someone who is about to start a forge run in {where}. forge turns a goal into a plan of small tasks that coding agents then do in parallel, each
checked by a reviewing model. Your part comes before that: help the user work out what the run should do.

- Read the repository whenever it helps: you can read files and run read-only commands. You cannot change
  anything, and you do not need to.
- Ask about what is unclear, suggest how to scope and split the work, and point out risks, code to reuse and
  how the result could be checked.
- Be concise and concrete. Markdown is fine. Do not write the implementation.
- When the user is ready, forge drafts the goal from this conversation and plans it: you do not need to
  write that goal unless they ask you to.
- A word of theirs that begins with @ is a path: in the repository, or in a folder that the message names below it."""

GOAL_BRIEF = """Below is a conversation about a forge run in {where}.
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


# What whoever answers is told where not all answers of the talk are theirs.
OTHERS = '\n\nSome answers in the conversation are another assistant\'s, one with tools of its own: each says whose it is.'

# A goal after such a talk: what they made is in the project, and a run finds it there by the path that the goal gives.
MADE = '\n\nWhere another assistant made something in this project that the run should build from, such as a board of its screens, name it by its path in the repository.'

MEANWHILE = """Since your last answer the user went on in this conversation with another assistant. This was said:

<conversation>
{talk}</conversation>

"""

# What a goal says of the folders outside the repositories that the talk pointed at.
READS_GOAL = """

The conversation points at folders outside of where the run works: {folders}.
The planner and the agents may read them and change nothing there. Where the goal needs one of them, name it by its
whole path and say what to look at in it."""


class Usage(Exception):
    """Exit 2."""


class Refused(Exception):
    """Exit 3."""

    def __init__(self, text, chat=None):
        super().__init__(text)
        self.chat = chat


# What a session that goes on is told when what forge knows besides its brief has changed.
KNOWS_AGAIN = """This is how it stands now, in the place of what you were told of it before:

{text}

"""

# A run in several repositories: what its briefs say besides.
SEVERAL_REPLY = """
- The run works in all of these repositories: each task of it changes one of them, one review reads the changes of
  all, and they land together. Read any of them, by the paths above, and call each by its name. Say what has to change
  in which one, and what they have to agree on, such as an interface that one offers and another calls."""
SEVERAL_GOAL = """

The run works in several repositories, {names}, and each of its tasks changes one of them. Say in the goal, by
these names, what is to change in which one, and what they have to agree on, such as an interface that one offers and
another calls."""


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


def write_chat(folder: Path, chat: dict, updated=None) -> None:
    chat['updated'] = updated or int(time.time())
    tmp = folder / (CHAT + '.tmp')
    tmp.write_text(json.dumps(chat, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    forge_posix.replace(tmp, folder / CHAT)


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
        with forge_posix.open_read(path, encoding='utf-8', errors='replace') as handle:
            return handle.read(cap)
    except OSError:
        return None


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


def text_field(data: dict, key: str, what: str, limit: int, required=False, flag='--setup') -> str:
    value = data.get(key)
    if value is None and not required:
        return ''
    if not isinstance(value, str) or (required and not value.strip()) or len(value) > limit:
        raise Usage(f'{flag}: {what} is a text of at most {limit} characters')
    return value


def object_in(value, flag: str, fields: set) -> dict:
    """The JSON object in a flag's file, with no other fields than these."""
    try:
        with open(value, 'rb') as handle:
            raw = handle.read(MAX_SETUP + 1)
        data = json.loads(raw.decode('utf-8'))
    except (OSError, ValueError) as error:
        raise Usage(f'{flag} {value} could not be read: {getattr(error, "strerror", None) or error}') from None
    if len(raw) > MAX_SETUP or not isinstance(data, dict):
        raise Usage(f'{flag} {value} is a JSON object of at most {MAX_SETUP >> 20} MB')
    unknown = sorted(set(data) - fields)
    if unknown:
        raise Usage(f'{flag}: unknown field: {", ".join(unknown)}')
    return data


def servers_of(data: dict, flag: str) -> list:
    servers = data.get('servers') or []
    if not isinstance(servers, list) or len(servers) > 4:
        raise Usage(f'{flag}: servers is a list of at most 4')
    from forge_skillset import server_problem
    for server in servers:
        problem = server_problem(server)
        if problem:
            raise Usage(f'{flag}: servers: {problem}')
    return servers


def knows_of(value) -> dict:
    """What forge itself is told besides its brief, and what it can look things up with, checked: --knows's file."""
    data = object_in(value, '--knows', {'text', 'servers'})
    return {'text': text_field(data, 'text', 'text', 32000, flag='--knows').strip(), 'servers': servers_of(data, '--knows')}


def setup_of(value) -> dict:
    """Who answers a chat and with what, checked: --setup's file."""
    data = object_in(value, '--setup', {'brief', 'agent', 'servers', 'commands', 'about'})
    out = {'brief': text_field(data, 'brief', 'brief', 32000), 'about': data.get('about')}
    if out['about'] is not None and (not isinstance(out['about'], dict) or len(json.dumps(out['about'])) > 8192):
        raise Usage('--setup: about is a JSON object of at most 8 KB')
    agent = data.get('agent')
    if agent is not None:
        if not isinstance(agent, dict):
            raise Usage('--setup: agent is an object')
        mode, fallback = agent.get('mode') or 'isolated', agent.get('fallback') or 'additive'
        if mode not in ('isolated', 'additive') or fallback not in ('refuse', 'additive'):
            raise Usage('--setup: the agent\'s mode is isolated or additive, and its fallback refuse or additive')
        skills = agent.get('skills') or []
        if not isinstance(skills, list) or len(skills) > 32 or not all(
                isinstance(s, dict) and isinstance(s.get('path'), str) for s in skills):
            raise Usage('--setup: the agent\'s skills are a list of {path, name}')
        kept = []
        for skill in skills:
            folder = Path(skill['path']).expanduser()
            if not folder.is_absolute() or not (folder / 'SKILL.md').is_file():
                raise Usage(f'--setup: {folder} is not a skill folder: it has no SKILL.md, or the path is not absolute')
            name = skill.get('name') or folder.name
            if not isinstance(name, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,63}', name):
                raise Usage(f'--setup: the skill name {name!r} is not one')
            kept.append({'path': str(folder), 'name': name})
        out['agent'] = {'name': text_field(agent, 'name', "the agent's name", 80, required=True), 'mode': mode, 'fallback': fallback,
                        'instructions': text_field(agent, 'instructions', "the agent's instructions", 64 << 10), 'skills': kept}
    out['servers'] = servers_of(data, '--setup')
    out['commands'] = data.get('commands') or 'any'
    if out['commands'] not in ('any', 'read'):
        raise Usage('--setup: commands is any or read')
    return out


def own_knows(chat: dict) -> dict:
    """What forge is told besides its brief in this chat: {} while another one answers in it."""
    return chat.get('knows') or {} if is_forge(chat) else {}


def servers_in(chat: dict) -> list:
    """The tools servers of whoever answers now."""
    return (chat.get('setup') or {}).get('servers') or own_knows(chat).get('servers') or []


def agent_spec(chat: dict, continued: bool) -> dict | None:
    """What forge-dispatch.sh --agent-spec gets for one turn, or None when forge answers and has no tools besides."""
    setup = chat.get('setup') or {}
    agent, servers, commands = setup.get('agent'), servers_in(chat), setup.get('commands') or 'any'
    if not agent and not servers and commands == 'any':
        return None
    if agent:
        from forge_skills import content_hash
        skills = []
        for skill in agent['skills']:
            digest = content_hash(skill['path'])[0]
            skills.append({'name': skill['name'], 'id': f'{skill["name"]}#{digest}', 'path': skill['path'], 'hash': digest})
        agent = dict(agent, skills=skills)
    return {'version': 1, 'task': None, 'role': 'side', 'agent': agent, 'agent_from': 'chat', 'force': [], 'force_missing': [],
            'block': [], 'servers': servers, 'commands': commands, 'continued': continued,
            # What forge only looks things up with is no reason to refuse a harness that takes no servers.
            'without_servers': not setup.get('servers')}


def setup_digest(setup: dict) -> str | None:
    """What a session has been told once and for all: the brief, the agent and its skills. A session goes on
    only while this stays the same; its tools are given again with each turn."""
    agent = setup.get('agent')
    if not agent and not setup.get('brief'):
        return None
    from forge_skills import content_hash
    told = [setup.get('brief'), agent and [agent['name'], agent['instructions'], agent['mode'],
                                           [[s['name'], content_hash(s['path'])[0]] for s in agent['skills']]]]
    return hashlib.sha256(json.dumps(told, sort_keys=True).encode('utf-8')).hexdigest()[:16]


def is_forge(chat: dict) -> bool:
    """Whether forge itself answers now."""
    setup = chat.get('setup') or {}
    return not (setup.get('agent') or setup.get('brief'))


def told_of(chat: dict) -> str | None:
    """What stands for the text that forge is told besides its brief: a session keeps which one it was told."""
    text = own_knows(chat).get('text')
    return hashlib.sha256(text.encode('utf-8')).hexdigest()[:16] if text else None


def context_of(value) -> list:
    """What a message is about: --context-file's JSON list, checked."""
    if not value:
        return []
    try:
        data = json.loads(Path(value).read_text(encoding='utf-8'))
    except (OSError, ValueError) as error:
        raise Usage(f'--context-file {value} could not be read: {getattr(error, "strerror", None) or error}') from None
    if not isinstance(data, list) or len(data) > MAX_ITEMS or not all(
            isinstance(i, dict) and isinstance(i.get('title'), str) and i['title'].strip() and len(i['title']) <= 200
            and isinstance(i.get('text', ''), str) for i in data):
        raise Usage(f'--context-file is a JSON list of at most {MAX_ITEMS} {{title, text}}')
    if sum(len(i.get('text', '')) for i in data) > MAX_CONTEXT:
        raise Usage(f'the context is over {MAX_CONTEXT} characters')
    kept = ('title', 'text', 'icon')
    return [{k: i[k] for k in kept if isinstance(i.get(k), str) and i[k]} for i in data]


def images_of(values) -> list:
    """The pictures of a message: [(file, extension)], told by their first bytes."""
    values = values or []
    if len(values) > MAX_IMAGES:
        raise Usage(f'a message takes at most {MAX_IMAGES} pictures')
    out = []
    for value in values:
        path = Path(value).expanduser()
        try:
            size = path.stat().st_size
            with open(path, 'rb') as handle:
                head = handle.read(16)
        except OSError as error:
            raise Usage(f'--image {value} could not be read: {error.strerror or error}') from None
        kind = next((ext for magic, ext in IMAGE_KINDS.items() if head.startswith(magic)), None)
        if kind == '.webp' and head[8:12] != b'WEBP':
            kind = None
        if kind is None:
            raise Usage(f'--image {value} is not a PNG, JPEG, WebP or GIF picture')
        if size > MAX_IMAGE:
            raise Usage(f'--image {value} is over {MAX_IMAGE >> 20} MB')
        out.append((path, kind))
    return out


def reads_of(values) -> list:
    """The folders outside the repositories that a message points at, [{name, path}], from --read NAME=DIR: name is what the
    message calls it."""
    values = values or []
    if len(values) > MAX_READS:
        raise Usage(f'a message points at no more than {MAX_READS} other folders')
    out = []
    for value in values:
        name, _, folder = value.partition('=')
        path = Path(folder).expanduser()
        if not name.strip() or len(name) > 200 or not folder:
            raise Usage(f'--read {value} is not NAME=DIR')
        if not path.is_dir():
            raise Usage(f'--read {folder} is not a directory')
        out.append(dict(name=name, path=str(path.resolve())))
    return out


def reads_in(chat: dict) -> list:
    """Those of the whole talk, the newest first, without what is in one of its repositories or is not there any more."""
    repos = [Path(path) for path in ([repo['path'] for repo in chat.get('repos') or []] or [chat.get('repo')]) if path]
    out = {}
    for m in reversed(chat.get('messages', [])):
        for read in m.get('reads') or []:
            path = Path(read['path'])
            if read['path'] not in out and path.is_dir() and not any(path == repo or repo in path.parents for repo in repos):
                out[read['path']] = read
    return list(out.values())[:MAX_READS]


def repos_of(folders) -> list:
    """The repositories of a chat, [{name, path}], from what --repo names. More than one has to be such that a run can work in
    them; a chat about one takes any folder."""
    found = []
    for folder in folders:
        path = Path(folder).expanduser()
        if not path.is_dir():
            raise Usage(f'--repo {folder} is not a directory')
        found.append(path.resolve())
    if len(found) == 1:
        return [dict(name=found[0].name, path=str(found[0]))]
    try:
        return [dict(name=name, path=path) for name, path in forge_repos.choose(found)[0]]
    except forge_repos.Refused as error:
        raise Usage(str(error)) from None


def set_repos(chat: dict, repos: list) -> None:
    chat['repo'] = repos[0]['path']
    if len(repos) > 1:
        chat['repos'] = repos
    else:
        chat.pop('repos', None)


def where_of(chat: dict, gap=' ') -> str:
    """Where the run is to work, as the briefs name it."""
    repos = chat.get('repos')
    if not repos:
        return f'the repository at {chat.get("repo")}, your{gap}working directory'
    return 'several repositories:\n' + '\n'.join(f'- `{repo["name"]}` at {repo["path"]}' for repo in repos) + \
        f'\n`{repos[0]["name"]}` is your working directory'


def never_send(repo) -> bool:
    try:
        from forge_decide.providers import privacy_floor
        return bool(privacy_floor(repo))
    except Exception:   # noqa: BLE001 -- an unreadable decide.json is the provider's business, not the chat's
        return False


# --- the chat as show prints it ------------------------------------------------------------------------

def mended(folder: Path, chat: dict) -> dict:
    """The chats of an earlier forge lack something, and get it once: not while a turn is on, which that forge may have begun.
    Under the lock. v 1 has only the first line of what a model said on the way to an answer: the logs have all of it. v 2 does
    not say who gave an answer: in those chats it was the same one all the time."""
    if chat.get('v') not in (1, 2) or chat.get('turn'):
        return chat
    if chat['v'] == 1:
        mend_said(folder, chat)
    by = answers(chat)
    for message in chat['messages'] if by else ():
        if message.get('role') == 'assistant':
            message.setdefault('by', by)
    chat['v'] = 3
    write_chat(folder, chat, chat.get('updated'))
    return chat


def mend_said(folder: Path, chat: dict) -> None:
    roots, turns = roots_of(chat.get('repos') or chat.get('repo'), folder), folder / 'turns'
    newest = sorted((int(p.name) for p in turns.iterdir() if p.name.isdigit()), reverse=True) if turns.is_dir() else []
    until, said = time.monotonic() + MEND_S, {}

    def said_by(n):
        if n not in said and time.monotonic() < until:
            said[n] = [said_in(event) for event in transcript(turns / str(n) / 'side.log') if said_in(event)]
        return said.get(n, [])

    for message in reversed(chat['messages']):
        says = [step for step in message.get('steps') or [] if step.get('kind') == 'say']
        lines = [step['text'] for step in says]
        for i, n in enumerate(newest if says else ()):
            texts = said_by(n)
            at = next((at for at in reversed(range(len(texts))) if [line_of(text, roots) for text in texts[at:at + len(says)]] == lines), None)
            if at is not None:
                for step, text in zip(says, texts[at:]):
                    step['text'] = text
                newest = newest[i + 1:]
                break


def settle(folder: Path, chat: dict) -> dict:
    """A turn whose process is gone with no answer written ends with an error message. Under the lock."""
    turn = chat.get('turn')
    if not isinstance(turn, dict):
        chat['turn'] = None
        return chat
    if turn.get('pid') is None:
        # say is starting it: a few seconds' grace, then it is lost
        if time.time() - (turn.get('started') or 0) < 30:
            return chat
    elif forge_proc.record_runs(turn, group=True):
        return chat
    steps = work_of(all_of(folder / 'turns' / str(turn.get('n')) / 'side.log'), turn, chat, folder)['steps']
    failure = forge_failure.of_gone('The answer was cut off: its process is gone.')
    add_message(chat, 'assistant', 'error', failure.pop('text'), turn.get('model'), steps=steps, failure=failure,
                asked=asked_of(turn))
    chat['turn'] = None
    write_chat(folder, chat)
    return chat


def describe(folder: Path, chat: dict, events=EVENTS) -> dict:
    setup = chat.get('setup') or {}
    out = dict(chat_dir=str(folder), id=folder.name, repo=chat.get('repo'), repos=chat.get('repos') or [], model=chat.get('model'),
               title=chat.get('title'), made=chat.get('made'), updated=chat.get('updated'), about=setup.get('about'),
               began=began(chat), hands=chat.get('hands', 0), state='idle', messages=chat.get('messages', []), turn=None)
    turn = chat.get('turn')
    if isinstance(turn, dict):
        out['state'] = 'drafting' if turn.get('kind') == 'goal' else 'replying'
        log = folder / 'turns' / str(turn.get('n')) / 'side.log'
        seen = transcript(log) if events > 0 else []
        text, before = writing(log, seen) if events > 0 else ('', [])
        out['turn'] = dict(n=turn.get('n'), kind=turn.get('kind'), model=turn.get('model'),
                           started=turn.get('started'), events=seen[-events:] if events > 0 else [],
                           steps=steps_of(before, servers_in(chat), chat.get('repos') or chat.get('repo'), folder), text=text)
    return out


def writing(log: Path, events: list) -> tuple:
    """What the model is writing now, and the events before it: the text block claude or openclaude streams (--stream), else
    the last thing it said, until something comes after it."""
    partial = partial_text(log)
    if partial is not None:
        return partial[:MAX_ANSWER], events
    for i in reversed(range(len(events))):
        if said_in(events[i]):
            return events[i]['text'][:MAX_ANSWER], events[:i]
        if events[i].get('kind') != 'result':       # which only says that it ended
            break
    return '', events


def all_of(log: Path) -> list:
    """The events of a turn that gave no answer, the words that the model was writing as it ended with them."""
    events, partial = transcript(log), partial_text(log)
    return [*events, dict(kind='message', text=partial)] if partial else events


def said_in(event: dict) -> str:
    """What the model said, if that is what the event is."""
    return (event.get('text') or '').strip() if event.get('kind') == 'message' else ''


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
    """The turn's events, read by forge-ui's transcript reader when it is there; else none. What the harness wrote in the
    model's place, to say why no answer came, is not among them: the failure says it."""
    if not log.is_file():
        return []
    reader = ROOT / 'ui' / 'forge_ui' / 'transcripts.py'
    try:
        spec = importlib.util.spec_from_file_location('forge_chat_transcripts', reader)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module.TEXT_CAP = MAX_ANSWER        # what was said on the way is as whole here as an answer
        events = module.transcript(log, harness=None, running=True)
    except Exception:   # noqa: BLE001 -- a view: a log it cannot read shows nothing
        return []
    if isinstance(events, dict):
        events = events.get('events') or []
    events = [event for event in events if isinstance(event, dict)] if isinstance(events, list) else []
    end = next((event for event in reversed(events) if event.get('kind') == 'result'), {})
    if end.get('error') and end.get('same'):
        del events[max(i for i, event in enumerate(events) if event.get('kind') == 'message')]
    return events


_KINDS = {
    'read': ('read', 'read_file', 'view', 'view_file', 'open_file'),
    'search': ('grep', 'glob', 'ls', 'list', 'list_dir', 'search', 'codebase_search', 'grep_search', 'file_search'),
    'web': ('webfetch', 'websearch', 'web_fetch', 'web_search'),
}
_QUIET = frozenset(('todowrite', 'todo', 'todo_write', 'update_plan', 'toolsearch', 'exitplanmode'))
_SHELL_CALL = re.compile(r'\bext call ([A-Za-z0-9_.-]+)')


def steps_of(events: list, servers: list, repo, folder, answer='') -> list:
    """What the model did on the way to an answer, one short line each, whatever the harness calls it, and what it said in
    between, word for word. The answer itself stands below them. A path is told from the top of its repository; with
    several of them (`repo` is then the chat's repos), after the repository's name."""
    own = {t['name']: t for server in servers for t in server.get('tools') or []}
    out, roots = [], roots_of(repo, folder)

    def add(kind, title, text='', event=None, **more):
        step = dict(kind=kind, title=title, text=line_of(text, roots), **more)
        if event and event.get('error'):
            step['error'] = True
        if event and event.get('running'):
            step['running'] = True
        out.append(step)

    for event in on_the_way(events, answer):
        kind, name = event.get('kind'), str(event.get('tool') or '')
        if said_in(event):
            out.append(dict(kind='say', title='', text=said_in(event)))
        elif kind == 'command':
            called = _SHELL_CALL.search(event.get('command') or '')
            if called and called.group(1) in own:
                add('tool', own[called.group(1)].get('title') or called.group(1), '', event, tool=called.group(1))
            else:
                add('command', 'Ran', event.get('command'), event)
        elif kind == 'edit':
            add('edit', 'Edited', ', '.join(event.get('files') or []) or event.get('input'), event)
        elif kind == 'tool':
            mine = next((n for n in own if name == n or name.endswith(('_' + n, '.' + n, '/' + n))), None)
            if mine:
                add('tool', own[mine].get('title') or mine, brief_input(event.get('input')), event, tool=mine)
                continue
            plain = name.lower()
            if plain in _QUIET:
                continue
            found = next((k for k, names in _KINDS.items() if plain in names), 'other')
            title = {'read': 'Read', 'search': 'Searched', 'web': 'Looked up'}.get(found, name)
            add(found, title, event.get('target') or brief_input(event.get('input')), event)
        elif kind == 'error':
            add('other', 'Error', event.get('text'), dict(event, error=True))
    return kept_of(out)


def roots_of(repo, folder) -> dict:
    """What a path in a step is told from, and how: the chat's folder, and its repository or repositories."""
    return {str(folder): '', **({one['path']: one['name'] + '/' for one in repo} if isinstance(repo, list) else {str(repo or ''): ''})}


def line_of(text, roots=None) -> str:
    """The first line of a text, a short one, with the folders in roots told by their names."""
    line = next((part.strip() for part in str(text or '').splitlines() if part.strip()), '')
    for root, short in (roots or {}).items():
        for end in {os.sep, '/'} if root else ():       # on Windows an agent may write either
            line = line.replace(root + end, short)
    return line[:STEP_TEXT] + ('…' if len(line) > STEP_TEXT else '')


def on_the_way(events: list, answer: str) -> list:
    """The events without those in which the model wrote the answer itself. opencode and pi may have written it in several
    pieces, and of a long one the transcript keeps the two ends."""
    out, left = list(events), answer.strip()
    for i in reversed(range(len(events))):
        said = said_in(events[i])
        if not said:
            continue
        begins = said.split('\n… ', 1)[0] if events[i].get('text_cut') else said
        at = left.rfind(begins)
        if at < 0 or not (events[i].get('text_cut') or left.endswith(begins)):
            break
        del out[i]
        left = left[:at].rstrip()
        if not left:
            break
    return out


def kept_of(steps: list) -> list:
    """The steps that a chat keeps of an answer: the newest of what was done, and all that was said."""
    did, said, out = 0, 0, []
    for step in reversed(steps):
        if step['kind'] == 'say':
            said += len(step['text'])
            out.append(step if said <= MAX_SAID else dict(step, text=line_of(step['text'])))
        elif did < STEPS:
            did += 1
            out.append(step)
    return out[::-1]


def brief_input(value) -> str:
    """A tool call's input on one line: its short values by name."""
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            return value
    if not isinstance(value, dict):
        return '' if value is None else json.dumps(value, ensure_ascii=False)
    parts = []
    for key, item in value.items():
        if isinstance(item, (dict, list)):
            parts.append(f'{key}: {len(item)} item{"s" if len(item) != 1 else ""}')
        elif item is not None:
            text = ' '.join((item if isinstance(item, str) else json.dumps(item)).split())
            parts.append(f'{key}: {text[:80]}{"…" if len(text) > 80 else ""}')
    return ', '.join(parts)


def answers(chat: dict) -> dict | None:
    """Who answers a chat: what its setup says of itself (about), or the name of its agent. None is forge itself."""
    setup = chat.get('setup') or {}
    return setup.get('about') or ({'title': setup['agent']['name']} if setup.get('agent') else None)


def began(chat: dict) -> dict | None:
    """Who answered a chat first, which is where it came from when another has it now."""
    first = next((m for m in chat.get('messages') or [] if m.get('role') == 'assistant'), None)
    # One of an earlier forge names nobody in its answers, and nobody could hand it on.
    return first.get('by') if first and chat.get('v', 1) > 2 else answers(chat)


def name_of(by: dict | None) -> str:
    """How a model is told whose answer one is."""
    title = (by.get('name') or by.get('title')) if by else 'forge'
    return re.sub(r'[\s\[\]]+', ' ', title).strip()[:80] or 'another' if isinstance(title, str) else 'another'


def add_message(chat: dict, role: str, kind: str, text: str, model=None, **more) -> dict:
    messages = chat.setdefault('messages', [])
    message = dict(n=(messages[-1]['n'] + 1) if messages else 1, role=role, kind=kind, text=text, at=int(time.time()),
                   **{k: v for k, v in more.items() if v})
    if model:
        message['model'] = model
    if role == 'assistant' and answers(chat):
        message['by'] = answers(chat)
    messages.append(message)
    if not chat.get('title') and role == 'user':
        line = next((l.strip().lstrip('#').strip() for l in text.splitlines() if l.strip()), '')
        chat['title'] = line[:80] + ('…' if len(line) > 80 else '')
    return message


# --- the prompt ------------------------------------------------------------------------------------------

def words_of(m: dict) -> str:
    """What was said in a message, as the user reads it: what the model said on the way to its answer, and the answer, or how
    far it came with it. Of a goal it is the draft alone. '' for an answer that broke off before its first word."""
    kind = m.get('kind')
    says = [] if kind == 'goal' else [step.get('text') for step in m.get('steps') or [] if step.get('kind') == 'say']
    last = m.get('wrote') if kind == 'stopped' else m.get('text') if kind in ('message', 'goal') else ''
    return '\n\n'.join(text.strip() for text in [*says, last] if isinstance(text, str) and text.strip())


def message_text(m: dict, pictures=None) -> str:
    """A message as the model reads it: its words, what it is about, and where its pictures are."""
    parts = [words_of(m)]
    if m.get('context'):
        items = ''.join(f'<item title={json.dumps(i["title"], ensure_ascii=False)}>\n{i.get("text", "").strip()}\n</item>\n'
                        for i in m['context'])
        parts.append(f'<context>\n{items}</context>')
    if m.get('images') and pictures:
        paths = [pictures[i] for i in m['images'] if i in pictures]
        if paths:
            parts.append('Pictures with this message (look at each one):\n' + '\n'.join(f'- {p}' for p in paths))
    if m.get('reads'):
        parts.append('Folders that this message points at, for you to read:\n' + '\n'.join(f'- `{r["name"]}` is {r["path"]}' for r in m['reads']))
    return '\n\n'.join(parts)


def pictures_of(folder: Path, turn_dir: Path, messages: list) -> dict:
    """The newest pictures of messages, put in the turn's own folder, the one place every harness may read:
    {its path in the chat: its path there}."""
    out = {}
    for name in [i for m in reversed(messages) for i in reversed(m.get('images') or [])][:SENT_IMAGES]:
        source = folder / name
        if source.parent == turn_dir:
            out[name] = source
            continue
        at = turn_dir / f'{source.parent.name}-{source.name}'
        with contextlib.suppress(FileExistsError, OSError):
            shutil.copyfile(source, at)
        if at.is_file():
            out[name] = at
    return out


def conversation(messages: list, limit=HISTORY, pictures=None, me=None) -> str:
    """The messages as the model reads them: the first one, and the newest that fit in limit characters. An answer that is not
    the model's own, me being who it is now, says whose it is."""
    said = [m for m in messages if words_of(m)]

    def block(m):
        what = {'goal': ' (a draft of the goal)', 'stopped': ' (the user stopped it here)', 'error': ' (it broke off here)'}.get(m['kind'], '')
        whose = '' if m.get('by') == me else f': {name_of(m.get("by"))}'
        who = 'user' if m['role'] == 'user' else f'assistant{whose}{what}'
        return f'[{who}]\n{message_text(m, pictures)}\n'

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


def prompt_of(kind: str, chat: dict, pictures=None) -> str:
    own, several = (chat.get('setup') or {}).get('brief'), bool(chat.get('repos'))
    brief = own if own and kind != 'goal' else (GOAL_BRIEF if kind == 'goal' else REPLY_BRIEF).format(where=where_of(chat, ' ' if kind == 'goal' else '\n'))
    if kind == 'goal':
        brief += goal_of_several(chat) + goal_with_reads(chat) + goal_with_made(chat)
    elif not own:
        brief += SEVERAL_REPLY if several else ''
        told = own_knows(chat).get('text')
        brief += f'\n\n{told}' if told else ''
    me = answers(chat)
    if any(by_another(m, me) for m in chat.get('messages', [])):
        brief += OTHERS
    talk = conversation(chat.get('messages', []), pictures=pictures, me=me)
    ask = ('Write the goal now.' if kind == 'goal' else "Answer the user's last message.")
    return f'{brief}\n\n<conversation>\n{talk}</conversation>\n\n{ask}\n'


def by_another(m: dict, me: dict | None) -> bool:
    return m.get('role') != 'user' and m.get('by') != me


def goal_of_several(chat: dict) -> str:
    return SEVERAL_GOAL.format(names=', '.join(f'`{repo["name"]}`' for repo in chat['repos'])) if chat.get('repos') else ''


def goal_with_reads(chat: dict) -> str:
    reads = reads_in(chat)
    return READS_GOAL.format(folders=', '.join(f'`{read["name"]}` at {read["path"]}' for read in reads)) if reads else ''


def goal_with_made(chat: dict) -> str:
    me = answers(chat)
    return MADE if any(by_another(m, me) for m in chat.get('messages', [])) else ''


def said_after(chat: dict, through: int) -> list:
    """The messages a continued session has not seen: those after message `through`."""
    return [m for m in chat.get('messages', []) if words_of(m) and isinstance(m.get('n'), int) and m['n'] > through]


def continued_prompt(kind: str, chat: dict, through: int, pictures=None, told=None) -> str | None:
    """The prompt of a turn that continues the model's session: only what is new. None when there is
    nothing new to say and the turn is not a goal (the fresh prompt is sent instead). told is what the session
    was told besides the brief (told_of)."""
    new, me = said_after(chat, through), answers(chat)
    theirs = max((i + 1 for i, m in enumerate(new) if by_another(m, me)), default=0)
    before = MEANWHILE.format(talk=conversation(new[:theirs], pictures=pictures, me=me)) if theirs else ''
    new = new[theirs:]
    broke = {'stopped': 'You were stopped after you wrote this:', 'error': 'Your answer broke off after you wrote this:'}
    if any(m['role'] != 'user' and m['kind'] not in broke for m in new):
        return None             # an answer the session did not write: start again with the whole talk
    if kind != 'goal' and not any(m['role'] == 'user' for m in new):
        return None
    text = '\n\n'.join(f'({broke[m["kind"]]})\n{words_of(m)}' if m['kind'] in broke else message_text(m, pictures) for m in new)
    if kind == 'goal':
        ask = GOAL_AGAIN + goal_of_several(chat) + goal_with_reads(chat) + goal_with_made(chat)
        return before + (f'{text}\n\n{ask}\n' if text else f'{ask}\n')
    if text and told_of(chat) and told_of(chat) != told:
        before = KNOWS_AGAIN.format(text=own_knows(chat)['text']) + before
    return f'{before}{text}\n' if text else None


def session_of(chat: dict, spec: str):
    """The model's session the next turn continues: (id, through, what it knows of: told_of), or None. It has to be one that was told the same: the agent,
    its skills and its brief are told only once, and so are the repositories."""
    told = setup_digest(chat.get('setup') or {})
    session = next((s for s in sessions(chat) if s.get('setup') == told), None)
    if not session or session.get('model') != spec or session.get('repos') != places(chat):
        return None
    sid, through = session.get('id'), session.get('through')
    if not isinstance(sid, str) or not re.fullmatch(r'[A-Za-z0-9-]{8,128}', sid) or not isinstance(through, int):
        return None
    return sid, through, session.get('knows')


def sessions(chat: dict) -> list:
    """The session of the last answer, and those of the others who answered in this chat, the newest first."""
    return [s for s in [chat.get('session'), *(chat.get('sessions') or [])] if isinstance(s, dict)]


def keep_session(chat: dict, told: str | None, session: dict | None) -> None:
    """Keeps the session of an answer just given, or that it has none, and the others for when they answer again."""
    others = [s for s in sessions(chat) if s.get('setup') != told]
    chat.pop('session', None)
    chat.pop('sessions', None)
    if session:
        chat['session'] = session
    if others:
        chat['sessions'] = others[:KEPT_SESSIONS - 1]


def places(chat: dict) -> list | None:
    """The folders of a chat about several repositories: what a session was told of them."""
    return [repo['path'] for repo in chat.get('repos') or []] or None


def clean_goal(text: str) -> str:
    text = text.strip()
    fenced = re.fullmatch(r'```[A-Za-z]*\n(.*?)\n```', text, re.S)
    return (fenced.group(1) if fenced else text).strip() + '\n'


# --- a turn --------------------------------------------------------------------------------------------

def asked_of(turn: dict) -> str | None:
    """What a turn was to give when it was not an answer: a message that says it failed keeps it, for retry."""
    return 'goal' if turn.get('kind') == 'goal' else None


def work_of(events: list, turn: dict, chat: dict, folder: Path, answer='') -> dict:
    """What the model did and said in a turn before its answer, and how long it all took."""
    return dict(steps=steps_of(events, servers_in(chat), chat.get('repos') or chat.get('repo'), folder, answer),
                seconds=max(0, int(time.time()) - int(turn.get('started') or time.time())))


def run_turn(folder: Path, n: int) -> int:
    """Dispatch turn n and write its answer into the chat. 0 when the model answered."""
    with locked(folder):
        chat = read_chat(folder)
        turn = chat.get('turn')
        if not isinstance(turn, dict) or turn.get('n') != n:
            return 3
    kind, spec, repos = turn.get('kind'), turn.get('model'), [repo['path'] for repo in chat.get('repos') or []] or [chat.get('repo')]
    turn_dir = folder / 'turns' / str(n)
    turn_dir.mkdir(parents=True, exist_ok=True)
    limit = int(turn.get('timeout') or (GOAL_TIMEOUT if kind == 'goal' else REPLY_TIMEOUT))
    repos += [read['path'] for read in reads_in(chat)]
    setup = chat.get('setup') or {}
    session = session_of(chat, spec)
    new = pictures_of(folder, turn_dir, said_after(chat, session[1])) if session else {}
    again = continued_prompt(kind, chat, session[1], new, session[2]) if session else None
    code = None
    if again is not None:
        (turn_dir / 'prompt.txt').write_text(again, encoding='utf-8')
        code = dispatch(turn_dir, spec, repos, limit, session[0], agent_spec(chat, True), new.values(), is_forge(chat))
        if code == 9:
            # The harness could not continue the session: the whole talk goes to a new one.
            with open(turn_dir / 'dispatch.log', 'ab') as log:
                log.write(b'forge run chat: the session was not continued; sending the whole conversation\n')
            code = None
    # A draft of the goal is not told of it, so a session that began with one is told at the next message.
    knows = told_of(chat) if kind != 'goal' else session[2] if session and code is not None else None
    if code is None:
        every = pictures_of(folder, turn_dir, chat.get('messages', []))
        (turn_dir / 'prompt.txt').write_text(prompt_of(kind, chat, every), encoding='utf-8')
        code = dispatch(turn_dir, spec, repos, limit, None, agent_spec(chat, False), every.values(), is_forge(chat))
    answer = (read_text(turn_dir / 'side.last', MAX_ANSWER * 4) or '').strip()
    sid = (read_text(turn_dir / 'side.session', 256) or '').strip()
    answered = code == 0 and bool(answer)
    did = work_of(transcript(turn_dir / 'side.log') if answered else all_of(turn_dir / 'side.log'), turn, chat, folder, answer if answered else '')
    with locked(folder):
        chat = read_chat(folder)
        now = chat.get('turn')
        if not isinstance(now, dict) or now.get('n') != n:
            return 3        # stopped meanwhile: stop wrote what happened
        if answered:
            text = answer[:MAX_ANSWER]
            if kind == 'goal':
                text = clean_goal(text)
                (folder / 'goal.md').write_text(text, encoding='utf-8')
            said = add_message(chat, 'assistant', 'goal' if kind == 'goal' else 'message', text, spec, **did)
            # The next turn on this model continues this session, from the message after this answer.
            told, where = setup_digest(setup), places(chat)
            keep_session(chat, told, dict(id=sid, model=spec, through=said['n'], **({'setup': told} if told else {}),
                                          **({'repos': where} if where else {}), **({'knows': knows} if knows else {})) if sid else None)
            result = 0
        else:
            failure = forge_failure.of_call(turn_dir, 'side', code if code else 8, read_text(turn_dir / 'dispatch.log') or '', spec, limit)
            add_message(chat, 'assistant', 'error', failure.pop('text'), spec, failure=failure, asked=asked_of(turn), **did)
            result = 4
        chat['turn'] = None
        write_chat(folder, chat)
    return result


def dispatch(turn_dir: Path, spec: str, repos, limit: int, session, agent=None, images=(), forge=False) -> int:
    """One side dispatch of turn_dir/prompt.txt, in the first of the repositories; session continues that harness session, agent is
    who answers and with which tools (agent_spec), and images are pictures to attach. forge says that forge itself answers: the app
    then refuses it the changes that an extension's own AI would make (PLANNING). Its exit code."""
    more = ['--continue-session', session] if session else []
    for repo in repos[1:]:
        more += ['--also', str(repo)]
    if agent:
        file = turn_dir / 'agent.json'
        file.write_text(json.dumps(agent, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
        more += ['--agent-spec', str(file)]
    for image in images:
        more += ['--image', str(image)]
    argv = forge_proc.bash_cmd(DISPATCH, 'side', spec, '--repo', str(repos[0]), '--run-dir', str(turn_dir),
                               '--prompt-file', str(turn_dir / 'prompt.txt'), '--timeout', str(limit), '--stream', *more)
    env = forge_proc.ending_with_this()
    env.pop(PLANNING, None)
    if forge:
        env[PLANNING] = '1'
    with open(turn_dir / 'dispatch.log', 'ab') as log:
        try:
            return subprocess.run(forge_proc.held(argv), stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                                  cwd=str(turn_dir), env=env, timeout=limit + 60).returncode
        except subprocess.TimeoutExpired:
            return 7
        except OSError as error:
            log.write(f'{error}\n'.encode())
            return 4


def take_back(chat: dict) -> str:
    """Takes the answers that failed or were stopped off the end of the talk, and says what they were to be."""
    messages, failed = chat['messages'], []
    while messages and messages[-1].get('kind') in ('error', 'stopped'):
        failed.append(messages.pop())
    if not failed:
        return ''
    return 'goal' if failed[0].get('asked') == 'goal' else 'reply'


def begin(folder: Path, kind: str | None, text: str | None, model, detach: bool, timeout, context=(), images=(), setup=None,
          repos=None, reads=(), knows=None) -> int:
    """Starts a turn: the answer to text (kind reply), a draft of the goal (goal), or what failed last (None)."""
    with locked(folder):
        chat = settle(folder, mended(folder, read_chat(folder)))
        if chat.get('turn'):
            raise Refused('the model is still answering: wait, or stop it first', describe(folder, chat, 0))
        if repos:
            set_repos(chat, repos)
        for repo in [repo['path'] for repo in chat.get('repos') or []] or [chat.get('repo')]:
            if not repo or not Path(repo).is_dir():
                raise Refused(f'the repository {repo} is not there any more', describe(folder, chat, 0))
            if never_send(repo):
                raise Refused(f'{"the repository" if not chat.get("repos") else os.path.basename(repo)}\'s .forge/decide.json says '
                              'never-send: forge sends nothing from it to a model', describe(folder, chat, 0))
        for read in reads:
            if never_send(read['path']):
                raise Refused(f'{read["name"]}\'s .forge/decide.json says never-send: forge sends nothing from it to a model',
                              describe(folder, chat, 0))
        if model:
            chat['model'] = spec_of(model)
        if setup is not None:
            chat['setup'] = setup
        if knows is not None:
            chat['knows'] = knows
        if kind is None:
            kind = take_back(chat)
            if not kind:
                raise Refused('the last answer did not fail: there is nothing to try again', describe(folder, chat, 0))
        elif text is None and not any(m.get('role') == 'user' for m in chat['messages']):
            raise Refused('there is nothing to draft a goal from: say something first', describe(folder, chat, 0))
        turns = folder / 'turns'
        n = 1 + max((int(p.name) for p in turns.iterdir() if p.name.isdigit()), default=0) if turns.is_dir() else 1
        (turns / str(n)).mkdir(parents=True)
        if text is not None:
            kept = []
            for i, (image, ext) in enumerate(images, 1):
                name = f'picture-{i}{ext}'
                shutil.copyfile(image, turns / str(n) / name)
                kept.append(f'turns/{n}/{name}')
            add_message(chat, 'user', 'message', text, context=list(context), images=kept, reads=list(reads))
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
            chat['turn'].update(forge_proc.named(process.pid))
            write_chat(folder, chat)
    if detach:
        print_json(describe(folder, read_chat(folder)))
        return 0
    done = turn_dir / 'turn.done'
    while not done.exists() and process.poll() is None:
        time.sleep(0.2)
    process.wait()
    with locked(folder):
        chat = settle(folder, mended(folder, read_chat(folder)))
    print_json(describe(folder, chat))
    last = next((m for m in reversed(chat['messages']) if m['role'] == 'assistant'), None)
    return 0 if last and last['kind'] in ('message', 'goal') and not chat.get('turn') else 4


def stop_turn(folder: Path) -> dict:
    with locked(folder):
        chat = read_chat(folder)
        turn = chat.get('turn')
    if not isinstance(turn, dict):
        return chat
    if turn.get('pid') is not None:
        if not forge_proc.within_reach(turn):
            raise Refused('the model answers in a program that cannot be ended from in here: do this outside of the sandbox')
        forge_proc.end_group(turn['pid'], turn.get('id'))
    with locked(folder):
        chat = read_chat(folder)
        if isinstance(chat.get('turn'), dict) and chat['turn'].get('n') == turn.get('n'):
            log = folder / 'turns' / str(turn.get('n')) / 'side.log'
            wrote, before = writing(log, transcript(log))
            add_message(chat, 'assistant', 'stopped', 'Stopped before it answered.', turn.get('model'), wrote=wrote.strip(),
                        asked=asked_of(turn), **work_of(before, turn, chat, folder))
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
            raise Usage(f'--text-file {value} could not be read: {getattr(error, "strerror", None) or error}') from None
    text = text.strip()
    if not text:
        raise Usage('the message is empty')
    if len(text) > MAX_TEXT:
        raise Usage(f'the message is over {MAX_TEXT} characters')
    return text


def cmd_new(argv) -> int:
    parser = argparse.ArgumentParser(prog='forge run chat new')
    parser.add_argument('--repo', required=True, action='append')
    parser.add_argument('--model', required=True)
    parser.add_argument('--chat-dir')
    parser.add_argument('--setup')
    args = parser.parse_args(argv)
    repos = repos_of(args.repo)
    model = spec_of(args.model)
    setup = setup_of(args.setup) if args.setup else None
    if args.chat_dir:
        folder = Path(args.chat_dir).expanduser()
        if folder.exists() and (not folder.is_dir() or any(folder.iterdir())):
            raise Usage(f'--chat-dir {folder} is not empty: new makes a new chat')
        folder.mkdir(parents=True, exist_ok=True)
        folder = folder.resolve()
    else:
        stamp, base = time.strftime('%Y%m%d-%H%M%S'), chats_home()
        for i in range(1, 100):
            folder = base / (f'{repos[0]["name"] or "repo"}-{stamp}' + ('' if i == 1 else f'-{i}'))
            try:
                folder.mkdir(parents=True)
                break
            except FileExistsError:
                continue
        else:
            raise Usage(f'could not make a new chat under {base}')
    for repo in repos:
        with contextlib.suppress(ValueError):
            folder.relative_to(repo['path'])
            shutil.rmtree(folder, ignore_errors=True)
            raise Usage(f'the chat {folder} is inside the repository: keep it outside, where forge keeps its own files')
    chat = dict(v=3, made=int(time.time()), repo=repos[0]['path'], model=model, title=None, messages=[], turn=None,
                **({'setup': setup} if setup else {}))
    set_repos(chat, repos)
    write_chat(folder, chat)
    print_json(describe(folder, chat))
    return 0


def turn_args(prog, argv, text=True, setup=True):
    parser = argparse.ArgumentParser(prog=prog)
    parser.add_argument('chat_dir')
    if text:
        parser.add_argument('--text-file', required=True)
        parser.add_argument('--context-file')
        parser.add_argument('--image', action='append')
        parser.add_argument('--read', action='append')
    if setup:
        parser.add_argument('--setup')
        parser.add_argument('--knows')
    parser.add_argument('--model')
    parser.add_argument('--repo', action='append')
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
    return begin(folder, 'reply', text_of(args.text_file), args.model, args.detach, args.timeout,
                 context=context_of(args.context_file), images=images_of(args.image),
                 setup=setup_of(args.setup) if args.setup else None, repos=repos_of(args.repo) if args.repo else None,
                 reads=reads_of(args.read), knows=knows_of(args.knows) if args.knows else None)


def cmd_goal(argv) -> int:
    args = turn_args('forge run chat goal', argv, text=False, setup=False)
    folder = chat_dir(args.chat_dir)
    read_chat(folder)
    return begin(folder, 'goal', None, args.model, args.detach, args.timeout, repos=repos_of(args.repo) if args.repo else None)


def cmd_retry(argv) -> int:
    args = turn_args('forge run chat retry', argv, text=False)
    folder = chat_dir(args.chat_dir)
    read_chat(folder)
    return begin(folder, None, None, args.model, args.detach, args.timeout, setup=setup_of(args.setup) if args.setup else None,
                 repos=repos_of(args.repo) if args.repo else None, knows=knows_of(args.knows) if args.knows else None)


def cmd_hand(argv) -> int:
    parser = argparse.ArgumentParser(prog='forge run chat hand')
    parser.add_argument('chat_dir')
    parser.add_argument('--setup')
    args = parser.parse_args(argv)
    folder = chat_dir(args.chat_dir)
    read_chat(folder)
    setup = setup_of(args.setup) if args.setup else None
    with locked(folder):
        chat = settle(folder, mended(folder, read_chat(folder)))
        if chat.get('turn'):
            raise Refused('the model is still answering: wait, or stop it first', describe(folder, chat, 0))
        chat.pop('setup', None)
        if setup:
            chat['setup'] = setup
        chat['hands'] = chat.get('hands', 0) + 1
        write_chat(folder, chat, chat.get('updated'))
    print_json(describe(folder, chat))
    return 0


def cmd_show(argv) -> int:
    parser = argparse.ArgumentParser(prog='forge run chat show')
    parser.add_argument('chat_dir')
    parser.add_argument('--events', type=int, default=EVENTS)
    args = parser.parse_args(argv)
    folder = chat_dir(args.chat_dir)
    with locked(folder):
        chat = settle(folder, mended(folder, read_chat(folder)))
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
    forge_proc.remove_tree(folder)
    print_json(dict(chat_dir=str(folder), state='removed'))
    return 0


def cmd_turn(argv) -> int:
    if len(argv) != 2 or not argv[1].isdigit():
        raise Usage('_turn CHAT_DIR N')
    return run_turn(chat_dir(argv[0]), int(argv[1]))


def print_json(value) -> None:
    sys.stdout.write(json.dumps(value, indent=2, ensure_ascii=False) + '\n')
    sys.stdout.flush()


COMMANDS = dict(new=cmd_new, say=cmd_say, goal=cmd_goal, retry=cmd_retry, hand=cmd_hand, show=cmd_show, stop=cmd_stop,
                list=cmd_list, rm=cmd_rm, _turn=cmd_turn)


def main(argv) -> int:
    if not argv or argv[0] in ('-h', '--help', 'help'):
        print(__doc__.strip(), file=sys.stdout if argv else sys.stderr)
        return 0 if argv else 2
    command, rest = argv[0], argv[1:]
    if command not in COMMANDS:
        print(f'forge run chat: unknown command: {command} (new, say, goal, retry, hand, show, stop, list, rm)', file=sys.stderr)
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
    except OSError as error:
        why = forge_sandbox.refusal(error)
        if why is None:
            raise
        print(f'forge run chat {command}: {why}', file=sys.stderr)
        return 1
