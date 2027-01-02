"""The skill catalogue (#235): every agent skill on this machine, where it is installed, and which harnesses load it.

Each harness reads skills from folders of its own, by rules of its own. The rules below were probed with
the real CLIs, offline (no model call), and are written down with the version checked; grok and
antigravity come from their docs and say so (`evidence`):

  claude 2.1.337       ${CLAUDE_CONFIG_DIR:-~/.claude}/skills; one level (<root>/<name>/SKILL.md), hidden
                       folders too; the folder name is the skill's name; needs a frontmatter description;
                       enabled plugins (plugins/installed_plugins.json + settings.json enabledPlugins) as
                       <plugin>:<skill>; a repository's .claude/skills
  openclaude 0.32.0    ~/.openclaude/skills (not ~/.claude), the same rules; a repository's .openclaude/skills
  codex 0.175.0        ${CODEX_HOME:-~/.codex}/skills, ~/.agents/skills, /etc/codex/skills; any depth, hidden
                       folders skipped; the frontmatter name, else the folder's; needs valid YAML and a
                       description; enabled plugins (config.toml [plugins."p@mkt"] enabled = true) from
                       plugins/cache/<mkt>/<p>/<version> as <plugin>:<skill>; a repository's .agents/skills
  opencode 1.19.6      ${XDG_CONFIG_HOME:-~/.config}/opencode/skills (and skill), ~/.claude/skills and
                       ~/.agents/skills; any depth, hidden folders too; the frontmatter name (required,
                       valid YAML). OPENCODE_DISABLE_CLAUDE_CODE_SKILLS=1 or OPENCODE_DISABLE_CLAUDE_CODE=1
                       drop the .claude folders, OPENCODE_DISABLE_EXTERNAL_SKILLS=1 drops .claude and .agents
  antigravity (docs)   ~/.gemini/config/skills, ~/.gemini/antigravity/skills, ~/.gemini/antigravity-cli/skills
                       and the skills of its plugins (~/.gemini/config/plugins/<p>/skills); a loose
                       ~/.gemini/skills is ignored (forge-install.sh found that)
  grok (docs)          ${GROK_HOME:-~/.grok}/skills, ~/.agents/skills, and ~/.claude/skills and
                       ~/.cursor/skills unless GROK_CLAUDE_SKILLS_ENABLED / GROK_CURSOR_SKILLS_ENABLED say 0
  pi 1.12.0            ${PI_CODING_AGENT_DIR:-~/.pi/agent}/skills and ~/.agents/skills; any depth, hidden folders
                       skipped; the frontmatter name, else the folder's; needs valid YAML and a description. A
                       repository's .pi/skills and .agents/skills only once the user trusts the project in pi
  kimi 2.12.0          ${KIMI_CODE_HOME:-~/.kimi-code}/skills and ~/.agents/skills; any depth, hidden folders
                       too; needs valid YAML with a name and a description; a repository's .kimi-code/skills and
                       .agents/skills
  copilot 1.0.129      ${COPILOT_HOME:-~/.copilot}/skills and, unless COPILOT_HOME is set, ~/.agents/skills; any
                       depth, hidden folders skipped; the frontmatter name, else the folder's; needs valid YAML. A
                       repository's .github/skills, .agents/skills and .claude/skills
  qwen 0.35.1          ${QWEN_HOME:-~/.qwen}/skills and ~/.agents/skills; one level, hidden folders too; needs a
                       name and a description; a repository's .qwen/skills and .agents/skills
  vibe 3.2.10          ${VIBE_HOME:-~/.vibe}/skills and ~/.agents/skills; the same rules; a repository's .vibe/skills
                       and .agents/skills, which it reads where it is trusted, as forge says it is for a run

Scanning only reads: it follows symlinks and junctions (one skill linked into three folders is one entry
seen by three harnesses), hashes each skill folder's files (two different skills with the same name are
two entries, flagged as a clash), and records broken links. `save()` writes the catalogue to
`<config home>/forge/skills.json`, beside setup.json and the runs registry, and nothing else.

Standard library only.
"""
from __future__ import annotations

import difflib
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_prefs  # noqa: E402

VERSION = 1
HARNESSES = ('claude', 'openclaude', 'codex', 'opencode', 'antigravity', 'grok', 'pi', 'kimi', 'copilot', 'qwen', 'vibe')
BINARIES = {'claude': 'claude', 'openclaude': 'openclaude', 'codex': 'codex', 'opencode': 'opencode',
            'antigravity': 'agy', 'grok': 'grok', 'pi': 'pi', 'kimi': 'kimi', 'copilot': 'copilot', 'qwen': 'qwen', 'vibe': 'vibe'}
# How each harness reads a skills folder. depth: how deep below the folder a SKILL.md may be (1 is
# <root>/<name>/SKILL.md); hidden: whether folders named .something load; name: what the harness calls
# the skill (dir = the folder name as found, frontmatter = its `name`, frontmatter-or-dir = the name,
# else the folder's); needs: the frontmatter keys without which it is skipped; strict: whether a
# frontmatter that is not valid YAML makes it skip the skill.
RULES = {
    'claude': {'depth': 1, 'hidden': True, 'name': 'dir', 'needs': 'description', 'strict': False,
               'evidence': 'probed claude 2.1.337'},
    'openclaude': {'depth': 1, 'hidden': True, 'name': 'dir', 'needs': 'description', 'strict': False,
                   'evidence': 'probed openclaude 0.32.0'},
    'codex': {'depth': 6, 'hidden': False, 'name': 'frontmatter-or-dir', 'needs': 'description', 'strict': True,
              'evidence': 'probed codex 0.175.0'},
    'opencode': {'depth': 6, 'hidden': True, 'name': 'frontmatter', 'needs': 'name', 'strict': True,
                 'evidence': 'probed opencode 1.19.6'},
    'antigravity': {'depth': 1, 'hidden': False, 'name': 'frontmatter-or-dir', 'needs': 'description',
                    'strict': False, 'evidence': 'docs'},
    'grok': {'depth': 1, 'hidden': False, 'name': 'frontmatter-or-dir', 'needs': 'description', 'strict': False,
             'evidence': 'docs'},
    'pi': {'depth': 6, 'hidden': False, 'name': 'frontmatter-or-dir', 'needs': 'description', 'strict': True,
           'evidence': 'probed pi 1.12.0'},
    'kimi': {'depth': 6, 'hidden': True, 'name': 'frontmatter', 'needs': 'name description', 'strict': True,
             'evidence': 'probed kimi 2.12.0'},
    'copilot': {'depth': 6, 'hidden': False, 'name': 'frontmatter-or-dir', 'needs': '', 'strict': True,
                'evidence': 'probed copilot 1.0.129'},
    'qwen': {'depth': 1, 'hidden': True, 'name': 'frontmatter', 'needs': 'name description', 'strict': False,
             'evidence': 'probed qwen 0.35.1'},
    'vibe': {'depth': 1, 'hidden': True, 'name': 'frontmatter', 'needs': 'name description', 'strict': False,
             'evidence': 'probed vibe 3.2.10'},
}
MAX_DEPTH = 6
WALK_BUDGET = 5000           # folders looked at below one root
SKILL_MD_MAX = 256 << 10
HASH_MAX_FILES = 4000
HASH_MAX_BYTES = 64 << 20
SKIP_DIRS = {'.git', '.hg', '.svn', 'node_modules', '__pycache__'}
# Files forge itself writes into a skill folder: kept out of the hash, so an installed copy and its
# upstream compare equal.
FORGE_FILES = {'.forge-skill.json', '.forge-installed'}
MANIFEST = '.forge-skill.json'
CODEX_BUNDLED_MARKER = '.codex-system-skills.marker'
STALE_DAYS = 7


