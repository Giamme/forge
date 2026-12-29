#!/usr/bin/env python3
"""The dashboard app's program, fetched from the GitHub release of the installed forge (#299).

The app is optional and forge's npm package carries no binary. `forge dash install` fetches the one
for this machine from the release that matches forge's VERSION, checks its SHA-256 against the
release's checksums file, and puts it in forge's data home, beside a note of its version:
<XDG_DATA_HOME, or ~/.local/share>/forge/dash/forge-dash (forge-dash.exe on Windows), where
`forge dash` looks for it. A wrong checksum installs nothing. The app's own window,
forge-dash-window, comes the same way and goes beside it, and neither is put in place before both are
here; a release without it (or a window that could not be put there) leaves the app opening in a
Chrome window, and says so. With its window the app is
also put among the computer's programs, once (`forge dash icon --once`): in Applications on a Mac, in
the Start menu on Windows, in the desktop's list on Linux.

Nothing is downloaded unless an answer says so, as with `forge setup`:

  forge dash install [--yes]   say what it would fetch and from where, ask, then fetch, check and install
                               (--yes: without the question, for a script; off a terminal it is needed)
  offer                        for `forge dash open` when there is no program: on a terminal, ask, then
                               install; elsewhere say nothing and exit 1 (forge dash says how to get one)
  check                        for `forge dash open` before it runs a downloaded program: after a forge
                               update, offer the matching one, the same way; never stops the open
  refused PROGRAM              for `forge dash` when the shell could not start the program: says why

FORGE_DASH_RELEASES names another place to fetch from, laid out as GitHub's release downloads are
(<place>/v<VERSION>/<file>): an https:// URL, or a local folder (a release candidate, the tests).
"""
from __future__ import annotations

import argparse
from collections.abc import Iterator
import contextlib
import hashlib
import hmac
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
import tempfile
import time
import urllib.request

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_certs  # noqa: E402
import forge_posix  # noqa: E402
import forge_reach  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
RELEASES = 'https://github.com/Giamme/forge/releases/download'
PAGE = 'https://github.com/Giamme/forge/releases/tag/'
CHECKSUMS = 'forge-dash-sha256.txt'
RECORD = 'install.json'
ASIDE = '.old-'  # after the name of a program that made room for a newer one while it ran
TIMEOUT_S = 60
FIRST_S = 20  # for the checksums, the first and smallest file: a network that never answers is told of by then
SIZE = 'about 40 MB'  # the program and its window; `forge dash --help` and docs/commands.md say it too
MAX_PROGRAM = 256 * 1024 * 1024  # far above the program's ~25 MB: a reply this big is not the program
MAX_CHECKSUMS = 64 * 1024
CHUNK = 1024 * 1024
LEFT_S = 3600  # what an install wrote last so long ago, no install is at any more

# What Windows answers when it does not let a program start: a policy of App Control, as Smart App Control has one, a rule of
# whoever manages the computer, its virus scanner.
POLICIES, VIRUSES = (4551, 1260), (225, 226)
CREATE_SUSPENDED = 4    # subprocess has no name for it
WITHOUT = '\nforge works without the app: `forge ui` shows your runs in the browser.'

# The release's builds (.github/workflows/npm-publish.yml), by Go's names for the system and the processor.
BUILDS = {('darwin', 'arm64'), ('darwin', 'amd64'), ('linux', 'amd64'), ('linux', 'arm64'), ('windows', 'amd64')}
SYSTEM_WORDS = {'darwin': 'macOS', 'linux': 'Linux', 'windows': 'Windows'}
ICON_WORDS = {'darwin': 'in Applications', 'linux': 'among your programs', 'windows': 'in the Start menu'}
ARCH_WORDS = {'amd64': 'x86_64', 'arm64': 'arm64'}


class Refused(Exception):
    """Why nothing was installed, in words for the person."""


def forge_version(root: Path = ROOT) -> str:
    return (root / 'VERSION').read_text(encoding='utf-8').strip()


def machine() -> tuple[str, str]:
    """This machine as (system, processor) in Go's words, e.g. ('linux', 'amd64'); either is '' when unknown."""
    system = {'darwin': 'darwin', 'linux': 'linux', 'win32': 'windows', 'cygwin': 'windows', 'msys': 'windows'}.get(
        sys.platform, '')
    arch = {'x86_64': 'amd64', 'amd64': 'amd64', 'x64': 'amd64', 'arm64': 'arm64', 'aarch64': 'arm64'}.get(
        platform.machine().lower(), '')
    if system == 'darwin' and arch == 'amd64' and _translated():
        arch = 'arm64'  # a Python under Rosetta on an Apple silicon Mac: the native program is the one to run
    return system, arch


