#!/usr/bin/env python3
"""Build the dashboard app from this checkout: `forge dash build`.

The app is two Go programs and a web page: dash/bin/forge-dash, with the page built in, and
dash/bin/forge-dash-window, its desktop window. Building them needs Go and Node, which a machine that
runs forge may not have. This command looks for what the build needs and what the window needs to
run, says what is missing, and offers to get it, then builds:

  Go       `go` on PATH, 1.21 or later (when the app needs a newer one it fetches that by itself, from
           the Go module proxy), else the one forge keeps; else it offers the newest Go from go.dev
  Node     `node` 22 or later with npm on PATH, else the one forge keeps; else it offers the newest
           long-term-support Node from nodejs.org
  Linux    GTK 4 and WebKitGTK 6.0, which the desktop window shows the app with (not needed to build;
           without them the app opens in a Chrome window): it offers the system's package manager

Built on a terminal, the app is also put among the computer's programs, once, as `forge dash install`
does it (`forge dash icon`).

Go and Node go in forge's data home, <XDG_DATA_HOME, or ~/.local/share>/forge/toolchains, checked
against the SHA-256 their publisher gives, and nowhere else: nothing on PATH changes, and forge uses
them only to build the app. Nothing is downloaded or installed without a yes: a question on a terminal,
or --yes.

  forge dash build [--yes] [--check]

--check says what is there and what is missing, and changes nothing (exit 0 when the build can run).
FORGE_DASH_TOOLCHAINS names another place to fetch Go and Node from, laid out as go.dev/dl and
nodejs.org/dist are (<place>/go/... and <place>/node/...): an https:// URL or a local folder (the tests).
"""
from __future__ import annotations

import argparse
import ctypes.util
import hashlib
import hmac
import http.client
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import urllib.request
import zipfile

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_certs  # noqa: E402
import forge_reach  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
DASH = ROOT / 'dash'
GO_SITE = 'https://go.dev/dl'
NODE_SITE = 'https://nodejs.org/dist'
TIMEOUT_S = 60   # a read that waits longer than this is given up
CONNECT_S = 8    # one address that does not answer within this is passed over for the next
CHUNK = 1024 * 1024
MAX_ARCHIVE = 512 * 1024 * 1024
MAX_INDEX = 16 * 1024 * 1024
GO_AT_LEAST = (1, 21)  # the first Go that fetches the toolchain go.mod names
MAC_SDK = '26.6.0'     # the system the window says it was made for on a Mac (dash/Makefile says why)
NODE_AT_LEAST = 22     # dash/web/package.json's engines

_spec = importlib.util.spec_from_file_location('forge_dash_install', ROOT / 'scripts' / 'forge-dash-install.py')
INSTALL = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(INSTALL)


class Refused(Exception):
    """Why something was not done, in words for the person."""


# --- What is there ----------------------------------------------------------------------------------

def toolchains() -> Path:
    """Where forge keeps the Go and Node it fetched: <data home>/forge/toolchains."""
    return INSTALL.data_dir().parent / 'toolchains'


def exe(system: str, name: str) -> str:
    return name + ('.exe' if system == 'windows' else '')


def _run(argv: list[str], env: dict | None = None) -> str | None:
    try:
        result = subprocess.run(argv, capture_output=True, text=True, timeout=30, env=env)
    except (OSError, subprocess.SubprocessError):
        return None
    return result.stdout.strip() if result.returncode == 0 else None


def go_version(go: str) -> tuple[int, ...] | None:
    """The version of the Go at go, e.g. (1, 22, 2), from `go env GOVERSION`. GOTOOLCHAIN=local: the
    question is about this Go, not the one it would fetch."""
    env = dict(os.environ, GOTOOLCHAIN='local')
    out = _run([go, 'env', 'GOVERSION'], env)
    match = re.match(r'go(\d+)\.(\d+)(?:\.(\d+))?', out or '')
    return tuple(int(part or 0) for part in match.groups()) if match else None


def node_version(node: str) -> tuple[int, ...] | None:
    match = re.match(r'v(\d+)\.(\d+)\.(\d+)', _run([node, '--version']) or '')
    return tuple(int(part) for part in match.groups()) if match else None


