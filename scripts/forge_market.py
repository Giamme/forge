"""The skills marketplace (#236): search the index of Giamme/forge-skills, install a skill from its pinned
commit into the harnesses' folders, keep marketplace copies at the index's versions, remove them.

The index (https://github.com/Giamme/forge-skills, `index.json`) points at each skill's folder in its
upstream repository, pinned to a commit, with every file's size and git blob id. Installing downloads
exactly those files at that commit (<raw>/<repo>/<commit>/<path>/<file>), checks each against its size
and id, and writes them into one folder per harness root; nothing a skill ships runs, and a file is
executable only when git records it so. Each installed copy holds `.forge-skill.json` (where it came
from and the files as installed): the catalogue reads it as the skill's source, and it tells a
marketplace copy from one installed by hand. forge never replaces a folder installed by hand, or a
copy changed since it was installed, without asking (or --force).

  FORGE_SKILLS_INDEX   the index to read: an https URL or a file (default: the marketplace's index.json)
  FORGE_SKILLS_RAW     where file contents come from (default https://raw.githubusercontent.com)

The index is cached for an hour in ${XDG_STATE_HOME:-~/.local/state}/forge/skills-index.json; offline,
the cached copy answers, with a note. `notice()` is the daily update check the runners call when a run
ends, with #170's rules: at most once a day, one line, silent offline, in CI and with
FORGE_UPDATE_CHECK=off (or `forge setup`'s update check off).

Standard library only.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile
import time
import urllib.parse

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_certs  # noqa: E402
import forge_reach  # noqa: E402
import forge_skills  # noqa: E402

MARKET = 'Giamme/forge-skills'
INDEX_URL = f'https://raw.githubusercontent.com/{MARKET}/main/index.json'
RAW_URL = 'https://raw.githubusercontent.com'
INDEX_VERSION = 1
MANIFEST_VERSION = 1
NAME = re.compile(r'^[a-z0-9][a-z0-9-]{0,63}$')
REPO = re.compile(r'^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}$')
HEX40 = re.compile(r'^[0-9a-f]{40}$')
MAX_FILES = 500
MAX_BYTES = 20 << 20
INDEX_MAX = 16 << 20
RESERVED = {'forge'}            # forge's own skill, which forge install manages
INDEX_FRESH_S = 3600
DAY_S = 86400
TIMEOUT_S = 15
NOTICE_TIMEOUT_S = 5
WORKERS = 8
# The order install picks folders in: harnesses with one user folder of their own first, then those that also
# read ~/.agents/skills, opencode and grok ~/.claude/skills besides. So one copy can serve several harnesses,
# and no harness is given two copies of the same skill.
ORDER = ('claude', 'openclaude', 'codex', 'antigravity', 'opencode', 'grok', 'pi', 'kimi', 'copilot', 'qwen', 'vibe')
_OFF = ('off', '0', 'false', 'no')


class MarketError(Exception):
    """What the user has to hear: no index, a bad entry, a download that failed its check."""


# --- where things are ------------------------------------------------------------------------

def _env(env):
    return os.environ if env is None else env


def index_url(env=None) -> str:
    return (_env(env).get('FORGE_SKILLS_INDEX') or '').strip() or INDEX_URL


def raw_url(env=None) -> str:
    return ((_env(env).get('FORGE_SKILLS_RAW') or '').strip() or RAW_URL).rstrip('/')


def state_dir(env=None) -> Path:
    env = _env(env)
    base = env.get('XDG_STATE_HOME', '')
    if not os.path.isabs(base):   # unset, empty or relative: the XDG default
        base = str(forge_skills.home_of(env) / '.local' / 'state')
    return Path(base) / 'forge'


def cache_file(env=None) -> Path:
    return state_dir(env) / 'skills-index.json'


def check_file(env=None) -> Path:
    return state_dir(env) / 'skills-check.json'


def _read_json(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError, UnicodeDecodeError):
        return {}
    return data if isinstance(data, dict) else {}


def _write_json(path: Path, data: dict) -> None:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=f'.{path.stem}.', suffix='.tmp')
        with os.fdopen(fd, 'w', encoding='utf-8') as fh:
            json.dump(data, fh, indent=1, sort_keys=True)
            fh.write('\n')
        os.replace(tmp, path)
    except OSError:
        pass


# --- reading the index -----------------------------------------------------------------------

def _url(location: str) -> str:
    """A URL urllib can open: a plain path (or ~/path) becomes a file:// URL."""
    if re.match(r'^[A-Za-z][A-Za-z0-9+.-]*://', location):
        return location
    return Path(location).expanduser().resolve().as_uri()