def _translated() -> bool:
    try:
        return subprocess.run(['sysctl', '-n', 'sysctl.proc_translated'], capture_output=True, text=True,
                              timeout=5).stdout.strip() == '1'
    except (OSError, subprocess.SubprocessError):
        return False


def asset(system: str, arch: str) -> str:
    """The release file for a machine: forge-dash-<system>-<processor>, with .exe on Windows. Windows on
    Arm runs the x86_64 build (Windows emulates it); a machine with no build is refused."""
    if system == 'windows' and arch == 'arm64':
        arch = 'amd64'
    if (system, arch) not in BUILDS:
        raise Refused('forge releases have no dashboard app for %s %s: build it from a forge checkout '
                      '(make -C dash, see dash/README.md)' % (system or sys.platform, arch or platform.machine()))
    return 'forge-dash-%s-%s%s' % (system, arch, '.exe' if system == 'windows' else '')


def window_asset(system: str, arch: str) -> str:
    """The release file of the app's window for a machine: forge-dash-window-<system>-<processor>."""
    return 'forge-dash-window-' + asset(system, arch)[len('forge-dash-'):]


def data_dir() -> Path:
    """<XDG_DATA_HOME, or ~/.local/share>/forge/dash: where the app's Go code and `forge dash` look too
    (dash/internal/paths). A relative XDG_DATA_HOME is ignored, as the XDG spec says."""
    return _xdg('XDG_DATA_HOME', 'share') / 'forge' / 'dash'


def _xdg(name: str, folder: str) -> Path:
    base = os.environ.get(name, '')
    return Path(base) if base and os.path.isabs(base) else Path.home() / '.local' / folder


def program_path(system: str | None = None) -> Path:
    windows = (system or machine()[0]) == 'windows'
    return data_dir() / ('forge-dash.exe' if windows else 'forge-dash')


def window_path(system: str | None = None) -> Path:
    """Beside the program, where `forge dash open` looks for the app's window."""
    windows = (system or machine()[0]) == 'windows'
    return data_dir() / ('forge-dash-window.exe' if windows else 'forge-dash-window')


def source() -> str:
    return os.environ.get('FORGE_DASH_RELEASES') or RELEASES


def where(version: str) -> str:
    """Where a release is, for the question: its page on GitHub, or the place FORGE_DASH_RELEASES names."""
    named = os.environ.get('FORGE_DASH_RELEASES')
    return '%s/v%s' % (named.rstrip('/\\'), version) if named else PAGE + 'v' + version


def _open(place: str, version: str, name: str, timeout: float = TIMEOUT_S):
    """A file of a release, to read: over HTTPS, or from a local folder laid out the same way."""
    if re.match(r'^[A-Za-z][A-Za-z0-9+.-]*://', place):
        if not place.startswith('https://'):
            raise Refused('%s is not an https:// address or a folder' % place)
        url = '%s/v%s/%s' % (place.rstrip('/'), version, name)
        return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'forge-dash-install'}),
                                      timeout=timeout, context=forge_certs.context())
    return open(Path(place) / ('v' + version) / name, 'rb')


def expected_digests(place: str, version: str) -> dict[str, str]:
    """The SHA-256 the release's checksums file gives for each of its files."""
    try:
        with _open(place, version, CHECKSUMS, FIRST_S) as reply:
            text = reply.read(MAX_CHECKSUMS + 1)
    except Refused:
        raise
    except Exception as error:  # noqa: BLE001 - no release, offline, a proxy's refusal: said in words
        if getattr(error, 'code', None) == 404 or isinstance(error, FileNotFoundError):
            # 0.24 and older carry none, and a release has its programs some minutes after it is made
            raise Refused('the forge %s release carries no dashboard app. A release that has just come out gets it some '
                          'minutes later: try again then. Otherwise update forge, or build the app in a checkout of forge '
                          'with `forge dash build`' % version) from None
        raise Refused('the release of forge %s could not be read: %s' % (version, forge_reach.words(place, error))) from None
    if len(text) > MAX_CHECKSUMS:
        raise Refused('the checksums file of forge %s is too large to be one' % version)
    lines = [re.fullmatch(r'([0-9a-fA-F]{64}) [ *](\S+)\s*', line) for line in text.decode('utf-8', 'replace').splitlines()]
    return {line.group(2): line.group(1).lower() for line in lines if line}


