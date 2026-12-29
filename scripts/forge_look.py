#!/usr/bin/env python3
"""Open a project's pages in the browser of this computer, as a person would: take their pictures, try their buttons.

    forge_look.py [--start CMD] [--route /PATH]... [--width N]... NAME CHECKOUT OUT [FILE]...

Code can read well, and pass every test, while the one button on the page cannot be clicked: something invisible lies
over it, or a style around it turns clicks off. So this opens each page and asks the browser, for every button, link and
field that a person sees, what a click on it would land on. It takes a picture of what the window shows, and notes what
a person would run into: a control that a click does not reach, script errors, files that did not load, a page that is
wider than the window (forge_browser.py).

The page comes from the project's own server when --start says how to start it (`npm start`): in CHECKOUT, with a free
port in $PORT, and the address that it prints. It ends with this command. Without --start the page is a file: the
checkout's index.html, given out on a loopback port as a plain web server would.

forge calls this for its reviews (forge-screenshots.py). It takes the arguments of a `.forge/screenshots` hook and reads
the same environment, so a hook of your own can end in `exec python3 "$FORGE_LOOK" --start 'npm start' "$@"`. What to
open is in the file $FORGE_SCREENSHOTS_SCREENS, one view in a line: a path, then the widths and what to press on the way
(`- /shop at 1280 and 390, press "Add to cart"`). Without one it is `/`, in a wide window and in a phone's.

OUT gets the PNG files and an index.json: {"images": [{"file", "route", "width", "state", "notes"}], "reason", ...}.
Exit 0: there are pictures. 1: the page could not be opened, and "reason" says why. 3: nobody can see it here as things
are (no browser, or it needs a server that nobody allowed forge to start). 2: a wrong command line.

FORGE_BROWSER names a browser (Chrome, Chromium, Edge, Brave), FORGE_BROWSER_ARGS gives it more arguments. A browser
that runs as root needs `--no-sandbox` there: this never turns a browser's sandbox off by itself.
"""
from __future__ import annotations

import _thread
import argparse
from collections import Counter
import contextlib
import functools
import http.client
import http.server
import json
import os
from pathlib import Path
import re
import shlex
import signal
import socket
import socketserver
import ssl
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import quote, unquote, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
import forge_proc  # noqa: E402
from forge_browser import OPEN_SECONDS, Browser, Failed, Unseen, Window, clean, find_browser, place  # noqa: E402

WIDTHS = (1280, 390)
MAX_VIEWS = 8                   # of one section, each at its widths
MAX_PRESSES = 6
START_SECONDS = 90              # how long a project's server may take until it answers
BETTER_SECONDS = 10             # once something does that is no page: how long to wait for the page beside it


# --- a project's files, in a folder or in a commit --------------------------------------------------------------------

# What a package manager or a build put there, and what nobody wrote for a page.
SKIPPED = ('node_modules', 'bower_components', 'vendor', 'dist', 'build', 'coverage', 'target')


class Folder:
    def __init__(self, path: Path):
        self.path = path

    @functools.cached_property
    def names(self) -> list:
        found = []
        for folder, below, names in os.walk(self.path):
            below[:] = sorted(name for name in below if name not in SKIPPED and not name.startswith('.'))
            found += [(Path(folder) / name).relative_to(self.path).as_posix() for name in names]
            if len(found) > 50000:
                break
        return found

    def has(self, name: str) -> bool:
        return (self.path / name).is_file()

    def text(self, name: str) -> str:
        try:
            return (self.path / name).read_text(encoding='utf-8', errors='replace')
        except OSError:
            return ''


class Commit:
    def __init__(self, repo: Path, commit: str = 'HEAD'):
        self.repo, self.commit = repo, commit
        self.names = dict.fromkeys(git(repo, 'ls-tree', '-r', '-z', '--name-only', '--full-tree', commit).split('\0'))
        self.names.pop('', None)

    def has(self, name: str) -> bool:
        return name in self.names

    def text(self, name: str) -> str:
        return git(self.repo, 'show', f'{self.commit}:{name}') if name in self.names else ''


def git(repo: Path, *args) -> str:
    """What git says, or nothing where it fails: here that is only a project without the thing that is asked for."""
    try:
        done = subprocess.run(['git', '-C', str(repo), *args], capture_output=True, stdin=subprocess.DEVNULL, timeout=60)
    except (OSError, subprocess.SubprocessError):
        return ''
    return done.stdout.decode('utf-8', 'replace') if done.returncode == 0 else ''