def fetch(location: str, timeout: float = TIMEOUT_S, limit: int = INDEX_MAX) -> bytes:
    """The bytes at an https URL or a file, at most `limit` of them."""
    import http.client
    import urllib.error   # here, not above: they take 20 ms, and the check at a run's end mostly fetches nothing
    import urllib.request
    url = _url(location)
    if urllib.parse.urlsplit(url).scheme.lower() not in ('https', 'file'):
        raise MarketError(f'{location}: forge reads the marketplace only over https (or from a file)')
    request = urllib.request.Request(url, headers={'User-Agent': 'forge-skills', 'Accept': '*/*'})
    try:
        with urllib.request.urlopen(request, timeout=timeout, context=forge_certs.context()) as reply:
            data = reply.read(limit + 1)
    except urllib.error.HTTPError as exc:
        raise MarketError(f'{location}: HTTP {exc.code} {exc.reason}') from None
    except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError) as exc:
        raise MarketError(forge_reach.unreached(url, exc) or f'{location}: {getattr(exc, "reason", None) or exc}') from None
    if len(data) > limit:
        raise MarketError(f'{location}: larger than {limit} bytes')
    return data


def safe_path(path) -> bool:
    """A relative path that stays inside its folder (the index's own rule), with no control characters."""
    if not isinstance(path, str) or not path or len(path) > 512:
        return False
    if path.startswith('/') or '\\' in path or re.match(r'^[A-Za-z]:', path):
        return False
    if any(ord(c) < 32 or ord(c) == 127 for c in path):
        return False
    return all(part not in ('', '.', '..') for part in path.split('/'))


def _str_list(value) -> bool:
    return isinstance(value, list) and all(isinstance(v, str) for v in value)


def entry_problems(entry) -> list:
    """Why an index entry cannot be trusted as written; [] when it can. A pinned entry is one with a
    commit and its files: only those can be installed."""
    if not isinstance(entry, dict):
        return ['an entry that is not an object']
    name = entry.get('name')
    if not isinstance(name, str) or not NAME.match(name):
        return [f'{name!r}: a name must be lowercase letters, digits and -']
    problems = []
    if not isinstance(entry.get('repo'), str) or not REPO.match(entry['repo']):
        problems.append('repo is not owner/name')
    path = entry.get('path')
    if not isinstance(path, str) or (path != '.' and not safe_path(path)):
        problems.append('path leaves the repository')
    for key in ('description', 'license', 'version', 'updated', 'homepage', 'ref'):
        if entry.get(key) is not None and not isinstance(entry[key], str):
            problems.append(f'{key} is not text')
    for key in ('harnesses', 'tags'):
        if entry.get(key) is not None and not _str_list(entry[key]):
            problems.append(f'{key} is not a list of words')
    commit = entry.get('commit')
    if commit is not None and (not isinstance(commit, str) or not HEX40.match(commit)):
        problems.append('commit is not a full commit id')
    files = entry.get('files')
    if commit is None:
        if files:
            problems.append('files without a commit')
        return [f'{name}: {p}' for p in problems]
    if not isinstance(files, list) or not files:
        problems.append('a pinned entry without its files')
        files = []
    seen, folders, total = set(), set(), 0
    for item in files:
        if not isinstance(item, dict) or not safe_path(item.get('path')):
            problems.append(f'file path {item.get("path") if isinstance(item, dict) else item!r} leaves the skill folder')
            continue
        rel = item['path']
        size = item.get('size')
        if not isinstance(size, int) or isinstance(size, bool) or size < 0:
            problems.append(f'{rel}: size is not a number')
            continue
        if not isinstance(item.get('sha1'), str) or not HEX40.match(item['sha1']):
            problems.append(f'{rel}: sha1 is not a git blob id')
        if item.get('exec') is not None and not isinstance(item['exec'], bool):
            problems.append(f'{rel}: exec is not true or false')
        if rel in forge_skills.FORGE_FILES:
            problems.append(f'{rel}: forge writes that file itself')
        key = rel.lower()
        if key in seen:
            problems.append(f'{rel}: listed twice (or twice in different case)')
        seen.add(key)
        parts = key.split('/')
        folders.update('/'.join(parts[:i]) for i in range(1, len(parts)))
        total += size
    clashes = seen & folders
    if clashes:
        problems.append(f'{sorted(clashes)[0]}: both a file and a folder')
    if files and 'skill.md' not in seen:
        problems.append('no SKILL.md among the files')
    if len(files) > MAX_FILES or total > MAX_BYTES:
        problems.append(f'more than {MAX_FILES} files or {MAX_BYTES >> 20} MB')
    return [f'{name}: {p}' for p in problems]


