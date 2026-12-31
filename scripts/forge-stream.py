#!/usr/bin/env python3
"""Runs pi or Kimi Code for forge-dispatch.sh, and keeps their event stream fit for a log.

  forge-stream.py <pi|kimi> [--model ID] -- CMD [ARGS...]

The command gets this process's standard input, folder and environment, and stays in its process group, so what
ends the group ends it too. What it writes comes out on standard output as one JSON object a line, and the exit code
is the command's, but for what is said below. The other harnesses need none of this; these two do (probed with
pi 1.12.0 and Kimi Code 2.12.0):

  pi     repeats everything a command has printed so far each time it prints more, and each message whole at
         every token, turn and end: a command of 2,000 lines made a log of 6 MB. Only what is new goes on. Its
         JSON mode exits 0 when the provider refused the request, so a last message that ended in an error exits 1
         here. A model id its catalogue lacks can match a similar one, which would run the task on a model nobody
         named: that ends the run (--model).
  kimi   prints what its commands print, live and raw, on standard error, where a line can look like an event of its
         own. None of it goes on, but for the error it ends with, as {"role":"meta","type":"forge.error"}. Its
         stream says nothing of tokens; they are read from the session it leaves behind, as
         {"role":"meta","type":"forge.usage"}.

Standard library only.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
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


def same_model(asked: str, ran: str) -> bool:
    """Whether the model pi says it runs is the one asked for: `id` or `provider/id`, and an id can have a slash."""
    asked, ran = asked.lower(), ran.lower()
    return asked == ran or asked.endswith('/' + ran)


class Stream:
    """What one harness's lines become. `line` gives the events to write for one; `end` those after the last."""

    def __init__(self, model: str = '') -> None:
        self.model = model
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
    def __init__(self, model: str = '') -> None:
        super().__init__(model)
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
    def __init__(self, model: str = '') -> None:
        super().__init__(model)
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


STREAMS = {'pi': Pi, 'kimi': Kimi}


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
    stream = STREAMS[harness](model)
    own_errors = harness == 'kimi'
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
        print('usage: forge-stream.py <pi|kimi> [--model ID] -- CMD [ARGS...]', file=sys.stderr)
        return 2
    return run(harness, model, command)


if __name__ == '__main__':
    code = main(sys.argv[1:])
    sys.stdout.flush()
    os._exit(code)              # a reader can still wait for a pipe that something left running holds
