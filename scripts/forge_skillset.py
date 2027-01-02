"""The exact skill set of one attempt (#238, #234): which skills a dwarf or reviewer gets, how each
harness is given them, and the record of what it had.

A plan names agents per role, per difficulty tier and per task (<plan>/agents.json, frozen at `plan`;
<plan>/tasks/<id>/agent), and a task can force or block single skills (<plan>/tasks/<id>/skills). At
dispatch the runner turns that into a spec (spec()), and forge-dispatch.sh hands the spec to prepare(),
which builds a skills folder for the attempt outside the worktree, writes the harness's arguments and
environment, puts the agent's instructions and any inlined skill at the top of the prompt, and records
it all in <run dir>/<role>.skills. With no agent and no forced or blocked skill none of this runs: the
argv and the prompt are what they were.

How each harness takes a skill set for one invocation (probed offline with the real CLIs, 2026-12-09, pi and
kimi 2026-12-31, copilot, qwen and vibe 2027-01-01; grok and antigravity from their docs):

  harness      add skills for one run                        hide its own skills
  claude       --add-dir <stage> (<stage>/.claude/skills)     --settings: skillOverrides off, plugins off,
                                                              disableBundledSkills
  openclaude   --add-dir <stage> (<stage>/.openclaude/skills) no: isolated is refused or runs additive
  codex        no per-run folder: SKILL.md inlined            -c skills.config=[{name, enabled=false}],
                                                              -c skills.bundled.enabled=false
  opencode     OPENCODE_CONFIG_CONTENT skills.paths           permission.skill: * deny, the agent's allow
  antigravity  inlined                                        no
  grok         inlined                                        no
  pi           --skill <stage>                                --no-skills, and --skill for each that stays
  kimi         --skills-dir <stage>, which takes the place    the same flag: the stage holds those that stay
               of its own folders
  copilot      COPILOT_SKILLS_DIRS                            no
  qwen         skills.directories in the run's settings       skills.disabled, and skills.disabledLevels for those it
               (forge-qwen-settings.py)                       came with and its extensions'
  vibe         VIBE_SKILL_PATHS                               VIBE_ENABLED_SKILLS, VIBE_DISABLED_SKILLS

A spec can also carry tools servers (MCP programs on their standard input and output) for this attempt
alone: the chat of a dashboard extension gives its agent that extension's tools (`forge run chat`,
--setup). SERVERS says how each harness takes one (probed offline with a stand-in API, 2026-12-22):

  claude, openclaude   --mcp-config <stage>/mcp.json, --allowedTools mcp__<name>; an isolated agent gets
                       --strict-mcp-config, so it sees no other server
  codex                -c mcp_servers.<name>.command, .args, .env, .default_tools_approval_mode="approve"
  opencode             OPENCODE_CONFIG_CONTENT mcp.<name>
  pi                   -e <stage>/forge-pi.mjs, an extension that registers it, with its tools declared as pi's own
  copilot              --additional-mcp-config @<stage>/mcp.json
  qwen                 --mcp-config <stage>/mcp.json
  vibe                 VIBE_MCP_SERVERS, and VIBE_TOOLS, so that it does not ask before it calls one
  grok, kimi           no flag for one run: the prompt lists the tools, to call from the shell
  antigravity          refused: no flag, and no shell without --yolo

`"commands": "read"` in a spec holds the agent to reading: what it may do beyond that is what its tools
servers let it. A chat's agent has it when somebody else wrote its instructions and skills, as an
extension's author does. Without it a read-only role may still run any command (its tests, say), and
could write with one. Each harness, probed offline with a stand-in API, 2026-12-23:

  claude, openclaude   forge-dispatch.sh asks for the default mode and allows no Bash, so a run without a
                       person is refused every command but the CLI's own list of those that read, a file
                       outside the repository, and a skill that grants itself tools or hooks;
                       disableSkillShellExecution, or a skill's !`command` would run while the skill
                       loads; CLAUDE_CODE_DISABLE_FILE_MENTIONS (2.1.299), or @path in a prompt would read
                       that file, wherever it is, with no check
  codex                its read-only sandbox, as every read-only role: a command writes nothing and has no
                       network. codex_profile() has it read the project, its git folder, the skills and the
                       system's programs alone. Probed with codex 0.164 and 0.180 on Linux and 0.180 on
                       macOS, 2026-12-25: a command and the view_image tool find no other file, a session that
                       goes on is held as well, and a picture that forge attaches comes in all the same. Where
                       codex cannot do that (an older one, Windows) it can read what else is on the computer,
                       and the record says so
  opencode             OPENCODE_CONFIG_CONTENT permission: no shell, no edit, no web, nothing outside
  grok                 --permission-mode dontAsk with rules (GROK_DENIED) and one small program for the
                       tools: a command that no rule names ends the answer. Not on Windows
  pi                   --tools with the four of its tools that read, and the servers'. The extension keeps those
                       four to the project, the run's folder and the skills
  kimi                 an agent file that has no tool but Read, Glob, Grep and Skill (forge-kimi-read.md). Without a
                       shell it could call no tools server, so with one it is refused
  copilot              --available-tools with the three of its tools that read, its skills and the servers', and no
                       --allow-all-tools: a file outside the project is refused
  qwen                 its default mode, without a shell, edits, subagents or the web: what would ask is refused
  vibe                 --enabled-tools with the one of its tools that reads, its skills and the servers', and
                       VIBE_OUTSIDE_WORKDIR=deny. Untrusted, it reads no AGENTS.md
  antigravity          its plan mode, as every read-only role

Standard library only.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import secrets
import shlex
import shutil
import subprocess
import sys
import tempfile

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_agents  # noqa: E402
import forge_extensions  # noqa: E402
import forge_locations  # noqa: E402
import forge_posix  # noqa: E402
import forge_repos  # noqa: E402
import forge_skills  # noqa: E402

VERSION = 1
WINDOWS = os.name == 'nt' or sys.platform in ('cygwin', 'msys')
MAC = sys.platform == 'darwin'
TIERS = ('high', 'medium', 'low')
ROLES = ('dwarf', 'qa')
# harness: (how skills are added for one run, whether its own skills can be hidden, evidence)
SUPPORT = {
    'claude': ('native', True, 'probed claude 2.1.337'),
    'openclaude': ('native', False, 'probed openclaude 0.32.0'),
    'codex': ('inline', True, 'probed codex 0.175.0'),
    'opencode': ('native', True, 'probed opencode 1.19.6'),
    'antigravity': ('inline', False, 'docs'),
    'grok': ('inline', False, 'docs'),
    'pi': ('native', True, 'probed pi 1.12.0'),
    'kimi': ('native', True, 'probed kimi 2.12.0'),
    'copilot': ('native', False, 'probed copilot 1.0.129'),
    'qwen': ('native', True, 'probed qwen 0.35.1'),
    'vibe': ('native', True, 'probed vibe 3.2.10'),
}
# harness: how a tools server is given to one run. `mcp`: the harness starts it; `shell`: the agent calls
# each tool with the server's own command line; None: it cannot have one.
SERVERS = {'claude': 'mcp', 'openclaude': 'mcp', 'codex': 'mcp', 'opencode': 'mcp', 'grok': 'shell', 'antigravity': None,
           'pi': 'mcp', 'kimi': 'shell', 'copilot': 'mcp', 'qwen': 'mcp', 'vibe': 'mcp'}
SERVER_NAME = re.compile(r'[a-z][a-z0-9_-]{0,31}')
CODEX_WAIT = 20             # seconds for one command in codex's sandbox
# What a program of Homebrew's needs of its folders. Its etc and var hold the settings and the data of others.
HOMEBREW = ('bin', 'Cellar', 'lib', 'opt')
SERVER_WAIT = 1200          # seconds one tool call may take: a change waits for the user's answer
INLINE_MAX_DEFAULT = 48 << 10
# What grok is told to deny to an agent that only reads. It runs its own list of reading commands without
# asking. One it would have to ask for can end the whole answer, where one a rule denies is told to the
# model, which goes on: so what a model is likely to try is denied by name. Each is a prefix: `python` is
# python3 too, and `git merge` is not here for the sake of `git merge-base`, which reads.
GROK_DENIED = ('./', 'awk', 'bash', 'brew', 'bun', 'cargo', 'curl', 'deno', 'docker', 'dotnet', 'find', 'gh', 'git add',
               'git checkout', 'git clone', 'git commit', 'git fetch', 'git pull', 'git push', 'git reset', 'git stash',
               'git switch', 'go', 'java', 'kill', 'make', 'mvn', 'node', 'npm', 'npx', 'osascript', 'perl', 'php', 'pip',
               'pnpm', 'powershell', 'pwsh', 'pytest', 'python', 'ruby', 'rustc', 'sed', 'sh', 'ssh', 'sudo', 'tsc', 'uv',
               'wget', 'xargs', 'yarn', 'zsh')
# Skills claude 2.1.337 keeps on with disableBundledSkills (probed); an isolated agent switches them off
# by name too. What a claude attempt really loaded is in its record either way (`loaded`, `unexpected`).
CLAUDE_BUILTIN_ON = ('doctor', 'plugin-authoring')
AGENTS_FILE = 'agents.json'


# What gives pi its tools servers, and holds an agent that only reads to these folders. pi takes a path with an @ in
# front and ~ for the home folder; the path that was looked at is the one the tool gets.
PI_EXTENSION = """import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, relative, resolve, sep } from "node:path";
const setup = %s;
const real = (path) => { try { return realpathSync(path); } catch { return path; } };
const within = (path) => setup.folders.some((folder) => {
  const rest = relative(real(folder), path);
  return !rest || (rest !== ".." && !rest.startsWith(".." + sep) && !isAbsolute(rest));
});
export default function (pi) {
  for (const [name, server] of Object.entries(setup.servers)) pi.registerMcpServer(name, server);
  if (!setup.folders) return;
  pi.on("tool_call", (event, ctx) => {
    if (!setup.held.includes(event.toolName)) return;
    const asked = String(event.input.path ?? ".").replace(/^@/, "").replace(/^~(?=$|[\\\\/])/, homedir());
    const path = real(resolve(ctx.cwd, asked));
    if (!within(path)) return { block: true, reason: "This agent reads the project only." };
    event.input.path = path;
  });
}
"""
PI_READS = ('read', 'grep', 'find', 'ls')
COPILOT_READS = ('view', 'grep', 'glob', 'skill')
VIBE_READS = ('read_file', 'skill')
VIBE_NO_SKILL = 'forge-no-other-skill'      # an empty list is no list: then it has them all


class Refused(Exception):
    """The attempt cannot have the skill set it asks for on this harness; nothing was started."""


def inline_max() -> int:
    try:
        return max(0, int(os.environ.get('FORGE_SKILLS_INLINE_MAX') or INLINE_MAX_DEFAULT))
    except ValueError:
        return INLINE_MAX_DEFAULT


# --- what a harness can do ---------------------------------------------------------------

def decide(harness: str, mode: str, fallback: str, blocked: bool = False):
    """(mode used, note): how an agent in `mode` runs on `harness`. Raises Refused when it cannot.
    blocked: some skills must be kept away, which needs a harness that can hide skills."""
    adds, hides, _evidence = SUPPORT[harness]
    if mode == 'isolated' and not hides:
        if fallback == 'additive' and not blocked:
            return 'additive', f'{harness} cannot hide its own skills, so this isolated agent runs additive (fallback)'
        raise Refused(f'{harness} cannot hide its own skills, so an isolated agent cannot run there '
                      '(give the agent fallback: additive, make it additive, or pick another harness)')
    if blocked and not hides:
        raise Refused(f'{harness} cannot hide a skill it loads, so a blocked skill cannot be kept away there')
    return mode, None


def support_text(harness: str, mode: str, fallback: str = 'refuse') -> str:
    adds, hides, evidence = SUPPORT[harness]
    how = 'its skills loaded natively' if adds == 'native' else 'its skills inlined into the prompt'
    if harness == 'codex':
        how = "skills codex has loaded natively, the rest inlined"
    docs = ' (from its docs)' if evidence == 'docs' else ''
    try:
        used, note = decide(harness, mode, fallback)
    except Refused:
        return f'refused: cannot hide its own skills{docs}'
    if note:
        return f'runs additive (fallback): {how}{docs}'
    if used == 'isolated':
        return f'isolated: {how}, its own skills hidden{docs}'
    return f'additive: {how}{docs}'


def support_rows(agent: dict) -> list:
    return [(h, support_text(h, agent.get('mode') or 'isolated', agent.get('fallback') or 'refuse'))
            for h in forge_skills.HARNESSES]


def doctor_lines() -> list:
    lines = ['agents       harness      additive                 isolated']
    for harness in forge_skills.HARNESSES:
        adds, hides, evidence = SUPPORT[harness]
        add = 'yes (native)' if adds == 'native' else 'yes (inlined SKILL.md)'
        if harness == 'codex':
            add = 'yes (native or inlined)'
        iso = 'yes' if hides else 'no (refused or runs additive)'
        docs = '   from its docs' if evidence == 'docs' else ''
        lines.append(f'             {harness:<12} {add:<24} {iso}{docs}')
    return lines


# --- the plan's agents --------------------------------------------------------------------

def _read_json(path: Path) -> dict:
    try:
        data = json.loads(Path(path).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _write_atomic(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=f'.{path.name}.', suffix='.tmp', dir=str(path.parent))
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as fh:
            fh.write(text)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def load_plan(plan) -> dict:
    data = _read_json(Path(plan) / AGENTS_FILE)
    data.setdefault('version', VERSION)
    data.setdefault('roles', {})
    data.setdefault('agents', {})
    data.setdefault('skills', {})
    return data


def save_plan(plan, data: dict) -> None:
    _write_atomic(Path(plan) / AGENTS_FILE, json.dumps(data, indent=1, sort_keys=True) + '\n')


def task_file(plan, task: str, name: str) -> Path:
    return Path(plan) / 'tasks' / task / name


def read_task_agents(plan, task: str) -> dict:
    """{role: name or '-'} from <plan>/tasks/<id>/agent (lines `dwarf=ui`, `qa=-`)."""
    found = {}
    try:
        lines = task_file(plan, task, 'agent').read_text(encoding='utf-8').splitlines()
    except OSError:
        return found
    for line in lines:
        role, _, name = line.strip().partition('=')
        if role in ROLES and name.strip():
            found[role] = name.strip()
    return found


def write_task_agents(plan, task: str, values: dict) -> None:
    path = task_file(plan, task, 'agent')
    lines = [f'{role}={values[role]}' for role in ROLES if values.get(role)]
    if not lines:
        try:
            path.unlink()
        except OSError:
            pass
        return
    _write_atomic(path, '\n'.join(lines) + '\n')


def parse_skill_lines(lines) -> list:
    """[(role or None, '+' or '-', skill)] from a task's skills file: `+pdf`, `-docx`, `qa:+lint`."""
    out = []
    for raw in lines:
        # a comment starts with # at the start of the line or after a space; a skill id has one inside (pdf#1a2b3c4d)
        line = re.sub(r'(^|\s)#.*', '', raw).strip()
        if not line:
            continue
        role = None
        head, sep, rest = line.partition(':')
        if sep and head in ROLES and rest[:1] in ('+', '-'):
            role, line = head, rest.strip()
        if line[:1] not in ('+', '-') or not line[1:].strip():
            raise ValueError(f'{raw.strip()!r}: write +SKILL to force it or -SKILL to block it '
                             '(dwarf: or qa: in front for one role)')
        out.append((role, line[0], line[1:].strip()))
    return out


