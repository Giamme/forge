"""The skills that extensions of the dashboard app bring for agents outside of it: where they would go, put there, brought up
to date, taken out again.

An extension's tools say what an agent can do, and its skill how to do it well. The app names the extension and the
folders of its skills (`forge skills install --extension ID --from FOLDER`), and this puts them where the harnesses
load them, with the marketplace's own means (forge_market.py): as few copies as serve every harness, each written
whole and then renamed into place, never a link. The skill of an extension that a repository keeps goes into that
repository's own skills folders, for its tools are there and nowhere else.

Each copy holds a `.forge-skill.json` with the extension it belongs to and its files as installed. That is the only
record there is: whose a folder is, and whether somebody changed it since, is read from the disk each time. A folder
that holds anything else than this extension's unchanged copy is replaced or deleted only with --force, which is the
person's word: a skill installed by hand or from the marketplace, another extension's, a link, a copy that was changed.

Standard library only.
"""
from __future__ import annotations

import difflib
import hashlib
import os
from pathlib import Path
import re
import tempfile
import time

import forge_market
import forge_skills
from forge_market import MarketError

MANIFEST_VERSION = 1
OF = 'forge_extension'
EXTENSION = re.compile(r'^[a-z][a-z0-9-]{1,31}$')
# What a skill may bring that does something by itself: a command that runs as the skill loads.
COMMAND = re.compile(r'(?:^|\s)!`([^`]+)`')
DIFFERENCE_LINES = 400
# Why a folder is left as it is, by what holds it.
KEPT = {
    'hand': 'holds a skill of that name that was put there by hand',
    'market': 'holds a skill of that name from the marketplace',
    'link': 'is a link',
    'changed': 'was changed since it was installed',
}


# --- what an extension brings ------------------------------------------------------------------

def read_source(folder) -> dict:
    """The skill in an extension's folder: {name, folder, description, files, digest, text, allows, runs}. Its files
    are read here once, and what is installed later has to be the same."""
    folder = Path(folder)
    name = folder.name
    if not forge_market.NAME.match(name) or name in forge_market.RESERVED:
        raise MarketError(f'{name} is no name for a skill: lowercase letters, digits and -, and not forge')
    files, size = [], 0
    for top, dirs, names in os.walk(folder, followlinks=False):
        dirs[:] = sorted(d for d in dirs if not d.startswith('.'))
        for item in sorted([d for d in dirs if os.path.islink(os.path.join(top, d))] + names):
            path = Path(top, item)
            if item.startswith('.'):
                continue
            rel = path.relative_to(folder).as_posix()
            if path.is_symlink() or not path.is_file():
                raise MarketError(f'{name}: {rel} is a link, and a skill is installed as plain files')
            if not forge_market.safe_path(rel):
                raise MarketError(f'{name}: {rel} is no file name on every computer')
            body = path.read_bytes()
            size += len(body)
            if len(files) >= forge_market.MAX_FILES or size > forge_market.MAX_BYTES:
                raise MarketError(f'{name} is over {forge_market.MAX_FILES} files or {forge_market.MAX_BYTES >> 20} MB')
            entry = {'path': rel, 'size': len(body), 'sha1': forge_market.blob_sha1(body)}
            if os.name != 'nt' and path.stat().st_mode & 0o100:
                entry['exec'] = True
            files.append(entry)
    files.sort(key=lambda f: f['path'])
    if not any(f['path'] == 'SKILL.md' for f in files):
        raise MarketError(f'{folder} holds no SKILL.md')
    text = (folder / 'SKILL.md').read_text(encoding='utf-8', errors='replace').replace('\r\n', '\n')
    front, _problem = forge_skills.split_frontmatter(text)
    data = forge_skills.parse_frontmatter(front)[0] if front is not None else {}
    allows = data.get('allowed-tools') or []
    return {'name': name, 'folder': folder, 'description': str(data.get('description') or ''), 'files': files,
            'digest': digest_of(files), 'text': text[:forge_skills.SKILL_MD_MAX],
            'allows': [str(a) for a in allows] if isinstance(allows, list) else [str(allows)],
            'runs': (['hooks'] if data.get('hooks') else []) + COMMAND.findall(text)}


