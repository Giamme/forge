#!/usr/bin/env python3
"""The models this machine can run: forge's registry, and what the harnesses here say they serve.

    forge models [--json] [--all] [--latest] [--harness H] [--scan | --refresh]

A model is usable here when a harness that serves it is on PATH. Its spec is what a profile or
`--dwarf` names: the alias alone when the registry knows it on its first harness, alias:effort:harness
on another, and `id:medium:harness` for a model only its harness knows. The efforts are the ones forge
accepts for that pairing (forge-dispatch.sh's ladders and the registry's effort column).

--scan asks each harness here that can list its models (codex through its app-server, `opencode
models`, `grok models`, `agy models`, `pi --list-models`, `kimi provider list`) and keeps the answers in <config>/forge/models.json, which later
calls read; --refresh also has opencode update its list from models.dev first. A model its harness was
asked about and did not list is marked so. opencode's own config (opencode.json, a local Ollama say)
is read every time. Each model has a family and a version read from its id; --latest keeps only the
newest version of each family among the models here.

Listing calls no model, but a harness may fetch its list from its provider. Being on PATH is not being
signed in: `forge doctor --spec SPEC` checks one pairing, and a short dispatch proves it. --all lists
the models no harness here runs as well. Exit 0; 2 on a bad command line.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_models  # noqa: E402

HARNESSES = ('codex', 'claude', 'openclaude', 'opencode', 'antigravity', 'grok', 'pi', 'kimi')  # forge doctor's order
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


# --- what the harnesses say they serve ---------------------------------------------------
#
# `forge models --scan` asks each harness here that can list its models, and keeps the answer in
# <config>/forge/models.json, so the next `forge models` (and the app) read it without asking again.
# Listing starts no session and calls no model; a harness may fetch its list from its provider.

ASKED = ('codex', 'opencode', 'grok', 'antigravity', 'pi', 'kimi')  # the harnesses with a way to list their models
ASK_TIMEOUT = {'codex': 25, 'opencode': 90, 'grok': 25, 'antigravity': 25, 'pi': 25, 'kimi': 25}
CACHE_VERSION = 1


def cache_path(env=None) -> Path:
    """<config>/forge/models.json: forge_prefs.config_dir() read from `env`."""
    env = os.environ if env is None else env
    value = env.get('XDG_CONFIG_HOME') or ''
    base = Path(value).expanduser() if value else None
    if base is None or not base.is_absolute():
        base = Path(env.get('HOME') or Path.home()) / '.config'
    return base / 'forge' / 'models.json'


_COLOURS = re.compile(r'\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\))')  # and the links a terminal shows


def _argv(path: str, *args: str) -> list:
    if os.name == 'nt':
        import forge_proc
        return forge_proc.resolve_win_command([path, *args])[1]
    return [path, *args]


def _last(text: str) -> str:
    """The last line of what a harness said, short: its reason, when it stops."""
    lines = _COLOURS.sub('', text).strip().splitlines()
    return lines[-1].strip()[:300] if lines else ''


def _no_start(path: str, exc: OSError) -> str:
    """Why a harness did not start: it is made for another kind of computer, or what runs it is gone."""
    if isinstance(exc, FileNotFoundError) and os.path.exists(path):
        try:
            with open(path, 'rb') as f:
                first = f.readline(300).decode('utf-8', 'replace').strip()
        except OSError:
            first = ''
        if first.startswith('#!'):
            return 'it could not be started: %s, which runs it, is gone' % first[2:].strip()
    return 'it could not be started: %s' % (exc.strerror or exc)


def _run(path: str, args: list, timeout: float, env=None) -> str:
    """A listing command's standard output; raises RuntimeError with the reason it failed."""
    try:
        done = subprocess.run(_argv(path, *args), capture_output=True, text=True, encoding='utf-8',
                              errors='replace', timeout=timeout, stdin=subprocess.DEVNULL, env=env)
    except subprocess.TimeoutExpired:
        raise RuntimeError('gave no answer in %d s' % timeout) from None
    except OSError as exc:
        raise RuntimeError(_no_start(path, exc)) from None
    if done.returncode != 0:
        raise RuntimeError('exit %d: %s' % (done.returncode, _last(done.stderr) or _last(done.stdout) or 'no reason given'))
    return done.stdout


