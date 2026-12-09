# Skills and agents

[← README](../README.md) · [All docs](README.md)

Agent CLIs load **skills**: folders with a `SKILL.md` that teach the model one job. Each CLI looks in
its own places, so the skills a dwarf or a reviewer gets depend on which harness runs it and on what
happens to be installed. forge makes that visible and controllable:

- **The catalogue** (`forge skills`) lists every skill installed on this machine and which harnesses
  load it, under what name.
- **Named agents** (`forge agents`) group skills by job: a `ui` agent with the design skills, a
  strict reviewer with none.
- **Agents in a run**: a decomposed plan names an agent for its dwarves and its reviewers, per role,
  per difficulty tier or per task, and each attempt then gets exactly that skill set.
- **A task's own skills**: one task can force an extra skill or block one, at plan time or on a live
  run.

Nothing here is on by default. A plan without an agent and without a task skills file runs exactly
as it did before: the same command line and the same prompt, byte for byte.

## The catalogue: `forge skills`

| Command | Does |
|---|---|
| `forge skills scan [--json] [--quiet]` | rebuild the catalogue and print it |
| `forge skills list [--harness H] [--json]` | every skill and the harnesses that load it (`yes`, `skip` with the reason, `-`); builds the catalogue first when there is none |
| `forge skills show NAME [--json]` | one skill: its folder, version and license, which harnesses load it and under what name, why the others skip it; suggests close names for a typo |
| `forge skills doctor` | the catalogue's age, skills no harness loads, broken links, name clashes, the agents and whether each harness can run them (also part of `forge doctor`) |

`--repo DIR` adds a repository's own skills folders (inside a checkout that is the default);
`--no-project` leaves them out. The catalogue is saved in `<config home>/forge/skills.json`, beside
`setup.json`, and scanning changes nothing else. `forge setup` offers a scan once on a terminal, and
again after an install when the catalogue is missing or older than 7 days.

A skill is one folder: two copies of the same folder count once, and two different folders with the
same name are two skills. Each skill has an id, its name and the start of its content hash
(`pdf#1a2b3c4d`), so a name two skills share can still be named exactly.

### Where each harness looks

Probed with the real CLIs (claude 2.1.337, openclaude 0.32.0, codex 0.175.0, opencode 1.19.6);
antigravity and grok from their documentation.

| Harness | Its own folders | A repository's | Notes |
|---|---|---|---|
| claude | `${CLAUDE_CONFIG_DIR:-~/.claude}/skills` | `.claude/skills` | one level deep; the folder name is the skill's name; plugins from `plugins/installed_plugins.json` that `settings.json` enables, named `plugin:skill` |
| openclaude | `~/.openclaude/skills` | `.openclaude/skills` | as claude, but not `~/.claude` |
| codex | `${CODEX_HOME:-~/.codex}/skills`, `~/.agents/skills`, `/etc/codex/skills` | `.agents/skills` | nested folders, hidden ones skipped; the name is the frontmatter `name`, else the folder; enabled plugins from its plugin cache |
| opencode | `${XDG_CONFIG_HOME:-~/.config}/opencode/skills` (and `skill`), `~/.claude/skills`, `~/.agents/skills` | `.opencode/skills`, `.claude/skills`, `.agents/skills` | nested folders; needs a frontmatter `name`; `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS` and `OPENCODE_DISABLE_EXTERNAL_SKILLS` drop folders |
| antigravity | `~/.gemini/config/skills`, `~/.gemini/antigravity/skills`, `~/.gemini/antigravity-cli/skills` | `.agents/skills` | loose skills in `~/.gemini/skills` are not loaded (the catalogue shows them as loaded by no harness); plugin skills are |
| grok | `${GROK_HOME:-~/.grok}/skills`, `~/.agents/skills`, `~/.claude/skills`, `~/.cursor/skills` | `.grok/skills`, `.agents/skills`, `.claude/skills` | |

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
with `fallback: refuse` on openclaude, antigravity or grok, or a blocked skill there.

### What an attempt gets

For each attempt that has an agent or skill changes, forge builds the attempt's skill set in
`tasks/<id>/<role>.skillset/`, outside the worktree, so it never appears in the task's diff:

| Harness | The agent's skills | Isolated: the harness's own skills |
|---|---|---|
| claude | linked into the attempt's own skills folder, passed with `--add-dir` | turned off by name with `--settings` (`skillOverrides`), with plugins, bundled skills and claude.ai skills |
| openclaude | linked into its own skills folder, passed with `--add-dir` | cannot be hidden: refused, or additive with `fallback: additive` |
| codex | a skill codex loads anyway stays; the rest are inlined into the prompt | turned off with `-c skills.config=[...]` and `-c skills.bundled.enabled=false` |
| opencode | a skills path in `OPENCODE_CONFIG_CONTENT` (merged with yours) | denied by skill permissions (`"*": "deny"`, the agent's allowed) |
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
must be in the catalogue when it is set.

On a live run, or between runs, `forge control` changes a task's next attempt and logs the change in
`control.log`:

```bash
forge control agent  PLAN TASK NAME|none|inherit [--role qa]    # the task's own agent (inherit: the plan's again)
forge control skills PLAN TASK +S -S =S [--role qa] [--clear]   # force, block, drop a line; --clear drops the role's lines
```

`forge control show` lists each task's agent and skill changes under `agents and skills:` (`agents` in
`--json`).

## `forge doctor`

`forge doctor` ends with the skills part: the catalogue, the agents, and for each harness whether
additive and isolated agents work there.