def install(version: str | None = None, system_arch: tuple[str, str] | None = None) -> tuple[Path, str | None]:
    """Fetch the app for this forge and this machine, check it, and put it in place: the program, and beside it the
    app's window. Returns the program's path, and why its window is not there, in words, None when it is: the app
    works without it (in a Chrome window).

    Both are fetched and checked before either is put in place. A checksum that does not match, a network that goes
    away half way and any other failure raise Refused, and leave the app that was there as it was."""
    version = version or forge_version()
    system, arch = system_arch or machine()
    name, window = asset(system, arch), window_asset(system, arch)
    place = source()
    wants = expected_digests(place, version)
    if name not in wants:
        raise Refused('the forge %s release has no checksum for %s: nothing was installed' % (version, name))
    target = program_path(system)
    note = None
    with contextlib.ExitStack() as fetched:
        programs = {file: fetched.enter_context(_fetched(place, version, file, wants[file], target.parent))
                    for file in (name, window) if file in wants}
        for file, its_place in ((name, target), (window, window_path(system))):
            if system == 'windows' and file in programs and its_place.exists():
                # Microsoft can know the one that was there by now, and not one that has just come out
                refusal = windows_refuses(start_error(Path(programs[file])), its_place)
                if refusal:
                    raise Refused('%s\nThe app that was there stays.' % refusal)
        _put(programs[name], target)
        record = {'version': version, 'file': name, 'sha256': wants[name], 'from': where(version)}
        (target.parent / RECORD).write_text(json.dumps(record, indent=2) + '\n', encoding='utf-8')
        if window not in programs:
            note = 'the forge %s release carries no window of its own for the app: it opens in a Chrome window' % version
        else:
            try:
                _put(programs[window], window_path(system))
            except Refused as error:
                note = '%s; the app opens in a Chrome window' % error
    return target, note


@contextlib.contextmanager
def _fetched(place: str, version: str, name: str, want: str, folder: Path) -> Iterator[str]:
    """The file name of a release, downloaded into folder and checked against want. It goes again, unless _put took it."""
    folder.mkdir(parents=True, exist_ok=True)
    for left in folder.glob('.forge-dash-*.download'):  # of an install that was cut off, as by a computer that went off
        with contextlib.suppress(OSError):
            if time.time() - left.stat().st_mtime > LEFT_S:
                left.unlink()
    handle, partial = tempfile.mkstemp(prefix='.forge-dash-', suffix='.download', dir=folder)
    try:
        digest = hashlib.sha256()
        size = 0
        try:
            with os.fdopen(handle, 'wb') as out, _open(place, version, name) as reply:
                while True:
                    chunk = reply.read(CHUNK)
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > MAX_PROGRAM:
                        raise Refused('%s from forge %s is larger than any app program: nothing was installed'
                                      % (name, version))
                    digest.update(chunk)
                    out.write(chunk)
        except Refused:
            raise
        except Exception as error:  # noqa: BLE001
            raise Refused('%s of forge %s could not be fetched: %s. Nothing was installed'
                          % (name, version, forge_reach.words(place, error))) from None
        got = digest.hexdigest()
        if not hmac.compare_digest(got, want):
            raise Refused('%s does not match its checksum (expected %s, got %s): nothing was installed'
                          % (name, want, got))
        os.chmod(partial, 0o755)
        yield partial
    finally:
        if os.path.exists(partial):
            os.remove(partial)


def _put(fresh: str, target: Path) -> None:
    """Put the file fresh in target's place, also while the app runs from it. Windows does not replace a
    program that runs, but lets it have another name: it goes aside, where the app clears it away once it
    has ended (clearAside, dash/internal/launcher/launcher.go), and so does the next install."""
    for left in target.parent.glob(target.name + ASIDE + '*'):
        with contextlib.suppress(OSError):  # it still runs
            left.unlink()
    try:
        os.replace(fresh, target)
        return
    except PermissionError:
        aside = target.with_name('%s%s%d' % (target.name, ASIDE, time.time_ns()))
    try:
        os.replace(target, aside)
        try:
            os.replace(fresh, target)
        except OSError:
            os.replace(aside, target)
            raise
    except OSError as error:
        raise Refused('cannot replace %s (%s): nothing was installed. Is the app running from it? `forge dash stop`, then '
                      'try again' % (target, str(error)[:200])) from None