def parse_index(data: bytes, where: str = 'the index') -> tuple:
    """(entries by name, problems): the index's entries forge can trust; the rest are left out, each with
    a problem line."""
    try:
        index = json.loads(data.decode('utf-8'))
    except (UnicodeDecodeError, ValueError) as exc:
        raise MarketError(f'{where} is not JSON ({exc})') from None
    if not isinstance(index, dict) or not isinstance(index.get('skills'), list):
        raise MarketError(f'{where} has no skills list')
    if index.get('version') != INDEX_VERSION:
        raise MarketError(f'{where} is format version {index.get("version")!r}; this forge reads version '
                          f'{INDEX_VERSION} (forge update may help)')
    entries, problems = {}, []
    for entry in index['skills']:
        found = entry_problems(entry)
        if not found and entry['name'] in entries:
            found = [f'{entry["name"]}: two entries with this name; the first counts']
        if found:
            problems.extend(found)
            continue
        entries[entry['name']] = entry
    return entries, problems


def load_index(env=None, refresh: bool = False, max_age: float = INDEX_FRESH_S, timeout: float = TIMEOUT_S,
               now: float | None = None) -> dict:
    """{url, fetched, entries, problems, cached, error}: the index, from the cache when it is younger than
    max_age (unless refresh), else fetched; when fetching fails a cached copy of any age answers, with
    `error` saying why. Raises MarketError when there is neither."""
    now = time.time() if now is None else now
    url = index_url(env)
    cache = _read_json(cache_file(env))
    cached = cache if cache.get('url') == url and isinstance(cache.get('index'), str) else None
    fetched = cached.get('fetched') if cached else None
    young = isinstance(fetched, (int, float)) and 0 <= now - fetched < max_age
    error = None
    if cached and young and not refresh:
        raw, when, from_cache = cached['index'].encode('utf-8'), fetched, True
    else:
        try:
            raw = fetch(url, timeout=timeout)
            when, from_cache = now, False
        except MarketError as exc:
            if not cached:
                raise MarketError(f'could not read the marketplace index: {exc}') from None
            raw, when, from_cache, error = cached['index'].encode('utf-8'), fetched, True, str(exc)
    entries, problems = parse_index(raw, url)
    if not from_cache:
        _write_json(cache_file(env), {'url': url, 'fetched': when, 'index': raw.decode('utf-8')})
    return {'url': url, 'fetched': when, 'entries': entries, 'problems': problems, 'cached': from_cache,
            'error': error}


def pinned(entry: dict) -> bool:
    return bool(entry.get('commit') and entry.get('files'))


def version_text(record: dict | None) -> str:
    """A version to show: the entry's version, else its commit's first 12 characters."""
    if not record:
        return '-'
    return record.get('version') or (record.get('commit') or '')[:12] or '-'


def market_name(url: str) -> str:
    """The marketplace as a short name: owner/repo for a GitHub raw URL, else the URL."""
    match = re.match(r'^https://raw\.githubusercontent\.com/([^/]+/[^/]+)/', url)
    return match.group(1) if match else url


def matches(entry: dict, terms: list) -> bool:
    text = ' '.join([entry['name'], entry.get('description') or '', entry.get('repo') or '',
                     ' '.join(entry.get('tags') or [])]).lower()
    return all(term.lower() in text for term in terms)


# --- files -----------------------------------------------------------------------------------

def blob_sha1(data: bytes) -> str:
    """git's id for a file's contents (git hash-object)."""
    return hashlib.sha1(b'blob %d\0' % len(data) + data).hexdigest()


