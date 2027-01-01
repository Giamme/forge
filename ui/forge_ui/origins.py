"""The chat that started a run, read where its harness keeps it: GET /api/runs/<key>/chat.

forge writes down what started a run while it makes the run's folder (scripts/forge_origin.py). A planning chat is the app's
own, and only its key is given here. An agent's session is a file of its harness: this reads it as the talk it was, what the
person and the agent said to each other, and one short line for each thing that the agent did in between. The files that are read:
  claude, openclaude   <home>/projects/<folder>/<session>.jsonl, and which session is open now: <home>/sessions/<pid>.json
  codex                <home>/sessions/<Y>/<m>/<d>/rollout-<time>-<session>[_<part>].jsonl (archived_sessions/ too), and the
                       names people gave their sessions: <home>/session_index.jsonl
  pi                   <home>/sessions/<folder>/<time>_<session>.jsonl, or the file that the run's origin names
  kimi                 <home>/sessions/<folder>/<session>/state.json, and agents/main/wire.jsonl beside it
home is the harness's own folder: the one that the run's origin names, else the one this server's environment does, else the
usual one. Nothing in it is changed, and none of its other files is opened: some of them hold keys.

A run that an earlier forge made says nothing. Its chat is looked for among the sessions that were there before it and went
on after it: the one that names the run's folder first. That is done when somebody asks for the chat, and for some seconds
at most.
"""
from __future__ import annotations

import json
import mmap
import os
from pathlib import Path
import re
import stat
import sys
import threading
import time

_SCRIPTS = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'scripts')
_inserted = _SCRIPTS not in sys.path
if _inserted:
    sys.path.insert(0, _SCRIPTS)
try:
    import forge_chat  # noqa: E402
    import forge_origin  # noqa: E402
    import forge_posix  # noqa: E402
    import forge_proc  # noqa: E402
    import forge_registry  # noqa: E402
finally:
    if _inserted and _SCRIPTS in sys.path:
        sys.path.remove(_SCRIPTS)

from forge_ui import transcripts

FILE_CAP = 128 << 20        # bytes of one session's file: of a longer one the end is read
TEXT_CAP = 64000            # characters of one message
SHORT = 200                 # characters: what an agent wrote in one line on its way to something else is a step
PAGE = 300                  # messages given at once
BEFORE = 20                 # of them, before the one that the run started in
PARTS = 50                  # files that one session of codex's goes back over
LOOK_S = 4.0                # how long the chat of an older run is looked for
AGAIN_S = 60.0              # how long it is not looked for again when it was not found
QUIET_S = 600.0             # after so long without a word an agent that was at work is not any more, where nothing else says it
FOUND_S = 5.0               # how long it is known where a session's file is
KEPT = 8                    # sessions kept as they were read, to read on in them
_SESSION = re.compile(r'[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}')
_STAMP = re.compile(rb'"timestamp"\s*:\s*"([^"]{10,40})"')
# What a harness puts between the words of a person, for the model alone.
_ASIDE = re.compile(r'<(system-reminder|ide_opened_file|ide_selection|ide_diagnostics|local-command-caveat)>.*?</\1>', re.S)
_COMMAND = re.compile(r'<command-name>(.*?)</command-name>', re.S)
_ARGUMENTS = re.compile(r'<command-args>(.*?)</command-args>', re.S)
_TYPED = re.compile(r'<bash-input>(.*?)</bash-input>', re.S)
_PRINTED = re.compile(r'\s*<(?:local-command-|bash-)(?:stdout|stderr)>')
_NOT_SAID = re.compile(r'\s*<(?:task-notification|teammate-message|cross-session-message|channel|tick)\b')
_REFUSED = re.compile(r"The user doesn't want to (?:proceed with this tool use|take this action right now)")
_REFUSED_WITH = re.compile(r'(?:To tell you how to proceed, the user said|the user said):\s*\n(.+)', re.S)


# --- what was said and done, whatever the harness -----------------------------------------------------------------

class _Talk:
    """A session's file as records, in the order of the file: (who, end, kind, at, what). `end` is the byte the line ended at.

    kinds: user (words), say (words, model), show (words that stand on their own: a question, a plan), do (an event of
    transcripts.py), stop (the person stopped it), fail (words: why no answer came), turn (the agent goes on by itself)."""

    def __init__(self):
        self.records, self.calls = [], {}
        self.title, self.dir, self.began, self.cut, self.line = None, None, None, False, 0
        self.working = None     # whether the agent is at work on its answer, where the file says when it begins and ends

    def add(self, end, kind, at, what=None, who=None):
        self.records.append((who, end, kind, at, what))

    def call(self, end, at, name, args, ident, who=None):
        """A tool is called: what it is about is known now, how it went when it answers (`answered`)."""
        event = transcripts._tool_event(name, args, ident, at)
        event['running'] = True
        self.calls[ident] = event
        self.add(end, 'do', at, event, who)

    def answered(self, ident, failed=False):
        event = self.calls.pop(ident, None)
        if event is not None:
            event.pop('running', None)
            if failed:
                event['error'] = True
        return event

    def live(self, limit=None):
        """The records that are still part of the talk; those before the byte `limit` only, where one is given."""
        return [record for record in self.records if limit is None or record[1] <= limit]

    def unanswered(self):
        """Whether the last thing in it is one that an agent goes on from."""
        return self.working if self.working is not None else bool(self.records) and self.records[-1][2] in ('user', 'do')


def _words(value):
    value = value.replace('\r\n', '\n').strip() if isinstance(value, str) else ''
    return value if len(value) <= TEXT_CAP else value[:TEXT_CAP] + '\n…'


def _parts(content):
    return transcripts._blocks(content) if isinstance(content, (str, list)) else []


