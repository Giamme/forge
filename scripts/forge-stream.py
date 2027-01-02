#!/usr/bin/env python3
"""Runs a harness for forge-dispatch.sh, and keeps its event stream fit for a log.

  forge-stream.py <pi|kimi|copilot|qwen|vibe> [--model ID] -- CMD [ARGS...]

The command gets this process's standard input, folder and environment, and stays in its process group, so what
ends the group ends it too. What it writes comes out on standard output as one JSON object a line, and the exit code
is the command's, but for what is said below. The other harnesses need none of this; these do (probed with
pi 1.12.0, Kimi Code 2.12.0, Copilot CLI 1.0.129, Qwen Code 0.35.1 and Mistral Vibe 3.2.10):

  pi     repeats everything a command has printed so far each time it prints more, and each message whole at
         every token, turn and end: a command of 2,000 lines made a log of 6 MB. Only what is new goes on. Its
         JSON mode exits 0 when the provider refused the request, so a last message that ended in an error exits 1
         here. A model id its catalogue lacks can match a similar one, which would run the task on a model nobody
         named: that ends the run (--model).
  kimi   prints what its commands print, live and raw, on standard error, where a line can look like an event of its
         own. None of it goes on, but for the error it ends with, as {"role":"meta","type":"forge.error"}. Its
         stream says nothing of tokens; they are read from the session it leaves behind, as
         {"role":"meta","type":"forge.usage"}.

The next three come out as claude's stream-json (system, assistant, user, and one result at the end), which
everything that reads a log knows already:

  copilot  has a form of its own, and tells each piece of a word and of a command's output as it comes, then the
           whole again. What its subagents say stays out. Its tokens are in the file of --usage-output-file, and its
           last error in an event or, when it never began, on standard error.
  qwen     has claude's form, but counts what came from the cache among the input, and keeps an error where claude
           has none. It runs another model when it does not know the one it is asked for: that ends the run (--model).
  vibe     has a form of its own, one line for each thing that is finished. Its tokens, its error and why it stopped
           are in the folder of --output-dir, with a copy of the session and the whole configuration. So what forge
           needs is read from there, and the folder is deleted.

Standard library only.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import threading
import time

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_proc  # noqa: E402

ERROR_MAX = 4096
TAIL = 16 << 10
DRAIN_S = 5.0                # for what is still in the pipe, when something the command left running holds it open
# pi's events that only repeat what another one says: by their first bytes, for one can be megabytes long.
PI_REPEATS = tuple(b'{"type":"%s"' % kind for kind in (
    b'message_update', b'tool_execution_update', b'tool_execution_start', b'turn_start', b'turn_end'))
SESSION = re.compile(r'session_[A-Za-z0-9-]+')
COPILOT_EXIT = re.compile(r'\n?<shellId: \S+ completed with exit code (-?\d+)>\s*$')
QWEN_FAILED = re.compile(r'Output \(stdout and stderr combined\): (.*)\nExecution Error: .*\nExit Code: (-?\d+)\n', re.S)
QWEN_STATUS = re.compile(r'API Error: (\d{3})\b')
VIBE_STATUS = {'invalid_api_key': 401, 'model_unauthorized': 401, 'model_billing_denied': 402, 'rate_limit': 429}


def same_model(asked: str, ran: str) -> bool:
    """Whether the model pi says it runs is the one asked for: `id` or `provider/id`, and an id can have a slash."""
    asked, ran = asked.lower(), ran.lower()
    return asked == ran or asked.endswith('/' + ran)


class Stream:
    """What one harness's lines become. `line` gives the events to write for one; `end` those after the last."""

    own_errors = False           # its standard error stays out of the log, and `end` gets the last of it

    def __init__(self, model: str = '', argv: list | None = None) -> None:
        self.model, self.argv = model, argv or []
        self.stop = None         # why the command must not go on

    def line(self, raw: bytes) -> list:
        raise NotImplementedError

    def end(self, rc: int, errors: str) -> tuple:
        return rc, []


def parsed(raw: bytes):
    """The event of a line. A line that is no JSON (a warning of the runtime) comes back as its text, and None is
    for one without anything to say: blank, or JSON that was cut off."""
    text = raw.decode('utf-8', 'replace').strip()
    if not text.startswith('{'):
        return text or None
    try:
        return json.loads(text)
    except ValueError:
        return None


