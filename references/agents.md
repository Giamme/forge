# Skills and agents

forge catalogues the skills each harness loads (`forge skills`), installs skills from the marketplace,
groups them into named agents (`forge agents`), and loads an agent's exact skill set into a decomposed
run's dwarves or reviewers. A task can also force or block single skills. All of it is opt-in: offer it,
never add it. The user guide is [skills and agents](../docs/skills-and-agents.md).

## When to offer

- The user asks to set up agents, or `forge setup` has just catalogued their skills.
- A decomposed run whose tasks clearly need a domain the catalogue covers (interface work and an
  installed design skill, migrations and a database skill): offer once, beside the task table, the
  agent and the flag (`--dwarf-agent ui`), and wait. If no agent fits, say which skills would and
  offer to create one.
- Not for a solo run: agents load into decomposed runs only. Not when no installed skill fits.

## Proposing agents: save nothing unconfirmed

1. Read the catalogue: `forge skills list` (it scans first when there is none; `forge skills scan`
   refreshes a stale one). `forge skills show NAME` says where a skill is and which harnesses load it.
   A name that two different skills share must be given by its id (`pdf#1a2b3c4d`). Check what exists
   already with `forge agents list`.
2. Read the repository (languages, frameworks, what the work touches) and propose a few agents at
   most, each as the exact command with one line on why:
   `forge agents create ui --description "..." --skill impeccable --skill make-interfaces-feel-better --role dwarf`.
   Say the mode: `isolated` (the default: only the agent's skills) or `additive` (the harness's own
   skills too). openclaude, antigravity and grok cannot hide their own skills: an isolated agent is
   refused there unless it has `--fallback additive`. The default level is the user's config;
   `--level repo` writes `.forge/agents/NAME.md` for the team (commit it only when asked).
3. Run `forge agents create` only for the agents the user accepted, exactly as accepted. Never save,
   edit (`forge agents edit`) or remove (`forge agents remove`) an agent the user has not confirmed.
4. Run `forge agents check NAME` and relay its errors and notes.

## The marketplace: install nothing unconfirmed

When an agent the user wants needs a skill that is not installed, or the user asks for one:

1. `forge skills search TERM` finds it in the index (`--json` for every field).
2. Show `forge skills install NAME --dry-run`: the source repository and commit, version, license, size and
   the folders it goes into. Install only on the user's yes, with exactly the harnesses they chose
   (`--harness H`, repeatable; without it, every harness the skill is for that is on PATH). Pass `--yes`
   (there is no terminal to ask), never `--force` unless the user said to replace that folder.
3. Exit 1 means a folder was left alone (installed by hand, a link, or a marketplace copy changed since):
   relay the line, and ask before re-running with `--force`.

`forge skills update --check` lists installed skills with a newer version; `forge skills update` and
`forge skills remove NAME` also run only on the user's word. Runs end with one line, at most once a day,
when updates exist: relay it as is.

## Agents in a run

`plan` flags, each only on the user's word:

| Flag | Effect |
|---|---|
| `--dwarf-agent NAME`, `--qa-agent NAME` | every dwarf's or reviewer's agent |
| `--dwarf-agent-high\|medium\|low NAME` (and the `--qa-agent-` forms) | per difficulty tier; `none` for no agent there |
| `--task-agent ID=NAME`, `--task-agent ID:qa=NAME` | one task's agent; `none` runs it without one |
| `--task-skills ID=+S,-S`, `ID=qa:-S` | force or block single skills for one task; a block beats a force |

- `plan` freezes the agents into `<plan>/agents.json` and prints them under `agents and skills:` in
  the approval table: show those lines with the table.
- `plan` exits 2 for an unknown agent or skill and 3 when a planned harness cannot honour an agent or a
  blocked skill. Relay the reason and the choices it prints (the agent's mode or fallback, the task's
  skills, or its model) and plan again once the user has chosen.
- Live, only on the user's word: `forge control agent <plan> <task> NAME|none|inherit [--role qa]`,
  `forge control agents <plan> low|medium|high [--dwarf NAME] [--qa NAME]` (every task of that difficulty
  not started yet) and `forge control skills <plan> <task> +S -S =S [--role qa] [--clear]`. They apply from
  the task's next attempt and are logged in `control.log`; `forge control show` lists them. An [extension of the
  app](extensions.md#inside-a-run) that a task works with brings its skill by itself. forge-ui's
  Agents and Skills screens and a plan's Controls do the same from the page.

## Reporting

Each attempt's `attempts/<role>-<id>/<role>.skills` records the agent, the mode used, each skill and
how it was given (`native`, `staged`, `inline`), what was blocked and hidden, and notes.
`python3 <skill_dir>/scripts/forge-skillset.py show <record>` prints it in one line. Report a fallback
(an isolated agent that ran additive), and for claude any `unexpected` skill it said it loaded. A
task that stopped as `ERROR` before its harness started has the reason in `tasks/<id>/dwarf.out` or
`qa.out` (a skill folder gone since `plan`, inlined skills over the limit).

## What each harness can do

| Harness | The agent's skills | Isolated |
|---|---|---|
| claude | its own skills folder for the attempt (`--add-dir`) | yes: the rest turned off with `--settings` |
| openclaude | its own skills folder (`--add-dir`) | no: refused, or additive with `fallback: additive` |
| codex | what codex loads anyway, the rest inlined into the prompt | yes: `-c skills.config`, bundled skills off |
| opencode | a skills path in `OPENCODE_CONFIG_CONTENT` | yes: skill permissions |
| pi | `--skill` for each | yes: `--no-skills`, and only the agent's given |
| kimi | a skills folder for the attempt (`--skills-dir`) in place of its own | yes: that folder holds only the agent's |
| copilot | a skills folder for the attempt (`COPILOT_SKILLS_DIRS`) | no: refused, or additive with `fallback: additive` |
| qwen | a skills folder in the settings of the run | yes: the rest turned off there |
| vibe | a skills folder for the attempt (`VIBE_SKILL_PATHS`) | yes: `VIBE_ENABLED_SKILLS` |
| antigravity, grok | inlined into the prompt (from their docs) | no: refused, or additive with `fallback: additive` |

Inlined skills are capped at 48 KB together (`FORGE_SKILLS_INLINE_MAX`); over it the attempt is
refused. `forge doctor` prints this table.
