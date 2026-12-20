#!/usr/bin/env python3
"""Build the dashboard app from this checkout: `forge dash build`.

The app is two Go programs and a web page: dash/bin/forge-dash, with the page built in, and
dash/bin/forge-dash-window, its desktop window. Building them needs Go and Node, which a machine that
runs forge may not have. This command looks for what the build needs and what the window needs to
run, says what is missing, and offers to get it, then builds:

  Go       `go` on PATH, 1.21 or later (it fetches the Go that dash/go.mod names by itself, from the
           Go module proxy), else the one forge keeps; else it offers the newest Go from go.dev
  Node     `node` 22 or later with npm on PATH, else the one forge keeps; else it offers the newest
           long-term-support Node from nodejs.org
  Linux    GTK 4 and WebKitGTK 6.0, which the desktop window shows the app with (not needed to build;
           without them the app opens in a Chrome window): it offers the system's package manager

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
import urllib.request
import zipfile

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


_OPENER = urllib.request.build_opener(_HttpsHandler())  # a proxy from the environment still applies


def _open(url: str):
    if re.match(r'^[A-Za-z][A-Za-z0-9+.-]*://', url):
        if not url.startswith('https://'):
            raise Refused('%s is not an https:// address or a folder' % url)
        return _OPENER.open(urllib.request.Request(url, headers={'User-Agent': 'forge-dash-build'}),
                            timeout=TIMEOUT_S)
    return open(url, 'rb')


def _say(text: str) -> None:
    print('forge dash build: %s' % text, file=sys.stderr, flush=True)


class _Progress:
    """How much of a download has come: one line redrawn on a terminal, a line per quarter elsewhere."""

    def __init__(self, name: str, total: int):
        self.name, self.total, self.shown = name, total, -1
        self.live = sys.stderr.isatty()

    def update(self, size: int) -> None:
        mb = size // 1_000_000
        if self.live:
            if mb != self.shown:
                self.shown = mb
                of = ' of %d' % round(self.total / 1e6) if self.total else ''
                sys.stderr.write('\r  %s: %d%s MB' % (self.name, mb, of))
                sys.stderr.flush()
        elif self.total:
            quarter = size * 4 // self.total
            if quarter > self.shown and quarter < 4:
                self.shown = quarter
                _say('%s: %d of %d MB' % (self.name, mb, round(self.total / 1e6)))

    def done(self) -> None:
        if self.live and self.shown >= 0:
            sys.stderr.write('\n')
            sys.stderr.flush()


def _read(url: str, limit: int = MAX_INDEX) -> bytes:
    try:
        with _open(url) as reply:
            data = reply.read(limit + 1)
    except Refused:
        raise
    except Exception as error:  # noqa: BLE001 - offline, a proxy's refusal: said in words
        raise Refused('cannot read %s (%s)' % (url, str(getattr(error, 'reason', None) or error)[:200])) from None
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


def fetch(download: dict, kind: str) -> Path:
    """Download one toolchain, check its SHA-256, unpack it and put it in place of the one forge kept.
    Nothing is left behind on a refusal."""
    root = toolchains()
    root.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix='.%s-' % kind, dir=root))
    try:
        archive = work / download['file']
        digest = hashlib.sha256()
        size = 0
        progress = _Progress(download['file'], download.get('size') or 0)
        try:
            with _open(download['url']) as reply, open(archive, 'wb') as out:
                length = str((getattr(reply, 'headers', None) or {}).get('Content-Length') or '')
                if not progress.total and length.isdigit():
                    progress.total = int(length)
                while True:
                    chunk = reply.read(CHUNK)
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > MAX_ARCHIVE:
                        raise Refused('%s is larger than any %s: nothing was installed' % (download['file'], download['name']))
                    digest.update(chunk)
                    out.write(chunk)
                    progress.update(size)
        except Refused:
            raise
        except Exception as error:  # noqa: BLE001
            raise Refused('cannot download %s (%s): nothing was installed'
                          % (download['file'], str(getattr(error, 'reason', None) or error)[:200])) from None
        finally:
            progress.done()
        if not hmac.compare_digest(digest.hexdigest(), download['sha256']):
            raise Refused('%s does not match its checksum (expected %s, got %s): nothing was installed'
                          % (download['file'], download['sha256'], digest.hexdigest()))
        unpacked = work / kind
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

def build(go: str, node_bin: str, system: str, say=print) -> None:
    """Build the page, forge-dash and forge-dash-window, as `make -C dash` does, with these tools first
    on PATH. Raises Refused with the step that failed."""
    env = dict(os.environ)
    env['PATH'] = os.pathsep.join([os.path.dirname(go), node_bin, env.get('PATH', '')])
    env.pop('GOTOOLCHAIN', None)  # an older Go fetches the one go.mod names
    env['CGO_ENABLED'] = '0'
    version = INSTALL.forge_version()
    npm = shutil.which('npm', path=node_bin) or shutil.which('npm', path=env['PATH'])
    web = DASH / 'web'
    stamp = web / 'node_modules' / '.package-lock.json'
    steps = []
    if not stamp.exists() or stamp.stat().st_mtime < (web / 'package-lock.json').stat().st_mtime:
        steps.append(('the page\'s packages (npm ci)', [npm, 'ci'], web))
    window_tags = 'production' if system == 'windows' else 'purego production'
    window_ldflags = '-s -w -H windowsgui' if system == 'windows' else '-s -w'
    steps += [
        ('the page (npm run build)', [npm, 'run', 'build'], web),
        ('forge-dash', [go, 'build', '-trimpath', '-ldflags',
                        '-s -w -X github.com/Giamme/forge/dash/internal/buildinfo.ForgeVersion=' + version,
                        '-o', str(DASH / 'bin' / exe(system, 'forge-dash')), '.'], DASH),
        ('forge-dash-window', [go, 'build', '-trimpath', '-tags', window_tags, '-ldflags', window_ldflags,
                               '-o', str(DASH / 'bin' / exe(system, 'forge-dash-window')), '.'], DASH / 'window'),
    ]
    for what, argv, cwd in steps:
        say('forge dash build: %s' % what)
        if subprocess.run(argv, cwd=cwd, env=env).returncode != 0:
            raise Refused('building %s failed (above)' % what)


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

    plans = []  # (what, do)
    try:
        if not go:
            _say('looking up the newest Go at %s' % place('go'))
            download = go_download(system, arch)
            plans.append(('%s %s from %s (%s%s)' % (download['name'], download['version'], place('go'), download['file'],
                                                     describe_size(download)), lambda d=download: fetch(d, 'go')))
        if not node_bin:
            _say('looking up the newest long-term-support Node at %s' % place('node'))
            download = node_download(system, arch)
            plans.append(('%s %s from %s (%s)' % (download['name'], download['version'], place('node'), download['file']),
                          lambda d=download: fetch(d, 'node')))
    except Refused as error:
        print('forge dash build: %s' % error, file=sys.stderr)
        return 1
    packages = package_command(manager) if manager else None
    if plans or packages:
        lines = ['Download %s into %s' % (what, INSTALL._tilde(toolchains())) for what, _ in plans]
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
            for what, do in plans:
                print('forge dash build: downloading %s' % what, file=sys.stderr)
                do()
        except Refused as error:
            print('forge dash build: %s' % error, file=sys.stderr)
            return 1
        if packages:
            _say('installing the window\'s libraries: %s%s' % (' '.join(packages),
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
        build(go, node_bin, system, say=lambda text: print(text, file=sys.stderr))
    except Refused as error:
        print('forge dash build: %s' % error, file=sys.stderr)
        return 1
    print('Built %s and its window. `forge dash open` opens it.' % INSTALL._tilde(DASH / 'bin' / exe(system, 'forge-dash')),
          file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main())