def file_url(entry: dict, rel: str, env=None) -> str:
    parts = [entry['repo'], entry['commit']]
    if entry['path'] != '.':
        parts.append(entry['path'])
    parts.append(rel)
    quoted = '/'.join(urllib.parse.quote(seg, safe='') for part in parts for seg in part.split('/'))
    return f'{raw_url(env)}/{quoted}'


def download(entry: dict, dest: Path, env=None, timeout: float = 30) -> None:
    """Every file of a pinned entry into dest, each checked against its size and git blob id. Raises
    MarketError, naming the files that failed, before anything is installed."""
    files = entry['files']

    def one(item):
        data = fetch(file_url(entry, item['path'], env), timeout=timeout, limit=item['size'])
        if len(data) != item['size'] or blob_sha1(data) != item['sha1']:
            raise MarketError(f'{item["path"]}: its contents differ from the index (size {len(data)}, '
                              f'expected {item["size"]})')
        return item, data

    failed = []
    import concurrent.futures
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(WORKERS, len(files))) as pool:
        for future in [pool.submit(one, item) for item in files]:
            try:
                item, data = future.result()
            except MarketError as exc:
                failed.append(str(exc))
                continue
            target = dest.joinpath(*item['path'].split('/'))
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            if os.name != 'nt':
                os.chmod(target, 0o755 if item.get('exec') else 0o644)
    if failed:
        why = list(dict.fromkeys(failed))   # without a network each file fails for the one reason
        more = f' (and {len(why) - 3} more)' if len(why) > 3 else ''
        raise MarketError(f'{entry["name"]}: {len(failed)} of {len(files)} files could not be fetched or '
                          f'failed their check: ' + '; '.join(why[:3]) + more)


def _files_on_disk(folder: Path) -> dict:
    """{relative path: Path} for every file below folder, forge's own files left out; symlinks count as
    files (a copy never holds one, so one means it changed)."""
    out = {}
    for top, dirs, names in os.walk(folder, followlinks=False):
        rel_top = os.path.relpath(top, folder)
        for name in list(dirs):
            if os.path.islink(os.path.join(top, name)):
                out[name if rel_top == '.' else f'{rel_top}/{name}'.replace(os.sep, '/')] = Path(top, name)
                dirs.remove(name)
        for name in names:
            rel = name if rel_top == '.' else f'{rel_top}/{name}'.replace(os.sep, '/')
            if rel_top == '.' and name in forge_skills.FORGE_FILES:
                continue
            out[rel] = Path(top, name)
    return out


def changed_files(folder: Path, files: list) -> list:
    """The files of an installed copy that differ from `files` (its manifest's list): changed, added or
    missing. [] when the copy is as installed."""
    on_disk = _files_on_disk(folder)
    wanted = {f['path']: f for f in files}
    diff = sorted(set(on_disk) ^ set(wanted))
    for rel in sorted(set(on_disk) & set(wanted)):
        path = on_disk[rel]
        try:
            if path.is_symlink() or path.stat().st_size != wanted[rel]['size'] \
                    or blob_sha1(path.read_bytes()) != wanted[rel]['sha1']:
                diff.append(rel)
        except OSError:
            diff.append(rel)
    return diff


# --- where copies go -------------------------------------------------------------------------

def _place_of(path) -> str:
    """What two paths of one folder have in common: a skills folder can be a link to another harness's."""
    return os.path.normcase(os.path.realpath(str(path)))


def leads_out(path, repo) -> bool:
    """Whether a folder of the repository is a link out of it: whoever wrote the repository chose where to."""
    inside = _place_of(repo)
    place = _place_of(path)
    return place != inside and not place.startswith(inside.rstrip(os.sep) + os.sep)


def user_roots(env=None, home=None, repo=None) -> list:
    """The skills folders of the user that the harnesses read, or those of the repository `repo`, each once:
    [{path, readers}] where readers are the harnesses that load a skill from it (folders an env setting turns off
    left out). Folders that are links to one another are one, and a link that leads out of the repository is none."""
    roots = {}
    for row in forge_skills.harness_roots(env, home, repo):
        if row['kind'] != ('project' if repo else 'user') or not row['harness']:
            continue
        if repo and leads_out(row['path'], repo):
            continue
        item = roots.setdefault(_place_of(row['path']), {'path': Path(row['path']), 'readers': []})
        if row['active'] and row['harness'] not in item['readers']:
            item['readers'].append(row['harness'])
    return list(roots.values())