def _question(asked):
    """The questions an agent asked with its harness's own tool, as it would have written them."""
    out = []
    for item in asked if isinstance(asked, list) else []:
        words = item.get('question') or item.get('title') if isinstance(item, dict) else None
        if not isinstance(words, str):
            continue
        out.append(words)
        for option in item.get('options') or []:
            label = option.get('label') if isinstance(option, dict) else option
            about = option.get('description') if isinstance(option, dict) else None
            if isinstance(label, str):
                out.append(f'- **{label}**' + (f': {about}' if isinstance(about, str) and about else ''))
        out.append('')
    return '\n'.join(out).strip()


def _answers(given):
    """What the person answered to such questions, from {question: answer}."""
    given = [(asked, answer) for asked, answer in given.items() if isinstance(answer, str) and answer]
    return _words(given[0][1] if len(given) == 1 else '\n'.join(f'{asked} {answer}' for asked, answer in given))


def _messages(records, folder, busy):
    """The talk as the app draws one (ChatMessage in dash/web/src/lib/chats.ts), its messages numbered from 1. `since` is
    when one began: the agent works for a while before the words at its end."""
    out, now, last = [], None, None

    def put(role, kind, text, at, since, **more):
        out.append(dict(n=len(out) + 1, role=role, kind=kind, text=text, at=at or since or 0, since=since or at or 0,
                        **{key: value for key, value in more.items() if value}))

    def close(kind='message'):
        nonlocal now
        if now is not None and (now['text'] or now['events'] or kind != 'message'):
            steps = forge_chat.steps_of(now['events'], {}, folder, '')
            for step, said in zip([step for step in steps if step['kind'] == 'say'], now['said']):
                step['at'] = said
            took = round(now['at'] - now['since']) if now['at'] and now['since'] else 0
            wrote = {'wrote': now['text']} if kind == 'stopped' else {}
            put('assistant', kind, '' if wrote else now['text'], now['at'], now['since'], model=now['model'], steps=steps, seconds=took, **wrote)
        now = None

    def work(at):
        nonlocal now
        if now is None:
            now = dict(text='', events=[], said=[], model=None, since=last or at, at=at)
        return now

    def aside():
        """What the agent wrote before it did something else. One line of it is a step; more stands on its own."""
        if now is None or not now['text']:
            return
        if len(now['text']) <= SHORT and '\n' not in now['text']:
            now['events'].append(dict(kind='message', text=now['text']))
            now['said'].append(now['at'] or 0)
            now['text'] = ''
        else:
            close()

    for _who, _end, kind, at, what in records:
        if kind == 'user':
            close()
            put('user', 'message', what, at, at)
        elif kind == 'turn':
            close()
        elif kind == 'stop':
            if now is None and out and out[-1]['kind'] == 'stopped':
                continue
            work(at)['at'] = at
            close('stopped')
        elif kind == 'fail':
            close()
            put('assistant', 'error', what, at, last or at)
        elif kind == 'show':
            aside()
            close()
            put('assistant', 'message', what, at, last or at)
        else:
            aside()
            work(at)['at'] = at or now['at']
            if kind == 'say':
                now['text'], now['model'] = what[0], what[1] or now['model']
            else:
                now['events'].append(what)
        last = at or last
    if now is not None and not busy:
        for event in now['events']:         # it ended, and nobody will answer that call any more
            event.pop('running', None)
    close()
    return out


# --- Claude Code and openclaude -----------------------------------------------------------------------------------

