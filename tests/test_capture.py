"""forge screens capture (scripts/forge_capture.py, forge_capture.js, forge_scrub.py): a page of a running app as HTML and CSS.

What reads words, addresses and personal data is tried without a browser. The others capture small pages that this file
serves, and look at what was written: open it again in a window of their own, and ask how its elements are dressed."""
import dataset_isolation  # noqa: F401
import base64
import http.server
import json
import os
from pathlib import Path
import re
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from urllib.parse import urlsplit

from test_look import BROWSER, Folder, needs_browser

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'
sys.path.insert(0, str(SCRIPTS))
import forge_browser  # noqa: E402
import forge_capture  # noqa: E402
import forge_look  # noqa: E402
from forge_scrub import Scrubber, plain_words  # noqa: E402

PIXEL = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')
HEAD = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'

# One of each way to dress a page that has to be told otherwise in a stylesheet without scripts, layers and shadow trees.
DRESSED = HEAD + '''<title>Harbour</title><link rel="stylesheet" href="%(other)s/far.css"><style>
@layer base, parts, last;
@layer last { .pad { padding: 16px } }
@layer parts { div.card.card { padding: 4px } .buy { color: green !important; background: #eee } }
@layer base { :root { --line: #abc; --room: 7px 9px; --bg: #fff; --ink: #111 } #main .buy { color: blue !important; background: pink } }
.dark { --bg: #111; --ink: #eee } body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.5 sans-serif }
@property --gap { syntax: "*"; inherits: false; initial-value: 5px } .set { --gap: 30px } .gap { padding-left: var(--gap) }
.space > :not(:last-child) { margin-bottom: 20px } .nest { color: rgb(1, 2, 3); & .in { font-weight: 700 } &:hover { color: red } }
@supports (display: nope) { .nest { display: none } } @media print { body { display: none } } .unused { color: red }
.hero { min-height: 100vh } input:checked + i { background: gold } .menu { display: none } .has:hover .menu { display: block }
.ghost { position: fixed; inset: 0; pointer-events: none } .round { border-radius: 50%%; width: 40px; height: 40px }
@keyframes in { from { transform: translateY(40px) } } @keyframes never { to { top: 0 } } .moves { animation: in 9s both }
</style></head><body><div class="ghost"></div><script>var secret = 1</script><div id="app"><div class=""><div style="display:contents"><main id="main">
<div class="hero pad"><h1>Tea</h1></div><div class="card pad"><button class="buy" onclick="ask.showModal()">Buy</button></div>
<div class="far deep">Far</div><div class="set gap">outer<div class="gap" id="inner">inner</div></div>
<div class="space"><p>one</p><p id="two">two</p><p hidden>gone</p></div><div class="nest">Nest <span class="in">in</span></div><div class="moves">Moves</div>
<table><tr><th>Order</th><th>Customer</th><th>Total</th></tr><tr><td><a href="/orders/1?token=abc123">Open</a></td><td>Grace Hopper</td><td>1,250.00</td></tr></table>
<div><img class="round" src="/face.png" alt="Ada Lovelace"><b>Ada Lovelace</b> <i>ada@acme.io</i></div><p>Harbour Lights</p>
<img id="picture" srcset="/small.png 1x, /large.png 2x" src="/small.png" alt=""><label><input type="checkbox" id="tick"><i class="box">box</i></label>
<input id="mail" placeholder="Mail"><input type="password" id="pass"><select id="list"><option>One</option><option>Two</option></select><canvas id="chart" width="60" height="30"></canvas>
<svg width="20" height="20"><use href="/signs.svg#star"/></svg><tea-card><span slot="title">Title</span>Body</tea-card><tea-card>Second</tea-card>
<div class="has">Menu<div class="menu"><button>Item</button></div></div><p id="late"></p></main></div></div></div><dialog id="ask"><h2>Sure?</h2></dialog><script>
tick.checked = true; mail.value = 'ada@acme.io'; pass.value = 'hunter2'; list.selectedIndex = 1; chart.getContext('2d').fillRect(5, 5, 20, 20)
const own = new CSSStyleSheet(); own.replaceSync('#late { color: rgb(4, 5, 6) }'); document.adoptedStyleSheets = [own]; late.textContent = 'Late'
customElements.define('tea-card', class extends HTMLElement { connectedCallback() { this.attachShadow({mode: 'open'}).innerHTML = '<style>:host{display:block;border:2px solid}p{color:rgb(7,8,9)}::slotted(span){color:rgb(10,11,12)}</style><p><slot name="title"></slot> card</p><slot></slot>' } })
const wrong = document.createElement('p'); wrong.innerHTML = '<div id="block">block in a p</div>'; const p = document.createElement('p'); p.id = 'around'; p.append(wrong.firstChild || Object.assign(document.createElement('div'), {id: 'block', textContent: 'block in a p'})); main.append(p)
// What Vue's development build says of the first element of a component.
document.querySelector('.card').__vueParentComponent = {type: {__name: 'BuyCard', __file: '/src/BuyCard.vue'}, subTree: {el: document.querySelector('.card')}}
</script></body></html>'''
FAR = '@import "deep.css"; .far { padding: var(--room); padding-left: 3px; background: url(dot.png) repeat-x }'
SIGN_IN = HEAD + '''<title>Sign in</title></head><body><form onsubmit="document.cookie='in=1; path=/'; location='/inside'; return false">
<input type="password"><button>Sign in</button></form></body></html>'''
STORIES = dict(v=5, entries={'button--quiet': dict(type='story', id='button--quiet', name='Quiet', title='Forms/Button', importPath='./src/Button.stories.jsx', componentPath='./src/Button.jsx'),
                             'card--open': dict(type='story', id='card--open', name='Open', title='Card', importPath='./src/Card.stories.jsx'),
                             'card--docs': dict(type='docs', id='card--docs', name='Docs', title='Card')})