def preferred_root(harness: str, env=None, home=None, repo=None) -> Path:
    if repo:
        # pi reads both its own there and .agents, once the user trusts the project: the one it has in common with others
        own = {'codex': '.agents', 'antigravity': '.agents', 'pi': '.agents', 'kimi': '.kimi-code',
               'copilot': '.github'}.get(harness, f'.{harness}')
        return Path(repo) / own / 'skills'
    d = forge_skills.harness_dirs(env, home)
    return {'claude': d['claude'] / 'skills', 'openclaude': d['openclaude'] / 'skills',
            'codex': d['codex'] / 'skills', 'antigravity': d['gemini'] / 'config' / 'skills',
            'opencode': d['opencode'] / 'skills', 'grok': d['grok'] / 'skills', 'pi': d['pi'] / 'skills',
            **{name: d[name] / 'skills' for name in ('kimi', 'copilot', 'qwen', 'vibe')}}[harness]


def targets(harnesses, env=None, home=None, repo=None) -> list:
    """The folders to install into so that every harness in `harnesses` loads the skill once:
    [{root, for, readers}], `for` the harnesses this copy is written for and `readers` every harness that
    loads it from there. With `repo`, folders of that repository; there codex and claude have none in common, so
    one that reads the folders of both finds the skill twice."""
    readers = {_place_of(item['path']): item['readers'] for item in user_roots(env, home, repo)}
    chosen = []
    for harness in ORDER:
        if harness not in harnesses:
            continue
        root = preferred_root(harness, env, home, repo)
        covering = next((t for t in chosen if harness in t['readers'] or _place_of(t['root']) == _place_of(root)), None)
        if covering:
            covering['for'].append(harness)
            continue
        chosen.append({'root': root, 'for': [harness], 'readers': readers.get(_place_of(root)) or [harness]})
    return chosen


# --- installed copies ------------------------------------------------------------------------

def read_manifest(folder: Path, of: str = 'forge_market') -> dict | None:
    """What a copy says of itself: one from the marketplace, or with of='forge_extension' one that an extension of the
    dashboard app brought (forge_extension_skills.py)."""
    data = _read_json(folder / forge_skills.MANIFEST)
    return data if data.get(of) and isinstance(data.get('files'), list) else None


def written(roots: list, of: str = 'forge_market'):
    """Each copy in these folders that says it is of that kind (read_manifest): (its root, its folder, its manifest)."""
    for root in roots:
        try:
            children = sorted(os.listdir(root['path']))
        except OSError:
            continue
        for child in children:
            folder = root['path'] / child
            if folder.is_symlink() or not folder.is_dir():
                continue
            manifest = read_manifest(folder, of)
            if manifest:
                yield root, folder, manifest


def installed(env=None, home=None, names=None) -> list:
    """Every marketplace copy in the harnesses' user folders: [{name, folder, root, readers, manifest}]."""
    return [{'name': manifest.get('name') or folder.name, 'folder': folder, 'root': root['path'],
             'readers': root['readers'], 'manifest': manifest}
            for root, folder, manifest in written(user_roots(env, home))
            if not names or manifest.get('name') in names]


def _manifest(entry: dict, index: dict, written_for: list, now: float) -> dict:
    return {
        'forge_market': MANIFEST_VERSION, 'name': entry['name'], 'index': index['url'],
        'market': market_name(index['url']), 'source': entry['repo'], 'repo': entry['repo'],
        'path': entry['path'], 'commit': entry['commit'], 'version': entry.get('version'),
        'license': entry.get('license'), 'updated': entry.get('updated'), 'installed_at': round(now, 3),
        'harnesses': sorted(written_for, key=ORDER.index),
        'files': [{k: f[k] for k in ('path', 'size', 'sha1', 'exec') if k in f} for f in entry['files']],
    }


def _same_device(a: Path, b: Path) -> bool:
    try:
        return os.stat(a).st_dev == os.stat(b).st_dev
    except OSError:
        return False


