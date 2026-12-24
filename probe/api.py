"""api.py STATE health | terminals | allow KEY | end-all: asks the app that runs, as its page does. The sign-in comes from its state
file and is never printed."""
import json, sys, urllib.request
from pathlib import Path

state = json.loads((Path(sys.argv[1]) / 'server.json').read_text())


def ask(method, path, body=None):
    request = urllib.request.Request(f"http://127.0.0.1:{state['port']}{path}", method=method, data=None if body is None else json.dumps(body).encode(),
                                     headers={'X-Forge-Dash-Token': state['token'], 'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=20) as answer:
        text = answer.read().decode()
        return json.loads(text) if text else None


what = sys.argv[2]
if what == 'health':
    print('  health:', json.dumps({k: v for k, v in ask('GET', '/app/health').items() if k in ('terminals', 'commands', 'version')}))
elif what == 'terminals':
    print('  terminals:', [(t['title'], t.get('said'), t.get('turn')) for t in ask('GET', '/app/terminals')['sessions'] if t['running']])
elif what == 'end-all':
    for t in ask('GET', '/app/terminals')['sessions']:
        ask('DELETE', f"/app/terminals/{t['id']}")
elif what == 'allow':
    for one in ask('GET', '/app/extensions')['extensions']:
        if one['key'] == sys.argv[3]:
            print('  ', one['key'], 'was', one['state'], '- now', ask('POST', '/app/extensions/allow', {'key': one['key'], 'digest': one['digest']}).get('state'))
elif what == 'run':
    print(next(one['key'] for one in ask('GET', '/api/runs')['runs'] if (one.get('goal') or '').startswith(sys.argv[3])))
