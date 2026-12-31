"""Read live forge plan and solo run directories without modifying them."""
from __future__ import annotations

import hashlib
import importlib.util
import itertools
import json
import math
import os
from pathlib import Path
import posixpath
import re
import shlex
import stat
import sys
import threading
import time
from typing import NamedTuple
import urllib.parse

_SCRIPTS = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'scripts')
_inserted = _SCRIPTS not in sys.path
if _inserted:
    sys.path.insert(0, _SCRIPTS)
try:
    import forge_external  # noqa: E402
    import forge_flock  # noqa: E402
    import forge_origin  # noqa: E402
    import forge_posix  # noqa: E402
    import forge_proc  # noqa: E402
    import forge_repos  # noqa: E402
    import forge_split  # noqa: E402
    import forge_talk  # noqa: E402
finally:
    if _inserted and _SCRIPTS in sys.path:
        sys.path.remove(_SCRIPTS)

from forge_ui import checks, diffs, executions, findings, groups, landing, links, origins, repos, skillsets, transcripts
from forge_ui.findings import verdict as _verdict


# Waves are returned as a dense, indexed list, including empty waves. Bound
# that expansion so a corrupt integer cannot allocate an arbitrary-sized list.
_MAX_WAVE = 10000
# RunDetail lists the newest final reviews only; older ones stay reachable by name.
_MAX_REVIEWS = 20


def run_key(path) -> str:
    return _key_of(os.path.realpath(path))


def _key_of(real) -> str:
    """run_key of a path that is resolved already."""
    return hashlib.sha1(os.fsencode(real)).hexdigest()[:12]


# --- what an answer was read from: a run's summary is kept until one of its files changes -----------------
# The run list is read every few seconds, and a run is some 40 files, so with hundreds of runs reading each one
# anew kept a processor busy for nothing. Everything a summary looks at is written down while it is made: each
# path with its signature, or None for one that was not there. The summary holds for as long as they all do.

class _Trace(threading.local):
    seen = None     # {path: signature or None} while a summary is made in this thread
    links = ()      # [(path, what it resolved to)] of the other runs it names
    settled = True  # False once the answer depends on more than files: whether a process is alive


_TRACE = _Trace()
# A write in the same clock tick that keeps the size would keep the signature too, so an answer read from a file
# this young is not kept.
_SETTLE_S = 3


_WINDOWS = os.name == 'nt'


def _sign(info):
    """What tells a file from another and from what it was: the same for a path and for its open file.

    On Windows st_ctime is no part of it. Since Python 3.12 a path answers there when the file was made, and the
    open file when it was last changed."""
    return info.st_mtime_ns, 0 if _WINDOWS else info.st_ctime_ns, info.st_size, info.st_ino


def _saw(path, info):
    """Write down that `path` was looked at; `info` is its stat, None when it could not be read."""
    seen = _TRACE.seen
    if seen is None:
        return
    sign = None if info is None else _sign(info)
    if seen.setdefault(path, sign) != sign:
        _TRACE.settled = False      # it changed while the summary was made


def _look(path):
    """os.stat of `path`, written down, or None."""
    try:
        info = os.stat(path)
    except (OSError, ValueError):
        info = None
    _saw(path, info)
    return info


def _unsettled():
    """The answer in the making depends on more than files (a process that may end): it is not kept."""
    _TRACE.settled = False


class _Kept:
    """An answer and what it was read from."""
    __slots__ = ('value', 'there', 'missing', 'links')

    def __init__(self, value, seen, links):
        self.value, self.links = value, links
        self.there = [(path, sign) for path, sign in seen.items() if sign is not None]
        self.missing = [path for path, sign in seen.items() if sign is None]

    def holds(self):
        """Whether every path it was read from is as it was."""
        try:
            for path, sign in self.there:
                if _sign(os.stat(path)) != sign:
                    return False
            for path in self.missing:
                if os.access(path, os.F_OK):    # no exception for each of the many files a run does not have
                    return False
            return all(os.path.realpath(path) == real for path, real in self.links)
        except (OSError, ValueError):
            return False


class _Keep:
    """Answers kept while what they were read from holds; the oldest go when there are more than `size`."""

    def __init__(self, size):
        self.size, self.lock, self.items = size, threading.Lock(), {}

    def get(self, key, make):
        kept = self.items.get(key)
        if kept is not None and kept.holds():
            return kept.value
        outer = _TRACE.seen, _TRACE.links, _TRACE.settled
        _TRACE.seen, _TRACE.links, _TRACE.settled = {}, [], True
        try:
            value = make()
            seen, links, settled = _TRACE.seen, _TRACE.links, _TRACE.settled
        finally:
            _TRACE.seen, _TRACE.links, _TRACE.settled = outer
        now = time.time()
        settled = settled and all(sign is None or abs(now - max(sign[0], sign[1]) / 1e9) > _SETTLE_S for sign in seen.values())
        with self.lock:
            self.items.pop(key, None)
            if settled:
                self.items[key] = _Kept(value, seen, links)
                while len(self.items) > self.size:
                    del self.items[next(iter(self.items))]
        return value


_SUMMARIES = _Keep(50000)


def _under(root, name):
    """The path of `name` (written with /) under the dir `root`, as text: a run's list and page look at thousands."""
    if not name:
        return root
    return os.path.join(root, name if os.sep == '/' else name.replace('/', os.sep))


def _open(path):
    return forge_posix.open_read(path, 'rb')


def _is_regular(path):
    info = _look(path)
    return info is not None and stat.S_ISREG(info.st_mode)


def _kind(path):
    path = os.fspath(path)
    # Check the directory first: stale registry entries cost just one stat.
    info = _look(path)
    if info is None or not stat.S_ISDIR(info.st_mode):
        return None
    if _is_regular(os.path.join(path, 'tasks.tsv')):
        return 'plan'
    # Both markers are required, so a notes directory that only has prompt.md is not a run.
    if _is_regular(os.path.join(path, 'prompt.md')) and _is_regular(os.path.join(path, 'repo')):
        return 'solo'
    return None


def _default_registry_dir():
    """forge's run registry, resolved the way forge writes it (scripts/forge_registry.registry_dir).

    ``XDG_CONFIG_HOME`` (``~`` expanded) when it is an absolute path, otherwise ``~/.config``: an
    empty or relative value counts as unset (XDG spec), as it does when forge registers a run.
    None only when even that is not absolute (a relative HOME): forge never registers a run
    there, so reading it would only pick up whatever the current directory happens to hold.
    """
    value = os.environ.get('XDG_CONFIG_HOME') or ''
    base = Path(value).expanduser() if value else None
    if base is None or not base.is_absolute():
        base = Path.home() / '.config'
    return base / 'forge' / 'runs' if base.is_absolute() else None


def discover(plans=(), roots=(), registry=True, registry_dir=None):
    found, seen = [], set()

    def add(path, source):
        kind = _kind(path)
        # `--root` stays plans-only: a tree of unrelated prompt.md files is not a run list.
        if kind is None or (source == 'root' and kind != 'plan'):
            return False
        real = os.path.realpath(path)
        if os.path.normcase(real) not in seen:
            seen.add(os.path.normcase(real))
            found.append((Path(real), source))
        return True

    def scan(path, depth=0):
        if add(path, 'root') or depth == 2:
            return
        try:
            children = sorted(path.iterdir())
        except (OSError, ValueError):
            return
        for child in children:
            try:
                if not child.name.startswith('.') and not child.is_symlink() and child.is_dir():
                    scan(child, depth + 1)
            except (OSError, ValueError):
                continue

    for path in plans:
        add(path, 'plan')
    for path in roots:
        scan(Path(path))
    if registry:
        base = Path(registry_dir) if registry_dir is not None else _default_registry_dir()
        try:
            entries = sorted(base.glob('*.txt')) if base is not None else []
        except OSError:
            entries = []
        for entry in entries:
            if not _is_regular(entry):  # to open a pipe is to wait for its other end
                continue
            try:
                with entry.open(encoding='utf-8', errors='replace') as stream:
                    for line in stream:
                        line = line.strip()
                        if line and not line.startswith('#') and os.path.isabs(line):
                            add(line, 'registry')
            except (OSError, ValueError):
                continue
    return found


class _Read:
    def __init__(self, path, resolved=False):
        """`resolved`: the path is one of discover()'s, so no link is left in it to follow."""
        self.dir = os.fspath(path) if resolved else os.path.realpath(path)
        self.path = Path(self.dir)
        # Whether what is parsed goes into the cache of the runs being looked at (executions._CACHE). Not when
        # every run there is gets read once: they would push those out.
        self.keep = True
        self.warnings = []
        self.truncated = []
        self.present_files = set()
        self.updated = None
        self._places = None
        self.exists('')

    def at(self, name):
        """The path of a name in the run dir, as text."""
        return _under(self.dir, name)

    @property
    def places(self):
        """The repositories of a run that works in several, the first one first; none for any other run."""
        if self._places is None:
            self._places = _several(self)
        return self._places

    def warn(self, name, reason):
        self.warnings.append(f'{name}: {reason}')

    def track(self, info):
        value = float(info.st_mtime)
        if self.updated is None or value > self.updated:
            self.updated = value

    def stat(self, name):
        path = _under(self.dir, name)
        try:
            info = os.stat(path)
            _saw(path, info)
            self.track(info)
            return info
        except FileNotFoundError:
            if os.path.lexists(path):
                self.warn(name, 'dangling symlink')
        except (OSError, ValueError) as exc:
            self.warn(name, f'cannot stat ({type(exc).__name__})')
        _saw(path, None)
        return None

    def exists(self, name):
        return self.stat(name) is not None

    def _decode(self, name, *chunks):
        values, invalid = [], False
        for raw in chunks:
            value = raw.decode('utf-8', errors='replace')
            if '�' in value:
                try:
                    raw.decode('utf-8')
                except UnicodeDecodeError:
                    invalid = True
            values.append(value)
        if invalid or any('\x00' in value for value in values):
            self.warn(name, 'invalid text encoding or NUL byte')
        return values

    def text(self, name, last_bytes=None):
        path = _under(self.dir, name)
        try:
            # Do not open special files (a FIFO could otherwise block forever).
            info = os.stat(path)
            _saw(path, info)
            self.present_files.add(name)
            if not stat.S_ISREG(info.st_mode):
                self.warn(name, 'not a regular file')
                return None
            with _open(path) as stream:
                info = os.fstat(stream.fileno())
                _saw(path, info)
                self.track(info)
                if not stat.S_ISREG(info.st_mode):
                    self.warn(name, 'not a regular file')
                    return None
                if last_bytes is not None:
                    stream.seek(max(0, info.st_size - last_bytes))
                offset = stream.tell()
                raw = stream.read(last_bytes if last_bytes is not None else -1)
                if offset:
                    # A byte-limited tail may begin inside a UTF-8 character.
                    start = 0
                    while start < min(3, len(raw)) and raw[start] & 0xC0 == 0x80:
                        start += 1
                    raw = raw[start:]
            return self._decode(name, raw)[0]
        except FileNotFoundError:
            if os.path.lexists(path):
                self.warn(name, 'dangling symlink')
        except (OSError, ValueError) as exc:
            self.warn(name, f'cannot read ({type(exc).__name__})')
        _saw(path, None)
        return None

    def excerpt(self, name, head, tail, field):
        """The text of a file, or its first `head` and last `tail` characters when it is longer.

        A big file costs two bounded reads, never a read of the whole file.
        """
        path = _under(self.dir, name)
        try:
            info = os.stat(path)
            _saw(path, info)
            self.present_files.add(name)
            if not stat.S_ISREG(info.st_mode):
                self.warn(name, 'not a regular file')
                return None
            with _open(path) as stream:
                info = os.fstat(stream.fileno())
                _saw(path, info)
                self.track(info)
                if not stat.S_ISREG(info.st_mode):
                    self.warn(name, 'not a regular file')
                    return None
                # A UTF-8 character is at most 4 bytes, so a file this small has at most head+tail characters.
                if info.st_size <= 4 * (head + tail):
                    return self.clip(self._decode(name, stream.read(4 * (head + tail) + 4))[0], head, tail, field)
                first = stream.read(4 * head)
                stream.seek(info.st_size - 4 * tail)
                last = stream.read(4 * tail)
        except FileNotFoundError:
            _saw(path, None)
            if os.path.lexists(path):
                self.warn(name, 'dangling symlink')
            return None
        except (OSError, ValueError) as exc:
            _saw(path, None)
            self.warn(name, f'cannot read ({type(exc).__name__})')
            return None
        # Drop a character the head read cut in half, and the tail's leading continuation bytes.
        for back in range(1, min(4, len(first)) + 1):
            byte = first[-back]
            if byte & 0xC0 != 0x80:
                size = 2 if byte >> 5 == 0b110 else 3 if byte >> 4 == 0b1110 else 4 if byte >> 3 == 0b11110 else 1
                first = first[:-back] if size > back else first
                break
        start = 0
        while start < min(3, len(last)) and last[start] & 0xC0 == 0x80:
            start += 1
        first, last = self._decode(name, first, last[start:])
        self.truncated.append(field)
        return first[:head] + '\n\u2026\n' + last[-tail:]

    def clip(self, value, head, tail, field):
        if value is not None and len(value) > head + tail:
            self.truncated.append(field)
            return value[:head] + '\n\u2026\n' + value[-tail:]
        return value

    def word(self, name):
        value = self.text(name)
        return value.split()[0] if value and value.split() else None

    def line(self, name):
        value = self.text(name)
        return (value.splitlines()[0].strip() or None) if value else None

    def folder(self, name):
        """The folder that the file names, whole: a folder's name may end with a space."""
        value = (self.text(name) or '').split('\n', 1)[0].rstrip('\r')
        return value if value.strip() else None

    def number(self, name, kind=float):
        value = self.text(name)
        if value is None:
            return None
        try:
            result = kind(value.strip())
            if not math.isfinite(result):
                raise ValueError()
            return result
        except (ValueError, OverflowError):
            self.warn(name, 'not a number' if kind is float else 'not an integer')
            return None

    def rows(self, name, columns):
        value = self.text(name)
        for n, line in enumerate((value or '').splitlines(), 1):
            if not line.strip() or line.startswith('#'):
                continue
            parts = line.split('\t')
            label = f'{name} line {n}'
            if len(parts) < columns:
                self.warn(label, f'expected at least {columns} columns')
            else:
                yield label, parts

    def object(self, name, value=None):
        if value is None:
            value = self.text(name)
        if value is None:
            return None
        try:
            def invalid_constant(value):
                raise ValueError('non-finite JSON constant')

            obj = json.loads(value, parse_constant=invalid_constant)
            if not isinstance(obj, dict):
                raise ValueError()
            # Huge JSON exponents can decode to infinity despite parse_constant.
            json.dumps(obj, allow_nan=False)
            return obj
        except (ValueError, RecursionError, OverflowError):
            self.warn(name, 'not a JSON object')
            return None

    def cap(self, value, field, size=20000, tail=False):
        if value is not None and len(value) > size:
            self.truncated.append(field)
            return '…' + value[-size:] if tail else value[:size] + '…'
        return value

    def children(self, name):
        _look(_under(self.dir, name))
        try:
            return sorted((self.path / name).iterdir())
        except FileNotFoundError:
            return []
        except (OSError, ValueError) as exc:
            self.warn(name, f'cannot list ({type(exc).__name__})')
            return []




def _list(value):
    return [part.strip() for part in value.split(',') if part.strip() not in ('', '-')]


def _nullable(value):
    return None if value in ('', '-', 'UNASSIGNED') else value


def _model_name(spec):
    """A dwarf or qa cell that names a model. `script` runs tasks/<id>/run, and `external` is a step done
    outside forge (#227), so neither is one."""
    return None if not spec or spec in ('script', 'external') else spec


def _external(reader, prefix, prompt):
    """An external step (#227): owner, done_when, since (when it started waiting, epoch seconds) and done (the
    record `forge control done` wrote: evidence, by, at), each None when unknown."""
    found = forge_external.parse(prompt or '')
    since = reader.word(prefix + '/' + forge_external.SINCE)
    try:
        since = float(since) if since else None
    except ValueError:
        since = None
    record = reader.object(prefix + '/' + forge_external.RECORD) if reader.exists(prefix + '/' + forge_external.RECORD) else None
    done = None
    if record is not None:
        at = record.get('at')
        done = dict(evidence=record.get('evidence') if isinstance(record.get('evidence'), str) else None,
                    by=record.get('by') if isinstance(record.get('by'), str) else None,
                    at=at if isinstance(at, (int, float)) and not isinstance(at, bool) else None)
    return dict(owner=found['owner'], done_when=found['done_when'], since=since, done=done)


# --- a run that works in several repositories (scripts/forge_repos.py says how its folder looks then) ---------------------
# What an ordinary run, which works in one, has of all this is nothing: its JSON is what it always was.

class _Place(NamedTuple):
    """One repository of a run, and where the run keeps what it has of it: each a folder of the run with a / behind it, '' for
    its own."""
    name: str           # '' for the one of an ordinary run
    path: str | None    # the checkout
    home: str           # integration.base, accepted.integration, wt_root and so on
    results: str        # what came of it there: what its checks said, and how it landed


def _several(reader):
    listed = forge_repos.parsed(reader.text(forge_repos.FILE) or '') if reader.exists(forge_repos.FILE) else []
    if len(listed) < 2:
        return []
    folders = [f'{forge_repos.FOLDER}/{name}/' for name, _path in listed]
    return [_Place(name, path, folder if at else '', folder) for at, ((name, path), folder) in enumerate(zip(listed, folders))]


def _places_of(reader):
    """The repositories of any run: one without a name for an ordinary one."""
    return reader.places or [_Place('', reader.folder('repo'), '', '')]


def _home(reader, place):
    """The folder that `place.home` is, as a path."""
    return reader.at(place.home.rstrip('/'))


def _place_of(reader, ident):
    """The repository that a task changes."""
    if not reader.places:
        return _places_of(reader)[0]
    said = reader.line(f'tasks/{ident}/{forge_repos.TASK_FILE}')
    return next((place for place in reader.places if place.name == said), reader.places[0])


def _tasks(reader):
    tasks = []
    for label, row in reader.rows('tasks.tsv', 7):
        ident, deps, difficulty, files, dwarf, qa = row[:6]
        if not ident or ident in ('.', '..') or '/' in ident or '\x00' in ident or '�' in ident:
            reader.warn(label, 'invalid task id')
            continue
        prefix = f'tasks/{ident}'
        # One stat: the run list needs the mtime, and detail reads the same marker again.
        merged = reader.stat(prefix + '/merged')
        status = 'MERGED' if merged is not None else reader.word(prefix + '/status') or 'PENDING'
        accepted = _nonempty(reader, prefix + '/accepted.by')
        tasks.append(dict(id=ident, title='\t'.join(row[6:]), deps=_list(deps),
                          difficulty=difficulty, files=_list(files), dwarf=_nullable(dwarf),
                          qa=_nullable(qa), status=status,
                          merged_at=float(merged.st_mtime) if merged is not None else None, accepted=accepted))
        if reader.places:
            tasks[-1]['repo'] = _place_of(reader, ident).name
    _mark_stale(reader, tasks)
    _mark_splitting(reader, tasks)
    _mark_awaiting(reader, tasks)
    return tasks


# The forge commands that run a plan's tasks while they hold its lock: `run` (from before its scheduler starts
# until after it ends) and `retry`, which dispatches a task with no scheduler at all.
_DISPATCHING_HOLDERS = ('run', 'retry')


def _process(reader, name):
    """What a JSON file of the run dir says of the forge process it names ({pid, ...}) while that one runs, or None.
    No file says that it ends, so an answer that found it alive is not kept. That process holds the run's lock."""
    record = (reader.object(name) or {}) if reader.exists(name) else {}
    if not forge_proc.record_runs(record, os.path.join(reader.dir, 'pipeline.lock' if name == 'pipeline.holder' else 'schedule.lock')):
        return None
    _unsettled()
    return record


def run_live(reader):
    """Whether a forge process runs this plan's tasks now: its scheduler (scheduler.live names a live process), or
    the `run` or `retry` command holding the plan lock (schedule.holder, which each command that takes the lock
    writes). forge-handoff.py's `scheduler.live` check alone would read a starting run, or a retry, as gone."""
    if _process(reader, 'scheduler.live') is not None:
        return True
    holder = _process(reader, 'schedule.holder')
    return holder is not None and holder.get('command') in _DISPATCHING_HOLDERS


def _in_hand(reader, began):
    """Whether what a forge command began on this plan at `began` (its checks, a final review) may still run: the
    process that works on the plan now did so then already. One that was stopped or killed leaves no word of its own,
    and would read as running for ever. A dir that names no process tells nothing, and is left as it reads."""
    if not (reader.exists('schedule.holder') or reader.exists('scheduler.live')):
        return True
    for name, key in (('schedule.holder', 'at'), ('scheduler.live', 'started')):
        record = _process(reader, name)
        if record is not None:
            since = _finite(record.get(key))
            return since is None or began is None or since < began + 1   # the name of a review's dir has whole seconds
    return False


def _at_work(reader, launches, split):
    """RunSummary.at_work: the forge command that works on this plan now, {command, at}, whether or not a task of it
    runs: the one holding the plan lock (`run` until it ends, `review`, `verify`, `integrate`...), else its
    scheduler, else the one that was just started, else `split` (RunSummary.split), which holds nothing. None when
    nothing does."""
    holder = _process(reader, 'schedule.holder')
    if holder is not None and isinstance(holder.get('command'), str):
        return dict(command=holder['command'], at=_finite(holder.get('at')))
    live = _process(reader, 'scheduler.live')
    if live is not None:
        return dict(command='run', at=_finite(live.get('started')))
    starts = _starting(reader, launches)
    if starts is None and split is not None and split['state'] == 'working':
        return dict(command='split', at=split['at'])
    return starts


# How long a command started on its own may take until it holds the plan lock, in seconds: bash and Python begin slowly on
# a busy machine. One that shows nothing for longer ended before it began.
_START_S = 15


def _starting(reader, launches):
    """`at_work` of a command that was started on its own a moment ago and does not say yet that it works: without this a
    plan approved a second ago reads as a run that stopped. `launches` is _launches of the run."""
    if not launches:
        return None
    (at, command), ended = max(launches.items())
    if ended is not None or not 0 <= time.time() - at < _START_S:
        return None
    # It may have begun and be gone already, killed before it could write its exit code.
    for name, key in (('schedule.holder', 'at'), ('scheduler.live', 'started')):
        if ((_finite((reader.object(name) or {}).get(key)) or 0) if reader.exists(name) else 0) >= at:
            return None
    _unsettled()
    return dict(command='run' if command == 'resume' else command, at=float(at))


def _run_gone(reader):
    """Whether the run dir records the forge process that ran it (scheduler.live, which a run that ends normally
    removes, or schedule.holder) and none of it runs now. A dir with neither record tells nothing, and is left
    as it reads."""
    recorded = reader.exists('scheduler.live') or reader.exists('schedule.holder')
    return recorded and not run_live(reader)


def _mark_stale(reader, tasks):
    """#229: a task left RUNNING by a forge process that is gone (a crash, a SIGKILL, a closed terminal: nothing
    marked it INTERRUPTED) reads as INTERRUPTED with `stale` set, so the page stops its clock, the run and its
    project stop counting as live and its worktrees as in use. Nothing is probed while no task says RUNNING."""
    running = [task for task in tasks if task['status'] == 'RUNNING']
    if running:
        _unsettled()
    if not running or not _run_gone(reader):
        return
    for task in running:
        task.update(status='INTERRUPTED', stale=True)


def _split(reader):
    """RunSummary.split, the last `forge run split` of the run (scripts/forge_split.py): {task, planner, at, state, waits,
    ended, parts, text, words, failure}, or None when there was none. `state` is `working`, how it ended (`split`,
    `whole`, `failed`, `refused`) or `stopped`."""
    told = reader.object('split.json') if reader.exists('split.json') else None
    state = forge_split.state_of(told)
    if state is None:
        return None
    if state == 'stopped' and (again := forge_split.read(reader.path)):    # what came of it may be there by now
        told, state = again, again['state']
    if state == 'working':
        _unsettled()
    texts = {key: _str(told.get(key)) for key in ('planner', 'waits', 'text', 'words')}
    return dict(texts, task=told['task'], at=_finite(told['at']), state=state, ended=_finite(told.get('ended')),
                parts=told['parts'] if type(told.get('parts')) is int else None,
                failure=told['failure'] if isinstance(told.get('failure'), dict) else None)


# The tasks nobody asks a planner to split: their work is in, or an agent is at it.
_NEVER_SPLIT = frozenset(('MERGED', 'PASS', 'RUNNING', 'IMPLEMENTED'))


def _mark_splitting(reader, tasks):
    """A task that a planner is asked to split now reads as SPLITTING, whatever it stopped on before, and has
    `splitting` {planner, at, waits}: nobody has to decide about it before the planner has answered. It is asked by
    `forge run split`, by a retry, or by a run that splits its tasks itself (tasks/<id>/split.asked)."""
    tasks = [task for task in tasks if task['status'] not in _NEVER_SPLIT]
    if not tasks:
        return
    above, plan = '', reader.path
    while (parent := _parent_plan(plan)) is not None and above.count('/') < _MAX_TREE_DEPTH:
        plan, above = parent[0], f'{parent[1]}/{above}'
    asked = _split(reader if plan == reader.path else _Read(plan))
    for task in tasks:
        if asked is not None and asked['state'] == 'working' and asked['task'] == above + task['id']:
            told = asked
        else:
            told = _process(reader, f"tasks/{task['id']}/split.asked")
        if told is not None:
            task.update(status='SPLITTING', splitting=dict(planner=_str(told.get('planner')), at=_finite(told.get('at')),
                                                           waits=_str(told.get('waits'))))


def _mark_awaiting(reader, tasks):
    """A task whose review wants changes in files of other tasks, which those are still to make, reads as AWAITING, not as
    NEEDS_DECISION: once such a change has merged forge reviews it again by itself (`waits` in outside.json), so nobody has
    to decide about it before. `awaits` is the tasks it waits for, which _waiting takes off again."""
    known = {task['id'] for task in tasks}
    for task in tasks:
        if task['status'] != 'NEEDS_DECISION':
            continue
        prefix = f"tasks/{task['id']}"
        if 'plan' in _decision_reasons(reader, prefix)[0]:
            files = _outside(reader, prefix, warn=False)     # what is wrong with the list _decision tells
            owners = dict.fromkeys(item['owner'] for item in files if item.get('waits') == 'owner')
            if owners and known.issuperset(owners):
                task.update(status='AWAITING', awaits=list(owners))


_TITLE_CAP = 160
# Files a run writes once, when it starts: their earliest time is when the run began. Stat'ed
# outside _Read.track, so they never move `updated`.
_PLAN_START_FILES = ('run_id', 'repo', 'request.md', 'goal.txt', 'tasks.tsv')
_SOLO_START_FILES = ('prompt.md', 'repo', 'request.md', 'goal.txt')


def _created(path, names):
    times = []
    for name in names:
        info = _look(_under(os.fspath(path), name))
        if info is None:
            continue
        birth = getattr(info, 'st_birthtime', None)
        if birth and sys.platform in ('win32', 'cygwin'):
            # Windows keeps a file's creation time when its mtime is set earlier, where macOS moves
            # the birth time back with it: the earlier of the two is the start there too.
            birth = min(birth, info.st_mtime)
        value = birth or info.st_mtime
        if math.isfinite(value):
            times.append(float(value))
    return min(times) if times else None


# `forge run start`, `verify`, `review` and `integrate`, and `forge handoff resume`, start their command on its own:
# its output goes to <command>-<epoch>.log and its exit code, once it ended, to <command>-<epoch>.done.
_LAUNCH = re.compile(r'(run|resume|verify|review|integrate)-([0-9]{1,12})\.(log|done)')


def _launches(path):
    """{(epoch, command): when it ended, or None} of the commands started on their own for this run. Stat'ed outside
    _Read.track, as _created is."""
    found = {}
    try:
        with os.scandir(path) as entries:
            for entry in entries:
                match = _LAUNCH.fullmatch(entry.name)
                if match is None:
                    continue
                info = _look(entry.path) if match[3] == 'done' else None
                key = (int(match[2]), match[1])
                found[key] = info.st_mtime if info is not None else found.get(key)
    except (OSError, ValueError):
        pass
    return found


def _worked(path, tasks, launches):
    """RunSummary.worked: the seconds of the commands started on their own for this run that have ended, without the hours
    in between: a plan that waited for a yes, a run that stood still, the day it was taken in. None when it has none, as
    a run in a terminal.

    A terminal keeps no times of its commands. Of a run that worked there before the first of these commands, and is only
    taken in by one, it is the time from its start to the last step that is left of it."""
    times = [max(0.0, ended - at) for (at, _), ended in launches.items() if ended is not None]
    first = min((at for at, _ in launches), default=None)
    if first is not None:
        def before(name):
            info = _look(_under(path, name))
            return [info.st_mtime] if info is not None and info.st_mtime < first else []
        steps = [at for name in ('results.tsv', 'verification.status', *(f"tasks/{task['id']}/merged" for task in tasks))
                 for at in before(name)]
        times += [max(0.0, max(steps) - begun) for begun in before('integration.base') if steps]
    return sum(times) if times else None


def _brief(title):
    return title if len(title) <= _TITLE_CAP else title[:_TITLE_CAP] + '…'


def _real_path(value):
    try:
        real = os.path.realpath(value)
    except (OSError, ValueError):
        real = os.fspath(value)
    if _TRACE.seen is not None:
        _TRACE.links.append((value, real))
    return real


def _first_line(directory, name):
    """The first line of `directory/name`, or None when the file cannot be read.

    One open. A missing file, a missing directory and a directory in the way are all None:
    a chain link is never worth an exception.
    """
    path = os.path.join(os.fspath(directory), name)
    _look(path)
    try:
        with open(path, encoding='utf-8', errors='replace') as stream:
            line = stream.readline()
    except OSError:
        return None
    return line.strip() or None


def _predecessor(reader):
    """`{key, run_id, path}` of the plan this run follows, from its `after` file, or None.

    `reader.line` is the one read: a run with no `after` file costs that one failed stat and
    nothing else. A named directory that is gone still yields a key and a path, with `run_id`
    null, so the chain stays visible.
    """
    named = reader.line('after')
    if not named:
        return None
    path = _real_path(named)
    return dict(key=run_key(path), run_id=_first_line(path, 'run_id'), path=path)


def _note_followers(runs):
    """Set `followed_by` on each listed run: `{key, run_id}` of the runs whose `after` names it. A plan whose
    planning failed goes on from nothing.

    Paths are the resolved ones `_predecessor` stored, so a symlink in an `after` file still matches.
    """
    by_predecessor = {}
    for run in runs:
        after = run.get('after')
        if not after or not after.get('path') or run.get('approval') == 'failed':
            continue
        by_predecessor.setdefault(after['path'], []).append(dict(key=run['key'], run_id=run['run_id']))
    for run in runs:
        run['followed_by'] = by_predecessor.get(run['path'], [])
    _land_before(runs)