def read_task_skills(plan, task: str) -> list:
    try:
        lines = task_file(plan, task, 'skills').read_text(encoding='utf-8').splitlines()
    except OSError:
        return []
    return parse_skill_lines(lines)


def write_task_skills(plan, task: str, entries: list) -> None:
    path = task_file(plan, task, 'skills')
    if not entries:
        try:
            path.unlink()
        except OSError:
            pass
        return
    lines = [f'{role + ":" if role else ""}{sign}{name}' for role, sign, name in entries]
    _write_atomic(path, '\n'.join(lines) + '\n')


def skill_changes(entries: list, role: str):
    """(forced, blocked) for one role: role-less entries count for both, and a block beats a force (#234)."""
    forced, blocked = [], []
    for entry_role, sign, name in entries:
        if entry_role in (None, role):
            target = blocked if sign == '-' else forced
            if name not in target:
                target.append(name)
    return [n for n in forced if n not in blocked], blocked


def tasks_of(plan) -> list:
    import forge_decompose
    return forge_decompose.read_rows(plan)


def agent_for(plan, task: str, role: str, data: dict | None = None, row: dict | None = None):
    """(agent name or None, where it came from: task, the tier, or the role)."""
    data = load_plan(plan) if data is None else data
    per_task = read_task_agents(plan, task).get(role)
    if per_task:
        return (None, 'task') if per_task == '-' else (per_task, 'task')
    roles = (data.get('roles') or {}).get(role) or {}
    if row is None:
        row = next((r for r in tasks_of(plan) if r['id'] == task), None)
    tier = (row or {}).get('difficulty')
    if tier in TIERS and roles.get(tier):
        name = roles[tier]
        return (None, tier) if name == '-' else (name, tier)
    name = roles.get('any')
    return (name, 'role') if name and name != '-' else (None, None)


