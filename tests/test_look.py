"""forge's own look at a project's pages (scripts/forge_look.py, forge_browser.py, forge_page.js) and `forge screens`.

What reads a project, a section or a server's output is tried without a browser. PageTests and LookTests open pages in the
browser of this computer, one for all of PageTests, and are skipped where there is none."""
import dataset_isolation
import contextlib
import http.client
import io
import json
import os
from pathlib import Path
import re
import shutil
import signal
import struct
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'
sys.path.insert(0, str(SCRIPTS))
import forge_browser  # noqa: E402
import forge_look  # noqa: E402
import forge_proc  # noqa: E402

PYTHON = Path(sys.executable).as_posix()
# A project's own server. All of these are plain TCP servers: http.server's own take half a minute to start on some Macs.
SERVE = f'"{PYTHON}" -c "import http.server as web, socketserver as net, sys; net.ThreadingTCPServer((\'127.0.0.1\', ' \
        'int(sys.argv[1])), web.SimpleHTTPRequestHandler).serve_forever()" $PORT'
# One that says where it is (its process and its folder), and never answers for the path it is given.
SLOW = '''import http.server, os, socketserver, sys, time

class Slow(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/' + ''.join(sys.argv[2:]):
            time.sleep(600)
        self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.end_headers()
        self.wfile.write(b'<!doctype html><img src="/never">')

server = socketserver.ThreadingTCPServer(('127.0.0.1', int(os.environ['PORT'])), Slow)
with open(sys.argv[1] + '.new', 'w', encoding='utf-8') as told:
    told.write(f'{os.getpid()} {os.getcwd()}')
os.replace(sys.argv[1] + '.new', sys.argv[1])
server.serve_forever()
'''

# Several servers from one command, on ports that go up in the order of its arguments and are printed the other way round: `page`;
# `later`, which answers 503 for a moment first; `never`, which does nothing else; `api`, which has no page.
MANY = '''import http.server, os, socketserver, sys, threading, time

born = time.monotonic()
class Answer(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        kind = self.server.kind
        self.send_response(503 if kind == 'never' or kind == 'later' and time.monotonic() < born + 1.5 else 200)
        self.send_header('Content-Type', 'application/json' if kind == 'api' else 'text/html')
        self.end_headers()
        self.wfile.write(kind.encode())

print('started by', os.environ.get('CLAUDECODE') or os.environ.get('AI_AGENT') or 'a person')
servers = [socketserver.ThreadingTCPServer(('127.0.0.1', 0), Answer) for _kind in sys.argv[1:]]
for server, kind in reversed(list(zip(sorted(servers, key=lambda one: one.server_address[1]), sys.argv[1:]))):
    server.kind = kind
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print(f'{kind}: http://localhost:{server.server_address[1]}/', flush=True)
    time.sleep(0.1)
time.sleep(600)
'''


def the_browser():
    """The browser of this computer, as a person's own FORGE_BROWSER names it."""
    with mock.patch.dict(os.environ):
        os.environ.pop('FORGE_BROWSER')
        if dataset_isolation.BROWSER:
            os.environ['FORGE_BROWSER'] = dataset_isolation.BROWSER
        return forge_browser.find_browser()


BROWSER = the_browser()
needs_browser = unittest.skipUnless(BROWSER, 'no Chrome, Chromium, Edge or Brave on this computer')

HEAD = '<!doctype html><html lang="en"><head><meta charset="utf-8">'
PHONE = '<meta name="viewport" content="width=device-width, initial-scale=1">'

# Ways of building pages that are everywhere, and none of them keeps anybody from a control.
USUAL = HEAD + PHONE + '''<title>Usual</title><style>
body{margin:0;font:16px sans-serif} header{position:sticky;top:0;height:56px;display:flex;gap:12px;background:#fff;z-index:5}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.switch{position:relative;display:inline-block;width:50px;height:24px}.switch input{opacity:0;width:0;height:0}
.switch span{position:absolute;inset:0;background:#8ac}
.card{position:relative;border:1px solid #aaa;padding:12px;width:260px}.whole::after{content:"";position:absolute;inset:0}
.menu{position:fixed;top:0;right:0;height:100%;width:240px;transform:translateX(100%)}
.scroll{height:120px;overflow:auto;width:260px}.scroll div{height:400px}
.strip{width:260px;overflow:hidden;white-space:nowrap}.strip a{display:inline-block;width:200px}
.disabled{pointer-events:none;opacity:.5}.bar{position:fixed;left:0;right:0;bottom:0;height:60px;background:#223}
</style></head><body><a class="sr" href="#main">Skip to content</a>
<header><a href="/">Home</a><button><svg width="20" height="20"><title>Menu</title><rect width="20" height="20"/></svg></button></header>
<main id="main"><label class="switch"><input type="checkbox"><span></span></label>
<div class="card"><a class="whole" href="/card">Whole card</a><p>text</p></div>
<a class="disabled" href="/x">Not now</a> <button disabled>Disabled</button> <button aria-disabled="true">Aria</button>
<p style="width:120px">A <a href="/long">link that goes over several lines of text</a> here.</p>
<div class="scroll"><div>tall</div><button>Inside a list</button></div>
<div class="strip"><a href="/1">One</a><a href="/2">Two</a><a href="/3">Three</a></div>
<button style="visibility:hidden">Hidden</button><button style="display:none">Gone</button><button style="opacity:0">Clear</button>
<details><summary>More</summary><button>In details</button></details>
<button><span style="pointer-events:none">Label</span></button><div style="height:1500px"></div>
<select><option>a</option></select><input type="range"><textarea></textarea></main>
<nav class="menu"><a href="/off">Off canvas</a></nav><footer><a href="/privacy">Privacy</a></footer><div style="height:80px"></div>
<div class="bar"><button>OK</button></div></body></html>'''