# A task with nothing left to take in: its work is merged into the run's own branch, or there was none.
_TAKEN = frozenset(('MERGED', 'NOCHANGES'))
# Git walks a branch back to the oldest run that it is asked about: the list asks about those of the last months.
_ASKED_ABOUT_S = 90 * 86400


class _Work(NamedTuple):
    """What a run did in one repository, for what git and other runs say of it."""
    told: dict              # `landed` is written on it: the run itself, or that one of its `repos`
    name: str               # the repository's, '' in an ordinary run
    path: str | None        # the checkout
    root: str | None        # the repository
    branch: str | None      # the one that the run began on
    home: str               # the folder of the run with what it has of this repository
    accepted: str | None    # the commit with the work; None where there is none


def _work_of(run):
    """The work of a run of the list, or of a run's page, in each of its repositories."""
    kept = _ACCEPTED.get(run['path']) or {}
    if 'repos' not in run:
        return [_Work(run, '', run.get('repo'), run.get('repo_root'), run.get('repo_branch'), run['path'], kept.get(''))]
    return [_Work(item, item['name'], item['path'], item.get('root'), item.get('branch'),
                  os.path.join(run['path'], forge_repos.FOLDER, item['name']) if at else run['path'], kept.get(item['name']))
            for at, item in enumerate(run['repos'])]


def _all_landed(repos):
    """`landed` of a run in several repositories: once each one that has work of it took that in, since the last of them did."""
    took = [item.get('landed') for item in repos if item['changed']]
    if not took or not all(took):
        return None
    ats = [one['at'] for one in took]
    landed = dict(branch=took[0]['branch'], at=None if None in ats else max(ats))
    if any(one.get('remote') for one in took):
        landed['remote'] = True
    return landed


def _settle(run):
    """What follows from where its work is for the run as a whole. A try of forge's that came to nothing is over once it landed."""
    if 'repos' in run and 'landed' not in run:
        landed = _all_landed(run['repos'])
        if landed is not None:
            run['landed'] = landed
    if 'landed' in run:
        run.pop('not_taken', None)


def _tried(run, work):
    """The branch that the last `forge integrate`, which came to nothing, would have taken the work into."""
    tried = run.get('not_taken') or {}
    return tried['branches'].get(work.name) if 'branches' in tried else tried.get('branch')


def _note_taken(runs):
    """Set `landed` on the runs that a branch of the user's has though forge did not take them there: they were merged by
    hand, or through a pull request (landing.py). A try of forge's that came to nothing is over with that."""
    wanted, since = {}, time.time() - _ASKED_ABOUT_S
    for run in runs:
        if not _ACCEPTED.get(run['path']) or 'landed' in run or (run['updated'] or 0) < since or not _TAKEN.issuperset(run['counts']):
            continue
        for work in _work_of(run):
            if not work.accepted or 'landed' in work.told or not work.path:
                continue
            # A worktree that is gone has left its branches to the repository.
            repo = work.path if os.path.isdir(work.path) else work.root
            wanted.setdefault(repo, {}).setdefault(work.accepted, []).append((work, _tried(run, work)))
    for repo, asked in wanted.items():
        began = {accepted: same[0][1] or same[0][0].branch for accepted, same in asked.items()}
        for accepted, landed in landing.taken_into(repo, began).items():
            for work, _tried_into in asked[accepted]:
                work.told['landed'] = dict(landed)
    for run in runs:
        for work in _work_of(run) if run.get('not_taken') else ():
            if 'landed' in work.told or not work.accepted:
                continue
            landed = landing.squashed_into(work.path, _tried(run, work), _first_line(work.home, 'integration.base'), work.accepted)
            if landed:
                work.told['landed'] = landed
        _settle(run)


def _land_before(runs):
    """A branch that took in a run has the work of the runs before it too: set their `landed`, along each chain."""
    by_path = {run['path']: run for run in runs}
    for run in runs:
        while run.get('landed') and run.get('after'):
            before = by_path.get(run['after']['path'])
            if before is None or before.get('landed') or not _lands_with(before, run):
                break
            run = before


def _lands_with(before, run):
    """`run` goes on from the run `before` and was taken in: set `landed` on what that one left in each repository where this one
    began from there. True once it is all of its work."""
    both = 'repos' in before or 'repos' in run
    for work in _work_of(before):
        if work.told.get('landed') or work.told.get('changed') is False:
            continue
        for later in _work_of(run):
            if (not both or later.root == work.root) and _starts_where(later.home, work.home):
                work.told['landed'] = dict(later.told.get('landed') or run['landed'])
    _settle(before)
    return 'landed' in before


def _starts_where(path, before):
    """Whether the plan `path` started from the commit the run `before` ended with, or from a merge of it
    (`plan --at`), and that one did no more since. Each is the folder with what the run has of the repository."""
    base = _first_line(path, 'after.accepted') or _first_line(path, 'integration.base')
    return base is not None and base == _first_line(before, 'accepted.integration')


def _note_landed_after(found, run):
    """Set `landed` on a run whose work a branch has because it took in a run of discover() that goes on from it, or one that
    goes on from that one."""
    links = {}
    for follower, _source in found:
        named = _first_line(follower, 'after')
        if named is not None:
            links.setdefault(_real_path(named), []).append(_real_path(follower))
    for work in _work_of(run):
        if 'landed' in work.told or work.told.get('changed') is False:
            continue
        landed = _landed_after(links, run['path'], work, 'repos' not in run)
        if landed is not None:
            work.told['landed'] = landed
    _settle(run)


def _landed_after(links, path, work, alone):
    """`landed` of the work of the run `path` in one repository, once a run that goes on from there was taken in; or None.
    `alone`: it works in no other."""
    todo, seen = [(path, work.home)], {path}
    while todo:
        before, ended = todo.pop()
        for follower in links.get(before, ()):
            if follower in seen:
                continue
            reader = _Read(follower)
            place = _place_in(reader, work.root, alone)
            if place is None or not _starts_where(_home(reader, place), ended):
                continue
            landed = _landed_at(reader, place)[1] or landing.seen(reader.line(place.home + 'accepted.integration'))
            if landed is not None:
                return landed
            seen.add(follower)
            todo.append((follower, _home(reader, place)))
    return None


def _place_in(reader, root, alone):
    """Where a run works in the repository `root`; None where it does not. One that goes on from a run of one repository
    (`alone`), and works in one, is in the same."""
    places = _places_of(reader)
    if alone and len(places) == 1:
        return places[0]
    return next((place for place in places if place.path and _root_of(_home(reader, place), place.path) == root), None)


def _root_of(home, path):
    """The repository of a checkout, as repos.py resolves it for the run that has this folder of it."""
    known = repos.known(home, path)
    return repo_root(known if known is not None else repos.resolve([(home, path, 'plan')])[home], path)


def _followers(found, target):
    """`{key, run_id}` of the runs of discover() whose `after` names `target`, in list order.

    Reads each other dir's `after` file and, on a hit, its `run_id`. Does not summarize them.
    Skips `target` itself: its `after` was already read to fill the predecessor, and a dir with
    no `after` file must not be read twice.
    """
    want = _real_path(target)
    followers = []
    for path, _source in found:
        if os.fspath(path) == want:
            continue
        named = _first_line(path, 'after')
        if named is None or _real_path(named) != want:
            continue
        reader = _Read(path)
        if _approval(reader, _tasks(reader)) == 'failed':
            continue
        followers.append(dict(key=_key_of(path), run_id=_first_line(path, 'run_id')))
    return followers


# scripts/forge_legacy.REMOVED_IN and its selection file: a run made with Fractal stays readable.
_REMOVED_IN = '0.23'
_OLD_SELECTION = 'fractal-selection.json'


def _removed(reader):
    """RunSummary `removed`: {name, since, note} for a run made with Fractal, which forge removed, else None.

    The rule of scripts/forge_legacy.was_fractal: the old selection file says `enabled`, and one that
    cannot be read or parsed counts, since nothing may resume a run whose backend cannot be told."""
    if not reader.exists(_OLD_SELECTION):
        return None
    raw = reader.text(_OLD_SELECTION)
    if raw is not None and not raw.strip():
        return None
    try:
        data = json.loads(raw) if raw is not None else None
    except (ValueError, RecursionError):
        data = None
    if isinstance(data, dict) and not data.get('enabled', True):
        return None
    return dict(name='Fractal', since=_REMOVED_IN,
                note=f'made with Fractal, which forge {_REMOVED_IN} removed: it can be read here, '
                     'not run, retried or resumed')


# --- decomposition (#153): a split task's subtasks are a plan of their own, <plan>/tasks/<id>/sub ---

_DECISIONS = ('atomic', 'split', 'bounded')
_DECIDERS = ('planner', 'user', 'auto', 'default')
_DEFAULT_LIMITS = dict(depth=2, children=6, nodes=24)    # scripts/forge_decompose.DEFAULT_LIMITS
_MAX_TREE_NODES = 600      # the limit on subtasks in a run tops out at 500
_MAX_TREE_DEPTH = 8        # the depth limit tops out at 6


def sub_plan(path, ident):
    """The sub-plan of a split task, `<plan>/tasks/<id>/sub` with a task table, or None."""
    sub = Path(path) / 'tasks' / ident / 'sub'
    return sub if _is_regular(os.path.join(sub, 'tasks.tsv')) else None


def sub_plans(path, depth=0):
    """Every sub-plan under a plan dir, a task's before those of its subtasks. A plan with no
    decomposition.json has none: a split always writes one, so an older plan costs one stat."""
    path = Path(path)
    try:
        if depth >= _MAX_TREE_DEPTH or not (path / 'decomposition.json').is_file():
            return
        children = sorted((path / 'tasks').iterdir())
    except (OSError, ValueError):
        return
    for child in children:
        sub = sub_plan(path, child.name)
        if sub is not None:
            yield sub
            yield from sub_plans(sub, depth + 1)


def _parent_plan(path):
    """(plan dir, task id) of the task a sub-plan belongs to, read off its path; None for any other plan."""
    path = Path(path)
    if path.name != 'sub' or path.parent.parent.name != 'tasks':
        return None
    if not _is_regular(os.path.join(path, 'parent.json')) or not _is_regular(os.path.join(path.parents[2], 'tasks.tsv')):
        return None
    return path.parents[2], path.parent.name


def _plans_above(path):
    """The plans a sub-plan is a part of, the nearest first; none for a run's own plan."""
    found, parent = [], _parent_plan(path)
    while parent is not None and len(found) < _MAX_TREE_DEPTH:
        found.append(parent[0])
        parent = _parent_plan(parent[0])
    return found


def _parent(reader):
    """RunSummary `parent`: `{key, task, run_id, path}` of the split task a sub-plan holds the subtasks of, else None."""
    found = _parent_plan(reader.path)
    if found is None:
        return None
    plan, task = found
    reader.exists('parent.json')
    return dict(key=run_key(plan), task=task, run_id=_first_line(plan, 'run_id'), path=str(plan))


def _nodes_file(reader):
    """decomposition.json as ({task: record}, limits or None, frozen); empty for a plan that has none."""
    if not reader.exists('decomposition.json'):
        return {}, None, False
    data = reader.object('decomposition.json') or {}
    nodes = data.get('nodes')
    limits = data.get('limits')
    if isinstance(limits, dict):
        limits = {key: limits[key] if type(limits.get(key)) is int else default for key, default in _DEFAULT_LIMITS.items()}
    else:
        limits = None
    return (nodes if isinstance(nodes, dict) else {}), limits, data.get('frozen') is True


def _node_decision(record, split):
    """(decision, reason, by, at) of one task's record. An undecided task is what it is on disk."""
    record = record if isinstance(record, dict) else {}
    decision = record.get('decision') if record.get('decision') in _DECISIONS else ('split' if split else 'atomic')
    if split:
        decision = 'split'
    elif decision == 'split':
        decision = 'atomic'       # recorded as split, and its sub-plan is gone
    by = record.get('by') if record.get('by') in _DECIDERS else 'default'
    reason = record.get('reason') if isinstance(record.get('reason'), str) else ''
    at = record.get('at') if _is_number(record.get('at')) else None
    return decision, reason[:2000] or None, by, at


def _run_limits(reader):
    """The limits of the run a plan belongs to: the root plan's, with whether its first run froze them."""
    path, hops = reader.path, 0
    while hops < _MAX_TREE_DEPTH:
        found = _parent_plan(path)
        if found is None:
            break
        path, hops = found[0], hops + 1
    if path == reader.path:
        _nodes, limits, frozen = _nodes_file(reader)
    else:
        _nodes, limits, frozen = _nodes_file(_Read(path))
    return dict(limits or _DEFAULT_LIMITS, frozen=frozen)


def _sub_statuses(reader, plan_path, ids, prefix='', depth=0):
    """[{id, status, title}] for the tasks of the sub-plans of these tasks of a plan dir, through every level, in
    tree order. An id is the path from the plan's own task (`d/a`, `d/a/one`). The sub-plans' status files
    move `updated`, so a run whose subtasks are working reads as active."""
    out = []
    if depth >= _MAX_TREE_DEPTH:
        return out
    for ident in ids:
        sub_path = sub_plan(plan_path, ident)
        if sub_path is None:
            continue
        sub = _Read(sub_path)
        for child in _tasks(sub):
            out.append(dict(id=f"{prefix}{ident}/{child['id']}", status=child['status'], title=_brief(child['title'])))
            out += _sub_statuses(reader, sub.path, [child['id']], f'{prefix}{ident}/', depth + 1)
        if sub.updated is not None and (reader.updated is None or sub.updated > reader.updated):
            reader.updated = sub.updated
        if len(out) > _MAX_TREE_NODES:
            break
    return out


def _decomposition_summary(reader, tasks):
    """RunSummary `decomposition`: `{limits, split, subtasks, statuses}`, or None for a plan no decision was
    recorded in.

    `split` counts this plan's tasks that have a sub-plan, `subtasks` the tasks of every sub-plan below it,
    and `statuses` is `[{id, status, title}]` for those, in tree order."""
    if not reader.exists('decomposition.json'):
        return None
    split = sum(1 for task in tasks if sub_plan(reader.path, task['id']) is not None)
    statuses = _sub_statuses(reader, reader.path, [task['id'] for task in tasks]) if split else []
    return dict(limits=_run_limits(reader), split=split, subtasks=len(statuses), statuses=statuses)


def _node_tokens(sub, task):
    """What a subtask spent, summed over its executions: {input, cached, output}, or None when none reported any."""
    total, seen = dict(input=0, cached=0, output=0), False
    for item in _task_execs(sub, task) + _merge_execs(sub, task):
        tokens = item.get('tokens')
        if isinstance(tokens, dict):
            for key in total:
                if _is_number(tokens.get(key)):
                    total[key] += tokens[key]
                    seen = True
    return total if seen else None


def _tree_nodes(reader, sub_path, parent_id, level, budget):
    """The nodes of one sub-plan and of every sub-plan below it, in tree order. `budget` is a one-item
    list: how many more nodes may be read, so a damaged tree cannot grow the answer without bound."""
    sub = _Read(sub_path)
    records = _nodes_file(sub)[0]
    key, run_id, out = run_key(sub.path), sub.line('run_id'), []
    for task in _tasks(sub):
        if budget[0] <= 0:
            reader.truncated.append('decomposition')
            break
        budget[0] -= 1
        ident = task['id']
        below = sub_plan(sub.path, ident) if level < _MAX_TREE_DEPTH else None
        decision, reason, by, _at = _node_decision(records.get(ident), below is not None)
        task['attempts'], task['attempt'] = _attempt_state(sub, f'tasks/{ident}')
        node_id = f'{parent_id}/{ident}'
        out.append(dict(id=node_id, parent=parent_id, run=key, run_id=run_id, task=ident, level=level,
                        title=_brief(task['title']), status=task['status'], difficulty=task['difficulty'] or None,
                        model=task['dwarf'], qa=task['qa'], decision=decision, reason=reason, by=by,
                        attempts=len(task['attempts']), tokens=_node_tokens(sub, task),
                        has_diff=_nonempty(sub, f'tasks/{ident}/changes.diff')))
        if below is not None:
            out += _tree_nodes(reader, below, node_id, level + 1, budget)
    if sub.updated is not None and (reader.updated is None or sub.updated > reader.updated):
        reader.updated = sub.updated
    reader.warnings += [f'{parent_id}/sub: {warning}' for warning in sub.warnings]
    return out


def _subtasks(reader, sub_path, name, depth):
    """The tasks of a sub-plan as a run's detail has its own, and what its scheduler does while one runs it."""
    sub = _Read(sub_path)
    tasks = _tasks(sub)
    _pool, scheduler = _plan_tasks(sub, tasks, sub.line('run_id'), sub.text('request.md'), _waves(sub)[1])
    _attach_brief(sub, tasks)
    _attach_decomposition(sub, tasks, depth + 1)
    if sub.updated is not None and (reader.updated is None or sub.updated > reader.updated):
        reader.updated = sub.updated
    reader.truncated += [f'{name}/sub: {what}' for what in sub.truncated]
    return tasks, scheduler


def _attach_decomposition(reader, tasks, depth=0):
    """Set `decomposition` on every task of a plan (#153): the decision about it and, for a split task,
    its subtasks through every level. A plan that has no decomposition.json gains nothing: no key.

    {decision, reason, by, at, sub: {key, run_id, path} | None, merged, waiting, start, kept, nodes}:
    `merged` says the subtasks' work is on the task's branch, `waiting` lists the subtasks it waits for,
    `start` is keep or fresh, and `kept` the commit a fresh split set the earlier work aside at. A split task
    also has `tasks`, its own subtasks each as a task of a run's detail, and `scheduler`, as a run's detail has it."""
    records = _nodes_file(reader)[0]
    present = reader.exists('decomposition.json')
    budget = [_MAX_TREE_NODES]
    for task in tasks:
        ident = task['id']
        sub = sub_plan(reader.path, ident)
        if not present and sub is None:
            continue
        decision, reason, by, at = _node_decision(records.get(ident), sub is not None)
        entry = dict(decision=decision, reason=reason, by=by, at=at, sub=None, merged=None, waiting=None, start=None,
                     kept=None, nodes=[])
        if sub is not None:
            prefix = f'tasks/{ident}'
            link = reader.object(prefix + '/sub/parent.json') or {}
            entry.update(sub=dict(key=run_key(sub), run_id=_first_line(sub, 'run_id'), path=str(sub)),
                         merged=reader.exists(prefix + '/sub.merged'),
                         waiting=[line.strip() for line in (reader.text(prefix + '/sub.waiting') or '').splitlines()
                                  if line.strip()][:50] or None,
                         start=link.get('start') if link.get('start') in ('keep', 'fresh') else 'keep',
                         kept=reader.line(prefix + '/sub.kept'),
                         nodes=_tree_nodes(reader, sub, ident, 1, budget))
            if depth < _MAX_TREE_DEPTH:
                entry['tasks'], entry['scheduler'] = _subtasks(reader, sub, ident, depth)
        task['decomposition'] = entry


def _origin(reader):
    """RunSummary.origin: what started the run, as forge wrote it down while it made the run's folder (scripts/forge_origin.py).
    None on a run that an earlier forge made, and on the subtasks of a split task, which are part of a run."""
    if not reader.exists(forge_origin.ORIGIN):
        return None
    origin = forge_origin.parse(reader.object(forge_origin.ORIGIN))
    if origin is None:
        return None
    if origin['kind'] == 'chat':
        return dict(kind='chat', key=run_key(origin['chat']), **{key: origin[key] for key in ('title', 'message', 'at') if key in origin})
    return {key: origin[key] for key in ('kind', 'harness', 'session', 'terminal', 'at') if key in origin}


def _summary(reader, source):
    result = dict(key=run_key(reader.path), path=str(reader.path), source=source, kind='plan',
                  run_id=reader.line('run_id'), repo=reader.folder('repo'),
                  goal=reader.line('goal.txt'), decompose_level=reader.word('decompose_level'),
                  verification_status=reader.word('verification.status'))
    tasks = _tasks(reader)
    counts = {}
    for task in tasks:
        counts[task['status']] = counts.get(task['status'], 0) + 1
    final_review = reader.word('final-review.verdict')
    dwarf_models = sorted({task['dwarf'] for task in tasks if _model_name(task['dwarf'])})
    qa_models = sorted({task['qa'] for task in tasks if _model_name(task['qa'])})
    scripted = sum(1 for task in tasks if task['dwarf'] == 'script')
    # Before snapshotting `updated`: these reads are files the summary read, so a newer
    # accepted.integration (or the published verdict / review.meta) moves the activity time.
    final_review_outdated = _published_outdated(reader, tasks)
    after = _predecessor(reader)
    result['removed'] = _removed(reader)
    # Recursive decomposition (#153). Absent, not null, on a plan that has none of it: its JSON does not change.
    parent, tree = _parent(reader), _decomposition_summary(reader, tasks)
    if parent is not None:
        result['parent'] = parent
    if tree is not None:
        result['decomposition'] = tree
    # External steps waiting on their owner now (#227). Absent on a plan that has none.
    waiting_on = [dict(id=task['id'], **{key: value for key, value in
                                         _external(reader, f"tasks/{task['id']}", reader.text(f"tasks/{task['id']}/prompt.md")).items()
                                         if key != 'done'})
                  for task in tasks if task['status'] == forge_external.STATUS]
    if waiting_on:
        result['waiting_on'] = waiting_on
    # The chat that started it. Absent on a run whose forge did not write it down.
    origin = _origin(reader)
    if origin is not None:
        result['origin'] = origin
    # What forge does with the plan now. Absent on a plan nothing works on, whatever its tasks say.
    launches, split = _launches(reader.path), _split(reader)
    at_work = _at_work(reader, launches, split)
    if at_work is not None:
        result['at_work'] = at_work
    if split is not None:
        result['split'] = split
    # Each repository of a run in several, with what it has of the run. Absent on any other.
    kept = {}
    if reader.places:
        result['repos'] = [_repo_told(reader, place, kept) for place in reader.places]
    # The branch `forge integrate` took all of its work into. Absent before, and once the run did more since.
    landed = _all_landed(result['repos']) if reader.places else _landed_at(reader, _ONLY, kept)[1]
    _ACCEPTED[str(reader.path)] = kept
    if landed is not None:
        result['landed'] = landed
    # The last try of it that came to nothing. Absent once the work is in a branch, however it got there.
    not_taken = _not_taken(reader) if landed is None else None
    if not_taken is not None:
        result['not_taken'] = not_taken
    # A plan that never ran waits for its approval (#328), or its planning failed. Absent on any other plan.
    approval = _approval(reader, tasks)
    if approval is not None:
        result['approval'] = approval
    # The pictures of what merged are taken beside the run, the last of them after its end. The lock is there from the first on.
    if reader.exists('screenshots.lock'):
        for task in tasks:
            if task['status'] == 'MERGED':
                reader.stat(f"tasks/{task['id']}/screenshots/index.json")
    result.update(updated=reader.updated, created=_created(reader.path, _PLAN_START_FILES), worked=_worked(reader.path, tasks, launches),
                  task_count=len(tasks), counts=counts,
                  task_statuses=[dict(id=task['id'], status=task['status'], difficulty=task['difficulty'] or None,
                                      title=_brief(task['title']), accepted=task['accepted'],
                                      **({'repo': task['repo']} if 'repo' in task else {})) for task in tasks],
                  models=sorted(set(dwarf_models) | set(qa_models)), dwarf_models=dwarf_models, qa_models=qa_models,
                  scripted=scripted, final_review=final_review, final_review_outdated=final_review_outdated,
                  after=after)
    return result, tasks


# run dir -> {the name of each repository that has work of the run, '' in an ordinary one: the commit with it}: what a summary leaves
# out for _note_taken.
_ACCEPTED = {}
_ONLY = _Place('', None, '', '')    # the one repository of an ordinary run, for what asks no more than what the run has of it


def _landed_at(reader, place, kept=None):
    """(whether the run accepted work in this repository, {branch, at} of the last `forge integrate` that took it in there
    (`integrated`, a copy of its integrate.result) while the commit it took is still all the run accepted, else None). One that got
    there another way: _note_taken, for which `kept` gets the commit."""
    accepted = reader.line(place.home + 'accepted.integration')
    changed = accepted is not None and accepted != reader.line(place.home + 'integration.base')
    if changed and kept is not None and landing.commit(accepted):
        kept[place.name] = accepted
    record = executions.parse_resolved(reader.text(place.results + 'integrated')) if reader.exists(place.results + 'integrated') else {}
    if not record.get('target') or record['target'] != accepted:
        return changed, None
    return changed, dict(branch=record.get('branch') or None, at=_number_or_none(record.get('at')))


def _repo_told(reader, place, kept):
    """RunSummary `repos`: {name, path, changed, landed?} of one repository. `changed` says that work of the run was accepted there:
    one may be there to be read alone. _with_repo adds what repos.py knows of it."""
    changed, landed = _landed_at(reader, place, kept)
    told = dict(name=place.name, path=place.path, changed=changed)
    if landed is not None:
        told['landed'] = landed
    return told


# The states of an integrate.result in which a try to take a run in has ended with nothing changed in the user's branch.
_NOT_TAKEN = ('conflict', 'refused', 'checks', 'review', 'moved')


def _not_taken(reader):
    """{branch, state, at} of the newest `forge integrate` when it did not take this run in, while the commit it tried is
    still all the run accepted; else None. In several repositories it takes the work into all of them or into none: `branches` are
    those that it tried, by repository, and `repo` the one that stood in the way."""
    name = executions.last_try(reader)
    record = executions.parse_resolved(reader.text(name + '/integrate.result')) if name else {}
    if record.get('state') not in _NOT_TAKEN:
        return None
    told = dict(branch=record.get('branch') or None, state=record['state'], at=_number_or_none(record.get('at')))
    if not reader.places:
        return told if record.get('target') and record['target'] == reader.line('accepted.integration') else None
    branches = {}
    for place in reader.places:
        if place.name not in (record.get('repos') or '').split():
            continue
        tried = executions.parse_resolved(reader.text(f'{name}/{place.results}integrate.result'))
        if not tried.get('target') or tried['target'] != reader.line(place.home + 'accepted.integration'):
            return None
        branches[place.name] = tried.get('branch') or None
    return dict(told, repo=record.get('repo') or None, branches=branches) if branches else None


# What `run` writes as it starts, and what `forge run start` writes before it starts one (scripts/forge-run.py).
_RUN_STARTED_FILES = ('run.flags.json', 'results.tsv', 'run.start')


def _approval(reader, tasks):
    """'waiting' while the plan has tasks, every one still PENDING, and nothing says it ever ran; 'failed' when its
    planning did: `forge run plan` keeps auto's exit code in plan.done, and a refused plan (tasks with no dwarf, say)
    has its table written all the same, with nothing to approve. None once it ran."""
    if not tasks or any(task['status'] != 'PENDING' for task in tasks):
        return None
    if any(reader.exists(name) for name in _RUN_STARTED_FILES):
        return None
    return 'waiting' if reader.line('plan.done') in (None, '0') else 'failed'


def _resolved_spec(value):
    return executions.spec_of(executions.parse_resolved(value))


def _role_spec(reader, role):
    spec = reader.line(role + '.spec')
    if spec:
        return spec
    return _resolved_spec(reader.text(role + '.resolved'))


def _solo_gone(reader):
    """Whether forge-solo.sh left this run without a word: it was killed, or the computer went off. It names itself in
    pipeline.holder. An older forge did not, and where that process is gone what it started may still work on: the run
    and all it starts hold pipeline.lock while they live. A dir without that file tells nothing, and is left as it reads."""
    _unsettled()
    if _process(reader, 'pipeline.holder') is not None or not reader.exists('pipeline.lock'):
        return False
    try:
        with open(os.path.join(reader.dir, 'pipeline.lock'), 'rb') as lock:
            forge_flock.flock(lock, forge_flock.LOCK_SH | forge_flock.LOCK_NB)
    except OSError:     # somebody holds it, or nobody can say
        return False
    return True


def _solo_status(reader):
    """The status of a solo run. One that is RUNNING while nothing of it runs any more was cut off (#229)."""
    status = reader.word('status') or reader.word('verdict') or 'UNKNOWN'
    return 'INTERRUPTED' if status == 'RUNNING' and _solo_gone(reader) else status


def _solo_summary(reader, source):
    status = _solo_status(reader)
    # Stat the live logs without reading them, so `updated` moves while a model writes.
    reader.exists('dwarf.log')
    reader.exists('qa.log')
    dwarf, qa = _role_spec(reader, 'dwarf'), _role_spec(reader, 'qa')
    # The task payload keeps a dwarf spec of `script`. The model lists do not: it is not a model.
    model_dwarf, model_qa = _model_name(dwarf), _model_name(qa)
    goal = reader.line('goal.txt')
    # Before `updated` is copied out: a present `after` file is part of what the summary read.
    after = _predecessor(reader)
    removed = _removed(reader)
    holder = _process(reader, 'pipeline.holder') if status == 'RUNNING' else None
    more = {} if holder is None else dict(at_work=dict(command='solo', at=_number_or_none(holder.get('at'))))
    origin = _origin(reader)
    if origin is not None:
        more['origin'] = origin
    return dict(more, key=run_key(reader.path), path=str(reader.path), source=source, kind='solo', removed=removed,
                run_id=reader.path.name, repo=reader.folder('repo'), goal=goal,
                decompose_level=None, verification_status=None, updated=reader.updated,
                created=_created(reader.path, _SOLO_START_FILES),
                task_count=1, counts={status: 1},
                task_statuses=[dict(id='solo', status=status, difficulty=None, title=_brief(goal or 'Solo run'),
                                    accepted=False)],
                models=sorted({model_dwarf, model_qa} - {None}),
                dwarf_models=[model_dwarf] if model_dwarf else [],
                qa_models=[model_qa] if model_qa else [], scripted=1 if dwarf == 'script' else 0,
                final_review=None, final_review_outdated=None, after=after)


def summarize(path, source='plan') -> dict:
    """The run's RunSummary. The caller may add to it, not change what is in it: it is kept while the run's files
    are as they were."""
    return _summarize(os.path.realpath(path), source)


def _summarize(real, source):
    """summarize() of a path that is resolved already."""
    def make():
        reader = _Read(real, resolved=True)
        return _solo_summary(reader, source) if _kind(real) == 'solo' else _summary(reader, source)[0]
    return dict(_SUMMARIES.get((real, source), make))


def _attempt_log(reader, name):
    """attempts.tsv rows, oldest first, including the dwarf column the public attempt omits.

    The public attempt stays `{at, attempt, status, infra}`: callers compare that dict exactly.
    """
    result = []
    for label, row in reader.rows(name, 3):
        try:
            at, attempt = float(row[0]), int(row[1])
            if not math.isfinite(at):
                raise ValueError()
        except (ValueError, OverflowError):
            reader.warn(label, 'invalid epoch or attempt')
            continue
        dwarf = row[4].strip() if len(row) > 4 else ''
        result.append(dict(at=at, attempt=attempt, status=row[2],
                           infra=_nullable(row[3]) if len(row) > 3 else None, dwarf=_nullable(dwarf)))
    return result


def _public_attempt(row):
    return dict(at=row['at'], attempt=row['attempt'], status=row['status'], infra=row['infra'])


