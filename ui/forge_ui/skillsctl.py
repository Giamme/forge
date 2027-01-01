"""The Skills, Marketplace and Agents screens (#239): their routes, each one or two forge CLI calls.

As every write route (control.py), the server holds no code that changes skills or agents: it checks the
body's shape, builds an argv for `forge skills` or `forge agents`, runs it and answers with what the CLI
printed. The reads go through the CLI too, so the page shows exactly what `forge skills list --json`,
`forge skills search --json` and `forge agents list --json` say.

  GET  /api/skills                 the saved catalogue (built first when there is none)
  POST /api/skills/scan            rescan the folders the saved catalogue covers
  GET  /api/skills/market          the marketplace index, with what is installed (?refresh=1: read it now)
  POST /api/skills/install         {name, harnesses?, force?, dry_run?}
  POST /api/skills/update          {names?, force?}
  POST /api/skills/remove          {name, harnesses?, force?}
  GET  /api/agents                 user agents, and a repository's (?run=KEY or ?project=ID), each with its check
  POST /api/agents                 {action: save | remove, name, level, run? | project?, ...the agent's fields}

One skills write and one agents write at a time (409 busy). `forge skills install`, `update` and `remove`
exit 1, with their JSON outcome, when they left a folder as it was (installed by hand, or changed since it
was installed): that is a 200 with `partial: true`, so the page can say which folder and why.
"""
from __future__ import annotations

import re
from pathlib import Path

from forge_ui import control as C

HARNESSES = ('claude', 'openclaude', 'codex', 'opencode', 'antigravity', 'grok', 'pi', 'kimi', 'copilot', 'qwen', 'vibe')
MARKET_NAME = re.compile(r'[a-z0-9][a-z0-9-]{0,63}')
AGENT_NAME = re.compile(r'[a-z0-9][a-z0-9_-]{0,63}')
# A skill as the catalogue names it: its name, a plugin's `plugin:skill`, or an id (`pdf#1a2b3c4d`).
SKILL_REF = re.compile(r'[A-Za-z0-9_.][A-Za-z0-9_.:@-]{0,127}(#[0-9a-f]{8})?')
INSTALL_TIMEOUT_S = 300       # downloads: a skill of several MB, file by file
SCAN_TIMEOUT_S = 180          # hashing every skill folder on the machine
MAX_NAMES = 64
MAX_SKILLS = 64
MAX_DESCRIPTION = 300
MAX_INSTRUCTIONS = 32000


def _run(ctx, *args, limit, stdin=None):
    """One CLI call, the raw result: these routes read exit 1 themselves."""
    raw = [str(ctx.cli), *args]
    argv = C.forge_proc.resolve_win_command(raw)[1] if C.forge_proc.IS_WINDOWS else raw
    return C.run_cli(argv, ctx.timeout or limit, stdin=stdin)


def _outcome(result):
    """(status, body): exit 1 with a JSON outcome is a partial success (a folder left as it was); exit 1 without
    one is the CLI's refusal, its message whole (an unknown skill, an index it could not read)."""
    if result.code == 1 and not result.timed_out and not result.error:
        obj = C._stdout_object(result.stdout)
        if obj is not None:
            return 200, dict(obj, partial=True)
        return 409, {'error': 'refused', 'detail': C._message(result.stderr) or 'the forge CLI exited 1'}
    return C.map_exit(result)


def _with_home(answer):
    """A read's answer with `home`: the page shows the paths under it as ~/..., as the CLI's tables do."""
    status, body = answer
    if status == 200 and isinstance(body, dict):
        body = dict(body, home=str(Path.home()))
    return status, body


def _locked(ctx, name, work):
    lock = C._server_lock(ctx.server, name)
    if not lock.acquire(blocking=False):
        return 409, {'error': 'busy'}
    try:
        return work()
    finally:
        lock.release()


def _flag(body, name):
    value = body.get(name, False)
    if not isinstance(value, bool):
        raise C.BadBody(f'{name} must be true or false')
    return value


def _names(value, name, pattern, limit=MAX_NAMES, required=False):
    if value is None and not required:
        return []
    if not isinstance(value, list) or len(value) > limit or (required and not value):
        raise C.BadBody(f'{name} must be a list of at most {limit} names')
    out = []
    for item in value:
        if not isinstance(item, str) or not pattern.fullmatch(item):
            raise C.BadBody(f'{name} holds a value that is not a name')
        if item not in out:
            out.append(item)
    return out