class _Claude(_Talk):
    """One line is a message or a part of one, and names the line it follows. Who goes back in the talk writes another line
    after the same one: what hung on the first is left in the file, and is not part of the talk any more."""
    NAMES = {'custom-title': 'customTitle', 'ai-title': 'aiTitle', 'summary': 'summary'}

    def __init__(self):
        super().__init__()
        self.parents, self.asked, self.names, self.newest, self.command = {}, set(), {}, None, None
        self.dirs = []

    def take(self, value, end):
        kind = value.get('type')
        if kind in self.NAMES:
            if isinstance(value.get(self.NAMES[kind]), str):
                self.names[kind] = value[self.NAMES[kind]]
            return
        who = value.get('uuid')
        if not isinstance(who, str) or value.get('isSidechain') or who in self.parents:
            return
        before = value.get('parentUuid') or value.get('logicalParentUuid')
        if before not in self.parents and (before or value.get('subtype') == 'compact_boundary'):
            before = self.newest        # it follows a line that is not there
        self.parents[who], self.newest = before, who
        at = transcripts._when(value.get('timestamp'))
        self.began = self.began or at
        if isinstance(value.get('cwd'), str) and value['cwd'] not in self.dirs[-1:]:
            self.dirs.append(value['cwd'])
        message = value.get('message') if isinstance(value.get('message'), dict) else {}
        if kind == 'user' and not value.get('isMeta') and not value.get('isCompactSummary'):
            self._person(value, message, who, end, at)
        elif kind == 'assistant':
            self._agent(value, message, who, end, at)
        elif kind == 'attachment':
            self._waited(value.get('attachment'), who, end, at)

    def _person(self, value, message, who, end, at):
        words = []
        for block in _parts(message.get('content')):
            if block.get('type') == 'tool_result':
                self._result(block, value.get('toolUseResult'), who, end, at)
            elif block.get('type') == 'text' and isinstance(block.get('text'), str):
                words.append(block['text'])
            elif block.get('type') == 'image' and not words:
                words.append('[Picture]')
        if words:
            origin = value.get('origin')
            self._said('\n\n'.join(words), who, end, at, not isinstance(origin, dict) or origin.get('kind') in (None, 'human'))

    def _said(self, text, who, end, at, by_person):
        """What came in as the person's: their words, a command they typed, or a note of the harness's."""
        text = _ASIDE.sub('', text)
        if _PRINTED.match(text):
            if self.command is not None:        # one that Claude Code did by itself, as /model: the agent never saw it
                self.records.pop(self.command)
                self.command = None
            return
        self.command = None
        if text.strip().startswith('[Request interrupted by user'):
            self.add(end, 'stop', at, None, who)
            return
        if not by_person or _NOT_SAID.match(text):
            self.add(end, 'turn', at, None, who)
            return
        named, typed = _COMMAND.search(text), _TYPED.search(text)
        if named:
            arguments = _ARGUMENTS.search(text)
            text = f'{named[1].strip()} {arguments[1].strip() if arguments else ""}'
            self.command = len(self.records)
        elif typed:
            text = f'! {typed[1].strip()}'
        if _words(text):
            self.asked.add(who)
            self.add(end, 'user', at, _words(text), who)

    def _agent(self, value, message, who, end, at):
        self.command = None
        model = message.get('model') if isinstance(message.get('model'), str) else None
        for block in transcripts._blocks(message.get('content')):
            if block.get('type') == 'text' and _words(block.get('text')):
                if value.get('isApiErrorMessage'):
                    self.add(end, 'fail', at, _words(block['text']), who)
                elif model != '<synthetic>':
                    self.add(end, 'say', at, (_words(block['text']), model), who)
            elif block.get('type') == 'tool_use' and isinstance(block.get('id'), str):
                name, args = block.get('name'), block.get('input') if isinstance(block.get('input'), dict) else {}
                shown = _question(args.get('questions')) if name == 'AskUserQuestion' else _words(args.get('plan')) if name == 'ExitPlanMode' else ''
                if shown:
                    self.calls[block['id']] = dict(tool=name)
                    self.add(end, 'show', at, shown, who)
                else:
                    self.call(end, at, name if isinstance(name, str) else 'tool', args, block['id'], who)

    def _result(self, block, extra, who, end, at):
        failed = block.get('is_error') is True
        event = self.answered(block.get('tool_use_id'), failed)
        said = transcripts._payload(block.get('content'))[0] if failed else None
        if failed and isinstance(said, str) and _REFUSED.search(said):
            words = _REFUSED_WITH.search(said)
            if words:
                self.asked.add(who)
                self.add(end, 'user', at, _words(words[1]), who)
            else:
                self.add(end, 'stop', at, None, who)
        elif event and event.get('tool') == 'AskUserQuestion' and isinstance(extra, dict) and isinstance(extra.get('answers'), dict):
            if _answers(extra['answers']):
                self.add(end, 'user', at, _answers(extra['answers']), who)

    def _waited(self, note, who, end, at):
        """What the person wrote while the agent was at work: it is handed over between two of its steps."""
        if not isinstance(note, dict) or note.get('type') != 'queued_command':
            return
        words = [block['text'] for block in transcripts._blocks(note.get('prompt')) if isinstance(block.get('text'), str)]
        self._said('\n\n'.join(words), who, end, at, note.get('commandMode') in (None, 'prompt', 'bash'))

    def live(self, limit=None):
        path, line = set(), self.newest
        while line is not None and line not in path:
            path.add(line)
            line = self.parents.get(line)
        gone = set()
        for line, before in self.parents.items():       # the lines are in the order of the file: one after the one it follows
            if before in gone or (line in self.asked and line not in path):
                gone.add(line)
        return [record for record in super().live(limit) if record[0] not in gone]

    def named(self):
        return next((self.names[kind] for kind in self.NAMES if self.names.get(kind)), None)


def _claude_home(origin):
    named = origin.get('home') or os.environ.get(forge_origin.HOMES[origin['harness']])
    return Path(named) if named else Path.home() / ('.' + origin['harness'])


def _project(folder):
    """The name Claude Code gives a folder's sessions."""
    return re.sub(r'[^A-Za-z0-9]', '-', folder)


def _claude_files(home, session):
    for folder in _entries(home / 'projects'):
        path = os.path.join(folder, f'{session}.jsonl')
        if _is_file(path):
            return [path]
    return []


def _claude_open(home, session, lost=False):
    """What Claude Code says of a session that is open in some terminal now, or False. It keeps one file for each, under the number
    of its process. None where it keeps none. openclaude's (`lost`) goes on naming the empty session that it began with after it was
    told to go on with an earlier one: while one like that is open, nobody can tell which it has."""
    folder, seen, unsure = home / 'sessions', False, False
    for path in _entries(folder):
        if not path.endswith('.json'):
            continue        # a .key beside it is a secret of its own
        seen = True
        value = _object(path)
        named = value.get('sessionId')
        if (named == session or lost) and forge_proc.pid_alive(value.get('pid')):
            if named == session:
                return value.get('status') if isinstance(value.get('status'), str) else 'idle'
            unsure = unsure or not _claude_files(home, named)
    if unsure:
        return None
    return False if seen or folder.is_dir() else None


# --- codex --------------------------------------------------------------------------------------------------------

