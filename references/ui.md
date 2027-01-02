# forge-ui

forge-ui is a local web page that shows a forge run live and can change it: a decomposed plan or a
solo run. A live view is opt-in per run. The orchestrator asks "Open a live view of this run?
[y/N]" once at the start of every new interactive run and passes the answer as `--ui` or
`--no-ui`. A yes opens the run in the [dashboard app](../docs/dashboard.md) where that is installed,
else in forge-ui. Nothing about the run depends on it: a view that cannot open prints a note and the
run goes on, with the same exit code.

## What it shows

- **Map of every run:** every run forge has registered, one district per repo and one block per
  run with a lamp per task, filterable by state, repo, kind, model, age and review verdict.
- **Run cloud:** every run at once, full screen in 3D, grouped by project, in one of five layouts
  (helix, sphere, galaxy, timeline, constellation) as blocks or orbs. Filters narrow it to exactly
  the runs wanted (project, state, difficulty, tasks per run, models and more), and runs can be
  dragged anywhere; where they were dropped is remembered in that browser.
- **Files heatmap:** which tasks planned, changed, drifted into or conflicted on which files,
  with same-wave overlaps marked, and each file's diff a click away.
- **Model leaderboard:** first-attempt pass rates with confidence intervals, retries, escalations,
  timeouts, time and tokens per implementer, and verdicts, findings and shadow agreement per
  reviewer, filterable by project, difficulty and period.
- **Diffs with findings in place:** any task diff, the exact diff each reviewer read, or a final
  review's combined diff, with every P0–P3 finding shown under the line it names.
- **Subtasks:** the tree a split task was split into, through every level, in the task's
  inspector: each node with its status, model, attempts, tokens, decision (split, kept whole,
  kept whole at a limit), who decided and why, and a link to its diff. The run shows the limits
  and how much of it was split; a sub-plan opens as a run of its own from its task. A run made
  with Fractal (removed in 0.23) opens read-only, with a note saying so.
- **Controls:** change a live plan from its inspector: QA threshold, timeout, escalate-after,
  the effort step, verify retries, the infrastructure backoff, and (while a scheduler is live)
  the retry and infra-retry budgets, max parallel, Drain/Resume, Stop and Stop now; per task, a
  threshold override (`None` exempts it), a retry budget, a one-shot model pin (each spec shows the
  model id it runs), the implementer and reviewer per difficulty tier for tasks not started yet
  (`forge control models`) and, on a live run,
  *Retry now* for a stopped or failed task (optionally on a chosen model), which shows its queued
  request until the scheduler applies or refuses it. Each infrastructure pause gets a line: what
  is paused, why, its tasks and the time left. Each is one `forge control` call; the change is
  confirmed first and logged in `control.log`. A `NEEDS_INPUT` task has an answer field instead of
  *Retry now*: *Send answer* runs `forge control retry --answer` (queued while a scheduler is live,
  otherwise prepared for the next `run`), with no confirm. The copyable `retry --answer` command
  stays either way.
- **Brief questions and summaries:** forge-ui can answer a brief question, propose a change from an
  answered parked `wave` or `plan` question, and approve or reject that proposal. It can also turn
  summaries on or off, for a run or one task. Each one is a forge command: `forge brief answer`,
  `forge brief propose`, `forge brief apply --approve HASH`, `forge brief reject` and
  `forge control set summaries`. On a plan, when a question belongs to a group, or one is
  plan-scoped, the list is split: each group's title and goal, then a Plan heading, then No group
  for a question with no group. A list with neither sits flat. Proposals sit under that list.
  One in state `proposed` has Approve and Reject. A task an approved proposal marked shows an
  affected badge: `affected by <pid>`, or `flagged: already started` when the task had already
  started.