def _one(body, name, pattern):
    value = body.get(name)
    if not isinstance(value, str) or not pattern.fullmatch(value):
        raise C.BadBody(f'{name} must be a name')
    return value


def _harnesses(body):
    found = _names(body.get('harnesses'), 'harnesses', re.compile('|'.join(HARNESSES)), limit=len(HARNESSES))
    return [token for h in found for token in ('--harness', h)]


# ------------------------------------------------------------------------------------------ skills

def catalogue(ctx):
    ctx.route = 'skills'
    try:
        params = C._query_params(ctx.query, ('project',))
    except C.BadBody as exc:
        return C._invalid(str(exc))
    where, error = _repo(ctx, params) if params else ([], None)
    if error:
        return error
    return _with_home(C.map_exit(_run(ctx, 'skills', 'list', '--json', '--as-saved', *where, limit=SCAN_TIMEOUT_S)))


def scan(ctx):
    ctx.route = 'skills scan'
    try:
        C._body_object(ctx, ())
    except C.BadBody as exc:
        return C._invalid(str(exc))
    return _locked(ctx, 'skills_lock',
                   lambda: _with_home(C.map_exit(_run(ctx, 'skills', 'scan', '--json', '--as-saved', limit=SCAN_TIMEOUT_S))))


def market(ctx):
    ctx.route = 'skills market'
    try:
        params = C._query_params(ctx.query, ('refresh',))
        refresh = C._bit(params, 'refresh')
    except C.BadBody as exc:
        return C._invalid(str(exc))
    return _with_home(_outcome(_run(ctx, 'skills', 'search', '--json', *(['--refresh'] if refresh else []), limit=C.TIMEOUT_S)))


def install(ctx):
    ctx.route = 'skills install'
    try:
        body = C._body_object(ctx, ('name', 'harnesses', 'force', 'dry_run'))
        name = _one(body, 'name', MARKET_NAME)
        argv = ['skills', 'install', name, *_harnesses(body), '--json', '--as-saved']
        if _flag(body, 'dry_run'):
            argv.append('--dry-run')
        else:
            argv.append('--yes')
        if _flag(body, 'force'):
            argv.append('--force')
    except C.BadBody as exc:
        return C._invalid(str(exc))
    if '--dry-run' in argv:
        return _outcome(_run(ctx, *argv, limit=C.TIMEOUT_S))
    return _locked(ctx, 'skills_lock', lambda: _outcome(_run(ctx, *argv, limit=INSTALL_TIMEOUT_S)))


def update(ctx):
    ctx.route = 'skills update'
    try:
        body = C._body_object(ctx, ('names', 'force', 'check'))
        names = _names(body.get('names'), 'names', MARKET_NAME)
        argv = ['skills', 'update', *names, '--json', '--as-saved']
        if _flag(body, 'check'):
            argv.append('--check')
        if _flag(body, 'force'):
            argv.append('--force')
    except C.BadBody as exc:
        return C._invalid(str(exc))
    return _locked(ctx, 'skills_lock', lambda: _outcome(_run(ctx, *argv, limit=INSTALL_TIMEOUT_S)))


def remove(ctx):
    ctx.route = 'skills remove'
    try:
        body = C._body_object(ctx, ('name', 'harnesses', 'force'))
        name = _one(body, 'name', MARKET_NAME)
        argv = ['skills', 'remove', name, *_harnesses(body), '--yes', '--json', '--as-saved']
        if _flag(body, 'force'):
            argv.append('--force')
    except C.BadBody as exc:
        return C._invalid(str(exc))
    return _locked(ctx, 'skills_lock', lambda: _outcome(_run(ctx, *argv, limit=C.TIMEOUT_S)))


# ------------------------------------------------------------------------------------------ agents

def _repo(ctx, fields):
    """(['--repo', root] or ['--no-project'], error answer) for the run or project a request names, if any."""
    run, project = fields.get('run'), fields.get('project')
    if run is not None and project is not None:
        return None, C._invalid('name a run or a project, not both')
    if run is not None:
        C._name_run(ctx, run)
        repo, error = C._config_run(ctx, run)
        if error and error[0] == 409:   # its repository folder is gone: your own agents still serve the run
            return ['--no-project'], None
        return (None, error) if error else (['--repo', repo], None)
    if project is not None:
        if not isinstance(project, str) or not re.fullmatch(r'[0-9a-f]{8}', project):
            return None, C._invalid('project must be an 8-hex project id')
        ctx.key = project
        root = C._triage_repo(ctx)
        return (None, root) if not isinstance(root, str) else (['--repo', root], None)
    return ['--no-project'], None