def icon_place() -> str:
    """Where add_icon will put the app's icon, in words; '' when it will not: the app had one already
    (dash/internal/launcher/icon.go keeps a note of it), or this Linux has no desktop."""
    system = machine()[0]
    if (_xdg('XDG_STATE_HOME', 'state') / 'forge' / 'dash' / 'icon.json').exists():
        return ''
    if system == 'linux' and not (os.environ.get('DISPLAY') or os.environ.get('WAYLAND_DISPLAY')):
        return ''
    return ICON_WORDS.get(system, '')


def add_icon(program: Path, opens: bool = False) -> None:
    """Have the program put the app among the computer's programs, the first time only: someone who took it
    away does not find it back after an update. It says where it is; that it could not breaks nothing.
    With ``opens`` the app is started right after, and what Windows has against it is said then."""
    try:
        subprocess.run([str(program), 'icon', '--once'], stdin=subprocess.DEVNULL, stdout=sys.stderr, timeout=120)
    except (OSError, subprocess.SubprocessError) as error:
        refusal = windows_refuses(error, program)
        if not (refusal and opens):
            print('forge dash install: %s' % (refusal + WITHOUT if refusal else 'the app has no icon yet (%s): `forge dash icon` adds it'
                                              % str(error)[:200]), file=sys.stderr)


def smart_app_control() -> bool:
    """Whether Windows 11's Smart App Control is on."""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r'SYSTEM\CurrentControlSet\Control\CI\Policy') as key:
            return winreg.QueryValueEx(key, 'VerifiedAndReputablePolicyState')[0] == 1
    except (ImportError, OSError):
        return False