def digest_of(files) -> str:
    text = ''.join(f'{f["path"]}\0{f["sha1"]}\n' for f in sorted(files, key=lambda f: f['path']))
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def digest_of_all(sources) -> str:
    """Of all the skills together: the app sends it back with a yes, so that what is installed is what was shown."""
    return hashlib.sha256(''.join(f'{s["name"]}\0{s["digest"]}\n' for s in sources).encode()).hexdigest()[:16]


# --- what is there -------------------------------------------------------------------------------

def copies(extension: str, env=None, home=None, repo=None) -> list:
    """The copies of this extension's skills in the folders the harnesses read: [{skill, folder, readers, manifest,
    changed}], changed the files that differ from what was installed."""
    out = []
    for root in forge_market.user_roots(env, home, repo):
        try:
            children = sorted(os.listdir(root['path']))
        except OSError:
            continue
        for child in children:
            folder = root['path'] / child
            if folder.is_symlink() or not folder.is_dir():
                continue
            manifest = forge_market.read_manifest(folder, OF)
            if manifest and manifest.get('extension') == extension:
                out.append({'skill': child, 'folder': folder, 'readers': root['readers'], 'manifest': manifest,
                            'changed': forge_market.changed_files(folder, manifest['files'])})
    return out


def holder(folder: Path, extension: str, source: dict) -> tuple:
    """(kind, detail) for what sits where a skill would go: none, current, stale (this extension's, of before),
    changed (this extension's, changed since; the detail is which files), other (another extension's; the detail is its
    id), market, hand or link (the detail is where to)."""
    kind, detail = forge_market.describe_holder(folder)
    if kind in ('ours', 'changed'):
        return 'market', None
    if kind != 'extension':
        return kind, detail
    if detail.get('extension') != extension:
        return 'other', str(detail.get('extension'))
    changed = forge_market.changed_files(folder, detail['files'])
    if changed:
        return 'changed', changed
    return ('current' if digest_of(detail['files']) == source['digest'] else 'stale'), None


def difference(folder: Path, source: dict) -> str:
    """What replacing the copy in `folder` with the extension's would change in it, as a unified diff."""
    def lines(path: Path):
        try:
            return path.read_text(encoding='utf-8').splitlines()
        except (OSError, UnicodeDecodeError):
            return None

    there = {rel for rel in forge_market._files_on_disk(folder)}
    out = []
    for rel in sorted(there | {f['path'] for f in source['files']}):
        old = lines(folder / rel) if rel in there else []
        new = lines(source['folder'] / rel) if any(f['path'] == rel for f in source['files']) else []
        if old is None or new is None:
            if not any(f['path'] == rel for f in source['files']):
                out.append(f'- {rel} goes')
            elif rel not in there:
                out.append(f'+ {rel} comes')
            elif forge_market.blob_sha1((folder / rel).read_bytes()) not in {f['sha1'] for f in source['files']}:
                out.append(f'{rel} is another one')
            continue
        out += difflib.unified_diff(old, new, rel, rel, lineterm='')
    if len(out) > DIFFERENCE_LINES:
        out = out[:DIFFERENCE_LINES] + [f'… and {len(out) - DIFFERENCE_LINES} more lines']
    return '\n'.join(out)


# --- what would be done, and doing it --------------------------------------------------------------