def above(name: str) -> list:
    """The folders that a file is in, the nearest first, '' for the top."""
    return ['' if folder == Path('.') else folder.as_posix() for folder in Path(name).parents]


def start_command(project, files=()):
    """The command that starts the project's own server while somebody works on it (`npm run dev`), or None. Where the
    package.json at the top names none, the web app's own does: the one above the changed pages, or above most pages."""
    @functools.lru_cache(maxsize=None)
    def starts(where: str):
        try:
            scripts = json.loads(project.text(f'{where}/package.json'.lstrip('/')) or '{}').get('scripts')
        except (ValueError, AttributeError):
            return None
        locks = (('pnpm-lock.yaml', 'pnpm'), ('yarn.lock', 'yarn'), ('bun.lock', 'bun'), ('bun.lockb', 'bun'))
        runner = next((name for folder in (where, '') for lock, name in locks if project.has(f'{folder}/{lock}'.lstrip('/'))), 'npm')
        for script in ('dev', 'start', 'serve') if isinstance(scripts, dict) else ():
            if isinstance(scripts.get(script), str) and scripts[script].strip():
                command = 'npm start' if (runner, script) == ('npm', 'start') else f'{runner} run {script}'
                return f'cd {shlex.quote(where)} && {command}' if where else command
        return None

    if starts(''):
        return starts('')
    for names in (files, project.names):
        found = Counter()
        for name in names:
            if name.lower().endswith(PAGES):
                found.update([where for where in above(name) if starts(where)][:1])
        if found:
            return starts(found.most_common(1)[0][0])
    return None


# Where a page of plain files is, when it is not at the top.
PAGE_DIRS = ('public', 'docs', 'site', 'www', 'web', 'src', 'static', 'app', 'html')


def page_folder(project, files=()):
    """The folder, as a path from the top ('' is the top), whose index.html is the project's page: the top, else the one
    nearest to a changed file, else a usual one. None where there is no page of plain files."""
    tried = ['', *(where for name in files for where in above(name))]
    # A project with a server of its own has its pages there; an index.html in docs/ is something else.
    tried += [] if start_command(project) else PAGE_DIRS
    return next((where for where in tried if project.has(f'{where}/index.html'.lstrip('/'))), None)


# --- how forge sees the pages of a project ----------------------------------------------------------------------------

HOOK = '.forge/screenshots'
SETTING = 'forge.screens'       # git config: unset, off, or the command that starts the project's own server
PAGES = ('.html', '.htm', '.vue', '.svelte', '.astro', '.tsx', '.jsx', '.hbs', '.ejs', '.erb', '.njk', '.twig', '.liquid',
         '.mdx')


def no_browser() -> str:
    named = os.environ.get('FORGE_BROWSER', '').strip()
    return f'FORGE_BROWSER names {named}, which is not there' if named else \
        'there is no Chrome, Chromium, Edge or Brave on this computer'


def no_server(own, page: bool = False) -> str:
    """Why plain files show nothing; `own` is the command that seems to start the project's server, `page` whether there
    is an index.html all the same."""
    return f'its pages need the project\'s own server (`{own}`), which nobody has allowed forge to start' if own else \
        'its pages need a server that builds them, and nothing says how that is started' if page else \
        'it has no index.html, and nothing says how its server is started'


def chosen(repo: Path) -> str:
    """What `forge screens` keeps for this project: '' (forge opens plain files), off, or the command of its server."""
    value = git(repo, 'config', '--get', SETTING).strip()
    return 'off' if value.lower() in ('off', 'false', 'no', 'none') else value


def off(repo: Path) -> bool:
    return chosen(repo) == 'off'


def state(repo: Path, commit: str = 'HEAD', files=()) -> dict:
    """How forge sees the pages of `repo` for its reviews.

    by       hook (the project's own .forge/screenshots), server (forge opens them, from the server that `start` starts),
             files (forge opens them as plain files), or None when nobody sees them
    start    the command of `server`
    pages    whether the project has any
    off      somebody turned it off for this project
    why      what is in the way, when nobody sees them
    offer    the command that `forge screens on` would take, where nobody has allowed one yet
    browser  the browser, or None"""
    project, start, hook = Commit(repo, commit), chosen(repo), repo / HOOK
    found = dict(by=None, start=None, pages=any(name.lower().endswith(PAGES) for name in project.names), off=start == 'off',
                 why=None, offer=None, browser=find_browser())
    if found['off']:
        found['why'] = 'it is turned off for this project'
    elif hook.is_file() and os.access(hook, os.X_OK):
        found['by'] = 'hook'
    elif not found['browser']:
        found['why'] = no_browser()
    elif start:
        found.update(by='server', start=start, pages=True)
    else:
        found['offer'] = start_command(project, files)
        if page_folder(project, files) is not None:
            found['by'] = 'files'
        else:
            found['why'] = no_server(found['offer'])
    return found


