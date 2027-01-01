# Command reference

[← README](../README.md) · [All docs](README.md)

Every flag of the `/forge` slash command, the `forge` command, and the scripts the skill runs underneath.

## The `forge` command

npm puts `forge` on your `PATH`; in a git checkout it is `./forge`. Runs start from your agent
harness (`/forge`), or from a plain terminal or a program with [`forge run`](#forge-run); this command
also installs forge and drives its optional tools.

| Command | Does |
|---|---|
| `forge install [--dry-run]` | link forge into each agent harness on this machine; see [install](install.md) |
| `forge uninstall [--all] [--dry-run] [--yes]` | take forge off this machine: its links, and the app with its icon; your runs and settings stay unless `--all`; see [install](install.md#taking-forge-off-again) |
| `forge setup [--defaults \| --from FILE]` / `forge setup show [--json]` / `forge setup export` / `forge setup set KEY VALUE` | what a first run needs, asked once and saved as defaults: models (the default profile), review threshold and shadow review, `--sweep`, `--file-issues` and `--reviewer-session` defaults, brief, summaries and retro with their models, forge-ui (ask, always or never; read-only or with controls), this repository's memory (commit, local or off), decision models, storage, the update check and Ripwire. On a terminal only (`--defaults` and `--from` never prompt; without a terminal plain `forge setup` exits 2). `show` lists every answer, where it is stored and the command that changes it; `export` prints them as JSON for `--from` on another machine. Never calls a model; nothing is downloaded or sent unless an answer says so. See [setup](../references/setup.md) |
| `forge ripwire status [--check]` / `install` / `update [--version TAG]` | the optional Ripwire context engine: the installed and latest release (`--check` asks GitHub now), install the latest release, or replace the copy forge installed in `~/.local/bin`; see [Ripwire](../references/ripwire.md) |
| `forge doctor [--spec SPEC [--role R] [--service-tier fast]]` | without `--spec`: the agent harnesses on `PATH`, Ripwire, the skill catalogue and the agents, and which harnesses run additive and isolated agents; with `--spec`, the preflight of one spec (see [forge-dispatch.sh](#scriptsforge-dispatchsh)). No model is called |
| `forge models [--json] [--all] [--latest] [--harness H] [--scan \| --refresh]` | the models this machine can run: each model in the registry with the harnesses on `PATH` that serve it, the efforts forge accepts there and the spec a profile names it by (the alias, or `alias:effort:harness` when its first harness is missing), the models of the providers in opencode's own config (such as a local Ollama), and what the harnesses themselves list. `--scan` asks them (codex through `codex app-server`, `opencode models`, `grok models`, `agy models`, `pi --list-models`, `kimi provider list`; copilot, qwen and vibe have no such list) at the same time, and keeps the answers in `~/.config/forge/models.json`, with the reason of a harness that could not answer; a model only a harness knows is named `id:medium:harness`, and a registry model its harness did not list is marked. `--refresh` also has opencode update its list from models.dev. Each model has a family and a version read from its id; `--latest` keeps the newest of each family on each harness. `--all` lists the ones no harness here runs too. On `PATH` is not signed in; listing calls no model |
| `forge skills scan\|list\|show\|doctor` | the agent skills installed on this machine and which harnesses load them, under what name; `--json` on each. See [skills and agents](skills-and-agents.md#the-catalogue-forge-skills) |
| `forge skills search\|install\|update\|remove` | the skills marketplace ([Giamme/forge-skills](https://github.com/Giamme/forge-skills)): find a skill, install it from its pinned commit into the harnesses that load it (`--dry-run` shows the source, version, license and folders first), update installed ones to the index's versions, remove them. Never replaces a folder installed by hand without asking. See [the marketplace](skills-and-agents.md#the-marketplace). With `--extension ID`, the skill that an [extension of the app](skills-and-agents.md#the-skills-of-the-apps-extensions) brings |
| `forge agents list\|show\|create\|edit\|remove\|check` | named agents: sets of skills from the catalogue, with a mode (`isolated` or `additive`), roles, a fallback and optional instructions, kept for the user or in the repository's `.forge/agents/`. `list --json` (with `--check`, each agent's check; `--no-project` for yours only) and `create`/`edit`/`remove --json` are what forge-ui's Agents screen calls. See [named agents](skills-and-agents.md#named-agents-forge-agents) |
| `forge update` | fast-forward a git checkout and refresh every harness installation; on an npm install it names the npm command instead. See [updating](install.md#updating-all-harness-installations) |
| `forge version [--check]` | the installed version, and whether a newer release is out |
| `forge run plan\|show\|start\|verify\|review\|integrate\|discard …` | plan a run, in one repository or in several, and take it to its end with no agent session: `plan` calls only the planner, stops at the approval table and prints it as JSON with the command that starts the run; `start` runs the approved plan detached; `verify`, `review` and `integrate` run the checks again, have one model read the whole run and take the work into your branch, detached too; `discard` throws a plan away that never ran. Exit 0 ok, 2 usage, 3 refused. See [below](#forge-run) |
| `forge run chat new\|say\|goal\|retry\|hand\|show\|stop\|list\|rm …` | talk a run over with a model you pick before planning it: each answer is one read-only dispatch in the repository (in the first, of several), and `goal` has the model draft the goal for `forge run plan` from the talk. Exit 0 ok, 2 usage, 3 refused, 4 no answer. See [below](#forge-run-chat) |
| `forge runs [--repo DIR \| --all] [--limit N] [--json]` | this repo's recent runs, newest first: run id, kind, age, task states, `N subtasks in M split task(s)` when tasks were split, verification and final review, goal, `after <run>` when the plan was chained, `waiting on <owner>: <id> (<age>)` for each [external step](../references/decompose.md#external-steps) waiting now (`waiting_on` in `--json`), and the run dir. A run in [several repositories](decomposed-runs.md#a-run-in-several-repositories) is listed in each of them. Read-only; the same summaries forge-ui shows. A split task's sub-plan is part of its run and is not listed by itself |
| `forge runs tree RUN_DIR [--json]` | a plan's tasks and, under each split task, its subtasks through every level: status, title, the decision (`split into N`, kept whole, `bounded`) and its reason, the limits of the run, and each sub-plan's directory. Read-only. See [Splitting a task into subtasks](decomposed-runs.md#splitting-a-task-into-subtasks) |
| `forge handoff [show] [RUN_DIR \| --repo DIR] [--json]` / `note RUN_DIR TEXT [--actor A] [--json]` / `claim RUN_DIR --harness H [--session S] [--take-over] [--json]` / `resume RUN_DIR [--take-over] [--harness H] [--session S] [--json]` | the run for the next session. `show` is the default (`forge handoff` and `forge handoff RUN_DIR`); it writes nothing. `--repo DIR`, or no argument inside a checkout, reports that repo's newest registered plan that is live or still has a task not `MERGED`. The report has the run, its option files and `run.flags.json`, scheduler liveness, task states, what needs a person (an `EXTERNAL` step with its owner, done-when line and since when), the last `control.log` changes, tasks left `RUNNING`, notes newest first, the driver and the next commands. `note` appends one line to `handoff.notes.jsonl` (`--actor` defaults to `cli`; whitespace collapses; empty text, text over 2000 characters and text that is not UTF-8 are refused). `claim` requires `--harness H` (`[a-z0-9._-]{1,40}`) and writes `handoff.driver.json` (`harness`, `session`, `since`, `last_seen`); `--session S` is an id with no whitespace, at most 200 characters. A different driver last seen under 12 hours ago is refused unless `--take-over` (one `control.log` line, action `take-over`, actor `cli`, and a dataset `control` event). `resume` claims (`--harness` defaults to `unknown`), follows a live scheduler and starts nothing, restarts nothing for a plan made with Fractal (removed in forge 0.23) and says so, and otherwise saves each stale `RUNNING` task's diff, resets that worktree, marks it `INTERRUPTED` without counting the attempt twice, prepares every `INTERRUPTED` task, does the same for the subtasks of each split task in their own plan, and restarts `run` detached from `run.flags.json`. `show` lists subtasks under their task (`subtasks` in `--json`), and what needs you names a subtask by path with the plan dir to answer it in. Exit 0 ok, 2 usage or not a run dir, 3 no run to report or another driver holds the run; a restart that cannot be launched exits 1. See [from another session](decomposed-runs.md#from-another-session-or-harness) |
| `forge control show\|set\|pin\|unpin\|models\|agent\|agents\|skills\|extensions\|drain\|resume\|stop\|retry\|add\|done PLAN_DIR …` | change a live plan: `set` takes `qa-threshold` (`P0`..`P3`, `none` or `default` for the plan, `inherit` per task), `timeout`, `escalate-after`, `escalate-effort` (`on`/`off`), `verify-retries`, `infra-backoff` (a backoff shape; `none` drops it), `infra-fallback` (`on`/`off`), `max-attempts` (a non-negative integer, `0` = no cap, and only with `--confirm`), `converge-window` (a non-negative integer), `pre-review-tests` (`on`/`off`), `pre-review-parallel` (1-64), `summaries` (`on`/`off`; on a finished run it also starts `forge summarize`; refused while the plan has no summaries model, naming the command that sets one), `summaries-model` (a spec the doctor accepts, or `default` to drop the plan's own: before planning that follows `forge config set summaries.model`, once planned it leaves none, so it is refused while summaries are on), `brief-model` (the same for brief change proposals, refused as `default` while brief is on and nothing would be left), `retry-budget`, `infra-retries` or `max-parallel` (1-64) (the last three only while a scheduler runs; `--task ID` for `qa-threshold`, `retry-budget` and `summaries`, value `inherit` drops the override); `pin PLAN_DIR TASK SPEC` sets the model the task's next full retry uses once (and prints the model id the spec runs), `unpin` drops it. `models PLAN_DIR TIER [--dwarf SPECS] [--qa SPECS]` sets the implementer and/or reviewer of every `low`, `medium` or `high` task that has not started yet (one spec, or a comma-separated pool handed out in task order, as `plan` does, a task's reviewer never being the model that writes it while the pool has another; started tasks and a scripted task's implementer are kept; no live run needed). While a scheduler runs: `drain` starts nothing new until `resume` (a run with nothing left to start ends as usual); `stop [--now]` ends the run once the running tasks finish (`--now` interrupts them; `run` exits 130 without verifying, unless every task had merged by then: it then verifies and exits 0 as usual). With no scheduler live, `stop --now` ends the command at work on the plan: a run that gets ready or is at its checks, `verify`, `review`, `attribute`, a standalone `retry`, or `integrate` until it merges into your branch; given the directory of a solo run, `stop --now` ends that run; `retry PLAN_DIR TASK [--dwarf SPEC] [--steer TEXT]` queues a retry (`--steer`, or `--steer-file F`, `-` for stdin, leaves its implementer a message first, as `steer` does), including a `CONFLICT` task (its reviewed commit is re-based on the integration branch, waiting while a running task works on a conflicted file: no model when clean, else the implementer, `--dwarf` if given, resolves and only the resolution is reviewed; no attempt spent) and a `STALE` task (its `prompt.md` or `approach.md` changed during the attempt: it is re-dispatched with the new text on the same implementer, and `--dwarf` is refused). `retry PLAN_DIR TASK --answer TEXT` (or `--answer-file F`, `-` for stdin) answers a `NEEDS_INPUT` task: 1 to 8000 characters after stripping, no NUL, and not combined with `--dwarf` or `--decide`. On a live run it is queued and the scheduler writes `tasks/<id>/answer.md` and resumes the task; with no live run it prepares the task through `forge-parallel.sh retry --answer-file --no-dispatch` for the next `run` (`forge-parallel.sh retry --answer` itself is unchanged). `--json` prints `{"queued": true, "request"}` when queued and `{"queued": false, "prepared": true}` when prepared. `control.log` records the value `answer` and `answer_chars`, never the text (`--actor` `ui` or `cli`, default `cli`). A `NEEDS_DECISION` task instead needs `--decide retry=N`, `--decide threshold=Pn` or `--decide files+=PATH[,PATH]` (paths no task declares, added to its `files`; logged as `files-added`, refused with nothing queued when another task declares one), or `--dwarf SPEC`, each with `--reason TEXT --approved`; a decision's `control.log` entry has `brief_changed` (whether the brief differs from what the last attempt was given, `null` when none recorded it); `add PLAN_DIR TASK` (a row appended to `tasks.tsv`) queues a request the scheduler applies or refuses. With `--wait`, `retry`, `accept` and `add` say what a live run made of their request: they end once it took or refused it (exit 3, with the reason), or after 30 seconds. `done PLAN_DIR TASK --evidence TEXT [--by NAME]` marks an [external step](../references/decompose.md#external-steps) done, live run or not: the evidence (1 to 4000 characters) goes to `tasks/<id>/external.json` and `results.tsv`, the step counts as `MERGED` and its dependents start; refused for a task forge runs, a step already done, or one whose own deps have not merged (`forge-parallel.sh done` is the same command). `steer PLAN_DIR TASK TEXT` (or `--file F`, `-` for stdin; 1 to 8000 characters, at most 20 waiting) queues a message for the task's next implementer attempt, live run or not: it starts nothing, goes into that attempt's implementer and reviewer prompts, and is logged as `steer` without its text (`--json` prints `{"queued": true, "waiting", "live", "chars"}`); a MERGED task refuses it. `show` (`--json` for JSON) also says whether the run is drained or stopping, prints an `INFRA` task's cause, and, while a scheduler is live, lists each infrastructure pause with its reset and "needs you". The text table lists each task's attempts against its cap (`9/8`, or `9/-` when there is no cap). `agent PLAN_DIR TASK NAME|none|inherit [--role qa]` sets the task's own agent for its next attempt (`none`: without one, `inherit`: the plan's again) and `skills PLAN_DIR TASK +S -S =S [--role qa] [--clear]` forces, blocks or drops single skills for it, live run or not (see [a task's own skills](skills-and-agents.md#a-tasks-own-skills)); `extensions PLAN_DIR TASK +ID -ID [--block ID] [--clear]` gives the task an [extension of the app](extensions.md#in-a-run) or takes one away, for its first attempt or its next one (`--block` is `-ID` where a program cannot pass that, `--clear` takes all away; four at most); `agents PLAN_DIR TIER [--dwarf NAME] [--qa NAME]` does what `models` does for the agent: every `low`, `medium` or `high` task that has not started gets that agent (`none`, `inherit`) as its own, and started tasks keep theirs; `show` lists them under `agents and skills:`, and `show --json` carries each task's `difficulty`, the plan's `agents` and each tier's `agents`. Every change and every request's outcome is logged in `control.log`. Exit 2 invalid input, 3 refused. See [live controls](decomposed-runs.md#changing-a-run-while-it-works) |
| `forge config show [--repo DIR] [--json]` / `forge config set <key> <value> [--repo DIR] [--json]` / `forge config unset <key> [--repo DIR] [--json]` | one view of every config source (registry, the legacy Jev file, decide, the user `features`, the repo's `.forge/verify`, `setup` and `verify-subset`, dataset, `FORGE_*` variables with secrets hidden); `set` / `unset` edit `repo.verify`, `repo.setup`, `repo.verify-subset` (must contain `{files}` or `{changed}`; `--repo` required) and `decide.gate.<gate>`, `decide.gate.<gate>.provider`, `decide.gate.<gate>.model` (`off`, `shadow` or `on`; those write the user level and do not need `--repo`). They also set the user feature keys: `retro` (`off`, `on` or `deep`), `brief` (`off`, `advisory`, `gated` or `strict`), `brief.scope` (`task`, `wave` or `plan`), `brief.model` (a spec), `summaries` (`off` or `on`), `summaries.model` (a spec), `storage.compact` (`auto`, the default, or `off`) and `storage.warn-gb` (gigabytes, `20` by default, or `off`; see [forge du](#forge-du)). Those write the user file and ignore `--repo`; `unset` removes one key. A bad value exits 2 and writes nothing. A model spec is checked for its form when it is set; whether it resolves is checked when `plan` uses it. Unset of a `decide.gate.*` key is refused: set the mode to `off`. `-` as a value reads stdin for the per-repo files. Exit 2 on invalid input |
| `forge config profile list\|show\|create\|edit\|set\|unset\|rm\|use` | named bundles of routing, policy, gates and budget in `decide.json`; see [below](#forge-config-profile) |
| `forge watch [RUN_DIR \| --repo DIR \| --all] [--interval S] [--settle S] [--until-done] [--no-notify] [--exec CMD]` | follow runs live: a line for every task status change, and a desktop notification, `--exec CMD` and the repo's `.forge/on-finish` when a run finishes or fails, a task fails or a final review gives its verdict; see [below](#forge-watch). Read-only |
| `forge runs rm RUN_DIR [--dry-run] [--yes] [--no-archive] [--worktrees] [--branches] [--json]` | delete a run directory but keep what it taught the dataset; see [below](#forge-runs-rm) |
| `forge runs compact [RUN_DIR … \| --repo DIR \| --all] [--logs] [--older-than DAYS] [--dry-run] [--json]` | keep every run and take back what it holds for nothing: leftover review snapshots and, with `--logs`, gzipped log copies; see [below](#forge-runs-compact) |
| `forge du [--repo DIR \| --all] [--top N] [--json]` | what forge takes on disk (run dirs, worktree folders, its data home) and the command that takes each part back; see [below](#forge-du). Read-only |
| `forge worktrees rm PATH… [--branches] [--dry-run] [--json] [--actor {cli,ui}]` | remove `failed` and `finished` worktrees, and leftover folders, by forge-ui's rules (never `--force`; `--branches` is `git branch -d` on a finished worktree's merged branch). Exit 0 when no row failed, 4 when one did, 2 usage. See [below](#forge-worktrees-rm) |
| `forge runs rerun RUN_DIR --dwarf SPEC [--qa SPEC] [--to DIR] [--max-parallel N] [--dry-run] [--run --yes]` | set up the same plan again with another implementer, from the same starting commit; spends nothing unless `--run --yes`; never merges. See [below](#forge-runs-rerun-and-forge-runs-compare) |
| `forge runs compare RUN_A RUN_B [--json] [--no-record]` | two runs of one plan, side by side, per task; records the pair in the dataset |
| `forge memory show\|where\|learnings\|prune\|spend\|forget\|add\|edit REPO …` | a repository's project memory; `where` is the checkout that has it. `learnings REPO --json` lists every learning with what forge does with it (`in_memory`, `waiting`, `stale`, `capped`, `muted`); a learning a person wrote has `manual: true` (the field is absent otherwise). `forget REPO KEY…` (`KEY` is `category:key`; `--dry-run`, `--json`, `--actor ui\|cli`) drops those ledger rows and rebuilds `memory.md`; a missing key is not an error. `add REPO --category verify\|trap\|finding --text T [--path P]…` appends one person row (kept at once). `edit REPO KEY --text T` replaces that learning and keeps its paths; a missing key is an error. `--json` on forget prints `{ok, dry_run, keys: [{key, rows, found}], memory_lines_removed}`; on add and edit `{ok, key, memory_lines_added, memory_lines_removed}`. Exit 0 ok, 2 usage. See [below](#forge-memory-forget) and [project memory](memory.md) |
| `forge issues RUN [--apply] …` | file the review findings a run left open as GitHub issues; see [below](#forge-issues) |
| `forge findings show\|fix\|dismiss\|reopen\|to-file\|dup\|tag\|note\|edit\|triage\|triage-status\|proposals\|apply\|reject REPO …` | every review finding of a repository and what happened to it. `REPO` is a checkout, a linked worktree, or a plan or solo run dir. `triage` is read-only and needs `--spec`. `--actor` is `cli` (default), `ui` or `triage`; `--json` is machine-readable. Exit 0 ok, 2 usage, 3 refused, 1 error. See [below](#forge-findings) |
| `forge screens [show \| on [--start COMMAND] \| auto \| off \| try [--start COMMAND] [--route /PATH]… [--width N]… [--out DIR]] [--repo DIR] [--json]` | how the reviews of a project see its web pages, and what is in the way. `on` lets forge start the project's own server for them, in a throwaway copy: the `dev`, `start` or `serve` script of `package.json` (at the top, or in the web app's own folder), or `COMMAND`, kept in the clone's git config as `forge.screens`. `auto` (the default) opens pages of plain files only, `off` none. `try` opens the pages now, as they are in the folder, and prints the pictures and what stood out: a button that a click does not reach, a script error, a file that did not load, a page wider than the window. `--json` prints `{by, start, pages, off, why, offer, browser, setting}` (`by` is `files`, `server`, `hook` or null), and after `try` `{status, reason, images, dir}`. Exit 0 ok, 1 the page did not open, 2 usage, 3 nothing to turn on or to try. See [what a change looks like](decomposed-runs.md#what-a-change-looks-like) |
| `forge screens capture --name NAME (--url ADDRESS \| --start [COMMAND]) [--route /PATH]… [--crawl [N]] …` | the pages of a running app as plain HTML and CSS, with their fonts and pictures, in `design/captures/NAME`: what [Design](extensions.md#design-and-its-boards) makes boards of. See [below](#forge-screens-capture) |
| `forge pr [RUN_DIR \| --repo DIR] [--texts] [--paths] [--out FILE] [--create [--base B] [--head B]]` | a draft pull-request description for a finished run, on stdout; `--create` opens it as a draft PR with `gh`. A run in several repositories has one for each, and `--repo NAME` keeps to one of them; see [below](#forge-pr) |
| `forge retro note\|report\|issues\|signs\|review PLAN …` | retro notes on what got in a run's way (`plan --retro`): `note` records one by hand (`--type`, `--fixable-by`, `--summary`, and `--command`, `--exit`, `--error`, `--blocking`, `--tried` as needed), `report` writes `retro.md`, and `issues` drafts GitHub issues for forge's own repository and posts only with `--apply --approve HASH`. A pattern `--apply` filed, commented or skipped is not offered again for that run (`--all` does); a run with one not answered yet ends with a line naming `forge retro issues PLAN`, and the orchestrator asks once (#274). With `plan --retro=deep`, `signs` lists the warning signs forge found in the run's own records (`--save` writes `retro/signs.json`; the run does it), and `review PLAN SIGN --outcome forge\|user\|normal\|unsure [--summary S --record FILE --quote TEXT]` records what the orchestrator found; a note needs a quote from a record in the plan dir (#275). `record` is forge's own call after a dispatch. Exit 2 usage, 3 refused. See [retro notes](../references/decompose-opt-in.md#retro-notes-opt-in) |
| `forge brief write\|show\|answer\|stale\|propose\|proposals\|apply\|reject PLAN …` | each task's open questions, asked before it starts (`plan --brief`), and the diff a wider answer waits on. `write` asks the missing ones (`--task ID`, `--jobs N`; `--force` redoes a task that already has `brief.json`). `show` lists them (`--task`, `--json`), parked questions by group and tasks marked `affected by <pid>`. `answer PLAN TASK QID TEXT` records an answer (`--file F`, `--actor`). A task answer goes into the prompt before the task starts and is late after. A parked `wave` or `plan` question is answerable only when `--brief-scope` is at least that wide; the answer is stored and the command prints `forge brief propose`. `stale PLAN TASK` flags dependents' open questions after a merge. `propose PLAN TASK QID` (`--actor`) turns that parked answer into `proposals/<pid>/`, one read-only dispatch. `proposals PLAN` (`--json`) lists every proposal with its state, scope, group, summary, diff and, while `proposed`, the apply line. `apply PLAN PID --approve HASH` (`--actor`, `--no-regenerate`) writes that diff. `--no-regenerate` marks affected tasks and does not regenerate their questions. `reject PLAN PID` (`--reason TEXT`, `--actor`) marks it `rejected` and touches no plan file. Exit 2 usage or an unknown task, question or proposal; 3 when PLAN is not a plan dir, when brief is off (`write`, `show`, `propose`), or when a proposal is refused (`propose`, `apply`, `reject`). See [brief mode](../references/decompose-opt-in.md#brief-mode-opt-in) |
| `forge group show\|retry\|set PLAN …` | a plan's task groups (`plan --groups`, and `plan --group-review`). `show PLAN [--group GID] [--json]` is read-only: every group, and for a `review=group` group its round, status, implicated tasks and, when `NEEDS_DECISION`, the first line of `decision.md`. Exit 3 when there is no `groups.tsv`; exit 2 for an unknown group. `retry PLAN GID [--tasks a,b] [--reason TEXT]` answers an ambiguous `NEEDS_DECISION` (`--tasks` is required; those members become `FAIL`, and so does any member with its own blocking finding) or rearms `UNKNOWN`, `INFRA`, `TIMEOUT`, `INTERRUPTED` or `ERROR` to `INTERRUPTED` so the next run reviews again, with no member attempt spent. An oversized group and one in `CONFLICT` are refused, and the message names the way out: `set … --review task`. `set PLAN GID [--title T] [--goal G] [--review task] [--reason TEXT]` rewrites a group's title or goal (one line each, at most 500 characters, empty for none) or its review and freezes the groups again, logged as `group-set`; refused (exit 3) when the groups or a member's deps or files changed since `plan`. `--review task` is for a group that one review cannot hold (its tasks conflict, or their diff is too large): the next run reviews each of its tasks alone and merges each by itself, with no attempt spent on work that is in. It is refused while a run is live, while the group is under review, once it passed and once it merged. `--reason` is at most 2000 characters, logged in `control.log` with `actor` `cli`. Exit 0 ok, 2 usage or an unknown group or task (including `retry` with no `groups.tsv`), 3 refused (a state this command does not retry, or the control lock busy). A settle that fails returns that command's exit code. See [group review](reviews.md#group-review-opt-in) |
| `forge summarize PLAN [--task ID] [--force] [--json]` | a generated summary per task (`plan --summaries on`), in `tasks/<id>/summary.json`, rewritten only when its facts change. Exit 2 usage, 3 when PLAN is not a directory. See [task summaries](../references/decompose-opt-in.md#task-summaries-opt-in) |
| `forge ui open\|status\|stop` | forge-ui, the run viewer; see [the command group](forge-ui.md#forge-ui-command-group) |
| `forge dash open\|status\|stop\|icon` / `forge dash install [--yes]` | the dashboard app, an optional program: built from `dash/`, or downloaded by `install` from the GitHub release of the installed forge (the program and its window for this machine, about 40 MB, each one's SHA-256 checked against the release's checksums before it goes into forge's data home; asks first, `--yes` off a terminal). Without the program, `open` offers that download on a terminal and otherwise says how to get it and exits 127; after a forge update, `open` offers the matching program. Nothing else changes. Where Windows does not let the app start, as Smart App Control does with programs without a signature, every command of it says so and exits 126, and an app from before the update stays. `open` opens the app in a window of its own (`--tab` for a browser tab), `open FOLDER` a folder as a project, such as `.` in a repository, and `open RUN_DIR` a run. `icon` puts it among your computer's programs, as `install` does the first time, and `icon --remove` takes it away. See [the dashboard app](dashboard.md) |
| `forge dataset …` | every run's inputs and outcomes; see [run dataset](dataset.md) |
| `forge decide …` | decision-model gates, providers, budgets and the privacy floor; see [below](#forge-decide) |
| `forge jev …` | deprecated alias of the old decision-model commands, kept for one release; see [below](#forge-decide) |
| `forge --help` | list the commands; `forge <command> --help` shows each one's options |

### `forge run`

Plans a run and starts it from a plain terminal or a program, with no agent session. The steps are
[`forge-parallel.sh auto`](#forge-parallelsh-auto)'s, split at the approval table: `plan` calls the
planner and stops there, you look at the table, and `start` runs it. The dashboard app plans with it.

```
forge run plan --repo DIR [--repo DIR]… --goal-file FILE|- [--after PLAN_DIR [--at COMMIT]] [--chat CHAT_DIR [--chat-goal N]]
               [--plan-dir DIR] [--replace PLAN_DIR] [--detach] [auto flags…] [-- run flags…]
forge run next PLAN_DIR [--plan-dir DIR] [--replace PLAN_DIR] [--detach] [auto flags…] [-- run flags…]
forge run show PLAN_DIR [--log-lines N] [--planner-events N]
forge run start PLAN_DIR [run flags…]
forge run verify PLAN_DIR [verify flags…]
forge run review PLAN_DIR [--qa SPEC] [review flags…]
forge run integrate PLAN_DIR --approved [--final-review SPEC | --no-final-review] [integrate flags…]
forge run split PLAN_DIR TASK --reason TEXT --approved [--planner SPEC] [--fresh] [--harness H] [--take-over]
forge run split PLAN_DIR --stop
forge run discard PLAN_DIR
```

- **`plan`** makes a new plan dir (`<data home>/plans/<repo name>-<YYYYmmdd-HHMMSS>`, or `--plan-dir`, which
  must be new or empty and outside the repository; the run's branches and worktrees are named after it, so the
  repository's name goes into it in plain letters, digits, `.`, `_` and `-`) and plans in it with `auto`, never with `--approved`: the
  planner is the only model called. Every other flag goes to `auto` as it is (`--planner`, `--profile`,
  `--decompose-level`, `--plan auto|always|never`, plan flags); the run flags after `--` are kept for `start`.
  The goal comes from FILE, or from stdin with `-`, and is kept verbatim as `request.md`. A goal of up to
  30,000 characters takes `auto`'s one-task path unless `--decompose-level` or `--plan always` asks for a
  split, as any goal does with `--plan never`: it becomes a one-task
  plan and no planner is called. `auto`'s output goes to `plan.log` and its exit code to `plan.done`. Without `--detach`,
  `plan` copies that output to stderr, waits, and exits with `auto`'s code; with `--detach` it prints the state
  (`planning`) at once and exits 0, and the planning goes on when the terminal or the program that started it
  closes. `--replace` names a plan the new one takes the place of, one that failed or was not approved: it is
  discarded, as `discard` does, once the new planning has started. `--after` names a plan whose tasks are all
  merged: the new one [goes on from its work](../references/decompose-integration.md#chained-plans), which its
  planner reads, whether or not that work is in your branch yet. `--at COMMIT` starts it from a commit that has that
  work in it instead, such as the merge of your branch and the run whose checks failed (`commit` in the
  `integrate.result` of that try), so that what fails there can be put right there. `--chat` names the
  [planning chat](#forge-run-chat) that the goal comes from and `--chat-goal` the number of the goal's message in it.
  The plan keeps that as its [origin](artifacts.md#the-chat-that-started-a-run), so that the dashboard app can show the chat
  on the run's page; without `--chat` it is the session of the agent in whose shell `plan` runs, where there is one.
  **`--repo` given more than once** is one run that works in
  [several repositories](decomposed-runs.md#a-run-in-several-repositories), 12 at most: the planner reads them all, each task
  changes one of them, and `integrate` takes the work into every one or into none. The plan dir is named after them
  (`api-web-<stamp>`, or `api-web-and-2-more-<stamp>` with four). A planner is asked however short the goal is, so
  `--plan never` is refused. `--at` is then given for each repository that starts elsewhere, as `NAME=COMMIT`: a repository is
  called what its folder is called. Two folders of one repository count as one.
- **`next`** plans the next stage of a goal that PLAN_DIR's planner found
  [larger than one plan](decomposed-runs.md#a-goal-larger-than-one-plan), once PLAN_DIR has merged:
  `forge-parallel.sh next`, with the planner, the models and the run flags of PLAN_DIR, then the flags given here (of a
  flag given twice, the later wins). It goes on from PLAN_DIR's work, and prints, waits and exits as `plan` does. With
  no stage left to plan, or tasks that are not merged, it is refused (exit 3) and leaves nothing behind.
- **`show`** prints the plan's state, as below. It works on any plan dir, made by `plan` or by a `/forge` session.
- **`start`** runs a plan that waits for approval, detached: `forge-parallel.sh run PLAN_DIR` with the run flags
  `plan` kept, then the ones given here (of a flag given twice, the later wins). Nobody watches such a run, so it
  starts with `--infra-retries 5`: it waits until a usage limit has lifted, and goes on by itself. Your own
  `--infra-retries`, or `infra_retries` in the policy of the plan's profile, says otherwise. A limit that lifts in more than
  six hours is not waited for. Its output goes to
  `run-<epoch>.log` in the plan dir and its exit code to `run-<epoch>.done`. The run registers itself as every
  run does, so forge-ui, `forge runs` and the dashboard app list it as they list a run started from a harness.
  It exits 0 once the run started; a second `start` of the same plan is refused, and so is one of a plan whose
  repository is not there any more (exit 3; the plan goes on waiting).
- **`verify`**, **`review`** and **`integrate`** end a run that is over: `forge-parallel.sh verify` (the checks
  again, on the run's own branch), `review` (one model reads everything the run changed) and `integrate` (the
  work goes into the branch the repository is on, once it merges and its checks pass there). Each runs detached,
  as `start` does, with its output in `<command>-<epoch>.log` and its exit code in the `.done` file beside it. One
  that is refused at once, because another command works on the plan or the working tree has changes of its own,
  says why on stderr and exits with its code; else it exits 0 as soon as the work began, also when its answer turns
  out to be no (the checks fail, the branches changed the same lines): `show` has how it ended. A run that stopped
  goes on with `forge handoff resume PLAN_DIR`.
- **`split`** has a planner split one task that has not passed into
  [subtasks](decomposed-runs.md#splitting-a-task-into-subtasks), as `forge-parallel.sh retry --decide split --planner`
  does, and the run goes on with them. It works detached and does not hold the plan: a run at work goes on with its
  other tasks meanwhile and takes the subtasks up, and one that stands still is started again once they are there, as
  `forge handoff resume --harness H` does (`forge-run` unless you name one; `--take-over` goes to it), unless it was told
  to stop in the meantime. The planner is the plan's own (its `--split-planner`, else its `--planner`) unless `--planner`
  names one, and it may keep the task in one piece. `--fresh` sets the work done on the task so far aside. TASK is a
  task, or a subtask by its path (`cart/cart-code`). One task of a run is split at a time. A task that cannot be split
  says why (exit 3), and nobody is asked; else it exits 0, also when the planner is done at once and gave no subtasks:
  `split`, below, has how it ended. `--stop` ends the planner that is asked, and nothing else of the run; `forge control
  stop PLAN_DIR --now` ends it with the run.
- **`discard`** removes a plan dir that `plan` made and that never ran, after stopping its planning when that
  still goes on; a plan that `auto` registered leaves the registry through `forge runs rm --no-archive`. A plan
  that ran is kept: `forge runs rm` removes it, with an archive.

Each command prints one JSON object on stdout (`plan` without `--detach`: once `auto` ended): `plan_dir`,
`state`, `repo`, `repos` (`[]`, or `[{name, path}]` of a run in several repositories, `repo` being the first), `goal` (the
request's first line), `made` (when `plan` made it, in epoch seconds; `null`
for a plan made another way) and `follows` (the plan it goes on from, `{plan_dir, goal, stage, at}`, where `stage` is the
number of the stage it is of a larger goal and `at` the commit that `--at` named, or the list of `NAME=COMMIT` with several
repositories; else `null`), `origin` (what started it, as
its [`origin.json`](artifacts.md#the-chat-that-started-a-run) says; `null` for a plan of an older forge), `extensions` (the
[extensions of the app](extensions.md#in-a-run) that the plan can use: `extensions: [{id, name, about, skill, tools}]`, `tasks`,
which has the ids of each task that uses one, a subtask's under its path, and `first: [{repo, path, files}]`, what is committed
as the run starts; `null` where no extension is on), and by state:

| `state` | When | Also |
|---|---|---|
| `planning` | `auto` is at work | `plan: {pid, log, started}`, `request` (the whole goal) and `log` (the last `--log-lines` lines of `plan.log`, 40 by default) |
| `failed` | `auto` ended without a plan | `plan: {exit, log}`, `failure`, `request` and `log` |
| `stopped` | `auto` was stopped before it ended | `plan: {log}`, `failure`, `request` and `log` |
| `waiting` | planned, and nothing has run | `run_id`, `planner` (its spec; `null` when forge took the goal for one task and asked no planner), `tasks: [{id, title, difficulty, deps, files, dwarf, qa, wave, repo}]` (`repo` is its name in `repos`, `null` in a run of one), `groups: [{id, title, goal, members, review}]` (`[]` for a plan without), `later: [{title, goal}]` (the stages of its goal that are planned after it), `waves`, `screens` (how the reviews see the project's pages: `by`, `start`, `pages`, `off`, `why`, `offer` and `browser` as `forge screens --json` prints them, with `tasks`, the ids whose pages are looked at or ought to be, and `unasked`, the UI tasks that the project's own `.forge/screenshots` passes over; `null` when no task shows on a page, and with several repositories, where each of `repos` has its own), `start: {argv, line}` (the `forge run start` command) and `run_command: {argv, line}` (what it runs) |
| `started` | the run was started | `run: {pid, log, done, exit, alive, at}`, or `null` for a plan run another way, `after: {verify, review, integrate}`, the last of each that `forge run` started, with the same keys, and `split`, the last one it started, or `null` |

`split` is `{task, planner, at, state, waits, ended, parts, text, words, failure}`. Its `state` is `working`, `split` (into
so many `parts`), `whole` (the planner keeps the task in one piece, and `text` is why), `failed` (it gave no subtasks:
`failure`, as below), `refused` (the task went on in the meantime, or the run said no) or `stopped`. `waits` is the forge
command that the subtasks wait for once they are written: `verify`, say.

`failure` says why there is no plan: `text`, a sentence; `code`, `auto`'s exit code (`null`: it wrote none); and
what is known of `cause`, `harness`, `model`, `reset_at` (epoch seconds: when a limit lifts), `hint` (what forge says
to do), `words` (the line that says why), `said` (what the planner answered instead of a plan, or what the plan gates
still miss), `log` (the last lines a person can read) and `repo` (the folder that is the matter in `not_git`, `not_yours` and
`no_commit`). `cause` is one of the [provider's](#scriptsforge-dispatchsh),
or `timeout`, `not_installed` (the planner's harness), `unknown_model`, `no_planner` (neither a flag nor a profile
names one), `not_git`, `not_yours` (the repository is another user's: `words` is the command that allows it), `no_commit`
(the repository has none), `no_plan` (the planner answered without one), `refused` (its plan has a mistake), `sent_back`
(the plan gates sent it back twice) or `unassigned` (no model is set for the difficulty of some of its tasks).

Every state but `started` also gives `planner_events`: the planner's transcript, its last `--planner-events`
events (30 by default), read the way forge-ui reads one. `discard` prints `{"plan_dir": …, "state": "discarded"}`. A refusal prints the plan's state with `error`
added. forge-ui's run summary marks a plan in the `waiting` state with `approval: "waiting"`, and one in the `failed`
state that has tasks with `approval: "failed"`.

Exit codes: 0 ok (`plan`: the plan waits for approval) | 2 usage, or a path that is not a plan dir | 3 refused:
the plan is not in the state the command needs (`start`: it does not wait for approval, or was started
already; `verify`, `review`, `integrate`, `split`: it has no run yet; `split`: the task has passed, runs, is split
already, has a question or is at a limit; `discard` and `plan --replace`: it ran) | `plan` without
`--detach` otherwise exits with `auto`'s code (4 the planner failed or its reply was refused twice, 8 the planner
stopped on an infrastructure failure).

### `forge run chat`

Talk a run over with a model before planning it: the model reads the repository, asks what is unclear and
suggests how to scope the work, and when the talk is done it drafts the goal that `forge run plan` plans. The
dashboard app's chats are these, with forge and with its extensions.

```
forge run chat new --repo DIR [--repo DIR]... --model SPEC [--chat-dir DIR] [--setup FILE]
forge run chat say CHAT_DIR --text-file FILE|- [--context-file FILE] [--image FILE]... [--setup FILE]
                   [--knows FILE] [--model SPEC] [--repo DIR]... [--detach] [--timeout S]
forge run chat goal CHAT_DIR [--model SPEC] [--repo DIR]... [--detach] [--timeout S]
forge run chat retry CHAT_DIR [--setup FILE] [--knows FILE] [--model SPEC] [--repo DIR]... [--detach]
                   [--timeout S]
forge run chat hand CHAT_DIR [--setup FILE]
forge run chat show CHAT_DIR [--events N]
forge run chat stop CHAT_DIR
forge run chat list
forge run chat rm CHAT_DIR
```

- A chat is a folder outside the repository, by default `<data home>/chats/<repo name>-<YYYYmmdd-HHMMSS>`: its
  `chat.json` holds the repository, the model and the messages, and `turns/<n>/` what each answer's dispatch
  left (`prompt.txt`, `side.log`, `side.last`, …). `new` makes one and sends nothing.
- **`--repo` given more than once** makes it a talk about
  [a run in several repositories](decomposed-runs.md#a-run-in-several-repositories): the model is started in the first and reads
  them all. Given to `say`, `goal` or `retry`, it takes the place of the chat's repositories from there on (name those that
  stay too), so a talk about one can become one about several.
- **`say`** adds your message (FILE, or stdin with `-`; at most 32,000 characters) and has the model answer it
  with one `forge-dispatch.sh side` dispatch in the repository: read-only, so the model may read files and run
  read-only commands and changes nothing. When the same model answered last on claude, openclaude or codex,
  the answer continues that model's session and only what is new is sent; otherwise (the first answer, another
  model, a harness without sessions, or a session the harness cannot continue) the prompt carries the
  conversation (the first message and the newest that fit in 120,000 characters), so any harness forge drives
  can take part, and `--model` changes the model from this message on. A spec with no effort gets `medium`. The answer is written
  by a process of its own: without `--detach`, `say` waits for it; with `--detach` it prints the chat at once
  (state `replying`) and the answer still comes when the terminal closes. 900 seconds by default (`--timeout`).
- **What a message is about** goes with it: `--context-file` is a JSON list of `{title, text}` (8 at most,
  8,000 characters in all), and `--image` a picture (4 at most, 5 MB each). The chat keeps both.
- **`--setup`** gives the chat an agent of its own instead of the planning brief, for a program that keeps a
  chat of its own. It is a JSON file: `brief` stands in the place of the planning brief; `agent` is `{name,
  instructions, skills: [{path, name}], mode, fallback}`, with `mode` and `fallback` as in
  [skills and agents](skills-and-agents.md#what-an-attempt-gets); `servers` lists the MCP programs the harness
  starts for this chat, `{name, command, call, env, tools}`; and `about` is kept and shown as it is. The model
  still changes nothing in the repository: what it may change is what those servers let it.
  [How each harness takes one](../references/harnesses.md#tools-for-one-run) says which harnesses can.
  `"commands": "read"` holds the agent to commands that change nothing, for one whose instructions and skills
  somebody else wrote; without it, or with `any`, it may run every command, as in a chat without a setup.
  [What that means for each harness](../references/harnesses.md#an-agent-that-only-reads). Given to `say`, a
  setup takes the place of the chat's own from that message on.
- **`--knows`** is what forge itself is told besides its planning brief, for a program around the chat: a JSON file
  `{text, servers}`, with `text` put below the brief and `servers` as in a setup, for what forge looks up by itself. It says
  nothing of who answers, and holds only while forge does: an agent of a setup is not told it. The app says with it which
  [extensions](extensions.md#what-forge-knows-of-it) there are. The chat keeps it until another takes its place, and a session
  that goes on is told again when it changed. A harness that takes no servers answers without them.
- **`goal`** has the model draft, from the conversation, the goal forge's planner gets: it lands in the chat as
  a message of kind `goal` and in `<chat dir>/goal.md`, for
  `forge run plan --goal-file <chat dir>/goal.md --chat <chat dir>`.
- **`retry`** has the model do the last thing again after it failed or was stopped: answer your last message, or
  draft the goal. What failed leaves the chat, and its files stay in `turns/<n>/`.
- **`hand`** says who answers from then on: who `--setup` names, or forge itself without it. It sends nothing and is no message
  of the talk, and it is refused while an answer is on its way. Whoever answers next reads all that was said, with whose answer
  each was. A harness that keeps sessions keeps one for each of them, so who answers again goes on where they were, and is sent
  only what was said meanwhile.
- **`show`** prints the chat; while the model works, `turn.events` holds what it did so far (its last
  `--events` events, 30 by default, read the way forge-ui reads a transcript) and `turn.text` the text it is
  writing now (claude and openclaude stream it; other harnesses give each message once it is whole), empty while it does
  something else: what it wrote before that is among `turn.steps`. **`stop`** stops the answer on
  its way and keeps what was written of it, **`list`** lists every chat (newest first, without their messages) and
  **`rm`** removes one.
- Nothing is sent from a repository whose `.forge/decide.json` says `"privacy": "never-send"`, nor from a chat that has
  such a one among its repositories.

Each command prints one JSON object (`list`: `{chats: […]}`): `chat_dir`, `id`, `repo`, `repos` (`[]`, or
`[{name, path}]` of a chat about several), `model`, `title` (the
first message's first line), `about` (the setup's, or `null`), `began` (the `about` of who answered first, or `null` for
forge itself), `hands` (how many times `hand` changed who answers), `made`, `updated`, `state` (`idle`, `replying` or
`drafting`), `messages: [{n, role, kind, text, at, model, context, images, steps, seconds, by}]` (`by` is who gave an answer: the `about` of the setup
it was given with, and missing where it was forge itself; `kind` is `message`,
`goal`, `error` when the model gave no answer, with why, or `stopped`) and `turn` (`null`, or `{n, kind, model,
started, events, steps, text}`). An `error` says why in a sentence, and its `failure` has what is known: `code`
([forge-dispatch.sh](#scriptsforge-dispatchsh)'s exit code), `cause` and `hint` where a provider stopped the call,
`reset_at` when its limit lifts, `words` (the line of the log that says why) and `log` (its last lines). A
`stopped` message has `wrote`, as far as the model came with what it was writing then, and both say `asked: goal`
when it was the goal that was asked for. `steps` is what the model did and said on the way to an answer, in that
order: `{kind, title, text, tool, error}`, where `kind` is `tool` (one of the setup's), `read`, `search`, `command`,
`edit`, `web` or `other`, one line each, or `say`: what it wrote before it went on, all of it, in `text`. Exit
codes: 0 ok | 2 usage, or a path that is not a chat | 3 refused: the model is already answering, the repository says
never-send, there is nothing to draft a goal from, or nothing failed | 4 the model gave no answer (`say`, `goal` and
`retry` without `--detach`).

### `forge watch`

Follows runs from the terminal, for when forge-ui is not open or you are away from it.

```
forge watch                       # every run registered for this repo, new ones too; Ctrl-C stops
forge watch RUN_DIR               # one run, until it ends: exit 0 done, 1 failed, 3 its process looks dead
forge watch --all --until-done    # every repo's runs; stop once nothing is running
```

Every task status change prints a line. These events also raise a notification and run the hooks:
a run finishing (`run-done`) or ending with failures (`run-failed`), a task newly failing
(`task-failed`) and a final review's `PASS`/`FAIL` (`review`). They are the events forge-ui's bell
reports, and the runs are read with forge-ui's own reader. The first look at each run is only a
baseline, so a run that was already over, or had not changed for two hours, says nothing. A run
that stops is announced once it has stayed stopped for `--settle` seconds (10), so a task that
fails and is retried automatically is not reported as a failed run (the `task-failed` event still is).
A watch that nobody reads any more (`| head -3`) ends at its next line, with exit `141`.

- **Desktop notification.** `notify-send` on Linux, `osascript` on macOS. With no notifier on the `PATH`, or on Linux
  with no desktop session (`DISPLAY`, `WAYLAND_DISPLAY` and `DBUS_SESSION_BUS_ADDRESS` all unset: a
  server, a container, CI), forge says so once on stderr and the events only print. `--no-notify` or
  `FORGE_WATCH_NOTIFY=off` turns notifications off.
- **`--exec CMD`** runs `CMD` through the shell on every event. **`.forge/on-finish`** in the run's repo
  runs on `run-done` and `run-failed` only, with the repo as its working directory. Of a run in several repositories, each one's runs.
- **The environment** of both: `FORGE_WATCH_EVENT`, `FORGE_WATCH_RUN_ID`, `FORGE_WATCH_RUN_DIR`,
  `FORGE_WATCH_REPO` (of several, the one that the hook or the failed task is of, else the first), `FORGE_WATCH_GOAL`,
  `FORGE_WATCH_TASK` (a `task-failed` event), `FORGE_WATCH_VERDICT`
  (the review's verdict, the failing task's status, else the run's final review or verification status, else
  `PASS`/`FAIL`) and `FORGE_WATCH_MESSAGE`. A hook's output goes to stderr; one that fails or runs
  past 30 seconds is reported there and never stops the watch.
- **`.forge/on-finish` is run only when it is safe.** `.forge/` is usually committed, so a hook that arrived with
  a cloned repository would run code the first time you watch. It runs only when it is executable, owned by you,
  not writable by others, and not tracked by git; otherwise forge says why on stderr and skips it. A hook you want
  to share goes in your own checkout untracked, or is passed with `--exec`.

### `forge runs rm`

Deletes a run directory (a plan dir or a solo run dir) without losing its traces. It holds the
run's own lock from the first step to the last (`schedule.lock` of a plan, `pipeline.lock` of a
solo run), so a run started meanwhile fails to start instead of racing the delete. In order:

1. **preserve**: a strict dataset import of the run; every event must be stored, or nothing is deleted;
2. **archive**: a self-describing `.tar.gz` under `<data home>/archive/` (`--no-archive` skips it);
3. **intent**: the dataset event `run_delete_started`;
4. `--worktrees` removes the run's clean worktrees; `--branches` runs `git branch -D` on its
   branches that no worktree has checked out;
5. the run directory is removed, `run_deleted` is recorded and the run leaves the registry.

What counts as the run's is decided from the run id, not read from the run directory: a worktree
under `<repo>/../.forge-worktrees/<run id>/`, or in
[forge's data folder](artifacts.md) where no folder can be made there, on `forge/<run id>/<task>` or
`forge/<run id>-integration`, or a detached scratch worktree forge left there (`_candidate-<n>` from
`integrate`, `_group-<group>` from a group's review, `_attribute[-<n>]` from `attribute`). forge-ui's
Worktrees screen uses the same rule (`scripts/forge_worktrees.py`). Of a run in several repositories, all of this is looked at in
each one: the worktrees of those after the first are in `_repo-<name>/` beside the first one's, and `--json` gives each branch and
worktree its `repo`. Any other worktree there is
`foreign`, one with uncommitted changes is `dirty`; neither is touched, and a dirty one keeps the run
directory only when `--worktrees` was asked. One that git never finished making, because the computer
went off meanwhile, holds no work and goes with the others. Branches are reported
`merged` or `UNMERGED`, so you see what deleting them would lose. `--dry-run` changes nothing and
reports; `--yes` skips the prompt for the run id (needed without a terminal); `--json` prints one
object, on failure too. Exit 0 ok, 2 refused input, 3 busy or the run is active, 4 failed during
deletion or the run directory was kept (the same command finishes the job).

### `forge runs compact`

Keeps every run on disk, viewable in forge-ui and in the dataset, and takes back what it holds for
nothing. Per run, holding the run's own lock as `forge runs rm` does:

1. **preserve**: a strict dataset import of the run, as `forge runs rm` starts with; if any event cannot
   be stored, nothing in that run is touched;
2. **snapshots**: every review snapshot is removed (a `review` or `review-*` directory with a `.git`, beside
   a `review.base`). Nothing reads one once its review has ended, and since 0.18 forge removes each one
   then; these are older runs' and interrupted reviews' leftovers;
3. **logs** (`--logs`): each dwarf's and reviewer's log copy in its execution record
   (`attempts/<role>-<id>/<role>.log`, 64 KB or more) becomes `<role>.log.gz`, with the same mode and
   times; forge-ui reads either the same way. The logs in task dirs, which running agents write and
   retries read, are never touched;
4. **record**: the dataset event `run_compacted`.

It never touches an active run, a worktree, or anything forge does not create: a dependency install
or a `.git` found inside a run dir is reported with its size (`stray`) and left in place. Name run dirs,
or take every registered run of a repository (`--repo DIR`) or of every repository (`--all`); there an
active run, or one changed within the hour, is skipped. `--older-than DAYS` keeps to runs unchanged that
long; `--dry-run` changes nothing and says what would go; `--json` prints one object. Exit 0 ok, 2
refused input, 3 the one run named is active, 4 failed. On a real 2.3 GB plan dir it took back
2.2 GB, and forge-ui showed every conversation and check as before.

**At run start** (`run` and solo runs), forge starts the same compaction with `--logs` in the background
for the repository's other runs (`storage.compact auto`, the default; `forge config set storage.compact
off` or `FORGE_STORAGE_COMPACT=off` turns it off; `FORGE_KEEP_SNAPSHOTS=1` keeps snapshots), measures the
repository's footprint, and warns on stderr when the last measurement passed `storage.warn-gb` (20 GB by
default; `off` turns it off). A run never waits for it or fails over it. forge never deletes a run on its
own: that stays `forge runs rm`.

### `forge du`

forge knows where to look from its location list, `<config home>/forge/locations.jsonl`
(`scripts/forge_locations.py`): every run dir and worktree forge creates is added as it is made, with its
repository's git dir and main working tree, and marked gone when forge removes it. A checkout deleted by hand or
reached through a symlink hides nothing. It is written whatever `FORGE_DATASET` says (`FORGE_RUN_REGISTRY=off`
turns it off with the registry), and the first `forge du` or `forge runs compact --repo|--all` fills it once
from the run registry and the worktrees on disk. It records what forge did; what is there now is always
read from the disk and git.

What forge takes on disk, for the repository at the current directory, `--repo DIR`, or every
repository (`--all`): each registered run dir (total, review snapshots, logs, other files, anything
forge does not create, and what `forge runs compact --logs` would take back), each run's worktree
folder, and forge's data home (the dataset and its blobs, which are kept, archives, exports, legacy
files). It ends with the commands that take each part back. What a run holds that is at work, or changed
within the hour, is told apart as space for later: a compact of many runs skips it. A run in several repositories is one of
each of them, and with `--all` it counts once. Sizes are disk usage, as `du` counts it;
every file is visited, so a large tree takes a while. It reads only, apart from keeping the totals for
the `storage.warn-gb` check. forge-ui's **Disk** screen shows the same report and, when the server can write, compacts from it after a dry run ([Controls](forge-ui.md#controls)).

### `forge worktrees rm`

```
forge worktrees rm PATH… [--branches] [--dry-run] [--json] [--actor {cli,ui}]
```

Removes worktrees by the rules of forge-ui's Worktrees screen (`ui/forge_ui/worktrees.py` `compute`), the one rule set. It never passes `--force`.

- A `failed` or `finished` worktree whose repository is known is `git worktree remove`. `--branches` also runs `git branch -d` (never `-D`) on a `finished` worktree whose branch is merged. A `failed` worktree's branch stays, and so does an unmerged one: `-d` refuses it.
- An `unknown` row that is a leftover folder (git no longer lists it as a worktree) is deleted as a folder, after checking again that git does not list it and that it still sits under `.forge-worktrees`.
- Every other status is skipped with its reason: its run is active, it has uncommitted changes, it is locked by git, it is the integration worktree of a run not integrated yet, its folder is gone (`git worktree remove` makes git forget it), it is not forge's worktree, it is already removed, it is not a leftover, the path is not a worktree forge knows, or its repository is not known.

The same path given twice is one row. `--dry-run` computes the same actions and changes nothing. `--actor` is who asked, `cli` (the default) or `ui`, recorded with a real removal: a `worktree_removed` dataset event (the actor on the event) and a gone entry in the location list, `forge worktrees rm (<actor>)`. A skip and a dry run record nothing.

`--json` prints one object on stdout, on failure too:

```json
{"ok": true, "dry_run": false,
 "rows": [{"path": "…", "action": "remove", "status": "removed", "reason": null}]}
```

`action` is `remove`, `remove+branch`, `delete-folder` or `none`. `status` is `removed`, `skipped`, `failed` or `would-remove` (the dry run). `reason` is a string, or null when there is nothing to say. `ok` is false when any row is `failed`. A worktree that was removed and whose branch then refused `-d` is `failed`, with the reason that the worktree is gone and the branch stays.

Exit 0 when no row failed (a skip is not a failure), 4 when a row failed, 2 usage. forge-ui's Remove runs this with `--actor ui`. See [Controls](forge-ui.md#controls).

### `forge memory forget`

```
forge memory forget REPO KEY… [--dry-run] [--json] [--actor {ui,cli}]
```

`KEY` is `category:key`, the identity the rebuild and `learnings` already use. Each part is normalised (lowercase, every run of non-alphanumerics collapsed to one space) and neither part may be empty. A repeated key, or two spellings that normalise to one, is a single entry.

It removes those learnings' rows from `.forge/ledger.tsv` and rebuilds `.forge/memory.md` from the ledger that remains. `--dry-run` touches neither file. A key that is not in the ledger is not an error. The command runs when `FORGE_MEMORY=off` too: it is an edit you asked for, not an automatic write.

`--json` prints one object:

```json
{"ok": true, "dry_run": false,
 "keys": [{"key": "trap:alpha thing", "rows": 2, "found": true}],
 "memory_lines_removed": ["- alpha thing [a.py]"]}
```

`rows` is how many ledger rows matched that key. `found` is false when none did. `memory_lines_removed` is the `- ` fact lines a rebuild of `memory.md` loses, in their old order, not a count and not the section headings. `ok` is true on that object. A usage error prints to stderr and exits before any JSON.

A real forget that drops at least one row records a `memory_forget` dataset event (`keys`, `rows`, `actor`). A dry run, and a forget that matches nothing, record nothing. `--actor` is `cli` (the default) or `ui`.

Exit 0 ok, 2 usage (a bad key, an unknown option, a missing repo, or no key). See [project memory](memory.md#scriptsforge-memorysh).

`add` and `edit` write a row a person asked for, so they run when `FORGE_MEMORY=off` too.

```
forge memory add REPO --category verify|trap|finding --text TEXT [--path P]… [--actor {ui,cli}] [--json]
forge memory edit REPO KEY --text TEXT [--path P]… [--actor {ui,cli}] [--json]
```

`add` appends one ledger row and rebuilds `.forge/memory.md`. The row's role is `person` and its run id is `manual-<epoch>` (seconds). `--category` is `verify`, `trap` or `finding`. `--text` is one line, 1 to 300 characters, with no tab; the rebuild then clamps it like any other fact (180 characters, anchor kept). `--path` is repeatable, at most 20: each path is relative, at most 300 characters, and must not contain `..`, a comma, a tab, a newline, or `[` or `]`. The paths are stored on the row, and the first is appended as `[anchor]` when the text has none. A `finding` written this way is injected on that first row, not after a second run. The row is still dropped when its anchor path is gone, and under the cap it is trimmed only after every run fact.

`edit` is a forget of that one learning plus an add, in one rewrite of the ledger and one rebuild. `KEY` is `category:key`, normalised the same way as `forget`. The new row keeps that category, and its key is computed from the new text, so the key you pass and the key it prints can differ. Paths are the old row's paths and anchors, plus any new `--path`, still at most 20; an old path that could not be an anchor is dropped rather than refusing the edit. A key that is not in the ledger is an error and nothing is written.

`--json` prints one object, `{"ok": true, "key": "trap:alpha thing", "memory_lines_added": ["- alpha thing [a.py]"], "memory_lines_removed": []}`. Without it the line is `added <key>` or `edited <key>`. Each command records one dataset event, `memory_add` or `memory_edit` (`key`, `actor`). `learnings --json` sets `manual` to true on a learning that has any `person` row, and omits the field otherwise.

Exit 0 ok, 2 usage (a bad category, text or path, a missing `--text`, a repo that is not a directory, or, for `edit`, a key that is not in the ledger).

### `forge findings`

Every review finding of a repository, and what happened to it. The record belongs to the repository, not to the checkout a run started in. `REPO` is a checkout, a linked worktree, or a plan or solo run dir. `FP` is the 12-hex fingerprint `show` prints. Every subcommand takes `--actor {cli,ui,triage}` (default `cli`) and `--json`.

```
forge findings show REPO [--status S]… [--online]
forge findings fix REPO FP… [--commit SHA] [--reason TEXT]
forge findings dismiss REPO FP… --reason TEXT
forge findings reopen REPO FP…
forge findings to-file REPO FP… [--title T] [--body-file F]
forge findings dup REPO FP --of FP
forge findings tag REPO FP… (--add | --remove) TAG… [--]
forge findings note REPO FP TEXT
forge findings edit REPO FP [--severity P0|P1|P2|P3] [--text-file F]
forge findings triage REPO --spec S [--timeout N] [--max-findings N] [--detach]
forge findings triage-status REPO [N]
forge findings proposals REPO [N]
forge findings apply REPO N PID --approve HASH [--plan-dir DIR] [--prepare]
forge findings reject REPO N PID [--reason TEXT]
```

`show` lists every run of the repository (the same collection as `forge issues --all-runs --include-plausible --include-dismissed`). It is offline unless `--online`, which asks GitHub which findings are already filed. `--status S` is repeatable; `open` keeps both `open` and `to-file`. Any other name keeps that status, and an unknown name keeps nothing. Rows are worst severity first, then the newest plan. A line is `fp  status  severity  tags  file:line  summary`. Tags are the record's tags when it has any, otherwise the default for the file.

`fix` marks findings `fixed`. It needs `--commit` (7 to 64 lowercase hex characters), `--reason` (at most 500 characters), or both. `dismiss` marks them `dismissed` and requires `--reason` (at most 500). `reopen` marks them `open`. `to-file` keeps a draft issue: `--title` is at most 200 characters, `--body-file` is a file (not `-`) of at most 20000 characters. `dup` marks one finding a duplicate of `--of`; a finding cannot duplicate itself. A status change clears that entry's reason, commit, issue url and `duplicate_of`, and keeps its tags, note, edit and draft.

`tag` adds or removes tags. Exactly one of `--add` or `--remove`. `--` separates fingerprints from tags; without it, tags follow the flag and fingerprints precede it. A tag matches `^[a-z][a-z0-9-]{0,23}$`. A finding holds at most 8. `note` sets the note (at most 2000 characters); empty text clears it. `edit` needs `--severity`, `--text-file` (at most 4000 characters, not `-`), or both. The replacement is stored on the record as `edit` and does not rewrite the review. A repeated fingerprint counts once. One fingerprint that is not 12 hex characters refuses the whole command.

A change that leaves an entry as it was is reported unchanged and is not written. `--json` on these commands prints `{ok, op, changed: [{fp, before, after}], unchanged}`. Without it the line is `<op>: N changed, M unchanged`.

The record is `${XDG_STATE_HOME:-~/.local/state}/forge/findings/<identity key>.record.json` (`{"version": 1, "findings": {fp: entry}}`). An empty or relative `XDG_STATE_HOME` counts as unset. The identity key is 16 hex characters of the repository root, shared by every checkout. Beside it: `<key>.record.log.jsonl` (one JSON line per change) and a `finding_record` dataset event per change (fail-open). `<key>.lock` is the same lock `forge issues --apply` takes; a busy lock is retried for 10 seconds, then refused. Old per-checkout dismissals (`<checkout key>.json`) are merged in on read as `dismissed` and never written again.

A fingerprint counts the repository's GitHub name in, so a repository that is pushed to GitHub, renamed there or moved to another owner has another one for each finding. The record keeps the names it had (`"names": ["owner/repo", …]`, the one it has now first), and the next listing, by `show`, `forge issues` or an app, moves each entry to the fingerprint its finding has now, with a line in the log whose `op` is `renamed`. What a triage proposed goes along too, so read its proposals again for their hashes.

Stored statuses are `open`, `to-file`, `filed`, `fixed`, `dismissed` and `duplicate`. `open` in the record means reopened. An entry may also hold `tags`, `note`, `edit` (`severity`, `text`) and `draft` (`title`, `body`). A tag, note or edit on a finding the record has not seen stores it as `open`, and that hides a swept mark or an old dismissal the same way `reopen` does. `filed` is what `forge issues --apply` records, with the issue url; there is no findings subcommand that files.

The status `show` prints is the first of these that answers:

1. The record, when it is `duplicate`, `dismissed`, `fixed`, `filed` or `to-file`. A record of `open` does not stop here: a filed issue in step 2 still shows, and a swept or old dismissal does not.
2. The issues listing: filed and `CLOSED` is `fixed`, filed is `filed`; unless the record reopened it, swept is `swept` and an old dismissal is `dismissed`.
3. A review row, which `show` does not pass. forge-ui does: a shadow review is `shadow`, an unlabelled one (`UNSTATED`) is `unlabelled`, a superseded one is `superseded`.
4. `open`.

Only `open` and `to-file` count as open. Default tags, when the record has none, come from the path, first match: `tests` (a `tests/` or `test/` directory, or `test_*`, `*_test.*`, `*.test.*`), `docs` (`docs/`, `site/`, `*.md`), `infra` (`.github/`, `ci/`, `scripts/forge-install`, `Dockerfile`, a root `*.yml` or `*.yaml`, a name starting with `install`), `ui` (`ui/`, `web/`, `frontend/`, `static/`, or `*.js`, `*.ts`, `*.tsx`, `*.css`, `*.html`), otherwise `backend`. No path gives no tag.

`triage` asks one read-only model to propose what to do. `--spec` is required, named as `forge --dwarf` names a model. `--timeout` is seconds, default 3600, and must not be negative. `--max-findings` is 1 to 2000, default 400: the open and `to-file` findings, worst then newest. The dispatch is `forge-dispatch.sh side` (kind `triage`), after `doctor --spec S --role side`. It is refused when no finding is open for it to read (an open finding of a task that still runs is not), when `FORGE_TRIAGE` is off, when the repository's privacy floor says never send, when the repository has no checkout to read, when a triage is already `running`, or when 200 triage dirs already exist. Nothing in a triage edits a finding, a file, a memory or an issue.

Each triage is `${XDG_STATE_HOME:-~/.local/state}/forge/triage/<identity key>/<N>/` with `state.json`, `findings.json`, `prompt.txt`, `proposals.json` and `done`, plus the dispatch's `side.last` and `side.resolved`. `state` is `running`, then `done` or `failed` (with `reason`, and with `detail`: one line of what the harness or the model said, when it said something). A `running` triage whose process is gone, or whose `done` exists, reads as `failed` with reason `lost`. The model replies once and, if the `forge-triage` block is unusable, once more; an empty proposal list is a successful `done`. `--detach` returns at once (`{"triage": N, "state": "running"}`, exit 0) and the job continues in its own session. That job is the internal `_triage-job` command, which `--help` does not list; it writes its exit code to `done`. Without `--detach` the command waits and exits 1 when the state is `failed`.

`triage-status` and `proposals` read triage `N`, or the newest when `N` is omitted. `proposals` prints `proposals.json`. Each proposal has `id` (`p1`, `p2`, …), `hash` (12 hex characters), `state` (`pending`, then `applied` or `rejected`) and one kind:

| Kind | Carries | Approving it |
|---|---|---|
| `duplicate` | `fp`, `of`, `why` | marks `fp` `duplicate` of `of`, reason `why` cut to 500 characters |
| `fixed` | `fp`, `evidence`, `commit` | marks `fp` `fixed`, reason `evidence` cut to 500 characters; `commit` is kept when it is 7 to 64 lowercase hex characters |
| `tag` | `fps`, `tags` | adds those tags |
| `issue` | `fps`, `title`, `body` | marks them `to-file` with that draft. GitHub is never contacted |
| `plan` | `fps`, `title`, `request`, `plan` | writes a plan dir and prints the command that would run it. Nothing is dispatched |

`apply REPO N PID --approve HASH` applies one `pending` proposal. `HASH` is the hash `proposals` shows; it is checked against the proposal as it is now, and a mismatch is refused with nothing written. The record is written with actor `triage`. The person who asked is `decided.actor` on the proposal (`decided` is `{at, actor}` and, for a rejection, `reason`). A `plan` approval writes `request.md` and a plan `forge-planner.py parse` has accepted. `--plan-dir` chooses the directory; the default is `${XDG_STATE_HOME:-~/.local/state}/forge/plans/<identity key>/triage-<N>-<pid>`. The directory must not already exist; when an approval that was stopped midway left the default one, the next name is taken (`-2`, `-3`, …). Findings that have no note get the note `in plan <dir>`. The command prints the plan dir and `bash scripts/forge-parallel.sh plan <dir> --repo <checkout>`. With `--prepare` it runs that step too: the plan then waits as one that [`forge run plan`](#forge-run) made, in the lists of plans, and the command prints `forge run start <dir>`. When forge cannot plan it, for one because no default profile says which models do its tasks, the approval is refused, the directory is taken away and the proposal stays `pending`. `reject` marks one `pending` proposal `rejected`. `--reason` is at most 500 characters. A proposal that is not `pending`, an unknown triage or id, or a fingerprint that is not a finding of the repository now, is refused and left as it was.

`show --json`:

```json
{
  "repo": "owner/repo",
  "root": "/path/to/repo",
  "key": "0123456789abcdef",
  "findings": [
    {
      "fp": "a1b2c3d4e5f6",
      "status": "open",
      "severity": "P2",
      "tags": ["backend"],
      "file": "src/app.py",
      "summary": "widget drops events on retry",
      "record": null
    }
  ],
  "notes": [],
  "warnings": []
}
```

Each finding is that object plus the `forge issues --json` fields (`confidence`, `origin`, `plan`, `plan_dir`, `task`, `text`, `reviewer`, `commit`, `review`, `filed`, `swept`, `dismissed`). `record` is the record entry, or null.

`proposals --json` prints `proposals.json`:

```json
{
  "triage": 1,
  "spec": "alias:high",
  "at": "2026-11-16T12:00:00Z",
  "proposals": [
    {
      "id": "p1",
      "hash": "0123456789ab",
      "state": "pending",
      "kind": "duplicate",
      "fp": "aaaaaaaaaaaa",
      "of": "bbbbbbbbbbbb",
      "why": "same cache defect"
    }
  ]
}
```

Exit 0 ok, 2 usage (the command line is not usable; nothing was written), 3 refused (the record or the triage refuses the change; nothing was written), 1 error. A triage that finishes `failed` exits 1 after printing its state. A usage error, a refusal or an error the command reports itself prints `forge findings: …` on stderr, and with `--json` also `{"ok": false, "error": "…"}`.

### `forge runs rerun` and `forge runs compare`

`forge runs rerun <run-dir> --dwarf SPEC` answers "would this plan have gone better on another
model?" with the same tasks, prompts and options. It copies the plan into a new directory
(`<run-dir>-<spec>`, or `--to`), puts SPEC on every task (`--qa` changes the reviewer too; by
default each task keeps its own, so one thing changes), and prepares it the way `forge-parallel.sh
plan` does. The new run's integration branch `forge/<new id>-integration` starts at the commit the
original run started from (`integration.base`), not at wherever your branch is now, so both runs
see the same code. Exploratory routing is off for it (`--explore 0`), or some tasks would run on
a third model.

It spends nothing: it prints a warning that a second run costs a second run's tokens, what the
original run recorded for these tasks, the [plan forecast](dataset.md) for the new model when the
dataset has history, and the command that starts it. `--run --yes` starts it (`--run` alone is
refused, so the cost is read first); `--dry-run` creates nothing at all. It never merges: the
rerun only writes its own `forge/<new id>…` branches and worktrees, and your branch, the original
run and its branches are not touched. A plan that has a task still `RUNNING`, a solo run (no task
table), a plan that never started, and a plan made with Fractal (removed in forge 0.23) are refused, and a rerun that fails to
set up is removed again. Exit 0 ok, 2 bad input, 3 refused.

A run in several repositories is copied in each of them, from the commit that it started from there.

`forge runs compare <run-dir-A> <run-dir-B>` sets two runs of one repository, or of the same several, side by side per
task: status, attempts, tokens and time (from the dataset, when the runs are in it) and the lines
added and deleted on the task's branch. It writes the pair as one `comparison` event to the dataset
(`--no-record` skips that; the same pair twice is one event; a run that has not attempted a task
yet is shown but not recorded). `--json` prints everything. One pair of runs is one sample: a task
that passed on one model and failed on the other may have just been the model's day, so read it
as what happened, not as which model is better. Nothing routes on it.

### `forge issues`

`forge issues <plan dir, task dir, review dir, known_issues.md or qa.last>` drafts one GitHub
issue per finding the run left open (`--group task|run` for fewer) and files them only with
`--apply`. The findings are the CONFIRMED ones the threshold tolerated (origin
`tolerated`), the CONFIRMED ones a person accepted with `accept` (origin `accepted`, with
their own issue text: a person accepted the work over the reviewer's verdict), PLAUSIBLE
ones with `--include-plausible`, and what the whole-run review left open. A whole-run
review the integration branch has moved past is outdated: the issue says so and names the
tasks that merged after it. Each issue carries a hidden
fingerprint, so a finding is never filed twice, by this command or by gh-proman, also when
the repository was renamed on GitHub in between. Also:
`--min-severity`, `--repo`, `--lang`, `--label`, `--confirm-new`, `--max-issues` (default 10; pass
the size of a `--only` selection), `--title` (one issue of all that is drafted, with that title).
Findings kept to file with the same draft, as a triage's issue keeps them, are one issue too.
A run in several repositories is listed, filed and marked in each of them: a finding is an issue of the repository that
its file is in, and `--repo` files them all in the one it names.

| Flag | Does |
|---|---|
| `--json` | machine-readable output; `findings` lists each one with its fingerprint, severity, origin (`tolerated`, `accepted`, `review` or `plausible`), task, `review`, `swept` (`{task, finding}` when the run's finding sweep fixed it; such a finding is never drafted), `filed` state, `dismissed` mark, `record` (the finding-record entry, or null) and `status` (`open`, `to-file`, `filed`, `fixed`, `dismissed`, `duplicate` or `swept`). A whole-run finding's `review` is `{name, outdated, merged_since}` (`outdated` is null when the review has no verdict or the plan has no accepted integration commit; `merged_since` is empty unless the review is outdated). Every other finding has `review` null. `online` is true when GitHub was asked for the filed state: false under `--offline`, and for a repository with no GitHub remote. Of a run in several repositories each entry has its `repo`, the name in the run, and `repos` is `[{name, repo, online}]`, `repo` being the GitHub name |
| `--offline` | never run `gh`: no filed state, commit publication judged from local refs |
| `--only FP` | keep only these 12-hex fingerprints (repeatable or comma-separated) |
| `--all-runs` | read `RUN` as a repository (or a plan dir naming one) and collect every run of that repository: the main checkout, linked worktrees, and checkouts that are gone. The newest plan wins for a finding present in several |
| `--to-file` | keep only findings whose record status is `to-file`. A draft title replaces the generated one and the draft body follows under Notes. May be combined with `--only`: both must match |
| `--dismiss FP`, `--undismiss FP`, `--reason TEXT` | mark findings as needing no work (or take it back), then exit; no network. `--dismiss` writes status `dismissed` on the finding record and `--undismiss` writes `open`. A fingerprint that matches no current finding is accepted |
| `--include-dismissed` | draft dismissed findings too |

Findings, dismissals and the `filed` mark belong to the repository, not to the checkout the run
started in. The record is `${XDG_STATE_HOME:-~/.local/state}/forge/findings/<identity key>.record.json`
(see [forge findings](#forge-findings)). Old `<checkout key>.json` dismissal stores are read and never
written. A finding that is `filed`, `fixed` or `duplicate` is never drafted, and `--apply` records
`filed` with the issue url. When the run's checkout is gone, the command uses the repository root, and
the GitHub slug is `origin` of the first checkout of that repository that still exists. That checkout
is the only one asked: no `origin`, or an `origin` that is not a GitHub `owner/repo`, ends the search.
`--repo` still overrides it; `--apply` needs a slug.

Two filers for one repository at once would both see a finding as unfiled, so `--apply` takes a
repository lock from the issue lookup to the last `gh issue create`, and each dismissal takes it
around its write. A busy lock is retried for 10 s, then exit 3. Exit 0 ok, 2 usage or a `gh` or
record-store error, 3 busy.

### `forge pr`

Writes the pull-request description a finished run deserves, from what the run recorded, so the PR
that proposes its integration branch says what was built and what was not.

```
forge pr                                  # the newest finished run of this repo, on stdout
forge pr RUN_DIR --out pr.md              # a given run, also written to a file
forge pr | gh pr create --draft --body-file - --title "…"   # your own gh call
forge pr --create --base main             # gh pr create --draft, on forge/<run id>-integration
```

The body has the goal, a table of the tasks (status, difficulty, implementer, reviewer), the tasks that
did not merge, the verification status and the final review's verdict (marked when tasks merged after
it), the final review's open findings (severity, location and headline, worst first) and the integration
branch with the commit it forked from. The suggested title (the goal's first line) goes to stderr.
A run that still has running or pending tasks is refused; solo runs have no tasks or integration branch
to describe and are refused too.

A run in several repositories has a description for each one that it changed, with that one's tasks, checks and findings,
and it names the others, which have to be merged with it. `forge pr RUN_DIR` prints them one below the other, and `--repo NAME` (or
the repository's folder) keeps to one, which `--out` needs. Without RUN_DIR it is the one that you are in. `--create` opens a
draft in each, once every one of the branches has an upstream.

- **Private text stays out**, as in `forge ui export`: the request, the prompts and the deferrals
  (`--texts` adds the request and the deferrals) and local paths, which are cut to their last component
  (`--paths` keeps them). The goal, task titles and finding headlines are kept: read the body before it
  goes anywhere public.
- **`--create` is the only thing that does more than print.** It runs `gh pr create --draft` in the
  repo, for `--head` (default `forge/<run id>-integration`) and `--base` (default gh's). It never pushes:
  the branch must already have an upstream (`git push -u origin <branch>`) or forge says so and stops.
  Without `--create` neither `gh` nor the network is used.

### `forge screens capture`

Writes down what the pages of a running app show, for a design board. forge opens each page in the browser of this
computer and keeps the elements that are there, the CSS that dresses them, the fonts and the pictures. Then it opens
what it has written, with no network and no scripts, and says how much of it stands where it stood.

```bash
forge screens capture --name shop --url http://localhost:5173                          # its start page, in a wide window and a phone's
forge screens capture --name shop --url http://localhost:5173 --route /orders --route /settings --scheme both
forge screens capture --list --crawl --url http://localhost:5173                       # which pages it has; takes none
forge screens capture --name shop --url http://localhost:5173 --crawl 12               # and all of them
forge screens capture --name shop --url http://localhost:5173 --route /orders --step 'press "Filter"' --state 'Filter open'
forge screens capture --name kit --url http://localhost:6006 --stories --match 'Button*'     # a Storybook, one screen a story
forge screens capture --name shop --start                                              # starts the project's own server for it
forge screens capture --name shop --url https://app.example.com --visible              # opens a window: sign in, walk around, take screens
```

| Option | Does |
|---|---|
| `--name NAME` | what the capture is called: lower case letters, digits and dashes |
| `--url ADDRESS` | an app that runs, `http://` or `https://`. Where the address has a token in it, as a link that lets you in has, every window goes through it first, and the token is written nowhere |
| `--start [COMMAND]`, `--here` | start the app: `COMMAND`, the one that `forge screens on` keeps, or the `dev`, `start` or `serve` script of `package.json`. It runs in a throwaway copy of the project, as for a review; `--here` runs it in the project's own folder, which has its `.env.local` and the like |
| `--route /PATH` | a page, again for more of them; `/` when there is none. `--routes=/,/orders` is the same in one word, and `--routes=` with nothing after it finds them |
| `--crawl [N]`, `--list` | find the pages: the links of each page forge comes to, those of the app's router and its `sitemap.xml`, at most N (20). Of pages that are one of many (`/orders/1`, `/orders/2`) it takes one. It never follows an address that does something, such as `/logout`. `--list` only says what it found |
| `--width N`, `--widths=N,N` | the window's width; 1440 and 390, and 800 for a story |
| `--scheme light\|dark\|both`, `--schemes=light,dark` | which look. Where the page does not follow the system, forge sets the class or attribute that its CSS asks for (`.dark`, `[data-theme="dark"]`) |
| `--step "…"`, `--state NAME` | what to do first, in this order: `press "Filter"`, `type "Search" "tea"`, `hover "Menu"`, `wait "Saved"` (or `wait 2`), `scroll`. The screen stands beside the page as it opens, under the name of the state |
| `--stories`, `--match PATTERN`, `--limit N` | a Storybook: one screen for each story, the stories of a component together, at most 60 |
| `--visible`, `--signed-in`, `--forget` | `--visible` opens a window where you sign in and walk around, with a bar that has **Take this screen** and **Done**. The sign-in stays in a browser profile of this project, in forge's data folder; `--signed-in` uses it for a capture without a window, and `--forget` deletes it |
| `--keep-data` | leave personal data as it is |
| `--out DIR` | another folder than `design/captures/NAME` |

**Personal data is replaced, unless you say `--keep-data`.** Email addresses, telephone numbers, amounts of money, long
numbers, ids and keys become others of the same shape, the same for the same value on every screen, and so do the names
of people where something beside them says that they are one: an email address, a picture, the head of a column, the
name of a field. Pictures of people become a neutral drawing. What a password field holds is never written down. forge
cannot tell every name from the name of a thing: it lists the texts that it left and was not sure of (`kept`), and what
came along as a picture, such as a chart or a map, with whatever it shows (`problems`). Look at both before you share a
capture.

`design/captures/NAME` has a `capture.json`, a folder for each screen with `<width>-<scheme>.html`, `.css` and `.png`,
and `assets/`. It holds a `.gitignore` that keeps all of it out of git. The HTML has no scripts and none of the hidden
parts; the CSS has only the rules that the page uses, without layers and nesting, and the tokens of its root in all
their looks. A screen that is taken again takes the place of the old one, and the others stay.

`--json` prints a line for each view, `{at, of, screen, width, scheme, match}`, and at the end `{status, reason, dir,
name, match, screens, scrubbed, kept, problems}`; `match` is the share of the elements that stand where they stood.
With `--list` the last line has `routes: [{route, title, like}]` instead. After nine minutes a capture with `--json`
begins no new screen, and says which are left. Exit 0 there are screens, 1 none came out of it, 2 usage, 3 it cannot be
done here as things are.

### `forge decide`

Per-gate decision models. The setup — precedence, what each gate does, budgets, the privacy
floor and migration — is in [Decision models](../references/decision-models.md#setup). How a
gate is measured before it turns on (labels, `report`, `replay`, the promotion rule and the
request cache) is in [Measuring a gate](../references/decision-models.md#measuring-a-gate).

| Command | Does |
|---|---|
| `status [--repo DIR] [--json]` | each gate's effective mode and which level set it, providers (`present` or `missing` key), caps and today's spend, privacy floor. A gate that is `on` without a passing replay is shown as `forced`. Never writes |
| `gate GATE off\|shadow\|on [--force] [--provider P] [--model M] [--profile NAME \| --repo DIR]` | set one gate. Gates: `drift`, `forward`, `prompt`, `coverage`, `retry-addressed`, `dwarf-message`, `attribution`, `findings`, `memory-curate`, `memory-slice`, `memory-stale`, `verify-discover` (what each does when `on`: [Gates and modes](../references/decision-models.md#gates-and-modes)). With no `--provider`, a gate uses the legacy transport (`jev.json`'s endpoint with `TYPESAFE_API_KEY` or `jev.json`'s key, or Cloudflare for a site `jev.json` maps there); name a provider to choose where requests go. Without `--repo`, writes the user file and migrates `jev.json` first. `--profile` writes that profile in the user file; a name only a built-in or repo profile has is refused (copy it first with `forge config profile create NAME --from SOURCE`). `on` needs a passing replay for the provider and model it resolves to, else it is refused (exit 3). `--force` turns it on anyway, and it shows as forced (see [measuring a gate](../references/decision-models.md#promotion)) |
| `provider add jev\|clef --name N [--url U] [--account-id A] [--model M] [--context N] [--price X] [--deadline S] [--local] [--key-stdin \| --key-env VAR]` | add a hosted or local provider. A key is never an argument: one line on stdin or a terminal prompt is written to `keys/<N>.key` mode `0600`, or `--key-env VAR` stores the variable name and reads it at request time |
| `provider list [--json]` | configured providers |
| `provider rm N` | remove a provider no gate uses, and the `keys/<N>.key` it wrote |
| `budget [--run tokens=N,usd=X] [--daily tokens=N,usd=X] [--repo DIR]` | show the caps and today's spend, or set them. `--daily` is user-level; a repo file takes only `--run`. `none` clears a cap |
| `privacy never-send\|allow --repo DIR` | set or remove that repo's privacy floor. `never-send` turns every gate off for that repo and beats every other level |
| `doctor [--live] [--json] [--repo DIR]` | stale settings. Exit 1 on a problem. `--live` probes each provider unless the privacy floor is on |
| `migrate [--force] [--json]` | copy `jev.json` into the user `decide.json`, once. `--force` replaces that file from `jev.json` again |
| `report [--runs N] [--run DIR]... [--site S] [--all] [--json]` | per site, over the newest N runs of this repo (default 10; `--run` names directories, `--all` reads every repo): calls, cache hits, errors, skips, tokens, cost, and how often the gate fired and was right on the free labels. Read-only, asks no model. See [measuring a gate](../references/decision-models.md#forge-decide-report) |
| `replay --site S --provider P --model M [--runs N] [--send] [--workers 3] [--seed 7] [--margin 0.02] [--json]` | re-asks the site's labelled requests on provider P and model M. Without `--send` it is a dry run that sends nothing; with it, it asks the unanswered requests, judges the answers on the newer half of the runs, and records the result that `gate on` reads. Charged to no budget. See [measuring a gate](../references/decision-models.md#forge-decide-replay) |

`--repo` defaults to `FORGE_DECIDE_REPO`, else the git top level. Exit 0 ok, 2 usage, 1 a
failed doctor check or a config file that cannot be read, 3 a refused `gate on`.
`forge config set` writes the same user-level gate fields as `decide.gate.<gate>`, `decide.gate.<gate>.provider` and
`decide.gate.<gate>.model`.

A write to the user file migrates `jev.json` first: `gate` without `--repo`, `provider add`,
`provider rm`, and `budget` when `--run` or `--daily` changes the user file. `provider list`,
a bare `budget`, `status` and `doctor` do not.

`forge jev` is the deprecated alias, kept for one release. `setup`, `sites`, `enable`,
`disable`, `status` and `doctor` print the `forge decide` command and then run the old one.

### `forge config profile`

A profile is a named bundle of routing, policy, gates and budget, stored in `decide.json`.
One name resolves user, then repo, then built-in: a user profile hides a repo profile of
the same name, which hides a built-in. The built-ins `balanced` and `lite` are read-only
and carry the [recommended routing](models.md#recommended-routing). `forge config profile
show balanced` prints `balanced`; `lite` is the same with `sonnet:low` implementing the high tier too.

```
forge config profile list [--repo DIR] [--json]
forge config profile show NAME [--repo DIR] [--json]
forge config profile create NAME (--from OTHER | --from-run PLAN | --file F) [--repo DIR] [--json]
forge config profile edit NAME --file F [--repo DIR] [--json]
forge config profile set NAME KEY VALUE [--repo DIR] [--json]
forge config profile unset NAME KEY [--repo DIR] [--json]
forge config profile rm NAME [--repo DIR] [--json]
forge config profile use NAME [--repo DIR] [--json]
forge config profile use --none [--repo DIR] [--json]
```

Without `--repo` the command reads and writes the user file,
`${XDG_CONFIG_HOME:-~/.config}/forge/decide.json`, and `list` and `show` see that file plus
the built-ins. `--repo DIR` uses `<repo>/.forge/decide.json`. A repo-only profile is not
visible, and cannot be copied, without `--repo`.

The effective default is the user file's `default_profile`, else the repo file's. A user
default hides a repo default even when `--repo` is passed. `use --none` clears
`default_profile` only in the file that command writes, so clearing the user default
reveals a repo default.

A name is 1–64 characters of letters, digits, `.`, `_` or `-`, and starts with a letter or
a digit.

| Subcommand | Does |
|---|---|
| `list` | one line per winning profile: name, level (`user`, `repo` or `builtin`), `default` when it is the effective default, `shadows` the levels it hides, and `cannot be used` with why, for one written by hand that a run would refuse. A file or a profile that was skipped, and a default that is not found, are said on stderr. `--json` is `{default: {name, level}, profiles: [{name, level, shadowed, default, problems}], errors}`; `name` and `level` are null when no default is set. `problems` does not ask whether forge can run each model: `create`, `edit` and `use` do |
| `show NAME` | the winning body, its level, what it shadows, and whether it is the default. `--json` adds `body` |
| `create NAME` | exactly one of `--from OTHER` (a copy of a profile `show` can see), `--from-run PLAN` (routing and policy taken from that plan's files, with a frozen `profile.json` filling policy keys no file has), or `--file F` (`-` reads stdin). The body must be at most 1 MiB. Refuses a name that already exists at this level |
| `edit NAME --file F` | replace the body stored at this level. `-` reads stdin |
| `set NAME KEY VALUE` | set one dotted routing or policy key. `routing.escalate_effort` and `policy.review_fixes` are `on` or `off`. Pools, `policy.shadow_qa` and `policy.fast` are comma lists |
| `unset NAME KEY` | remove that key. An empty section is dropped |
| `rm NAME` | delete the profile stored at this level; this level's `default_profile` goes with it unless another copy of the name is left (a lower level's or a built-in) |
| `use NAME` | write `default_profile` at this level, after the body validates |
| `use --none` | clear `default_profile` at this level |

`set` and `unset` accept `routing.dwarf.<tier>`, `routing.qa.<tier>` (`tier` is `any`,
`low`, `medium` or `high`), `routing.planner`,
`routing.final_reviewer`, `routing.escalate_after`, `routing.escalate_effort`,
`policy.qa_threshold`, `policy.retry_failed`, `policy.infra_retries`,
`policy.verify_retries`, `policy.timeout`, `policy.explore`, `policy.shadow_rate`,
`policy.shadow_qa`, `policy.fast` and `policy.review_fixes`. Gates and budget are not dotted keys: put them in
the JSON body with `create` or `edit`. Unknown keys inside `routing` or `policy` are
refused. Unknown top-level keys of a body are kept and ignored.

A built-in with no copy of its own cannot be edited, set, unset or removed:

```
built-in profile 'NAME' is read-only; copy it: forge config profile create NAME --from NAME
```

A user or repo copy of that name is what those commands change. `edit`, `set`, `unset` and
`rm` without `--repo` change the user file only.

On success, `create`, `edit`, `set`, `unset`, `rm` and `use` print `profile NAME: ACTION (LEVEL)`.
`use --none` prints `profile none: cleared (LEVEL)`. With `--json` that is
`{"ok": true, "name", "level", "body"}` (`name` is null for `use --none`). On error,
`--json` also prints `{"ok": false, "error": "..."}`. Exit 2 on
invalid input, and 3 when the profile is a read-only built-in with no copy at that level. This is not `forge decide gate --profile`,
which writes that profile's gates and refuses `gate on` with exit 3.

Run flags, on `forge-solo.sh` and `forge-parallel.sh plan`, are frozen in `jev-selection.json`.
A re-plan replaces the file. Solo again on the same run dir keeps it. When the file exists,
`run` and `retry` keep it and say so when flags are passed again. A plan with no selection
file takes the flags on `run` or `retry` and freezes them then.

| Flag | Does |
|---|---|
| `--gate NAME=MODE[,NAME=MODE...]` | set those gates `off`, `shadow` or `on` for this run. Repeatable; a later one wins for the same gate |
| `--no-gates` | every gate off: no decision-model request |
| `--decide-budget tokens=N[,usd=X]` | cap this run's decision-model tokens, and optionally USD. Does not change the daily cap |

## The `/forge` slash command

```
/forge "<goal>" --dwarf <alias>[:<effort>[:<harness>]]
                [--qa <alias>[:<effort>[:<harness>]]]
                [--planner <alias>[:<effort>[:<harness>]]]
                [--profile <name> | --no-profile] [--fast <roles>]
                [--yolo-dwarf] [--yolo-qa] [--repo <dir>] [--native-review]
                [--no-memory] [--gate NAME=MODE[,...]] [--no-gates]
                [--decide-budget tokens=N[,usd=X]]
                [--timeout <seconds>] [--ui | --no-ui]
                [--decompose-level low|medium|high] [--collapse-chains]
                [--split-depth <n>] [--split-children <n>] [--split-nodes <n>]
                [--auto-split [--split-planner <spec>]]
                [--plan auto|always|never] [--max-parallel <n>]
                [--dwarf-high <spec>] [--dwarf-medium <spec>] [--dwarf-low <spec>]
                [--qa-high <spec>] [--qa-medium <spec>] [--qa-low <spec>]
```

| Flag | Default | Meaning |
|---|---|---|
| `--dwarf <spec>` | *asks* | the model that implements the change |
| `--qa <spec>` | `opus` at `high` | the model that reviews the dwarf's diff |
| `--planner <spec>` | orchestrator plans | dispatch planning to a model; one dispatch per run, effort defaults to `xhigh`. A decomposed run calls [`forge-parallel.sh auto`](#forge-parallelsh-auto) |
| `--profile <name>` | the default profile, if one is set and the run has no frozen copy | that profile's routing and policy. Mutually exclusive with `--no-profile`. See [profiles on a run](#profile-and---no-profile) |
| `--no-profile` | — | use no profile, and remove a frozen copy |
| `--fast <roles>` | off | fast service tier for those roles. Opt-in. See [below](#the-fast-tier) |
| `--no-memory` | memory on | write and inject nothing in `.forge/` |
| `--gate NAME=MODE` | the configured gates | set decision-model gates for this run (`off`, `shadow` or `on`); repeatable, a later one wins. Frozen in `jev-selection.json`. See [`forge decide`](#forge-decide) |
| `--no-gates` | gates as configured | every decision-model gate off for this run |
| `--decide-budget tokens=N[,usd=X]` | the configured cap | cap this run's decision-model spend |
| `--timeout <s>` | `2700` (45m) | kill any single dispatch that runs longer. `0` disables |
| `--yolo-dwarf` | off | drop the dwarf's sandbox and approval gates |
| `--yolo-qa` | off | drop the reviewer's sandbox |
| `--repo <dir>` | cwd | repository to work in |
| `--native-review` | off | use native Codex review against the recorded baseline instead of an inlined diff |
| `--decompose-level <l>` | off | split the goal into parallel tasks |
| `--collapse-chains` | off; on inside `auto` unless `--no-collapse` | this `plan` only: merge a sequential chain into one task. See [below](#collapse-chains) |
| `--plan auto\|always\|never` | `auto`, or `always` with `--decompose-level`; only on `forge-parallel.sh auto` | whether the pre-plan gate plans or writes one task. See [`auto`](#forge-parallelsh-auto) |
| `--max-parallel <n>` | `3` | concurrent task pipelines |
| `--dwarf-high/-medium/-low` | — | per-difficulty routing; comma-list pools models |
| `--qa-high/-medium/-low` | — | same, for reviewers |
| `--split-depth <n>` | `2` | decomposed runs: levels of subtasks a task may be split into; `0` turns splitting off. See [Splitting a task into subtasks](decomposed-runs.md#splitting-a-task-into-subtasks) |
| `--split-children <n>` | `6` | most subtasks one split may make |
| `--split-nodes <n>` | `24` | most subtasks in the whole run, over every level |
| `--auto-split` | off | a task that stops for a decision on `split` is split by the planner within those limits, without waiting for you |
| `--split-planner <spec>` | the run's planner | the model `--auto-split` asks |

`--fractal`, `--no-fractal` and every `--fractal-…` flag were removed with Fractal in forge
0.23, as was `forge fractal`: each exits 2 with one line that says so. A task is split into
subtasks by forge itself now.

Before an interactive run, forge asks **“Open a live view of this run? [y/N]”** (`--ui` /
`--no-ui`); on a yes, the run opens as soon as it exists: in the [dashboard app](dashboard.md) where
you have it, else in [forge-ui](forge-ui.md). Resume and retry never ask.

For what `--native-review` trades away, see [native review](reviews.md#native-review).

### Examples

```bash
# minimum
/forge "make the cache key include the tenant id" --dwarf sol:high

# both roles named, reviewer thinking harder than the implementer
/forge "rewrite the rate limiter as a token bucket" --dwarf luna:max --qa sol:ultra

# same model, different CLI
/forge "extract the retry helper into its own module" --dwarf sol:high:openclaude

# Gemini as the dwarf, unsandboxed so it can actually run the tests it writes
/forge "add table-driven tests for the parser" --dwarf gemini:high:antigravity --yolo-dwarf

# a cheap dwarf with an expensive reviewer
/forge "update all the docstrings to match the new signatures" --dwarf haiku --qa opus:max

# work in another repo
/forge "bump the pinned deps and fix the fallout" --dwarf sol:xhigh --repo ~/dev/other-project

# large refactor, reviewed by codex's native reviewer
/forge "split the god object into three services" --dwarf sol:ultra --qa sol:ultra --native-review

# parallel, one dwarf for every task
/forge "add CRUD endpoints for projects, users and teams" \
  --decompose-level medium --dwarf sol:high

# parallel, routed by difficulty, wider fan-out
/forge "migrate the whole API layer from REST to gRPC" \
  --decompose-level high --max-parallel 5 \
  --dwarf-high sol:ultra --dwarf-medium luna:high --dwarf-low haiku:medium \
  --qa-high opus:max --qa sonnet:high

# pool two providers on the hard tier so neither quota carries it alone
/forge "implement the new billing rules across the codebase" \
  --decompose-level medium \
  --dwarf-high sol:xhigh,terra:xhigh --dwarf luna:high

# a model that thinks for a long time; raise the per-dispatch backstop
/forge "prove the scheduler cannot deadlock, and fix it if it can" \
  --dwarf sol:ultra --timeout 7200
```

After a decomposed run, a task that failed review can be re-run on its own — with the
findings that failed it, on a stronger model:

```bash
bash scripts/forge-parallel.sh retry /tmp/forge-billing pricing --dwarf sol:ultra
```

## `scripts/forge-dispatch.sh`

Resolves a spec into a real CLI invocation and runs it. Needs only bash and coreutils, which
is the point: it behaves identically no matter which harness is orchestrating.

```
forge-dispatch.sh doctor --spec <spec> [--role dwarf|qa|planner|side] [--service-tier fast]
forge-dispatch.sh dwarf   <spec> --prompt-file <f> [--repo <dir>] [--run-dir <d>] [--yolo] [--dry-run]
                                 [--agent-spec <file>]
forge-dispatch.sh side    <spec> --prompt-file <f> [--repo <dir>] [--run-dir <d>] [--yolo] [--dry-run]
                                 [--agent-spec <file>] [--image <file>]... [--also <dir>]...
forge-dispatch.sh qa      <spec> --prompt-file <f> [--repo <dir>] [--run-dir <d>] [--yolo] [--dry-run]
                                 [--native-review [--review-base <ref>]] [--image <file>]... [--also <dir>]...
forge-dispatch.sh planner <spec> --prompt-file <f> [--repo <dir>] [--run-dir <d>] [--dry-run] [--also <dir>]...
forge-dispatch.sh efforts --spec <spec>
```

`efforts` prints the efforts the spec's pairing accepts, weakest first, one per line (nothing
when the pairing has no effort dial); a literal model id with a harness takes that harness's
whole ladder. It never dispatches and spends no quota. The retry policy's effort step reads it.

**Slow-effort note.** `doctor --spec` may also print one line on stderr, `forge: note: …`.
It is not part of the resolved block, a plain dispatch does not print it, and it never
changes the spec or the exit code. `plan` prints the same note under the table, once per
distinct dwarf or qa spec (`forge-dataset.py slow-notes`); under `auto --approved` only the
run's own preflight prints it, a moment later. The dataset supplies the note
when it is on and both this effort and a lower effort of the same model have at least five
first attempts: the nearest lower effort this one is at least twice as slow as, with a
first-try pass rate no better. A nearer pair with enough data that fails the rule does not
hide a farther pair that meets it. When some pair has enough data and none meet the rule,
there is no note: measured pairs override the built-in row. Otherwise the built-in row is
`haiku:max` against `haiku:xhigh` on claude's model (#86, 2026-10-28). openclaude's haiku is
that same model, so the row matches it; opencode's haiku does not. The line is
`alias:effort: no measured gain over alias:lower (first try k/n vs k/n) at about Nx the time (m vs m min; source). The spec is unchanged.`

| Option | Meaning |
|---|---|
| `--prompt-file <f>` | file holding the prompt (required for `dwarf`/`qa`) |
| `--repo <dir>` | repository the role operates in |
| `--also <dir>` | qa, planner and side; repeatable. Another repository to read, for a plan, a review or a question about [several](decomposed-runs.md#a-run-in-several-repositories): the harness is told that it may read there where it keeps to its working directory otherwise |
| `--run-dir <d>` | where prompts, logs and results are written |
| `--yolo` | bypass sandbox and approvals for this role |
| `--dry-run` | resolve and print the command; run nothing |
| `--native-review` | qa only; use codex's built-in reviewer |
| `--review-base <ref>` | qa only; base ref for the native review |
| `--image <file>` | repeatable. A picture for the model: a UI task's captures for a reviewer, what the user attached to a message of `forge run chat`. codex gets it attached with `--image` when its help advertises the flag. Otherwise it is dropped with a note, and the prompt's file list stands. Other harnesses ignore it. `images=<n>` in `<role>.resolved`. See [screens in the review](decomposed-runs.md#screens-in-the-review) |
| `--agy-timeout <s>` | antigravity `--print-timeout` (long runs need this raised) |
| `--timeout <s>` | kill this dispatch after `<s>` seconds; `0` disables. See the precedence below |
| `--agent-spec <file>` | the attempt's agent, skill changes and tools servers, as `forge-skillset.py spec` or `forge run chat --setup` writes them: builds `<run-dir>/<role>.skillset/`, adds the harness's arguments, environment and prompt preface, and records `<role>.skills`; exit 3, before the harness starts, when the harness cannot honour it. Not with `--native-review`. See [skills and agents](skills-and-agents.md#what-an-attempt-gets) |
| `--stream` | the log gets the answer's text as it is written, for a caller that shows it coming (`forge run chat`): claude and openclaude get `--include-partial-messages` when their help advertises it, and run as before when it does not. Other harnesses ignore it |
| `--service-tier fast` | ask for the fast tier on this one invocation. `doctor` preflights it the same way. `fast` is the only value. codex and claude only; any other harness exits 3 before a model call. See [the fast service tier](../references/harnesses.md#fast-service-tier) |

**Exit codes:** `0` ok · `2` spec or usage error · `3` harness missing or unusable ·
`4` the backend ran and failed · `7` the backend hit its timeout and was killed (unless it had
already given its final result, below) ·
`8` an **infrastructure failure** (quota or usage limit, auth, rate limit, network, or an
empty answer) — nothing about the work was judged, so callers pause instead of counting a
failure. On `8`, `<run-dir>/<role>.infra` holds `class=`, `retry_after=`, `detail=`, `rc=`,
`role=`, `harness=`, `model=`.

**Timeout precedence.** An explicit `--timeout`, then `FORGE_TIMEOUT` (an explicit `0` wins
and disables the watchdog), then the optional fifth `timeout` column of the model's
[registry](models.md#model-registry) row, then the built-in `2700` (45 min). A value that was *not*
explicit is scaled by the resolved (post-clamp) effort: up to `high` ×1, `xhigh` ×4/3,
`max`/`ultra`/`ultracode` ×2. The planner defaults to `xhigh`, so its built-in limit is 3600 s;
QA defaults to `high` and dwarves to `medium`, and both keep 2700 s. `<role>.resolved` records `timeout=` and
`timeout_source=` (`explicit`, `env`, `registry` or `default`, plus `+effort-scaled`).
`forge-parallel.sh run`/`retry --timeout S` sets it for a decomposed run (kept in the plan).
`FORGE_REGISTRY` points the dispatcher at an alternative registry file.

Only antigravity bounds its own runtime, and stock macOS has no `timeout` binary to wrap the
others in — so a hung backend used to block forever, and under a decomposed run one hung task
silently stalled the others. The default is deliberately generous: this is a backstop against
a wedged process, not a budget. A role killed by it has usually left a partial edit behind, so
`7` is worth reporting as such rather than as a clean failure.

**A final result the CLI stays open after.** claude and openclaude stay up while a background
task their session started is still open, even after the model's final result. When the log
ends in that result (only background-task events after it) and has been silent for
`FORGE_RESULT_GRACE` seconds (default 1800; `0` turns it off), forge ends the harness and the
result stands: the role finished, its exit is the one the CLI gives for that result, and
`<role>.settled` says `ended_by=grace`. The same holds when the watchdog is what ended it
(`ended_by=timeout`), so the work goes to review instead of counting as a timeout. A result is
not always the end: a background task that completes wakes the session for another turn, and a
turn under way is never ended by the grace, however long it is silent. The grace is long
because that wake-up can come many minutes later. `<role>.resolved` records `result_grace=`.

**The prompt cache of a claude session.** On a subscription, Claude Code keeps a session's cache for an hour
and pays a higher price for every write, which suits a person who comes back to a session later. A session
forge dispatches works without a break, so forge asks for five minutes
(`CLAUDE_CODE_PROMPT_CACHE_TTL=5m`), which makes the same runs 14 to 19% cheaper
([the benchmark loop](bench-loop.md#where-the-money-goes-inside-a-run)). The chat keeps the CLI's choice, and
so do plans with `--reviewer-session` or `--implementer-session`, whose sessions wait for the other role. A
lifetime set in the CLI's own environment variables stays. `FORGE_CACHE_TTL` overrides all of this: `5m`,
`1h`, or `cli` for the CLI's own choice. `<role>.resolved` records `cache_ttl=`.

**The input of a claude session's commands.** Claude Code gives a shell command an empty input, but not one that holds a
heredoc: there a stray `cat > file` waited for input until the command's time limit, two to ten minutes. So forge has the
CLI source `scripts/forge-agent-shell.sh` before every command (`CLAUDE_ENV_FILE`), which closes the input there too. A
`CLAUDE_ENV_FILE` of your own stays in place of it, and on Windows nothing changes.

**Live steering (#252).** forge-parallel dispatches an implementer with `--steer <plan> <task>
<attempt>`. On claude and openclaude (not on Windows, MSYS2 mode included, and not with `FORGE_LIVE_STEER=off`) it then
runs with `--input-format stream-json --replay-user-messages`, its stdin fed by `forge-control.py
_steer-feed`: the prompt first, then each `forge control steer --now` message. A CLI whose help lacks
those flags runs as before, with a note. The feeder stops at the model's final result; unsent
messages go back to the task's queue. Its input stays open, so the CLI never exits by itself: with
no background task open, forge ends it after `FORGE_LIVE_GRACE` seconds of silence (default 10) and
the result stands (`ended_by=live`). `<role>.resolved` records `steer=live`.

On `3` or `4`, forge shows you the actual error rather than substituting a different model —
quietly swapping backends hides the fact that the one you picked is broken.

**Process hygiene.** Unless `FORGE_ORPHAN_GUARD=off`, the harness is started in its own session (on
Windows, in a job of its own, which holds whatever comes of it), and after it exits any process
still alive in that session is listed in `<role>.orphans` and stopped, so a backgrounded
measurement cannot outlive the dispatch. The timeout watchdog and the exit trap signal the whole
session too. A tool that leaves that session (a test runner's web server started in a session of
its own) is still the harness's descendant: forge samples the harness's descendants every 2 s while
it runs, and stops those still alive, with their children, after a timeout or exit as well. A
process that double-forks away within those 2 s is not seen.

**Stops.** Ctrl-C, a closed terminal and a TERM end the model that a command has at work, with everything the
model started, and only then does the command return. That holds for `run`, `retry`, `plan`, `auto`, `next`, `review`,
`integrate`, a solo run and a dispatch by itself, and also when it is an agent that ends its command. `run` exits `130`
then, the others `129`, `130` or `143`, by the signal. A command that is killed outright, on Windows also one whose
window is closed, can tell nobody. The dispatch that worked for it sees that it is gone and ends the model within a
second, and its task says `RUNNING` until the next `run` or `retry`. What was told to outlive its terminal (`nohup`,
`disown`, `forge run start`, a run of the app's) goes on.

**Log clock.** Beside the log, `<role>.clock` records when it grew (one `<epoch> <bytes>` line for
each second it did), so forge-ui can time the commands of a harness that logs no times (codex,
grok, kimi, qwen). It never changes a dispatch's outcome; `FORGE_LOG_CLOCK=off` turns it off.

```bash
# what would this actually run?
bash scripts/forge-dispatch.sh dwarf sol:ultra --prompt-file /tmp/p --dry-run

# check a clamp before committing to a long run
bash scripts/forge-dispatch.sh qa gemini-pro:medium --prompt-file /tmp/p --dry-run
# effort=low
# clamped=medium -> low        (gemini-pro offers low and high, but no medium)
```

## `scripts/forge-solo.sh`

The whole single-task run: memory injection, prompt assembly, the dwarf dispatch, the diff
capture, the QA dispatch, and the ledger writes.

```
forge-solo.sh [<run-dir>] --repo <dir> --dwarf <spec> [--qa <spec>] [--request <file>|-]
              [--approach <file>] [--yolo-dwarf] [--yolo-qa]
              [--native-review] [--no-memory] [--timeout <s>] [--dry-run] [--ui | --no-ui]
              [--gate NAME=MODE[,...]] [--no-gates] [--decide-budget tokens=N[,usd=X]]
              [--fail-first] [--qa-threshold P0|P1|P2|P3|none]
              [--review-fixes | --no-review-fixes]
              [--fast dwarf|qa|none] [--profile NAME | --no-profile]
```

`--request` takes the request as it was asked, from a file or, with `-`, from stdin. Both roles read it
word for word, followed by the acceptance criterion `auto` gives a one-task plan. Without a run
directory forge makes one beside its plans and prints it, so this is a whole run:

```bash
bash scripts/forge-solo.sh --repo ~/dev/api --profile balanced --request - <<'END'
Add exponential backoff to src/http.py, capped at 5 attempts.
END
```

`--profile` and `--fast` are the same flags as on `plan`, with two solo limits: `--fast`
accepts only `dwarf`, `qa` or `none` (`planner`, `review` and `all` are refused), and the
profile's dwarf and qa come from one tier: `medium` for a request of up to 3,000 characters outside
its code blocks, `high` for a larger one and for one that asks for a whole program (below), as in a
one-task plan (a tier the profile leaves out falls back to its `any` pool, then its `medium` one): the first
dwarf of that pool, and the first reviewer that is not the model that writes. See
[profiles on a run](#profile-and---no-profile) and [the fast tier](#the-fast-tier).

`--review-fixes` lets the reviewer repair small findings it confirmed in its own copy; forge takes the
repair into your working tree, uncommitted like the rest. It is `policy.review_fixes` of a profile (on in
`balanced` and `lite`), and `--no-review-fixes` turns it off. See
[fixes in review](reviews.md#fixes-in-review-opt-in).

`--qa-threshold` sets the blocking level for this run: `P0`..`P3`, or `none` (P3); the default is `P2`. The gate's decision is in `qa.gate` and the tolerated findings are in `known_issues.md`. See [the verdict rule](reviews.md#verdicts-and-failure).

Without `--request` you write two files into the run directory; forge does the rest:

| You write | Is |
|---|---|
| `prompt.md` | the implementation instruction (required) |
| `goal.txt` | one line, what was asked — given to the reviewer as intent (optional) |

| It writes | Is |
|---|---|
| `request.md`, `prompt.md`, `goal.txt` | with `--request`: the request as given, what both roles read, its first line |
| `dwarf.last` / `qa.last` | each role's final message, also printed at the end (up to 12,000 characters each) |
| `changes.diff` | exactly what the reviewer read, and the repair forge took from it; of a run that ended before its review, what the dwarf had changed until then |
| `verdict` | `PASS`, `FAIL`, `UNKNOWN` or `NOCHANGES` |
| `review.fixes`, `review.fixes.diff` | what the reviewer repaired: `taken`, `refused` with the reason, or `left`; `review.fixes.tsv` keeps it of every review |
| `retry_findings.md`, `changes.since.diff` | after a repair of more than 200 lines: the review that made it, and the repair, as a second review read them |
| `<role>.{input,log,resolved,cmd}` | the prompt, the transcript, the resolution, the command |

A solo run has one implementer: `--dwarf-low`, `--dwarf-medium` and `--dwarf-high`, which only
routed Fractal's child tasks, were removed with it in forge 0.23 and exit 2. A solo directory an
earlier forge ran under Fractal (`fractal-selection.json` says so) can be read but not run again.

```bash
RUN="$(mktemp -d /tmp/forge-XXXXXX)"
echo "add retry with backoff to the HTTP client" > "$RUN/goal.txt"
echo "Add exponential backoff to src/http.py, capped at 5 attempts." > "$RUN/prompt.md"

bash scripts/forge-solo.sh "$RUN" --repo ~/dev/api --dwarf sol:high --qa opus
```

**Exit codes:** `0` reviewed · `2` usage · `3` not a git repository · `4` a dispatch failed ·
`5` **no changes or review invalidated** · `7` a dispatch timed out · `8` a dispatch hit an
**infrastructure failure** (quota, auth, rate limit, network, empty output): nothing was
judged, fix the cause and run again. A dwarf that exits 0 with an empty answer *and* changes
nothing is reported as `8`, not `5` — it never really ran. `129`, `130` and `143` are a **stop**: a closed
terminal, Ctrl-C, or a TERM such as `forge control stop <run-dir> --now` sends. The dwarf or the
reviewer ends first, with everything it started; what the dwarf changed so far stays in your files,
and `changes.diff` has it. A reader that goes away is no stop: a run whose output is cut (`2>&1 | head -20`),
or whose terminal closed after a `disown`, goes on to its end, and `status` and `qa.last` say how it went.

The dwarf is given the same implementer rules as in a decomposed run (no commits, no
background processes, finish measurements before the last message). If it commits anyway, the
run still reviews its changes, says so, and prints the `git reset --soft <old HEAD>` that would
turn them back into uncommitted changes; forge never resets anything itself. Orphan processes
and promised-later-work notes appear under "implementer guard notes".

In a repository that holds no program yet (nothing but notes, settings and pictures, committed or not)
the request asks for a whole program. There the dwarf is told to work out what the request leaves open
for the people who will use it, in place of taking the plainest reading, and the reviewer that more than
the request names is no finding. A task of a plan gets the same when it owns the whole repository and the
commit it starts from holds no program; a plan made with `--after` starts from the work of the earlier one.
A request that brings the description of a service (OpenAPI, AsyncAPI, a GraphQL schema or gRPC) has said
what to build, so the usual rules hold for it, as they do where a file such as `openapi.yaml` lies at the
top of the repository. For a front end to such a service, say what it should offer.

`5` is the one worth recognising on sight. Headless dwarves genuinely stop to ask a
clarifying question that nothing can answer; the run ends having spent the quota and changed
nothing, with the question sitting in `dwarf.last`.

Two things it gets right that are easy to get wrong by hand, and that fail *silently* rather
than loudly:

- **`.forge/` is excluded from the capture.** Forge rewrites its own memory in the working
  tree at the end of every run, so left in, it reaches the reviewer as a file the dwarf
  appears to have touched — which a good reviewer correctly flags as scope creep.
- **New files are diffed against `/dev/null`.** A `git status` line says only `?? calc.py`.
  A dwarf whose entire task was to add a file would have had its actual code reviewed by
  nobody, while the run still reported a clean QA pass.

The run directory must live outside the repository — anything forge writes inside the working
tree shows up in the dwarf's own diff. `forge-solo.sh` refuses rather than letting that happen
quietly.

## `scripts/forge-parallel.sh`

Decomposed runs: many dwarves in isolated worktrees, per-task QA, only passing work merged.
Bash 3.2 entrypoints use a Python standard-library coordinator to schedule eligible tasks.

```
forge-parallel.sh plan      <plan-dir> --repo <dir> [--repo <dir>]... [--after <plan-dir> [--at <commit>]] [routing flags]
                                     [--planner <spec>] [--no-memory]
                                     [--gate NAME=MODE[,...]] [--no-gates] [--decide-budget tokens=N[,usd=X]]
                                     [--decompose-level L] [--shadow-qa <spec>[,..]|none] [--shadow-rate R]
                                     [--reviewer-session | --reviewer-session-rate R | --no-reviewer-session]
                                     [--implementer-session | --no-implementer-session]
                                     [--explore E] [--ui | --no-ui] [--fail-first | --no-fail-first]
                                     [--pre-review-tests | --no-pre-review-tests] [--pre-review-parallel N]
                                     [--review-fixes | --no-review-fixes]
                                     [--setup-before-verify | --no-setup-before-verify]
                                     [--qa-threshold P0|P1|P2|P3|none|default]
                                     [--profile NAME | --no-profile] [--fast ROLES] [--collapse-chains]
                                     [--groups waves|FILE] [--group-review]
                                     [--group-max-tasks N] [--group-max-diff-kb N]
                                     [--max-attempts N] [--retry-per-model N | --no-retry-per-model]
                                     [--converge-window N] [--no-infra-fallback]
                                     [--retro | --retro=deep | --no-retro] [--brief advisory|gated|strict|off] [--brief-scope task|wave|plan]
                                     [--brief-model SPEC] [--summaries on|off] [--summaries-model SPEC]
                                     [--split-depth N] [--split-children N] [--split-nodes N]
                                     [--dwarf-agent N] [--qa-agent N] [--dwarf-agent-high|medium|low N]
                                     [--qa-agent-high|medium|low N] [--task-agent ID[:qa]=N]...
                                     [--task-skills ID=[qa:]+S,-S]...
forge-parallel.sh auto      <plan-dir> --repo <dir> [--repo <dir>]... --goal-file <file> [--planner <spec>]
                                     [--decompose-level L] [--plan auto|always|never]
                                     [--one-task-difficulty low|medium|high]
                                     [--no-collapse] [--approved] [plan flags...] [-- run flags...]
forge-parallel.sh run       <plan-dir> [--max-parallel N] [--yolo-dwarf] [--yolo-qa] [--dry-run]
                                     [--verify <cmd> | --verify-lane 'name[opts]=cmd' ...]
                                     [--verify-parallel N] [--setup <cmd>] [--setup-before-verify | --no-setup-before-verify] [--timeout S]
                                     [--retry-failed N] [--infra-retries M] [--infra-backoff SHAPE]
                                     [--infra-fallback | --no-infra-fallback]
                                     [--qa-threshold P0|P1|P2|P3|none|default] [--verify-retries N]
                                     [--escalate-after N] [--escalate-effort | --no-escalate-effort]
                                     [--sweep P0|P1|P2|P3 [--sweep-plausible] [--sweep-max N]]
                                     [--sweep-ahead | --no-sweep-ahead] [--attribute | --no-attribute]
                                     [--auto-split [--split-planner <spec>] | --no-auto-split]
                                     [--on-decision stop|split|accept|split,accept]
forge-parallel.sh retry     <plan-dir> <task-id> [--dwarf <spec>] [--answer <text> | --answer-file <file>]
                                     [--decide retry=N|threshold=Pn] [--reason "<why>" --approved]
                                     [--decide split|split=fresh (--subtasks <file> | --planner <spec>)
                                      --reason "<why>" --approved] [--no-dispatch]
                                     [--timeout S]
                                     [--qa-threshold P0|P1|P2|P3|none|default] [--verify-retries N]
                                     [--verify <cmd> | --verify-lane 'name[opts]=cmd' ...] [--verify-parallel N]
                                     [--escalate-after N] [--escalate-effort | --no-escalate-effort]
forge-parallel.sh accept    <plan-dir> <task-id> --reason "<why>" --approved
forge-parallel.sh adopt     <plan-dir> [--repo NAME] <commit|a..b> | --head --reason "<why>" [--qa <spec>] [--yolo-qa]
                                     [--approved] [--resubmit <adopt-dir>] [--decide resubmit]
forge-parallel.sh review    <plan-dir> [--qa <spec>] [--yolo-qa] [--qa-threshold P0|P1|P2|P3|none|default]
forge-parallel.sh attribute <plan-dir> [--repo NAME] [--force]
forge-parallel.sh verify    <plan-dir> [--verify-retries N] [--verify-parallel N] [--setup-before-verify | --no-setup-before-verify]
forge-parallel.sh integrate <plan-dir> --approved [--final-review <qa-spec> | --no-final-review] [--verify-retries N]
                                     [--verify-parallel N] [--setup-before-verify | --no-setup-before-verify]
forge-parallel.sh split     <plan-dir> <new-plan-dir> --tasks <id,id> [--dry-run]
forge-parallel.sh combine   <new-plan-dir> <plan-dir> <plan-dir>... [--verify <cmd>] [--dry-run]
forge-parallel.sh next      <plan-dir> [<new-plan-dir>] [--planner <spec>] [plan flags...]
```

| Subcommand | Does |
|---|---|
| `plan` | validate `tasks.tsv`, resolve difficulty → concrete dwarf/qa specs, compute waves, and with `groups.tsv` or `--groups` validate, resolve and freeze the groups; render the approval table. A `dwarf` cell of `script` is kept: that task runs the executable `tasks/<id>/run`. The agent flags freeze each named agent into `agents.json` and a task's own agent and skills into `tasks/<id>/agent` and `tasks/<id>/skills`; an unknown one exits 2, and an agent or blocked skill a planned harness cannot honour exits 3 ([skills and agents](skills-and-agents.md#agents-in-a-run)) |
| `auto` | from a goal file to that table in one blocking command; with `--approved`, also `run`. The orchestrator's job is mechanical, so a small model can drive it. See [below](#forge-parallelsh-auto) |
| `run` | schedule ready tasks; per task: worktree → dwarf → diff → QA → status; merge passing tasks onto the integration branch |
| `retry` | re-run **one** failed task in the worktree it already has, with its reviewer's findings in the prompt; with `--answer` or `--answer-file`, answer a `NEEDS_INPUT` task and run it; with `--decide` or `--dwarf` plus `--reason` and `--approved`, decide a `NEEDS_DECISION` task and run it |
| `attribute` | after a failed combined verification, search the merge order for **a merge that breaks it**; merges, revises and accepts nothing. See below |
| `adopt` | review a range made outside forge on its own and bring it into the integration branch. A range that extends a refused one (or `--resubmit <adopt-dir>`) is reviewed as the next submission: the reviewer gets the previous findings, the commits and diff since, and settles each finding and its siblings first. After `--escalate-after` refusals (3 by default) the work waits for a decision: `--decide resubmit`, `--approved`, or adopt it in parts |
| `verify` | run the plan's verification of its integration branch again, and nothing else: after a lane was fixed, or to tell a flaky failure from a real one. Dispatches no model; refuses a branch that moved outside the run (adopt it first) |
| `integrate` | **never automatic** — merge the integration branch into your branch |
| `accept` | **only on your explicit instruction** — merge the reviewed work of a `FAIL`, `UNKNOWN`, `NEEDS_DECISION` or `NEEDS_INPUT` task anyway, recording why |
| `review` | **opt-in, spends QA quota** — one reviewer reads the whole combined result; read-only |
| `split` / `combine` | move tasks into a plan of their own / join fully merged plans into one |
| `next` | plan the next stage of a goal larger than one plan, once `<plan-dir>` has merged: the new plan starts from its integration branch with its pools, options and limits, and stops at its table. See [A goal larger than one plan](decomposed-runs.md#a-goal-larger-than-one-plan) |

A `<plan-dir>` may be the sub-plan of a split task (`<plan-dir>/tasks/<id>/sub`): `retry`,
`accept` and `forge control` work on a subtask there as on any task. `run` on the plan above
runs it; `integrate`, `split`, `combine` and `next` refuse a sub-plan (exit 3), and `split` refuses
to move a task that has subtasks.

**Several repositories.** `--repo` given more than once to `plan` or `auto` is one run that works in each of them
([what that means](decomposed-runs.md#a-run-in-several-repositories)). The first is the plan's `repo`, `repos.tsv` has them all
with the name that the run calls each by, and `tasks/<id>/repo.name` says which one a task changes. Then:

- a command has the name of its repository in front, and one without is refused: `--setup 'web=npm ci'`,
  `--verify 'api=make test'`, `--verify-lane 'web=unit=npm test'`. Each flag can be given once for every repository; the
  others are set up and checked as their own files say;
- `--at` is `NAME=COMMIT`, once for each repository that starts elsewhere than the work of `--after`;
- `adopt` and `attribute` take `--repo NAME`. Without it, forge goes by the commit, or by the one whose checks failed, and asks when more than one fits;
- `verify`, `review` and `integrate` work on all of them at once, and `integrate` takes the work into every one or into none;
- `split` and `combine` refuse such a run (exit 3), and `auto --plan never` more than one `--repo` (exit 2): one task
  changes one repository.

A `tasks.tsv` row whose `dwarf` column is `script` runs the executable `tasks/<id>/run`. `plan` exits 2 when that file is missing or not executable, does not route the row, skips its implementer doctor, shows it in the table and counts no implementer dispatch. The `qa` column is still a model. See [Scripted tasks](../references/decompose.md#scripted-tasks).

| Flag | Subcommands | Remembered in the plan | Means |
|---|---|---|---|
| `--gate NAME=MODE[,NAME=MODE...]` | plan | `jev-selection.json` | set decision-model gates for this run; repeatable, a later one wins. When the file exists, `run` and `retry` keep it; with no file they apply the flags passed then and freeze them |
| `--no-gates` | plan | `jev-selection.json` | every decision-model gate off |
| `--decide-budget tokens=N[,usd=X]` | plan | `jev-selection.json` | cap this run's decision-model spend |
| `--answer TEXT` / `--answer-file F` | retry | no — this retry only | the user's answer to a `NEEDS_INPUT` task's question (`tasks/<id>/needs_input.md`), written to `answer.md`; on any other status `retry` exits `2` |
| `--timeout S` | run, retry | `timeout` | per-dispatch timeout in seconds (`0` disables); wins over `FORGE_TIMEOUT` |
| `--retry-failed N` | run | no — this run only | re-queue a task the reviewer rejected up to `N` more times inside the run |
| `--infra-retries M` | run | no — this run only | wait out up to `M` infrastructure stops per paused scope (a model, a harness, or everything) instead of ending the run |
| `--infra-backoff SHAPE` | run | `infra_backoff` | the waits between those stops when the provider gave no retry-after: `exp:B[,C]`, `linear:S,T[,C]` or `list:a,b,...` in seconds (default `exp:60`) |
| `--infra-fallback` | run | `infra_fallback` | turn lateral recovery on: a stop whose cause moves sideways goes to another model of the same tier (the dwarf pool, or a QA peer from `qa-routing.json`), never a stronger one. A new `plan` writes `on`; this flag writes `on` for a later `run` |
| `--no-infra-fallback` | plan, run | `infra_fallback` | turn lateral recovery off. A plan with no file stays off, and a re-plan keeps the setting it has |
| `--converge-window N` | plan | `converge_window` | reviews the non-converging signal looks at (default `4` when the file is absent; below `2` it never fires). Changing it later is `forge control set converge-window N` |
| `--max-attempts N` | plan | `max_attempts` | attempts a task may spend across runs before it stops for a decision (default `8` when the file is absent; `0` means no cap). Changing it later is `forge control set max-attempts N --confirm` |
| `--retry-per-model N` / `--no-retry-per-model` | plan | `retry_per_model` | a task may fail `N` times (1 to 99) on each model the retry policy gives it, then it moves one rung up and the count starts again. With `escalate_effort` on, the same `N` applies to each effort of that model. Replaces `--escalate-after` for this plan: when `escalate_after` is also present, `run` says so and follows `retry_per_model`. `--no-retry-per-model` removes the file; a re-plan with neither keeps it. Automatic retries still need `--retry-failed` above 0. See [a budget per model](reviews.md#a-budget-per-model---retry-per-model-n) |
| `--decide split` / `--decide split=fresh` | retry | `tasks/<id>/sub`, `decomposition.json`, `decisions.tsv` | split a task that has not passed and is not running (`FAIL`, `UNKNOWN`, `INTERRUPTED`, `NEEDS_DECISION`, or not started yet) into subtasks, with `--subtasks FILE` (a `forge-plan` block or its JSON: `reason` and `tasks`) or `--planner SPEC` (one read-only planner dispatch about this task). `split` keeps the task's work and the subtasks build on it; `split=fresh` starts from the task's base and keeps the earlier work on `refs/forge/kept/<run>/<id>`. Needs `--reason` and `--approved`. Exit 2 when the task was not split: the answer kept it whole, a limit bounded it, or the subtasks were refused. See [Splitting a task into subtasks](decomposed-runs.md#splitting-a-task-into-subtasks) |
| `--split-depth N` / `--split-children N` / `--split-nodes N` | plan | `decomposition.json` (`limits`) | the limits of every split: levels of subtasks (default `2`, `0` = no splitting), subtasks per split (`6`), subtasks in the whole run (`24`). Shown under the task table. The first `run` freezes them; a `plan` that would change one after that exits 2 |
| `--auto-split` / `--no-auto-split` | run | `auto_split` | a task that stops for a decision with `split` among its reasons is split by the planner within the limits, once per task, and the run goes on with its subtasks. Off by default: the task waits for your `retry --decide split` |
| `--split-planner SPEC` | run | `split_planner` | the model `--auto-split` asks; default the planner the plan was made with, else the frozen profile's `routing.planner`. With none, `--auto-split` exits 2: forge does not pick a model |
| `--on-decision stop\|split\|accept\|split,accept` | run | `on_decision` | what a task that stops for a decision does when nobody is there to decide. `stop` waits for you, as before. `split` splits it as `--auto-split` does. `accept` merges its last reviewed attempt with the reviewer's findings as known issues, as `accept` would, but recorded as forge's (`accepted.by` has `by=forge`), and only when the work on disk is exactly what was reviewed and, with `.forge/verify-subset`, the tests it affects do not fail on it while passing on its base (`tasks/<id>/accept.tests.md` lists them). `split,accept` splits first and accepts when no split is made or the split work still stops. `accept` also applies to a `FAIL` with no automatic retry left. The run summary lists accepted tasks under "accepted by --on-decision accept", apart from known issues below the threshold, and the run exits `5`, as for a failed review, although the work merged. Default: the frozen profile's `policy.on_decision`, else `split,accept` for `auto --approved` (nobody answers it) and `stop` for a `run` you started. Sub-plans inherit it |
| `--decide retry=N` / `--decide threshold=Pn` | retry | no — this retry only | resume a `NEEDS_DECISION` task: `N` more attempts (`N` from 1 to 20) or this task's blocking threshold (`P0`..`P3`) and then one retry. Needs `--reason` and `--approved`. Refused on any other status |
| `--qa-threshold P0\|P1\|P2\|P3\|none\|default` | plan, run, retry, review | `qa_threshold` | the least severe CONFIRMED finding that still blocks (default `P2`); milder ones become known issues; `none` means P3, `default` removes the setting. Given to `review`, it also stays for the plan's later task reviews (the review says so, and `run` prints the threshold in force while it is not the default). Solo takes `P0`..`P3` or `none`. See [the verdict rule](reviews.md#verdicts-and-failure) |
| `--verify-retries N` | run, retry, integrate | `verify_retries` | reruns of a failed verify command, or of each failed lane (default `1`, `0` = strict single run); with `.forge/verify-subset`, a failed command's failing test files run alone first and confirm a regression without a full rerun |
| `--verify-lane 'name[opts]=cmd'` | run, retry | `verify.d/<name>` | one verification lane; repeatable. Options as in a lane file, comma-separated (`group=g`, `first`, `retries=n`, `reports=dir`, `baseline=file`). The first one of an invocation replaces the plan's earlier lanes and `--verify`; see [verification lanes](../references/decompose-integration.md#execution-checks-and-integration-verification) |
| `--verify-parallel N` | run, retry, integrate | `verify_parallel` | lanes run at once, 1 to 32 (default `3`) |
| `--setup-before-verify` | plan, run, retry, integrate, verify | `setup_before_verify` | re-run worktree setup in the integration checkout before verification whenever commits (or `.forge/setup-inputs` entries, when present) changed since setup (off by default; `--no-setup-before-verify` turns it off). Without it, a failed verify after a lockfile or `.forge/setup-inputs` merge warns about stale setup |
| `--escalate-after N` | run, retry | `escalate_after` | failed attempts on one model before the next goes a tier up (default `3`, `0` = off). When `retry_per_model` is set, that count is the trigger instead |
| `--pre-review-tests` | plan | `pre_review_tests` | before each review, run only the tests the attempt affects; a red attempt goes back to its implementer unreviewed (off by default; `--no-pre-review-tests` turns it off). See [pre-review tests](../references/decompose-review.md#pre-review-tests-opt-in) |
| `--review-fixes` | plan, solo | `review_fixes` | a task's reviewer fixes small confirmed findings in its own copy, and forge takes the fix as a commit of the task (in a solo run into the working tree, uncommitted), so they need no retry, and a second review only for a fix of more than 200 lines (off by default, on in the built-in profiles; `--no-review-fixes` turns it off). See [fixes in review](../references/decompose-review.md#fixes-in-review-opt-in) |
| `--pre-review-parallel N` | plan | `pre_review_parallel` | how many of those checks run at once across tasks, 1 to 64 (default `2`) |
| `--sweep Pn` | run | no — this run only | once every task has merged, fix the open findings at `Pn` or worse in a few extra tasks, one per file, each with a narrow review; the plan goes to `sweep/plan.md`. Once per plan; what it does not fix stays for `forge issues`. See [the finding sweep](reviews.md#fixing-them-in-the-run-the-finding-sweep-opt-in) |
| `--sweep-plausible` | run | no — this run only | the sweep also takes PLAUSIBLE findings of passed tasks |
| `--sweep-max N` | run | no — this run only | at most `N` fix tasks (default `5`) |
| `--sweep-ahead` | run | `sweep_ahead` | a task is also told the open findings in files it owns, to fix on its way (off by default; `--no-sweep-ahead` turns it off) |
| `--attribute` | run | `attribute_on` | when the run's combined verification fails, search the merge order for a merge that breaks it, right after the failure is reported (off by default; `--no-attribute` turns it off). Without it the summary says how to run `attribute` later |
| `--escalate-effort` | run, retry | `escalate_effort` | at the top tier, retry the same model once more at its next accepted effort before stopping (off by default, on in the built-in profiles; `--no-escalate-effort` turns it off) |
| `--profile NAME` | plan | `profile.json` | that profile's routing and policy, frozen at `plan`. A flag of this call replaces just that value. Mutually exclusive with `--no-profile`. See [below](#profile-and---no-profile) |
| `--no-profile` | plan | removes `profile.json` | no profile. `routed.json` stays |
| `--fast ROLES` | plan | `fast` | which of `dwarf`, `qa`, `planner`, `review` ask for the fast tier (`all` or `none`). Omitted on a re-plan, the file stays; `none` removes it. See [below](#the-fast-tier) |
| `--collapse-chains` | plan | no — this call only | merge a chain into one task named `combined`, after validation and before routing. A one-task or branching plan is unchanged. An already collapsed plan is not an error. See [below](#collapse-chains) |
| `--after DIR` | plan | `after`, `integration.base` | start from plan DIR's integration branch. DIR is a plan of the same repo (of several, one of them is enough) whose tasks are all `MERGED`, whose integration tip equals `accepted.integration`, and whose scheduler is not live. Otherwise exit 2, and the plan directory and branches stay as they were. Creates `forge/<run>-integration` at that tip. A later `plan` without the flag keeps it. `run` exits 3 if DIR moved before this plan has merged a task. See [Chained plans](../references/decompose-integration.md#chained-plans) |
| `--at COMMIT` | plan | `integration.base`, `after.accepted` | with `--after DIR` only: start from COMMIT, which has DIR's accepted work in it, not from that work alone. Refused with exit 2 when it does not have it, or when it would move the base of a plan that has merged work |
| `--groups waves\|FILE` | plan | `groups.tsv`, `groups.frozen` | opt-in. `waves` writes one group per computed wave of at least two tasks; `FILE` copies that `groups.tsv`. An existing `groups.tsv` and no flag is kept. Then validated, its group QA resolved, and frozen. `run` refuses when the file or a member's deps or files changed. See [Groups and group review](../references/decompose-opt-in.md#groups-and-group-review-opt-in) |
| `--group-review` | plan | the `review` column | with `--groups waves` only: those groups are `review=group` (one QA review for the group). High-difficulty tasks stay out. Without `waves`, `plan` exits 2 |
| `--group-max-tasks N` | plan | `group_max_tasks`, only when given | most members of a review group (default 6). A positive integer. Deriving waves needs at least 2 |
| `--group-max-diff-kb N` | plan | `group_max_diff_kb`, only when given | largest combined diff a group review will read, in KB (default 256). Over it, the group stops for a decision and nothing is truncated |
| `--retro` / `--retro=deep` / `--no-retro` | plan | `retro_mode` | agents record what got in their way, as retro notes. Off by default. `--retro=deep` (or `--retro=on`, `--retro=off`) also checks the run's own records for warning signs at the end, with no model call. Without a flag the plan keeps its earlier choice; a first plan takes the user setting (`forge config set retro on` or `deep`). See [retro notes](../references/decompose-opt-in.md#retro-notes-opt-in) |
| `--brief advisory\|gated\|strict\|off` | plan | `brief` | one read-only dispatch per task writes its open questions before the task starts. `advisory` lets the run go on, `gated` holds a task with an unanswered must-answer question, and `strict` makes `run` exit `3` while any question is open. `off` turns it off. On needs `--brief-model` (or `forge config set brief.model`), else exit `2`. See [brief mode](../references/decompose-opt-in.md#brief-mode-opt-in) |
| `--brief-scope task\|wave\|plan` | plan | `brief_scope` | which parked questions can be answered. Default `task`: a task answer goes into that task's prompt, and a `wave` or `plan` question stays in `brief.parked.json` until a proposal is approved. `wave` also answers wave questions; the proposal may change the prompt, approach and files of unstarted members of that question's group, which must be in `groups.tsv`. `plan` answers wave and plan questions; a plan proposal may also add, remove and split tasks and change deps. See [brief mode](../references/decompose-opt-in.md#brief-mode-opt-in). Only with brief on |
| `--brief-model SPEC` | plan | `brief_model` | the model that writes the questions. Required with brief on; forge never picks one |
| `--summaries on\|off` | plan | `summaries` | a generated summary per task in `tasks/<id>/summary.json`, rewritten only when its facts change. Off by default. See [task summaries](../references/decompose-opt-in.md#task-summaries-opt-in) |
| `--summaries-model SPEC` | plan | `summaries_model` | the model that writes the summaries. Required with summaries on; forge never picks one |

**Exit codes:** `0` ok · `2` usage or validation · `3` precondition (not a git repo, …), and `run` on a strict brief plan with open questions (nothing starts) ·
`4` **`plan` only: the plan gates sent work back** (see below); **`auto`:** the planner failed, its reply was refused twice, or the gates sent items back a second time ·
`5` some task failed QA (including one `--on-decision accept` merged with its findings open), the
combined verification failed, or a task is still waiting for an answer or a decision · `6` integration conflict, or a merge that git did not make ·
`8` **paused on an infrastructure failure** (`capacity`, `rate_limit`, `usage_limit`, `budget`,
`auth`, `network`, `provider_down`, `empty` or `cancelled`; an old run may say `quota`): no
attempt was spent and nothing was judged — fix a "needs you" cause, or run the same command again.
**`auto`:** the planner stopped on an infrastructure failure, and nothing was dispatched after it ·
`130` **interrupted or stopped** (a signal, a closed terminal's too, or `forge control stop`): the running tasks are
`INTERRUPTED` and verification was skipped or stopped; the summary prints the `retry` for each. `verify` that was
stopped exits `130` too. `retry`, `plan`, `auto`, `next`, `review` and `integrate` exit `129`, `130` or `143`, by the
signal, and a stopped `retry` leaves its task `INTERRUPTED`, to be retried again.

Nobody has to read on for a command that works on a plan to go on: with its output cut (`2>&1 | head -20`), or when
whoever started it has ended, it goes to its end all the same. `forge runs` and `forge handoff show PLAN` say how it went. PowerShell's
`Select-Object -First` is no such cut on Linux and macOS: there it kills the command, and the run is left where it was.

`auto` also exits `0` when it stops at the approval table (or when the run exits 0), `2` for
its own usage (no planner, a plan dir that already has `tasks.tsv`, a bad flag, an unknown
or invalid profile), and otherwise with the exit of the preflight, of `plan`, or of `run`.
The full list is under [`auto`](#forge-parallelsh-auto).

### Profile and --no-profile

`--profile NAME` and `--no-profile` are mutually exclusive. An unknown or invalid profile
exits 2 before anything is written. They apply on `plan` and on `forge-solo.sh`.

`plan` freezes the chosen profile into `<plan-dir>/profile.json`: `name`, `level` (`user`,
`repo` or `builtin`), `body`, `shadowed` (levels the winning copy hid), `frozen_at` (UTC,
`YYYY-MM-DDTHH:MM:SSZ`) and `overridden` (a sorted list of the dotted keys a flag of this
call replaced). The approval table prints:

```
profile: NAME (LEVEL[, shadows LEVEL]) — flags override: KEY, KEY
```

A flag of this call replaces just that value: the dwarf and qa pools, `--planner`,
`--shadow-qa`, `--shadow-rate`, `--explore`, `--fast`, `--qa-threshold` and
`--review-fixes` or `--no-review-fixes`. A plain `--dwarf`
or `--qa` is that role's pool for every tier, so it replaces the profile's tier pools of the
role as well; a `--dwarf-<tier>` beside it still names that tier. What is not
overridden is applied as those flags would have been, including the plan files
`final_qa`, `escalate_after`, `escalate_effort`, `qa_threshold`, `timeout`,
`verify_retries` and `review_fixes`. QA stays `opus` when the profile names no reviewer pool. Gates and
budget stay in the frozen body and are exported as `FORGE_DECIDE_PROFILE_JSON`; daily
token and USD caps count only when `level` is `user`.

With neither flag, a plan that already has `profile.json` keeps it and does not apply it
again, except that its dwarf and qa pools fill the rows still unassigned (a plan its gates
sent back before routing); a pool a flag replaced stays replaced. A plan with no copy gets the default profile, if one is set. The runner does not
select `balanced` by itself. `--no-profile` removes `profile.json`. `routed.json` stays,
so a later profile can still tell a model routing wrote from one written by hand.

`run` and `retry` read three things from the frozen file when this invocation did not pass
the flag: `policy.retry_failed` and `policy.infra_retries`. A flag of the
invocation wins, and those two retry budgets are not written back. (`routing.fractal_planner`,
in a profile saved before forge 0.23, is still accepted and never applied or shown.) `run`, `retry`,
`integrate`, `accept`, `review`, `split` and `attribute` export the frozen gates and
budget. `integrate` with no `--final-review`, when the profile names
`routing.final_reviewer`, reviews the whole run: the spec already in `final_qa` if that
file has one, else the profile's spec, and prints `final review: SPEC, from the plan's profile`.
`--no-final-review` leaves that review out this once.
The other routing and policy keys were copied into plan files when the profile was frozen.

Solo freezes the same file in the solo run dir. From a profile it takes the dwarf and the
qa of one tier, chosen by the size of the request as for a one-task plan (`medium` up to
3,000 characters outside code blocks, `high` above and for [a whole program](#scriptsforge-solosh);
else the `any` tier, else `medium`),
plus the QA threshold, the timeout, `policy.review_fixes` and the
fast roles (`dwarf` and `qa` only) that no flag gave. It prints the profile line before
it takes the run lock. It writes `profile.json` only under that lock, not on `--dry-run`,
and only when this call chose a new profile. With neither flag, a later run of the same
directory keeps the frozen copy. `--no-profile` removes it.

### The fast tier

`--fast ROLES` names which roles ask dispatch for `--service-tier fast`. On `plan`,
`ROLES` is a comma list of `dwarf`, `qa`, `planner` and `review`, or `all`, or `none`.
On solo, only `dwarf`, `qa` or `none`: `planner`, `review` and `all` are refused. The
plan or run dir keeps them in `fast`, one role per line, in the order `dwarf`, `qa`,
`planner`, `review`. Omitting the flag on a re-plan keeps the file. `none` removes it.
Dispatch adds `--service-tier fast` only for a listed role. Specs never grow a `+fast`
suffix. `<role>.resolved` gains `service_tier=fast` only when it was asked.

The approval table, when `fast` is non-empty, prints:

```
fast tier: ROLES — billed at a higher rate (codex service_tier=fast; claude fast mode needs extra usage enabled)
```

It is billed at a higher rate. Codex and claude are the only harnesses that take it.
Claude's fast mode needs extra usage enabled; without it the CLI does not refuse, the run
stays at standard speed, exits 0, and forge prints `forge: claude ran at standard speed: fast mode is unavailable (REASON)`.
On a Claude plan and the Claude API `opus` (Opus 5.6) has no fast mode at all: name `opus-5.5` for a fast role.
Codex can do the same when the tier is unsupported (EU data residency for GPT-6 models,
for example): it continues at the default tier, exits 0, and forge prints one note. The
note never changes the exit. openclaude, opencode, antigravity, grok, pi, kimi, copilot, qwen and vibe are refused,
exit 3, before anything runs. A whole-run review still asks.
`auto` forwards `--fast` to `plan`, and the planner dispatch uses the tier when `planner`
is a fast role. The per-harness command lines are in
[the fast service tier](../references/harnesses.md#fast-service-tier).

### Collapse chains

`--collapse-chains` is a `plan` flag, this call only, and it is not kept. After the gates
(drift may have added files) and after the task rows are validated, a chain — two or more
tasks, every wave holding one — becomes one task. Routing then fills that task's `-`
columns. A plan whose shape is `one` or `branches` is not changed (`not collapsed: SHAPE`), and neither is a chain whose
tasks change different repositories, for one task changes one.
A plan that already has `tasks.precollapse.tsv` or `collapsed.json` is not an error. Any
other collapse failure stops `plan`. Review groups that name the chain's tasks are rewritten to
name `combined`, and a group of only those tasks is dropped; the original `groups.tsv` is kept
as `groups.precollapse.tsv`.

The merged task is always id `combined`, deps `-`. Difficulty is the highest of the parts
(`low` < `medium` < `high`). Files are the union. Dwarf and qa are the value every part
shares, or `-` when they differ; routing fills a `-`, and a spec they all already named
is kept. The title is `N parts: FIRST TITLE`, cut at 100 characters. The prompt starts
"This task combines the N parts of a plan that could only run one after another…", then
`## Part i: TITLE (id)` with that part's headings demoted one level, then one
`## Acceptance criteria` with `### Part i: TITLE` and that part's criteria, or
`- (no criteria were written for this part)`. Approaches that exist become
`tasks/combined/approach.md` under `### Part i`.

The original `tasks.tsv` bytes are saved as `tasks.precollapse.tsv`. Each `tasks/<id>/`
moves to `tasks.precollapse/<id>/`. `collapsed.json` is `{from, into: "combined", shape}`
with `from` the ids in wave order and `shape` the `{shape, tasks, waves, widest}` of the
chain. The table announces a collapse only when this call did it:

```
collapsed a sequential plan of N tasks into one (tasks.precollapse.tsv keeps the original)
```

A chain left as a chain prints:

```
this plan runs sequentially: N tasks, at most 1 in parallel; each pays its own implementation and review. One task would run once: re-plan with --collapse-chains
```

`one` and `branches` say nothing. `plan-shape.json` (`shape` `one`, `chain` or `branches`,
plus `tasks`, `waves`, `widest`) is written at the end of `plan`. That write is advisory:
a failure is a note, and the table is still printed. `auto` passes `--collapse-chains`
unless `--no-collapse`.

### `forge-parallel.sh auto`

From a goal to the approval table in one blocking command. The orchestrator's job is
mechanical, so a small model can drive it. A new plan dir only: one that already has
`tasks.tsv` exits 2. The goal is copied verbatim to `<plan-dir>/request.md`, `auto`
is written to `<plan-dir>/orchestrator`, and the request's first non-empty line (a heading's
`#` marks dropped, one over 200 characters cut at a word) to `<plan-dir>/goal.txt`, unless that file
already exists.

```
forge-parallel.sh auto <plan-dir> --repo DIR [--repo DIR]... --goal-file FILE [--planner SPEC]
                      [--decompose-level low|medium|high] [--plan auto|always|never]
                      [--one-task-difficulty low|medium|high] [--no-collapse] [--approved]
                      [plan flags...] [-- run flags...]
```

A `--` splits the command. `auto` consumes `--goal-file`, `--plan`,
`--one-task-difficulty`, `--no-collapse` and `--approved`, and does not pass them to
`plan`. `--repo` starts the plan arguments. `--planner`, and `--decompose-level` when it
was set, are forwarded, as are `--profile`, `--no-profile`, `--fast` and `--no-ripwire`.
Every other flag before `--` goes to `plan`. Flags after `--` are `run` arguments only.
`auto` also adds `--collapse-chains` unless `--no-collapse`.

1. **Gate.** `--plan auto` (the default without `--decompose-level`) runs `forge-planner.py gate`, which prints
   `one-task` when the request is at most 30,000 characters, otherwise `plan`, and records
   `plan-gate.json` (`decision`, `signals` of `chars`, `requirements` and `paths`,
   `thresholds`, `rule` `size`, or `repositories` where there are several). `always` plans, and is the default with
   `--decompose-level`, which asks for a split, and with more than one `--repo`. `never` is one task. One task did at
   least as well as a plan on every benchmark that ran both, up to 12,400 characters
   ([One task or a plan](bench-loop.md#one-task-or-a-plan)).
2. **One task.** `forge-planner.py one-task`, with `--one-task-difficulty` when it is given.
   Without it the task is `medium` when the request has at most 3,000 characters outside
   its code blocks, and `high` when it is larger or asks for [a whole program](#scriptsforge-solosh).
   No planner. The row is id `task`, deps `-`, files `.`, dwarf and
   qa `-`, and the title is the request's first line, cut at 80 characters. The prompt is
   the request plus one criterion: every requirement of the request is met, and the tests
   for the files you changed pass.
3. **Planning.** The spec is `--planner`, else `routing.planner` of the profile the plan
   flags select. With neither, exit 2. `doctor` preflights that spec before any model
   call. The planner is dispatched into the plan dir, with the fast tier when `planner`
   is a fast role, and `forge-planner.py parse` reads the reply strictly. A reply it refuses
   goes back to the planner once, with the reason and the reply to correct
   (`planner.first.last` keeps the first one); a second refusal stops.
4. **`plan`**, with the forwarded flags and `--collapse-chains` unless `--no-collapse`.
   When `plan` exits 4 and `plan.sendback.md` is non-empty, the planner is re-dispatched
   once with that file appended, and `plan` runs again. A second send-back stops.
5. **Without `--approved`:** exit 0 after printing the exact `run` command. Nothing is
   dispatched after the planner. **With `--approved`** (the user's explicit
   pre-approval): `run` with the flags after `--`, and `auto` exits with `run`'s code.

**Exit codes:** `0` stopped at the approval table, or the run's `0` · `2` usage (no
planner, a plan dir that already has `tasks.tsv`, a bad flag, an unknown or invalid
profile, a gate or one-task input error) · `3` precondition (`die`: not a git repository,
the plan dir could not be created) · `4` the planner failed (its dispatch exited neither
0 nor 8), its reply was refused twice, or the plan gates sent items back a second time · `8`
the planner stopped on an infrastructure failure, and nothing was dispatched after it ·
otherwise the exit of the preflight, of `plan`, or of `run`.

**`plan` and the plan-time gates.** With the `prompt` or `coverage` gate `on`, `plan` may send work
back and exits `4` before it validates the tasks or prints the table. It writes `plan.sendback.md`,
listing the task prompts a reviewer could not judge, and the requirements of `request.md` (the first
30 with at least four words) that no task's `## Acceptance criteria` covers. Rewrite what the file
lists (a prompt, a task's criteria, or a new task), then run `plan` again. An item goes back at most
once, keyed by its task id (prompts) or its requirement (coverage). What is still flagged from that
list is printed in a `decision-model gates:` block under the table and is not sent back again. An
item the first list did not name, such as a new task whose prompt is flagged, is sent back in its
own round, so the second `plan` can exit `4` again; no item goes back twice. `drift`
and `forward`, when `on`, act without exiting: they add a predicted file to a task's `files`, or
make a task depend on a later one, and the block says what they added. In `shadow` they change
`tasks.tsv` and `waves.tsv` not at all, and their predictions go to `plan-gates.json` as `would_add`.

**`attribute`** answers the question a failed combined verification leaves open: every task passed
its own review, so which merge broke the whole? It verifies *prefixes* of the merge order in a
scratch worktree (`<worktree root>/_attribute`, detached at the prefix commit, after the plan's
setup command): prefix 0 is the integration base, prefix `n` the tip. The tip is known to fail
from the run itself; the search verifies the base and then halves the interval until it has a
merge `k` whose prefix `k − 1` verified PASS and whose prefix `k` verified FAIL. Verification is an
arbitrary command, so failure need not be monotonic over the merges: this is *a* merge that breaks
verification, not necessarily the earliest. Each step runs the verification the run used, frozen:
the lanes in `verification.lanes.d/` or the command in `verification.command`, never a config
changed since and never discovery. A run that recorded neither is inconclusive unless `--force`,
which uses today's source. On this repo one verification takes about 10 minutes, so a search of
`n` merges costs `1 + ⌈log₂ n⌉` of them.

It takes the plan lock like `retry`, so a second `attribute`, or one started while a run holds the
plan, is refused. It refuses (exit `2`) a plan whose `verification.status` is not `FAIL` and one
whose `verification.commit` is not `accepted.integration`, the commit being searched; `--force`
skips both checks and verifies the tip itself (a passing tip is inconclusive). A step that ends
`UNVERIFIED`, is interrupted or whose setup fails ends the search inconclusive with no culprit.

With the `attribution` gate `on` (see [`forge decide`](#forge-decide)), the search first asks the
decision model which merged task most likely broke the run, from the end of the failing log and
each merge's diff. It verifies that task's boundary first, prefix `k − 1` then prefix `k`: a
pass-then-fail pair settles it (`outcome: "confirmed"`), and otherwise the answer narrows the bounds
and the binary search goes on (`"refuted"`). In `shadow` the ranking is recorded and the binary
search alone decides. The gate only chooses which boundary to verify first; it never decides the
result.

It writes `attribution.json` (`culprit`, `base_fails`, `inconclusive`, `merges`, `steps` of
`{prefix, commit, status, seconds, source}`, `verification_runs`, `gate`), each step's output in
`attribute/<prefix>-<sha>/`, the failing log's last 200 lines in `tasks/<culprit>/verification.md`,
and an `attribution` event in the [run dataset](dataset.md). It prints one line,
`integration failure: merge <id> breaks verification (prefix k−1 passes, k fails; M verification
runs)`, or the variant `the base already fails verification` or `attribution inconclusive — <reason>`.
When the gate's first guess is the merge that was confirmed, the line ends `(the decision model's first guess)`.
Exit `0` when the search finished, culprit or not, `1` when a step could not run at all.

**`NEEDS_INPUT`** is a task status that is not a failure: the implementer ended with a question
only the user can answer, kept in `tasks/<id>/needs_input.md`. The run summary lists it under
`waiting for your answer:` with the first line of the question and the command to answer it, and
the retry hint does not count it as failed. Its dependents end `BLOCKED`, and neither a later
`run`, `--retry-failed` nor a plain `forge control retry` resumes it. Only an answer does:
`retry <plan> <id> --answer "<text>"` (or `--answer-file F`), and on a live run
`forge control retry <plan> <id> --answer TEXT` (or `--answer-file F`, `-` for stdin), which queues
that answer for the scheduler. With no live run, `forge control retry --answer` prepares the task
the way `retry … --answer-file --no-dispatch` does. The question and the answer
join the findings of the next attempt, a normal new attempt. Without an answer, or with one older
than the question, `retry` exits `2` and changes nothing; if escalation refuses the retry, the
question and the answer stay for the same `--answer` to be tried again. A run that ends with such a
task unmerged exits `5`, as it does for a task that failed. An implementer that left nothing new and asks
something in its last message gets this status, except in a run with `--on-decision accept`, which nobody
watches. The `dwarf-message` gate, when `on`, sets it for an attempt that did change something, too. `accept` takes
the work its last review judged as it is, or the task as done when there is none, in place of an answer.

**`NEEDS_DECISION`** is the same kind of stop for a choice rather than a question. The reviews in
the last window all failed and kept finding new problems, or the retry policy has no stronger
model, or every blocking finding needs a file the task does not declare (reason `plan`), or the
task has spent its attempt cap (`plan --max-attempts N`, default 8 across runs;
`forge control set max-attempts N --confirm` changes it, and `0` means no cap). The reasons and
the `retry` and `accept` commands are in `tasks/<id>/decision.md`. The run summary lists them under
`waiting for your decision:`. Neither a later `run`, `--retry-failed`, a retry budget nor a pin
resumes that same task. Only `retry <plan> <id> --decide retry=N`, `--decide threshold=Pn` or, for
reason `plan` with a path no task declares, `--decide files+=<path>[,<path>]`, or `--dwarf <spec>`, or `--decide` and `--dwarf` together, each with `--reason "…" --approved`, or
`accept`, does. To resume several at once, add `--no-dispatch` to each `retry`, which records the
decision and starts nothing, then `run` the plan. Replacing it is a hand
edit of `tasks.tsv` before the next `run`, as the summary says (`forge control add` queues a new
row but does not replace the stopped one). A live scheduler takes the same flags as `forge control retry`, and
`forge control accept <plan> <id> --reason "…" --approved` for `accept`. A run that ends with such a
task still in `tasks.tsv` and unmerged exits `5`. See
[when reviews don't converge](../references/decompose-recovery.md#when-reviews-dont-converge).

The full plan → run → integrate walkthrough is in [decomposed runs](decomposed-runs.md#plan-run-integrate). `retry`, `accept` and `review` are covered in [reviews, retries and recovery](reviews.md); resuming, `split`/`combine`, scope drift and `tasks.tsv` in [decomposed runs](decomposed-runs.md).

## `scripts/forge-jev.py`

The verbs the decision-model gates run. A person turns gates on with `forge decide`; the shell
calls these verbs, one per gate question. The `forge jev` verbs `setup`, `sites`, `enable`,
`disable`, `status` and `doctor` are the old names of `forge decide` commands and are not listed.

```
forge-jev.py score-plan      --plan P --repo R [--json]     prompt adequacy and drift, per task
forge-jev.py coupling        --plan P --repo R [--json]     forward dependencies, per warned pair
forge-jev.py coverage        --plan P --repo R [--json]     requirements no task covers
forge-jev.py retry-addressed --plan P --task T --attempt N --repo R
forge-jev.py dwarf-message   --plan P --task T --attempt N --repo R
forge-jev.py attribution     --plan P --repo R --log L      the merged tasks, most likely culprit first
forge-jev.py findings        --repo R --input F [--run-dir D]
forge-jev.py verify-discover --repo R [--json] [--run-dir D]
forge-jev.py memory-curate   --repo R --category C --text T [--json] [--run-dir D]
forge-jev.py memory-slice    --task T --lines F [--keep N] [--run-dir D]
forge-jev.py memory-stale    --text T --anchor A [--run-dir D]
```

The verbs `coverage`, `retry-addressed`, `dwarf-message`, `attribution` and `findings` check their
paths first: `--plan`, `--repo` and `--run-dir` must be directories, and `--log` and `--input`
files, for the verbs that take them, else the verb exits `2`. Exit `3` is no opinion: the gate is
off or in `shadow`, there is nothing to ask, or the model did not answer. A failed request is never a verdict. The rows the
shell reads, one per item:

- `coverage`: `r<i>`, the probability, and the requirement, for each uncovered requirement at or above `coverage_warn`.
- `retry-addressed`: `u<i>`, the probability, and the finding, for each finding at or above `untouched_warn`.
- `dwarf-message`: the first of `question`, `blocked`, `unfinished` that fires, as `<which>` and its probability; otherwise `ok` and the highest probability.
- `attribution`: `<id>` and its probability, highest first, `none` included.
- `findings`: a JSON list in input order, `[{"fp", "duplicate_of", "dup_p", "concrete"}]`. `--input` is a JSON object `{"findings": [...], "candidates": [...]}`; `--run-dir` is the plan the findings came from, for the dataset and the request cache.

## `scripts/forge-verify.py`

The verification lane runner `run`, `retry` and `integrate` use when lanes are declared. You can
run it by hand to check or try a lanes directory:

```
forge-verify.py lanes --lanes-dir DIR [--checkout DIR] [--json]
forge-verify.py run   --checkout DIR --out DIR --lanes-dir DIR [--parallel N] [--retries N]
                      [--fingerprint-cmd CMD]
```

`lanes` lists the lanes with their options and checks them (with `--checkout`, also that
`reports=` and `baseline=` stay inside it and the baseline exists). `run` runs them in the
checkout as a forge run does and writes `verification.lanes.json`, `verification.runs.tsv` and
the per-lane logs into `--out` (`--parallel` default 3, `--retries` default 1).

**Exit codes:** `0` every lane passed and the tree is unchanged · `1` a lane failed, or the tree
changed · `2` configuration error (nothing ran) · `130` interrupted.

## `scripts/forge-memory.sh` and `scripts/forge-install.sh`

See [project memory](memory.md#scriptsforge-memorysh) and [install](install.md#scriptsforge-installsh).