def slim(content):
    """Message content without what no reader of the log can use: a picture's bytes, a provider's signatures."""
    if not isinstance(content, list):
        return content
    kept = []
    for block in content:
        if isinstance(block, dict):
            block = {k: v for k, v in block.items() if not k.endswith('Signature')}
            if block.get('type') == 'image':
                block.pop('data', None)
        kept.append(block)
    return kept


class Pi(Stream):
    def __init__(self, model: str = '', argv: list | None = None) -> None:
        super().__init__(model, argv)
        self.last = {}

    def line(self, raw: bytes) -> list:
        if raw.startswith(PI_REPEATS):
            return []
        event = parsed(raw)
        if not isinstance(event, dict):
            return [event] if event else []
        kind = event.get('type')
        message = event.get('message') if isinstance(event.get('message'), dict) else {}
        if kind == 'message_start':
            ran = message.get('model')
            if message.get('role') == 'assistant' and self.model and isinstance(ran, str) and not same_model(self.model, ran):
                self.stop = (f'pi has no model {self.model} and would run {ran} instead; update pi, or name a model of '
                             '`pi --list-models` as provider/id')
            return []
        if kind == 'message_end':
            if message.get('role') != 'assistant':      # the prompt, and what tool_execution_end says
                return []
            self.last = message
            return [dict(event, message=dict(message, content=slim(message.get('content'))))]
        if kind == 'tool_execution_end' and isinstance(event.get('result'), dict):
            return [dict(event, result={'content': slim(event['result'].get('content'))})]
        if kind == 'agent_end':
            event.pop('messages', None)
        return [event]

    def end(self, rc: int, errors: str) -> tuple:
        if rc == 0 and self.last.get('stopReason') in ('error', 'aborted'):
            rc = 1
        return rc, []


class Kimi(Stream):
    own_errors = True

    def __init__(self, model: str = '', argv: list | None = None) -> None:
        super().__init__(model, argv)
        self.session = ''

    def line(self, raw: bytes) -> list:
        event = parsed(raw)
        if not isinstance(event, dict):
            return [event] if event else []
        named = event.get('session_id')
        if event.get('role') == 'meta' and isinstance(named, str) and SESSION.fullmatch(named):
            self.session = named
        return [event]

    def end(self, rc: int, errors: str) -> tuple:
        out = []
        usage = kimi_usage(self.session) if self.session else None
        if usage:
            out.append({'role': 'meta', 'type': 'forge.usage', 'usage': usage})
        if rc != 0:
            out.append({'role': 'meta', 'type': 'forge.error', 'content': last_error(errors)})
        return rc, out


class AsClaude(Stream):
    """One whose events become claude's. It keeps what the last of them, the result, is made of."""

    own_errors = True
    beside = ''                  # the flag of the command that names where it leaves its tokens

    def __init__(self, model: str = '', argv: list | None = None) -> None:
        super().__init__(model, argv)
        self.session, self.final, self.began = None, '', False
        named = [self.argv[at + 1] for at, word in enumerate(self.argv[:-1]) if word == self.beside]
        self.left = Path(named[0]) if named else None
        self.clear()             # an earlier run's would be taken for this one's

    def clear(self) -> None:
        if self.left is not None and self.left.is_dir() and not self.left.is_symlink():
            shutil.rmtree(self.left, ignore_errors=True)
        elif self.left is not None:
            try:
                self.left.unlink()
            except OSError:
                pass

    def read(self, name: str = '') -> dict:
        """What the command left behind, which is deleted then."""
        found = {}
        if self.left is not None:
            try:
                found = json.loads((self.left / name if name else self.left).read_text(encoding='utf-8', errors='replace'))
            except (OSError, ValueError):
                pass
            self.clear()
        return found if isinstance(found, dict) else {}

    def begin(self, when=None) -> list:
        if self.began:
            return []
        self.began = True
        return [timed({'type': 'system', 'subtype': 'init', 'session_id': self.session, 'model': self.model or None}, when)]

    def said(self, blocks: list, when=None) -> list:
        """What the model says: a text, a thought, a call of a tool."""
        texts = [block['text'] for block in blocks if block['type'] == 'text']
        if texts:
            self.final = texts[-1]
        return self.begin(when) + ([timed({'type': 'assistant', 'message': {'role': 'assistant', 'content': blocks}}, when)]
                                   if blocks else [])

    def answered(self, call, content: str, failed, when=None) -> list:
        """What a tool answers. failed: None where the harness does not say."""
        block = {'type': 'tool_result', 'tool_use_id': call, 'is_error': failed, 'content': content}
        return self.begin(when) + [timed({'type': 'user', 'message': {'role': 'user', 'content': [block]}}, when)]

    def result(self, rc: int, error: str, status, usage, **more) -> list:
        """The one event at the end. `usage`: (input, of that from the cache, output), or None."""
        event = {'type': 'result', 'subtype': 'success' if rc == 0 else 'error_during_execution', 'is_error': rc != 0,
                 'session_id': self.session, 'result': self.final if rc == 0 else error, **more}
        if rc != 0 and type(status) is int:
            event['api_error_status'] = status
        if usage and all(type(count) is int for count in usage):
            event['usage'] = claude_usage(*usage)
        return self.begin() + [event]