_UNREAD = 'it answered in a way this forge cannot read'


def ask_codex(path: str, timeout: float, env=None) -> list:
    """codex's own list, through `codex app-server` (JSON-RPC lines on stdio): initialize, then
    model/list page by page. Hidden models are left out, as codex's own picker does."""
    said = tempfile.TemporaryFile()  # its log: the reason, when it stops instead of answering
    try:
        proc = subprocess.Popen(_argv(path, 'app-server'), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=said, text=True, encoding='utf-8', errors='replace', env=env)
    except OSError as exc:
        said.close()
        raise RuntimeError(_no_start(path, exc)) from None
    lines: queue.Queue = queue.Queue()

    def read():
        for line in proc.stdout:
            lines.put(line)
        lines.put(None)

    reader = threading.Thread(target=read, daemon=True)
    reader.start()
    deadline = time.monotonic() + timeout

    def stopped():
        said.seek(0, os.SEEK_END)
        said.seek(max(0, said.tell() - 4000))
        why = _last(said.read().decode('utf-8', 'replace'))
        return RuntimeError('stopped before it answered' + (': ' + why if why else ''))

    def send(message):
        try:
            proc.stdin.write(json.dumps(message) + '\n')
            proc.stdin.flush()
        except OSError:
            raise stopped() from None

    def answer(ident):
        while True:
            left = deadline - time.monotonic()
            if left <= 0:
                raise RuntimeError('gave no answer in %d s' % timeout)
            try:
                line = lines.get(timeout=left)
            except queue.Empty:
                continue
            if line is None:
                raise stopped()
            try:
                message = json.loads(line)
            except ValueError:
                continue
            if isinstance(message, dict) and message.get('id') == ident:
                if message.get('error'):
                    error = message['error']
                    raise RuntimeError(str(error.get('message') if isinstance(error, dict) else error)[:300])
                result = message.get('result') or {}
                if not isinstance(result, dict):
                    raise RuntimeError(_UNREAD)
                return result

    try:
        send({'method': 'initialize', 'id': 0, 'params': {'clientInfo': {'name': 'forge', 'title': 'forge models', 'version': '1'}}})
        answer(0)
        send({'method': 'initialized', 'params': {}})
        out, cursor = [], None
        for page in range(1, 21):
            params = {'limit': 100, 'includeHidden': False}
            if cursor:
                params['cursor'] = cursor
            send({'method': 'model/list', 'id': page, 'params': params})
            result = answer(page)
            data = result.get('data') or []
            if not isinstance(data, list):
                raise RuntimeError(_UNREAD)
            for item in data:
                if not isinstance(item, dict) or item.get('hidden'):
                    continue
                ident = item.get('model') or item.get('id')
                if not isinstance(ident, str) or not ident:
                    continue
                name, efforts = item.get('displayName'), item.get('supportedReasoningEfforts')
                efforts = [e.get('reasoningEffort') for e in efforts if isinstance(e, dict)] if isinstance(efforts, list) else []
                out.append({'id': ident, 'name': name if isinstance(name, str) and name else None, 'default': bool(item.get('isDefault')),
                            'efforts': [e for e in efforts if isinstance(e, str)]})
            cursor = result.get('nextCursor')
            if not cursor:
                break
        return out
    except (OSError, ValueError) as exc:
        raise RuntimeError(str(exc)) from None
    finally:
        try:
            proc.stdin.close()
        except OSError:
            pass
        proc.kill()
        proc.wait()
        reader.join(2)
        if not reader.is_alive():
            proc.stdout.close()
        said.close()


# A model id as a CLI prints it: letters, digits, dots, dashes, underscores, slashes and colons.
_ID = re.compile(r'^[A-Za-z0-9](?:[A-Za-z0-9._:/-]*[A-Za-z0-9])?$')
_NOT_IDS = {'model', 'models', 'name', 'id', 'available', 'default', 'provider', 'current', 'usage'}
_MARK = re.compile(r'^(?:[*•>│|+-]+|[(\[]?\d{1,3}[.)\]])(?=\s)')  # a bullet, a border, or the number of a list