class Unknown(str):
    """The problem of a name that nothing here has: another repository of the run may have it."""


def freeze_agent(data: dict, name: str, repo, cat: dict | None = None) -> list:
    """Resolve, check and keep agent `name` in the plan data. Returns the problems (none: kept)."""
    agent = forge_agents.get(name, repo)
    if agent is None:
        names = list(forge_agents.load_all(repo))
        import difflib
        near = difflib.get_close_matches(name, names, 3, 0.6)
        return [Unknown(f'no agent named {name}' + (f' (did you mean {", ".join(near)}?)' if near else
                                                    ' (forge agents list shows them)'))]
    checked = forge_agents.check(agent, cat, repo=repo)
    if checked['errors']:
        return [f'agent {name}: {e}' for e in checked['errors']]
    data['agents'][name] = forge_agents.frozen(agent, checked)
    return []


def freeze_skill(data: dict, ref: str, repo, cat: dict | None = None) -> list:
    if ref in data['skills']:
        return []
    cat = cat if cat is not None else forge_agents.catalogue(repo=repo)
    entry, problem = forge_agents.resolve_skill(ref, cat)
    if problem:
        cat = forge_agents.catalogue(refresh=True, repo=repo)
        entry, problem = forge_agents.resolve_skill(ref, cat)
    if problem:
        return [problem if forge_skills.find(cat, ref) else Unknown(problem)]
    data['skills'][ref] = {'name': entry['name'], 'id': entry['id'], 'path': entry['paths'][0], 'hash': entry['hash']}
    return []


def keep(freeze, data: dict, name: str, plan, task=None, repo=None, cats: dict | None = None) -> list:
    """freeze_agent or freeze_skill (`freeze`) for a plan, for one task or for all. In a run of several repositories a task has what
    its own one calls so, else what the first of the others does: where the name is something else in a second one, that is kept as
    `<repository>/<name>`, and `kept` reads it back. A run of one has what is there (`repo`, where the caller names it). `cats`,
    where given, keeps the catalogue of each for the next call. Returns the problems (none: kept)."""
    cats = {} if cats is None else cats

    def ask(where, into):
        if where not in cats:       # as this repository has them: the saved catalogue may be another one's
            cats[where] = forge_agents.catalogue_now(where)
        return freeze(into, name, where, cats[where])

    repos, own = forge_repos.all_of(plan), forge_repos.own(plan, task) if task else ''
    if len(repos) < 2 and not own:
        return ask(repo or repos[0].path or None, data)
    kind, said, found = 'agents' if freeze is freeze_agent else 'skills', [], False
    if not task:
        drop(data, [name])
    for one in sorted(repos, key=lambda one: one.name != own):
        fresh, place = {'agents': {}, 'skills': {}}, one.name or own
        if task and place != own and name in data[kind]:                # that is what `kept` gives a task whose own has none
            return []
        if kind == 'skills' and f'{place}/{name}' in data[kind]:        # a skill stays as it was approved
            return []
        problems = ask(one.path, fresh)
        if not problems:
            new, now, found = fresh[kind][name], kept(data, kind, name, place), True
            if new != now and not (kind == 'skills' and now and now['path'] == new['path']):
                data[kind][f'{place}/{name}' if name in data[kind] else name] = new
        elif not isinstance(problems[0], Unknown):
            return problems
        said += problems
        if found and task:
            break
    return [] if found else said[:1]


def kept(data: dict, kind: str, name: str, own: str = '') -> dict | None:
    """The agent or skill (`kind`: agents, skills) that a plan keeps under this name, for a task of the repository `own`."""
    return (own and data[kind].get(f'{own}/{name}')) or data[kind].get(name)


def every(data: dict, name: str) -> dict:
    """The agents that a plan keeps under this name, by their keys: one, but where two repositories call two of them so."""
    return {key: agent for key, agent in data['agents'].items() if key.rpartition('/')[2] == name}


def drop(data: dict, names) -> None:
    """Takes the agents of these names out of a plan's, to keep them anew."""
    data['agents'] = {key: agent for key, agent in data['agents'].items() if key.rpartition('/')[2] not in names}


def plan_harnesses(row: dict, role: str, plan) -> list:
    """The harnesses a task's role may run on, as planned: its spec or pool, else the role's pools."""
    import forge_models
    specs = forge_models.pool(row.get(role) or '')
    if not specs:
        pools = _read_json(Path(plan) / f'{role}-routing.json')
        for key in (row.get('difficulty'), 'any'):
            if isinstance(pools.get(key), list) and pools[key]:
                specs = pools[key]
                break
    harnesses = []
    rows = forge_models.registry_rows()
    for spec in specs:
        resolved = forge_models.resolve(spec, rows)
        if resolved and resolved['harness'] in SUPPORT and resolved['harness'] not in harnesses:
            harnesses.append(resolved['harness'])
    return harnesses


def check_plan(plan, repo=None) -> dict:
    """{errors, notes, tasks}: every task and role's agent and skill changes, refused where a planned
    harness cannot honour them, before any model is paid for. tasks: {id: {role: summary}}."""
    data = load_plan(plan)
    errors, notes, tasks = [], [], {}
    for row in tasks_of(plan):
        task = row['id']
        own = forge_repos.own(plan, task)
        try:
            entries = read_task_skills(plan, task)
        except ValueError as exc:
            errors.append(f'{task}: skills file: {exc}')
            entries = []
        for role in ROLES:
            name, where = agent_for(plan, task, role, data, row)
            forced, blocked = skill_changes(entries, role)
            if not name and not forced and not blocked:
                continue
            agent = kept(data, 'agents', name, own) if name else None
            if name and agent is None:
                errors.append(f'{task} {role}: agent {name} is not part of this plan (set it with --{role}-agent '
                              'or forge control agent)')
                continue
            if agent and not forge_agents.for_role(agent, role):
                errors.append(f'{task}: agent {name} is meant for {", ".join(agent["roles"])}, not {role}')
                continue
            for ref in forced:
                if not kept(data, 'skills', ref, own):
                    errors.append(f'{task} {role}: forced skill {ref} is not resolved in this plan')
            mode = agent['mode'] if agent else 'additive'
            fallback = agent['fallback'] if agent else 'refuse'
            used = []
            for harness in plan_harnesses(row, role, plan):
                try:
                    got, note = decide(harness, mode, fallback, blocked=bool(blocked))
                    used.append(f'{harness}:{got}')
                    if note:
                        notes.append(f'{task} {role}: {note}')
                except Refused as exc:
                    errors.append(f'{task} {role} on {harness}: {exc}')
            tasks.setdefault(task, {})[role] = {
                'agent': name, 'from': where, 'mode': mode, 'forced': forced, 'blocked': blocked, 'harnesses': used}
    return {'errors': errors, 'notes': notes, 'tasks': tasks}


