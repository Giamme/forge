#!/usr/bin/env python3
"""The models this machine can run: every model in forge's registry, with the harnesses here that run it.

    forge models [--json] [--all]

A model is usable here when one of the harnesses that serve it (registry.tsv) is on PATH. Its spec is
what a profile or `--dwarf` names: the alias alone when its first harness is here, else
alias:effort:harness for the first harness that is. The efforts are the ones forge accepts for that
pairing (forge-dispatch.sh's ladders and the registry's effort column).

opencode can also run the models of the providers in its own config (opencode.json, such as a local
Ollama): those are listed too, as literal ids on opencode.

Nothing here starts a harness or calls a model: it looks at PATH and reads two files. Being on PATH is
not being signed in; `forge doctor --spec SPEC` checks one pairing, and a short dispatch proves it.
--all lists the models no harness here runs as well. Exit 0; 2 on a bad command line.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
from pathlib import Path

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_models  # noqa: E402

HARNESSES = ('codex', 'claude', 'openclaude', 'opencode', 'antigravity', 'grok')  # forge doctor's order
BINARIES = {'antigravity': 'agy'}
DISPATCH = Path(_SCRIPTS) / 'forge-dispatch.sh'
DEFAULT_EFFORT = 'medium'  # forge-dispatch.sh's default
# An alias that ends in a version (sol-6.1, opus-4.6, gemini-3.5) keeps an older model the newer
# alias moved on from (registry.tsv, #187).
OLDER = re.compile(r'-\d+(\.\d+)?$')


def ladders(path: Path = DISPATCH) -> dict:
    """forge-dispatch.sh's effort ladders, read from its ladder_for: {harness: [effort, ...]}."""
    try:
        text = path.read_text(encoding='utf-8', errors='replace')
    except OSError:
        return {}
    body = re.search(r'^ladder_for\(\) \{\n(.*?)^\}', text, re.S | re.M)
    out = {}
    for harness, words in re.findall(r'^\s+([a-z]+)\)\s+echo "([^"]*)"', body.group(1) if body else '', re.M):
        out[harness] = words.split()
    return out


def efforts(cell: str, ladder: list) -> list:
    """The efforts a registry row accepts (its effort column against the harness's ladder), weakest
    first, as `forge-dispatch.sh efforts` prints them."""
    if not ladder or cell == 'none':
        return []
    if cell in ('-', ''):
        return list(ladder)
    if cell.startswith('<='):
        top, out = cell[2:], []
        for word in ladder:
            out.append(word)
            if word == top:
                break
        return out
    listed = {w.strip() for w in cell.split(',')}
    return [w for w in ladder if w in listed]


def found_harnesses(env=None) -> dict:
    env = os.environ if env is None else env
    out = {}
    for harness in HARNESSES:
        binary = BINARIES.get(harness, harness)
        path = shutil.which(binary, path=env.get('PATH'))
        out[harness] = {'binary': binary, 'path': path}
    return out


def spec_for(alias: str, harness: str, first: str, accepted: list) -> str:
    if harness == first:
        return alias
    effort = DEFAULT_EFFORT if not accepted or DEFAULT_EFFORT in accepted else accepted[-1]
    return '%s:%s:%s' % (alias, effort, harness)


def registry_models(found: dict, rows=None, ladder=None) -> list:
    rows = forge_models.registry_rows() if rows is None else rows
    ladder = ladders() if ladder is None else ladder
    by_alias: dict = {}
    for cells in rows:
        alias, harness, model = cells[0], cells[1], cells[2]
        cell = cells[3].strip() if len(cells) > 3 else '-'
        entry = by_alias.setdefault(alias, {'alias': alias, 'model': model, 'older': bool(OLDER.search(alias)), 'runs_on': []})
        entry['runs_on'].append({'harness': harness, 'model': model, 'efforts': efforts(cell, ladder.get(harness, [])),
                                 'here': bool(found.get(harness, {}).get('path'))})
    out = []
    for entry in by_alias.values():
        first = entry['runs_on'][0]['harness']
        here = [r for r in entry['runs_on'] if r['here']]
        pick = here[0] if here else None
        entry['usable'] = pick is not None
        entry['harness'] = pick['harness'] if pick else None
        entry['efforts'] = pick['efforts'] if pick else []
        entry['spec'] = spec_for(entry['alias'], pick['harness'], first, pick['efforts']) if pick else None
        out.append(entry)
    return out


# --- opencode's own providers ------------------------------------------------------------