def ids_in(text: str) -> list:
    """The model ids in a listing printed for people: the first word of each line that looks like one
    (colours, bullets, `*` markers, list numbers and table borders dropped). A line whose first word has
    no digit, dash, dot or slash is a heading, not a model; nor is a link one, a date, or the first word
    of a sentence ("Sign-in required")."""
    out = []
    for line in _COLOURS.sub('', text).splitlines():
        line = _MARK.sub('', line.strip()).lstrip('*•-+>│|').strip()
        if not line:
            continue
        word = line.split()[0].strip('`,|')  # a full stop stays: "Sign-in." ends a sentence, and no id
        if word.lower().rstrip(':') in _NOT_IDS or word.endswith(':') or not _ID.match(word):
            continue
        if not re.search(r'[0-9./-]', word) or not re.search(r'[A-Za-z]', word) or '://' in word:
            continue
        if re.match(r'\d{4}-\d\d-\d\d', word) or (word[0].isupper() and not re.search(r'[0-9/]', word)):
            continue
        if word not in out:
            out.append(word)
    return out


def ask_opencode(path: str, timeout: float, env=None, refresh=False) -> list:
    """`opencode models` prints provider/model, one a line; --refresh updates its list from models.dev."""
    text = _run(path, ['models', '--refresh'] if refresh else ['models'], timeout, env)
    return [{'id': i} for i in ids_in(text) if '/' in i]


def ask_plain(path: str, timeout: float, env=None) -> list:
    """`grok models`, `agy models`: a list printed for people, read word by word."""
    return [{'id': i} for i in ids_in(_run(path, ['models'], timeout, env))]


def ask_pi(path: str, timeout: float, env=None) -> list:
    """`pi --list-models`: a table whose first two columns are the provider and the model, for each provider
    that pi is signed in to."""
    rows = [line.split() for line in _COLOURS.sub('', _run(path, ['--list-models'], timeout, env)).splitlines()]
    return [{'id': '%s/%s' % (row[0], row[1])} for row in rows if len(row) > 2 and row[:2] != ['provider', 'model']
            and _ID.match(row[0]) and _ID.match(row[1])]


def ask_kimi(path: str, timeout: float, env=None) -> list:
    """`kimi provider list --json`: the models of its config.toml, by the name that --model takes. The answer
    has the providers' keys in it as well; nothing but the models is read."""
    try:
        models = json.loads(_run(path, ['provider', 'list', '--json'], timeout, env)).get('models')
        out = []
        for ident, info in models.items():
            info = info if isinstance(info, dict) else {}
            efforts = info.get('supportEfforts') if isinstance(info.get('supportEfforts'), list) else []
            name = info.get('displayName')
            out.append({'id': ident, 'name': name if isinstance(name, str) and name else None,
                        'efforts': [e for e in efforts if isinstance(e, str)]})
        return out
    except (AttributeError, ValueError):
        raise RuntimeError(_UNREAD) from None


def ask(found: dict, env=None, refresh=False, only=None) -> dict:
    """Ask every harness here that can list its models: {harness: {ok, error, models, at}}. They are asked
    side by side, so it takes as long as the slowest."""
    paths = {h: found.get(h, {}).get('path') for h in ASKED if not only or h in only}

    def one(harness):
        path, timeout = paths[harness], ASK_TIMEOUT[harness]
        try:
            if harness == 'codex':
                models = ask_codex(path, timeout, env)
            elif harness == 'opencode':
                models = ask_opencode(path, timeout, env, refresh)
            elif harness in ('pi', 'kimi'):
                models = (ask_pi if harness == 'pi' else ask_kimi)(path, timeout, env)
            else:
                models = ask_plain(path, timeout, env)
            if not models:
                raise RuntimeError('it printed no model id forge could read')
            answer = {'ok': True, 'error': None, 'models': models}
        except RuntimeError as exc:
            answer = {'ok': False, 'error': str(exc), 'models': []}
        return {**answer, 'at': _now()}

    here = [harness for harness in ASKED if paths.get(harness)]
    with ThreadPoolExecutor(max_workers=len(ASKED)) as pool:
        return dict(zip(here, pool.map(one, here)))