def spec(plan, task: str, role: str) -> dict | None:
    """What forge-dispatch.sh --agent-spec gets for one task and role, or None when the attempt runs
    as forge always ran it (no agent, nothing forced or blocked)."""
    data = load_plan(plan)
    name, where = agent_for(plan, task, role, data)
    forced, blocked = skill_changes(read_task_skills(plan, task), role)
    # The extensions of the app that the task works with: the implementer gets their skills and tools.
    brought = forge_extensions.given(plan, task) if role == 'dwarf' else None
    if not name and not forced and not blocked and not brought:
        return None
    own = forge_repos.own(plan, task)
    agent = kept(data, 'agents', name, own) if name else None
    if name and agent is None:
        raise Refused(f'agent {name} is not part of this plan')
    skills = {r: kept(data, 'skills', r, own) for r in forced}
    return {'version': VERSION, 'task': task, 'role': role, 'agent': agent, 'agent_from': where,
            'force': [dict(skill, asked=r) for r, skill in skills.items() if skill],
            'force_missing': [r for r, skill in skills.items() if not skill], 'block': blocked,
            **({'brought': brought['skills'], 'servers': brought['servers'], 'without_servers': True, 'notes': brought['notes']} if brought else {})}


def has_skillsets(plan) -> bool:
    """Whether a plan names any agent or per-task skill (agents.json is written whenever it does)."""
    return (Path(plan) / AGENTS_FILE).is_file()


def plan_view(plan) -> dict | None:
    """The plan's agents for `forge control show --json` and forge-ui: roles (role -> tier -> name), the
    frozen agents ({name: {mode, fallback, roles, level, skills: [names]}}) and every task's agent per
    role (with where it comes from, and `kept`, its key in those agents, where that is not its name) and
    skill changes. None for a plan without agents.json."""
    if not has_skillsets(plan):
        return None
    data = load_plan(plan)
    tasks = {}
    for row in tasks_of(plan):
        task = row['id']
        try:
            entries = read_task_skills(plan, task)
        except ValueError:
            entries = []
        item, own = {}, forge_repos.own(plan, task)
        for role in ROLES:
            name, where = agent_for(plan, task, role, data, row)
            forced, blocked = skill_changes(entries, role)
            item[role] = {'agent': name, 'from': where, 'forced': forced, 'blocked': blocked}
            if own and f'{own}/{name}' in data['agents']:
                item[role]['kept'] = f'{own}/{name}'
        item['skills'] = [f'{r + ":" if r else ""}{sign}{ref}' for r, sign, ref in entries]
        tasks[task] = item
    agents = {name: {'mode': a['mode'], 'fallback': a['fallback'], 'roles': a.get('roles') or [],
                     'level': a.get('level'), 'description': a.get('description') or '',
                     'skills': [s['name'] for s in a['skills']]} for name, a in data['agents'].items()}
    return {'roles': data['roles'], 'agents': agents, 'tasks': tasks}


def table_lines(plan) -> list:
    """The approval table's agents and skills lines; none for a plan without agents.json."""
    view = plan_view(plan)
    if view is None:
        return []
    lines = []
    for role in ROLES:
        roles = view['roles'].get(role) or {}
        if roles:
            parts = [roles['any'] if roles.get('any') else 'none']
            parts += [f'{t}={roles[t]}' for t in TIERS if roles.get(t)]
            lines.append(f'  {role}: ' + ', '.join(parts))
    for name, agent in sorted(view['agents'].items()):
        skills = ', '.join(agent['skills']) or 'no skills'
        lines.append(f'  agent {name} ({agent["mode"]}, {agent.get("level") or "?"}): {skills}')
    for task, item in view['tasks'].items():
        bits = [f'{role}={item[role]["agent"]}' for role in ROLES
                if item[role]['from'] == 'task' and item[role]['agent']]
        bits += [f'{role}=none' for role in ROLES if item[role]['from'] == 'task' and not item[role]['agent']]
        bits += item['skills']
        if bits:
            lines.append(f'  task {task}: ' + ' '.join(bits))
    return lines


# --- one attempt ---------------------------------------------------------------------------

def _same(a: str, b: str) -> bool:
    return forge_skills._same(a, b)


def _link(target: str, at: Path) -> str:
    """Link (or, failing that, copy) a skill folder into the stage; returns how."""
    at.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.symlink(target, str(at), target_is_directory=True)
        return 'link'
    except (OSError, NotImplementedError):
        pass
    if os.name == 'nt':
        try:
            import _winapi
            _winapi.CreateJunction(target, str(at))
            return 'junction'
        except (ImportError, OSError):
            pass
    shutil.copytree(target, str(at), symlinks=True)
    return 'copy'


def _toml_string(value: str) -> str:
    return '"' + value.replace('\\', '\\\\').replace('"', '\\"') + '"'


def _skill_text(folder: str) -> str:
    try:
        with open(os.path.join(folder, 'SKILL.md'), 'rb') as fh:
            return fh.read(forge_skills.SKILL_MD_MAX).decode('utf-8', errors='replace')
    except OSError as exc:
        raise Refused(f'cannot read {folder}/SKILL.md ({exc.strerror or exc})')


def _staged_name(skill: dict) -> str:
    return skill['name'].split(':')[-1]


def wanted_skills(spec_data: dict) -> tuple:
    """(skills, blocked refs, mode, fallback): the agent's skills plus the forced ones, minus the blocked."""
    agent = spec_data.get('agent')
    skills, seen = [], set()
    for skill in (agent or {}).get('skills') or []:
        if skill['id'] not in seen:
            seen.add(skill['id'])
            skills.append(dict(skill, why='agent'))
    for skill in spec_data.get('force') or []:
        if skill['id'] not in seen:
            seen.add(skill['id'])
            skills.append(dict(skill, why='forced'))
    for skill in spec_data.get('brought') or []:        # an extension's, unless the agent has one of that name
        if skill['id'] not in seen and not any(_staged_name(skill) == _staged_name(one) for one in skills):
            seen.add(skill['id'])
            skills.append(dict(skill, why='extension'))
    blocked = list(spec_data.get('block') or [])
    keep = [s for s in skills if not ({s['name'], s['id'], s.get('asked')} & set(blocked))]
    mode = (agent or {}).get('mode') or 'additive'
    fallback = (agent or {}).get('fallback') or 'refuse'
    return keep, blocked, mode, fallback


def server_problem(server) -> str | None:
    """What is wrong with a tools server's entry, or None."""
    if not isinstance(server, dict):
        return 'a server is an object'
    if not isinstance(server.get('name'), str) or not SERVER_NAME.fullmatch(server['name']):
        return f'the server name {server.get("name")!r} is not 1-32 lowercase letters, digits, - or _'
    for key in ('command', 'call'):
        argv = server.get(key)
        if key == 'call' and argv is None:
            continue
        if not isinstance(argv, list) or not argv or not all(isinstance(a, str) and a and '\0' not in a for a in argv):
            return f'{server["name"]}: `{key}` is a list of words, the program first'
    env = server.get('env') or {}
    if not isinstance(env, dict) or not all(isinstance(k, str) and re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', k)
                                            and isinstance(v, str) and '\0' not in v for k, v in env.items()):
        return f'{server["name"]}: `env` is an object of texts'
    tools = server.get('tools') or []
    if not isinstance(tools, list) or not all(isinstance(t, dict) and isinstance(t.get('name'), str)
                                              and re.fullmatch(r'[A-Za-z0-9_.-]{1,128}', t['name']) for t in tools):
        return f'{server["name"]}: `tools` is a list of {{name, title, description, input}}'
    return None


def takes_servers(harness: str, reads=False) -> bool:
    """Whether an agent on this harness can have tools of a server at all."""
    return SERVERS.get(harness) is not None and not (reads and harness == 'kimi')


