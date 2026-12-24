# What the trial of the older WebKit does. (Read by trial.py: `Doc`, `tried`, `say`, `hand`, `window` and `picture` are its own.)
import contextlib


@contextlib.contextmanager
def on(*what):
    doc = tried(Doc, *what)
    yield doc or NO


NO = type('No', (), {'__getattr__': lambda self, name: lambda *a, **k: None})()
runs = api('GET', '/api/runs')
runs = runs.get('runs', runs) if isinstance(runs, dict) else runs
run = next((r['key'] for r in runs if r['goal'].startswith('add auth')), runs[0]['key'] if runs else '')
say(len(runs), 'runs; the one at work is', run)
MORE = 'button[aria-label="More for this page"]'

with on('home', '#/home', False, {'model': 'button@balanced', 'box': '[role=dialog], [role=menu], [role=listbox]', 'more': MORE, 'title': 'h2@Needs you'}, 3000) as page:
    picture('home', window)
    page.opens('model', 'box', 'model')
    page.opens('more', 'box', 'more')

with on('run', f'#/runs/{run}/tasks', False, {'tab': '.dv-tab@Inspector', 'to': '.dv-tab@Terminals', 'more': MORE, 'box': '[role=menu]', 'answer': 'textarea[placeholder^="Tell"]', 'title': 'h1'}, 4000) as page:
    picture('run', window)
    page.ask(write=['textarea[placeholder^="Tell"]', 'First line of an answer\nand a second one\nand a third'])
    time.sleep(0.8)
    picture('answer', window)
    tab, to = page.of('tab') if page is not NO else None, page.of('to') if page is not NO else None
    if tab and to:
        page.pull(tab[1], (to[1][0] + 40, to[1][1] + 90), shot='drag')
        time.sleep(1)
        picture('dropped', window)

with on('svg', '#/extensions/svg/studio', True, {'title': 'h2@Drawings', 'words': 'p@Nothing wrong'}, 5000) as page:
    page.right('title', show=True)

with on('design', '#/extensions/design/design', False, {'more': MORE, 'box': '[role=menu]', 'said': 'textarea'}, 6000) as page:
    picture('design', window)
    page.opens('more', 'box', 'more')