def start_error(program: Path) -> OSError | None:
    """Why the system does not start this program; None when it does, and then it is ended at once: on Windows before its first step."""
    try:
        process = subprocess.Popen([str(program), '--help'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   creationflags=CREATE_SUSPENDED if sys.platform == 'win32' else 0)
    except OSError as error:
        return error
    process.kill()
    process.wait()
    return None


def windows_refuses(error: BaseException | None, program: Path) -> str:
    """What to say when Windows itself does not let the app start, '' for any other trouble. The app's programs carry no
    signature yet, and Smart App Control starts such a one only where Microsoft already knows it."""
    number = getattr(error, 'winerror', None)
    if number in VIRUSES:
        why = ('Its virus scanner takes the app for something harmful, as can happen to a new program without a signature. What '
               '`forge dash install` fetches has the checksum of forge\'s release. Windows Security lists it under Protection history')
    elif number not in POLICIES:
        return ''
    elif smart_app_control():
        why = ('Smart App Control is on: it blocks programs without a signature that Microsoft does not know yet, and the app has no '
               'signature. It makes no exception for a single program. You can turn it off in Windows Security, under App & browser '
               'control, and on again there if your Windows 11 is up to date')
    else:
        why = ('That is a rule of whoever manages this computer, who can let the app through. Its programs carry no signature: '
               'forge-dash.exe and forge-dash-window.exe in %s' % program.parent)
    return 'Windows does not let the app start (%s). %s.' % (str(getattr(error, 'strerror', None) or error).rstrip('.'), why)


def installed_version() -> str | None:
    """The forge version the downloaded program came with, from the note beside it; None without one."""
    try:
        version = json.loads((data_dir() / RECORD).read_text(encoding='utf-8')).get('version')
    except (OSError, ValueError, UnicodeDecodeError, AttributeError):
        return None
    return version if isinstance(version, str) else None


def interactive() -> bool:
    return not os.environ.get('CI') and forge_posix.is_terminal(sys.stdin) and forge_posix.is_terminal(sys.stderr)


def drop_typed_ahead() -> None:
    """Forget keys pressed before the question was asked: an Enter pressed while forge was busy (reading
    go.dev's list on a slow network, say) would otherwise be taken as the answer, and the default given
    before the question could be read."""
    try:
        import termios
        termios.tcflush(sys.stdin.fileno(), termios.TCIFLUSH)
        return
    except (ImportError, OSError, ValueError, AttributeError):
        pass
    try:
        import msvcrt
        while msvcrt.kbhit():
            msvcrt.getwch()
    except (ImportError, OSError):
        pass


def ask(question: str, default: bool) -> bool:
    drop_typed_ahead()
    sys.stderr.write(question + (' [Y/n] ' if default else ' [y/N] '))
    sys.stderr.flush()
    try:
        reply = forge_posix.typed_line()
    except (EOFError, KeyboardInterrupt):
        sys.stderr.write('\n')
        return False
    if not reply:
        sys.stderr.write('\n')
        return False
    reply = reply.strip().lower()
    return default if reply == '' else reply in ('y', 'yes')


def describe(version: str) -> str:
    system, arch = machine()
    return 'the dashboard app of forge %s for %s %s' % (
        version, SYSTEM_WORDS.get(system, system), ARCH_WORDS.get(arch, arch))


def _tilde(path: Path) -> str:
    home = str(Path.home())
    text = str(path)
    return '~' + text[len(home):] if home and text.startswith(home + os.sep) else text


def run_install(yes: bool) -> int:
    version = forge_version()
    try:
        name = asset(*machine())
    except Refused as error:
        print('forge dash install: %s' % error, file=sys.stderr)
        return 1
    if not yes:
        if not interactive():
            print('forge dash install: not on a terminal, so nothing is asked: add --yes to download %s'
                  % describe(version), file=sys.stderr)
            return 2
        if not ask('Download %s' % _what(version, name), default=False):
            print('Nothing was downloaded.', file=sys.stderr)
            return 1
    return _do_install(version)


def _what(version: str, name: str) -> str:
    """What a yes gets, for the question."""
    place = icon_place()
    return '%s (%s and its window, %s) from %s into %s%s?' % (
        describe(version), name, SIZE, where(version), _tilde(program_path().parent),
        ', and put Forge %s' % place if place else '')


def _do_install(version: str, opens: bool = False) -> int:
    try:
        target, note = install(version)
    except Refused as error:
        print('forge dash install: %s' % error, file=sys.stderr)
        return 1
    print('Installed %s in %s.' % (describe(version), _tilde(target)), file=sys.stderr)
    if note:
        print('forge dash install: %s' % note, file=sys.stderr)
    else:
        add_icon(target, opens)
    return 0


def run_offer() -> int:
    """No program yet: on a terminal, ask whether to fetch one; say nothing elsewhere."""
    if not interactive():
        return 1
    version = forge_version()
    try:
        name = asset(*machine())
    except Refused as error:
        print('forge dash: %s' % error, file=sys.stderr)
        return 1
    if not ask('The dashboard app is not installed. Download %s' % _what(version, name), default=False):
        return 1
    return _do_install(version, opens=True)


def run_check() -> int:
    """A downloaded program from an older (or newer) forge: offer the matching one. Never fails the open."""
    version = forge_version()
    had = installed_version()
    if had is None or had == version:
        return 0
    if not interactive():
        print('forge dash: the app is from forge %s and this is forge %s: `forge dash install` fetches the '
              'matching one' % (had, version), file=sys.stderr)
        return 0
    question = ('forge is now %s, and its dashboard app is from %s. Download the matching app from %s? A running '
                'app restarts with it, and its open terminals close.' % (version, had, where(version)))
    if ask(question, default=True):
        _do_install(version, opens=True)
    return 0


def run_refused(program: Path) -> int:
    """A shell has one word for whatever keeps a program from starting, mostly "Permission denied"."""
    error = start_error(program)
    if error:
        print('forge dash: %s' % (windows_refuses(error, program) or 'the app does not start: %s.' % error) + WITHOUT, file=sys.stderr)
    return 126


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog='forge-dash-install.py', description=__doc__.split('\n\n')[0])
    sub = parser.add_subparsers(dest='command', required=True)
    first = sub.add_parser('install', prog='forge dash install', help='fetch, check and install the program for this forge',
                           description='Fetch the dashboard app for this forge and this machine from forge\'s GitHub '
                           'release, check its SHA-256, and install it in forge\'s data home. Asks first.')
    first.add_argument('--yes', action='store_true', help='without the question (a script; needed off a terminal)')
    sub.add_parser('offer', help=argparse.SUPPRESS)
    sub.add_parser('check', help=argparse.SUPPRESS)
    sub.add_parser('refused', help=argparse.SUPPRESS).add_argument('program', type=Path)
    args = parser.parse_args(argv)
    if args.command == 'install':
        return run_install(args.yes)
    if args.command == 'offer':
        return run_offer()
    if args.command == 'refused':
        return run_refused(args.program)
    return run_check()


if __name__ == '__main__':
    sys.exit(main())