def own_go(system: str) -> Path:
    return toolchains() / 'go' / 'bin' / exe(system, 'go')


def own_node_bin(system: str) -> Path:
    """The folder of node and npm in the Node forge keeps (Windows' zip has no bin folder)."""
    return toolchains() / 'node' if system == 'windows' else toolchains() / 'node' / 'bin'


def find_go(system: str) -> str | None:
    """A Go that can build the app: on PATH, else forge's own."""
    for go in (shutil.which('go'), str(own_go(system))):
        if go and os.path.isfile(go):
            version = go_version(go)
            if version and version[:2] >= GO_AT_LEAST:
                return go
    return None


def find_node(system: str) -> str | None:
    """The folder of a Node 22 or later that has npm: on PATH, else forge's own."""
    for node in (shutil.which('node'), str(own_node_bin(system) / exe(system, 'node'))):
        if node and os.path.isfile(node):
            folder = os.path.dirname(node)
            npm = shutil.which('npm', path=folder) or shutil.which('npm')
            version = node_version(node)
            if version and version[0] >= NODE_AT_LEAST and npm:
                return folder
    return None


WINDOW_LIBRARIES = {'gtk-4': 'libgtk-4.so.1', 'webkitgtk-6.0': 'libwebkitgtk-6.0.so.4'}

# The packages that carry them, by package manager (the window's own message names the same).
WINDOW_PACKAGES = {
    'apt-get': ['libgtk-4-1', 'libwebkitgtk-6.0-4'],
    'dnf': ['gtk4', 'webkitgtk6.0'],
    'pacman': ['gtk4', 'webkitgtk-6.0'],
    'zypper': ['libgtk-4-1', 'libwebkitgtk-6_0-4'],
}


def window_libraries_missing() -> list[str]:
    """The libraries the desktop window needs on Linux and this machine lacks."""
    listed = _run(['ldconfig', '-p']) or ''
    missing = []
    for short, soname in WINDOW_LIBRARIES.items():
        if soname not in listed and not ctypes.util.find_library(short):
            missing.append(soname)
    return missing


def package_manager() -> str | None:
    for manager in WINDOW_PACKAGES:
        if shutil.which(manager):
            return manager
    return None


def package_command(manager: str) -> list[str]:
    packages = WINDOW_PACKAGES[manager]
    command = {'apt-get': ['apt-get', 'install', '-y'], 'dnf': ['dnf', 'install', '-y'],
               'pacman': ['pacman', '-S', '--needed', '--noconfirm'], 'zypper': ['zypper', 'install', '-y']}[manager]
    sudo = [] if hasattr(os, 'geteuid') and os.geteuid() == 0 else ['sudo']
    return sudo + command + packages


# --- Fetching Go and Node -----------------------------------------------------------------------------

def place(kind: str) -> str:
    named = os.environ.get('FORGE_DASH_TOOLCHAINS')
    if named:
        return named.rstrip('/\\') + '/' + kind
    return GO_SITE if kind == 'go' else NODE_SITE


def dial(address, timeout=TIMEOUT_S, source_address=None, *_):
    """socket.create_connection, but each address gets CONNECT_S to answer and the addresses alternate
    between IPv6 and IPv4. go.dev and nodejs.org list four IPv6 addresses first: where IPv6 is routed but
    goes nowhere, Python's own way waited the whole read timeout on each, minutes before IPv4 was tried."""
    host, port = address
    if not isinstance(timeout, (int, float)):
        timeout = None  # socket's own default: no read limit
    infos = socket.getaddrinfo(host, port, 0, socket.SOCK_STREAM)
    first = [info for info in infos if info[0] == infos[0][0]]
    other = [info for info in infos if info[0] != infos[0][0]]
    ordered = [info for pair in zip(first, other) for info in pair]
    ordered += first[len(other):] + other[len(first):]
    error = None
    for family, kind, proto, _, at in ordered:
        sock = socket.socket(family, kind, proto)
        try:
            sock.settimeout(min(CONNECT_S, timeout) if timeout is not None else CONNECT_S)
            if source_address:
                sock.bind(source_address)
            sock.connect(at)
            sock.settimeout(timeout)
            return sock
        except OSError as failed:
            error = failed
            sock.close()
    raise error or OSError('%s has no address' % host)


