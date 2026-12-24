# What the second trial of the older WebKit does: every kind of page once, words marked in each kind of text, the bar at the left.
import contextlib


@contextlib.contextmanager
def on(*what):
    doc = tried(Doc, *what)
    yield doc or NO


NO = type('No', (), {'__getattr__': lambda self, name: lambda *a, **k: None})()
runs = api('GET', '/api/runs')
runs = runs.get('runs', runs) if isinstance(runs, dict) else runs
run = next((r['key'] for r in runs if r['goal'].startswith('add auth')), runs[0]['key'] if runs else '')
ended = next((r['key'] for r in runs if 'Idempotency' in r['goal']), run)
terminal = api('POST', '/app/terminals', {'command': ['/bin/sh', '-c', 'for i in 1 2 3 4 5 6 7 8 9; do echo "line $i of what a machine says"; done; echo "forge stands on this Mac as it should"; exec sleep 900'], 'dir': str(root), 'title': 'A trial'}) if not win else {}
say('a terminal:', {k: terminal.get(k) for k in ('id', 'title', 'state')} if isinstance(terminal, dict) else terminal)

with on('market', '#/library/skills/marketplace', False, {'words': 'p@Pick a skill', 'field': 'input'}, 4000) as page:
    page.mark('words', show=True)
    page.right('field', show=True)
with on('terminal', '#/terminals', False, {'words': '.xterm-rows > div@forge stands'}, 4000) as page:
    found = page.of('words')
    if found:
        x, y = page.on(found[0]['x'] - found[0]['w'] / 2, found[0]['y'])
        page.pull((x + 2, y), (x + 150, y))
        time.sleep(0.4)
    picture('terminal', window)
with on('changes', f'#/runs/{ended}/changes', False, {'words': 'code@+, .diff-line@, [data-slot*=diff] *@'}, 4500) as page: picture('changes', window)
for name, address, frame, wait in (
    ('conversation', f'#/runs/{run}/conversation', False, 2500), ('verification', f'#/runs/{ended}/verification', False, 2500), ('table', '#/runs/all/table', False, 2500),
    ('models', '#/library/models/machine', False, 2500), ('settings', '#/settings/appearance', False, 2500), ('manage', '#/extensions/manage/design', False, 2500),
    ('architecture', '#/extensions/architecture/map', False, 7000), ('github', '#/extensions/github/github', False, 4000), ('svgs', '#/extensions/svg/studio', False, 4000)):
    with on(name, address, frame, {'any': 'h1, h2, button'}, wait) as page: picture(name, window)
with on('home', '#/home', False, {'more': 'button[aria-label="More for this page"]', 'box': '[role=menu]', 'search': 'button@Search or go', 'dialog': '[role=dialog]'}, 3000) as page:
    picture('home', window)
    page.opens('search', 'dialog', 'search')