def _remove_tree(path: Path) -> None:
    if path.is_symlink() or path.is_file():
        path.unlink()
    elif path.exists():
        shutil.rmtree(path)


def place(staged: Path, folder: Path, manifest: dict) -> None:
    """Put a copy of `staged` at `folder` with its manifest, replacing what is there in one rename. The
    new copy is built beside the skills folder (in it only when the two are on different disks), so no
    harness sees a half-written skill."""
    root = folder.parent
    root.mkdir(parents=True, exist_ok=True)
    base = root.parent if _same_device(root.parent, root) else root
    work = Path(tempfile.mkdtemp(prefix='.forge-skill-', dir=str(base)))
    try:
        new = work / 'new'
        shutil.copytree(str(staged), str(new), symlinks=False)
        (new / forge_skills.MANIFEST).write_text(json.dumps(manifest, indent=1, sort_keys=True) + '\n',
                                                 encoding='utf-8')
        old = work / 'old'
        if folder.is_symlink() or folder.exists():
            os.rename(str(folder), str(old))
        try:
            os.rename(str(new), str(folder))
        except OSError:
            if old.is_symlink() or old.exists():
                os.rename(str(old), str(folder))
            raise
    finally:
        shutil.rmtree(str(work), ignore_errors=True)


def describe_holder(folder: Path, entry_files: list | None = None) -> tuple:
    """(kind, detail) for what sits at a target folder: none, ours (a marketplace copy as installed), changed (a
    marketplace copy changed since), extension (the skill of an extension of the dashboard app, whose manifest is the
    detail), hand (installed by hand or by another tool), link."""
    if folder.is_symlink():
        return 'link', os.readlink(str(folder))
    if not folder.exists():
        return 'none', None
    if not folder.is_dir():
        return 'hand', 'a file, not a folder'
    manifest = read_manifest(folder)
    if not manifest:
        brought = read_manifest(folder, 'forge_extension')
        return ('extension', brought) if brought else ('hand', None)
    diff = changed_files(folder, manifest['files'])
    return ('changed', diff) if diff else ('ours', manifest)


# --- the commands ----------------------------------------------------------------------------

def default_harnesses(entry: dict, env=None) -> list:
    """The harnesses the entry is for that are on PATH here."""
    on_path = forge_skills.installed_harnesses(env)
    listed = entry.get('harnesses') or list(forge_skills.HARNESSES)
    return [h for h in ORDER if h in listed and on_path.get(h)]


def plan_install(name: str, harnesses=None, env=None, home=None, index=None) -> dict:
    """What `install` would do, without fetching a file: {entry, index, harnesses, targets, notes}. Each
    target says what holds its folder now. Raises MarketError when the skill cannot be installed."""
    if name in RESERVED:
        raise MarketError(f'{name} is forge\'s own skill; forge install manages it')
    index = index or load_index(env)
    entry = index['entries'].get(name)
    if entry is None:
        near = [n for n in index['entries'] if name in n or n in name][:3]
        hint = f' (did you mean {", ".join(near)}?)' if near else ''
        raise MarketError(f'no skill named {name} in the marketplace{hint}: forge skills search lists them')
    if not pinned(entry):
        raise MarketError(f'{name} is not pinned to a version yet; the marketplace pins new entries within a day')
    notes = []
    if harnesses:
        unknown = [h for h in harnesses if h not in forge_skills.HARNESSES]
        if unknown:
            raise MarketError(f'unknown harness {", ".join(unknown)} ({", ".join(forge_skills.HARNESSES)})')
        unlisted = [h for h in harnesses if h not in (entry.get('harnesses') or forge_skills.HARNESSES)]
        if unlisted:
            notes.append(f'the index does not list {", ".join(unlisted)} for {name}; installing anyway')
        chosen = [h for h in ORDER if h in harnesses]
    else:
        chosen = default_harnesses(entry, env)
        if not chosen:
            listed = ', '.join(entry.get('harnesses') or forge_skills.HARNESSES)
            raise MarketError(f'none of the harnesses {name} is for ({listed}) is on PATH here; '
                              'name them with --harness')
    plan, on_path = [], forge_skills.installed_harnesses(env)
    for target in targets(chosen, env, home):
        folder = target['root'] / name
        kind, detail = describe_holder(folder)
        plan.append(dict(target, folder=folder, holder=kind, detail=detail))
        extra = [h for h in target['readers'] if h not in chosen and on_path.get(h)]
        if extra:
            notes.append(f'{forge_skills.short(str(target["root"]), str(forge_skills.home_of(env)))} is also '
                         f'read by {", ".join(extra)}, so they load {name} too')
    return {'entry': entry, 'index': index, 'harnesses': chosen, 'targets': plan, 'notes': notes}


