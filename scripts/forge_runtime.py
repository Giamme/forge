"""Offline runtime support; no provider requests or third-party dependencies.

forge-runtime.py is its command line, started about twenty times in a one-task run, so what one command alone
needs (forge_proc, hashlib, the patterns of a failure) is loaded where it is used.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import shutil
import sys
import time

from forge_phase import phase, shared_clock, write_json


def _dataset(hook: str, *args) -> None:
    """Hand an execution to the run dataset (scripts/forge_dataset/).

    Fail-open by contract: a capture problem lands in the dataset's errors.log and never
    changes what this command prints, returns or exits with. begin()'s stdout is the
    attempt path the shell reads, so nothing here may print.
    """
    if os.environ.get('FORGE_DATASET', 'on').strip().lower() in ('off', '0', 'no', 'false'):
        return
    try:
        from forge_dataset import capture
        getattr(capture, hook)(*args)
    except Exception:
        pass


def capability_help(cache: str, registry: str, recipe: str, command: list[str]) -> str:
    import hashlib
    import subprocess
    import forge_proc
    binary, exec_command = forge_proc.resolve_win_command(command)
    stat = binary.stat()
    identity = [
        str(binary), stat.st_dev, stat.st_ino, stat.st_size,
        stat.st_mtime_ns, stat.st_ctime_ns, command[1:],
        hashlib.sha256(Path(registry).read_bytes()).hexdigest(),
        hashlib.sha256(Path(recipe).read_bytes()).hexdigest(),
    ]
    key = hashlib.sha256(json.dumps(identity).encode()).hexdigest()
    root = Path(cache)
    root.mkdir(parents=True, exist_ok=True)
    path = root / key
    if path.exists():
        return path.read_text()
    result = subprocess.run(exec_command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    if result.returncode:
        raise RuntimeError(result.stdout.decode(errors='replace'))
    temporary = root / (key + '.' + os.urandom(16).hex())
    temporary.write_bytes(result.stdout)
    temporary.replace(path)
    return result.stdout.decode(errors='replace')


def begin(root: str, role: str) -> Path:
    attempt = Path(root) / 'attempts' / (role + '-' + os.urandom(16).hex())
    attempt.mkdir(parents=True)
    now = shared_clock()
    write_json(attempt / 'metrics.json', {
        'role': role, 'started': now, 'wall_started': time.time(),
        'phase': 'preparation', 'phase_started': now,
        'elapsed_s': {key: 0.0 for key in (
            'preparation', 'preflight', 'model', 'snapshot', 'verification',
        )},
        'exit_code': None,
        # A shadow review (forge-shadow.py) is spend like any other dispatch, but no
        # result: report keeps it apart from the reviews whose verdicts decided something.
        **({'shadow': True} if os.environ.get('FORGE_SHADOW') == '1' else {}),
    })
    _dataset('on_begin', str(attempt), root, role)
    return attempt


CLOCK_EVERY_S = 1.0
CLOCK_STOP_POLL_S = 0.05   # how soon the sampler notices `<out>.stop`


class _ClockStop(Exception):
    pass


def clock(log: str, out: str, every: str | None = None) -> None:
    """When the harness log grew: one `<epoch seconds> <bytes>` line in `out` for each sample that saw a new
    size, the first at the start. codex's, grok's and kimi's events carry no time of their own, so forge-ui times
    them from this. Runs beside the harness until `<out>.stop` exists (dispatch creates it once the harness exited),
    a TERM, or the dispatch that started it is gone, and ends with one last sample. A stop file, unlike a
    signal, cannot arrive before the sampler is ready: one that starts late still records the log's final
    size (#84). Advisory: nothing reads its exit."""
    import signal
    import forge_proc

    def stop(signum: int, frame: object) -> None:
        raise _ClockStop()

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    parent, period, last = os.getppid(), float(every) if every else CLOCK_EVERY_S, -1
    stop_file = out + '.stop'

    def sample() -> None:
        nonlocal last
        # A TERM waits until the line is whole: it is delivered when the mask is lifted.
        with forge_proc.mask_sigterm():
            try:
                size = os.stat(log).st_size
                if size != last:
                    with open(out, 'a') as stream:
                        stream.write('%.3f %d\n' % (time.time(), size))
                    last = size
            except OSError:
                pass

    try:
        while os.getppid() == parent and not os.path.exists(stop_file):
            sample()
            deadline = time.monotonic() + period
            while time.monotonic() < deadline and not os.path.exists(stop_file):
                time.sleep(min(CLOCK_STOP_POLL_S, period))
    except _ClockStop:
        pass
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    sample()


def token_count(value: object) -> int | None:
    return value if type(value) is int and value >= 0 else None


# Harnesses whose log is a stream of JSON events rather than the answer itself.
STRUCTURED = ('codex', 'claude', 'openclaude', 'grok', 'opencode', 'pi', 'kimi', 'copilot', 'qwen', 'vibe')
# Those of them whose events are claude's, `result` at the end: forge-stream.py makes the last three so.
CLAUDE_SHAPED = ('claude', 'openclaude', 'grok', 'copilot', 'qwen', 'vibe')


def _opencode_final(events: list) -> str:
    """opencode's answer: the text of its last step, after its last tool call."""
    final, step = '', []
    for event in events:
        kind = event.get('type')
        if kind in ('step_start', 'tool_use'):
            step = []
        elif kind == 'text':
            part = event.get('part')
            text = part.get('text') if isinstance(part, dict) else None
            if isinstance(text, str) and text.strip():
                step.append(text)
                final = '\n'.join(step)
    return final


def _pi_messages(events: list) -> list:
    """What pi's model said, turn by turn (forge-stream.py keeps the one event that ends each message)."""
    messages = [e.get('message') for e in events if e.get('type') == 'message_end']
    return [m for m in messages if isinstance(m, dict) and m.get('role') == 'assistant']


def _pi_text(message: dict) -> str:
    content = message.get('content') if isinstance(message.get('content'), list) else []
    return '\n'.join(b['text'] for b in content if isinstance(b, dict) and b.get('type') == 'text' and isinstance(b.get('text'), str))


def _spoken_final(events: list, harness: str) -> str:
    """pi's or kimi's answer: the text of the last message that has any."""
    if harness == 'pi':
        said = [_pi_text(m) for m in _pi_messages(events)]
    else:
        said = [e['content'] for e in events if e.get('role') == 'assistant' and isinstance(e.get('content'), str)]
    return next((text for text in reversed(said) if text.strip()), '')


def _spoken_errors(events: list, harness: str) -> list:
    """What pi or kimi ended on when it ended in an error: one that a retry got over is none."""
    if harness == 'pi':
        last = (_pi_messages(events) or [{}])[-1]
        return [str(last.get('errorMessage') or last['stopReason'])] if last.get('stopReason') in ('error', 'aborted') else []
    return [e['content'] for e in events if e.get('type') == 'forge.error' and isinstance(e.get('content'), str)]


def output_cutoff(events: list, harness: str) -> str | None:
    """Why the model stopped mid-answer when it hit its output limit (#277), else None: opencode's
    last `step_finish` has reason `length`, as has pi's last message; claude's (and its kin's) last result
    has stop_reason `max_tokens`. kimi, copilot and qwen do not say. The model was working, so this is its attempt running out of room, not
    infrastructure."""
    if harness == 'opencode':
        steps = [e for e in events if e.get('type') == 'step_finish']
        part = steps[-1].get('part') if steps else None
        if not isinstance(part, dict) or part.get('reason') != 'length':
            return None
        tokens = part.get('tokens') if isinstance(part.get('tokens'), dict) else {}
        out = token_count(tokens.get('output'))
        return ('opencode stopped its last step at the output limit%s before it replied'
                % (' (%d output tokens)' % out if out is not None else ''))
    if harness == 'pi':
        last = (_pi_messages(events) or [{}])[-1]
        return 'pi stopped at the output limit before it replied' if last.get('stopReason') == 'length' else None
    if harness in CLAUDE_SHAPED:
        results = [e for e in events if e.get('type') == 'result']
        if results and results[-1].get('stop_reason') == 'max_tokens':
            return '%s stopped at the output limit (stop_reason max_tokens) before it replied' % harness
    return None


def extract(log: str, harness: str) -> tuple[str | None, dict[str, int | None]]:
    usage = dict(input_tokens=None, cached_input_tokens=None, output_tokens=None)
    final = None
    if harness == 'opencode':
        events = _events(log)[0]
        for event in events:
            part = event.get('part')
            tokens = part.get('tokens') if event.get('type') == 'step_finish' and isinstance(part, dict) else None
            if not isinstance(tokens, dict):
                continue
            cache = tokens.get('cache') if isinstance(tokens.get('cache'), dict) else {}
            # input counts what was read from and written to the cache, as claude's does
            for key, parts in (('input_tokens', (tokens.get('input'), cache.get('read'), cache.get('write'))),
                               ('cached_input_tokens', (cache.get('read'),)),
                               ('output_tokens', (tokens.get('output'), tokens.get('reasoning')))):
                counts = [token_count(v) for v in parts if v is not None]
                if counts and all(v is not None for v in counts):
                    usage[key] = (usage[key] or 0) + sum(counts)
        return _opencode_final(events) or None, usage
    if harness in ('pi', 'kimi'):
        events = _events(log)[0]
        if harness == 'pi':
            counts = [m.get('usage') for m in _pi_messages(events)]
            keys = (('input', 'cacheRead', 'cacheWrite'), ('cacheRead',), ('output',))
        else:
            counts = [e.get('usage') for e in events if e.get('type') == 'forge.usage']
            keys = (('inputOther', 'inputCacheRead', 'inputCacheCreation'), ('inputCacheRead',), ('output',))
        for count in counts:
            for key, parts in zip(usage, keys):
                values = [token_count(count.get(part)) for part in parts] if isinstance(count, dict) else [None]
                if all(v is not None for v in values):
                    usage[key] = (usage[key] or 0) + sum(values)
        return _spoken_final(events, harness) or None, usage
    for line in log.splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if not isinstance(event, dict):
            continue
        native = event.get('usage')
        if not isinstance(native, dict):
            native = {}
        if harness == 'codex' and event.get('type') == 'turn.completed':
            for key in usage:
                value = token_count(native.get(key))
                if value is not None:
                    usage[key] = (usage[key] or 0) + value
        if harness == 'codex' and event.get('type') == 'item.completed':
            item = event.get('item')
            if isinstance(item, dict) and item.get('type') == 'agent_message':
                if isinstance(item.get('text'), str):
                    final = item['text']
        # claude's and openclaude's stream-json and grok's streaming-messages-json end in the same
        # `result` event, token buckets included.
        if harness in CLAUDE_SHAPED and event.get('type') == 'result':
            if isinstance(event.get('result'), str):
                final = event['result']
            # Claude reports uncached, cache-read and cache-creation separately.
            parts = [token_count(native.get(key)) for key in (
                'input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens',
            )]
            usage['input_tokens'] = sum(parts) if all(v is not None for v in parts) else None
            usage['cached_input_tokens'] = token_count(native.get('cache_read_input_tokens'))
            usage['output_tokens'] = token_count(native.get('output_tokens'))
    return final, usage


# --- the role's reply when a later turn answered a background task (#270) --------------
# Since #110 forge waits for a dispatch's background tasks, so the model can take another turn after
# it returned its reply ("the background find finished; the plan I gave stands"). That turn's result
# is the last one and lacks what the role returns: the planner's plan was refused and nothing was
# built. The reply is then the latest result that carries it.
REPLY_MARKERS = {
    'planner': ('forge-plan block', re.compile(r'^```forge-plan[ \t]*\r?$', re.M)),
    'qa': ('FORGE_VERDICT line', re.compile(r'^FORGE_VERDICT: (PASS|FAIL)\b', re.M)),
}


def role_reply(text: str, harness: str, role: str, final: str | None) -> tuple[str | None, str | None]:
    """(reply, note): `final` unless the role must return a marked reply, `final` lacks the marker and
    an earlier result of the session has it; the note says so."""
    what, marker = REPLY_MARKERS.get(role, (None, None))
    if marker is None or harness not in CLAUDE_SHAPED or final is None or marker.search(final):
        return final, None
    results = [e['result'] for e in _events(text)[0] if e.get('type') == 'result' and isinstance(e.get('result'), str)]
    for body in reversed(results[:-1]):
        if marker.search(body):
            return body, ('forge: %s: its last reply has no %s, so its earlier reply that has one is used '
                          '(a later turn answered a background task)' % (role, what))
    return final, None


def session_id(log: str, harness: str) -> str | None:
    """The harness session this dispatch ran in, or None.

    claude and openclaude name it session_id on the stream-json init line and
    again on the result line. The init line wins. The result line is used when
    there is no init line, or that line has no session_id. A session_id that is
    present but not a string is not a session, and the result line does not
    replace it. codex names it thread_id on the first thread.started line.
    Any other harness, a missing id, or an id that is not a plain string is None.
    """
    if harness not in ('claude', 'openclaude', 'codex'):
        return None
    saw_init = False
    result_id = None
    for line in log.splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if not isinstance(event, dict):
            continue
        if harness == 'codex':
            if event.get('type') == 'thread.started':
                value = event.get('thread_id')
                return value if type(value) is str else None
            continue
        kind = event.get('type')
        if not saw_init and kind == 'system' and event.get('subtype') == 'init':
            saw_init = True
            if 'session_id' in event:
                value = event.get('session_id')
                return value if type(value) is str else None
        elif kind == 'result' and 'session_id' in event:
            result_id = event.get('session_id')
    return result_id if type(result_id) is str else None


_TIER_UNSUPPORTED = 'is not advertised as supported for model'


def read_speed(log: str, harness: str) -> tuple[str | None, str | None]:
    """The speed the harness actually ran at, and why it was not fast.

    claude: `usage.speed` of the last result, and `fast_mode_disabled_reason` when
    that speed is not `fast`. codex: `default` and the error message when an
    `item.completed` error says the tier is not advertised for the model; otherwise
    the stream says nothing. Any other harness, or a log that does not say, is unknown.
    """
    if harness == 'codex':
        reason = None
        for event in _events(log)[0]:
            if event.get('type') != 'item.completed':
                continue
            item = event.get('item')
            if not isinstance(item, dict) or item.get('type') != 'error':
                continue
            message = item.get('message')
            if isinstance(message, str) and _TIER_UNSUPPORTED in message:
                reason = message
        return ('default', reason) if reason else (None, None)
    if harness != 'claude':
        return None, None
    speed = reason = None
    saw = False
    for event in _events(log)[0]:
        if event.get('type') != 'result':
            continue
        saw = True
        usage = event.get('usage')
        value = usage.get('speed') if isinstance(usage, dict) else None
        speed = value if isinstance(value, str) and value else None
        disabled = event.get('fast_mode_disabled_reason')
        reason = disabled if isinstance(disabled, str) and disabled else None
    if not saw or not speed:
        return None, None
    if speed == 'fast':
        return speed, None
    return speed, reason


def speed_note(harness: str, asked: str | None, speed: str | None, reason: str | None) -> str | None:
    """The one line to print when `asked` is fast and the log ran slower, else None."""
    if asked != 'fast' or not speed or speed == 'fast':
        return None
    if harness == 'claude' and reason:
        return '%s ran at %s speed: fast mode is unavailable (%s)' % (harness, speed, reason)
    if reason:
        return '%s ran at %s speed: %s' % (harness, speed, reason)
    return '%s ran at %s speed' % (harness, speed)


def _resolved_service_tier(root: Path, role: str) -> str | None:
    path = root / (role + '.resolved')
    if not path.exists():
        return None
    found = None
    prefix = 'service_tier='
    for line in path.read_text(errors='replace').splitlines():
        if line.startswith(prefix):
            found = line[len(prefix):].strip() or None
    return found


def speed_command(log: str, harness: str) -> None:
    """Print the slower-speed note for a log, or nothing. Exit stays 0."""
    try:
        text = Path(log).read_text(errors='replace')
    except OSError:
        return
    speed, reason = read_speed(text, harness)
    note = speed_note(harness, 'fast', speed, reason)
    if note:
        print(note)


def finish(attempt: str, root: str, role: str, harness: str, rc: str) -> None:
    try:
        _finish(Path(attempt), Path(root), role, harness, rc)
    finally:
        # In `finally`, so an extraction or copy error above cannot lose the record.
        _dataset('on_finish', str(attempt), str(root), role, harness, rc)


def _finish(attempt: Path, root: Path, role: str, harness: str, rc: str) -> None:
    log = root / (role + '.log')
    last = root / (role + '.last')
    structured = harness in STRUCTURED
    text = log.read_text(errors='replace') if structured and log.exists() else ''
    final, usage = extract(text, harness)
    final, note = role_reply(text, harness, role, final)
    if note:
        print(note, file=sys.stderr)
    found = session_id(text, harness)
    speed, speed_reason = read_speed(text, harness)
    if not last.exists() or not last.stat().st_size:
        if final is not None:
            last.write_text(final + '\n')
        elif not structured and harness != 'pipeline' and log.exists():
            shutil.copyfile(log, last)
    path = attempt / 'metrics.json'
    data = json.loads(path.read_text())
    prompt = root / (role + '.prompt')
    prompt_ready = (attempt / 'prompt.ready').exists() and prompt.exists()
    data.update(
        harness=harness,
        prompt_bytes=prompt.stat().st_size if prompt_ready else None,
        session_id=found,
        service_tier=_resolved_service_tier(root, role),
        speed=speed,
        speed_reason=speed_reason,
        **usage,
    )
    infra = root / (role + '.infra')
    data['infra_class'] = None
    if infra.exists():
        for line in infra.read_text(errors='replace').splitlines():
            if line.startswith('class='):
                data['infra_class'] = line[len('class='):].strip() or None
    # Drop a stale id first. A dispatch that published none must not leave the
    # previous one for a later round to continue.
    session_path = root / (role + '.session')
    session_path.unlink(missing_ok=True)
    if found is not None:
        session_path.write_text(found + '\n')
    observe_skills(root / (role + '.skills'), text, harness)
    for suffix in ('prompt', 'last', 'log', 'clock', 'resolved', 'cmd', 'timedout', 'settled', 'infra', 'cutoff',
                   'orphans', 'session', 'continue', 'skills'):
        if suffix == 'prompt' and not prompt_ready:
            continue
        source = root / (role + '.' + suffix)
        if source.exists():
            shutil.copyfile(source, attempt / source.name)
    write_json(path, data)
    # Include extraction and artifact-copy cost in total, even on failed attempts.
    phase(str(attempt), 'complete', rc)


# --- infrastructure failure classification --------------------------------------
# Called by forge-dispatch.sh right after the harness exits, from the LOG: $ROLE.last
# only exists later (the EXIT trap's `finish` writes it), and a harness that failed on
# quota or auth never produced a final message to read anyway.
#
# The point of the class is to tell "the model's work was bad" apart from "the model
# never got to work" so a caller can pause and retry instead of spending an attempt. A
# false positive pauses a run that should have failed; a false negative is today's
# behaviour. So every pattern is a strong phrase, and prose is never scanned when the
# harness exited 0 with a real final message.
INFRA_TAIL_BYTES = 2048
RETRY_CAP_S = 31 * 24 * 3600     # the furthest end of a limit that is believed: a month's
# "try again at 5:11 PM" is any moment of that minute: what told it left the seconds out.
CLOCK_STEP_S = 60
# A time that has just passed is still the one that was meant: two clocks differ, or the limit lifts a little late. The
# same words are taken for tomorrow's only once this is over.
CLOCK_LATE_S = 300
DETAIL_MAX = 200



class _P:
    """A pattern, compiled when it is first used: compiling them all took longer than the rest of a start."""

    def __init__(self, pattern: str, flags: int = 0) -> None:
        self._made = (pattern, flags)

    def __getattr__(self, name: str):
        return getattr(re.compile(*self._made), name)


# "HTTP 401", "HTTP/1.1 401", "status code 401", `"status": 429`, "error: 401", "code 401".
_HTTP_CODE = r"\b(?:http(?:/\d(?:\.\d)?)?|status(?:[ _]code)?|error(?: code)?|code)\b\W{0,10}%s\b"
INFRA_PATTERNS = (
    ('auth', (
        _P(r"\bunauthori[sz]ed\b", re.I),
        _P(r"\binvalid[ _-]?(?:x-)?api[ _-]?key\b", re.I),
        _P(r"\binvalid (?:access |auth |bearer )?(?:token|credentials?)\b", re.I),
        _P(r"\b(?:not|never) (?:logged|signed) in\b", re.I),
        _P(r"\blog ?in required\b|\bplease (?:run )?/?log ?in\b|\brun /login\b", re.I),
        _P(r"\bauthenticat\w* (?:failed|failure|error|required)\b|\bfailed to authenticate\b|\bauthentication_error\b", re.I),
        _P(r"\bAuthenticateToken\b"),
        _P(r"\b(?:oauth |access |auth |refresh |api )?token (?:has |is |was )?(?:expired|revoked)\b|\bexpired (?:oauth |access |auth )?token\b", re.I),
        _P(r"\b(?:no|missing) api[ _-]?key\b|\bcould not resolve authentication method\b", re.I),
        # as copilot, qwen and vibe say it when nobody has signed in
        _P(r"\bno authentication information found\b|\bno auth type is selected\b|\bmissing [A-Z0-9_]+_API_KEY\b", re.I),
        _P(_HTTP_CODE % '40[13]' + r"|\b40[13]\b\W{0,3}(?:unauthori[sz]ed|forbidden)\b", re.I),
    )),
    # Order is priority: the first class with a matching phrase wins (auth > usage_limit > budget >
    # capacity > rate_limit > provider_down > network). A usage limit that also mentions credits
    # is a usage limit: the window resets, the money does not run out.
    ('usage_limit', (
        _P(r"\busage[ _-]?limit\b", re.I),
        # "You've hit your limit", "hit your session limit", "reached the weekly limit"; but not
        # "reached the context limit", which is the model's problem rather than the account's.
        _P(r"\b(?:hit|reached|exceeded) (?:your|the) (?:(?:usage|session|weekly|daily|monthly|hourly|"
           r"5-hour|five-hour|spend\w*|credit|token|message|request|plan|org\w*) )?limits?\b", re.I),
        _P(r"(?<!context )(?<!rate )(?<!rate-)(?<!rate_)\blimit (?:reached|exceeded)\b", re.I),
        _P(r"\b(?:session|weekly|daily|monthly|5-hour|five-hour) limit\b", re.I),
    )),
    # Money that is gone. A bare "billing" is not a phrase: it would match "billing.ts" in a stack trace.
    ('budget', (
        _P(r"\bquota (?:exceeded|exhausted|reached)\b|\bexceeded (?:your |the )?(?:current )?quota\b|\binsufficient[ _-]quota\b|\bout of (?:credits|quota)\b", re.I),
        _P(r"\binsufficient (?:balance|credits?|funds)\b", re.I),
        _P(r"\bcredit balance (?:is )?too low\b", re.I),
        _P(r"\bpayment required\b|\bbilling (?:hard )?limit\b|\bbilling (?:issue|error|details|not active)\b|\bcheck your (?:plan and )?billing\b", re.I),
        _P(_HTTP_CODE % '402', re.I),
    )),
    # A model at capacity for everyone who asks it.
    ('capacity', (
        _P(r"\boverloaded\b", re.I),
        _P(r"\bat capacity\b", re.I),
        _P(_HTTP_CODE % '529', re.I),
    )),
    # An account sending too fast.
    ('rate_limit', (
        _P(r"\brate[ _-]?limit(?:s|ed|ing)?\b", re.I),
        _P(r"\btoo many requests\b", re.I),
        _P(_HTTP_CODE % '429' + r"|\b429\b\W{0,3}too many\b", re.I),
    )),
    # One provider failing, while the connection itself works.
    ('provider_down', (
        _P(r"\bbad gateway\b|\bservice unavailable\b|\bgateway time-?out\b", re.I),
        _P(_HTTP_CODE % '50[234]', re.I),
    )),
    ('network', (
        _P(r"\b(?:ECONNRESET|ETIMEDOUT|ENOTFOUND|ECONNREFUSED|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|ENETDOWN)\b"),
        _P(r"\bgetaddrinfo\b", re.I),
        _P(r"\bconnection (?:refused|reset|timed out)\b|\bnetwork is unreachable\b|\bsocket hang up\b", re.I),
        _P(r"\bcan['’]?t reach the api server\b|\bunable to connect\b|\bfailed to connect\b|\bfetch failed\b", re.I),
        _P(r"\btemporary failure in name resolution\b|\bname or service not known\b", re.I),
        _P(r"\binvalid peer certificate\b", re.I),
    )),
)
# api_error_status as claude reports it, used only when the text itself matched nothing.
STATUS_CLASS = {401: 'auth', 403: 'auth', 402: 'budget', 429: 'rate_limit', 529: 'capacity',
                502: 'provider_down', 503: 'provider_down', 504: 'provider_down'}

_MONTHS = {m: i + 1 for i, m in enumerate(
    ('jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'))}
_UNIT_S = {'d': 86400, 'h': 3600, 'm': 60, 's': 1}
_DURATION = r"(?:\d+(?:\.\d+)?\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![A-Za-z])[\s,]*(?:and\s+)?)+"
_EPOCH_RE = _P(r"\|\s*(\d{9,13})\b")
_IN_RE = _P(r"\b(?:try again|retry(?:ing)?|resets?|available|wait(?:ing)?|again|back)\s+(?:again\s+)?(?:in|after|for)\s+(?P<d>%s)" % _DURATION, re.I)
_WAIT_RE = _P(r"\bwait(?:ing)?\s+(?P<d>%s)" % _DURATION, re.I)
_AFTER_RE = _P(r"\bretry[ _-]?after\W{0,4}(?P<d>%s|\d+(?:\.\d+)?)" % _DURATION, re.I)
_CLOCK_RE = _P(
    r"\b(?:resets?|try again|available again|retry)\s*(?:at|on|after)?\s*"
    r"(?:(?P<mon>jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(?P<day>\d{1,2})(?:st|nd|rd|th)?"
    r"(?:,?\s+(?P<year>20\d{2})\b)?,?\s*(?:at\s+)?)?"
    r"(?P<h>\d{1,2})(?::(?P<m>\d{2}))?\s*(?:(?P<ap>[ap]\.?m\.?)(?![A-Za-z]))?"
    r"(?:\s*\((?P<tz>[A-Za-z0-9_/+-]+)\))?", re.I)


def _duration_seconds(text: str) -> float | None:
    total, found = 0.0, False
    for number, unit in re.findall(r"(\d+(?:\.\d+)?)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![A-Za-z])", text, re.I):
        total += float(number) * _UNIT_S[unit[0].lower()]
        found = True
    if not found and re.fullmatch(r"\s*\d+(?:\.\d+)?\s*", text):
        return float(text)       # bare "retry-after: 120" is seconds
    return total if found else None


def _clock_seconds(match: 're.Match', now: float) -> float | None:
    import datetime
    hour, minute, ap = int(match.group('h')), int(match.group('m') or 0), match.group('ap')
    if ap:
        if not 1 <= hour <= 12:
            return None
        hour = hour % 12 + (12 if ap.lower().startswith('p') else 0)
    elif match.group('m') is None or hour > 23:
        return None              # "resets 3" with no am/pm and no minutes is not a time
    if minute > 59:
        return None
    tz = None
    if match.group('tz'):
        try:
            from zoneinfo import ZoneInfo
            tz = ZoneInfo(match.group('tz'))
        except Exception:
            tz = None            # unknown zone name or no tz database: fall back to local time
    current = datetime.datetime.fromtimestamp(now, tz)
    named = dict(hour=hour, minute=minute, second=0, microsecond=0)
    if match.group('mon'):
        named.update(month=_MONTHS[match.group('mon').lower()[:3]], day=int(match.group('day')))
        if match.group('year'):
            named.update(year=int(match.group('year')))
    try:
        target = current.replace(**named)
        over = now - target.timestamp()
        if not match.group('mon') and over < CLOCK_LATE_S - 86400:
            over += 86400        # 11:59 PM, read just after midnight
        if over < CLOCK_STEP_S:
            return CLOCK_STEP_S - over
        if over < CLOCK_LATE_S:
            return CLOCK_LATE_S - over
        if match.group('year'):
            return 0.0
        target = target.replace(year=target.year + 1) if match.group('mon') else target + datetime.timedelta(days=1)
    except ValueError:           # no such day, or none next year
        return None
    return target.timestamp() + CLOCK_STEP_S - now


def retry_after(text: str, now: float | None = None) -> int | None:
    """Seconds until the limit lifts, from the message text; None when it says nothing."""
    now = time.time() if now is None else now
    found: float | None = None
    epoch = _EPOCH_RE.search(text)
    if epoch:
        stamp = float(epoch.group(1))
        found = max(0.0, (stamp / 1000 if stamp > 1e11 else stamp) - now)
    if found is None:
        for regex in (_IN_RE, _WAIT_RE, _AFTER_RE):
            match = regex.search(text)
            if match:
                found = _duration_seconds(match.group('d'))
                if found is not None:
                    break
    if found is None:
        for match in _CLOCK_RE.finditer(text):
            found = _clock_seconds(match, now)
            if found is not None:
                break
    if found is None:
        return None
    return int(min(RETRY_CAP_S, max(0, found) + 0.999))


def _one_line(text: str, limit: int = DETAIL_MAX) -> str:
    return ' '.join(text.split())[:limit]


def classify_text(text: str, status: object = None, now: float | None = None):
    """(class, retry_after_or_None, detail) for failure text, or None. The order is INFRA_PATTERNS'."""
    for name, patterns in INFRA_PATTERNS:
        for pattern in patterns:
            match = pattern.search(text)
            if match:
                start = text.rfind('\n', 0, match.start()) + 1
                end = text.find('\n', match.end())
                line = text[start:end if end >= 0 else len(text)]
                if len(line) > DETAIL_MAX:      # a minified blob: excerpt around the match
                    line = text[max(0, match.start() - 80):match.end() + 80]
                return name, retry_after(text, now), _one_line(line)
    if type(status) is int and status in STATUS_CLASS:
        return STATUS_CLASS[status], retry_after(text, now), _one_line(text or 'HTTP %d' % status)
    return None


def _events(text: str):
    """JSON objects in the log (JSONL, one JSON document, or a JSON array) and the non-JSON lines."""
    events, stray = [], []
    stripped = text.strip()
    if stripped[:1] in ('{', '['):
        try:
            whole = json.loads(stripped)
        except ValueError:
            whole = None
        if isinstance(whole, dict):
            return [whole], []
        if isinstance(whole, list):
            return [x for x in whole if isinstance(x, dict)], []
    for line in text.splitlines():
        candidate = line.strip()
        if not candidate:
            continue
        if candidate[0] == '{':
            try:
                event = json.loads(candidate)
            except ValueError:
                continue         # a damaged JSON line is not prose either
            if isinstance(event, dict):
                events.append(event)
            continue
        if candidate[0] == '[':
            continue
        stray.append(candidate)
    return events, stray


def _codex_terminal_errors(events: list) -> list[str]:
    """Messages of error/turn.failed events with nothing but more errors after them.

    codex emits non-fatal `error` events (reconnect notices) and then carries on, so an
    error counts only when it is where the run stopped: any later item, message or
    completed turn shows it recovered.
    """
    pending: list[str] = []
    for event in events:
        kind = event.get('type')
        if kind == 'error':
            message = event.get('message')
            pending.append(message if isinstance(message, str) else json.dumps(event))
        elif kind == 'turn.failed':
            error = event.get('error')
            message = error.get('message') if isinstance(error, dict) else error
            pending.append(message if isinstance(message, str) else json.dumps(event))
        elif kind == 'item.completed' and isinstance(event.get('item'), dict) and event['item'].get('type') == 'error':
            pass             # a notice ("Falling back from WebSockets to HTTPS"), not the run going on
        else:
            pending = []     # any later activity means the run went on past the error
    return pending


# codex's own words for a connection that never came up (#114). Only the message it stopped on
# answers to these, or stderr when it emitted no event at all: beside a turn, the same words on
# stderr are routine (an MCP server's transport, a model-list refresh) while the turn fails for its
# own reason, an early reconnect notice says nothing about a later failure, and "request timed out"
# in another harness's raw log may be a test's output.
_CODEX_NETWORK = _P(r"\bworkspace routing discovery (?:failed|timed out)\b|\berror sending request\b|\brequest timed out\b", re.I)
_CODEX_RECONNECTS_SPENT = _P(r"\bReconnecting\.\.\. (\d+)/\1\b")


# In the error that pi, kimi and the three after them ended on.
_SPOKEN_STATUS = _P(r"(?:^|: )([45]\d\d)\b")
_SPOKEN_NETWORK = _P(r"\bconnection[ _]error\b|\bcould not connect\b", re.I)


def _codex_network(pending: list, now: float | None = None):
    """A network stop when codex stopped on its own network wording, or after using up its
    reconnect loop whatever it said next. None otherwise."""
    if pending and (_CODEX_NETWORK.search(pending[-1]) or any(_CODEX_RECONNECTS_SPENT.search(m) for m in pending)):
        return 'network', retry_after('\n'.join(pending), now), _one_line(pending[-1])
    return None


def _codex_final(events: list, last: str) -> str:
    try:
        path = Path(last) if last else None
        if path is not None and path.is_file():
            text = path.read_text(errors='replace')
            if text.strip():
                return text
    except OSError:
        pass
    final = ''
    for event in events:
        item = event.get('item')
        if event.get('type') == 'item.completed' and isinstance(item, dict) and item.get('type') == 'agent_message':
            if isinstance(item.get('text'), str) and item['text'].strip():
                final = item['text']
    return final


def _tail(lines_or_text, size: int = INFRA_TAIL_BYTES) -> str:
    text = lines_or_text if isinstance(lines_or_text, str) else '\n'.join(lines_or_text)
    return text[-size:]


def classify(log: str, harness: str, rc: object, last: str = '', role: str = '', now: float | None = None):
    """(class, retry_after_or_None, detail) when this exit was infrastructure, else None."""
    try:
        rc = int(rc)
    except (TypeError, ValueError):
        rc = 1
    if harness == 'codex' and rc == 0 and _codex_final([], last).strip():
        return None      # the common case, and codex logs get large: don't even read it
    try:
        text = Path(log).read_text(errors='replace')
    except OSError:
        text = ''
    events, stray = _events(text) if harness in STRUCTURED else ([], [])

    if harness == 'codex':
        final = _codex_final(events, last)
        pending = _codex_terminal_errors(events)
        if rc == 0:
            if final.strip():
                return None
            if pending:
                hit = classify_text('\n'.join(pending), now=now) or _codex_network(pending, now)
                if hit:
                    return hit
            return 'empty', None, 'codex finished with exit 0 but produced no final message'
        hit = classify_text('\n'.join(pending + [_tail(stray)]), now=now) or _codex_network(pending, now)
        if hit or events:
            return hit
        # It died before its first event, so stderr is all it said and no turn gave another reason.
        return _codex_network([line for line in stray if _CODEX_NETWORK.search(line)], now)

    if harness == 'opencode' and events:
        # Like codex: an error event counts when the run produced no answer after it.
        errors = []
        for event in events:
            error = event.get('error') if event.get('type') == 'error' else None
            if isinstance(error, dict):
                data = error.get('data') if isinstance(error.get('data'), dict) else {}
                errors.append(str(data.get('message') or error.get('name') or json.dumps(error)))
        final = _opencode_final(events)
        if rc == 0:
            if final.strip():
                return None
            hit = classify_text('\n'.join(errors), now=now) if errors else None
            # An implementer that ran out of output room was working: its attempt failed (#277).
            if not hit and role == 'dwarf' and output_cutoff(events, harness):
                return None
            return hit or ('empty', None, 'opencode finished with exit 0 but produced no final message')
        return classify_text('\n'.join(errors + [_tail(stray)]), now=now)

    if harness in ('pi', 'kimi') and events:
        errors = _spoken_errors(events, harness)
        if rc != 0:
            # Both put the provider's HTTP status in front of its words: "429: ...", "provider.api_error: 402 ...".
            text = '\n'.join(errors)
            status = _SPOKEN_STATUS.search(text)
            hit = classify_text('\n'.join(errors + [_tail(stray)]), int(status.group(1)) if status else None, now)
            if hit or not _SPOKEN_NETWORK.search(text):
                return hit
            return 'network', retry_after(text, now), _one_line(text)
        if _spoken_final(events, harness).strip() or (role == 'dwarf' and output_cutoff(events, harness)):
            return None
        return 'empty', None, '%s finished with exit 0 but produced no final message' % harness

    results = [e for e in events if e.get('type') == 'result'] if harness in CLAUDE_SHAPED else []
    if results:
        event = results[-1]
        body = event.get('result')
        body = body if isinstance(body, str) else ''
        # grok's error subtypes put the reason in errors[] and may leave result empty.
        if not body.strip() and isinstance(event.get('errors'), list):
            body = '\n'.join(str(e) for e in event['errors'])
        if event.get('is_error') is True:
            hit = classify_text(body, event.get('api_error_status'), now)
            if not hit and harness in ('copilot', 'qwen', 'vibe') and _SPOKEN_NETWORK.search(body):
                return 'network', retry_after(body, now), _one_line(body)
            if hit or harness != 'grok' or event.get('stop_reason') != 'cancelled':
                return hit
            # Headless grok cancels the whole session when a tool call needs approval it
            # cannot ask for, and exits 0 anyway. Not infrastructure: the model was working
            # when the CLI stopped it, so what it did is still judged. Named, so nobody
            # mistakes the cut-off for a finished run.
            asked = [line.strip() for line in stray if line.strip().startswith('permission required:')]
            if asked:
                return 'cancelled', None, 'grok cancelled the session after a tool call needed approval: ' + asked[-1]
            return 'cancelled', None, 'grok cancelled the session before it finished'
        if rc == 0 and not body.strip():
            if role == 'dwarf' and output_cutoff(events, harness):
                return None    # out of output room, not infrastructure (#277)
            return 'empty', None, '%s finished with exit 0 but its final result is empty' % harness
        return None

    # Raw-log harness (antigravity, an opencode or openclaude from before their streams, or a
    # claude that died before emitting its result): the log is the message, so only the tail of a
    # failing run is evidence. A successful run's prose is never scanned.
    if rc != 0:
        return classify_text(_tail(text), now=now)
    if not text.strip():
        return 'empty', None, '%s finished with exit 0 but wrote nothing' % harness
    return None


# --- a final result the CLI stays open after (#110) ----------------------------------
# claude -p (and openclaude) stays up while a background task its session started is still open,
# even after the model's final result: one dwarf sat 47 minutes on a finished answer until the
# watchdog killed it as TIMEOUT. A result is not always the end, though: a background task that
# completes wakes the session for another turn, sometimes after a long wait (an hour and more on a
# slow suite). A new turn always opens with system/init, and until one does the only events after
# a result are the background tasks' own, and the summaries newer CLIs write after a turn (#278).
BACKGROUND_EVENTS = ('task_updated', 'task_notification', 'background_tasks_changed', 'hook_started', 'hook_response',
                     'post_turn_summary', 'task_summary')
SETTLE_POLL_S = 5.0


def settled_result(text: str) -> dict | None:
    """The last `result` event when only background-task events follow it: the model ended its turn and
    began no other. None when the log has no result, or a turn is under way after it."""
    found = None
    for event in _events(text)[0]:
        if event.get('type') == 'result':
            found = event
        elif not (event.get('type') == 'system' and event.get('subtype') in BACKGROUND_EVENTS):
            found = None
    return found


def open_background(text: str) -> bool:
    """Whether the session's last list of background tasks (system/background_tasks_changed) names any. A log
    that never lists them has none open."""
    tasks = []
    for event in _events(text)[0]:
        if event.get('type') == 'system' and event.get('subtype') == 'background_tasks_changed':
            tasks = event.get('tasks') if isinstance(event.get('tasks'), list) else []
    return bool(tasks)


def settle(log: str, grace: str, pid: str, quick: str = '') -> None:
    """Returns once the harness log ends in a settled result (settled_result) and has not grown for `grace`
    seconds of the machine's awake time; exits 1 once process `pid`, the harness, is gone. dispatch then ends
    the harness: its answer is in, and only a background task keeps it open. An idle log whose last turn is
    still under way (a long command) is never ended here; that is the watchdog's.

    `quick` (live steering, #252): a CLI whose input forge holds open never exits after its result, so with no
    background task open the wait is `quick` seconds instead. A grace of 0 then means only the quick path.
    Prints which wait ended it: quick or grace."""
    grace_s, target = float(grace), int(pid)
    quick_s = float(quick) if quick else None
    import forge_proc
    waits = [w for w in (grace_s if grace_s > 0 else None, quick_s) if w is not None]
    if not waits:
        raise ValueError('settle needs a grace or a quick grace')
    poll = min(SETTLE_POLL_S, max(min(waits) / 4, 0.05))
    size, since, verdict = None, time.monotonic(), None   # verdict: (settled, background open) of this size
    while True:
        if not forge_proc.pid_alive(target):
            sys.exit(1)
        try:
            now = os.stat(log).st_size
        except OSError:
            now = None
        if now != size:
            size, since, verdict = now, time.monotonic(), None
        elif time.monotonic() - since >= min(waits):
            if verdict is None:        # read once per size: an idle log mid-turn is not read again and again
                try:
                    text = Path(log).read_text(errors='replace')
                except OSError:
                    text = ''
                settled = settled_result(text) is not None
                verdict = (settled, settled and open_background(text))
            idle = time.monotonic() - since
            if verdict[0] and quick_s is not None and idle >= quick_s and not verdict[1]:
                print('quick')
                return
            if verdict[0] and grace_s > 0 and idle >= grace_s:
                print('grace')
                return
        time.sleep(poll)


def settled_command(log: str) -> None:
    """Prints `ok`, or `error` for an is_error result, when LOG ends in a settled result; exits 1 otherwise."""
    try:
        event = settled_result(Path(log).read_text(errors='replace'))
    except OSError:
        event = None
    if event is None:
        sys.exit(1)
    print('error' if event.get('is_error') is True else 'ok')


def classify_command(log: str, harness: str, rc: str, last: str = '', role: str = '') -> None:
    try:
        hit = classify(log, harness, rc, last, role)
    except Exception:            # classification is advisory and must never change an exit code
        hit = None
    if hit:
        name, after, detail = hit
        print('%s\t%s\t%s' % (name, '' if after is None else after, detail.replace('\t', ' ')))


def observe_skills(record_path: Path, text: str, harness: str) -> None:
    """Add to an attempt's skills record (#238) what the harness says it loaded: claude and openclaude
    list their skills in the stream-json init event. `unexpected` names what an isolated agent had
    beyond its own skills (a built-in the harness keeps on, say). Advisory: any error leaves the
    record as it was."""
    if harness not in ('claude', 'openclaude') or not record_path.exists() or not text:
        return
    try:
        record = json.loads(record_path.read_text())
        loaded = None
        for line in text.splitlines():
            if '"init"' not in line:
                continue
            try:
                event = json.loads(line)
            except ValueError:
                continue
            if isinstance(event, dict) and event.get('type') == 'system' and event.get('subtype') == 'init':
                skills = event.get('skills')
                if isinstance(skills, list):
                    loaded = [str(s) for s in skills]
                break
        if loaded is None:
            return
        record['loaded'] = loaded
        if record.get('mode') == 'isolated':
            expected = {s.get('as') for s in record.get('skills') or []}
            expected |= {s.get('name') for s in record.get('skills') if s.get('how') == 'inline'}
            record['unexpected'] = [name for name in loaded if name not in expected]
        tmp = record_path.with_name(record_path.name + '.tmp')
        tmp.write_text(json.dumps(record, indent=1, sort_keys=True) + '\n')
        os.replace(tmp, record_path)
    except (OSError, ValueError, TypeError, AttributeError):
        return


def cutoff_command(log: str, harness: str) -> None:
    """Prints why an implementer's run ended at its output limit (#277), or nothing. forge-dispatch.sh
    writes it to $ROLE.cutoff, which forge reads only when the attempt left no new diff: whatever the
    model said before its last step (opencode keeps text from before a tool call as its answer), the
    run was cut off before it wrote anything. Advisory: any error prints nothing."""
    try:
        text = Path(log).read_text(errors='replace')
        events, _ = _events(text) if harness in STRUCTURED else ([], [])
        detail = output_cutoff(events, harness)
    except Exception:
        detail = None
    if detail:
        print(detail.replace('\t', ' '))


def report(root: str) -> None:
    import forge_posix
    records = []
    kept = (Path(folder, 'metrics.json') for folder, _, files in forge_posix.walk(root) if 'metrics.json' in files)
    for path in sorted(one for one in kept if one.parent.parent.name == 'attempts'):
        record = json.loads(path.read_text())
        record['artifact'] = str(path)
        # The attempt's agent and skills (#238), when it had any.
        for skills in sorted(path.parent.glob('*.skills')):
            try:
                record['skills'] = json.loads(skills.read_text())
            except (OSError, ValueError):
                pass
        records.append(record)
    print(json.dumps({'attempts': records}, indent=2))


def main() -> None:
    command, *args = sys.argv[1:]
    try:
        if command == 'help':
            print(capability_help(*args[:3], args[3:]), end='')
        elif command == 'begin':
            print(begin(*args))
        elif command == 'phase':
            phase(*args)
        elif command == 'finish':
            finish(*args)
        elif command == 'report':
            report(*args)
        elif command == 'classify':
            classify_command(*args)
        elif command == 'cutoff':
            if len(args) != 2:
                raise ValueError('usage: forge-runtime.py cutoff LOG HARNESS')
            cutoff_command(*args)
        elif command == 'clock':
            clock(*args)
        elif command == 'settle':
            settle(*args)
        elif command == 'settled':
            settled_command(*args)
        elif command == 'speed':
            if len(args) != 2:
                raise ValueError('usage: forge-runtime.py speed LOG HARNESS')
            speed_command(*args)
        else:
            raise ValueError('unknown runtime command: ' + command)
    except (OSError, ValueError, RuntimeError) as error:
        print('forge: ' + str(error), file=sys.stderr)
        sys.exit(3)


if __name__ == '__main__':
    main()
