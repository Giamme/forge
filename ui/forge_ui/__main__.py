"""Run the forge-ui server: python3 -m forge_ui."""
from __future__ import annotations

import argparse
import errno
import os
import re
import socket
import sys
import threading
import time
import webbrowser

from forge_ui import __version__, reader
from forge_ui.server import make_server


HOST = '127.0.0.1'  # deliberately not an option: the UI shows prompts and reviews from private repos
DEFAULT_PORT = 8765
# A token from the program that starts the server (the dashboard app): every request but /api/health must
# then carry it in X-Forge-UI-Token, reads too. Not an option, so it never shows in a process list.
TOKEN_ENV = 'FORGE_UI_TOKEN'
_TOKEN = re.compile(r'[A-Za-z0-9_-]{32,256}')


def _parser():
    parser = argparse.ArgumentParser(
        prog='python3 -m forge_ui',
        description='A small local UI for forge runs. Listens on 127.0.0.1 only. Its changes to a run go through the forge CLI.')
    parser.add_argument('--plan', action='append', default=[], metavar='DIR',
                        help='a plan dir to show (repeatable)')
    parser.add_argument('--root', action='append', default=[], metavar='DIR',
                        help='show every plan dir at depth 0-2 under DIR (repeatable)')
    parser.add_argument('--no-registry', action='store_true',
                        help="do not read forge's run registry")
    parser.add_argument('--registry-dir', metavar='DIR',
                        help='read the run registry from DIR instead of ~/.config/forge/runs')
    parser.add_argument('--port', type=int, default=DEFAULT_PORT,
                        help=f'port to listen on (default {DEFAULT_PORT}; 0 picks a free one)')
    parser.add_argument('--idle-exit', type=int, default=0, metavar='SECONDS',
                        help='exit after SECONDS with no request (default 0, which never exits)')
    parser.add_argument('--quiet', action='store_true', help='do not log requests')
    parser.add_argument('--read-only', action='store_true',
                        help='answer no write at all (also FORGE_UI_READONLY=1); the page shows no controls')
    parser.add_argument('--open', action='store_true', help='open the page in the browser once started')
    parser.add_argument('--version', action='version', version=f'forge-ui {__version__ or "unknown"}')
    return parser


def read_only_requested(flag, environ=None):
    """--read-only, or FORGE_UI_READONLY set to 1/true/yes/on."""
    value = (os.environ if environ is None else environ).get('FORGE_UI_READONLY', '')
    return bool(flag) or value.strip().lower() in ('1', 'true', 'yes', 'on')


def token_given(environ=None):
    """FORGE_UI_TOKEN, taken out of the environment so that nothing the server starts inherits it."""
    return (os.environ if environ is None else environ).pop(TOKEN_ENV, '').strip()


def _message(level, text):
    print(f'forge-ui: {level}: {text}', file=sys.stderr)


def _watch_idle(server, seconds, stop):
    # About once a second. shutdown() deadlocks unless serve_forever() is running in
    # another thread, so when main leaves that loop another way (Ctrl-C) it sets `stop`
    # and this thread must not call shutdown().
    # The idle seconds are these looks, not what the clock says: on Windows it goes on while the computer sleeps, and
    # after each night the server ended under the app that had it open.
    seen, idle = server.last_request, 0
    while not stop.wait(1):
        # The decision and the shutdown happen under the lock a request takes to be counted, so no request
        # can be admitted between "idle" and the stop: one that arrives meanwhile waits for the lock and
        # then reaches a server that is already stopping, like one that arrives just after the exit.
        # shutdown() only waits for serve_forever() to leave its loop, which never needs this lock.
        with server.busy_lock:
            idle = 0 if server.busy or server.last_request != seen else idle + 1
            seen = server.last_request
            if idle >= seconds:
                server.shutdown()
                return


def _port_taken(port):
    # Binding is not enough: SO_REUSEADDR lets a 127.0.0.1 bind succeed on macOS while another process
    # listens on 0.0.0.0 or [::] (dual-stack) at the same port, and the requests then go to whichever wins.
    # A probe connect reaches any of those listeners, so it is the check that matters.
    if port == 0:
        return False
    try:
        socket.create_connection((HOST, port), timeout=1).close()
    except socket.timeout:
        return True  # something accepted the SYN but does not answer: treat as taken
    except OSError:
        return False  # refused or unreachable: nothing is listening there
    return True


def main(argv=None):
    # A thread that reads files lets go of the interpreter at each one, and waits this long to have it back from one
    # that computes: at Python's 5 ms, two pages asked for at once took five times as long as one.
    sys.setswitchinterval(0.001)
    parser = _parser()
    try:
        args = parser.parse_args(argv)
    except SystemExit as exc:  # --version, --help and usage errors leave through argparse
        return exc.code or 0
    if not 0 <= args.port <= 65535:
        _message('error', f'port {args.port} is out of range (0-65535)')
        return 2
    if args.idle_exit < 0:
        _message('error', f'--idle-exit {args.idle_exit} is out of range (0 or more seconds)')
        return 2
    token = token_given()
    if token and not _TOKEN.fullmatch(token):
        _message('error', f'{TOKEN_ENV} must be 32 to 256 letters, digits, - or _')
        return 2

    for flag, paths in (('--plan', args.plan), ('--root', args.root)):
        for path in paths:
            if not os.path.exists(path):
                _message('warning', f'{flag} {path}: no such file or directory')

    in_use = f'port {args.port} is already in use; try --port with another number'
    if _port_taken(args.port):
        _message('error', in_use)
        return 2

    catalog = reader.Catalog(plans=args.plan, roots=args.root, registry=not args.no_registry,
                             registry_dir=args.registry_dir)
    try:
        server = make_server(catalog, HOST, args.port, quiet=args.quiet, read_only=read_only_requested(args.read_only),
                             token=token or None)
    except OSError as exc:
        if exc.errno == errno.EADDRINUSE:
            _message('error', in_use)
        else:
            _message('error', f'cannot listen on {HOST}:{args.port}: {exc.strerror or exc}')
        return 2

    url = f'http://{HOST}:{server.server_address[1]}/'
    stop = threading.Event()
    watcher = None
    try:
        # A program that starts the server waits for this line and gives up after a while, and to count the runs is to
        # read each of them: with thousands on a slow disk it gave up every time. Only a person is told the number.
        count = '' if token else f' ({len(catalog.runs())} runs)'
        print(f'forge-ui on {url}{count}', flush=True)
        if args.open:
            webbrowser.open(url)
        # The idle window starts once we are accepting requests, after discovery and this line.
        server.last_request = time.monotonic()
        if args.idle_exit > 0:
            watcher = threading.Thread(target=_watch_idle, args=(server, args.idle_exit, stop), daemon=True)
            watcher.start()
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stop.set()
        server.server_close()
        if watcher is not None:
            watcher.join(timeout=5)
    return 0


if __name__ == '__main__':
    sys.exit(main())
