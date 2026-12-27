#!/usr/bin/env python3
"""forge ui open|status|stop: one shared, detached forge-ui server for every run.

`open` starts the server when none is running (or replaces one that runs old code) and
prints a link to the run; every later `open` reuses it. State lives in
`${XDG_STATE_HOME:-~/.local/state}/forge/ui`: `server.json` (what we started), `server.log`
and `lock` (serialises launchers). The server exits by itself after FORGE_UI_IDLE_S idle seconds.

FORGE_UI_READONLY=1 starts (or insists on) a server that answers no write. The mode is recorded
with the server, and a running server of the other mode is replaced like one running old code.

The server runs without the shell's FORGE_* variables, but the CLIs its writes call need the forge
configuration (control.CLI_ENV_NAMES): `open` writes those to `cli-env.json` (0600) for the server to
load, records them in server.json, and refuses (exit 5) to reuse a server started with other values.
"""
from __future__ import annotations

import argparse
import errno
import http.client
import json
import os
import re
import signal
import stat
import subprocess
import sys
import tempfile
import time
import webbrowser
from datetime import datetime, timezone
from pathlib import Path

SKILL = Path(__file__).resolve().parent.parent
# `-I` keeps the script's own directory off sys.path, so both are added by hand.
sys.path.insert(0, str(SKILL / 'scripts'))
sys.path.insert(0, str(SKILL / 'ui'))
import forge_flock as fcntl  # noqa: E402
import forge_posix  # noqa: E402
import forge_proc  # noqa: E402
import forge_sandbox  # noqa: E402

HOST = '127.0.0.1'
LISTENING = re.compile(r'^forge-ui on http://127\.0\.0\.1:(\d+)/', re.M)
DEFAULT_PORT = 8765
DEFAULT_IDLE_S = 14400
LOCK_WAIT_S = 10
START_WAIT_S = 5
STOP_WAIT_S = 2
BROWSER_WAIT_S = 2  # a browser command that hangs must not hold `open` past its budget
CLI_ENV_FILE = 'cli-env.json'


def state_dir() -> Path:
    base = os.environ.get('XDG_STATE_HOME') or str(Path.home() / '.local/state')
    return Path(base).expanduser() / 'forge/ui'


def _say(text):
    print(f'forge-ui: {text}', file=sys.stderr)


def _env_int(name, default):
    raw = os.environ.get(name, '')
    if not raw.strip():
        return default
    try:
        value = int(raw)
    except ValueError:
        value = -1
    if value < 0:
        raise ValueError(f'{name}={raw!r} is not a non-negative integer')
    return value


def pid_alive(pid) -> bool:
    return forge_proc.pid_alive(pid, min_pid=2)


def wait_dead(pid, seconds) -> bool:
    deadline = time.monotonic() + seconds
    while pid_alive(pid):
        if time.monotonic() >= deadline:
            return False
        time.sleep(0.05)
    return True


def health(port):
    """The /api/health answer of whatever listens on 127.0.0.1:port, or None."""
    if not isinstance(port, int) or isinstance(port, bool) or not 0 < port < 65536:
        return None
    conn = http.client.HTTPConnection(HOST, port, timeout=1)  # direct: no proxy handling
    try:
        conn.request('GET', '/api/health')
        response = conn.getresponse()
        if response.status != 200:
            return None
        data = json.loads(response.read(65536))
    except (OSError, ValueError, RecursionError, http.client.HTTPException):
        return None
    finally:
        conn.close()
    return data if isinstance(data, dict) else None


def open_regular(path, flags):
    """An fd on path, which must be a regular file; OSError otherwise.

    O_NONBLOCK: a FIFO or device planted at one of our paths must fail, never block.
    """
    fd = os.open(path, flags | forge_posix.O_NONBLOCK | forge_posix.O_CLOEXEC, 0o644)
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise OSError(errno.EINVAL, 'not a regular file', str(path))
    return fd