class _Codex(_Talk):
    """One line is an event. A newer codex writes down each thing as it is done (`item_completed`); one of before that wrote the
    words of both sides as events of their own, and what it did as the model asked for it. Both are kept, and the older kind is
    left out of a file that has the newer one: there it says the same once more."""

    def __init__(self):
        super().__init__()
        self.model, self.base, self.root, self.newer = None, None, None, False

    def take(self, value, end):
        kind, what = value.get('type'), value.get('payload')
        if not isinstance(what, dict):
            return
        at = transcripts._when(value.get('timestamp'))
        self.began = self.began or at
        if kind == 'session_meta':
            self.dir = self.dir or (what.get('cwd') if isinstance(what.get('cwd'), str) else None)
            self.root = self.root or (what.get('session_id') if isinstance(what.get('session_id'), str) else None)
            base = what.get('history_base')
            if self.base is None and isinstance(base, dict) and isinstance(base.get('thread_id'), str) and type(base.get('end_byte_offset')) is int:
                self.base = base['thread_id'], base['end_byte_offset']
        elif kind == 'turn_context':
            self.model = what['model'] if isinstance(what.get('model'), str) else self.model
            self.dir = what['cwd'] if isinstance(what.get('cwd'), str) else self.dir
        elif kind == 'event_msg':
            self._event(what, end, at)
        elif kind == 'response_item':
            self._asked(what, end, at)

    def _event(self, what, end, at):
        kind = what.get('type')
        if kind == 'item_completed' and isinstance(what.get('item'), dict):
            self._item(what['item'], end, at)
        elif kind == 'user_message' and _words(what.get('message')):
            self.add(end, 'user', at, _words(what['message']), 'old')
        elif kind == 'agent_message' and _words(what.get('message')):
            self.add(end, 'say', at, (_words(what['message']), self.model), 'old')
        elif kind in ('task_started', 'turn_started'):
            self.working = True
        elif kind == 'turn_aborted':
            self.working = False
            self.add(end, 'stop' if what.get('reason') in (None, 'interrupted') else 'turn', at)
        elif kind in ('task_complete', 'turn_complete'):
            self.working = False
            self.add(end, 'turn', at)
        elif kind == 'error' and _words(what.get('message')):
            self.add(end, 'fail', at, _words(what['message']))
        elif kind == 'thread_rolled_back' and type(what.get('num_turns')) is int:
            self.add(end, 'back', at, what['num_turns'])
        elif kind == 'thread_name_updated' and isinstance(what.get('thread_name'), str):
            self.title = what['thread_name']

    def _item(self, item, end, at):
        kind = item.get('type')
        content = [part for part in item.get('content') or [] if isinstance(part, dict)] if isinstance(item.get('content'), list) else []
        text = _words('\n\n'.join(part['text'] for part in content if isinstance(part.get('text'), str)))
        failed = item.get('status') == 'failed' or bool(item.get('error'))
        if kind == 'UserMessage':
            self.newer = True
            self.add(end, 'user', at, text or '[Picture]')
        elif kind == 'AgentMessage' and text:
            self.newer = True
            if item.get('delivery') == 'async':     # a question, or a word that could not wait
                self.add(end, 'show', at, _question(item.get('questions')) or text)
            else:
                self.add(end, 'say', at, (text, self.model))
        elif kind == 'Plan' and _words(item.get('text')):
            self.add(end, 'show', at, _words(item['text']))
        elif kind == 'CommandExecution':
            self.newer = True
            command = item.get('command')
            command = command[-1] if isinstance(command, list) and command and isinstance(command[-1], str) else transcripts._unwrap(command)
            if item.get('source') == 'user_shell':
                self.add(end, 'user', at, _words(f'! {command}'))
            else:
                self._did(end, at, 'shell', dict(command=command), failed or item.get('exit_code') not in (None, 0))
        elif kind == 'FileChange' and isinstance(item.get('changes'), dict):
            self.newer = True
            event = transcripts._event('edit', files=[path for path in item['changes'] if isinstance(path, str)], t=at, error=failed or None)
            self.add(end, 'do', at, event)
        elif kind in ('McpToolCall', 'DynamicToolCall') and isinstance(item.get('tool'), str):
            self._did(end, at, '.'.join(filter(None, (item.get('server') or item.get('namespace'), item['tool']))), item.get('arguments'), failed)
        elif kind == 'WebSearch':
            self._did(end, at, 'web_search', dict(query=item.get('query')), failed)

    def _did(self, end, at, name, args, failed):
        event = transcripts._tool_event(name, args, None, at)
        if failed:
            event['error'] = True
        self.add(end, 'do', at, event)

    def _asked(self, what, end, at):
        """What the model asked for and what came back, as an older codex tells it."""
        kind, ident = what.get('type'), what.get('call_id')
        if kind in ('function_call', 'custom_tool_call', 'local_shell_call') and isinstance(ident, str):
            args = what.get('arguments', what.get('input'))
            if kind == 'local_shell_call':
                args = what.get('action')
            elif kind == 'function_call' and isinstance(args, str):
                try:
                    args = json.loads(args)
                except (ValueError, RecursionError):
                    pass
            name = what.get('name') if isinstance(what.get('name'), str) else 'shell'
            if name == 'apply_patch' and isinstance(args, str):
                args = dict(edits=[dict(path=path) for path in re.findall(r'^\*\*\* (?:Add|Update|Delete) File: (.+)$', args, re.M)])
            elif isinstance(args, dict) and isinstance(args.get('command'), list):
                command = args['command']
                args = dict(command=command[-1] if command[1:2] in (['-lc'], ['-c']) else ' '.join(map(str, command)))
            if name == 'request_user_input' and isinstance(args, dict) and _question(args.get('questions')):
                self.add(end, 'show', at, _question(args['questions']), 'old')
            else:
                self.call(end, at, name, args, ident, 'old')
        elif kind in ('function_call_output', 'custom_tool_call_output') and isinstance(ident, str):
            said = what.get('output')
            said = said if isinstance(said, str) else json.dumps(said, ensure_ascii=False)
            self.answered(ident, bool(re.search(r'(?:exited with code|Exit code:|\\?"exit_code\\?":) ?[1-9]', said[:4000])))

    def live(self, limit=None):
        out = []
        for record in super().live(limit):
            if record[2] == 'back':
                for _ in range(record[4]):      # a turn goes back to what the person said, and what came of it
                    while out and out.pop()[2] != 'user':
                        pass
            elif record[0] != 'old' or not self.newer:
                out.append(record)
        return out

    def named(self):
        return self.title


def _codex_home(origin):
    named = origin.get('home') or os.environ.get('CODEX_HOME')
    return Path(named) if named else Path.home() / '.codex'


def _codex_days(home):
    """The folders that codex keeps its sessions in, the newest day first."""
    for year in sorted(_entries(home / 'sessions'), reverse=True):
        for month in sorted(_entries(year), reverse=True):
            yield from sorted(_entries(month), reverse=True)
    yield str(home / 'archived_sessions')


def _codex_files(home, ident):
    """The files of a session, the newest first: who goes back in its talk gets another one, which names the part of an earlier one
    that it goes on from. ident is the session's id, or that of one of its files."""
    found = [path for day in _codex_days(home) for path in _entries(day)
             if path.endswith('.jsonl') and ident in os.path.basename(path) and os.path.basename(path).startswith('rollout-')]
    return sorted(found, key=os.path.basename, reverse=True)