def timed(event: dict, when) -> dict:
    return event if when is None else dict(event, timestamp=when)


def claude_usage(whole: int, cached: int, output: int) -> dict:
    """claude counts what came from the cache beside the input, not in it."""
    return {'input_tokens': max(0, whole - cached), 'cache_read_input_tokens': cached, 'cache_creation_input_tokens': 0,
            'output_tokens': output}


def with_exit(output: str, code: str) -> str:
    """What a command printed, with its exit code, in the form grok has for the two."""
    return json.dumps({'output': output, 'exit_code': int(code)})


class Copilot(AsClaude):
    beside = '--usage-output-file'

    def __init__(self, model: str = '', argv: list | None = None) -> None:
        super().__init__(model, argv)
        self.error = {}

    def line(self, raw: bytes) -> list:
        event = parsed(raw)
        if not isinstance(event, dict):
            return [event] if event else []
        kind, when = event.get('type'), event.get('timestamp')
        data = event.get('data') if isinstance(event.get('data'), dict) else {}
        if event.get('ephemeral') or event.get('agentId'):       # a piece of what comes whole, or a subagent's
            return []
        if kind == 'session.start':
            self.session, self.model = data.get('sessionId'), data.get('selectedModel') or self.model
            return self.begin(when)
        if kind == 'assistant.message':
            self.error, blocks = {}, []
            if data.get('reasoningText'):
                blocks.append({'type': 'thinking', 'thinking': data['reasoningText']})
            if isinstance(data.get('content'), str) and data['content'].strip():
                blocks.append({'type': 'text', 'text': data['content']})
            for call in data.get('toolRequests') or []:
                blocks.append({'type': 'tool_use', 'id': call.get('toolCallId'), 'name': call.get('name'),
                               'input': call.get('arguments')})
            return self.said(blocks, when)
        if kind == 'tool.execution_complete':
            told, failed = (data.get(key) if isinstance(data.get(key), dict) else {} for key in ('result', 'error'))
            content = told.get('content')
            content = content if isinstance(content, str) else str(failed.get('message') or '')
            code = COPILOT_EXIT.search(content)
            content = with_exit(content[:code.start()], code.group(1)) if code else content
            return self.answered(data.get('toolCallId'), content, data.get('success') is False, when)
        if kind == 'session.error':
            self.error = data
        return []

    def end(self, rc: int, errors: str) -> tuple:
        left = self.read()
        if rc >= 128 and not self.error:         # it was ended: there is no result
            return rc, []
        counts = [told.get('usage') for told in (left.get('modelMetrics') or {}).values() if isinstance(told, dict)]
        usage = None
        if counts and all(isinstance(count, dict) for count in counts):
            usage = [sum(count.get(key) or 0 for count in counts) for key in ('inputTokens', 'cacheReadTokens', 'outputTokens')]
        error = str(self.error.get('message') or '') or last_error(errors)
        return rc, self.result(rc, error[:ERROR_MAX], self.error.get('statusCode'), usage)