def plan(extension: str, folders, harnesses=None, env=None, home=None, repo=None) -> dict:
    """Where the skills in `folders` would go for `harnesses` (those on PATH here, when none is named), and what is
    there now. Nothing is written."""
    if not EXTENSION.match(extension or ''):
        raise MarketError(f'{extension} is not the id of an extension')
    if repo is not None and not os.path.isdir(repo):
        raise MarketError(f'{repo} is not a folder')
    sources = [read_source(folder) for folder in folders]
    if len({s['name'] for s in sources}) < len(sources):
        raise MarketError(f'two skills of {extension} have the same name')
    unknown = [h for h in harnesses or [] if h not in forge_skills.HARNESSES]
    if unknown:
        raise MarketError(f'unknown harness {", ".join(unknown)} ({", ".join(forge_skills.HARNESSES)})')
    on_path = forge_skills.installed_harnesses(env)
    chosen = [h for h in forge_market.ORDER if (h in harnesses if harnesses else on_path.get(h))]
    places = forge_market.targets(chosen, env, home, repo)
    notes = []
    if sources and not chosen:
        notes.append('None of the agent harnesses that forge knows is installed here.')
    for place in places:
        extra = [h for h in place['readers'] if h not in chosen and on_path.get(h)]
        if extra:
            notes.append(f'{", ".join(extra)} read {place["root"]} too, so they load it as well.')
    twice = [h for h in chosen if sum(h in place['readers'] for place in places) > 1]
    if twice:   # a repository's folders: claude and codex have none in common there
        notes.append(f'{", ".join(twice)} read more than one of these folders, and load it from one of them.')
    return {'extension': extension, 'repo': repo, 'sources': sources, 'digest': digest_of_all(sources),
            'harnesses': chosen, 'notes': notes, 'copies': copies(extension, env, home, repo),
            'targets': [_target(place, source, extension) for source in sources for place in places]}


def _target(place: dict, source: dict, extension: str) -> dict:
    folder = place['root'] / source['name']
    kind, detail = holder(folder, extension, source)
    return dict(place, folder=folder, source=source, holder=kind, detail=detail)


def _put(source: dict, folder: Path, extension: str, harnesses, version, now) -> None:
    """Write the skill into `folder`, each file as it was read: one that changed meanwhile stops it."""
    with tempfile.TemporaryDirectory(prefix='forge-skill-') as tmp:
        staged = Path(tmp) / source['name']
        for item in source['files']:
            body = source['folder'].joinpath(*item['path'].split('/')).read_bytes()
            if forge_market.blob_sha1(body) != item['sha1']:
                raise MarketError(f'{source["name"]}: {item["path"]} changed just now: ask again')
            target = staged.joinpath(*item['path'].split('/'))
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(body)
            if os.name != 'nt':
                os.chmod(target, 0o755 if item.get('exec') else 0o644)
        forge_market.place(staged, folder, {
            OF: MANIFEST_VERSION, 'name': source['name'], 'extension': extension, 'version': version,
            'installed_at': round(now, 3), 'harnesses': sorted(harnesses, key=forge_market.ORDER.index),
            'files': source['files']})


def install(planned: dict, force=False, ask=None, version=None, now=None) -> dict:
    """Carry out a plan: {done, current, skipped: [(folder, why)]}. What is not this extension's own unchanged copy is
    replaced with force, or when ask(question) says yes."""
    now = time.time() if now is None else now
    done, current, skipped = [], [], []
    for target in planned['targets']:
        folder, kind = target['folder'], target['holder']
        if kind == 'current':
            current.append(folder)
            continue
        if kind not in ('none', 'stale') and not force:
            why = KEPT.get(kind) or f'holds the skill of the extension {target["detail"]}'
            if not (ask and ask(f'{folder} {why}. Replace it with the one of {planned["extension"]}?')):
                skipped.append((folder, f'{why}: left as it is (--force replaces it)'))
                continue
        _put(target['source'], folder, planned['extension'], target['for'], version, now)
        done.append(folder)
    return {'done': done, 'current': current, 'skipped': skipped}