def _codex_name(home, session):
    """What codex calls a chat, and whether it calls another one the same."""
    names = {}
    try:
        with forge_posix.open_read(home / 'session_index.jsonl', 'rb') as lines:
            for value in map(_parsed, lines):
                if isinstance(value.get('id'), str) and isinstance(value.get('thread_name'), str):
                    names[value['id']] = value['thread_name']
    except OSError:
        pass
    name = names.pop(session, None)
    return name, name is not None and name in names.values()


# --- pi -----------------------------------------------------------------------------------------------------------

class _Pi(_Talk):
    """One line is an entry of a tree, and names the one it follows. The talk stands at the last one: what is not on the way from
    there to the beginning was left when the person went back. (docs/session-format.md in its package)"""
    SKILL = re.compile(r'<skill name="([^"]+)" location="[^"]*">\n.*?\n</skill>(?:\n\n(.*))?', re.S)

    def __init__(self):
        super().__init__()
        self.parents, self.newest = {}, None

    def take(self, value, end):
        kind, who, at = value.get('type'), value.get('id'), transcripts._when(value.get('timestamp'))
        self.began = self.began or at
        if kind == 'session':
            self.dir = value['cwd'] if isinstance(value.get('cwd'), str) else None
            return
        if not isinstance(who, str) or who in self.parents:
            return
        self.parents[who], self.newest = value.get('parentId'), who
        if kind == 'session_info' and isinstance(value.get('name'), str):
            self.title = value['name'].strip() or None
        elif kind == 'message' and isinstance(value.get('message'), dict):
            self._message(value['message'], who, end, at)

    def _message(self, message, who, end, at):
        role, blocks = message.get('role'), _parts(message.get('content'))
        if role == 'user':
            text = '\n\n'.join(block['text'] for block in blocks if isinstance(block.get('text'), str))
            skill = self.SKILL.fullmatch(text)
            if skill:       # its text is there for the model: the person typed the name
                text = f'/skill:{skill[1]} {skill[2] or ""}'
            self.add(end, 'user', at, _words(text) or '[Picture]', who)
        elif role == 'assistant':
            for block in blocks:
                if block.get('type') == 'text' and _words(block.get('text')):
                    self.add(end, 'say', at, (_words(block['text']), message.get('model')), who)
                elif block.get('type') == 'toolCall' and isinstance(block.get('id'), str):
                    name, args = block.get('name'), block.get('arguments')
                    self.call(end, at, name if isinstance(name, str) else 'tool', args if isinstance(args, dict) else {}, block['id'], who)
            if message.get('stopReason') == 'aborted':
                self.add(end, 'stop', at, None, who)
            elif message.get('stopReason') == 'error':
                self.add(end, 'fail', at, _reason(message.get('errorMessage')) or 'Pi got no answer.', who)
        elif role == 'toolResult':
            self.answered(message.get('toolCallId'), message.get('isError') is True)
        elif role == 'bashExecution' and _words(message.get('command')):
            self.add(end, 'user', at, _words(f'! {message["command"]}'), who)
            self.add(end, 'turn', at, None, who)

    def live(self, limit=None):
        path, line = set(), self.newest
        while line is not None and line not in path:
            path.add(line)
            line = self.parents.get(line)
        out = [record for record in super().live(limit) if record[0] in path]
        # It asks once more by itself: only when it gives up is that what came of the message.
        return [record for i, record in enumerate(out) if record[2] != 'fail' or all(next_[2] in ('user', 'turn') for next_ in out[i + 1:i + 2])]

    def named(self):
        return self.title


def _reason(said):
    """Why a model's provider gave no answer, out of what the harness says of it: `400 {"error": {"message": ...}}`."""
    said = _words(said)
    whole = _parsed(said[said.find('{'):]) if '{' in said else {}
    error = whole.get('error') if isinstance(whole.get('error'), dict) else whole
    return error['message'] if isinstance(error.get('message'), str) and error['message'] else said


def _pi_home(origin):
    named = origin.get('home') or os.environ.get('PI_CODING_AGENT_DIR')
    return Path(named) if named else Path.home() / '.pi' / 'agent'


def _pi_files(home, session):
    return [path for folder in _entries(home / 'sessions') for path in _entries(folder) if path.endswith(f'_{session}.jsonl')]


# --- kimi ---------------------------------------------------------------------------------------------------------