# One fault of each kind.
BROKEN = HEAD + '''<title>Broken</title><style>body{margin:0;font:16px sans-serif}.row{height:60px}table{width:900px}
.veil{position:absolute;top:60px;left:0;width:100%;height:60px}.off{pointer-events:none}</style></head><body>
<div class="row"><button>Free</button></div>
<div class="row"><button>Under a veil</button> <a href="/v">Veiled link</a></div><div class="veil"></div>
<div class="row off" id="ui"><button>One</button> <button>Two</button> <button>Three</button> <button>Four</button></div>
<table><tr><td>wide</td></tr></table>
<script>console.error('Could not', {a: 1}, 'load'); setTimeout(() => { throw new TypeError('no such thing') }, 10)</script>
<script src="/missing.js"></script></body></html>'''

# The Start button that 62 tests and every review let through (Lightkeeper): the layer of the controls lets clicks fall
# through to the scene behind it, and nothing turns them on again for the button.
DEAD = HEAD + PHONE + '''<title>Night</title><style>body{margin:0}#scene,#ui{position:fixed;inset:0}#scene{background:#123}
#ui{pointer-events:none;display:grid;place-items:center}</style></head><body><div id="scene"></div>
<div id="ui"><button id="start">Start night</button></div><script>
document.getElementById('start').onclick = () => { document.getElementById('ui').textContent = 'The night begins' }
</script></body></html>'''
ALIVE = DEAD.replace('place-items:center}', 'place-items:center}#ui button{pointer-events:auto}')

DIALOG = HEAD + PHONE + '''<title>Asks</title><style>body{margin:0}.back{position:fixed;inset:0;background:#0008}
[role=dialog]{position:fixed;top:200px;left:40px;width:240px;height:120px;background:#fff}</style></head><body>
<button>Behind</button><div class="back"><div role="dialog" aria-modal="true">Sure? <button>Yes</button></div></div></body></html>'''