# --- where the page comes from ----------------------------------------------------------------------------------------

TYPES = {'.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
         '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json',
         '.map': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
         '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
         '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
         '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
         '.mp4': 'video/mp4', '.webm': 'video/webm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
         '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.xml': 'application/xml',
         '.csv': 'text/csv; charset=utf-8'}


class Loopback(http.server.ThreadingHTTPServer):
    daemon_threads = True

    def server_bind(self):
        # The usual one asks the network for the name of this address (socket.getfqdn), for half a minute on some Macs.
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


class Files:
    """A folder's files on a loopback port, as a plain web server gives them out. Nothing outside the checkout, but for
    the dependency folders that forge has `linked` into it: a link that the project brings itself could lead anywhere, and
    a page of its would read there."""

    def __init__(self, checkout: Path, folder: Path, linked=()):
        self.checkout, self.folder, self.served = checkout, folder, set()
        self.allowed = [checkout.resolve(), *((checkout / name).resolve() for name in linked)]
        self.server = Loopback(('127.0.0.1', 0), functools.partial(Answer, self))
        self.url = f'http://127.0.0.1:{self.server.server_address[1]}'
        threading.Thread(target=self.server.serve_forever, kwargs=dict(poll_interval=0.1), daemon=True).start()

    def find(self, path: str):
        """The file for a path of the page, or None. As the usual hosts do, `/about` is also about.html."""
        name = unquote(path).strip('/')
        if '\0' in name or '\\' in name:
            return None
        for tail in ('', '/index.html', '.html'):
            option = self.folder / (name + tail).lstrip('/')
            try:
                real = option.resolve()
                if real.is_file() and any(root == real or root in real.parents for root in self.allowed):
                    return option
            except (OSError, ValueError):
                continue
        return None

    def ended(self):
        return None

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()


class Answer(http.server.BaseHTTPRequestHandler):
    """One request to Files."""
    protocol_version = 'HTTP/1.1'

    def __init__(self, files: Files, *args):
        self.files = files
        super().__init__(*args)

    def log_message(self, *_args):
        pass

    def do_HEAD(self):  # noqa: N802
        self.do_GET(body=False)

    def do_GET(self, body: bool = True) -> None:  # noqa: N802
        path = urlsplit(self.path).path
        # Asked by another name, it is another site's page that reaches for a server on this computer.
        ours = (self.headers.get('Host') or '').rpartition(':')[0] in ('127.0.0.1', 'localhost')
        found, data = self.files.find(path) if ours else None, None
        if found:
            with contextlib.suppress(OSError):
                data = found.read_bytes()
        kind = TYPES.get(found.suffix.lower(), 'application/octet-stream') if data is not None else 'text/plain; charset=utf-8'
        if data is not None:
            self.files.served.add(found.relative_to(self.files.checkout).as_posix())
        self.send_response(404 if data is None else 200)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data or b'')))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        if body and data:
            self.wfile.write(data)


ANSI = re.compile(r'\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)')
ADDRESS = re.compile(r'\bhttps?://(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d+)?(?![\w.-])', re.IGNORECASE)
IN_USE = re.compile(r'EADDRINUSE|already in use', re.IGNORECASE)
TROUBLE = re.compile(r'error\b|not found|cannot find|no such', re.IGNORECASE)
# How a program learns that an agent started it. Some then do otherwise than for a person: Astro's server goes to the
# background, and its command is over. A page is opened as the person would see it.
AGENTS = ('AI_AGENT', 'AGENT', 'AMP_CURRENT_THREAD_ID', 'ANTIGRAVITY_AGENT', 'AUGMENT_AGENT', 'CLAUDECODE', 'CLAUDE_CODE',
          'CLAUDE_CODE_IS_COWORK', 'CODEX_CI', 'CODEX_SANDBOX', 'CODEX_THREAD_ID', 'COPILOT_AGENT', 'COPILOT_ALLOW_ALL',
          'COPILOT_CLI', 'COPILOT_MODEL', 'CRUSH', 'CURSOR_AGENT', 'CURSOR_TRACE_ID', 'GEMINI_CLI', 'GOOSE_PROVIDER', 'OPENCODE',
          'OPENCODE_APP_INFO', 'OPENCODE_BIN_PATH', 'OPENCODE_MODES', 'OPENCODE_SERVER', 'PI_CODING_AGENT', 'QWEN_CODE', 'REPL_ID')