def _tries(rows):
    """How many attempts these rows tell of, as forge counts them against the cap. One that the provider stopped spends
    none, nor does one whose prompt changed under it, nor a merge that came after its attempt had a row: `accept`, or
    another try of the merge alone. A review made again spends one."""
    total, last = 0, None
    for row in rows:
        if row['status'] in ('INFRA', 'STALE') or (row['status'] == 'MERGED' and row['attempt'] == last):
            continue
        total, last = total + 1, row['attempt']
    return total


def _attempt_view(reader, name, number_file):
    rows = _attempt_log(reader, name)
    attempt = reader.number(number_file, int) if number_file else None
    if attempt is None:
        attempt = max((item['attempt'] for item in rows), default=None)
    return rows, attempt


def _history(reader, name, escalation=False):
    if not escalation:
        return [_public_attempt(row) for row in _attempt_log(reader, name)]
    result = []
    for label, row in reader.rows(name, 4):
        try:
            at, attempt = float(row[0]), int(row[1])
            if not math.isfinite(at):
                raise ValueError()
        except (ValueError, OverflowError):
            reader.warn(label, 'invalid epoch or attempt')
            continue
        # the 5th column says who decided (policy, a human's retry --dwarf, a pin); older rows have 4
        source = row[4].strip() if len(row) > 4 else ''
        result.append(dict(at=at, attempt=attempt, **{'from': row[2], 'to': row[3], 'source': source or 'policy'}))
    return result


def _attempt_state(reader, prefix):
    rows, attempt = _attempt_view(reader, prefix + '/attempts.tsv', prefix + '/attempt')
    return [_public_attempt(row) for row in rows], attempt


def _gate(reader, name):
    text = reader.text(name)
    gate = findings.parse_gate(text)
    if text is not None and gate is None:
        reader.warn(name, 'not a gate line')
    return gate


def _size(reader, name):
    """The bytes of a regular file of the run dir; 0 when there is none."""
    info = reader.stat(name)
    return info.st_size if info is not None and stat.S_ISREG(info.st_mode) else 0


def _nonempty(reader, name):
    return _size(reader, name) > 0


_REMERGE = 'remerge.d'         # a task's dir of the retry that merges what it conflicted with into it (#271)


def _note_repairs(reader, name, execs):
    """What became of the changes by which a reviewer repaired what it found (plan --review-fixes), as `repair` on its
    execution. forge logs a line when a review has ended, so a line is about the last review of its attempt that had
    ended by then: a second one reads what is too large to go in on the word of the first. The last word on a review
    counts. The findings of a repair that forge did not take are open again, as in the task's own qa.last."""
    reviews = [one for one in execs if one['role'] == 'qa' and one['state'] == 'done' and not one['shadow']]
    for label, row in reader.rows(name, 3):
        state, _, rest = row[2].strip().partition(' ')
        mine = [one for one in reviews if str(one['attempt']) == row[1]]
        if not mine or state not in ('taken', 'refused'):     # `left`: changes that nobody called a repair
            continue
        at = int(row[0]) if row[0].isdecimal() else math.inf
        item = next((one for one in reversed(mine) if (one['ended'] or 0) < at + 1), mine[-1])
        why = None if state == 'taken' else rest or 'forge gave no reason'
        numbers, large = rest.split()[1:3], rest.split()[3:4] == ['unread']
        if state == 'taken' and not (len(numbers) == 2 and all(number.isdecimal() for number in numbers)):
            reader.warn(label, 'not `taken <commit> <files> <lines>`')
            numbers = []
        files, lines = map(int, numbers) if numbers and not why else (None, None)
        count, summary = executions.repair_result(reader, item.rel + '/qa.last', why)
        read = any(one['verdict'] in ('PASS', 'FAIL') for one in reviews[reviews.index(item) + 1:])
        item['repair'] = dict(taken=state == 'taken', findings=count, files=files, lines=lines, why=why,
                              unread=state == 'taken' and large and not read)
        if why:
            item['findings'] = summary
    return execs


def _repair_refused(item):
    """Why forge did not take what this reviewer repaired itself, or None."""
    return (item.get('repair') or {}).get('why')


def _task_execs(reader, task):
    execs = executions.scan(reader, f'tasks/{task["id"]}/attempts', task['status'] == 'RUNNING',
                            ('task', 'dwarf', 'qa', 'script'))
    executions.nest(execs)
    executions.assign_attempts(execs, task['attempts'], task['attempt'])
    return _note_repairs(reader, f'tasks/{task["id"]}/review.fixes.tsv', execs)


def _merge_execs(reader, task):
    """The implementer that resolves a merge conflict of the task, on its retry, and the reviewer of the result: no
    attempt of the task, so each says what it is for (`purpose`)."""
    execs = executions.scan(reader, f'tasks/{task["id"]}/{_REMERGE}/attempts', task['status'] == 'RUNNING', ('dwarf', 'qa'))
    for item in execs:
        item.update(attempt=task['attempt'], purpose='merge')
        if item['state'] == 'running' and item is not execs[-1]:
            item['state'] = 'orphaned'      # the implementer ends before the reviewer starts
    return execs


def _solo_execs(reader, status, attempts):
    execs = executions.scan(reader, 'attempts', status == 'RUNNING', ('solo', 'dwarf', 'qa'))
    executions.nest(execs)
    # A solo run appends its attempts.tsv row on exit, so the running attempt is the next one.
    executions.assign_attempts(execs, attempts, len(attempts) + 1)
    return _note_repairs(reader, 'review.fixes.tsv', execs)


def _run_execs(reader):
    """What the run did as a whole: its schedulers, and its checks. Those of a run in several repositories are of one of them
    (`repo`), and are kept with what else came of the run there."""
    found = executions.scan(reader, 'attempts', True, ('parallel', 'verification'))
    if reader.places:
        found += _checks_in(reader, '', True)
        found.sort(key=lambda item: (item['started'] is None, item['started'] or 0.0, item['id']))
    for item in found:
        if item['state'] == 'running' and not _in_hand(reader, item['started']):
            item['state'] = 'orphaned'
    return found


def _checks_in(reader, folder, live):
    """The executions of the checks of each repository of a run in several, or of a try to take it in (`folder`)."""
    found = []
    for place in reader.places:
        for item in executions.scan(reader, posixpath.join(folder, place.results, 'attempts'), live, ('verification',)):
            item['repo'] = place.name
            found.append(item)
    return found


def _shadows(reader, ident, task_execs):
    """(entry, executions, dir) for every shadow/<id>/<attempt>-<k>/, sorted by attempt then k."""
    result = []
    for child in reader.children(f'shadow/{ident}'):
        match = re.fullmatch(r'([0-9]+)-([0-9]+)', child.name)
        if not match:
            continue
        try:
            if not child.is_dir():
                continue
            attempt, k = map(int, match.groups())
        except (OSError, ValueError):
            continue
        sub = f'shadow/{ident}/{child.name}'
        obj = reader.object(sub + '/shadow.json') or {}
        status = reader.word(sub + '/shadow.status')
        # shadow.status is written when the shadow ends, whatever the outcome.
        execs = executions.scan(reader, sub + '/attempts', status is None, ('qa',))
        # A shadow may outlive the task execution that started it, so its state stays its own.
        executions.nest(execs, task_execs, adopt_state=False)
        for item in execs:
            item['attempt'] = attempt
        run = execs[-1] if execs else None
        verdict, summary = executions.qa_result(reader, sub + '/qa.last')
        primaries = [item for item in task_execs if item['role'] == 'qa' and not item['shadow'] and item['attempt'] == attempt]
        primary = primaries[-1]['verdict'] if primaries else None
        agreement = 'unknown'
        if verdict in ('PASS', 'FAIL') and primary in ('PASS', 'FAIL'):
            agreement = 'agree' if verdict == primary else 'disagree'
        started = obj.get('started')
        if started is None and run is not None:
            started = run['started']
        entry = dict(attempt=attempt, k=k, spec=obj.get('spec'), primary=obj.get('primary'), started=started,
                     status=status, verdict=verdict, reviewed=obj.get('reviewed'), pick=obj.get('pick'),
                     execution=run['id'] if run else None, findings=summary, primary_verdict=primary,
                     agreement=agreement, ended=run['ended'] if run else None,
                     duration_s=run['duration_s'] if run else None)
        result.append((entry, execs, sub))
    result.sort(key=lambda item: (item[0]['attempt'], item[0]['k']))
    return result


def _accepted_fields(reader, name, text):
    """(attempt, over) from an accepted.by body. A non-integer attempt= is null and warned.

    status= FAIL or UNKNOWN is what was accepted over; any other or missing value is null
    (a PASS record is an acceptance with nothing to say beyond "accepted").
    """
    if not text:
        return None, None
    fields = executions.parse_resolved(text)
    attempt = None
    raw = fields.get('attempt')
    if raw:
        try:
            attempt = int(raw)
        except (ValueError, OverflowError):
            reader.warn(name, 'attempt is not an integer')
    status = fields.get('status')
    return attempt, status if status in ('FAIL', 'UNKNOWN') else None


def _log_path(reader, rel):
    """The regular file `rel` of the run dir as a Path, or None; a path that resolves outside the run is never read."""
    try:
        real = Path(os.path.realpath(reader.path / rel))
        if executions.inside(reader.path, str(real)) and stat.S_ISREG(real.stat().st_mode):
            return real
        if real.exists():
            reader.warn(rel, 'outside the run dir or not a regular file')
    except (OSError, ValueError):
        pass
    return None


_CALL_CAP = 400                # characters of the running command in RunDetail


def _dispatch_dir(owner_dir, item):
    """The dir a dispatch of this owner writes its log, prompt and records to while it runs."""
    return posixpath.join(owner_dir, _REMERGE) if item.get('purpose') == 'merge' else owner_dir


def _now(reader, owner_dir, execs):
    """Task.now: where a running task (or solo run) is. The dwarf or reviewer running in it, with the call it is
    making and when its log last moved; else the task execution's own phase."""
    running = [item for item in execs if item['state'] == 'running' and not item['shadow']]
    agent = next((item for item in reversed(running) if item['role'] in ('dwarf', 'qa', 'script')), None)
    item = agent or next((item for item in reversed(running) if item['role'] in executions.CONTAINERS), None)
    if item is None:
        return None
    now = dict(role=item['role'], execution=item['id'], attempt=item['attempt'], phase=item['phase'],
               phase_started=item['phase_started'], started=item['started'], last_output_at=None, call=None)
    if item.get('purpose'):
        now['purpose'] = item['purpose']
    if agent is not None:
        rel = posixpath.join(_dispatch_dir(owner_dir, agent), agent['role'] + '.log')
        reader.stat(rel)                       # the page redraws while the agent writes
        log = _log_path(reader, rel)
        state = transcripts.live(log, (agent['model'] or {}).get('harness')) if log is not None else None
        if state is not None:
            call = state['call']
            if call is not None:
                command = call['command']
                call = dict(call, command=command if not command or len(command) <= _CALL_CAP else command[:_CALL_CAP] + '…',
                            check=checks.classify(command) if command else None)
            now.update(last_output_at=state['last_output_at'], call=call)
    return now


def _scheduler(reader):
    """RunDetail.scheduler: whether a scheduler runs this plan now, and, while one does, what holds it: a drain, a
    stop, infrastructure pauses (scheduler-written infra.paused) and the capacity it dispatches up to. A drain or a
    stop of the run whose task these subtasks are holds them too (forge-schedule.py reads both plans)."""
    live = _process(reader, 'scheduler.live') is not None
    result = dict(live=live, drained=False, stopping=None, pauses=[], max_parallel=None)
    if not live:
        return result
    above = [other for other in map(_Read, _plans_above(reader.path)) if _process(other, 'scheduler.live') is not None]
    stops = [plan.line('stop') for plan in (reader, *above)]
    capacity = reader.number('max_parallel', int)
    result.update(drained=any(plan.exists('drain') for plan in (reader, *above)),
                  stopping=next((mode for mode in ('now', 'graceful') if mode in stops), None),
                  max_parallel=capacity if capacity is not None and 1 <= capacity <= 64 else None)
    paused = reader.object('infra.paused') if reader.exists('infra.paused') else None
    for scope in (paused or {}).get('scopes') or []:
        if isinstance(scope, dict):
            pause = {key: scope.get(key) for key in
                     ('scope', 'class', 'harness', 'model', 'tasks', 'cycle', 'until', 'exhausted')}
            # the keys forge added later: an older scope has none, so they read as false and null
            hint, reset_at = scope.get('hint'), scope.get('reset_at')
            numeric = isinstance(reset_at, (int, float)) and not isinstance(reset_at, bool)
            pause.update(needs_you=scope.get('needs_you') is True, hint=hint if isinstance(hint, str) else None,
                         reset_at=reset_at if numeric else None)
            result['pauses'].append(pause)
    return result


# Not NEEDS_INPUT or NEEDS_DECISION: those wait for the user, so a task that depends on one waits rather than stops.
# IMPLEMENTED is not here either: the member's own work is in and it waits for the group's review. Nor is AWAITING, whose
# next review waits for another task's change. A task that depends on one waits, it does not stop.
_STOPPED = ('FAIL', 'BLOCKED', 'INFRA', 'INTERRUPTED', 'TIMEOUT', 'ERROR', 'CONFLICT', 'NOCHANGES', 'INVALIDATED', 'UNKNOWN')

# How status_class, and through it _waiting, reads a status.
# done is MERGED only. PASS is saved and not merged yet, so a dependent still lists it.
# NOCHANGES is failed: it is in _STOPPED and will not merge. The page paints PASS and NOCHANGES
# as finished; this reader does not, because a dependent is not free of either.
# IMPLEMENTED is waiting, with NEEDS_INPUT and NEEDS_DECISION: awaiting the group's review.
# It is not done, not active and not failed.
_DONE_STATUS = frozenset(('MERGED',))
_ACTIVE_STATUS = frozenset(('RUNNING', 'SPLITTING'))
_WAITING_STATUS = frozenset(('NEEDS_INPUT', 'NEEDS_DECISION', 'AWAITING', 'IMPLEMENTED', forge_external.STATUS))


def status_class(status):
    """'done', 'active', 'waiting' or 'failed', or None for a status in none of those buckets.

    `_waiting` uses this for a dependency: 'done' drops it from `on`, 'failed' puts it in
    `stopped`, and 'waiting' leaves it in `on` only. PENDING is None (not started). PASS is
    None too (saved, not merged). IMPLEMENTED is 'waiting': awaiting group review.
    """
    if status in _DONE_STATUS:
        return 'done'
    if status in _ACTIVE_STATUS:
        return 'active'
    if status in _WAITING_STATUS:
        return 'waiting'
    if status in _STOPPED:
        return 'failed'
    return None


_DETAIL_CAP = 400              # characters of an infra stop's detail, a short text
_ATTEMPT_CAP = 8               # a plan without a max_attempts file
_LEDGER_KEEP = 50              # the newest ledger rows a task keeps


def _escalation_stop(reader, ident):
    """The retry policy stopped this task: {attempts, model, split} from escalation.stop and split.suggested."""
    text = reader.text(f'tasks/{ident}/escalation.stop')
    if text is None:
        return None
    cells = (text.splitlines() or [''])[0].split('\t')
    attempts = int(cells[0]) if cells[0].strip().isdigit() else None
    split = (reader.text(f'tasks/{ident}/split.suggested') or '').strip()
    return dict(kind='escalation', attempts=attempts, model=cells[1].strip() if len(cells) > 1 and cells[1].strip() else None,
                split=reader.cap(split, f'tasks/{ident}/split.suggested', 600) or None)


def _number_or_none(value):
    """A key=value number (reset_at, retry_after): None when missing, empty or not finite."""
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


_INFRA_TABLE = Path(__file__).resolve().parents[2] / 'scripts' / 'forge_infra.py'
_INFRA_STATE = {}


def _forge_infra():
    """forge's table of infrastructure causes (scripts/forge_infra.py), loaded once and read-only; None when it
    cannot be, which leaves needs_you false and hint null."""
    if 'module' not in _INFRA_STATE:
        try:
            spec = importlib.util.spec_from_file_location(
                'forge_infra_for_ui', _INFRA_TABLE, loader=findings._ReadOnlyLoader('forge_infra_for_ui', str(_INFRA_TABLE)))
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            _INFRA_STATE['module'] = module if callable(getattr(module, 'stop_of', None)) else None
        except Exception:
            _INFRA_STATE['module'] = None
    return _INFRA_STATE['module']


def _infra(reader, prefix, status, ident):
    """task['infra']: the stop record of an INFRA task (infra.txt, key=value lines); None for any other status.
    needs_you and hint are forge's own answer (forge_infra.stop_of): the pause that names the task, live
    (infra.paused) or the one the run ended with (infra.last), else what the cause asks for with no peer."""
    if status != 'INFRA':
        return None
    return _infra_told(reader, prefix, executions.parse_resolved(reader.text(prefix + '/infra.txt')), ident)


def _infra_told(reader, prefix, fields, ident):
    record = dict(cause=fields.get('class') or None, stage=fields.get('stage') or None,
                  harness=fields.get('harness') or None, model=fields.get('model') or None,
                  reset_at=_number_or_none(fields.get('reset_at')), retry_after=_number_or_none(fields.get('retry_after')),
                  detail=reader.cap(fields.get('detail') or None, prefix + '/infra_detail', _DETAIL_CAP),
                  needs_you=False, hint=None)
    module = _forge_infra()
    if module is not None:
        try:
            scopes = module.parse_pauses(reader.text('infra.paused')) or module.parse_pauses(reader.text('infra.last'))
            judged = module.stop_of(ident, fields, scopes, time.time())
            record.update(needs_you=judged.get('needs_you') is True,
                          hint=judged.get('hint') if isinstance(judged.get('hint'), str) else None)
        except Exception:
            pass
    return record


_SEE = re.compile(r' \u2014 see (\S.*)$')
_TERMINAL_CODES = re.compile(r'\x1b\[[0-9;?]*[ -/]*[@-~]')
_SAID_BYTES = 16384


# What git puts around the reason: lines for programs, and those that only say that it stopped.
_GIT_ASIDE = ('[GNUPG:]', 'hint:', 'fatal: failed to write commit object', 'Not committing merge;', 'fatal: adding files failed',
              'fatal: Could not reset index file to revision')


def _plain_lines(text):
    """The lines a person can read of a log: no blank ones, no colour codes, none of a harness's own JSON, nor what
    git puts around its reason."""
    lines = (_TERMINAL_CODES.sub('', line).strip() for line in re.split(r'[\r\n]+', text or ''))
    return [line for line in lines if line and not line.startswith('{"') and not line.startswith(_GIT_ASIDE)]


def _git_said(reader, name):
    """Why git did not make a merge, by the last line of what it printed."""
    lines = _plain_lines(reader.text(name, _SAID_BYTES))
    return reader.cap(lines[-1], name, _DETAIL_CAP) if lines else None


def _last_said(reader, prefix, name='task.out', base=None):
    """The last thing said before a task stopped on an error: the last line of its task.out, followed through each
    `see FILE` to the log that has the reason, as long as that is a file of the task's own dir (`base`, which is
    `prefix` but for a solo run). The same for a group's review, by its group.out."""
    said, base = None, prefix if base is None else base
    for _ in range(4):
        lines = _plain_lines(reader.text(posixpath.join(base, name), _SAID_BYTES))
        if not lines:
            break
        see = _SEE.search(lines[-1])
        said = lines[-1][:see.start()] if see else lines[-1]
        if see is None or os.path.basename(see[1]) == name:
            break
        name = os.path.basename(see[1])
    return reader.cap(said, prefix + '/stopped_said', _DETAIL_CAP)


def _told(reader, name, prefix):
    """How an implementer that changed nothing explains it in its last message, for task['stopped']: {said, asks}."""
    text = reader.text(name)
    asks = forge_talk.first_question(text)
    return dict(dict(asks=reader.cap(asks, prefix + '/stopped_asks', _DETAIL_CAP)) if asks else {},
                said=reader.cap(_first_words(text), prefix + '/stopped_said', _DETAIL_CAP))


def _first_words(text):
    """The first line a message says something with, past a heading, or None."""
    for line in map(str.strip, (text or '').splitlines()):
        said = forge_talk.unmarked(line)
        if any(char.isalnum() for char in said) and not line.startswith(('#', '```')):
            return said
    return None


def _stopped(reader, prefix, status):
    """task['stopped'], what only the run dir tells of why the task stopped, absent when it has nothing to add:
    {why: 'conflict', files, tried} for a merge that conflicted (`tried`: its retry could not bring the two
    together either) and {why: 'conflict', files: [], tried, said} for one that git did not make for another reason,
    {why: 'empty', said} for a last attempt that left no change at all and {why: 'same', said} for one that left what the
    one before it had (forge retries neither by itself; `said` is how its implementer explains it, with `asks` when it asks
    something), {why: 'error', said} for the last words of one that broke. A task that waits for an answer has the same
    two, without `said`, when it asked instead of working: its question is needs_input."""
    if status == 'CONFLICT':
        files = [line.strip() for line in (reader.text(prefix + '/conflict.files') or '').splitlines() if line.strip()]
        said = None if files else _git_said(reader, prefix + '/merge.out')
        return dict(why='conflict', files=files[:50], tried=reader.exists(prefix + '/remerge.d/dwarf.cmd'),
                    **(dict(said=said) if said else {}))
    if status == 'FAIL' and reader.exists(prefix + '/noretry'):
        # Else no model worked on that try: a script, or a task whose subtasks do its work.
        by_model = (reader.text(prefix + '/qa.last') or '').startswith(('The dwarf ', 'The retry '))
        return dict(_told(reader, prefix + '/dwarf.last', prefix) if by_model else dict(said=None),
                    why='same' if _nonempty(reader, prefix + '/changes.diff') else 'empty')
    if status == 'NEEDS_INPUT' and reader.exists(prefix + '/changes.diff'):
        # The dwarf-message gate stops one that did work too, before its changes are read: these are an earlier try's then.
        left, before = _size(reader, prefix + '/changes.diff'), _size(reader, prefix + '/changes.prev.diff')
        if not left or left == before:
            return dict(why='same' if left else 'empty', said=None)
    if status == 'ERROR':
        return dict(why='error', said=_last_said(reader, prefix))
    return None


def _lateral(reader, name):
    """task['lateral']: the moves of a stopped dispatch to another model of its tier (lateral.tsv), read as escalations are."""
    result = []
    for label, row in reader.rows(name, 6):
        try:
            at, attempt = float(row[0]), int(row[1])
            if not math.isfinite(at):
                raise ValueError()
        except (ValueError, OverflowError):
            reader.warn(label, 'invalid epoch or attempt')
            continue
        result.append(dict(at=at, attempt=attempt, role=row[2], cause=row[5], **{'from': row[3], 'to': row[4]}))
    return result


def _ledger(reader, name):
    """task['ledger']: one row per review (ledger.tsv), the newest _LEDGER_KEEP. `-` is None; the counts are ints."""
    result = []
    for label, row in reader.rows(name, 11):
        try:
            at, attempt = float(row[0]), int(row[1])
            if not math.isfinite(at):
                raise ValueError()
            confirmed, new, carried, diff_bytes = (int(cell) for cell in row[6:10])
            delta = _nullable(row[10])
            delta = None if delta is None else int(delta)
        except (ValueError, OverflowError):
            reader.warn(label, 'invalid epoch, attempt or count')
            continue
        result.append(dict(at=at, attempt=attempt, review=row[2], verdict=row[3], gate=_nullable(row[4]),
                           worst=_nullable(row[5]), confirmed=confirmed, new=new, carried=carried,
                           diff_bytes=diff_bytes, delta_bytes=delta))
    if len(result) > _LEDGER_KEEP:
        reader.truncated.append(name)
        del result[:-_LEDGER_KEEP]
    return result


def _decision_reasons(reader, prefix):
    """(the reasons on decision.md's first line, the text after it or None without the file, whether it has that line)."""
    text = reader.text(prefix + '/decision.md')
    first, _, rest = (text or '').partition('\n')
    match = re.fullmatch(r'\s*reasons:(.*)', first)
    return _list(match.group(1)) if match else [], rest if match else text, match is not None


def _decision(reader, prefix, status):
    """task['decision'] of a task that stopped for one (NEEDS_DECISION, and AWAITING while its own review comes first):
    `reasons` from decision.md's first line, `text` the markdown after it. With the reason `plan`, `outside` is the files
    its last review wants changed that the task does not declare, and `unmerged` why forge did not review it again on what
    came in of them (overtaken.why)."""
    if status not in ('NEEDS_DECISION', 'AWAITING'):
        return None
    reasons, text, told = _decision_reasons(reader, prefix)
    if text is not None and not told:
        reader.warn(prefix + '/decision.md', 'no reasons line')
    decision = dict(reasons=reasons, text=None if text is None else reader.cap(text, prefix + '/decision'))
    outside = _outside(reader, prefix) if 'plan' in reasons else []
    if outside:
        decision['outside'] = outside
        why = (reader.text(prefix + '/overtaken.why') or '').strip()
        if why:
            decision['unmerged'] = reader.cap(why, prefix + '/overtaken.why', _DETAIL_CAP)
    return decision


def _outside(reader, prefix, warn=True):
    """[{path, owner, owner_status, repo?, came_in?, waits?}] of tasks/<id>/outside.json (scripts/forge_outside.py writes it):
    `owner` is the task that declares the path, or None; `repo` the repository of the run that it is in where that is
    another than the task's; `came_in` what has changed it since the copy that was reviewed was
    made, [{task, commit}]; `waits` is `owner` where forge reviews the task again by itself once the owner's change has
    merged, and `task` where the owner starts only once this task has merged."""
    try:
        items = json.loads(reader.text(prefix + '/outside.json') or '[]')
    except ValueError:
        if warn:
            reader.warn(prefix + '/outside.json', 'not JSON')
        return []

    def dicts(value):
        return [item for item in (value if isinstance(value, list) else [])[:20] if isinstance(item, dict)]
    found = []
    for item in dicts(items):
        if not isinstance(item.get('path'), str):
            continue
        told = dict(path=item['path'], owner=_str(item.get('owner')), owner_status=_str(item.get('owner_status')))
        came_in = [dict(task=_str(change.get('task')), commit=change['commit']) for change in dicts(item.get('came_in'))
                   if isinstance(change.get('commit'), str)]
        if came_in:
            told['came_in'] = came_in
        if item.get('waits') in ('owner', 'task'):
            told['waits'] = item['waits']
        if _str(item.get('repo')):      # of another repository of the run than the task's
            told['repo'] = item['repo']
        found.append(told)
    return found


def _decisions(reader, name):
    """task['decisions']: one human decision per row of decisions.tsv (epoch, attempt, choice, reason)."""
    result = []
    for label, row in reader.rows(name, 3):
        try:
            at, attempt = float(row[0]), int(row[1])
            if not math.isfinite(at):
                raise ValueError()
        except (ValueError, OverflowError):
            reader.warn(label, 'invalid epoch or attempt')
            continue
        result.append(dict(at=at, attempt=attempt, choice=row[2], reason=_nullable('\t'.join(row[3:]))))
    return result


def _max_attempts(reader):
    """The plan's max_attempts: a whole number, 0 for no cap; 8 without the file or when it is not a whole number."""
    value = reader.number('max_attempts', int)
    if value is not None and value < 0:
        reader.warn('max_attempts', 'negative')
        value = None
    return _ATTEMPT_CAP if value is None else value


def _grant(choice):
    """The N of a retry=N choice (`retry=N dwarf=<spec>` too), however many digits it has; 0 for any other choice."""
    match = re.match(r'retry=([0-9]+)(?: |$)', choice)
    try:
        return int(match.group(1)) if match else 0
    except ValueError:  # more digits than Python reads as an int: a reader must not raise over one bad row
        return 0


_ADOPT_NAME = re.compile(r'adopt-[0-9]+-[0-9]+')


def _adoptions(reader):
    """One row per range `adopt` brought in (adoptions.tsv: epoch, base, tip, verdict, approved, spec, review, reason).
    `findings` summarizes its review's reply and `diff` says the range's diff is there to open (#131); both are
    None or False when `review` does not name an adopt-<epoch>-<pid> dir of the run."""
    result = []
    for label, row in reader.rows('adoptions.tsv', 8):
        try:
            at = float(row[0])
            if not math.isfinite(at):
                raise ValueError()
        except (ValueError, OverflowError):
            reader.warn(label, 'invalid epoch')
            continue
        name = row[6] if _ADOPT_NAME.fullmatch(row[6] or '') and reader.exists(row[6]) else None
        # In a run of several repositories the last field is the one that has the commits.
        repo = {'repo': row.pop()} if len(row) > 8 and any(place.name == row[-1] for place in reader.places) else {}
        result.append(dict(at=at, base=row[1], tip=row[2], verdict=row[3], approved=row[4] == '1', spec=_nullable(row[5]),
                           review=_nullable(row[6]), reason=_nullable('\t'.join(row[7:])), **repo,
                           findings=executions.qa_result(reader, name + '/qa.last')[1] if name else None,
                           diff=bool(name) and reader.exists(name + '/range.diff')))
    return result


def _attempt_cap(max_attempts, decisions):
    """A task's attempt cap: max_attempts plus the N of each retry=N decision. None when max_attempts is 0 (no cap)."""
    if max_attempts == 0:
        return None
    return max_attempts + sum(_grant(item['choice']) for item in decisions)


def _brief_writer_alive(reader):
    """brief.pid names a running process: the question writer `run` started has not finished."""
    try:
        pid = int((reader.text('brief.pid') or '').split()[0])
    except (OSError, ValueError, IndexError):
        return False
    return forge_proc.pid_alive(pid)


def _brief_wait(reader, ident):
    """Why a gated plan holds this task, as forge-schedule.py tells it: the ids of its must_answer questions that
    have no entry in brief.answers.json, or `[]` when it has no brief.json yet and the writer still runs.
    None for any other level, or when nothing holds it."""
    if reader.word('brief') != 'gated':
        return None
    brief = reader.object(f'tasks/{ident}/brief.json')
    if brief is None:
        return [] if not reader.exists(f'tasks/{ident}/brief.json') and _brief_writer_alive(reader) else None
    answers = reader.object(f'tasks/{ident}/brief.answers.json') or {}
    asked = [q['id'] for q in brief.get('questions') or [] if isinstance(q, dict) and q.get('must_answer') is True
             and isinstance(q.get('id'), str) and q['id'] and q['id'] not in answers]
    return asked or None