def read_state(state):
    """server.json as a dict, or None when it is missing, unreadable or not a JSON object."""
    try:
        with os.fdopen(open_regular(state / 'server.json', os.O_RDONLY), 'rb') as handle:
            data = json.loads(handle.read())
    except (OSError, ValueError, RecursionError):  # ValueError covers bad UTF-8 and bad JSON
        return None
    return data if isinstance(data, dict) else None


def write_state(state, data, name='server.json'):
    handle, temp = tempfile.mkstemp(prefix=name + '.', dir=str(state))  # mkstemp makes it 0600
    try:
        with os.fdopen(handle, 'w') as out:
            json.dump(data, out, indent=1, sort_keys=True)
            out.write('\n')
        forge_posix.replace(temp, state / name)
    except BaseException:
        try:
            os.unlink(temp)
        except OSError:
            pass
        raise


def confirmed(recorded):
    """The health answer if the recorded server is alive and is a forge-ui with that pid."""
    # From the sandbox of an agent the pid says nothing, for the list of processes is another one; the address may still answer.
    if not recorded or not (pid_alive(recorded.get('pid')) or forge_sandbox.agents()):
        return None
    answer = health(recorded.get('port'))
    if answer and answer.get('app') == 'forge-ui' and answer.get('pid') == recorded['pid']:
        return answer
    return None


class Lock:
    """An flock on <state>/lock, so concurrent launchers see one server."""

    def __init__(self, state):
        self.path = state / 'lock'
        self.handle = None

    def __enter__(self):
        self.handle = open_regular(self.path, os.O_WRONLY | os.O_CREAT)
        deadline = time.monotonic() + LOCK_WAIT_S
        while True:
            try:
                fcntl.flock(self.handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                return self
            except OSError as exc:
                busy = exc.errno in (errno.EWOULDBLOCK, errno.EAGAIN)
                if busy and time.monotonic() < deadline:
                    time.sleep(0.05)
                    continue
                os.close(self.handle)
                if busy:
                    raise TimeoutError(errno.ETIMEDOUT, 'another forge ui is holding it', str(self.path)) from None
                raise OSError(exc.errno, exc.strerror, str(self.path)) from None  # flock names no file

    def __exit__(self, *exc):
        os.close(self.handle)  # closing releases the lock


def terminate(pid) -> bool:
    """SIGTERM a pid that health has confirmed; True once it is gone."""
    try:
        os.kill(pid, signal.SIGTERM)
    except ProcessLookupError:
        return True
    except PermissionError:
        return False
    return wait_dead(pid, STOP_WAIT_S)


def not_from_sandbox(command) -> bool:
    """Say that a command does not work in the sandbox that an agent runs its commands in. A server that starts in there ends with
    the command, no browser opens, and its record takes the place of the one of a server that is open outside."""
    sandbox = forge_sandbox.agents()
    if sandbox:
        _say(f'error: `forge ui {command}` does not work in {sandbox}. Run it outside of the sandbox.')
    return sandbox is not None


def read_only_wanted() -> bool:
    """FORGE_UI_READONLY, or `forge setup` answered ui_controls off."""
    if os.environ.get('FORGE_UI_READONLY', '').strip().lower() in ('1', 'true', 'yes', 'on'):
        return True
    try:
        import forge_prefs
    except ImportError:
        return False
    return forge_prefs.get('ui_controls') == 'off'


def is_read_only(answer) -> bool:
    """Whether a live /api/health answer is a read-only server (a server too old to say is one)."""
    return answer.get('controls') is not True


def _spawn(state, port, registry, idle, read_only=False, cli_env=None):
    """Start the server; returns (process, port) or (None, error text)."""
    log = state / 'server.log'
    env = {k: v for k, v in os.environ.items() if not k.startswith('FORGE_')}
    # The forge configuration goes to the server's CLIs only, through a file: never into its own environment.
    write_state(state, cli_env or {}, CLI_ENV_FILE)
    command = [sys.executable, '-X', 'utf8', '-I', str(Path(__file__).resolve()), '_serve', '--cli-env', str(state / CLI_ENV_FILE),
               '--port', str(port), '--quiet', '--registry-dir', registry, '--idle-exit', str(idle)]
    if read_only:  # the server's environment has no FORGE_* variables, so the mode goes as a flag
        command.append('--read-only')
    with os.fdopen(open_regular(log, os.O_WRONLY | os.O_CREAT | os.O_TRUNC), 'w') as out:
        proc = subprocess.Popen(command, cwd=str(state), stdin=subprocess.DEVNULL, stdout=out, stderr=out,
                                close_fds=True, env=env, **forge_proc.popen_group_kwargs(detached=True))
    deadline = time.monotonic() + START_WAIT_S
    while time.monotonic() < deadline:
        try:
            match = LISTENING.search(log.read_text(errors='replace'))
        except OSError:
            match = None
        if match:
            return proc, int(match.group(1))
        if proc.poll() is not None:
            return None, proc.returncode
        time.sleep(0.05)
    proc.terminate()
    return None, None


def start_server(state, port, registry, idle, read_only=False, cli_env=None):
    """Spawn a server, falling back once to a free port when the preferred one is taken."""
    proc, result = _spawn(state, port, registry, idle, read_only, cli_env)
    if proc is None and result == 2 and port != 0:
        proc, result = _spawn(state, 0, registry, idle, read_only, cli_env)
    if proc is None:
        return None
    return {'pid': proc.pid, 'port': result}


def gui_available() -> bool:
    if sys.platform == 'darwin':
        return True
    return any(os.environ.get(name) for name in ('DISPLAY', 'WAYLAND_DISPLAY', 'BROWSER'))


def browser_wanted(args) -> bool:
    if args.no_browser or os.environ.get('FORGE_UI_BROWSER', '').strip().lower() in ('off', '0', 'false', 'no'):
        return False
    return gui_available()


def launch_browser(url):
    """Open url from a detached helper, waiting at most BROWSER_WAIT_S for it.

    The helper's output goes to /dev/null: a browser command that blocks must not keep the
    pipes of whoever captures our output open after we return.
    """
    command = [sys.executable, '-X', 'utf8', '-I', str(Path(__file__).resolve()), '_browse', url]
    try:
        proc = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, close_fds=True,
                                **forge_proc.popen_group_kwargs(detached=True))
        proc.wait(BROWSER_WAIT_S)
    except subprocess.TimeoutExpired:
        pass  # still starting its browser: leave it
    except OSError:  # a missing browser must not fail the run
        pass