# --- where the catalogue lives -------------------------------------------------------------

def path() -> Path:
    return forge_prefs.config_dir() / 'skills.json'


def load(file: Path | None = None) -> dict | None:
    """The saved catalogue, or None when there is none or it cannot be read."""
    try:
        data = json.loads(Path(file or path()).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or not isinstance(data.get('skills'), list):
        return None
    if not all(isinstance(s, dict) and {'id', 'name', 'paths', 'harnesses'} <= s.keys() for s in data['skills']):
        return None  # not as save() writes one: a fresh scan replaces it
    return data


def save(catalogue: dict, file: Path | None = None) -> Path:
    target = Path(file or path())
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix='.skills.', suffix='.tmp', dir=str(target.parent))
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as fh:
            json.dump(catalogue, fh, indent=1, sort_keys=True)
            fh.write('\n')
        os.replace(tmp, target)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    return target


def keep(catalogue: dict) -> str:
    """Save the catalogue for the next time, where that can be done, and return why it could not be ('' when
    it was): who asked to see the skills sees them on a full disk too, or without the right to write there."""
    try:
        save(catalogue)
    except OSError as error:
        return f'the list of skills was not kept in {path()}: {error.strerror or error}'
    return ''


def age_text(seconds: float) -> str:
    seconds = max(0, int(seconds))
    for size, unit in ((86400, 'day'), (3600, 'hour'), (60, 'minute')):
        if seconds >= size:
            n = seconds // size
            return f'{n} {unit}{"s" if n != 1 else ""} ago'
    return 'just now'


# --- frontmatter -------------------------------------------------------------------------

def split_frontmatter(text: str):
    """(frontmatter text or None, problem or None). A SKILL.md opens with a `---` line and the
    frontmatter runs to the next `---` (or `...`) line."""
    lines = text.lstrip('﻿').replace('\r\n', '\n').replace('\r', '\n').split('\n')
    if not lines or lines[0].rstrip() != '---':
        return None, None
    for i in range(1, len(lines)):
        if lines[i].rstrip() in ('---', '...'):
            return '\n'.join(lines[1:i]), None
    return None, 'the frontmatter has no closing --- line'


_KEY = re.compile(r'''^("[^"]*"|'[^']*'|[^\s#:'"\-?|>{}\[\],&*!%@`][^:]*?|-[^\s:][^:]*?)\s*:(?=\s|$)(.*)$''')


def _strip_comment(value: str) -> str:
    return re.split(r'\s+#', value, maxsplit=1)[0].rstrip()


def _dedent(lines: list) -> list:
    widths = [len(x) - len(x.lstrip()) for x in lines if x.strip()]
    cut = min(widths) if widths else 0
    return [x[cut:] if x.strip() else '' for x in lines]


def _fold(lines: list) -> str:
    out, para = [], []
    for line in lines:
        if line.strip():
            para.append(line.strip())
            continue
        if para:
            out.append(' '.join(para))
            para = []
        out.append('')
    if para:
        out.append(' '.join(para))
    return '\n'.join(out).strip()


def _close_quote(text: str, quote: str) -> int:
    i = 1
    while i < len(text):
        c = text[i]
        if quote == '"' and c == '\\':
            i += 2
            continue
        if c == quote:
            if quote == "'" and text[i + 1:i + 2] == "'":
                i += 2
                continue
            return i
        i += 1
    return -1


def _unescape(text: str) -> str:
    table = {'n': '\n', 't': '\t', '"': '"', '\\': '\\', '/': '/', '0': '\0', ' ': ' '}
    return re.sub(r'\\(.)', lambda m: table.get(m.group(1), '\\' + m.group(1)), text)


def _plain_problems(value: str, where: str) -> list:
    problems = []
    if ': ' in value or value.endswith(':'):
        problems.append(f'{where}: ": " inside a value that is not quoted')
    if value[:1] in ('@', '`'):
        problems.append(f'{where}: a value that is not quoted cannot start with {value[0]}')
    if value[:1] == '*':
        problems.append(f'{where}: a value that is not quoted cannot start with * (an alias)')
    if value.startswith('- '):
        problems.append(f'{where}: a list item where a value belongs')
    return problems


def _value(rest: str, block: list, where: str):
    problems = []
    if rest[:1] in ('|', '>'):
        if not re.match(r'^[|>][-+0-9]*\s*(#.*)?$', rest):
            problems.append(f'{where}: a block value header that is not | or >')
        lines = _dedent(block)
        text = '\n'.join(lines).strip() if rest[0] == '|' else _fold(lines)
        return text, problems
    if not rest or rest.startswith('#'):
        items = [x for x in block if x.strip() and not x.strip().startswith('#')]
        if not items:
            return None, problems
        if items[0].strip().startswith('-'):
            values = []
            for line in items:
                text = line.strip()
                if text.startswith('-'):
                    values.append(_scalar(text[1:].strip(), where, problems))
                elif values:
                    values[-1] = f'{values[-1]} {text}'
            return values, problems
        sub, sub_problems = parse_frontmatter('\n'.join(_dedent(block)), where + ' >')
        return sub, problems + sub_problems
    return _scalar(rest, where, problems, block), problems


def _scalar(rest: str, where: str, problems: list, block: list = ()):
    if rest[:1] in ('"', "'"):
        quote = rest[0]
        joined = ' '.join([rest] + [x.strip() for x in block])
        end = _close_quote(joined, quote)
        if end < 0:
            problems.append(f'{where}: a quoted value that is never closed')
            return joined[1:]
        tail = joined[end + 1:].strip()
        if tail and not tail.startswith('#'):
            problems.append(f'{where}: text after the closing quote')
        inner = joined[1:end]
        return inner.replace("''", "'") if quote == "'" else _unescape(inner)
    if rest[:1] in ('[', '{'):
        closer = ']' if rest[0] == '[' else '}'
        joined = _strip_comment(' '.join([rest] + [x.strip() for x in block]))
        if not joined.endswith(closer):
            problems.append(f'{where}: a [ or {{ value that is not closed')
            return joined
        inner = joined[1:-1]
        if rest[0] == '[':
            return [x.strip().strip('"\'') for x in inner.split(',') if x.strip()]
        return joined
    value = _strip_comment(rest)
    problems.extend(_plain_problems(value, where))
    for line in block:
        text = line.strip()
        if not text or text.startswith('#'):
            continue
        text = _strip_comment(text)
        problems.extend(_plain_problems(text, where))
        value = f'{value} {text}'
    if value in ('', '~', 'null', 'Null', 'NULL'):
        return None
    return value


