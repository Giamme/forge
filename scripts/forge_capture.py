"""forge screens capture: the pages of a running app as plain HTML and CSS, for a design board.

    forge screens capture --name NAME (--url ADDRESS | --start [COMMAND]) [--route /PATH]... [--crawl [N]] [--width N]...
                          [--scheme light|dark|both] [--step "WORDS"]... [--state NAME] [--stories] [--match PATTERN]
                          [--limit N] [--list] [--here] [--visible] [--signed-in] [--keep-data] [--out DIR] [--json]
                          [--repo DIR]
    forge screens capture --forget [--repo DIR]

forge opens each page in the browser of this computer and writes down what it shows: the elements that are there, the
rules that dress them, the fonts and pictures, and a picture of the whole. Then it opens what it has written, with no
network and no scripts, and says how much of it stands where it stood. All of it goes to design/captures/NAME, which git
does not take in; Design makes boards of it.

  --url        the address of the app that runs already (http://localhost:5173)
  --start      starts it: with COMMAND, the one that `forge screens on` keeps, or package.json's. In a throwaway copy of the
               project, as for a review; --here does it in the project's own folder, which has its .env.local and the like
  --route      a page of it (default /). --crawl finds them: the links of the pages it comes to, N pages at most (20), one of
               each kind (/orders/1, not /orders/2 too). --list only says which there are
  --width      the window's width (default 1440 and 390). --scheme light, dark or both
  --step       what to do before the picture is taken, in this order: press "Filter", type "Search" "tea", hover "Menu",
               wait "Saved", scroll. --state gives the screen a name of its own beside the page as it opens
  --stories    each story of a Storybook, one screen each (--match "Button*", at most --limit 60)
  --routes, --widths, --schemes   the same as lists with commas: --routes=/,/orders --widths=1440,390 --schemes=light,dark. --routes= with
               nothing after it finds them, as --crawl does
  --visible    opens a window for you: sign in, walk around, press "Take this screen". The sign-in stays in a browser profile
               of this project, in forge's own data; --signed-in uses it again, --forget deletes it
  --keep-data  leaves personal data as it is. Else names, email addresses, telephone numbers, amounts, ids and keys are
               replaced by others of the same shape, and people's pictures by a drawing (forge_scrub.py)

A screen that is taken again takes the place of the old one; the others stay. With --json, where a program waits, no new screen is
begun after nine minutes, and what is left out is said. --json prints a line for each view,
{"at", "of", "screen", "width", "scheme"}, then one with {status, reason, dir, name, match, screens, scrubbed, kept, problems}; with --list also {routes: [{route, title, like}]}.
Exit codes: 0 there are screens, 1 none came out of it, 2 usage, 3 it cannot be done here as things are.
"""
from __future__ import annotations

import argparse
import base64
from collections import Counter
import contextlib
import datetime
import fnmatch
import functools
import hashlib
import http.client
import http.server
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import ssl
import sys
import tempfile
import threading
import time
from urllib.parse import parse_qs, quote, unquote, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
import forge_look  # noqa: E402
import forge_proc  # noqa: E402
import forge_registry  # noqa: E402
from forge_browser import Browser, Failed, Silent, Unseen, Window, clean, find_browser, snapped  # noqa: E402
from forge_scrub import Scrubber, plain_address, plain_words  # noqa: E402

SCRIPT = Path(__file__).with_name('forge_capture.js')
WIDTHS = (1440, 390)
STORY_WIDTHS = (800,)
HEIGHTS = {1440: 900}
FOLDER = Path('design') / 'captures'
NAME = re.compile(r'[a-z0-9][a-z0-9-]{0,63}')
MOST = 2 << 20                  # bytes of one file of a board
CRAWL = 20
STORIES = 60
WAITED_FOR = 540                # seconds after which no new screen is begun while a program waits: Forge's app gives it ten minutes
PATIENCE = 6                    # seconds for a page that shows nothing yet, or says that it is loading
ROLLS = 25                      # windows further down, at most, so that what loads late does


# --- what the words of the command mean -------------------------------------------------------------------------------

STEP = re.compile(r'\s*(press|click|tap|open|type|write|fill|hover|point at|wait|scroll|key)\b(?:\s+(?:for|on|in|into|at|to|the)\b)*\s*(.*)', re.IGNORECASE | re.DOTALL)


class Wrong(Exception):
    """The command says something that means nothing. The text says what."""


def step_of(text: str) -> tuple:
    """('press', 'Filter'), ('type', 'Search', 'tea'), ('hover', 'Menu'), ('wait', 'Saved' or seconds), ('scroll',)."""
    found = STEP.fullmatch(text)
    if not found:
        raise Wrong(f'"{text}" is no step: press "Filter", type "Search" "tea", hover "Menu", wait "Saved" or scroll')
    verb = found.group(1).lower()
    verb = {'click': 'press', 'tap': 'press', 'open': 'press', 'write': 'type', 'fill': 'type', 'point at': 'hover'}.get(verb, verb)
    rest = found.group(2).strip()
    words = [next(filter(None, match), '') for match in re.findall(forge_look.QUOTE, rest)]
    if not words and rest:
        words = [rest]
    if verb == 'scroll':
        return ('scroll',)
    if verb == 'wait' and rest and re.fullmatch(r'\d+(?:\.\d+)?\s*(?:s|seconds?)?', rest):
        return ('wait', min(30.0, float(re.match(r'[\d.]+', rest).group())))
    if len(words) != (2 if verb == 'type' else 1):
        raise Wrong(f'"{text}": ' + ('type needs a field and what to type: type "Search" "tea"' if verb == 'type' else f'{verb} needs one name in quotes: {verb} "Filter"'))
    return (verb, *words)


def path_of(route: str) -> str:
    """The route's path without a question; for an app whose routes come after the hash, that path too: /#/orders?open=1 is
    /#/orders."""
    path, hash_mark, after = route.partition('#')
    path = path.partition('?')[0]
    return path + '#' + after.partition('?')[0] if hash_mark and after.lstrip('!').startswith('/') else path


def slug_of(route: str, state=None) -> str:
    """The id of a screen: a frame's, so lower case letters, digits and dashes."""
    path = path_of(route)
    base = forge_look.slug(re.sub(r'\.html?$', '', path), 48) or 'home'
    return '-'.join(filter(None, [base, forge_look.slug(state or '', 14 if len(base) > 48 else 60 - len(base))]))[:63].strip('-')


MADE = re.compile(r'\d+|[0-9a-f]{8,}|[0-9a-fA-F]{8}-[0-9a-fA-F-]{27}|[A-Za-z]{1,6}[-_]\d+|[a-z]{2,8}_[A-Za-z0-9]{5,}|(?=[\w-]*\d)[\w-]{10,}|[\w.+-]+@[\w.-]+')
NOT_PAGES = re.compile(r'\.(?:pdf|zip|gz|tgz|csv|xlsx?|docx?|pptx?|png|jpe?g|gif|webp|avif|svg|ico|bmp|mp[34]|webm|mov|ogg|wav|xml|json|ya?ml|txt|md|m?js|css|map|woff2?|ttf|exe|dmg|pkg|apk|rss|atom|ics)$', re.IGNORECASE)
# A visit to one of these does something. A capture only looks.
DOES = re.compile(r'(?:^|[/_-])(?:log-?out|sign-?out|log-?off|delete|remove|destroy|unsubscribe|revoke|cancel|impersonate|download|export|api|auth/callback|oauth)(?:$|[/_-])', re.IGNORECASE)
SIGN_IN = re.compile(r'(?:^|[/_.-])(?:log-?in|sign-?in|auth|authorize|sso|session/new|account/login|identity|oauth2?)(?:$|[/_.?-])', re.IGNORECASE)


def kind_of(route: str) -> str:
    """The route with what makes it one of many taken out: /orders/:one."""
    path = re.sub(r'/index\.html?$', '/', path_of(route))
    return '/'.join(':one' if MADE.fullmatch(unquote(part)) else part for part in path.rstrip('/').split('/')) or '/'


def is_page(route: str) -> bool:
    path = path_of(route)
    return route.startswith('/') and not route.startswith('//') and not NOT_PAGES.search(path) and not DOES.search(path)