def _now() -> str:
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())


def load_cache(env=None) -> dict | None:
    path = cache_path(env)
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or data.get('version') != CACHE_VERSION or not isinstance(data.get('harnesses'), dict):
        return None
    for answer in data['harnesses'].values():
        models = answer.get('models') if isinstance(answer, dict) else None
        if not isinstance(models, list) or not all(isinstance(m, dict) and isinstance(m.get('id'), str) for m in models):
            return None  # not as save_cache() writes one: the harnesses can be asked again
    return data


def save_cache(listed: dict, env=None, old=None) -> tuple:
    """(what the harnesses answered, why it was not kept for the next time or ''): a harness not asked this
    time keeps its last answer. An answer that a full disk does not take is shown all the same."""
    harnesses = dict((old or {}).get('harnesses') or {})
    harnesses.update(listed)
    data = {'version': CACHE_VERSION, 'scanned_at': _now(), 'harnesses': harnesses}
    path = cache_path(env)
    tmp = path.with_name(path.name + '.%d.tmp' % os.getpid())
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            tmp.write_text(json.dumps(data, indent=2) + '\n', encoding='utf-8')
            os.replace(tmp, path)
        except OSError:
            tmp.unlink(missing_ok=True)
            raise
    except OSError as error:
        return data, 'what the harnesses answered was not kept in %s: %s' % (path, error.strerror or error)
    return data, ''


# --- families and versions ---------------------------------------------------------------

_TAGS = {'preview', 'latest', 'exp', 'experimental', 'beta', 'alpha'}


def family_version(model: str) -> tuple:
    """A model's family and version, from its id: claude-opus-5-5 is claude-opus 5.5,
    github-copilot/gemini-3.1-pro-preview is gemini-pro 3.1, qwen3.8-max is qwen-max 3.8, gpt-4o is gpt-o 4.
    Sizes (120b) stay in the family; a snapshot date (20251101) only orders one version's ids."""
    base = forge_models.bare_name(model)
    family, version, snapshot = [], [], ''
    joined = True  # the next number still belongs to the version
    for token in re.split(r'[-_:\s]+', base):
        if not token:
            continue
        if (re.fullmatch(r'\d{4,}', token) and (version or family)) or (snapshot and token.isdigit()):
            snapshot += token
            joined = False
            continue
        if re.fullmatch(r'\d+(\.\d+)*', token):
            if joined and (not version or '.' not in token):
                version += token.split('.')
            else:
                family.append(token)
            continue
        if version:
            joined = False
        if token in _TAGS:
            continue
        if re.fullmatch(r'\d+(\.\d+)?[bkmt]', token):
            family.append(token)
            continue
        m = re.fullmatch(r'v(\d+(?:\.\d+)*)', token) or re.fullmatch(r'([a-z]+)(\d+(?:\.\d+)*)([a-z]*)', token) \
            or re.fullmatch(r'()(\d+(?:\.\d+)*)([a-z]+)', token)
        if m and not version:
            parts = m.groups()
            if len(parts) == 1:
                version = parts[0].split('.')
            else:
                if parts[0]:
                    family.append(parts[0])
                version = parts[1].split('.')
                if parts[2]:
                    family.append(parts[2])
            joined = False
            continue
        family.append(token)
    return '-'.join(family) or base, '.'.join(version), snapshot


def _order(version: str, snapshot: str) -> tuple:
    return tuple(int(p) for p in version.split('.') if p.isdigit()), snapshot