def _waiting(reader, tasks, scheduler):
    """Task.waiting: why a task that is not running is not, as far as the run dir tells.

    owner (its next review waits for the change of the tasks that have the files its last one asks for) and escalation
    (the retry policy stopped it), whether or not a scheduler runs; and while one runs: infra (a pause holds it), deps (on
    tasks not merged yet), drained, stopping, brief (a gated plan waits for your answer), overlap (it shares files with a
    running task), slot (the run is at its capacity) or next (nothing holds it: it starts at the scheduler's next turn)."""
    status = {task['id']: task['status'] for task in tasks}
    running = [task for task in tasks if task['status'] == 'RUNNING']
    for task in tasks:
        task['waiting'] = None
        if task.pop('stale', False):
            # #229: left RUNNING by a forge process that is gone. handoff resume saves its work and resets it.
            task['waiting'] = dict(kind='stale', status='RUNNING',
                                   command='forge handoff resume ' + shlex.quote(str(reader.path)))
            continue
        if task['status'] in ('RUNNING', 'MERGED'):
            continue
        if (owners := task.pop('awaits', None)) is not None:
            task['waiting'] = dict(kind='owner', on=owners,
                                   stopped=[owner for owner in owners if status_class(status.get(owner)) == 'failed'])
            continue
        stop = _escalation_stop(reader, task['id'])
        if stop is not None:
            task['waiting'] = stop
            continue
        if not scheduler['live'] or task['status'] not in ('PENDING', 'INFRA'):
            continue
        pause = next((p for p in scheduler['pauses'] if p['scope'] == 'all' or task['id'] in (p['tasks'] or [])), None)
        if pause is not None:
            task['waiting'] = dict(pause, kind='infra')
            continue
        if task['status'] != 'PENDING':
            continue
        on = [dep for dep in task['deps'] if status_class(status.get(dep)) != 'done']
        if on:
            task['waiting'] = dict(kind='deps', on=on,
                                   stopped=[dep for dep in on if status_class(status.get(dep)) == 'failed'])
        elif scheduler['stopping']:
            task['waiting'] = dict(kind='stopping', mode=scheduler['stopping'])
        elif scheduler['drained']:
            task['waiting'] = dict(kind='drained')
        elif (asked := _brief_wait(reader, task['id'])) is not None:
            task['waiting'] = dict(kind='brief', questions=asked)
        else:
            mine = [_scope(path) for path in task['files'] if path and path != '-']
            shared = [other['id'] for other in running if _overlap(mine, [_scope(p) for p in other['files'] if p and p != '-'])]
            cap = scheduler['max_parallel']
            if shared:
                task['waiting'] = dict(kind='overlap', on=shared)
            elif cap is not None and len(running) >= cap:
                task['waiting'] = dict(kind='slot', running=len(running), max_parallel=cap)
            else:
                task['waiting'] = dict(kind='next')


# The first paragraph of a task's approach (else its prompt), after the markdown title.
_GOAL_CAP = 600
_ATX = re.compile(r'^[ ]{0,3}#{1,6}(?:[ \t]|$)')
_CRITERIA = re.compile(r'^## Acceptance criteria[ \t]*:?[ \t]*$')
_FENCE = re.compile(r'^( {0,3})(`{3,}|~{3,})(.*)$')
# retry_sources.tsv sources. Anything else is warned and skipped; the last known row for an attempt wins.
_RETRY_SOURCES = frozenset(('review', 'prereview', 'bounce', 'message', 'cutoff', 'answer', 'prompt'))
_DATASET = None


def _open_fence(line):
    match = _FENCE.match(line)
    if match is None:
        return None
    mark, info = match.group(2), match.group(3)
    if mark[0] == '`' and '`' in info:
        return None
    return mark[0], len(mark)


def _close_fence(line, opened):
    match = _FENCE.match(line)
    if match is None:
        return False
    mark, info = match.group(2), match.group(3)
    return mark[0] == opened[0] and len(mark) >= opened[1] and not info.strip()


_IMAGE = re.compile(r'!\[([^\[\]]*)\]\([^)]*\)')
_LINK = re.compile(r'\[([^\[\]]*)\]\([^)]*\)')
# A marker inside a word (`2*3*4`) is not emphasis. Underscores are left as written.
_STRONG = re.compile(r'(?<!\w)\*\*([^*]+)\*\*(?!\w)')
_EM = re.compile(r'(?<!\w)\*(?!\*)(\S(?:[^*]*?\S)?)\*(?!\w)')
_STRIKE = re.compile(r'(?<!\w)~~([^~]+)~~(?!\w)')


def _hold_code(text):
    """Replace inline code spans with placeholders. Return `(text, contents)`.

    Contents keep their characters and lose the backticks. A span that starts and ends
    with a space, and is not all spaces, loses one space on each side.
    """
    pieces, held = [], []
    index, size = 0, len(text)
    while index < size:
        if text[index] != '`':
            pieces.append(text[index])
            index += 1
            continue
        end = index
        while end < size and text[end] == '`':
            end += 1
        length, cursor, close = end - index, end, None
        while cursor < size:
            if text[cursor] != '`':
                cursor += 1
                continue
            run = cursor
            while run < size and text[run] == '`':
                run += 1
            if run - cursor == length:
                close = run
                break
            cursor = run
        if close is None:
            pieces.append(text[index:end])
            index = end
            continue
        interior = text[end:close - length]
        if len(interior) >= 2 and interior[0] == ' ' and interior[-1] == ' ' and interior.strip(' '):
            interior = interior[1:-1]
        held.append(interior)
        pieces.append(f'\ue000{len(held) - 1}\ue000')
        index = close
    return ''.join(pieces), held


def _plain_inline(text):
    """Drop inline markdown. Code-span contents stay literal, and underscores stay."""
    held_text, held = _hold_code(text)
    plain = _IMAGE.sub(r'\1', held_text)
    plain = _LINK.sub(r'\1', plain)
    plain = _STRONG.sub(r'\1', plain)
    plain = _EM.sub(r'\1', plain)
    plain = _STRIKE.sub(r'\1', plain)
    for index, interior in enumerate(held):
        plain = plain.replace(f'\ue000{index}\ue000', interior)
    return plain


def _goal_text(text):
    """The first prose paragraph after an optional `# ` title, as plain text, or None."""
    if not text:
        return None
    lines, index = text.splitlines(), 0
    while index < len(lines) and not lines[index].strip():
        index += 1
    if index < len(lines) and lines[index].startswith('# '):
        index += 1
    while index < len(lines) and (not lines[index].strip() or _ATX.match(lines[index])):
        index += 1
    paragraph = []
    while index < len(lines) and lines[index].strip() and not _ATX.match(lines[index]):
        paragraph.append(lines[index].strip())
        index += 1
    if not paragraph:
        return None
    return re.sub(r'\s+', ' ', _plain_inline('\n'.join(paragraph))).strip() or None


def _criteria_text(text):
    """prompt.md's `## Acceptance criteria` section, up to the next `## ` heading, or None.

    A fenced `## ` does not end the section, and a `### ` subsection stays inside it.
    """
    if not text:
        return None
    fence, started, body = None, False, []
    for line in text.splitlines():
        if fence is not None:
            if started:
                body.append(line)
            if _close_fence(line, fence):
                fence = None
            continue
        opened = _open_fence(line)
        if opened is not None:
            fence = opened
            if started:
                body.append(line)
            continue
        if not started:
            started = _CRITERIA.match(line) is not None
            continue
        if line.startswith('## '):
            break
        body.append(line)
    if not started:
        return None
    return '\n'.join(body).strip() or None


def _forge_dataset():
    """forge_dataset, loaded from scripts/, or None when it cannot be imported. Cached.

    scripts/ is on the path only while that import runs.
    """
    global _DATASET
    if _DATASET is False:
        return None
    if _DATASET is not None:
        return _DATASET
    scripts = str(Path(__file__).resolve().parents[2] / 'scripts')
    inserted = scripts not in sys.path
    if inserted:
        sys.path.insert(0, scripts)
    try:
        import forge_dataset
    except Exception:
        _DATASET = False
        return None
    finally:
        if inserted and scripts in sys.path:
            sys.path.remove(scripts)
    _DATASET = forge_dataset
    return _DATASET


def _github_origin(reader, repo=None):
    """The run repo's origin URL, from the plan's `repo` file then `.git/config`; that of `repo`, of a run in several. No git,
    no network.

    A missing config is not a warning: `#N` then has a null url.
    """
    repo = repo or reader.folder('repo')
    module = _forge_dataset() if repo else None
    if module is None:
        return None
    try:
        return module.git_origin(repo)
    except Exception:
        return None


def _header(reader, title, prompt, approach, request, field, origin):
    """`{title, goal, criteria, links}` from the raw prompt, approach and request texts."""
    goal = _goal_text(approach)
    if goal is None:
        goal = _goal_text(prompt)
    found, seen = [], set()
    for name, text in (('prompt.md', prompt), ('approach.md', approach), ('request.md', request)):
        if not text:
            continue
        for item in links.extract(text, name, origin):
            key = (item['kind'], item['number'], item['url'])
            if key in seen:
                continue
            seen.add(key)
            found.append(item)
    return dict(title=title, goal=reader.cap(goal, field + '/goal', _GOAL_CAP),
                criteria=reader.cap(_criteria_text(prompt), field + '/criteria'), links=found)


def _retry_sources(reader, name):
    """`{attempt: source}` from retry_sources.tsv. The last known source for an attempt wins."""
    found = {}
    for label, row in reader.rows(name, 3):
        try:
            attempt = int(row[0])
        except ValueError:
            reader.warn(label, 'invalid attempt')
            continue
        source = row[1].strip()
        if source not in _RETRY_SOURCES:
            reader.warn(label, 'unknown retry source')
            continue
        found[attempt] = source
    return found


def _queued_retries(reader):
    """`{task: [epoch, ...]}` of control.log lines that queued a retry.

    A scheduler settlement carries `outcome` and actor `scheduler`; it is not the queue.
    A line that is not JSON is skipped, with no warning.
    """
    found = {}
    for line in (reader.text('control.log') or '').splitlines():
        if not line.strip():
            continue
        try:
            obj = json.loads(line)
        except (ValueError, RecursionError):
            continue
        if not isinstance(obj, dict) or obj.get('action') != 'retry':
            continue
        if obj.get('outcome') or obj.get('actor') == 'scheduler':
            continue
        task, at = obj.get('task'), obj.get('at')
        if not isinstance(task, str) or not task:
            continue
        if isinstance(at, bool) or not isinstance(at, (int, float)) or not math.isfinite(at):
            continue
        found.setdefault(task, []).append(float(at))
    return found


def _manual_indexes(rows, times):
    """Row indexes a queued retry explains.

    attempts.tsv is written when the attempt ends, so the queue explains the next attempt:
    the first row that is not attempt 1 and whose end is at or after the queue, plus later
    rows of that same attempt number that also end then. An earlier row of the same number,
    already finished before the queue, is not that retry.
    """
    found = set()
    for moment in times:
        chosen = None
        for index, row in enumerate(rows):
            if row['attempt'] == 1 or row['at'] < moment:
                continue
            if chosen is None:
                chosen = row['attempt']
            if row['attempt'] == chosen:
                found.add(index)
    return found


def _attempt_reason(index, row, rows, sources, escalations, manual):
    """Why this attempt ran: first, a recorded retry source, an escalation, a queued retry, or unknown."""
    if row['attempt'] == 1:
        return 'first'
    source = sources.get(row['attempt'])
    if source:
        return source
    # escalations.tsv names the attempt that finished, which is the previous one. The signal
    # is a dwarf change while any escalation is recorded, not that column.
    previous = rows[index - 1]['dwarf'] if index else None
    if row['dwarf'] != previous and escalations:
        return 'escalation'
    if index in manual:
        return 'manual'
    return 'unknown'


def _attempt_review(execs, attempt):
    """The newest done, non-shadow qa execution of this attempt, or None."""
    chosen = None
    for item in execs:
        if item.get('shadow') or item.get('role') != 'qa' or item.get('state') != 'done':
            continue
        if item.get('attempt') != attempt:
            continue
        chosen = item
    return chosen


_STEER_LIMIT = 50   # messages read from one steer file


def _steer_list(reader, name, with_text=False):
    """The messages of a steer file (#134: `forge control steer`), oldest first: `{actor, at, chars}`, and `text`
    (capped) when asked. A line that is not such an object is warned and skipped."""
    out = []
    for n, line in enumerate((reader.text(name) or '').splitlines()[:_STEER_LIMIT], 1):
        if not line.strip():
            continue
        obj = reader.object(f'{name} line {n}', line)
        if not isinstance(obj, dict) or not isinstance(obj.get('text'), str):
            if obj is not None:
                reader.warn(name, f'line {n} is not a message')
            continue
        item = dict(actor=obj.get('actor') if isinstance(obj.get('actor'), str) else None,
                    at=obj.get('at') if _is_number(obj.get('at')) else None, chars=len(obj['text']))
        if obj.get('mode') == 'live':      # sent to the running implementer (#252)
            item['mode'] = 'live'
        if with_text:
            item['text'] = reader.cap(obj['text'], name, size=8000)
        out.append(item)
    return out


_ANSWERS = 50   # questions read of one task
_ANSWER_HEAD = "## The user's answer\n\n"   # what forge puts over an answer in the next attempt's findings


def _answers(reader, base):
    """TaskDetail.answers: each question of the task and what the user answered, oldest first: `{at, attempt, question,
    answer}`, `attempt` the one that asked. A forge from before answers.jsonl kept the last one only, in what it told
    the next attempt."""
    name, out = base + 'answers.jsonl', []
    if reader.exists(name):
        for n, line in enumerate((reader.text(name) or '').splitlines(), 1):
            obj = reader.object(f'{name} line {n}', line) if line.strip() else None
            if obj and isinstance(obj.get('question'), str) and isinstance(obj.get('answer'), str):
                out.append(dict(at=obj['at'] if _is_number(obj.get('at')) else None,
                                attempt=obj['attempt'] if type(obj.get('attempt')) is int else None,
                                question=reader.cap(obj['question'], base + 'answers'),
                                answer=reader.cap(obj['answer'], base + 'answers')))
        return out[-_ANSWERS:]
    if not reader.exists(base + 'retry_findings.source') or reader.word(base + 'retry_findings.source') != 'answer':
        return out
    told = (reader.text(base + 'retry_findings.md') or '').rpartition(_ANSWER_HEAD)
    lines = told[2].split('\n') if told[1] else []
    asked = list(itertools.takewhile(lambda line: line.startswith('>'), lines))
    answer = '\n'.join(lines[len(asked):]).strip()
    if answer:
        after = [n for n, why in _retry_sources(reader, base + 'retry_sources.tsv').items() if why == 'answer']
        question = '\n'.join(line[2:] for line in asked).strip()
        out.append(dict(at=None, attempt=max(after) - 1 if after else None,
                        question=reader.cap(question, base + 'answers'), answer=reader.cap(answer, base + 'answers')))
    return out


def _steer_live(reader, prefix):
    """The attempt whose implementer takes messages live now (#252: steer.live names a live feeder), or None."""
    name = prefix + '/steer.live'
    obj = (reader.object(name) or {}) if reader.exists(name) else {}
    pid, attempt = obj.get('pid'), obj.get('attempt')
    if type(pid) is not int or type(attempt) is not int or not forge_proc.pid_alive(pid):
        return None
    return attempt


def _trail(reader, rows, execs, sources_name, escalations, queue_times, prefix=None):
    """One entry per attempts.tsv row: its review, why it ran, its execution ids, and the messages a person sent it
    (`steered`, a plan task's only)."""
    sources = _retry_sources(reader, sources_name)
    manual = _manual_indexes(rows, queue_times)
    result = []
    for index, row in enumerate(rows):
        review = _attempt_review(execs, row['attempt'])
        summary = None
        verdict = None
        if review is not None:
            verdict = review.get('verdict')
            found = review.get('findings')
            summary = dict(found) if found else None
        result.append(dict(
            attempt=row['attempt'], dwarf=row['dwarf'], verdict=verdict, findings=summary,
            worst=summary.get('worst') if summary else None, reason=_attempt_reason(
                index, row, rows, sources, escalations, manual),
            executions=[item['id'] for item in execs
                        if item.get('attempt') == row['attempt'] and not item.get('shadow')],
            steered=_steer_list(reader, f"{prefix}/steered.{row['attempt']}.jsonl")
            if prefix and isinstance(row['attempt'], int) else []))
    return result


# --- generated task summaries (#133 B): tasks/<id>/summary.json, its error, and the switches -----------------------

_SUMMARY_SOURCES = ('attempt', 'finding')
# The facts a summary is made from, as the reader shows them: one changed after generated_at makes it stale.
_SUMMARY_FACTS = ('attempts.tsv', 'status', 'merged', 'qa.last')


def _mode_or_none(value):
    return value if value in ('on', 'off') else None


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _summary_sources(reader, prefix, sources):
    """The well-formed `{kind, ref}` entries of a summary's sources; any other entry is dropped."""
    if not isinstance(sources, list):
        return []
    return [dict(kind=item['kind'], ref=reader.cap(item['ref'], prefix + '/summary.sources'))
            for item in sources
            if isinstance(item, dict) and item.get('kind') in _SUMMARY_SOURCES and isinstance(item.get('ref'), str)]


def _task_summary(reader, prefix):
    """The task's generated summary, or None when there is no summary.json (or it is not a summary: warned)."""
    body = reader.object(prefix + '/summary.json')
    error = reader.text(prefix + '/summary.error')
    if body is None:
        return None
    text, generated = body.get('text'), body.get('generated_at')
    if not isinstance(text, str) or not _is_number(generated):
        reader.warn(prefix + '/summary.json', 'not a summary (needs text and generated_at)')
        return None
    facts = [reader.stat(f'{prefix}/{name}') for name in _SUMMARY_FACTS]
    # generated_at is whole seconds: a fact written in the second the summary was made is not after it.
    stale = any(info is not None and int(info.st_mtime) > generated for info in facts)
    sentence, model = body.get('sentence'), body.get('model')
    return dict(text=reader.cap(text, prefix + '/summary.text'),
                sentence=reader.cap(sentence, prefix + '/summary.sentence') if isinstance(sentence, str) else None,
                model=model if isinstance(model, str) else None, generated_at=generated,
                sources=_summary_sources(reader, prefix, body.get('sources')), stale=stale,
                error=reader.cap(error, prefix + '/summary.error') if error and error.strip() else None)


def _run_summaries(reader):
    """The run's summary switch from its plan files. `mode` is on only when `summaries` says so (absent is off);
    `model` is the first line of `summaries_model`, or null."""
    return dict(mode='on' if reader.word('summaries') == 'on' else 'off', model=reader.line('summaries_model'))


# --- brief mode (#135): tasks/<id>/brief.json, parked questions, answers and late answers ---------
# Proposals and affected markers (#136) are read only while brief is on. Off leaves them unread, so a
# plan without brief keeps the run JSON it had.

_BRIEF_LEVELS = ('advisory', 'gated', 'strict')
# CLI proposal dirs are p1, p2, … with no leading zero (PID_RE). p0 and p0001 are not proposals.
_PID_DIR = re.compile(r'^p[1-9][0-9]{0,5}$')


def _brief_level(reader):
    """The plan's brief level, or None when brief is off (no `brief` file, `off`, or any other word)."""
    level = reader.word('brief')
    return level if level in _BRIEF_LEVELS else None


def _cap_str(reader, value, field):
    return reader.cap(value, field) if isinstance(value, str) else None


def _cap_options(reader, value, field):
    if not isinstance(value, list):
        return []
    return [reader.cap(item, field) for item in value if isinstance(item, str)]


def _answer_map(data):
    """`{qid: entry}` from an answers or late object. Anything else is no answers."""
    if not isinstance(data, dict):
        return {}
    return {key: value if isinstance(value, dict) else {}
            for key, value in data.items() if isinstance(key, str) and key}


def _entry_text(entry):
    text = entry.get('text') if isinstance(entry, dict) else None
    return text if isinstance(text, str) else None


def _brief_rows(reader, prefix, body, answers, late, parked):
    """Questions from a brief.json or brief.parked.json object, in file order.

    An entry that is not an object, or has no string id, is skipped, with one warning for the file.
    Answers apply to task questions only: `answered` beats `late`, and anything else is `open`.
    """
    if not isinstance(body, dict):
        return []
    label = f'{prefix}/brief.parked.json' if parked else f'{prefix}/brief.json'
    items = body.get('questions', [])
    if not isinstance(items, list):
        reader.warn(label, 'questions is not a list')
        return []
    file_stale = body.get('possibly_stale') is True
    rows, skipped = [], 0
    for question in items:
        if not isinstance(question, dict) or not isinstance(question.get('id'), str) or not question['id']:
            skipped += 1
            continue
        qid = question['id']
        stem = f'{prefix}/brief.parked/{qid}' if parked else f'{prefix}/brief/{qid}'
        if parked:
            state, entry = None, None
        elif qid in answers:
            state, entry = 'answered', answers[qid]
        elif qid in late:
            state, entry = 'late', late[qid]
        else:
            state, entry = 'open', None
        row = dict(id=qid, text=_cap_str(reader, question.get('text'), stem + '.text'),
                   why=_cap_str(reader, question.get('why'), stem + '.why'),
                   options=_cap_options(reader, question.get('options'), stem + '.options'),
                   default=_cap_str(reader, question.get('default'), stem + '.default'),
                   must_answer=question.get('must_answer') is True,
                   possibly_stale=file_stale or question.get('possibly_stale') is True)
        if parked:
            scope = question.get('scope')
            group = question.get('group')
            row['scope'] = scope if isinstance(scope, str) else None
            row['group'] = group if isinstance(group, str) and group else None
            # Parked answers live in brief.parked.answers.json, passed in as `answers`.
            row['answer'] = _cap_str(reader, _entry_text(answers.get(qid)), stem + '.answer')
        else:
            row['state'] = state
            row['answer'] = _cap_str(reader, _entry_text(entry), stem + '.answer')
        rows.append(row)
    if skipped:
        reader.warn(label, f'{skipped} question{"" if skipped == 1 else "s"} skipped')
    return rows


def _late_rows(reader, prefix, late):
    """brief.late.json in file order: `{id, text, actor, t}`. `t` is kept only when it is a finite number."""
    rows = []
    for qid, entry in late.items():
        actor = entry.get('actor') if isinstance(entry, dict) else None
        stamp = entry.get('t') if isinstance(entry, dict) else None
        rows.append(dict(id=qid, text=_cap_str(reader, _entry_text(entry), f'{prefix}/brief.late/{qid}.text'),
                         actor=actor if isinstance(actor, str) else None,
                         t=stamp if _is_number(stamp) else None))
    return rows


def _task_brief(reader, ident):
    """The task's questions, parked questions and late answers, or None when it has none of those files."""
    prefix = f'tasks/{ident}'
    paths = {'brief': f'{prefix}/brief.json', 'parked': f'{prefix}/brief.parked.json',
             'late': f'{prefix}/brief.late.json'}
    present = {name: reader.exists(path) for name, path in paths.items()}
    if not any(present.values()):
        return None
    brief = reader.object(paths['brief']) if present['brief'] else None
    parked = reader.object(paths['parked']) if present['parked'] else None
    late = _answer_map(reader.object(paths['late']) if present['late'] else None)
    answers = _answer_map(reader.object(f'{prefix}/brief.answers.json'))
    # Missing parked answers are no answers. The file is not read when this task has no parked questions,
    # and a missing file is not tracked, so `updated` does not move.
    parked_answers = _answer_map(reader.object(f'{prefix}/brief.parked.answers.json')) if present['parked'] else {}
    return dict(questions=_brief_rows(reader, prefix, brief, answers, late, False),
                parked=_brief_rows(reader, prefix, parked, parked_answers, {}, True),
                late=_late_rows(reader, prefix, late))


def _run_brief(level, tasks):
    """RunDetail.brief: the level, and how many task questions are still open (flagged: open and must_answer).

    Parked questions are not counted: they are wider than this task and do not hold it."""
    open_n = flagged = 0
    for task in tasks:
        brief = task.get('brief')
        if not brief:
            continue
        for question in brief['questions']:
            if question['state'] != 'open':
                continue
            open_n += 1
            flagged += question['must_answer']
    return dict(level=level, open=open_n, flagged=flagged)


def _affected(reader, ident):
    """`tasks/<id>/brief.affected` as `{pid, reason, flag_only}`, or None when the marker is absent or not one.

    `t` stays on disk. `flag_only` is true only when the file says exactly that: a task that had already
    started when the proposal was applied. A bad object is warned about here, or already by the JSON read.
    """
    label = f'tasks/{ident}/brief.affected'
    body = reader.object(label)
    if body is None:
        return None
    pid, reason = body.get('pid'), body.get('reason')
    if not isinstance(pid, str) or not pid or len(pid) > 32 or not isinstance(reason, str) or not reason:
        reader.warn(label, 'not an affected marker')
        return None
    return dict(pid=pid, reason=reader.cap(reason, label + '.reason', 500),
                flag_only=body.get('flag_only') is True)


def _as_str(value):
    return value if isinstance(value, str) else None


def _proposals(reader):
    """`<plan>/proposals/<pid>/` in numeric order: the public record, the hash, and the diff.

    The diff is capped like every other text. `truncated` is true when the shown diff is not the file.
    The hash is not capped: Approve sends the hash the page shows. `answer` and the edit lists stay in
    the file; the run JSON does not carry them. A directory that is not a proposal id is skipped.
    """
    names = []
    for path in reader.children('proposals'):
        if not _PID_DIR.fullmatch(path.name):
            continue
        try:
            if not path.is_dir():
                continue
        except (OSError, ValueError) as exc:
            reader.warn(f'proposals/{path.name}', f'cannot stat ({type(exc).__name__})')
            continue
        names.append(path.name)
    names.sort(key=lambda name: int(name[1:]))
    rows = []
    for pid in names:
        prefix = f'proposals/{pid}'
        body = reader.object(f'{prefix}/proposal.json')
        if body is None:
            continue
        if body.get('pid') != pid:
            reader.warn(f'{prefix}/proposal.json', 'pid does not match the directory')
        raw = reader.text(f'{prefix}/diff.patch')
        if raw is None:
            diff, cut = '', False
        else:
            diff = reader.cap(raw, f'{prefix}/diff')
            cut = diff != raw
        raw_hash = reader.text(f'{prefix}/hash')
        digest = raw_hash.strip() if isinstance(raw_hash, str) else ''
        rows.append(dict(pid=pid, scope=_as_str(body.get('scope')), group=_as_str(body.get('group')),
                         task=_as_str(body.get('task')), qid=_as_str(body.get('qid')),
                         summary=_cap_str(reader, body.get('summary'), f'{prefix}/summary'),
                         state=_as_str(body.get('state')),
                         reason=_cap_str(reader, body.get('reason'), f'{prefix}/reason'),
                         created=_as_str(body.get('created')), hash=digest or None, diff=diff, truncated=cut))
    return rows


def _attach_brief(reader, tasks):
    """Set each task's `brief` and return the run's `{level, open, flagged}`, or None when brief is off.

    Off means the questions are not shown either: a file left from an earlier level stays on disk.
    Affected markers are attached only while brief is on, and only when the file is a real marker.
    The key is omitted otherwise, including when brief is off, so that run JSON does not grow a null.
    """
    level = _brief_level(reader)
    if level is None:
        for task in tasks:
            task['brief'] = None
        return None
    for task in tasks:
        task['brief'] = _task_brief(reader, task['id'])
        affected = _affected(reader, task['id'])
        if affected is not None:
            task['affected'] = affected
    return _run_brief(level, tasks)


def _task_detail(reader, task, run_id, waves, branches, max_attempts, origin, request, queues):
    """Fill in a plan task; returns every execution it read (its own and its shadows')."""
    ident = task['id']
    prefix = f'tasks/{ident}'
    task.update(wave=waves.get(ident), branch=branches.get(ident))
    if task['dwarf'] == forge_external.KIND:
        task['branch'] = None   # done outside forge: results.tsv holds its evidence there, and it has no branch
    elif not task['branch'] and run_id:
        try:
            if (reader.path / prefix).is_dir():
                task['branch'] = f'forge/{run_id}/{ident}'
        except (OSError, ValueError):
            pass
    logged, task['attempt'] = _attempt_view(reader, prefix + '/attempts.tsv', prefix + '/attempt')
    task['attempts'] = [_public_attempt(row) for row in logged]
    task['attempts_total'] = _tries(task['attempts'])
    task['escalations'] = _history(reader, prefix + '/escalations.tsv', True)
    qa = reader.text(prefix + '/qa.last')
    task['verdict'] = _verdict(qa)
    task['qa_tail'] = reader.cap(qa, prefix + '/qa_tail', 4000, True)
    task['dwarf_tail'] = reader.cap(reader.text(prefix + '/dwarf.last'), prefix + '/dwarf_tail', 4000, True)
    task['accepted_by'] = reader.text(prefix + '/accepted.by')
    # Taken as done by a person: its last try had left no change (`accept`, scripts/forge-lib-plans.sh).
    if task['accepted'] and executions.parse_resolved(task['accepted_by'] or '').get('change') == 'none':
        task['unchanged'] = True
    task['accepted_attempt'], task['accepted_over'] = _accepted_fields(
        reader, prefix + '/accepted.by', task['accepted_by'])
    texts = {}
    for field, filename in [('prompt', 'prompt.md'), ('approach', 'approach.md'), ('retry_findings', 'retry_findings.md')]:
        texts[field] = reader.text(prefix + '/' + filename)
        task[field] = reader.cap(texts[field], prefix + '/' + field)
    # the implementer's question for the user, when the task stopped NEEDS_INPUT
    task['needs_input'] = reader.cap(reader.text(prefix + '/needs_input.md'), prefix + '/needs_input')
    # a step done outside forge (#227): its owner, what counts as done, and once done its evidence. Absent on
    # every other task.
    if task['dwarf'] == forge_external.KIND:
        task['external'] = _external(reader, prefix, texts['prompt'])
    # the stop records: why an INFRA dispatch stopped, the lateral moves, the review ledger, and a NEEDS_DECISION's question
    task['infra'] = _infra(reader, prefix, task['status'], task['id'])
    stopped = _stopped(reader, prefix, task['status'])
    if stopped is not None:
        task['stopped'] = stopped
    task['lateral'] = _lateral(reader, prefix + '/lateral.tsv')
    task['ledger'] = _ledger(reader, prefix + '/ledger.tsv')
    task['decision'] = _decision(reader, prefix, task['status'])
    task['decisions'] = _decisions(reader, prefix + '/decisions.tsv')
    task['attempt_cap'] = _attempt_cap(max_attempts, task['decisions'])
    task['route'] = []
    for n, line in enumerate((reader.text(prefix + '/route.jsonl') or '').splitlines(), 1):
        if line.strip():
            obj = reader.object(f'{prefix}/route.jsonl line {n}', line)
            if obj is not None:
                task['route'].append(obj)
    task['explored'] = reader.exists(prefix + '/route.explored') or any(
        item.get('explored') is True for item in task['route'])
    execs = _task_execs(reader, task)
    task['executions'] = execs + _merge_execs(reader, task)
    task['header'] = _header(reader, task['title'], texts['prompt'], texts['approach'], request, prefix, origin)
    task['trail'] = _trail(reader, logged, execs, prefix + '/retry_sources.tsv', task['escalations'], queues, prefix)
    task['steer_waiting'] = _steer_list(reader, prefix + '/steer.jsonl', with_text=True)
    task['steer_live'] = _steer_live(reader, prefix)
    task['steer_sending'] = _steer_list(reader, prefix + '/steer.inbox.jsonl', with_text=True)
    task['now'] = _now(reader, prefix, task['executions']) if task['status'] == 'RUNNING' else None
    merged = reader.stat(prefix + '/merged') if task['status'] == 'MERGED' else None
    task['merged_at'] = float(merged.st_mtime) if merged is not None else None
    task['findings'] = executions.summary_of(qa)
    task['gate'] = _gate(reader, prefix + '/qa.gate')
    task['known_issues'] = _nonempty(reader, prefix + '/known_issues.md')
    task['fail_first'] = _fail_first(reader, prefix + '/failfirst.json')
    task['pre_review'] = _pre_review(reader, prefix + '/prereview.json')
    task['sweep'] = _sweep_task(reader, prefix, task['status'])
    task['swept'] = []
    shadows = _shadows(reader, ident, execs)
    task['shadow'] = [entry for entry, _, _ in shadows]
    task['summary'] = _task_summary(reader, prefix)
    task['summaries_override'] = _mode_or_none(reader.word(prefix + '/summaries'))
    # What `forge control show` reads of the task. A change there (a write, or a delete: the dir's mtime) moves `updated`,
    # so the page redraws and the Controls panel asks again.
    reader.stat(prefix)
    for name in _TASK_CONTROLS:
        reader.stat(f'{prefix}/{name}')
    screens = _screens(reader, [f'{prefix}/{name}' for name in ('screenshots', 'qa-screens', 'capture-request')],
                       task['status'] == 'RUNNING')
    if screens is not None:
        task['screens'] = screens
    return task['executions'] + [item for _, items, _ in shadows for item in items]