def browse(url):
    try:
        webbrowser.open(url)
    except Exception:
        return 1
    return 0


def config_change(recorded, current):
    """How the running server's forge configuration differs from this shell's, as text; '' when it does not."""
    recorded = recorded if isinstance(recorded, dict) else {}  # a record without one has none
    names = sorted(name for name in set(recorded) | set(current) if recorded.get(name) != current.get(name))
    return '; '.join(f'{name} is {current.get(name, "unset")} here, {recorded.get(name, "unset")} in the server'
                     for name in names)


def run_info(directory):
    """(repo, None) for a run dir, or (None, why not). Never raises and never blocks."""
    marker = directory / 'repo'
    try:
        plan = (directory / 'tasks.tsv').is_file()
        solo = (directory / 'prompt.md').is_file() and marker.is_file()
        if not (plan or solo):
            return None, 'not a forge run (no tasks.tsv, and no prompt.md with repo)'
        # a FIFO or a device named `repo` would block the read: only a regular file is read
        if not stat.S_ISREG(os.stat(marker).st_mode):
            return None, f'{marker} is not a regular file'
        # only the first line names the repo, as in forge_registry._repo_of (the runners register
        # the same run dir under that line; anything after it must not change where it lands)
        lines = marker.read_text().splitlines()
        repo = lines[0].strip() if lines else ''
    except (OSError, ValueError) as exc:  # ValueError: not decodable text
        return None, f'cannot read {marker}: {getattr(exc, "strerror", None) or exc}'
    if not repo:
        return None, f'{marker} is empty'
    if '\x00' in repo:  # readable text, but no path can hold it
        return None, f'{marker} does not hold a path (it contains a NUL byte)'
    return repo, None