class _Https(http.client.HTTPSConnection):
    _create_connection = staticmethod(dial)


class _HttpsHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_Https, req, context=self._context)


def _open(url: str):
    if re.match(r'^[A-Za-z][A-Za-z0-9+.-]*://', url):
        if not url.startswith('https://'):
            raise Refused('%s is not an https:// address or a folder' % url)
        opener = urllib.request.build_opener(_HttpsHandler(context=forge_certs.context()))  # a proxy from the environment still applies
        return opener.open(urllib.request.Request(url, headers={'User-Agent': 'forge-dash-build'}), timeout=TIMEOUT_S)
    return open(url, 'rb')


def _say(text: str) -> None:
    print('forge dash build: %s' % text, file=sys.stderr, flush=True)


def _took(seconds: float) -> str:
    seconds = int(seconds)
    return '%d s' % seconds if seconds < 60 else '%d min %02d s' % (seconds // 60, seconds % 60)


def _mb(size: float) -> str:
    return '%.1f' % (size / 1e6) if size < 10e6 else '%d' % round(size / 1e6)


class Status:
    """What one phase is doing, so a slow one never looks stuck. On a terminal: one line redrawn ten times
    a second, with a spinner, the time it has taken, and a bar or the last line of a program's output;
    when it ends, a tick (or a cross) and the time. Elsewhere (CI, a log): a line when it starts and one
    when it ends."""

    def __init__(self, label: str, step: str = '', stream=None):
        self.label, self.step = label, step
        self.stream = stream or sys.stderr
        self.live = bool(getattr(self.stream, 'isatty', lambda: False)()) and not os.environ.get('CI')
        # Windows' console fonts may lack the spinner's and the marks' glyphs: plain ones there.
        utf = 'utf' in (getattr(self.stream, 'encoding', '') or '').lower() and os.name != 'nt'
        self.frames = '\u280b\u2819\u2839\u2838\u283c\u2834\u2826\u2827\u2807\u280f' if utf else '-\\|/'
        self.marks = ('\u2713', '\u2717') if utf else ('ok', 'x')
        self.bar_full, self.bar_empty = ('\u2588', '\u2591') if utf else ('#', '.')
        self.detail = ''
        self.quarter = -1
        self.started = time.monotonic()
        self._stop = threading.Event()
        self._lock = threading.Lock()
        self._thread = None

    def _head(self) -> str:
        return ('[%s] ' % self.step if self.step else '') + self.label

    def __enter__(self):
        self.started = time.monotonic()
        if self.live:
            self._thread = threading.Thread(target=self._spin, daemon=True)
            self._thread.start()
        else:
            _say(self._head() + '...')
        return self

    def set(self, detail: str) -> None:
        self.detail = detail

    def bar(self, size: int, total: int) -> None:
        """A download's progress: a bar when its size is known, else how much has come."""
        if total:
            filled = min(20, size * 20 // total)
            self.detail = '%s%s %s of %s MB' % (self.bar_full * filled, self.bar_empty * (20 - filled), _mb(size), _mb(total))
            quarter = size * 4 // total
            if not self.live and 0 < quarter < 4 and quarter > self.quarter:
                self.quarter = quarter
                _say('%s: %s of %s MB' % (self.label, _mb(size), _mb(total)))
        else:
            self.detail = '%s MB' % _mb(size)

    def _line(self, mark: str) -> str:
        text = '%s %s \u00b7 %s' % (mark, self._head(), _took(time.monotonic() - self.started))
        if self.detail:
            text += ' \u00b7 ' + self.detail
        width = shutil.get_terminal_size((80, 20)).columns - 1
        return text[:width].ljust(width)

    def _spin(self) -> None:
        frame = 0
        while not self._stop.wait(0.1):
            with self._lock:
                self.stream.write('\r' + self._line(self.frames[frame % len(self.frames)]))
                self.stream.flush()
            frame += 1

    def __exit__(self, kind, value, traceback):
        took = _took(time.monotonic() - self.started)
        if self._thread:
            self._stop.set()
            self._thread.join()
            self.detail = ''
            line = self._line(self.marks[0 if kind is None else 1]).rstrip()
            self.stream.write('\r' + line.ljust(shutil.get_terminal_size((80, 20)).columns - 1) + '\n')
            self.stream.flush()
        else:
            _say('%s: %s (%s)' % (self._head(), 'done' if kind is None else 'failed', took))
        return False


def _read(url: str, limit: int = MAX_INDEX) -> bytes:
    try:
        with _open(url) as reply:
            data = reply.read(limit + 1)
    except Refused:
        raise
    except Exception as error:  # noqa: BLE001 - offline, a proxy's refusal: said in words
        raise Refused('%s could not be read: %s' % (url, forge_reach.words(url, error))) from None
    if len(data) > limit:
        raise Refused('%s is larger than it can be' % url)
    return data


GO_ARCH = {'amd64': 'amd64', 'arm64': 'arm64'}
NODE_OS = {'linux': 'linux', 'darwin': 'darwin', 'windows': 'win'}
NODE_ARCH = {'amd64': 'x64', 'arm64': 'arm64'}


def go_download(system: str, arch: str) -> dict:
    """The newest stable Go for this machine, from go.dev's list: {version, file, url, sha256, size}."""
    base = place('go')
    releases = json.loads(_read(base + '/?mode=json' if base.startswith('https://') else base + '/index.json'))
    for release in releases:
        if not release.get('stable'):
            continue
        for item in release.get('files', []):
            if item.get('os') == system and item.get('arch') == GO_ARCH.get(arch) and item.get('kind') == 'archive':
                name = item['filename']
                if '/' in name or '\\' in name or not re.fullmatch(r'[0-9a-f]{64}', item.get('sha256', '')):
                    raise Refused('go.dev lists %r, which is not a Go archive' % name)
                return {'name': 'Go', 'version': release['version'], 'file': name, 'url': base + '/' + name,
                        'sha256': item['sha256'], 'size': item.get('size', 0)}
    raise Refused('go.dev lists no Go for %s %s' % (system, arch))


def node_download(system: str, arch: str) -> dict:
    """The newest long-term-support Node, 22 or later, for this machine, checked by nodejs.org's
    SHASUMS256.txt."""
    base = place('node')
    releases = json.loads(_read(base + '/index.json'))
    want = '%s-%s' % (NODE_OS.get(system, ''), NODE_ARCH.get(arch, ''))
    for release in releases:
        version = release.get('version', '')
        match = re.fullmatch(r'v(\d+)\.\d+\.\d+', version)
        if not match or not release.get('lts') or int(match.group(1)) < NODE_AT_LEAST:
            continue
        files = release.get('files', [])
        if system == 'windows':
            if 'win-%s-zip' % NODE_ARCH.get(arch) not in files:
                continue
            name = 'node-%s-%s.zip' % (version, want)
        else:
            if want not in files and '%s-tar' % want.replace('darwin', 'osx') not in files:
                continue
            name = 'node-%s-%s.tar.gz' % (version, want)
        sums = _read('%s/%s/SHASUMS256.txt' % (base, version), 1024 * 1024).decode('utf-8', 'replace')
        for line in sums.splitlines():
            found = re.fullmatch(r'([0-9a-f]{64})\s+(\S+)', line.strip())
            if found and found.group(2) == name:
                return {'name': 'Node', 'version': version, 'file': name,
                        'url': '%s/%s/%s' % (base, version, name), 'sha256': found.group(1), 'size': 0}
        raise Refused('nodejs.org has no checksum for %s' % name)
    raise Refused('nodejs.org lists no long-term-support Node %d or later for %s %s' % (NODE_AT_LEAST, system, arch))


def _inside(root: Path, path: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


def unpack(archive: Path, into: Path) -> None:
    """Unpack archive into a new folder into, refusing a member that would land outside it (an absolute
    path, .., or a link out). The archive's one top folder (go/, node-v24.../) is dropped."""
    into.mkdir(parents=True)
    if archive.name.endswith('.zip'):
        with zipfile.ZipFile(archive) as zipped:
            for member in zipped.infolist():
                rel = _strip(member.filename)
                if rel is None:
                    continue
                target = into / rel
                if not _inside(into, target):
                    raise Refused('%s holds %s, outside its folder: nothing was installed' % (archive.name, member.filename))
                if member.is_dir():
                    target.mkdir(parents=True, exist_ok=True)
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                with zipped.open(member) as source, open(target, 'wb') as out:
                    shutil.copyfileobj(source, out)
        return
    with tarfile.open(archive) as tarred:
        for member in tarred.getmembers():
            rel = _strip(member.name)
            if rel is None:
                continue
            target = into / rel
            if not _inside(into, target):
                raise Refused('%s holds %s, outside its folder: nothing was installed' % (archive.name, member.name))
            if member.issym():
                if os.path.isabs(member.linkname) or not _inside(into, target.parent / member.linkname):
                    raise Refused('%s links %s outside its folder: nothing was installed' % (archive.name, member.name))
                target.parent.mkdir(parents=True, exist_ok=True)
                os.symlink(member.linkname, target)
            elif member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            elif member.isfile():
                target.parent.mkdir(parents=True, exist_ok=True)
                with tarred.extractfile(member) as source, open(target, 'wb') as out:
                    shutil.copyfileobj(source, out)
                os.chmod(target, 0o755 if member.mode & 0o111 else 0o644)
            # hard links, devices and the rest: a Go or Node archive carries none


def _strip(name: str) -> str | None:
    """A member's path without the archive's top folder; None for the top folder itself."""
    parts = [part for part in name.replace('\\', '/').split('/') if part not in ('', '.')]
    if name.startswith(('/', '\\')) or re.match(r'^[A-Za-z]:', name):
        return '..'  # absolute: refused by the caller's check
    return '/'.join(parts[1:]) or None


def fetch(download: dict, kind: str, status: Status | None = None) -> Path:
    """Download one toolchain, check its SHA-256, unpack it and put it in place of the one forge kept.
    Nothing is left behind on a refusal. status, when given, shows the download's bar and the unpacking."""
    status = status or Status(download['name'])
    root = toolchains()
    root.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix='.%s-' % kind, dir=root))
    try:
        archive = work / download['file']
        digest = hashlib.sha256()
        size = 0
        total = int(download.get('size') or 0)
        try:
            with _open(download['url']) as reply, open(archive, 'wb') as out:
                length = str((getattr(reply, 'headers', None) or {}).get('Content-Length') or '')
                if length.isdigit():
                    total = int(length)
                while True:
                    chunk = reply.read(CHUNK)
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > MAX_ARCHIVE:
                        raise Refused('%s is larger than any %s: nothing was installed' % (download['file'], download['name']))
                    digest.update(chunk)
                    out.write(chunk)
                    status.bar(size, total)
        except Refused:
            raise
        except Exception as error:  # noqa: BLE001
            raise Refused('%s could not be fetched: %s. Nothing was installed'
                          % (download['file'], forge_reach.words(download['url'], error))) from None
        if not hmac.compare_digest(digest.hexdigest(), download['sha256']):
            raise Refused('%s does not match its checksum (expected %s, got %s): nothing was installed'
                          % (download['file'], download['sha256'], digest.hexdigest()))
        unpacked = work / kind
        status.set('checked, unpacking')
        unpack(archive, unpacked)
        target = root / kind
        if target.exists():
            shutil.rmtree(target)
        os.replace(unpacked, target)
        (root / ('%s.json' % kind)).write_text(json.dumps(
            {'version': download['version'], 'file': download['file'], 'sha256': download['sha256'],
             'from': download['url']}, indent=2) + '\n', encoding='utf-8')
        return target
    finally:
        shutil.rmtree(work, ignore_errors=True)


# --- The build ----------------------------------------------------------------------------------------

def build_steps(go: str, node_bin: str, system: str) -> list[tuple[str, list[str], Path]]:
    """The page, forge-dash and forge-dash-window, as `make -C dash` builds them: (what, argv, folder)."""
    version = INSTALL.forge_version()
    npm = shutil.which('npm', path=node_bin) or shutil.which('npm')
    web = DASH / 'web'
    stamp = web / 'node_modules' / '.package-lock.json'
    steps = []
    if not stamp.exists() or stamp.stat().st_mtime < (web / 'package-lock.json').stat().st_mtime:
        steps.append(('Getting the page\'s packages (npm ci)', [npm, 'ci'], web))
    window_tags = 'production' if system == 'windows' else 'purego production'
    window_ldflags = '-s -w' + {'windows': ' -H windowsgui', 'darwin': ' -macsdk=' + MAC_SDK}.get(system, '')
    return steps + [
        ('Building the page (npm run build)', [npm, 'run', 'build'], web),
        ('Building forge-dash (go build)', [go, 'build', '-trimpath', '-ldflags',
                                            '-s -w -X github.com/Giamme/forge/dash/internal/buildinfo.ForgeVersion=' + version,
                                            '-o', str(DASH / 'bin' / exe(system, 'forge-dash')), '.'], DASH),
        ('Building its window (go build)', [go, 'build', '-trimpath', '-tags', window_tags, '-ldflags', window_ldflags,
                                            '-o', str(DASH / 'bin' / exe(system, 'forge-dash-window')), '.'], DASH / 'window'),
    ]


def build_env(go: str, node_bin: str) -> dict:
    env = dict(os.environ)
    env['PATH'] = os.pathsep.join([os.path.dirname(go), node_bin, env.get('PATH', '')])
    env.pop('GOTOOLCHAIN', None)  # an older Go fetches the ones that dash/go.mod and dash/window/go.mod name
    env['CGO_ENABLED'] = '0'
    return env


ANSI = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]')
LOG_LINES = 5000