# --- the pictures of the pages that a change shows on (#267, #272) ----------------------------------------------

# Forge writes a capture's index as it begins and again as it ends. The one after the merge goes on beside the run, so
# one that ended with the computer says for ever that it runs: none takes longer than this.
_CAPTURE_S = 900


def _capture_told(text):
    """What a capture's index.json says in short, or None: how many `images`, whether it is `running`, when it `began` and
    `ended`, what stood out in the pictures (`notes`), what stood out `before` the change, and `unseen`, why nobody could
    look."""
    try:
        obj = json.loads(text)
    except ValueError:
        return None     # the task's own page says so
    if not isinstance(obj, dict):
        return None

    def pictures(found):
        items = found.get('images') if isinstance(found, dict) else None
        return [item for item in (items if isinstance(items, list) else [])[:_MAX_SCREENSHOTS]
                if isinstance(item, dict) and isinstance(item.get('file'), str) and SCREENSHOT_NAME.fullmatch(item['file'])]

    def notes(images):
        return list(dict.fromkeys(note for item in images for note in _notes(item)))
    # A review's index has two sets: what it was about, and its base.
    about = pictures(obj['after'] if isinstance(obj.get('after'), dict) else obj)
    unseen = dict(reason=_text_or_none(obj.get('reason')), offer=_text_or_none(obj.get('offer')))
    return dict(images=len(about), running=obj.get('status') == 'running', began=_json_number(obj.get('started')),
                ended=_json_number(obj.get('ended')), notes=notes(about), before=notes(pictures(obj.get('before'))),
                unseen=unseen if obj.get('status') == 'unseen' else None)


def _screens(reader, folders, at_work):
    """`screens` of a task, of a group with one review, and of a final review: {images, taking, at, notes, unseen}, or None
    when forge never looked at a page of it. `folders` are those of its captures, the one that shows it as it is now first.

    `images` is how many there are of how it looks now, and `notes` what stands out in those and did not before. `taking` is
    since when forge takes more, else null, and `at` when the last were there. `unseen` is why there are none, when nobody
    could look: {reason, offer}. The pictures themselves are in its detail."""
    found = [(folder, told) for folder in folders
             if (told := executions._cached(reader, folder + '/index.json', 'capture', _capture_told)) is not None]
    if not found:
        return None
    shown = next((told for _, told in found if told['images']), None)
    before = {note for _, told in found for note in told['before']}
    # The capture after a merge goes on beside the run; the others are a part of its work.
    running = [told['began'] for folder, told in found if told['running'] and told['began'] is not None
               and (time.time() - told['began'] < _CAPTURE_S if folder.endswith('/screenshots') else at_work)]
    return dict(images=shown['images'] if shown else 0, taking=max(running, default=None),
                at=max((told['ended'] for _, told in found if told['ended'] is not None), default=None),
                notes=[note for note in shown['notes'] if note not in before][:_MAX_NOTES] if shown else [],
                unseen=None if shown else next((told['unseen'] for _, told in found if told['unseen']), None))


def _screens_of_all(reader, folder, at_work):
    """_screens of a final review. Of a run in several repositories it has pictures of each, in a folder of its own: here they are
    together, and what stands out says in which one."""
    if not reader.places:
        return _screens(reader, [folder + '/screens'], at_work)
    found = [(place.name, told) for place in reader.places
             if (told := _screens(reader, [f'{folder}/{place.results}screens'], at_work)) is not None]
    if not found:
        return None
    images = sum(told['images'] for _name, told in found)
    return dict(images=images, taking=max((told['taking'] for _name, told in found if told['taking'] is not None), default=None),
                at=max((told['at'] for _name, told in found if told['at'] is not None), default=None),
                notes=[f'{name}: {note}' for name, told in found for note in told['notes']][:_MAX_NOTES],
                unseen=None if images else next((dict(told['unseen'], repo=name) for name, told in found if told['unseen']), None))


# --- the finding sweep (run --sweep): its plan, each fix task's findings and what became of them ------------------

_MAX_SWEEP = 200
_SWEEP_STATES = ('fixed', 'not-fixed', 'unreported')


def _text_or_none(value, size=400):
    return value[:size] if isinstance(value, str) and value else None


def _sweep_task(reader, prefix, status):
    """A fix task's file and findings: each with what its review said (fixed, not-fixed, or unreported when the
    task merged without a line for it), or None while the task has not merged; None for any other task."""
    obj = reader.object(prefix + '/sweep.json')
    if obj is None or not isinstance(obj.get('findings'), list):
        return None
    said = {}
    if status == 'MERGED':
        for item in list((reader.object(prefix + '/sweep.outcome.json') or {}).get('findings') or []):
            if isinstance(item, dict) and item.get('status') in _SWEEP_STATES and isinstance(item.get('id'), str):
                said[item['id']] = (item['status'], _text_or_none(item.get('note')))
    found = []
    for item in obj['findings'][:_MAX_SWEEP]:
        if not isinstance(item, dict) or not isinstance(item.get('id'), str):
            continue
        state, note = said.get(item['id'], ('unreported' if status == 'MERGED' else None, None))
        found.append(dict(id=item['id'], severity=_text_or_none(item.get('severity'), 8),
                          confidence=_text_or_none(item.get('confidence'), 16), task=_text_or_none(item.get('task'), 200),
                          location=_text_or_none(item.get('location')),
                          summary=_text_or_none((item.get('text') or '').split('\n')[0] if isinstance(item.get('text'), str) else None),
                          status=state, note=note))
    return dict(file=_text_or_none(obj.get('file')), findings=found)


def _sweep(reader, tasks):
    """RunDetail.sweep: the run's finding sweep, from sweep/plan.json and its fix tasks; None when it was never
    swept. Also fills each source task's `swept`: its findings a fix task took, and what became of them."""
    by_id = {task['id']: task for task in tasks}
    fix = [task for task in tasks if task.get('sweep')]
    for task in fix:
        for item in task['sweep']['findings']:
            source = by_id.get(item['task'])
            if source is not None and len(source['swept']) < _MAX_SWEEP:
                source['swept'].append(dict(item, by=task['id']))
    obj = reader.object('sweep/plan.json')
    if obj is None:
        return None
    found = [item for task in fix for item in task['sweep']['findings']]
    dropped = []
    for item in list(obj.get('dropped') or [])[:_MAX_SWEEP]:
        if not isinstance(item, dict):
            continue
        line = item.get('line') if isinstance(item.get('line'), int) and not isinstance(item.get('line'), bool) else None
        where = _text_or_none(item.get('file'))
        detail = item.get('detail') if isinstance(item.get('detail'), dict) else {}
        dropped.append(dict(task=_text_or_none(item.get('task'), 200), severity=_text_or_none(item.get('severity'), 8),
                            location=f'{where}:{line}' if where and line else where,
                            summary=_text_or_none((item.get('text') or '').split('\n')[0] if isinstance(item.get('text'), str) else None),
                            reason=_text_or_none(item.get('reason'), 40), **({'repo': item['repo']} if _str(item.get('repo')) else {}),
                            merged_since=[x for x in list(detail.get('merged_since') or []) if isinstance(x, str)][:20]))
    at = obj.get('at')
    return dict(at=float(at) if isinstance(at, (int, float)) and not isinstance(at, bool) else None,
                severity=_text_or_none(obj.get('severity'), 8), plausible=obj.get('plausible') is True,
                tasks=[task['id'] for task in fix], findings=len(found),
                fixed=sum(1 for item in found if item['status'] == 'fixed'), dropped=dropped)


# The control files (CONTRACT.md) nothing else here reads. `forge control` appends control.log and writes the task's
# files without touching the run dir, so they are stat'd for `updated` only.
# Read only for their mtimes, so the run's `updated` stamp moves when a control changes.
# control.requests is a directory: its mtime moves when a request is queued or settled.
_RUN_CONTROLS = ('control.log', 'retry_budget', 'infra_budget', 'drain', 'stop', 'max_parallel', 'infra.paused', 'infra.last',
                 'infra_backoff', 'escalate_effort', 'control.requests', 'summaries', 'summaries_model')
_TASK_CONTROLS = ('qa_threshold', 'retry_budget', 'retries.used', 'escalation.pin', 'escalation.stop', 'escalation.next',
                  'summaries', 'steer.jsonl', 'steer.live', 'steer.inbox.jsonl')


_FAIL_FIRST_RESULTS = ('proven', 'passes_without_change', 'inconclusive', 'error')


_PRE_REVIEW_STATUSES = ('passed', 'flaky', 'pre-existing', 'failed', 'skipped', 'error')


def _pre_review(reader, name):
    """prereview.json (forge-pre-review.py, opt-in #85): the tests the attempt affects, run before its review."""
    obj = reader.object(name)
    if obj is None:
        return None
    if obj.get('status') not in _PRE_REVIEW_STATUSES:
        reader.warn(name, 'unknown pre-review status')
        return None

    def paths(key):
        value = obj.get(key)
        return [p for p in value if isinstance(p, str)] if isinstance(value, list) else []

    tail = None
    for run in reversed(obj.get('runs') if isinstance(obj.get('runs'), list) else []):
        if isinstance(run, dict) and type(run.get('rc')) is int and run['rc'] != 0 and isinstance(run.get('tail'), str):
            tail = run['tail'][-2000:]
            break
    seconds = obj.get('seconds')
    return dict(status=obj['status'], reason=obj.get('reason') if isinstance(obj.get('reason'), str) else None,
                command=obj.get('command') if isinstance(obj.get('command'), str) else None,
                selected=paths('selected'), failing=paths('failing'), preexisting=paths('preexisting'),
                flaky=paths('flaky'), seconds=seconds if isinstance(seconds, (int, float)) and not isinstance(seconds, bool) else None,
                tail=tail)


def _fail_first(reader, name):
    """failfirst.json (forge-fail-first.py, opt-in): did each new test fail without the change?"""
    obj = reader.object(name)
    if obj is None:
        return None
    status = obj.get('status')
    if status not in ('ran', 'skipped', 'error'):
        reader.warn(name, 'unknown fail-first status')
        return None
    tests = []
    for item in obj.get('tests') if isinstance(obj.get('tests'), list) else []:
        if isinstance(item, dict) and isinstance(item.get('path'), str) and item.get('result') in _FAIL_FIRST_RESULTS:
            runs = {}
            for side in ('with_change', 'without_change'):
                run = item.get(side) if isinstance(item.get(side), dict) else {}
                rc = run.get('rc')
                runs[side] = dict(rc=rc if type(rc) is int else None,
                                  tail=run['tail'][-2000:] if isinstance(run.get('tail'), str) else None)
            tests.append(dict(path=item['path'], result=item['result'], **runs))
    counts = dict.fromkeys(_FAIL_FIRST_RESULTS, 0)
    for item in tests:
        counts[item['result']] += 1
    return dict(status=status, reason=obj.get('reason') if isinstance(obj.get('reason'), str) else None,
                command=obj.get('command') if isinstance(obj.get('command'), str) else None,
                tests=tests, counts=counts)


def _published(reader):
    """realpath of the review the plan's `final-review` link names, if it stays inside the plan."""
    link = os.path.join(reader.dir, 'final-review')
    try:
        real = os.path.realpath(link)
    except (OSError, ValueError):
        return None
    # A junction, which it is on Windows, is no link to os.path.islink: it leads elsewhere, that is all.
    return real if real != link and executions.inside(reader.path, real) else None


def _review_clock(reader, name):
    """(source, at) of a `final-review-<e>-<p>` or `integrate-<e>-<p>` dir name, else None.

    `at` is the whole-second epoch in the name. The same clock `executions.review_dirs` uses,
    so a summary does not have to scan the plan to know when the published review started.
    """
    match = executions._KIND.fullmatch(name)
    if not match:
        return None
    kind, epoch, _pid = match.groups()
    if len(epoch) > 15:
        reader.warn(name, 'invalid epoch')
        return None
    try:
        at = float(epoch)
        if not math.isfinite(at):
            raise ValueError()
    except (ValueError, OverflowError):
        reader.warn(name, 'invalid epoch')
        return None
    return ('review' if kind == 'final-review' else 'integrate'), at


def _published_identity(reader):
    """(source, at) of the dir `final-review` links to, when the link stays inside the plan."""
    real = _published(reader)
    if real is None:
        return None
    path = Path(real)
    # An integrate review is `<integrate-dir>/final-review`; a final-review dir is named itself.
    if path.name == 'final-review':
        found = _review_clock(reader, path.parent.name)
        return found if found is not None and found[0] == 'integrate' else None
    found = _review_clock(reader, path.name)
    return found if found is not None and found[0] == 'review' else None


def _merge_pairs(tasks):
    """(id, merged_at) of every merged task, oldest merge first, then id."""
    pairs = [(task['id'], task['merged_at']) for task in tasks if task.get('merged_at') is not None]
    pairs.sort(key=lambda item: (item[1], item[0]))
    return pairs


# What `git rev-parse` writes for a commit: sha1 (40) or sha256 (64), lowercase hex.
_COMMIT = re.compile(r'(?:[0-9a-f]{40}|[0-9a-f]{64})')


def _meta_integration(reader, name, meta, key='integration'):
    """The `integration=` commit of a review.meta, or None.

    Missing or empty is absent (older runs record no integration commit). Any other value
    that is not a commit object name is malformed: null, and a warning, so freshness uses
    the next rule instead of treating the text as the commit the review judged.
    """
    value = meta.get(key) or None
    if not value:
        return None
    if _COMMIT.fullmatch(value):
        return value
    reader.warn(name, key + ' is not a commit')
    return None


def _parts_read(reader, name, meta):
    """FinalReviewSummary `repos`, of a run in several repositories: {name, base, tip, integration} of each as the review read it.
    `base` and `tip` are null where there was nothing of the run to read."""
    parts = []
    for place in reader.places:
        base, _, tip = meta.get('repo.' + place.name, '').partition(' ')
        parts.append(dict(name=place.name, base=base or None, tip=tip or None,
                          integration=_meta_integration(reader, name, meta, 'integration.' + place.name)))
    return parts


def _as_one(commits):
    """Several repositories' commits, (name, commit) each, in one text to hold against another; None without any."""
    return ' '.join(f'{name}={commit}' for name, commit in commits if commit) or None


def _accepted_now(reader):
    """The commit that the run accepted, to hold against the one that a final review read (_judged)."""
    if not reader.places:
        return reader.line('accepted.integration')
    return _as_one((place.name, reader.line(place.home + 'accepted.integration')) for place in reader.places)


def _judged(summary):
    """The commit of the run that a final review read, of a run in several repositories that of each: as _accepted_now has it."""
    if 'repos' not in summary:
        return summary['integration']
    return _as_one((part['name'], part['integration']) for part in summary['repos'])


def _review_freshness(accepted, integration, tip, source, at, merges, verdict):
    """(outdated, merged_since) for one final review.

    Null when the review has no verdict or there is no `accepted.integration` to compare with.
    Otherwise the first rule that applies: a known `integration` commit, else `tip` when
    `source` is `review`, else (an older integrate review) any task merged after `at`.
    `integration` is a commit object name or None (a malformed value is None). A merge counts
    when its marker mtime is `>= at + 1`. `merged_since` is those ids, oldest first, and is
    empty unless the review is outdated.
    """
    later = []
    if at is not None:
        later = [item for item in merges if item[1] is not None and item[1] >= at + 1]
        later.sort(key=lambda item: (item[1], item[0]))
    ids = [task_id for task_id, _merged_at in later]
    if not verdict or not accepted:
        return None, []
    if integration:
        moved = integration != accepted
    elif source == 'review':
        moved = tip != accepted
    else:
        moved = bool(ids)
    return (True, ids) if moved else (False, [])


def _stamp_review(summary, accepted, merges):
    summary['outdated'], summary['merged_since'] = _review_freshness(
        accepted, _judged(summary), summary['tip'], summary['source'], summary['at'], merges,
        summary['verdict'])
    return summary


def _published_outdated(reader, tasks):
    """final_review_outdated for the published review only.

    Reads `accepted.integration` and, through the `final-review` link, that dir's `verdict`
    and `review.meta`. Does not scan other review dirs or open a review's attempts.
    """
    found = _published_identity(reader)
    if found is None:
        return None
    source, at = found
    name = 'final-review/review.meta'
    verdict = reader.word('final-review/verdict')
    meta = executions.parse_resolved(reader.text(name))
    judged = dict(repos=_parts_read(reader, name, meta)) if reader.places else dict(integration=_meta_integration(reader, name, meta))
    return _review_freshness(_accepted_now(reader), _judged(judged), meta.get('tip') or None, source, at, _merge_pairs(tasks), verdict)[0]


def _final_review(reader, item, newest, published):
    """(FinalReviewSummary, its executions, review.meta) of one review dir."""
    name, source, at, rel = item
    verdict = reader.word(rel + '/verdict')
    if verdict:
        state = 'done'
    elif reader.exists(rel + '/qa.infra'):
        state = 'infra'
    elif newest and reader.exists(rel + '/qa.input') and _in_hand(reader, at):
        state = 'running'
    else:
        state = 'orphaned'
    meta = executions.parse_resolved(reader.text(rel + '/review.meta'))
    execs = executions.scan(reader, rel + '/attempts', state == 'running', ('qa',))
    run = execs[-1] if execs else None
    threshold = meta.get('threshold') or None
    try:
        real = os.path.realpath(reader.path / rel)
    except (OSError, ValueError):
        real = None
    summary = dict(name=name, source=source, at=at, published=published is not None and published == real,
                   verdict=verdict, state=state, spec=meta.get('spec') or None,
                   threshold=None if threshold == 'none' else threshold,
                   base=meta.get('base') or None, tip=meta.get('tip') or None,
                   integration=_meta_integration(reader, rel + '/review.meta', meta),
                   outdated=None, merged_since=[],
                   gate=_gate(reader, rel + '/qa.gate'), findings=executions.qa_result(reader, rel + '/qa.last')[1],
                   execution=run['id'] if run else None, started=run['started'] if run else None,
                   ended=run['ended'] if run else None, duration_s=run['duration_s'] if run else None)
    if state == 'infra':
        fields = executions.parse_resolved(reader.text(rel + '/qa.infra'))
        summary['infra'] = _infra_told(reader, rel, dict(fields, stage=fields.get('role')), name)
    if reader.places:
        summary['repos'] = _parts_read(reader, rel + '/review.meta', meta)
    screens = _screens_of_all(reader, rel, state == 'running')
    if screens is not None:
        summary['screens'] = screens
    return summary, execs, meta


def _verification_runs(reader):
    """6 columns from a single command, 8 (adding lane and started) from lanes."""
    runs = []
    for label, row in reader.rows('verification.runs.tsv', 6):
        try:
            if len(row) not in (6, 8):
                raise ValueError()
            n, duration = int(row[0]), float(row[4])
            code = int(row[2]) if row[2].strip() else None
            started = float(row[7]) if len(row) == 8 else None
            if row[3].strip() not in ('0', '1') or not math.isfinite(duration) \
                    or (started is not None and not math.isfinite(started)):
                raise ValueError()
        except (ValueError, OverflowError):
            reader.warn(label, 'invalid verification run')
            continue
        runs.append(dict(n=n, kind=row[1], exit=code, tree_changed=row[3].strip() == '1',
                         duration_s=duration, log=row[5].strip() or None,
                         lane=(row[6].strip() or None) if len(row) == 8 else None, started=started))
    return runs


# --- live verification and lanes -----------------------------------------------------------

_LANES_MAX = 4 << 20           # verification.lanes.json beyond this is not read
_LIVE_TAIL = 65536             # what is read of a single-command log for its step and last line
_FAILING_MAX = 200
_LAST_LINE_MAX = 300
_STEP = re.compile(r'::forge step name=(\S+) state=(start|end)(?: exit=(-?\d+))?')
_ANSI = re.compile(r'\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]')
_LANE_STATES = ('waiting', 'running', 'pass', 'fail', 'flaky', 'known', 'skipped', 'interrupted')


def _finite(value):
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) \
        and math.isfinite(value) else None


def _str(value):
    return value if isinstance(value, str) else None


def _last_line(text):
    for line in reversed((text or '').splitlines()):
        line = _ANSI.sub('', line).strip()
        if line:
            return line[:_LAST_LINE_MAX]
    return None


def _open_step(text):
    """The last step marker started and not yet ended in the text, or None."""
    open_steps = []
    for line in (text or '').splitlines():
        match = _STEP.fullmatch(_ANSI.sub('', line).strip())
        if not match:
            continue
        if match.group(2) == 'start':
            open_steps.append(match.group(1))
        elif match.group(1) in open_steps:
            del open_steps[len(open_steps) - 1 - open_steps[::-1].index(match.group(1))]
    return open_steps[-1] if open_steps else None


def _lanes_doc(reader):
    """(the lanes document, its stat) or (None, stat): a missing, oversized or invalid file
    is warned about and never fails the request."""
    name = 'verification.lanes.json'
    info = reader.stat(name)
    if info is None:
        return None, None
    if info.st_size > _LANES_MAX:
        reader.warn(name, 'larger than 4 MB, not read')
        return None, info
    doc = reader.object(name)
    if doc is not None and not isinstance(doc.get('lanes'), list):
        reader.warn(name, 'no lanes list')
        doc = None
    return doc, info


def _items(value):
    """A JSON list, or nothing in place of anything else."""
    return value if isinstance(value, list) else []


def _tests(reader, value, field):
    if not isinstance(value, dict):
        return None
    counts = {key: int(value[key]) if isinstance(value.get(key), int) and not isinstance(value.get(key), bool)
              else 0 for key in ('pass', 'fail', 'skip', 'error')}
    failing = []
    for entry in value.get('failing') if isinstance(value.get('failing'), list) else []:
        if not isinstance(entry, dict) or len(failing) >= _FAILING_MAX:
            continue
        line = entry.get('log_line')
        failing.append(dict(name=reader.cap(_str(entry.get('name')), field + '.name', 500),
                            suite=_str(entry.get('suite')), file=_str(entry.get('file')),
                            message=reader.cap(_str(entry.get('message')), field + '.message', 500),
                            excerpt=reader.cap(_str(entry.get('excerpt')), field + '.excerpt', 2000),
                            known=entry.get('known') is True,
                            log_line=line if isinstance(line, int) and not isinstance(line, bool) and line > 0 else None))
    return dict(counts, failing=failing,
                reports=[r for r in _items(value.get('reports')) if isinstance(r, str)][:200],
                notes=[reader.cap(n, field + '.notes', 500) for n in _items(value.get('notes')) if isinstance(n, str)][:50],
                truncated=value.get('truncated') is True)


def _lanes(reader, doc, now):
    lanes = []
    for index, lane in enumerate(doc['lanes']):
        if not isinstance(lane, dict) or not _str(lane.get('name')):
            reader.warn('verification.lanes.json', f'lane {index + 1} is not a lane')
            continue
        name = lane['name']
        started, ended = _finite(lane.get('started')), _finite(lane.get('ended'))
        state = lane.get('state') if lane.get('state') in _LANE_STATES else _str(lane.get('state'))
        last_output = _finite(lane.get('last_output_at'))
        step = lane.get('step') if isinstance(lane.get('step'), dict) else None
        runs = []
        for run in lane.get('runs') if isinstance(lane.get('runs'), list) else []:
            if isinstance(run, dict):
                runs.append(dict(k=run.get('k') if isinstance(run.get('k'), int) else None, kind=_str(run.get('kind')),
                                 started=_finite(run.get('started')), ended=_finite(run.get('ended')),
                                 exit=run.get('exit') if isinstance(run.get('exit'), int) else None,
                                 log=_str(run.get('log'))))
        options = lane.get('options') if isinstance(lane.get('options'), dict) else {}
        lanes.append(dict(
            name=name, command=reader.cap(_str(lane.get('command')), f'verification.lanes.{name}.command'),
            group=_str(lane.get('group')), first=lane.get('first') is True,
            retries=options.get('retries') if isinstance(options.get('retries'), int) else None,
            options={k: v for k, v in options.items() if isinstance(v, (str, int)) and not isinstance(v, bool)},
            state=state, exit=lane.get('exit') if isinstance(lane.get('exit'), int) else None,
            started=started, ended=ended,
            duration_s=((ended if ended is not None else now) - started) if started is not None else None,
            runs=runs,
            step=dict(name=_str(step.get('name')), started=_finite(step.get('started'))) if step else None,
            last_line=reader.cap(_str(lane.get('last_line')), f'verification.lanes.{name}.last_line', _LAST_LINE_MAX),
            last_output_at=last_output,
            idle_s=(now - last_output) if state == 'running' and last_output is not None else None,
            log=_str(lane.get('log')),
            tests=_tests(reader, lane.get('tests'), f'verification.lanes.{name}.tests')))
    return lanes


def _live_single(reader, started, now):
    """The running command's live state from whichever of its two logs moved last: a rerun
    writes verification.retry.log."""
    logs = [(info.st_mtime, name) for name in ('verification.log', 'verification.retry.log')
            for info in [reader.stat(name)] if info is not None]
    if not logs:
        return dict(started=started, step=None, last_line=None, last_output_at=None,
                    idle_s=(now - started) if started is not None else None, log=None)
    mtime, name = max(logs)
    text = reader.text(name, _LIVE_TAIL)
    step = _open_step(text)
    return dict(started=started, step=dict(name=step, started=None) if step else None,
                last_line=_last_line(text), last_output_at=float(mtime), idle_s=max(0.0, now - mtime), log=name)


def _live_lanes(lanes, started, now):
    """The running lane that printed most recently speaks for the verification."""
    running = [lane for lane in lanes if lane['state'] == 'running']
    printed = [lane for lane in running if lane['last_output_at'] is not None]
    lane = max(printed, key=lambda item: item['last_output_at']) if printed else (running[0] if running else None)
    last = lane['last_output_at'] if lane else None
    return dict(started=started, step=lane['step'] if lane else None, last_line=lane['last_line'] if lane else None,
                last_output_at=last, idle_s=max(0.0, now - (last if last is not None else started))
                if (last is not None or started is not None) else None, log=None)


def _verification(reader, status, verifications):
    """RunDetail.verification: the result files, plus whether it is running now, in which
    mode, its live state, its lanes and every failing test."""
    now = time.time()
    newest = max(verifications, key=lambda item: (item['started'] is not None, item['started'] or 0.0), default=None)
    state = None if newest is None else 'running' if newest['state'] == 'running' else 'done'
    if status is None and state == 'done':
        # It writes its word before it ends, so it has one by now, or was stopped or killed: checks that never ran are
        # another thing.
        status = reader.word('verification.status') or 'INTERRUPTED'
    started = newest['started'] if newest is not None else None
    doc, info = _lanes_doc(reader)
    lanes_file = info is not None
    mode = 'lanes' if lanes_file and (started is None or info.st_mtime >= started) else 'single'
    command = reader.text('verification.command')
    log_tail = reader.cap(reader.text('verification.log', 65536), 'verification.log_tail', 4000, True)
    present = any('verification.' + suffix in reader.present_files for suffix in ('status', 'command', 'log'))
    if not (present or state or lanes_file):
        return None
    lanes = _lanes(reader, doc, now) if mode == 'lanes' and doc is not None else None
    if state == 'running':
        live = _live_lanes(lanes or [], started, now) if mode == 'lanes' else _live_single(reader, started, now)
    else:
        live = None
    failing = []
    for lane in lanes or []:
        for entry in (lane['tests'] or {}).get('failing', []):
            if len(failing) < _FAILING_MAX:
                failing.append(dict(entry, lane=lane['name']))
    runs = _verification_runs(reader)
    # A lane or a run of the command changed the checkout: later reruns were skipped.
    mutated = doc.get('mutated') is True if lanes is not None else any(run['tree_changed'] for run in runs)
    return dict(status='RUNNING' if state == 'running' else status,
                command=command.strip() if command is not None else None,
                log_tail=log_tail, runs=runs, commit=reader.line('verification.commit'),
                state=state, mode=mode, live=live, lanes=lanes, failing=failing, mutated=mutated)


class _Within:
    """One folder of a run, read as the run itself is: a try to take the run in keeps the files of its checks there,
    under the names that the run's own have."""

    def __init__(self, reader, folder):
        self._reader, self._folder = reader, folder + '/'

    @property
    def present_files(self):
        return {name[len(self._folder):] for name in self._reader.present_files if name.startswith(self._folder)}

    def cap(self, value, field, *rest):
        return self._reader.cap(value, self._folder + field, *rest)

    def __getattr__(self, name):
        method = getattr(self._reader, name)
        return lambda path, *rest: method(self._folder + path, *rest)


def _checked(reader, folder, status, execs):
    """(RunDetail.verification of a run in several repositories, or of a try to take it in, which is `folder`; {name: that of each
    repository that was checked}). The whole has what forge joined of them (scripts/forge_repos.py join), what runs now, and each
    run of a command and each failing test with the repository (`repo`) that it is of."""
    each = {}
    for place in reader.places:
        within = _Within(reader, posixpath.join(folder, place.results[:-1]))
        told = _verification(within, within.word('verification.status'), [item for item in execs if item['repo'] == place.name])
        if told is not None:
            each[place.name] = told
    whole = _verification(_Within(reader, folder) if folder else reader, status, execs)
    if whole is None:
        return None, each
    if whole['status'] == 'INTERRUPTED' and status is None and 'INTERRUPTED' not in [one['status'] for one in each.values()] \
            and _in_hand(reader, max((item['started'] for item in execs if item['started'] is not None), default=None)):
        whole.update(status='RUNNING', state='running')     # between the checks of one and those of the next
    whole.update(mode='single', lanes=None, live=next((dict(one['live'], repo=name) for name, one in each.items() if one['live']), None),
                 runs=[dict(run, repo=name) for name, one in each.items() for run in one['runs']],
                 failing=[dict(test, repo=name) for name, one in each.items() for test in one['failing']][:_FAILING_MAX],
                 mutated=any(one['mutated'] for one in each.values()))
    return whole, each