def update(extension: str, sources, env=None, home=None, repo=None, version=None, now=None) -> dict:
    """Bring the copies that are there to what the extension brings now (read_source of each), and make none: {done,
    current, skipped}. A copy that was changed stays, and so does one of a skill that the extension brings no more."""
    now = time.time() if now is None else now
    sources = {s['name']: s for s in sources}
    done, current, skipped = [], [], []
    for copy in copies(extension, env, home, repo):
        source = sources.get(copy['skill'])
        if source is None:
            skipped.append((copy['folder'], f'{extension} brings this skill no more: left as it is'))
        elif copy['changed']:
            skipped.append((copy['folder'], f'{KEPT["changed"]}: left as it is'))
        elif digest_of(copy['manifest']['files']) == source['digest']:
            current.append(copy['folder'])
        else:
            _put(source, copy['folder'], extension, copy['manifest'].get('harnesses') or copy['readers'], version, now)
            done.append(copy['folder'])
    return {'done': done, 'current': current, 'skipped': skipped}


def remove(extension: str, force=False, ask=None, env=None, home=None, repo=None) -> dict:
    """Delete the copies of this extension's skills: {removed, skipped}. One that was changed goes with force, or when
    ask(question) says yes; nothing else of that name is touched."""
    removed, skipped = [], []
    for copy in copies(extension, env, home, repo):
        if copy['changed'] and not force and not (ask and ask(
                f'{copy["folder"]} {KEPT["changed"]} ({", ".join(copy["changed"][:3])}). Delete it anyway?')):
            skipped.append((copy['folder'], f'{KEPT["changed"]}: left as it is (--force deletes it)'))
            continue
        forge_market._remove_tree(copy['folder'])
        removed.append(copy['folder'])
    return {'removed': removed, 'skipped': skipped}


# --- for the app, and for a terminal ----------------------------------------------------------------

def as_json(planned: dict) -> dict:
    """A plan as the app reads it. The difference is there for a copy that an install would replace, or could."""
    names = {s['name'] for s in planned['sources']}
    return {
        'extension': planned['extension'], 'repo': planned['repo'], 'digest': planned['digest'],
        'harnesses': planned['harnesses'], 'notes': planned['notes'],
        'skills': [{'name': s['name'], 'description': s['description'], 'text': s['text'], 'allows': s['allows'],
                    'runs': s['runs'], 'size': sum(f['size'] for f in s['files']),
                    'files': [f['path'] for f in s['files']]} for s in planned['sources']],
        'targets': [{'skill': t['source']['name'], 'folder': str(t['folder']), 'for': t['for'], 'readers': t['readers'],
                     'holder': t['holder'], 'detail': t['detail'],
                     'difference': difference(t['folder'], t['source']) if t['holder'] in ('stale', 'changed') else None}
                    for t in planned['targets']],
        'copies': [{'skill': c['skill'], 'folder': str(c['folder']), 'readers': c['readers'],
                    'changed': c['changed'], 'brought': c['skill'] in names} for c in planned['copies']],
    }


def lines(planned: dict, home: str) -> list:
    """A plan in words, for a terminal."""
    says = dict(KEPT, none='', current='has it already', stale='has the one of before')
    out = []
    for source in planned['sources']:
        about = source['description']
        out.append(f'{source["name"]}, the skill of the extension {planned["extension"]}: {len(source["files"])} files')
        if about:
            out.append(f'  about    {about[:200]}{"…" if len(about) > 200 else ""}')
        if source['allows']:
            out.append(f'  allows   {", ".join(source["allows"])}: Claude Code does that without asking while it uses it')
        if source['runs']:
            out.append(f'  runs     {", ".join(source["runs"])}, as it loads')
        for target in (t for t in planned['targets'] if t['source'] is source):
            why = says.get(target['holder'], f'holds the skill of the extension {target["detail"]}')
            out.append(f'  into     {forge_skills.short(str(target["folder"]), home)}  for {", ".join(target["for"])}'
                       + (f' ({why})' if why else ''))
    return [forge_skills._plain(line) for line in out + [f'  note     {n}' for n in planned['notes']]]
