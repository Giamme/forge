#!/usr/bin/env python3
"""A browser of this computer, driven over its DevTools with nothing but the standard library.

`find_browser` names one, `Browser` starts it without a window and with an empty profile, and `Window` is one page in it:
it opens an address, takes the picture of what the window shows, presses what has a name, and says in plain sentences
what a person would run into there (`notes`): a control that a click does not reach, script errors, files that did not
load, a page wider than the window. What is asked of the page itself is in forge_page.js. forge_look.py uses all of it.
"""
from __future__ import annotations

import base64
import contextlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
import forge_proc  # noqa: E402

HEIGHTS = {390: 844}            # of a window: a phone's, else 800
PHONE = 600                     # up to this width a window is a phone's
MAX_NOTES = 12                  # of one picture
NOTE_CHARS = 300
OPEN_SECONDS = 60               # a page's first answer: a development server builds it only now
LOAD_SECONDS = 20               # from there until everything has loaded
QUIET_SECONDS = 0.5
# What a browser cannot run as it is: a page that asks for one needs a server that builds it.
BUILT = ('.ts', '.tsx', '.jsx', '.vue', '.svelte', '.astro', '.scss', '.sass', '.less')


class Unseen(Exception):
    """Nobody can see the page on this computer as things are. The text says why."""


class Failed(Exception):
    """The page should open here and did not. The text says why."""


class Silent(Failed):
    """The browser did not answer in time. On a computer that is busy it may the next time."""


# --- which browser ----------------------------------------------------------------------------------------------------

MAC_APPS = ('Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser', 'Google Chrome for Testing', 'Vivaldi')
NAMES = ('google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome', 'microsoft-edge',
         'microsoft-edge-stable', 'brave-browser', 'brave', 'vivaldi')
WINDOWS_PATHS = (r'Google\Chrome\Application\chrome.exe', r'Chromium\Application\chrome.exe',
                 r'Microsoft\Edge\Application\msedge.exe', r'BraveSoftware\Brave-Browser\Application\brave.exe',
                 r'Vivaldi\Application\vivaldi.exe')
# What Playwright and Puppeteer download for themselves, newest last.
DOWNLOADED = ('chromium-*/chrome-*/chrome', 'chromium-*/chrome-*/chrome.exe', 'chromium-*/chrome-*/*.app/Contents/MacOS/*',
              'chrome/*/chrome-*/chrome', 'chrome/*/chrome-*/chrome.exe', 'chrome/*/chrome-*/*.app/Contents/MacOS/*')


def find_browser():
    """The path of a browser that speaks Chrome's DevTools protocol, or None."""
    named = os.environ.get('FORGE_BROWSER', '').strip()
    if named:
        return shutil.which(os.path.expanduser(named))
    home = Path(os.path.expanduser('~'))
    if sys.platform == 'darwin':
        for app in MAC_APPS:
            for folder in (Path('/Applications'), home / 'Applications'):
                path = folder / f'{app}.app' / 'Contents' / 'MacOS' / app
                if path.is_file():
                    return str(path)
    elif os.name == 'nt':
        for key in ('ProgramFiles', 'ProgramFiles(x86)', 'LocalAppData'):
            for tail in WINDOWS_PATHS if os.environ.get(key) else ():
                path = Path(os.environ[key]) / tail
                if path.is_file():
                    return str(path)
    else:
        for name in NAMES:
            path = shutil.which(name)
            if path:
                return path
    for folder in (os.environ.get('PLAYWRIGHT_BROWSERS_PATH'), home / 'Library' / 'Caches' / 'ms-playwright',
                   home / '.cache' / 'ms-playwright', os.path.join(os.environ.get('LocalAppData', ''), 'ms-playwright'),
                   home / '.cache' / 'puppeteer'):
        for pattern in DOWNLOADED if folder and os.path.isabs(folder) else ():
            found = [path for path in sorted(Path(folder).glob(pattern)) if path.is_file() and os.access(path, os.X_OK)]
            if found:
                return str(found[-1])
    return None


def snapped(path: str):
    """Where a browser out of a snap, as Ubuntu's Chromium is one, can write: it has a /tmp of its own, and nobody else sees what
    it puts there. None for every other browser."""
    named = re.match(r'/snap/bin/([\w-]+)', path)
    if not named:
        with contextlib.suppress(OSError), open(path, 'rb') as program:
            head = program.read(4096)                 # /usr/bin/chromium-browser is a script there, which starts the snap's
            named = head.startswith(b'#!') and re.search(r'/snap/bin/([\w-]+)', head.decode('utf-8', 'replace'))
    return Path(os.path.expanduser('~')) / 'snap' / named.group(1) / 'common' if named else None