class Routes:
    """The routes that a walk through an app has come to, one of each kind."""

    def __init__(self, most: int):
        self.most, self.kinds, self.waiting, self.found, self.shapes = most, {}, [], [], {}

    def add(self, route: str) -> None:
        """A route that a page links to."""
        if not is_page(route):
            return
        kind = kind_of(route)
        if kind in self.kinds:
            if path_of(route).rstrip('/') != path_of(self.kinds[kind]['route']).rstrip('/'):
                self.kinds[kind].setdefault('others', set()).add(route)
            return
        self.kinds[kind] = one = dict(route=route)
        self.waiting.append(one)

    def next(self):
        """The next one to look at, or None: enough are found, or there are no more."""
        while self.waiting and len(self.found) < self.most and len(self.kinds) - len(self.waiting) < self.most * 3:
            one = self.waiting.pop(0)
            parent = path_of(one['route']).rstrip('/').rpartition('/')[0]
            # Three pages of a folder looked the same already: the next one will too.
            same = next((first for (up, _shape), first in self.shapes.items() if up == parent and len(first.get('others', ())) >= 2), None)
            if same is not None and parent:
                same['others'].add(one['route'])
                continue
            return one
        return None

    def seen(self, one: dict, facts: dict) -> None:
        """What that page is: another one of a kind that is here already, or a new one."""
        parent = path_of(one['route']).rstrip('/').rpartition('/')[0]
        there = kind_of(plain_address(facts['route']))        # where it led to: /runs opens /runs/all
        first = self.kinds.get(there) if there != kind_of(one['route']) else None
        if first in self.found:
            return
        if first in self.waiting:
            self.waiting.remove(first)
        self.kinds[there] = one
        first = self.shapes.get((parent, facts['shape'])) if parent else None
        if first is not None:
            first.setdefault('others', set()).add(one['route'])
            return
        self.shapes.setdefault((parent, facts['shape']), one)
        one.update(title=facts['title'] or facts['heading'], heading=facts['heading'])
        self.found.append(one)

    def told(self) -> list:
        titles(self.found)
        return [dict(route=one['route'], title=one['title'], like=len(one.get('others', ()))) for one in self.found]


def stories_of(text: str, pattern: str = '') -> list:
    """[(id, component, story, file)] of a Storybook's index.json, or of an older one's stories.json; the stories of a component
    together. `pattern` is a part of "Forms/Button: Primary", or has * in it."""
    try:
        told = json.loads(text)
        entries = told.get('entries') or told.get('stories')
        entries = list(entries.values()) if isinstance(entries, dict) else []
    except (ValueError, AttributeError):
        return []
    found = {}
    for entry in entries:
        if not isinstance(entry, dict) or entry.get('type') == 'docs' or (entry.get('parameters') or {}).get('docsOnly') or not entry.get('id'):
            continue
        title, name = str(entry.get('title') or entry.get('kind') or ''), str(entry.get('name') or entry.get('story') or entry['id'])
        file = str(entry.get('componentPath') or entry.get('importPath') or (entry.get('parameters') or {}).get('fileName') or '')
        found.setdefault(title, []).append((str(entry['id']), title, name, file))
    every = [story for title in found for story in found[title]]
    if not pattern:
        return every
    low = pattern.lower()
    test = (lambda words: fnmatch.fnmatch(words, low if low.endswith('*') else low + '*') or fnmatch.fnmatch(words, '*/' + low + '*')) if '*' in low else (lambda words: low in words)
    return [story for story in every if test(f'{story[1]}: {story[2]}'.lower())]


def titles(screens: list) -> None:
    """Give screens that are called the same a name to tell them by."""
    count = {}
    for screen in screens:
        count.setdefault(screen['title'], []).append(screen)
    for title, same in count.items():
        if len({(screen['route'], screen.get('state')) for screen in same}) > 1:
            for screen in same:
                more = screen.pop('heading', '')
                more = more if more and more not in title else screen['route']
                if not screen.get('state') and more != '/':       # the start page goes by the app's own name
                    screen['title'] = clean(f'{title}: {more}' if title else more, 80)
    for screen in screens:
        screen.pop('heading', None)


def source_file(told: str, repo: Path) -> str:
    """The file of a component as a path in the project, from what a development build says: an address of its server, a path of
    this computer. '' for one that is not the project's own."""
    text = unquote(re.sub(r'\?.*$', '', told or ''))
    text = re.sub(r'^(?:webpack-internal:///(?:\([\w-]+\)/)?|rsc://React/\w+/|about://React/\w+/|turbopack://|\[project\]/|file://)', '', text)
    text = re.sub(r'^https?://[^/]+/', '', text).replace('\\', '/')
    text = re.sub(r'^/?(?:@fs|_next/static/chunks)/', '/', text)
    root = repo.as_posix().rstrip('/')
    for base in (root, os.path.realpath(root)):
        if text.startswith(base + '/'):
            text = text[len(base) + 1:]
    text = re.sub(r'^\./', '', text)
    if 'node_modules' in text or not re.search(r'\.(?:[cm]?[jt]sx?|vue|svelte|astro)$', text):
        return ''
    if text.startswith('/') or re.match(r'[A-Za-z]:/', text):
        return ''
    if not (repo / text).is_file():                   # an app in a folder of its own says it from there
        tail = [name for name in project_files(repo) if name.endswith('/' + text)]
        return tail[0] if len(tail) == 1 else text
    return text


@functools.lru_cache(maxsize=4)
def project_files(repo: Path) -> list:
    return [name for name in forge_look.git(repo, 'ls-files', '-co', '--exclude-standard', '-z').split('\0') if name]


# --- files ------------------------------------------------------------------------------------------------------------

ENDS = {'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/avif': '.avif', 'image/svg+xml': '.svg',
        'image/x-icon': '.ico', 'image/vnd.microsoft.icon': '.ico', 'font/woff2': '.woff2', 'font/woff': '.woff', 'font/ttf': '.ttf', 'font/otf': '.otf',
        'application/font-woff2': '.woff2', 'application/font-woff': '.woff', 'application/x-font-ttf': '.ttf', 'application/vnd.ms-fontobject': '.eot'}
STARTS = ((b'\x89PNG', '.png'), (b'\xff\xd8\xff', '.jpg'), (b'GIF8', '.gif'), (b'wOF2', '.woff2'), (b'wOFF', '.woff'), (b'OTTO', '.otf'), (b'\0\1\0\0', '.ttf'))


def file_name(address: str, data: bytes, kind: str = '') -> str:
    """What a file is called in assets/: as it was, with a part of its own that says what is in it."""
    where = urlsplit(address if not address.startswith(('data:', 'blob:')) else '')
    inner = parse_qs(where.query).get('url', [''])[0]     # an address of a server that makes pictures smaller
    name = unquote(inner or where.path).rsplit('/', 1)[-1]
    stem, dot, end = name.rpartition('.')
    found = ENDS.get(kind.split(';')[0].strip().lower()) or next((end for start, end in STARTS if data.startswith(start)), '') or \
        ('.webp' if data[8:12] == b'WEBP' else '.avif' if data[4:12] == b'ftypavif' else '.svg' if b'<svg' in data[:600] else '')
    if not found and dot and re.fullmatch(r'[A-Za-z0-9]{2,5}', end):
        found = '.' + end.lower()
    stem = re.sub(r'[^A-Za-z0-9_-]+', '-', stem if dot else name).strip('-')[:40]
    return f'{stem or "file"}-{hashlib.sha256(data).hexdigest()[:8]}{found or ".bin"}'