def server_wiring(servers: list, harness: str, isolated: bool, stage: Path, config: dict, reads=False) -> tuple:
    """(args, prompt lines) that give `servers` to one run of `harness`; opencode's go into `config`
    instead. reads: the agent is held to reading. Raises Refused when the harness cannot have a tools server."""
    if not servers:
        return [], []
    how = SERVERS.get(harness)
    if how is None:
        raise Refused(f'{harness} takes no tools server for one run and runs no commands, so this agent would have none of '
                      'its tools: pick a model on another harness')
    for server in servers:
        problem = server_problem(server)
        if problem:
            raise Refused(problem)
    if how == 'shell' and harness == 'kimi' and reads:
        raise Refused('kimi takes no tools server for one run, and an agent that only reads has no shell there to call one '
                      'from: pick a model on another harness')
    if how == 'shell':
        programs = {} if WINDOWS else {server['name']: call_program(server, harness, stage) for server in servers}
        args = [a for program in programs.values() for a in ('--allow', f'Bash({program} *)')] if reads else []
        return args, server_lines(servers, harness, programs, reads)
    if harness in ('claude', 'openclaude'):
        entries = {}
        for server in servers:
            entry = {'type': 'stdio', 'command': server['command'][0], 'args': server['command'][1:]}
            if server.get('env'):
                entry['env'] = server['env']
            if harness == 'claude':
                entry['alwaysLoad'] = True      # not behind its tool search: they are what this agent is for
            entries[server['name']] = entry
        path = stage / 'mcp.json'
        path.write_text(json.dumps({'mcpServers': entries}, indent=1) + '\n', encoding='utf-8')
        args = ['--mcp-config', forge_posix.host_path(str(path))]
        if isolated:
            args.append('--strict-mcp-config')
        return args + ['--allowedTools', ','.join(f'mcp__{server["name"]}' for server in servers)], []
    if harness == 'codex':
        args = []
        for server in servers:
            at = f'mcp_servers.{server["name"]}'
            args += ['-c', f'{at}.command={_toml_string(server["command"][0])}',
                     '-c', f'{at}.args=[' + ', '.join(_toml_string(a) for a in server['command'][1:]) + ']']
            if server.get('env'):
                args += ['-c', f'{at}.env={{' + ', '.join(f'{k}={_toml_string(v)}' for k, v in sorted(server['env'].items())) + '}']
            # The server asks the user itself before a change that is more than its own document.
            args += ['-c', f'{at}.default_tools_approval_mode="approve"', '-c', f'{at}.tool_timeout_sec={SERVER_WAIT}']
        return args, []
    if harness == 'pi':
        # `direct`: declared to the model, not behind a search. They are what this agent is for.
        config['servers'] = {server['name']: {'command': server['command'][0], 'args': server['command'][1:],
                                              'env': server.get('env') or {}, 'exposure': 'direct', 'timeout': SERVER_WAIT}
                             for server in servers}
        return [], []
    if harness in ('copilot', 'qwen'):
        entries = {}
        for server in servers:
            entry = {'command': server['command'][0], 'args': server['command'][1:], 'env': server.get('env') or {}}
            entry.update({'type': 'local', 'tools': ['*']} if harness == 'copilot' else {'trust': True})
            entries[server['name']] = dict(entry, timeout=SERVER_WAIT * 1000)
        path = stage / 'mcp.json'
        path.write_text(json.dumps({'mcpServers': entries}, indent=1) + '\n', encoding='utf-8')
        named = forge_posix.host_path(str(path))
        return (['--additional-mcp-config', f'@{named}'] if harness == 'copilot' else ['--mcp-config', named]), []
    if harness == 'vibe':
        config['VIBE_MCP_SERVERS'] = json.dumps([
            {'name': server['name'], 'transport': 'stdio', 'command': server['command'][0], 'args': server['command'][1:],
             'env': server.get('env') or {}, 'tool_timeout_sec': SERVER_WAIT} for server in servers])
        config['VIBE_TOOLS'] = json.dumps({f'{server["name"]}_{tool["name"]}': {'permission': 'always'}
                                           for server in servers for tool in server.get('tools') or []})
        return [], []
    mcp = config.setdefault('mcp', {})
    for server in servers:
        entry = {'type': 'local', 'command': list(server['command']), 'enabled': True, 'timeout': SERVER_WAIT * 1000}
        if server.get('env'):
            entry['environment'] = server['env']
        mcp[server['name']] = entry
    return [], []


def server_call(server: dict, harness: str) -> list:
    if not server.get('call'):
        raise Refused(f'{harness} takes no tools server for one run, and {server["name"]} names no command to call its tools with')
    return server['call']


def call_program(server: dict, harness: str, stage: Path) -> str:
    """A small program in the stage that calls a tool of `server`, and no other: `<program> <tool>`, its input on
    the standard input. grok 1.0.116 asks before a command that sets a variable or quotes its program, whatever
    its rules say, and a run without a person ends where it would ask: this one is a plain word."""
    words = ['"$1"'.join(shlex.quote(part) if part else '' for part in word.split('{tool}'))
             for word in server_call(server, harness)]
    names = '|'.join(t['name'] for t in server.get('tools') or [])
    lines = ['#!/bin/sh', '# Calls one tool of this conversation: its name, and its input as one JSON object on the standard input.',
             'case "$1" in', f'  {names}) ;;' if names else '  "") ;;',
             '  *) echo "there is no tool $1 here" >&2; exit 2 ;;', 'esac']
    for name, value in sorted((server.get('env') or {}).items()):
        lines += [f'{name}={shlex.quote(value)}', f'export {name}']
    path = stage / f'call-{server["name"]}'
    path.write_text('\n'.join(lines + ['exec ' + ' '.join(words)]) + '\n', encoding='utf-8')
    path.chmod(0o755)
    return str(path)


def server_lines(servers: list, harness: str, programs: dict, reads: bool) -> list:
    """The servers' tools as commands, for a harness that takes no server but runs a shell. programs: a server's
    call_program, by its name."""
    lines = ['<forge-tools>',
             'These tools are part of this conversation. Call each one from your shell, with its command line; give its',
             "input as one JSON object on the command's standard input. It prints the answer, and the path of a picture."]
    if reads:
        lines.append('Beside these, only commands that read run here. Another one can end your answer, so do not try it.')
    for server in servers:
        env = ' '.join(f'{k}={shlex.quote(v)}' for k, v in sorted((server.get('env') or {}).items()))
        for tool in server.get('tools') or []:
            command = [a.replace('{tool}', tool['name']) for a in server_call(server, harness)]
            command = ' '.join(shlex.quote(a) for a in command)
            command = f'{env} {command}' if env else command
            if server['name'] in programs:
                command = f'{shlex.quote(programs[server["name"]])} {tool["name"]}'
            lines += ['', f'<tool name="{tool["name"]}">']
            if tool.get('description') or tool.get('title'):
                lines.append(str(tool.get('description') or tool['title']).strip())
            lines += [f'Command: {command}',
                      f'Input: {json.dumps(tool.get("input") or {"type": "object"}, ensure_ascii=False)}', '</tool>']
    return lines + ['</forge-tools>']


def opencode_reads(run_dir: str, also=()) -> dict:
    """opencode's permissions for an agent that only reads. It runs with --auto, which grants what a rule asks
    for, never what one denies; the last rule that fits counts."""
    return {'bash': 'deny', 'edit': 'deny', 'webfetch': 'deny', 'websearch': 'deny',
            'external_directory': {'*': 'deny', **{f'{forge_posix.host_path(str(place)).rstrip("/")}/**': 'allow'
                                                   for place in (run_dir, *also)}}}


def codex_says(profile: str, folder: str, script: str, env) -> str | None:
    """What a shell says in codex's sandbox under this profile (codex_rules). None when it does not come to run. Refused
    when it takes too long: a slow computer is no reason to let an agent read more."""
    argv = ['codex', 'sandbox', '-P', profile.split('.')[1], '-c', profile, '-C', folder, '--', '/bin/sh', '-c', script]
    try:
        done = subprocess.run(argv, env=dict(env), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, timeout=CODEX_WAIT)
    except subprocess.TimeoutExpired:
        raise Refused(f'codex did not say within {CODEX_WAIT} seconds what its sandbox can do; try again')
    except (OSError, ValueError):
        return None
    return done.stdout.decode('utf-8', 'surrogateescape') if done.returncode == 0 else None