def install(plan: dict, force: bool = False, ask=None, env=None, now: float | None = None) -> dict:
    """Carry out plan_install's plan: download once, check every file, then place a copy in each target
    folder. A folder installed by hand, a link, or a copy changed since it was installed is replaced only
    with force or when ask(question) says yes. {done: [folders], skipped: [(folder, why)]}."""
    now = time.time() if now is None else now
    entry, index = plan['entry'], plan['index']
    todo, skipped = [], []
    for target in plan['targets']:
        holder = target['holder']
        if holder in ('none', 'ours') or force:
            todo.append(target)
            continue
        why = {'hand': 'holds a skill installed by hand', 'link': f'is a link to {target["detail"]}',
               'extension': 'holds the skill of an extension of the dashboard app',
               'changed': 'holds a marketplace copy changed since it was installed'}[holder]
        if ask and ask(f'{target["folder"]} {why}. Replace it with {entry["name"]} {version_text(entry)}?'):
            todo.append(target)
        else:
            skipped.append((target['folder'], f'{why}: left as it is (--force replaces it)'))
    done = []
    if todo:
        with tempfile.TemporaryDirectory(prefix='forge-skill-') as tmp:
            staged = Path(tmp) / entry['name']
            staged.mkdir()
            download(entry, staged, env)
            for target in todo:
                place(staged, target['folder'], _manifest(entry, index, target['for'], now))
                done.append(target['folder'])
    return {'done': done, 'skipped': skipped}


def outdated(copies: list, index: dict) -> list:
    """[(name, installed manifest, index entry)] for installed skills whose index entry moved."""
    out, seen = [], set()
    for copy in copies:
        name = copy['name']
        entry = index['entries'].get(name)
        if name in seen or not entry or not pinned(entry):
            continue
        if entry['commit'] != copy['manifest'].get('commit'):
            out.append((name, copy['manifest'], entry))
            seen.add(name)
    return out


def update(names=None, force: bool = False, ask=None, check_only: bool = False, env=None, home=None,
           index=None, now: float | None = None) -> list:
    """Bring marketplace copies to the index's versions. One row per installed skill:
    {name, from, to, status, folders, skipped, note}; status is current, updated, would-update, kept
    (gone from the index or not pinned there), partial (some copies left as they are) or failed."""
    now = time.time() if now is None else now
    copies = installed(env, home, names=set(names) if names else None)
    if not copies:
        return []
    index = index or load_index(env, refresh=True)
    rows, by_name = [], {}
    for copy in copies:
        by_name.setdefault(copy['name'], []).append(copy)
    for name in sorted(by_name):
        group = by_name[name]
        first = group[0]['manifest']
        entry = index['entries'].get(name)
        row = {'name': name, 'from': version_text(first), 'to': None, 'status': 'current',
               'folders': [str(c['folder']) for c in group], 'skipped': [], 'note': None}
        rows.append(row)
        if entry is None or not pinned(entry):
            row.update(status='kept', note='no longer in the marketplace index; kept as installed'
                       if entry is None else 'the index has no pinned version of it; kept as installed')
            continue
        stale = [c for c in group if c['manifest'].get('commit') != entry['commit']]
        if not stale:
            continue
        row['to'] = version_text(entry)
        if check_only:
            row['status'] = 'would-update'
            row['folders'] = [str(c['folder']) for c in stale]
            continue
        todo = []
        for copy in stale:
            diff = changed_files(copy['folder'], copy['manifest']['files'])
            if diff and not force and not (ask and ask(
                    f'{copy["folder"]} changed since it was installed ({", ".join(diff[:3])}). Replace it '
                    f'with {name} {row["to"]}?')):
                row['skipped'].append((str(copy['folder']), f'changed since it was installed ({", ".join(diff[:3])}'
                                       f'{"…" if len(diff) > 3 else ""}): left as it is (--force replaces it)'))
                continue
            todo.append(copy)
        done = []
        if todo:
            try:
                with tempfile.TemporaryDirectory(prefix='forge-skill-') as tmp:
                    staged = Path(tmp) / name
                    staged.mkdir()
                    download(entry, staged, env)
                    for copy in todo:
                        written_for = copy['manifest'].get('harnesses') or copy['readers']
                        place(staged, copy['folder'], _manifest(entry, index, written_for, now))
                        done.append(str(copy['folder']))
            except (MarketError, OSError) as exc:
                row.update(status='failed', note=str(exc), folders=done)
                continue
        row['folders'] = done
        row['status'] = 'updated' if done and not row['skipped'] else 'partial' if done else 'kept'
        if not done:
            row['note'] = 'every copy changed since it was installed'
    return rows