class Started:
    """The project's own server, started by its command. Its address is the one it prints, or the port it was given."""

    def __init__(self, command: str, checkout: Path, route: str, seconds: float = START_SECONDS):
        self.command = command
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 0))
            self.port = probe.getsockname()[1]
        self.log = tempfile.NamedTemporaryFile(prefix='look-server-', suffix='.log', dir=place(), delete=False)
        # CI: some development servers end with their input unless it is set, and it keeps them from asking anything.
        env = dict({name: value for name, value in os.environ.items() if name not in AGENTS}, PORT=str(self.port),
                   HOST='127.0.0.1', BROWSER='none', NO_COLOR='1', FORCE_COLOR='0', CI=os.environ.get('CI') or 'true')
        self.proc = subprocess.Popen(forge_proc.held(forge_proc.bash_cmd('-c', command)), cwd=str(checkout), env=env,
                                     stdin=subprocess.DEVNULL, stdout=self.log, stderr=subprocess.STDOUT,
                                     **forge_proc.popen_group_kwargs())
        try:
            self.url = self.wait(route, seconds)
        except BaseException:
            self.close()
            raise

    def said(self) -> str:
        try:
            text = Path(self.log.name).read_text(encoding='utf-8', errors='replace')
        except OSError:
            return ''
        return ANSI.sub('', text).replace('\r', '\n')

    def ended(self):
        """Why the server is gone, or None while it runs."""
        code = self.proc.poll()
        if code is None:
            return None
        lines = [line.strip() for line in self.said().splitlines() if line.strip()]
        told = next((line for line in lines if TROUBLE.search(line)), lines[-1] if lines else '')
        return f'`{self.command}` ended by itself (exit {code}' + ('' if code else ', and forge needs one that stays as long as its '
                                                                   'server') + ')' + (f': {clean(told, 200)}' if told else '')

    def addresses(self) -> list:
        """What it has printed, the lowest port first: where one command starts several servers, which of them is up first is
        chance, and the pictures before and after a change have to be of the same one."""
        found = {}
        for match in ADDRESS.finditer(self.said()):
            url = match.group(0).replace('//0.0.0.0', '//localhost').replace('//[::]', '//localhost')
            found.setdefault(urlsplit(url).port or 0, url)
        return [found[port] for port in sorted(found)]

    def wait(self, route: str, seconds: float) -> str:
        """The address at which it gives a page."""
        until, since, answers, best = time.monotonic() + seconds, None, {}, None
        while time.monotonic() < until:
            printed = self.addresses()
            every = [*printed, f'http://localhost:{self.port}', f'http://127.0.0.1:{self.port}']
            for url in every:
                if answers.get(url) != 'page':
                    answers[url] = answer_at(url, route, 5 if 'page' in answers.values() else OPEN_SECONDS)
            best = next((url for kind in ('page', 'other') for url in every if answers[url] == kind), None)
            since = since or best and time.monotonic()
            if best and (answers[best] == 'page' and all(answers[url] in ('page', 'other') for url in printed)
                         or time.monotonic() - since > BETTER_SECONDS and 'later' not in answers.values()):
                # A server that found its port taken ends in a moment, and what answers there is somebody else's.
                time.sleep(0.3)
                if not self.ended() and self.addresses() == printed:
                    return best
            gone = self.ended()
            if gone:
                raise Failed(gone)
            time.sleep(0.2)
        if best:
            return best
        raise Failed(f'`{self.command}` ' + (f'was not ready within {seconds:g} s: it still answers 503'
                                             if 'later' in answers.values() else f'gave no page within {seconds:g} s'))

    def close(self) -> None:
        for force in (False, True):
            forge_proc.kill_tree(self.proc.pid, force=force)
            with contextlib.suppress(subprocess.TimeoutExpired):
                self.proc.wait(timeout=5)
        said = self.said().strip()
        if said:                                      # the head too: there it says what it lacks
            said = said if len(said) <= 6000 else f'{said[:3000]}\n...\n{said[-3000:]}'
            print(f'--- {self.command}\n{said}\n---', flush=True)
        self.log.close()
        with contextlib.suppress(OSError):
            os.unlink(self.log.name)