def mark_latest(rows: list) -> None:
    """latest: the row's version is the newest of its family on its harness, among the rows that run
    here (and that their harness listed, when it was asked); a row that does not run here is compared
    with every row of its family on its harness. An id without a version (a moving name) is always
    latest. Per harness, because each is its own way to reach a model (a subscription, a key): opus 6
    through opencode does not make the claude CLI's newest opus older."""
    live_top, all_top = {}, {}
    for row in rows:
        group, key = (row.get('harness'), row['family']), _order(row['version'], row['snapshot'])
        all_top[group] = max(all_top.get(group, key), key)
        if row['live']:
            live_top[group] = max(live_top.get(group, key), key)
    for row in rows:
        if not row['version']:
            row['latest'] = True
            continue
        group = (row.get('harness'), row['family'])
        top = live_top[group] if row['live'] and group in live_top else all_top[group]
        row['latest'] = _order(row['version'], row['snapshot'])[0] >= top[0]


# --- the catalogue -----------------------------------------------------------------------

def _nameable(ident: str) -> bool:
    # a spec splits on ':' and stops at whitespace and commas: such an id cannot be named
    return not re.search(r'[:,\s]', ident) and not ident.startswith('-')


def _pi_row(model: str, listed: list, index: dict) -> str:
    """The row that a model of pi's list belongs to. The registry names some without a provider, and pi then takes
    the one it is signed in to that has it. With several it stops and asks which, so each keeps a row of its own."""
    bare = model.partition('/')[2]
    alike = sum(1 for item in listed if isinstance(item.get('id'), str) and item['id'].partition('/')[2] == bare)
    return bare if alike == 1 and ('pi', bare) in index else model


def catalog(found: dict, entries: list, oc_config: list, listed: dict, ladder: dict) -> list:
    """Every model a profile could name, one row per model and harness: forge's registry, what the
    harnesses here listed, and opencode's config. A row the registry knows is named by its alias; any
    other is a literal id on its harness (`id:medium:harness`)."""
    rows, index = [], {}

    def add(harness, model, **fields):
        key = (harness, model)
        if key in index:
            row = index[key]
            for source in fields.get('sources', []):
                if source not in row['sources']:
                    row['sources'].append(source)
            for name in ('name', 'default'):
                if fields.get(name) and not row.get(name):
                    row[name] = fields[name]
            return row
        here = bool(found.get(harness, {}).get('path'))
        family, version, snapshot = family_version(model)
        row = {'key': '%s@%s' % (model, harness), 'model': model, 'harness': harness, 'name': None, 'alias': None,
               'spec': None, 'efforts': [], 'here': here, 'listed': None, 'default': False, 'older': False,
               'family': family, 'version': version, 'snapshot': snapshot, 'sources': []}
        row.update(fields)
        index[key] = row
        rows.append(row)
        return row

    for entry in entries:
        first = entry['runs_on'][0]['harness']
        for run in entry['runs_on']:
            add(run['harness'], run['model'], alias=entry['alias'], efforts=run['efforts'], older=entry['older'],
                spec=spec_for(entry['alias'], run['harness'], first, run['efforts']), sources=['registry'])
    for harness, answer in listed.items():
        if not answer.get('ok'):
            continue
        ladder_here = ladder.get(harness, [])
        for item in answer.get('models') or []:
            model = item.get('id')
            if not isinstance(model, str) or not model:
                continue
            if harness == 'pi':
                model = _pi_row(model, answer['models'], index)
            said = [e for e in item.get('efforts') or [] if e in ladder_here]
            efforts = said or list(ladder_here)
            spec = None
            if _nameable(model):
                effort = DEFAULT_EFFORT if not efforts or DEFAULT_EFFORT in efforts else efforts[-1]
                spec = '%s:%s:%s' % (model, effort, harness)
            add(harness, model, name=item.get('name'), default=bool(item.get('default')), efforts=efforts,
                spec=spec, sources=[harness])
    for item in oc_config:
        add('opencode', item['id'], name=item.get('name'), spec=item['spec'], efforts=list(ladder.get('opencode', [])),
            sources=['opencode.json'])
    for row in rows:
        answer = listed.get(row['harness'])
        if answer and answer.get('ok'):
            row['listed'] = row['harness'] in row['sources'] or 'opencode.json' in row['sources']
        row['live'] = row['here'] and row['listed'] is not False and row['spec'] is not None
    mark_latest(rows)
    return rows