def parse_frontmatter(text: str, where: str = 'frontmatter'):
    """Read the YAML subset a skill's frontmatter uses: `key: value` lines, quoted, block (| >) and
    multi-line values, one nested mapping or list. Returns (data, problems): the problems are what a
    strict YAML parser rejects. codex and opencode skip a skill whose frontmatter has one; claude still
    loads it. Not a full YAML parser: anchors, tags and flow mappings are read as text."""
    lines = text.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    data, problems = {}, []
    i, count = 0, len(lines)
    while i < count:
        line = lines[i]
        if not line.strip() or line.strip().startswith('#'):
            i += 1
            continue
        if line[:1] in (' ', '\t'):
            problems.append(f'{where} line {i + 1}: an indented line outside a value')
            i += 1
            continue
        match = _KEY.match(line)
        if not match:
            problems.append(f'{where} line {i + 1}: not a "key: value" line')
            i += 1
            continue
        key = match.group(1).strip()
        if key[:1] in ('"', "'"):
            key = key[1:-1]
        if key in data:
            problems.append(f'{where} line {i + 1}: the key "{key}" twice')
        j = i + 1
        while j < count and (not lines[j].strip() or lines[j][:1] in (' ', '\t')):
            j += 1
        end = j
        while end > i + 1 and not lines[end - 1].strip():
            end -= 1
        block = lines[i + 1:end]
        if any('\t' in x[:len(x) - len(x.lstrip())] for x in block):
            problems.append(f'{where} line {i + 2}: a tab in the indentation')
        data[key], found = _value(match.group(2).strip(), block, f'{where} line {i + 1}')
        problems.extend(found)
        i = j
    return data, problems


def _text(value) -> str | None:
    if value is None or isinstance(value, (dict, list)):
        return None
    text = str(value).strip()
    return text or None


def read_skill(folder: str) -> dict:
    """What a skill folder says about itself: its frontmatter, the problems a strict reader finds in
    it, and a hash of its files."""
    info = {'frontmatter': False, 'name': None, 'description': None, 'version': None, 'license': None,
            'yaml_problems': [], 'problem': None, 'manifest': None}
    try:
        with open(os.path.join(folder, 'SKILL.md'), 'rb') as fh:
            raw = fh.read(SKILL_MD_MAX + 1)
    except OSError as exc:
        info['problem'] = f'SKILL.md cannot be read ({exc.strerror or exc})'
        raw = b''
    if len(raw) > SKILL_MD_MAX:
        info['problem'] = f'SKILL.md is over {SKILL_MD_MAX >> 10} KB; only its start was read'
        raw = raw[:SKILL_MD_MAX]
    text = raw.decode('utf-8', errors='replace')
    front, problem = split_frontmatter(text)
    if problem:
        info['problem'] = problem
    if front is not None:
        data, problems = parse_frontmatter(front)
        meta = data.get('metadata') if isinstance(data.get('metadata'), dict) else {}
        info.update(frontmatter=True, name=_text(data.get('name')), description=_text(data.get('description')),
                    version=_text(data.get('version')) or _text(meta.get('version')),
                    license=_text(data.get('license')), yaml_problems=problems[:5])
    info['manifest'] = _read_json(Path(folder, MANIFEST)) or None
    info['hash'], info['hash_partial'] = content_hash(folder)
    return info


def content_hash(folder: str):
    """('sha256:<16 hex>', partial): the folder's file names and contents, `/` separators and LF line
    ends, so a copy on Windows hashes as the original. Past HASH_MAX_FILES files or HASH_MAX_BYTES
    bytes the rest counts by name and size only (partial)."""
    files = []
    for top, dirs, names in os.walk(folder, followlinks=False):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        rel = os.path.relpath(top, folder)
        for name in names:
            if rel == '.' and name in FORGE_FILES:
                continue
            files.append(name if rel == '.' else f'{rel}/{name}'.replace(os.sep, '/'))
        if len(files) > HASH_MAX_FILES * 2:
            break
    files.sort()
    digest, total, partial = hashlib.sha256(), 0, len(files) > HASH_MAX_FILES
    for rel in files[:HASH_MAX_FILES]:
        full = os.path.join(folder, *rel.split('/'))
        try:
            info = os.lstat(full)
        except OSError:
            continue
        if stat.S_ISLNK(info.st_mode):
            try:
                digest.update(b'L' + rel.encode() + b'\0' + os.readlink(full).encode() + b'\0')
            except OSError:
                pass
            continue
        if not stat.S_ISREG(info.st_mode):
            continue
        if total + info.st_size > HASH_MAX_BYTES:
            partial = True
            digest.update(b'S' + rel.encode() + b'\0' + str(info.st_size).encode() + b'\0')
            continue
        try:
            with open(full, 'rb') as fh:
                body = fh.read().replace(b'\r\n', b'\n')
        except OSError:
            continue
        total += info.st_size
        digest.update(b'F' + rel.encode() + b'\0' + str(len(body)).encode() + b'\0' + body)
    if len(files) > HASH_MAX_FILES:
        digest.update(b'N' + str(len(files)).encode())
    return 'sha256:' + digest.hexdigest()[:16], partial


# --- where each harness looks ------------------------------------------------------------

def _truthy(value) -> bool:
    return str(value or '').strip().lower() in ('1', 'true')


def _not_off(value) -> bool:
    return str(value if value is not None else '').strip().lower() not in ('0', 'false', 'no', 'off')


def _dir(env, var, default: Path) -> Path:
    value = env.get(var) or ''
    return Path(value).expanduser() if value else default


def home_of(env=None) -> Path:
    """The home folder of an environment: its HOME (USERPROFILE first on Windows), else this process's."""
    if env is None or env is os.environ:
        return Path.home()
    for key in (('USERPROFILE', 'HOME') if os.name == 'nt' else ('HOME',)):
        if env.get(key):
            return Path(env[key])
    return Path.home()