def simple(title, body=''):
    return HEAD + f'<title>{title}</title></head><body><h1>{title}</h1>{body}</body></html>'


class Site:
    """Pages of a test on a loopback port: {path: text, bytes or (status, text)}. /inside asks for a cookie."""

    def __init__(self, pages):
        site = self
        self.pages, self.asked = pages, []

        class Give(http.server.BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def do_GET(self):  # noqa: N802
                path = urlsplit(self.path).path
                site.asked.append(path)
                found = site.pages.get(path, (404, 'Not Found'))
                status, body = found if isinstance(found, tuple) else (200, found)
                if path == '/inside' and 'in=1' not in (self.headers.get('Cookie') or ''):
                    status, body = 302, ''
                body = body if isinstance(body, bytes) else body.encode()
                self.send_response(status)
                if status == 302:
                    self.send_header('Location', '/login')
                self.send_header('Content-Type', forge_look.TYPES.get(Path(path).suffix, 'text/html; charset=utf-8'))
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        class Server(socketserver.ThreadingTCPServer):
            daemon_threads = True
        self.server = Server(('127.0.0.1', 0), Give)
        self.port = self.server.server_address[1]
        self.url = f'http://127.0.0.1:{self.port}'
        threading.Thread(target=self.server.serve_forever, kwargs=dict(poll_interval=0.05), daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


class ScrubTests(unittest.TestCase):
    """What stands in the place of personal data."""

    def test_what_can_be_told_by_its_shape_is_replaced_by_the_same_shape(self):
        scrub = Scrubber()
        for text in ('ada.lovelace@acme.io', '+39 347 123 4567', '(415) 555-2671', '$1,284.50', '12,00 €', 'EUR 5', '550e8400-e29b-41d4-a716-446655440000',
                     '4242 4242 4242 4242', 'IT60 X054 2811 1010 0000 0123 456', 'sk-live-abcdef1234567890', 'ord_8fK2n3Ab', '9f8e7d6c5b4a3f2e1d', '80214466'):
            with self.subTest(text):
                now = scrub.patterns(f'It is {text}, they say')
                self.assertNotIn(text, now)
                shape = [re.sub('[a-z]', 'a', re.sub('[A-Z]', 'A', re.sub(r'\d', '0', part))) for part in (f'It is {text}, they say', now)]
                self.assertEqual(*shape)
                self.assertEqual(scrub.patterns(f'It is {text}, they say'), now)          # the same value, the same words

    def test_nobody_else_can_try_which_number_it_was(self):
        self.assertNotEqual(Scrubber(b'one computer').patterns('+39 347 123 4567'), Scrubber(b'another').patterns('+39 347 123 4567'))

    def test_what_is_nobodys_stays(self):
        for text in ('2026-12-30 at 10:30', 'v1.2.3', '1,234,567 rows', '2024-2025', '1012 of 1012 tests in 34.5 s', 'my-long-class-name-for-things-2', '127.0.0.1:5173', 'Page 3 of 12'):
            self.assertEqual(Scrubber().patterns(text), text)

    def test_a_name_is_one_where_something_beside_it_says_so(self):
        scrub = Scrubber()
        items = [dict(kind='text', text='Ada Lovelace', group=1), dict(kind='text', text='ada@acme.io', group=1), dict(kind='text', text='Account Settings', group=1),
                 dict(kind='text', text='AL', group=1, round=True), dict(kind='text', text='Hi Ada, 3 orders wait'), dict(kind='text', text='Grace Hopper', head='Customer'),
                 dict(kind='text', text='Harbour Lights'), dict(kind='value', type='text', text='221 Baker Street', label='Address'), dict(kind='value', type='text', text='tea', label='Search'),
                 dict(kind='text', text='1,200', before='$'), dict(kind='picture', text='Ada Lovelace', group=2)]
        items = [dict(item, id=i) for i, item in enumerate(items)]
        put = dict(scrub.page(items))
        self.assertEqual(sorted(put), [0, 1, 3, 4, 5, 7, 9, 10])
        name = put[0]
        self.assertEqual([len(word) for word in name.split()], [3, 8])
        self.assertEqual((put[3], put[4], put[1].split('@')[0]), (name[0] + name.split()[1][0], f'Hi {name.split()[0]}, 3 orders wait', name.split()[0].lower()))
        self.assertEqual(list(scrub.kept), ['Harbour Lights'])
        self.assertEqual(Scrubber(keep=True).page(items), [])

    def test_no_address_keeps_what_lets_somebody_in(self):
        for scrub in (Scrubber(), Scrubber(keep=True)):
            self.assertEqual(scrub.link('/orders?token=abc&page=2#top'), '/orders?page=2#top')
            self.assertEqual(scrub.link('https://ada:pass@shop.example/a?X-Amz-Signature=1'), 'https://shop.example/a')
            for address, left in (('/#access_token=abc&page=2', '/#page=2'), ('/#/runs?token=abc&page=2', '/#/runs?page=2'), ('/in#id_token=abc', '/in'), ('/a?page=1#keyboard', '/a?page=1#keyboard'), ('#', '#')):
                self.assertEqual(scrub.link(address), left)
        self.assertNotIn('ada', Scrubber().link('mailto:ada@acme.io'))
        self.assertEqual(plain_words('/a: http://x.example/?token=abc&page=2 did not open (/b?key=1): is it there? See #keys, or a=b.'),
                         '/a: http://x.example/?page=2 did not open (/b): is it there? See #keys, or a=b.')


class WordsTests(Folder):
    """What the command's words, an app's addresses and a Storybook's list mean."""

    def test_steps_are_said_as_a_person_says_them(self):
        for text, step in (('press "Filter"', ('press', 'Filter')), ('click on the “New order” button', None), ('type "Search" "green tea"', ('type', 'Search', 'green tea')),
                           ('hover “Menu”', ('hover', 'Menu')), ('wait "Saved"', ('wait', 'Saved')), ('wait 2 s', ('wait', 2.0)), ('scroll', ('scroll',)), ('press Filter', ('press', 'Filter'))):
            self.assertEqual(forge_capture.step_of(text), step or ('press', 'New order'), text)
        for text in ('dance', 'type "Search"', 'press', 'press "A" "B"'):
            with self.assertRaises(forge_capture.Wrong):
                forge_capture.step_of(text)

    def test_a_screen_is_called_after_its_route(self):
        for route, state, name in (('/', None, 'home'), ('/orders/1042?tab=2', None, 'orders-1042'), ('/#/orders/open?x=1', None, 'orders-open'), ('/docs/install.html', None, 'docs-install'),
                                   ('/orders', 'Filter open', 'orders-filter-open'), ('/' + 'long-' * 40, 'x' * 90, None)):
            slug = forge_capture.slug_of(route, state)
            self.assertRegex(slug, r'^[a-z0-9][a-z0-9-]{0,63}$')
            self.assertEqual(slug, name or slug, route)

    def test_a_walk_takes_one_page_of_each_kind_and_nothing_that_does_something(self):
        routes = forge_capture.Routes(20)
        for route in ('/', '/index.html', '/orders/1', '/orders/2', '/orders/3?x=1', '/people/ada@acme.io', '/people/9f8e7d6c5b', '/logout', '/account/delete', '/report.pdf', '/api/orders', '//evil.example/',
                      '/#/runs/12', '/#/runs/13', '/settings'):
            routes.add(route)
        seen = []
        while (one := routes.next()):
            seen.append(one['route'])
            routes.seen(one, dict(route=one['route'], title=one['route'], heading='', shape=one['route']))
        self.assertEqual(seen, ['/', '/orders/1', '/people/ada@acme.io', '/#/runs/12', '/settings'])
        self.assertEqual({one['route']: one['like'] for one in routes.told()}['/orders/1'], 2)

    def test_pages_that_look_the_same_and_pages_that_lead_to_another_one_count_once(self):
        routes = forge_capture.Routes(20)
        for route in ('/runs', '/runs/all', '/blog/a-tale', '/blog/news-of-tea', '/blog/on-water', '/blog/more'):
            routes.add(route)
        seen = []
        while (one := routes.next()):
            seen.append(one['route'])
            routes.seen(one, dict(route='/runs/all' if one['route'] == '/runs' else one['route'], title='x', heading='', shape='post' if 'blog' in one['route'] else one['route']))
        self.assertEqual(seen, ['/runs', '/blog/a-tale', '/blog/news-of-tea', '/blog/on-water'])
        self.assertEqual([one['route'] for one in routes.told()], ['/runs', '/blog/a-tale'])

    def test_screens_that_their_app_calls_the_same_are_told_apart(self):
        screens = [dict(title='Harbour', route='/', heading='Harbour'), dict(title='Harbour', route='/orders', heading='Orders'), dict(title='Harbour', route='/team', heading=''),
                   dict(title='Help', route='/help', heading='x')]
        forge_capture.titles(screens)
        self.assertEqual([one['title'] for one in screens], ['Harbour', 'Harbour: Orders', 'Harbour: /team', 'Help'])

    def test_the_stories_of_a_component_stand_together(self):
        self.assertEqual(forge_capture.stories_of(json.dumps(STORIES)), [('button--quiet', 'Forms/Button', 'Quiet', './src/Button.jsx'), ('card--open', 'Card', 'Open', './src/Card.stories.jsx')])
        old = dict(v=3, stories={'a--b': dict(id='a--b', kind='A', story='B', parameters=dict(fileName='./a.js'))})
        self.assertEqual(forge_capture.stories_of(json.dumps(old)), [('a--b', 'A', 'B', './a.js')])
        self.assertEqual([one[0] for pattern in ('button*', 'card', 'forms/*', 'none') for one in forge_capture.stories_of(json.dumps(STORIES), pattern)], ['button--quiet', 'card--open', 'button--quiet'])
        self.assertEqual(forge_capture.stories_of('<!doctype html>'), [])

    def test_the_file_of_a_component_is_a_path_of_the_project(self):
        self.put('web/src/App.tsx')
        self.put('src/Card.vue')
        self.commit()
        forge_capture.project_files.cache_clear()
        for told, file in (('http://localhost:5173/src/App.tsx?t=17', 'web/src/App.tsx'), ((self.repo / 'src/Card.vue').as_posix(), 'src/Card.vue'), ('webpack-internal:///(app-pages-browser)/./src/Card.vue', 'src/Card.vue'),
                           (f'/@fs{(self.repo / "src/Card.vue").as_posix()}' if os.name != 'nt' else 'src/Card.vue', 'src/Card.vue'), ('http://localhost/node_modules/x/a.js', ''), ('/elsewhere/a.tsx', ''), ('', '')):
            self.assertEqual(forge_capture.source_file(told, self.repo), file, told)


class CommandTests(Folder):
    """The command, as a person and as Forge's app calls it."""

    def setUp(self):
        super().setUp()
        self.put('README.md', 'x')
        self.commit()

    def forge(self, *args, browser=BROWSER, **env):
        return subprocess.run([sys.executable, str(SCRIPTS / 'forge-screens.py'), 'capture', *args, '--repo', str(self.repo)], capture_output=True, text=True, timeout=300,
                              env=dict(os.environ, FORGE_BROWSER=browser or 'nowhere', **env))

    def site(self, pages):
        site = Site(pages)
        self.addCleanup(site.close)
        return site

    def told(self, done):
        lines = [json.loads(line) for line in done.stdout.splitlines()]
        return lines[:-1], lines[-1]

    def test_forges_app_says_everything_in_one_line(self):
        line = ['--json', '--name=shop', '--url=http://localhost:5173/shop', '--routes=/a,/b', '--widths=1440,390', '--schemes=light,dark', '--json', '--json', '--json', '--repo', str(self.repo)]
        args = forge_capture.read(line)
        self.assertEqual((args.name, args.url, args.route, args.width, args.schemes, args.crawl, args.start, args.keep_data, args.visible, args.json),
                         ('shop', 'http://localhost:5173', ['/a', '/b'], [1440, 390], ('light', 'dark'), None, None, False, False, True))
        line[3], line[6], line[7] = '--routes=', '--keep-data', '--start'
        args = forge_capture.read(line)
        self.assertEqual((args.route, args.crawl, args.start, args.keep_data), (['/shop'], forge_capture.CRAWL, '', True))
        line[2] = '--url=http://localhost:5173'
        self.assertEqual((forge_capture.read(line).route, forge_capture.read(line).crawl), ([], forge_capture.CRAWL))
        line[8] = '--visible'
        self.assertEqual((forge_capture.read(line).crawl, forge_capture.read(line).visible), (None, True))

    def test_what_cannot_be_meant_is_a_wrong_command_line(self):
        for wrong in (('--url', 'http://localhost'), ('--name', 'x', '--url', 'file:///etc/passwd'), ('--name', 'x', '--url', 'javascript:alert(1)'), ('--name', '../x', '--url', 'http://localhost'),
                      ('--name', 'x', '--url', 'http://localhost', '--width', '20'), ('--name', 'x', '--url', 'http://localhost', '--widths=1440,wide'), ('--name', 'x', '--url', 'http://localhost', '--schemes=grey'),
                      ('--name', 'x', '--url', 'http://localhost', '--step', 'dance'), ('--name', 'x', '--url', 'http://localhost', '--state', 'a', '--crawl')):
            self.assertEqual(self.forge(*wrong).returncode, 2, wrong)

    def test_what_cannot_be_done_here_is_said(self):
        done = self.forge('--name', 'x', '--url', 'http://localhost', '--json', browser=None)
        self.assertEqual((done.returncode, self.told(done)[1]['reason']), (3, 'FORGE_BROWSER names nowhere, which is not there'))
        done = self.forge('--name', 'x', browser=sys.executable)
        self.assertEqual(done.returncode, 3)
        self.assertIn('--url', done.stderr)
        done = self.forge('--name', 'x', '--url', 'http://localhost', '--signed-in', browser=sys.executable)
        self.assertEqual(done.returncode, 3)
        self.assertIn('--visible', done.stderr)

    @needs_browser
    def test_a_page_that_is_not_the_one_asked_for_is_said_and_not_taken(self):
        site = self.site({'/broken': (500, 'It broke'), '/empty': HEAD + '<title>x</title></head><body><div id="root"></div></body></html>', '/login': SIGN_IN, '/good': simple('Good'),
                          '/members': (401, simple('Not allowed')), '/staff': (403, simple('Not for you')), '/signin': (401, simple('Sign in'))})
        done = self.forge('--name', 'x', '--url', site.url, '--routes=/broken,/none,/empty,/inside,/good,/members,/staff,/signin', '--width', '800', '--json')
        lines, told = self.told(done)
        self.assertEqual((done.returncode, [screen['id'] for screen in told['screens']], len(lines)), (0, ['good', 'signin'], 8), done.stderr)
        for problem, words in zip(told['problems'], ('/broken is an error page: the server answered 500', '/none is an error page: the server answered 404', '/empty stays empty', '/inside asks to sign in', '/members asks to sign in', '/staff is an error page: the server answered 403')):
            self.assertIn(words, problem)
        done = self.forge('--name', 'y', '--url', site.url + '/broken', '--width', '800')
        self.assertEqual((done.returncode, (self.repo / 'design/captures/y/capture.json').exists()), (1, False))
        self.assertIn('the server answered 500', done.stderr)

    @needs_browser
    def test_an_address_that_lets_somebody_in_opens_the_pages_and_is_written_nowhere(self):
        secret = 'k3ySecretOfTheDoor99'
        site = self.site({'/': simple('Door', f"<script>if (location.search.includes('{secret}')) document.cookie = 'in=1; path=/'</script>"), '/login': SIGN_IN,
                          '/inside': simple('Inside', f'<a href="/inside?token={secret}&page=2">Next</a><a href="http://127.0.0.1/?token={secret}">Full</a>')})
        done = self.forge('--json', '--name=x', f'--url={site.url}/?token={secret}', '--routes=/inside', '--widths=800', '--schemes=light', '--keep-data')
        self.assertEqual([screen['id'] for screen in self.told(done)[1]['screens']], ['inside'], done.stderr)
        self.assertNotIn(secret, done.stdout + done.stderr)
        files = [path for path in (self.repo / 'design/captures/x').rglob('*') if path.is_file()]
        self.assertGreater(len(files), 3)
        self.assertEqual([path.name for path in files if secret.encode() in path.read_bytes()], [])
        site.close()
        done = self.forge('--json', '--name=y', f'--url={site.url}/?token={secret}', '--routes=/inside', '--widths=800', '--keep-data')
        self.assertIn('did not open', self.told(done)[1]['reason'])
        self.assertNotIn(secret, done.stdout + done.stderr)

    @needs_browser
    def test_an_app_that_starts_dark_has_a_light_look_and_one_without_colours_has_only_one(self):
        style = '<style>:root { --bg: #fff } .dark { --bg: #101418 } body { background: var(--bg) }</style>'
        site = self.site({'/night': simple('Night', style).replace('<html ', '<html class="dark" '), '/plain': simple('Plain')})
        done = self.forge('--name', 'x', '--url', site.url, '--routes=/night,/plain', '--width', '800', '--schemes=light,dark', '--json')
        told = self.told(done)[1]
        self.assertEqual([[view['scheme'] for view in one['views']] for one in told['screens']], [['light', 'dark'], ['light']], done.stderr)
        self.assertEqual(told['problems'], ['/plain looks the same in the dark: only its light look was taken'])
        heads = [(self.repo / f'design/captures/x/night/800-{scheme}.html').read_text(encoding='utf-8') for scheme in ('light', 'dark')]
        self.assertEqual(['class="dark"' in head for head in heads], [False, True])

    @needs_browser
    def test_a_walk_finds_the_pages_and_never_signs_anybody_out(self):
        site = self.site({'/': simple('Home', '<a href="/orders/1">One</a><a href="/orders/2">Two</a><a href="/logout">Log out</a><a href="https://example.com/">Out</a><a href="/about">About</a>'),
                          '/orders/1': simple('Order'), '/orders/2': simple('Order'), '/logout': simple('Bye'), '/about': simple('About', '<a href="/team">Team</a>'), '/team': simple('Team', '<p>Us</p>'),
                          '/sitemap.xml': '<urlset><url><loc>https://harbour.example/hidden</loc></url></urlset>', '/hidden': simple('Hidden', '<ul><li>x</li></ul>')})
        _lines, told = self.told(self.forge('--list', '--crawl', '--url', site.url, '--json'))
        self.assertEqual({one['route']: (one['title'], one['like']) for one in told['routes']}, {'/': ('Home', 0), '/orders/1': ('Order', 1), '/about': ('About', 0), '/team': ('Team', 0), '/hidden': ('Hidden', 0)})
        self.assertNotIn('/logout', site.asked)
        self.assertFalse((self.repo / 'design').exists())

    @needs_browser
    def test_each_story_is_a_screen_as_high_as_what_it_shows(self):
        story = HEAD + '<style>body{margin:0;padding:16px}section{height:120px}</style></head><body><div id="storybook-root"><section>A part</section></div></body></html>'
        site = self.site({'/index.json': json.dumps(STORIES), '/iframe.html': story})
        done = self.forge('--name', 'book', '--url', site.url, '--match', 'button', '--json')
        told = self.told(done)[1]
        self.assertEqual([(one['title'], one['route'], [view['height'] for view in one['views']]) for one in told['screens']],
                         [('Button: Quiet', '/iframe.html?id=button--quiet&viewMode=story', [152])], done.stderr)
        kept = json.loads((self.repo / 'design/captures/book/capture.json').read_text(encoding='utf-8'))['screens'][0]
        self.assertEqual((kept['component'], kept['file']), ('Button', 'src/Button.jsx'))

    @needs_browser
    def test_the_projects_own_server_is_started_and_ended(self):
        self.put('index.html', simple('From the project'))
        self.commit()
        python = Path(sys.executable).as_posix()
        self.put('serve.py', 'import http.server as web, os, socketserver as net\nopen("' + (self.root / 'where').as_posix() + '", "w").write(os.getcwd() + " " + str(os.getpid()))\n'
                 'net.ThreadingTCPServer(("127.0.0.1", int(os.environ["PORT"])), web.SimpleHTTPRequestHandler).serve_forever()\n')
        self.git('config', 'forge.screens', f'"{python}" serve.py')
        done = self.forge('--json', '--name=own', '--url=http://localhost:5173', '--routes=/', '--widths=800', '--schemes=light', '--json', '--start', '--json')
        told = self.told(done)[1]
        self.assertEqual((told['status'], [one['title'] for one in told['screens']]), ('ok', ['From the project']), done.stderr)
        where, pid = (self.root / 'where').read_text(encoding='utf-8').rsplit(' ', 1)
        self.assertNotEqual(Path(where).resolve(), self.repo)
        self.assertFalse(Path(where).exists())
        self.assertFalse(forge_look.forge_proc.pid_alive(int(pid)))
        self.forge('--name', 'own', '--here', '--width', '800')
        self.assertEqual(Path((self.root / 'where').read_text(encoding='utf-8').rsplit(' ', 1)[0]).resolve(), self.repo)

    @needs_browser
    def test_a_person_signs_in_and_takes_screens_and_the_sign_in_serves_again_until_it_is_forgotten(self):
        site = self.site({'/login': SIGN_IN, '/inside': simple('Inside')})
        data = self.root / 'data'
        env = dict(FORGE_DATA_HOME=str(data))
        guided = subprocess.Popen([sys.executable, str(SCRIPTS / 'forge-screens.py'), 'capture', '--visible', '--name', 'guided', '--url', site.url + '/inside', '--width', '900', '--json', '--repo', str(self.repo)],
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                                  env=dict(os.environ, FORGE_BROWSER=BROWSER, FORGE_BROWSER_ARGS=f'--headless=new {os.environ.get("FORGE_BROWSER_ARGS", "")}', **env))
        self.addCleanup(guided.communicate)
        self.addCleanup(guided.kill)
        self.assertEqual(json.loads(guided.stdout.readline())['open'], True)
        port, main = next(data.glob('browser/*/DevToolsActivePort')).read_text(encoding='utf-8').split('\n')[:2]
        wire = forge_browser.Wire(int(port), main)
        self.addCleanup(wire.sock.close)
        numbers = iter(range(1, 999))

        def call(method, session=None, **params):
            number = next(numbers)
            wire.send(json.dumps(dict(id=number, method=method, params=params, **(dict(sessionId=session) if session else {}))))
            while True:
                answer = json.loads(wire.read(time.monotonic() + 30))
                if answer.get('id') == number:
                    return answer['result']
        target = next(one for one in call('Target.getTargets')['targetInfos'] if one['type'] == 'page')
        session = call('Target.attachToTarget', targetId=target['targetId'], flatten=True)['sessionId']

        def until(code):
            """What a script of the page gives, once it gives something."""
            end = time.monotonic() + 60
            while time.monotonic() < end:
                value = call('Runtime.evaluate', session, expression=f'(() => {{ try {{ return {code} }} catch {{ return null }} }})()', returnByValue=True)['result'].get('value')
                if value:
                    return value
                time.sleep(0.2)
            self.fail(f'it did not come to it: {code}')
        bar = 'document.querySelector("forge-bar").shadowRoot'
        until('document.querySelector("form button").click() || 1')
        until(f'document.title === "Inside" && !!{bar}')
        until(f'({bar}.querySelector("input").value = "First", {bar}.querySelector("button").click(), 1)')
        self.assertEqual(json.loads(guided.stdout.readline())['screen'], 'inside-first')
        until(f'{bar}.querySelector("output").textContent.startsWith("Taken")')
        until(f'({bar}.querySelectorAll("button")[1].click(), 1)')
        out, err = guided.communicate(timeout=120)
        self.assertEqual((guided.returncode, json.loads(out.splitlines()[-1])['match']), (0, 1.0), err)
        markup = next((self.repo / 'design/captures/guided').glob('*/*.html')).read_text(encoding='utf-8')
        self.assertIn('<h1>Inside</h1>', markup)
        self.assertNotIn('forge-bar', markup)
        again = self.forge('--name', 'later', '--url', site.url + '/inside', '--width', '900', '--signed-in', '--json', **env)
        self.assertEqual([one['title'] for one in self.told(again)[1]['screens']], ['Inside'], again.stderr)
        self.assertEqual(self.told(self.forge('--forget', '--json', **env))[1]['forgotten'], True)
        self.assertEqual(list(data.glob('browser/*')), [])


@needs_browser
class CopyTests(unittest.TestCase):
    """What is written down of a page: that it looks the same, and what is not in it."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        cls.repo = Path(cls.tmp.name).resolve() / 'repo'
        cls.repo.mkdir()
        for args in (['init', '-q'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x', '--allow-empty']):
            subprocess.run(['git', '-C', str(cls.repo), *args], check=True)
        cls.other = Site({'/far.css': FAR, '/deep.css': '.deep { letter-spacing: 3px }', '/dot.png': PIXEL})
        cls.addClassCleanup(cls.other.close)
        cls.site = Site({'/': DRESSED % dict(other=cls.other.url), '/face.png': PIXEL, '/small.png': PIXEL, '/large.png': PIXEL,
                         '/signs.svg': '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="star" viewBox="0 0 9 9"><path d="M0 0h9v9z"/></symbol></svg>'})
        cls.addClassCleanup(cls.site.close)
        cls.browser = forge_browser.Browser(BROWSER)
        cls.addClassCleanup(cls.browser.close)
        cls.out = cls.repo / 'design/captures/shop'
        cls.told = cls.capture('--schemes=light,dark', '--widths=1000,390')
        cls.data = json.loads((cls.out / 'capture.json').read_text(encoding='utf-8'))
        cls.markup, cls.rules = ((cls.out / f'home/1000-light.{kind}').read_text(encoding='utf-8') for kind in ('html', 'css'))

    @classmethod
    def capture(cls, *args, name='shop'):
        done = subprocess.run([sys.executable, str(SCRIPTS / 'forge-screens.py'), 'capture', '--name', name, '--url', cls.site.url, *args, '--json', '--repo', str(cls.repo)],
                              capture_output=True, text=True, timeout=300, env=dict(os.environ, FORGE_BROWSER=BROWSER))
        assert done.returncode == 0, done.stdout[-3000:] + done.stderr
        return json.loads(done.stdout.splitlines()[-1])

    def look(self, view, code):
        """What a script finds in a view that was written, opened as a file of its folder."""
        files = forge_look.Files(self.out, self.out)
        window = forge_browser.Window(self.browser, files.url, view['width'])
        try:
            window.open('/' + view['html'])
            self.assertEqual((window.errors, window.missing), ([], []))
            answer = window.call('Runtime.evaluate', dict(expression=f'(() => {{ const css = (one, name) => getComputedStyle(document.querySelector(one)).getPropertyValue(name); {code} }})()', returnByValue=True))
            self.assertNotIn('exceptionDetails', answer)
            return answer['result'].get('value')
        finally:
            window.close()
            files.close()

    def test_everything_stands_where_it_stood(self):
        views = [view for screen in self.told['screens'] for view in screen['views']]
        self.assertEqual([(view['width'], view['scheme'], view['off']) for view in views], [(1000, 'light', 0), (1000, 'dark', 0), (390, 'light', 0), (390, 'dark', 0)])
        self.assertEqual((self.told['match'], self.data['match']), (1.0, 1.0))
        self.assertLess(max(view['differs'] for view in views), 0.002)
        for view in self.data['screens'][0]['views']:
            self.assertEqual((self.out / view['picture']).read_bytes()[:4], b'\x89PNG')

    def test_the_rules_say_the_same_without_layers_nesting_and_shadow_trees(self):
        found = self.look(self.data['screens'][0]['views'][0], '''return [css('.card', 'padding-top'), css('.buy', 'color'), css('.buy', 'background-color'), css('.far', 'padding-top'), css('.far', 'padding-left'),
            css('.far', 'letter-spacing'), css('.far', 'background-image') !== 'none', css('#inner', 'padding-left'), css('#two', 'margin-bottom'), css('.nest .in', 'font-weight'), css('#late', 'color'),
            css('tea-card p', 'color'), css('tea-card span', 'color'), css('.space p', 'color'), css('.box', 'background-color'), css('main', 'color')]''')
        self.assertEqual(found, ['16px', 'rgb(0, 0, 255)', 'rgb(238, 238, 238)', '7px', '3px', '3px', True, '5px', '20px', '700', 'rgb(4, 5, 6)', 'rgb(7, 8, 9)', 'rgb(10, 11, 12)',
                                 'rgb(17, 17, 17)', 'rgb(255, 215, 0)', 'rgb(17, 17, 17)'])
        self.assertNotRegex(self.rules, r'@layer|@supports|@property|@import|@media print|&|\.unused|@keyframes never')
        self.assertRegex(self.rules, r'\.nest:hover \{')
        self.assertRegex(self.rules, r'\.dark \{\n  --bg: #111;')            # the other look of its tokens, in the light view too

    def test_what_a_development_build_tells_of_its_components_comes_along(self):
        self.assertEqual(self.data['framework'], 'vue')
        (hint,) = self.data['screens'][0]['hints']
        self.assertEqual((hint['component'], self.look(self.data['screens'][0]['views'][0], f'return document.querySelector({json.dumps(hint["path"])}).className')), ('BuyCard', 'card pad'))

    def test_the_page_is_dark_by_the_class_that_its_rules_ask_for(self):
        dark = next(view for view in self.data['screens'][0]['views'] if view['scheme'] == 'dark')
        self.assertEqual(self.look(dark, "return [document.documentElement.className, css('body', 'background-color')]"), ['dark', 'rgb(17, 17, 17)'])

    def test_nothing_of_it_runs_and_nothing_is_there_that_does_nothing(self):
        self.assertNotRegex(self.markup, r'<script|onclick|class="ghost"|class="menu"|<dialog|display:contents|secret')
        self.assertIn('<main id="main">', re.sub(r'\s+', ' ', self.markup).split('<body> ')[1][:20])          # its three wrappers are gone
        for part in ('checked', '<option selected>Two</option>', 'use href="#star"', '<symbol id="star"', 'src="../assets/canvas-', 'type="password"'):
            self.assertIn(part, self.markup)
        self.assertIn('min-height: 800px', self.rules)                      # a window's height, where the page is higher than one
        self.assertEqual(sorted(re.findall(r'(?:src|href)="(?!\.\./assets/|#|data:)([^"]+)"', self.markup)), sorted(['1000-light.css', '/orders/1']))
        self.assertEqual((self.out / '.gitignore').read_text(encoding='utf-8'), '*\n')
        for file in self.data['files']:
            self.assertTrue((self.out / file['path']).is_file(), file)

    def test_nobodys_name_number_or_password_is_in_it(self):
        every = '\n'.join(path.read_text(encoding='utf-8') for path in self.out.rglob('*') if path.suffix in ('.html', '.css', '.json'))
        self.assertEqual(re.findall(r'(?i)ada\b|lovelace|acme|hopper|hunter2|1,250|abc123|/face', every), [])
        self.assertEqual(self.data['kept'], ['Harbour Lights'])
        self.assertTrue({'emails', 'names', 'amounts', 'pictures'} <= set(self.data['scrubbed']))

    def test_who_asks_for_it_keeps_the_data_and_no_password(self):
        told = self.capture('--width', '1000', '--keep-data', name='real')
        markup = (self.repo / 'design/captures/real' / 'home/1000-light.html').read_text(encoding='utf-8')
        self.assertEqual([word in markup for word in ('ada@acme.io', 'Grace Hopper', '../assets/face-', 'hunter2', 'abc123')], [True, True, True, False, False])
        self.assertEqual((told['scrubbed'], told['kept']), ({}, []))

    def test_a_screen_after_some_steps_stands_beside_the_page_as_it_opens(self):
        before = (self.out / 'home/1000-light.html').read_bytes()
        told = self.capture('--width', '1000', '--state', 'Asked', '--step', 'press "Buy"', '--step', 'wait "Sure?"')
        self.assertEqual([(one['id'], one['state'], one['views'][0]['off'], one['views'][0]['height']) for one in told['screens']], [('home-asked', 'Asked', 0, 800)])
        told = self.capture('--width', '1000', '--state', 'Menu', '--step', 'hover "Menu"')
        data = json.loads((self.out / 'capture.json').read_text(encoding='utf-8'))
        self.assertEqual([one['id'] for one in data['screens']], ['home', 'home-asked', 'home-menu'])
        self.assertEqual((self.out / 'home/1000-light.html').read_bytes(), before)
        asked, menu = (one['views'][0] for one in data['screens'][1:])
        self.assertEqual(self.look(asked, "return [css('dialog', 'position'), css('[data-backdrop]', 'position'), document.elementFromPoint(500, 700).hasAttribute('data-backdrop')]"), ['fixed', 'fixed', True])
        self.assertEqual(self.look(menu, "return css('.menu', 'display')"), 'block')


if __name__ == '__main__':
    unittest.main()