def run_step(argv: list[str], cwd: Path, env: dict, status: Status) -> None:
    """Run one build step. Off a terminal its output goes straight through. On a terminal it is kept, its
    last line shown on the status line (go build says nothing for minutes otherwise), and printed in
    full, with a copy in forge's data home, if the step fails."""
    if not status.live:
        if subprocess.run(argv, cwd=cwd, env=env).returncode != 0:
            raise Refused('%s failed (above)' % status.label)
        return
    lines = []
    with subprocess.Popen(argv, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT) as proc:
        for raw in proc.stdout:
            text = ANSI.sub('', raw.decode('utf-8', 'replace')).rstrip('\r\n')
            lines.append(text)
            del lines[:-LOG_LINES]
            last = text.split('\r')[-1].strip()
            if last:
                status.set(last)
        code = proc.wait()
    if code != 0:
        log = toolchains().parent / 'dash-build.log'
        try:
            log.parent.mkdir(parents=True, exist_ok=True)
            log.write_text('\n'.join(lines) + '\n', encoding='utf-8')
            where = ', all of it in %s' % INSTALL._tilde(log)
        except OSError:
            where = ''
        if not any(line.strip() for line in lines):
            raise Refused('%s failed (exit %d) and printed nothing' % (status.label, code))
        raise Refused('%s failed; its last lines%s:\n%s' % (status.label, where, '\n'.join(lines[-40:])))