def _try_in(reader, name, place, checks):
    """What a try to take a run of several repositories in came to in one of them; `checks` are those of the newest."""
    folder = f'{name}/{place.results}'
    result = executions.parse_resolved(reader.text(folder + 'integrate.result'))
    state = result.get('state') or None
    told = dict(name=place.name, state=state, branch=result.get('branch') or None, commit=result.get('commit') or None,
                conflicts=_conflicts(reader, folder), verification_status=reader.word(folder + 'verification.status'), checks=checks)
    if state == 'refused':
        told['said'] = _git_said(reader, folder + 'merge.log')
    return told


def _conflicts(reader, folder):
    return [line.strip() for line in (reader.text(folder + 'conflict.files') or '').splitlines() if line.strip()][:50]


def _integration(reader, tasks, integrations, reviews, published):
    """RunDetail.integration: where the work started, the commit the run accepted, what merged, and each `integrate`
    (`integrate.result` says how it went; one made by an older forge, or that never got to try, has state null). The
    newest has its checks too, those of the branch and the run together, as RunDetail.verification has the run's own.
    Of a run in several repositories `base` and `accepted` are the first one's (each of RunDetail `repos` has its own), and a
    try has `repos`, what it came to in each that it was to take in, and `repo`, the one that stood in its way."""
    base, accepted = reader.line('integration.base'), reader.line('accepted.integration')
    merged = sorted((dict(id=task['id'], at=task['merged_at']) for task in tasks if task['merged_at'] is not None),
                    key=lambda item: (item['at'], item['id']))
    recorded = {'integration.base', 'accepted.integration'} & reader.present_files
    if not (recorded or merged or integrations):
        return None
    by_name = {summary['name']: summary for summary in reviews if summary['source'] == 'integrate'}
    entries = []
    for index, (name, at, item) in enumerate(integrations):
        review = by_name.get(name)
        if review is None and item is not None:  # older than the reviews RunDetail lists
            review = _final_review(reader, item, False, published)[0]
        # Nothing records when an integration ended: its verification and its review did.
        ran = _checks_in(reader, name, index == 0) if reader.places else executions.scan(reader, name + '/attempts', index == 0, ('verification',))
        ends = [item['ended'] for item in ran]
        if review is not None:
            ends.append(review['ended'])
        result = executions.parse_resolved(reader.text(name + '/integrate.result'))
        state = result.get('state') or None
        status = reader.word(name + '/verification.status')
        told = dict(name=name, at=at, verification_status=status, checks=None,
                    final_review=name + '/final-review' if review is not None else None,
                    ended=max(ends) if ends and None not in ends else None,
                    state=state, branch=result.get('branch') or None,
                    commit=result.get('commit') or None, conflicts=_conflicts(reader, name + '/'))
        if state == 'refused':
            told['said'] = _git_said(reader, name + '/merge.log')
        if not reader.places:
            told['checks'] = _verification(_Within(reader, name), status, ran) if index == 0 else None
        else:
            told['checks'], each = _checked(reader, name, status, ran) if index == 0 else (None, {})
            took = (result.get('repos') or '').split()
            told['repos'] = [_try_in(reader, name, place, each.get(place.name)) for place in reader.places if place.name in took]
            stopped = next((part for part in told['repos'] if part['name'] == result.get('repo')), None)
            told.update(repo=stopped and stopped['name'], conflicts=[f"{part['name']}/{path}" for part in told['repos'] for path in part['conflicts']][:50])
            if state == 'refused' and stopped is not None:
                told['said'] = stopped.get('said')
        entries.append(told)
    return dict(base=base, accepted=accepted, merged=merged, integrations=entries)


def _timeline(pool, runs, verifications):
    starts = [item['started'] for item in pool if item['started'] is not None]
    ends = [item['ended'] for item in pool if item['ended'] is not None]
    running = any(item['state'] == 'running' for item in pool)
    return dict(started=min(starts) if starts else None, ended=max(ends) if ends and not running else None,
                runs=runs, verifications=verifications)


# scripts/forge-contract.py DEFAULT_THRESHOLD: what a run with no qa_threshold file blocks on.
_DEFAULT_THRESHOLD = 'P2'


def _threshold(reader):
    """(effective level, 'set' | 'default') from the qa_threshold file; `none` in a file means P3.
    Anything else that is not P0..P3 is ignored, as the gate and forge-control.py ignore it."""
    value = (reader.line('qa_threshold') or '').replace(' ', '').upper()
    if value == 'NONE':
        return 'P3', 'set'
    if value in ('P0', 'P1', 'P2', 'P3'):
        return value, 'set'
    return _DEFAULT_THRESHOLD, 'default'


_SOLO_SETTINGS = ('explore', 'shadow_rate', 'shadow_qa', 'timeout', 'max_parallel', 'qa_threshold',
                  'escalate_after', 'verify_retries', 'final_qa', 'planner')


def _frozen_profile(reader):
    """settings.profile from profile.json: the name and level the run froze, the dotted keys a flag of the
    run replaced (`overridden`, a list, empty when none), and who reviews the whole run before it goes into
    the user's branch (`final_reviewer`, None when the profile names nobody).

    None when the file is absent, unreadable, or not a frozen profile. The rest of the file (body,
    shadowed, frozen_at) stays on disk; the page asks the profile endpoints for a live body."""
    name = 'profile.json'
    obj = reader.object(name)
    if obj is None:
        return None
    profile_name, level, overridden = obj.get('name'), obj.get('level'), obj.get('overridden')
    if not (isinstance(profile_name, str) and profile_name and isinstance(level, str) and level
            and isinstance(overridden, list) and all(isinstance(key, str) for key in overridden)):
        reader.warn(name, 'not a profile')
        return None
    return dict(name=profile_name, level=level, overridden=overridden, final_reviewer=_routed(obj, 'final_reviewer'))


def _routed(profile, role):
    """The model that the body of a frozen profile names for a role of the run (planner, final_reviewer)."""
    body = (profile or {}).get('body')
    routing = body.get('routing') if isinstance(body, dict) else None
    return _str(routing.get(role)) or None if isinstance(routing, dict) else None


def _planner(reader):
    """settings.planner: the planner that splits the plan's tasks when nobody names another, by the rule of
    forge_split_planner (scripts/forge-lib-decompose.sh): the one kept for that, the one that wrote the plan, the
    profile's. None when nothing names one, and forge has to be told."""
    kept = reader.line('split_planner') or reader.line('planner')
    return kept or _routed(reader.object('profile.json'), 'planner')


def _solo_infra(reader, status):
    """_infra of a solo run. Its dispatches write their stop beside their logs, and a run gets to its review only once
    the dwarf passed, so the reviewer's is the last (forge-solo.sh)."""
    if status != 'INFRA':
        return None
    for role in ('qa', 'dwarf'):
        fields = executions.parse_resolved(reader.text(role + '.infra'))
        if fields:
            break
    return _infra_told(reader, 'tasks/solo', dict(fields, stage=fields.get('role')), 'solo')


def _solo_stopped(reader, status, execs):
    """_stopped of a solo run: what its dwarf said when it changed nothing, the last words of an error."""
    if status == 'NOCHANGES':
        return dict(_told(reader, 'dwarf.last', 'tasks/solo'), why='empty')
    if status != 'ERROR':
        return None
    # An older forge left its own last words in the terminal alone; the log of what it started last has the reason.
    began = [item for item in execs if item['role'] in ('dwarf', 'qa')]
    log = began[-1]['role'] + '.log' if began else None
    name = 'solo.out' if reader.exists('solo.out') else log
    return dict(why='error', said=_last_said(reader, 'tasks/solo', name, '') if name else None)


def _solo_detail(reader, source):
    result = _solo_summary(reader, source)
    status = next(iter(result['counts']))
    request = reader.text('request.md')
    result['request'] = reader.cap(request, 'request')
    result['retro'] = _retro(reader)
    result['handoff'] = _handoff(reader)
    result['summaries'] = None  # generated summaries are for plan tasks only
    result['brief'] = None  # brief mode is a plan's questions, not a solo run's
    result['settings'] = dict.fromkeys(_SOLO_SETTINGS)
    result['settings']['qa_threshold'], result['settings']['qa_threshold_source'] = _threshold(reader)
    result['settings']['profile'] = _frozen_profile(reader)
    result['verification'] = None
    result['attribution'] = _attribution(reader)
    result['waves'] = [['solo']]
    logged, attempt = _attempt_view(reader, 'attempts.tsv', None)
    attempts = [_public_attempt(row) for row in logged]
    qa = reader.text('qa.last')
    execs = _solo_execs(reader, status, attempts)
    prompt, approach = reader.text('prompt.md'), reader.text('approach.md')
    task = dict(id='solo', title=result['goal'] or 'Solo run', deps=[], difficulty=None, files=[],
                dwarf=_role_spec(reader, 'dwarf'), qa=_role_spec(reader, 'qa'), wave=1, status=status,
                branch=None, attempt=attempt,
                attempts=attempts, escalations=[], verdict=_verdict(qa), accepted_by=None,
                accepted=False, accepted_attempt=None, accepted_over=None,
                explored=False, route=[], shadow=[],
                prompt=reader.cap(prompt, 'tasks/solo/prompt'), approach=None,
                retry_findings=None, needs_input=None, infra=_solo_infra(reader, status), lateral=[], ledger=[],
                decision=None, decisions=[],
                attempts_total=_tries(attempts), attempt_cap=None,
                qa_tail=reader.cap(qa, 'tasks/solo/qa_tail', 4000, True),
                dwarf_tail=reader.cap(reader.text('dwarf.last'), 'tasks/solo/dwarf_tail', 4000, True),
                executions=execs, merged_at=None, findings=executions.summary_of(qa),
                gate=_gate(reader, 'qa.gate'), known_issues=_nonempty(reader, 'known_issues.md'),
                fail_first=_fail_first(reader, 'failfirst.json'), pre_review=None,
                now=_now(reader, '', execs) if status == 'RUNNING' else None, waiting=None, sweep=None, swept=[],
                summary=None, summaries_override=None, brief=None, steer_waiting=[], steer_live=None,
                steer_sending=[])
    stopped = _solo_stopped(reader, status, execs)
    if stopped is not None:
        task['stopped'] = stopped
    screens = _screens(reader, ['screens'], status == 'RUNNING')
    if screens is not None:
        task['screens'] = screens
    task['header'] = _header(reader, task['title'], prompt, approach, request, 'tasks/solo',
                             _github_origin(reader))
    task['trail'] = _trail(reader, logged, execs, 'retry_sources.tsv', [], _queued_retries(reader).get('solo', ()))
    result.update(timeline=_timeline(execs, [], []), integration=None, final_review=None, final_reviews=[], adoptions=[],
                  deferrals=[], findings_available=findings.available(),
                  scheduler=None, sweep=None)
    result.update(tasks=[task], warnings=reader.warnings, truncated=reader.truncated, updated=reader.updated)
    return result


def _waves(reader):
    waves, wave_map = {}, {}
    for label, row in reader.rows('waves.tsv', 2):
        try:
            wave = int(row[0])
            if not 1 <= wave <= _MAX_WAVE:
                raise ValueError()
        except ValueError:
            reader.warn(label, f'invalid wave number (expected 1..{_MAX_WAVE})')
            continue
        waves.setdefault(wave, []).append(row[1])
        wave_map[row[1]] = wave
    return waves, wave_map


# --- attribution: the result of `forge-parallel.sh attribute` ------------------------------------

_ATTRIBUTION_KEYS = ('culprit', 'base_fails', 'inconclusive', 'verification_runs', 'gate')


def _is_text_or_null(value):
    return value is None or isinstance(value, str)


def _attribution(reader):
    """RunDetail.attribution from attribution.json, or null when there is none or any field is missing or of the
    wrong type (warned): a half-valid file is not evidence for a culprit."""
    name = 'attribution.json'
    obj = reader.object(name)
    if obj is None:
        return None
    gate = obj.get('gate')
    outcome = gate.get('outcome') if isinstance(gate, dict) else None
    runs = obj.get('verification_runs')
    if not (all(key in obj for key in _ATTRIBUTION_KEYS)
            and _is_text_or_null(obj['culprit']) and _is_text_or_null(obj['inconclusive'])
            and isinstance(obj['base_fails'], bool)
            and isinstance(runs, int) and not isinstance(runs, bool)
            and (gate is None or isinstance(gate, dict)) and _is_text_or_null(outcome)):
        reader.warn(name, 'not an attribution')
        return None
    return dict(culprit=_text_or_none(obj['culprit'], 200), base_fails=obj['base_fails'],
                inconclusive=_text_or_none(obj['inconclusive'], 400), verification_runs=runs,
                gate_outcome=_text_or_none(outcome, 40))


# --- retro: the report and the counts of its notes, written when retro mode is on ----------------

_RETRO_GROUPS = (('user', 'fixable_by', 'user'), ('forge', 'fixable_by', 'forge'), ('unsure', 'fixable_by', 'unsure'),
                 ('verified', 'check', 'verified'), ('claimed', 'check', 'claimed'))


def _retro(reader):
    """RunDetail.retro: retro.md's text and the counts of retro/notes.jsonl, or null when the run has neither file.

    A note is a line that parses as a JSON object. Other non-blank lines are skipped, with one warning for the
    file. `notes` counts every note; each other count is the notes whose field has that value."""
    if not (reader.exists('retro.md') or reader.exists('retro/notes.jsonl')):
        return None
    name = 'retro/notes.jsonl'
    counts = dict.fromkeys(('notes', 'user', 'forge', 'unsure', 'verified', 'claimed', 'blocking'), 0)
    skipped = 0
    for line in (reader.text(name) or '').split('\n'):
        if not line.strip():
            continue
        try:
            note = json.loads(line)
        except (ValueError, RecursionError):
            note = None
        if not isinstance(note, dict):
            skipped += 1
            continue
        counts['notes'] += 1
        for key, field, value in _RETRO_GROUPS:
            counts[key] += note.get(field) == value
        counts['blocking'] += note.get('blocking') is True
    if skipped:
        reader.warn(name, f'{skipped} malformed line{"" if skipped == 1 else "s"} skipped')
    return dict(text=reader.cap(reader.text('retro.md'), 'retro'), **counts)


# --- handoff: who drives the run, and the notes sessions left for the next one (forge handoff, #146) ----

_DRIVER_STALE_S = 12 * 3600      # forge-handoff.py DRIVER_STALE_S: past this, another session may claim the run
_HANDOFF_NOTES_MAX = 50          # newest first; older ones stay in handoff.notes.jsonl
_HANDOFF_NOTE_CHARS = 2000       # forge-handoff.py NOTE_MAX


def _short(value, size):
    return value if isinstance(value, str) and value and len(value) <= size else None


def _handoff(reader):
    """RunDetail.handoff from handoff.driver.json and handoff.notes.jsonl, or null when the run has neither.

    driver: {harness, session, since, last_seen, stale} or null (absent or not a driver record, warned); stale
    when last_seen is over 12 hours ago, so another session may claim the run without --take-over.
    notes: [{at, actor, text}], newest first, at most 50; a line that is not a note is skipped with one warning."""
    has_driver, has_notes = reader.exists('handoff.driver.json'), reader.exists('handoff.notes.jsonl')
    if not (has_driver or has_notes):
        return None
    driver = None
    if has_driver:
        name = 'handoff.driver.json'
        obj = reader.object(name)
        since, seen = (obj.get('since'), obj.get('last_seen')) if obj is not None else (None, None)
        harness, session = (obj.get('harness'), obj.get('session')) if obj is not None else (None, None)
        if (_short(harness, 40) and (session is None or _short(session, 200))
                and _finite(since) is not None and _finite(seen) is not None):
            driver = dict(harness=harness, session=session, since=_finite(since), last_seen=_finite(seen),
                          stale=time.time() - _finite(seen) > _DRIVER_STALE_S)
        elif obj is not None:
            reader.warn(name, 'not a driver record')
    notes, skipped = [], 0
    for line in (reader.text('handoff.notes.jsonl') or '').split('\n'):
        if not line.strip():
            continue
        try:
            note = json.loads(line)
        except (ValueError, RecursionError):
            note = None
        text = note.get('text') if isinstance(note, dict) else None
        if not (isinstance(text, str) and text.strip()):
            skipped += 1
            continue
        if len(text) > _HANDOFF_NOTE_CHARS:
            text = text[:_HANDOFF_NOTE_CHARS] + '…'
        notes.append(dict(at=_finite(note.get('at')),
                          actor=_short(note.get('actor'), 40), text=text))
    if skipped:
        reader.warn('handoff.notes.jsonl', f'{skipped} malformed line{"" if skipped == 1 else "s"} skipped')
    return dict(driver=driver, notes=notes[::-1][:_HANDOFF_NOTES_MAX], notes_total=len(notes))


def _plan_tasks(reader, tasks, run_id, request, wave_map):
    """Fill in the tasks of a plan as a run's detail has them. Returns every execution read, and what its scheduler
    does."""
    branches = {row[0]: _nullable(row[2]) for _, row in reader.rows('results.tsv', 3)}
    max_attempts = _max_attempts(reader)
    origins, queues = {place.name: _github_origin(reader, place.path) for place in _places_of(reader)}, _queued_retries(reader)
    pool = []
    for task in tasks:
        pool += _task_detail(reader, task, run_id, wave_map, branches, max_attempts,
                             origins[task.get('repo', '')], request, queues.get(task['id'], ()))
    for name in _RUN_CONTROLS:
        reader.stat(name)
    scheduler = _scheduler(reader)
    scheduler['stale'] = [task['id'] for task in tasks if task.get('stale')]
    _waiting(reader, tasks, scheduler)
    return pool, scheduler


def detail(path, source='plan') -> dict:
    reader = _Read(path)
    if _kind(reader.path) == 'solo':
        return _solo_detail(reader, source)
    result, tasks = _summary(reader, source)
    request = reader.text('request.md')
    result['request'] = reader.cap(request, 'request')
    result['retro'] = _retro(reader)
    result['handoff'] = _handoff(reader)
    threshold = _threshold(reader)
    result['settings'] = dict(explore=reader.number('explore'), shadow_rate=reader.number('shadow_rate'),
                              shadow_qa=_list(reader.text('shadow_qa') or ''), timeout=reader.number('timeout', int),
                              max_parallel=reader.number('max_parallel', int),
                              qa_threshold=threshold[0], qa_threshold_source=threshold[1],
                              escalate_after=reader.number('escalate_after', int),
                              verify_retries=reader.number('verify_retries', int), final_qa=reader.line('final_qa'),
                              profile=_frozen_profile(reader), planner=_planner(reader))
    result['summaries'] = _run_summaries(reader)
    waves, wave_map = _waves(reader)
    result['waves'] = [waves.get(n, []) for n in range(1, max(waves, default=0) + 1)]
    pool, result['scheduler'] = _plan_tasks(reader, tasks, result['run_id'], request, wave_map)
    result['launch'] = _launch(reader, result.get('at_work'))
    result['sweep'] = _sweep(reader, tasks)
    run_execs = _run_execs(reader)
    checks = [item for item in run_execs if item['role'] == 'verification']
    if reader.places:
        result['verification'], each = _checked(reader, '', result['verification_status'], checks)
        for place, told in zip(reader.places, result['repos']):
            told.update(base=reader.line(place.home + 'integration.base'), accepted=reader.line(place.home + 'accepted.integration'),
                        verification=each.get(place.name))
    else:
        result['verification'] = _verification(reader, result['verification_status'], checks)
    if (result['verification'] or {}).get('status') == 'INTERRUPTED':
        result['verification_status'] = 'INTERRUPTED'
    result['attribution'] = _attribution(reader)
    items, integrations = executions.review_dirs(reader)
    published = _published(reader)
    reviews = []
    for index, item in enumerate(items[:_MAX_REVIEWS]):
        summary, execs, _ = _final_review(reader, item, index == 0, published)
        reviews.append(summary)
        pool += execs
    result['timeline'] = _timeline(pool + run_execs, [item for item in run_execs if item['role'] == 'parallel'], checks)
    result['integration'] = _integration(reader, tasks, integrations, reviews, published)
    accepted = _accepted_now(reader) if result['integration'] is not None else None
    merges = [(item['id'], item['at']) for item in result['integration']['merged']] if result['integration'] else []
    for summary in reviews:
        _stamp_review(summary, accepted, merges)
    result['final_review'] = reviews[0] if reviews else None
    result['final_reviews'] = reviews
    result['adoptions'] = _adoptions(reader)
    result['deferrals'] = [line.strip() for line in (reader.text('deferrals.txt') or '').splitlines() if line.strip()]
    result['findings_available'] = findings.available()
    brief = _attach_brief(reader, tasks)
    result['brief'] = brief
    # Absent, not empty, when brief is off: proposals/ is not listed, so the run JSON does not change.
    if brief is not None:
        result['proposals'] = _proposals(reader)
    # No groups.tsv: the run JSON gains nothing. A plan that has one carries `groups` and, on
    # every task, `group` (its group id, or null when it is in none).
    if reader.exists('groups.tsv'):
        listed = groups.groups(reader)
        for item in listed:
            if item.get('status') == 'ERROR':
                item['said'] = _last_said(reader, 'groups/' + item['id'], 'group.out')
            screens = _screens(reader, [f'groups/{item["id"]}/screens'], item.get('status') == 'REVIEWING')
            if screens is not None:
                item['screens'] = screens
        result['groups'] = listed
        owner = {}
        for item in listed:
            for member in item['members'] or []:
                owner.setdefault(member, item['id'])
        for task in tasks:
            task['group'] = owner.get(task['id'])
    _attach_decomposition(reader, tasks)
    later = _later(reader)
    if later is not None:
        result['later'] = later
    result.update(tasks=tasks, warnings=reader.warnings, truncated=reader.truncated, updated=reader.updated)
    return result


_LAUNCH_LINES = 12


def _launch(reader, at_work):
    """RunDetail.launch, the newest command started on its own for this run: {command, at, ended, exit, said}. `said`
    is the end of its log when it failed, or stopped without a word while nothing works on the run; else None."""
    found = [(int(match[2]), match[1]) for match in (_LAUNCH.fullmatch(path.name) for path in reader.children('')) if match and match[3] == 'log']
    if not found:
        return None
    at, command = max(found)
    stem = f'{command}-{at}'
    done = reader.stat(stem + '.done')
    code = reader.number(stem + '.done', int) if done is not None else None
    failed = code != 0 if done is not None else at_work is None
    said = _plain_lines(reader.text(stem + '.log', _SAID_BYTES))[-_LAUNCH_LINES:] if failed else None
    return dict(command=command, at=at, ended=float(done.st_mtime) if done is not None else None, exit=code,
                said=reader.cap('\n'.join(said), 'launch.said', 4000, True) if said is not None else None)


def _later(reader):
    """RunDetail `later`: the stages a planner proposed after this plan (goal -> plans, #153), and where this
    plan stands in its chain: `{stages: [{title, goal}], stage, first}`. None (and no key) for a plan that is
    the whole goal."""
    stages = []
    if reader.exists('later.json'):
        raw = (reader.object('later.json') or {}).get('later')
        for item in raw if isinstance(raw, list) else []:
            if isinstance(item, dict) and isinstance(item.get('title'), str) and item['title'].strip():
                goal = item.get('goal') if isinstance(item.get('goal'), str) else ''
                stages.append(dict(title=item['title'].strip()[:200], goal=goal[:4000]))
    chain = (reader.object('chain.json') or {}) if reader.exists('chain.json') else {}
    stage = chain.get('stage') if type(chain.get('stage')) is int else None
    if not stages and stage is None:
        return None
    first = chain.get('first') if isinstance(chain.get('first'), str) else None
    return dict(stages=stages[:10], stage=stage, first=dict(key=run_key(first), path=_real_path(first)) if first else None)


# --- lazy details: one task, one execution, one final review ------------------------------

_TEXTS = (('prompt', 'prompt.md'), ('approach', 'approach.md'), ('retry_findings', 'retry_findings.md'),
          ('accepted_by', 'accepted.by'), ('known_issues', 'known_issues.md'), ('dwarf_input', 'dwarf.input'),
          ('qa_input', 'qa.input'))
# A solo run has no approach, retry findings or human acceptance (as in its RunDetail task).
_SOLO_TEXTS = ('prompt', 'known_issues', 'dwarf_input', 'qa_input')


def _plan_task(reader, tasks, task_id):
    task = next((item for item in tasks if item['id'] == task_id), None)
    if task is not None:
        task['attempts'], task['attempt'] = _attempt_state(reader, f'tasks/{task_id}')
    return task


# --- screenshots of a UI task, captured after it merged (#267) ----------------------------------------

SCREENSHOT_NAME = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.png')
_SCREENSHOT_STATES = ('running', 'ok', 'failed', 'timeout')
_REVIEW_SCREENS_STATES = _SCREENSHOT_STATES + ('same', 'unseen')   # the change does not show; nobody could look
_MAX_SCREENSHOTS = 50
_MAX_NOTES = 20
_MAX_SCREENSHOT_BYTES = 20 * 1024 * 1024


def _json_number(value):
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) else None


def _screenshots(reader, prefix):
    """TaskDetail.screenshots: what .forge/screenshots captured on the task's merged commit, from
    tasks/<id>/screenshots/index.json; None when nothing was captured. Only images whose file is there are listed."""
    obj = reader.object(prefix + 'screenshots/index.json')
    if obj is None:
        return None
    images = _image_list(reader, prefix + 'screenshots/', obj.get('images'))
    status = obj.get('status')
    return dict(status=status if status in _SCREENSHOT_STATES else None, reason=_text_or_none(obj.get('reason')),
                commit=_text_or_none(obj.get('commit'), 64), started=_json_number(obj.get('started')),
                ended=_json_number(obj.get('ended')), images=images)


def _image_list(reader, folder, items, names=SCREENSHOT_NAME):
    """The images of a capture index whose file is in `folder`, with what was said of each."""
    images = []
    for item in list(items or [])[:_MAX_SCREENSHOTS]:
        if not isinstance(item, dict) or not isinstance(item.get('file'), str) or not names.fullmatch(item['file']):
            continue
        if not reader.exists(folder + item['file']):
            continue
        width = item.get('width')
        images.append(dict(file=item['file'], route=_text_or_none(item.get('route')), state=_text_or_none(item.get('state')),
                           title=_text_or_none(item.get('title')),
                           width=width if isinstance(width, int) and not isinstance(width, bool) else _text_or_none(width, 40),
                           notes=_notes(item)))
    return images


def _notes(item):
    """What stood out in a picture of a capture's index: sentences."""
    notes = item.get('notes')
    return [note[:400] for note in (notes if isinstance(notes, list) else [])[:_MAX_NOTES] if isinstance(note, str) and note]


# The review's captures of an attempt and its base, the brief's reference images, and an implementer's own
# capture round (#272). Each folder is served from its own place in the task dir; only references may be JPEG.
REFERENCE_NAME = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(?:png|jpe?g)', re.IGNORECASE)
CAPTURE_FOLDERS = {'screenshots': ('screenshots',), 'qa-screens/after': ('qa-screens', 'after'),
                   'qa-screens/before': ('qa-screens', 'before'),
                   'qa-screens/reference': ('qa-screens', 'reference'), 'capture-request': ('capture-request',)}


def _review_screens(reader, folder):
    """TaskDetail.review_screens: what the review of the latest captured attempt saw, from the index.json of
    tasks/<id>/qa-screens (of a solo run, a group and a final review: its screens); None when no review was captured."""
    obj = reader.object(folder + 'index.json')
    if obj is None:
        return None
    sides = {}
    for side in ('after', 'before'):
        part = obj.get(side) if isinstance(obj.get(side), dict) else {}
        status = part.get('status')
        sides[side] = dict(status=status if status in _SCREENSHOT_STATES else None, reason=_text_or_none(part.get('reason')),
                           images=_image_list(reader, folder + side + '/', part.get('images')))
    refs = []
    for item in list(obj.get('references') or [])[:_MAX_SCREENSHOTS]:
        if (isinstance(item, dict) and isinstance(item.get('file'), str) and REFERENCE_NAME.fullmatch(item['file'])
                and reader.exists(folder + 'reference/' + item['file'])):
            refs.append(dict(file=item['file'], path=_text_or_none(item.get('path')), note=_text_or_none(item.get('note'))))
    missing = [dict(path=_text_or_none(item.get('path')), reason=_text_or_none(item.get('reason')))
               for item in list(obj.get('missing_references') or [])[:_MAX_SCREENSHOTS] if isinstance(item, dict)]
    status = obj.get('status')
    attempt = obj.get('attempt')
    return dict(status=status if status in _REVIEW_SCREENS_STATES else None, reason=_text_or_none(obj.get('reason')),
                offer=_text_or_none(obj.get('offer')), attempt=_text_or_none(attempt, 20),
                commit=_text_or_none(obj.get('commit'), 64), base=_text_or_none(obj.get('base'), 64),
                started=_json_number(obj.get('started')), ended=_json_number(obj.get('ended')),
                after=sides['after'], before=sides['before'], references=refs, missing_references=missing)


# Which of several repositories' captures speaks for all of them.
# Whose word stands for several repositories': of a review one that saw something, of a set of pictures one that did not come.
_SPEAKS_FIRST = ('running', 'ok', 'failed', 'timeout', 'unseen', 'same')
_FAILS_FIRST = ('running', 'failed', 'timeout', 'ok')


def _review_screens_of_all(reader, folder):
    """`review_screens` of a final review, in a run of several repositories those of each together: the file of a picture has the
    repository's name in front (`api/shot.png`), which `repo` says too, as in its address (review_capture_file). What there is
    but once, a status and its reason, is that of the one that `repo` beside it names."""
    if not reader.places:
        return _review_screens(reader, folder + '/screens/')
    found = [(place.name, dict(told, repo=place.name)) for place in reader.places
             if (told := _review_screens(reader, f'{folder}/{place.results}screens/')) is not None]
    if not found:
        return None

    def first(told_of, order):
        return min(told_of, key=lambda told: order.index(told['status']) if told['status'] in order else 9)

    def named(name, items):
        return [dict(item, file=f"{name}/{item['file']}", repo=name) for item in items]
    sides = {side: dict(first([dict(told[side], repo=name) for name, told in found], _FAILS_FIRST),
                        images=[item for name, told in found for item in named(name, told[side]['images'])])
             for side in ('after', 'before')}
    started, ended = ([told[key] for _name, told in found if told[key] is not None] for key in ('started', 'ended'))
    return dict(first([told for _name, told in found], _SPEAKS_FIRST), commit=None, base=None, started=min(started, default=None),
                ended=max(ended) if len(ended) == len(found) else None, after=sides['after'], before=sides['before'],
                references=[item for name, told in found for item in named(name, told['references'])],
                missing_references=[dict(item, repo=name) for name, told in found for item in told['missing_references']])