- **Open findings and issues:** the findings a run (or all of its repository's runs) left open,
  filed as GitHub issues or dismissed through `forge issues`.
- **Delete a run:** a dry run, then `forge runs rm`: the dataset keeps the traces, an archive is
  written unless declined, and clean worktrees and unchecked-out branches can go with it.
- **Worktrees:** every worktree forge created, plus a safe command to copy (never `--force`).
  When the server can write, *Remove* on a row and *Remove selected* (checkboxes and select-all
  on the filtered view) run `forge worktrees rm` (`--actor ui`) after one dry run and a confirm.
  *Delete merged branches too* is `--branches` (`git branch -d` on a finished merged branch).
  A row that cannot go shows why. The per-run `forge runs rm` line stays a command to copy.
- **Disk:** the `forge du --all` report, and the `forge runs compact --logs` command to copy.
  *Compact* (one run) and *Compact all* dry-run first, say how much space would be freed, then
  confirm. That command records `run_compacted` and takes no actor.
- **Memories** (Projects): each learning's state, as `forge memory learnings` reports it.
  *Forget selected* dry-runs `forge memory forget` on the checkout shown (`--actor ui`), then
  confirms with the learnings and the `memory.md` lines that go.
- **Skills and agents:** the Skills screen is `forge skills list`'s matrix (which harness loads each skill,
  where it came from) with *Rescan*, *Update* and *Remove*, and a *Marketplace* tab that installs a skill after a
  dry run naming every folder it would write. The Agents screen lists your agents and a repository's, edits
  them (skills picked from the catalogue) and deletes them. A plan's Controls set a task's agent per role, force
  or block single skills as chips, and give every not-started task of a difficulty an agent
  (`forge control agent`, `skills`, `agents`); the inspector shows what each attempt really loaded, a blocked
  skill as blocked. Each change is one `forge skills`, `forge agents` or `forge control` call, confirmed first.
  See [skills and agents](../docs/skills-and-agents.md#in-forge-ui).
- **Settings:** `forge config show` in one view: the registry, decision-model gates (each says what it does, when, what it sends and what `on` changes, and **How to set this up** opens a setup guide), profiles,
  the per-repo files, the dataset and `FORGE_*` variables, with edits where the server can write.
- **Export a run:** one HTML file to share that opens without forge-ui; prompts, diffs, reports
  and local paths stay out unless chosen.
- **Quick jump and notifications:** Ctrl K (⌘K) or `/` searches every run, task, project and
  model; the bell tells you when a run finishes or fails, a task fails or a final review gives its
  verdict, and can raise browser notifications while the tab is in the background.
- **Plan run:** tasks in their planned waves with dependency cables, then the finish line:
  integration, verification and the whole-run final review, each a node with its status. Tasks
  merged with `accept` show as accepted (hollow green), not failed. A final review superseded
  by later task merges into the integration branch shows as OUTDATED (hollow unlit) instead of
  as the run's verdict; changes on the user's own branch after an integrate are not tracked. The
  *Execution* view shows the same run on wall-clock time, one block per attempt in the lane it
  ran in, with projected blocks for what has not started and a strip of busy slots against
  `--max-parallel`; the verification follows on rows of its own, one per verification lane
  with each run and rerun.
- **Verification** (its finish node): live, the elapsed time, a lane's announced step
  (`::forge step`), its last line, a warning after five minutes without output and the live
  output; after a failure, the failing tests first, by lane, new or known (from JUnit/TAP
  reports), each opening the lane's log at its line, or a reportless lane's log tail; then every
  lane's state, time, runs and tests; a lane's name opens its output.
- **Where each task is:** the task table's *Now* column and a task's *Now* section: the command a
  running dwarf or reviewer runs and for how long, flagged *quiet* after five minutes with no
  output, or why a task waits (dependencies, shared files, no free slot, a drain or stop, an
  infrastructure pause with its countdown, the retry policy's stop and its split). The run
  inspector says what the scheduler is doing.
- **Waiting on a person:** an [external step](decompose.md#external-steps) at `EXTERNAL` is
  labelled "waiting on a person" (the lamp class stays `EXTERNAL`, drawn like `NEEDS_INPUT`, never
  a failure). Its inspector shows its owner, its done-when line, since when it waits and a
  `forge control done <plan> <id> --evidence "…"` command to copy (the page does not run it); once
  done, the evidence and who gave it. The run summary carries `waiting_on` (id, owner, done_when,
  since) while a step waits.
- **Groups:** when the run has `groups.tsv`, the run page shows a Groups block. Each row is the
  title, the goal or "(no goal)", "one review" or "per-task review", the reviewer, and the
  member chips. A `review=group` row also shows its status, round and implicated members, and
  its title opens `#/runs/<key>/group/<gid>`. A `review=task` title is not a link. The task
  table gains a Group column, and a task's inspector shows a `group <id>` chip. A task at
  `IMPLEMENTED` is labelled "awaiting group review"; the lamp class stays `IMPLEMENTED`. The
  group page has the header, a Decision section only while the status is `NEEDS_DECISION` (the
  first line of `decision.md`, and a copyable `forge group retry <plan> <gid> --tasks <members>`;
  the page does not run it), the findings from `attribution.json` with ambiguous rows marked,
  the rounds with each member's commit and attempt, known issues, `qa.last`, and a link to the
  review transcript. The group's QA dispatch lives in `groups/<gid>/attempts`. See
  [Groups and group review](decompose-opt-in.md#groups-and-group-review-opt-in).
- **Checks:** each attempt's tests, type checks, lints and builds, read from its dwarf's and
  reviewer's logs, with exits, times and counts, a failed one's last lines, and which of the
  commands its `## Acceptance criteria` name never ran. codex, grok, kimi and qwen logs carry no times, so
  `forge-dispatch.sh` keeps `<role>.clock` (when the log grew, each second) beside each log for
  them; `FORGE_LOG_CLOCK=off` turns it off. An environment problem (Docker, a sandbox's EPERM, a
  port in use, …) that several tasks' failed commands met gets one banner in the run header.
- **Opening a node** shows its attempts, dwarves and reviews, and an inspector with the prompt
  that launched each one, the model, timings by phase, tokens, verdicts and the P0–P3 findings
  of every review (the final review's included). A task's inspector opens on its header, its attempt trail
  with each attempt's reason, its Summary and its Questions (brief questions, grouped the same way, with parked ones collapsed). An affected task also carries that badge in its chips. Run details has a Retro section
  when retro mode wrote one.
- **Solo run:** one task: its attempts, specs, prompts and the final messages.
- It refreshes every two seconds while something runs (five otherwise) while the tab is
  visible, so a run can be watched as it goes. A run can also be replayed from its record.

An infrastructure stop shows as `INFRA · <label>`: `at capacity`, `rate limited`, `usage limit`,
`out of budget`, `login needed`, `network down`, `provider down`, `empty answer` or `cancelled`.
A cause the page does not know, such as an older run's `quota`, is shown as it was written.
Opening the task lists that label, the stage, the harness and model, and `resets …` when the
limit's reset is known. A pause that needs the user says "needs you" with the fix hint, and a
sideways move is a "moved sideways" line under Models. A task at `NEEDS_DECISION` is waiting, not
failed: its inspector gives the reasons, the attempts against the cap, the review ledger, and the
text of `tasks/<id>/decision.md`. forge-ui shows those commands and does not run them, and it does
not offer Retry now. A `NEEDS_INPUT` task is the exception: the inspector can send the answer
(`forge control retry --answer`) and still copies the command. A group at `NEEDS_DECISION` still only shows
`forge group retry` and does not run it. A run whose
unfinished tasks are all waiting is `WAITING`.

The 3D view loads three.js from cdn.jsdelivr.net when first used; offline, the page shows the
same run in 2D. The full page description is in [ui/README.md](../ui/README.md).

## Profiles

The Settings page has a **Profiles** section. Its lede: a named bundle of routing, policy,
gates and budget. A user profile hides a repo profile of the same name, which hides a
built-in. Editing writes `decide.json` at the profile's level.

The list is one button per winning profile: the name, a level tag, a `default` tag when it
is the effective default, and `shadows LEVEL, LEVEL` when that copy hides another. Opening
one shows dwarf and QA pools by tier, then Routing, Policy, Gates, Budget and Source when
the body sets them. An empty body says "This profile sets nothing." A built-in, or any
level that is not `user` or `repo`, says "This built-in profile is read-only. Duplicate it
to change a copy."

Duplicate is offered for every profile. Edit, set as default and remove are offered only
for a user or repo profile. A read-only server (no write token, or controls off) still
lists profiles and shows the summary. It hides the editor, duplicate, default, delete and
the new-profile form, and the page says "This page is read-only: this server has no write
token, or has controls off."

Saving the JSON body replaces that profile, after a confirm. If the profile changed while
it was being edited, saving replaces it with that text. A new profile is a blank body or a
copy, confirmed as "Create profile NAME at the LEVEL level with a copy of X?" or "… with a
blank body?". Duplicate defaults to the user level, or to repo when the source is a repo
profile. Set default writes `default_profile` at the profile's own level. Clear default
removes it from the file that stores the effective default. Writes go through
`POST /api/config/profiles`, which runs `forge config profile`. Unsaved profile JSON counts
as unsaved when the repository changes. The endpoints are in [the API](../ui/docs/api.md).

The run page's Settings section, for a plan and for a solo run, has a **Profile** row when
the run record carries a profile. The label is `Profile`. The text is `NAME (level)`. When
`overridden` is a non-empty list of keys it continues ` · flags override: KEY, KEY`. There
is no row when the record has no profile.

The reader puts `settings.profile` on the run record when `profile.json` has a non-empty
`name` and `level` and an `overridden` list of keys, as `plan` and solo write it. Any other
file leaves the profile out of the record, with a warning, and the row is absent.

## Commands

```bash
bash <skill_dir>/scripts/forge-parallel.sh plan "$PLAN" --repo "$REPO" ... --ui
bash <skill_dir>/scripts/forge-solo.sh "$FORGE_RUN" --repo "$REPO" --dwarf <spec> --ui
<skill_dir>/forge ui open [DIR] [--no-browser] [--port N]
<skill_dir>/forge ui status [--json]
<skill_dir>/forge ui stop
```

- `--ui` opens the run before its first dispatch and prints one line; relay it to the user.
  `forge-ui: <url>` is this page's link, from a server that was started or reused for it. A line that
  begins with `forge dash:` says that the run is open in the dashboard app, which came up or was open
  already; it holds a link only where no window could open, as over SSH, and that link carries the app's
  key: give it to the user and to nobody else. Where the app is not installed, is older than this forge
  or could not show the run, forge-ui does. `--no-ui` is the explicit "no". `plan --ui` prints the line
  under the task table. `forge-solo.sh --ui` is ignored with `--dry-run`.
- The user can approve a plan in the app too, which starts its run there. `run` is refused then, as the
  run is live: follow it with `forge watch <plan>`, which ends when the run does, and go on from its results.
- `forge ui open DIR` does the same for an existing plan or solo run dir; without `DIR` it
  opens the run list. `--no-browser` prints the link only. The browser opens the first time a
  run is opened, not on every `open`.
- `forge ui status` exits 0 when the server runs and 1 when not; `--json` prints
  `{"running": ...}` with pid, port, url, version, build, started and log.
- `forge ui stop` stops it; it exits 0 when nothing was running.
- When the server can write, the page's own actions are forge commands too, each with `--actor ui`
  except compact: Worktrees *Remove* is `forge worktrees rm`, Memories *Forget selected* is
  `forge memory forget`, a waiting task's *Send answer* is `forge control retry --answer-file -`,
  a task's *Queue message* (for its next attempt) is `forge control steer --file -`, and its
  *Send now* (to a running claude or openclaude implementer) adds `--now`,
  and Disk *Compact* / *Compact all* is `forge runs compact --logs`. Removing, forgetting and
  compacting dry-run and ask first; sending an answer does not. `--read-only` hides those buttons
  and leaves every copy button. See [forge-ui](../docs/forge-ui.md#controls).

| Variable | Meaning |
|---|---|
| `FORGE_UI=off` | `--ui` on a runner starts nothing (a note is printed); `forge ui open` still starts the server |
| `FORGE_UI=forge-ui` | `--ui` on a runner opens forge-ui, also where the dashboard app is installed |
| `FORGE_UI_BROWSER=off` | print the link, never open a browser |
| `FORGE_UI_PORT` | preferred port, default `8765`; `--port` wins; a taken port falls back to a free one |
| `FORGE_UI_IDLE_S` | idle seconds before the server exits, default `14400`; `0` never |
| `FORGE_RUN_REGISTRY=off` | runs stop registering themselves (`--ui` and `forge ui open DIR` still register the run they open), and stop writing forge's location list (`<config home>/forge/locations.jsonl`) |

## One shared server

All runs share one detached server on `127.0.0.1`. A second `forge ui open` reuses it.
It is replaced when it runs old code: `open` compares the server's build (a hash of the
`forge_ui` Python files, reported by `/api/health`) with the checkout's, and when they differ,
or the registry directory changed, stops the old server and starts a new one. It exits by
itself after `FORGE_UI_IDLE_S` seconds without a request; the next `open` starts it again.
Concurrent launchers are serialised by a lock, so they never start two servers.

## State and logs

```text
${XDG_STATE_HOME:-~/.local/state}/forge/ui/
  server.json     pid, port, build, registry and the runs a browser was opened for
  server.log      the server's output; read it when the server did not start
  lock            serialises launchers
```

Every plan, run and solo run registers its run dir in forge's run registry
(`${XDG_CONFIG_HOME:-~/.config}/forge/runs/`), whether or not the UI was asked for: that is
how the map shows all of a repo's runs. `forge-parallel.sh run` also records the
`--max-parallel` it was given in `$PLAN/max_parallel`.

## Privacy

The server binds only `127.0.0.1`. **Reading needs no token**: any process on the machine,
under any user who can reach loopback, can read every run it knows, including prompts, diffs and
review text from private repos. A running server keeps serving them, including runs that were
later rerun with `--no-ui`.

**Changing needs one.** The server never writes a run file, a repo or a config itself: every
change is a call of forge's own CLI (`forge control`, `forge brief`, `forge issues`, `forge runs rm`,
`forge runs compact`, `forge worktrees rm`, `forge memory forget`, `forge config`), so validation,
locks and the audit log are the CLI's. Reading a run, the worktree list, the disk report and a
project's memories stays a read. Each server start makes a
random token and puts it in the page it serves; every change must send it back, from a `Host` of
`127.0.0.1` or `localhost` and with an `Origin` equal to that host when the browser sends one, or
it is refused before any CLI runs. There are no CORS headers, so another site in your browser
can neither send nor read a change. Any process that can fetch the page can read the token, as
it can read the runs, so on a shared machine start the server **read-only**: `--read-only`
(`python3 -m forge_ui`), `FORGE_UI_READONLY=1` (also for `forge ui open`), or `forge setup set ui_controls off`. A read-only server
issues no token and answers every change with 405; its `/api/health` says `"controls": false`.
No Remove, Forget selected, Compact or Send answer button is shown, and every copy button stays.
`forge ui open` never reuses a server in the other mode: it replaces it, as it does one running
old code, and `forge ui status` shows the mode.

Every run is registered, so a running server shows every run on the machine, not only those
opened with `--ui`. The 3D view fetches three.js from cdn.jsdelivr.net (no run data is sent;
choose 2D in the page to never contact it).

`--no-ui` and `FORGE_UI=off` only stop a *runner* from launching the server. They do not stop a
server that is already running, do not unregister runs, and do not block `forge ui open`. To
close the exposure, run `forge ui stop`. Do not forward the server's port.

The API contract is [ui/docs/api.md](../ui/docs/api.md).

## Live refresh

A live refresh never cancels what the user is doing. Every view that redraws on new data goes through
`ForgeUI.guard(region, draw)` (`preserve` in `app.js` does): while a pointer is down in the region, a
selection touches it or a `<select>` in it has focus, the latest draw waits and runs when that ends. What the
user just did draws at once, and a hold that lasts five seconds shows **Newer data is waiting**, with a
button that runs it. Anything collapsible in such a view gets a `data-keep` key, which `preserve` and
`ForgeUI.keepOpen` restore. A new view that rebuilds on a poll goes through the same two.