# --- its DevTools -----------------------------------------------------------------------------------------------------

class Wire:
    """The client's half of a WebSocket (RFC 6455), as much of it as DevTools need: whole texts, both ways."""

    def __init__(self, port: int, path: str):
        self.sock = socket.create_connection(('127.0.0.1', port), 10)
        key = base64.b64encode(os.urandom(16)).decode()
        self.sock.sendall(f'GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
                          f'Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n'.encode())
        self.data, self.parts = b'', []
        head = time.monotonic() + 10
        while b'\r\n\r\n' not in self.data:
            if not self.more(head):
                raise ConnectionError('the browser did not open its DevTools')
        status, self.data = self.data.split(b'\r\n\r\n', 1)
        if b' 101 ' not in status.split(b'\r\n', 1)[0]:
            raise ConnectionError('the browser refused its DevTools')

    def more(self, until: float) -> bool:
        """Read what has come; False when nothing did by `until`."""
        left = until - time.monotonic()
        if left <= 0:
            return False
        self.sock.settimeout(left)
        try:
            data = self.sock.recv(1 << 18)
        except (socket.timeout, TimeoutError):
            return False
        if not data:
            raise ConnectionError('the browser is gone')
        self.data += data
        return True

    def frame(self):
        """(whether it ends a message, its kind, its data) of the next frame, or None until all of it is there."""
        data = self.data
        if len(data) < 2:
            return None
        size, at = data[1] & 127, 2
        if size > 125:
            wide = 2 if size == 126 else 8
            if len(data) < 2 + wide:
                return None
            size, at = int.from_bytes(data[2:2 + wide], 'big'), 2 + wide
        if len(data) < at + size:
            return None
        self.data = data[at + size:]
        return bool(data[0] & 128), data[0] & 15, data[at:at + size]

    def send(self, text: str, kind: int = 1) -> None:
        data, mask = text.encode() if isinstance(text, str) else text, os.urandom(4)
        size = len(data)
        head = bytes([128 | kind]) + (bytes([128 | size]) if size < 126 else bytes([254]) + struct.pack('>H', size)
                                      if size < 65536 else bytes([255]) + struct.pack('>Q', size))
        pad = (mask * (size // 4 + 1))[:size]
        masked = (int.from_bytes(data, 'big') ^ int.from_bytes(pad, 'big')).to_bytes(size, 'big')
        self.sock.settimeout(30)
        self.sock.sendall(head + mask + masked)

    def read(self, until: float):
        """The next text, or None when none has come by `until` (a time.monotonic())."""
        while True:
            frame = self.frame()
            if frame is None:
                if not self.more(until):
                    return None
                continue
            last, kind, data = frame
            if kind == 8:
                raise ConnectionError('the browser closed its DevTools')
            if kind == 9:
                self.send(data, kind=10)
            elif kind in (0, 1, 2):
                self.parts.append(data)
                if last:
                    text, self.parts = b''.join(self.parts), []
                    return text.decode('utf-8', 'replace')


# A window of its own, with nothing of the person's: a new empty profile, no sync, no keychain, nothing fetched for itself. A window
# that lies behind another one gets as much of the computer as the one in front: else it stands almost still where much is going on.
FLAGS = ('--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--mute-audio',
         '--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--disable-sync',
         '--disable-extensions', '--disable-features=Translate,MediaRouter,OptimizationHints', '--disable-popup-blocking',
         '--hide-scrollbars', '--metrics-recording-only', '--password-store=basic', '--use-mock-keychain',
         '--enable-unsafe-swiftshader', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
         '--disable-background-timer-throttling')


def place():
    """Where a look keeps its own files while it works: in the folder that its caller throws away, else among the temporary ones."""
    given = os.environ.get('FORGE_SCREENSHOTS_TEMP')
    return given if given and os.path.isdir(given) else None


class Browser:
    """A browser driven over its DevTools: without a window and with an empty profile, unless the caller asks for a window that
    somebody sees (`visible`), or for a profile that stays (`profile`, a folder: forge_capture.py, for a page behind a sign-in)."""

    def __init__(self, path: str, profile=None, visible: bool = False):
        own = snapped(path)
        if own:
            own.mkdir(parents=True, exist_ok=True)
        self.home = Path(tempfile.mkdtemp(prefix='look-', dir=own or place()))
        self.windows, self.replies, self.last = {}, {}, 0
        self.visible, self.stays, self.profile = visible, profile is not None, Path(profile) if profile else self.home / 'profile'
        flags = [flag for flag in FLAGS if not visible or flag not in ('--headless=new', '--hide-scrollbars')]
        if self.stays:                                # the port of the last time
            with contextlib.suppress(OSError):
                (self.profile / 'DevToolsActivePort').unlink()
        extra = shlex.split(os.environ.get('FORGE_BROWSER_ARGS', ''), posix=os.name != 'nt')
        self.errors = open(self.home / 'browser.log', 'wb')
        try:
            self.proc = subprocess.Popen([path, *flags, *extra, f'--user-data-dir={self.profile}', 'about:blank'],
                                         stdin=subprocess.DEVNULL, stdout=self.errors, stderr=subprocess.STDOUT,
                                         **forge_proc.popen_group_kwargs())
        except OSError as error:
            self.errors.close()
            shutil.rmtree(self.home, ignore_errors=True)
            raise Unseen(f'{path} did not start: {error}') from None
        try:
            self.wire = self.connect(path, time.monotonic() + 60)
        except BaseException:
            self.close()
            raise

    def connect(self, path: str, until: float) -> Wire:
        there = self.profile / 'DevToolsActivePort'
        while time.monotonic() < until:
            with contextlib.suppress(OSError, ValueError, IndexError):
                port, where = there.read_text(encoding='utf-8').split('\n')[:2]
                return Wire(int(port), where)
            if self.proc.poll() is not None:
                break
            time.sleep(0.05)
        self.errors.flush()
        said = (self.home / 'browser.log').read_text(encoding='utf-8', errors='replace')
        why = 'it does not run as root with its sandbox on (FORGE_BROWSER_ARGS=--no-sandbox turns that off)' \
            if 'no-sandbox is not supported' in said else clean(' '.join(said.split('\n')[-4:]), 200)
        raise Unseen(f'{path} did not open a page' + (f': {why}' if why else ''))

    def post(self, method: str, params=None, session=None) -> int:
        self.last += 1
        message = dict(id=self.last, method=method, params=params or {})
        if session:
            message['sessionId'] = session
        self.wire.send(json.dumps(message))
        return self.last

    def step(self, until: float) -> bool:
        """Take in one message; False when none came by `until`."""
        text = self.wire.read(until)
        if text is None:
            return False
        message = json.loads(text)
        if 'id' in message:
            self.replies[message['id']] = message
        elif message.get('sessionId') in self.windows:
            self.windows[message['sessionId']].event(message['method'], message.get('params') or {})
        return True

    def call(self, method: str, params=None, session=None, seconds: float = 30) -> dict:
        number, until = self.post(method, params, session), time.monotonic() + seconds
        while number not in self.replies:
            if not self.step(until):
                raise Silent(f'the browser did not answer within {seconds:g} s ({method})')
        reply = self.replies.pop(number)
        if 'error' in reply:
            raise Failed(f'the browser refused {method}: {reply["error"].get("message")}')
        return reply.get('result') or {}

    def close(self) -> None:
        with contextlib.suppress(Exception):
            self.post('Browser.close')
            self.proc.wait(timeout=15 if self.stays else 3)       # one that stays writes down first who is signed in
        forge_proc.kill_tree(self.proc.pid)
        with contextlib.suppress(subprocess.TimeoutExpired):
            self.proc.wait(timeout=5)
        forge_proc.kill_tree(self.proc.pid, force=True)
        with contextlib.suppress(subprocess.TimeoutExpired):
            self.proc.wait(timeout=5)
        with contextlib.suppress(Exception):
            self.wire.sock.close()
        self.errors.close()
        for _ in range(20):                       # what is left of it may still write into its profile for a moment
            shutil.rmtree(self.home, ignore_errors=True)
            if not self.home.exists():
                break
            time.sleep(0.1)


# --- one window -------------------------------------------------------------------------------------------------------

PAGE = Path(__file__).with_name('forge_page.js')


def clean(text: str, limit: int = NOTE_CHARS) -> str:
    """Words of the page or of a program for one line of a note: no control characters, not longer than `limit`."""
    text = re.sub(r'\s+', ' ', ''.join(c if c.isprintable() or c.isspace() else ' ' for c in str(text))).strip()
    return text if len(text) <= limit else text[:limit - 1].rstrip() + '…'


def called(name: str, tag: str) -> str:
    """How a note names a control: by its words, else by its tag."""
    name = clean(name, 60).replace('"', "'")
    return f'"{name}"' if name else clean(tag, 80)


def blocked_note(group: dict) -> str:
    """The sentence for the controls that a click does not reach, for one reason."""
    names, more = [called(*one) for one in group['names']], group['count'] - len(group['names'])
    which = ', '.join(names) + f' and {more} more' if more > 0 else ' and '.join(filter(None, [', '.join(names[:-1]), names[-1]]))
    them, itself = ('it', 'itself') if group['count'] == 1 else ('them', 'them')
    lands = f'it lands on {clean(group["lands"], 80)}' if group.get('lands') else 'it lands on nothing'
    if group.get('off'):
        lands += f', because pointer-events is none on {itself if group["off"] == "itself" else clean(group["off"], 80)}'
    elif group.get('over'):
        lands += f', which lies over {them}'
    return f'A click on {which} does not reach {them}: {lands}.'


class Window:
    """One page in one window of one width, and what a person would run into there.

    `url` is the server's address, without a path. After `open`, `needs` says what the page lacks where it is only given
    out as files (a script that is not there, or that a browser cannot run), and `built` that nothing but a server that
    builds it can give it that. After `notes`, `empty` says that it shows nothing at all; `tried` counts the controls that
    were tried. It has nothing of any other window, unless it is a `shared` one: that has what the browser's profile has. `target` is a window that is open already."""

    def __init__(self, browser: Browser, url: str, width: int, height=None, shared: bool = False, target=None):
        self.browser, self.url, self.width = browser, url, width
        self.phone = width <= PHONE
        self.height = height or HEIGHTS.get(width, 844 if self.phone else 800)
        self.waiting, self.asked, self.loaded, self.changed = {}, {}, False, time.monotonic()
        self.errors, self.missing, self.said = [], [], []
        self.needs, self.built, self.empty, self.tried, self.frame = None, False, False, 0, None
        self.context = None if shared else browser.call('Target.createBrowserContext')['browserContextId']
        self.target = target or browser.call('Target.createTarget', dict(url='about:blank', width=width, height=self.height,
                                                               **(dict(newWindow=True) if shared else dict(browserContextId=self.context))))['targetId']
        self.session = browser.call('Target.attachToTarget', dict(targetId=self.target, flatten=True))['sessionId']
        browser.windows[self.session] = self
        for domain in ('Page', 'Runtime', 'Network', 'Log'):
            self.call(f'{domain}.enable')
        self.call('Emulation.setDeviceMetricsOverride', dict(width=width, height=self.height, deviceScaleFactor=1,
                                                             mobile=self.phone))
        self.call('Emulation.setTouchEmulationEnabled', dict(enabled=self.phone))
        if url.startswith('https:'):                  # a development server's own certificate, on this computer
            self.call('Security.setIgnoreCertificateErrors', dict(ignore=True))
        self.frame = self.call('Page.getFrameTree')['frameTree']['frame']['id']

    def call(self, method: str, params=None, seconds: float = 30) -> dict:
        return self.browser.call(method, params, self.session, seconds)

    def close(self) -> None:
        self.browser.windows.pop(self.session, None)
        with contextlib.suppress(Failed, OSError):
            if self.context:
                self.browser.call('Target.disposeBrowserContext', dict(browserContextId=self.context), seconds=10)
            else:
                self.browser.call('Target.closeTarget', dict(targetId=self.target), seconds=10)

    def until(self, ready, seconds: float) -> bool:
        """Take in what the browser tells until `ready()`, for so many seconds at most."""
        until = time.monotonic() + seconds
        while not ready():
            now = time.monotonic()
            if now >= until:
                return False
            self.browser.step(min(until, now + 0.1))
        return True

    def pause(self, seconds: float) -> None:
        self.until(lambda: False, seconds)

    # What the browser tells while the page lives.

    def place(self, url: str) -> str:
        """One of the page's own files by its path, another site's by its address."""
        url = url.split('#')[0]
        for own in (self.url, self.url.replace('//localhost', '//127.0.0.1'), self.url.replace('//127.0.0.1', '//localhost')):
            if url == own or url.startswith(own + '/'):
                return url[len(own):].split('?')[0] or '/'
        return clean(url.split('?')[0], 120)

    def mine(self, text: str) -> str:
        """`text` without the server's address, which is another one the next time."""
        return text.replace(self.url + '/', '/').replace(self.url, '/')

    @staticmethod
    def add(notes: list, note: str) -> None:
        if note not in notes:
            notes.append(note)

    def event(self, method: str, params: dict) -> None:
        number, kind = params.get('requestId'), params.get('type') or ''
        if method == 'Network.requestWillBeSent':
            self.asked[number] = (params['request']['url'], kind)
            self.waiting[number] = self.changed = time.monotonic()
        elif method == 'Network.responseReceived':
            status, url = params['response'].get('status') or 0, params['response'].get('url') or ''
            if status >= 400:
                self.lost(url, f'the server answered {status}', kind)
            elif kind in ('Script', 'Stylesheet') and self.place(url).lower().endswith(BUILT):
                self.needs, self.built = f'a browser cannot run {self.place(url)} as it is', True
        elif method in ('Network.loadingFinished', 'Network.loadingFailed'):
            self.waiting.pop(number, None)
            self.changed = time.monotonic()
            why = params.get('blockedReason') or params.get('errorText') or 'no answer'
            if method == 'Network.loadingFailed' and number in self.asked and not params.get('canceled') \
                    and 'ERR_ABORTED' not in why:
                self.lost(self.asked[number][0], clean(why, 80), kind)
        elif method == 'Page.loadEventFired':
            self.loaded, self.changed = True, time.monotonic()
        elif method in ('Page.frameStartedLoading', 'Page.frameStoppedLoading') and params.get('frameId') == self.frame:
            self.loaded = method == 'Page.frameStoppedLoading'
        elif method == 'Page.javascriptDialogOpening':
            # The page stands still until somebody answers: yes to what only informs, no to a question.
            self.browser.post('Page.handleJavaScriptDialog', dict(accept=kind in ('alert', 'beforeunload')), self.session)
            self.add(self.said, f'The page opens a dialog ({kind}): {clean(params.get("message") or "", 160)}')
        elif method == 'Runtime.exceptionThrown':
            self.error(params.get('exceptionDetails') or {})
        elif method == 'Runtime.consoleAPICalled' and kind in ('error', 'assert'):
            text = ' '.join(str(arg.get('value', arg.get('description', ''))) for arg in params.get('args') or [])
            if text.strip():
                self.add(self.said, f'Console error: {clean(self.mine(text), 220)}')
        elif method == 'Log.entryAdded':
            entry = params.get('entry') or {}
            if entry.get('level') == 'error' and entry.get('source') != 'network':      # that one is told as a file already
                self.add(self.said, f'Browser error: {clean(self.mine(entry.get("text") or ""), 220)}')

    def lost(self, url: str, why: str, kind: str) -> None:
        """A file that the page asked for and did not get."""
        name = self.place(url)
        if name.endswith('/favicon.ico') or url.startswith(('data:', 'blob:', 'chrome')):
            return
        if not name.startswith('/') and not why.startswith('the server'):
            return                                    # another site's: perhaps only this computer has no way to it
        self.add(self.missing, f'{name} did not load: {why}.')
        if name.startswith('/') and kind in ('Script', 'Stylesheet', 'Document'):
            self.needs = self.needs or f'{name} did not load'

    def error(self, details: dict) -> None:
        text = (details.get('exception') or {}).get('description') or details.get('text') or 'an error'
        text = clean(self.mine(text.split('\n')[0]), 220)
        where = self.place(details['url']) if details.get('url') else ''
        if 'module specifier' in text:                # `import x from 'three'`: a bundler's work, or an import map's
            self.needs, self.built = text, True
        self.add(self.errors, f'Script error: {text}' + (f' ({where}:{details.get("lineNumber", 0) + 1})' if where else ''))

    # What a person does.

    def open(self, route: str) -> None:
        self.loaded = False
        answer = self.call('Page.navigate', dict(url=self.url + route), seconds=OPEN_SECONDS)
        if answer.get('errorText'):
            raise Failed(f'{route} did not open: {answer["errorText"]}')
        self.loaded = self.loaded or not answer.get('loaderId')       # another place of the page that is open: it loads nothing
        self.settle()

    def settle(self) -> None:
        """Wait until the page has loaded and nothing more comes: no request under way, its fonts there."""
        self.until(lambda: self.loaded, LOAD_SECONDS)

        def quiet() -> bool:
            now = time.monotonic()
            return now - self.changed > QUIET_SECONDS and not any(
                now - since < 5 and self.asked[number][1] not in ('WebSocket', 'EventSource', 'Media', 'Ping')
                for number, since in self.waiting.items())
        self.until(quiet, 8)
        with contextlib.suppress(Failed):
            self.call('Runtime.evaluate', dict(expression='document.fonts.ready.then(() => true)', awaitPromise=True,
                                               returnByValue=True), seconds=3)
        self.pause(0.4)
        self.ask('clear')

    def ask(self, what: str, *args):
        """What one of forge_page.js's functions answers."""
        world = self.call('Page.createIsolatedWorld', dict(frameId=self.frame, worldName='forge'))['executionContextId']
        code = PAGE.read_text(encoding='utf-8').rstrip() + f'.{what}({", ".join(json.dumps(arg) for arg in args)})'
        answer = self.call('Runtime.evaluate', dict(expression=code, contextId=world, returnByValue=True), seconds=20)
        if 'exceptionDetails' in answer:
            told = answer['exceptionDetails']
            raise Failed('the page could not be read: '
                         + clean((told.get('exception') or {}).get('description') or told.get('text') or ''))
        return answer['result'].get('value')

    def picture(self) -> bytes:
        return base64.b64decode(self.call('Page.captureScreenshot', dict(format='png'), seconds=60)['data'])

    def scroll(self, to=None):
        """One window further down, or to a position. -> the position before, None where nothing moved."""
        was = self.ask('scroll', to)
        if was is not None:
            self.pause(0.6)                           # what comes in while somebody scrolls
        return was

    def press(self, text: str):
        """Press what is called `text`. -> None, or the note that says why it could not be pressed."""
        found = self.ask('find', text)
        if found and not found.get('at'):
            self.pause(1.5)                           # still on its way in, perhaps
            found = self.ask('find', text)
        if not found:
            return f'Nothing on the page is called "{clean(text, 60)}", so it was not pressed.'
        if found.get('disabled'):
            return f'"{clean(found["name"] or text, 60)}" is disabled, so it was not pressed.'
        if not found.get('at'):
            return blocked_note(dict(found, names=[[found['name'] or text, '']], count=1))
        (x, y), self.changed = found['at'], time.monotonic()
        if self.phone:
            self.call('Input.dispatchTouchEvent', dict(type='touchStart', touchPoints=[dict(x=x, y=y)]))
            self.call('Input.dispatchTouchEvent', dict(type='touchEnd', touchPoints=[]))
        else:
            for kind, button, clicks in (('mouseMoved', 'none', 0), ('mousePressed', 'left', 1), ('mouseReleased', 'left', 1)):
                self.call('Input.dispatchMouseEvent', dict(type=kind, x=x, y=y, button=button, clickCount=clicks))
        self.pause(0.3)
        self.settle()
        return None

    def notes(self) -> list:
        """What stands out now, what matters most first."""
        found = self.ask('check')
        if found['blocked'] or found['empty']:
            self.pause(1.5)                           # still on its way in, perhaps: only what stays is said
            found = self.ask('check')
        self.empty, self.tried = found['empty'], self.tried + found['tried']
        notes = [blocked_note(group) for group in found['blocked']]
        if self.empty:
            notes.append('The page is empty: it shows no text and no picture.')
        notes += self.errors + self.missing[:4]
        if len(self.missing) > 4:
            notes.append(f'{len(self.missing) - 4} more files did not load.')
        if self.phone and found['laid'] > self.width + 2:
            notes.append(f'A phone of {self.width} px shows the page small, laid out {found["laid"]} px wide: '
                         'it has no viewport setting.')
        elif found['sideways']:
            past = clean(found['sideways']['by'], 80)
            notes.append(f'The page is {found["sideways"]["page"]} px wide in a window of {self.width}, so it scrolls sideways'
                         + (f'; {past} goes past the edge.' if past else '.'))
        notes = [clean(note) for note in dict.fromkeys(notes + self.said[:4])]
        return notes if len(notes) <= MAX_NOTES else notes[:MAX_NOTES - 1] + [f'{len(notes) - MAX_NOTES + 1} more notes.']