class Folder(unittest.TestCase):
    """A folder of a project, to be filled."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        self.repo = self.root / 'repo'
        self.repo.mkdir()

    def put(self, name, text=''):
        path = self.repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')
        return path

    def git(self, *args):
        return subprocess.run(['git', '-C', str(self.repo), '-c', 'user.name=t', '-c', 'user.email=t@t', *args], check=True,
                              capture_output=True, text=True).stdout.strip()

    def commit(self):
        if not (self.repo / '.git').exists():
            self.git('init', '-q')
        self.git('add', '-A')
        self.git('commit', '-qm', 'as it is', '--allow-empty')
        return self.git('rev-parse', 'HEAD')

    def scripts(self, **scripts):
        self.put('package.json', json.dumps(dict(scripts=scripts)))


class ReadingTests(Folder):
    """What a section asks for, and what a project offers."""

    def test_a_line_names_a_path_the_widths_and_what_to_press(self):
        views = forge_look.views_of('\n'.join([
            'What changed:', '- / at 1280 and 390, press "Start night", then press the “Pause” button',
            '- `/shop/cart?full=1` at 1440x900px, with two things in it', '* /about.', '1. (/legal) in 100% zoom, 2 columns',
            '- reference: design/board.png — the /mockup at 1280', '- ![phone](/boards/phone.png)', '- the empty state']))
        self.assertEqual(views, [
            ('/', (1280, 390), ('Start night', 'Pause')),
            ('/shop/cart?full=1', (1440,), ()),
            ('/about', forge_look.WIDTHS, ()),
            ('/legal', forge_look.WIDTHS, ())])
        self.assertEqual(forge_look.views_of('- /a at 390, press "Open /menu", tap «Più» and click `Go`'),
                         [('/a', (390,), ('Open /menu', 'Più', 'Go'))])
        self.assertEqual(forge_look.views_of(''), [])

    def test_a_section_can_say_that_there_is_nothing_to_look_at(self):
        for text in ('none', '- None.', '(nothing)', '`off`'):
            self.assertTrue(forge_look.wants_none(text), text)
        for text in ('', '- /', 'none of the pages but /'):
            self.assertFalse(forge_look.wants_none(text), text)

    def test_a_browser_out_of_a_snap_gets_a_folder_that_both_sides_see(self):
        there = self.root / 'snap/chromium/common'
        program = self.root / 'chromium-browser'
        with mock.patch.object(os.path, 'expanduser', lambda path: path.replace('~', str(self.root))):
            self.assertEqual(forge_browser.snapped('/snap/bin/chromium'), there)
            for text, folder in (('#!/bin/sh\nexec /snap/bin/chromium "$@"\n', there), ('#!/bin/sh\nexec /opt/chrome "$@"\n', None),
                                 ('\x7fELF /snap/bin/chromium', None)):
                program.write_text(text)
                self.assertEqual(forge_browser.snapped(str(program)), folder, text)

    def test_the_start_command_is_the_one_for_working_on_the_project(self):
        project = forge_look.Folder(self.repo)
        self.assertIsNone(forge_look.start_command(project))
        for text in ('{', '[]', '{"scripts": 3}', '{"scripts": {"dev": 1, "test": "x"}}'):
            self.put('package.json', text)
            self.assertIsNone(forge_look.start_command(project), text)
        self.scripts(serve='x', start='node server.js')
        self.assertEqual(forge_look.start_command(project), 'npm start')
        self.scripts(dev='vite', start='node server.js')
        self.assertEqual(forge_look.start_command(project), 'npm run dev')
        self.put('pnpm-lock.yaml')
        self.assertEqual(forge_look.start_command(project), 'pnpm run dev')
        self.commit()
        self.assertEqual(forge_look.start_command(forge_look.Commit(self.repo)), 'pnpm run dev')

    def test_a_web_app_in_a_folder_of_its_own_starts_there(self):
        for name in ('server/package.json', 'web/package.json', 'admin/package.json', 'node_modules/x/package.json'):
            self.put(name, '{"scripts": {"dev": "x"}}')
        for name in ('web/src/App.tsx', 'web/src/pages/Cart.tsx', 'admin/src/App.vue', 'node_modules/x/a.html', 'node_modules/x/b.html',
                     'node_modules/x/c.html', 'server/main.ts', 'web/index.html'):
            self.put(name)
        self.put('package.json', '{"name": "all"}')
        self.put('yarn.lock')
        self.put('.gitignore', 'node_modules\n')
        self.commit()
        for project in (forge_look.Folder(self.repo), forge_look.Commit(self.repo)):
            self.assertEqual(forge_look.start_command(project), 'cd web && yarn run dev')
            self.assertEqual(forge_look.start_command(project, ['server/main.ts', 'admin/src/App.vue']), 'cd admin && yarn run dev')
            self.assertIsNone(forge_look.page_folder(project))           # web/index.html is that server's
        self.put('package.json', '{"scripts": {"dev": "turbo dev"}}')
        self.assertEqual(forge_look.start_command(forge_look.Folder(self.repo)), 'yarn run dev')

    def test_the_page_of_plain_files_is_the_one_nearest_to_the_change(self):
        project = forge_look.Folder(self.repo)
        self.put('docs/index.html')
        self.put('games/snake/index.html')
        self.assertEqual(forge_look.page_folder(project), 'docs')
        self.assertEqual(forge_look.page_folder(project, ['games/snake/js/board.js']), 'games/snake')
        self.assertEqual(forge_look.changed_pages(self.repo, 'games', ['games/snake/index.html', 'docs/index.html', 'games/x.js']),
                         ['/snake/'])
        # What a project with a server of its own keeps in docs/ is not its page.
        self.scripts(dev='vite')
        self.assertIsNone(forge_look.page_folder(project))
        self.put('index.html')
        self.assertEqual(forge_look.page_folder(project, ['games/snake/js/board.js']), '')

    def test_who_sees_the_pages_and_what_is_in_the_way(self):
        def by(**env):
            with mock.patch.dict(os.environ, env):
                state = forge_look.state(self.repo)
                return state['by'], state['start'], state['offer'], state['why']
        there, none = dict(FORGE_BROWSER=sys.executable), dict(FORGE_BROWSER='nowhere')
        self.put('src/App.tsx')
        self.scripts(dev='vite')
        self.commit()
        self.assertEqual(by(**there), (None, None, 'npm run dev', 'its pages need the project\'s own server (`npm run dev`), '
                                       'which nobody has allowed forge to start'))
        self.assertEqual(by(**none), (None, None, None, 'FORGE_BROWSER names nowhere, which is not there'))
        self.git('config', 'forge.screens', 'npm run dev -- --port $PORT')
        self.assertEqual(by(**there), ('server', 'npm run dev -- --port $PORT', None, None))
        self.git('config', 'forge.screens', 'OFF')
        self.assertEqual(by(**there), (None, None, None, 'it is turned off for this project'))
        self.git('config', '--unset', 'forge.screens')
        self.put('index.html')
        self.commit()
        self.assertEqual(by(**there), ('files', None, 'npm run dev', None))
        hook = self.put('.forge/screenshots', '#!/bin/bash\n')
        hook.chmod(0o755)
        self.assertEqual(by(**none)[0], 'hook')            # a hook brings its own browser

    def test_the_shell_knows_the_same_kinds_of_pages(self):
        text = (SCRIPTS / 'forge-artifact.sh').read_text(encoding='utf-8')
        body = text[text.index('forge_pages_in() {'):text.index('forge_screens_asked() {')]
        self.assertEqual(sorted(re.findall(r"'\*(\.\w+)'", body)), sorted(forge_look.PAGES))

        def pages():
            return subprocess.run(forge_proc.bash_cmd('-c', '. "$1"; forge_pages_in "$2"', 'x', (SCRIPTS / 'forge-artifact.sh').as_posix(),
                                                      self.repo.as_posix()), capture_output=True, text=True).returncode == 0
        self.put('server.go')
        self.commit()
        self.assertFalse(pages())
        self.git('config', 'forge.screens', 'go run .')
        self.assertTrue(pages())
        self.git('config', 'forge.screens', 'off')
        self.put('web/index.html')
        self.assertFalse(pages())
        self.git('config', '--unset', 'forge.screens')
        self.assertTrue(pages())


class ServingTests(Folder):
    """Where a page comes from: a folder's files, or the project's own server."""

    def ask(self, url, path, host=None, verb='GET'):
        where = url.split('//')[1]
        with contextlib.closing(http.client.HTTPConnection(where, timeout=20)) as link:
            link.request(verb, path, headers={'Host': host or where})
            reply = link.getresponse()
            return reply.status, reply.getheader('Content-Type'), reply.read().decode()

    def test_files_are_given_out_as_a_plain_web_server_would_and_nothing_beside_them(self):
        self.put('site/index.html', 'home')
        self.put('site/about.html', 'about')
        self.put('site/app.js', 'run()')
        self.put('.env', 'SECRET=1')
        outside = self.root / 'modules'
        (outside / 'three').mkdir(parents=True)
        (outside / 'three/three.js').write_text('three')
        (self.root / 'secret.txt').write_text('mine')
        linked = os.name != 'nt'
        if linked:
            (self.repo / 'node_modules').symlink_to(outside)
            (self.repo / 'site/out.txt').symlink_to(self.root / 'secret.txt')
        with mock.patch('socket.getfqdn', side_effect=AssertionError('asks the network for a name')):
            files = forge_look.Files(self.repo, self.repo / 'site')
        self.addCleanup(files.close)
        self.assertEqual(self.ask(files.url, '/'), (200, 'text/html; charset=utf-8', 'home'))
        self.assertEqual(self.ask(files.url, '/about?x=1'), (200, 'text/html; charset=utf-8', 'about'))
        self.assertEqual(self.ask(files.url, '/app.js'), (200, 'text/javascript; charset=utf-8', 'run()'))
        self.assertEqual(self.ask(files.url, '/app.js', verb='HEAD')[::2], (200, ''))
        for path in ('/none', '/../../secret.txt', '/%2e%2e/%2e%2e/secret.txt', '/out.txt', '/..\\..\\secret.txt'):
            self.assertEqual(self.ask(files.url, path)[0], 404, path)
        # Another site's page that reaches for a server on this computer comes under that site's name.
        self.assertEqual(self.ask(files.url, '/', host='evil.example:80')[0], 404)
        self.assertEqual(files.served, {'site/index.html', 'site/about.html', 'site/app.js'})
        if linked:
            whole = forge_look.Files(self.repo, self.repo, ['node_modules'])
            self.addCleanup(whole.close)
            self.assertEqual(self.ask(whole.url, '/node_modules/three/three.js')[2], 'three')
            # A link of the project's own may lead anywhere, whatever it is called.
            strict = forge_look.Files(self.repo, self.repo)
            self.addCleanup(strict.close)
            self.assertEqual(self.ask(strict.url, '/node_modules/three/three.js')[0], 404)

    def test_a_project_s_server_gets_a_free_port_and_ends_with_the_look(self):
        self.put('index.html', '<p>own</p>')
        with contextlib.redirect_stdout(open(os.devnull, 'w')):
            server = forge_look.Started(SERVE, self.repo, '/', 40)
            self.addCleanup(server.close)
            self.assertIn(str(server.port), server.url)
            self.assertIn('own', self.ask(server.url, '/')[2])
            self.assertEqual(forge_look.answer_at(server.url, '/über?q=ä#x'), 'page')      # it is not there, but a page is
            self.assertIsNone(server.ended())
            server.close()
        self.assertIsNone(forge_look.answer_at(server.url, '/'))

    def test_the_address_that_a_server_prints_counts(self):
        self.put('serve.py', 'import http.server, socketserver\n'
                 'server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), http.server.SimpleHTTPRequestHandler)\n'
                 'print(f"\\x1b[32mready\\x1b[0m on \\x1b[1mhttp://localhost:{server.server_address[1]}\\x1b[0m/", flush=True)\nserver.serve_forever()\n')
        self.put('index.html', '<p>own</p>')
        with contextlib.redirect_stdout(open(os.devnull, 'w')):
            server = forge_look.Started(f'"{PYTHON}" serve.py', self.repo, '/', 40)
            self.addCleanup(server.close)
            self.assertNotIn(str(server.port), server.url)
            self.assertIn('own', self.ask(server.url, '/')[2])

    def test_the_page_counts_and_not_what_is_up_before_it(self):
        self.put('many.py', MANY)
        with mock.patch.dict(os.environ, CLAUDECODE='1', AI_AGENT='some'), contextlib.redirect_stdout(io.StringIO()) as said:
            server = forge_look.Started(f'"{PYTHON}" many.py api later page', self.repo, '/', 40)
            self.addCleanup(server.close)
            self.assertEqual(self.ask(server.url, '/'), (200, 'text/html', 'later'))
            server.close()
            with mock.patch.object(forge_look, 'BETTER_SECONDS', 0.5):
                server = forge_look.Started(f'"{PYTHON}" many.py api', self.repo, '/shop', 40)
            self.addCleanup(server.close)
            self.assertEqual(self.ask(server.url, '/')[2], 'api')
            server.close()
            with self.assertRaisesRegex(forge_browser.Failed, 'was not ready within 4 s: it still answers 503'):
                forge_look.Started(f'"{PYTHON}" many.py never', self.repo, '/', 4)
        self.assertIn('started by a person\n', said.getvalue())

    def test_a_server_that_ends_or_gives_no_page_is_told_with_its_own_words(self):
        with contextlib.redirect_stdout(open(os.devnull, 'w')):
            with self.assertRaisesRegex(forge_browser.Failed, r'ended by itself \(exit 3\): Error: Cannot find module x'):
                forge_look.Started('echo building; echo "Error: Cannot find module x"; echo at home; exit 3', self.repo, '/', 40)
            with self.assertRaisesRegex(forge_browser.Failed, r'\(exit 0, and forge needs one that stays as long as its server\): up'):
                forge_look.Started('echo up', self.repo, '/', 40)
            with self.assertRaisesRegex(forge_browser.Failed, 'gave no page within 1 s'):
                forge_look.Started('sleep 30', self.repo, '/', 1)


class SentenceTests(unittest.TestCase):
    """What a note says."""

    def test_a_click_that_does_not_arrive_is_told_with_where_it_lands_and_why(self):
        say = forge_browser.blocked_note
        self.assertEqual(say(dict(names=[['Start night', '<button id="start">']], count=1, lands='<div id="scene">', off='<div id="ui">',
                                  over=True)),
                         'A click on "Start night" does not reach it: it lands on <div id="scene">, because pointer-events is '
                         'none on <div id="ui">.')
        self.assertEqual(say(dict(names=[['', '<a class="x">'], ['Say "no"', '']], count=2, lands='<div>', off='', over=True)),
                         'A click on <a class="x"> and "Say \'no\'" does not reach them: it lands on <div>, which lies over them.')
        self.assertEqual(say(dict(names=[['A', ''], ['B', ''], ['C', '']], count=5, lands='', off='itself', over=False)),
                         'A click on "A", "B", "C" and 2 more does not reach them: it lands on nothing, because pointer-events '
                         'is none on them.')

    def test_words_of_a_page_stay_on_one_line_and_within_bounds(self):
        self.assertEqual(forge_browser.clean('  a\n\tb\x1b[31m\x00 c\u202e '), 'a b [31m c')
        self.assertEqual(len(forge_browser.clean('x' * 900)), forge_browser.NOTE_CHARS)


@needs_browser
class PageTests(Folder):
    """One browser, a window for each test."""

    @classmethod
    def setUpClass(cls):
        cls.browser = forge_browser.Browser(BROWSER)
        cls.addClassCleanup(cls.browser.close)

    def window(self, page, width=1280, **more):
        self.put('index.html', page)
        for name, text in more.items():
            self.put(name.replace('__', '.'), text)
        files = forge_look.Files(self.repo, self.repo)
        self.addCleanup(files.close)
        window = forge_browser.Window(self.browser, files.url, width)
        self.addCleanup(window.close)
        window.open('/')
        return window

    def test_usual_ways_to_build_a_page_are_no_fault(self):
        for width in (1280, 390):
            window = self.window(USUAL, width)
            self.assertEqual(window.notes(), [], width)
            self.assertGreater(window.tried, 10)

    def test_each_thing_that_a_person_would_run_into_is_told_once(self):
        window = self.window(BROKEN, 700)
        self.assertEqual(window.notes(), [
            'A click on "Under a veil" and "Veiled link" does not reach them: it lands on <div class="veil">, which lies over them.',
            'A click on "One", "Two", "Three" and 1 more does not reach them: it lands on <body>, because pointer-events is '
            'none on <div id="ui">.',
            'Script error: TypeError: no such thing (/:7)',
            '/missing.js did not load: the server answered 404.',
            'The page is 900 px wide in a window of 700, so it scrolls sideways; <table> goes past the edge.',
            'Console error: Could not Object load'])
        self.assertEqual((window.tried, window.needs, window.built), (7, '/missing.js did not load', False))

    def test_the_button_that_nobody_can_press(self):
        for width in (1280, 390):
            window, note = self.window(DEAD, width), 'A click on "Start night" does not reach it: it lands on <div id="scene">, ' \
                'because pointer-events is none on <div id="ui">.'
            self.assertEqual(window.notes(), [note])
            self.assertEqual(window.press('start night'), note)
            window = self.window(ALIVE, width)
            before = window.picture()
            self.assertEqual((window.notes(), window.press('Start night')), ([], None))
            self.assertNotEqual(window.picture(), before)
            self.assertEqual(window.press('Start night'), 'Nothing on the page is called "Start night", so it was not pressed.')

    def test_what_a_development_server_lays_over_the_page_is_not_in_the_way(self):
        page = HEAD + PHONE + """</head><body><button style="position:fixed;left:20px;bottom:20px">Buy</button><nextjs-portal></nextjs-portal>