def build(go: str, node_bin: str, system: str, first: int = 1, total: int = 0) -> None:
    """Build the page, forge-dash and forge-dash-window with these tools first on PATH, each step on its
    own status line, numbered from first of total. Raises Refused with the step that failed."""
    env = build_env(go, node_bin)
    steps = build_steps(go, node_bin, system)
    total = total or len(steps)
    for number, (what, argv, cwd) in enumerate(steps, first):
        with Status(what, '%d/%d' % (number, total)) as status:
            run_step(argv, cwd, env, status)


# --- The command --------------------------------------------------------------------------------------

def describe_size(download: dict) -> str:
    return ', about %d MB' % round(download['size'] / 1e6) if download.get('size') else ''


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog='forge dash build', description='Build the dashboard app from this checkout, after getting what the '
        'build needs (Go, Node) and, on Linux, what its window needs (GTK 4, WebKitGTK 6.0). Asks first.')
    parser.add_argument('--yes', action='store_true', help='get what is missing without the question (needed off a terminal)')
    parser.add_argument('--check', action='store_true', help='say what is there and what is missing, change nothing')
    args = parser.parse_args(argv)

    if not (DASH / 'go.mod').is_file() or not (DASH / 'window' / 'go.mod').is_file():
        print('forge dash build: this forge has no dashboard sources (dash/): `forge dash install` downloads the '
              'app from the release', file=sys.stderr)
        return 1
    system, arch = INSTALL.machine()
    if not system or not arch:
        print('forge dash build: no Go or Node to fetch for this machine: install Go and Node 22 yourself, then '
              '`make -C dash`', file=sys.stderr)
        return 1

    go, node_bin = find_go(system), find_node(system)
    libraries = window_libraries_missing() if system == 'linux' else []
    manager = package_manager() if libraries else None
    print('Go:   %s' % (go or 'missing (1.21 or later)'), file=sys.stderr)
    print('Node: %s' % (node_bin or 'missing (22 or later, with npm)'), file=sys.stderr)
    if system == 'linux':
        print('The window\'s libraries: %s' % ('missing: ' + ', '.join(libraries) if libraries else 'there'),
              file=sys.stderr)
    if args.check:
        return 0 if go and node_bin else 1

    plans = []  # (what, download)
    try:
        if not go:
            with Status('Looking up the newest Go at %s' % place('go')):
                plans.append(go_download(system, arch))
        if not node_bin:
            with Status('Looking up the newest long-term-support Node at %s' % place('node')):
                plans.append(node_download(system, arch))
    except Refused as error:
        print('forge dash build: %s' % error, file=sys.stderr)
        return 1
    packages = package_command(manager) if manager else None
    steps = len(plans) + (1 if packages else 0) + len(build_steps(go or 'go', node_bin or '', system))
    number = 0
    if plans or packages:
        lines = ['Download %s %s from %s (%s%s) into %s' % (d['name'], d['version'], place(d['name'].lower()), d['file'],
                                                           describe_size(d), INSTALL._tilde(toolchains())) for d in plans]
        if packages:
            lines.append('Install the window\'s libraries: %s' % ' '.join(packages))
        if not args.yes:
            if not INSTALL.interactive():
                print('forge dash build: not on a terminal, so nothing is asked: add --yes to\n  ' + '\n  '.join(lines),
                      file=sys.stderr)
                return 2
            if not INSTALL.ask('forge dash build will:\n  ' + '\n  '.join(lines) + '\nGo ahead?', default=False):
                print('Nothing was downloaded or installed.', file=sys.stderr)
                return 1
        try:
            for download in plans:
                number += 1
                with Status('Downloading %s %s' % (download['name'], download['version']),
                            '%d/%d' % (number, steps)) as status:
                    fetch(download, download['name'].lower(), status)
        except Refused as error:
            print('forge dash build: %s' % error, file=sys.stderr)
            return 1
        if packages:
            number += 1
            _say('[%d/%d] Installing the window\'s libraries: %s%s' % (number, steps, ' '.join(packages),
                 ' (sudo asks for your password)' if packages[0] == 'sudo' else ''))
            if subprocess.run(packages).returncode != 0:
                print('forge dash build: the window\'s libraries were not installed: the app will open in a Chrome '
                      'window until they are', file=sys.stderr)
        go, node_bin = go or find_go(system), node_bin or find_node(system)
        if not go or not node_bin:
            print('forge dash build: %s did not install as expected' % ('Go' if not go else 'Node'), file=sys.stderr)
            return 1
    elif libraries:
        print('forge dash build: no package manager found for the window\'s libraries (%s): the app opens in a '
              'Chrome window until they are installed' % ', '.join(libraries), file=sys.stderr)

    try:
        build(go, node_bin, system, number + 1, steps)
    except Refused as error:
        print('forge dash build: %s' % error, file=sys.stderr)
        return 1
    program = DASH / 'bin' / exe(system, 'forge-dash')
    print('Built %s and its window. `forge dash open` opens it.' % INSTALL._tilde(program), file=sys.stderr)
    if INSTALL.interactive():  # not in a script that only builds
        INSTALL.add_icon(program)
    return 0


if __name__ == '__main__':
    sys.exit(main())