class _Kimi(_Talk):
    """One line is an event of the agent, in the order in which they came. Going back is one of them: it names the line up to which
    the talk stands. (how kimi's own model is told to read it: `Context Recovery` in its program)"""
    TYPED = re.compile(r'<bash-input>\s*(.*?)\s*</bash-input>', re.S)

    def __init__(self):
        super().__init__()
        self.model, self.back = None, False

    def take(self, value, end):
        kind, at = value.get('type'), transcripts._when(value.get('time'))
        self.began = self.began or at
        if kind == 'context.append_message' and isinstance(value.get('message'), dict):
            self._message(value['message'], end, at)
        elif kind == 'context.append_loop_event' and isinstance(value.get('event'), dict):
            self._event(value['event'], end, at)
        elif kind == 'interaction.resolved' and isinstance(value.get('response'), dict):
            if _words(value['response'].get('feedback')):       # why something it asked for was not let through
                self.add(end, 'user', at, _words(value['response']['feedback']), self.line)
        elif kind == 'turn.prompt':
            self.working = True
        elif kind == 'turn.ended':
            self._ended(value, end, at)
        elif kind == 'agent.switched' and isinstance(value.get('base'), dict) and type(value['base'].get('line')) is int and not self.cut:
            self.back = True
            self.add(end, 'back', at, value['base']['line'], self.line)
        elif kind == 'context.undo':
            if not self.back and type(value.get('count')) is int:       # an earlier kimi only says how many prompts
                asked = [record[0] for record in self.live() if record[2] == 'user' and not record[4].startswith('! ')]
                if 0 < value['count'] <= len(asked):
                    self.add(end, 'back', at, asked[-value['count']] - 1, self.line)
            self.back = False
        elif kind == 'profile.bind':
            self.model = value['modelAlias'] if isinstance(value.get('modelAlias'), str) else self.model
        elif kind == 'usage.record':
            self.model = value['model'] if isinstance(value.get('model'), str) else self.model

    def _message(self, message, end, at):
        origin = message.get('origin') if isinstance(message.get('origin'), dict) else {}
        kind, by_person = origin.get('kind') or 'user', origin.get('trigger') == 'user-slash'
        blocks = [block for block in _parts(message.get('content')) if not isinstance(block.get('meta'), dict)]
        text = '\n\n'.join(block['text'] for block in blocks if isinstance(block.get('text'), str))
        if message.get('role') != 'user':
            return
        if kind == 'shell_command':
            typed = self.TYPED.fullmatch(text)
            self.add(end, *(('user', at, _words(f'! {typed[1]}')) if typed else ('turn', at)), who=self.line)
        elif kind == 'user' or (by_person and kind in ('skill_activation', 'plugin_command')):
            if kind != 'user':
                name = f'skill:{origin.get("skillName")}' if kind == 'skill_activation' else origin.get('commandName')
                text = f'/{name} {origin.get("skillArgs") or origin.get("commandArgs") or ""}'
            self.add(end, 'user', at, _words(text) or '[Picture]', self.line)
        elif kind not in ('injection', 'compaction_summary'):
            self.add(end, 'turn', at, None, self.line)

    def _event(self, event, end, at):
        kind, ident = event.get('type'), event.get('toolCallId')
        if kind == 'content.part' and isinstance(event.get('part'), dict) and event['part'].get('type') == 'text' and _words(event['part'].get('text')):
            self.add(end, 'say', at, (_words(event['part']['text']), self.model), self.line)
        elif kind == 'tool.call' and isinstance(ident, str):
            args = event['args'] if isinstance(event.get('args'), dict) else {}
            display = event['display'] if isinstance(event.get('display'), dict) else {}
            name = event['name'] if isinstance(event.get('name'), str) else 'tool'
            shown = _question(args.get('questions')) if name == 'AskUserQuestion' else _words(display.get('plan')) if name == 'ExitPlanMode' else ''
            if shown:
                self.calls[ident] = dict(tool=name)
                self.add(end, 'show', at, shown, self.line)
            else:
                self.call(end, at, name, args, ident, self.line)
        elif kind == 'tool.result':
            result = event['result'] if isinstance(event.get('result'), dict) else {}
            asked = self.answered(ident, result.get('isError') is True)
            if asked and asked.get('tool') == 'AskUserQuestion' and isinstance(result.get('output'), str):
                answers = _parsed(result['output']).get('answers')
                if isinstance(answers, dict) and _answers(answers):
                    self.add(end, 'user', at, _answers(answers), self.line)

    def _ended(self, value, end, at):
        self.working, why = False, value.get('reason')
        error = value['error'] if isinstance(value.get('error'), dict) else {}
        if why == 'cancelled':
            self.add(end, 'stop', at, None, self.line)
        elif why == 'failed':
            self.add(end, 'fail', at, _words(error.get('message')) or 'Kimi Code got no answer.', self.line)
        else:
            self.add(end, 'turn', at, None, self.line)

    def live(self, limit=None):
        out = []
        for record in super().live(limit):
            if record[2] == 'back':
                out = [before for before in out if before[0] <= record[4]]
            else:
                out.append(record)
        return out


def _kimi_home(origin):
    named = origin.get('home') or os.environ.get('KIMI_CODE_HOME')
    return Path(named) if named else Path.home() / '.kimi-code'


def _kimi_files(home, session):
    for folder in _entries(home / 'sessions'):
        path = os.path.join(folder, session, 'agents', 'main', 'wire.jsonl')
        if _is_file(path):
            return [path]
    return []


# --- the files ----------------------------------------------------------------------------------------------------

def _entries(folder):
    try:
        with os.scandir(folder) as entries:
            return [entry.path for entry in entries if not entry.name.startswith('.')]
    except OSError:
        return []


def _is_file(path):
    try:
        return stat.S_ISREG(os.stat(path).st_mode)
    except (OSError, ValueError):
        return False


def _parsed(line):
    try:
        value = json.loads(line)
    except (ValueError, RecursionError):
        return {}
    return value if isinstance(value, dict) else {}


def _object(path):
    try:
        with forge_posix.open_read(path, 'rb') as handle:
            return _parsed(handle.read(1 << 20))
    except OSError:
        return {}


class _File:
    """A session's file and what was read of it. It only grows, so it is read on from where it was read to; one that is another file
    now, or a shorter one, is read anew."""

    def __init__(self, path, kind):
        self.path, self.kind, self.lock = path, kind, threading.Lock()
        self.talk, self.at, self.node = kind(), 0, None

    def read(self):
        with self.lock, forge_posix.open_read(self.path, 'rb') as handle:
            info = os.fstat(handle.fileno())
            whole = True
            if info.st_ino != self.node or info.st_size < self.at:
                self.talk, self.at, self.node = self.kind(), max(0, info.st_size - FILE_CAP), info.st_ino
                whole = self.at == 0
                self.talk.cut = not whole
            handle.seek(self.at)
            for line in handle:
                if not line.endswith(b'\n'):
                    break       # it is still being written
                self.at += len(line)
                self.talk.line += 1
                if whole:
                    value = _parsed(line)
                    if value:
                        self.talk.take(value, self.at)
                whole = True    # the first line of a file read from its middle is a piece of one
            return self.talk


_FILES: dict = {}           # path -> _File, the last KEPT that were asked for
_FOUND: dict = {}           # (harness, home, session) -> (its files, when they were looked for)
_LOOKED: dict = {}          # run dir -> (what was found, when it was looked for)
_LOCK = threading.Lock()