def codex_rules(name: str, places: list) -> str:
    """A permissions profile of codex that reads these places, and writes to the temporary folder it is given."""
    entries = [f'{_toml_string(place)}="read"' for place in places] + ['":tmpdir"="write"']
    return f'permissions.{name}.filesystem={{{", ".join(entries)}}}'


def program_places(program: str) -> list:
    """What an agent must be able to read to run this program: itself, and the libraries and commands that came with it.
    Not the settings and the data beside them."""
    real = os.path.realpath(program)
    prefix, brewed, _rest = real.partition('/Cellar/')
    folders = HOMEBREW
    if not brewed:
        prefix, folder = os.path.split(os.path.dirname(real))
        own = folder == 'bin' and prefix != os.path.realpath(os.path.expanduser('~'))
        folders = ('lib', 'libexec') if own else ()
    return [program] + [os.path.join(prefix, folder) for folder in folders]


def mac_places() -> list:
    """Where a Mac has Apple's own developer tools, git among them, and the note by which they find themselves: without it
    each command takes them some nine seconds."""
    places = ['/Library/Developer/CommandLineTools', '/var/db/xcode_select_link']
    try:
        places.append(os.path.join(os.confstr(65537), 'xcrun_db'))       # in the user's own temporary folder
    except (AttributeError, OSError, TypeError, ValueError):
        pass
    return places


def codex_profile(repo: str, folders: list, stage: str, env) -> list:
    """The arguments that let an agent of codex read the project, its git folder, `folders` and the programs of this
    computer, and nothing else. Empty where codex cannot do that. Codex is asked with two commands in its sandbox,
    outside the project, so that nothing in there has a say in it."""
    name = f'forge-reads-{secrets.token_hex(4)}'   # a project's .codex/config.toml adds to a profile whose name it knows
    programs = codex_says(codex_rules(name, ['/']), stage, 'readlink /proc/1/exe; command -v rg; command -v git; true', env)
    if programs is None:
        return []
    places = [':minimal', ':workspace_roots']
    needs = [place for program in programs.splitlines() for place in program_places(program)]
    for named in (repo, forge_locations.repository(repo)[0], *folders, *needs, *(mac_places() if MAC else ())):
        for place in (named, os.path.realpath(named)) if named else ():
            # Codex takes one with these marks for a pattern, and one it cannot spell for a mistake. The project itself
            # is among the workspace roots, whatever its name.
            plain = place.isprintable() and not re.search(r'[][*?{}]', place)
            if plain and os.path.isabs(place) and os.path.exists(place) and place not in places:
                places.append(place)
    rules = codex_rules(name, places)
    if codex_says(rules, stage, 'true', env) is None:
        return []
    args = ['-c', f'default_permissions="{name}"', '-c', rules]
    if MAC:
        # The sandbox of a Mac refuses git the user's settings, which git takes for a fault and ends. It does without them.
        for key, value in (('GIT_CONFIG_GLOBAL', '/dev/null'), ('GIT_CONFIG_NOSYSTEM', '1')):
            args += ['-c', f'shell_environment_policy.set.{key}={_toml_string(value)}']
    return args


def codex_path(stage: Path, env) -> dict:
    """The PATH by which a Mac starts codex by its own file and not by a link to it. Codex starts itself in its sandbox, to
    read AGENTS.md, by the path that it was started with, and the sandbox lets nothing read a link: a profile takes the file
    behind one. Seen with codex 0.180, whose installer puts a link in ~/.local/bin: no session began."""
    program = shutil.which('codex', path=env.get('PATH'))
    if not program or os.path.realpath(program) == os.path.abspath(program):
        return {}
    folder = stage / 'bin'
    folder.mkdir(exist_ok=True)
    own = folder / 'codex'
    own.write_text(f'#!/bin/sh\nexec {shlex.quote(os.path.realpath(program))} "$@"\n', encoding='utf-8')
    own.chmod(0o755)
    return {'PATH': f'{folder}{os.pathsep}{env.get("PATH", "")}'}


def native_view(harness: str, repo: str | None, env=None) -> list:
    """What `harness` loads on its own here: [(entry, its name for it)]."""
    catalogue = forge_skills.scan(repo=repo, env=env, only=[harness])
    return [(e, e['harnesses'][harness]['name']) for e in catalogue['skills'] if harness in e['harnesses']]