def _capture_request(reader, prefix):
    """TaskDetail.capture_request: the implementer's capture round (FORGE_CAPTURE), or None."""
    obj = reader.object(prefix + 'capture-request/index.json')
    if obj is None:
        return None
    status = obj.get('status')
    return dict(status=status if status in _SCREENSHOT_STATES else None, attempt=_text_or_none(obj.get('attempt'), 20),
                request=_text_or_none(obj.get('request')), reason=_text_or_none(obj.get('reason')),
                commit=_text_or_none(obj.get('commit'), 64), ended=_json_number(obj.get('ended')),
                images=_image_list(reader, prefix + 'capture-request/', obj.get('images')))


def capture_file(path, task_id, folder, name, source='plan'):
    """(bytes, content type) of one captured image of a plan task, or of a solo run's review, or None. `folder` is a
    key of CAPTURE_FOLDERS; the file must be a regular file directly in it, after symlinks are resolved, and a PNG
    (or a JPEG among the references)."""
    parts, kind = CAPTURE_FOLDERS.get(folder), _kind(path)
    names = REFERENCE_NAME if folder == 'qa-screens/reference' else SCREENSHOT_NAME
    if parts is None or kind is None or not isinstance(name, str) or not names.fullmatch(name):
        return None
    reader = _Read(path)
    if kind == 'solo':
        if task_id != 'solo' or parts[0] != 'qa-screens':
            return None
        task_dir, parts = reader.path, ('screens', *parts[1:])
    elif any(task['id'] == task_id for task in _tasks(reader)):
        task_dir = reader.path / 'tasks' / task_id
    else:
        return None
    return _picture(task_dir, parts, name, names)


def review_capture_file(path, kind, ident, folder, name, source='plan'):
    """(bytes, content type) of one image that the review of a group (`kind` groups) or of the whole run (final-reviews)
    saw, or None. `ident` is the group's id or the review's name, `folder` one of the qa-screens of CAPTURE_FOLDERS, as in
    the address of a task's. Of a run in several repositories the name of a final review's has the repository's in front."""
    parts = CAPTURE_FOLDERS.get(folder)
    names = REFERENCE_NAME if folder == 'qa-screens/reference' else SCREENSHOT_NAME
    where, _, name = name.rpartition('/')
    if parts is None or parts[0] != 'qa-screens' or _kind(path) != 'plan' or not names.fullmatch(name):
        return None
    reader = _Read(path)
    if kind == 'groups':
        base = f'groups/{ident}' if not where and any(one['id'] == ident for one in groups.groups(reader)) else None
    else:
        base = next((item[3] for item in executions.review_dirs(reader)[0] if item[0] == ident), None)
        if base is not None and (where or reader.places):
            base = next((f'{base}/{place.results[:-1]}' for place in reader.places if place.name == where), None)
    return None if base is None else _picture(reader.path / base, ('screens', *parts[1:]), name, names)