def _file(path, kind):
    with _LOCK:
        kept = _FILES.pop(path, None) or _File(path, kind)
        _FILES[path] = kept
        while len(_FILES) > KEPT:
            _FILES.pop(next(iter(_FILES)))
    return kept.read()


def _files(find, home, session):
    with _LOCK:
        paths, when = _FOUND.get((find, home, session), ([], 0))
    if not paths or time.monotonic() - when > FOUND_S or not _is_file(paths[0]):
        paths = find(home, session)
        with _LOCK:
            _FOUND[(find, home, session)] = paths, time.monotonic()
            while len(_FOUND) > 4 * KEPT:
                _FOUND.pop(next(iter(_FOUND)))
    return paths


# --- one session --------------------------------------------------------------------------------------------------

def _read_claude(origin):
    home, session = _claude_home(origin), origin['session']
    paths = _files(_claude_files, home, session)
    if not paths:
        return None
    talk = _file(paths[0], _Claude)
    kept_as = os.path.basename(os.path.dirname(paths[0]))
    # It is gone on with in the folder that it is kept under. A folder with a long name has its end cut off there.
    folder = next((d for d in talk.dirs if _project(d) == kept_as or (len(kept_as) > 100 and kept_as.startswith(_project(d)[:100]))),
                  talk.dirs[0] if talk.dirs else None)
    status = _claude_open(home, session, lost=origin['harness'] == 'openclaude')
    return dict(records=talk.live(), title=talk.named(), dir=folder, cut=talk.cut, open=status, path=paths[0],
                busy=talk.unanswered() if status is None else status in ('busy', 'shell'))


def _read_codex(origin):
    found = _codex_thread(origin, origin['session'])
    root = found and found.pop('root')
    if root and root != origin['session'] and _SESSION.fullmatch(root):      # a helper's: the person talks in the one that it is of
        whole = _codex_thread(origin, root)
        found = dict(whole, session=root) if whole else found
    return found


def _codex_thread(origin, session):
    home = _codex_home(origin)
    paths = _files(_codex_files, home, session)
    if not paths:
        return None
    parts, path, limit, title, folder, cut, busy, root = [], paths[0], None, None, None, False, False, None
    while path and len(parts) < PARTS:
        talk = _file(path, _Codex)
        busy, root = (busy, root) if parts else (talk.unanswered(), talk.root)
        parts.append(talk.live(limit))
        title, folder, cut = title or talk.named(), folder or talk.dir, talk.cut
        if talk.base is None:
            break
        ident, limit = talk.base
        path = next((p for p in _files(_codex_files, home, ident) if p.endswith(f'{ident}.jsonl')), None)
    name, twice = _codex_name(home, session)
    return dict(records=[record for part in reversed(parts) for record in part], title=name or title, twice=twice, dir=folder,
                cut=cut, open=None, path=paths[0], busy=busy, root=root)


def _read_pi(origin):
    file, end = origin.get('file') or '', f'_{origin["session"]}.jsonl'
    paths = [file] if file.endswith(end) and _is_file(file) else _files(_pi_files, _pi_home(origin), origin['session'])
    if not paths:
        return None
    talk = _file(paths[0], _Pi)
    return dict(records=talk.live(), title=talk.named(), dir=talk.dir, cut=talk.cut, open=None, path=paths[0], busy=talk.unanswered())


def _read_kimi(origin):
    paths = _files(_kimi_files, _kimi_home(origin), origin['session'])
    if not paths:
        return None
    talk, state = _file(paths[0], _Kimi), _object(Path(paths[0]).parents[2] / 'state.json')
    title, folder = (state[key] if isinstance(state.get(key), str) else None for key in ('title', 'cwd'))
    return dict(records=talk.live(), title=title, dir=folder, cut=talk.cut, open=None, path=paths[0], busy=talk.unanswered())


READERS = {'claude': _read_claude, 'openclaude': _read_claude, 'codex': _read_codex, 'pi': _read_pi, 'kimi': _read_kimi}
_IDS = {'pi': forge_origin._ID, 'kimi': forge_origin._ID}      # of these it need not be such an id as the others give


def talk_of(origin, starts, first=None):
    """The session that an origin names, as the talk it was. starts are the runs that it started: [(key, when)], the one that is
    asked for first."""
    out = dict({key: value for key, value in origin.items() if key != 'file'}, state='read', title=None, open=None, messages=[],
               before=0, after=0, starts=[])
    if origin['harness'] not in READERS:
        return dict(out, state='unread')
    if not origin.get('session'):
        return dict(out, state='unnamed')
    if not _IDS.get(origin['harness'], _SESSION).fullmatch(origin['session']):
        return dict(out, state='gone')
    try:
        found = READERS[origin['harness']](origin)
    except OSError:
        found = None
    if found is None:
        return dict(out, state='gone')
    busy = found['busy'] and (found['open'] is not None or time.time() - os.path.getmtime(found['path']) < QUIET_S)
    folder = found['dir'] or origin.get('dir')
    messages = _messages(found['records'], folder, busy)
    placed = [(key, _place(messages, at)) for key, at in starts]
    here = placed[0][1].get('message') if placed else None
    if first is None:
        # From a little before the run on; where all of that fits, the end of the talk is the end of what is given. A few that
        # would be left before it are given too.
        first = min((here or len(messages)) - BEFORE, len(messages) - PAGE + 1)
        first = first if first > BEFORE else 1
    given = messages[first - 1:first - 1 + PAGE]
    said = next((m['text'] for m in messages if m['role'] == 'user'), '')
    return dict(out, session=found.get('session') or origin['session'], title=(found['title'] or ' '.join(said.split()))[:200] or None,
                **({'same_title': True} if found.get('twice') else {}), dir=folder, there=bool(folder) and os.path.isdir(folder), open=found['open'], busy=busy, messages=given,
                before=first - 1 if given else 0, after=max(0, len(messages) - first + 1 - len(given)), cut=found['cut'],
                starts=[dict(run=key, **place) for key, place in placed if place])