def agents(ctx):
    ctx.route = 'agents'
    try:
        params = C._query_params(ctx.query, ('run', 'project'))
    except C.BadBody as exc:
        return C._invalid(str(exc))
    where, error = _repo(ctx, params)
    if error:
        return error
    return C.map_exit(_run(ctx, 'agents', 'list', '--json', '--check', *where, limit=SCAN_TIMEOUT_S))


def _agent_argv(body):
    """(argv, stdin) of a save: `agents create NAME --force ...` replaces the agent at its level with exactly
    the editor's fields (create: true refuses an agent that exists)."""
    name = _one(body, 'name', AGENT_NAME)
    level = body.get('level', 'user')
    if level not in ('user', 'repo'):
        raise C.BadBody('level must be user or repo')
    argv = ['agents', 'create', name, '--level', level]
    if not _flag(body, 'create'):
        argv.append('--force')
    description = body.get('description', '')
    if not isinstance(description, str) or len(description) > MAX_DESCRIPTION or not C._no_control_chars(description):
        raise C.BadBody(f'description must be one line of at most {MAX_DESCRIPTION} characters')
    if description.strip():
        argv.append('--description=' + description.strip())
    for skill in _names(body.get('skills'), 'skills', SKILL_REF, limit=MAX_SKILLS):
        argv.append('--skill=' + skill)
    mode = body.get('mode', 'isolated')
    if mode not in ('isolated', 'additive'):
        raise C.BadBody('mode must be isolated or additive')
    fallback = body.get('fallback', 'refuse')
    if fallback not in ('refuse', 'additive'):
        raise C.BadBody('fallback must be refuse or additive')
    argv += ['--mode', mode, '--fallback', fallback]
    roles = _names(body.get('roles'), 'roles', re.compile('dwarf|qa'), limit=2)
    for role in roles:
        argv += ['--role', role]
    instructions = body.get('instructions', '')
    if not isinstance(instructions, str) or len(instructions) > MAX_INSTRUCTIONS or '\x00' in instructions:
        raise C.BadBody(f'instructions must be text of at most {MAX_INSTRUCTIONS} characters')
    argv += ['--instructions-file', '-', '--json']
    return argv, instructions.encode('utf-8')


def agent_change(ctx):
    raw = ctx.body if isinstance(ctx.body, dict) else None
    ctx.route = 'agents'
    try:
        if raw is None:
            raise C.BadBody('body must be a JSON object')
        action = raw.get('action')
        if action == 'save':
            C._check_fields(raw, ('action', 'name', 'level', 'run', 'project', 'create', 'description', 'skills', 'mode',
                                  'roles', 'fallback', 'instructions'))
            argv, stdin = _agent_argv(raw)
        elif action == 'remove':
            C._check_fields(raw, ('action', 'name', 'level', 'run', 'project'))
            name = _one(raw, 'name', AGENT_NAME)
            level = raw.get('level')
            if level not in ('user', 'repo'):
                raise C.BadBody('level must be user or repo')
            argv, stdin = ['agents', 'remove', name, '--level', level, '--json'], None
        else:
            raise C.BadBody('action must be save or remove')
        if raw.get('level') == 'repo' and raw.get('run') is None and raw.get('project') is None:
            raise C.BadBody('a repository agent needs the run or project whose repository keeps it')
    except C.BadBody as exc:
        return C._invalid(str(exc))
    where, error = _repo(ctx, raw)
    if error:
        return error
    ctx.route = f'agents {action}'
    return _locked(ctx, 'agents_lock', lambda: _agent_outcome(_run(ctx, *argv, *where, limit=SCAN_TIMEOUT_S, stdin=stdin)))


def _agent_outcome(result):
    """map_exit, but a refused save (exit 2) keeps every line the CLI wrote: each error of the agent's check, not
    only the last line; `result` still carries the check the CLI printed on stdout."""
    status, body = C.map_exit(result)
    if result.code == 2 and not result.timed_out and not result.error:
        body = dict(body, detail=C._message(result.stderr) or body.get('detail'))
    return status, body