def harness_dirs(env=None, home=None) -> dict:
    """The config folders the harnesses and their env overrides point at."""
    env = os.environ if env is None else env
    home = Path(home) if home else home_of(env)
    xdg = env.get('XDG_CONFIG_HOME') or ''
    return {
        'home': home,
        'claude': _dir(env, 'CLAUDE_CONFIG_DIR', home / '.claude'),
        'openclaude': home / '.openclaude',
        'codex': _dir(env, 'CODEX_HOME', home / '.codex'),
        'opencode': (Path(xdg).expanduser() if xdg else home / '.config') / 'opencode',
        'gemini': home / '.gemini',
        'grok': _dir(env, 'GROK_HOME', home / '.grok'),
        'pi': _dir(env, 'PI_CODING_AGENT_DIR', home / '.pi' / 'agent'),
        'kimi': _dir(env, 'KIMI_CODE_HOME', home / '.kimi-code'),
        'copilot': _dir(env, 'COPILOT_HOME', home / '.copilot'),
        'qwen': _dir(env, 'QWEN_HOME', home / '.qwen'),
        'vibe': _dir(env, 'VIBE_HOME', home / '.vibe'),
    }


def pi_untrusted(agent_dir, repo) -> str | None:
    """Why pi leaves a repository's own skills alone in a run without a person, None when it loads them: the
    user's nearest decision for the folder or one above it (trust.json), else their default."""
    saved, folder = _read_json(Path(agent_dir) / 'trust.json'), os.path.realpath(str(repo))
    while True:
        said = next((v for k, v in saved.items() if isinstance(v, bool) and os.path.normcase(k) == os.path.normcase(folder)), None)
        if said is not None or os.path.dirname(folder) == folder:
            break
        folder = os.path.dirname(folder)
    if said is None:
        said = _read_json(Path(agent_dir) / 'settings.json').get('defaultProjectTrust') == 'always'
    return None if said else 'the project is not trusted in pi (/trust there)'


def harness_roots(env=None, home=None, repo=None) -> list:
    """Every skills folder a harness reads (plugins aside): [{harness, kind, path, active, why}].
    kind is user, admin, project or ignored (a folder that looks like one and that no harness reads);
    active is False, with why, when an env setting turns the folder off."""
    env = os.environ if env is None else env
    d = harness_dirs(env, home)
    home = d['home']
    rows = []

    def add(harness, kind, folder, why=None, note=None):
        rows.append({'harness': harness, 'kind': kind, 'path': str(folder), 'active': why is None, 'why': why,
                     'note': note})

    ext_off = 'OPENCODE_DISABLE_EXTERNAL_SKILLS=1' if _truthy(env.get('OPENCODE_DISABLE_EXTERNAL_SKILLS')) else None
    claude_off = ext_off or next((f'{v}=1' for v in ('OPENCODE_DISABLE_CLAUDE_CODE_SKILLS', 'OPENCODE_DISABLE_CLAUDE_CODE')
                                  if _truthy(env.get(v))), None)
    grok_claude = None if _not_off(env.get('GROK_CLAUDE_SKILLS_ENABLED')) else 'GROK_CLAUDE_SKILLS_ENABLED=0'
    grok_cursor = None if _not_off(env.get('GROK_CURSOR_SKILLS_ENABLED')) else 'GROK_CURSOR_SKILLS_ENABLED=0'
    add('claude', 'user', d['claude'] / 'skills')
    add('openclaude', 'user', d['openclaude'] / 'skills')
    add('codex', 'user', d['codex'] / 'skills')
    add('codex', 'user', home / '.agents' / 'skills')
    if os.name != 'nt':
        add('codex', 'admin', Path('/etc/codex/skills'))
    add('opencode', 'user', d['opencode'] / 'skills')
    add('opencode', 'user', d['opencode'] / 'skill')
    add('opencode', 'user', home / '.claude' / 'skills', claude_off)
    add('opencode', 'user', home / '.agents' / 'skills', ext_off)
    for sub in ('config', 'antigravity', 'antigravity-cli'):
        add('antigravity', 'user', d['gemini'] / sub / 'skills')
    add('grok', 'user', d['grok'] / 'skills')
    add('grok', 'user', home / '.agents' / 'skills')
    add('grok', 'user', home / '.claude' / 'skills', grok_claude)
    add('grok', 'user', home / '.cursor' / 'skills', grok_cursor)
    for harness in ('pi', 'kimi', 'copilot', 'qwen', 'vibe'):
        add(harness, 'user', d[harness] / 'skills')
        add(harness, 'user', home / '.agents' / 'skills', 'COPILOT_HOME is set' if harness == 'copilot' and env.get('COPILOT_HOME') else None)
    add(None, 'ignored', d['gemini'] / 'skills',
        note='antigravity ignores loose skills in ~/.gemini/skills (only its plugins and ~/.gemini/config/skills load)')
    if repo:
        repo = Path(repo)
        add('claude', 'project', repo / '.claude' / 'skills')
        add('openclaude', 'project', repo / '.openclaude' / 'skills')
        add('codex', 'project', repo / '.agents' / 'skills')
        add('opencode', 'project', repo / '.opencode' / 'skills')
        add('opencode', 'project', repo / '.opencode' / 'skill')
        add('opencode', 'project', repo / '.claude' / 'skills', claude_off)
        add('opencode', 'project', repo / '.agents' / 'skills', ext_off)
        add('antigravity', 'project', repo / '.agents' / 'skills')
        add('grok', 'project', repo / '.grok' / 'skills')
        add('grok', 'project', repo / '.agents' / 'skills')
        add('grok', 'project', repo / '.claude' / 'skills', grok_claude)
        untrusted = pi_untrusted(d['pi'], repo)
        add('pi', 'project', repo / '.pi' / 'skills', untrusted)
        add('pi', 'project', repo / '.agents' / 'skills', untrusted)
        add('kimi', 'project', repo / '.kimi-code' / 'skills')
        add('kimi', 'project', repo / '.agents' / 'skills')
        for harness, folders in (('copilot', ('.github', '.agents', '.claude')), ('qwen', ('.qwen', '.agents')),
                                 ('vibe', ('.vibe', '.agents'))):
            for folder in folders:
                add(harness, 'project', repo / folder / 'skills')
    return rows