def answer_at(url: str, route: str, seconds: float = OPEN_SECONDS):
    """What answers at `url`: a 'page', 'other' (its API, an error), 'later' while it asks to come back (503: Nuxt, until it has
    built the page), or None where nothing does. Where only the route is not there, it is the page's server all the same."""
    where = urlsplit(url)
    secure = where.scheme == 'https'
    try:
        with contextlib.closing(http.client.HTTPConnection(where.netloc)) as link:
            # Who is there takes a connection at once. That nobody is, Windows says after two seconds only.
            link.sock = socket.create_connection((where.hostname, where.port or (443 if secure else 80)), 0.3)
            link.sock.settimeout(seconds)
            if secure:                                # with a certificate of its own, on this computer
                link.sock = ssl._create_unverified_context().wrap_socket(link.sock, server_hostname=where.hostname)
            link.request('GET', quote(route.split('#')[0] or '/', safe="/?&=%:@!$'()*+,;~"), headers={'Accept': 'text/html,*/*;q=0.8'})
            reply = link.getresponse()
            kind, status = (reply.getheader('Content-Type') or '').lower(), reply.status
    except (OSError, http.client.HTTPException, ValueError):
        return None
    if status == 503:
        return 'later'
    if status // 100 == 3 or status < 400 and 'html' in kind:
        return 'page'
    return 'page' if route != '/' and answer_at(url, '/', seconds) == 'page' else 'other'


def end_all_of(folder: Path) -> None:
    """End what still runs out of a look's folder: a server that goes to the background is in no group of the look any more. On
    Windows the job that holds the look has it still (forge_proc.held)."""
    for force in () if os.name == 'nt' else (False, True):
        try:
            every = subprocess.run(['ps', '-A', '-ww', '-o', 'pid=,args='], capture_output=True, stdin=subprocess.DEVNULL, timeout=20)
        except (OSError, subprocess.SubprocessError):
            return
        lines = [line.split(None, 1) for line in every.stdout.decode('utf-8', 'replace').splitlines()]
        left = [int(line[0]) for line in lines if len(line) == 2 and folder.name in line[1] and int(line[0]) != os.getpid()]
        for pid in left:
            forge_proc.signal_pid(pid, force=force)
        if not left:
            return
        time.sleep(1)


# --- what to open -----------------------------------------------------------------------------------------------------

ROUTE = re.compile(r'(?:^|[\s`(\[])(/[^\s`,;)\]]*)')
SIZE = re.compile(r'(?<![\w./#-])(\d{3,4})(?:\s*[x×]\s*\d{3,4})?(?:\s*px)?(?![\w./%])')
QUOTE = r'"([^"]+)"|“([^”]+)”|„([^“”]+)[“”]|«([^»]+)»|`([^`]+)`|\'([^\']+)\''
PRESS = re.compile(r'\b(?:press|click|tap|open)\s+(?:on\s+)?(?:the\s+)?(?:' + QUOTE + ')', re.IGNORECASE)
WORDS = re.compile(r'"[^"]*"|“[^”]*”|„[^“”]*[“”]|«[^»]*»|`(?!/)[^`]*`|\'[^\']*\'')
NOTHING = re.compile(r'\W*(?:none|nothing|off|no)\W*', re.IGNORECASE)


def views_of(section: str) -> list:
    """[(route, widths, presses)] of a `## Screens` section, in its order. A line without a path is only for people."""
    views = []
    for line in (section or '').splitlines():
        if re.match(r'\s*(?:[-*+]\s+)?reference:', line, re.IGNORECASE) or '](' in line:
            continue
        bare = WORDS.sub(' ', line)
        found = ROUTE.search(bare)
        if not found:
            continue
        widths = dict.fromkeys(int(size) for size in SIZE.findall(bare[found.end():]) if 240 <= int(size) <= 3840)
        presses = [next(filter(None, match)).strip() for match in PRESS.findall(line)]
        views.append((found.group(1).rstrip('.:'), tuple(widths) or WIDTHS, tuple(presses[:MAX_PRESSES])))
    return views[:MAX_VIEWS]