def scan(env=None, rows=None, listed=None) -> dict:
    """What `forge models --json` prints. `listed` is what the harnesses answered (the cache's
    harnesses) or None when they were never asked."""
    found = found_harnesses(env)
    ladder = ladders()
    extra, problem = opencode_models(found, env)
    entries = registry_models(found, rows, ladder)
    problems = [problem] if problem else []
    asked = {}
    for harness, answer in (listed or {}).items():
        asked[harness] = {'ok': bool(answer.get('ok')), 'error': answer.get('error'), 'at': answer.get('at'),
                          'count': len(answer.get('models') or [])}
        if not answer.get('ok') and found.get(harness, {}).get('path'):
            problems.append('%s could not list its models: %s' % (harness, answer.get('error')))
    for harness in found:
        found[harness]['listed'] = asked.get(harness)
        found[harness]['can_list'] = harness in ASKED
    return {'version': 2, 'harnesses': found, 'models': entries, 'opencode': extra,
            'catalog': catalog(found, entries, extra, listed or {}, ladder), 'problems': problems}


def text_lines(result: dict, every: bool, latest: bool = False, harness: str | None = None) -> list:
    found = result['harnesses']
    here = [h for h in HARNESSES if found[h]['path']]
    lines = ['harnesses here: %s' % (', '.join(here) if here else 'none (forge doctor says where each is looked for)')]
    rows = [r for r in result['catalog'] if (every or r['live']) and (not latest or r['latest'])
            and (not harness or r['harness'] == harness)]
    rows.sort(key=lambda r: (r['family'], tuple(-n for n in _order(r['version'], '')[0]), HARNESSES.index(r['harness'])
                             if r['harness'] in HARNESSES else 99, r['model']))
    if rows:
        lines.append('')
        width = min(48, max(len(r['spec'] or r['model']) for r in rows))
        for r in rows:
            notes = []
            if r['here'] and r['listed'] is False:
                notes.append('not in %s\'s list' % r['harness'])
            if not r['here']:
                notes.append('%s not here' % r['harness'])
            if not r['latest']:
                notes.append('older')
            if r['spec'] is None:
                notes.append('its id has a colon: a spec cannot name it')
            dial = '  efforts %s..%s' % (r['efforts'][0], r['efforts'][-1]) if len(r['efforts']) > 1 else ''
            lines.append('  %-*s  %s on %s%s%s' % (width, r['spec'] or r['model'], r['model'], r['harness'], dial,
                                                  ('  (%s)' % ', '.join(notes)) if notes else ''))
    else:
        lines.append('no model runs here: install a harness (forge dash: Harnesses, Marketplace)')
    never = [h for h in here if h in ASKED and not found[h].get('listed')]
    if never:
        lines += ['', 'not asked yet: %s (forge models --scan asks them for their own lists)' % ', '.join(never)]
    lines += result['problems']
    lines += ['', 'On PATH is not signed in: forge doctor --spec SPEC checks one pairing.']
    return lines


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog='forge models', description=__doc__.split('\n\n')[0])
    p.add_argument('--json', action='store_true', help='the scan as JSON')
    p.add_argument('--all', action='store_true', help='list the models no harness here runs too')
    p.add_argument('--latest', action='store_true', help='only the newest version of each model family')
    p.add_argument('--harness', choices=HARNESSES, help='only the models of one harness')
    p.add_argument('--scan', action='store_true', help='ask the harnesses here for their own model lists and keep the answer')
    p.add_argument('--refresh', action='store_true', help='--scan, and have opencode update its list from models.dev first')
    args = p.parse_args(argv)
    cache, unkept = load_cache(), ''
    if args.scan or args.refresh:
        found = found_harnesses()
        cache, unkept = save_cache(ask(found, refresh=args.refresh), old=cache)
    result = scan(listed=(cache or {}).get('harnesses'))
    result['scanned_at'] = (cache or {}).get('scanned_at')
    if unkept:
        result['problems'].append(unkept)
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print('\n'.join(text_lines(result, args.all, args.latest, args.harness)))
    return 0


if __name__ == '__main__':
    sys.exit(main())