<script>document.querySelector('nextjs-portal').attachShadow({mode: 'open'}).innerHTML =
'<div style="position:fixed;left:0;bottom:0;width:%s;height:%s;background:#111"></div>'</script></body></html>"""
        window = self.window(page % ('90px', '60px'), 390)
        self.assertEqual((window.notes(), window.tried, window.press('Buy')), ([], 1, None))
        self.assertEqual(self.window(page % ('100%', '100%'), 390).notes(),       # an error that it shows there
                         ['A click on "Buy" does not reach it: it lands on <nextjs-portal>, which lies over it.'])

    def test_a_dialog_covers_the_page_on_purpose(self):
        window = self.window(DIALOG)
        self.assertEqual((window.notes(), window.tried), ([], 1))
        self.assertIsNone(window.press('Yes'))

    def test_a_picture_has_the_size_of_the_window_and_a_long_page_goes_on(self):
        window = self.window(USUAL, 390)
        self.assertEqual(struct.unpack('>II', window.picture()[16:24]), (390, 844))
        self.assertEqual(window.scroll(), 0)
        window.scroll(0)
        self.assertIsNone(self.window(DEAD).scroll())

    def test_a_page_that_only_a_server_can_put_together_is_known(self):
        window = self.window(HEAD + '<script type="module" src="/main.tsx"></script></head><body></body></html>', main__tsx='let a: number')
        self.assertEqual((window.needs, window.built), ('a browser cannot run /main.tsx as it is', True))
        self.assertIn('The page is empty: it shows no text and no picture.', window.notes())
        window = self.window(HEAD + '<script type="module">import * as THREE from "three"</script></head><body>x</body></html>', 390)
        self.assertIn('module specifier', window.needs)
        self.assertTrue(window.built)
        self.assertIn('A phone of 390 px shows the page small, laid out 980 px wide: it has no viewport setting.', window.notes())


class LookTests(Folder):
    """The command, as forge and a hook call it."""

    def look(self, *args, section=None, browser=BROWSER, files=()):
        env = dict(os.environ, FORGE_BROWSER=browser or 'nowhere')
        if section is not None:
            (self.root / 'screens.md').write_text(section, encoding='utf-8')
            env['FORGE_SCREENSHOTS_SCREENS'] = str(self.root / 'screens.md')
        out = self.root / 'out'
        done = subprocess.run([sys.executable, str(SCRIPTS / 'forge_look.py'), *args, 'a', str(self.repo), str(out), *files], env=env,
                              capture_output=True, text=True, timeout=180)
        return done, json.loads((out / 'index.json').read_text(encoding='utf-8')) if (out / 'index.json').exists() else None

    def test_without_a_browser_or_a_way_to_the_page_nobody_sees_it(self):
        self.put('index.html', ALIVE)
        done, index = self.look(browser=None)
        self.assertEqual((done.returncode, index['unseen'], index['images']), (3, True, []))
        self.assertEqual(index['reason'], 'FORGE_BROWSER names nowhere, which is not there')
        self.assertEqual(self.look('--width', 'x')[0].returncode, 2)

    @needs_browser
    def test_the_section_says_what_to_open_and_what_to_press(self):
        self.put('index.html', ALIVE)
        done, index = self.look(section='- / at 390, press "Start night"\n')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual([(i['file'], i['route'], i['width'], i['state'], i['notes']) for i in index['images']], [
            ('index-390.png', '/', 390, None, []),
            ('index-390-after-pressing-start-night.png', '/', 390, 'after pressing "Start night"', [])])
        self.assertEqual((index['loaded'], index['start'], index['reason']), (['index.html'], None, None))
        for image in index['images']:
            self.assertEqual((self.root / 'out' / image['file']).read_bytes()[:4], b'\x89PNG')

    @needs_browser
    def test_a_page_that_needs_the_project_s_own_server_is_opened_from_it_once_that_is_allowed(self):
        self.put('index.html', HEAD + '<script src="/built.js"></script></head><body>x</body></html>')
        self.scripts(start='node server.js')
        done, index = self.look()
        self.assertEqual((done.returncode, index['images']), (3, []))
        self.assertEqual(index['reason'], 'its pages need the project\'s own server (`npm start`), which nobody has allowed forge '
                         'to start: /built.js did not load')
        (self.repo / 'package.json').unlink()                 # without a server it is a page with a fault in it
        done, index = self.look('--width', '800')
        self.assertEqual((done.returncode, index['images'][0]['notes']), (0, ['/built.js did not load: the server answered 404.']))
        self.put('built.js', 'document.title = "built"')
        done, index = self.look('--start', SERVE, '--route', '/index.html', '--width', '800')
        self.assertEqual((done.returncode, index['start']), (0, SERVE), done.stderr)
        self.assertEqual([(i['file'], i['notes']) for i in index['images']], [('index-html-800.png', [])])
        self.assertNotIn('loaded', index)

    @needs_browser
    def test_a_page_that_has_to_be_built_was_not_seen(self):
        self.put('index.html', HEAD + '<script type="module" src="/main.tsx"></script></head><body></body></html>')
        self.put('main.tsx', 'let a: number')
        done, index = self.look()
        self.assertEqual((done.returncode, index['images'], index['reason']), (
            3, [], 'its pages need a server that builds them, and nothing says how that is started: a browser cannot run /main.tsx as it is'))

    @needs_browser
    def test_a_server_that_does_not_start_is_a_failure_with_its_words(self):
        done, index = self.look('--start', 'echo "SyntaxError: no"; exit 1')
        self.assertEqual((done.returncode, index['unseen']), (1, False))
        self.assertIn('ended by itself (exit 1): SyntaxError: no', index['reason'])


class StopTests(Folder):
    """A look that is stopped, or takes too long, leaves nothing at work and nothing on the disk."""

    def setUp(self):
        super().setUp()
        self.put('package.json', '{}')
        self.commit()
        (self.root / 'slow.py').write_text(SLOW, encoding='utf-8')
        self.told = self.root / 'told'

    def begin(self, waits_at='', browser=sys.executable, start=None, **env):
        """A look at the project's page, whose server never answers for the path `waits_at`: without its slash, which Git's bash
        would take for a folder of its own."""
        start = start or f'"{PYTHON}" "{(self.root / "slow.py").as_posix()}" "{self.told.as_posix()}" {waits_at}'
        look = subprocess.Popen([sys.executable, str(SCRIPTS / 'forge-screens.py'), 'try', '--start', start, '--repo', str(self.repo),
                                 '--out', str(self.root / 'out'), '--json'], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                                env=dict(os.environ, FORGE_BROWSER=browser, **env), **forge_proc.popen_group_kwargs())
        self.addCleanup(look.communicate)
        self.addCleanup(forge_proc.kill_tree, look.pid, True)
        return look

    def until(self, what, seconds=60):
        """What `what` gives once it gives something."""
        until = time.monotonic() + seconds
        while not (found := what()):
            self.assertLess(time.monotonic(), until, 'it did not come to it')
            time.sleep(0.05)
        return found

    def server(self):
        """The server's process, and the folder of the look, which holds the throwaway copy that the server runs in."""
        self.until(self.told.exists)
        pid, folder = self.told.read_text(encoding='utf-8').split(' ', 1)
        self.addCleanup(forge_proc.kill_tree, int(pid), True)
        return int(pid), Path(folder).parent

    def nothing_is_left(self, pid, folder):
        self.until(lambda: not forge_proc.pid_alive(pid), 30)
        self.until(lambda: not folder.exists(), 30)

    def test_a_look_that_takes_too_long_ends_the_projects_server(self):
        for seconds in ('9', '60'):                   # the second for a computer that has not even started the server by then
            look = self.begin(FORGE_SCREENSHOTS_TIMEOUT=seconds)
            if self.until(lambda: self.told.exists() or look.poll() is not None, 90) and self.told.exists():
                break
        pid, folder = self.server()
        out, err = look.communicate(timeout=60)
        self.assertEqual((look.returncode, json.loads(out)['status']), (1, 'timeout'), err)
        self.nothing_is_left(pid, folder)

    @unittest.skipIf(os.name == 'nt', 'nothing there tells a process to stop: forge ends all of a tree (forge-guard.py stop-tree)')
    def test_a_stop_ends_the_projects_server(self):
        for number in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
            with self.subTest(number):
                look = self.begin()
                pid, folder = self.server()
                look.send_signal(number)
                self.assertEqual((look.communicate(timeout=60), look.returncode), (('', ''), -number))
                self.nothing_is_left(pid, folder)
                self.told.unlink()

    def test_a_kill_of_the_command_alone_ends_the_projects_server(self):
        look = self.begin()
        pid, folder = self.server()
        self.addCleanup(shutil.rmtree, folder, True)
        look.kill()
        self.nothing_is_left(pid, folder)

    @unittest.skipIf(os.name == 'nt', 'there the job that holds the look has it')
    def test_a_server_that_goes_to_the_background_ends_with_the_look(self):
        self.put('slow.py', SLOW)
        self.put('back.py', 'import os, subprocess, sys, time\n'
                 'subprocess.Popen([sys.executable, os.path.abspath("slow.py"), sys.argv[1], "never"], start_new_session=True)\n'
                 'while not os.path.exists(sys.argv[1]):\n    time.sleep(0.05)\n')
        self.commit()
        look = self.begin(start=f'"{PYTHON}" back.py "{self.told}"')
        pid, folder = self.server()
        out, err = look.communicate(timeout=60)
        self.assertEqual((json.loads(out)['status'], look.returncode), ('failed', 1), err)
        self.nothing_is_left(pid, folder)

    def test_a_look_that_ends_by_itself_right_after_its_caller_was_killed_leaves_nothing(self):
        folder = self.root / 'given'
        (folder / 'checkout').mkdir(parents=True)
        caller = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(600)'])
        self.addCleanup(caller.wait)
        self.addCleanup(caller.kill)
        code = "import sys; sys.path.insert(0, sys.argv.pop()); import forge_look\n" \
               "forge_look.main = lambda: print('at work', flush=True) or len(sys.stdin.read())\nforge_look.called()"
        look = subprocess.Popen([sys.executable, '-c', code, str(SCRIPTS)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
                                env=dict(os.environ, FORGE_SCREENSHOTS_PID=str(caller.pid), FORGE_SCREENSHOTS_TEMP=str(folder)))
        self.addCleanup(look.kill)
        self.assertEqual(look.stdout.readline(), 'at work\n')
        caller.kill()
        caller.wait()
        look.communicate(timeout=60)
        self.assertFalse(folder.exists())

    @needs_browser
    @unittest.skipIf(os.name == 'nt', 'as above')
    def test_a_stop_ends_the_browser(self):
        look = self.begin('never', browser=BROWSER)
        pid, folder = self.server()
        profiles = forge_browser.snapped(BROWSER) or folder
        port = self.until(lambda: next(profiles.glob('look-*/profile/DevToolsActivePort'), None))

        def at_work():
            # By its name: the browser is given the path as it stands, which on a Mac leads through a link.
            every = subprocess.check_output(['ps', '-A', '-ww', '-o', 'args='], text=True).splitlines()
            return [line for line in every if port.parents[1].name in line]
        self.assertTrue(any('--user-data-dir=' in line for line in at_work()))
        look.terminate()
        self.assertEqual((look.communicate(timeout=60), look.returncode), (('', ''), -signal.SIGTERM))
        self.nothing_is_left(pid, folder)
        self.assertEqual((at_work(), port.parents[1].exists()), ([], False))


class ScreensCommandTests(Folder):
    """forge screens: what a person sees and decides."""

    def forge(self, *args, browser=sys.executable):
        return subprocess.run([sys.executable, str(SCRIPTS / 'forge-screens.py'), *args, '--repo', str(self.repo)], capture_output=True,
                              text=True, timeout=180, env=dict(os.environ, FORGE_BROWSER=browser))

    def setting(self):
        return subprocess.run(['git', '-C', str(self.repo), 'config', '--get', 'forge.screens'], capture_output=True, text=True).stdout.strip()

    def test_on_keeps_the_command_that_starts_the_server_and_auto_and_off_change_it_back(self):
        self.put('src/App.tsx')
        self.scripts(dev='vite')
        self.commit()
        out = self.forge().stdout
        self.assertIn('Nobody sees this project\'s pages in its reviews: its pages need the project\'s own server (`npm run dev`)', out)
        self.assertIn('forge screens on', out)
        done = self.forge('on')
        self.assertEqual((done.returncode, self.setting()), (0, 'npm run dev'), done.stderr)
        self.assertIn('from the server that `npm run dev` starts in a throwaway copy', done.stdout)
        state = json.loads(self.forge('on', '--start', 'make serve PORT=$PORT', '--json').stdout)
        self.assertEqual((state['by'], state['start'], state['setting']), ('server', 'make serve PORT=$PORT', 'make serve PORT=$PORT'))
        self.assertIn('turned off here', self.forge('off').stdout)
        self.assertEqual(self.setting(), 'off')
        state = json.loads(self.forge('auto', '--json').stdout)
        self.assertEqual((state['by'], state['offer'], state['setting'], self.setting()), (None, 'npm run dev', 'auto', ''))

    def test_plain_files_need_no_command(self):
        self.put('index.html', USUAL)
        self.commit()
        self.assertIn('from their files', self.forge().stdout)
        self.forge('off')
        done = self.forge('on')
        self.assertEqual((done.returncode, self.setting()), (0, ''))

    def test_the_program_forge_has_the_command(self):
        self.put('index.html', USUAL)
        self.commit()
        done = subprocess.run(forge_proc.bash_cmd((SCRIPTS.parent / 'forge').as_posix(), 'screens', '--json'), cwd=self.repo,
                              capture_output=True, text=True, timeout=180, env=dict(os.environ, FORGE_BROWSER=sys.executable))
        self.assertEqual((done.returncode, done.stderr), (0, ''))
        self.assertEqual(json.loads(done.stdout)['by'], 'files')

    def test_what_cannot_be_done_is_said(self):
        self.put('main.go')
        self.commit()
        self.assertIn('This project has no pages that forge knows of', self.forge().stdout)
        done = self.forge('on')
        self.assertEqual((done.returncode, self.setting()), (3, ''))
        self.assertIn('forge screens on --start "COMMAND"', done.stderr)
        self.assertEqual(self.forge('try').returncode, 3)
        for wrong in (('on', '--start', 'off'), ('on', '--start', 'a\nb')):
            self.assertEqual((self.forge(*wrong).returncode, self.setting()), (3, ''), wrong)
        for wrong in (('off', '--start', 'x'), ('on', '--width', '3'), ('maybe',)):
            self.assertEqual(self.forge(*wrong).returncode, 2, wrong)
        elsewhere = subprocess.run([sys.executable, str(SCRIPTS / 'forge-screens.py'), '--repo', str(self.root)], capture_output=True, text=True)
        self.assertEqual(elsewhere.returncode, 2)

    def test_the_projects_server_has_the_packages_and_what_a_setup_made_in_its_own_folder(self):
        self.put('.gitignore', 'node_modules\ngenerated\n')
        self.put('.forge/review-links', 'generated\n')
        self.put('generated/client.js', '1')
        self.put('node_modules/react/index.js', '1')
        self.put('package.json', '{}')
        self.put('show.py', 'import os\nfor name in ("node_modules/react", "generated"):\n    print(os.path.relpath(os.path.realpath(name)))\n')
        self.commit()
        out = self.root / 'pictures'
        self.forge('try', '--start', f'"{PYTHON}" show.py && {SERVE}', '--out', str(out))
        said = (out / 'look.log').read_text(encoding='utf-8').splitlines()
        self.assertEqual([Path(line).as_posix() for line in said[1:3]], ['node_modules/react', 'generated'], said)

    @needs_browser
    def test_try_shows_what_a_reviewer_would_get_of_the_folder_as_it_is(self):
        self.put('index.html', ALIVE)
        self.commit()
        self.put('index.html', DEAD)                       # not committed
        out = self.root / 'pictures'
        done = self.forge('try', '--width', '1000', '--out', str(out), browser=BROWSER)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(done.stdout.splitlines(), [str(out / 'index-1000.png'), '  A click on "Start night" does not reach it: it '
                         'lands on <div id="scene">, because pointer-events is none on <div id="ui">.'])
        self.assertEqual((self.git('status', '--porcelain'), (out / 'index-1000.png').read_bytes()[:4]), ('M index.html', b'\x89PNG'))

    @needs_browser
    @unittest.skipIf(os.name == 'nt', 'a link needs a right of its own there')
    def test_a_page_gets_what_npm_installed_and_nothing_that_a_link_of_the_project_leads_to(self):
        (self.root / 'private').mkdir()
        (self.root / 'private/key.js').write_text('1')
        (self.repo / 'assets').symlink_to(self.root / 'private')
        self.put('.gitignore', 'node_modules\nbuilt\n')
        self.put('.forge/review-links', 'built\n')
        self.put('built/app.js', '1')
        self.put('node_modules/three/three.js', '1')
        self.put('web/package.json', '{}')
        self.put('web/node_modules/react/react.js', '1')
        self.put('index.html', '<p>A page</p>' + ''.join(f'<script src="{name}"></script>' for name in (
            'node_modules/three/three.js', 'web/node_modules/react/react.js', 'built/app.js', 'assets/key.js')))
        self.commit()
        done = self.forge('try', '--width', '1000', '--out', str(self.root / 'pictures'), browser=BROWSER)
        self.assertEqual(done.stdout.splitlines()[1:], ['  /assets/key.js did not load: the server answered 404.'], done.stderr)


if __name__ == '__main__':
    unittest.main()