def _read_json(file: Path) -> dict:
    """The object in a JSON file, else {}. A repository can bring a link to a device under any name: reading
    one never ends, or takes all memory."""
    try:
        if not Path(file).is_file():
            return {}
        data = json.loads(Path(file).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _same(a, b) -> bool:
    try:
        return os.path.normcase(os.path.realpath(str(a))) == os.path.normcase(os.path.realpath(str(b)))
    except (OSError, ValueError, TypeError):
        return False


def _plugin_dirs(root: Path, manifest: dict) -> list:
    """The skills folders a plugin declares (`skills`: a path or a list), else its skills/."""
    declared = manifest.get('skills')
    if isinstance(declared, str):
        declared = [declared]
    folders = [root / str(x) for x in declared if isinstance(x, str)] if isinstance(declared, list) else []
    default = root / 'skills'
    if not any(_same(f, default) for f in folders):
        folders.insert(0, default)
    return folders


def _version_key(name: str):
    return [(0, int(p)) if p.isdigit() else (1, p) for p in re.split(r'[.\-+]', name)]


def _codex_enabled(config_file: Path) -> dict:
    """{'plugin@marketplace': bool} from codex's config.toml [plugins."…"] tables."""
    try:
        text = config_file.read_text(encoding='utf-8')
    except (OSError, UnicodeDecodeError):
        return {}
    try:
        import tomllib  # Python 3.11+
        plugins = tomllib.loads(text).get('plugins')
        if isinstance(plugins, dict):
            return {k: bool(v.get('enabled')) for k, v in plugins.items() if isinstance(v, dict)}
        return {}
    except ImportError:
        pass
    except Exception:  # noqa: BLE001 - an unreadable config enables nothing
        return {}
    found, current = {}, None
    for line in text.splitlines():
        line = line.strip()
        header = re.match(r'^\[\s*plugins\s*\.\s*(?:"([^"]+)"|\'([^\']+)\'|([A-Za-z0-9_\-]+))\s*\]$', line)
        if header:
            current = header.group(1) or header.group(2) or header.group(3)
            found.setdefault(current, False)
            continue
        if line.startswith('['):
            current = None
            continue
        enabled = re.match(r'^enabled\s*=\s*(true|false)\b', line)
        if current and enabled:
            found[current] = enabled.group(1) == 'true'
    return found


def plugin_roots(env=None, home=None, repo=None) -> list:
    """The skills folders of installed plugins: the rows of harness_roots with kind plugin and the
    plugin's key, version and name prefix. A plugin that is installed but not enabled is inactive."""
    env = os.environ if env is None else env
    d = harness_dirs(env, home)
    rows = []

    def add(harness, folder, key, version, prefix, why):
        rows.append({'harness': harness, 'kind': 'plugin', 'path': str(folder), 'active': why is None, 'why': why,
                     'plugin': key, 'plugin_version': version, 'prefix': prefix, 'note': None})

    for harness in ('claude', 'openclaude'):
        cfg = d[harness]
        installed = _read_json(cfg / 'plugins' / 'installed_plugins.json').get('plugins')
        enabled = _read_json(cfg / 'settings.json').get('enabledPlugins') or {}
        if not isinstance(installed, dict):
            continue
        for key, records in sorted(installed.items()):
            for record in (records if isinstance(records, list) else [records]):
                if not isinstance(record, dict) or not record.get('installPath'):
                    continue
                scope = record.get('scope') or 'user'
                switch = enabled
                if scope in ('project', 'local'):
                    if not repo or not _same(record.get('projectPath') or '', repo):
                        continue
                    switch = dict(enabled)
                    for name in ('settings.json', 'settings.local.json'):
                        switch.update(_read_json(Path(repo) / f'.{harness}' / name).get('enabledPlugins') or {})
                why = None if isinstance(switch, dict) and switch.get(key) is True else 'installed, not enabled'
                root = Path(record['installPath'])
                manifest = _read_json(root / '.claude-plugin' / 'plugin.json')
                prefix = str(manifest.get('name') or key.split('@')[0])
                for folder in _plugin_dirs(root, manifest):
                    add(harness, folder, key, record.get('version') or manifest.get('version'), prefix, why)
    cache = d['codex'] / 'plugins' / 'cache'
    enabled = _codex_enabled(d['codex'] / 'config.toml')
    for market in _subdirs(cache):
        for plugin in _subdirs(market):
            versions = [v for v in _subdirs(plugin) if (v / '.codex-plugin' / 'plugin.json').is_file()]
            if not versions:
                continue
            newest = max(versions, key=lambda v: _version_key(v.name))
            manifest = _read_json(newest / '.codex-plugin' / 'plugin.json')
            key = f'{plugin.name}@{market.name}'
            why = None if enabled.get(key) else 'installed, not enabled in config.toml'
            prefix = str(manifest.get('name') or plugin.name)
            for folder in _plugin_dirs(newest, manifest):
                add('codex', folder, key, newest.name, prefix, why)
    for plugin in _subdirs(d['gemini'] / 'config' / 'plugins'):
        add('antigravity', plugin / 'skills', plugin.name, None, None, None)
    return rows


def _subdirs(folder: Path) -> list:
    try:
        return sorted((p for p in Path(folder).iterdir() if p.is_dir() and not p.name.startswith('.')),
                      key=lambda p: p.name)
    except OSError:
        return []


# --- scanning ----------------------------------------------------------------------------

def _norm(p: str) -> str:
    return os.path.normcase(os.path.abspath(p))


def _broken(p: str) -> bool:
    return os.path.lexists(p) and not os.path.exists(p)


def _readlink(p: str) -> str | None:
    try:
        return os.readlink(p)
    except (OSError, ValueError, AttributeError):
        return None


def walk(root: str, max_depth: int = MAX_DEPTH, budget: int = WALK_BUDGET):
    """(found, broken, truncated) below one skills folder: found is [(skill folder as reached, depth,
    hidden)], depth 1 being <root>/<name>; a folder holding a SKILL.md is a skill and is not looked
    into further. Follows symlinks and junctions once each."""
    found, broken, seen, truncated = [], [], set(), False
    stack = [(root, 0, False)]
    while stack:
        folder, depth, hidden = stack.pop()
        try:
            real = os.path.normcase(os.path.realpath(folder))
            entries = sorted(os.scandir(folder), key=lambda e: e.name, reverse=True)
        except (OSError, ValueError):
            continue
        if real in seen:
            continue
        seen.add(real)
        for entry in entries:
            if entry.name in SKIP_DIRS:
                continue
            if entry.name == '.system' and os.path.isfile(os.path.join(folder, entry.name, CODEX_BUNDLED_MARKER)):
                continue   # codex's own bundled skills, rewritten by codex at each start: not installed ones
            full = os.path.join(folder, entry.name)
            try:
                is_dir = entry.is_dir()
            except OSError:
                is_dir = False
            if not is_dir:
                if _broken(full):
                    broken.append((full, depth + 1))
                continue
            budget -= 1
            if budget < 0:
                truncated = True
                stack = []
                break
            dot = hidden or entry.name.startswith('.')
            if os.path.isfile(os.path.join(full, 'SKILL.md')):
                found.append((full, depth + 1, dot))
            elif depth + 1 < max_depth:
                stack.append((full, depth + 1, dot))
    found.sort(key=lambda f: f[0])
    return found, broken, truncated


def _harness_name(harness: str, install: dict, info: dict, prefix: str | None) -> str:
    rule = RULES[harness]['name']
    folder = os.path.basename(install['path'].rstrip('/\\'))
    if rule == 'dir':
        name = folder
    elif rule == 'frontmatter':
        name = info.get('name') or folder
    else:
        name = info.get('name') or folder
    return f'{prefix}:{name}' if prefix else name


def visibility(harness: str, install: dict, info: dict):
    """(loads, reason): whether `harness` loads the skill found at `install` (as reached, with its
    depth and hidden flag) through a folder it reads, and why not when it does not."""
    rule = RULES[harness]
    if install['depth'] > rule['depth']:
        return False, (f'{harness} reads only <folder>/<name>/SKILL.md; this one is {install["depth"]} '
                       f'folders deep')
    if install['hidden'] and not rule['hidden']:
        return False, f'{harness} skips folders whose name starts with a dot'
    if info.get('problem') and not info.get('frontmatter'):
        return False, info['problem']
    if not info.get('frontmatter'):
        return False, f'{harness} needs a frontmatter (--- name, description ---) at the top of SKILL.md'
    if rule['strict'] and info.get('yaml_problems'):
        return False, f'{harness} skips a frontmatter that is not valid YAML ({info["yaml_problems"][0]})'
    for key in rule['needs'].split():
        if not info.get(key):
            return False, f'{harness} needs a `{key}` in the frontmatter'
    return True, None


def git_top(path) -> str | None:
    try:
        done = subprocess.run(['git', '-C', str(path), 'rev-parse', '--show-toplevel'], capture_output=True,
                              text=True, timeout=10)
    except (OSError, subprocess.SubprocessError):
        return None
    top = done.stdout.strip()
    return top if done.returncode == 0 and top else None


def installed_harnesses(env=None) -> dict:
    env = os.environ if env is None else env
    found = {}
    for harness, binary in BINARIES.items():
        found[harness] = bool(shutil.which(binary, path=env.get('PATH')))
    return found


def _source(install: dict, info: dict) -> dict:
    manifest = info.get('manifest')
    if manifest and manifest.get('forge_extension'):   # an extension of the dashboard app brought it
        return {'kind': 'extension', 'extension': manifest.get('extension'), 'version': manifest.get('version'),
                'installed_at': manifest.get('installed_at')}
    if manifest:
        # name: the marketplace's name for it (forge skills update NAME), which its SKILL.md may not use
        return {'kind': 'marketplace', 'name': manifest.get('name'), 'market': manifest.get('market'),
                'source': manifest.get('source'), 'repo': manifest.get('repo'),
                'commit': manifest.get('commit'), 'version': manifest.get('version'),
                'license': manifest.get('license'), 'installed_at': manifest.get('installed_at')}
    plugin = next((r for r in install['readers'] if r.get('plugin')), None)
    if plugin:
        return {'kind': 'plugin', 'plugin': plugin['plugin'], 'version': plugin.get('plugin_version'),
                'harness': plugin['harness']}
    if not _same(os.path.abspath(install['path']), install['real']) or os.path.islink(install['path']):
        return {'kind': 'link', 'target': install['real']}
    return {'kind': 'folder', 'path': install['real']}


_SOURCE_RANK = {'marketplace': 0, 'extension': 1, 'plugin': 2, 'link': 3, 'folder': 4}


def scan(repo=None, env=None, home=None, only=None, now=None) -> dict:
    """Build the catalogue (nothing is written; save() stores it). repo adds that repository's own
    skills folders; only limits the scan to some harnesses."""
    env = os.environ if env is None else env
    now = time.time() if now is None else now   # when it began: what is written meanwhile is newer than the catalogue
    repo = str(Path(repo).resolve()) if repo else None
    roots = harness_roots(env, home, repo) + plugin_roots(env, home, repo)
    if only:
        roots = [r for r in roots if r['harness'] in only]
    walked, installs, broken = {}, {}, {}
    for root in roots:
        key = _norm(root['path'])
        if key not in walked:
            walked[key] = walk(root['path'])
        found, dangling, truncated = walked[key]
        root.update(exists=os.path.isdir(root['path']), truncated=truncated, skills=len(found),
                    evidence=RULES[root['harness']]['evidence'] if root['harness'] else None)
        for folder, depth, hidden in found:
            install = installs.setdefault(_norm(folder), {
                'path': folder, 'real': os.path.realpath(folder), 'depth': depth, 'hidden': hidden, 'readers': []})
            install['readers'].append(root)
        for link, _depth in dangling:
            item = broken.setdefault(_norm(link), {'path': link, 'target': _readlink(link), 'readers': []})
            if root['harness'] and root['active'] and root['harness'] not in item['readers']:
                item['readers'].append(root['harness'])
    infos = {}
    for install in installs.values():
        real = os.path.normcase(install['real'])
        if real not in infos:
            infos[real] = read_skill(install['real'])
        install['info'] = infos[real]
    entries = {}
    for install in sorted(installs.values(), key=lambda i: i['path']):
        info = install['info']
        prefix = next((r.get('prefix') for r in install['readers'] if r.get('prefix')), None)
        base = info.get('name') or os.path.basename(install['path'].rstrip('/\\'))
        name = f'{prefix}:{base}' if prefix else base
        key = (name, info['hash'])
        entry = entries.get(key)
        if entry is None:
            entry = entries[key] = {
                'id': f'{name}#{info["hash"][7:15]}', 'name': name, 'description': info.get('description'),
                'version': info.get('version'),
                'license': info.get('license') or (info.get('manifest') or {}).get('license'), 'hash': info['hash'],
                'hash_partial': info['hash_partial'], 'frontmatter': info['frontmatter'],
                'yaml_problems': info['yaml_problems'], 'problem': info.get('problem'), 'paths': [], 'installs': [],
                'harnesses': {}, 'skipped': {}, 'clash': [], 'clash_in': {}, 'source': None}
        if install['real'] not in entry['paths']:
            entry['paths'].append(install['real'])
        source = _source(install, info)
        readers = []
        for root in install['readers']:
            harness = root['harness']
            if harness is None:
                continue
            if not root['active']:
                entry['skipped'].setdefault(harness, f'{root["path"]} is turned off ({root["why"]})')
                continue
            loads, why = visibility(harness, install, info)
            if not loads:
                entry['skipped'].setdefault(harness, why)
                continue
            readers.append(harness)
            seen = entry['harnesses'].setdefault(harness, {
                'name': _harness_name(harness, install, info, root.get('prefix')), 'via': [], 'kind': root['kind'],
                'evidence': RULES[harness]['evidence']})
            if install['path'] not in seen['via']:
                seen['via'].append(install['path'])
        notes = [r['note'] for r in install['readers'] if r.get('note')]
        entry['installs'].append({
            'path': install['path'], 'real': install['real'], 'depth': install['depth'],
            'kinds': sorted({r['kind'] for r in install['readers']}), 'readers': sorted(set(readers)),
            'source': source, 'note': notes[0] if notes else None})
        if entry['source'] is None or _SOURCE_RANK[source['kind']] < _SOURCE_RANK[entry['source']['kind']]:
            entry['source'] = source
    skills = sorted(entries.values(), key=lambda e: (e['name'].lower(), e['hash']))
    for entry in skills:
        for harness in list(entry['skipped']):
            if harness in entry['harnesses']:
                del entry['skipped'][harness]
    by_name = {}
    for entry in skills:
        by_name.setdefault(entry['name'], []).append(entry)
    for group in by_name.values():
        if len(group) > 1:
            for entry in group:
                entry['clash'] = [other['id'] for other in group if other is not entry]
    for harness in HARNESSES:
        names = {}
        for entry in skills:
            seen = entry['harnesses'].get(harness)
            if seen:
                names.setdefault(seen['name'], []).append(entry)
        for name, group in names.items():
            if len(group) > 1:
                for entry in group:
                    entry['clash_in'][harness] = [other['id'] for other in group if other is not entry]
    for root in roots:
        root.pop('prefix', None) if root.get('kind') != 'plugin' else None
    return {
        'version': VERSION, 'scanned_at': round(now, 6), 'repo': repo,
        'only': sorted(only) if only else None, 'installed': installed_harnesses(env),
        'evidence': {h: RULES[h]['evidence'] for h in HARNESSES}, 'roots': roots, 'skills': skills,
        'broken': sorted(broken.values(), key=lambda b: b['path']),
    }


def covers(catalogue: dict, repo) -> bool:
    """Whether the catalogue has the skills folders of this repository in it, and of no other: None is no repository."""
    own = catalogue.get('repo')
    if not own or not repo:
        return not own and not repo
    return _norm(os.path.realpath(own)) == _norm(os.path.realpath(repo))


def changed(catalogue: dict, env=None, home=None) -> bool:
    """Whether a scan now could find something else than this one did: a harness that came to PATH or left it,
    another folder that is read, or a skill or a broken link that came, went or was written to since. It looks at
    names and times and opens no skill, so it costs next to nothing beside a scan."""
    env = os.environ if env is None else env
    repo, since, now = catalogue.get('repo'), float(catalogue.get('scanned_at') or 0), time.time()
    roots = harness_roots(env, home, repo) + plugin_roots(env, home, repo)

    def read(rows):
        return {(r.get('harness'), _norm(r['path']), bool(r.get('active'))) for r in rows}

    try:
        known = {_norm(i['path']) for e in catalogue['skills'] for i in e['installs']}
        dangling = {_norm(b['path']) for b in catalogue['broken']}
        if catalogue.get('installed') != installed_harnesses(env) or read(roots) != read(catalogue['roots']):
            return True
    except (AttributeError, KeyError, TypeError):   # not as scan() writes one
        return True
    walked = [walk(path) for path in sorted({_norm(r['path']) for r in roots})]
    found = {_norm(folder) for skills, _links, _cut in walked for folder, _depth, _hidden in skills}
    links = {_norm(at) for _skills, broken, _cut in walked for at, _depth in broken}
    return (found != known or links != dangling
            or any(since < at <= now for folder in found for at in _written(folder)))


def _written(folder: str) -> list:
    """When a skill's folder and its SKILL.md were last written to, as far as that can be read."""
    times = []
    for path in (folder, os.path.join(folder, 'SKILL.md')):
        try:
            times.append(os.stat(path).st_mtime)
        except OSError:
            continue
    return times


# --- reading the catalogue ----------------------------------------------------------------

def find(catalogue: dict, name: str) -> list:
    """The entries `name` means: its id, its name, or the name one harness calls it."""
    skills = catalogue.get('skills') or []
    hits = [e for e in skills if e['id'] == name]
    if hits:
        return hits
    hits = [e for e in skills if e['name'] == name]
    if hits:
        return hits
    return [e for e in skills if any(h.get('name') == name for h in e['harnesses'].values())]


def names(catalogue: dict) -> list:
    out = set()
    for entry in catalogue.get('skills') or []:
        out.add(entry['name'])
        out.update(h['name'] for h in entry['harnesses'].values())
    return sorted(out)


def closest(catalogue: dict, name: str, count: int = 3) -> list:
    return difflib.get_close_matches(name, names(catalogue), count, 0.6)


def unseen(catalogue: dict) -> list:
    """Skills no harness loads."""
    return [e for e in catalogue.get('skills') or [] if not e['harnesses']]


def short(p: str | None, home: str | None = None) -> str:
    """p with the home folder as ~. Resolved paths (macOS's /private/var, a linked home) count too."""
    if not p:
        return ''
    home = home or str(Path.home())
    homes = [home]
    real = os.path.realpath(home)
    if real != home:
        homes.append(real)
    for h in homes:
        if p == h:
            return '~'
        for sep in ('/', os.sep):
            if p.startswith(h + sep):
                return '~' + p[len(h):]
    return p


# --- printing ----------------------------------------------------------------------------

def _plain(text: str) -> str:
    """text as the terminal can print it: what its encoding lacks becomes ?."""
    encoding = getattr(sys.stdout, 'encoding', None) or 'utf-8'
    try:
        text.encode(encoding)
        return text
    except (UnicodeError, LookupError):
        return text.encode(encoding, errors='replace').decode(encoding, errors='replace')


def source_text(source: dict | None, home: str | None = None) -> str:
    if not source:
        return ''
    kind = source.get('kind')
    if kind == 'marketplace':
        version = source.get('version') or (source.get('commit') or '')[:12]
        return f'marketplace {source.get("source") or source.get("repo") or ""} {version}'.strip()
    if kind == 'plugin':
        return f'plugin {source.get("plugin")} {source.get("version") or ""}'.strip()
    if kind == 'extension':
        return f'extension {source.get("extension") or ""}'.strip()
    if kind == 'link':
        return f'link -> {short(source.get("target"), home)}'
    return f'folder {short(source.get("path"), home)}'


def _table(rows: list, indent: str = '  ') -> list:
    widths = [max(len(str(r[i])) for r in rows) for i in range(len(rows[0]))]
    return [_plain(indent + '  '.join(str(c).ljust(w) for c, w in zip(r, widths)).rstrip()) for r in rows]


def matrix_lines(catalogue: dict, harness: str | None = None, now: float | None = None) -> list:
    """The catalogue as a table: one row per skill, one column per harness (yes, skip or -)."""
    now = time.time() if now is None else now
    home = str(Path.home())
    skills = catalogue.get('skills') or []
    repo = catalogue.get('repo')
    where = f'; with the project folders of {short(repo, home)}' if repo else ''
    head = (f'Skills on this machine, scanned {age_text(now - float(catalogue.get("scanned_at") or 0))} '
            f'({len(skills)} skill{"s" if len(skills) != 1 else ""}{where}):')
    if harness:
        shown = [e for e in skills if harness in e['harnesses']]
        lines = [f'Skills {harness} loads, scanned {age_text(now - float(catalogue.get("scanned_at") or 0))} '
                 f'({len(shown)}{where}):', '']
        if not shown:
            return lines + ['  none']
        rows = [('NAME', 'KIND', 'PATH')]
        for entry in shown:
            seen = entry['harnesses'][harness]
            rows.append((seen['name'] + ('  (clash)' if harness in entry['clash_in'] else ''), seen['kind'],
                         short(seen['via'][0], home)))
        lines += _table(rows)
        skipped = [e for e in skills if harness in e['skipped']]
        if skipped:
            lines += ['', f'In folders {harness} reads, but skipped (forge skills show NAME says why): '
                      + ', '.join(e['name'] for e in skipped)]
        if RULES[harness]['evidence'] == 'docs':
            lines += ['', f'{harness}: from its docs, not checked against the CLI yet.']
        return lines
    lines = [head, '']
    if not skills:
        lines.append('  no skills found in the folders the harnesses read')
    else:
        rows = [('SKILL',) + HARNESSES + ('FROM',)]
        for entry in skills:
            cells = []
            for h in HARNESSES:
                cells.append('yes' if h in entry['harnesses'] else 'skip' if h in entry['skipped'] else '-')
            label = entry['name'] + ('  (clash)' if entry['clash'] or entry['clash_in'] else '')
            rows.append((label,) + tuple(cells) + (source_text(entry['source'], home),))
        lines += _table(rows)
        lines += ['', '  yes: the harness loads it   skip: in a folder it reads, but it skips it   -: not there']
    missing = [h for h, ok in (catalogue.get('installed') or {}).items() if not ok]
    notes = []
    if missing:
        notes.append('Not on PATH here: ' + ', '.join(missing) + '.')
    docs = [h for h in HARNESSES if RULES[h]['evidence'] == 'docs']
    notes.append(f'{" and ".join(docs)}: from their docs, not checked against the CLI yet.')
    if catalogue.get('broken'):
        notes.append(f'{len(catalogue["broken"])} broken link(s) in skills folders: forge doctor lists them.')
    notes.append('Details: forge skills show NAME')
    return lines + [''] + notes


def show_lines(entry: dict, catalogue: dict) -> list:
    home = str(Path.home())
    lines = [_plain(f'{entry["name"]}  ({entry["id"]})')]

    def row(label, text):
        lines.append(_plain(f'  {label:<13}{text}'))

    if entry.get('description'):
        row('description', entry['description'])
    if entry.get('version') or entry.get('license'):
        row('version', f'{entry.get("version") or "-"}   license {entry.get("license") or "-"}')
    row('from', source_text(entry.get('source'), home))
    row('hash', entry['hash'] + ('  (large folder: the rest counted by name and size)' if entry.get('hash_partial') else ''))
    first = True
    for harness in HARNESSES:
        seen = entry['harnesses'].get(harness)
        if not seen:
            continue
        evidence = '' if RULES[harness]['evidence'] != 'docs' else '  (from its docs)'
        row('loaded by' if first else '', f'{harness:<12} as {seen["name"]:<24} via {short(seen["via"][0], home)}'
            f'{" (" + seen["kind"] + ")" if seen["kind"] != "user" else ""}{evidence}')
        first = False
    if first:
        row('loaded by', 'no harness')
    first = True
    for harness in HARNESSES:
        why = entry['skipped'].get(harness)
        if why:
            row('skipped by' if first else '', f'{harness:<12} {why}')
            first = False
    first = True
    for install in entry['installs']:
        target = '' if _same(install['path'], install['real']) and not os.path.islink(install['path']) \
            else f' -> {short(install["real"], home)}'
        note = f'  ({install["note"]})' if install.get('note') else ''
        row('installed at' if first else '', f'{short(install["path"], home)}{target}{note}')
        first = False
    for problem in ([entry['problem']] if entry.get('problem') else []) + list(entry.get('yaml_problems') or []):
        row('problem', problem)
    if entry['clash']:
        row('clash', f'other skills named {entry["name"]}: ' + ', '.join(entry['clash'])
            + ' (forge skills show ID shows one)')
    for harness, others in sorted(entry['clash_in'].items()):
        row('clash', f'{harness} sees another skill by the same name: ' + ', '.join(others))
    return lines


def _forge_at(folder: str | Path) -> str | None:
    """The number of the forge in a folder, None where there is none."""
    try:
        return (Path(folder) / 'VERSION').read_text(encoding='utf-8').strip() or None
    except (OSError, ValueError):
        return None


def doctor_lines(catalogue: dict | None, now: float | None = None, live: bool = False) -> list:
    """`forge doctor`'s skills section: the catalogue's age, skills no harness loads, broken links, another forge than this one in a
    harness's folder and clashes. live: the catalogue was scanned for this report, none being saved."""
    now = time.time() if now is None else now
    home = str(Path.home())
    rows = []
    if catalogue is None:
        return ['skills       no catalogue yet: `forge skills scan` builds one (optional)']
    count = len(catalogue.get('skills') or [])
    if live:
        rows.append(('skills', f'no catalogue saved yet ({count} skills found now): `forge skills scan` saves one'))
    else:
        age = now - float(catalogue.get('scanned_at') or 0)
        stale = ' (stale)' if age > STALE_DAYS * 86400 else ''
        rows.append(('skills', f'catalogue scanned {age_text(age)}{stale}, {count} skills: `forge skills scan` '
                     'refreshes it'))
    for entry in unseen(catalogue):
        why = next(iter(entry['skipped'].values()), None) or next(
            (i['note'] for i in entry['installs'] if i.get('note')), 'in no folder a harness reads')
        rows.append(('no harness', f'{entry["name"]}  {short(entry["installs"][0]["path"], home)}: {why}'))
    for item in catalogue.get('broken') or []:
        readers = f' (read by {", ".join(item["readers"])})' if item.get('readers') else ''
        # The links that forge itself made: a new Node brings folders of its own (nvm), and the old forge goes with the old one.
        mend = ': `forge install` mends it' if os.path.basename(item['path']) == 'forge' else ''
        rows.append(('broken link', f'{short(item["path"], home)} -> {item.get("target") or "?"}{readers}{mend}'))
    here = _forge_at(Path(__file__).resolve().parent.parent)
    for install in [i for e in catalogue.get('skills') or [] if e['name'] == 'forge' for i in e['installs']]:
        there = _forge_at(install['path'])
        if there and there != here:
            readers = f' (read by {", ".join(install["readers"])})' if install['readers'] else ''
            rows.append(('other forge', f'{short(install["path"], home)} is forge {there}{readers}, and this is {here}: `forge install` puts '
                         'this one there'))
    clashed = sorted({e['name'] for e in catalogue.get('skills') or [] if e['clash'] or e['clash_in']})
    for name in clashed:
        rows.append(('clash', f'{name}: more than one skill answers to it (forge skills show {name})'))
    return [_plain(f'{label:<12} {text}') for label, text in rows]