class Qwen(AsClaude):
    own_errors = False

    def line(self, raw: bytes) -> list:
        event = parsed(raw)
        if not isinstance(event, dict):
            return [event] if event else []
        kind = event.get('type')
        message = event.get('message') if isinstance(event.get('message'), dict) else {}
        if kind == 'stream_event':
            return []
        self.session = event.get('session_id') or self.session
        if kind == 'system' and event.get('subtype') == 'init':
            self.began = True
        ran = event.get('model') if kind == 'system' else message.get('model')
        if self.model and isinstance(ran, str) and ran and not event.get('parent_tool_use_id') and not same_model(self.model, ran):
            self.stop = (f'qwen does not know the model {self.model} and would run {ran} instead; name one that `/model` lists '
                         'in qwen, or sign in to the provider that has it')
            return []
        for holder in (event, message):
            usage = holder.get('usage')
            if isinstance(usage, dict):
                counts = [usage.get(key) or 0 for key in ('input_tokens', 'cache_read_input_tokens', 'output_tokens')]
                holder['usage'] = claude_usage(*counts) if all(type(count) is int for count in counts) else None
        for block in message.get('content') if isinstance(message.get('content'), list) else []:
            failed = QWEN_FAILED.search(block['content']) if isinstance(block, dict) and isinstance(block.get('content'), str) else None
            if failed and block.get('is_error'):
                block['content'] = with_exit(*failed.groups())
        if kind != 'result':
            return [event]
        error = event.pop('error', None)
        if event.get('is_error') and isinstance(error, dict):
            event['result'] = str(error.get('message') or '')[:ERROR_MAX]
            status = QWEN_STATUS.search(event['result'])
            if status:
                event['api_error_status'] = int(status.group(1))
        return self.begin() + [event]            # one that never began says nothing but its result


class Vibe(AsClaude):
    beside = '--output-dir'

    def line(self, raw: bytes) -> list:
        event = parsed(raw)
        if not isinstance(event, dict):
            return [event] if event else []
        kind, began, ended = event.get('type'), event.get('createdAt'), event.get('updatedAt')
        self.session = self.session or event.get('sessionId')
        if kind == 'reasoning' and event.get('text'):
            return self.said([{'type': 'thinking', 'thinking': event['text']}], began)
        if kind == 'message' and event.get('role') == 'assistant':
            text = '\n'.join(block['text'] for block in event.get('content') or []
                             if isinstance(block, dict) and isinstance(block.get('text'), str))
            return self.said([{'type': 'text', 'text': text}] if text.strip() else [], began)
        if kind != 'effect':
            return []
        detail, state = (event.get(key) if isinstance(event.get(key), dict) else {} for key in ('detail', 'state'))
        name = str(detail.get('toolName') or 'tool').removeprefix('file_system.')
        failed = state.get('status') == 'failed'
        told = state.get('outputText') or ''
        if not told and isinstance(state.get('error'), dict):
            told = state['error'].get('message') or ''
        if not told and detail.get('kind') == 'file_read' and isinstance(state.get('output'), dict):
            told = state['output'].get('content') or ''
        # A command that ran is completed, whatever its exit code: that is not told.
        unsaid = detail.get('kind') == 'shell' and not failed
        return (self.said([{'type': 'tool_use', 'id': event.get('id'), 'name': name, 'input': detail.get('input')}], began)
                + self.answered(event.get('id'), str(told), None if unsaid else failed, ended))

    def end(self, rc: int, errors: str) -> tuple:
        left = self.read('export.json')
        error = left.get('error') if isinstance(left.get('error'), dict) else {}
        if rc >= 128 and not error:
            return rc, []
        if rc == 0 and error:
            rc = 1
        counts = left.get('usage') if isinstance(left.get('usage'), dict) else {}
        usage = [counts.get(key) for key in ('input_tokens', 'cached_input_tokens', 'output_tokens')]
        more = {'stop_reason': 'max_tokens'} if left.get('stop_reason') == 'length' else {}
        if left.get('cost_usd'):
            more['total_cost_usd'] = left['cost_usd']
        text = str(error.get('message') or '') or last_error(errors)
        return rc, self.result(rc, text[:ERROR_MAX], VIBE_STATUS.get(error.get('code')), usage, **more)


def last_error(text: str) -> str:
    """The error a CLI ended with: from its last line that says `error:` on, else its last lines."""
    lines = [line for line in re.sub(r'\x1b\[[0-9;]*[A-Za-z]', '', text).splitlines() if line.strip()]
    at = [i for i, line in enumerate(lines) if line.lower().startswith('error:')]
    return '\n'.join(lines[at[-1]:] if at else lines[-3:])[:ERROR_MAX]