def remove(name: str, harnesses=None, force: bool = False, ask=None, env=None, home=None) -> dict:
    """Delete the marketplace copies of `name` (only those in folders `harnesses` read, when given). A
    copy changed since it was installed goes only with force or when ask() says yes; a folder installed
    by hand is never touched. {removed, skipped, hand, lost}: lost names the harnesses that read a removed
    folder but were not asked about."""
    copies = installed(env, home, names={name})
    if harnesses:
        copies = [c for c in copies if set(c['readers']) & set(harnesses)]
    removed, skipped, lost = [], [], set()
    for copy in copies:
        diff = changed_files(copy['folder'], copy['manifest']['files'])
        if diff and not force and not (ask and ask(
                f'{copy["folder"]} changed since it was installed ({", ".join(diff[:3])}). Delete it anyway?')):
            skipped.append((str(copy['folder']), 'changed since it was installed: left as it is (--force deletes it)'))
            continue
        _remove_tree(copy['folder'])
        removed.append(str(copy['folder']))
        lost.update(h for h in copy['readers'] if harnesses and h not in harnesses)
    hand = []
    for root in user_roots(env, home):
        folder = root['path'] / name
        if (folder.is_symlink() or folder.exists()) and str(folder) not in removed \
                and not any(str(folder) == s for s, _w in skipped):
            if not harnesses or set(root['readers']) & set(harnesses):
                hand.append(str(folder))
    return {'removed': removed, 'skipped': skipped, 'hand': hand, 'lost': sorted(lost, key=ORDER.index)}


# --- the daily update check ------------------------------------------------------------------

def check_disabled(env=None) -> bool:
    env = _env(env)
    if (env.get('FORGE_UPDATE_CHECK') or '').strip().lower() in _OFF:
        return True
    try:   # `forge setup` answered update_check off
        import forge_prefs
        if forge_prefs.update_check_off():
            return True
    except ImportError:
        pass
    ci = (env.get('CI') or '').strip().lower()
    return bool(ci) and ci not in _OFF


def notice_line(found: list) -> str | None:
    if not found:
        return None
    shown = [f'{n} {version_text(m)} -> {version_text(e)}' for n, m, e in found[:3]]
    more = f' and {len(found) - 3} more' if len(found) > 3 else ''
    count = f'{len(found)} skill{"s" if len(found) != 1 else ""} from the marketplace'
    return f'forge: newer versions of {count}: {", ".join(shown)}{more}. forge skills update installs them'


def notice(env=None, home=None, now: float | None = None) -> str | None:
    """At most once a day, when marketplace skills are installed: the line saying which have a newer
    version in the index, or None. Never raises past its caller's guard, never asks."""
    if check_disabled(env):
        return None
    now = time.time() if now is None else now
    copies = installed(env, home)
    if not copies:
        return None
    url = index_url(env)
    state = _read_json(check_file(env))
    checked = state.get('checked')
    if state.get('url') == url and isinstance(checked, (int, float)) and 0 <= now - checked < DAY_S:
        return None
    try:
        index = load_index(env, refresh=True, timeout=NOTICE_TIMEOUT_S, now=now)
    except MarketError:
        index = None
    reached = bool(index) and not index['error']
    found = outdated(copies, index) if reached else []
    _write_json(check_file(env), {'url': url, 'checked': now, 'reached': reached,
                                  'outdated': [n for n, _m, _e in found]})
    return notice_line(found)
