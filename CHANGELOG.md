# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow the format `{major}.{minor}[.{patch}]` ([...] parts appear only when non-zero).

## [0.24] - 2026-12-14

Forge now manages agent skills: it catalogues the skills each harness loads, installs and updates them from the forge-skills marketplace, and lets a plan's implementers and reviewers run as named agents with exactly the skills you pick. UI tasks are reviewed with before/after screenshots, and an unattended run can split or accept a task that stops for a decision instead of ending with nothing merged.

### Highlights

- A skills marketplace, [forge-skills](https://github.com/Giamme/forge-skills): `forge skills search` finds a skill, `forge skills install` shows its source, version, license and the folders it would write, then copies exactly the files the index pins into the folders your harnesses read, checking each and running none. `forge skills update` follows the index to newer versions and `forge skills remove` takes a copy away. A folder installed by hand or changed since is never replaced without asking, and forge says once a day, when a run ends, which installed skills have a newer version.
- Named agents: `forge agents create`, `edit`, `list`, `show`, `check` and `remove` keep sets of skills from the catalogue, with instructions, a mode (isolated: only those skills; additive: the harness's own too) and the roles they serve, for you or in a repository's `.forge/agents/`. `forge-parallel.sh plan --dwarf-agent`, `--qa-agent` (also per difficulty and per task) gives a plan's implementers and reviewers an agent, and each attempt then gets exactly that skill set on every harness: its own skills folder for claude, openclaude and opencode, the harness's other skills hidden for an isolated agent, the skills inlined into the prompt where a harness takes no folder. A harness that cannot honour an agent is refused at `plan`, before anything is paid for, and each attempt records what it loaded. A plan without agents runs exactly as before.
- UI tasks are no longer reviewed blind. When the repo has `.forge/screenshots` and a task has a `## Screens` section, forge captures the attempt and its base before the review, outside every sandbox, and the reviewer gets the before/after images next to the brief's reference images (`reference: design/board.png — the mockup`, or a Markdown image). A codex reviewer gets them attached; other harnesses open the listed files. The reviewer says what it sees, and a finding about the look ends with `evidence=seen`. A claude or openclaude implementer can end its reply with `FORGE_CAPTURE: <screens>` once per attempt: forge captures its working tree and sends the images back in the same session. forge-ui shows the review's captures, the references and the implementer's capture on the task, and the plan table points out UI tasks whose brief talks about their look but has no `## Screens` section.

### Added

- `forge skills scan`, `list` and `show` catalogue every agent skill on this machine: which of claude, openclaude, codex, opencode, antigravity and grok load it (their plugins and the repository's own folders too), under what name, and where it came from. Two different skills with one name are flagged as a clash. `forge setup` offers the first scan, and the new `forge doctor` reports the catalogue's age, skills no harness loads, broken links and clashes.
- A task can force or block single skills (`tasks/<id>/skills`, or `plan --task-skills`), for both roles or one; a block beats a force and keeps the skill away even where the harness loads it on its own. On a live run or between runs, `forge control agent` sets a task's own agent, `forge control agents` gives every not-started task of a difficulty an agent, and `forge control skills` forces, blocks or drops a skill, each for the task's next attempt and logged in `control.log`.
- forge-ui has Skills and Agents screens: the catalogue's matrix with rescan, update and remove, a Marketplace tab that installs a skill after a dry run naming every folder it would write, and an Agents editor that picks skills from the catalogue. A run's Controls set a task's agent per role, force or block skills as chips, and give every not-started task of a difficulty an agent, so an agent made on the Agents screen runs a task without the terminal. The inspector shows the agent and skills each attempt really had, a blocked skill as blocked rather than missing. Installing, removing and deleting ask first; read-only and exported pages show the same without the controls.
- A task's `prompt.md` can list cases it need not handle under `## Out of scope`. The review prompt lists those entries and says they bind: the reviewer records a case one of them covers as a `FORGE_OUT_OF_SCOPE:` note naming the entry, which never blocks, while a problem no entry covers still blocks as before. `plan` names tasks about timeouts, parsing or input formats that have no such section, and when a task's reviews stop converging its `decision.md` suggests an out-of-scope entry first, with the last reviews' new `reach=unusual` findings as candidates.
- A plan can hold steps forge does not run: a `tasks.tsv` row whose dwarf cell is `external` (a spike, a sign-off, a look check against a design, a deploy) names its owner and a `done when:` line in its `prompt.md`. It takes part in deps but is never dispatched, reviewed or counted as an attempt; once its deps merge it waits as `EXTERNAL` ("waiting on a person"), its dependents wait for it, and `forge control done <plan> <id> --evidence "<url or text>"` marks it done and lets them start. The `run` output, the run summary, `forge handoff`, `forge runs` and forge-ui say what each waits for, whose it is and since when, `results.tsv` keeps its evidence, and `plan --after` refuses to chain after a plan with an open step, naming it and its owner.
- Screenshots of a UI task as soon as it merges (#267): with an executable `.forge/screenshots` in the repo and a `## Screens` section in a task's `prompt.md`, forge runs the hook on the merged integration commit in a throwaway checkout, detached from the scheduler, and keeps the PNGs in `tasks/<id>/screenshots/` with an `index.json`. The run prints `forge: screenshots for <id>: <dir>`, forge-ui shows a gallery on the task, and `forge handoff` lists the captures. The approval table suggests the section for tasks whose files look like UI. A failing or slow hook is one warning and never changes a task's status or the run's verdict; without the hook nothing changes.
- Retro now asks once. When a run's retro report has a "forge should fix this" pattern that was not answered yet, the run ends with a line naming `forge retro issues <plan>`, and the orchestrator shows the exact redacted drafts and asks once whether to file, comment or skip each. Nothing is posted without a yes; an unattended run asks nothing. Patterns filed, commented or skipped for a run are not offered again after a retry (`--all` brings them back). Retro also has a third level, `deep` (`plan --retro=deep`, `forge config set retro deep`, or `forge setup`): with no model call, forge checks the run's own records at the end for warning signs (an identical-diff failure after an unreviewed attempt, a task left running, a review without a verdict, attempt counts that disagree, repeated work, a request refused then applied). `forge retro signs` lists them and `forge retro review` records what the orchestrator found; a sign becomes a note only with a quote from the run record it cites. `plan --retro` still means `on`.
- `run --on-decision stop|split|accept|split,accept` says what a task that stops for a decision does when nobody is there to decide. `split` has the planner split it, `accept` merges its last reviewed attempt with the reviewer's findings as known issues (recorded as forge's acceptance, listed apart in the run summary, and the run still exits 5 as for a failed review), and `split,accept` tries the split first. `accept` also covers a task that failed review with no automatic retry left. `auto --approved` now defaults to `split,accept`, so an unattended run no longer ends with nothing merged because a task waited for an answer nobody could give; `--on-decision stop` keeps the old behaviour, and a profile can set `policy.on_decision`.

### Fixed

- A task's edit of a file that a later task owns no longer merges. When a task that depends on it, directly or through others, lists the exact path in its `files`, the runner restores that file to the task's base before the diff is captured, so two page tasks that each ran the build and committed a partial `index.html` no longer conflict over the file the assemble task writes. The review prompt names the dropped files, `tasks/<id>/drift.dropped` lists them, and the run summary shows them as `(dropped: owned by <task>)` instead of `(named in the brief)`. The planner is also told that a module task asked to run the build must not commit what it writes.
- A profile that runs one model at different efforts in different tiers (for example `sonnet:medium` on the medium tier and `sonnet:high` on the high one) now escalates a failing task to the higher effort instead of stopping for a decision with "already in the highest tier". The step up gets its own failed attempts before the next escalation. Profiles with one model per tier route as before.
- `forge handoff show` now suggests `forge handoff resume <plan> --harness HARNESS --take-over` when another driver was seen in the last 12 hours, since a plain resume would be refused, and its Launch choices list `max_parallel` and `timeout` once, with both values when the plan file and `run.flags.json` differ.
- A task that passed review and then hit `CONFLICT` merging onto the integration branch can now be retried on a live run with `forge control retry <plan> <task>` (it was refused), as well as with `forge-parallel.sh retry` after the run. The retry no longer implements and reviews the task again, and spends no attempt: its reviewed commit is re-based on the current integration branch, which merges with no model when that is clean. When it conflicts, the implementer resolves the conflicted files ("your change passed review; integration moved; make both hold") and the reviewer judges only the resolution. On a live run the retry waits while another running task works on one of the conflicted files. A live run now says `forge: needs you: <task> CONFLICT …` with the command, the run summary lists each conflicted task with both commands, and when a task drifts into a file another task of the run declares, the run output and the reviewer are told before the merge.
- On Windows in MSYS2 mode (`FORGE_WIN_MODE=msys2`), claude and openclaude implementers no longer run with live steering, as on native Windows. A claude implementer that writes `post_turn_summary` or `task_summary` after its final result (newer Claude Code versions do) is now ended after its grace and its work goes to review, instead of running until the watchdog records a `TIMEOUT`.
- An implementer that runs out of output room before it writes anything (for example a model that tries to write a whole large file in one tool call) is now a failed attempt instead of an infrastructure pause. It is sent back without a review as `CUTOFF`, counts toward `--retry-failed` and escalation like any failed attempt, and the next attempt is told to write large files in parts. Before, the run paused on `empty` and, with no infrastructure retries configured, stopped with exit 8 having tried nothing else.
- `review --qa-threshold` now says that the threshold it sets also gates the plan's later task reviews, and how to reset it, and `run` prints the plan's threshold and where it came from whenever it is not the default.
- A planner's plan or a reviewer's verdict is no longer lost when the model takes one more turn after its reply to answer a background task it started. Forge keeps the latest result that carries a plan or a verdict, and says when it used an earlier one. Before, a planner could return a complete plan and still have it refused for having no plan block.
- `run --retry-failed` now says which task it does not re-queue and why (for example a task whose decided attempts are used up), with the `retry` command that resumes it, instead of ending with the same summary and no word. The end-of-run hint offers `run --retry-failed` only when a run would retry one of the failed tasks, and lists the others under `retry` with their reason.
- `run --on-decision accept` (the fallback of `auto --approved`) no longer merges an attempt that breaks the tests it touches. When the repository has a `.forge/verify-subset` command, forge first runs the tests the attempt affects on the reviewed commit, as `plan --pre-review-tests` does; if one fails on it and passes on the task's base, the task is not accepted and waits for a person, with the failures in `tasks/<id>/accept.tests.md` and the reason in its `decision.md`.

## [0.23] - 2026-12-02

Forge splits a large task into subtasks by itself, `forge setup` gets a new machine ready in one pass, and you can send a message to a running claude or openclaude implementer or queue one for its next attempt. Reviews run the checks a brief asks for, Fractal is removed, and each model alias now runs one exact model on every harness.

### Highlights

- A task can be split into subtasks, at every level, by forge itself. The subtasks run as a plan of their own inside the task's files, each in its own worktree with its own review; when all have merged, the task is reviewed once on everything they produced. The planner can propose a split when it plans, you can split a task that stopped with one approved choice and no edit of `tasks.tsv` (`retry <plan> <task> --decide split --subtasks FILE`, or `--planner SPEC`; `forge control retry` on a live run), and `run --auto-split` lets the planner do it without waiting. Keeping a task whole is always valid and is recorded with its reason. A split keeps the task's work; `--decide split=fresh` starts over and keeps the old work on a ref.
- `forge setup` gets forge ready in one short pass, right after `forge install` on a terminal and again any time: it shows which agent CLIs are on this machine and which models each one runs, then asks for the models that build and review (the `balanced` profile first, or a pick per tier), the review threshold and shadow review, the defaults for `--sweep`, `--file-issues` and `--reviewer-session`, brief, summaries and retro with the model each needs, forge-ui (ask, always or never; read-only or with controls), whether this repository's `.forge/` memory is committed, kept local or off, decision models, storage, the update check and Ripwire. The answers become defaults, so the first `/forge` run asks none of it. `forge setup show` lists every answer, where it is stored and the command that changes it; `forge setup --defaults` takes the recommended answers and `forge setup export` / `--from FILE` copy them to another machine, all without a prompt. Setup never calls a model and sends nothing unless an answer says it will. Install no longer asks about Jev itself, and `forge update` never runs setup. Changing brief, summaries or retro now says it only reaches runs planned afterwards, and `forge control set <plan> summaries-model <spec>` changes a planned run's summaries model.
- `forge control steer <plan> <task> "text" --now` sends a message to a task's running claude or openclaude implementer, which takes it in at its next tool call without stopping. Those implementers now start with stream-json input (`--input-format stream-json --replay-user-messages`) fed by forge, and forge ends them a few seconds after their final result (`FORGE_LIVE_GRACE`, default 10) when no background task is open. `--now` is refused when the task has no live implementer, and a message that arrives after the final result waits for the next attempt. forge-ui adds *Send now* beside *Queue message* while the implementer runs live, and shows each message in the conversation where it landed. `control.log` records `steer-sent`, the dataset marks the message `mode: live`, and `FORGE_LIVE_STEER=off` turns it off.

### Added

- forge-ui shows who drives a run and the notes earlier sessions left: a Handoff section in Run details, with the harness and session from `forge handoff claim`, when it was last seen (stale after 12 hours, when another session may claim the run), and the `forge handoff note` notes, newest first.
- `forge-parallel.sh verify <plan-dir> [--verify-retries N] [--verify-parallel N]` runs a plan's verification of its integration branch again and nothing else, after a lane was fixed or to tell a flaky failure from a real one, without starting a `run` that has nothing to dispatch.
- `adopt` recognises a resubmission: a range that extends one a review refused (or one named with `--resubmit <adopt-dir>`) is reviewed with the previous review's findings, the commits and the diff since that submission, and the reviewer is asked to settle each earlier finding, and look for its siblings, before reviewing the rest. After `--escalate-after` refusals of the same work (3 by default, the plan's setting when it has one) the next resubmission waits for a decision: `--decide resubmit` for one more round, `--approved` to keep it, or adopting it in parts. Each review records its submission in `adopt-*/submission`, and a refused range taken from elsewhere stays reachable at `refs/forge/adopt-refused/<adopt-dir>`.
- The approval table now lists the model each spec runs today, under the waves: `sol:high  gpt-6.2-sol on codex`. When an alias has moved to a newer model you see it before anything is spent.
- Three limits bound every split: `plan --split-depth N` (default 2 levels; 0 turns splitting off), `--split-children N` (6 subtasks per split) and `--split-nodes N` (24 subtasks in the run). They are shown under the approval table and frozen by the first run. A split that would pass one is not made: the task runs as one piece and is recorded as `bounded`. One `--max-parallel` bounds the whole tree.
- A goal larger than one plan is planned stage by stage: the planner lists the stages that follow in `later`, and `forge-parallel.sh next <plan>` plans the next one from the merged plan's integration branch, with its models, options and limits, stopping at its own approval table. `integrate` on the last plan brings the whole chain.
- The tools read subtasks at every level: `forge runs tree <plan>` prints the tree with each decision and reason, `forge runs` counts subtasks, `forge runs rm` removes a run's sub-plans with it, `forge control show`, `forge handoff` and `forge watch` name subtasks by path, `forge handoff resume` recovers stale subtasks, and the dataset records each decision. forge-ui shows a split task's tree with every node's decision, reason, model, tokens and diff.
- forge-ui can set the implementer and reviewer for each task difficulty (low, medium, high) from a plan's inspector, for the tasks that have not started yet: one model or a pool separated by commas, as `--dwarf-low` and the other tier flags take them. From the terminal it is `forge control models PLAN low --dwarf haiku:xhigh,sonnet --qa opus`. Started tasks keep their model. Every model spec in the controls, a pin included, now shows the model it runs (for example `astra:xhigh runs gpt-6.2-astra on codex`), also while you type it.
- A decomposed `run` now prints a `forge: needs you:` line the moment a task stops for a decision or an answer (and `forge: stopped:` for an infrastructure stop), with the file to read, while the other tasks keep running, so the agent driving the run can bring it to you straight away.
- A task stopped because its fix needs a file no task declares can now get that file added and resume with one command, on a live run too: `forge control retry <plan> <task> --decide files+=<path> --reason "…" --approved` (or `forge-parallel.sh retry` with no run live). Its `decision.md` prints the command with the path filled in, and says that on a live run the other choices are given through `forge control retry`.
- `forge control steer <plan> <task> "text"` queues a message for a task's next implementer attempt, on a live run or not. It starts nothing: the next attempt, whatever starts it, gets the message in its prompt beside any review findings, and its reviewer sees it as part of the requirements. forge-ui has a *Message for the next attempt* box on each task and marks steered attempts on the attempt trail. Steered attempts are recorded in the dataset (`steered`: actor, time, hash and length) and left out of `forge dataset routing`, `reviewers`, `pairs`, `export` and forge-ui's leaderboard unless `--include-steered` is given.
- Reviewers now run the checks a task's acceptance criteria require even when they take longer than the usual five-minute test guideline, and report `FORGE_TESTS: PARTIAL` when a check was stopped or skipped, so an incomplete review stands out in the summary and in forge-ui. `--qa-test-minutes N` changes the guideline (`0` removes it).
- When a run's verification fails after a lockfile or a path in `.forge/setup-inputs` changed since setup ran, forge now says that generated files may be out of date instead of leaving you to hunt for a broken merge. `--setup-before-verify` re-runs setup in the integration checkout before verification so those files are rebuilt.

### Changed

- **Breaking:** An alias now names the same model on every harness. Rows that used to give a different model under the same name have aliases of their own: Antigravity's Claude models are `opus-4.6` and `sonnet-4.6`, GitHub Copilot's older Fable and Grok on opencode are `fable-5.1` and `grok-4.6`, and Gemini Pro on opencode is `gemini-pro:...:opencode`. `opus::antigravity` or `gemini::opencode` no longer quietly runs another model: forge passes the name through as a literal id and its note names the alias that harness serves. Dispatches recorded under the old rows are counted under the new aliases in review statistics and forge-ui's leaderboard.
- The forge skill now loads for questions about a run that already exists (resuming, retrying, a task at `NEEDS_INPUT`, `NEEDS_DECISION` or `INFRA`), not only for starting one, and its text is shorter so the parts that matter survive a long session's compaction. Invoking `/forge` in Claude Code pre-approves only forge's own commands instead of every shell command, and the antigravity plugin carries forge's real version.
- `sol` and `astra` now resolve to gpt-6.2-sol and gpt-6.2-astra on codex, openclaude and opencode. The previous models are still available as `sol-6.1` and `astra-6`, and dispatches recorded on them are counted under those names in `forge dataset reviewers`, review history and forge-ui's model leaderboard, never mixed into the new `sol` and `astra`. A pin such as `astra:xhigh` from forge-ui now runs the 6.2 model instead of silently falling back to the older one.
- Forge now installs the latest Ripwire release instead of the pinned 0.4.0, and works with Ripwire 0.6 and later (an older binary is skipped with a note saying how to update). `forge ripwire status`, `forge ripwire install` and `forge ripwire update` show, install and update it; `update` only ever replaces the Ripwire forge installed in `~/.local/bin`. When a run ends and a newer Ripwire is out, forge says so at most once a day and, on a terminal, offers to update it right away. It stays quiet in CI, offline, and with `FORGE_RIPWIRE=off` or `FORGE_UPDATE_CHECK=off`.
- `opus`, `sonnet`, `haiku` and `fable` on claude and openclaude now run an exact model (Claude Opus 5.5, Sonnet 5.5, Haiku 5.5 and Fable 5.2) instead of whatever the claude CLI's own `opus` or `sonnet` points to that day. What runs is what the approval table and the statistics say, and a new Claude model reaches forge through a registry update, the way new GPT models do.
- A `STALE` verification is now explained wherever it appears: `forge attribute` refuses it with a clear message, and final-review prompts and `forge pr` bodies show which earlier commit was verified.

### Removed

- **Breaking:** Fractal, the optional execution backend, is removed: `forge fractal`, `--fractal`, `--no-fractal`, every `--fractal-…` flag, the solo `--dwarf-low|medium|high` pools that routed its child tasks, its installer and its forge-ui endpoints. Each removed flag and command exits 2 with one line that says so. Runs made with Fractal stay readable in `forge runs` and forge-ui, but `run`, `retry` and `forge handoff resume` refuse them; start a new run for the work that is left. `forge du` shows what the old runtime left on disk. Splitting a task into subtasks is now part of forge itself.

### Fixed

- forge-ui: a learning's text in the Memories table wraps inside its column instead of running over the next ones; the confirm before forgetting learnings keeps one line per learning; the Worktrees dry run says when merged branches or leftover folders go too, and asks "Remove 1 worktree?" in the singular.
- A run stopped while a task's committed attempt was under review (a crash, Ctrl-C, or `forge handoff resume` after one) retries that task with the review only. It used to send the task back to its implementer, whose unchanged code was then refused as identical to the previous attempt and failed without a review; `forge handoff resume` also keeps that attempt's number.
- A review that reports failing tests (`FORGE_TESTS: RAN — FAILED: <names>`, `FORGE_TESTS: FAILED — <names>`, or `FORGE_TESTS_FAILED: <names>`) now keeps a `FAIL` verdict from being accepted and turns a `PASS` into `FAIL`, even when every itemised finding is milder than the blocking threshold. Reviewers are asked to report tests failing because of the change as blocking `CONFIRMED` findings (while pre-existing unrelated failures stay in prose), and retries/summaries read the gate's reason directly so `PASS -> FAIL` overrides name the failing tests.
- Merging a commit onto the integration branch (`accept`, a deferred `adopt` or `retry`, or a mid-run merge) now marks any prior `verification.status` (`PASS`, `FAIL` or `INTERRUPTED`) as `STALE` and clears `verification.exit` whenever `accepted.integration` moves past `verification.commit`, and `accept` notes that the merged result is unverified until `run` or `integrate` verifies it.
- Reviewers can now run checks that need files your setup command generates, such as a code-generation directory, and not only installed packages. Forge links the ignored files that setup created (plus any paths listed in `.forge/review-links`) into every review checkout, never links secrets such as `.env`, and tells the reviewer up front what it could not provide.
- forge-ui's Findings tab no longer says issue states were read from GitHub for a repository with no GitHub remote; it says nothing was read. In read-only mode the Memories tab keeps each learning to one line: a row's `forge memory edit` and `add` commands open from its *Commands* button instead of sitting in every row.
- Verification runs the lanes (`.forge/verify.d/`) and `.forge/verify` committed on the branch it verifies, not the repository root's copy, so an adopted range that renames a suite and updates its lane is verified with the new lane. Before a run, forge says which lanes differ from the root's. Only committed files count: a repository that keeps `.forge/` out of git still uses the root's lanes.
- A `retry_per_model` file that does not hold a number from 1 to 99 (edited by hand) is now named as ignored in the plan table and at run start, as the scheduler already treated it, instead of being shown as the setting with a worst case computed as if it applied.
- `integrate` no longer refuses a working tree whose only changes are forge's own project memory (`.forge/memory.md` and `.forge/ledger.tsv`), and `plan` no longer warns about uncommitted work for them alone. When the tree is dirty for another reason, the refusal lists the changed paths.
- `forge handoff resume` holds the plan's lock while it saves and resets the worktrees of stale `RUNNING` tasks, so a `run` started at the same moment is refused instead of racing the git reset and the status write. When another forge command already holds the lock, resume names it and changes and starts nothing (`"locked": true` in `--json`).
- A run from a linked git worktree whose `.forge/` is not tracked now keeps its project memory in the main checkout's `.forge/`, so `git worktree remove` can no longer delete its learnings without a word. Every reader agrees (`inject`, `forge memory show/learnings/forget/add/edit`, the decision-model gates, the run dataset), the end-of-run line names the folder, and `forge memory where <repo>` prints it. A worktree that already kept a ledger of its own has its rows moved to the main checkout's once, its files renamed `*.merged`. A tracked `.forge/` or `FORGE_MEMORY_PER_CHECKOUT=1` keeps memory per checkout.
- With `--retry-per-model` and `--escalate-effort`, a task on a plan without tier pools now moves to the next effort of its model once it has failed N times there, as the escalation policy says, instead of stopping as `FAIL` with retry budget left.
- forge-ui no longer shows a run whose scheduler died (a crash, a killed terminal) as still running: the tasks it left running read as interrupted with `forge handoff resume` to pick the run up, the clock stops, Projects stops counting it as live, and its worktrees can be removed.
- Editing a task's brief while its review runs no longer lets that review's `FAIL` count: the attempt is redone on the new text at no cost, with the review's findings passed along. Every other brief change after `plan` (between attempts, while a task waits) is now recorded in `control.log` when the next attempt starts, and the run summary marks a drifted file the brief names as `(named in the brief)`.
- Switching task summaries on for a plan that has no summaries model is now refused, with the command that sets one (`forge control set <plan> summaries-model <spec>`), instead of being accepted and then skipping every summary silently. `summaries-model default` is refused while it would leave a planned plan with no model. A new `forge control set <plan> brief-model <spec>` changes the brief model of a planned plan, and `forge config set brief.model` names it. forge-ui shows the run's summaries model next to the Summaries switch, with a field that sets it.
- A retry review that passes no longer turns into `FAIL` because the reviewer recapped the last round's findings. A bullet marked `(fixed)`, `(resolved)` or `(addressed)`, and the list under a recap title such as "Previous findings", are no longer read as blocking findings of this round; a recap that says a finding is not fixed, still present or regressed still blocks, and so does a `CONFIRMED` finding listed with the recap that never says it was fixed. Reviewers are also asked not to lead a fixed finding with its severity.
- `plan --collapse-chains` (on by default in `auto`) no longer refuses its own plan when the planner put the chained tasks in a review group (`group …: member … is not in tasks.tsv`). Collapsing now rewrites `groups.tsv`: the parts become `combined`, and a group made only of parts is dropped. The original is kept as `groups.precollapse.tsv`, and `collapsed.json` lists the dropped groups.
- Reviewers can run tests that need a git submodule: task, final, adopt and solo review snapshots now get each submodule's files the way task worktrees do, and the reviewer is told which submodules it has (or which forge could not fill). Git does not see the files, so the snapshot's fingerprint and `git status` are unchanged.
- On Windows, verification no longer ends with an error when forge-ui or another reader has `verification.lanes.json` open at the moment forge rewrites it: the rewrite waits briefly for the reader instead.

## [0.22] - 2026-11-23

Forge runs on Windows: natively from Git Bash, or inside MSYS2 if you prefer. Plus fixes for plan reviewers, retries after a brief edit, decisions and verification status.

### Highlights

- Forge now runs natively on Windows, from Git Bash with the regular Windows Python 3.9 or later. Start it with `forge` after an npm install, or with `forge.cmd` from CMD or PowerShell. `forge install` links skills with directory junctions instead of symlinks, and a run's processes are stopped together through Windows Job Objects. If the Microsoft Store alias hijacks `python3`, forge sets up its own shim. Thanks to Kratoswer-byte for the port.
- On Windows you can choose MSYS2 mode instead: forge then runs inside MSYS2, where process groups, signals, file locks and symlinks behave as on Linux. Set `FORGE_WIN_MODE=msys2` and start forge from Git Bash as usual, or start it from an MSYS2 shell. Setup and limits are in [Install](docs/install.md#windows-msys2-mode). Thanks to Bardugo624.

### Fixed

- Approval, status and results tables stay aligned when task ids are longer than 14 characters: the `id` column now fits the plan's longest id.
- A `plan` that was refused because tasks were `UNASSIGNED` no longer leaves the fallback `opus` reviewer stuck on them, so a following `plan --qa ...` picks the reviewer you ask for. `plan` also tells you when `--qa` leaves reviewers you set explicitly unchanged.
- While a new verification is running, forge no longer shows the previous verification's result next to the new commit.
- In forge-ui's 3D view, tasks with 8 or more attempts now show every attempt's boxes at full height when opened, instead of the later ones stopping short or staying hidden.
- On Windows, running `forge install` again no longer re-creates links it already made when Git Bash shows the same folder under a different path (such as `/tmp` or a short `PROGRA~1` name).
- Escalations and group operations no longer print stray `No such file or directory` messages when an optional plan file is missing.
- After you resume or accept a `NEEDS_DECISION` task, its old decision is cleared, so a task that later ends `FAIL` no longer points you at a `--decide` that doesn't apply. Running `--decide` on a `FAIL` or `UNKNOWN` task now tells you to use `retry` without it.
- Retrying a task after you clarify its `prompt.md`, `approach.md` or `qa_threshold` now reviews the same code again against the new brief, instead of refusing it as an identical diff. With an unchanged brief, an identical diff is still refused.

## [0.21] - 2026-11-19

Groundwork for native Windows support, plus fixes for macOS with Python 3.9 and for parallel tasks that start at the same moment.

### Highlights

- First step toward native Windows support: file locking, safe file opening and process handling now go through one cross-platform layer that also works on Windows. Nothing changes on macOS or Linux, and Windows isn't usable yet: the Windows launcher, installer and docs come in the next part. Thanks to Kratoswer-byte for the port.

### Fixed

- On macOS with Python 3.9, such as the system `python3`, every phase of a run was recorded as taking about 0 seconds, so `report` and forge-ui showed wrong phase times. Phases are now timed on a clock that all of forge's processes share.
- In brief mode, a task that waits for the brief writer could start right away on macOS with Python 3.9, as if the writer had already finished. The scheduler now always checks the writer the first time.
- forge-ui no longer looks up the machine's full host name before it starts listening, which could delay its startup by several seconds on macOS.
- The planner refuses a reply nested more than 64 levels deep or holding a number over 4,300 digits the same way on every Python version, and forge-ui refuses a profile nested that deep. Before, Python 3.12 and later accepted the deep profile, and older Python 3.9 builds spent a long time parsing the huge number.
- In a parallel run, a task that started at the same moment as others could end ERROR with "could not create worktree — fatal: could not open '.git/worktrees/<id>/gitdir'". Tasks no longer clean up stale worktree registrations while another task is creating its worktree.

## [0.20] - 2026-11-17

Review findings you can trust and manage: one record per repository with issue states from GitHub, forge findings and forge-ui actions, an optional triage agent, and a sweep per finding.

### Added

- You can now manage review findings. `forge findings` shows every finding of a repository and marks them fixed, dismissed, reopened, to file or a duplicate, with tags (ui, tests, infra, backend, docs by default, or your own), notes and edits. forge-ui's Findings tab does the same on selected rows and files the selected ones as issues, and its Memories tab can add and edit learnings (`forge memory add` / `edit`). An optional triage agent, run on a model you name, proposes duplicates, fixes, tags, issues and forge plans for related findings; nothing changes until you approve a proposal.

### Changed

- `--sweep` now works per finding instead of once per plan: a later run of the same plan sweeps the findings its new tasks left, in a new round, and never a finding an earlier round already tried. When there is nothing new, the run summary says so. A finding the sweep fixed is recorded as fixed once its fix task merges.

### Fixed

- Review findings now show their real state. A finding that was filed as an issue, fixed in the code, dismissed or swept no longer shows as open: forge reads issue states from GitHub (closed issues count as fixed), keeps one record per repository whatever checkout or worktree a run used, and finds every run of the repository, including runs from removed worktrees. forge-ui's open count leaves out shadow and unlabelled reviews.

## [0.19] - 2026-11-15

Group review and wider brief answers; a retry budget per model, scripted tasks, chained plans and forge handoff; early stops for a fix outside the task and for a prompt edited mid-attempt; forge-ui runs its own commands; and forge's website.

### Highlights

- forge has a website: https://giamme.github.io/forge/, with plain-language docs from install to steering a live run, a route map of a run, and the full reference one link away. It is built from `site/` with no dependencies and published by GitHub Pages; the npm package links to it.

### Added

- `plan --reviewer-session-rate R` turns the reviewer-session experiment on for a sampled share of the tasks, balanced by difficulty and fixed at plan time, so one run can compare continued and fresh review rounds. The other tasks log `not-sampled` in `review_sessions.tsv`.
- Brief mode part 2: a task's questions name its group, `--brief-scope wave|plan` lets you answer wider questions, and the answer becomes a proposal (`forge brief propose`). Nothing in the plan changes until you approve its exact diff with `forge brief apply PLAN PID --approve HASH`, or reject it. A wave proposal changes only that group's unstarted tasks; a plan proposal can also add, remove or split tasks. Affected tasks get their questions asked again. Proposals can be approved or rejected in forge-ui too.
- Opt-in group review (`plan --groups waves --group-review`): related tasks share one QA dispatch over their combined diff. Each finding goes back only to the member whose files it names (or the members a `{tasks=…}` tag names), the group merges in one step once it passes, and a finding that names no member stops the group for your decision (`forge group show|retry`). Groups and their review show in forge-ui. Group dispatches are recorded as `scope=group` and kept out of reviewer statistics. Fewer dispatches are not yet a measured saving.
- Groups derived with `plan --groups waves` get a title (`Wave N`). The approval table shows each group's title and goal, says which groups have no goal, and `forge group set PLAN GID --goal "…"` (or `--title`) sets one and freezes the groups again, logged in `control.log`.
- Chained plans (`plan <dir> --after <prev>`): a plan can start from an earlier plan's integration branch, so a second milestone builds on the first before either is integrated. `run` refuses when the earlier plan moved, and `integrate` names the whole chain it brings in.
- `forge handoff`: another session or another harness can pick up a run. `show` reports what the run is doing and what needs a person, `note` leaves a line for the next session, `claim` records who drives it (a 12-hour lease, `--take-over` to override), and `resume` follows a live scheduler or restarts a stopped run detached with its recorded flags, after saving and resetting tasks left `RUNNING`.
- A task whose every blocking finding needs a file it does not declare now stops early as `NEEDS_DECISION` (reason `plan`) instead of spending more attempts. The reviewer marks such a finding `{outside=path}`; the implementer can claim one with a `FORGE_BLOCKED: <path>: <why>` line for the reviewer to confirm or refute. `decision.md` names the task that owns each path and the plan edits that fix it (add the file, depend on the owner, or merge the rows).
- Editing a task's `prompt.md` or `approach.md` while its attempt runs no longer gets the old work reviewed against the new text: the attempt becomes `STALE`, spends nothing, and the implementer is re-dispatched with the new requirements and a diff of what changed. `control.log` records it as `prompt-changed`, and the dataset keeps such attempts out of pass rates.
- Retry budget per model (`plan --retry-per-model N`): a task may fail N times on each model the retry policy gives it before it moves a tier up, replacing `--escalate-after`. The approval table prints the worst case: the most implementer, reviewer and shadow dispatches the plan can spend if every rung fails.
- Scripted tasks: a `tasks.tsv` row whose dwarf column is `script` runs the executable `tasks/<id>/run` in its worktree instead of a model, from the task's base on every attempt, under the plan's timeout. A non-zero exit fails the task with no review; otherwise the result is reviewed as a script's output. Codemods and generated files no longer need a model to type them.
- forge-ui runs its own commands when controls are on: remove finished or failed worktrees in bulk (`forge worktrees rm`), forget memory learnings (`forge memory forget REPO category:key`), compact one run or all runs from the Disk screen, and answer a waiting task's question from the task panel (`forge control retry --answer`, which also prepares the retry itself when no run is live). Read-only mode shows each command to copy instead.

### Changed

- `terra` now resolves to gpt-6.1-terra. The previous model is still available as `terra-5.6`, and dispatches recorded on it are counted under `terra-5.6` in `forge dataset reviewers`, review history and forge-ui's model leaderboard, never mixed into the new `terra`.

### Fixed

- forge-ui: each run on the Disk screen links to its run page again. The screen matched runs by path, and its real path often differed from the one the run list uses; it now gets each run's key from the server, and a run dir the run list does not show stays plain text.
- Reviewers can run tests that need a temporary directory: every read-only dispatch gets a writable temp dir of its own outside the repository (`TMPDIR`, `TMP`, `TEMP`), removed when it ends. On codex the read-only sandbox now allows writes to that directory alone, so test runners such as Vitest no longer stop with `EPERM`.
- A task whose diff is over 400 KB is reviewed: the reviewer gets the diff's stat and reads the diff in its snapshot, as the whole-run review already does, instead of a prompt its harness refuses. If a harness still refuses a prompt as too large, the task's note says so and points to `adopt` or a split, since a retry would send the same prompt.
- An implementer whose CLI cancelled its session before it changed anything (grok does this when a tool call needs an approval a headless run cannot give) is now an infrastructure stop: the task waits as `INFRA` with no attempt spent. It used to fail as an empty diff marked never to retry, which also blocked every task that depended on it.

## [0.18] - 2026-11-13

Around each task and on disk: retro notes, brief mode, task summaries and the task inspector; review snapshots removed after each review, forge runs compact, forge du and the Disk screen, and a list of everything forge puts on disk.

### Added

- Retro notes, opt-in with `plan --retro` (or `forge config set retro on`): implementers and reviewers record what got in their way (a missing tool, a flaky test, a wrong instruction), each with its command and error and checked against the run's own logs. `forge retro report` groups them into `retro.md` (forge's own problems, the project's, the environment's) with counts across tasks and earlier runs. `forge retro issues` drafts redacted GitHub issues for forge's repository and posts only what a person approves by hash. Nothing leaves the machine otherwise (#132).
- forge-ui: the task inspector opens with the task's goal, acceptance criteria and links read from its prompt, then an attempt trail: each attempt's model, verdict, worst finding and why it was retried (automatic, a person's retry, an escalation), each line linking to that attempt's executions (#133).
- Task summaries, opt-in with `plan --summaries on --summaries-model SPEC`: a cheap read-only dispatch writes a few sentences per task, plus one sentence for the tasks table, rewritten only when the task's attempts, status or review change. `forge summarize` runs it by hand, and `forge control set summaries on|off` (or `--task ID on|off|inherit`) switches it during or after a run. forge-ui shows each summary in the inspector with its model, time and sources, marks one out of date, and has a master switch and a per-task override. forge never picks the model (#133).
- Brief mode, opt-in with `plan --brief advisory|gated|strict --brief-model SPEC`: before each task starts, a cheap read-only dispatch writes the questions only you can answer, each with why it matters, options and the default forge will assume. Answers (`forge brief answer`, or the answer box in forge-ui's inspector) go into the task's prompt. `gated` holds a task with an unanswered must-answer question, and `strict` makes `run` exit 3 while any is open. After a merge, dependents' open questions are flagged as possibly stale, and an answer that comes after its task started is kept as late, with a `forge control add` suggestion. forge-ui lists the run's open questions, flagged first, then by how soon each task starts (#135).
- `forge control accept <plan> <task> --reason "…" --approved` accepts a `FAIL`, `UNKNOWN` or `NEEDS_DECISION` task while its run is live. The scheduler applies it at its next pass, just as `forge-parallel.sh accept` would: the findings become known issues, the task merges, and the tasks waiting on it start in the same run instead of ending `BLOCKED`. `control.log` and `accepted.by` record who asked and why. With no live run it is refused, and points to the plain `accept` (#138).
- `forge runs compact` takes back the space run dirs hold for nothing and keeps every run: after a strict dataset import it removes leftover review snapshots and, with `--logs`, gzips each dwarf's and reviewer's log copy (forge-ui reads them the same way). It holds the run's lock, skips active runs, and reports anything forge did not create (a dependency install inside a run dir) instead of deleting it. On a real 2.3 GB plan dir it took back 2.2 GB (#139).
- `forge du` shows what forge takes on disk (each run dir's snapshots, logs and other files, each run's worktree folder, and the data home) and the command that takes each part back. forge-ui's new Disk screen shows the same report, with the commands to copy (#139).
- At run start forge compacts the repository's idle runs in the background and warns when its forge files passed a size you set. `forge config set storage.compact auto|off` (default `auto`) and `storage.warn-gb N|off` (default 20) control it; a run never waits for it (#139).
- The Disk screen in forge-ui now charts where the space goes: one bar by kind (review snapshots, logs, other run files, what is not forge's, worktrees, the data home) and one per repository, with sizes and shares on hover.
- forge now keeps a list of everything it puts on disk, in `<config home>/forge/locations.jsonl`: every run dir and worktree, with its repository's git dir and main checkout, and when forge removed it. `forge du`, `forge runs compact` and forge-ui's Disk and Worktrees screens use it to know where to look, so a checkout deleted by hand, a symlinked path or a run dir that is gone no longer hides anything. It is written even with the dataset off (`FORGE_RUN_REGISTRY=off` turns it off), and filled once from the run registry and the worktrees already on disk.

### Fixed

- Run directories no longer grow by a full copy of the repository for every review: forge removes each review snapshot (task, final, shadow, solo and adopt reviews) once the review ends, whatever its outcome, and a task's next review removes one an interrupted review left behind. `review.base`, `review.deps`, the prompt, the log and the verdict stay. `FORGE_KEEP_SNAPSHOTS=1` keeps them for debugging. Snapshots that existing runs already hold are untouched (#139).
- A forge command refused by a plan's lock (`accept`, `retry`, `integrate` and the others while another one runs) now says which command holds the lock, with its pid and start time, and on a live run which `forge control` command to use instead, rather than a bare `[Errno 35] Resource temporarily unavailable` (#138).
- A final review stopped by a signal no longer leaves its review snapshot behind for good: the plan's next final review removes it, as a task's next review already did (#139).
- forge-ui's Worktrees screen no longer greys out worktrees that are still on disk. It used to miss a repository reached through a symlink, or one whose recorded checkout was deleted by hand; their worktrees then showed as removed or not at all. Now it finds a repository through any of its worktrees and never calls a worktree on disk removed. It names a repository git cannot list, counts a split task's worktree as the run's, and offers to delete a folder left where a worktree was. The screen opens on the worktrees on disk.

## [0.17] - 2026-11-11

Measure reviews and routing: outcomes recorded at the end of every run, finding facts, paired reviews, task risk and a look inside each difficulty tier, all in shadow; plus adoption fixes.

### Added

- forge-ui: each adopted range listed above the final review now opens its review (verdict, gate, findings, what a person kept, the reviewer's reply and prompt) and the range's diff with the findings pinned, through `/api/runs/<key>/adoptions/<name>` and its `/diff`. An export includes them, and keeps each adoption's reason private unless texts are included (#131).
- Outcomes are now recorded without anyone running `forge dataset outcomes`: the end of every `run` and `integrate` harvests that repository, bounded by `FORGE_OUTCOMES_TIMEOUT` (default 20 s), never changing the exit code, and off with `FORGE_OUTCOMES=off`. The harvest also follows work where it went: an integration whose branch a pull request merged and deleted is measured on the branch it landed in, and so is a run whose integration branch was merged by hand. `forge dataset status` shows the outcomes recorded and when they were last harvested (#120).
- Reviewers now end each finding with three facts: its reach (main path, realistic or unusual), its origin (new in this change or already there) and their evidence (ran it, traced it or suspected). The facts are recorded in shadow. No verdict changes, and `forge issues`, the ledger and forge-ui read a finding with them exactly as one without. forge-ui shows them beside each finding in the diff. The new `forge dataset facts` command reports how often two reviewers of one attempt agree on reach compared with severity. It also replays candidate rules on past reviews, such as "unusual reach does not block unless P0" and "existing problems do not block", and lists the findings each rule would have let through (#119).
- A shadow review (`--shadow-qa`) no longer repeats its primary's exact settings when another listed spec differs. If every listed spec is identical to the primary, the shadow still runs but is labelled a control, so it measures noise and never counts as an effort comparison. The new `forge dataset pairs` command groups paired reviews by what differs between the two reviewers: effort within one model, another model, another family, or nothing (controls). For each pair of settings it reports verdict agreement with a 95% interval, the blocking findings only one side found, and how many times the tokens and time each side used. Listing a reviewer's own model at another effort, such as `--shadow-qa sol:medium` beside `sol:high` reviewers, now measures what that effort buys (#121).
- A task can now carry a risk rating, separate from its difficulty: what a mistake that gets through would cost. The planner rates it, or you write `low`, `medium` or `high` to `tasks/<id>/risk` before `plan`. It is recorded in shadow. No model, reviewer or verdict changes, `tasks.tsv` keeps its columns, and a plan without ratings behaves as before. The new `forge dataset risk` command shows tasks by difficulty and risk together: how often the two ratings differ, and, per pair, first-try passes, serious findings and landed work that did not hold. The docs now say that reviewer tiers follow difficulty (#122).
- The new `forge dataset tiers` command looks inside each difficulty tier before anyone adds a tier. It sets plan-time facts (declared files, dependencies, wave, prompt size) against first-try passes, attempts and unfinished tasks. Each fact is tested on runs the split never saw, and adjusted for the implementer, so a weaker model mix is not read as harder tasks. Facts known only after the attempt, such as the diff size, are reported apart. `--sample` writes past prompts for a blind re-rating, and `--blind` reports how often that rating matches the recorded tier. Nothing in a run changes (#123).
- `forge decide replay --label first-attempt` judges the stored drift answers on the 2026-10-16 label: a file counts as drift when attempt 1 edited it, whether or not that attempt passed. It sends nothing and records nothing, so promotion still reads the site's own label. The replay report now also shows an inverted gate's threshold as it is configured, such as `prompt_warn 0.55 (inverted: a score at or above 0.45)`, instead of `0.44999999999999996` (#101).

### Changed

- `run --sweep` now fixes what an adopted range's review tolerated, with the adoption's reviewer reviewing the fix, where it used to drop those findings for want of a model. Findings a person kept (`accept`, or `adopt --approved`) are still never swept, and the sweep plan now lists them as `accepted` instead of leaving them out silently (#131).
- `adopt`'s reviewer is now told the run's verification command (or its lanes' commands), so it can run the parts that touch the adopted range. Verification itself still runs after the review, as before (#131).

## [0.16] - 2026-11-06

forge-ui gets a Worktrees screen and a Projects screen with each repository's runs, findings and memories, and a live refresh no longer cancels what you were doing. A stopped run can be steered by hand: adopt brings in a commit made outside forge, and retry --no-dispatch resumes several tasks side by side. Reviewers get the attempt's dependencies and say whether their tests ran, and a timeout now stops the test servers a harness started.

### Added

- Each reviewer now says whether its tests ran, with a `FORGE_TESTS: RAN`, `NOT NEEDED` or `COULD NOT RUN` line before its verdict. It never changes the verdict. The run summary lists reviews whose tests could not run, and forge-ui and the dataset record the answer (#117).
- forge-ui's Settings page now explains each decision gate: what it does, when it asks, what it sends and what `on` changes. **How to set this up** opens a dialog with the steps from adding a provider to turning a gate on, and how to stop sending.
- `forge-parallel.sh adopt` brings a commit made outside forge into a run, where `review` used to refuse. It cherry-picks a commit or range, or with `--head` takes what is already on the integration branch, and the run's QA reviews just that range against your reason, with no implementer. A failed review puts the branch back unless `--approved` keeps it, whose findings then reach `forge issues` and the run's report. A review that concludes nothing (a crash, a timeout, a stop) always puts it back. Every adoption is recorded and shown in forge-ui, and `attribute` can name one as the step that broke verification (#79).
- `forge-parallel.sh retry --no-dispatch` resumes several stopped tasks side by side: it records the decision, carries the findings forward and starts nothing, and one `run` then dispatches them all under `--max-parallel`. `--decide` and `--dwarf` now combine, so "this model, two more attempts" is one decision, on `retry` and on `forge control retry`. The run summary shows how (#118).
- forge-ui shows forge's version next to the logo, with the build id in its tooltip, and `/api/health` now reports that version (#113).
- forge-ui has a Worktrees screen (`#/worktrees`, linked from the header and from each run's page). It lists every worktree forge created, in any repository it knows, with its run, task, branch, last commit, size and status: in use, uncommitted changes, locked, needed by the run, failed task, finished, missing on disk, not forge's, unknown to git, or removed. It gives the command that removes each one safely, to copy, never with `--force`. The page runs nothing, so it works with `--read-only`. forge now records each worktree it adds or removes in the dataset (`worktree_created`, `worktree_removed`, read with `forge dataset worktrees`), so removed ones stay listed with their dates. Worktrees from older runs are derived from run dirs and the dataset (#125).
- forge-ui has a Projects screen (`#/projects`), linked from the header, a run's repository name and each map district. It has one page per repository with three tabs. Runs lists its runs, with the checkout and branch as a column. Findings lists every finding of every review of every run, with its run, task, attempt, reviewer and status, and opens the diff at it. A finding a later review got past is `superseded`, never `fixed`, and repeats across rounds are one row with a count. Memories shows what `memory.md` gives each role and every learning in the ledger with its state, from each checkout. The dataset fills in runs and checkouts that are gone, and those rows say so (#126).
- `forge memory learnings <repo> --json` lists every learning in a repository's ledger with what forge does with it: in memory, waiting for a second run, stale, trimmed by the cap, or curated out. The states come from forge's own memory rebuild, run without changing the repository. `forge memory` also takes `show`, `prune`, `spend` and `inject` (#126).

### Changed

- `forge runs rm --worktrees` also removes a clean scratch worktree forge left in the run's folder: an `integrate` candidate (`_candidate-<n>`) or a culprit search's `_attribute`. It used to count them as foreign and keep them. It uses the same ownership rule as forge-ui's Worktrees screen (#125).
- Review snapshots now also get `bower_components`, `.bundle`, `Pods`, Mix's `deps` and `_build`, `.dart_tool`, `elm-stuff` and SwiftPM's `.build` linked from the checkout under review, beside `node_modules`, `.venv`, `venv` and `vendor`, so reviewers can run dependency-backed tests in more ecosystems. The fail-first check links the same directories (#127).

### Fixed

- A codex that never reaches the network ("workspace routing discovery failed", or a reconnect loop that runs out) is now an infrastructure stop. A task pauses as `INFRA` and `--infra-retries` waits it out, where it used to end as `ERROR`, and a whole-run review exits 8 instead of reporting a failed review (#114).
- Reviewers can run tests with the attempt's own dependencies: forge links `node_modules`, `.venv`, `venv` and `vendor` from the checkout under review into its review snapshot, at the root and in workspace packages, and the prompt says what is there and tells the reviewer to report rather than search or install (#117).
- A `retry` with no decision behind it no longer prints a "No such file" error about `decided.left`.
- forge-ui: a live refresh no longer cancels a click, clears a text selection, replaces a focused `<select>` or closes a disclosure you opened. A redraw waits until you finish and then shows the latest data, and a long wait tells you newer data is there (#115).
- A retry no longer prints a missing-file error when the optional qa.gate file is absent.
- A dispatch that times out or exits now also stops the processes its harness started in sessions or process groups of their own, such as a test runner and the web servers it launched, before verification or a retry can overlap with them in the same worktree. forge samples the harness's descendants every 2 seconds and lists what it stopped in `<role>.orphans`. A standalone `retry` that gets a TERM or Ctrl-C now stops what it dispatched before it exits with 143, instead of leaving the implementer running (#129).

## [0.15] - 2026-11-04

Profiles keep your model routing and run policies under a name, and forge-parallel.sh auto takes a goal to the approval table in one blocking command, planning only when it pays and collapsing plans that would run sequentially. Fast service tiers can be asked per role.

### Highlights

- `forge-parallel.sh auto` takes a goal file to the approval table in one blocking command: the planner, its reply parsed into the task table, one send-back round when the plan gates ask, and `plan`. With `--approved` it also runs the plan. The orchestrator no longer explores the repository or polls, so a small model can drive it (#87).
- `--fast dwarf,qa,planner,review` (or `all`, `none`) on `plan` and `forge-solo.sh` asks for the fast service tier on those roles' dispatches: codex's `service_tier=fast` and claude's fast mode (billed at a higher rate; claude's needs extra usage). Other harnesses refuse it before any model call, and each dispatch records the tier it got (#68).
- Profiles keep your model pools and policies under a name: `forge config profile list|show|create|edit|set|unset|rm|use` stores them in decide.json (user or repo level), with the read-only built-ins `balanced` (the recommended routing) and `lite`. `--profile NAME` or `--no-profile` on `plan` and `forge-solo.sh` picks one, and a default set with `use` applies when neither is given. The run freezes the profile, so `run` and `retry` read it; a flag still replaces one value, and the table says so (#48).
- `plan` names a plan's shape. A chain, where no two tasks can run at once, gets a note in the table, and `--collapse-chains` merges it into one task that runs and is reviewed once (`auto` does this unless `--no-collapse`). The dataset records each plan's shape (#97).

### Added

- forge-ui's Settings page has a Profiles section to list, edit, create, duplicate, delete and choose the default profile, and a run's page shows the profile it froze and the values its flags replaced (#48).
- docs/models.md gives a recommended routing per difficulty, measured on benchmark #86, and forge-ui's Models page shows it under each tier. `doctor --spec` and the plan table add a note when a spec is measurably slower than a lower effort of the same model with no better first-try pass rate, such as `haiku:max` against `haiku:xhigh` (#91).
- `auto` first decides whether a goal needs a planner at all: with `--plan auto` (the default) a small goal becomes one task without a planner call; `--plan always` and `--plan never` force either path (#88).

## [0.14.1] - 2026-11-03

Two fixes from run 1's follow-ups: a lateral move after an infrastructure stop stays in the tier the task was last assigned, and a claude or openclaude dispatch that already gave its final result is no longer lost to a timeout while a background task keeps it open.

### Fixed

- A claude or openclaude implementer or reviewer that gave its final result but stayed open on a background task is no longer killed as a timeout. forge ends it after 30 minutes of silence (`FORGE_RESULT_GRACE`, `0` turns it off), or at the watchdog, and its result goes to review; a turn the session starts after a result is never cut short (#110).
- An infrastructure stop moves a task only within the tier it was last assigned. A re-plan that picks the row's model again, explored or not, now replaces the tier an older escalation or pin recorded, so a task re-planned onto a cheaper tier can no longer move sideways to a stronger tier's model (#106).

## [0.14] - 2026-11-02

Infrastructure stops now carry a cause and recover on their own where they can, moving sideways to a model of the same tier; forge watch, forge pr and forge runs rerun/compare follow, describe and compare runs; and a run now pays for the full test suite once, after the merge, instead of on every attempt.

### Highlights

- `forge watch` follows runs from the terminal: it prints each task status change and, when a run finishes or fails, a task fails or a final review gives its verdict, raises a desktop notification (`notify-send` or `osascript`; on a headless machine or in CI it says there is none and only prints). `--exec CMD` and an untracked, executable `.forge/on-finish` in the repo run on those events with `FORGE_WATCH_EVENT`, `FORGE_WATCH_RUN_ID` and `FORGE_WATCH_VERDICT` in their environment. It is read-only and uses the same run reader as forge-ui.
- `forge pr` writes a draft pull-request description for a finished run: the goal, the tasks and their status, who implemented and reviewed them, the verification and final-review results, the open findings and the integration branch. Private text (the request, prompts, deferrals, local paths) is left out unless you ask with `--texts` or `--paths`, as in the export. `forge pr --create` opens it with `gh pr create --draft`; without `--create` it only prints, and it never pushes.
- `forge runs rerun <run-dir> --dwarf SPEC` sets the same plan up again with another implementer, starting from the commit the original run started from, and `forge runs compare <run-dir-A> <run-dir-B>` sets two runs side by side per task (status, attempts, tokens, time, diff size) and records the pair in the dataset. A rerun spends nothing until you pass `--run --yes` after reading the token warning and forecast it prints, and it never merges anything.
- Infrastructure stops now carry a cause (capacity, rate limit, usage limit, budget, login, network, provider down, an empty reply or a cancelled call), and each recovers its own way. When another model of the same tier can take the work, the task, or its review, moves there sideways at once, without spending an attempt or counting as an escalation; a limit that resets is waited out; and a stop only a person can clear, such as spent credits or an expired login, is marked "needs you" in the run summary, `forge control show` and forge-ui. Sideways moves are on for new plans; `plan --no-infra-fallback` turns them off (#81).
- A failed verification no longer reruns the whole suite to confirm a real failure: with `.forge/verify-subset`, forge first reruns only the failing test files, and runs everything again only if they pass. A `retry` that leaves tasks still to run skips its verification, since the next `run` or `integrate` verifies the branch (#112).
- When a run has a verification command, implementers no longer run the whole test suite on every attempt, even if a task's acceptance criteria ask for it: forge runs the suite after the merge. `plan` also names tasks whose acceptance criteria ask for the whole suite (#111).

### Added

- A task whose reviews keep failing with new findings now stops as `NEEDS_DECISION` and waits for you instead of retrying: `retry --decide retry=N` or `threshold=Pn`, `retry --dwarf <spec>`, `accept`, or a split in `tasks.tsv`. A task that reaches its cap on attempts across runs stops the same way (`plan --max-attempts N`, default 8; raised only with `forge control set max-attempts N --confirm`), and `plan --converge-window N` sets how many reviews the signal looks at (#69).
- forge-ui shows why a task stopped on infrastructure and whether it needs you, the sideways moves, each task's findings ledger, and a decision panel for tasks waiting for your decision (#81, #69).

### Changed

- A command group typed on its own, such as `forge control` or `forge dataset`, now prints that group's help with its subcommands, the same as `forge control --help`, instead of a one-line "the following arguments are required" error. It still exits 2, like a bare `forge`.
- `forge fractal --help` and `forge config --help` (and a bare `forge fractal` or `forge config`) give each subcommand a one-line description, as `forge decide`, `forge dataset`, `forge ui` and `forge control` already did, instead of only listing the names.
- Task reviews now ask the reviewer to report every confirmed finding in one pass, and to say plainly when the change is correct (#69).

### Fixed

- `--gate` and `--decide-budget` take a `*` or `?` in their value as typed: it is no longer matched against file names in the current directory, so `--gate 'drift=*'` next to a file named `drift=on` is refused and named as given instead of quietly becoming `drift=on` (#82).
- A decision-model request made from inside a repo, with no `--repo` and no `FORGE_DECIDE_REPO`, now records in `jev.jsonl` and the run dataset the gate mode it was actually sent under, the one that repo's `.forge/decide.json` sets, instead of the mode resolved with no repo at all (#82).

## [0.13.1] - 2026-10-30

Runs started from a git worktree now sit under their repository in forge-ui, showing the worktree and branch they started in. Also exact decision-model spend caps, and the right gate on each exported review.

### Fixed

- Decision-model spend caps: token caps compare exactly, a cost that overflowed to infinity counts as reaching the USD caps, and `forge decide doctor` names a provider whose price is unusable (`bad-price`).
- `forge dataset export` gives each review the gate decision of its own QA execution: a review that ended in an outage before a QA-only resume no longer inherits the gate of the review the attempt ended on, and separate runs that met the same diff still export as one review case.
- forge-ui groups runs by repository: a run started in any worktree of a repository joins that repository's group, also after the worktree is removed, and shows the worktree and branch it started in. New runs record `repo.identity` (root, worktree, branch); older runs are matched by their base commit. `/api/runs` carries `repo_root`, `repo_worktree` and `repo_branch`, and per-repository settings resolve against the repository rather than the worktree.
- forge-ui Settings: the repository picker lists runs by repository with each run's worktree and branch, works from the keyboard (arrow keys, Enter, Escape, typing), and the page names the directory the configuration was actually read from.

## [0.13] - 2026-10-30

Decision-model gates are now yours to set, off, shadow or on, per user or per repository with `forge decide`, and when on they act: drift and forward edit the plan, prompt and coverage send it back to the planner, and five new gates bounce unaddressed retries, read the implementer's final message, find the merge that broke verification and triage leftover findings. QA verdicts now follow a P2 blocking threshold in both directions, and a retry can continue the implementer's own session.

### Added

- A gate can ask any TypeSafe-compatible (jev) or Cloudflare-compatible (clef) endpoint, hosted or on your machine: `forge decide provider add` takes a URL, a model, a context limit and a price, and a key only on stdin or as the name of an environment variable.
- Decision models can be capped per run and per day, in tokens and estimated cost (`forge decide budget`, or `--decide-budget tokens=N,usd=X` on a run); a gate past a cap stops asking for the rest of the run or day.
- `forge decide` sets each decision-model gate (drift, forward, prompt, memory-curate, memory-slice, memory-stale, verify-discover) to off, shadow or on, for you or per repository (`.forge/decide.json`): `status`, `gate`, `provider`, `budget`, `privacy`, `doctor` and `migrate`. Shadow asks and records but changes nothing. Its first change migrates `jev.json`; until then every run behaves exactly as before. `forge decide privacy never-send --repo DIR` stops every gate from sending anything about that repository.
- forge-ui's Settings page sets each gate's mode, the providers, the budgets and a repository's privacy floor, through `forge decide`.
- `--gate name=mode` and `--no-gates` on `plan` and solo runs choose the gates for that run; they are kept with the run, so resume and retry decide the same way.
- A decision-model question asked again in the same run is answered from the run directory's request cache: free, outside the budget, and logged as `cached`. `FORGE_DECIDE_CACHE=off` turns it off.
- A gate goes `on` only for a provider and model with a passing replay: `forge decide gate G on`, and `forge config set` of an `on` gate's provider or model, refuse (exit 3) and name the replay to run. `--force` turns it on anyway, and a forced gate is marked in `forge decide status` and `report`, `forge config show`, the plan's decide line and forge-ui's Settings, which shows the whole refusal. `forge decide migrate` marks the gates it turns on as forced.
- `forge decide replay --site S --provider P --model M` re-asks a site's labelled past requests on that provider and model, compares the answers with the live model's and the site's no-model baseline, and records whether it passes. Without `--send` it is a dry run that sends nothing; a replay skips repos under the privacy floor and is charged to no budget. The decision-models guide gains a "Measuring a gate" section.
- `forge decide report` shows, per decision-model site over recent runs, what it cost (calls, cache hits, errors, skips, tokens, and dollars at the provider's price) and how often it fired right, wrong or missed, judged against labels taken from what the runs did next. It asks no model.
- forge-ui marks a PASS that forge turned into FAIL, and shows the QA threshold with where it comes from, such as `P2 (default)`.
- Task and integration worktrees now contain the repository's submodules, each at its recorded commit, copied from your checkout's own copy without network access and invisible to git. A submodule forge cannot fill is named in the implementer's brief.
- `plan --pre-review-tests` runs only the tests an attempt affects (from `.forge/test-map`, naming conventions or references) before paying for its review; a red result goes back to the implementer as findings, unreviewed. `--pre-review-parallel N` caps how many run at once, `forge control set` changes both during a run, and forge-ui shows the result.
- `plan --implementer-session` lets a retry continue the implementer's own claude or openclaude session, so it does not re-read what it already knows, when its spec is unchanged and its work is still what the review judged; otherwise the retry starts fresh as before. Each attempt is logged in `tasks/<id>/implementer_sessions.tsv`, and `forge dataset status` counts implementer continues apart from reviewer ones.
- `forge-parallel.sh attribute <plan>` (or `run --attribute`) finds the merged task that broke the combined verification, by re-running the same verification at merge boundaries. With the new `attribution` gate on, the likeliest culprit is checked first.
- New `dwarf-message` gate: an implementer whose final message says it did not finish, or was blocked, is sent back without a review (`INCOMPLETE`), keeping the findings it was working on. One that asks a question only you can answer stops the task as `NEEDS_INPUT`; the run summary shows the question, and `forge-parallel.sh retry <plan> <task> --answer "…"` (or `--answer-file`) resumes it.
- New `retry-addressed` gate: a retry whose change leaves one of its blocking findings untouched goes back to the implementer without paying for a review. The attempt is recorded as `BOUNCED`, and the next one is always reviewed.
- When `on`, the prompt gate and the new coverage gate send work back to the planner once: a task whose prompt reads as too vague to check, or a requirement in `request.md` that no task covers. `plan` then exits 4 and writes `plan.sendback.md`; fix the plan and run `plan` again. A block under the task table shows what each plan-time gate did.
- `forge decide status`, `report` and `replay` cover the five new gates (coverage, retry-addressed, dwarf-message, attribution, findings), which start `off` and need `--force` to go `on` until a replay passes. Every label now means "the gate should have acted"; the memory gates report how often they acted. `references/decision-models.md` describes what each gate does when on.
- forge-ui shows a task waiting for your answer with its question, `BOUNCED` and `INCOMPLETE` attempts, and the result of `attribute`.
- New `findings` gate for `forge-issues.py`: a leftover finding that rewords an open issue becomes a comment on that issue instead of a new one, and the `--file-issues ask` dialog pre-selects the findings that name a concrete defect, with a reason for each one left out. `forge-jev.py findings` offers the same check to other tools.

### Changed

- `forge issues` and the finding sweep read the findings a review tolerated the same way the gate does, at the run's actual threshold, so each one is filed.
- QA verdicts now follow a blocking threshold in both directions, `P2` unless `--qa-threshold` sets another, in solo runs, decomposed tasks and the whole-run review alike. A PASS that lists a CONFIRMED finding at the threshold or worse becomes FAIL, and its retry says why. A FAIL made only of CONFIRMED findings below it is accepted, and those findings are kept in `known_issues.md`. `--qa-threshold P3` (or `none`) makes every CONFIRMED finding block; `plan` now takes the flag too.
- Implementers and reviewers are told to verify within the change: the tests it affects, not the whole suite or repo-wide lint, format and type checks unless the task asks, with a reviewer spending about 5 minutes at most on test runs.
- QA reviews now run at `high` effort when the reviewer spec names none (it was `xhigh`), and the approval table says so; planning stays at `xhigh`. Name an effort (`--qa opus:xhigh`) to keep the old one.
- The drift gate asks about the 25 files a task could plausibly touch, ranked, instead of the first 120 in alphabetical order. When `on`, drift adds the files it predicts to the task before the waves are computed, and the forward gate adds the dependency it predicts (never one that would form a cycle); both are recorded in `plan-gates.json`. In `shadow`, and under `--jev-shadow`, they only record what they would do.
- Verify discovery says when the command it picks may test only part of the repository (for example Python tests in a repo that also has Rust code), and reads remembered test commands from the project memory itself.

### Deprecated

- `forge jev` still works for one release and names the `forge decide` command that replaces it; `--jev-act` does nothing and says so; `forge config`'s `jev.enabled` is replaced by `decide.gate.<gate>`.

### Removed

- The decision-model sites that did not earn their place are gone: `forge jev backtest` (and the tracked `jev-backtests/` data), review triage, same-wave coupling (coupling keeps forward dependencies), the Clef first-pass and retry-pass predictions and their forge-ui drawing, verify flake triage (the deterministic rerun stays), the test-subset site (`.forge/verify-subset` stays for `--fail-first`) and score-plan's routing tiers. `references/decision-models.md` replaces the Jev reference.

### Fixed

- A dispatch whose harness exits very quickly now still records its log clock, so forge-ui can time its commands.
- A reviewer that runs the tests no longer gets a passing attempt thrown away: files it leaves untracked in its review copy, such as `__pycache__/` in a repository with no `.gitignore`, no longer void the review. A task `INVALIDATED` because its review copy changed is now retried by `--retry-failed`, and that retry, like an explicit `retry`, only reviews the unchanged work again; forge-ui offers Retry now for it.
- `forge issues` and the finding sweep read a location that lists several lines or adds a note (`path:442,674`, `path:117-119 (also …)`) as its file and first line, instead of dropping the finding as having no location.
- A dispatch no longer hangs forever when its run directory is removed, or cannot be written, while the agent is running: it used to wait for its log-clock sampler, which waited for it. Test runs left one such pair of processes behind each time.

### For contributors

- The dataset records each review's gate decision, PASS verdicts that forge turned into FAIL, the solo gate, and where the threshold came from.

## [0.12.1] - 2026-10-28

A run can now fix the review findings it tolerated before it ends (`run --sweep Pn`), and forge-ui shows where each task stands, the checks each attempt ran and the environment problems several tasks hit. A task that deletes large files no longer breaks its review.

### Highlights

- forge-ui shows where each task of a decomposed run is: the task table's Now column and a task's Now section name the command a running dwarf or reviewer is running and for how long, flag it once its log has been quiet for five minutes, and say why a task that is not running waits (its dependencies, a task it shares files with, no free slot, a drain or stop, an infrastructure pause with its countdown, or the retry policy's stop with the split it suggests). The run's inspector says what the scheduler is doing.
- `run --sweep Pn` fixes the review findings a run tolerated while its context is fresh. Once every task has merged, and before the combined verification, the open findings at Pn or worse become a few extra fix tasks, one per file (at most 8 findings each, `--sweep-max N` tasks, default 5; `--sweep-plausible` adds PLAUSIBLE ones). Each fix task runs on the plan's low tier, with a narrow review that says, finding by finding, whether it was fixed. The sweep plan, with every finding it left out and why, is printed and kept in `sweep/plan.md`. `forge issues` no longer offers a finding the sweep fixed, and a fix task that fails does not fail the run.

### Added

- Each attempt in forge-ui lists the tests, type checks, lints and builds its dwarf and reviewer ran, read from their logs, with each one's exit code, time and pass/fail counts and a link to that command in the conversation, and says which commands of the brief's acceptance criteria were never run. forge now keeps a clock beside each agent's log (<role>.clock; FORGE_LOG_CLOCK=off turns it off) so codex and grok commands are timed too.
- A banner in a run's header names an environment problem that more than one task ran into (Docker down or out of address pools, a missing container, a port in use, the sandbox's EPERM, a refused local service, no network, a full disk, a missing command), with the tasks it hit and the commands that failed on it.
- forge-ui shows a run's finding sweep: a fix task lists the findings it took with what its review said of each, the task a finding came from shows where it stands, the run's Finish says what the sweep fixed and left, and Open findings marks findings the sweep fixed as swept instead of offering to file them.
- `run --sweep-ahead` tells a task the open review findings in files it owns, to fix only when its change already goes through that code; its reviewer is told the same, and no dispatch is added.

### Fixed

- A codex command run through zsh -lc "…" now shows without its shell wrapper in a conversation, and a message containing a Unicode line separator no longer breaks the reading of its log.
- `FORGE_FORECAST_BUDGET_S=inf` (or any budget too large to wait for, such as `1e10`) now means no time limit for the plan forecast that `run` prints, instead of silently dropping the forecast.
- A task that deletes large files no longer breaks its review: deleted files now appear in the reviewer's diff by name only, without their contents. Previously, deleting a big data directory could make the prompt too long for the reviewer's CLI, which refused it and left the task in ERROR.

## [0.12] - 2026-10-27

Decomposed runs can now be steered while they run and stop cleanly when interrupted: drain, stop, retry or resize a live run from forge control or forge-ui, an infrastructure stop pauses only the model or CLI it hit, and verification can run as parallel lanes that rerun only what failed and name the failing tests.

### Highlights

- A running decomposed plan can be steered: `forge control drain` lets running tasks finish and starts nothing new until `forge control resume`; `forge control stop` ends the run once running tasks are done (exit 130 without verifying, unless every task merged; not-started tasks stay pending for the next `run`), and `stop --now` interrupts them; `forge control set <plan> max-parallel N` changes how many tasks run at once.
- Verification can run as lanes: declare them in `.forge/verify.d/` (one file per lane) or with `run --verify-lane 'name[options]=command'`, and forge runs them side by side (`--verify-parallel`, 3 by default), reruns only a lane that failed, and calls a lane that passed on rerun flaky. Lanes can read JUnit or TAP reports to name the failing tests, and a baseline of known failures keeps those from failing the run. The run summary and the whole-run review name each lane and its state.
- An infrastructure stop no longer pauses the whole decomposed run: a rate limit pauses only that model and a quota or sign-in stop only that CLI, each with its own wait and --infra-retries budget, while tasks routed elsewhere keep running. `forge control show` lists the active pauses.

### Added

- `run --infra-backoff` sets how long forge waits between infrastructure retries: `exp:<base>[,<cap>]` (the default, `exp:60`), `linear:<start>,<step>[,<cap>]` or a list of waits such as `10,20,30`. `forge control set <plan> infra-backoff` changes it while the run goes on, and each wait message names the shape it used.
- A running decomposed plan can retry a stopped or failed task, optionally on another model (`forge control retry <plan> <task> [--dwarf <spec>]`), and pick up a row you added to tasks.tsv (`forge control add <plan> <task>`) without ending the run. The scheduler applies or refuses each request at its next pass and records the outcome in control.log.
- `run --infra-fallback`: when an implementer's model is at capacity, the task moves at once to the next model of its own tier pool instead of waiting, and the move is recorded like an escalation. The busy model is still paused and counted, so a pool that is entirely at capacity still ends the run.
- forge-ui now shows a verification while it runs: its current step, last output line and idle time, and, for a lanes verification, each lane's state, runs, test counts and failing tests, with known failures marked.
- forge-ui serves every verification log, each lane's and each rerun's, as a numbered tail or in 400-line pages, so the cause of a failed verification can be read without opening the run dir.
- The verification panel in forge-ui now follows a running verification live (current step, last line, elapsed time, a warning after five silent minutes, the log's tail) and, when it fails, opens on the failing tests, marked new or known, each linking to its line in the log.
- forge-ui's Execution view shows verification lanes as their own rows, with every run and rerun at its real time, and the 3D finish node shows one light per lane; a verification that is still running reads RUNNING instead of its previous result.
- `--escalate-effort` (on `run` and `retry`, or `forge control set <plan> escalate-effort on`): when a task has failed its escalation limit on the top tier's model, forge retries it once more at the next effort that model accepts before stopping it with a split suggestion. Turning it on also releases tasks the policy already stopped.
- forge-ui's Controls panel can now drain, resume and stop a live run (gracefully or at once), change max parallel, the infrastructure backoff and the effort step, and retry a stopped task now with a chosen model. It also shows each infrastructure pause with a countdown, and whether a queued retry was applied or refused.

### Changed

- The forecast `run` prints before dispatching lists the tasks that don't have enough history yet on one line instead of a row each, and is a single line when no task has enough history, so a new setup no longer opens every run with a table of "not enough history" rows. `forge dataset forecast <plan>` still shows every task.

### Fixed

- When the plan forecast that `run` prints runs out of its time budget while saving, it no longer leaves a stray `.forecast.json.<pid>` file in the plan.
- Interrupting a decomposed run no longer leaves an implementer or reviewer CLI running: forge waits up to 10 s (FORGE_INTERRUPT_GRACE) for each task to stop its harness, and a harness left behind by a killed run is stopped when the next run starts.
- Interrupting `forge-parallel.sh run` (Ctrl-C or SIGTERM) no longer goes on to verify a half-merged integration branch: the run stops, frees the plan lock within seconds, exits 130 and prints the command that continues each interrupted task. A signal during verification stops the whole verify command and skips its rerun.
- A task that finished just as a decomposed run was interrupted is now reaped first: its passing work still merges and its result is kept, and only the tasks still running are marked INTERRUPTED.
- On macOS, a Ripwire context call whose output was too long or that ran too long no longer fails with a PermissionError; it is skipped with its reason, as intended.

## [0.11.1] - 2026-10-26

A bug-fix release for forge-ui and forge issues: the Settings and Open findings views keep your edits and selections honest, forge ui open handles a read-only server with another configuration, and refused labels and warnings say what's wrong.

### Fixed

- forge-ui's Open findings view files exactly what its preview showed, even if you change the scope or the plausible toggle while the drafts load, and shows forge's notes when nothing was filed. Findings hidden by a filter are no longer counted or acted on, and "Select shown open" counts only shown findings toward its limit of 25.
- forge-ui's Settings page no longer drops a repository-switch confirm when the run list changes. It warns before saving over a file that changed on disk while a confirm was open, and a failed read keeps your unsaved edits on screen with a note instead of replacing the page with an error.
- `forge ui open` resolves a `FORGE_REGISTRY` that starts with `~` the same way forge's commands do, and replaces a read-only forge-ui running with another configuration instead of refusing to open.
- The docs now match the code on who creates `control.lock`, `forge config set` and `unset` needing `--repo`, when `forge runs rm` keeps a run directory, and a Fractal plan's hidden pin control.
- `forge issues` prints its warnings as `warning: …` in the listing too, as it already did for dismissals.
- When forge-ui refuses an issue label, its message now names the rule the label broke (blank, over 50 characters, starting with `-`, or holding control characters).

## [0.11] - 2026-10-26

Reviews now remember the last round: a retry's review starts from the previous findings, and a repeated whole-run review from the last report. forge dataset can forecast a plan before it runs and grade how often each reviewer's PASS held, and forge-ui shows a superseded final review as OUTDATED instead of FAIL.

### Highlights

- `forge dataset reviewers`: a report card for reviewer models. For each reviewer, how often work it PASSed was later reverted or mostly rewritten within the outcome horizon (14 days by default), with a 95% interval, or "not enough data" below 10 outcomes. forge-ui's Models view shows it as the Reviewers table's Did not hold column. Advisory only: it never changes routing.
- `forge dataset forecast <plan>` estimates a plan from past tasks at the same tier and model: median and p90 tokens and time, and the first-try PASS rate with a 95% interval, per task and in total, flagging tasks unlikely to pass first time. `forge-parallel.sh run` prints it before dispatching and records it for later checks (`--no-forecast` turns it off). It is advisory only.
- On a retry, the per-task reviewer now first checks the previous round's findings, sees the diff between the two attempts and reads the implementer's reply, instead of starting cold. This applies on every harness, so a finding that was fixed is confirmed as fixed and one that was not is raised again.
- A final review that later merges superseded now shows as OUTDATED in the forge-ui run view and on the cloud map, not as the run's verdict, and tasks merged with `accept` show as accepted instead of failed. `forge issues` and the Open-findings view mark the findings of an outdated review, and accepted findings get their own origin and issue text.

### Added

- `plan --reviewer-session` is an opt-in experiment that continues the reviewer's own session across rounds on claude, openclaude and codex, and falls back to a fresh session whenever it cannot. Those reviews are tagged in the dataset and kept out of the reviewer statistics, so the experiment does not skew the independence numbers.

### Changed

- A mistyped command now says which one you most likely meant, for example `forge rnus` answers "Did you mean `forge runs`?" above the usage.
- A repeated whole-run review now carries the previous final review's report and the diff since it, so it checks what the earlier review found rather than reviewing the run from scratch.

### Fixed

- forge-ui started directly (`python3 -m forge_ui`) now finds forge's run registry the way forge writes it: an `XDG_CONFIG_HOME` that starts with `~` lists your runs instead of none.
- A grok dwarf or reviewer that runs its tests in the background no longer ends as an error after 10 minutes: grok now waits for that work as long as forge's own time limit allows, and `forge-dispatch.sh doctor` checks that the installed grok supports this.
- A relative `XDG_CONFIG_HOME` now counts as unset, as the XDG spec says, so forge registers runs and keeps `jev.json` in `~/.config` instead of recording nothing. Before, `forge ui open` printed a link to a run that forge-ui then did not list.
- The dataset now imports the traces from the archive of a run whose directory name starts with `review-`; before, nothing from it was imported.
- An escalation pin, or any escalation, no longer writes through a symlinked `escalations.tsv`.
- The run summary, and `escalation.next` in the router's `--check`, no longer say a pin waits for a QA-only re-run when the next retry will really be a full attempt.
- A relative `XDG_DATA_HOME` now counts as unset, as the XDG spec says, so the run dataset, run archives and exports stay in `~/.local/share/forge` instead of a folder inside whichever repo forge ran from. `forge config show` reports the same place.

## [0.10] - 2026-10-23

forge-ui can now change a run: live QA threshold, retries and timeout, a one-shot model pin, open findings filed as GitHub issues, deleting runs while the dataset keeps them, and every config source in one view. Each control is also a forge CLI: forge control, forge runs rm, forge config and new forge issues modes.

### Highlights

- After a run, review findings nobody would act on can become GitHub issues: forge offers once to file the findings `--qa-threshold` tolerated, the PLAUSIBLE ones and whatever a whole-run review left open. Where the gh-proman skill is set up for the repository they go on the project board through it; anywhere else forge files them itself with plain `gh` (`forge issues <plan-dir>`). A finding is never filed twice. `--file-issues auto` files them without asking, `--file-issues off` never offers.
- `forge control show|set|pin|unpin <plan-dir>` changes a plan while it runs: the QA threshold (read once per attempt, per task too, and `none` exempts a task), the timeout, `--escalate-after`, verify retries, and, while a scheduler is live, the retry and infrastructure-retry budgets. The budgets keep their per-invocation rule: a live scheduler publishes them for the length of the run and re-reads them at every decision. Every change is validated, logged in `control.log` and recorded in the dataset as a `control` event.
- forge-ui has an Open findings view: the findings a run, or every run of its repository, left open, with their filed state. Select some to file as GitHub issues or dismiss ones that need no work. `forge issues` gains `--offline`, `--only`, `--all-runs`, `--dismiss`/`--undismiss` (with `--reason`), `--include-dismissed` and a `findings` list in its JSON; the whole-run review's findings are now collected, and filing and dismissal take a repository lock (exit 3 when busy).
- `forge runs rm <run-dir>` deletes a run while the dataset keeps what it taught: a strict import, a self-describing archive (`FORGE_ARCHIVE.json`), and `run_delete_started` and `run_deleted` events, all under the run's own lock. `--worktrees` and `--branches` also remove the run's clean worktrees and its unchecked-out branches (foreign and dirty worktrees and UNMERGED branches are reported); `--dry-run` previews. forge-ui has a matching delete dialog. The dataset also imports `escalations.tsv` and `control.log`.
- forge-ui is no longer read-only: it gains write endpoints and Controls panels for a run and for each task (QA threshold, timeout, escalate-after, verify retries, budgets, threshold override, retry budget, model pin). It only ever calls forge's own CLIs, and every change must carry a per-launch token and pass the Host and Origin checks. `--read-only` (or `FORGE_UI_READONLY=1`) turns writing off, and `forge ui open` never reuses a server running in the other mode.

### Added

- `forge control pin <plan-dir> <task> <spec>` sets the model a task's next full retry uses, once: the spec is checked with `forge-dispatch.sh doctor` (no quota), applied at the retry and written to `tasks.tsv`, and `escalations.tsv` gains a `source` column (`policy`, `retry` or `pin`) saying who decided. `forge control unpin` drops it; Fractal plans never apply pins.
- `forge config show|set|unset` shows every config source in one view (the registry, Jev, a repository's `.forge/verify`, `setup` and `verify-subset`, the dataset and `FORGE_*` variables with secrets hidden) and edits the per-repo files and `jev.enabled`. forge-ui shows the same view as Settings.

### Changed

- A repeated `forge ui open` for a run that already has a browser tab no longer looks like it did nothing: it prints the link as before and says on stderr that no new tab was opened, so you know to use the link.

### Fixed

- `forge ui open DIR` now reads only the first line of the run's `repo` file, as the runners do, so a run whose `repo` file has extra lines is listed under its real repo instead of under a path that does not exist.
- A forge-ui export no longer leaks a local path spelled another way: the run, repository and home paths are also scrubbed in their real form (on macOS, `/private/var/...` and `/var/...`).

## [0.9] - 2026-10-21

forge-ui has a new look and layout, a 3D stage that marks every review finding on its task, and each dwarf's and reviewer's conversation, which runs on claude, openclaude and opencode now keep in full. Also new: `forge runs` and a first screen that says how to get runs; npm installations now hear about new releases.

### Highlights

- forge-ui shows what each dwarf and reviewer said and did. Every attempt in the inspector links to its conversation, which opens where a diff opens: the agent's messages, its thinking folded, each command it ran with its exit code and output, each file it changed with the patch and a link to that file in the diff its review read, its other tool calls, and the final answer with tokens and cost. Search it with `/`, keep only what it said, ran or changed, and step through its errors with `E`. While the agent works, the conversation follows its log as it grows. It is read from the CLI's own log: codex, grok, opencode and claude streams event by event; for a claude run that logged only its final answer, from Claude's session file for that run if it is still on this machine; any other log as plain text. An export includes conversations only when prompts and texts are included.
- forge-ui has a new look and better controls. It reads like a signal box's desk: engraved plates for headings, push buttons whose lamp lights when they are on, and lamps that keep one meaning everywhere (amber running, green merged, red failed, unlit pending), equally finished in light and dark. Choose between two layouts: *Immersive* (the default) floats the runs, the inspector and the tasks over a full-window 3D stage (on a first visit the inspector and the tasks start folded, so a run opens on its plate, and choosing a task opens the inspector), and *Workbench* docks them beside it with splitters you can drag. `1`, `2` and `3` fold each one away, the header switches layout and theme (system, light or dark), and the runs list sorts by latest activity, state or repo. Each model shows as one name plate everywhere, a finding's severity is a shape rather than a status colour, and the run's settings, request and verification output moved from the header into the inspector (*Run details*). The task table and the model leaderboard sort by any column, reorder columns by dragging a header (or Alt+← →), and show or hide columns from a *Columns* menu. forge-ui remembers all of it in your browser.

### Added

- `forge runs` lists the runs registered for the current repo (or `--all` repos), newest first, with each run's status, checks, goal and run directory; `--json` for scripts. Read-only.
- forge-ui's 3D stage shows more and is easier to steer. Every review finding now stands over its task's block as a mark shaped by its severity (P0 spike, P1 diamond, P2 cone, P3 pin); hover it for its location and summary, click it to open the diff that review read, scrolled to that finding. Choosing a task keeps its route lit, what it waits on and what waits on it (`I` switches this off), and hovering a task shows a card with its status, attempts, busy time, tokens, models and worst finding. Merges, failed attempts, escalations and final reviews play over the plate as they happen and as a replay passes them, and the replay now runs smoothly instead of in steps. The *View* menu switches each part of the drawing on or off (cables, flow, lamps, roof text, readouts, findings, finish line, districts, halos, route). New keys at the stage's edge fit what is shown (`F`), zoom (`+` `−`), switch between perspective, true isometric and top-down (`V`), reset the view (`0`), open a legend of what the stage draws now (`L`), go full screen, and list every key (`?`). A block whose roof is too small to read gets its name on a tag that faces you, and on the map ← → walk the runs, ↑ ↓ the repositories and Enter opens one.

### Changed

- forge-ui's first screen, with no runs yet, now says how to get one (start a run with `/forge "<goal>" --dwarf <model>`, or `forge ui open <run-dir>` for runs kept elsewhere) instead of an empty 3D plate under filters, and the run list no longer suggests `python3 -m forge_ui --root <dir>`, which only worked from inside forge's ui folder. The map takes over as soon as the first run appears.
- Runs on claude, openclaude and opencode now keep their whole conversation. forge starts claude and openclaude with `--output-format stream-json --verbose` and opencode with `--format json`, so `<role>.log` holds every message, tool call and result instead of only the final answer (claude) or plain text (openclaude, opencode). forge-ui shows it as the attempt's conversation. The final message, the token counts and the infrastructure checks are read from these streams: opencode now reports its tokens, its answer is the text of its last step, and an opencode `error` event that no answer followed (an expired token, a refused route) is classified like codex's. antigravity keeps its plain output until its stream has been seen on a working login.

### Fixed

- An npm installation now hears about new releases: the once-a-day notice after a run asks the npm registry (or `npm_config_registry`) and names npm's command, `npm install -g @giamme/forge@latest && forge install`. `forge version` shows that command too, instead of telling npm users to point `forge update --source` at a Git checkout they don't have.
- With `XDG_STATE_HOME` set but empty, Fractal keeps its state (its runtime and its runs) in `~/.local/state/forge/fractal`, where forge-ui looks, instead of in a `forge/fractal` folder under whatever directory forge was started from. `forge dataset import --fractal` reads the same place.

## [0.8] - 2026-10-21

forge installs from npm: `npm install -g @giamme/forge`, then `forge install`. The forge command also gains `forge update`, `forge version` and a real `--help`, reviews can ask for opt-in fail-first evidence, and forge is now under the MIT License.

### Highlights

- forge installs from npm: `npm install -g @giamme/forge`, then `forge install` links it into your agent harnesses, and `npm install -g @giamme/forge@latest && forge install` updates it. The `forge` command works through the link npm puts on your PATH, `forge install` runs the installer from a checkout too, and `forge update` on an npm installation names the npm command instead of asking for a Git checkout. The once-a-day update notice needs a Git checkout, so npm installations don't get it yet.

### Added

- forge is now released under the MIT License: anyone may use, change and share it as long as the copyright notice stays with it. Until now the repository had no license, which left nobody the right to use it.
- `forge update` and `forge version` now work from the forge command. `forge version` shows your version, checkout and upstream (`--check` asks for the newest release), and a finished solo run, `plan` or `run` prints one line when a newer forge is out, at most once a day; it stays quiet offline, in CI or with `FORGE_UPDATE_CHECK=off`.
- New opt-in `--fail-first` (solo runs and `plan`): forge also runs the tests a change adds or edits against the code without its change, using `.forge/verify-subset`, and asks the reviewer to report any test that still passes as a P2 finding. It is advice only and never changes a result by itself; forge-ui shows the evidence under the review findings, and each check is recorded in the run dataset.

### Changed

- `./forge --help` (or `-h`, or `forge help`) now lists the commands with a line on each and exits successfully, instead of failing with four bare usage lines. An unknown command is named in the error, and `forge fractal --help` and `forge jev --help` call themselves by the name you typed rather than their script file.

### Fixed

- With `XDG_CONFIG_HOME` set but empty, `forge ui open` wrote its run list into a `forge/` folder in the current directory (usually your repo), where forge-ui could not find it; runs were left off forge-ui's run map, and `forge jev` read `jev.json` from the current directory. An empty value now counts as unset, as the XDG spec says, so all of it lives in `~/.config/forge`.
- forge-ui now shows a review's verdict exactly as forge records it: only a FORGE_VERDICT line that ends the reply counts. A reply forge treated as having no verdict (and blocked on) no longer shows as passed or failed in forge-ui.
- `forge-install.sh --help` prints its usage instead of installing, and an option it does not know, such as a mistyped `--dryrun`, is refused rather than ignored, which used to run a real installation.

## [0.7.1] - 2026-10-20

A patch for forge-ui: orbiting its 3D views no longer stalls, and you can look around it on made-up runs before your first one.

### Added

- You can look around forge-ui before your first run: `python3 ui/tools/demo_runs.py DIR` writes made-up runs (one still working, and a few weeks of history across five projects), and `python3 -m forge_ui --no-registry --root DIR`, run from `ui/`, shows them.

### Fixed

- Orbiting forge-ui's 3D views no longer stalls. While the camera moved, every frame asked for two more, so the drawing doubled with each frame: a second of orbiting drew hundreds of times and the page stalled, worst in the run cloud.

## [0.7] - 2026-10-20

forge-ui grows from a run viewer into a full picture of your runs: a full-screen 3D cloud of every run, grouped by project and filtered down to exactly the runs you want, diffs that show each review finding on the line it names, and a model leaderboard that compares implementers and reviewers on your own history. It also gains 3D run views, quick jump, notifications, a files heatmap and one-file HTML exports.

### Highlights

- forge-ui has a run cloud (*Run cloud* in the top bar): every run at once, full screen in 3D, grouped by project. Choose how it is laid out (a helix per project, spheres, galaxies, a timeline with one lane per project, or a constellation that pulls together runs sharing models) and whether runs are blocks or orbs. The filter panel narrows the cloud to exactly the runs you want: projects, state, difficulty, tasks per run, the models that implemented or reviewed them, recent activity, verdicts and more. Orbit, zoom and drag any run wherever you want it; the cloud remembers where you put things in that browser, per layout, and *Positions* resets them or exports and imports them as a file. Click a run for a summary card, double-click to open it.
- forge-ui shows diffs with the review findings in place. From a task, any of its reviews or the final review, open the diff: the task's current, previous or committed changes, or exactly the diff a reviewer read, with every P0–P3 finding shown under the line it points at (and the ones that point outside the diff listed apart). n and p jump between findings. When a run used Fractal, a task also shows the child tasks it was split into, in the inspector and as a small tree floating over the opened task in 3D, each with its decision, cost, output and its own diff.
- forge-ui has a model leaderboard (*Models* in the top bar): for each implementer model, how often its first attempt passed (with a confidence interval), its retries, escalations away, timeouts, time and tokens; for each reviewer, its verdicts, findings per review and how often shadow reviews agreed with it. Filter by project, difficulty and period, or keep only the tasks where forge picked the model at random, the fairest comparison since routing is otherwise not random. Click a model to see its runs in the run cloud.

### Added

- forge-ui now draws your runs as a 3D map in archivision's style. The front page shows every run grouped by repo, with a lamp per task and filters that fade what does not match; a run shows its tasks in their planned waves, ending in integration, verification and the whole-run final review, and *Execution* shows the same run on wall-clock time, attempt by attempt, against `--max-parallel`. Click a task to open it to its attempts, reviews and escalations; the inspector beside it shows each step's exact prompt, model, timings, tokens, verdict and P0–P3 findings. Statuses update live, and you can replay a run, light its critical path, and size or colour tasks by duration, tokens, attempts or model. The 3D view loads three.js from cdn.jsdelivr.net the first time it is shown; offline, or with *2D* chosen, the page works without it.
- forge-ui has a quick jump and notifications. Press Ctrl K (⌘K on a Mac) or `/` anywhere to search every run, task, project and model and jump straight to it; Shift+Enter shows a run in the run cloud. The new bell tells you when a run finishes or ends with failures, when a task fails, and when a final review gives its verdict, with an unread count in the tab title; turn on browser notifications from the bell to hear about them while the tab is in the background.
- You can export a run from forge-ui as one HTML file to share (*Export…* in the run's header). The file opens in any browser without forge-ui, even offline (in 2D; in 3D when it can reach cdn.jsdelivr.net), with the run's plan, execution, inspector and findings. It asks each time what to include: prompts, reports and diffs are left out unless you tick them, and local paths are hidden unless you untick that.
- forge-ui shows which tasks touched which files: *Files* in a run's toolbar draws every file the run planned or changed against its tasks, wave by wave, with how many attempts changed each file, the files a task changed without planning to (drift), merge conflicts, and files two tasks of the same wave both worked on. Click a cell to select the task and open that file's diff.

### Changed

- Every plan, run and solo run now registers its run dir in forge's run registry, not only the ones opened with `--ui`, so forge-ui's map can show all of a repo's runs. While the forge-ui server runs, that means it can show every run on the machine; `forge ui stop` closes it, and `FORGE_RUN_REGISTRY=off` stops runs from registering. `forge-parallel.sh run` also records the `--max-parallel` it was given in the plan dir.

### Fixed

- forge-ui's 2D dependency graph shows its status colours again; the page's own security policy had been blocking them.

## [0.6] - 2026-10-20

Forge gets a companion: forge-ui, a read-only local page that watches any run live, now ships inside forge and is offered at the start of every run. Grok 4.7 joins as a sixth harness through xAI's grok CLI, and a grok session the CLI cancels partway through is now recorded instead of passing as finished.

### Added

- Forge can now dispatch through xAI's `grok` CLI. The `grok` alias runs Grok 4.7 there, at efforts up to `xhigh`, as an implementer or a read-only reviewer: `--dwarf grok:high`. Its answers and token counts are read like Claude's, and an expired login or a rate limit is reported as an infrastructure failure (exit 8). The previous route, Grok 4.6 through opencode, is still available as `grok:high:opencode`.
- Forge can now show a run live in a local web page. At the start of each new run `/forge` asks "Open forge-ui to watch this run? [y/N]"; answer yes (or pass `--ui`) and forge prints a `forge-ui:` link to the tasks, statuses, models, attempts and reviewer verdicts of a decomposed or solo run, and opens it in your browser. `--no-ui` skips the question. All runs share one local server that stops itself after four idle hours, and `forge ui open|status|stop` manages it by hand; `FORGE_UI=off` stops runs from launching it. A UI that cannot start never fails the run. The page has no login, so while the server runs, any program on your machine can read the prompts and diffs it shows, even for runs started with `--no-ui`; `forge ui stop` closes it. Solo runs now also record `status`, `attempts.tsv`, `dwarf.spec` and `qa.spec`.

### Fixed

- A grok session that the grok CLI cancels partway through no longer passes as a finished run. This happens when a tool call needs an approval that a headless run can't give, and the CLI still exits 0. forge now records it as `cancelled` in `<role>.infra`, together with the refused command, and says so in the run output. The work done before the cancel is still reviewed as usual.
- The exploration note under `plan`'s table now appears only when at least one row was actually drawn. It used to say "exploration on" even when every row named its own dwarf, or no tier had a neighbour to try. Its odds are also printed with a decimal point whatever your number locale (it showed "probability 0,1" under an Italian locale).

## [0.5] - 2026-10-19

Forge now picks models from measured results rather than a decision model's opinion: it explores your own pools by default, compares models and efforts per tier with forge dataset routing, moves a task to a stronger model after three failed attempts, and flags tasks too large to pass review first time. Jev's effort sizing, tier rewriting and calibration are gone, and Cloudflare's hosted Clef can answer chosen Jev decisions instead.

### Added

- With a Cloudflare provider configured, forge records two predictions it never acts on: whether each task's first attempt will pass review (once per plan, after models are assigned) and whether a retry will pass with the findings it was handed. They are written beside the task (`clef.first_pass`, `clef.retry_pass.<n>`) and into the run dataset, and the export attaches them to its routing and retry cases, so their accuracy on new runs can be measured before anything relies on them. No prompt, verdict, table or retry ever sees them; `FORGE_JEV_OUTCOMES=off` turns them off.
- Forge can send chosen decision sites to Cloudflare's hosted Clef instead of TypeSafe's Jev: `forge jev setup --provider cloudflare --account-id <id>` validates a Workers AI token (kept in `cloudflare.env` beside `jev.json`, never in argv or logs) and maps the sites a paired replay of forge's own live requests showed Clef no worse on, which today is drift prediction alone; `forge jev sites` shows or changes the map and `FORGE_CLEF=off` sends everything back. Thresholds can now differ per model, and `status` and `doctor` report readiness per site and provider. Without a Cloudflare provider configured nothing changes.
- After three failed attempts on one model, a decomposed task's next retry goes a tier up in the pools you gave `plan`, instead of repeating a dispatch whose fourth try passes least often. When no stronger model exists, the task stops with a split suggestion, and a plain `retry` refuses until you split the task or name a model with `--dwarf`. Use `--escalate-after N` to change the threshold, or `--escalate-after 0` to turn this off.
- `plan` now names tasks that are large enough that their first attempt usually fails review (at least 7,000 characters of prompt or 9 declared files; forge's history passes about a third of those), and tasks whose prompt has no `## Acceptance criteria` section. The note is advisory: the table and the exit code are unchanged.

### Changed

- `plan` now explores by default (`--explore 0.2`): now and then, a row left to forge gets the model one tier away in your own pools (cheaper for medium and high tasks, stronger for low ones), with the odds recorded. The new `forge dataset routing` command compares each pair of models from those draws, and also shows every model's first-pass rate and runtime per tier. Pools that differ only in effort (`--dwarf-low sol --dwarf-high sol:xhigh`) are compared too, so the table also shows whether a higher effort passes more. `--explore 0` turns exploration off, and that choice is kept for later re-plans.

### Removed

- **Breaking:** Jev no longer suggests efforts or rewrites tiers, because forge's run history showed it could not choose either: its effort suggestions carried no information beyond the task's tier. `forge jev calibrate`, `forge jev parse-spec` and `forge jev qa-effort` are gone, and so are the effort suggestions in Jev's routing lines and Fractal's re-rating of child tasks. `--jev-act` is still accepted but changes nothing. `forge jev doctor` lists the `routing_act` and `calibrate_floor` thresholds as safe to delete from an existing config. Drift checks, memory curation, verification and the other advisory gates are unchanged.

### Fixed

- The run dataset no longer drops an event when several writers in one process are the first ever to write to a new store: switching the new file to WAL is no longer raced by every connection, and losing that race is harmless.
- A comma list in `--qa` (or `--qa-high`, `--qa-medium`, `--qa-low`) now rotates through its reviewers task by task, as the docs promise and as the dwarf flags always did. Before, `plan` copied the whole list into every row, so every review failed before reaching a model. A list typed directly into a task's dwarf or qa column is now refused when you run `plan`.

### Security

- A decision-model API key or token that straddled the 200-character cut of an error message could leave its first characters in `jev.jsonl` and `jev.skip`; error text is now redacted before it is shortened.

### For contributors

- The test suite now runs every test process against a throwaway forge config home, so no test, including one still being written, can read your real `jev.json` (and its TypeSafe key) or add its temp dirs to your runs registry.

## [0.4] - 2026-10-15

Every forge run now records its inputs and outcomes in a dataset outside your repos, built for training and calibrating decision models on how forge really performs: it exports labeled decision cases, follows merged work into later history, and can add a second, independent review or an exploratory model pick to measure what a single run cannot.

### Highlights

- Every forge run now records its inputs and outcomes in a dataset outside your repos (`~/.local/share/forge/dataset/`). The record includes the resolved model of each dispatch, prompts, the diff of each attempt, verdicts and findings, tokens, merge and verification outcomes, and the full request behind each Jev judgment. It survives deleting run directories and exists for training decision models on how forge actually performs. `forge dataset status` shows what has been captured, `forge dataset import` brings in runs from before this change, and `FORGE_DATASET=off` turns capture off.

### Added

- `forge dataset export` turns the run dataset into labeled decision cases in the System One format that decision-model benchmarks and fine-tuning tools read. Each case is a decision Jev makes in forge, labeled by what happened next: whether a task's first attempt passed review, whether a retry passed given the findings it was handed, whether the reviewer passed a diff (the reviewer's model and effort are part of the case), which undeclared files a task really edited, whether a review describes the diff it was given, and whether a memory fact concerned a file the task went on to edit. Hosted Jev's own answers are kept alongside as baselines. The export stays private in `~/.local/share/forge/exports/`.
- `forge dataset outcomes` records what integrated work became, from your repo's history alone: for every task an `integrate` brought in, how many of the lines it added are still there 14 days later (`--horizon-days` to change it) and whether a later commit reverted it. It only reads git objects, never your working tree or index, writes nothing for a horizon not yet reached, and adds nothing when run again. The export turns it into the first label no reviewer decides: whether a merged diff survived. Verification results now also name the commit they verified.
- `plan --shadow-qa <spec>[,<spec>...]` sends a sampled share of reviewed attempts (`--shadow-rate`, default 10%) to a second, independent reviewer of another model family, chosen only from the specs you list. Its verdict is recorded in the run dataset and never read by the run: it cannot change a status, a merge, memory or a retry, and a shadow that runs long is stopped soon after the main review finishes. `forge dataset status` reports how often the two reviewers agree, overall and per model pair, which tells you how much of a review verdict is the diff and how much is who reviewed it. The approval table shows the extra reviews before anything runs.
- `plan --explore E` (0 to 0.5, or `FORGE_ROUTE_EXPLORE`) now and then gives a task you left to forge another of the models you passed to that plan, instead of its pool's turn, and records each decision with its probability in the run dataset. Until now every outcome was the outcome of the model the router chose, so nothing could say whether another model would have done better; these recorded odds make that estimable later. Forge still never uses a model you did not name, explored rows are marked `*` in the approval table so the spend is visible before you approve, pinned rows are never touched, and without the flag a plan is exactly as before. A model change made by `retry --dwarf` is now recorded too, at the moment it happens, and Jev's routing calibration leaves explored tasks out.

### Changed

- The run dataset now records which forge produced every event: besides the release, a fingerprint of the exact scripts, references and registry a run used (`code_sha`) and the checkout's commit (`forge_rev`), taken when the execution starts and flagged if the code changed before it ended. Imported runs no longer carry the importer's version. The store upgrades itself on first use. `forge dataset export` uses this to label outcomes more honestly: an attempt that says nothing about the implementer (a reviewer timeout, a harness crash, no verdict) is left out and counted instead of letting a later success count as the first attempt's, reviews gain a severity label (`none` to `P0`) when every finding is graded, routing and retry states gain an explicit task-size block, and each case's metadata says which forge decided and ran it and how the task went (attempts, raw verdict, gate pass, human accept, why it stopped). The orchestrator now records the decompose level it split at even when the user named none.

### For contributors

- The fake agent CLI in the test suite numbers its calls under a lock, so two tasks sharing a scenario key no longer replay the same call twice. That race made `test_accept_that_cannot_merge_exits_6_and_records_nothing` fail intermittently under load.

## [0.3] - 2026-10-09

Forge's GPT aliases now run the GPT-6 generation, with a new astra alias for GPT-6 Astra, and Fractal can decide on its own when to split work further, with a redesigned run inspector to follow it.

### Highlights

- `sol` and `luna` now run GPT-6.1 Sol and GPT-6 Luna on codex and openclaude, and a new `astra` alias runs GPT-6 Astra, the frontier model. `terra` stays on GPT-5.6 Terra, which has no GPT-6 successor. Claude models run through opencode move to Opus 5.5, Sonnet 5.5, Fable 5.1 and Haiku 5.5.

### Added

- Fractal can now decide at every eligible node whether to split the work or implement it directly: `--fractal-auto-decompose` turns it on (opt-in; without it Fractal behaves as before) and `--fractal-planner <spec>` picks a separate model for those decisions. The planning decisions show up in reports.

### Changed

- The Fractal run dashboard and offline HTML reports are redesigned as a run inspector: it opens on progress and problems, lets you drill into task QA and history or a node's decisions, logs and changes, and refreshes in place every couple of seconds without losing your search, selection or scroll position.

## [0.2] - 2026-10-06

A failed review no longer stalls a run: tasks retry inside it, quota and auth stops pause without spending an attempt, and an optional whole-run review checks the combined result before it merges.

### Highlights

- Quota, auth, network and empty-output failures no longer cost an attempt or fail a task. The run pauses with the new status `INFRA` and exit code 8 (details in `tasks/<id>/infra.txt`), and `--infra-retries M` waits the limit out and carries on. A task whose review was cut off re-runs only the reviewer, not the implementer.
- A task whose reviewer says FAIL can now be retried inside the same run: `run --retry-failed N` re-queues it with the reviewer's findings while the other tasks keep going, instead of waiting for the whole run to end. It is off unless you pass it.
- An optional whole-run review looks at the combined result of all tasks, where per-task reviewers cannot see cross-task problems: `review <plan>` is read-only, and `integrate --final-review <spec>` blocks the merge on a FAIL. It spends reviewer quota only when you ask for it.

### Added

- `--qa-threshold Pn` accepts a reviewer FAIL made only of labelled findings milder than Pn, merges the work and records the findings in `known_issues.md`; unlabelled findings always block. `accept <plan> <task> --reason "..." --approved` makes the same decision for a single task by hand.
- Forge now warns before spending when the project defines test suites that `--verify` does not run, and re-runs a failing verify command once if the source did not change. A pass on the rerun is reported as FLAKY. `--verify-retries 0` turns the rerun off.
- Forge now records when an implementer commits on its own, switches branch, leaves background processes running (they are cleaned up) or promises later work. The notes go to `guard.txt`, the reviewer prompt and the run summary; they are warnings and never change a task's status.
- `split` moves tasks, with their attempts, findings and reviewed work, out of a plan into a new one, and `combine` joins plans whose tasks are all merged. Both refuse unsafe cases without changing anything and roll back on interrupt or conflict.

### Changed

- Default timeouts now scale with the model's effort (the reviewer and planner default of 3600s is up from 2700s), `registry.tsv` takes an optional per-model timeout column, and `--timeout` now also applies to decomposed runs.

### Fixed

- A reviewer verdict followed by a carriage return, or a memory note placed after the verdict line, no longer turns a PASS into UNKNOWN.

### For contributors

- `forge jev test-subset` now reports a usage error for a missing `{files}` placeholder or repo directory before asking for an API key.