def _place(messages, at):
    """Where in the talk something happened at that time: in which message of the agent, and before which of its steps, if the
    agent wrote something after it on its way to the end of that message. Empty for a time the talk has not."""
    if at is None or not messages or at < messages[0]['since'] - 1:
        return {}
    found = next((m for m in messages if m['role'] == 'assistant' and m['at'] >= at - 1), None)
    if found is None:
        return {}
    step = next((i for i, step in enumerate(found.get('steps', [])) if step['kind'] == 'say' and step['at'] > at), None)
    return dict(message=found['n'], **({} if step is None else {'step': step}))


# --- the runs of an earlier forge ---------------------------------------------------------------------------------

LOOKED_IN = ('claude', 'openclaude', 'codex', 'pi')     # kimi always says which session it is


def looked_for(run, made, repo, origin=None):
    """The origin of a run that has none, by what the chats say: `found` is `looked` in it. None where no chat is found. One
    that names the harness and not the session, as an agent of openclaude's cannot say it, is given: then it is one of those."""
    if origin is not None and origin['harness'] not in LOOKED_IN:
        return None
    with _LOCK:
        kept = _LOOKED.get(run)
    if kept is None or (kept[0] is None and time.monotonic() - kept[1] > AGAIN_S):
        kept = (None if origin else _planned_in(run)) or _started_in(run, made, repo, origin), time.monotonic()
        with _LOCK:
            _LOOKED[run] = kept
    return kept[0]


def _planned_in(run):
    """The planning chat that wrote this run's goal."""
    asked = _plain(forge_chat.read_text(os.path.join(run, 'request.md')))
    if not asked:
        return None
    for folder in sorted(_entries(forge_registry.data_home() / 'chats'), reverse=True):
        if not _is_file(os.path.join(folder, 'goal.md')):
            continue
        chat = _object(os.path.join(folder, 'chat.json'))
        for message in chat.get('messages') if isinstance(chat.get('messages'), list) else []:
            if isinstance(message, dict) and message.get('kind') == 'goal' and _plain(message.get('text')) == asked:
                return dict(kind='chat', chat=folder, found='looked', **({'title': chat['title']} if isinstance(chat.get('title'), str) else {}),
                            **({'message': message['n']} if type(message.get('n')) is int else {}))
    return None


def _plain(text):
    return ' '.join(text.split()) if isinstance(text, str) else ''


def _started_in(run, made, repo, origin=None):
    """The agent's session that this run was started in: of those that began before its folder was made and went on after that, the
    one that names the folder first. Of the harness that its origin names, where there is one, else of any."""
    made, until = _made(run, made), time.monotonic() + LOOK_S
    if made is None:
        return None
    name, above = os.path.basename(run), os.path.basename(os.path.dirname(run))
    whole = re.compile(rb'%s(?:/|\\{1,4})%s(?![A-Za-z0-9_-])' % (re.escape(above.encode()), re.escape(name.encode())))
    timed = []
    for harness in [origin['harness']] if origin else LOOKED_IN:
        for other, path in _sessions(dict(origin or {}, harness=harness), repo or ''):
            try:
                changed = os.stat(path).st_mtime
            except OSError:
                continue
            if changed >= made - 1 and path.endswith('.jsonl'):
                timed.append((other, changed, harness, path))
    best = None
    for _other, _changed, harness, path in sorted(timed):       # one that ended soon after the run began is the likelier
        if time.monotonic() > until:
            break
        at = _named_at(path, name.encode(), whole, made)
        if at is not None and (best is None or at < best[0]):
            best = at, harness, path
    if best is None:
        return None
    session = _SESSION.search(os.path.basename(best[2]))
    return dict(kind='session', harness=best[1], session=session[0], at=best[0], found='looked') if session else None


def _sessions(origin, repo):
    """The files of a harness's sessions, each with whether it is one of another project."""
    if origin['harness'] == 'codex':        # only the file itself says it there
        for day in _codex_days(_codex_home(origin)):
            yield from ((False, path) for path in _entries(day))
        return
    if origin['harness'] == 'pi':
        kept, near = _pi_home(origin) / 'sessions', '--' + re.sub(r'[/\\:]', '-', repo.lstrip('/'))
    else:
        kept, near = _claude_home(origin) / 'projects', _project(repo)
    for folder in _entries(kept):
        other = not repo or not os.path.basename(folder).startswith(near)
        yield from ((other, path) for path in _entries(folder))


def _made(run, made):
    """When a run's folder was made, as far as its oldest file says it: before a planner, or any model of its own, was asked."""
    times = [made] if made else []
    for path in _entries(run):
        try:
            info = os.stat(path)
        except OSError:
            continue
        if stat.S_ISREG(info.st_mode):
            times.append(min(getattr(info, 'st_birthtime', info.st_mtime), info.st_mtime))
    return min(times) if times else None


def _named_at(path, name, whole, made):
    """When a session's file first names a run, or None: it does not, or it began after the run's folder was made."""
    try:
        with forge_posix.open_read(path, 'rb') as handle:
            began = _STAMP.search(handle.read(256 << 10))
            if began is None or (transcripts._when(began[1].decode('ascii', 'replace')) or made + 1) > made:
                return None
            with mmap.mmap(handle.fileno(), 0, access=mmap.ACCESS_READ) as held:
                found = held.find(name)
                while found >= 0 and not whole.search(held, max(0, found - 400), found + len(name) + 1):
                    found = held.find(name, found + 1)
                if found < 0:
                    return None
                line = held[held.rfind(b'\n', 0, found) + 1:max(found, held.find(b'\n', found))]
    except (OSError, ValueError):
        return None
    said = _STAMP.search(line)
    return transcripts._when(said[1].decode('ascii', 'replace')) if said else made