class Shelf:
    """The folder of a capture on a loopback port, with `more` beside its files. What it gives out may load nothing from anywhere
    else, and runs no script: so a page of it shows only what was written down."""

    def __init__(self, folder: Path):
        self.folder, self.more = folder.resolve(), {}
        shelf = self

        class Give(http.server.BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'

            def log_message(self, *_args):
                pass

            def do_GET(self):  # noqa: N802
                path = unquote(urlsplit(self.path).path)
                data = shelf.more.get(path)
                if data is None:
                    with contextlib.suppress(OSError, ValueError):
                        file = (shelf.folder / path.lstrip('/')).resolve()
                        if shelf.folder in file.parents:
                            data = file.read_bytes()
                self.send_response(404 if data is None else 200)
                self.send_header('Content-Type', forge_look.TYPES.get(Path(path).suffix.lower(), 'application/octet-stream'))
                self.send_header('Content-Length', str(len(data or b'')))
                self.send_header('Cache-Control', 'no-store')
                self.send_header('Content-Security-Policy', "default-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'none'")
                self.end_headers()
                if data:
                    self.wfile.write(data)
        self.server = forge_look.Loopback(('127.0.0.1', 0), Give)
        self.url = f'http://127.0.0.1:{self.server.server_address[1]}'
        threading.Thread(target=self.server.serve_forever, kwargs=dict(poll_interval=0.1), daemon=True).start()

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()


def fetch(address: str, seconds: float = 6, most: int = 8 << 20) -> str:
    """A text of the app's own server that no page asks for: its sitemap, a Storybook's index. '' where there is none."""
    where = urlsplit(address)
    make = http.client.HTTPSConnection if where.scheme == 'https' else http.client.HTTPConnection
    more = dict(context=ssl._create_unverified_context()) if where.scheme == 'https' else {}
    with contextlib.suppress(OSError, http.client.HTTPException, ValueError), \
            contextlib.closing(make(where.hostname, where.port, timeout=seconds, **more)) as link:
        link.request('GET', quote(where.path or '/', safe='/%~') + ('?' + where.query if where.query else ''), headers={'Accept': '*/*'})
        reply = link.getresponse()
        if reply.status == 200:
            return reply.read(most).decode('utf-8', 'replace')
    return ''


# --- a page -----------------------------------------------------------------------------------------------------------

class Page(Window):
    """A page of the app, or of what forge has written of it."""

    def __init__(self, browser, url: str, width: int, height=None, shared: bool = False, target=None):
        self.status, self.numbers, self.kinds, self.sheets, self.framework, self.used = None, {}, {}, None, '', False
        super().__init__(browser, url, width, height or HEIGHTS.get(width), shared, target)

    def event(self, method: str, params: dict) -> None:
        if method == 'Network.responseReceived':
            reply = params['response']
            self.numbers[reply.get('url')] = params.get('requestId')
            self.kinds[reply.get('url')] = reply.get('mimeType') or ''
            if params.get('type') == 'Document' and params.get('frameId') == self.frame:
                self.status = reply.get('status')
        elif method == 'CSS.styleSheetAdded' and self.sheets is not None:
            self.sheets[params['header']['styleSheetId']] = params['header']
        super().event(method, params)

    def call(self, method: str, params=None, seconds: float = 60) -> dict:
        return super().call(method, params, seconds)

    def run(self, what: str, *args, seconds: float = 60, own: bool = True, world: str = 'forge-capture'):
        """What one of forge_capture.js's functions answers: in a world of forge's own, or in the page's."""
        code = f'(globalThis.forgeCapture ??= {source()})' if own else source()
        ask = dict(expression=f'{code}.{what}({", ".join(json.dumps(arg) for arg in args)})', returnByValue=True, awaitPromise=True)
        if own:
            ask['contextId'] = self.call('Page.createIsolatedWorld', dict(frameId=self.frame, worldName=world))['executionContextId']
        answer = self.call('Runtime.evaluate', ask, seconds=seconds)
        if 'exceptionDetails' in answer:
            told = answer['exceptionDetails']
            raise Failed(f'the page could not be read ({what}): ' + clean((told.get('exception') or {}).get('description') or told.get('text') or '', 400))
        return answer['result'].get('value')

    def freeze(self, on: bool) -> None:
        self.call('Emulation.setScriptExecutionDisabled', dict(value=on))

    def body_of(self, address: str):
        """The bytes of a file that the page has loaded, or would. None where nobody gives them."""
        if address.startswith('data:'):
            head, _comma, data = address.partition(',')
            with contextlib.suppress(ValueError):
                return base64.b64decode(unquote(data)) if head.endswith(';base64') else unquote(data).encode()
            return None
        ways = [lambda: self.call('Network.getResponseBody', dict(requestId=self.numbers[address])),
                lambda: self.call('Page.getResourceContent', dict(frameId=self.frame, url=address))]
        if not address.startswith('blob:'):
            ways.append(lambda: self.loaded_anew(address))
        for way in ways:
            try:
                told = way()
            except Silent:                            # it answers nothing any more, whatever else it is asked
                raise
            except (Failed, KeyError):
                continue
            text = told.get('body', told.get('content'))
            data = base64.b64decode(text) if told.get('base64Encoded') else (text or '').encode()
            if data:
                return data
        return None

    def loaded_anew(self, address: str) -> dict:
        told = self.call('Network.loadNetworkResource', dict(frameId=self.frame, url=address, options=dict(disableCache=False, includeCredentials=True)))['resource']
        parts, handle = [], told.get('stream')
        while handle:
            part = self.call('IO.read', dict(handle=handle))
            parts.append(base64.b64decode(part['data']) if part.get('base64Encoded') else part['data'].encode())
            if part.get('eof'):
                self.call('IO.close', dict(handle=handle))
                break
        if not told.get('success') or (told.get('httpStatusCode') or 200) >= 400:
            raise Failed('it did not load')
        return dict(body=base64.b64encode(b''.join(parts)).decode(), base64Encoded=True)

    def texts_of_sheets(self) -> list:
        """[(address or '', text)] of every stylesheet, as it was written."""
        if self.sheets is None:
            self.sheets = {}
            self.call('DOM.enable')
            self.call('CSS.enable')
            self.pause(0.2)
        found = []
        for number, head in list(self.sheets.items()):
            try:
                found.append((head.get('sourceURL') or '', self.call('CSS.getStyleSheetText', dict(styleSheetId=number))['text']))
            except Silent:
                raise
            except Failed:                            # one that the page has taken away
                continue
        return found

    def shot(self, width: float, height: float, x: float = 0, y: float = 0) -> bytes:
        clip = dict(x=x, y=y, width=max(1, width), height=max(1, height), scale=1)
        return base64.b64decode(self.call('Page.captureScreenshot', dict(format='png', captureBeyondViewport=True, clip=clip), seconds=60)['data'])

    # What a person does.

    def act(self, step: tuple) -> None:
        verb, *words = step
        self.used = True
        if verb == 'press':
            told = self.press(words[0])
        elif verb == 'hover':
            told = self.point_at(words[0])
        elif verb == 'type':
            told = self.press(words[0])
            if not told:
                self.run('fill', words[1])
                self.call('Input.insertText', dict(text=words[1]))
                self.pause(0.3)
                self.settle()
        elif verb == 'key':
            name = {'esc': 'Escape', 'escape': 'Escape', 'enter': 'Enter', 'tab': 'Tab', 'down': 'ArrowDown', 'up': 'ArrowUp'}.get(words[0].lower(), words[0])
            for kind in ('keyDown', 'keyUp'):
                self.call('Input.dispatchKeyEvent', dict(type=kind, key=name, code=name, text='\r' if name == 'Enter' and kind == 'keyDown' else ''))
            told = self.settle()
        elif verb == 'scroll':
            told = self.run('roll') and self.pause(0.6)
        elif isinstance(words[0], float):
            told = self.pause(words[0])
        else:
            words, end = words[0], time.monotonic() + 15
            while not (there := self.run('says', words)) and time.monotonic() < end:
                self.pause(0.25)
            told = None if there else f'"{clean(words, 60)}" did not come within 15 s'
        if told:
            raise Failed(told.rstrip('.'))

    def point_at(self, text: str):
        found = self.ask('find', text)
        if not found or not found.get('at'):
            return f'Nothing on the page that the pointer reaches is called "{clean(text, 60)}"'
        x, y = found['at']
        self.call('Input.dispatchMouseEvent', dict(type='mouseMoved', x=x, y=y, button='none', clickCount=0))
        self.pause(0.5)
        self.settle()
        self.stay_hovered()
        return None

    def stay_hovered(self) -> None:
        """What the pointer is over now stays so, also when the page goes back to its start under it."""
        self.texts_of_sheets()
        self.call('DOM.getDocument', dict(depth=0))
        world = self.call('Page.createIsolatedWorld', dict(frameId=self.frame, worldName='forge-capture'))['executionContextId']
        found = self.call('Runtime.evaluate', dict(expression='forgeCapture.hovered()', contextId=world))['result'].get('objectId')
        for one in self.call('Runtime.getProperties', dict(objectId=found, ownProperties=True))['result'] if found else ():
            if one['name'].isdigit() and one['value'].get('objectId'):
                with contextlib.suppress(Failed):
                    number = self.call('DOM.requestNode', dict(objectId=one['value']['objectId']))['nodeId']
                    self.call('CSS.forcePseudoState', dict(nodeId=number, forcedPseudoClasses=['hover']))

    def through(self) -> None:
        """Once down the page and back, so that what loads late is there."""
        self.run('top')
        first = 0
        for _ in range(ROLLS):
            tall = self.run('roll')
            first = first or tall
            if not tall or tall > first * 1.7 + 2000:         # a list that never ends
                break
            self.pause(0.15)
        self.run('top')
        self.pause(0.3)
        self.settle()


class Bench(Page):
    """A window for the copy, whose files are all on this computer, and which nothing changes by itself."""

    def settle(self) -> None:
        self.until(lambda: self.loaded, 20)
        self.run('ready')


@functools.lru_cache(maxsize=1)
def source() -> str:
    text = SCRIPT.read_text(encoding='utf-8')
    return text[text.index('(() => {'):].rstrip()


# --- a capture --------------------------------------------------------------------------------------------------------

def writes(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    new = path.with_name(path.name + '.new')
    new.write_bytes(data if isinstance(data, bytes) else data.encode('utf-8', 'replace'))
    os.replace(new, path)


class Capture:
    """The folder of one capture, and what is taken into it."""

    def __init__(self, repo: Path, out: Path, browser, origin: str, scrubber: Scrubber, shared: bool = False, tell=lambda **_: None):
        self.repo, self.out, self.browser, self.origin, self.scrubber, self.shared, self.tell = repo, out, browser, origin, scrubber, shared, tell
        out.mkdir(parents=True, exist_ok=True)
        writes(out / '.gitignore', '*\n')
        self.data = dict(forge_capture=1, screens=[], files=[])
        with contextlib.suppress(OSError, ValueError):
            was = json.loads((out / 'capture.json').read_text(encoding='utf-8'))
            if was.get('forge_capture') == 1 and isinstance(was.get('screens'), list):
                self.data = was
        self.assets = {one['path']: one for one in self.data.get('files') or []}
        self.kept = list(self.data.get('kept') or [])
        self.said = list(self.data.get('problems') or [])
        self.new, self.problems, self.framework, self.at, self.of = [], [], self.data.get('framework') or '', 0, 0
        self.counted = Counter()                      # what was replaced before this screen
        self.door = None                              # an address that lets somebody in, with a token in it: each window goes through it first
        self.shelf, self.bench, self.apart = Shelf(out), None, None

    def close(self) -> None:
        if self.bench:
            self.bench.close()
        if self.apart:
            self.apart.close()
        self.shelf.close()

    def problem(self, text: str) -> None:
        text = clean(plain_words(text) if self.scrubber.keep else self.scrubber.patterns(plain_words(text)), 300)
        if text not in self.problems:
            self.problems.append(text)

    # --- one screen -------------------------------------------------------------------------------------------------------

    def open(self, route: str, width: int, asked: bool = True, page=None) -> tuple:
        """(a window with the page in it, its facts). Raises Failed where the page is not what was asked for. `page` is a window that
        goes on to this route; without one it is a new window."""
        new = page is None
        page = page or Page(self.browser, self.origin, width, shared=self.shared)
        try:
            if self.door and new:
                page.open(self.door)
            page.errors, page.missing = [], []
            page.open(route)
            page.framework = page.run('told', own=False) or ''
            facts = page.run('facts')
            until = time.monotonic() + PATIENCE       # still on its way in, perhaps
            while (facts['empty'] or facts['busy']) and not facts['trouble'] and time.monotonic() < until:
                page.pause(0.4)
                page.settle()
                facts = page.run('facts')
            why = self.not_it(page, route, facts)
            if why and asked:
                raise Failed(why)
            return page, dict(facts, why=why)
        except BaseException:
            page.close()
            raise

    def not_it(self, page, route: str, facts: dict):
        """Why this is not the page that was asked for, or None."""
        name, here = clean(plain_address(route), 100), facts['route']
        if facts['trouble']:
            return f'{name} shows an error of its development server: {clean(facts["trouble"], 200)}'
        moved = here.partition('?')[0].rstrip('/') != route.partition('?')[0].partition('#')[0].rstrip('/')
        if facts['origin'] != self.origin.replace('//127.0.0.1', '//localhost') and facts['origin'] != self.origin and \
                urlsplit(facts['origin']).hostname not in ('localhost', '127.0.0.1') or not SIGN_IN.search(route) and (
                    moved and SIGN_IN.search(here) or facts['password'] and (moved or page.status == 403) or page.status == 401):
            return f'{name} asks to sign in: ' + ('the sign-in of the last time is over, sign in again with --visible' if self.shared else
                                                 'open it once with --visible, sign in there, and use --signed-in from then on')
        if (page.status or 200) >= 400 and not (page.status in (401, 403) and facts['words'] and SIGN_IN.search(route)):      # the page to sign in at may say so
            return f'{name} is an error page: the server answered {page.status}' + (f' ("{clean(facts["words"], 80)}")' if facts['words'] else '')
        if facts['empty']:
            broken = (page.errors + page.missing)[:1]
            return f'{name} stays empty' + (f': {broken[0]}' if broken else ': it shows no text and no picture')
        return None

    def take(self, route: str, widths, schemes=None, steps=(), state=None, title='', component='', file='', fit=False) -> bool:
        """One screen, at each width and in each scheme. -> whether it came out."""
        views, screen, before, each = [], None, self.at, len(schemes or ('light',))
        for i, width in enumerate(widths):
            for turn in range(2):
                self.at, page = before + i * each, None
                try:
                    page, facts = self.open(route, width)
                    if not fit:
                        page.through()
                    for step in steps:
                        page.act(step)
                    facts = page.run('facts') if steps else facts
                    screen = screen or self.screen(route, state, facts, title, component, file)
                    views += self.views(page, screen, schemes or ('light',), bool(schemes), hold=bool(steps), hover=any(step[0] == 'hover' for step in steps), fit=fit)
                    break
                except Failed as error:
                    if isinstance(error, Silent) and not turn:        # a computer with much to do: once more
                        continue
                    self.at, name = before + (i + 1) * each, plain_address(route)
                    self.problem(': '.join(filter(None, [state, str(error) if name in str(error) else f'{name}: {error}'])))
                    self.tell(at=self.at, of=self.of, screen=screen['id'] if screen else slug_of(name, state), problem=self.problems[-1])
                    break
                finally:
                    if page:
                        page.close()
        if views:
            self.add(screen, views)
        return bool(views)

    def screen(self, route: str, state, facts: dict, title: str = '', component: str = '', file: str = '') -> dict:
        given = plain_address(route)
        old = next((one for one in self.data['screens'] if one['route'] == given and one.get('state') == state), None)
        ident = old['id'] if old else slug_of(component and f'{component} {title}' or given, None if component else state)
        taken, number, base = {one['id'] for one in [*self.data['screens'], *self.new]} - ({old['id']} if old else set()), 2, ident
        while ident in taken:
            ident, number = f'{base[:60]}-{number}', number + 1
        named = title or facts['title'] or facts['heading'] or given
        named = named if self.scrubber.keep or title else self.scrubber.named(self.scrubber.patterns(named))
        heading = facts['heading'] if self.scrubber.keep else self.scrubber.named(self.scrubber.patterns(facts['heading']))
        return dict(id=ident, title=clean(f'{component}: {title}' if component else f'{named}: {state}' if state else named, 80), heading=heading, route=given,
                    url=self.origin + given, **(dict(state=state) if state else {}), **(dict(component=component) if component else {}), **(dict(file=file) if file else {}))

    def add(self, screen: dict, views: list) -> None:
        """Keep a screen that is taken, in the place of an older one of the same page."""
        order = {(view['width'], view['scheme']): view for view in views}
        links, hints = views[0].pop('links'), views[0].pop('hints')
        for view in views[1:]:
            view.pop('links'), view.pop('hints')
        now = Counter(self.scrubber.told())
        screen = dict(screen, views=list(order.values()), links=links, hints=hints, **(dict(keep_data=True) if self.scrubber.keep else dict(scrubbed=dict(now - self.counted))))
        self.counted = now
        before = [one for one in self.data['screens'] if one['id'] == screen['id']]
        if before:
            gone = {view[key] for one in before for view in one['views'] for key in ('html', 'css', 'picture')} - \
                {view[key] for view in screen['views'] for key in ('html', 'css', 'picture')}
            for name in gone:
                with contextlib.suppress(OSError):
                    (self.out / name).unlink()
            self.data['screens'] = [screen if one['id'] == screen['id'] else one for one in self.data['screens']]
        else:
            self.data['screens'].append(screen)
        self.new = [one for one in self.new if one['id'] != screen['id']] + [screen]
        self.write()

    def write(self) -> None:
        """capture.json, and no asset that no page of it uses."""
        texts = []
        for screen in self.data['screens']:
            for view in screen['views']:
                for key in ('html', 'css'):
                    with contextlib.suppress(OSError):
                        texts.append((self.out / view[key]).read_text(encoding='utf-8'))
        used = set(re.findall(r'\.\./(assets/[\w.-]+)', '\n'.join(texts)))
        for name in [name for name in self.assets if name not in used]:
            self.assets.pop(name)
            with contextlib.suppress(OSError):
                (self.out / name).unlink()
        every = [view for screen in self.data['screens'] for view in screen['views']]
        screens = [dict(screen) for screen in self.data['screens']]
        titles(screens)
        self.titles = {screen['id']: screen['title'] for screen in screens}
        self.kept = list(dict.fromkeys([*self.kept, *self.scrubber.kept]))[:100]
        scrubbed, again = Counter(), tuple(f'{screen["route"]}{mark}' for screen in self.new for mark in (':', ' '))
        for screen in self.data['screens']:
            scrubbed.update(screen.get('scrubbed') or {})
        problems = list(dict.fromkeys([*(text for text in self.said if not text.startswith(again or ('\0',))), *self.problems]))[:100]
        data = dict(forge_capture=1, at=datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), commit=forge_look.git(self.repo, 'rev-parse', 'HEAD').strip() or None,
                    screens=screens, files=[self.assets[name] for name in sorted(self.assets)], scrubbed=dict(scrubbed), kept=self.kept, problems=problems, match=share(every))
        data = {'forge_capture': 1, 'from': self.origin, **{key: value for key, value in data.items() if key != 'forge_capture'}}
        if self.framework:
            data['framework'] = self.framework
        writes(self.out / 'capture.json', json.dumps(data, indent=2, ensure_ascii=False) + '\n')

    # --- one view ---------------------------------------------------------------------------------------------------------

    def views(self, page, screen: dict, schemes, said: bool, hold=False, hover=False, fit=False, of=None) -> list:
        """The page as it stands in this window, in each scheme."""
        self.framework = self.framework or page.framework
        taken, light = [], None
        if hold:                                      # while what floats beside a button can still come along
            page.run('top')
            page.pause(0.2)
        asked = page.run('needs')
        if asked['closed'] or asked['gaps']:              # the browser looks for the texts of its sheets, and not while the page stands still
            page.texts_of_sheets()
        if not said:
            page.call('Emulation.setEmulatedMedia', dict(features=[dict(name='prefers-color-scheme', value='light')]))
            page.pause(0.15)
        for scheme in schemes:
            wear, face = self.dressed(page, scheme, hold) if said else (None, '')
            if scheme == 'light':
                light = face
            elif light is None:
                light = self.dressed(page, 'light', hold)[1]
                wear, face = self.dressed(page, scheme, hold)
            if scheme == 'dark' and face == light:
                self.problem(f'{screen["route"]} looks the same in the dark' + (': only its light look was taken' if len(schemes) > 1 else ''))
                if len(schemes) > 1:
                    self.at += 1
                    continue
            self.at += 1
            view = self.view(page, screen, scheme, wear, hold, hover, fit)
            taken.append(view)
            self.tell(at=self.at, of=of or self.of, screen=screen['id'], title=screen['title'], width=view['width'], scheme=scheme, match=view['match'])
        page.call('Emulation.setEmulatedMedia', dict(features=[]))
        return taken

    def dressed(self, page, scheme: str, hold: bool) -> tuple:
        """Ask the page for its light or its dark look. -> (the look that its class or attribute has to be set for, or None where it
        follows the system by itself; how it is coloured then)."""
        page.call('Emulation.setEmulatedMedia', dict(features=[dict(name='prefers-color-scheme', value=scheme)]))
        page.pause(0.3)
        page.settle()
        page.freeze(True)
        try:
            page.run('rest', hold)
            face, wear = page.run('face'), None
            if page.run('dark') != (scheme == 'dark') and page.run('wear', scheme):
                page.run('rest', hold)
                worn = page.run('face')
                face, wear = (worn, scheme) if worn != face else (face, None)
            page.run('wear', None)
            page.run('undress')
        except Silent:
            raise
        except BaseException:
            page.freeze(False)
            raise
        page.freeze(False)
        return wear, face

    def view(self, page, screen: dict, scheme: str, wear, hold: bool, hover: bool, fit: bool) -> dict:
        marker, gone = f'{page.width}-{scheme}', False
        page.freeze(True)
        try:
            if page.used and not hover and not page.phone:        # the pointer is where it pressed: nobody means that
                # Nobody waits for the answer: with its scripts at rest a page does not always give one.
                page.browser.post('Input.dispatchMouseEvent', dict(type='mouseMoved', x=-1, y=-1, button='none', clickCount=0), page.session)
                page.pause(0.1)
            if wear:
                page.run('wear', wear)
            page.run('rest', hold)
            self.harmless(page, hold)
            asked = page.run('needs')
            sheets = page.texts_of_sheets() if asked['closed'] or asked['gaps'] else []
            given = dict(sheets={address: text for address, text in sheets if address and asked['closed']}, texts=[text for _address, text in sheets] if asked['gaps'] else [],
                         sprites={address: data.decode('utf-8', 'replace') for address in asked['sprites'] if (data := page.body_of(address))}, fit=fit)
            for address in asked['closed']:
                if address not in given['sheets']:
                    self.problem(f'the stylesheet {address} could not be read')
            took = page.run('take', given, seconds=180)
            tall = took['height']
            live = self.whole_picture(page, tall)
            names = self.drawn(page, took)
        except Silent:                                # this window is thrown away
            gone = True
            raise
        finally:
            if not gone:
                with contextlib.suppress(Failed):
                    page.run('undress')
                    page.run('wear', None)
                page.freeze(False)
        for problem in took['problems']:
            self.problem(f'{screen["route"]}: {problem}')
        if took['width'] > page.width + 2:
            self.problem(f'{screen["route"]}: a phone lays it out {took["width"]} px wide and shows it small, since it has no viewport setting')
        names.update(self.files(page, took['files']))
        hints = page.run('hints') if page.framework else {}
        view = self.together(screen, marker, took, names, live, page, scheme)
        paths = dict((number, path) for number, path in view.pop('paths'))
        view['hints'] = []
        for number, hint in hints.items():
            if int(number) in paths:
                file = source_file(hint.get('file') or '', self.repo)
                view['hints'].append(dict(path=paths[int(number)], component=hint['component'], **(dict(file=file) if file else {})))
        view['links'] = [link for link in took['links'] if link['route']][:200]
        return view

    def harmless(self, page, hold: bool) -> None:
        """Put something else where the page shows personal data."""
        found = page.run('gather')
        put = self.scrubber.page(found['items'])
        known = {one['route'] for one in self.data['screens']} | {plain_address(route) for route in getattr(self, 'asked', ())}
        links = {}
        for address in found['links']:
            to = plain_address(address) if plain_address(address) in known else self.scrubber.link(address)
            if to != address:
                links[address] = to
        page.run('dress', put, links)
        page.run('rest', hold)
        page.pause(0.15)

    def drawn(self, page, took: dict) -> dict:
        """The pictures of what a page without scripts cannot show: {'forge-shot:0': file}."""
        names = {}
        for i, shot in enumerate(took['shots']):
            if shot.get('data'):
                data = base64.b64decode(shot['data'].partition(',')[2])
            else:
                page.run('only', shot['n'])
                page.call('Emulation.setDefaultBackgroundColorOverride', dict(color=dict(r=0, g=0, b=0, a=0)))
                try:
                    data = page.shot(shot['width'], shot['height'], shot['x'], shot['y'])
                finally:
                    page.call('Emulation.setDefaultBackgroundColorOverride')
                    page.run('only', None)
            names[f'forge-shot:{i}'] = self.asset(data, shot['url'] or shot['tag'] + '.png', 'shot', 'image/png')
            if not self.scrubber.keep and shot['tag'] != 'audio':
                where = urlsplit(shot['url']).hostname if shot['tag'] == 'iframe' else ''
                self.problem({'canvas': 'a drawing (canvas)', 'iframe': 'a page inside the page (iframe)' + (f' of {where}' if where else ''), 'video': 'a film'}.get(shot['tag'], f'a {shot["tag"]}') +
                             ' came along as a picture: look whether it shows anything personal')
        return names

    def files(self, page, files: list) -> dict:
        """The fonts and pictures that the page asks for, in assets/: {'forge-file:0': its path from a page}."""
        names = {}
        for i, file in enumerate(files):
            address = file['url']
            if address.startswith('data:') and len(address) < (4096 if file['kind'] == 'image' else 300):
                names[f'forge-file:{i}'] = address.replace('"', '%22').replace("'", '%27').replace('(', '%28').replace(')', '%29') if not address.partition(',')[0].endswith('base64') else address
                continue
            data = page.body_of(address)
            if data is None and address.startswith('blob:'):
                with contextlib.suppress(Failed):
                    data = page.body_of(page.run('blob', address, seconds=15) or 'data:,')
            if not data:
                self.problem(f'the {file["kind"]} {address[:160]} did not come along')
                names[f'forge-file:{i}'] = ''
                continue
            names[f'forge-file:{i}'] = self.asset(data, address, file['kind'], page.kinds.get(address) or (address[5:].partition(',')[0] if address.startswith('data:') else ''))
        return names

    def asset(self, data: bytes, address: str, kind: str, says: str = '') -> str:
        if len(data) > MOST and kind != 'font':
            less = self.lighter(data, says)
            data, says = (less, 'image/webp') if less else (data, says)
        name = 'assets/' + file_name(address, data, says)
        if len(data) > MOST:
            self.problem(f'{name} is larger than the 2 MB that a file of a board may have')
        if name not in self.assets:
            writes(self.out / name, data)
            self.assets[name] = dict(url=address.partition(',')[0][:60] if address.startswith('data:') else self.scrubber.link(address) if ':' in address else address, path=name, kind='image' if kind == 'picture' else kind)
        return '../' + name

    def lighter(self, data: bytes, kind: str):
        """The same picture in fewer bytes."""
        self.shelf.more['/.picture'] = data
        self.on_bench('/.blank.html', 800, 600)
        with contextlib.suppress(Failed):
            told = self.bench.run('smaller', '/.picture', MOST)
            return base64.b64decode(told.partition(',')[2]) if told else None
        return None

    # --- the copy ---------------------------------------------------------------------------------------------------------

    def on_bench(self, path: str, width: int, height: int) -> None:
        """Open one of forge's own pages, with nothing from outside, in a window of this size."""
        self.shelf.more.setdefault('/.blank.html', b'<!doctype html><title>forge</title>')
        if self.bench and (self.bench.width, self.bench.height) != (width, height):
            self.bench.close()
            self.bench = None
        if not self.bench:
            if self.browser.visible and not self.apart:       # nobody wants to see forge's own windows come and go
                self.apart = Browser(find_browser())
            self.bench = Bench(self.apart or self.browser, self.shelf.url, width, height)
        self.bench.open(path)

    def whole_picture(self, page, height: int) -> bytes:
        """The picture of a page from its top on. A browser draws 16384 pixels at once, and then begins again."""
        if height <= 16000:
            return page.shot(page.width, height)
        parts = [f'/.part{y}.png' for y in range(0, height, 8000)]
        for y, name in zip(range(0, height, 8000), parts):
            self.shelf.more[name] = page.shot(page.width, min(8000, height - y), 0, y)
        if page is not self.bench:
            self.on_bench('/.blank.html', page.width, page.height)
        return base64.b64decode(self.bench.run('stitch', parts, page.width, height, seconds=60).partition(',')[2])

    def together(self, screen: dict, marker: str, took: dict, names: dict, live: bytes, page, scheme: str) -> dict:
        """Write the view, look at what was written, and say how much of it is as it was."""
        def filled(text: str) -> str:
            text = re.sub(r' src="(forge-(?:file|shot):\d+)"', lambda found: f' src="{names.get(found.group(1), "")}"' if names.get(found.group(1)) else '', text)
            text = re.sub(r'url\((?:"|&quot;)forge-file:(\d+)(?:"|&quot;)\)', lambda found: address_of(names.get(f'forge-file:{found.group(1)}', ''), '&quot;' in found.group()), text)
            return re.sub(r'forge-(?:file|shot):\d+', lambda found: names.get(found.group(), ''), text)

        head = ['<meta charset="utf-8" />'] + ([f'<meta name="viewport" content="{html(took["viewport"])}" />'] if took['viewport'] else []) + \
            [f'<title>{html(self.title_of(took["title"], screen))}</title>']
        folder, best = screen['id'], None
        work = dict(took, units=[dict(unit, decls=[filled(one) for one in unit['decls']]) for unit in took['units']], fonts=[filled(one) for one in took['fonts']],
                    frames={name: filled(text) for name, text in took['frames'].items()})
        for key in ('markup', 'files', 'shots', 'links'):
            work.pop(key)
        opened = re.sub(r'^(<html[^>]*>)', lambda found: found.group(1) + '<head>' + ''.join(head) + '</head>', filled(took['markup']), count=1)
        self.shelf.more[f'/{folder}/.work.html'] = f'<!doctype html>\n{opened}'.encode('utf-8', 'replace')
        for tidy in (True, False):
            self.on_bench(f'/{folder}/.work.html', page.width, page.height)
            self.bench.call('Emulation.setEmulatedMedia', dict(features=[dict(name='prefers-color-scheme', value=scheme)]))
            self.bench.run('begin', dict(work, tidy=tidy), seconds=120)
            self.bench.settle()
            done = self.bench.run('finish', seconds=180)

            def whole(told: dict) -> bytes:
                lines = ''.join(f'\n    {line}' for line in [*head, f'<link rel="stylesheet" href="{marker}.css" />'])
                return f'<!doctype html>\n<html{told["attrs"]}>\n  <head>{lines}\n  </head>\n  {told["body"]}\n</html>\n'.encode('utf-8', 'replace')
            found = dict(html=whole(done), css=done['css'], paths=done['paths'], elements=done['elements'], mended=done['mended'])
            self.shelf.more.update({f'/{folder}/{marker}.css': found['css'].encode('utf-8', 'replace'), f'/{folder}/.numbered.html': whole(done['numbered']), '/.live.png': live})
            self.on_bench(f'/{folder}/.numbered.html', page.width, page.height)
            self.bench.call('Emulation.setEmulatedMedia', dict(features=[dict(name='prefers-color-scheme', value=scheme)]))
            self.bench.settle()
            told = self.bench.run('off', dict(rows=took['rows'], values=took['values']))
            self.shelf.more['/.mine.png'] = self.whole_picture(self.bench, took['height'])
            found.update(mine=self.shelf.more['/.mine.png'], off=told['off'], all=told['all'], first=told['first'], differ=self.bench.run('differ', '/.live.png', '/.mine.png'))
            if best is None or (found['off'], found['differ']) < (best['off'], best['differ']):
                best = found
            if not done['flat'] or told['off'] <= max(1, told['all'] * 0.003) and found['differ'] < 0.01:
                break
        self.shelf.more.clear()
        base = f'{folder}/{marker}'
        for name, data in (('html', best['html']), ('css', best['css']), ('png', live)):
            writes(self.out / f'{base}.{name}', data)
        if len(best['html']) > MOST or len(best['css'].encode('utf-8', 'replace')) > MOST:
            self.problem(f'{base} is larger than the 2 MB that a file of a board may have: take a page with fewer rows on it')
        if os.environ.get('FORGE_CAPTURE_TELL'):          # for whoever works on this: what is not where it was
            writes(Path(os.environ['FORGE_CAPTURE_TELL']) / f'{folder}-{marker}-copy.png', best['mine'])
            print(json.dumps(dict(view=base, off=best['off'], first=best['first'], mended=best['mended'], differ=best['differ']), indent=1), file=sys.stderr)
        return dict(width=page.width, height=took['height'], window=page.height, scheme=scheme, html=f'{base}.html', css=f'{base}.css', picture=f'{base}.png', elements=best['elements'],
                    match=round(1 - best['off'] / max(1, best['all']), 4), off=best['off'], differs=round(best['differ'], 4), paths=best['paths'])

    def title_of(self, title: str, screen: dict) -> str:
        return title if self.scrubber.keep else self.scrubber.named(self.scrubber.patterns(title)) or screen['title']


def html(text: str) -> str:
    return text.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')


def address_of(address: str, quoted: bool) -> str:
    """A url() of a stylesheet, or of a style attribute; nothing where the file did not come along."""
    if not address:
        return 'none'
    mark = '&quot;' if quoted else '"'
    return f'url({mark}{address}{mark})'


def share(views: list) -> float:
    """How many of all the elements stand where they stood."""
    every = sum(view['elements'] for view in views)
    return round(sum(view['match'] * view['elements'] for view in views) / every, 4) if every else 0.0


# --- finding the pages --------------------------------------------------------------------------------------------------

def walk(capture: Capture, first: list, most: int, width: int, tell) -> Routes:
    """Go through the app by its links, from `first` on."""
    routes = Routes(most)
    for route in first:
        routes.add(route)
    for name in re.findall(r'<loc>\s*([^<\s]+)', fetch(capture.origin + '/sitemap.xml'))[:500]:
        routes.add(urlsplit(name).path or '/')
    knows, page = False, None
    while (one := routes.next()):
        try:
            page, facts = capture.open(one['route'], width, asked=False, page=page)
            if facts['why']:
                if one['route'] in first or len(routes.kinds) == 1:
                    capture.problem(facts['why'])
                if facts['trouble'] or facts['empty'] or 'error page' in facts['why'] or 'sign in' in facts['why']:
                    continue
            if not knows:
                knows = True
                for route in page.run('ways', own=False) or []:
                    routes.add(route)
            for link in facts['links']:
                routes.add(plain_address(link['route']))
            routes.seen(one, facts)
            tell(found=len(routes.found), route=plain_address(one['route']), title=facts['title'] or facts['heading'])
        except Failed as error:                       # which has closed the window
            page = None
            if one['route'] in first:
                capture.problem(str(error))
    if page:
        page.close()
    return routes


# --- with the person ------------------------------------------------------------------------------------------------------

def profile_of(repo: Path, browser: str) -> Path:
    """The browser profile that keeps this project's sign-in: in forge's own data, or where a browser out of a snap can write."""
    key = forge_registry.repo_key(repo)
    own = snapped(browser)
    return own / f'forge-{key}' if own else forge_registry.data_home() / 'browser' / key


def forget(repo: Path, browser) -> bool:
    folder = profile_of(repo, browser or '')
    there = folder.exists()
    if there:
        forge_proc.remove_tree(folder)
    return there


def stay_signed_in(browser) -> None:
    """A sign-in that ends with the browser goes on for two weeks, in the same profile and nowhere else."""
    with contextlib.suppress(Failed, OSError):
        found = browser.call('Storage.getCookies')['cookies']
        until = time.time() + 14 * 86400
        fields = ('name', 'value', 'domain', 'path', 'secure', 'httpOnly', 'sameSite', 'priority', 'sourceScheme', 'sourcePort', 'partitionKey')
        ends = [dict({name: one[name] for name in fields if name in one}, expires=until) for one in found if one.get('session')]
        if ends:
            browser.call('Storage.setCookies', dict(cookies=ends))


class Guide:
    """A window in which a person walks through the app, with a bar to take screens with."""

    def __init__(self, browser, capture: Capture, route: str, widths, schemes):
        self.browser, self.capture, self.route, self.widths, self.schemes = browser, capture, route, widths, schemes
        self.asked, self.page, self.pages = [], None, []

    def show(self) -> None:
        self.page = self.window(Page(self.browser, self.capture.origin, 1440, shared=True))
        for target in self.browser.call('Target.getTargets')['targetInfos']:      # the empty one that the browser began with
            if target['type'] == 'page' and target['targetId'] != self.page.target and target['url'] in ('about:blank', 'chrome://newtab/', 'chrome://new-tab-page/'):
                with contextlib.suppress(Failed):
                    self.browser.call('Target.closeTarget', dict(targetId=target['targetId']))
        with contextlib.suppress(Failed):
            self.page.call('Page.bringToFront')
        self.page.open(self.route)

    def window(self, page):
        """Give a page back its own size, and put the bar into it, now and wherever it goes."""
        self.free(page)
        inner = page.event

        def event(method: str, params: dict) -> None:
            if method == 'Runtime.bindingCalled' and params.get('name') == 'forgeSays':
                with contextlib.suppress(ValueError):
                    self.asked.append((page, json.loads(params.get('payload') or '{}')))
            inner(method, params)
        page.event = event
        page.call('Runtime.addBinding', dict(name='forgeSays', executionContextName='forge-bar'))
        page.call('Page.addScriptToEvaluateOnNewDocument', dict(source=f'{source()}.bar()', worldName='forge-bar'))
        self.pages.append(page)
        return page

    @staticmethod
    def free(page) -> None:
        page.call('Emulation.clearDeviceMetricsOverride')
        page.call('Emulation.setTouchEmulationEnabled', dict(enabled=False))

    def say(self, page, text: str) -> None:
        with contextlib.suppress(Failed):
            world = page.call('Page.createIsolatedWorld', dict(frameId=page.frame, worldName='forge-bar'))['executionContextId']
            page.call('Runtime.evaluate', dict(expression=f'globalThis.forgeBar && forgeBar({json.dumps(text)})', contextId=world))

    def run(self) -> None:
        """Until the person is done, or closes the window."""
        while True:
            while not self.asked:
                there = [target for target in self.browser.call('Target.getTargets')['targetInfos'] if target['type'] == 'page']
                if not there:
                    return
                for target in there:                  # another tab, which the app has opened
                    if target['targetId'] not in {page.target for page in self.pages} and target['url'].startswith('http'):
                        with contextlib.suppress(Failed):
                            page = self.window(Page(self.browser, self.capture.origin, 1440, shared=True, target=target['targetId']))
                            page.run('bar', world='forge-bar')
                until = time.monotonic() + 1
                while not self.asked and time.monotonic() < until:
                    self.browser.step(until)
            page, what = self.asked.pop(0)
            if what.get('do') == 'done':
                return
            if what.get('do') == 'take':
                try:
                    taken = self.take(page, str(what.get('name') or '').strip()[:60])
                    self.say(page, taken)
                except Failed as error:
                    self.capture.problem(str(error))
                    self.say(page, clean(f'That did not work: {error}', 160))

    def take(self, page, name: str) -> str:
        capture = self.capture
        page.framework = page.run('told', own=False) or ''
        facts = page.run('facts')
        capture.origin = facts['origin']
        screen, views = capture.screen(facts['route'], name or None, facts), []
        try:
            for width in self.widths:
                small = width <= 600
                page.width, page.phone, page.height = width, small, HEIGHTS.get(width, 844 if small else 800)
                page.call('Emulation.setDeviceMetricsOverride', dict(width=width, height=page.height, deviceScaleFactor=1, mobile=small))
                page.call('Emulation.setTouchEmulationEnabled', dict(enabled=small))
                page.pause(0.4)
                page.settle()
                views += capture.views(page, screen, self.schemes or ('light',), bool(self.schemes), hold=True, of=0)
        finally:
            self.free(page)
        capture.add(screen, views)
        stay_signed_in(self.browser)                  # nobody knows how this window will end
        return f'Taken: {screen["title"]}'


# --- the command --------------------------------------------------------------------------------------------------------------

class Refused(Exception):
    """It cannot be done here as things are; the text says why."""


@contextlib.contextmanager
def server(repo: Path, args, copy_of):
    """The address of the app: the one that is given, or the server that this starts and ends. `copy_of(repo, folder)` makes a
    throwaway copy of the project in a folder, and says where."""
    if args.url and args.start is None:
        yield args.url
        return
    state = forge_look.state(repo)
    if not args.start and state['by'] == 'files' and not (args.start == '' and state['offer']):
        files = forge_look.Files(repo, repo / forge_look.page_folder(forge_look.Commit(repo)))
        try:
            yield files.url
        finally:
            files.close()
        return
    command = args.start or (state['start'] if state['start'] != 'off' else None) or (forge_look.start_command(forge_look.Folder(repo)) if args.start == '' else None)
    if not command:
        offer = forge_look.start_command(forge_look.Folder(repo))
        raise Refused('say where the app runs (--url http://localhost:3000), or let forge start it: ' + (f'--start starts `{offer}`' if offer and args.start is None else
                                                                                                        '--start "the command that starts it"'))
    work = Path(tempfile.mkdtemp(prefix='forge-screens-')).resolve()
    try:
        folder = repo if args.here else copy_of(repo, work)
        started = forge_look.serve(folder, None, command, args.route[0] if args.route else '/')
        try:
            yield started.url
        finally:
            with contextlib.redirect_stdout(sys.stderr if args.json else open(os.devnull, 'w', encoding='utf-8')):
                started.close()
    finally:
        with contextlib.suppress(OSError):
            forge_proc.remove_tree(work)


def salt_of(repo: Path) -> bytes:
    """What this computer mixes into every value that it replaces. It never stands in the project."""
    path = forge_registry.data_home() / 'capture-salt'
    with contextlib.suppress(OSError):
        found = path.read_bytes()
        if len(found) >= 16:
            return found
    made = secrets.token_bytes(32)
    with contextlib.suppress(OSError):
        path.parent.mkdir(parents=True, exist_ok=True)
        handle = os.open(str(path), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(handle, 'wb') as file:
            file.write(made)
    return made


def address(text: str) -> tuple:
    """(http://host:port, the route) of what the person gave."""
    text = text.strip()
    if re.fullmatch(r'(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:/.*)?', text):
        text = 'http://' + text
    where = urlsplit(text)
    try:
        good = where.scheme in ('http', 'https') and where.hostname and (where.port or 1)
    except ValueError:
        good = False
    if not good:
        raise Wrong(f'"{clean(text, 80)}" is no address of a page: it starts with http:// or https://')
    host = where.netloc.rpartition('@')[2]
    return f'{where.scheme}://{host}', (where.path or '/') + (f'?{where.query}' if where.query else '') + (f'#{where.fragment}' if where.fragment.startswith('/') else '')


def parser() -> argparse.ArgumentParser:
    made = argparse.ArgumentParser(prog='forge screens capture', formatter_class=argparse.RawDescriptionHelpFormatter, description=__doc__.split('\n', 1)[1].strip('\n'),
                                   usage='forge screens capture --name NAME (--url ADDRESS | --start [COMMAND]) [--route /PATH]... ...')
    for name in ('--name', '--url', '--state', '--out', '--match'):
        made.add_argument(name, help=argparse.SUPPRESS)
    made.add_argument('--start', nargs='?', const='', help=argparse.SUPPRESS)
    made.add_argument('--scheme', choices=('light', 'dark', 'both'), help=argparse.SUPPRESS)
    for name in ('--route', '--step'):
        made.add_argument(name, action='append', default=[], help=argparse.SUPPRESS)
    for name in ('--routes', '--widths', '--schemes'):
        made.add_argument(name, help=argparse.SUPPRESS)
    made.add_argument('--width', action='append', default=[], type=int, help=argparse.SUPPRESS)
    made.add_argument('--crawl', nargs='?', const=CRAWL, type=int, help=argparse.SUPPRESS)
    made.add_argument('--limit', type=int, default=STORIES, help=argparse.SUPPRESS)
    for name in ('--stories', '--keep-data', '--visible', '--signed-in', '--here', '--list', '--forget', '--json'):
        made.add_argument(name, action='store_true', help=argparse.SUPPRESS)
    made.add_argument('--repo', default='.', help=argparse.SUPPRESS)
    return made


def read(argv) -> argparse.Namespace:
    made = parser()
    args = made.parse_args(argv)
    top = forge_look.git(Path(args.repo), 'rev-parse', '--show-toplevel').strip()
    if not top:
        made.error(f'{args.repo} is not a git repository')
    args.repo = Path(top)
    if args.forget:
        return args
    try:
        args.steps = tuple(step_of(text) for text in args.step)
        lists(args)
        args.door = None
        if args.url:
            args.url, route = address(args.url)
            if plain_address(route) != route:
                args.door = route
            else:
                args.route = args.route or ([route] if route != '/' else [])
        args.route = [address(route)[1] if re.match(r'https?://', route) else route if route.startswith('/') else '/' + route for route in args.route]
    except Wrong as error:
        made.error(plain_words(str(error)))
    if args.name is None and not args.list:
        made.error('--name says what the capture is called: --name shop')
    if args.name is not None and not NAME.fullmatch(args.name):
        made.error('--name has lower case letters, digits and dashes: --name shop-orders')
    if args.here and args.start is None:
        args.start = ''
    if any(not 240 <= width <= 3840 for width in args.width):
        made.error('--width is between 240 and 3840')
    if (args.steps or args.state) and (args.crawl or args.stories or len(args.route) > 1):
        made.error('--step and --state are for one --route')
    if args.crawl is not None and not 1 <= args.crawl <= 200:
        made.error('--crawl takes 1 to 200 pages')
    if args.visible and (args.crawl or args.stories or args.list or args.steps):
        made.error('--visible is for you to walk through the app: it goes with --url or --start, --route, --width and --scheme')
    args.schemes = args.schemes or {None: None, 'both': ('light', 'dark')}.get(args.scheme, (args.scheme,))
    return args


def lists(args) -> None:
    """What stands in one word with commas, as Forge's app says it, beside what is said one by one."""
    def parts(text) -> list:
        return [part.strip() for part in (text or '').split(',') if part.strip()]
    if args.routes is not None:
        args.route += parts(args.routes)
        if not args.route and args.crawl is None and not args.visible:
            args.crawl = CRAWL
    for width in parts(args.widths):
        if not width.isdigit():
            raise Wrong(f'--widths has numbers with commas between: --widths=1440,390, not "{clean(width, 20)}"')
        args.width.append(int(width))
    args.schemes = tuple(dict.fromkeys(parts(args.schemes)))
    if set(args.schemes) - {'light', 'dark'}:
        raise Wrong('--schemes is light, dark or light,dark')


def work(args, copy_of, tell) -> dict:
    """Do what the command says. -> what the last line of --json says."""
    path = find_browser()
    if not path:
        raise Refused(forge_look.no_browser())
    profile = profile_of(args.repo, path)
    if args.signed_in and not args.visible and not profile.is_dir():
        raise Refused('nobody has signed in for this project yet: forge screens capture --visible opens a window for that')
    out = Path(args.out) if args.out else args.repo / FOLDER / (args.name or '')
    with server(args.repo, args, copy_of) as url:
        origin, _route = address(url)
        shared, scratch = args.signed_in or args.visible, None
        if shared:
            profile.mkdir(parents=True, exist_ok=True, mode=0o700)
        if args.list:
            scratch = Path(tempfile.mkdtemp(prefix='forge-screens-list-'))
        try:
            browser = Browser(path, profile if shared else None, args.visible)
        except Unseen as error:
            raise Refused(f'{error}' + ('. Is the window of the last time still open?' if shared else '')) from None
        capture = None
        try:
            capture = Capture(args.repo, scratch or out, browser, origin, Scrubber(salt_of(args.repo), args.keep_data), shared, tell)
            told = taken(args, capture, tell)
            if shared:
                stay_signed_in(browser)
            return dict(told, dir=None if args.list else str(out), name=args.name)
        finally:
            if capture:
                capture.close()
            browser.close()
            if scratch:
                shutil.rmtree(scratch, ignore_errors=True)


def taken(args, capture: Capture, tell) -> dict:
    capture.door, args.route = args.door, args.route or ([plain_address(args.door)] if args.door else [])
    routes, widths = args.route or ['/'], tuple(dict.fromkeys(args.width))
    index = ''
    if args.stories or (not args.route and not args.visible and not args.crawl):
        index = fetch(capture.origin + '/index.json') or (fetch(capture.origin + '/stories.json') if args.stories else '')
    stories = stories_of(index, args.match or '') if args.stories or re.search(r'"entries"\s*:', index) else []
    if args.stories and not stories:
        why = 'no story is called so' if index and stories_of(index) else f'{capture.origin} gives no index.json with stories: is it a Storybook?'
        return dict(status='failed', reason=why, screens=[], problems=[])
    if args.visible:
        guide = Guide(capture.browser, capture, routes[0], widths or WIDTHS, args.schemes)
        guide.show()
        tell(open=True, url=capture.origin + plain_address(routes[0]))
        try:
            guide.run()
        except ConnectionError:                       # the window was closed: what is taken is taken
            pass
        return outcome(args, capture)
    if stories:
        more, stories = len(stories) - args.limit, stories[:max(1, args.limit)]
        if args.list:
            return dict(status='ok', reason=None, routes=[dict(route=story_route(ident), title=f'{title}: {name}', component=title, like=0) for ident, title, name, _file in stories], problems=[])
        if more > 0:
            capture.problem(f'{more} more stories are left out: --limit takes more of them, --match others')
        capture.of = len(stories) * len(widths or STORY_WIDTHS) * len(args.schemes or (0,))
        for i, (ident, title, name, file) in enumerate(stories):
            if time.monotonic() > args.until:
                capture.problem(f'{len(stories) - i} more stories would have taken too long: take them on their own, with --match')
                break
            capture.take(story_route(ident), widths or STORY_WIDTHS, args.schemes, title=name, component=title.rpartition('/')[2].strip() or title, file=file.lstrip('./'), fit=True)
        return outcome(args, capture)
    if args.crawl or args.list:
        found = walk(capture, routes, args.crawl or CRAWL, (widths or WIDTHS)[0], tell)
        if args.list:
            return dict(status='ok' if found.found else 'failed', reason=None if found.found else (capture.problems or ['no page was found'])[0], routes=found.told(), problems=capture.problems)
        routes = [one['route'] for one in found.found] or routes
        capture.problems = [] if found.found else capture.problems
    capture.asked = routes
    capture.of = len(routes) * len(widths or WIDTHS) * len(args.schemes or (0,))
    for i, route in enumerate(routes):
        if time.monotonic() > args.until:
            left = [plain_address(one) for one in routes[i:]]
            capture.problem(f'{len(left)} more {"screens" if len(left) > 1 else "screen"} would have taken too long: {", ".join(left[:8])}{" ..." if len(left) > 8 else ""}. Take them on their own')
            break
        capture.take(route, widths or WIDTHS, args.schemes, args.steps, args.state or (', '.join(' '.join(map(str, step)) for step in args.steps) if args.steps else None))
    return outcome(args, capture)


def story_route(ident: str) -> str:
    return f'/iframe.html?id={quote(ident)}&viewMode=story'


def outcome(_args, capture: Capture) -> dict:
    if capture.new:
        capture.write()
    views = [view for screen in capture.new for view in screen['views']]
    reason = None if views else (capture.problems or ['no screen was taken'])[0]
    return dict(status='ok' if views else 'failed', reason=reason, match=share(views) if views else None,
                screens=[dict(id=screen['id'], title=capture.titles[screen['id']], route=screen['route'], state=screen.get('state'),
                              views=[{key: view[key] for key in ('width', 'height', 'scheme', 'elements', 'off', 'match', 'differs', 'picture')} for view in screen['views']]) for screen in capture.new],
                scrubbed=capture.scrubber.told(), kept=list(capture.scrubber.kept), problems=capture.problems)


WHAT = dict(emails='email address', phones='telephone number', amounts='amount', numbers='long number', ids='id or key', names='name', fields='field', pictures="person's picture")


def words(told: dict) -> list:
    """What came out of it, in sentences."""
    if 'routes' in told:
        return [f'{one["route"]}  {one["title"]}' + (f'  (and {one["like"]} more like it)' if one['like'] else '') for one in told['routes']] or [told['reason']]
    lines = []
    for screen in told['screens']:
        lines.append(f'{screen["title"]}  {screen["route"]}')
        for view in screen['views']:
            stands = 'all where they stood' if not view['off'] else f'{view["off"]} of them not where they stood'
            lines.append(f'  {view["width"]} px, {view["scheme"]}: {view["elements"]} elements, {stands}; {view["differs"] * 100:.2f} % of the picture differs')
    if told['screens']:
        lines.append(f'{told["match"] * 100:.1f} % of what is shown stands where it stood. It is in {told["dir"]}')
    if told['scrubbed']:
        lines.append('Replaced by others of the same shape: ' + ', '.join(f'{count} {WHAT[what] if count == 1 else plural(WHAT[what])}' for what, count in told['scrubbed'].items()) + '.')
    if told['kept']:
        some = ', '.join(f'"{text}"' for text in told['kept'][:6])
        lines.append(f'Left as they are, since nothing says whether they are people or places: {some}' + (f' and {len(told["kept"]) - 6} more' if len(told['kept']) > 6 else '') + '. Look at them before you share this.')
    return lines


def plural(text: str) -> str:
    return "people's pictures" if text.startswith('person') else 'ids and keys' if text.startswith('id ') else text + ('es' if text.endswith('s') else 's')


def main(argv, copy_of) -> int:
    args = read(argv)
    if args.forget:
        gone = forget(args.repo, find_browser())
        print(json.dumps(dict(status='ok', forgotten=gone)) if args.json else 'The sign-in of this project is deleted.' if gone else 'There was no sign-in for this project.')
        return 0

    def tell(**what) -> None:
        if args.json:
            print(json.dumps(what, ensure_ascii=False), flush=True)
        elif what.get('open'):
            print('A window is open: walk through the app, press "Take this screen" where you want one, and "Done" at the end.', file=sys.stderr, flush=True)
    code, args.until = 0, time.monotonic() + WAITED_FOR if args.json and not args.visible else float('inf')
    try:
        told = work(args, copy_of, tell)
        code = 0 if told['status'] == 'ok' else 1
    except (Refused, Unseen) as error:
        told, code = dict(status='refused', reason=plain_words(str(error)), screens=[], problems=[]), 3
    except (Failed, ConnectionError) as error:
        told, code = dict(status='failed', reason=plain_words(str(error)), screens=[], problems=[]), 1
    if args.json:
        print(json.dumps(told, ensure_ascii=False), flush=True)
        return code
    if code == 0:
        print('\n'.join(words(told)))
    for problem in told['problems']:
        if problem != told['reason']:
            print(f'  {problem}', file=sys.stderr)
    if told['reason']:
        print(f'forge screens capture: {told["reason"]}', file=sys.stderr)
    return code
