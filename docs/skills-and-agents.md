# Skills and agents

[← README](../README.md) · [All docs](README.md)

Agent CLIs load **skills**: folders with a `SKILL.md` that teach the model one job. Each CLI looks in
its own places, so the skills a dwarf or a reviewer gets depend on which harness runs it and on what
happens to be installed. forge makes that visible and controllable:

- **The catalogue** (`forge skills`) lists every skill installed on this machine and which harnesses
  load it, under what name.
- **The marketplace** ([Giamme/forge-skills](https://github.com/Giamme/forge-skills)) indexes skills
  from their own repositories; `forge skills install` puts one where your harnesses load it, and
  `forge skills update` keeps it at the version the index pins.
- **The dashboard app's extensions** each bring a skill of their own, which goes where your harnesses load it when you
  turn the extension on, and follows it from then on.
- **Named agents** (`forge agents`) group skills by job: a `ui` agent with the design skills, a
  strict reviewer with none.
- **Agents in a run**: a decomposed plan names an agent for its dwarves and its reviewers, per role,
  per difficulty tier or per task, and each attempt then gets exactly that skill set.
- **A task's own skills**: one task can force an extra skill or block one, at plan time or on a live
  run.

Nothing here is on by default. Without an agent or a task skills file, a role on claude or openclaude
gets the few tools a worker uses, and the Skill tool with them only where the repository keeps skills
of its own (`.claude/skills`, `.openclaude/skills`): then every installed skill is offered, as in any
session there. A role with an agent gets its skill set, and `FORGE_SESSION_TOOLS=full` gives every role
the CLI's whole set back. See [harnesses](../references/harnesses.md). The other harnesses run as they do
by hand.

## The catalogue: `forge skills`

| Command | Does |
|---|---|
| `forge skills scan [--json] [--quiet]` | rebuild the catalogue and print it |
| `forge skills list [--harness H] [--json]` | every skill and the harnesses that load it (`yes`, `skip` with the reason, `-`); builds the catalogue first when there is none |
| `forge skills show NAME [--json]` | one skill: its folder, version and license, which harnesses load it and under what name, why the others skip it; suggests close names for a typo |
| `forge skills doctor` | the catalogue's age, skills no harness loads, broken links, a harness whose link leads to another forge, name clashes, the agents and whether each harness can run them (also part of `forge doctor`) |

`--repo DIR` adds a repository's own skills folders (inside a checkout that is the default);
`--no-project` leaves them out. The catalogue is saved in `<config home>/forge/skills.json`, beside
`setup.json`, and scanning changes nothing else. `list` and `show` read the saved one and say how old it
is; a repository named with `--repo` that it does not cover is scanned for that answer. The dashboard app
and forge-ui scan again by themselves when a skill or a harness came, went or changed, and so do
`forge agents list --check`, `show` and `check`. `forge setup` offers a scan once on a terminal, and
again after an install when the catalogue is missing or older than 7 days.

A skill is one folder: two copies of the same folder count once, and two different folders with the
same name are two skills. Each skill has an id, its name and the start of its content hash
(`pdf#1a2b3c4d`), so a name two skills share can still be named exactly.

### Where each harness looks

Probed with the real CLIs (claude 2.1.337, openclaude 0.32.0, codex 0.175.0, opencode 1.19.6, pi 1.12.0, kimi 2.12.0,
copilot 1.0.129, qwen 0.35.1, vibe 3.2.10);
antigravity and grok from their documentation.

| Harness | Its own folders | A repository's | Notes |
|---|---|---|---|
| claude | `${CLAUDE_CONFIG_DIR:-~/.claude}/skills` | `.claude/skills` | one level deep; the folder name is the skill's name; plugins from `plugins/installed_plugins.json` that `settings.json` enables, named `plugin:skill` |
| openclaude | `~/.openclaude/skills` | `.openclaude/skills` | as claude, but not `~/.claude` |
| codex | `${CODEX_HOME:-~/.codex}/skills`, `~/.agents/skills`, `/etc/codex/skills` | `.agents/skills` | nested folders, hidden ones skipped; the name is the frontmatter `name`, else the folder; enabled plugins from its plugin cache |
| opencode | `${XDG_CONFIG_HOME:-~/.config}/opencode/skills` (and `skill`), `~/.claude/skills`, `~/.agents/skills` | `.opencode/skills`, `.claude/skills`, `.agents/skills` | nested folders; needs a frontmatter `name`; `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS` and `OPENCODE_DISABLE_EXTERNAL_SKILLS` drop folders |
| antigravity | `~/.gemini/config/skills`, `~/.gemini/antigravity/skills`, `~/.gemini/antigravity-cli/skills` | `.agents/skills` | loose skills in `~/.gemini/skills` are not loaded (the catalogue shows them as loaded by no harness); plugin skills are |
| grok | `${GROK_HOME:-~/.grok}/skills`, `~/.agents/skills`, `~/.claude/skills`, `~/.cursor/skills` | `.grok/skills`, `.agents/skills`, `.claude/skills` | |
| pi | `${PI_CODING_AGENT_DIR:-~/.pi/agent}/skills`, `~/.agents/skills` | `.pi/skills`, `.agents/skills`, once you trust the project in pi (`/trust`) | nested folders, hidden ones skipped; needs a `description`; the name is the frontmatter `name`, else the folder |
| kimi | `${KIMI_CODE_HOME:-~/.kimi-code}/skills`, `~/.agents/skills` | `.kimi-code/skills`, `.agents/skills` | nested folders; needs a `name` and a `description` |
| copilot | `${COPILOT_HOME:-~/.copilot}/skills`, and `~/.agents/skills` unless `COPILOT_HOME` is set | `.github/skills`, `.agents/skills`, `.claude/skills` | nested folders, hidden ones skipped; the name is the frontmatter `name`, else the folder |
| qwen | `${QWEN_HOME:-~/.qwen}/skills`, `~/.agents/skills` | `.qwen/skills`, `.agents/skills` | one level deep; needs a `name` and a `description` |
| vibe | `${VIBE_HOME:-~/.vibe}/skills`, `~/.agents/skills` | `.vibe/skills`, `.agents/skills`, where vibe trusts the project, as it does in a run of forge's | one level deep; needs a `name` and a `description` |

## The marketplace

[Giamme/forge-skills](https://github.com/Giamme/forge-skills) is an index of skills that live in their own
GitHub repositories. Each entry names the skill's folder in its repository, pinned to one commit, and lists
every file there with its size and git blob id; a daily workflow moves each entry to its upstream's newest
release (or newest commit, when it has no releases) once that version's `SKILL.md` parses. The index hosts
no skill itself. [Its contributing guide](https://github.com/Giamme/forge-skills/blob/main/CONTRIBUTING.md)
says how to add one.

| Command | Does |
|---|---|
| `forge skills search [TERM]... [--harness H] [--refresh] [--json]` | the index's skills whose name, description, tags or repository hold every term; marks the ones installed here and those with a newer version |
| `forge skills install NAME [--harness H]... [--dry-run] [--yes] [--force] [--json]` | shows the skill's source, version, license, size and the folders it goes into, asks once on a terminal, then installs it from its pinned commit |
| `forge skills update [NAME]... [--check] [--force] [--json]` | brings the skills installed from the marketplace to the commit the index pins now; `--check` only says which have one |
| `forge skills remove NAME [--harness H]... [--yes] [--force] [--json]` | deletes the marketplace copies of a skill (with `--harness`, only those in folders H reads, and says which other harnesses read them too) |

```bash
forge skills search design
forge skills install impeccable --dry-run     # where it would go, nothing written
forge skills install impeccable               # every harness it is for that is on PATH
forge skills install pdf --harness claude --harness codex
```

**Where a copy goes.** Without `--harness`, a skill is installed for every harness its entry lists that is
on `PATH` here. forge writes as few copies as it can, so that no harness loads two: for all eleven, one in
claude's `skills` folder, which opencode and grok read too, and one each in openclaude's, codex's,
antigravity's, pi's, kimi's, copilot's, qwen's and vibe's. opencode and grok get a copy in their own folder when claude's is not among the targets or
they do not read it (`OPENCODE_DISABLE_CLAUDE_CODE_SKILLS=1`). `--dry-run` shows the folders and who
reads each.

**What it downloads.** Exactly the files the entry lists, at the pinned commit, from
raw.githubusercontent.com; each one must match its size and blob id, or nothing is installed. Nothing a
skill ships runs while installing or updating; a file is executable only when git records it so. Each
copy gets a `.forge-skill.json` with where it came from (repository, folder, commit, version, license)
and its files as installed, so the catalogue shows it as `marketplace owner/repo VERSION`.

**What it never overwrites.** A folder of the same name installed by hand (or by another tool), a link,
and a marketplace copy changed since it was installed are replaced only after a yes on the terminal, or
with `--force`; without a terminal they are left as they are and the command exits 1, saying why.
`remove` never touches a folder installed by hand. A skill that left the index stays installed.

**Updates.** When a solo run, `plan` or `run` ends, forge checks the index at most once a day (when
skills from the marketplace are installed) and prints one line naming those with a newer version. Like
forge's own update check it is silent offline, never fails a run, and is off in CI, with
`FORGE_UPDATE_CHECK=off` or when `forge setup` turned update checks off.

**Files and settings.** The index is cached for an hour in
`${XDG_STATE_HOME:-~/.local/state}/forge/skills-index.json` (offline, `search` and `install` use the cached
copy and say so); the daily check keeps `skills-check.json` beside it. `FORGE_SKILLS_INDEX` reads another
index (an https URL or a file, for a team's own marketplace in the same format) and `FORGE_SKILLS_RAW`
another file host laid out as `<raw>/<owner>/<repo>/<commit>/<path>`.

## The skills of the app's extensions

An [extension of the dashboard app](extensions.md) offers tools to your agents, and brings a skill that tells them how to
use those well. The app offers it on the card that turns the extension on, and installs, updates and removes it with these
commands, which its log has. You need them in a terminal only for a single harness, or when an extension went without its
skill:

| Command | Does |
|---|---|
| `forge skills install --extension ID --from FOLDER... [--harness H]... [--in-repo ROOT] [--dry-run] [--yes] [--force] [--json]` | puts the skills in those folders where the harnesses load them, as copies of extension ID; `--dry-run` shows the folders, what holds each now, and what would be different there |
| `forge skills update --extension ID --from FOLDER... [--in-repo ROOT]` | brings the copies that are there to what the folders hold now, and makes no new one |
| `forge skills remove --extension ID [--in-repo ROOT] [--yes] [--force]` | deletes the copies that extension ID brought |

`--in-repo` is for an extension that a repository carries: its skill goes into the repository's own skills folders, and nowhere
if one of those is a link out of the repository. `--expect DIGEST`, with the digest that a dry run gave, refuses a skill that is
another one by now.

A copy goes to the same folders as one from the marketplace, and the same is never overwritten: a skill of that name that was
put there by hand, came from the marketplace or belongs to another extension, a link, and a copy that was changed since. Its
`.forge-skill.json` says which extension brought it and holds its files as installed, so the catalogue shows it as
`extension ID`. `forge skills update` without `--extension`, and the daily check, leave these skills alone.

## Named agents: `forge agents`

An agent is a Markdown file:

```markdown
---
name: ui
description: Builds interfaces that hold up
skills:
  - impeccable
  - make-interfaces-feel-better
mode: isolated
roles: [dwarf]
fallback: refuse
---
Prefer the design system's components over new ones.
```

| Field | Meaning |
|---|---|
| `name` | 1-64 lowercase letters, digits, `-` or `_`; the file is `NAME.md` |
| `description` | one line, shown in lists and pickers |
| `skills` | skills from the catalogue, by name, or by id when two skills share the name |
| `mode` | `isolated` (the default): only the agent's skills. `additive`: the harness's own skills as well |
| `roles` | `dwarf`, `qa` or both (empty means both) |
| `fallback` | what an isolated agent does on a harness that cannot hide its own skills: `refuse` (the default) or `additive` (run additive, with a note) |
| the body | optional instructions, at most 16 KB, given to the model before the task |

Agents live at two levels: the user's, in `<config home>/forge/agents/` (the default), and a
repository's, in `.forge/agents/` (`--level repo`; commit it to share it). When both have an agent
of the same name, the repository's wins, and `forge agents list` and `show` say so.

| Command | Does |
|---|---|
| `forge agents list [--json]` | every agent, its mode, roles, skills and where it is kept |
| `forge agents show NAME [--json]` | one agent: each skill and where it is installed, and what each harness does with it |
| `forge agents create NAME [--description T] [--skill S]... [--mode isolated\|additive] [--role dwarf\|qa]... [--fallback refuse\|additive] [--instructions T \| --instructions-file F] [--level user\|repo] [--force]` | save a new agent; an unknown skill is refused with the closest names, and nothing is saved |
| `forge agents edit NAME [the same flags] [--add-skill S]... [--remove-skill S]...` | change an agent (`--skill` replaces the list) |
| `forge agents remove NAME [--level user\|repo]` | delete an agent |
| `forge agents check [NAME]... [--json]` | validate agents against the catalogue; exit 1 when one has an error |

A skill the saved catalogue lacks triggers one fresh scan before it counts as unknown. A skill no
harness loads is allowed, with a note: forge can still give it to an attempt (see below).

The forge skill can also propose agents: ask it to "set up agents for this repo". It reads the
catalogue and the repository, proposes agents as the commands above, and saves only the ones you
confirm.

## Agents in a run

Agents load into decomposed runs. `forge-parallel.sh plan` takes:

| Flag | Effect |
|---|---|
| `--dwarf-agent NAME`, `--qa-agent NAME` | the agent of every dwarf, of every reviewer |
| `--dwarf-agent-high\|medium\|low NAME`, `--qa-agent-high\|medium\|low NAME` | per difficulty tier, over the role's agent; `none` for no agent on that tier |
| `--task-agent ID=NAME`, `--task-agent ID:qa=NAME` | one task's agent, over its tier and role; `none` runs that task without one |
| `--task-skills ID=+S,-S`, `--task-skills ID=qa:-S` | force or block single skills for one task (see [below](#a-tasks-own-skills)) |

`plan` freezes each agent it names into `<plan>/agents.json`, its skills resolved to their folders
and hashes, so editing an agent later does not change a plan you already approved. The approval
table shows the agents under `agents and skills:`. An unknown agent or skill exits 2.

Before anything is paid for, `plan` checks every task against the harnesses its specs and pools can
run on, and exits 3 when one cannot honour the task's agent or blocked skills: an isolated agent
with `fallback: refuse` on openclaude, antigravity, grok or copilot, or a blocked skill there.

### What an attempt gets

For each attempt that has an agent or skill changes, forge builds the attempt's skill set in
`tasks/<id>/<role>.skillset/`, outside the worktree, so it never appears in the task's diff:

| Harness | The agent's skills | Isolated: the harness's own skills |
|---|---|---|
| claude | linked into the attempt's own skills folder, passed with `--add-dir` | turned off by name with `--settings` (`skillOverrides`), with plugins, bundled skills and claude.ai skills |
| openclaude | linked into its own skills folder, passed with `--add-dir` | cannot be hidden: refused, or additive with `fallback: additive` |
| codex | a skill codex loads anyway stays; the rest are inlined into the prompt | turned off with `-c skills.config=[...]` and `-c skills.bundled.enabled=false` |
| opencode | a skills path in `OPENCODE_CONFIG_CONTENT` (merged with yours) | denied by skill permissions (`"*": "deny"`, the agent's allowed) |
| pi | staged, one `--skill` for the folder | `--no-skills`: only the staged ones load |
| kimi | a skills folder for the attempt, `--skills-dir`, which takes the place of its own | that folder holds only the agent's |
| copilot | staged, the folder named in `COPILOT_SKILLS_DIRS` | cannot be hidden: refused, or additive with `fallback: additive` |
| qwen | staged, the folder named in the run's settings (`skills.directories`) | turned off by name there, with the ones it came with and its extensions' |
| vibe | staged, the folder named in `VIBE_SKILL_PATHS` | `VIBE_ENABLED_SKILLS` names the agent's, and no other loads |
| antigravity, grok | inlined into the prompt | cannot be hidden: refused, or additive with `fallback: additive` |

Inlined skills go at the top of the prompt in a `<forge-skills>` block, each `SKILL.md` in full with
its folder named, at most 48 KB together (`FORGE_SKILLS_INLINE_MAX` in bytes); over the limit the
attempt is refused rather than cut. An agent's instructions go first, in a `<forge-agent>` block.

Each attempt records what it got in `<role>.skills`, archived with the attempt
(`attempts/<role>-<id>/`): the agent and where it came from (the task, the tier or the role), the mode
asked and the mode used, every skill and how it was given (`native`, `staged` or `inline`), the
forced, blocked and hidden skills, and notes such as a fallback. For claude and openclaude it also
keeps the skills the CLI said it loaded (`loaded`) and, for an isolated agent, any it loaded beyond
the agent's (`unexpected`). `forge-runtime.py report` includes the record, and `forge handoff` shows
each task's own agent and skills.

A task whose attempt cannot be prepared (a skill folder gone since `plan`, say) stops as `ERROR`
before its harness starts, with the reason in `tasks/<id>/dwarf.out` or `qa.out`.

## A task's own skills

`tasks/<id>/skills` forces and blocks single skills for one task, on top of its agent or without
one:

```
+gh-proman       # force: given to both roles
-impeccable      # block: kept away from both roles
qa:-browser      # only for the reviewer
```

A block beats a force, and both beat the agent and the harness's own skills. Blocking a skill needs a
harness that can hide skills (claude, codex, opencode); elsewhere `plan` refuses it. A forced skill
must be in the catalogue when it is set. An [extension of the app](extensions.md#in-a-run) that a task works with brings its own
skill, for the implementer alone, and needs no line here.

On a live run, or between runs, `forge control` changes a task's next attempt and logs the change in
`control.log`:

```bash
forge control agent  PLAN TASK NAME|none|inherit [--role qa]    # the task's own agent (inherit: the plan's again)
forge control agents PLAN TIER [--dwarf NAME] [--qa NAME]       # every not-started task of a tier gets it as its own
forge control skills PLAN TASK +S -S =S [--role qa] [--clear]   # force, block, drop a line; --clear drops the role's lines
```

`forge control agents` is to agents what `forge control models` is to models: each `low`, `medium` or
`high` task that has not started, subtasks included, gets the agent (`none`, `inherit`) as its own, and
tasks already started keep theirs. `forge control show` lists each task's agent and skill changes under
`agents and skills:` (`agents` in `--json`, with each tier's agents under `tiers`).

## In forge-ui

The same things have screens in [forge-ui](../ui/README.md), each change one call of the commands
above, confirmed first:

- **Skills** (`#/skills`): the catalogue's matrix, the skills each harness loads, where each came from,
  with *Rescan*, *Update* and *Remove*; the *Marketplace* tab installs a skill after a dry run that
  names every folder it would write.
- **Agents** (`#/agents`): your agents and a repository's, an editor that picks the skills from the
  catalogue, and *Delete*.
- **A run's Controls**: a task's agent per role and its forced and blocked skills as chips, and
  *Agents per difficulty* for the tasks that have not started. So an agent made on the Agents screen
  runs a task without the terminal: choose it in the task's Controls, or for its difficulty.
- **The inspector**: an attempt's *Agent and skills* (what `<role>.skills` recorded: each skill and how
  it was given, what claude said it loaded, a blocked skill as blocked, not missing) and a task's
  *Agents and skills*. Read-only and exported pages show these too, without the controls.

## `forge doctor`

`forge doctor` ends with the skills part: the catalogue, the agents, and for each harness whether
additive and isolated agents work there.