def wants_none(section: str) -> bool:
    """The section says that there is nothing to look at."""
    return bool(NOTHING.fullmatch((section or '').strip()))


def changed_pages(checkout: Path, folder: str, files) -> list:
    """The routes of the changed pages among plain files, at most three: pages that nothing else asks for."""
    routes = []
    for name in files:
        if name.lower().endswith(('.html', '.htm')) and (checkout / name).is_file():
            with contextlib.suppress(ValueError):
                route = '/' + Path(name).relative_to(folder).as_posix()
                routes.append(route[:-len('index.html')] if route.endswith('/index.html') else route)
    return routes[:3]


# --- all of it --------------------------------------------------------------------------------------------------------

def look(checkout: Path, out: Path, section: str = '', start=None, files=(), routes=(), widths=(), linked=()) -> dict:
    """Open what `section` asks for and keep its pictures in `out`. -> what goes into its index.json.

    Raises Unseen when nobody can see the page here, Failed when it should have opened and did not. What was seen by then
    is in the exception's `seen`."""
    browser_path, project = find_browser(), Folder(checkout)
    if not browser_path:
        raise Unseen(no_browser())
    folder = None if start else page_folder(project, files)
    if not start and folder is None:
        raise Unseen(no_server(start_command(project, files)))
    views = [(route, tuple(widths) or WIDTHS, ()) for route in routes] or views_of(section)
    if not views:
        shown = [] if start else changed_pages(checkout, folder, files)
        views = [(route, tuple(widths) or WIDTHS, ()) for route in shown or ['/']]
    data = dict(images=[], reason=None, start=start, browser=browser_path, tried=0)
    source, browser = serve(checkout, folder, start, views[0][0], linked), None
    try:
        browser = Browser(browser_path)
        for route, sizes, presses in views:
            for width in sizes:
                first = not data['images']
                window = Window(browser, source.url, width)
                needs = look_at(window, route, presses, out, data)
                own = start_command(project, files) if needs and first and not start else None
                if own or (window.built and first and not start):         # only its own server can put this page together
                    data['images'] = []
                    raise Unseen(f'{no_server(own, page=True)}: {needs}')
    except (Unseen, Failed, ConnectionError) as error:
        gone = source.ended()                         # a page that does not come because its server is gone
        told = error if isinstance(error, Unseen) else Failed(gone or str(error))
        told.seen = data
        raise told from None
    finally:
        if browser:
            browser.close()
        source.close()
    if not start:
        data['loaded'] = sorted(source.served)
    return data


def serve(checkout: Path, folder, start, route: str, linked=()):
    """The server of the page: forge's own for plain files, else the project's."""
    if not start:
        return Files(checkout, checkout / folder, linked)
    for turn in range(4):
        try:
            return Started(start, checkout, route)
        except Failed as error:
            # A fixed port that another look at the same project holds is free again in a moment.
            if turn == 3 or not IN_USE.search(str(error)):
                raise
            time.sleep(5)


def slug(text: str, limit: int = 40) -> str:
    return re.sub(r'[^A-Za-z0-9]+', '-', text).strip('-').lower()[:limit].strip('-')


def look_at(window: Window, route: str, presses, out: Path, data: dict):
    """The pictures of one page at one width, into `out` and data['images']: as it opens, one window further down where it
    goes on, then after each press. -> what the page lacked as it opened, or None."""

    def keep(state, notes) -> tuple:
        picture = window.picture()
        base = '-'.join(filter(None, [slug(route) or 'index', str(window.width), slug(state or '')]))
        name, number = f'{base}.png', 2
        while (out / name).exists():
            name, number = f'{base}-{number}.png', number + 1
        (out / name).write_bytes(picture)
        image = dict(file=name, route=route, width=window.width, state=state, notes=notes() if notes else [])
        data['images'].append(image)
        return picture, image
    try:
        window.open(route)
        last, image = keep(None, window.notes)
        needs = window.needs or ('it stays empty' if window.empty else None)
        was = window.scroll()
        if was is not None:
            keep('one window further down', None)
            window.scroll(was)
        pressed = []
        for text in presses:
            problem = window.press(text)
            if problem:
                image['notes'] = [problem] + [note for note in image['notes'] if note != problem]
                break
            pressed.append(f'"{clean(text, 60)}"')
            now, image = keep('after pressing ' + ', then '.join(pressed), window.notes)
            if now == last:
                image['notes'].insert(0, f'Pressing {pressed[-1]} changed nothing that can be seen.')
            last = now
        data['tried'] += window.tried
        return needs
    finally:
        window.close()