def cmd_open(args):
    import forge_registry
    from forge_ui import __version__, build_id
    from forge_ui.control import cli_env_from
    from forge_ui.reader import run_key

    try:
        port = args.port if args.port is not None else _env_int('FORGE_UI_PORT', DEFAULT_PORT)
        idle = _env_int('FORGE_UI_IDLE_S', DEFAULT_IDLE_S)
    except ValueError as exc:
        _say(f'error: {exc}')
        return 2
    if not 0 <= port <= 65535:
        _say(f'error: port {port} is out of range (0-65535)')
        return 2
    if not_from_sandbox('open'):
        return 4

    key = None
    if args.dir:
        directory = Path(os.path.realpath(args.dir))
        repo, why = run_info(directory)
        if why:
            _say(f'error: {directory}: {why}')
            return 3
        forge_registry.register_run_dir(Path(repo), directory)
        key = run_key(directory)

    state = state_dir()
    log = state / 'server.log'
    registry = str(forge_registry.registry_dir())
    read_only = read_only_wanted()
    cli_env = cli_env_from(os.environ)
    spawned = None
    # Any OSError below is state we cannot use (state dir, lock, server.log, server.json) or a
    # spawn that failed: exit 4. An unreadable or invalid server.json is not one: it means no server.
    try:
        build = build_id()
        state.mkdir(parents=True, exist_ok=True)
        with Lock(state):
            server = read_state(state)
            answer = confirmed(server) if server else None
            if answer:
                # the record and the live answer must both name this code and the mode asked for
                if (server.get('build') == build and answer.get('build') == build and server.get('registry') == registry
                        and bool(server.get('read_only')) == read_only and is_read_only(answer) == read_only):
                    # Reused, its CLIs would run with another registry and dataset. A server that takes
                    # writes may be in the middle of one, which a restart could cut off: say so instead,
                    # and how to restart it. A read-only one has none to cut off: replace it.
                    change = config_change(server.get('cli_env'), cli_env)
                    if change and read_only:
                        terminate(server['pid'])
                        server = None
                    elif change:
                        _say(f'error: the running forge-ui (pid {server["pid"]}) has another forge configuration '
                             f'for its CLIs: {change}. Run `forge ui stop`, then open again.')
                        return 5
                else:
                    terminate(server['pid'])
                    server = None
            else:
                server = None  # dead, or a pid that is not our forge-ui: never signal it
            if server is None:
                spawned = start_server(state, port, registry, idle, read_only, cli_env)
                if spawned is None:
                    _say(f'error: the server did not start; see {log}')
                    return 4
                server = dict(spawned, version=__version__, build=build, registry=registry, log=str(log), read_only=read_only,
                              cli_env=cli_env, started=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), opened=[])
            opened = server.get('opened')
            opened = opened if isinstance(opened, list) else []
            mark = key or ''
            # a key counts as opened only when a browser is really launched for it
            wanted = browser_wanted(args)
            first = mark not in opened and wanted
            again = mark in opened and wanted  # say so, or a repeated `open` looks like it did nothing
            if first:
                opened.append(mark)
            server['opened'] = opened
            write_state(state, server)
    except OSError as exc:  # TimeoutError (the lock) included
        if spawned:
            terminate(spawned['pid'])  # our own child, but unrecorded: no later command could find it
        hint = f'; see {log}' if os.path.isfile(log) else ''
        _say(f'error: cannot use {exc.filename or state}: {exc.strerror or exc}{hint}')
        return 4

    url = f'http://{HOST}:{server["port"]}/'
    if key:
        url += f'#/runs/{key}'
    print(f'forge-ui: {url}')
    if first:
        launch_browser(url)
    elif again:
        _say('a browser tab was already opened for this link, so no new one was opened; use the link above')
    return 0