def _picture(base, parts, name, names):
    """(bytes, content type) of the image `name` in the folder `parts` of `base`, or None. It must be a regular file
    directly in it, after symlinks are resolved, and a PNG (or a JPEG, where `names` takes one)."""
    where = base.joinpath(*parts)
    try:
        root = where.resolve()
        target = (where / name).resolve()
        if target.parent != root or root != base.resolve().joinpath(*parts):
            return None
        with target.open('rb') as stream:
            info = os.fstat(stream.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_size > _MAX_SCREENSHOT_BYTES:
                return None
            body = stream.read(_MAX_SCREENSHOT_BYTES + 1)
    except (OSError, RuntimeError, ValueError):
        return None
    if body.startswith(b'\x89PNG\r\n\x1a\n'):
        return body, 'image/png'
    if names is REFERENCE_NAME and body.startswith(b'\xff\xd8\xff'):
        return body, 'image/jpeg'
    return None


def screenshot_file(path, task_id, name, source='plan'):
    """The bytes of one captured PNG of a plan task, or None. The file must be a regular file directly in
    tasks/<id>/screenshots/ of a task of tasks.tsv, after symlinks are resolved, and a PNG."""
    found = capture_file(path, task_id, 'screenshots', name, source)
    return None if found is None else found[0]


def _review(kind, item, text):
    return dict(kind=kind, execution=item['id'], attempt=item['attempt'], spec=(item['model'] or {}).get('spec'),
                verdict=item['verdict'], state=item['state'], findings=findings.listing(text), tests=findings.tests(text))


def group_detail(path, gid, source='plan'):
    """One group of a plan, with its review and what that saw of its pages, or None when the plan has no such group."""
    reader = _Read(path)
    if _kind(reader.path) != 'plan':
        return None
    found = groups.group(reader, gid)
    if found is not None:
        noted = len(reader.warnings)
        found['review_screens'] = _review_screens(reader, f'groups/{gid}/screens/')
        found['warnings'] += reader.warnings[noted:]
    return found


def task_detail(path, task_id, source='plan'):
    """TaskDetail of one task (`solo` for a solo run), or None when there is no such task."""
    reader = _Read(path)
    kind = _kind(reader.path)
    if kind == 'solo' and task_id == 'solo':
        base, shadows, wanted, agents = '', [], _SOLO_TEXTS, None
        attempts = _history(reader, 'attempts.tsv')
        execs = _solo_execs(reader, _solo_status(reader), attempts)
        attempt, spec = max((item['attempt'] for item in attempts), default=None), _role_spec(reader, 'qa')
    elif kind == 'plan':
        task = _plan_task(reader, _tasks(reader), task_id)
        if task is None:
            return None
        agents = skillsets.task_agents(reader, task_id, task.get('difficulty'), task.get('repo'))
        base, wanted = f'tasks/{task_id}/', [field for field, _ in _TEXTS]
        execs = _task_execs(reader, task)
        shadows = _shadows(reader, task_id, execs)
        attempt, spec = task['attempt'], task['qa']
    else:
        return None
    texts = {field: reader.excerpt(base + filename, 20000, 8000, field) if field in wanted else None
             for field, filename in _TEXTS}
    reviews, seen = [], set()
    for item in execs:
        if item['role'] == 'qa' and not item['shadow']:
            text = reader.text(item.rel + '/qa.last') if item['state'] == 'done' else None
            if text is not None:
                text = findings.reopened(text, _repair_refused(item))
                seen.add(text)
            reviews.append(_review('primary', item, text))
    live = reader.text(base + 'qa.last')
    # The reply in the task dir is normally the copy of the last review; only an unmatched one is listed.
    if live is not None and live not in seen:
        reviews.append(dict(kind='primary', execution=None, attempt=attempt, spec=spec, verdict=_verdict(live),
                            state='done', findings=findings.listing(live), tests=findings.tests(live)))
    for entry, items, sub in shadows:
        run = items[-1] if items else None
        shadow_text = reader.text(sub + '/qa.last')
        reviews.append(dict(kind='shadow', execution=entry['execution'], attempt=entry['attempt'],
                            spec=entry['spec'] if isinstance(entry['spec'], str) else None, verdict=entry['verdict'],
                            state=run['state'] if run else None, findings=findings.listing(shadow_text),
                            tests=findings.tests(shadow_text)))
    shots = _screenshots(reader, base) if kind == 'plan' else None
    review_shots = _review_screens(reader, base + ('qa-screens/' if kind == 'plan' else 'screens/'))
    asked = _capture_request(reader, base) if kind == 'plan' else None
    return dict(run=run_key(reader.path), id=task_id, texts=texts, gate=_gate(reader, base + 'qa.gate'),
                answers=_answers(reader, base) if kind == 'plan' else [],
                reviews=reviews, agents=agents, screenshots=shots, review_screens=review_shots, capture_request=asked,
                truncated=reader.truncated, warnings=reader.warnings)


def _execution(reader, name):
    """(Execution, owner, owner dir) of the execution `name` of the run, or None."""
    kind = _kind(reader.path)
    if kind is None or not executions.NAME.fullmatch(name or ''):
        return None
    tasks = _tasks(reader) if kind == 'plan' else []
    rel = executions.locate(reader.path, name, [task['id'] for task in tasks])
    if rel is None:
        return None
    parts = rel.parts
    if parts[0] == 'attempts' and kind == 'solo':
        execs = _solo_execs(reader, _solo_status(reader), _history(reader, 'attempts.tsv'))
        owner, owner_dir = dict(kind='task', id='solo'), ''
    elif parts[0] == 'attempts':
        execs, owner, owner_dir = _run_execs(reader), dict(kind='run', id=None), ''
    elif parts[0] == forge_repos.FOLDER:        # the checks of one of the run's repositories
        execs, owner, owner_dir = _run_execs(reader), dict(kind='run', id=None), f'{parts[0]}/{parts[1]}'
    elif parts[0] == 'groups' and len(parts) >= 4 and parts[2] == 'attempts':
        # A review=group group's QA dispatch lives in groups/<gid>/attempts, and its prompts in the group dir.
        gid = parts[1]
        if not groups.GID.fullmatch(gid):
            return None
        owner_dir = f'groups/{gid}'
        execs = executions.scan(reader, owner_dir + '/attempts',
                                reader.word(owner_dir + '/status') == 'REVIEWING', ('qa',))
        owner = dict(kind='group', id=gid)
    elif parts[0] in ('tasks', 'shadow'):
        task = _plan_task(reader, tasks, parts[1])
        execs = _task_execs(reader, task) + (_merge_execs(reader, task) if parts[2] == _REMERGE else [])
        owner, owner_dir = dict(kind='task', id=parts[1]), f'tasks/{parts[1]}'
        if parts[0] == 'shadow':
            owner_dir = f'shadow/{parts[1]}/{parts[2]}'
            execs = next((items for _, items, sub in _shadows(reader, parts[1], execs) if sub == owner_dir), [])
            owner = dict(kind='shadow', id=f'{parts[1]}/{parts[2]}')
    else:
        items = executions.review_dirs(reader)[0]
        index = next((i for i, item in enumerate(items) if item[0] == parts[0]), None)
        if index is None:
            return None
        execs = _final_review(reader, items[index], index == 0, _published(reader))[1]
        owner, owner_dir = dict(kind='final_review', id=parts[0]), items[index][3]
    item = next((candidate for candidate in execs if candidate['id'] == name), None)
    return None if item is None else (item, owner, _dispatch_dir(owner_dir, item))


def execution_detail(path, name, source='plan'):
    """ExecutionDetail of one attempts/<role>-<uuid>/ dir of the run, or None."""
    reader = _Read(path)
    found = _execution(reader, name)
    if found is None:
        return None
    item, owner, owner_dir = found
    role, running = item['role'], item['state'] == 'running'
    resolved = executions.resolved_of(reader, f'{item.rel}/{role}.resolved')
    prompt = last = listed = None
    if role in ('dwarf', 'qa'):
        if resolved is None and running:
            resolved = executions.parse_resolved(reader.text(posixpath.join(owner_dir, role + '.resolved'))) or None
        prompt = reader.excerpt(f'{item.rel}/{role}.prompt', 40000, 20000, 'prompt')
        # While it runs, the attempt dir has no copies yet: show what the dispatch is working from.
        for suffix in ('delivered', 'prompt', 'input'):
            if prompt is not None or not running:
                break
            prompt = reader.excerpt(posixpath.join(owner_dir, f'{role}.{suffix}'), 40000, 20000, 'prompt')
        last = reader.cap(reader.text(f'{item.rel}/{role}.last', 4 * 20000 + 4), 'last', 20000, True)
        if role == 'qa' and item['state'] == 'done':
            listed = findings.listing(findings.reopened(reader.text(f'{item.rel}/qa.last'), _repair_refused(item)))
        # its agent and skills (#239): the attempt's copy of the record, else, while it runs, the owner dir's
        skills = skillsets.attempt_record(reader, f'{item.rel}/{role}.skills')
        if skills is None and running:
            skills = skillsets.attempt_record(reader, posixpath.join(owner_dir, f'{role}.skills'))
    else:
        skills = None
    result = dict(item)
    result.update(skills=skills, resolved=dict(resolved) if resolved is not None else None,
                  dataset=dict(item.dataset) if item.dataset is not None else None, prompt=prompt, last=last,
                  findings=listed, owner=owner, truncated=reader.truncated, warnings=reader.warnings)
    return result


def execution_transcript(path, name, source='plan'):
    """ExecutionTranscript of a dwarf, qa or script execution, read from its `.log` (`script.log` for the
    command). None when there is no such execution or it is of another role."""
    reader = _Read(path)
    found = _execution(reader, name)
    if found is None or found[0]['role'] not in ('dwarf', 'qa', 'script'):
        return None
    item, owner, owner_dir = found
    role, running = item['role'], item['state'] == 'running'
    # A finished execution's log is its copy; the owner dir's is the one being written, or the next one's.
    log = _agent_log(reader, item, owner_dir)
    resolved = executions.resolved_of(reader, f'{item.rel}/{role}.resolved')
    if resolved is None and running:
        resolved = executions.parse_resolved(reader.text(posixpath.join(owner_dir, role + '.resolved'))) or None
    model = item['model'] or {}
    result = transcripts.transcript(log, model.get('harness'), running)
    result.update(run=run_key(reader.path), execution=name, role=role, state=item['state'], attempt=item['attempt'],
                  spec=model.get('spec'), harness=model.get('harness'), repo=(resolved or {}).get('repo') or None,
                  owner=owner, warnings=reader.warnings + result['warnings'])
    return result


def _agent_log(reader, item, owner_dir):
    """The log of a dwarf, reviewer or script execution: its copy once it ended, the one being written while it runs."""
    role = item['role']
    if item['state'] == 'running':
        return _log_path(reader, posixpath.join(owner_dir, role + '.log'))
    # `forge runs compact --logs` gzips the copy (#139); transcripts reads either the same way
    return _log_path(reader, f'{item.rel}/{role}.log') or _log_path(reader, f'{item.rel}/{role}.log.gz')


def _checks_of(reader, item, owner_dir):
    """checks.analyze() of one dwarf or reviewer execution, with what it is and, while it runs, when its log moved."""
    log = _agent_log(reader, item, owner_dir)
    model = item['model'] or {}
    running = item['state'] == 'running'
    result = transcripts.transcript(log, model.get('harness'), running)
    found = checks.analyze(result['events'])
    moved = None
    if running and log is not None:
        try:
            moved = log.stat().st_mtime
        except OSError:
            pass
    found.update(execution=item['id'], role=item['role'], state=item['state'], attempt=item['attempt'],
                 spec=model.get('spec'), harness=model.get('harness'), source=result['source'],
                 truncated=result['truncated'], last_output_at=moved)
    return found


def _brief_dir(kind, owner):
    """Where the brief of an execution's owner is, or None for a final review or a shadow."""
    if owner['kind'] == 'task':
        return '' if owner['id'] == 'solo' and kind == 'solo' else f"tasks/{owner['id']}"
    return None


def execution_checks(path, name, source='plan'):
    """ExecutionChecks: the checks a dwarf or reviewer ran, the call it makes now, the environment problems it met
    and, for a task's execution, its brief's acceptance-criteria commands against them. None for another role."""
    reader = _Read(path)
    found = _execution(reader, name)
    if found is None or found[0]['role'] not in ('dwarf', 'qa'):
        return None
    item, owner, owner_dir = found
    result = _checks_of(reader, item, owner_dir)
    brief = _brief_dir(_kind(reader.path), owner)
    wanted = checks.criteria(reader.text(posixpath.join(brief, 'prompt.md'))) if brief is not None else []
    result.update(run=run_key(reader.path), owner=owner,
                  criteria=checks.coverage(wanted, [(c['command'], dict(index=c['index'])) for c in result['checks']]),
                  warnings=reader.warnings)
    return result


def _owners(reader):
    """(task id, owner dir, executions) of each task of the run (the one `solo` of a solo run), or None."""
    kind = _kind(reader.path)
    if kind == 'solo':
        return [('solo', '', _solo_execs(reader, _solo_status(reader), _history(reader, 'attempts.tsv')))]
    if kind != 'plan':
        return None
    out = []
    for task in _tasks(reader):
        task['attempts'], task['attempt'] = _attempt_state(reader, f"tasks/{task['id']}")
        out.append((task['id'], f"tasks/{task['id']}", _task_execs(reader, task)))
    return out


def task_checks(path, task_id, source='plan'):
    """TaskChecks: attempt by attempt, the checks each dwarf and reviewer ran, and which of the commands the task's
    acceptance criteria name ran, ran another way, or did not run."""
    reader = _Read(path)
    owners = _owners(reader)
    owner = next((item for item in owners or [] if item[0] == task_id), None)
    if owner is None:
        return None
    _, owner_dir, execs = owner
    wanted = checks.criteria(reader.text(posixpath.join(owner_dir, 'prompt.md')))
    by_attempt = {}
    for item in execs:
        if item['role'] in ('dwarf', 'qa') and not item['shadow']:
            by_attempt.setdefault(item['attempt'], []).append(_checks_of(reader, item, owner_dir))
    attempts = []
    for attempt in sorted(by_attempt, key=lambda value: (value is None, value or 0)):
        runs = by_attempt[attempt]
        ran = [(c['command'], dict(execution=r['execution'], role=r['role'], index=c['index'])) for r in runs for c in r['checks']]
        attempts.append(dict(attempt=attempt, running=any(r['state'] == 'running' for r in runs), executions=runs,
                             criteria=checks.coverage(wanted, ran)))
    return dict(run=run_key(reader.path), task=task_id, criteria=wanted, attempts=attempts,
                truncated=reader.truncated, warnings=reader.warnings)


_ENVIRONMENT_HITS = 50         # a problem's hits answered (its tasks are all named)
_ENV_CACHE = executions._SigCache(4096)


def _environment_of(reader, item, owner_dir):
    """The environment problems one execution's failed commands met, cached while its log is unchanged."""
    log = _agent_log(reader, item, owner_dir)
    if log is None:
        return []
    try:
        info = log.stat()
    except OSError:
        return []
    clock = log.with_name(log.stem + '.clock')
    sig = (executions._signature(info), item['state'], transcripts._signature(clock))
    hit = _ENV_CACHE.get(('environment', str(log)), sig)
    if hit is None:
        result = transcripts.transcript(log, (item['model'] or {}).get('harness'), item['state'] == 'running')
        hit = checks.analyze(result['events'])['environment']
        _ENV_CACHE.put(('environment', str(log)), sig, hit)
    return hit


def run_environment(path, source='plan'):
    """RunEnvironment: each environment problem the run's dwarfs and reviewers met (Docker, a sandbox's EPERM, a
    port in use, …), with the tasks it hit and where: the commands that failed on it."""
    reader = _Read(path)
    owners = _owners(reader)
    if owners is None:
        return None
    found = {}
    for task_id, owner_dir, execs in owners:
        for item in execs:
            if item['role'] not in ('dwarf', 'qa'):
                continue
            for hit in _environment_of(reader, item, owner_dir):
                entry = found.setdefault(hit['problem'], dict(problem=hit['problem'], label=checks.LABELS[hit['problem']],
                                                              tasks=[], count=0, hits=[]))
                entry['count'] += 1
                if task_id not in entry['tasks']:
                    entry['tasks'].append(task_id)
                if len(entry['hits']) < _ENVIRONMENT_HITS:
                    entry['hits'].append(dict(task=task_id, attempt=item['attempt'], role=item['role'], execution=item['id'],
                                              index=hit['index'], command=hit['command'], line=hit['line']))
    problems = [found[key] for key, _, _ in checks.ENVIRONMENT if key in found]
    return dict(run=run_key(reader.path), problems=problems, warnings=reader.warnings)


def final_review_detail(path, name, source='plan'):
    """FinalReviewDetail of final-review-<e>-<p> or integrate-<e>-<p>, or None."""
    reader = _Read(path)
    if _kind(reader.path) != 'plan':
        return None
    items = executions.review_dirs(reader)[0]
    index = next((i for i, item in enumerate(items) if item[0] == name), None)
    if index is None:
        return None
    summary, _, meta = _final_review(reader, items[index], index == 0, _published(reader))
    _stamp_review(summary, _accepted_now(reader), _merge_pairs(_tasks(reader)))
    rel = items[index][3]
    qa_last = reader.text(rel + '/qa.last')
    result = dict(summary)
    result.update(meta=meta, tasks_summary=reader.excerpt(rel + '/tasks.summary', 20000, 8000, 'tasks_summary'),
                  qa_input=reader.excerpt(rel + '/qa.input', 40000, 20000, 'qa_input'),
                  qa_last=reader.clip(qa_last, 20000, 8000, 'qa_last'),
                  known_issues=reader.excerpt(rel + '/known_issues.md', 20000, 8000, 'known_issues'),
                  findings=findings.listing(qa_last), tests=findings.tests(qa_last),
                  review_screens=_review_screens_of_all(reader, rel),
                  truncated=reader.truncated, warnings=reader.warnings)
    return result


def _adoption(reader, name):
    """The adoptions.tsv row of adopt-<epoch>-<pid> `name`, or None."""
    if _kind(reader.path) != 'plan' or not _ADOPT_NAME.fullmatch(name or ''):
        return None
    return next((row for row in _adoptions(reader) if row['review'] == name), None) if reader.exists(name) else None


def adoption_detail(path, name, source='plan'):
    """AdoptionDetail of a range `adopt` brought in (#131): its row, what its reviewer read and said, the findings
    and what was kept; None when the run adopted nothing under that name."""
    reader = _Read(path)
    row = _adoption(reader, name)
    if row is None:
        return None
    qa_last = reader.text(name + '/qa.last')
    execs = executions.scan(reader, name + '/attempts', False, ('qa',))
    run = execs[-1] if execs else None
    threshold = reader.word(name + '/qa_threshold')
    return dict(name=name, adoption=row, verdict=reader.word(name + '/verdict') or row['verdict'],
                threshold=None if threshold in (None, 'none') else threshold, gate=_gate(reader, name + '/qa.gate'),
                started=run['started'] if run else None, ended=run['ended'] if run else None,
                duration_s=run['duration_s'] if run else None,
                qa_input=reader.excerpt(name + '/qa.input', 40000, 20000, 'qa_input'),
                qa_last=reader.clip(qa_last, 20000, 8000, 'qa_last'),
                known_issues=reader.excerpt(name + '/known_issues.md', 20000, 8000, 'known_issues'),
                findings=findings.listing(qa_last), tests=findings.tests(qa_last), diff=row['diff'],
                truncated=reader.truncated, warnings=reader.warnings)


def adoption_diff(path, name, source='plan'):
    """DiffDetail of an adopted range: its range.diff, else the ```diff fence of its review's prompt, with the
    review's findings pinned; None when the run adopted nothing under that name."""
    reader = _Read(path)
    row = _adoption(reader, name)
    if row is None:
        return None
    loaded = rel = None
    for rel, fence in ((name + '/range.diff', False), (name + '/qa.input', True)):
        if os.path.lexists(reader.path / rel):
            loaded = diffs.load(reader, rel, fence)
            if loaded is not None:
                break
    key = run_key(reader.path)
    info = _regular(reader, name + '/range.diff')
    sources = [dict(id=name, label='range.diff' if info else 'reviewed diff', kind='adoption', verdict=row['verdict'],
                    bytes=info.st_size if info else None, url=_url(key, 'adoptions', name, 'diff'))]
    origin = dict(kind='adoption', id=name, which='reviewed', execution=None, attempt=None,
                  file=rel if loaded is not None else None)
    review = _diff_review('adoption', None, None, row['spec'], row['verdict'], name + '/qa.last', [])
    # adopt leaves the diff out of the prompt, and range.diff out of the dir, past the inline limit
    return _diff_detail(reader, key, origin, sources, loaded, _NOT_INLINED, [review])


# --- diffs: what a task changed and what each review read, its findings pinned -------------

_PLAN_DIFFS = (('current', 'changes.diff'), ('prev', 'changes.prev.diff'), ('committed', 'committed.diff'))
_SOLO_DIFFS = (('current', 'changes.diff'), ('existing', 'existing.diff'))
_NOT_INLINED = 'not inlined (larger than 400 KB)'


def _url(key, *parts):
    return '/api/runs/' + key + ''.join('/' + urllib.parse.quote(part, safe='') for part in parts)


def _first(reader, rels):
    return next((rel for rel in rels if os.path.lexists(reader.path / rel)), None)


def _regular(reader, rel):
    """fstat of a regular file under the run dir, quietly; None otherwise."""
    try:
        real = os.path.realpath(reader.path / rel)
        info = os.stat(real)
    except (OSError, ValueError):
        return None
    return info if executions.inside(reader.path, real) and stat.S_ISREG(info.st_mode) else None


def _diff_review(kind, item, attempt, spec, verdict, last, prompts, execution=None):
    return dict(kind=kind, item=item, execution=item['id'] if item is not None else execution, attempt=attempt,
                spec=spec, verdict=verdict, last=last, prompts=prompts, why=_repair_refused(item or {}))


def _prompts(item, owner_dir):
    """Where the diff a qa execution reviewed is: its prompt copy, made when it finishes; while it
    runs, what its dispatch works from."""
    prompts = [item.rel + '/qa.prompt']
    if item['state'] == 'running':
        prompts += [posixpath.join(owner_dir, 'qa.' + suffix) for suffix in ('delivered', 'prompt', 'input')]
    return prompts


def _diff_task(reader, task_id, tasks=None):
    """What a task's diffs need: dir, diff files, attempt, executions and every review; None if no such task.
    `tasks`: the plan's _tasks, from a caller that asks for more than one of them."""
    kind = _kind(reader.path)
    if kind == 'solo' and task_id == 'solo':
        attempts = _history(reader, 'attempts.tsv')
        execs = _solo_execs(reader, _solo_status(reader), attempts)
        base, names, shadows = '', _SOLO_DIFFS, []
        attempt, spec = max((item['attempt'] for item in attempts), default=None), _role_spec(reader, 'qa')
    elif kind == 'plan':
        task = _plan_task(reader, _tasks(reader) if tasks is None else tasks, task_id)
        if task is None:
            return None
        base, names = f'tasks/{task_id}', _PLAN_DIFFS
        execs = _task_execs(reader, task)
        shadows = _shadows(reader, task_id, execs)
        attempt, spec = task['attempt'], task['qa']
    else:
        return None
    reviews, copies = [], set()
    for item in execs:
        if item['role'] == 'qa' and not item['shadow']:
            last = item.rel + '/qa.last' if item['state'] == 'done' else None
            copies.add(findings.reopened(reader.text(last), _repair_refused(item)) if last else None)
            reviews.append(_diff_review('primary', item, item['attempt'], (item['model'] or {}).get('spec'),
                                        item['verdict'], last, _prompts(item, base)))
    live = posixpath.join(base, 'qa.last')
    text = reader.text(live)
    # As in TaskDetail: the task's own qa.last counts only when no execution's copy is identical.
    if text is not None and text not in copies:
        reviews.append(_diff_review('primary', None, attempt, spec, _verdict(text), live, []))
    shadowed = []
    for entry, items, sub in shadows:
        run = items[-1] if items else None
        shadowed += items
        reviews.append(_diff_review('shadow', run, entry['attempt'], entry['spec'] if isinstance(entry['spec'], str)
                                    else None, entry['verdict'], sub + '/qa.last',
                                    ([run.rel + '/qa.prompt'] if run else []) + [sub + '/qa.input']))
    return dict(kind='task', id=task_id, dir=base, names=names, attempt=attempt, execs=execs + shadowed,
                reviews=reviews)


def _diff_final(reader, name):
    items = executions.review_dirs(reader)[0]
    index = next((i for i, item in enumerate(items) if item[0] == name), None)
    if index is None:
        return None
    summary, execs, _ = _final_review(reader, items[index], index == 0, _published(reader))
    reviews = [_diff_review('final', item, None, summary['spec'] or (item['model'] or {}).get('spec'),
                            item['verdict'], item.rel + '/qa.last' if item['state'] == 'done' else None,
                            [item.rel + '/qa.prompt'])
               for item in execs]
    return dict(kind='final_review', id=name, dir=items[index][3], items=items, summary=summary, execs=execs,
                reviews=reviews)


def _diff_sources(reader, key, ctx):
    sources = []
    if ctx['kind'] == 'final_review':
        for name, _, _, rel in ctx['items'][:_MAX_REVIEWS]:
            info = _regular(reader, rel + '/combined.diff')
            if info is not None or name == ctx['id']:
                sources.append(dict(id=name, label='combined.diff' if info else 'reviewed diff', kind='final',
                                    verdict=reader.word(rel + '/verdict'), bytes=info.st_size if info else None,
                                    url=_url(key, 'final-reviews', name, 'diff')))
        return sources
    for which, name in ctx['names']:
        info = _regular(reader, posixpath.join(ctx['dir'], name))
        if info is not None and (info.st_size or which != 'existing'):   # else the repository was clean when the run began
            sources.append(dict(id=which, label=name, bytes=info.st_size,
                                url=_url(key, 'tasks', ctx['id'], 'diff', *([which] if which != 'current' else []))))
    for review in ctx['reviews']:
        rel = _first(reader, review['prompts']) if review['item'] is not None else None
        size = diffs.fence_bytes(reader, rel) if rel else None
        if size is not None:
            label = 'reviewed diff' if review['kind'] == 'primary' else 'shadow review'
            if review['attempt'] is not None:
                label += f', attempt {review["attempt"]}'
            sources.append(dict(id=review['execution'], label=label, attempt=review['attempt'],
                                verdict=review['verdict'], kind=review['kind'], bytes=size,
                                url=_url(key, 'executions', review['execution'], 'diff')))
    return sources


def _diff_detail(reader, key, origin, sources, loaded, reason, reviews):
    files = loaded['files'] if loaded is not None else []
    found = []
    for review in reviews:
        text = reader.text(review['last']) if review['last'] else None
        for index, item in enumerate(findings.listing(findings.reopened(text, review['why'])) or []):
            found.append(dict(id=_finding_id(review, index), review={key: review[key] for key in ('kind', 'execution', 'attempt', 'spec')},
                              severity=item['severity'], status=item['status'], location=item['location'],
                              summary=item['summary'], facts=item['facts'], text=item['text']))
    return dict(run=key, source=origin, sources=sources, available=loaded is not None,
                reason=None if loaded is not None else reason, bytes=loaded['bytes'] if loaded else None,
                truncated=bool(loaded and loaded['truncated']), files=files, findings=diffs.pin(found, files),
                warnings=reader.warnings, truncated_fields=reader.truncated)


def _missing(reader, rel):
    return 'unreadable (see warnings)' if os.path.lexists(reader.path / rel) else 'no ' + posixpath.basename(rel)


def task_diff(path, task_id, which='current', source='plan'):
    """DiffDetail of a task's changes.diff (`current`), changes.prev.diff, committed.diff or, for a
    solo run, existing.diff; None when the task or that kind of diff does not exist."""
    reader = _Read(path)
    ctx = _diff_task(reader, task_id)
    names = dict(ctx['names']) if ctx is not None else {}
    if which not in names:
        return None
    rel = posixpath.join(ctx['dir'], names[which])
    loaded = diffs.load(reader, rel)
    latest = ctx['attempt']
    if latest is None:
        latest = max((review['attempt'] for review in ctx['reviews'] if review['attempt'] is not None), default=None)
    key = run_key(reader.path)
    origin = dict(kind='task', id=task_id, which=which, execution=None,
                  attempt=latest if which in ('current', 'committed') else None, file=rel)
    return _diff_detail(reader, key, origin, _diff_sources(reader, key, ctx), loaded, _missing(reader, rel),
                        [review for review in ctx['reviews'] if review['attempt'] == latest])


def execution_diff(path, name, source='plan'):
    """DiffDetail of the diff a qa execution reviewed (for a dwarf: its attempt's review), or None."""
    reader = _Read(path)
    kind = _kind(reader.path)
    if kind is None or not executions.NAME.fullmatch(name or '') or name.split('-', 1)[0] not in ('qa', 'dwarf'):
        return None
    rel = executions.locate(reader.path, name, [task['id'] for task in _tasks(reader)] if kind == 'plan' else [])
    if rel is None:
        return None
    parts = rel.parts
    if parts[0] == 'attempts':
        ctx = _diff_task(reader, 'solo') if kind == 'solo' else None
    elif parts[0] in ('tasks', 'shadow'):
        ctx = _diff_task(reader, parts[1])
    else:
        ctx = _diff_final(reader, parts[0])
    item = next((candidate for candidate in ctx['execs'] if candidate['id'] == name), None) if ctx else None
    if item is None:
        return None
    review = next((review for review in ctx['reviews'] if review['execution'] == name), None)
    if review is None and item['role'] == 'qa':  # an older run of a shadow dir
        review = _diff_review('shadow', item, item['attempt'], (item['model'] or {}).get('spec'), item['verdict'],
                              item.rel + '/qa.last' if item['state'] == 'done' else None, [item.rel + '/qa.prompt'])
    elif review is None:
        # A dwarf's diff is the one its attempt's review read.
        def same(other):
            if item['parent']:
                return other['parent'] == item['parent']
            return item['attempt'] is not None and other['attempt'] == item['attempt']
        matches = [other for other in ctx['reviews']
                   if other['kind'] == 'primary' and other['item'] and same(other['item'])]
        review = matches[-1] if matches else None
    prompt = _first(reader, review['prompts']) if review else None
    loaded = diffs.load(reader, prompt, fence=True) if prompt else None
    if review is None:
        reason = 'no review of this attempt'
    elif prompt is None:
        reason = 'no review prompt'
    elif _regular(reader, prompt) is None:
        reason = 'unreadable (see warnings)'
    else:
        reason = _NOT_INLINED if ctx['kind'] == 'final_review' else 'no diff in the review prompt'
    reviews = [review] if review else []
    if review and review['kind'] == 'primary' and review['attempt'] is not None:
        reviews += [other for other in ctx['reviews']
                    if other['kind'] == 'shadow' and other['attempt'] == review['attempt']]
    key = run_key(reader.path)
    origin = dict(kind='execution', id=name, which='reviewed', execution=review['execution'] if review else None,
                  attempt=review['attempt'] if review else item['attempt'], file=prompt)
    return _diff_detail(reader, key, origin, _diff_sources(reader, key, ctx), loaded, reason, reviews)


def final_review_diff(path, name, source='plan'):
    """DiffDetail of a final review: combined.diff, else the ```diff fence of its prompt, or None."""
    reader = _Read(path)
    if _kind(reader.path) != 'plan':
        return None
    ctx = _diff_final(reader, name)
    if ctx is None:
        return None
    base, summary = ctx['dir'], ctx['summary']
    candidates = [(base + '/combined.diff', False)]
    candidates += [(review['prompts'][0], True) for review in reversed(ctx['reviews'])] + [(base + '/qa.input', True)]
    loaded = rel = None
    for rel, fence in candidates:
        if os.path.lexists(reader.path / rel):
            loaded = diffs.load(reader, rel, fence)
            if loaded is not None:
                break
    prompted = any(os.path.lexists(reader.path / candidate) for candidate, fence in candidates if fence)
    key = run_key(reader.path)
    origin = dict(kind='final_review', id=name, which='reviewed', execution=summary['execution'], attempt=None,
                  file=rel if loaded is not None else None)
    review = _diff_review('final', None, None, summary['spec'], summary['verdict'], base + '/qa.last', [],
                          summary['execution'])
    return _diff_detail(reader, key, origin, _diff_sources(reader, key, ctx), loaded,
                        _NOT_INLINED if prompted else 'no review prompt yet', [review])


# --- where a finished run's work goes ------------------------------------------------------

def _solo_landing(reader):
    """run_landing of a solo run, which has no branch of its own: its dwarf works in the user's checkout, and what it
    changed lies there until they commit it."""
    loaded = diffs.load(reader, 'changes.diff')
    files = None if loaded is None else loaded['files']
    found = landing.in_files(reader.line('repo'), None if files is None else [(item['old'], item['new']) for item in files],
                             reader.line('dwarf.head.before'), reader.line('reviewed.tree'))
    change = None if files is None else dict(files=len(files), added=sum(item['additions'] for item in files),
                                             removed=sum(item['deletions'] for item in files))
    return dict(found or dict(branch=None, has=None, dirty=None, others=None, alone=None), change=change, hooks=[],
                run=run_key(reader.path), gone=found is None)


def run_landing(path, source='plan'):
    """RunLanding: the branch `forge integrate` would take this run into now, whether the run's work is in it already,
    what it would refuse on, and how much the run changed. For a solo run, what became of its change (_solo_landing)."""
    reader = _Read(path)
    kind = _kind(reader.path)
    if kind != 'plan':
        return _solo_landing(reader) if kind == 'solo' else None
    if reader.places:
        return dict(_landing_of_all(reader), run=run_key(reader.path))
    return dict(_landing_in(reader, _places_of(reader)[0]), run=run_key(reader.path))


def _landing_in(reader, place):
    """RunLanding for one repository of a run."""
    found = landing.landing(place.path if place.name else reader.line('repo'), reader.line(place.home + 'integration.base'),
                            reader.line(place.home + 'accepted.integration'))
    return dict(found or dict(branch=None, has=None, remote=None, dirty=None, change=None, hooks=None), gone=found is None)


def _landing_of_all(reader):
    """RunLanding of a run in several repositories: `repos` is that of each one that an integrate takes work into, {name, ...}: those
    that the run changed, and those where a run before it left work that is in no branch of the person's yet (`before`). All of
    them take it in or none does, so the rest is of them together: `has` once each has it, and `change` of them all. What an integrate
    asks of a repository (`branch`, `dirty`, `hooks`) is asked of those alone that do not have the work yet: it leaves the others be."""
    listed = []
    for place in reader.places:
        told = dict(name=place.name, **_landing_in(reader, place))
        if not _landed_at(reader, place)[0]:
            if told['has'] is not False or not reader.exists('after'):
                continue
            told['before'] = True
        listed.append(told)
    has = [told['has'] for told in listed]
    waits = [told for told in listed if told['has'] is not True]
    dirty = [(told['name'], told['dirty']) for told in waits if (told['dirty'] or {}).get('total')]
    sizes = [told['change'] for told in listed if told['change'] is not None]
    first = (waits or listed or [None])[0] or {}
    whole = dict(branch=first.get('branch') if all(told['branch'] for told in waits or listed) else None,
                 has=False if False in has else None if None in has or not has else True,
                 remote=first.get('remote') if waits and all(told['remote'] for told in waits) else None,
                 dirty=dict(paths=[f'{name}/{path}' for name, one in dirty for path in one['paths']][:landing.MAX_DIRTY],
                            total=sum(one['total'] for _name, one in dirty)),
                 change={key: sum(size[key] for size in sizes) for key in ('files', 'added', 'removed')} if sizes else None,
                 hooks=sorted({hook for told in waits or listed for hook in told['hooks'] or ()}),
                 gone=any(told['gone'] for told in listed), repos=listed)
    if dirty and all(one.get('new') for _name, one in dirty):
        whole['dirty']['new'] = True
    return whole


def run_diff(path, source='plan'):
    """DiffDetail of everything a run changed so far: from where it started to the commit it accepted, read from the
    repository. Its findings are the published final review's, while that is a review of the same work."""
    reader = _Read(path)
    if _kind(reader.path) != 'plan':
        return None
    if reader.places:
        loaded, reason = _whole_diff_of_all(reader)
    else:
        loaded, reason = landing.whole_diff(reader.line('repo'), reader.line('integration.base'), reader.line('accepted.integration'))
    reviews, published = [], _published(reader)
    if published is not None and _published_outdated(reader, _tasks(reader)) is False:
        # `final-review-<e>-<p>`, or the `final-review` of an `integrate-<e>-<p>`.
        folder, name = os.path.split(published)
        ctx = _diff_final(reader, os.path.basename(folder) if name == 'final-review' else name)
        if ctx is not None:
            summary = ctx['summary']
            reviews = [_diff_review('final', None, None, summary['spec'], summary['verdict'], ctx['dir'] + '/qa.last', [],
                                    summary['execution'])]
    key = run_key(reader.path)
    origin = dict(kind='run', id=key, which=None, execution=None, attempt=None, file=None)
    return _diff_detail(reader, key, origin, [], loaded, reason, reviews)


def _whole_diff_of_all(reader):
    """landing.whole_diff of a run in several repositories, each file with its repository's name in front, as a final review
    reads them, and `repo`."""
    parts, reason = [], 'no task has merged yet'
    for place in reader.places:
        if not _landed_at(reader, place)[0]:
            continue
        loaded, why = landing.whole_diff(place.path, reader.line(place.home + 'integration.base'),
                                         reader.line(place.home + 'accepted.integration'))
        if loaded is None:
            reason = f'{place.name}: {why}'
        else:
            parts.append((place.name, loaded))
    if not parts:
        return None, reason

    def named(name, file):
        return dict(file, repo=name, **{key: f'{name}/{file[key]}' for key in ('old', 'new') if file[key]})
    return dict(bytes=sum(loaded['bytes'] for _name, loaded in parts), truncated=any(loaded['truncated'] for _name, loaded in parts),
                files=[named(name, file) for name, loaded in parts for file in loaded['files']]), None


# --- findings: every review's findings of a run, for the stage's marks ---------------------

def _finding_id(review, index):
    """A Finding's id: its review's execution (its kind when it has none) and its place in that reply."""
    return f"{review['execution'] or review['kind']}:{index}"


def _findings_of(reader, review):
    listed = executions.listed(reader, review['last'], review['why']) if review['last'] else None
    return [dict(id=_finding_id(review, index), severity=item['severity'], status=item['status'],
                 location=item['location'], summary=item['summary'], facts=item['facts'])
            for index, item in enumerate(listed or [])]


def run_findings(path, source='plan'):
    """RunFindings: each review's Findings, without their text, by task and by final review; None if no run."""
    reader = _Read(path)
    kind = _kind(reader.path)
    if kind is None:
        return None
    keys = ('kind', 'execution', 'attempt', 'spec', 'verdict')
    if kind == 'solo':
        rows, task_ids, merges, accepted = None, ['solo'], [], None
    else:
        rows = _tasks(reader)
        task_ids, merges, accepted = [task['id'] for task in rows], _merge_pairs(rows), _accepted_now(reader)
    tasks = []
    for task_id in task_ids:
        ctx = _diff_task(reader, task_id, rows)
        reviews = [dict({key: review[key] for key in keys}, findings=found)
                   for review in (ctx['reviews'] if ctx else []) for found in [_findings_of(reader, review)] if found]
        if reviews:
            tasks.append(dict(id=task_id, reviews=reviews))
            if reader.places:       # whose files the findings of its reviews name
                tasks[-1]['repo'] = _place_of(reader, task_id).name
    finals = []
    if kind == 'plan':
        items, published = executions.review_dirs(reader)[0], _published(reader)
        for index, item in enumerate(items[:_MAX_REVIEWS]):
            summary = _final_review(reader, item, index == 0, published)[0]
            _stamp_review(summary, accepted, merges)
            # the same review final_review_diff pins, so a Finding's id opens it there
            review = _diff_review('final', None, None, summary['spec'], summary['verdict'], item[3] + '/qa.last', [],
                                  summary['execution'])
            found = _findings_of(reader, review)
            if found:
                finals.append(dict(name=item[0], execution=summary['execution'], spec=summary['spec'],
                                   verdict=summary['verdict'], outdated=summary['outdated'],
                                   merged_since=summary['merged_since'], findings=found))
    return dict(run=run_key(reader.path), available=findings.available(), tasks=tasks, final_reviews=finals,
                truncated=reader.truncated, warnings=reader.warnings)


# --- files: who planned, changed, drifted into or conflicted on each file --------------------

_MAX_FILES, _MAX_TASKS, _MAX_OVERLAPS = 2000, 300, 5000


def _lines(reader, name):
    return [line.strip() for line in (reader.text(name) or '').splitlines() if line.strip()]


def _scope(path):
    return posixpath.normpath(path.replace('\\', '/'))


def _covers(scope, path):
    return path == scope or path.startswith(scope + '/')


def _overlap(left, right):
    """forge-schedule.py's overlap(): equal, one a dir prefix of the other, or either `.`."""
    return any(x == '.' or y == '.' or _covers(x, y) or _covers(y, x) for x in left for y in right)


def _spelled(repo):
    """What puts a repository's name in front of its paths; a task that plans all of it plans the folder of that name."""
    return (lambda paths: [repo if path == '.' else f'{repo}/{path}' for path in paths]) if repo else lambda paths: paths


def files_detail(path, source='plan'):
    """Files of a run: which tasks planned, touched, drifted into or conflicted on each one."""
    reader = _Read(path)
    kind = _kind(reader.path)
    if kind is None:
        return None
    truncated, rows, wave_map, deferrals = False, [], {}, []
    if kind == 'solo':
        attempts = _history(reader, 'attempts.tsv')
        status = _solo_status(reader)
        rows.append((dict(id='solo', status=status, files=[]), '', _solo_execs(reader, status, attempts)))
        wave_map = {'solo': 1}
    else:
        tasks = _tasks(reader)
        if len(tasks) > _MAX_TASKS:
            tasks, truncated = tasks[:_MAX_TASKS], True
        wave_map = _waves(reader)[1]
        for task in tasks:
            task['attempts'], task['attempt'] = _attempt_state(reader, f'tasks/{task["id"]}')
            rows.append((task, f'tasks/{task["id"]}', _task_execs(reader, task)))
        deferrals = _lines(reader, 'deferrals.txt')
    entries, raw = [], {}
    for task, base, execs in rows:
        # A task names the files of its own repository: in a run of several, that one's name stands in front of each here.
        spelled = _spelled(task.get('repo'))
        attempts = []
        for item in execs:
            if item['role'] == 'qa' and not item['shadow']:
                prompt = _first(reader, _prompts(item, base))
                paths = diffs.touched_of(reader, prompt, fence=True) if prompt else None
                if paths is not None:
                    attempts.append(dict(attempt=item['attempt'], execution=item['id'], files=spelled(paths)))
        planned = [_scope(entry) for entry in task['files']]
        raw[task['id']] = task['files']
        entry = dict(id=task['id'], wave=wave_map.get(task['id']), status=task['status'], planned=spelled(planned),
                     planned_all='.' in planned, attempts=attempts,
                     current=spelled(diffs.touched_of(reader, posixpath.join(base, 'changes.diff')) or []),
                     drift=spelled(_lines(reader, base + '/drift.txt')) if base else [],
                     conflicts=spelled(_lines(reader, base + '/conflict.files')) if base else [])
        if 'repo' in task:
            entry['repo'] = task['repo']
        if kind == 'solo':
            entry['existing'] = diffs.touched_of(reader, 'existing.diff') or []
        entries.append(entry)
    files, touched = {}, {}

    def add(path):
        if path not in files:
            if len(files) >= _MAX_FILES:
                return None
            files[path] = dict(path=path, dir=posixpath.dirname(path), planned_by=[], touched_by=[], drift_by=[],
                               conflict_by=[])
        return files[path]
    for entry in entries:
        touched[entry['id']] = set(entry['current']).union(*(item['files'] for item in entry['attempts']))
        for field, paths in (('touched_by', sorted(touched[entry['id']])), ('drift_by', entry['drift']),
                             ('conflict_by', entry['conflicts'])):
            for name in paths:
                item = add(name)
                truncated = truncated or item is None
                if item is not None and entry['id'] not in item[field]:
                    item[field].append(entry['id'])
    dirs = {}
    for entry in entries:
        for scope, given in zip(entry['planned'], raw[entry['id']]):
            if scope == '.':
                continue
            # A planned entry is a dir when it says so or holds a file the run changed.
            if given.endswith('/') or _scope(given) == '.' or (scope not in files and any(_covers(scope, name) for name in files)):
                planners = dirs.setdefault(scope + '/', [])
                if entry['id'] not in planners:
                    planners.append(entry['id'])
            elif add(scope) is None:
                truncated = True
    for item in files.values():
        item['planned_by'] = [entry['id'] for entry in entries
                              if any(scope != '.' and _covers(scope, item['path']) for scope in entry['planned'])]
    overlaps = []
    for i, left in enumerate(entries):
        for right in entries[i + 1:]:
            planned = _overlap(left['planned'], right['planned'])
            shared = sorted(touched[left['id']] & touched[right['id']])
            if planned or shared:
                if len(overlaps) >= _MAX_OVERLAPS:
                    truncated = True
                    break
                overlaps.append(dict(a=left['id'], b=right['id'], planned=planned, touched=shared,
                                     same_wave=left['wave'] is not None and left['wave'] == right['wave']))
    return dict(run=run_key(reader.path), files=[files[name] for name in sorted(files)],
                planned_dirs=[dict(path=name, planned_by=dirs[name]) for name in sorted(dirs)], tasks=entries,
                overlaps=overlaps, deferrals=deferrals, truncated=truncated, warnings=reader.warnings)


# --- verification logs by path ---------------------------------------------------------------

LANE_NAME = re.compile(r'[A-Za-z0-9][A-Za-z0-9_-]{0,63}')
LOG_TAIL = 65536               # the tail a log endpoint serves
LOG_SCAN_MAX = 64 << 20        # what is read to number lines or reach a line range
LOG_LINES = 400                # lines in one range
LOG_LINE_MAX = 4000            # characters kept of one line in a range


def _log_name(lane, k, retry=False):
    if retry:
        return 'verification.retry.log'
    if lane is None:
        return 'verification.log'
    return f'verification.lane.{lane}.log' if k is None else f'verification.lane.{lane}.run-{k}.log'


def _open_log(path, name):
    """The open log and its stat, or None: a missing file, a symlink, anything not regular."""
    try:
        fd = forge_posix.open_nofollow(
            os.path.join(os.path.realpath(path), name),
            os.O_RDONLY | forge_posix.O_NOFOLLOW | forge_posix.O_NONBLOCK,
        )
    except OSError:
        return None
    try:
        info = os.fstat(fd)
        if stat.S_ISREG(info.st_mode):
            return os.fdopen(fd, 'rb'), info
    except OSError:
        pass
    os.close(fd)
    return None


def _newlines(stream, end):
    """How many newlines the first `end` bytes hold, or None past LOG_SCAN_MAX."""
    if end > LOG_SCAN_MAX:
        return None
    stream.seek(0)
    count = 0
    while end > 0:
        chunk = stream.read(min(1 << 20, end))
        if not chunk:
            break
        count += chunk.count(b'\n')
        end -= len(chunk)
    return count


def _log_tail(stream, info, name):
    offset = max(0, info.st_size - LOG_TAIL)
    stream.seek(offset)
    raw = stream.read(LOG_TAIL)
    if offset:
        # Start on a line: drop the line the cut went through, or at least a split character.
        cut = raw.find(b'\n')
        skip = cut + 1 if cut >= 0 else 0
        if cut < 0:
            while skip < min(3, len(raw)) and raw[skip] & 0xC0 == 0x80:
                skip += 1
        raw, offset = raw[skip:], offset + skip
    before = _newlines(stream, offset)
    return dict(name=name, size=info.st_size, mtime=float(info.st_mtime), tail=raw.decode('utf-8', 'replace'),
                tail_first_line=None if before is None else before + 1, truncated=offset > 0)


def _log_range(stream, info, name, first):
    """LOG_LINES lines from line `first`: (lines, whether more follow or a line or the read was cut)."""
    lines, number, read, cut = [], 1, 0, False
    while read < LOG_SCAN_MAX:
        part = stream.readline(LOG_LINE_MAX * 4)
        if not part:
            return dict(name=name, size=info.st_size, first_line=first, lines=lines, truncated=cut)
        read += len(part)
        line, long = part, False
        while not part.endswith(b'\n') and len(part) == LOG_LINE_MAX * 4 and read < LOG_SCAN_MAX:
            part, long = stream.readline(LOG_LINE_MAX * 4), True
            read += len(part)
        if number >= first:
            if len(lines) == LOG_LINES:
                return dict(name=name, size=info.st_size, first_line=first, lines=lines, truncated=True)
            text = line.rstrip(b'\n').rstrip(b'\r').decode('utf-8', 'replace')
            if long or len(text) > LOG_LINE_MAX:
                text, cut = text[:LOG_LINE_MAX].rstrip('\ufffd') + '…', True
            lines.append(text)
        number += 1
    return dict(name=name, size=info.st_size, first_line=first, lines=lines, truncated=True)


def verification_log(path, lane=None, k=None, first=None, retry=False, within=None, repo=None, source='plan'):
    """The run's own verification log (with `retry`, its rerun's), a lane's or one run of a lane's, or that of a try to
    take the run in (`within`, its folder), and of a run in several repositories that of one of them (`repo`, its name):
    its last 64 KB from a line start, with that line's number, or LOG_LINES lines from line `first`.
    None (a 404) for a solo run, a name no lane can have, and a log that is missing, a symlink or
    not a regular file."""
    if _kind(path) != 'plan' or (lane is not None and not LANE_NAME.fullmatch(lane)):
        return None
    if (k is not None and (lane is None or k < 1)) or (first is not None and first < 1) or (retry and lane is not None):
        return None
    name = _log_name(lane, k, retry)
    folder = os.path.realpath(path)
    if repo:
        within = os.path.join(within or '', forge_repos.FOLDER, repo)
    if within:
        folder = os.path.join(folder, within)
        if os.path.realpath(folder) != folder:      # it leads elsewhere
            return None
    opened = _open_log(folder, name)
    if opened is None:
        return None
    stream, info = opened
    with stream:
        return _log_tail(stream, info, name) if first is None else _log_range(stream, info, name, first)


def batch(found):
    """The runs among `found` ((path, source) pairs of discover) as [(path, source, entry)], and
    {run dir: identity} for them. An entry is (run dir, repo text, kind), what repos.resolve takes.

    One repos.resolve call over the whole batch, so the base-commit step sees every known root; a
    run resolved on its own could miss its root.
    """
    listed = []
    for path, source in found:
        entry = _entry(path)
        if entry:
            listed.append((path, source, entry))
    return listed, repos.resolve([entry for _path, _source, entry in listed])


def _entry(path):
    """What repos.resolve takes of one of discover()'s runs, or None when it is no run (any more)."""
    kind = _kind(path)
    return (os.fspath(path), _Read(path, resolved=True).folder('repo'), kind) if kind else None


def summaries(found):
    """[(path, source, RunSummary, identity)] of the runs among `found` ((path, source) pairs of discover)."""
    listed = []
    for path, source in found:
        summary = _summarize(os.fspath(path), source)
        # A run dir that went away since it was found has no task table to say it is one.
        if summary['task_count'] or _kind(path):
            listed.append((path, source, summary))
    identities = repos.resolve([(summary['path'], summary['repo'], summary['kind']) for _path, _source, summary in listed])
    return [(path, source, summary, identities[summary['path']]) for path, source, summary in listed]


def repo_root(identity, repo):
    """A run's grouping key: its identity's root, or its repo text when nothing better is known."""
    return identity['root'] or repo


def _with_repo(result, identity):
    """A run summary or detail with its repository fields: repo_root (the grouping key), repo_worktree
    (the checkout it started in, null when that is the root) and repo_branch (null when unknown). Of a run in several
    repositories they are the first one's, and each of its `repos` has them as root, worktree and branch."""
    result.update(repo_root=repo_root(identity, result['repo']), repo_worktree=identity['worktree'],
                  repo_branch=identity['branch'])
    if 'repos' in result:
        homes = [(os.path.join(result['path'], forge_repos.FOLDER, item['name']), item['path'], 'plan') for item in result['repos'][1:]]
        known = repos.resolve(homes)
        result['repos'] = [dict(item, root=repo_root(found, item['path']), worktree=found['worktree'], branch=found['branch'])
                           for item, found in zip(result['repos'], [identity, *(known[home] for home, _path, _kind in homes)])]
    return result


class Catalog:
    def __init__(self, plans=(), roots=(), registry=True, registry_dir=None):
        self.options = dict(plans=tuple(plans), roots=tuple(roots), registry=registry, registry_dir=registry_dir)
        self.give_way = lambda waiting: None    # a server puts its own here

    def runs(self):
        runs = [_with_repo(summary, identity) for _path, _source, summary, identity in summaries(discover(**self.options))]
        runs = sorted(runs, key=lambda item: item['updated'] if item['updated'] is not None else float('-inf'), reverse=True)
        _note_taken(runs)
        _note_followers(runs)
        return runs

    def keys(self):
        """The keys of every run the list shows, without summarizing any of them."""
        return {_key_of(path) for path, _source in discover(**self.options)}

    def _where(self, key, found=None):
        """(found, (path, source)) for the run with this key; the pair is None for an unknown key.

        A sub-plan (#153, the subtasks of a split task) is never listed: it is found under the listed
        plan it belongs to, with source `sub`, and only when no listed run has the key."""
        found = discover(**self.options) if found is None else found
        for path, source in found:
            if _key_of(path) == key:
                return found, (path, source)
        for path, _source in found:
            for sub in sub_plans(path):
                if run_key(sub) == key:
                    return found, (Path(os.path.realpath(sub)), 'sub')
        return found, None

    def _identified(self, key):
        """(found, path, source, identity) of the run with this key; None for an unknown one.

        A run that says itself which repository it is of needs no other run read. Any other is resolved in the same
        batch as the list, so the two agree."""
        found, where = self._where(key)
        entry = _entry(where[0]) if where is not None else None
        if entry is None:
            return None
        identity = repos.known(entry[0], entry[1])
        if identity is None:
            identity = batch(found + [where] if where[1] == 'sub' else found)[1].get(entry[0])
        return (found, *where, identity) if identity is not None else None

    def identity(self, key):
        """The identity of the run with this key, the one the list gives it; None for no such run."""
        known = self._identified(key)
        return known[3] if known is not None else None

    def _find(self, key, read, *args):
        _found, where = self._where(key)
        if where is None:
            return None
        path, source = where
        result = read(path, *args, source=source)
        return result if _kind(path) else None

    def _find_whole(self, key, read):
        """_find for what looks at every task of the run."""
        with self._whole(key):
            return self._find(key, read)

    @staticmethod
    def _whole(key):
        """One at a time for who reads all of a run: a page asks for the run, its findings and its files at the same
        moment, and so do the notes and another window. Python lets go of its lock at every file, so three such
        readers of 300 tasks get in each other's way for four times as long as they take one after the other."""
        return executions._CACHE.turn(('run', key))

    def locate(self, key):
        """(path, kind) of the run with this key, kind 'plan' or 'solo'; None for an unknown key.

        The only way a write finds a run dir: the client names a key, never a path."""
        _found, where = self._where(key)
        if where is None:
            return None
        kind = _kind(where[0])
        return (str(where[0]), kind) if kind else None

    def get(self, key):
        known = self._identified(key)
        if known is None:
            return None
        found, path, source, identity = known
        with self._whole(key):
            result = _with_repo(detail(path, source=source), identity)
        result['followed_by'] = _followers(found, result['path'])
        _note_taken([result])
        if result['followed_by'] and 'landed' not in result:
            _note_landed_after(found, result)
        return result

    def task(self, key, task_id):
        return self._find(key, task_detail, task_id)

    def screenshot(self, key, task_id, name):
        """The bytes of a task's captured PNG (#267), or None."""
        _found, where = self._where(key)
        return None if where is None else screenshot_file(where[0], task_id, name, source=where[1])

    def capture(self, key, task_id, folder, name):
        """(bytes, content type) of a task's review capture, reference image or requested capture (#272), or None."""
        _found, where = self._where(key)
        return None if where is None else capture_file(where[0], task_id, folder, name, source=where[1])

    def review_capture(self, key, kind, ident, folder, name):
        """(bytes, content type) of what the review of a group or of the whole run saw, or None."""
        _found, where = self._where(key)
        return None if where is None else review_capture_file(where[0], kind, ident, folder, name, source=where[1])

    def group(self, key, gid):
        return self._find(key, group_detail, gid)

    def execution(self, key, name):
        return self._find(key, execution_detail, name)

    def final_review(self, key, name):
        return self._find(key, final_review_detail, name)

    def diff(self, key, task_id, which='current'):
        return self._find(key, task_diff, task_id, which)

    def execution_diff(self, key, name):
        return self._find(key, execution_diff, name)

    def transcript(self, key, name):
        return self._find(key, execution_transcript, name)

    def execution_checks(self, key, name):
        return self._find(key, execution_checks, name)

    def task_checks(self, key, task_id):
        return self._find(key, task_checks, task_id)

    def environment(self, key):
        return self._find_whole(key, run_environment)

    def final_review_diff(self, key, name):
        return self._find(key, final_review_diff, name)

    def landing(self, key):
        return self._find(key, run_landing)

    def chat(self, key, first=None):
        """The chat that started a run, from its message `first` on (origins.py); None for no such run."""
        found, where = self._where(key)
        if where is None:
            return None
        path = (_plans_above(where[0]) or [where[0]])[-1]       # the subtasks of a split task are part of its run
        run, origin = summarize(path, where[1]), forge_origin.read(path)
        if origin is None or (origin['kind'] == 'session' and 'session' not in origin):
            origin = dict(origins.looked_for(os.path.realpath(path), run['created'], run['repo'], origin) or {}, **(origin or {}))
        if not origin:
            return dict(kind='unknown')
        origin = dict(dict(found='noted'), **origin)
        if origin['kind'] == 'chat':
            folder = origin.pop('chat')
            return dict(origin, key=run_key(folder), there=_is_regular(os.path.join(folder, 'chat.json')))
        if origin['kind'] == 'hand':
            return origin
        # Of the other runs of the session those are marked in it too, whose origin says so.
        same = [(run['key'], origin.get('at') or run['created'])]
        if origin.get('session'):
            for _path, _source, other, _identity in summaries(found):
                its = other.get('origin') or {}
                if other['key'] != run['key'] and its.get('session') == origin['session']:
                    same.append((other['key'], its.get('at') or other['created']))
        return origins.talk_of(origin, same, first)

    def run_diff(self, key):
        return self._find(key, run_diff)

    def adoption(self, key, name):
        return self._find(key, adoption_detail, name)

    def adoption_diff(self, key, name):
        return self._find(key, adoption_diff, name)

    def files(self, key):
        return self._find_whole(key, files_detail)

    def findings(self, key):
        return self._find_whole(key, run_findings)

    def verification_log(self, key, lane=None, k=None, first=None, retry=False, within=None, repo=None):
        return self._find(key, verification_log, lane, k, first, retry, within, repo)

    def models(self):
        from forge_ui import models  # it reads runs through this module
        return models.collect(discover(**self.options), self.give_way)