def run(program, last=None) -> None:
    """Run a whole program that opens pages, and then `last`, which no stop cuts short. A stop (forge's own, Ctrl-C, a terminal
    that closes) ends what it has started, the project's server and the browser, and then the program, by that same signal, for
    a shell that waits for it goes by that. What was told to outlive its terminal still does (nohup)."""
    sorts = [getattr(signal, name) for name in ('SIGINT', 'SIGTERM', 'SIGHUP') if hasattr(signal, name)]
    sorts, came = [sort for sort in sorts if signal.getsignal(sort) != signal.SIG_IGN], []

    def answer(how) -> None:
        for sort in sorts:
            signal.signal(sort, how)

    def stop(number, _frame):
        answer(signal.SIG_IGN)                        # a second one would cut the tidying short
        came.append(number)
        raise SystemExit(128 + number)
    answer(stop)
    try:
        sys.exit(program())
    finally:
        if last:
            answer(signal.SIG_IGN)
            last()
            answer(signal.SIG_DFL)
        if came and os.name != 'nt':
            with contextlib.suppress(OSError):
                sys.stdout.flush()
            signal.signal(came[0], signal.SIG_DFL)
            os.kill(os.getpid(), came[0])


def end_with(caller: str):
    """Stop as well once the process that waits for these pictures is gone. A kill of a run, as an agent's time limit is one,
    reaches the run's process group only, and a look has its own. -> what says whether that has come."""
    if not caller.isdigit():
        return lambda: False
    pid, child = int(caller), os.getppid() == int(caller)       # an ended one that nobody collects keeps its number
    itself = forge_proc.process_identity(pid) if os.name == 'nt' else None      # there another one may soon have it

    def gone() -> bool:
        return not forge_proc.still_running(pid, itself) or child and os.getppid() != pid

    def watch():
        while not gone():
            time.sleep(1)
        if os.name == 'nt':
            _thread.interrupt_main()
            # That wakes nobody there who waits for an answer. The end of the server and of the browser is one.
            forge_proc.kill_tree(os.getpid(), force=True)
        else:
            signal.pthread_kill(threading.main_thread().ident, signal.SIGTERM)
    threading.Thread(target=watch, daemon=True).start()
    return gone


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog='forge_look.py', description=__doc__.split('\n')[0])
    parser.add_argument('--start', help='the command that starts the project\'s own server (npm start)')
    parser.add_argument('--route', action='append', default=[], help='a path to open, instead of what the section asks for')
    parser.add_argument('--width', action='append', default=[], type=int, help='a window\'s width in pixels')
    parser.add_argument('name')
    parser.add_argument('checkout', type=Path)
    parser.add_argument('out', type=Path)
    parser.add_argument('files', nargs='*')
    args = parser.parse_args(argv)
    if not args.checkout.is_dir():
        parser.error(f'{args.checkout} is not a folder')
    args.out.mkdir(parents=True, exist_ok=True)
    asked = os.environ.get('FORGE_SCREENSHOTS_SCREENS')
    section = Folder(Path()).text(asked) if asked else ''
    code = 0
    try:
        data = look(args.checkout.resolve(), args.out, section, args.start, args.files, args.route, args.width,
                    os.environ.get('FORGE_SCREENSHOTS_LINKED', '').splitlines())
    except (Unseen, Failed) as error:
        data = dict(getattr(error, 'seen', None) or dict(images=[]), reason=str(error), unseen=isinstance(error, Unseen))
        code = 3 if data['unseen'] else 1
        print(f'forge_look.py: {error}', file=sys.stderr)
    for image in data['images']:
        print(image['file'] + ''.join(f'\n  {note}' for note in image['notes']))
    (args.out / 'index.json').write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    return code


def called() -> None:
    """The look that forge-screenshots.py waits for. Where that has gone first, its folder, the copy of the project with it, is
    this one's to throw away."""
    alone = end_with(os.environ.get('FORGE_SCREENSHOTS_PID', ''))

    def leave() -> None:
        if alone() and place():
            end_all_of(Path(place()))
            os.chdir(tempfile.gettempdir())
            with contextlib.suppress(OSError):
                forge_proc.remove_tree(place())
    run(main, leave)


if __name__ == '__main__':
    called()
