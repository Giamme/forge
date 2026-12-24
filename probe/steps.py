# What the trial does. (Read by trial.py: `Doc`, `tried`, `say`, `hand`, `window` and `picture` are its own.)
import contextlib


@contextlib.contextmanager
def on(*what):
    """a page to try; what goes wrong on it is said, and the next one follows"""
    doc = tried(Doc, *what)
    if doc: yield doc
    else: yield None


NO = type('No', (), {'__getattr__': lambda self, name: lambda *a, **k: None})()

with on('home', '#/home', False, {'title': 'h2@No runs yet', 'link': 'a[href^="#"]@See them', 'words': '*@claude is installed', 'key': 'button@Plan it', 'field': 'textarea'}) as page:
    page = page or NO
    page.right('title')
    page.right('key')
    page.right('link', show=True)
    page.right('field', show=True)
    page.beside('title')
    page.row('link')

with on('market', '#/library/skills/marketplace', False, {'words': 'p@Pick a skill', 'field': 'input', 'count': '.mono-meta@skills in the index', 'name': '*@changelogger'}, 4000) as page:
    page = page or NO
    page.right('words', show=True)
    page.mark('words', show=True)
    page.right('count')
    page.right('field', show=True)

with on('svg', '#/extensions/svg/studio', True, {'title': 'h2@Drawings', 'key': 'button@Results', 'field': 'input[type=search], input@', 'words': 'p@Nothing wrong', 'label': 'label@Bring in files', 'name': '*@cup'}, 5000) as page:
    page = page or NO
    page.right('title', show=True)
    page.right('key')
    page.right('words', show=True)
    page.mark('words', show=True)
    page.right('label')
    page.right('field', show=True)
    page.beside('title')

with on('design', '#/extensions/design/design', True, {'title': 'h1', 'words': 'p@A board holds', 'key': 'button@New board'}, 4000) as page:
    page = page or NO
    page.right('words')
    page.mark('words')
    page.right('title')
    if page is not NO:
        place = page.of('title')
        if place: page.right('ground', (window[0] + int(window[2] * 0.45), window[1] + 90), True, 'the empty ground of the page')