def cmd_status(args):
    server = read_state(state_dir())
    answer = confirmed(server)
    if not answer:
        sandbox = forge_sandbox.agents() if server else None  # it may run all the same
        if args.json:
            print(json.dumps({'running': False, **({'sandbox': sandbox} if sandbox else {})}))
        elif sandbox:
            print(f'forge-ui: cannot be reached from {sandbox}; `forge ui status` outside of it tells whether it runs')
        else:
            print('forge-ui: not running')
        return 1
    info = {'running': True, 'pid': server['pid'], 'port': server['port'],
            'url': f'http://{HOST}:{server["port"]}/', 'version': answer.get('version'),
            'build': answer.get('build'), 'started': server.get('started'), 'log': server.get('log'),
            'read_only': is_read_only(answer)}
    if args.json:
        print(json.dumps(info, sort_keys=True))
    else:
        mode = 'read-only' if info['read_only'] else 'read-write'
        print(f'forge-ui: running at {info["url"]} (pid {info["pid"]}, started {info["started"]}, {mode})')
    return 0


def cmd_stop(args):
    state = state_dir()
    if not os.path.isdir(state):  # unlike Path.is_dir, never raises
        print('forge-ui: not running')
        return 0
    if read_state(state) and not_from_sandbox('stop'):
        return 4
    try:
        with Lock(state):
            server = read_state(state)
            if server and confirmed(server):
                if terminate(server['pid']):
                    print('forge-ui: stopped')
                else:
                    _say(f'warning: pid {server["pid"]} did not exit within {STOP_WAIT_S}s')
                    return 0
            else:
                print('forge-ui: not running')
                if server and pid_alive(server.get('pid')):
                    return 0  # a live pid health could not vouch for: leave it and its record alone
            try:
                (state / 'server.json').unlink()
            except OSError:
                pass
    except OSError as exc:  # the lock, TimeoutError included: exit 0 either way
        _say(f'warning: cannot use {exc.filename or state}: {exc.strerror or exc}')
    return 0


def load_cli_env(path):
    """The forge configuration `_spawn` wrote for the server's CLIs; OSError or ValueError otherwise."""
    from forge_ui import control
    with os.fdopen(open_regular(path, os.O_RDONLY), 'rb') as handle:
        return control.check_cli_env(json.loads(handle.read()))


def serve(argv):
    from forge_ui import control
    from forge_ui.__main__ import main
    if argv[:1] == ['--cli-env']:
        if len(argv) < 2:
            _say('error: --cli-env needs a file')
            return 1  # not 2: start_server reads 2 as a taken port
        try:
            control.cli_env = load_cli_env(argv[1])
        except (OSError, ValueError, RecursionError) as exc:
            _say(f'error: cannot load the CLI configuration {argv[1]}: {getattr(exc, "strerror", None) or exc}')
            return 1
        argv = argv[2:]
    return main(argv)


def build_parser():
    parser = argparse.ArgumentParser(prog='forge ui', description='Open runs in the shared forge-ui server.')
    sub = parser.add_subparsers(dest='command', required=True)
    opened = sub.add_parser('open', help='start or reuse the server and open a run')
    opened.add_argument('dir', nargs='?', metavar='DIR', help='a run dir (plan or solo); omit to open the run list')
    opened.add_argument('--no-browser', action='store_true', help='print the link without opening it')
    opened.add_argument('--port', type=int, metavar='N', help='preferred port (default FORGE_UI_PORT or 8765)')
    status = sub.add_parser('status', help='exit 0 when the server is running, 1 when not')
    status.add_argument('--json', action='store_true')
    sub.add_parser('stop', help='stop the server')
    return parser


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    if argv and argv[0] == '_serve':
        return serve(argv[1:])
    if len(argv) == 2 and argv[0] == '_browse':
        return browse(argv[1])
    args = build_parser().parse_args(argv)  # a usage error exits 2
    return {'open': cmd_open, 'status': cmd_status, 'stop': cmd_stop}[args.command](args)


if __name__ == '__main__':
    sys.exit(main())