def prepare(spec_data: dict, harness: str, role: str, run_dir: str, repo: str | None, prompt_file: str | None,
            env=None, also=()) -> dict:
    """Build the attempt's skill set for `harness`. Returns the record (also written to
    <run_dir>/<role>.skills), with `args` for the command line and `env` for the harness's
    environment; the agent's instructions and inlined skills go at the top of prompt_file, unless
    `continued` says the session has them already. Raises Refused, before anything is started, when the
    harness cannot do it."""
    env = os.environ if env is None else env
    if harness not in SUPPORT:
        raise Refused(f'no skill loading for harness {harness}')
    if spec_data.get('force_missing'):
        raise Refused('forced skills not resolved in the plan: ' + ', '.join(spec_data['force_missing']))
    agent = spec_data.get('agent')
    servers = spec_data.get('servers') or []
    reads = spec_data.get('commands') == 'read'
    # A run's servers work in the worktree of the attempt, which the plan does not know.
    here = forge_posix.host_path(str(repo or run_dir))
    servers = [dict(server, **{key: [here if word == forge_extensions.PROJECT else word for word in server[key]]
                               for key in ('command', 'call') if isinstance(server.get(key), list)}) if isinstance(server, dict) else server
               for server in servers]
    skills, blocked, asked_mode, fallback = wanted_skills(spec_data)
    mode, note = decide(harness, asked_mode, fallback, blocked=bool(blocked))
    for skill in skills:
        if not os.path.isfile(os.path.join(skill['path'], 'SKILL.md')):
            raise Refused(f'skill {skill["name"]} is gone from {skill["path"]} (forge skills scan, then plan again)')
    # <run_dir>/<role>.skillset: a task's run dir also holds its `skills` file (#234)
    stage = Path(run_dir) / f'{role}.skillset'
    if stage.exists() or stage.is_symlink():
        shutil.rmtree(str(stage), ignore_errors=True)
        if stage.is_symlink():
            stage.unlink()
    stage.mkdir(parents=True, exist_ok=True)
    host_stage = forge_posix.host_path(str(stage))
    native = native_view(harness, repo, env)
    # An extension that is turned on can put its skill into the harness's own folders as well: then that one is the skill.
    own = {_staged_name(dict(name=name)): entry for entry, name in native}
    skills = [dict(skill, path=own[_staged_name(skill)]['paths'][0], id=own[_staged_name(skill)]['id'])
              if skill['why'] == 'extension' and _staged_name(skill) in own else skill for skill in skills]
    by_path = {}
    for entry, name in native:
        for path in entry['paths']:
            by_path[os.path.normcase(os.path.realpath(path))] = (entry, name)
    args, env_out, notes, hidden, record_skills = [], {}, ([note] if note else []) + list(spec_data.get('notes') or []), [], []
    if reads and harness == 'grok' and WINDOWS:
        reads = False
        notes.append('grok on Windows is not held to commands that only read')
    staged, inline = [], []
    wanted_paths = {os.path.normcase(os.path.realpath(skill['path'])) for skill in skills}
    # what the harness would load on its own that this attempt does not want
    unwanted = [(e, n) for e, n in native
                if not any(os.path.normcase(os.path.realpath(p)) in wanted_paths for p in e['paths'])]
    if mode == 'isolated':
        to_hide = unwanted
    else:
        to_hide = [(e, n) for e, n in unwanted if {e['name'], e['id'], n} & set(blocked)]
    # pi and kimi hide a skill by loading none of their own: then every one that stays is staged.
    whole = harness in ('pi', 'kimi') and (mode == 'isolated' or bool(to_hide))
    for skill in skills:
        real = os.path.normcase(os.path.realpath(skill['path']))
        hit = by_path.get(real)
        if hit and whole:
            staged.append(skill)
            continue
        plugin_hit = hit and (hit[0].get('source') or {}).get('kind') == 'plugin'
        if hit and not (plugin_hit and mode == 'isolated' and harness == 'claude'):
            record_skills.append(dict(skill, how='native', **{'as': hit[1]}))
            continue
        adds = SUPPORT[harness][0]
        if adds == 'native' and not (harness == 'opencode' and not forge_skills.read_skill(skill['path']).get('name')):
            staged.append(skill)
        else:
            inline.append(skill)
    if harness == 'kimi' and staged and not whole:
        # Its flag takes the place of its own folders, so those it had are staged as well.
        staged, whole, record_skills = [s for s in skills if s not in inline], True, []
    names = {}
    for skill in staged:
        name = _staged_name(skill)
        if name in names:
            raise Refused(f'two skills would both be named {name} on {harness}: {names[name]} and {skill["id"]}')
        names[name] = skill['id']
    clash = sorted({n for _e, n in to_hide} & set(names))
    if clash and harness in ('claude', 'opencode', 'qwen', 'vibe'):
        raise Refused(f'{", ".join(clash)}: a skill of the agent and one {harness} loads on its own share the name, '
                      f'and {harness} hides skills by name')
    run_config = {}
    if spec_data.get('without_servers') and servers and not takes_servers(harness, reads):
        servers = []
        notes.append(f'{harness} takes no tools server for one run, so {"this answer" if role == "side" else "the task"} has none')
    server_args, tool_lines = server_wiring(servers, harness, bool(agent) and asked_mode == 'isolated', stage,
                                            run_config, reads)
    if harness in ('claude', 'openclaude'):
        if reads:
            env_out['CLAUDE_CODE_DISABLE_FILE_MENTIONS'] = '1'
        folder = '.claude' if harness == 'claude' else '.openclaude'
        for skill in staged:
            how = _link(skill['path'], stage / folder / 'skills' / _staged_name(skill))
            record_skills.append(dict(skill, how='staged', **{'as': _staged_name(skill), 'linked': how}))
        if staged:
            args += ['--add-dir', host_stage]
        if harness == 'claude' and (mode == 'isolated' or to_hide or reads):
            settings = {'disableSkillShellExecution': True} if reads else {}
            overrides = {n: 'off' for e, n in to_hide if (e.get('source') or {}).get('kind') != 'plugin'}
            if mode == 'isolated':
                overrides.update({n: 'off' for n in CLAUDE_BUILTIN_ON if n not in names and n not in
                                  {s['as'] for s in record_skills}})
            if overrides:
                settings['skillOverrides'] = overrides
            plugins = sorted({(e.get('source') or {}).get('plugin') for e, _n in to_hide
                              if (e.get('source') or {}).get('kind') == 'plugin'})
            if mode == 'isolated':
                plugins = sorted(set(plugins) | {r['plugin'] for r in forge_skills.plugin_roots(env, None, repo)
                                                 if r['harness'] == 'claude' and r['active']})
                settings['disableBundledSkills'] = True
                settings['syncClaudeAiSkills'] = False
            if plugins:
                settings['enabledPlugins'] = {p: False for p in plugins if p}
            hidden = sorted(n for n in overrides if n not in CLAUDE_BUILTIN_ON) + [f'plugin {p}' for p in plugins if p] + (
                ['bundled skills'] if mode == 'isolated' else [])
            path = stage / 'claude-settings.json'
            path.write_text(json.dumps(settings, indent=1, sort_keys=True) + '\n', encoding='utf-8')
            args += ['--settings', forge_posix.host_path(str(path))]
    elif harness == 'opencode':
        for skill in staged:
            how = _link(skill['path'], stage / _staged_name(skill))
            record_skills.append(dict(skill, how='staged', **{'as': forge_skills.read_skill(skill['path'])['name'],
                                                              'linked': how}))
        config = {}
        current = env.get('OPENCODE_CONFIG_CONTENT')
        if current:
            try:
                config = json.loads(current)
                if not isinstance(config, dict):
                    config = {}
            except ValueError:
                notes.append('OPENCODE_CONFIG_CONTENT was not JSON; replaced for this attempt')
                config = {}
        if staged:
            skills_cfg = config.setdefault('skills', {})
            paths = skills_cfg.get('paths') if isinstance(skills_cfg.get('paths'), list) else []
            skills_cfg['paths'] = paths + [host_stage]
        if mode == 'isolated' or to_hide:
            permission = config.setdefault('permission', {})
            rules = permission.get('skill') if isinstance(permission.get('skill'), dict) else {}
            if mode == 'isolated':
                rules = {'*': 'deny'}
                for skill in record_skills:
                    rules[skill['as']] = 'allow'
                hidden = sorted(n for _e, n in to_hide) + ['every other skill']
            else:
                for _e, n in to_hide:
                    rules[n] = 'deny'
                hidden = sorted(n for _e, n in to_hide)
            permission['skill'] = rules
        if run_config:
            own = config.get('mcp') if isinstance(config.get('mcp'), dict) else {}
            config['mcp'] = dict(own, **run_config['mcp'])
        if reads:
            # For every agent, and for `plan`, which answers: what the user's config says of an agent wins otherwise.
            for part in (config, config.setdefault('agent', {}).setdefault('plan', {})):
                told = part.get('permission') if isinstance(part.get('permission'), dict) else {}
                part['permission'] = {**told, **opencode_reads(run_dir, also)}
        if config:
            env_out['OPENCODE_CONFIG_CONTENT'] = json.dumps(config, sort_keys=False)
    elif harness == 'codex':
        if mode == 'isolated' or to_hide:
            names_off = sorted({n for _e, n in to_hide})
            if names_off:
                args += ['-c', 'skills.config=[' + ', '.join(
                    '{name=%s, enabled=false}' % _toml_string(n) for n in names_off) + ']']
            if mode == 'isolated':
                args += ['-c', 'skills.bundled.enabled=false']
            hidden = names_off + (['bundled skills'] if mode == 'isolated' else [])
        if reads:
            own = [] if mode == 'isolated' else [path for hit in native if hit not in to_hide for path in hit[0]['paths']]
            # `also`: the other repositories that it is asked about, each with its git folder.
            own += [place for folder in also for place in (folder, forge_locations.repository(folder)[0]) if place]
            profile = [] if WINDOWS else codex_profile(repo or run_dir, [s['path'] for s in skills] + own, str(stage), env)
            args += profile
            if profile and MAC:
                env_out.update(codex_path(stage, env))
            if not profile:
                notes.append('codex cannot be held to the project here: its commands can read the other files of this computer')
    elif harness in ('pi', 'kimi'):
        folder = stage / 'skills'
        for skill in staged:
            how = _link(skill['path'], folder / _staged_name(skill))
            record_skills.append(dict(skill, how='staged', **{'as': forge_skills.read_skill(skill['path']).get('name')
                                                              or _staged_name(skill), 'linked': how}))
        if whole:
            folder.mkdir(exist_ok=True)
            hidden = sorted(n for _e, n in to_hide) + (['every other skill'] if mode == 'isolated' else [])
            for at, (entry, _name) in enumerate(hit for hit in unwanted if hit not in to_hide):
                _link(entry['paths'][0], folder / 'own' / str(at) / os.path.basename(entry['paths'][0]))
        if whole and harness == 'pi':
            args.append('--no-skills')
        if whole or staged:
            args += ['--skill' if harness == 'pi' else '--skills-dir', forge_posix.host_path(str(folder))]
        if harness == 'kimi' and mode == 'isolated':
            env_out['KIMI_CODE_BUILTIN_PRODUCT_SKILLS'] = '0'
        if harness == 'kimi' and reads:
            notes.append('kimi cannot be held to the project here: it can read the other files of this computer')
        if harness == 'pi' and (reads or run_config):
            setup = {'servers': run_config.get('servers') or {}, 'held': PI_READS, 'folders': None}
            if reads:
                kept = [s['path'] for s in skills] + [p for hit in native if hit not in to_hide for p in hit[0]['paths']]
                setup['folders'] = [forge_posix.host_path(str(p)) for p in (repo or run_dir, run_dir, *also, *kept)]
                args += ['--tools', ','.join([*PI_READS, *(f'mcp__{server["name"]}__*' for server in servers)])]
                args += [] if servers else ['--no-mcp']
            path = stage / 'forge-pi.mjs'
            path.write_text(PI_EXTENSION % json.dumps(setup), encoding='utf-8')
            args += ['--extension', forge_posix.host_path(str(path))]
    elif harness in ('copilot', 'qwen', 'vibe'):
        folder = stage / 'skills'
        for skill in staged:
            how = _link(skill['path'], folder / _staged_name(skill))
            record_skills.append(dict(skill, how='staged', **{'as': forge_skills.read_skill(skill['path']).get('name')
                                                              or _staged_name(skill), 'linked': how}))
        names_off = sorted({n for _e, n in to_hide})
        hidden = names_off + (['every other skill'] if mode == 'isolated' else [])
        named = forge_posix.host_path(str(folder))
        if harness == 'copilot' and staged:
            env_out['COPILOT_SKILLS_DIRS'] = ','.join(part for part in (env.get('COPILOT_SKILLS_DIRS'), named) if part)
        if harness == 'qwen':
            told = {'directories': [named]} if staged else {}
            if names_off:
                told['disabled'] = names_off
            if mode == 'isolated':
                told['disabledLevels'] = ['bundled', 'extension']
            if told:
                (stage / 'qwen.json').write_text(json.dumps({'skills': told}, indent=1) + '\n', encoding='utf-8')
        if harness == 'vibe':
            if staged:
                env_out['VIBE_SKILL_PATHS'] = json.dumps([named])
            if mode == 'isolated':
                env_out['VIBE_ENABLED_SKILLS'] = json.dumps([s['as'] for s in record_skills] + [VIBE_NO_SKILL])
            elif names_off:
                env_out['VIBE_DISABLED_SKILLS'] = json.dumps(names_off)
            env_out.update(run_config)
        if reads:
            # The files that an agent's skill brings are outside the project.
            args += [a for skill in skills for a in ('--add-dir', forge_posix.host_path(os.path.realpath(skill['path'])))]
            own = [(server['name'], tool['name']) for server in servers for tool in server.get('tools') or []]
            if harness == 'copilot':
                args.append('--available-tools=' + ','.join([*COPILOT_READS, *(f'{server}-{tool}' for server, tool in own)]))
                args += [f'--allow-tool={server["name"]}' for server in servers]
            if harness == 'vibe':
                env_out['VIBE_OUTSIDE_WORKDIR'] = 'deny'
                args += [a for name in (*VIBE_READS, *(f'{server}_{tool}' for server, tool in own)) for a in ('--enabled-tools', name)]
    else:
        if to_hide:
            raise Refused(f'{harness} cannot hide {", ".join(sorted(n for _e, n in to_hide))}')
        if reads and harness == 'grok':
            args += ['--allow', 'Bash(echo *)', '--allow', 'Bash(printf *)']   # how an input reaches its tool
            args += [a for word in GROK_DENIED for a in ('--deny', f'Bash({word}:*)')]
    block = []
    if inline:
        texts, size = [], 0
        for skill in inline:
            text = _skill_text(skill['path']).rstrip() + '\n'
            size += len(text.encode('utf-8'))
            texts.append((skill, text))
        limit = inline_max()
        if size > limit:
            raise Refused(f'{harness} takes skills only inlined into the prompt, and these are {size // 1024} KB, over '
                          f'the {limit // 1024} KB limit (FORGE_SKILLS_INLINE_MAX): '
                          + ', '.join(s['name'] for s in inline))
        block.append('<forge-skills>')
        block.append('These skills are part of this task. Each is a SKILL.md, given here in full; read the files '
                     'it refers to in its folder.')
        for skill, text in texts:
            block.append('')
            block.append(f'<skill name="{skill["name"]}" folder="{forge_posix.host_path(skill["path"])}">')
            block.append(text.rstrip())
            block.append('</skill>')
            record_skills.append(dict(skill, how='inline', **{'as': skill['name']}))
        block.append('</forge-skills>')
        notes.append(f'{len(inline)} skill(s) inlined into the prompt ({size} bytes): {harness} takes no skills folder '
                     'for one run')
    args += server_args
    preface = []
    if agent and agent.get('instructions'):
        preface += [f'<forge-agent name="{agent["name"]}">', agent['instructions'].strip(), '</forge-agent>', '']
    if block:
        preface += block + ['']
    if tool_lines:
        preface += tool_lines + ['']
    if preface and prompt_file and not spec_data.get('continued'):
        original = Path(prompt_file).read_text(encoding='utf-8', errors='replace')
        Path(prompt_file).write_text('\n'.join(preface) + '\n' + original, encoding='utf-8')
    order = {s['id']: i for i, s in enumerate(skills)}
    record_skills.sort(key=lambda s: order.get(s['id'], 0))
    record = {
        'version': VERSION, 'role': role, 'harness': harness, 'task': spec_data.get('task'),
        'agent': agent['name'] if agent else None, 'agent_level': (agent or {}).get('level'),
        'agent_from': spec_data.get('agent_from'), 'asked_mode': asked_mode if agent else None,
        'mode': mode if agent or blocked else 'additive',
        'skills': [{k: s.get(k) for k in ('name', 'id', 'path', 'hash', 'how', 'as', 'why', 'linked') if s.get(k)}
                   for s in record_skills],
        'forced': [s['name'] for s in spec_data.get('force') or []], 'blocked': blocked, 'hidden': hidden,
        'instructions': bool(agent and agent.get('instructions')), 'notes': notes, 'stage': str(stage),
        'commands': 'read' if reads else 'any', 'args': args, 'env': sorted(env_out),
    }
    if servers:
        record['servers'] = [{'name': s['name'], 'how': SERVERS[harness], 'tools': [t['name'] for t in s.get('tools') or []]}
                             for s in servers]
    _write_atomic(Path(run_dir) / f'{role}.skills', json.dumps(record, indent=1, sort_keys=True) + '\n')
    with open(stage / 'argv', 'wb') as fh:
        fh.write(b''.join(a.encode('utf-8') + b'\0' for a in args))
    with open(stage / 'env', 'wb') as fh:
        fh.write(b''.join(f'{k}={v}'.encode('utf-8') + b'\0' for k, v in sorted(env_out.items())))
    if reads:
        (stage / 'reads').write_text('read\n', encoding='utf-8')   # forge-dispatch.sh allows no other command then
    if not agent and not skills and not blocked:
        (stage / 'tools-only').write_text('tools\n', encoding='utf-8')   # nothing that a lean session would leave out
    return dict(record, env_values=env_out)


def summary(record: dict) -> str:
    """One line for a report: `agent ui (isolated) on claude: impeccable (staged), pdf (native); hidden 4`."""
    if not record:
        return ''
    parts = []
    head = f'agent {record["agent"]} ({record["mode"]})' if record.get('agent') else f'skills ({record.get("mode")})'
    skills = ', '.join(f'{s["name"]} ({s["how"]})' for s in record.get('skills') or []) or 'no skills'
    parts.append(f'{head} on {record.get("harness")}: {skills}')
    if record.get('blocked'):
        parts.append('blocked ' + ', '.join(record['blocked']))
    if record.get('hidden'):
        parts.append(f'hid {len(record["hidden"])}')
    for server in record.get('servers') or []:
        parts.append(f'{len(server["tools"])} tool(s) of {server["name"]}' + (' from the shell' if server['how'] == 'shell' else ''))
    for note in record.get('notes') or []:
        if 'fallback' in note:
            parts.append(note)
    return '; '.join(parts)