def kimi_usage(session: str, home: str | None = None) -> dict | None:
    """The tokens of a session: the sum over its agents, or None where there is no count."""
    root = Path(home or os.environ.get('KIMI_CODE_HOME') or Path.home() / '.kimi-code') / 'sessions'
    total, found = {'inputOther': 0, 'output': 0, 'inputCacheRead': 0, 'inputCacheCreation': 0}, False
    try:
        for wire in root.glob(f'*/{session}/agents/*/wire.jsonl'):
            with wire.open(encoding='utf-8', errors='replace') as handle:
                for line in handle:
                    if '"usage.record"' not in line:
                        continue
                    try:
                        event = json.loads(line)
                    except ValueError:
                        continue
                    usage = event.get('usage') if isinstance(event, dict) and event.get('type') == 'usage.record' else None
                    if not isinstance(usage, dict):
                        continue
                    found = True
                    for key in total:
                        if type(usage.get(key)) is int:
                            total[key] += usage[key]
    except OSError:
        return None
    return total if found else None


STREAMS = {'pi': Pi, 'kimi': Kimi, 'copilot': Copilot, 'qwen': Qwen, 'vibe': Vibe}


def end(child: subprocess.Popen) -> None:
    """The command is asked to end. On Windows that ends what npm's pi.cmd started as well, which is the CLI itself."""
    if child.poll() is None:
        if forge_proc.IS_WINDOWS:
            forge_proc.win_end_tree(child.pid)
        else:
            child.terminate()


def write(events: list) -> None:
    for event in events:
        data = memoryview((event if isinstance(event, str) else json.dumps(event)).encode('utf-8', 'replace') + b'\n')
        while data:
            data = data[os.write(1, data):]


def run(harness: str, model: str, argv: list) -> int:
    stream = STREAMS[harness](model, argv)
    own_errors = stream.own_errors
    try:
        child = subprocess.Popen(forge_proc.resolve_win_command(argv)[1], stdout=subprocess.PIPE,
                                 stderr=subprocess.PIPE if own_errors else None)
    except OSError as error:
        print(f'error: cannot start {argv[0]}: {error.strerror or error}', file=sys.stderr)
        return 127 if isinstance(error, FileNotFoundError) else 126

    # Whoever ends this ends the command: a TERM goes on to it, and its end is waited for as ever.
    def forward(_signum, _frame) -> None:
        end(child)

    signal.signal(signal.SIGTERM, forward)
    tail = bytearray()

    def read_errors() -> None:
        for chunk in iter(lambda: os.read(child.stderr.fileno(), 65536), b''):
            tail.extend(chunk)
            del tail[:-TAIL]

    def read_events() -> None:
        for raw in child.stdout:
            write(stream.line(raw))
            if stream.stop:
                end(child)
                return

    readers = [threading.Thread(target=read_events, daemon=True)]
    if own_errors:
        readers.append(threading.Thread(target=read_errors, daemon=True))
    for reader in readers:
        reader.start()
    rc = forge_proc.wait_as_it(child)
    rc = rc if rc >= 0 else 128 - rc        # a signal ended it, said as a shell says it
    until = time.monotonic() + DRAIN_S
    for reader in readers:
        reader.join(max(0.0, until - time.monotonic()))
    if stream.stop:
        print(f'error: {stream.stop}', file=sys.stderr, flush=True)
        return rc or 1
    rc, more = stream.end(rc, bytes(tail).decode('utf-8', 'replace'))
    write(more)
    return rc


def main(argv: list) -> int:
    model = ''
    try:
        split = argv.index('--')
        own, command = argv[:split], argv[split + 1:]
        harness = own.pop(0)
        if own:
            flag, model = own
            if flag != '--model':
                raise ValueError
        if harness not in STREAMS or not command:
            raise ValueError
    except (ValueError, IndexError):
        print('usage: forge-stream.py <pi|kimi|copilot|qwen|vibe> [--model ID] -- CMD [ARGS...]', file=sys.stderr)
        return 2
    return run(harness, model, command)


if __name__ == '__main__':
    code = main(sys.argv[1:])
    sys.stdout.flush()
    os._exit(code)              # a reader can still wait for a pipe that something left running holds