def _strip_jsonc(text: str) -> str:
    """JSON with comments and trailing commas (opencode.jsonc) as plain JSON."""
    out, i, n, string = [], 0, len(text), False
    while i < n:
        c = text[i]
        if string:
            out.append(c)
            if c == '\\' and i + 1 < n:
                out.append(text[i + 1])
                i += 1
            elif c == '"':
                string = False
        elif c == '"':
            string = True
            out.append(c)
        elif text.startswith('//', i):
            while i < n and text[i] != '\n':
                i += 1
            continue
        elif text.startswith('/*', i):
            end = text.find('*/', i + 2)
            i = n if end < 0 else end + 2
            continue
        else:
            out.append(c)
        i += 1
    return re.sub(r',(\s*[}\]])', r'\1', ''.join(out))


def opencode_config(env=None) -> Path | None:
    env = os.environ if env is None else env
    base = Path(env['XDG_CONFIG_HOME']).expanduser() if env.get('XDG_CONFIG_HOME') else Path(env.get('HOME') or Path.home()) / '.config'
    for name in ('opencode.json', 'opencode.jsonc'):
        path = base / 'opencode' / name
        if path.is_file():
            return path
    return None


def opencode_models(found: dict, env=None) -> tuple:
    """The models of the providers in opencode's config, each a literal id on opencode: (list, problem)."""
    path = opencode_config(env)
    if path is None:
        return [], None
    try:
        text = path.read_text(encoding='utf-8', errors='replace')
        data = json.loads(_strip_jsonc(text))
    except (OSError, ValueError) as exc:
        return [], '%s could not be read: %s' % (path, exc)
    providers = data.get('provider') if isinstance(data, dict) else None
    out = []
    for provider, body in (providers.items() if isinstance(providers, dict) else []):
        models = body.get('models') if isinstance(body, dict) else None
        for model, info in (models.items() if isinstance(models, dict) else []):
            ident = '%s/%s' % (provider, model)
            # a spec splits on ':' and stops at whitespace and commas: such an id cannot be named
            nameable = not re.search(r'[:,\s]', ident) and not ident.startswith('-')
            out.append({'id': ident, 'provider': provider, 'name': (info or {}).get('name') if isinstance(info, dict) else None,
                        'harness': 'opencode', 'here': bool(found.get('opencode', {}).get('path')),
                        'spec': '%s:%s:opencode' % (ident, DEFAULT_EFFORT) if nameable else None, 'source': str(path)})
    return out, None


def scan(env=None, rows=None) -> dict:
    found = found_harnesses(env)
    extra, problem = opencode_models(found, env)
    return {'version': 1, 'harnesses': found, 'models': registry_models(found, rows), 'opencode': extra,
            'problems': [problem] if problem else []}


def text_lines(result: dict, every: bool) -> list:
    found = result['harnesses']
    here = [h for h in HARNESSES if found[h]['path']]
    lines = ['harnesses here: %s' % (', '.join(here) if here else 'none (forge doctor says where each is looked for)')]
    rows = [m for m in result['models'] if every or m['usable']]
    if rows:
        lines.append('')
        width = max(len(m['spec'] or m['alias']) for m in rows)
        for m in rows:
            runs = ', '.join(r['harness'] + ('' if r['here'] else ' (not here)') for r in m['runs_on'])
            note = ' older' if m['older'] else ''
            dial = '  efforts %s..%s' % (m['efforts'][0], m['efforts'][-1]) if len(m['efforts']) > 1 else ''
            lines.append('  %-*s  %s on %s%s%s' % (width, m['spec'] or m['alias'], m['model'], runs, dial, note))
    else:
        lines.append('no model of the registry runs here: install a harness (forge dash: Harnesses, Marketplace)')
    oc = [m for m in result['opencode'] if every or m['here']]
    if oc:
        lines += ['', "from opencode's config:"]
        for m in oc:
            lines.append('  %s' % (m['spec'] or m['id'] + '  (its id has a colon: a spec cannot name it)'))
    lines += result['problems']
    lines += ['', 'On PATH is not signed in: forge doctor --spec SPEC checks one pairing.']
    return lines


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog='forge models', description=__doc__.split('\n\n')[0])
    p.add_argument('--json', action='store_true', help='the scan as JSON')
    p.add_argument('--all', action='store_true', help='list the models no harness here runs too')
    args = p.parse_args(argv)
    result = scan()
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print('\n'.join(text_lines(result, args.all)))
    return 0


if __name__ == '__main__':
    sys.exit(main())
