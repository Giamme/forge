# forge-ui data contract

This file is the contract between the three parts of forge-ui. It is fixed for tasks and
dwarves: implement it as written, and do not edit it as part of a task. Its owner revised it
deliberately for 0.3.0 (executions, findings, final reviews, the lazy endpoints and the 3D view)
and for 0.4.0 (diffs with pinned findings, the files heatmap and model facts). forge 0.23 removed
Fractal and its endpoints, and added the subtasks of a split task (Decomposition, below).

```
forge_ui/reader.py      reads forge run dirs from disk, returns plain dicts (no I/O beyond reads)
forge_ui/executions.py  the attempts/<role>-<uuid>/ dirs: parsing, nesting, attempt numbers, a parse cache
forge_ui/findings.py    QA findings and gate lines, parsed by scripts/forge-contract.py
forge_ui/diffs.py       unified diffs: parsing, the ```diff fence of a review prompt, pinning findings, cached reads
forge_ui/models.py      per-run model facts (attempts and reviews) for the leaderboard, cached per run
forge_ui/transcripts.py an agent CLI's `<role>.log` read as one conversation, whichever harness wrote it
forge_ui/origins.py     the chat that started a run: the session of an agent, read where its harness keeps it
forge_ui/checks.py      the checks an agent ran, its running call and the environment problems it met, from a transcript
forge_ui/server.py      serves those dicts as JSON plus the static page, 127.0.0.1 only; authenticates writes
forge_ui/control.py     the write routes: each one is a forge CLI call (see Controls)
forge_ui/static/        the page: index.html, app.js, style.css, graph.js and the scripts they load
```

Python 3.9+ standard library only. No third-party packages, no build step. The server makes
no network requests; the page loads three.js 0.160.0 from cdn.jsdelivr.net only when the 3D
view is used, and falls back to the 2D graph when it can't. forge-ui never writes to a run dir,
a repo or forge's config itself: every change is one call of the forge CLI (see Controls (write
endpoints) below), and `--read-only` removes even that.

## What a forge plan dir looks like

A decomposed forge run lives in a *plan dir*. Everything is optional except `tasks.tsv`;
any file may be missing, empty, truncated or malformed (runs are read while they are being
written), and the reader must never raise because of one.

| Path | Format |
|---|---|
| `tasks.tsv` | tab-separated, 7 columns: `id deps difficulty files dwarf qa title`. Lines starting with `#` and blank lines are skipped. `deps` and `files` are comma lists or `-`. `dwarf`/`qa` are model specs (`alias[:effort[:harness]]`), `-` (not yet resolved) or `UNASSIGNED` |
| `waves.tsv` | `wave<TAB>id` per line, wave is an integer from 1 |
| `results.tsv` | `id<TAB>status<TAB>branch` per line, e.g. `reader	MERGED	forge/20261016-1530/reader` |
| `run_id` | one line, e.g. `20261016-153012-ab12` |
| `repo` | one line, absolute path of the target repo |
| `repo.identity` | optional, written by forge 0.13.1 and later, once at creation: `{"root", "worktree", "branch"}`, the repository `repo` belongs to. `root` is its main working tree (the same for every linked worktree), `worktree` the checkout's physical path when it differs from `root` (else `null`), `branch` its branch (`null` when HEAD is detached) |
| `repos.tsv` | only in a run that works in several repositories: `name<TAB>path` per line, the first of them the plan's own `repo` (`scripts/forge_repos.py`). A table of one is read as an ordinary run |
| `repos/<name>/` | of such a run, what an ordinary plan dir says of its one repository, for each further one, under the same names (`repo`, `repo.identity`, `integration.base`, `accepted.integration`, …), and for every one of them its checks (`verification.*`, `attempts/verification-<uuid>/`) and `integrated`. The plan's own `verification.*` and `integrated` then say it of all of them together. An `integrate-<e>-<p>/` and a final review's folder have a `repos/<name>/` too |
| `tasks/<id>/repo.name` | the repository of a task of such a run, by its name in `repos.tsv` |
| `origin.json` | optional, written once while forge makes the run's folder (`scripts/forge_origin.py`): what started the run. `{"v": 1, "kind": "chat", "chat", "title", "message", "at"}` for a planning chat (`chat` is its folder, `message` the number of the goal in it), `{"kind": "session", "harness", "session", "home", "file", "dir", "terminal", "at"}` for an agent that ran forge in its shell, `{"kind": "hand", "terminal", "at"}` for a person. Returned as `origin`, see RunSummary |
| `goal.txt`, `request.md` | free text |
| `decompose_level` | `low`, `medium` or `high` |
| `explore`, `shadow_rate` | one number each (e.g. `0.5`) |
| `shadow_qa` | a comma list of specs |
| `timeout` | seconds |
| `verification.status` | `PASS`, `FAIL` or another word; `verification.command` the command; `verification.log` its output |
| `verification.runs.tsv` | `n<TAB>kind<TAB>exit<TAB>tree_changed<TAB>duration_s<TAB>logfile` per run of the command; `kind` is `initial`, `rerun` or `jev_retry`, `exit` may be empty, `tree_changed` is `0` or `1`. A lanes verification adds `<TAB>lane<TAB>started` (an epoch) |
| `verification.retry.log` | the output of a deterministic or Jev rerun of a single command |
| `verification.lanes.json` | a lanes verification's live and final state, written by `scripts/forge-verify.py` (read up to 4 MB); `verification.lane.<name>.log` and `verification.lane.<name>.run-<k>.log` each lane's output |
| `verification.commit` | one line, the commit verified |
| `attribution.json` | the result of `forge-parallel.sh attribute`: `culprit` (a task id or `null`), `base_fails`, `inconclusive` (a reason or `null`), `merges`, `steps`, `verification_runs`, `gate` (`null` without the gate, else `{mode, ranking, tried, outcome}`); returned as `attribution`, see RunDetail |
| `max_parallel`, `escalate_after`, `verify_retries` | one integer each |
| `qa_threshold` | `P0`..`P3`, the least severe finding that still blocks; `final_qa` the final review's QA spec |
| `summaries`, `summaries_model` | the run's task-summary switch (`on` or `off`; absent is `off`) and its model spec, from `forge control set summaries`; returned as `summaries`, see RunDetail |
| `profile.json` | the profile the run froze: `name`, `level` (`user`, `repo` or `builtin`), `body` (the profile object), `shadowed` (levels the winning copy hid), `frozen_at` (UTC, `YYYY-MM-DDTHH:MM:SSZ`), `overridden` (the sorted dotted keys a flag of the run replaced, such as `routing.qa.any`; empty when none). RunDetail returns `settings.profile` `{name, level, overridden}`, `null` when the file is absent, unreadable or not that shape |
| `deferrals.txt` | one line per task the wave planner deferred |
| `groups.tsv` | tab-separated, 6 columns: `id review qa members title goal`. `#` lines and blank lines are skipped. `id` matches `[a-z0-9][a-z0-9-]{0,39}`. `review` is `task` or `group`. `qa` is a model spec or `-`. `members` is a comma list of task ids or `-`. `-` in any cell reads as `null`. A row with a bad id, or a repeated id, is skipped with a warning; the first copy of an id wins. Returned as RunDetail `groups` only when this file exists |
| `groups/<gid>/status` | one word, for a `review=group` group: `REVIEWING PASS FAIL NEEDS_DECISION UNKNOWN CONFLICT INFRA TIMEOUT ERROR INVALIDATED WAITING INTERRUPTED`. Any other word is kept as written |
| `groups/<gid>/round` | the current round, an integer |
| `groups/<gid>/merged` | exists when the group's review was merged |
| `groups/<gid>/rounds.tsv` | `round<TAB>epoch<TAB>status<TAB>implicated<TAB>reviewer` per line. `implicated` is a comma list of task ids or `-`. A row whose round or epoch does not parse is warned and skipped |
| `groups/<gid>/members.tsv` | `round<TAB>task<TAB>commit<TAB>attempt` per line: who was in each round. Returned on the group detail as `members_by_round` |
| `groups/<gid>/attribution.json` | `{round, findings: [{n, severity, status, file, line, tasks, blocking, ambiguous}], implicated, ambiguous}`, and `blocking` when it is a boolean. Returned as `attribution` |
| `groups/<gid>/decision.md` | the group's decision; its first line is kept, and the findings it lists while the group's status is `NEEDS_DECISION` |
| `groups/<gid>/qa.last`, `qa.gate`, `known_issues.md` | the group's review, as a task's: the reply, the gate line, the tolerated findings. `qa.last` and `known_issues.md` are returned on the group detail |
| `groups/<gid>/candidate.base`, `candidate.commit` | one commit each: the base the group reviewed and the candidate it reviewed. Returned as `candidate` `{base, commit}` |
| `groups/<gid>/group.out` | what forge itself said while it reviewed the group. Of a group whose status is `ERROR` its last line, followed through each `see FILE` of the group's folder, is returned as `said` |
| `groups/<gid>/qa.input`, `qa.out`, `qa.log` (or `.gz`), `qa.clock` | the group's QA dispatch, sitting in the group dir as a task's sit in its task dir |
| `groups/<gid>/attempts/qa-<uuid>/` | that dispatch's execution, the same dir a task's QA dispatch writes |
| `groups/<gid>/screens/` | what the group's review saw of its pages, as in `tasks/<id>/qa-screens/` below, without references. Returned on the group detail as `review_screens` |
| `retro.md`, `retro/notes.jsonl` | written when retro mode is on: the report (Markdown) and one JSON note per line (`fixable_by` `user`, `forge` or `unsure`, `check` `verified` or `claimed`, `blocking` a boolean). Returned as `retro`, see RunDetail |
| `integration.base`, `accepted.integration` | one commit each: where the integration branch started, the revision the run accepted |
| `attempts/<role>-<uuid>/` | one *execution* (below) of the run itself: `parallel` (a `run`) or `verification` |
| `final-review-<epoch>-<pid>/` | one whole-run review: `qa.input`, `qa.last`, `verdict` (`PASS FAIL UNKNOWN INVALIDATED ACCEPTED`; absent while it runs or when nothing was judged), `qa.infra`, `qa.gate`, `known_issues.md`, `review.meta` (`key=value`: `base tip source spec threshold integration`, `threshold=none` when unset; `integration` is the integration-branch commit the reviewed result contains and is absent on older runs), `tasks.summary`, `attempts/qa-<uuid>/` |
| `final-review` | a symlink to the newest *published* review dir; `final-review.verdict` a copy of its verdict |
| `integrated` | a copy of the `integrate.result` of the last `integrate` that merged; all of the run's work is in its `branch` while its `target` is `accepted.integration` |
| `integrate-<epoch>-<pid>/` | one `integrate`: `setup.log`, `merge.log`, `verification.*`, `attempts/verification-<uuid>/`, `final-review/` (a review dir as above) when it ran one, `integrate.result` (`key=value`: `state` `trying`, `conflict`, `checks`, `review`, `moved` or `merged`, `branch`, `parent`, `target` the run's own commit, `commit` once merged, `at`) and `conflict.files`, one path per line |
| `tasks/<id>/merged` | exists when the task was merged; its mtime is when |
| `tasks/<id>/status` | one word: `RUNNING PASS FAIL ERROR INFRA TIMEOUT UNKNOWN INVALIDATED BLOCKED INTERRUPTED NOCHANGES CONFLICT NEEDS_INPUT NEEDS_DECISION IMPLEMENTED`. `IMPLEMENTED` means the member's own work is in and it is waiting for its group's review |
| `tasks/<id>/attempt` | the current attempt number |
| `tasks/<id>/attempts.tsv` | `epoch<TAB>attempt<TAB>status<TAB>infra_class` per line, one per attempt entry; status may also be `MERGED`, `BOUNCED`, `INCOMPLETE` or `CUTOFF` (a send-back that no reviewer judged: the task status stays `FAIL`), `infra_class` may be empty, `-` or missing |
| `tasks/<id>/escalations.tsv` | `epoch<TAB>attempt<TAB>from_spec<TAB>to_spec[<TAB>source]` per line; `source` (who decided: `policy`, a human's `retry --dwarf` as `retry`, or a `pin`) is missing on older rows, which read as `policy` |
| `tasks/<id>/qa.last` | the reviewer's final message; its last line matching `FORGE_VERDICT: PASS` or `FORGE_VERDICT: FAIL` is the verdict |
| `tasks/<id>/prompt.md`, `approach.md`, `retry_findings.md` | free text |
| `tasks/<id>/needs_input.md` | the question for the user, written when the task stopped `NEEDS_INPUT`: `The implementer asked:`, then the end of the dwarf's last message; free text, returned as `needs_input` |
| `tasks/<id>/answers.jsonl` | one JSON object per question the user answered, oldest first: `{at, attempt, question, answer}`, `attempt` the one that asked and `question` the text of `needs_input.md` then. Returned as TaskDetail `answers`. Runs of an older forge have none |
| `tasks/<id>/infra.txt` | the stop record of an `INFRA` task: `key=value` lines `class` (the cause: `capacity`, `rate_limit`, `usage_limit`, `budget`, `auth`, `network`, `provider_down`, `empty` or `cancelled`; older runs say `quota`, `rate_limit` or `network`, shown as they are), `stage`, `harness`, `model`, `retry_after` (seconds), `reset_at` (an epoch, when known), `detail`, and `rc`, `role`; returned as `infra` |
| `tasks/<id>/lateral.tsv` | `epoch<TAB>attempt<TAB>role<TAB>from<TAB>to<TAB>cause` per line, one per move of a stopped dispatch to another model of the same tier (`role` `dwarf` or `qa`); returned as `lateral` |
| `tasks/<id>/ledger.tsv` | `epoch<TAB>attempt<TAB>review<TAB>verdict<TAB>gate<TAB>worst<TAB>confirmed<TAB>new<TAB>carried<TAB>diff_bytes<TAB>delta_bytes` per line, one per review (no header); `gate`, `worst` and `delta_bytes` may be `-`; returned as `ledger` |
| `tasks/<id>/decision.md` | written when the task stopped `NEEDS_DECISION`: its first line `reasons: converging, cap` (comma-separated, from `converging`, `split`, `plan` and `cap`), then markdown for the user; returned as `decision` |
| `tasks/<id>/decisions.tsv` | `epoch<TAB>attempt<TAB>choice<TAB>reason` per line, one per human decision; a `retry=N` choice grants N more attempts; returned as `decisions` |
| `tasks/<id>/accepted.by` | who accepted a task over a reviewer's FAIL, and why (`key=value`: `task`, `status`, `reason`, `by`, `at`, `epoch`, `attempt`, `reviewed_commit`; older runs are free text; returned as text) |
| `tasks/<id>/qa.gate` | `threshold<TAB>decision<TAB>worst<TAB>n_confirmed<TAB>n_unlabelled<TAB>n_below` (`decision` is `accept` (the reviewer said FAIL, every CONFIRMED finding was below the threshold), `fail` (the reviewer said PASS, but listed a blocking CONFIRMED finding) or `keep`, `-` for none) |
| `tasks/<id>/known_issues.md` | the confirmed findings a threshold tolerated |
| `tasks/<id>/summary.json` | the task's generated summary: `{text, sentence, model, generated_at, inputs_hash, sources}`, `generated_at` in epoch seconds, `sources` a list of `{kind, ref}` (`kind` `attempt` or `finding`; a finding's `ref` is `<attempt>:<title>`); returned as `summary`, see Task |
| `tasks/<id>/summary.error` | the reason the last generation failed; the previous `summary.json` is kept. Returned as `error` inside `summary` |
| `tasks/<id>/summaries` | the task's summary switch, `on` or `off`, from `forge control set summaries --task <id>`; `inherit` removes the file. Returned as `summaries_override` |
| `brief` | the plan's brief level: `advisory`, `gated` or `strict`. `off`, any other word, or a missing file means brief mode is off. Returned as RunDetail `brief` (`null` when off) |
| `tasks/<id>/brief.json` | the task's questions: `{questions: [{id, text, why, options, default, scope, must_answer, possibly_stale}], model, generated_at}`. Returned inside the task's `brief.questions` |
| `tasks/<id>/brief.parked.json` | wider-scope questions (`wave` or `plan`), the same shape. Returned as `brief.parked` |
| `tasks/<id>/brief.answers.json` | `{qid: {text, actor, t}}`: answers given before the task started. A question with an entry here is `answered` |
| `tasks/<id>/brief.late.json` | the same shape, for answers given after the task started. Returned as `brief.late`; a question that has one and no answer yet is `late` |
| `tasks/<id>/prereview.json`, `prereview.md` | the pre-review tests of the latest attempt (opt-in `plan --pre-review-tests`): `status` (`passed`, `flaky`, `pre-existing`, `failed`, `skipped`, `error`), `reason`, `command`, `selected`, `failing`, `preexisting`, `flaky`, `runs`, `seconds`; returned on a task as `pre_review` `{status, reason, command, selected, failing, preexisting, flaky, seconds, tail}` (`tail`: the end of the last failing run's output), `null` without the file. `prereview.md` is the implementer's findings of a `failed` check |
| `tasks/<id>/dwarf.input`, `qa.input` | the prompts forge assembled; `<role>.delivered`, `<role>.resolved` the live dispatch files |
| `tasks/<id>/<role>.log`, `<role>.clock` | the running dispatch's harness log and its clock: one `<epoch> <bytes>` line each time the log grew (forge-dispatch.sh samples it every second; `FORGE_LOG_CLOCK=off` writes none) |
| `tasks/<id>/escalation.stop`, `split.suggested` | the retry policy stopped the task: `<attempts><TAB><model>`, and the split it suggests (free text) |
| `scheduler.live` | `{"pid": n, "started": epoch, "id": text}`: the scheduler running the plan; it is live while that process is. `id` tells it from a later program with the same number (after a restart of the computer); older runs have none, and any process with that number counts |
| `schedule.holder` | `{"pid": n, "command": word, "at": epoch, "id": text}`: the last forge command that took the plan's lock (`run`, `retry`, `accept`, `adopt`, `review`, `integrate`, `verify`, `split`, `attribute`). The file stays when the command ends |
| `<command>-<epoch>.log`, `.done` | the output and, once it ended, the exit code of a command started on its own: `run`, `verify`, `review`, `integrate` (`forge run …`) or `resume` (`forge handoff resume`) |
| `drain`, `stop`, `max_parallel`, `infra.paused` | a live scheduler's controls (Controls below): a drain, a stop (`graceful` or `now`), a capacity, and its infrastructure pauses as `{"scopes": [{scope, class, harness, model, tasks, cycle, until, exhausted, needs_you, hint, reset_at}]}`; `needs_you` (a bool), `hint` (text or `null`) and `reset_at` (an epoch or `null`) are absent in older runs, which read as `false`, `null` and `null` |
| `max_attempts` | the base attempt cap of every task, an integer: `0` for no cap; without the file it is `8`. A task's `retry=N` decisions add to it (see `attempt_cap` below) |
| `tasks/<id>/attempts/<role>-<uuid>/` | one execution of the task: `task`, `dwarf` or `qa` |
| `tasks/<id>/changes.diff` | `git diff --binary` of the task's work since its base, cumulative, rewritten every attempt; `changes.prev.diff` the previous attempt's; `committed.diff` base..the reviewed commit |
| `tasks/<id>/drift.txt`, `conflict.files` | one path per line: files the diff changed without declaring them; files that conflicted on merge |
| `tasks/<id>/noretry` | exists when the last attempt of a `FAIL` task changed nothing new, so no run retries it by itself |
| `tasks/<id>/task.out` | what forge said of the task; for an `ERROR` its last line names the log with the reason |
| `tasks/<id>/screenshots/` | the pictures that the repository's `.forge/screenshots` made of the task's pages on the merged commit (#267): PNGs, `hook.log`, and `index.json` `{task, commit, status, reason, hook, started, ended, images: [{file, commit, route, width, state, title}]}`, written as the capture begins (`status` `running`, `ended` `null`) and again as it ends (`ok`, `failed`, `timeout`). Returned as TaskDetail `screenshots` |
| `tasks/<id>/qa-screens/` | what a review saw (#272): `after/`, `before/` (the task's base) and `reference/` (the pictures its brief names), with `index.json` `{task, attempt, commit, base, status, started, ended, after: {status, reason, commit, images}, before, references: [{file, path, source, note}], missing_references: [{path, reason}]}`. Returned as `review_screens` |
| `tasks/<id>/capture-request/` | what an implementer asked to see while it worked (`FORGE_CAPTURE`): its PNGs and `index.json`, as in `screenshots/`, with `attempt` and `request`. Returned as `capture_request` |
| `screenshots.lock` | there from the first capture of the plan on: one runs at a time |
| `attempts/qa-<uuid>/qa.prompt` | the copy of the prompt a reviewer read; the diff it reviewed is its **last** fenced block: a line exactly ` ```diff `, the diff, a line exactly ` ``` ` (a section may follow) |
| `final-review-*/combined.diff` | the diff a final review read, absent when larger than 400 KB (then not inlined in `qa.input`) |
| `final-review-*/screens/`, `integrate-*/final-review/screens/` | what the review of the whole run saw of its pages, as in `tasks/<id>/qa-screens/`, without references. Returned as FinalReviewDetail `review_screens` |
| `fractal-selection.json` | written by forge before 0.23 only: `{"enabled": true, …}` marks a run made with Fractal, which is read and never run again (RunSummary `removed`) |
| `decomposition.json` | `{version, nodes: {<task id>: {decision, reason, by, at, limits_used}}}`, and in a root plan also `limits: {depth, children, nodes}` and `frozen`: the split decisions of this plan's tasks (Decomposition below) |
| `split.json`, `split-<epoch>.log`, `.done` | the last `forge run split` of the run, in its root plan: `{task, planner, at, asked, pid, id, waits, ended, outcome, parts, text, words, failure}` as scripts/forge_split.py describes it (RunSummary `split`); its output and its exit code |
| `tasks/<id>/split.asked` | `{planner, at, pid, id}` while a planner is asked to split the task by the run itself or by a retry; it counts while that process runs |
| `tasks/<id>/sub/` | the subtasks of a split task: a plan dir of its own (`tasks.tsv`, `run_id` `<run>--<id>`, `tasks/…`) with `parent.json` `{task, run_id, start, by, at, reason}`. Beside it: `sub.merged` (the commit of the subtasks' work once it is on the task's branch), `sub.waiting` (the subtasks the task waits for, one per line), `sub.kept` (the commit `split=fresh` set aside) |
| `later.json`, `chain.json` | `{later: [{title, goal}]}`, the stages a planner proposed after this plan; `{stage, first, previous}`, where a plan made by `next` stands in its goal |
| `tasks/<id>/route.jsonl` | one JSON object per line, one per routing decision: `at` (epoch), `task`, `tier`, `epsilon`, `candidates` (list of specs), `default` (spec), `chosen` (spec), `explored` (bool), `propensity` (probability the chosen spec had), `inputs` (object), `decision` (a short hash identifying the decision). Keep unknown fields |
| `tasks/<id>/route.explored` | exists when the task's route was an exploratory pick |
| `shadow/<id>/<attempt>-<k>/shadow.json` | JSON: `task`, `attempt`, `reviewed`, `primary`, `spec`, `pick` (`other_family`, `same_model`, `same_family` or `control`: identical to the primary), `started`. A second, never-read review of attempt `<attempt>` |
| `shadow/<id>/<attempt>-<k>/shadow.status` | one word |
| `shadow/<id>/<attempt>-<k>/qa.last` | the shadow reviewer's final message, verdict as above |
| `shadow/<id>/<attempt>-<k>/attempts/qa-<uuid>/` | the shadow review's execution |

An **execution** is one dir `attempts/<role>-<uuid>/` that forge-runtime.py writes, `<role>`
one of `task dwarf qa solo verification parallel` and `<uuid>` 32 lowercase hex digits:

| Path | Format |
|---|---|
| `metrics.json` | `role`, `started` (monotonic), `wall_started` (epoch), `phase`, `phase_started` (monotonic), `elapsed_s` (seconds per phase, `total` once done), `exit_code` (`null` while in flight), `harness`, `prompt_bytes`, `input_tokens`, `cached_input_tokens`, `output_tokens`, `infra_class`, `shadow`, `service_tier` (the tier asked), `speed` (`fast`, `standard` or `default`), `speed_reason` (why it was not fast) |
| `dataset.json` | may be absent: `parent` (the execution that started this one, e.g. `task-<uuid>`), `trigger`, `attempt_start` and `resume` (task executions) |
| `<role>.resolved`, `.prompt`, `.last`, `.timedout`, `.log`, `.clock` | copies made when it finished: the model resolution (`key=value`), the prompt, the final message, the timeout marker, the harness log and its clock |

Only the transcript, checks and environment endpoints open an execution's `.log` and `.clock` (a
`dwarf`'s or `qa`'s, see ExecutionTranscript and Checks), and RunDetail reads the last 256 KB of a
running one's log for its `now`; no read opens a `.cmd`.

**Task status** is `MERGED` if `tasks/<id>/merged` exists, otherwise the first word of
`tasks/<id>/status`, otherwise `PENDING`. `IMPLEMENTED` is a waiting status: the work is in,
and the task is awaiting its group's review. It is not done, not active and not failed, and a
task that depends on one waits on it (it is not a stopped dependency). `status_class` in
`reader.py` returns `waiting` for it, as it does for `NEEDS_INPUT` and `NEEDS_DECISION`.
`_waiting` uses that class for a dependency: `done` (`MERGED` only) drops it from `on`,
`failed` (the stopped statuses, `NOCHANGES` included) puts it in `stopped`, and `waiting`
leaves it in `on` only. `PASS` is neither: it is saved and not merged yet, so a dependent
still lists it.

A task whose `status` file says `RUNNING` reads as `INTERRUPTED` when the run dir records the forge
process that ran it (`scheduler.live` or `schedule.holder`) and none of it is running: neither the process
in `scheduler.live` nor a `run` or `retry` command holding the plan lock (`schedule.holder`). That is a
run killed outright, which nothing could mark `INTERRUPTED` (#229). Its clock stops, the run and its
project stop counting as live, its worktrees stop being in use, and `scheduler.stale` and the task's
`waiting` name it and `forge handoff resume`. The reader writes nothing, and a run dir with neither file
reads as before.

A task that a planner is asked to split now (`split.json` of the whole run, or its own `split.asked`) reads as
`SPLITTING`, whatever it stopped on before, and has `splitting` `{planner, at, waits}`; the key is absent otherwise.
forge writes no such status: once the planner has answered, the task is what its `status` says. It is an active status,
and `decision` is `null` meanwhile: nobody has to decide about it before the planner did.

A task that stopped `NEEDS_DECISION` with the reason `plan` reads as `AWAITING` while forge will review it again by itself:
its last review asks for changes in files of other tasks of the plan, which those are still to make (`waits` is `owner` in
`outside.json`). forge writes no such status either, and takes a decision about the task as before. Nobody has to make one
until the others have merged, so it is a waiting status of its own: `decision` is there as for `NEEDS_DECISION`, and
`waiting` names the tasks it waits for. Once their change is in it is reviewed again, or reads as `NEEDS_DECISION`.

Only the ids listed in `tasks.tsv` are tasks: `tasks/` may also hold forge's own dirs (e.g.
`tasks/_integration/`), and a task dir holds many other files (`attempts/` is a directory of
receipts, not `attempts.tsv`), all of which the reader ignores.

## What a solo run dir looks like

A solo run has no `tasks.tsv`. It is a directory whose `prompt.md` and `repo` are both regular
files. Anything else may be missing, empty, truncated or malformed, and the reader must never
raise because of one. Older solo dirs have `verdict` and not `status`.

| Path | Format |
|---|---|
| `prompt.md` | the implementation prompt |
| `repo` | one line, absolute path of the target repo |
| `repo.identity` | optional, written by forge 0.13.1 and later, once at creation: `{"root", "worktree", "branch"}`, the repository `repo` belongs to. `root` is its main working tree (the same for every linked worktree), `worktree` the checkout's physical path when it differs from `root` (else `null`), `branch` its branch (`null` when HEAD is detached) |
| `origin.json` | as for a plan |
| `goal.txt`, `request.md` | free text; the summary goal is the first line of `goal.txt` |
| `status` | one word: `RUNNING`, then `PASS`, `FAIL`, `UNKNOWN`, `NOCHANGES`, `INVALIDATED`, `TIMEOUT`, `INFRA`, `INTERRUPTED` or `ERROR` |
| `verdict` | one word, the legacy status (`PASS`, `FAIL`, `UNKNOWN`, `NOCHANGES`, `INVALIDATED`, …) |
| `dwarf.spec`, `qa.spec` | one line, a model spec (`alias[:effort[:harness]]`) |
| `dwarf.resolved`, `qa.resolved` | `key=value` lines; `alias=` and `effort=` name the model that ran |
| `attempts.tsv` | `epoch<TAB>n<TAB>status<TAB>infra class<TAB>dwarf spec`. The fifth column is recorded for forge and is not a separate attempt field |
| `attempts/<role>-<uuid>/` | the run's executions: `solo`, `dwarf`, `qa` |
| `pipeline.lock`, `pipeline.holder` | held while the run or something it started lives; the run's process, `{"pid", "command": "solo", "at", "id"}`. An older forge wrote no holder |
| `dwarf.infra`, `qa.infra` | the stop record of an `INFRA` run, as a task's `infra.txt`, with `role` for `stage` |
| `solo.out` | the last words of a run that an error of its own ended |
| `dwarf.input`, `qa.input`, `qa.gate`, `known_issues.md` | as for a plan task |
| `dwarf.last`, `qa.last` | the role's final message. `qa.last` carries `FORGE_VERDICT:` the same way a plan task does |
| `profile.json` | as for a plan: the profile the run froze. `settings.profile` is `{name, level, overridden}`, or `null` when the file is absent, unreadable or not that shape |
| `dwarf.log`, `qa.log` | raw logs. The summary stats them and does not read them, so `updated` moves while a model writes |
| `changes.diff`, `existing.diff` | the run's change (of a run that ended before its review, what there was of it by then), and the uncommitted changes the repo already had when it started |
| `dwarf.head.before`, `reviewed.tree` | the commit the run began on, and the tree its review read |
| `fractal-selection.json` | as for a plan |
| `retro.md`, `retro/notes.jsonl` | as for a plan; `retro` in the detail is read the same way |
| `screens/` | what the run's review saw of its pages, as in a plan's `tasks/<id>/qa-screens/`. Returned as `review_screens` |

**Solo status** is the first word of `status`, otherwise the first word of `verdict`, otherwise
`UNKNOWN`. `RUNNING` reads as `INTERRUPTED` when the process in `pipeline.holder` is gone (or the dir has no
such file) and nobody holds `pipeline.lock`: the run was killed outright. A dir without `pipeline.lock` reads
as it says.

**Which dirs are runs:** `tasks.tsv` means a plan, even when `prompt.md` and `repo` are also
present. Otherwise `prompt.md` and `repo`, both regular files, means a solo run. Anything else
is not a run.

## Where runs come from

1. `--plan DIR` (repeatable): that dir, if it is a plan or a solo run.
2. `--root DIR` (repeatable): every plan dir at depth 0, 1 or 2 under DIR (DIR itself,
   its children, its grandchildren). Solo runs are not picked up, so a directory that merely
   contains `prompt.md` is ignored. Hidden dirs (`.name`) are not descended into.
3. forge's run registry, unless `--no-registry`: every `*.txt` file in
   `$XDG_CONFIG_HOME/forge/runs/` (default `~/.config/forge/runs/`). Each file is a
   `# ...` header line then one absolute path per line. Paths that no longer exist or are
   not plan or solo runs are skipped silently.

Duplicates (same `os.path.realpath`) are listed once. The first source that found a dir
wins for `source`.

## Python API (`forge_ui/reader.py`)

```python
def run_key(path) -> str
    """Stable opaque id of a run dir: sha1 of its realpath, first 12 hex chars."""

def discover(plans=(), roots=(), registry=True, registry_dir=None) -> list[tuple[Path, str]]
    """(realpath, source) for every run dir found, source in 'plan' | 'root' | 'registry'.
    `--plan` and the registry accept plan and solo dirs. `--root` yields plan dirs only.
    registry_dir overrides the registry location (tests use it)."""

def summarize(path, source='plan') -> dict      # a RunSummary, below
def detail(path, source='plan') -> dict         # a RunDetail, below
def task_detail(path, task_id, source='plan') -> dict | None       # a TaskDetail
def group_detail(path, gid, source='plan') -> dict | None         # a Group, or None
def execution_detail(path, name, source='plan') -> dict | None     # an ExecutionDetail
def final_review_detail(path, name, source='plan') -> dict | None  # a FinalReviewDetail
def task_diff(path, task_id, which='current', source='plan') -> dict | None  # a DiffDetail
def execution_diff(path, name, source='plan') -> dict | None       # a DiffDetail
def final_review_diff(path, name, source='plan') -> dict | None    # a DiffDetail
def files_detail(path, source='plan') -> dict | None               # Files
def run_findings(path, source='plan') -> dict | None               # RunFindings
def execution_transcript(path, name, source='plan') -> dict | None # an ExecutionTranscript
def execution_checks(path, name, source='plan') -> dict | None   # ExecutionChecks
def task_checks(path, task_id, source='plan') -> dict | None     # TaskChecks
def run_environment(path, source='plan') -> dict | None          # RunEnvironment
def sub_plan(path, task_id) -> Path | None                         # the plan dir of a split task's subtasks
def sub_plans(path) -> list[Path]                                  # every sub-plan under a plan, through every level
def verification_log(path, lane=None, k=None, first=None, retry=False, source='plan') -> dict | None  # a VerificationLog

class Catalog:
    def __init__(self, plans=(), roots=(), registry=True, registry_dir=None): ...
    def runs(self) -> list[dict]        # RunSummary list, newest `updated` first
    def get(self, key) -> dict | None   # RunDetail for that run_key, or None
    def identity(self, key) -> dict | None  # {root, worktree, branch, source} of that run; None for an unknown key
    def task(self, key, task_id) -> dict | None
    def group(self, key, gid) -> dict | None  # a Group, or None for an unknown gid or a gid that cannot name one
    def execution(self, key, name) -> dict | None
    def final_review(self, key, name) -> dict | None
    def diff(self, key, task_id, which='current'), execution_diff(self, key, name),
        final_review_diff(self, key, name), files(self, key), findings(self, key), transcript(self, key, name),
        execution_checks(self, key, name), task_checks(self, key, task_id), environment(self, key),
        chat(self, key, first=None),
        verification_log(self, key, lane=None, k=None, first=None) -> dict | None
    def models(self) -> dict            # Models, over every run
    def locate(self, key) -> tuple[str, str] | None  # (run dir, 'plan' | 'solo'); None for an unknown key
```

`Catalog.locate` is how a write finds its run: a client names a run by key and never by path.

`Catalog` re-discovers and re-reads on every call: runs change while they are watched. Files
that stop changing once written (`metrics.json`, `dataset.json`, `*.resolved` and `qa.last`
copies, findings of a reply) are parsed once and kept by `(dev, inode, size, mtime_ns)`; a
file is still stat'ed on every call, and one younger than 3 seconds is never kept, since a
rewrite within one mtime tick can keep its size. Every returned value is JSON-serializable
with `json.dumps(allow_nan=False)` (no `Path`, no sets, no bytes, no NaN), and a detail read
twice from unchanged files is equal: nothing depends on the clock.

Findings are parsed by `scripts/forge-contract.py` (`parse_findings`, `_LOCATION`), loaded
once on first use. `build_id()` does not hash it: a running server keeps the parser it
loaded. When it cannot be loaded, `findings_available` is `false` and every findings field
is `null`; verdicts and `gate` do not need it.

Text fields are capped so one huge file cannot blow up a response: `request`, `prompt`,
`approach`, `retry_findings`, `needs_input`, the `decision` text, `retro`'s `text`, a summary's `text`, `sentence` and `error` and each source `ref`, a brief question's `text`, `why`, `default`, each option and its `answer`, a parked question's text and a late answer's `text` keep their first 20,000 characters, and an `infra` `detail` its first 400; `qa_tail`, `dwarf_tail`
and `verification.log_tail` keep their last 4,000. A capped field ends (or, for tails,
starts) with `…` and the value of `truncated` lists the field names that were cut.

The lazy details cap differently: a cut text keeps its head and its tail around `\n…\n`
(two bounded reads, never the whole file). TaskDetail `texts`, FinalReviewDetail
`tasks_summary`, `qa_last` and `known_issues` keep 20,000 + 8,000 characters; ExecutionDetail
`prompt` and FinalReviewDetail `qa_input` keep 40,000 + 20,000; ExecutionDetail `last` keeps
its last 20,000 behind a leading `…`. Their `truncated` lists the field names (`prompt`,
`qa_input`, `last`, ...). A Finding's `text` keeps 20,000 characters, its `summary` 240.

## JSON API (`forge_ui/server.py`)

| Request | Response |
|---|---|
| `GET /api/runs` | `200 {"runs": [RunSummary, ...]}` |
| `GET /api/runs/<key>` | `200 RunDetail`, or `404 {"error": "not found"}` |
| `GET /api/runs/<key>/tasks/<id>` | `200 TaskDetail`; `<id>` is percent-decoded (strict UTF-8) and must be a `tasks.tsv` id (`solo` for a solo run). An id that decodes to `/`, NUL, U+FFFD, `.` or `..` is a 404 without a read |
| `GET /api/runs/<key>/groups/<gid>` | `200 Group`; `<gid>` matches `[a-z0-9][a-z0-9-]{0,39}`. An unknown gid, a gid outside that pattern, or an unknown run is `404 {"error": "not found"}` |
| `GET /api/runs/<key>/executions/<role>-<uuid>` | `200 ExecutionDetail` |
| `GET /api/runs/<key>/final-reviews/<name>` | `200 FinalReviewDetail`; `<name>` is `final-review-<e>-<p>` or `integrate-<e>-<p>` |
| `GET /api/runs/<key>/tasks/<id>/diff[/<which>]` | `200 DiffDetail`; `<which>` is `current` (the default: `changes.diff`), `prev`, `committed` (plan tasks), `existing` (solo) |
| `GET /api/runs/<key>/tasks/<id>/screenshots/<file>` | the PNG of that name that TaskDetail `screenshots` lists; so do `…/qa-screens/after/<file>`, `…/qa-screens/before/<file>`, `…/qa-screens/reference/<file>` (a PNG or a JPEG) and `…/capture-request/<file>`. A query such as `?v=<ended>` tells a newer picture of the same name from the one before |
| `GET /api/runs/<key>/groups/<gid>/qa-screens/<after, before or reference>/<file>` | the same of a picture that the group's `review_screens` lists |
| `GET /api/runs/<key>/final-reviews/<name>/qa-screens/<after, before or reference>/<file>` | the same of a picture that FinalReviewDetail `review_screens` lists |
| `GET /api/runs/<key>/executions/<qa-or-dwarf>/diff` | `200 DiffDetail` of the diff that review read (a dwarf: its attempt's primary review) |
| `GET /api/runs/<key>/final-reviews/<name>/diff` | `200 DiffDetail` |
| `GET /api/runs/<key>/adoptions/<name>` | `200 AdoptionDetail`; `<name>` is the `adopt-<e>-<p>` an `adoptions.tsv` row names: `{name, adoption, verdict, threshold, gate, started, ended, duration_s, qa_input, qa_last, known_issues, findings, tests, diff}` (`adoption` is its row in `RunDetail.adoptions`; `diff` says the range's diff is there) |
| `GET /api/runs/<key>/adoptions/<name>/diff` | `200 DiffDetail` of the range (`range.diff`, else the prompt's fence), the review's findings pinned; unavailable with a reason past the 400 KB inline limit |
| `GET /api/runs/<key>/diff` | `200 DiffDetail` of everything the run changed so far, read from its repository; `404` for a solo run |
| `GET /api/runs/<key>/landing` | `200 RunLanding`: the branch the run would be taken into now, and whether it can be; for a solo run, what became of its change |
| `GET /api/runs/<key>/chat[/<first>]` | `200 RunChat`: the chat that started the run, an agent's session as the talk it was; with `/<first>` from that message on. Only from a server that wants its token for a read (`FORGE_UI_TOKEN`), as the dashboard app starts it: `403` from any other |
| `GET /api/runs/<key>/files` | `200 Files` |
| `GET /api/runs/<key>/findings` | `200 RunFindings` |
| `GET /api/runs/<key>/executions/<qa-or-dwarf>/transcript` | `200 ExecutionTranscript` |
| `GET /api/runs/<key>/executions/<qa-or-dwarf>/checks` | `200 ExecutionChecks`; another role is a 404 |
| `GET /api/runs/<key>/tasks/<id>/checks` | `200 TaskChecks`; `<id>` as for TaskDetail |
| `GET /api/runs/<key>/environment` | `200 RunEnvironment` |
| `GET /api/runs/<key>/verification/log[/lines/<n>]` | `200 VerificationLog` of `verification.log`: its tail, or with `/lines/<n>` a range |
| `GET /api/runs/<key>/verification/retry/log[/lines/<n>]` | `200 VerificationLog` of `verification.retry.log`, a single command's rerun |
| `GET /api/runs/<key>/verification/lanes/<lane>/log[/lines/<n>]` | `200 VerificationLog` of `verification.lane.<lane>.log` |
| `GET /api/runs/<key>/verification/lanes/<lane>/runs/<k>/log[/lines/<n>]` | `200 VerificationLog` of `verification.lane.<lane>.run-<k>.log` |
| `GET /api/runs/<key>/integrations/<name>/verification/…` | the four above for a try to take the run in: the same files in its folder `<name>` (`integrate-<e>-<p>`) |
| `GET /api/runs/<key>/repos/<name>/verification/…`, `…/integrations/<try>/repos/<name>/verification/…` | the same of one repository of a run in several: the log that its checks wrote |
| `GET /api/models` | `200 Models` |
| `GET /api/health` | `200 {"app": "forge-ui", "version", "build", "pid", "controls": true\|false}`; `version` is forge's own (the root `VERSION` file, read when this server started), `null` when that file cannot be read; `controls` is `false` in read-only mode |
| `GET /api/runs/<key>/controls` | `200` the `forge control show --json` object of a plan run (see Controls); `404` for a solo or unknown run |
| `POST /api/runs/<key>/controls` | change one control or pin; authenticated, see Controls (write endpoints) |
| `POST /api/runs/<key>/tasks/<id>/brief/<qid>` | record a brief answer (`forge brief answer … --file - --actor ui`); authenticated, see Controls |
| `GET /api/runs/<key>/issues?scope=run\|repo&offline=0\|1&plausible=0\|1&dismissed=0\|1&only=fp,fp` | `200` the `forge issues --json` listing, run fresh on every request (no cache); see Controls (write endpoints) |
| `POST /api/runs/<key>/issues` | file GitHub issues for chosen findings; authenticated, 300 s timeout |
| `POST /api/runs/<key>/issues/dismiss` | dismiss or (`undo`) restore findings; authenticated |
| `POST /api/runs/<key>/delete` | dry-run or delete a run with `forge runs rm`; authenticated, 900 s timeout; later requests for the key answer `404` |
| `POST /api/runs/<key>/tasks/<id>/answer` | answer a task that waits for input (`forge control retry … --answer-file -`); authenticated, see Controls |
| `POST /api/runs/<key>/tasks/<id>/steer` | queue a message for a task's next attempt, or with `now` send it to its running implementer (`forge control steer … --file - [--now]`); authenticated, see Controls |
| `POST /api/worktrees/remove` | remove chosen worktrees (`forge worktrees rm`); authenticated, 900 s timeout |
| `POST /api/projects/<id>/memories/forget` | forget learnings in a project's checkouts (`forge memory forget`); authenticated |
| `POST /api/projects/<id>/memories/add` | add a learning in a project's checkouts (`forge memory add`); body `{path?, category, text, paths?}`; authenticated |
| `POST /api/projects/<id>/memories/edit` | replace a learning's text in a project's checkouts (`forge memory edit`); body `{path?, key, text}`; authenticated |
| `POST /api/projects/<id>/findings/fix` | mark findings fixed (`forge findings fix`); body `{fps, commit?, reason?}`; authenticated |
| `POST /api/projects/<id>/findings/dismiss` | dismiss findings (`forge findings dismiss`); body `{fps, reason}`; authenticated |
| `POST /api/projects/<id>/findings/reopen` | reopen findings (`forge findings reopen`); body `{fps}`; authenticated |
| `POST /api/projects/<id>/findings/to-file` | mark findings to-file and keep a draft (`forge findings to-file`); body `{fps, title?, body?}`; authenticated |
| `POST /api/projects/<id>/findings/dup` | mark one finding a duplicate (`forge findings dup`); body `{fps: [one], of}`; authenticated |
| `POST /api/projects/<id>/findings/tag` | add or remove tags (`forge findings tag`); body `{fps, tags, remove?}`; authenticated |
| `POST /api/projects/<id>/findings/note` | set or clear one finding's note (`forge findings note`); body `{fps: [one], text}`; authenticated |
| `POST /api/projects/<id>/findings/edit` | edit one finding's severity or text (`forge findings edit`); body `{fps: [one], severity?, text?}`; authenticated |
| `POST /api/projects/<id>/triage` | start a detached triage (`forge findings triage --spec S --detach`); body `{spec, max_findings?}`; authenticated |
| `GET /api/projects/<id>/triage[?n=N]` | `200 {state, proposals}` from `forge findings triage-status` and `proposals`, read each time |
| `POST /api/projects/<id>/triage/<n>/<pid>/apply` | approve one proposal (`forge findings apply --approve HASH`); body `{hash, plan_dir?}`; authenticated |
| `POST /api/projects/<id>/triage/<n>/<pid>/reject` | reject one proposal (`forge findings reject`); body `{reason?}`; authenticated |
| `GET /api/specs/check?spec=S` | `200 {ok: true, resolved}` or `{ok: false, error}` from `bash scripts/forge-dispatch.sh doctor --spec S --role side`; no model call; answered in read-only mode |
| `POST /api/storage/compact` | compact one run or all (`forge runs compact --logs`); authenticated, 900 s timeout |
| `GET /api/models/reviewers` | `200` the `forge dataset reviewers --json` report (how each reviewer's PASSed work held up); no parameters |
| `GET /api/projects` | `200 {projects: [ProjectRow]}`: one row per repository (see Projects) |
| `GET /api/projects/of?folder=<absolute path>` | `200 {id, root, name, git}`: the project a folder is in, or would be; `400` when it is no folder |
| `GET /api/projects/checkout?folder=<absolute path>[&files=0][&needs=<commit>]` | `200 {branch, dirty, remote, lacks}`: what a run that starts in a folder begins with, which is the last commit of its repository. `branch` is the one checked out there, `null` when none is; `dirty` is what is not committed, which such a run does not see: `{paths, total}`, the first 2,000 files by their paths from the repository's top, forge's own memory left out, or `null` when git did not say, and with `files=0`; `remote` is the branch of a server that it follows, as git last fetched it: `{branch, behind, ahead}`, how many of its commits are not here and how many are here alone, or `null` when it follows none; `lacks` is whether the commit that `needs` names (its whole name) is not here, `null` without it; `400` when it is no folder |
| `GET /api/projects/<id>` | `200 Project`, `404` for an unknown id |
| `GET /api/projects/<id>/findings[?refresh=1]` | `200 ProjectFindings`: every review's findings with status, tags, record and draft |
| `GET /api/projects/<id>/memories[?refresh=1]` | `200 ProjectMemories`: what each checkout's memory gives models and every learning's state |
| `GET /api/worktrees[?refresh=1]` | `200 Worktrees`: every worktree forge created, with its status and the commands to remove it; cached 60 s (see Worktrees) |
| `GET /api/storage[?refresh=1]` | `200 Storage`: what forge takes on disk and the commands that take it back, measured in the background; cached 600 s (see Storage) |
| `GET /api/config?run=<key>` | `200` the `forge config show --json` of that run's repository root (see Config) |
| `POST /api/config` | set or unset one allowed key (`repo.verify`, `repo.setup`, `repo.verify-subset`, `decide.gate.<gate>`, `decide.gate.<gate>.provider`, `decide.gate.<gate>.model`); `jev.enabled` is gone; authenticated |
| `GET /api/config/profiles?run=<key>` | `200` every profile of that run's repository, each with its level, shadowed levels, default flag and body (see Profiles) |
| `POST /api/config/profiles` | create, edit, set, unset, remove or select a profile through `forge config profile`; authenticated |
| `GET /api/skills` | `200` the skills catalogue (`forge skills list --json --as-saved`: the saved one, scanned first when there is none, or again when a skill or a harness came, went or was written to since) plus `home`; with `?project=<id>` the skills of its repository too; see Skills and agents |
| `POST /api/skills/scan` | rescan every skills folder (`forge skills scan --json --as-saved`); authenticated, 180 s timeout |
| `GET /api/skills/market[?refresh=1]` | `200` the marketplace index with what is installed here (`forge skills search --json`), plus `home` |
| `POST /api/skills/install`, `/update`, `/remove` | install (or with `dry_run` plan), update or remove marketplace skills; authenticated, 300 s timeout for install and update |
| `GET /api/agents[?run=<key>\|project=<id>]` | `200` the agents (`forge agents list --json --check`): yours, and with a run or project its repository's too |
| `POST /api/agents` | save (create or replace) or remove an agent (`forge agents create … --force`, `forge agents remove`); authenticated |
| `GET /api/runs/<key>/export?texts=0\|1&paths=0\|1` | `200` the run as one HTML file (see Export), `Content-Disposition: attachment`, `Content-Security-Policy: default-src 'none'; sandbox`; `404` for an unknown run |
| `GET /` | `forge_ui/static/index.html` |
| `GET /<name>` | that file from `forge_ui/static/` (`.html .js .css .svg` only, no subdirs) |
| anything else | `404 {"error": "not found"}` (an unknown path or run); a method a path does not take (PUT, DELETE, OPTIONS, a POST to a read path): `405` with `Allow`, except that a GET to a path that only takes POST (`/api/runs/<key>/delete`, `/api/runs/<key>/issues/dismiss`) answers `404` |

The lazy endpoints answer `404 {"error": "not found"}` for an unknown run, task, group,
execution or review; the diff endpoints also for a `<which>` the run kind has not (`existing`
of a plan task, `prev` of a solo run), the diff and transcript endpoints for an execution that is
not `qa` or `dwarf`. A
diff that is not there yet is a `200` with `available: false`. An execution is looked for only where executions are written:
`attempts/`, `tasks/<id>/attempts/`, `shadow/<id>/<a>-<k>/attempts/`,
`final-review-*/attempts/`, `integrate-*/final-review/attempts/` and `groups/<gid>/attempts/`,
in that order; a dir that resolves outside the run dir (a symlinked `attempts/`, say) is ignored.
A group's QA dispatch is the last of those, so a task execution of the same id is still found first. The verification
log endpoints answer `404` for a solo run, a `<lane>` not matching `[A-Za-z0-9][A-Za-z0-9_-]{0,63}`
(so no `..`), a `<k>` or `<n>` that is not a positive decimal without a leading zero, and a log
that is missing, a symlink or not a regular file.

JSON responses: `Content-Type: application/json; charset=utf-8`,
`Cache-Control: no-store`. The page loads `style.css`, `runmodel.js`, `graph.js`, `gantt.js`,
`verifyview.js`, `panel.js`, `map3d.js` and `app.js` by those relative names, and `scene3d.js` and `iso.js`
(ES modules) only when the 3D view is used.

Every response carries `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`
and exactly one `Content-Security-Policy`. An `.html` file gets the page policy

```
default-src 'self'; style-src 'self'; script-src 'self' https://cdn.jsdelivr.net/npm/three@0.160.0/ <hashes>; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'
```

where `<hashes>` is `'sha256-<base64>'` for each `<script type="importmap">…</script>` in the
file as served (tag case-insensitive; CRLF and CR read as LF first, as browsers do), and
nothing when there is none. Every other response keeps
`default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'`.

## RunSummary

```json
{
  "key": "3f9a0c1d2e4b",
  "path": "/Users/me/dev/forge-ui-plan",
  "source": "plan",
  "kind": "plan",
  "run_id": "20261016-153012-ab12",
  "repo": "/Users/me/dev/forge-ui",
  "repo_root": "/Users/me/dev/forge-ui",
  "repo_worktree": null,
  "repo_branch": "main",
  "goal": "first line of goal.txt",
  "decompose_level": "medium",
  "updated": 1760621412.5,
  "task_count": 5,
  "counts": {"MERGED": 3, "RUNNING": 1, "PENDING": 1},
  "verification_status": "PASS",
  "created": 1760619000.0,
  "task_statuses": [{"id": "reader", "status": "MERGED", "difficulty": "high", "title": "Read plan dirs", "accepted": true},
                    {"id": "page", "status": "RUNNING", "difficulty": "medium", "title": "Draw the page", "accepted": false}],
  "models": ["opus", "sol:xhigh"],
  "dwarf_models": ["sol:xhigh"],
  "qa_models": ["opus"],
  "final_review": "FAIL",
  "final_review_outdated": false
}
```

- `task_statuses`: every task in `tasks.tsv` order, with its `difficulty` (`null` when empty),
  `title` (its first 160 characters, then `…`) and `accepted` (`true` when `tasks/<id>/accepted.by`
  is a non-empty file). A solo run: `[{"id": "solo", "status": <solo status>, "difficulty": null,
  "title": <goal or "Solo run">, "accepted": false}]`. `accepted` does not change `status` or `counts`.
- `created`: when the run began: the earliest birth time (else mtime) of the files a run writes
  once at its start (plan: `run_id`, `repo`, `request.md`, `goal.txt`, `tasks.tsv`; solo: `prompt.md`,
  `repo`, `request.md`, `goal.txt`), else `null`. These are stat'ed only, and never move `updated`.
- `repo_root`: the repository the run belongs to, and the key to group runs by. It is the identity's
  root, or `repo` when nothing better is known (`null` only when the run has no `repo`). It is found in
  four steps, the first that answers: (1) `repo.identity` in the run dir, written once at creation by
  forge 0.13.1 and later, its `root`; (2) the `repo` path is a live git checkout: the main working tree
  of its `git worktree list`; (3) the `repo` path is gone: the run's base commit (`integration.base`,
  else a plan's first readable `tasks/*/base_ref`, else a solo run's `dwarf.head.before`) is in exactly
  one root that steps 1 and 2 found in the same listing; (4) otherwise `repo` itself. Clients should
  group by `repo_root` and fall back to `repo` when it is absent (an older server).
- `repo_worktree`: the checkout the run started in, when that is not `repo_root` (a linked worktree; for
  a worktree that was removed, its `repo` text), else `null`.
- `repo_branch`: the branch the run started on, from `repo.identity` only; `null` when unknown (a
  detached HEAD, or a run whose root came from step 2 or 3).
- `dwarf_models`, `qa_models`: `models` split by role.
- `models`: the sorted distinct specs of the `dwarf` and `qa` columns (a solo run: its `dwarf`
  and `qa` specs as its task has them), nulls left out.
- `final_review`: the first word of `final-review.verdict`, else `null`; always `null` for a
  solo run. (RunDetail replaces it with an object, below.)
- `final_review_outdated`: `true`, `false` or `null`, for the published review only (the dir the
  `final-review` link points to, when that link stays inside the plan). The same rule as
  FinalReviewSummary `outdated`, below. `null` when there is no such review, it has no verdict, or
  `accepted.integration` is missing; always `null` for a solo run. RunDetail keeps this field
  (it is not replaced by the newest review's `outdated`).

- `approval`: `"waiting"` while a plan that was made and never ran waits for its approval, `"failed"` when its planning
  ended badly and left tasks all the same (a task with no dwarf, say): there is nothing to approve. Absent on any other
  plan, and on a solo run.
- `at_work`: `{command, at}` while a forge command works on the run, whether or not a task of it runs: the
  one that holds the plan lock (`schedule.holder`: `run` from its start until its checks ended, `review`,
  `verify`, `integrate`, `retry`...), else the scheduler in `scheduler.live` (`run`), else a command that was
  started on its own at most 15 s ago and shows nothing yet (its `<command>-<epoch>.log` with no `.done`; `run`
  for a `resume`): a plan that was just approved reads as at work, not as stopped. `at` is when it began.
  Absent while nothing works on the run. A run whose tasks all wait (for a pause to end, for an answer) has it and
  no task `RUNNING`; a run that stopped has not. `split` while nothing works on the run but a planner that
  `forge run split` asked. On a solo run it is `{command: "solo", at}` while the process that `pipeline.holder` names
  is there: `forge control stop --now` can end it. A run of an older forge names none.
- `worked`: the seconds that the commands started on their own (the `<command>-<epoch>` files) worked on the run, those that
  ended, without the hours in between. A run that worked in a terminal before the first of them has the time from its start to
  its last step there in it. `null` for a run that only a terminal knows: `created` and `updated` tell of that one.
- `split`: the last `forge run split` of the run, `{task, planner, at, state, waits, ended, parts, text, words, failure}`;
  absent when there was none, and on a sub-plan and a solo run. `task` is a path in the run (`page/markup`), `state`
  `working`, how it ended (`split`: the run has its subtasks; `whole`: the planner keeps the task in one piece;
  `failed`: it gave none that forge can use; `refused`: the task went on meanwhile, or the run said no) or `stopped`
  when it ended without an outcome. `waits` is the forge command that holds the plan while the subtasks wait for it.
  `text` says why in a sentence, `words` are forge's own last ones, `failure` what is known of a failed one (the shape of
  a plan's `failure`), `parts` how many subtasks there are; each `null` when it does not apply.
- `landed`: `{branch, at}` once `forge integrate` took all of the run's work into `branch` (`integrated`), `at` its
  epoch or `null`. Absent before that, and again once the run accepted more work since. A run that another went on
  from (`followed_by`) lands with that one, which has its work: taking in the last of a chain brings all of it. A
  merge made any other way (by hand, through a pull request) stands here with `at` `null`: git is asked whether the
  branch the run began on, the one checked out, or the one that a try of `integrate` was about, has its work. It is asked
  once for all the runs of a repository that are done and not older than 90 days, and again when one of these branches
  moved. A merge that squashes leaves other commits: it is found where forge could not take the run in, and of any other
  run once somebody asked `GET /api/runs/<key>/landing`. With `remote` `true` beside them `branch` is a server's, as
  `origin/main`, which one of these branches follows: git fetched it with the run's work in it, and the branch here does
  not have that yet.
- `not_taken`: `{branch, state, at}` when the newest `forge integrate` did not take the run's work into `branch`: `state` is
  how that ended (`conflict`, `refused`, `checks`, `review` or `moved`, from its `integrate.result`), `at` its epoch or
  `null`. RunDetail's `integration` has the rest of it. Absent before any try, while one is on its way, once the work
  `landed`, and once the run accepted more work since.
- `after`: `{key, run_id, path}` of the plan this one goes on from (its `after` file, `plan --after`), else `null`;
  `run_id` is `null` once that one is gone. `followed_by`: `[{key, run_id}]`, the listed runs that go on from this one,
  without a plan whose planning failed. Both on RunDetail too.
- `origin`: what started the run, from its `origin.json`: `{kind: "chat", key, title, message, at}` for a planning chat of
  the app (`key` is the chat's own, `message` the number of the goal that was planned), `{kind: "session", harness, session,
  terminal, at}` for an agent that ran forge in its shell (`session` is absent for a harness that does not say its id there,
  `terminal` is the app's terminal it ran in), `{kind: "hand", terminal, at}` for a person. `at` is when. What is not known
  is absent, and so is the whole field on a run of an older forge and on a sub-plan. An export never has it.
- `removed`: `null`, or `{name, since, note}` for a run made with a part of forge that no longer
  exists (today `name` `Fractal`, `since` `0.23`). Such a run is read as any other and nothing can
  run it again: the page shows `note` and offers no control that would.
- `parent`, `decomposition`: Decomposition, below. Both keys are **absent** on a plan that records
  none, so a client reads them with a default.
- `repos`: the repositories of a run that works in several, see Runs in several repositories, below. **Absent** on every
  other run, as is each key that section names.

`kind` is `"plan"` or `"solo"`. `updated` is the newest mtime (epoch seconds, float) among
the run dir and the files the reader read. Any field it cannot determine is `null`
(`counts` is then `{}`, `task_count` 0).

For a solo run, `run_id` is the directory name, `decompose_level` and `verification_status`
are `null`, `task_count` is 1, and `counts` is `{<status>: 1}` using the solo status above.
The summary reads only `repo`, `goal.txt`, `status`, `verdict`, `dwarf.spec`, `qa.spec` and,
when a spec file is missing, `*.resolved`. It also stats `dwarf.log` and `qa.log` without
reading them, so `updated` moves while a model is writing a log. A plan summary reads
`final-review.verdict` besides the files it always read. For `final_review_outdated` it also
reads `accepted.integration` and, through the `final-review` link, that dir's `verdict` and
`review.meta`, and stats each task's `merged` marker. Once the plan has a `screenshots.lock` it also stats
the `screenshots/index.json` of each merged task: the pictures of the last one may come after the run has
ended. Those reads count toward `updated`, the same way as every other file the summary reads, so a newer
`accepted.integration` moves the run's activity time. It does not open a review's attempts or scan the other review dirs.

## RunDetail

Every RunSummary field, plus:

```json
{
  "request": "the user's request, verbatim",
  "retro": {"text": "# Retro\n…", "notes": 6, "user": 2, "forge": 2, "unsure": 1,
            "verified": 3, "claimed": 3, "blocking": 3},
  "summaries": {"mode": "on", "model": "sol:low"},
  "brief": {"level": "gated", "open": 2, "flagged": 1},
  "settings": {"explore": 0.5, "shadow_rate": 0.5, "shadow_qa": ["opus", "sol:xhigh"], "timeout": 3600,
               "max_parallel": 2, "qa_threshold": "P2", "escalate_after": 3, "verify_retries": 1,
               "final_qa": "opus", "planner": "sol:high",
               "profile": {"name": "balanced", "level": "user", "overridden": ["policy.timeout"]}},
  "attribution": {"culprit": "page", "base_fails": false, "inconclusive": null, "verification_runs": 4,
                  "gate_outcome": "confirmed"},
  "verification": {"status": "PASS", "command": "python3 -m unittest", "log_tail": "...",
                   "runs": [{"n": 1, "kind": "initial", "exit": 0, "tree_changed": false,
                             "duration_s": 12.3, "log": "verification.lane.unit.run-1.log",
                             "lane": "unit", "started": 1760622000.5}],
                   "commit": "9c1e4b7a...",
                   "state": "done", "mode": "lanes", "live": null, "mutated": false,
                   "lanes": [VerificationLane, ...],
                   "failing": [{"lane": "e2e", "name": "checkout.Pay.test_refund", "suite": "checkout",
                                "file": "e2e.xml", "message": "expected 200, got 500", "excerpt": "...",
                                "known": false, "log_line": 12}]},
  "waves": [["reader", "page", "graph"], ["server"], ["readme"]],
  "tasks": [Task, ...],
  "timeline": {"started": 1760620000.25, "ended": null, "runs": [Execution], "verifications": [Execution]},
  "integration": {"base": "1a2b...", "accepted": "3c4d...",
                  "merged": [{"id": "reader", "at": 1760621100.0}],
                  "integrations": [{"name": "integrate-1760622000-4300", "at": 1760622000.0,
                                    "verification_status": "PASS",
                                    "final_review": "integrate-1760622000-4300/final-review",
                                    "ended": 1760622300.0, "state": "merged", "branch": "main",
                                    "commit": "5e6f...", "conflicts": [], "checks": Verification}]},
  "final_review": FinalReviewSummary,
  "final_reviews": [FinalReviewSummary, ...],
  "adoptions": [{"at": 1760621000.0, "base": "...", "tip": "...", "verdict": "PASS", "approved": false,
                 "spec": "opus", "review": "adopt-1760621000-7", "reason": "...",
                 "findings": FindingsSummary, "diff": true}],
  "scheduler": {"live": true, "drained": false, "stopping": null, "max_parallel": 3,
                "pauses": [{"scope": "model:codex/gpt-6", "class": "rate_limit", "harness": "codex", "model": "gpt-6",
                            "tasks": ["perf"], "cycle": 1, "until": 1760622130.0, "exhausted": false}]},
  "launch": {"command": "review", "at": 1760622100, "ended": 1760622103.5, "exit": 2,
             "said": "forge: review: no reviewer: pass --qa SPEC"},
  "sweep": {"at": 1760622050.0, "severity": "P3", "plausible": false, "tasks": ["sweep-1"], "findings": 2, "fixed": 1,
            "dropped": [{"task": "page", "severity": "P3", "location": "ui/page.html:3", "summary": "Old markup.",
                         "reason": "changed", "merged_since": ["graph"]}]},
  "deferrals": ["wave 2: docs deferred (file overlap with a task already in this wave)"],
  "findings_available": true,
  "warnings": ["tasks/graph/route.jsonl line 2: not JSON"],
  "truncated": ["tasks/reader/prompt"]
}
```

- `settings` values are `null` when the file is missing or unparsable; `shadow_qa` is a
  list (empty when missing). `max_parallel`, `escalate_after`, `verify_retries` are integers,
  `final_qa` the first line of their file. `planner` is who is asked to split a task when nobody names another: the first
  line of `split_planner`, else of `planner`, else the profile's `routing.planner`, else `null`. `qa_threshold` is the effective level (`P0`..`P3`):
  a missing file reads `P2` (forge's default) with `qa_threshold_source` `default`; a file reads
  with source `set`, and `none` in it reads `P3`. `profile` is `{name, level, overridden}` from
  `profile.json`, the profile the run froze, or `null` when that file is missing, unreadable or
  not a frozen profile (`name` and `level` non-empty strings, `overridden` a list of strings). A solo run
  reads `$RUN/profile.json` the same way and has no other plan settings: every other value is
  `null`, including `shadow_qa`, except `qa_threshold` and its source, which read the same way.
- `retro` is `null` when the run has neither `retro.md` nor `retro/notes.jsonl`; a solo run has the same
  field. Otherwise `text` is `retro.md`, capped like `request` (`null` when that file is missing), and the
  other values count `retro/notes.jsonl`: `notes` is the number of lines that are JSON objects; `user`,
  `forge` and `unsure` count the notes whose `fixable_by` is that value; `verified` and `claimed` those
  whose `check` is that value; `blocking` those whose `blocking` is `true`. A note with any other
  `fixable_by` or `check` counts only in `notes`. A non-blank line that is not a JSON object is skipped,
  with one warning per file (`retro/notes.jsonl: N malformed lines skipped`). `text` is among the texts
  an export leaves out unless it is asked to include them.
- `summaries` is the run's task-summary switch from its plan files: `mode` is `on` only when `summaries` holds
  `on` (absent, `off` or anything else is `off`), and `model` is the first line of `summaries_model`, or `null`.
  A solo run has `null`. A task's own switch is its `summaries_override` (Task).
- `brief` is `null` when brief mode is off: the `brief` file is missing, or its first word is not
  `advisory`, `gated` or `strict` (`off` and any other word are off). A solo run's `brief` is always
  `null`. Otherwise `{level, open, flagged}`: `level` is that word; `open` counts task questions whose
  state is `open`; `flagged` counts those that also have `must_answer` true. Parked questions are not
  counted. Each task's own questions are its `brief` (Task).
- `attribution` is the result of `forge-parallel.sh attribute` from `attribution.json`, or `null` when
  the file is missing. `culprit` is the merged task's id or `null`; `base_fails` is `true` only when the
  base verified FAIL; `inconclusive` is the reason the search stopped without a culprit, or `null`;
  `verification_runs` is how many verifications the search ran; `gate_outcome` is `gate.outcome`
  (`confirmed` or `refuted`), `null` without the gate. A file that is not a JSON object, or lacks any of
  `culprit`, `base_fails`, `inconclusive`, `verification_runs` or `gate`, or has a value of the wrong type
  (`culprit` and `inconclusive` a string or `null`, `base_fails` a boolean, `verification_runs` an integer,
  `gate` `null` or an object whose `outcome` is a string or `null`), is `null` and warned.
- `verification` is `null` when none of `verification.status`, `.command`, `.log` exists. A
  solo run's `verification` is always `null`. `runs` comes from `verification.runs.tsv`
  (malformed rows are warned and skipped; an empty `exit` is `null`), `commit` is the first
  line of `verification.commit` or `null`. A run's lanes runs carry `lane` and `started`; a
  single command's have `null` for both. A row of neither 6 nor 8 columns is warned and skipped.
- `verification.state` is `running` when the run's newest `verification` execution (the newest
  of `timeline.verifications`) is running, `done` when it has ended, and `null` when the run has
  none. While it runs, `status` is `RUNNING`, whatever a `verification.status` left by an earlier
  verification says. One that ended with no word was stopped or killed: `status` is `INTERRUPTED`, and so is the
  RunDetail's `verification_status`.
- `verification.mode` is `lanes` when `verification.lanes.json` exists and was written at or
  after the newest verification execution started (or there is none), else `single`. A lanes file
  an earlier verification left is not read.
- `verification.live` is `null` unless `state` is `running`; then `{started, step, last_line,
  last_output_at, idle_s, log}`. `started` is the execution's start. In `single` mode the live log is
  whichever of `verification.log` and `verification.retry.log` was modified last: `step` is
  `{name, started: null}` for the last `::forge step name=<x> state=start` in its last 64 KB
  that no later `state=end` closed (a line holds no time), `last_line` its last non-empty line
  without ANSI codes (at most 300 characters), and `last_output_at` its mtime. In `lanes` mode
  they are the running lane's that printed last, with its recorded `step.started`. `idle_s` is
  now minus `last_output_at` (minus `started` before any output). `log` names the live log in
  `single` mode (`verification.log` or `verification.retry.log`; `null` before either exists) and is
  `null` in `lanes` mode.
- `verification.lanes` is `null` in `single` mode and when the lanes file is unreadable, not a
  JSON object, has no `lanes` list or is over 4 MB (each warned; the request never fails). In
  `lanes` mode it is every lane:

  ```
  VerificationLane = {"name": "e2e", "command": "npm run test:e2e", "group": "browser", "first": false,
                      "retries": 2, "options": {"retries": 2, "reports": "reports"},
                      "state": "fail", "exit": 1, "started": 1760622000.5, "ended": 1760622070.0,
                      "duration_s": 69.5, "idle_s": null,
                      "runs": [{"k": 1, "kind": "initial", "started": 1760622000.5, "ended": 1760622030.0,
                                "exit": 1, "log": "verification.lane.e2e.run-1.log"}],
                      "step": {"name": "browser", "started": 1760622010.0} | null,
                      "last_line": "2 failed, 30 passed", "last_output_at": 1760622069.8,
                      "log": "verification.lane.e2e.log",
                      "tests": {"pass": 30, "fail": 2, "skip": 1, "error": 0, "failing": [...],
                                "reports": ["e2e.xml"], "notes": [], "truncated": false} | null}
  ```

  `state` is one of `waiting running pass fail flaky known skipped interrupted`; `duration_s`
  runs from `started` to `ended`, or to now while the lane runs; `idle_s` is now minus
  `last_output_at` for a running lane, else `null`. `tests` is `null` when the lane wrote no
  report; its `failing` holds at most 200 entries (`truncated` says more failed), a `message` at
  most 500 characters and an `excerpt` at most 2,000; `log_line` is the 1-based line of the
  lane's log that first names the test, or `null`.
- `verification.failing` is every lane's `tests.failing`, in lane order, each with its `lane`:
  at most 200 entries, `[]` in `single` mode.
- `verification.mutated` is `true` when the checkout changed under the verification (the lanes
  file's `mutated`, or in `single` mode a run with `tree_changed`): reruns after it were skipped.
- `timeline.started` is the earliest `started` of every execution the detail shows (tasks
  and their shadows, the listed final reviews, the run's own); `ended` is the latest `ended`,
  or `null` while any of them is `running` or when none has ended. `runs` and
  `verifications` are the run's own `parallel` and `verification` executions. A solo run's
  comes from its executions, with `runs` and `verifications` empty.
- `integration` is `null` unless `integration.base`, `accepted.integration`, a merged marker
  or an `integrate-*` dir exists. `merged` is every merged task with its marker's mtime,
  oldest first. `integrations` is every `integrate-<e>-<p>/`, newest first: `at` is `<e>`,
  `verification_status` the first word of its `verification.status`, `final_review` the
  path of its review dir or `null`, `ended` the latest end of its verification and review
  executions (`null` while one is unfinished or there is none).
  `state`, `branch` and `commit` come from `integrate.result` and `conflicts` (at most 50 paths) from
  `conflict.files`: the three are `null` and `conflicts` is `[]` for one that did not get that far or was made by an
  older forge. With the states `checks` and `review` the `commit` is the merge that did not pass, which no branch is at
  (`null` from an older forge). With the state `refused` (git did not make the merge, though no file conflicts) `said` is
  its reason, the last line of `merge.log`, or `null`. The newest has its `checks` as well, those of your branch and the
  run together, in the shape of `verification` above, or `null` when it ran none; the others have `null`.
- `final_review` is the newest FinalReviewSummary (review and integrate dirs together, by the
  epoch in the name), or `null`; `final_reviews` lists the newest 20, newest first. That newest
  review's `outdated` is its own. `final_review_outdated` stays the published review's flag, so
  the two differ when a newer review exists than the one `final-review` links to.
- `launch`: the newest command started on its own for this run (the `<command>-<epoch>.log` files), `null` when
  there is none: `command` is `run`, `resume`, `verify`, `review` or `integrate`, `at` the epoch in the name, `ended`
  when its `.done` was written and `exit` the code in it (both `null` before that). `said` is the end of its log, at
  most 12 lines without colour codes or a harness's JSON, when it ended with another code than 0, or has no `.done`
  while nothing works on the run (it was killed); else `null`. A solo run has no `launch`.
- `scheduler`: `live` is whether the process in `scheduler.live` runs. Only then are the
  rest read: `drained` (a `drain` file), `stopping` (`stop` holds `graceful` or `now`, else `null`; in a sub-plan
  these two files of the live run above it count as well),
  `max_parallel` (the `max_parallel` file when it holds 1 to 64, else `null`) and `pauses` (the scopes of
  `infra.paused`, `[]` without it; each with `needs_you` (`true` only for a bool `true`), `hint` (a string or
  `null`) and `reset_at` (an epoch or `null`), which an older scope lacks, so they read as `false`, `null`, `null`);
  while no scheduler runs they are `false`, `null`, `null` and `[]`. `stale` lists the tasks a forge process
  that is gone left `RUNNING` (see the task `status` below), `[]` otherwise.
  A solo run's `scheduler` is `null`.
- `sweep`: the run's finding sweep (`run --sweep`), `null` without `sweep/plan.json` (and for a solo
  run). `tasks` are its fix tasks (tasks with a `sweep.json`), `findings` how many findings they took
  and `fixed` how many of those their reviews marked fixed (a fix task counts once it merged).
  `dropped` lists, from the plan, at most 200 findings the sweep left for `forge issues`, each with
  its `reason` (`below-severity`, `dismissed`, `no-location`, `file-gone`, `changed`, `duplicate`,
  `group-cap`, `over-max`, `no-model`) and, for `changed`, the tasks that `merged_since` the review.
- `deferrals`: the non-empty lines of `deferrals.txt`, `[]` when it is missing.
- `findings_available`: whether `scripts/forge-contract.py` could be loaded.
- `later`: only on a plan that is one stage of a larger goal (Decomposition below); the key is
  absent otherwise.
- A solo run has `integration` `null`, `final_review` `null`, `final_reviews` and
  `deferrals` `[]`.
- `waves` comes from `waves.tsv` (index 0 is wave 1); `[]` when it is missing. A solo run's
  `waves` is `[["solo"]]`.
- `tasks` keeps the order of `tasks.tsv`. A solo run has one task, described below.
- `groups` is present only when `groups.tsv` exists: one Group summary per row, in file order
  (Group, below). Each task then also has `group`, the id of the group that lists it, or `null`
  when it is in none. A task listed in two groups takes the first group in the file. A plan with
  no `groups.tsv` has neither key, on the run or on a task, so that run JSON is unchanged. An
  empty `groups.tsv` still exists: `groups` is `[]` and every task's `group` is `null`. A solo
  run has neither key.
- `warnings` names every file or line the reader skipped as malformed. Missing files are
  not warnings.

## Task

```json
{
  "id": "reader",
  "title": "Read plan dirs into plain dicts",
  "header": {"title": "Read plan dirs into plain dicts",
             "goal": "The first paragraph of approach.md, else of prompt.md.",
             "criteria": "The Acceptance criteria section of prompt.md.",
             "links": [{"kind": "issue", "number": 133, "url": "https://github.com/acme/widgets/issues/133", "source": "prompt.md"}]},
  "trail": [{"attempt": 1, "dwarf": "luna", "verdict": "FAIL", "findings": FindingsSummary, "worst": "P1",
             "reason": "first", "executions": ["task-…", "dwarf-…", "qa-…"]},
            {"attempt": 2, "dwarf": "sol", "verdict": "PASS", "findings": FindingsSummary, "worst": null,
             "reason": "review", "executions": ["task-…"]}],
  "deps": [],
  "difficulty": "high",
  "files": ["forge_ui/reader.py", "tests/test_reader.py"],
  "dwarf": "astra",
  "qa": "opus",
  "wave": 1,
  "status": "MERGED",
  "branch": "forge/20261016-153012-ab12/reader",
  "attempt": 2,
  "attempts": [{"at": 1760620000.0, "attempt": 1, "status": "FAIL", "infra": null},
               {"at": 1760621000.0, "attempt": 2, "status": "PASS", "infra": null}],
  "escalations": [{"at": 1760620500.0, "attempt": 2, "from": "luna", "to": "sol", "source": "policy"}],
  "verdict": "PASS",
  "accepted_by": null,
  "accepted": false,
  "accepted_attempt": null,
  "accepted_over": null,
  "explored": true,
  "route": [{"at": 1760619000.0, "task": "reader", "tier": "high", "epsilon": 0.5,
             "candidates": ["astra", "opus"], "default": "opus", "chosen": "astra",
             "explored": true, "propensity": 0.25, "inputs": {}, "decision": "9c1e4b7a0d2f3e58"}],
  "shadow": [{"attempt": 1, "k": 0, "spec": "sol:xhigh", "primary": "opus",
              "status": "PASS", "verdict": "FAIL", "started": 1760620100.0}],
  "prompt": "full prompt.md text",
  "approach": null,
  "retry_findings": "...",
  "needs_input": "the question in tasks/<id>/needs_input.md, or null",
  "infra": {"cause": "capacity", "stage": "dwarf", "harness": "claude", "model": "opus", "reset_at": 1760630000.0,
            "retry_after": 600.0, "detail": "the model is overloaded", "needs_you": false, "hint": null},
  "lateral": [{"at": 1760620500.0, "attempt": 1, "role": "dwarf", "from": "luna", "to": "sol", "cause": "capacity"}],
  "ledger": [{"at": 1760620500.0, "attempt": 1, "review": "final-review-1760620500-4242", "verdict": "FAIL", "gate": "P2",
              "worst": "P1", "confirmed": 2, "new": 1, "carried": 0, "diff_bytes": 4096, "delta_bytes": null}],
  "decision": {"reasons": ["converging", "cap"], "text": "the markdown in tasks/<id>/decision.md, after its first line"},
  "decisions": [{"at": 1760621000.0, "attempt": 2, "choice": "retry=3", "reason": "the fix is close"}],
  "attempts_total": 2,
  "attempt_cap": 9,
  "qa_tail": "last 4000 chars of qa.last",
  "dwarf_tail": "last 4000 chars of dwarf.last",
  "executions": [Execution, ...],
  "merged_at": 1760621100.0,
  "findings": FindingsSummary,
  "gate": {"threshold": "P2", "decision": "keep", "worst": "P3", "n_confirmed": 1,
           "n_unlabelled": 0, "n_below": 1},
  "known_issues": true,
  "now": {"role": "dwarf", "execution": "dwarf-…", "attempt": 2, "phase": "model", "phase_started": 1760621200.0,
          "started": 1760621195.0, "last_output_at": 1760621410.2,
          "call": {"kind": "command", "command": "npm test", "tool": null, "started": 1760621390.0, "check": "test"}},
  "waiting": null,
  "stopped": {"why": "conflict", "files": ["ui/reader.py"], "tried": false},
  "sweep": null,
  "swept": [{"id": "S1", "severity": "P2", "confidence": "CONFIRMED", "task": "reader", "location": "ui/reader.py:12",
             "summary": "Status is read twice.", "status": "fixed", "note": null, "by": "sweep-1"}],
  "summary": {"text": "Reads the plan dirs.\n…", "sentence": "Reads plan dirs into plain dicts.", "model": "sol:low",
              "generated_at": 1760621300, "sources": [{"kind": "attempt", "ref": "2"},
                                                       {"kind": "finding", "ref": "1:Missing status file"}],
              "stale": false, "error": null},
  "summaries_override": null,
  "brief": {"questions": [{"id": "q1", "text": "Which module?", "why": "two readers", "options": ["ui", "cli"],
                           "default": "ui", "must_answer": true, "possibly_stale": false,
                           "state": "open", "answer": null}],
            "parked": [{"id": "q2", "text": "For the whole plan?", "why": "scope", "options": [],
                        "default": null, "scope": "plan", "must_answer": false, "possibly_stale": false}],
            "late": [{"id": "q3", "text": "ship it", "actor": "ui", "t": 1760621400.0}]}
}
```

- `deps`, `files`: lists; `-` or empty becomes `[]`.
- `dwarf`, `qa`: the `tasks.tsv` value; `-`, empty and `UNASSIGNED` become `null`.
- `wave`: from `waves.tsv`, `null` if absent.
- `branch`: from `results.tsv`; else `forge/<run_id>/<id>` when `run_id` is known and the
  task has a `tasks/<id>/` dir; else `null`.
- `attempt`: integer from `tasks/<id>/attempt`, else the highest attempt in `attempts`,
  else `null`.
- `header`: `{title, goal, criteria, links}`. `title` is the task's title. `goal` is the first
  paragraph of `approach.md`, or else of `prompt.md`, after a leading `# ` title line, as plain
  text with its whitespace collapsed, capped at 600 characters. Plain text drops code-span
  backticks, `*` and `**` emphasis and `~~strikethrough~~` markers, and keeps the label of a
  `[label](url)` or image; underscores stay, so a file name is unchanged. `null` when neither
  file has one.
  `criteria` is the text of `prompt.md`'s `## Acceptance criteria` section (an optional colon is
  allowed), up to the next `## ` heading or the end of the file, capped like `prompt`; a `### `
  subsection stays inside it, and a fenced `## ` does not end it. `null` when there is no such
  section, or the section is empty. `links` is `[{kind, number, url, source}]`, deduplicated, in
  order of appearance across `prompt.md`, `approach.md` and the run's `request.md`. A full
  `https://github.com/<owner>/<repo>/issues/<n>` or `.../pull/<n>` URL is kind `issue` or `pr`,
  with that number and the canonical URL (query and fragment dropped). Any other
  `https://github.com/...` URL is kind `url`, `number` `null`. A `#N` reference is kind `issue`;
  its url is `https://github.com/<owner>/<repo>/issues/N` for the GitHub origin of the run's
  repo (the `repo` file, then that repo's `.git/config`, SSH or HTTPS, with no network), or
  `null` when that origin is not GitHub. `#N` inside a code span or a fenced block, and a
  markdown heading, are not links. A fence whose marker lines are block-quoted (`> ~~~`) is
  still a fence. A digit run longer than Python will convert does not raise: `#N` is skipped,
  and an issue or pull URL is kept as kind `url`. `source` is the file name. The same link in a
  later file is kept from the first. The export leaves `goal` and `criteria` out unless texts are chosen;
  `links` stay.
- `trail`: one entry per `attempts.tsv` row, in that order:
  `{attempt, dwarf, verdict, findings, worst, reason, executions}`. `attempt` and `dwarf` come
  from the row (`dwarf` is its 5th column; empty, `-` and `UNASSIGNED` are `null`; a row without
  the column is `null`). `verdict`, `findings` and `worst` come from the newest done non-shadow
  `qa` execution of that attempt (`worst` is that summary's worst severity, `P0`…`P3`, or
  `null`). With no such execution all three are `null` — the task's `qa.last` is not a fallback.
  `findings` is a FindingsSummary. `executions` is the ids of that attempt's executions, in the
  order of `executions`. `reason` is why the attempt ran: `first` for attempt 1; otherwise the
  source recorded in `tasks/<id>/retry_sources.tsv` (`<attempt>`, `<source>`, `<epoch>`; the last
  known source for that attempt, and an unknown one is warned and skipped), one of `review`,
  `prereview`, `bounce`, `message`, `cutoff` (the attempt before hit its output limit before it
  wrote anything), `answer` and `prompt` (the brief was edited while the attempt before worked);
  otherwise `escalation` when this row's dwarf differs
  from the previous row's and `escalations` is not empty; otherwise `manual` when a `control.log`
  line queued a `retry` for this task (actor `cli` or `ui`, no `outcome`) and this row is the
  attempt that ends at or after that queue (a scheduler line, which carries `outcome`, does not);
  otherwise `unknown`. A run from before `retry_sources.tsv` existed has `unknown` for every
  later attempt the other rules do not explain.
- `infra` in an attempt: `null` for empty, `-` or missing.
- `source` in an escalation: the 5th column of `escalations.tsv` (`policy`, `retry` or `pin`, as forge wrote it); `policy` when the row has only 4 columns or the cell is empty.
- `verdict`: `"PASS"`, `"FAIL"` or `null`, from `qa.last` as described above.
- `accepted`: `true` when `accepted.by` is a non-empty file, on `task_statuses` and on the task.
  `status` stays what the merged marker or `status` file says (`MERGED` when the marker is there)
  and `counts` do not change. `unchanged` is `true` on the task when a person took it as done after a try that left no
  change (`change=none` in `accepted.by`), and absent otherwise.
- `accepted_attempt`: the integer `attempt=` of `accepted.by`, or `null` when the key is missing
  or not an integer (not an integer is warned). On the task, not on `task_statuses`.
- `accepted_over`: `"FAIL"` or `"UNKNOWN"` when `status=` in `accepted.by` says so; `null` for any
  other or missing value, including `PASS` (the panel then says plain "accepted"). On the task,
  not on `task_statuses`. A free-text `accepted.by` from an older forge has both null.
- `dwarf_tail`: the last 4,000 characters of `dwarf.last` (`tasks/<id>/dwarf.last` for a
  plan task, the run dir's `dwarf.last` for a solo run), or `null` when the file is missing.
  Capped like `qa_tail`.
- `explored`: `true` if `route.explored` exists or any `route` entry has `explored: true`.
- `shadow`: one entry per `shadow/<id>/<attempt>-<k>/` dir, sorted by attempt then k.
  `status` is `shadow.status`, `verdict` is parsed from that dir's `qa.last`; fields from
  `shadow.json` (`spec`, `primary`, `started`, `reviewed`, `pick`, as they are) that are
  missing are `null`, and a missing `started` falls back to the execution's. Each entry also
  has `execution` (the id of its newest `attempts/qa-*` execution, or `null`), `ended` and
  `duration_s` (that execution's), `findings` (FindingsSummary of its `qa.last`),
  `primary_verdict` (the verdict of the newest non-shadow `qa` execution of the task with the
  same attempt, or `null`) and `agreement`: `agree` or `disagree` when both verdicts are
  PASS or FAIL, else `unknown`.
- `executions`: every execution in `tasks/<id>/attempts/` (`task`, `dwarf`, `qa`); for a solo
  run, the run dir's `attempts/` (`solo`, `dwarf`, `qa`). Shadow executions are not in it.
- `merged_at`: the mtime of `tasks/<id>/merged`, or `null`.
- `findings`: FindingsSummary of the current `qa.last`, or `null`.
- `gate`: the parsed `qa.gate` (`decision` `accept`, `fail` or `keep`; `n_*` integers, `-` is `null`), or `null` when missing or
  malformed (malformed is warned).
- `needs_input`: the text of `tasks/<id>/needs_input.md`, capped like `prompt`, or `null` when the file is
  missing. The question a task stopped `NEEDS_INPUT` for; the export leaves it out unless texts are chosen.
- `infra`: for an `INFRA` task, the stop record in `tasks/<id>/infra.txt`: `cause` (its `class=`, as written),
  `stage`, `harness`, `model`, `reset_at` (an epoch), `retry_after` (seconds) and `detail` (capped at 400
  characters; the export leaves it out unless texts are chosen). A missing value is `null`, and a missing
  file gives all of them `null`. `needs_you` (a boolean) and `hint` (or `null`) are forge's own answer
  (`forge_infra.stop_of`): the scheduler's pause that names the task, live (`infra.paused`) or the one the run
  ended with (`infra.last`), else what the cause asks for when no peer can take the work. `null` for every
  other status.
- `lateral`: the rows of `tasks/<id>/lateral.tsv`, as `escalations` are read (a row with fewer than six columns
  or a bad epoch or attempt is warned and skipped); `[]` without the file.
- `ledger`: the rows of `tasks/<id>/ledger.tsv`, the newest 50 (the list is in `truncated` when rows were cut).
  `gate`, `worst` and `delta_bytes` read `-` as `null`; the counts and `diff_bytes` are integers; a row with a
  bad number is warned and skipped. `[]` without the file.
- `decision`: for a `NEEDS_DECISION` or `AWAITING` task, `{reasons, text}`: `reasons` from the first line of
  `tasks/<id>/decision.md` (`[]` when it has none, and that is warned), `text` the rest of the file, capped
  like `needs_input` (`null` when the file is missing). `null` for every other status. Its `text` is blanked
  by the export unless texts are chosen; `reasons` stay. With the reason `plan` it also has
  `outside: [{path, owner, owner_status}]` (`tasks/<id>/outside.json`, at most 20): the files its last review wants
  changed that the task does not declare, `owner` the task that declares one, or `null`. A file has `came_in` too,
  `[{task, commit}]`, where the integration branch has changed it since the copy that was reviewed was made (`task` is
  `null` for a commit that is no merge of a task), and `waits` where it has not and its owner has not merged: `owner` when
  forge reviews the task again by itself once the owner's change has merged, `task` when the owner starts only once this
  task has merged. Each key is absent otherwise. Beside `outside`, `unmerged` is why forge did not review the task again on
  what came in (`tasks/<id>/overtaken.why`, as "it does not merge with this task's work"), absent when it has no reason.
- `decisions`: the rows of `tasks/<id>/decisions.tsv` as `{at, attempt, choice, reason}`, `reason` `null` when
  empty; `[]` without the file. A human's `retry=N` grants N more attempts (see `attempt_cap`).
- `attempts_total`: the number of `attempts.tsv` rows whose status is not `INFRA` or `STALE`: an infrastructure stop
  spends no attempt, nor does one whose prompt changed while it ran. A `MERGED` row of an attempt that has one already
  is not counted either: the merge came after it (`accept`, or a retry of the merge alone). A review made again of the
  same attempt has a row and spends one, as the cap has it. `attempt` is still the highest attempt number.
- `attempt_cap`: the attempt cap of the task: the plan's `max_attempts` (`8` without the file, `null` when it
  is `0`, no cap) plus the N of each `retry=N` decision; `null` when there is no cap. Solo runs have `null`.
- `known_issues`: whether `known_issues.md` is a non-empty file.
- `now`: `null` unless the task is `RUNNING`. Then where it is: the newest running non-shadow `dwarf`
  or `qa` execution (`role`, `execution`, `attempt`, `phase`, `phase_started`, `started`), else the
  running task execution, and, for an agent, `last_output_at` (its log's mtime) and `call`: the call
  it is making, read from the last 256 KB of `tasks/<id>/<role>.log` (the run dir's for a solo run),
  or `null` while it thinks or writes. `call.kind` is `command`, `tool` or `edit`; `command` keeps
  400 characters; `check` is the command's kind as Checks below tells it (`null` for none);
  `started` comes from the harness's own times, from `<role>.clock`, or, when the call is the log's
  last line, the log's mtime. Every value but the call is `null` when unknown.
- `stopped`: what only the run dir tells of why the task stopped, absent when it has nothing to add:
  `{"why": "conflict", "files", "tried"}` for `CONFLICT` (at most 50 lines of `conflict.files`; `tried`: a retry had
  the implementer resolve it, in `remerge.d/`, and it did not hold; when no file conflicts, git did not make the merge,
  and `said` is its reason, from `merge.out`), `{"why": "empty", "said"}` for a `FAIL` whose last attempt
  left no change at all (`noretry`, an empty `changes.diff`) and `{"why": "same", "said"}` for one that left what the
  attempt before it had (`said`: the first line of its implementer's last message, past a heading and without Markdown's
  marks, `null` when no model worked on it; with `asks`, the first sentence of that message that ends with a question
  mark, when one does), `{"why": "error", "said"}` for `ERROR`: the last line of its `task.out`, followed
  through each `see FILE` to the log of the task that has the reason, or `null`. A `NEEDS_INPUT` task whose last
  attempt left nothing new has `empty` or `same` too, with `said` `null`: its question is `needs_input`.
- `screens`: what there is of pictures of the task's pages, absent when forge never looked for one:
  `{"images", "taking", "at", "notes", "unseen"}`. `images` is how many show it as it is now: after its merge, else in its
  last review, else while it was worked on. `notes` is what stands out in those and did not before the change, each sentence
  once, at most 20 (a button that a click does not reach, a script error), `[]` for nothing. `taking` is since when forge
  takes more (an epoch), or `null`; `at` is when the last capture ended, or `null`. A capture after the merge that says for
  15 minutes that it runs has ended with the computer and is not told of. `unseen` is `{"reason", "offer"}` when there is no
  picture since nobody could look (see `review_screens` of TaskDetail), else `null`. TaskDetail has the pictures. A solo
  run's one task has it too, and so have a `review=group` group and a final review, each of what its own review saw.
- `waiting`: why a task that is not running waits, as far as the run dir says, or `null`:
  `{"kind": "stale", "status": "RUNNING", "command": "forge handoff resume <plan>"}` for a task a forge
  process that is gone left `RUNNING` (#229); `{"kind": "owner", "on", "stopped"}` for an `AWAITING` task, `on` the tasks
  whose change it waits for and `stopped` those of them in a stopped status; else
  `{"kind": "escalation", "attempts", "model", "split"}` when `escalation.stop` exists (whether or
  not a scheduler runs); else, while `scheduler.live` is true, for a `PENDING` or `INFRA` task:
  `infra` (a pause in `scheduler.pauses` holds it: scope `all`, or its id in `tasks`; the pause's
  keys plus `kind`), then for a `PENDING` task `deps` (`on`: its deps not merged, `stopped`: those
  in a stopped status such as `FAIL` or `NOCHANGES`; a dep at `NEEDS_INPUT`, `NEEDS_DECISION` or
  `IMPLEMENTED` is in `on` only — the first two wait for the user, `IMPLEMENTED` waits for the group's
  review, and none of them is a stopped dependency), `stopping` (`mode`), `drained`, `brief` (`questions`: a gated
  plan holds it for the ids of its `must_answer` questions with no entry in `brief.answers.json`, or `[]`
  while `brief.json` is not written yet and `brief.pid` names a running process; the same two files
  `forge-schedule.py` reads), `overlap` (`on`: running
  tasks whose files overlap its own, as forge-schedule.py tells overlap), `slot` (`running`,
  `max_parallel`: the run is at its capacity) or `next` (nothing holds it).
- `sweep`: `null` unless the task is a finding sweep's fix task (it has a `sweep.json`). Then `file`
  and `findings`, each `{id, severity, confidence, task, location, summary, status, note}`: `task` is
  the task the finding came from, `status` what the fix task's review said of it (`fixed`,
  `not-fixed`, or `unreported` when it merged without a line for it; read from `sweep.outcome.json`)
  and `null` until the fix task merged, `note` the review's words on it.
- `swept`: this task's findings a fix task took, the same objects plus `by` (the fix task); `[]`.
- `summary`: `null` unless `tasks/<id>/summary.json` is a JSON object with a string `text` and a number
  `generated_at` (anything else is `null` and warned, as is a file that is not JSON). Then
  `{text, sentence, model, generated_at, sources, stale, error}`: `sentence` and `model` are `null`
  when the file's are not strings; `generated_at` is its epoch seconds; `sources` keeps the entries that are
  `{kind, ref}` with `kind` `attempt` or `finding` and a string `ref`, and drops the others. `stale` is `true`
  when `attempts.tsv`, `status`, `merged` or `qa.last` has a later mtime than `generated_at`, compared in whole
  seconds (a file written in the second `generated_at` was made in is not later). `merged` counts because
  a merge changes the status the page shows. `error` is the text of `tasks/<id>/summary.error`, or `null` when
  the file is missing or blank. A task whose first generation failed has no `summary.json`, so its `summary` is
  `null` and its error is not shown. The export blanks `text` and `error` unless texts are chosen.
- `steer_waiting`: the messages `forge control steer` queued for the task's next attempt, oldest first, from
  `tasks/<id>/steer.jsonl`: `{actor, at, chars, text}` (text capped at 8000 characters). `[]` for a solo task. Each
  `trail` entry has `steered`, the same objects without `text`, from `tasks/<id>/steered.<attempt>.jsonl`: the
  messages that attempt was given (`[]` when none), with `mode: "live"` on one sent while it ran.
- `steer_live`: the attempt whose implementer takes messages live now (#252: `tasks/<id>/steer.live` names a
  live feeder), or `null`. `steer_sending`: the `--now` messages not yet sent to it, from
  `tasks/<id>/steer.inbox.jsonl`, shaped as `steer_waiting`. A solo task has `null` and `[]`.
- `summaries_override`: `on` or `off` from `tasks/<id>/summaries`, or `null` when the file is missing or holds
  anything else (the task then follows the run's switch). A solo run's task has `null` for `summary` and
  `summaries_override`.
- `brief`: `null` when the run's brief is off, on a solo task, or when the task has none of `brief.json`,
  `brief.parked.json` and `brief.late.json`. Otherwise `{questions, parked, late}`.
  `questions` is `brief.json`'s list, in file order. Each is `{id, text, why, options, default, must_answer,
  possibly_stale, state, answer}`. `state` is `answered` when `brief.answers.json` has the id, else `late`
  when `brief.late.json` has it, else `open`. An id in both files is `answered`: the answer given before
  the task started is the one shown. `answer` is that entry's `text`, or `null` when the entry has no
  string `text`. `must_answer` and `possibly_stale` are true only when the file says `true`
  (`possibly_stale` is also true when the whole `brief.json` says so). `options` keeps the entries that
  are strings; `default` is the string, or `null` when the file's value is not one. A question that is
  not an object, or has no string `id`, is skipped, with one warning for the file
  (`tasks/<id>/brief.json: N question(s) skipped`). `parked` is `brief.parked.json`'s questions, the same
  fields except `state` and `answer`, plus `scope` (a string, or `null`). `late` is `brief.late.json` in
  file order, each `{id, text, actor, t}`: `actor` is a string or `null`, and `t` is a finite number or
  `null`. `text`, `why`, `default`, each option, `answer` and a late `text` are capped like `prompt`
  (the cut is named `tasks/<id>/brief/<qid>.text`, and the same way for `why`, `default`, `options`,
  `answer`, `brief.parked/<qid>.*` and `brief.late/<qid>.text`). The export leaves `text`, `why`,
  `options`, `default` and `answer` out unless texts are chosen (`answer` is only on a task question;
  a late answer's private text is its `text`). `id`, `state`, `must_answer`, `possibly_stale`, `scope`,
  `actor` and `t` stay.
- Text fields are `null` when the file is missing.

A solo run's one task uses this same shape. `id` is `solo` and `title` is the goal, or
`"Solo run"` when `goal.txt` has no first line. `dwarf` and `qa` come from `dwarf.spec` and
`qa.spec`, otherwise `alias[:effort]` from the matching `*.resolved` (`effort` is omitted when
it is missing or `<harness default>`). `wave` is 1, `branch` is `null`, and `attempts` come
from the run dir's `attempts.tsv`. `status` is the solo status; `attempt` is the highest `n`
in `attempts.tsv`, or `null`. `escalations`, `route` and `shadow` are empty. `verdict` and
`qa_tail` come from `qa.last`, and `prompt` comes from `prompt.md`. `deps` and `files` are
`[]`; `difficulty`, `accepted_by`, `approach`, `retry_findings` and `needs_input` are `null`; `accepted` is
false; `accepted_attempt` and `accepted_over` are `null`; `explored` is false; `waiting` and `sweep` are `null`, `swept` is `[]`.
`decision` is `null`, `lateral`, `ledger` and `decisions` are `[]`, `attempt_cap` is `null`, and `attempts_total`
counts the run dir's `attempts.tsv` rows that are not `INFRA`. `infra` comes from `qa.infra`, else `dwarf.infra`. `stopped`
is `{"why": "empty", "said"}` for `NOCHANGES` (the first line of `dwarf.last`, with `asks` as above) and `{"why": "error", "said"}` for `ERROR` (the
last line of `solo.out`, followed as a task's is, else of the log of what it started last). `request` on
the detail is `request.md`. `header` and `trail` follow the same rules. `prompt.md`, `approach.md`
and `retry_sources.tsv` are read from the run directory (next to `attempts.tsv`); `escalations` is
empty, so a later attempt whose dwarf changed is `unknown` unless a retry source or a queued retry
explains it. `goal` and `criteria` are capped as `tasks/solo/goal` and `tasks/solo/criteria`.

## Group

`GET /api/runs/<key>/groups/<gid>` returns one group. `<gid>` matches
`[a-z0-9][a-z0-9-]{0,39}`. An unknown gid, a gid outside that pattern, or an unknown run is
`404 {"error": "not found"}`. A plan with no such group, including a solo run, is the same 404.

RunDetail `groups` (only when `groups.tsv` exists) lists the summary, in file order. A
`review=task` summary is identity and goal only. A `review=group` summary also carries the
review state. `-` in a cell is `null`. `members` is a list of task ids, or `null` for `-` or an
empty cell.

```json
{"id": "ship", "review": "group", "qa": "opus", "members": ["reader", "page"],
 "title": "Ship the reader", "goal": "Land it together",
 "status": "PASS", "round": 2, "merged": true, "implicated": null, "decision": "Accepted",
 "rounds": [{"round": 1, "epoch": 1760601000.0, "status": "FAIL", "implicated": ["reader"], "reviewer": "opus"},
            {"round": 2, "epoch": 1760602000.0, "status": "PASS", "implicated": null, "reviewer": "opus"}]}
```

- `status` is the first word of `groups/<gid>/status`, or `null` when that file is missing. `round`
  is the integer in `round`, or `null`. `merged` is whether `merged` exists.
- `rounds` comes from `rounds.tsv`. `implicated` on the summary is the last parsed round's
  `implicated` (`null` for `-`, or when there is no round). `decision` is the first line of
  `decision.md`, or `null`. A row with a round or epoch that does not parse is warned and skipped.
- `asks` is there only while `status` is `NEEDS_DECISION`: the findings of `decision.md`, which are the
  ones no member of the group owns, in the shape a task's review lists its findings in. `[]` when it
  lists none, as for a group that is too large for one review.
- `said` is there only while `status` is `ERROR`, for a review that could not run: the last thing said
  before it stopped (see `group.out` above), or `null` when nothing was.
- `screens` is what the group's review saw of its pages, in the form of a task's, absent when it did not look for any.
- A `review` other than `task` or `group` is warned and the row is still returned, without the
  review-state fields. `review` of `-` is `null` and warned the same way. A bad id and a repeated id are warned and skipped; the first copy wins.
  Missing files are `null` or `[]` or `false`, not warnings. Nothing in a malformed file raises.

The group endpoint returns that summary plus the review itself:

```json
{"attribution": {"round": 2, "findings": [
    {"n": 1, "severity": "P1", "status": "CONFIRMED", "file": "ui/reader.py", "line": 42,
     "tasks": ["reader"], "blocking": true, "ambiguous": false}],
  "implicated": ["reader"], "ambiguous": [1], "blocking": true},
 "members_by_round": [{"round": 1, "members": [
    {"task": "reader", "commit": "abc123", "attempt": 1}]}],
 "qa_last": "FORGE_VERDICT: PASS\n", "known_issues": null,
 "candidate": {"base": "aaaaaaaa", "commit": "bbbbbbbb"},
 "execution": {"id": "qa-…", "role": "qa", "state": "done"},
 "warnings": [], "truncated": []}
```

- `attribution` is `attribution.json`, or `null` when the file is missing or its `findings` is not
  a list (warned: `not an attribution`). Each finding keeps `n`, `severity`, `status`, `file`,
  `line`, `tasks`, `blocking` and `ambiguous`. A finding that is not an object is skipped. A value
  of the wrong type is warned and replaced (`n` falls back to its 1-based index, `line` to `null`,
  `tasks` to `[]`, the flags to `false`). `implicated` is a list of ids and `ambiguous` a list of
  finding numbers, `[]` when absent or the wrong type. Top-level `blocking` is kept only when it
  is a boolean.
- `members_by_round` groups `members.tsv` by round, in file order. `-` for `commit` or `attempt`
  is `null`. A row with no round or no task is warned and skipped; an attempt that is not an
  integer is warned and kept as `null`.
- `qa_last` and `known_issues` use the bounded reader TaskDetail's texts and a final review's
  `qa.last` use: the first 20,000 and last 8,000 characters, the cut named in `truncated`
  (`qa_last`, `known_issues`). A missing file is `null`.
- `candidate` is the first line of `candidate.base` and `candidate.commit`, with `-` as `null`.
- `execution` is the group's QA dispatch: the newest `qa` execution in
  `groups/<gid>/attempts/`, built by the same reader a task's QA dispatch uses, or `null` when
  there is none. It is `running` only while `groups/<gid>/status` is `REVIEWING`; any other
  unfinished dispatch is `orphaned`. The execution and transcript endpoints open it with
  `owner` `{"kind": "group", "id": "<gid>"}`, and while it runs they read the group dir's
  `qa.delivered`, `qa.prompt` and `qa.input` the way a task's owner dir is read.
- `warnings` and `truncated` are that read's. A warning is kept when its file is under
  `groups/<gid>/` (this group's rounds, members, attribution and review dispatch). A malformed
  `groups.tsv` row, and another group's files, are warnings of the run read, not of this group.
  `truncated` names the texts this read cut (`qa_last`, `known_issues`). A `review=task` group
  has the same detail fields; with no review dir they are `null` or `[]`, and `warnings` is `[]`.
- `review_screens` is the pictures that the review of the group's candidate was given, in the form of TaskDetail's, or
  `null`.

## Execution

```json
{"id": "dwarf-0f1e2d3c4b5a69788796a5b4c3d2e1f0", "role": "dwarf",
 "parent": "task-9c1e4b7a0d2f3e589c1e4b7a0d2f3e58", "attempt": 2, "shadow": false,
 "state": "done", "started": 1760620000.25, "ended": 1760620612.75, "duration_s": 612.5,
 "phase": "complete", "phase_started": 1760620612.75,
 "phases": {"preparation": 1.2, "preflight": 0.4, "model": 590.1, "snapshot": 3.3, "verification": 0.0},
 "exit_code": 0, "infra_class": null, "timed_out": false,
 "model": {"spec": "sol:xhigh", "alias": "sol", "harness": "codex", "model": "gpt-sol", "effort": "xhigh",
           "clamped": null, "service_tier": "standard", "speed": "fast", "speed_reason": null},
 "tokens": {"input": 120000, "cached": 90000, "output": 8000}, "prompt_bytes": 45678,
 "verdict": null, "findings": null}
```

- `started` is `wall_started`; `ended` is `started + elapsed_s.total` and `duration_s` is
  `elapsed_s.total`, both `null` until `exit_code` is set; `phase_started` is
  `wall_started + (phase_started - started)`. `phases` keeps the numeric `elapsed_s` entries
  except `total`. A value of the wrong type is dropped with a warning; a missing or invalid
  `metrics.json` leaves every field it gives `null`.
- `state`: `done` once `exit_code` is an integer. Otherwise `running` when its owner is live
  and it is the newest execution of its role in its dir, else `orphaned`. The owner is live
  when: the task's status is `RUNNING` (task executions and their children); the solo
  status is `RUNNING`; a shadow has no `shadow.status`; a final review's `state` is
  `running`; a group's `status` is `REVIEWING` (its QA dispatch); for the run's own `parallel` and
  `verification`, while they are in hand. A `dwarf` or `qa` whose parent is not `running` is `orphaned`.
  Something is in hand while the process that works on the plan (`schedule.holder`, else `scheduler.live`) runs
  and did so before it began. A run dir that names no process tells nothing, and counts as in hand.
- `parent`: for `dwarf` and `qa`, the `task` (or `solo`) execution `dataset.json` names, else
  the latest one whose run (`started` to `ended`, open while unfinished) contains this
  start, else `null`. `task`, `solo`, `parallel` and `verification` have no parent.
- `attempt`: a `task` or `solo` execution takes the `attempts.tsv` row whose epoch is within
  120 s of its `ended` (closest first, each row once); else `dataset.json`'s
  `attempt_start + 1` (`attempt_start` when `resume` is set); else, while running, the
  task's `attempt` (a solo run: one more than its `attempts.tsv` rows). Children take their
  parent's; a shadow's is its dir's attempt; anything else is `null`.
- `purpose`: `"merge"` for the `dwarf` and `qa` of a `CONFLICT`'s retry (`tasks/<id>/remerge.d/`): the implementer puts
  the task's finished work together with what merged before it, and the reviewer reads the result. It is no attempt of
  its own: `attempt` is the task's. Absent on any other execution; a `now` of one has it too.
- `model`: from the `<role>.resolved` copy (a running execution without one: the owner dir's
  live `<role>.resolved`); `spec` is `alias[:effort]`, `effort` is `null` for
  `<harness default>`. `null` for the pipeline roles and when there is no alias.
  `service_tier` is the tier that was asked: `metrics.json`'s `service_tier`, else the
  `<role>.resolved` line `service_tier=` (written only when the dispatch asked for one).
  `speed` is what the log reported (`fast`, `standard` or `default`) and `speed_reason` is why
  it was not fast; both come only from `metrics.json`. Each is a non-empty string with
  surrounding whitespace stripped, or `null` when absent, so a dispatch from before these keys
  is otherwise unchanged. While a dispatch is still running and has no resolved copy of its
  own, `service_tier` falls back to the live `<role>.resolved` and the speed stays unknown.
- `tokens` is `null` when all three counts are; `timed_out` is whether `<role>.timedout` exists.
- `verdict` and `findings` (FindingsSummary): `qa` only, from its own `qa.last` copy once done.
- `repair`: what became of what the reviewer repaired itself (`plan --review-fixes`), from the last line about it in
  `review.fixes.tsv` (`tasks/<id>/` or the solo run's dir): a line is about the last `qa` of its attempt that had ended when
  it was written. `{taken, findings, files, lines, why, unread}`. `findings` is how many the reply marks as repaired. `files`
  and `lines` are what forge took, `null` when it took nothing; `why` is then the reason, as forge gave it, and `null`
  otherwise. `unread` is `true` while a repair that is past `FORGE_FIX_MAX_LINES` has had no review of its own: forge takes
  it, and a second `qa` of the same attempt, or the next attempt's, reads it before anything merges. `repair` is absent when the
  reviewer repaired nothing, and in a run of an older forge. The findings of a repair forge did not take are open again:
  the reply counts and lists them so in `findings`, in `trail`, in the TaskDetail, beside the diffs and in RunFindings.
- Executions are ordered by `started` (unknown last), then `id`.

## FindingsSummary and Finding

```json
{"P0": 0, "P1": 1, "P2": 2, "P3": 0, "unlabelled": 0, "plausible": 1, "decision": 0, "confirmed": 3, "worst": "P1"}
```

`P0`..`P3` count CONFIRMED findings by severity, `confirmed` all CONFIRMED ones, `unlabelled`
the CONFIRMED ones without a severity plus the UNSTATED ones (as the gate's `n_unlabelled`),
`plausible` the PLAUSIBLE ones, `decision` the ones a fixing reviewer left for the person who asked
(`plan --review-fixes`), which never block; `worst` is the most severe CONFIRMED label or `null`. A
FindingsSummary is `null` when there is no text or no contract module.

```json
{"severity": "P1", "status": "CONFIRMED", "location": "src/x.py:12", "line": 7,
 "summary": "- [P1][CONFIRMED] src/x.py:12 — first line, at most 240 characters",
 "facts": {"reach": "realistic", "origin": "new", "evidence": "traced"},
 "text": "the whole finding block"}
```

`status` is `CONFIRMED`, `PLAUSIBLE`, `DECISION` or `UNSTATED`; `severity` may be `null`; `location` is the
first match of the contract's `_LOCATION` in the first line, or `null`; `line` is the
block's 1-based line in the reply. Lists of Findings keep the first 200. `facts` is the
reviewer's `{reach=… origin=… evidence=…}` suffix (#119), cut from `summary`: `null` when the
finding has none, and a fact whose value is not one of its words is `null`. `reach` is `main`,
`realistic`, `hostile` (a final review's word) or `unusual`, `origin` `new` or `existing`, `evidence`
`ran`, `traced`, `suspected` or `seen`. For a task they are recorded in shadow: its gate does not decide on
them. A final review's gate lets a finding with the reach `unusual` through, unless it is a `P0` or the
threshold is `P3`. A diff's and a RunFindings' Findings carry `facts` too.

## FinalReviewSummary

```json
{"name": "final-review-1760622000-4242", "source": "review", "at": 1760622000.0, "published": true,
 "verdict": "FAIL", "state": "done", "spec": "opus", "threshold": "P2", "base": "1a2b...", "tip": "3c4d...",
 "integration": "3c4d...", "outdated": false, "merged_since": [],
 "gate": {...}, "findings": FindingsSummary, "execution": "qa-...",
 "started": 1760622010.0, "ended": 1760622400.0, "duration_s": 390.0}
```

- `name` is the dir name; an integration's review lives in `integrate-<e>-<p>/final-review/`
  and is named `integrate-<e>-<p>` with `source` `integrate`. `at` is `<e>`.
- `published`: the plan's `final-review` link resolves to this dir (a link leaving the plan
  publishes nothing).
- `state`: `done` with a verdict, `infra` with `qa.infra`, `running` when it is the newest
  review, has `qa.input` and is still in hand (below), else `orphaned`: it was stopped or killed.
- `infra`: what stopped its reviewer, of a review whose `state` is `infra` (absent on any other): the record in
  `qa.infra`, in the shape of a task's `infra` above.
- `spec`, `threshold`, `base`, `tip`, `integration` come from `review.meta` (`threshold=none` is
  `null`). `integration` is the integration-branch commit the reviewed result contains, or `null`
  when missing, empty, or not a commit. A commit is the object name `git rev-parse` writes: 40
  or 64 lowercase hex digits. Any other `integration=` value is warned on that
  `review.meta` (`integration is not a commit`; the summary's read of the published dir
  warns `final-review/review.meta`) and is not a known commit, so freshness uses the next rule.
  `source` on this object is the dir kind, `review` or `integrate`, not `review.meta`'s
  `source=` (a worktree path).
- `outdated`: whether the plan's integration branch has moved since this review. `null` when the
  review has no verdict, or when `accepted.integration` is missing. Otherwise the first rule that
  applies:
  1. `integration` is a commit: `true` when it differs from `accepted.integration`.
  2. Else, for `source` `review`: `true` when `tip` differs from `accepted.integration`.
  3. Else (an integrate review from an older forge, which has no `integration=` commit): `true`
     when any task merged after the review started.
- `merged_since`: the ids of tasks merged after the review started, oldest merge first. `[]` when
  the review is not outdated. It may also be `[]` for an outdated review whose only later merge
  fell inside the review's starting second.
- A task merged after the review when the mtime of its `merged` marker is `>= at + 1`, where `at`
  is the whole-second epoch in the review dir's name. A merge inside that starting second is
  ambiguous and is not counted. The execution's `started` is not used.
- `outdated` means tasks merged into the plan's integration branch since the review. Changes on
  the user's own branch after an integrate are not tracked.
- `execution` is its newest `attempts/qa-*`; `started`, `ended`, `duration_s` are that
  execution's.
- `screens` is what this review saw of the run's pages, in the form of a task's, absent when it did not look for any.

## Lazy details

TaskDetail:

```json
{"run": "3f9a0c1d2e4b", "id": "reader",
 "texts": {"prompt": "...", "approach": null, "retry_findings": "...", "accepted_by": null,
           "known_issues": null, "dwarf_input": "...", "qa_input": "..."},
 "gate": {...},
 "reviews": [{"kind": "primary", "execution": "qa-...", "attempt": 1, "spec": "opus",
              "verdict": "FAIL", "state": "done", "findings": [Finding, ...],
              "tests": {"status": "could_not_run", "reason": "..."}}],
 "answers": [{"at": 1760000000, "attempt": 1, "question": "The implementer asked: ...", "answer": "..."}],
 "truncated": [], "warnings": []}
```

`agents` (#239): the plan's agent for each role of this task and the task's own skills, from `agents.json`,
`tasks/<id>/agent` and `tasks/<id>/skills` (`null` for a solo run, and for a plan that names no agent where the task
has neither file):

```json
{"dwarf": {"agent": "ui", "from": "high", "forced": ["lint"], "blocked": []},
 "qa": {"agent": null, "from": "task", "forced": ["lint"], "blocked": ["pdf"]},
 "skills": ["+lint", "qa:-pdf"],
 "agents": {"ui": {"mode": "isolated", "fallback": "refuse", "roles": ["dwarf"], "level": "user",
                   "description": "Front-end work", "skills": ["pdf"]}}}
```

`from` is where the role's agent comes from: `task` (its own; `agent` `null` there is "none"), `low`, `medium` or
`high` (the plan's agent for that difficulty), `role` (the plan's for every task) or `null` (none named). `forced`
and `blocked` are the task's lines that apply to the role; a skill both forced and blocked is blocked. `skills` is
the task's lines as written, and `agents` the frozen copy of each agent named (its skills by name).

`texts` read `prompt.md`, `approach.md`, `retry_findings.md`, `accepted.by`,
`known_issues.md`, `dwarf.input` and `qa.input` (a solo run: `prompt.md`, `known_issues.md`,
`dwarf.input`, `qa.input`; the others are `null`). `reviews` lists each non-shadow `qa`
execution with the findings of its own `qa.last` copy (`null` until it is done); then the
task's current `qa.last` as a `primary` review with `execution` `null`, only when no
execution's copy is identical to it; then one `shadow` review per shadow dir. `tests` is the
reply's `FORGE_TESTS` line: `status` `ran`, `partial`, `not_needed`, `could_not_run` or `unclear` (it says
something else), and `reason` or `null`; `null` when the reply has none.

`answers` is what the user answered to the questions of the task, from `tasks/<id>/answers.jsonl`, the last 50, oldest first;
`[]` when it asked nothing, and for a solo run. A line without a `question` and an `answer` is left out; `at` and `attempt`
are `null` when they are not numbers. A run without that file has its last answer only, read from `retry_findings.md` while
`retry_findings.source` is `answer` (`at` `null`, `attempt` the one before the last `answer` of `retry_sources.tsv`).

`screenshots`, `review_screens` and `capture_request` are the pictures of the task's pages, each `null` when there was no such
look at them. A solo run has `review_screens` alone:

```json
{"screenshots": {"status": "ok", "reason": null, "commit": "9c1e…", "started": 1760621101.0, "ended": 1760621130.5,
                 "images": [{"file": "index-390.png", "route": "/", "width": 390, "state": null, "title": null,
                             "notes": ["A click on \"Start\" does not reach it: it lands on <div id=\"scene\">."]}]},
 "review_screens": {"status": "ok", "reason": null, "offer": null, "attempt": "2", "commit": "9c1e…", "base": "4b7a…",
                    "started": 1760620900.0, "ended": 1760620950.0,
                    "after": {"status": "ok", "reason": null, "images": [...]}, "before": {"status": "ok", "reason": null, "images": [...]},
                    "references": [{"file": "board.png", "path": "design/board.png", "note": "the mockup"}],
                    "missing_references": [{"path": "design/old.png", "reason": "not found in the task dir or in the repository at the task's base"}]},
 "capture_request": {"status": "ok", "attempt": "2", "request": "the page at 390", "reason": null, "commit": "77de…", "ended": 1760620700.0,
                     "images": [...]}}
```

`status` is `running`, `ok`, `failed` or `timeout`, or `null` when the index says something else, and `reason` why a look failed.
`review_screens` has two more, both without a picture: `same` (the page looks the same with the change and without it) and
`unseen` (nobody could look: `reason` says why, and `offer` is the command that `forge screens on` would let forge run, or `null`).
Only pictures whose file is there are listed, at most 50 of each. `route`, `width` (a number, or text), `state` and `title`
are what was said of a picture, `null` where nothing was, and `notes` the sentences on what stood out in it (a button that a
click does not reach, a script error), `[]` for none. They come from the `index.json` of `tasks/<id>/screenshots`, `qa-screens`
and `capture-request`, a solo run's from `screens`.

ExecutionDetail: the Execution, plus `resolved` (every `key=value` of `<role>.resolved`, or
`null`), `dataset` (`{trigger, parent, attempt_start, resume}` or `null`), `prompt` (the
`<role>.prompt` copy; while running without one, the owner dir's `<role>.delivered`, then
`.prompt`, then `.input`), `last` (the `<role>.last` copy), `findings` (a list of Findings for
a finished `qa`, else `null`, in place of the summary), `owner`
(`{"kind": "task" | "shadow" | "final_review" | "run" | "group", "id": ...}`: the task id (`solo` for a
solo run), `<task>/<attempt>-<k>`, the review name, the group id, or `null`), `skills`, `truncated` and `warnings`.

`skills` (#239) is what the attempt ran with, from the `<role>.skills` record forge writes into the attempt (while it
runs, the owner dir's), or `null` for an attempt without one (no agent and no skill of the task's own):
`{agent, agent_level, agent_from, asked_mode, mode, harness, skills: [{name, id, how, as, why}], forced, blocked,
hidden, notes, instructions, loaded, unexpected}`. `how` is `native` (the harness loads it from its own folders),
`staged` (linked into a skills folder of this attempt alone) or `inline` (put at the top of the prompt: codex takes
no skills folder for one run); `as` is the name the harness knows it by; `why` is `agent` or `forced`. `mode` differs
from `asked_mode` when an isolated agent ran additive on a harness that cannot hide its own skills. `blocked` is
what was kept away on purpose (the page shows it as blocked, not missing), `hidden` the harness's own skills an
isolated agent hid. `loaded` and `unexpected` are what claude said it loaded and what it loaded besides
(claude and openclaude only; `null` elsewhere). Stage folders, argv and environment are never passed on.

FinalReviewDetail: the FinalReviewSummary, plus `meta` (every `review.meta` key),
`tasks_summary`, `qa_input`, `qa_last`, `known_issues` (texts or `null`), `findings` (a list
of Findings, in place of the summary), `tests` (as on a TaskDetail review), `review_screens` (the
pictures it was given, as on a TaskDetail, or `null`), `truncated` and `warnings`.

## DiffDetail (`forge_ui/diffs.py`)

```json
{"run": "3f9a0c1d2e4b",
 "source": {"kind": "task", "id": "reader", "which": "current", "execution": null, "attempt": 2,
            "file": "tasks/reader/changes.diff"},
 "sources": [{"id": "current", "label": "changes.diff", "bytes": 1234, "url": "/api/runs/…/tasks/reader/diff"},
             {"id": "prev", "label": "changes.prev.diff", "bytes": 980, "url": "…/tasks/reader/diff/prev"},
             {"id": "qa-…", "label": "reviewed diff, attempt 1", "attempt": 1, "verdict": "FAIL",
              "kind": "primary", "bytes": 980, "url": "/api/runs/…/executions/qa-…/diff"}],
 "available": true, "reason": null, "bytes": 1234, "truncated": false,
 "files": [{"old": "ui/reader.py", "new": "ui/reader.py", "status": "modified", "type": null, "mode": null,
            "ends": null, "binary": false, "additions": 5, "deletions": 1, "truncated": false,
            "hunks": [{"old_start": 38, "old_lines": 7, "new_start": 38, "new_lines": 10,
                       "section": "def _tasks(reader):", "lines": [" ctx", "-old", "+new"]}]}],
 "findings": [{"id": "qa-…:0", "review": {"kind": "primary", "execution": "qa-…", "attempt": 2, "spec": "opus"},
               "severity": "P1", "status": "CONFIRMED", "location": "ui/reader.py:42",
               "summary": "…", "text": "…",
               "pin": {"file": 0, "path": "ui/reader.py", "line": 42, "side": "new", "hunk": 0, "index": 5},
               "off_diff": null}],
 "warnings": [], "truncated_fields": []}
```

| Field | Meaning |
|---|---|
| `source.kind` | `task`, `execution`, `final_review` or `run`; `id` the task id, execution name, review name or the run's key |
| `source.which` | `current` `prev` `committed` `existing` (task), `reviewed` (execution, final review) |
| `source.execution`, `attempt` | the qa execution whose prompt held the diff (a final review: its newest), its attempt; a task's `current` and `committed` carry the task's attempt, `prev` and `existing` `null` |
| `source.file` | the file read, relative to the run dir; `null` when none was |
| `sources` | what else can be shown. Task (and its executions): every diff file present, but for an empty `existing.diff` (`id` = `which`, `label` = file name, `bytes` its size), then every primary and shadow qa execution whose prompt has a fence (`id` the execution, `label` `reviewed diff, attempt N` / `shadow review, attempt N`, `attempt`, `verdict`, `kind` `primary`/`shadow`, `bytes` of the fenced diff). Final review: itself plus the newest 20 reviews that kept a `combined.diff` (`id` the name, `kind` `final`, `verdict`, `bytes` or `null`). Fractal: `[{"id": "candidate", "label": "candidate.diff", "bytes"}]`. Every entry but fractal's has `url`, the endpoint that shows it |
| `available`, `reason` | whether a diff was read; else why: `no changes.diff` (any missing file's name), `unreadable (see warnings)`, `no diff in the review prompt`, `no review prompt`, `no review of this attempt` (a dwarf), `not inlined (larger than 400 KB)` (final reviews), `no review prompt yet`, `no candidate diff yet` |
| `bytes` | the file's size, or the fenced diff's (UTF-8); `null` when unavailable |
| `truncated` | the read stopped at 8 MiB (at a line end), the fence never closed, more than 300 files, or a file is `truncated` |
| `files[]` | per file of the diff: `old` (`null` when added), `new` (`null` when deleted), `status` `modified added deleted renamed copied`, `type` (`link`, `submodule` or `program`, a file that may be executed, by the mode it has now, or had when it was deleted; else `null`), `mode` (`["100644", "100755"]` when git says the mode changed, else `null`), `ends` (`{now, only}` when every changed line ended with `\\n` before and ends with `\\r\\n` now, `now` `crlf`, or the other way round, `lf`; `only` is true when nothing else of them changed; else `null`), `binary` (`Binary files … differ` or a `GIT binary patch`, whose body is skipped), `additions`, `deletions` (of the whole file, even when cut), `truncated`, `hunks` |
| `hunks[]` | `old_start`, `old_lines`, `new_start`, `new_lines` (a count left out is 1), `section` (after the second `@@`, or `null`), `lines`: each raw line with its marker (` `, `-`, `+`, `\` for `\ No newline at end of file`) |
| `findings[]` | the Findings (as above, without `line`) of the reviews attached, each with its `id` (see RunFindings), its `review` (`kind` `primary` `shadow` `final`, `execution`, `attempt`, `spec`), `pin` and `off_diff` |
| `pin` | `file` (index in `files`), `path`, `line`, `side` (`new`; `old` for a deleted file or a renamed file's old path), `hunk` and `index` (into that hunk's `lines`), or `null` |
| `off_diff` | `null` when pinned to a line, else `no location`, `file not in this diff`, `ambiguous path` or `line outside the changed hunks` (then `pin` has `file`, `line`, `side` and `hunk`/`index` `null`) |

Which diff: a task's `changes.diff` etc. from its dir (a solo run's from the run dir). An
execution's is the last fence of its `qa.prompt` copy; a running one's, of its owner's
`qa.delivered`, `.prompt`, then `.input`; a shadow's falls back to its dir's `qa.input`; a
dwarf's is its attempt's primary review's (same parent, else same attempt). A final review's
is `combined.diff`, else the fence of its newest execution's `qa.prompt`, then of its
`qa.input`. A run's is `git diff` from `integration.base` to `accepted.integration` in its repository
(`source.file` `null`, no `sources`), kept by those two commits; `reason` is `no task has merged yet`, `the
repository is not there` or `git could not compare the two commits`.

Which findings: a task diff gets every review (primary, the task's own `qa.last` when no copy
matches it, shadows) of the task's latest attempt; an execution diff that review's (a
primary's also brings the shadows of its attempt); a final review's its `qa.last`'s; a run's the
published final review's, unless the run accepted more work since (`final_review_outdated`).

Parsing: `git diff --binary` output and plain unified diffs; renames, copies, mode changes,
`/dev/null`, C-quoted paths (`"a/caf\303\251"`), CRLF, the mnemonic and no-prefix forms.
A hunk's lines are counted, so a deleted `-- x` (the line `--- x`) stays content. At most 300
files, 20,000 hunk lines in all and 2,000 characters a line (then `…`).

Pinning: the path is the Finding's `location` (`a.py:10-12` arrives as `a.py:10`); without one,
the first `path:N` of its first line that names a file of this diff (`Makefile:3`). `line N`
alone pins only in a one-file diff. Paths are matched after `\` → `/` and dropping `./`, with
and without an `a/`/`b/` prefix: exactly first, then as a `/`-suffix either way; two files
matching is `ambiguous path`. The line is looked up on the new side (old for a deleted file).

Reads stay inside the run dir after symlinks are resolved, open regular files only (a FIFO is
never opened) and read at most 8 MiB; parses are kept by `(dev, inode, size, mtime_ns)` as
other parses are.

## RunFindings

Every review's Findings in one read, for the stage's marks: what a TaskDetail or DiffDetail
lists, for all tasks and final reviews at once, without `text` or `line`.

```json
{"run": "3f9a0c1d2e4b", "available": true,
 "tasks": [{"id": "reader", "reviews": [{"kind": "primary", "execution": "qa-…", "attempt": 1, "spec": "opus",
            "verdict": "FAIL", "findings": [{"id": "qa-…:0", "severity": "P1", "status": "CONFIRMED",
                                             "location": "ui/reader.py:42", "summary": "…"}]}]}],
 "final_reviews": [{"name": "final-review-…", "execution": "qa-…", "spec": "sol", "verdict": "FAIL",
                    "outdated": true, "merged_since": ["reader"],
                    "findings": [{"id": "qa-…:0", "severity": "P2", "status": "CONFIRMED", "location": null, "summary": "…"}]}],
 "truncated": [], "warnings": []}
```

A task's `reviews` are every primary and shadow review of every attempt that listed a Finding
(a solo run has one task, `solo`); `final_reviews` the newest 20 final reviews that did. Each
of those carries `outdated` and `merged_since`, the same values as that review's
FinalReviewSummary. A Finding's `id` is `<execution>:<n>`, `n` its 0-based place in the reply (`primary:<n>` or
`final:<n>` for a reply without an execution); the DiffDetail that pins it gives it the same
`id`, so a mark on the stage opens that Finding in the diff. `available` is `false` without the
contract module, and the lists are then empty.

## ExecutionTranscript (`forge_ui/transcripts.py`)

What the agent of one `dwarf` or `qa` execution said and did, read from its `<role>.log`: the
copy in its execution dir once it has finished, the owner dir's log while it runs (up to its
last whole line, so the page can poll it). The format is told from the log itself:

| Log | Written by | Read as |
|---|---|---|
| one JSON event per line: `thread.started`, `item.*`, `turn.*` | codex `--json` | `format` `codex` |
| one message per line in Claude's shape: `system`, `assistant`, `user`, `result` | grok `--output-format streaming-messages-json`; claude and openclaude `--output-format stream-json`; copilot, qwen and vibe through `forge-stream.py` | `claude` |
| one event per line: `text`, `reasoning`, `tool_use`, `step_finish`, `error` | opencode `--format json` | `opencode` |
| one event per line: `session`, `message_end`, `tool_execution_end`, `agent_end` | pi `--mode json`, through `forge-stream.py` | `pi` |
| one message per line with a `role`: `assistant`, `tool`, `meta` | kimi `--output-format stream-json`, through `forge-stream.py` | `kimi` |
| one `result` object with a `session_id` | claude `--output-format json` | the session file, see below |
| other JSON lines | e.g. agy `--output-format stream-json` (its `{"event": "result"}` is read as the result) | `json`: each line shown as it is |
| anything else | antigravity's printed output; openclaude and opencode runs from before forge streamed them | `text`: one event |

A claude log that holds only its result names the session the conversation is in. That one
file is read, `<config dir>/projects/<one dir>/<session id>.jsonl`, the config dir being
`$CLAUDE_CONFIG_DIR` then `~/.claude`, and only when the id is a UUID; it is the one file
outside the run dir forge-ui reads. Its subagent (`isSidechain`) and meta lines are left out.
Without it, the result alone is shown with a warning.

```json
{"run": "3f9a0c1d2e4b", "execution": "dwarf-…", "role": "dwarf", "state": "done", "attempt": 1, "spec": "luna",
 "harness": "codex", "repo": "/work/worktrees/reader", "owner": {"kind": "task", "id": "reader"},
 "format": "codex", "source": "log", "session": "0199…", "model": null, "cost": null,
 "tokens": {"input": 12000, "cached": 9000, "output": 800},
 "events": [{"kind": "reasoning", "text": "…"},
            {"kind": "command", "command": "rg -n status ui/reader.py", "output": "…", "exit": 0},
            {"kind": "edit", "files": ["/repo/ui/reader.py"], "patch": "-old\n+new"},
            {"kind": "message", "text": "…"}],
 "truncated": false, "warnings": []}
```

`attempt`, `spec` and `owner` are the Execution's; `harness` and `repo` (the worktree the agent ran
in, so the page can make its absolute paths relative) come from `<role>.resolved`. `source` is
`log`, `session` (claude's session file) or `none` (no log). An event has `kind`
and the keys that kind uses: `prompt` (`text`: the task as a session file holds it), `message`,
`reasoning`, `command` (`command`, `output`, `exit`), `edit` (`files`, `patch`: `-`/`+` lines,
or `input` when there are none), `tool` (`tool`, `input`, `output`), `result` (`text`, left out
with `same: true` when the last message said it; `tokens`), `error` (`text`), `text` (`text`,
`stream: "stderr"` for lines between JSON events) and `gap` (`count` events left out). Any event
may have `t` (epoch seconds), `id` (the harness's call id), `error` (`true` for a failed call or a
non-zero exit, `false` for a call answered without one) and `running: true` (a call not finished yet); an
answered `command`, `edit` or `tool` may have `ended` (epoch seconds). Times are the harness's own when
its lines carry them (claude's, opencode's, copilot's and vibe's), else read from `<role>.clock` beside the log: a line
is timed by the first sample that saw the log reach its end, to within the clock's second (codex,
grok, kimi and qwen write no times; a run from before the clock has none). `tokens` are the run's totals
(`input` counts cached input too). A message, a reasoning or a result keeps 20,000 characters, a
command, an input or an output its first two thirds and last third of 8,000 around `… n
characters …` (`<key>_cut` holds n). A log over 32 MB is read from its end; past 5,000 events or
4,000,000 characters the middle is left out (a `gap` event, `truncated: true`). Parses are kept by
the log's `(path, size, mtime_ns)`, its clock's and the session file's.

## Checks (`forge_ui/checks.py`)

The checks an agent ran are the `command` events of its transcript that are tests, type checks,
lints or builds. A command is split on `&&`, `||`, `;`, `|` and newlines; each part loses its
environment assignments and wrappers (`env`, `timeout 600`, `uv run`, `npx`, `poetry run`, a
`sh -c '…'` around it, …) and a `cd` part is left out. `kind` is the first of `test`, `typecheck`,
`lint`, `build` that some part is (pytest and `python -m unittest`, `npm test`, `node --test`, jest,
vitest, mocha, `go test`, `cargo test`, a `test`/`check` shell script; tsc, mypy, pyright, `bash -n`,
`cargo check`, `go vet`; eslint, ruff, flake8, shellcheck, `cargo clippy`, a formatter with
`--check`; `npm run build`, `cargo build`, plain `make`, …).

ExecutionChecks (a `dwarf` or `qa` execution):

```json
{"run": "3f9a0c1d2e4b", "execution": "dwarf-…", "role": "dwarf", "state": "done", "attempt": 1, "spec": "luna",
 "harness": "codex", "source": "log", "truncated": false, "last_output_at": null,
 "owner": {"kind": "task", "id": "api"},
 "checks": [{"index": 4, "command": "npm test", "kind": "test", "exit": 1, "failed": true, "running": false,
             "started": 1760620100.0, "ended": 1760620232.0, "duration_s": 132.0,
             "counts": {"passed": 41, "failed": 3, "skipped": 0}, "tail": "…last lines…"}],
 "call": null,
 "environment": [{"index": 2, "command": "npm run db:up", "problem": "docker-pools",
                  "label": "Docker ran out of network address pools", "line": "Error response from daemon: …"}],
 "criteria": [{"command": "npm test", "kind": "test", "status": "ran", "by": {"index": 4}}],
 "warnings": []}
```

- `index` is the event's place in the ExecutionTranscript (the conversation view's `ev-<index>`);
  `command` keeps 1,000 characters. `failed` is a failed call or a non-zero exit; `duration_s` is
  `ended` minus `started` when both are known. `counts` is what the output's summary says:
  `{passed, failed, skipped}` (pytest, unittest, forge's `tests/run_tests.py`, `node --test`, jest,
  vitest, mocha, Playwright, cargo, `go test -v`) or `{errors, warnings}` (tsc, mypy, eslint, ruff,
  pyright), else `null`. `tail` is a failed check's last 6 non-empty output lines, else `null`.
- `call` is the call not answered yet (`{index, kind, command, tool, started, check}`; the newest
  when several run at once), or `null`. `last_output_at` is the log's mtime while it runs, else `null`.
- `environment`: each problem a failed command met that is not only a reader (`rg`, `grep`, `cat`,
  `git`, `ls`, …): `docker-daemon`, `docker-pools`, `container`, `port` (EADDRINUSE), `sandbox`
  (EPERM, `Operation not permitted`), `refused` (ECONNREFUSED), `network` (DNS, unreachable), `disk`
  (ENOSPC) and `missing-tool` (`command not found`), with `label` and the first line that shows it
  (240 characters).
- `criteria`: the check commands the owner task's `prompt.md` names under an `## Acceptance
  criteria` heading (in code spans, or a fenced block's lines), each once, against this execution's
  checks: `status` is `ran` (a check had every word of it), `similar` (one by the same program, of
  the same kind) or `missing`; `by` names the matching check. `[]` for a final review or a shadow.

TaskChecks:

```json
{"run": "3f9a0c1d2e4b", "task": "api",
 "criteria": [{"command": "npm test", "kind": "test"}, {"command": "npx tsc --noEmit", "kind": "typecheck"}],
 "attempts": [{"attempt": 1, "running": false, "executions": [ExecutionChecks without run/owner/criteria/warnings, ...],
               "criteria": [{"command": "npm test", "kind": "test", "status": "ran",
                             "by": {"execution": "qa-…", "role": "qa", "index": 1}},
                            {"command": "npx tsc --noEmit", "kind": "typecheck", "status": "missing", "by": null}]}],
 "truncated": [], "warnings": []}
```

Every non-shadow `dwarf` and `qa` execution of the task, by attempt; an attempt's `criteria` hold
against the checks of all its agents, and `running` is whether one of them runs.

RunEnvironment: the environment problems of every task's agents, each once, in the order above:

```json
{"run": "3f9a0c1d2e4b",
 "problems": [{"problem": "docker-pools", "label": "Docker ran out of network address pools",
               "tasks": ["schema", "api"], "count": 2,
               "hits": [{"task": "schema", "attempt": 1, "role": "dwarf", "execution": "dwarf-…", "index": 0,
                         "command": "npm run db:up", "line": "Error response from daemon: …"}]}],
 "warnings": []}
```

`tasks` in plan order, `count` every failed command that met it, `hits` the first 50. A finished
execution's problems are kept by its log's and clock's signature.

## VerificationLog

The run's own verification logs, read by path (an integration's lane logs are not served yet):

```
{"name": "verification.lane.e2e.log", "size": 220000, "mtime": 1760622070.0,
 "tail": "line 14044\n...", "tail_first_line": 14044, "truncated": true}
```

`tail` is the file's last 64 KB, from the first line that starts inside them (when no line
does, from the first whole character), decoded as UTF-8 with invalid bytes replaced.
`tail_first_line` is the 1-based number of the tail's first line, found by counting the newlines
before it, or `null` when that would read past 64 MB. `truncated` says the tail is not the whole
file. With `/lines/<n>`:

```
{"name": "verification.log", "size": 11000, "first_line": 700, "lines": ["line 00700", ...],
 "truncated": false}
```

up to 400 lines from line `n` (1-based), each without its line ending and cut to 4,000
characters (ending `…`). Lines past the end give `lines: []`. `truncated` is `true` when more
lines follow, a line was cut, or reaching them took more than 64 MB of reading.

## Files

`GET /api/runs/<key>/files`: who planned, changed, drifted into or conflicted on each file.

```json
{"run": "3f9a0c1d2e4b",
 "files": [{"path": "ui/reader.py", "dir": "ui", "planned_by": ["reader"], "touched_by": ["reader"],
            "drift_by": [], "conflict_by": []}],
 "planned_dirs": [{"path": "ui/", "planned_by": ["page"]}],
 "tasks": [{"id": "reader", "wave": 1, "status": "MERGED", "planned": ["ui/reader.py"], "planned_all": false,
            "attempts": [{"attempt": 1, "execution": "qa-…", "files": ["ui/reader.py"]}],
            "current": ["ui/reader.py"], "drift": [], "conflicts": []}],
 "overlaps": [{"a": "reader", "b": "docs", "planned": true, "touched": ["ui/reader.py"], "same_wave": false}],
 "deferrals": ["…"], "truncated": false, "warnings": []}
```

- `tasks[]`: `planned` is the `files` column, normalised (`ui/` → `ui`); `planned_all` when it
  has `.`. `attempts`: each primary qa execution whose prompt has a fence, with the paths that
  diff touched (from its headers: the new path, a deleted file's old one). `current`: those of
  `changes.diff`. `drift`, `conflicts`: the lines of `drift.txt`, `conflict.files`. A solo
  run has one task `solo` (wave 1, nothing planned) with also `existing`, the paths of
  `existing.diff`.
- `files[]`, by path: every path touched (by `current` or any attempt), drifted, conflicted, or
  planned as a file. `dir` is its dirname (`""` at the root). `planned_by`: tasks with a planned
  entry equal to it or a dir above it (a `.` task is left out: see `planned_all`);
  `touched_by`, `drift_by`, `conflict_by` in `tasks.tsv` order.
- `planned_dirs`: planned entries that end in `/` or hold a touched file, with a trailing `/`.
- `overlaps`: each pair of tasks (in `tasks.tsv` order) whose planned entries overlap by
  forge-schedule's rule (equal, one a dir above the other, or either `.`) or that touched a
  file in common (`touched`, sorted); `same_wave` from `waves.tsv`.
- At most 2,000 files, 300 tasks and 5,000 overlaps; past them `truncated` is true.

## RunChat (`forge_ui/origins.py`)

`GET /api/runs/<key>/chat`: the chat that started the run. A sub-plan answers with its run's.

```json
{"kind": "session", "found": "noted", "harness": "claude", "session": "d0849fa6-1eef-458f-825a-d81a38dd431f",
 "at": 1798742660.2, "terminal": "5f0c1a2b3c4d5e6f", "dir": "/work/shop", "there": true, "state": "read",
 "title": "Dark mode for the shop", "open": "idle", "busy": false, "cut": false,
 "messages": [{"n": 1, "role": "user", "kind": "message", "text": "add a dark theme", "at": 1798742653.0, "since": 1798742653.0},
              {"n": 2, "role": "assistant", "kind": "message", "text": "The run is under way.", "at": 1798742661.9,
               "since": 1798742653.0, "model": "claude-opus-5-6", "seconds": 9,
               "steps": [{"kind": "command", "title": "Ran", "text": "forge run plan --goal ..."}]}],
 "before": 0, "after": 0, "starts": [{"run": "3f9a0c1d2e4b", "message": 2}]}
```

- `kind`: `chat`, `session` or `hand`, as in RunSummary `origin`, or `unknown` (then there is nothing else). A `chat` has `key`,
  `title`, `message`, `at` and `there` (whether it was not deleted since): the talk itself is the app's to read, by its key.
- `found`: `noted` when the run says it, `looked` when it is a run of an older forge and the chat was found by what the chats
  say: the planning chat whose goal the run has, else the session of Claude Code, openclaude, Codex or Pi that was there before
  the run's folder and names it first. A run that openclaude started says only that, so its session is looked for among openclaude's.
  That takes up to 4 s, is done once somebody asks, and again a minute later at the earliest when nothing was found.
- `state` of a session: `read`; `unread` (no reader for the files of that harness); `unnamed` (its harness does not say the
  session's id to its shell, and none that was looked for names the run); `gone` (no such file: a harness clears up its old
  sessions).
- `messages`: in the shape of a planning chat's (`forge run chat`), numbered from 1, at most 300 at once: without `<first>` from 20
  before the one in which the run started, or from the first where 20 or fewer would be left before those. `before` and `after` are how many there are besides. `since` is when one began:
  the agent worked from then until `at`. What the person took back (a rewind) is not among them, and neither is what the
  harness put between their words. An agent's `kind` is `stopped` where the person stopped it (`wrote` is what it had
  written by then) and `error` where no answer came. A line it wrote on its way to something else is one of its `steps`, a
  `say`, and `at` is when it wrote that.
- `starts`: the runs that began in this session, this one first, and the message of the agent each began in. Where the agent
  wrote something after that on its way to the end of the message, `step` is the place of that among the `steps`, from 0.
- `open`: what Claude Code says of a session that is open in some terminal now (`idle`, `busy`, `waiting`), `false` when it is open
  in none, `null` where the harness does not say: openclaude does not while one is open that went on with an earlier session.
  `busy`: whether the agent is at work on an answer.
- `dir`: the folder in which the harness goes on with it, `there` whether that is still a folder. `home`: the harness's own folder
  when it was not the usual one.
- `cut`: the file has more than 128 MB, and only its end was read.
- `same_title`: true when Codex calls another chat the same, else absent. A Codex terminal is told by the chat's title alone.

A session's file is read on from where it was read to, and never changed. None of the harness's other files is opened, but for
the names of its sessions and which of them are open now.

## RunLanding (`forge_ui/landing.py`)

`GET /api/runs/<key>/landing`: where `forge integrate` would take the run's work now. Read from git at each request and
part of no summary: the branch and the changes nobody committed are the user's, and move while the run lies still.

```json
{"run": "3f9a0c1d2e4b", "gone": false, "branch": "main", "has": false, "remote": null,
 "dirty": {"total": 2, "paths": ["README.md", "src/cart.ts"]},
 "change": {"files": 12, "added": 340, "removed": 25}, "hooks": ["pre-commit"]}
```

- `gone`: the run's repository is not there (the other fields are `null`).
- `branch`: the one checked out in it, which `integrate` merges into; `null` when none is, and `integrate` refuses.
- `has`: whether that branch holds all the work the run accepted, however it got there: its commit, or each file as the
  run left it, as after a merge that squashes; `null` before the first merge or when git did not say.
- `remote`: the branch of a server that it follows, when that one holds the work and `branch` does not: it was merged
  there, and git fetched it since. `{branch, behind, ahead}`: `origin/main`, how many of its commits `branch` lacks, and
  how many it has beside it. A second merge by `integrate` would part the two. `null` else.
- `dirty`: what is changed and not committed, on which `integrate` refuses, without forge's own `.forge/memory.md` and
  `.forge/ledger.tsv`: how many paths, and the first 10. `null` when git did not say. A new file, one that git does not
  track, counts only where the run brings a file of that name: with nothing else changed those stand here, and `new` is
  `true`.
- `change`: the files and lines the run changed in all, `.forge` left out; `null` before the first merge.
- `hooks`: the commit hooks the repository has (of `pre-commit`, `prepare-commit-msg`, `commit-msg` and
  `pre-merge-commit`). They do not run on forge's own commits, so what they check has not been checked; `[]` where
  `FORGE_COMMIT_HOOKS=on` has forge run them.

A solo run works in the user's own checkout, and nobody merges it: its change is theirs to commit.

```json
{"run": "8c1d5a7e90b2", "gone": false, "branch": "main", "has": false,
 "dirty": {"total": 2, "paths": ["src/cart.ts", "src/cart.test.ts"]}, "others": 1, "alone": false,
 "change": {"files": 2, "added": 70, "removed": 0}, "hooks": []}
```

- `change`: the files and lines of `changes.diff`; `null` without one.
- `dirty`: which of the run's own files are changed and not committed yet, the first 200 of them. A file counts as
  committed when the branch has it as it was reviewed, or a commit changed it since the run began, whatever was
  written into it later. `null` when `change` says of no file.
- `others`: how many other paths of the repository are changed and not committed, forge's own memory aside.
- `alone`: `true` when `dirty` is all that is changed in the repository, so that `git add -A` takes it and no more: not
  with forge's memory beside it, or with something written later into a file that is committed.
- `has`: `true` once its change is committed, `false` while some of it is not, or when it is in neither the files nor
  the branch (`dirty.total` is 0: thrown away, stashed or on another branch); `null` when git did not say.

## Runs in several repositories

One run can change several repositories (`scripts/forge_repos.py` says how its folder looks). Its RunSummary has `repos`,
in the order they were given, and everything that belongs to one of them says which with `repo`, a `name` of that list. An
ordinary run has none of the keys below, and neither has one whose `repos.tsv` names a single repository.

```json
"repos": [{"name": "web", "path": "/work/shop/web", "changed": true, "landed": {"branch": "main", "at": 1760630000.0},
           "root": "/work/shop/web", "worktree": null, "branch": "main"},
          {"name": "api", "path": "/work/shop/api", "changed": true,
           "root": "/work/shop/api", "worktree": null, "branch": "main"}]
```

- `path`, `root`, `worktree` and `branch` are of each what `repo`, `repo_root`, `repo_worktree` and `repo_branch` are of the
  run, and those four are the first repository's. A client that groups runs by `repo_root` groups such a run by the `root`
  of each.
- `changed`: whether the run has work in it: a repository no task changed has nothing to land.
- `landed`: as the run's own, of this repository's part. The run's `landed` is there once every changed one has it, `at` the
  last of them and `branch` the first one's.
- `task_statuses[].repo`, and a Task's `repo`: the repository a task works in. The paths of a task (`files`, `drift`, the
  locations of its findings, its diffs) are relative to it.
- `not_taken` has `repo`, the one that stood in the way (`null` when it was none of them alone), and `branches`, `{name:
  branch}`.

A path that is about the whole run begins with the name of its repository, as `api/src/cart.ts`: in the run's diff, the
final review's diff, findings and pictures, in Files, in `dirty.paths` of the landing and in `conflicts` of an integration.

RunDetail:

- `repos[]` have `base`, `accepted` (as `integration`'s, of each) and `verification`, the whole object of an ordinary run's
  `verification`, or `null` before its checks ran.
- `verification` is of all of them: `status`, `command` and `log_tail` joined, `mode` always `single` and `lanes` `null`
  (each repository has its own), `runs[].repo`, `failing[].repo` and `live.repo`. It is `RUNNING` from the first repository's
  checks to the end of the last one's. `timeline.verifications[]` and their ExecutionDetail have `repo`.
- `integration` has the first repository's `base` and `accepted`. `integration.integrations[]` have `repo`, the one that
  stopped the try (or `null`), and `repos`: `[{name, state, branch, commit, conflicts, verification_status, checks, said?}]`,
  `state` one of `merged`, `held` (it was fine and waits: another one was not), `conflict`, `refused`, `checks`, `review`,
  `moved` and `trying`. Either all of them are taken or none is.
- `final_reviews[].repos`: `[{name, base, tip, integration}]`, the ones that were read. One review reads all of them. In its
  `screens`, `notes` begin with the name and `unseen` has `repo`; its `review_screens` have pictures named `api/shot.png`
  with `repo`, and `missing_references[].repo`. The address of such a picture has the same slash. A `status` with its
  `reason` is there once, that of the repository that the `repo` beside it names: of `review_screens` one whose pages were
  seen, where there is any, and of `after` and `before` one whose pictures did not come.
- `adoptions[].repo`, `outside` items' `repo` and `sweep.dropped[].repo`.

The other answers:

- RunLanding: `repos` is `[{name, branch, has, remote, dirty, change, hooks, gone, before?}]`, the ones that `integrate` takes
  work into: those the run changed, and with `before` `true` those where a run it goes on from left work that no branch of the
  person's has yet. The rest is of them together, since all of them take it in or none does: `has` once each has it, `gone`
  when one is gone, `change` summed. An `integrate` asks nothing of one that has the work already, so of those that wait
  alone are `dirty` and `hooks`, summed, `branch`, the first one's, `null` when one of them has none checked out, and
  `remote`, that one's, when every one that waits has its work on a server's branch.
- Files: `tasks[].repo`. `planned` of a task that may change everything is the name of its repository.
- DiffDetail of the run and of a final review: `files[].repo`.
- RunFindings: `tasks[].repo`; their `location`s are relative to that repository, those of a final review begin with a name.
- Projects: a run is in each of its projects. There its row has `in_repo`, the name it has in that one, and `repo`,
  `repo_root`, `repo_worktree` and `repo_branch` are that repository's. A Finding is only in the project that its file is in,
  with its `location` relative to it, and has `repo`.
- Worktrees: a run has one worktree for each task and one for the integration in each repository, those of the further ones
  in `_repo-<name>/` of the run's folder. `runs[].repos` are the roots.
- Models: a task row has its own repository's `repo` and `repo_root`; a review of the whole run has `repo_roots`, all of them.
- Storage: `runs[].repos` are the paths.
- Export: every repository's folder is hidden, and `texts=1` brings the log of each one's checks.

## Models

`GET /api/models`: facts about every run, newest `updated` first, for the page to aggregate.

```json
{"generated": 1760621412.5, "runs": 12, "truncated": false,
 "tasks": [{"run": "3f9a0c1d2e4b", "task": "reader", "kind": "plan", "repo": "/x/y", "repo_root": "/x/y",
            "difficulty": "high",
            "created": 1760619000.0, "explored": true, "propensity": 0.125, "final_status": "MERGED",
            "accepted": true,
            "attempts": [{"n": 1, "alias": "luna", "spec": "luna", "source": "execution", "outcome": "fail",
                          "reason": null, "gate": false, "gate_fail": false, "model_s": 297.0, "duration_s": 300.0,
                          "tokens": {"input": 120000, "cached": 90000, "output": 8000}, "timed_out": false}],
            "escalations": [{"n": 1, "from": "luna", "to": "sol:xhigh"}]}],
 "reviews": [{"run": "3f9a0c1d2e4b", "task": "reader", "n": 1, "kind": "primary", "alias": "opus", "spec": "opus",
              "repo_root": "/x/y",
              "verdict": "FAIL", "findings": FindingsSummary, "duration_s": 270.0, "tokens": {...},
              "agreement": null, "primary_alias": null}],
 "warnings": ["3f9a0c1d2e4b: tasks/x/attempts.tsv line 2: invalid attempt"],
 "recommended": {"profile": "balanced",
                 "source": "the benchmark loop, 2026-12-22; docs/bench-loop.md",
                 "dwarf": {"low": "haiku:xhigh", "medium": "sonnet:low", "high": "opus:low"}}}
```

- `tasks[]`: one per task (`solo` for a solo run). `repo` is the run's `repo` text and `repo_root` its
  grouping key, both as in RunSummary (the same for every row of a run). `explored` as Task's; `propensity` that of
  the newest `route.jsonl` decision, else `null`; `final_status` the task (or solo) status;
  `accepted` whether `accepted.by` is non-empty (`false` for a solo run). `escalations` is
  `escalations.tsv` as it is (`n` its attempt column, `from`/`to` specs).
- `attempts[]`, from `attempts.tsv` (`epoch n status infra spec`): a row with an infra class
  or status `INFRA` was refunded and is dropped; the last row of a number wins (a QA-only
  resume reuses it). `outcome`: `PASS`/`MERGED` `pass`, `FAIL` `fail`. `TIMEOUT`/`ERROR` with a
  primary qa execution of that attempt is `censored` with `reason` `reviewer_timeout`/
  `reviewer_error`; else `TIMEOUT` is a `fail` when the attempt's last dwarf execution exited 7
  or timed out, otherwise `censored`, `dwarf_*` (it exited non-zero) or `forge_*`. Any other
  status is `censored` with the status lowercased (`nochanges`, `interrupted`, ...), as
  `scripts/forge_dataset/export.py` labels them.
- `alias`/`spec`/`source`: the last dwarf execution's model (`execution`), else the fifth
  `attempts.tsv` column (`attempts.tsv`), else for attempt 1 only the `tasks.tsv` dwarf (a solo
  run's `dwarf.spec`/`dwarf.resolved`) (`plan`), else all `null`.
- `gate`: the attempt passed although its (last) primary review said FAIL. `gate_fail`: the attempt failed although that review said PASS (forge turned it into FAIL). `model_s`,
  `duration_s`, `tokens`, `timed_out`: that dwarf execution's `phases.model`, `duration_s`,
  `tokens`, `timed_out`, else `null`/`false`.
- `reviews[]`: every finished primary qa execution (`n` its attempt); every shadow whose
  `shadow.status` is `done` (`alias`/`spec` its execution's model, else `shadow.json`'s spec;
  `agreement` and `primary_alias` against the primary review of its attempt); every finished
  final review (`kind` `final`, `task` and `n` `null`, `verdict` `PASS`/`FAIL` else `null`,
  timing from its newest execution). Every review row also has `repo_root`, the run's (reviews have no
  `repo` of their own).
- Per run the facts are kept, keyed by its realpath, until its RunSummary's `updated`,
  `task_count`, `counts` or `final_review`, or its `repo_root`, changes (4,096 runs); a run with a `RUNNING` task is
  read again after 120 s. One computation runs at a time. Past 50,000 task rows the next run
  is left out and `truncated` is true. `warnings` (first 500) are prefixed by the run key.
- `recommended`: the balanced built-in's first `routing.dwarf` spec of each tier, read from
  `scripts/forge_decide/builtin_profiles.json` and cached for the life of the process (a later
  edit of that file is picked up by the next server). `profile` is `"balanced"`. `source` is
  that profile's `source` when it is a string, otherwise `""`. `dwarf` maps `low`, `medium`
  and `high` to that tier's first spec; a tier whose pool does not start with one is omitted.
  The whole value is `null` when the file cannot be read or no tier qualifies. The object
  above is what the shipped file answers today.

## Decomposition (subtasks of a split task)

A task of a plan can be split into subtasks, which are a plan dir of their own under the task
(`tasks/<id>/sub`), and a subtask can be split again. A sub-plan is **never listed** by
`/api/runs`: it belongs to its run. It is a run all the same: its key (`run_key` of its path)
answers every `/api/runs/<key>/…` endpoint, with `source` `sub`, so a subtask's detail, executions,
diffs and controls are those of a task of that run. The keys below are absent, not `null`, where
a plan records nothing, so older plans read exactly as before.

RunSummary (and RunDetail):

- `parent`: only on a sub-plan. `{"key", "task", "run_id", "path"}`: the run and the task it holds
  the subtasks of.
- `decomposition`: only on a plan with `decomposition.json`.
  `{"limits": {"depth", "children", "nodes", "frozen"}, "split", "subtasks", "statuses"}`. `limits`
  are the tree's (the root plan's, each default where it set none: 2, 6, 24), `frozen` once the
  plan has run. `split` counts this plan's tasks that have subtasks, `subtasks` the tasks of every
  sub-plan below it, and `statuses` is `[{"id": "d/a", "status", "title"}]` for those, in tree order.

RunDetail:

- `later`: only on a stage of a larger goal. `{"stages": [{"title", "goal"}], "stage", "first"}`:
  the stages its planner proposed after it (at most 10), which stage of its chain this plan is
  (`null` for the first), and `first`, `{"key", "path"}` of the chain's first plan, or `null`.

Task (in RunDetail `tasks` and in TaskDetail), only on a plan with `decomposition.json`:

```json
"decomposition": {
  "decision": "split", "reason": "two halves that can be reviewed apart", "by": "user", "at": 1760621000.0,
  "sub": {"key": "9d2c41aa07fe", "run_id": "20261016-153012-ab12--page", "path": "…/tasks/page/sub"},
  "merged": false, "waiting": ["docs FAIL"], "start": "keep", "kept": null,
  "nodes": [{"id": "page/markup", "parent": null, "run": "9d2c41aa07fe", "run_id": "20261016-153012-ab12--page",
             "task": "markup", "level": 1, "title": "Write the markup", "status": "MERGED", "difficulty": "low",
             "model": "sol:high", "qa": "opus", "decision": "atomic", "reason": null, "by": "default",
             "attempts": 1, "tokens": {"input": 1200, "cached": 900, "output": 300}, "has_diff": true}],
  "tasks": [{"id": "markup", "status": "MERGED", "…": "…"}], "scheduler": {"live": false, "…": "…"}
}
```

- `decision`: `atomic` (kept whole), `split` or `bounded` (a split a limit of the run refused; the
  task runs as one). `by`: `planner`, `user`, `auto` (`run --auto-split`) or `default` (nobody
  decided). `reason` and `at` may be `null`.
- `sub`: the sub-plan as a run, or `null` for a task that is not split. `merged`: its subtasks'
  work is on the task's branch. `waiting`: the subtasks the task waits for, each with the status it
  had when the task began to wait. `start`: `keep` or `fresh`; `kept`: the commit `fresh` set aside,
  else `null`.
- `tasks` and `scheduler`: only on a split task. Its subtasks, each a whole Task as in RunDetail
  `tasks` (`needs_input`, `stopped`, `trail`, `executions`…, and its own `decomposition` where it is
  split again), and the `scheduler` of the sub-plan's run. They are what the sub-plan's own
  RunDetail says, so one answer tells everything about a run and what its subtasks ask.
- `nodes`: every subtask below the task, through every level, in tree order (at most 600; past it
  the detail's `truncated` names `decomposition`). `id` is the path from the task
  (`page/markup/one`), `parent` the node above (`null` for a direct subtask), `run` the key of the
  sub-plan the node is a task of and `task` its id there: its detail is
  `/api/runs/<run>/tasks/<task>` and its diff `/api/runs/<run>/tasks/<task>/diff`. `tokens` sums
  the node's executions, or is `null`; forge records tokens, not a price. `has_diff` says its
  `changes.diff` is there and not empty.

## Export (`forge_ui/export.py`)

`GET /api/runs/<key>/export` answers one self-contained HTML file named
`forge-run-<run_id>.html` (the run id with anything but `[A-Za-z0-9._-]` made `-`).

- It holds `style.css` (with the labels' face, `D-DINCondensed-Bold.woff2`, inlined as a `data:`
  URL) and the classic scripts the run view uses (`theme.js icons.js datatable.js shell.js
  runmodel.js cloudmodel.js graph.js gantt.js verifyview.js checksview.js briefview.js groupsview.js
  findingsactions.js triageview.js skillsinfo.js panel.js diffview.js convo.js files.js map3d.js search.js app.js`), inline; the import map; a `<script type="application/json" id="forge-snapshot">` with
  `{meta, api}`; and a `<script type="text/plain" id="forge-stage">` holding `iso.js`,
  `cloud3d.js`, `findings3d.js`, `stagectl.js` and `scene3d.js` bundled into one module (each
  module in its own scope, relative imports bound to the earlier ones' exports, `createStage`
  exported), which `map3d.js` imports from a `blob:` URL.
- `api` maps each path the page requests to that endpoint's response as the server would answer
  it (server.api_get): `/api/runs` (this run only), the RunDetail, every TaskDetail, every
  Group detail, every ExecutionDetail the RunDetail or a Group names, every FinalReviewDetail, Files and RunFindings. A script named above whose file is not in `forge_ui/static/` yet is left out,
  so `groupsview.js` can be listed before the group page adds it. With `texts=1` also every diff the page can open (each task's diff and its `sources`,
  each final review's), every `dwarf` and `qa` ExecutionTranscript (at most 2 MB each)
  and ExecutionChecks, every TaskChecks, the RunEnvironment,
  and the VerificationLog tail of `verification.log`, of each lane's log and of each lane run's log
  (under their tail paths; line ranges are not stored, so the page shows the tail).
- `texts=0` (the default) nulls these keys wherever they hold a string, list or object: `prompt
  last request log_tail dwarf_tail qa_tail qa_last qa_input tasks_summary known_issues texts text
  planning_last approach retry_findings needs_input dwarf_input error last_line message excerpt tail lines call split detail`.
  Under each brief `questions` or `parked` entry it also nulls `why`, `options`, `default` and `answer`
  (`scope`, `state`, `id`, `must_answer` and `possibly_stale` stay; a late answer's `text` is in the list above).
  Under a TaskDetail's `answers` it nulls `question` and `answer`.
  Under each group, on RunDetail `groups` and on `GET …/groups/<gid>`, it nulls `goal`, `decision` and `asks`
  (the planner's line, and the first line and the findings of `decision.md`). The run's own `goal` stays, and so does a
  group's `title`. A task's `decision` object stays, with its `text` nulled by the list above.
  It stores no diff, no transcript, no checks and no environment problems (a command is a text). A finding keeps its `summary`, a failing test its `name`.
- `paths=0` (the default) makes every string that is a whole absolute path (but `/api/…`, `url`s
  and `command`s) its last component, and replaces the run dir, the repo and the home dir inside other
  strings with their last component (`~` for home).
- At most 1 MB of JSON per diff and 25 MB in all; what did not fit is listed in `meta.omitted`
  (`path`, `bytes`, `why`). `meta`: `format` `forge-ui-export`, `version` 1, `app`, `key`,
  `generated`, `texts`, `paths`, `omitted`.
- The page's `<meta http-equiv="Content-Security-Policy">`: `default-src 'none'; script-src
  <sha256 of the import map and each inline script> blob: https://cdn.jsdelivr.net/npm/three@0.160.0/;
  style-src <sha256 of the style>; img-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none';
  form-action 'none'; object-src 'none'`. Inside a script, `</script` and `<!--` are escaped; the
  JSON escapes `<`, `>` and `&`.
- The write token (below) is never in an export: the file has no controls.
- Which chat started the run (`origin`) is never in an export, and nothing of the chat is, whatever is chosen.
- In the page, `app.js` reads the snapshot instead of the network, never polls, shows only the
  exported run (any other route goes to it) and a banner with the export's date and what it left
  out; the cloud, the leaderboard and notifications are not there.

## Controls (write endpoints)

forge-ui changes a run only by calling the forge CLI. The server holds no code that writes a run
dir, a repo or config; a write route builds an argv, runs it, and answers with what the CLI said.
`forge_ui/control.py` holds the route table (`ROUTES`: method, path pattern, handler), the body
validation, the call and the exit-code mapping; `server.py` does the authentication and gives
each authenticated POST to the table, so a new write route is one entry in it.

**The call.** `[<forge root>/forge, ...]`, an argv list with no shell, in a process
group of its own. `stdin` is closed, except for a profile create or edit (the profile object) and a
brief answer (the answer text), both via `--file -`, and a task answer (its text, via `--answer-file -`). `<forge root>` is two directories above `forge_ui/` and can be replaced as
`forge_ui.server.forge_cli`. A call that outlives its timeout (60 s) gets SIGTERM for its whole
group, SIGKILL 5 s later if anything is left, and is reaped, all before the run's lock is
released; the answer is `504 {"error": "timeout", "detail": "the operation may have partly
completed; reload to see the current state"}`.

**Runs are named by key.** The path holds the 12-hex run key; the server finds
the run dir with `Catalog.locate(key)`. A brief answer's path also names the task id and the question
id. A body field never names a path, and a field the route does not know is a `400`.

**Authentication.** Each server process makes a random token (`secrets.token_urlsafe(32)`). `GET /`
(and `/index.html`) carries it as `<meta name="forge-ui-token" content="...">` as the first element
of `<head>`; the page script reads it and sends it back. The page's CSP is unchanged (its hash
covers only the import map). Every POST must pass all of these, checked in this order, or it is
refused before any route or CLI runs:

| Check | Refusal |
|---|---|
| `Host` is `127.0.0.1` or `localhost` (any port) | `403 {"error": "forbidden"}` |
| server is not read-only | `405` (below) |
| `X-Forge-UI-Token` equals the token (`hmac.compare_digest`) | `403` |
| `Content-Type` is `application/json` (parameters allowed) | `400` |
| `Origin`, when sent, is exactly `http://` + the `Host` header | `403` |
| `Content-Length` present, a number, no `Transfer-Encoding` | `400` |
| the body is at most 64 KiB | `413 {"error": "payload too large"}` |
| the body is UTF-8 JSON and an object | `400 {"error": "bad request"}` |

No response carries `Access-Control-*` headers and `OPTIONS` is a `405` (`Allow` lists the methods
the path takes), so a page on another origin can neither preflight nor read an answer. The token is
not in `/export`, in a log line or in any JSON response.

**Read-only mode.** `python3 -m forge_ui --read-only`, or `FORGE_UI_READONLY=1` (also `true`, `yes`,
`on`). Every POST (after the Host check) is `405 {"error": "method not allowed"}` with
`Allow: GET, HEAD`, the page has no token, and `/api/health` says `"controls": false`
(`true` otherwise). Reads, `GET .../controls` included, still work. `forge ui open` passes the mode
to the server it starts, records it in `server.json` (`read_only`) and never reuses a running server
of the other mode: it replaces it as it does one running other code. `forge ui status` shows the
mode (`read_only` in its JSON).

**The CLIs' configuration.** The server `forge ui open` starts runs without any `FORGE_*` variable
of the shell it was started from. The CLIs it calls, for reads and writes alike, still need the forge configuration, so
`open` hands them these, as that shell has them (an empty value counts as unset; a relative
`FORGE_REGISTRY` or `FORGE_DATA_HOME` is made absolute against the shell's directory, except that a
`FORGE_DATA_HOME` starting with `~` is kept as given, because its reader expands the `~`; a
`FORGE_REGISTRY` starting with `~` is not expanded by anything, so it is made absolute like any other
relative path):
`FORGE_REGISTRY`, `FORGE_DATA_HOME`, `FORGE_DATASET`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME` and
`XDG_STATE_HOME` (`control.CLI_ENV_NAMES`). It writes them to `cli-env.json` (mode `0600`) in its
state dir, the server loads that file once when it starts (`_serve --cli-env FILE`) and every CLI
call gets them on top of the server's own environment; the server's environment itself is not
changed. No other variable is passed, and none of these is a secret. `server.json` records them as
`cli_env`. A server started by hand (`python3 -m forge_ui`) passes its own environment unchanged.

`open` never reuses a server whose recorded `cli_env` differs from the current shell's. For a
server that takes writes it names each variable that differs and both values, says to run
`forge ui stop` and then open again, exits `5`, prints no link and leaves the server running (it may
be in the middle of another shell's write). A read-only server (`FORGE_UI_READONLY=1`, asked for
again in the same mode) has no write to cut off, so it is replaced, as is one running other code, in
the other mode or reading another registry directory: the new one gets the current shell's
configuration, `open` prints the link and exits `0`. Read-only servers still run CLIs for their GET
routes, so their configuration matters too.

**Serialization.** One write per run key at a time. A second write to a run whose write is still
running is `409 {"error": "busy"}`, without reaching the CLI; other runs are not held up.

**Errors.** For a CLI that exits non-zero the answer is `{"error", "detail", "result"?}`: `detail`
is the last line of its stderr (at most 300 characters; the rest of stderr is not echoed), except for
a refusal (exit 3): forge's own message, kept whole (its non-blank lines, joined by `\n`, at most 2000
characters), since it names what was refused and why, then what to run instead. `result` is the
object its stdout holds, when that parses as one.

| CLI exit | Status | `error` |
|---|---|---|
| 0 | `200` | the CLI's stdout JSON object, as it is |
| 2 (invalid input) | `400` | `invalid` |
| 3 (refused: not live, MERGED, a plan made with Fractal, a pin that fails doctor, the control lock busy) | `409` | `refused` |
| 4 (a failure the CLI reported) | `500` | `failed` |
| anything else, a signal, a missing CLI, or a 0 with no JSON object | `502` | `bad gateway` |
| timeout | `504` | `timeout` |

A brief answer is the exception to the exit-0 row: its CLI prints text, and exit 0 (including a late
answer's notice) is `200 {"exit": 0, "output": "<stdout>"}` rather than `502` for a missing JSON object.
A non-zero exit uses the row above and also carries `exit` and `output`.

For the controls routes, unknown run keys, solo runs (they have no controls) and runs the
catalog does not hold are `404 {"error": "not found"}`. The issues, dismiss, delete, config and
profile routes below accept plan and solo runs alike (`forge issues` and `forge runs rm` take both);
for them only unknown keys and runs the catalog does not hold are `404`. Every write that reaches a route logs
`forge-ui: control <route> <run key> -> <status>` unless the server runs with `--quiet`.

### `GET /api/runs/<key>/controls`

`forge control show <plan dir> --json`: `200` with its object (`plan`, `run_id`, `live`, `removed` (`"Fractal"` for a plan made with it, else `null`),
`decomposition` (`{limits: {depth, children, nodes, frozen}, nodes: [{id, plan, task, level, status, title, decision, reason, by, …}]}`, every node of the tree in order),
`run` (the plan-wide controls; `qa_threshold` is the effective level and `qa_threshold_source` is `set` or `default`), `tasks` (per task: `status`, `difficulty` (`low`, `medium`, `high` or `null`), `dwarf`, `qa`, `qa_threshold`,
`retry_budget`, `retries_used`, `pin`, `escalation_stop`, `escalation_next`), `log`, `tiers` (per
difficulty `low`/`medium`/`high`: `tasks`, `pending` (not started yet) and the `dwarf` and `qa` specs those
pending tasks use, subtasks counted at every level, and `agents`: `{dwarf: [names], qa: [names]}`, `none` for a task without one), `models`
({spec: "gpt-6.2-sol on codex"} for every spec the tasks name), `agents` (the plan's agents, #239: `null` for a
plan without `agents.json`, else `{roles: {dwarf: {any?, low?, medium?, high?}, qa: {...}}, agents: {name: {mode,
fallback, roles, level, description, skills}}, tasks: {id: {dwarf: {agent, from, forced, blocked, kept?}, qa: {...},
skills: [lines]}}}`, as TaskDetail `agents`; `-` in `roles` is no agent, and `kept` is the key in `agents`, such as `api/ui`,
of a task whose repository calls another agent so than the run's first one that has the name does) and
`registry` ({alias: [[harness, model], ...]}, the first row the alias's default), from which the page
resolves a spec typed in a picker before it is applied). No token
is needed to read it. Of `run` the page also reads `max_parallel` (1–64 or `null`), `infra_backoff`
(the shape, `exp:60` when unset), `escalate_effort` (`on`/`off`), `drained` and `stopping`
(`graceful`, `now` or `null`) while live, and `infra_paused` while live: one
`{scope, class, harness, model, tasks, cycle, until, exhausted}` per paused scope (`scope` is
`all`, `harness:<h>` or `model:<h>/<m>`; `until` an epoch, `exhausted` true once its retries are
spent). `log` is the newest `control.log` lines first, those of the sub-plans among them: there a subtask is
named by its path (`"task": "cart/cart-code"`), and a line about a whole sub-plan has the path of the task that was
split. A scheduler's answer to a queued request is a line with `actor: "scheduler"`, the request's `request` id, `outcome` (`applied` or
`refused`) and `reason`.

### `POST /api/runs/<key>/controls`

One of these bodies. Every string is non-empty, at most 256 characters, has no control character
and does not start with `-`; `400 {"error": "invalid", "detail": ...}` otherwise, and for a wrong
shape or type, before the CLI is called. Whether a key exists, a value is in range, a task is
known or a spec runs is for the CLI to say (its `400` or `409` comes back as above).

| Body | CLI call (after `forge`) |
|---|---|
| `{"action": "set", "key": "qa-threshold", "value": "P2"}` (`default` at run level removes the setting, `none` is P3; for a task `inherit` drops the override) | `control set <dir> qa-threshold P2 --actor ui --json` |
| `{"action": "set", "key": "retry-budget", "value": "inherit", "task": "reader"}` | `control set <dir> retry-budget inherit --task reader --actor ui --json` |
| `{"action": "set", "key": "summaries", "value": "on"}` (or `off`) | `control set <dir> summaries on --actor ui --json` |
| `{"action": "set", "key": "summaries-model", "value": "haiku:low"}` (or `default`) | `control set <dir> summaries-model haiku:low --actor ui --json` |
| `{"action": "set", "key": "summaries", "value": "inherit", "task": "reader"}` (`on` or `off` with `task` too) | `control set <dir> summaries inherit --task reader --actor ui --json` |
| `{"action": "pin", "task": "graph", "spec": "sol:high:codex"}` | `control pin <dir> graph sol:high:codex --actor ui --json` |
| `{"action": "unpin", "task": "graph"}` | `control unpin <dir> graph --actor ui --json` |
| `{"action": "models", "tier": "low", "dwarf": "haiku:xhigh,sonnet", "qa": "opus"}` (`dwarf`, `qa` or both; each one spec or a comma-separated pool) | `control models <dir> low --dwarf haiku:xhigh,sonnet --qa opus --actor ui --json` |
| `{"action": "drain"}` | `control drain <dir> --actor ui --json` |
| `{"action": "resume"}` | `control resume <dir> --actor ui --json` |
| `{"action": "stop"}` (or `"now": false`) | `control stop <dir> --actor ui --json` |
| `{"action": "stop", "now": true}` | `control stop <dir> --now --actor ui --json` |
| `{"action": "retry", "task": "graph"}` | `control retry <dir> graph --actor ui --json` |
| `{"action": "retry", "task": "graph", "dwarf": "sol:high:codex"}` | `control retry <dir> graph --dwarf sol:high:codex --actor ui --json` |
| `{"action": "agent", "task": "graph", "agent": "ui", "role": "qa"}` (`agent` a name, `none` or `inherit`; `role` `dwarf`, the default, or `qa`) | `control agent <dir> graph ui --role qa --actor ui --json` |
| `{"action": "agents", "tier": "low", "dwarf": "ui", "qa": "none"}` (`dwarf`, `qa` or both: a name, `none` or `inherit`) | `control agents <dir> low --dwarf ui --qa none --actor ui --json` |
| `{"action": "skills", "task": "graph", "force": ["pdf"], "drop": ["lint"], "block": ["docx"], "role": "dwarf"}` (each list at most 32 names: a name, `plugin:name` or `name#id`; `clear: true` drops the role's lines first) | `control skills <dir> graph +pdf =lint --block=docx --role dwarf --actor ui --json` |

`value` is always a string. `task` is optional on `set`, and only for the keys the CLI allows it
for; the page sets `max-parallel`, `infra-backoff` (`none` drops it) and `escalate-effort`
(`on`/`off`) plan-wide. `summaries` takes `on` or `off`, for the run or with a `task`, and `inherit` only with a `task`; `on`
for a finished run makes the CLI start `forge summarize` (detached), which the route does not wait for. `now` is a boolean. `add` is not exposed: a row is added to `tasks.tsv` by
hand, so its CLI is the place to queue it. A success is
`200 {"ok": true, "changed": {...}, "applies": "...", "controls": {...}}`, where `controls` is the
`GET` object after the change; `drain`, `resume` and `stop` answer the same way and are refused
(`409`) when no scheduler is live. A `retry` only queues: `200 {"queued": true, "request": "<id>"}`.
Its refusals before queueing (not live, a MERGED task, a spec that fails doctor) are the CLI's
`409`/`400`; the scheduler applies or refuses it later, in the `log` line with that `request` id.
A `models` change answers like `set`, plus `tasks` (each changed task with its `dwarf` and `qa` as
`[before, after]`), `kept` ({task: status} of the tier's tasks that had already started and keep their
model) and `models` (the label of each spec given). An `agents` change answers the same way (`tasks` with each role's agent
as `[before, after]`, `tasks` empty when none needed a change) and logs one line only when a task changed. `agent`
and `skills` answer like `set` and apply at the task's next attempt; the CLI checks the agent (and freezes it into
`agents.json`) or a forced skill against the catalogue first, and refuses a MERGED task.

### `POST /api/runs/<key>/tasks/<id>/brief/<qid>`

Record one answer to a brief question. Body: `{"answer": "<text>"}`. `<id>` matches
`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$` (a task id safe to pass as one argv). `<qid>` must match
`^q[0-9]+$`; a path whose question segment does not is `400`, and the CLI is not called. `answer` is a
string of 1 to 4096 characters with no NUL. A value that cannot be encoded as UTF-8 is refused too.
Any other field, a missing or empty answer, or one longer than 4096 characters is
`400 {"error": "invalid", "detail": ...}` before the CLI runs.

Runs `brief answer <plan dir> <id> <qid> --file - --actor ui`, with the answer as UTF-8 on stdin.
Under the run's write lock (`409 {"error": "busy"}`). A solo run or an unknown key is `404`.
Timeout 60 s. Read-only mode refuses it with every other write (`405`).

The CLI prints text and exits 0, including when the answer is late (the task had already started):
that prints a notice and still exits 0, so the page can show it. The success body is
`200 {"exit": 0, "output": "<stdout>"}`. A non-zero exit uses the mapping above (`2` is `400`
`invalid`, `3` is `409` `refused`) and the body also has `exit` (the CLI's code) and `output`
(stdout). `detail` is stderr, as for every other write.

### `GET /api/runs/<key>/issues`

`forge issues <dir> --json [flags]`: the findings the run left open. Query (all optional, an
unknown or repeated parameter is a `400`): `scope=run|repo` (`repo` adds `--all-runs`),
`offline=0|1` (`--offline`), `plausible=0|1` (`--include-plausible`), `dismissed=0|1`
(`--include-dismissed`), `only=fp,fp` (`--only`; one to 25 fingerprints, each `^[0-9a-f]{12}$`).
`200` with the CLI's object (`findings`, ...). **Never cached**: every request is one CLI call; the
page asks for an `offline=1` listing first for speed and then for the full one. It takes no lock (a
busy CLI is its own exit 3, `409`). No token is needed. Plan and solo runs. Timeout 120 s.

### `POST /api/runs/<key>/issues`

File issues for findings. Body: `{"scope": "run"|"repo" (default run), "fingerprints": [1 to 25 of
^[0-9a-f]{12}$], "include_plausible": bool, "labels": [at most 5 texts of 1 to 50 characters, no
control character, not starting with "-"]}`; any other field is a `400`. Runs `issues <dir> --only
<fps> --max-issues <number of fps> --apply --json` plus `--all-runs`, `--include-plausible` and one
`--label` per label. `200` with the CLI's object. Under the run's write lock (`409 busy`). Timeout
300 s.

### `POST /api/runs/<key>/issues/dismiss`

Body: `{"fingerprints": [1 to 25], "reason"?: text of at most 500 characters without control characters (newline and tab are allowed), "undo"?: bool}`. Runs
`issues <dir> --json --dismiss <fps> [--reason R]`, or `--undismiss <fps>` when `undo` is true
(a reason with `undo` is a `400`). Under the run's write lock. Timeout 60 s.

### `POST /api/runs/<key>/delete`

Body: `{"dry_run": bool (false), "archive": bool (true), "worktrees": bool (false), "branches": bool
(false)}`. Runs `runs rm <dir> --json` with `--dry-run` or `--yes`, plus `--no-archive` when
`archive` is false, `--worktrees`, `--branches`. `200` with the CLI's object. The CLI prints its
JSON on failure too, so a non-zero exit answers with that object as `result` (its `steps` show what
completed): exit 2 `400`, exit 3 (busy or the run is active) `409`, exit 4 (failed during
deletion) `500`. Deletion holds the run's write lock and a server-wide lock on the run's real
directory (`409 busy` when either is held). The run key is looked up again under the lock, and
once the directory is gone every later request for that key is `404`. Timeout 900 s.

### `POST /api/worktrees/remove`

Body: `{"paths": [string, 1 to 200], "branches": bool (false), "dry_run": bool (false)}`. Every path
is absolute, has no control characters and is a row of `GET /api/worktrees`: the cached rows are
checked and, when a path is missing, read once again. A path that is not listed is `400`. Runs
`worktrees rm <paths…> [--branches] [--dry-run] --json --actor ui` and answers with its object
(`ok`, `dry_run`, `rows: [{path, action, status, reason}]`, status `removed`, `skipped`, `failed` or
`would-remove`). Exit 4 (a row failed) is a `200` with `ok: false` and the rows, so the page can say
which row failed; exit 2 `400`, exit 3 `409`. A server-wide lock (`409 {"error": "busy"}`) covers
the call; timeout 900 s. After a real removal (not `dry_run`) the worktrees and storage caches are
dropped, so the next `GET` reads again. Refused under `--read-only` (`405`) and without the token.

### `POST /api/projects/<id>/memories/forget`

Body: `{"keys": [string "category:key", 1 to 200], "dry_run": bool (false), "path": string}`. The
project is `<id>` of `GET /api/projects` (`404` when unknown). Without `path` the call runs in every
checkout of the project that exists; `path` must be one of them (`400` otherwise). Runs `memory
forget <checkout> <keys…> [--dry-run] --json --actor ui` once per checkout and answers `200
{"ok", "dry_run", "checkouts": [{"path", "result"}]}`, `result` being that CLI's object. A checkout
whose call failed has `result: null` plus `status` and `error` (the mapped answer), and `ok` is
false; when every checkout failed the first failure is the answer. A project with no existing
checkout is `409`. A server-wide lock (`409 busy`); timeout 60 s per checkout. A real forget drops
the project screen's memory answers. Refused under `--read-only` and without the token.

### `POST /api/projects/<id>/memories/add` and `/memories/edit`

The project is `<id>` of `GET /api/projects` (`404` when unknown). Without `path` the call runs in every
checkout of the project that exists; `path` must be one of them (`400` otherwise). A project with no
existing checkout is `409`.

`add` body: `{"path": string, "category": "verify"|"trap"|"finding", "text": string, "paths": [string]}`.
`text` is one line of 1 to 300 characters with no control character. `paths` is at most 20 relative
paths (no `..`, no comma, no `[` or `]`, each at most 300 characters); omit it or pass `[]` for none.
Runs `memory add <checkout> --category C --text T [--path P]… --actor ui --json` once per checkout.

`edit` body: `{"path": string, "key": "category:key", "text": string}`, the same text rule. Runs
`memory edit <checkout> <key> --text T --actor ui --json` once per checkout. The route takes no
`paths` field.

Both answer `200 {"ok", "checkouts": [{"path", "result"}]}`, `result` being that CLI's object. A
checkout whose call failed has `result: null` plus `status` and `error`, and `ok` is false; when
every checkout failed the first failure is the answer. A server-wide lock (`409 busy`); timeout 60 s
per checkout. The project screen's memory answers are dropped after the calls. Refused under
`--read-only` and without the token.

### `POST /api/projects/<id>/findings/<op>`

`<op>` is `fix`, `dismiss`, `reopen`, `to-file`, `dup`, `tag`, `note` or `edit`. The project is `<id>`
of `GET /api/projects` (`404` when unknown, or when it has no root). Runs `findings <op> <root> … --actor
ui --json`. `dup`, `note` and `edit` take exactly one fingerprint; the others take 1 to 200, and a
repeated fingerprint is one finding. Every fingerprint is 12 lowercase hex characters. `200` with the
CLI's object (`ok`, `op`, `changed`, `unchanged`). Exit 2 is `400`, exit 3 is `409` with the CLI's
message. A server-wide findings lock (`409 {"error": "busy"}`); timeout 60 s. A successful call drops
the project screen's findings listings and its run cache. Refused under `--read-only` and without the
token. Unknown fields are `400`.

| `<op>` | Body | What the CLI receives |
| --- | --- | --- |
| `fix` | `{fps, commit?, reason?}`. At least one of `commit` (7 to 64 lowercase hex) and `reason` (at most 500 characters, no NUL) | `--commit`, `--reason` |
| `dismiss` | `{fps, reason}` (`reason` required, same limit) | `--reason` |
| `reopen` | `{fps}` | the fingerprints only |
| `to-file` | `{fps, title?, body?}`. `title` at most 200 characters, no NUL. `body` at most 20000 characters, written to a private file | `--title`, `--body-file` |
| `dup` | `{fps: [one], of}` (`of` is 12 lowercase hex) | `--of` |
| `tag` | `{fps, tags, remove?}`. `tags` is 1 to 8 values matching `^[a-z][a-z0-9-]{0,23}$`. `remove` true selects `--remove`, otherwise `--add` | `-- TAG… --add` or `-- TAG… --remove` |
| `note` | `{fps: [one], text}` (`text` at most 2000 characters, no NUL; empty clears the note) | the text as the positional argument |
| `edit` | `{fps: [one], severity?, text?}`. At least one. `severity` is `P0`, `P1`, `P2` or `P3`. `text` at most 4000 characters, written to a private file | `--severity`, `--text-file` |

### `POST /api/projects/<id>/triage`, `GET /api/projects/<id>/triage`, apply and reject

The repository is the project's root when that directory exists, otherwise the first checkout that
still exists. An unknown project is `404 {"error": "not found"}`; a project with no directory left
on this machine is `404 {"error": "no checkout"}`.

`POST /api/projects/<id>/triage` body: `{"spec": string, "max_findings": int}`. `spec` is 1 to 120
characters of letters, digits and `. _ : / @ + -`. `max_findings`, when present, is an integer from
1 to 2000. Runs `findings triage <repo> --spec S [--max-findings N] --detach --actor ui --json` and
answers `200` with the CLI's object (`triage`, `state`). `--detach` returns at once; this is the one
route whose CLI starts a model. Exit 3 is `409` with the CLI's message. It does not take the findings
lock. Timeout 60 s. Refused under `--read-only` and without the token.

`GET /api/projects/<id>/triage[?n=N]` runs `findings triage-status <repo> [N] --json` and `findings
proposals <repo> [N] --json` on every request, with no cache. `N` is 1 to 9 digits. No triage yet
(the status command exits 3 with that message) is `200 {"state": null, "proposals": null}`. A triage
with no proposals yet, one that runs or that failed, still returns its state, with the `proposals` of
the last of the five triages before it that has some, so what is still to decide does not go away:
`proposals.triage` says which triage they are of, and that is the `<n>` to decide them with. With `n`
it is that triage alone, and `proposals` is null when it has none. An approved `plan` proposal carries
`run`, the key its `plan_dir` has in the list of runs. Any other query parameter
is `400`. Read-only servers answer this GET. Timeout 60 s per CLI call.

`POST …/triage/<n>/<pid>/apply` body: `{"hash": string, "plan_dir": string}`. `<n>` is 1 to 9 digits,
`<pid>` matches `^p[0-9]{1,4}$`, and `hash` is 12 lowercase hex characters (the proposal's hash; a
mismatch is the CLI's refusal). `plan_dir`, when present, is an absolute path. Runs `findings apply
<repo> N PID --approve HASH [--plan-dir D] --actor ui --json`. `200` with the CLI's object. For a
`plan` proposal that object carries `plan_dir` and `next` (`bash scripts/forge-parallel.sh plan DIR
--repo CHECKOUT`); nothing is dispatched. An `issue` proposal only marks findings `to-file` with the
draft.

`POST …/triage/<n>/<pid>/reject` body: `{"reason": string}`. `reason`, when present, is at most 500
characters (newline and tab allowed; blank is omitted). Runs `findings reject <repo> N PID [--reason
T] --actor ui --json`.

Apply and reject hold the server-wide findings lock (`409 {"error": "busy"}`). Exit 2 is `400`, exit
3 is `409` with the CLI's message. A successful call drops the project screen's findings listings and
its run cache. Timeout 60 s. Refused under `--read-only` and without the token.

### `GET /api/specs/check?spec=S`

Runs `bash scripts/forge-dispatch.sh doctor --spec S --role side` and answers `200 {"ok": true,
"resolved": {key: value}}` from the doctor's `key=value` lines, or `200 {"ok": false, "error"}` when
the doctor refuses. The check finished either way; no model is called. `spec` is required and uses
the same 1-to-120-character check as triage start: a spec that fails it is `400` and the doctor is
not run. A literal `+` in the query is a plus. Any other query parameter is `400`. Read-only servers
answer this GET. Timeout 60 s.

### `POST /api/storage/compact`

Body: `{"run": "<12-hex run key>"}` or `{"all": true}` (exactly one), and `"dry_run": bool (false)`.
Runs `runs compact <run dir> --logs --json [--dry-run]`, or `runs compact --all --logs --json
[--dry-run]`, and answers with its object (`ok`, `dry_run`, `bytes_freed`, `runs`). An unknown run
key is `404`. Exit 2 `400`; exit 3 (the named run is active) `409` with the CLI's message; exit 4
`500`. A server-wide lock (`409 {"error": "busy"}`); timeout 900 s. A real compaction marks the
`GET /api/storage` answer stale, so the next read measures again. Refused under `--read-only` and
without the token.

### `POST /api/runs/<key>/tasks/<id>/answer`

Body: `{"text": string}`, 1 to 8000 characters after stripping, no NUL; `<id>` is a task id as for
the brief route. The run must be a plan (`404` otherwise). Always runs `control retry <plan> <id>
--answer-file - --actor ui --json` with the stripped text on stdin: forge queues the answer for a
live scheduler and prepares the retry itself when none runs. The answer is `200 {"live": bool,
"result": <the CLI's object>}`, where `live` says whether `scheduler.live` named a live process (as
RunDetail's `scheduler.live`) and `result` is `{"queued": true, "request"}` or `{"queued": false,
"prepared": true}`. Exit 3 (the task is not `NEEDS_INPUT`) is `409` with the CLI's message. Holds
the run's write lock (`409 busy`); timeout 60 s. Refused under `--read-only` and without the token.

### `POST /api/runs/<key>/tasks/<id>/steer`

Body: `{"text": string, "now"?: boolean}`, checked as for `/answer`. The run must be a plan (`404`
otherwise). Runs `control steer <plan> <id> --file - --actor ui --json` with the stripped text on
stdin, plus `--now` when `now` is true; the answer is `200` with the CLI's object, `{"ok": true,
"queued": true, "task", "waiting", "live", "chars"}`, or with `now` `{"ok": true, "queued": false,
"sent": true, "task", "attempt", "waiting", "live": true, "chars"}`. Exit 3 (a MERGED task, 20
messages already waiting, or with `now` no implementer running live) is `409` with the CLI's message. Nothing is
started: the task's next implementer attempt gets the message (#134). Holds the run's write lock
(`409 busy`); timeout 60 s. Refused under `--read-only` and without the token.

### `GET /api/models/reviewers`

Runs `dataset reviewers --json` and answers with its object: `horizon_days`, `min_landed`,
`survives_at`, `reviewers` (per reviewer alias: `landed`, `reverted`, `rewritten`,
`did_not_hold`, `enough`, and `rate` and `ci` only when `enough`, else `null` with a `note`),
`unattributed`, `skipped` and `other_horizons`. Any query parameter is a `400`. Not cached: every
request runs the CLI, and the page asks once per change of `/api/models`. Advisory: it feeds the
Reviewers table's Did not hold column and nothing else. Timeout 60 s.

### `GET /api/projects` and `/api/projects/<id>[/findings|/memories]`

The Projects screen (`forge_ui/projects.py`). Read-only, so they answer in `--read-only` mode too, and
none of them calls `gh`. A project is one repository root as `repos.py` resolves it; `<id>` is the run
cloud's (cloudmodel.js `hashId`: FNV-1a over the root's UTF-16 code units, 8 hex digits).

The list is `{projects: [ProjectRow]}`. A run's findings are read once and kept, and the first time that takes
seconds when there are hundreds of runs, so the list does not wait for it longer than 0.3 s: `counting: true` says
that some are still being read, `open_findings` is null for the projects that have such runs, and the same request a
moment later has them.

```
ProjectRow = {id, name, root, exists, runs, live, last, path_only (runs tied by path only), checkouts,
              memory_lines (lines of <root>/.forge/memory.md, null when absent),
              open_findings (rows the record and the review rules call open or to-file; this list does not
              ask GitHub, so a filed or swept finding can still be counted; null while they are being counted)}
Project = {id, name, root, exists, live, last, path_only, memory_off_runs,
           checkouts: [{path, exists, branch (the one it is on now, null on a detached HEAD; that of its runs when the
                        checkout is gone), runs, root}], runs: [RunSummary + identity_source, dataset_uid, no_memory]}
ProjectFindings = {id, rows: [Finding], notes: [text], runs, dataset_runs, computed, available,
                   issues_online (true when that listing was the online one and asked GitHub: false for a repository with no GitHub remote), issues_read_at (unix time the listing was read, or null),
                   repo (the `owner/name` on GitHub that an issue would go to: "" when it has none, null when `forge issues` could not be read)}
Finding = {source: run|dataset, run (key or null), run_id, task, final_review (its dir name, 'final' from the
           dataset), attempt, kind: primary|shadow|final, reviewer, verdict, at, id, severity, confidence, location,
           summary, text, fp (forge issues' key, null when it cannot parse the line), record_fp (the finding
           record's 12-hex key, or null when the row cannot be keyed), record (that record entry, or null),
           tags (the entry's tags, or the default for the path when none are stored), draft (the to-file
           draft, or null), count, occurrences: [{run, run_id, task, attempt, kind, reviewer, at, href}],
           status, fileable (`forge issues` can file it: open, and a finished review of a run that is still here found
           it), origin, filed ({url, state} of the issue on GitHub that it became, or null),
           href (the diff at the finding)}
ProjectMemories = {id, sources: [{path, root, branch, ok, ledger, memory, rebuilt_differs, max_lines}], differs,
                   learnings: [{category, key, text, count, states: {source path: state}, rows, last, dataset_only}],
                   notes, memory_off_runs, runs, computed}
```

Findings come from every review of every run dir (parsed by forge-contract.py through `findings.py`), and
from `dataset history --json` for runs whose dir is gone (their base commit ties a run whose checkout is
gone to the project, as `repos.py` does). Repeats within a task collapse by `forge issues`' own key; a
line it cannot parse is its own row. `status` is `forge_findings.status.effective`: the record when it is
`duplicate`, `dismissed`, `fixed`, `filed` or `to-file`; otherwise the `forge issues` entry (filed and
`CLOSED` is `fixed`, any other filed issue is `filed`, and, unless the record reopened it, swept is
`swept` and an old dismissal is `dismissed`); otherwise the review row (`shadow`, `unlabelled` when the
confidence is `UNSTATED`, `superseded` when a later review of the same task or a later final review
passed); otherwise `open`. Only `open` and `to-file` count as open. `tags` are the record's tags when it
has any, otherwise the default for the file (`tests`, `docs`, `infra`, `ui` or `backend`; no path gives
none). `draft` is the record entry's draft, or null. The issues listing is `issues <path> --json
--all-runs --include-plausible --include-dismissed`, asked of the repository root first and then of up
to three of its run dirs: online (no `--offline`, so GitHub can say an issue is closed), and with
`--offline` when that fails or takes over 60 s. `notes` says
when the dataset, `forge issues` or the finding record could not be read, and when issue states were not
read from GitHub (a filed finding may then show as open). Memories run `memory learnings <checkout>
--json` for the root and each checkout a run started in that still exists. A run's findings are cached
by its `updated` time, the CLI's answers for 300 s; `refresh=1` reads everything again; any other
parameter is a `400`.

### `GET /api/worktrees`

The Worktrees screen (`forge_ui/worktrees.py`). Read-only, so it answers in `--read-only` mode too.
It runs `git worktree list --porcelain -z` in every repository forge-ui knows (the roots of the runs
it lists, and the repositories `forge dataset worktrees --json` names), `git status` in each forge
worktree on disk, one `git show` per repository for the last commits and one `for-each-ref --merged
HEAD` for merged branches; it lists the folders under each `.forge-worktrees` that no repository
lists, and adds the dataset's history through `dataset worktrees --json`. Who owns a worktree is
forge's rule (`scripts/forge_worktrees.py`, the one `forge runs rm` uses), given the task ids of the run
plus the worktree's own folder name when its branch is `forge/<run id>/<that name>`. Every worktree folder
under the `.forge-worktrees` folders it knows is asked too (`git -C <worktree> worktree list`), so a
repository is listed even when every checkout the dataset names is gone; a repository git cannot list is
named in `notes`. The answer is cached
for 60 s per server; `refresh=1` reads everything again, any other parameter is a `400`. Sizes are
walked in a background thread and are `null` until measured (`sizes_pending` counts the rest).

```
Worktrees = {
  rows: [Row], truncated, runs: [{key, run_id, path, repo, active, command}], repos: [root],
  notes: [text], dataset: {enabled, since} | null (the CLI failed), computed (unix time),
  totals: {count, on_disk, bytes, by_status: {status: n}}, sizes_pending
}
Row = {
  path, repo (the repository's main working tree, or null), git_dir, run (run key or null),
  run_id, run_path, task, branch (null when detached), kind (task | integration | candidate |
  attribute | null), status, merged (branch merged into the repository's HEAD; null unknown),
  head, commit: {sha, time, subject} | null, created, removed (unix times or null), derived
  (true: from a run dir or the dataset, no dates), locked (git's reason, '' for none, null when
  not locked), size (bytes or null), note, commands: [{label, command}], leftover (unknown rows only)
}
```

`status` is one of `in_use`, `dirty`, `locked`, `needed`, `failed`, `finished`, `missing`,
`foreign`, `unknown`, `removed`. A row on disk is never `removed`. Commands: `unknown` with `leftover` (no `.git`,
or a `.git` file whose gitdir is gone) gets `rm -rf -- <path>`; `dirty` gets `git -C <path> status`; `failed` gets
`git -C <repo> worktree remove <path>`; `finished` gets the same plus `git -C <repo> branch -d
<branch>` when the branch is merged; `missing` gets `git -C <repo> worktree prune`; every other
status gets none. Paths are quoted for the shell and no command has `--force`. `runs[].command` is
`forge runs rm <run-dir> --worktrees --branches --dry-run`, null while the run is active.

### `GET /api/storage`

The Disk screen (`forge_ui/storage.py`). Read-only, so it answers in `--read-only` mode too, and it runs
no forge command. It loads `scripts/forge_storage.py` read-only and calls its `report` for every
registered run (the same as `forge du --all`, without writing its footprint file). The first ask starts
one measurement in a background thread and answers `measuring`; the result is kept for 600 s per server,
and `refresh=1` measures again (one measurement at a time). Any other parameter is a `400`.

```
Storage = {state: measuring | ready | error | unavailable, error, started, progress: {done, of} | null,
           data: Report | null (the last measurement, kept while the next one runs)}
Report = {repo: null, computed, complete, totals: {runs, worktrees, data_home, reclaimable, snapshots, logs, strays},
          runs: [{path, run_id, repo, updated, total, snapshots, snapshot_count, logs, gz, compressible, strays,
                  other, reclaimable, complete, key: forge-ui run key | null (not in the run list), commands: [{label, command}]}],
          strays: [{path, bytes, kind: dependencies | git, run}], worktrees: [{repo, run_id, path, bytes, complete}],
          data_home: {path, bytes, parts: {dataset, blobs, archive, exports, legacy, storage, other}} | null,
          removed: [{name, path, bytes, since, complete}] (what a removed part of forge left on disk: today Fractal's state dir),
          commands: [{label, command, bytes?}]}
```

Sizes are disk usage in bytes. `reclaimable` is the snapshots plus an estimate for gzipping the log copies.
A run's commands are `forge runs compact <run-dir> --logs` (when something can go) and `forge runs rm
<run-dir> --dry-run`; the report's are `forge runs compact --all --logs` and `forge du --all`.

### `GET /api/config?run=<key>` and `POST /api/config`

The repository is the run's `repo_root` (see RunSummary) when that is an existing absolute directory,
else the run's own `repo` file (first line, an existing absolute directory; else `409`), never a client
field. The settings resolve against the root: every worktree of a repository shares its committed
`.forge/` config, so the run of a removed worktree reads and writes the main checkout. A run whose root
is unknown and whose `repo` is gone is still `409`. `GET` runs `config show --repo <repo> --json` and answers with its
object. The `decide` block is the `forge decide status --json` object for that repo, plus `ready`
on each gate (`true` when the gate is `shadow` or `on`, nothing skips it, and its provider is
local or has a key on file), plus two fields from `forge decide status --json`: `forced` (bool: the
gate is `on` and has no passing replay for its provider and model) and `replay` (`{"provider",
"model", "passes", "at"}`, `at` in epoch seconds, or `null` when `forge decide replay` has recorded
none). An older forge sends neither; the page reads that as `forced: false` and `replay: null`. The
Settings page shows `forced` and `replayed <date>` or `replay failed` as tags on the gate. Provider objects keep the status fields except `key`, `key_source`,
`key_file` and `key_env`: a key never reaches this response. `jev.enabled` is gone.

`POST` takes `{"run": <key>, "key": one of repo.verify, repo.setup, repo.verify-subset,
decide.gate.<gate>, decide.gate.<gate>.provider, decide.gate.<gate>.model, "value": text | "unset": true}`
(exactly one of the two; any other field, `repo` included, is a `400`) and runs
`config set <key> <value> --repo <repo> --json` or `config unset <key> --repo <repo> --json`.
The gates are `drift`, `forward`, `prompt`, `memory-curate`, `memory-slice`, `memory-stale` and
`verify-discover`. `decide.gate.<gate>` takes `off`, `shadow` or `on`. Turning a gate `on` with no passing replay for
its provider and model makes the CLI exit 3, which answers `409 {"error": "refused", "detail": <the
CLI's message>}`; the message names `forge decide replay` and `--force` and the page shows it whole.
A provider or model is a
non-empty single line of at most 256 characters, with no control characters and no leading or
trailing whitespace, and not starting with `-`. Those three keys write the user level through
`forge decide gate` and cannot be unset (the answer says to set the mode to off). A repo file
value is a non-empty text of at most 4096 characters without control characters (newline and tab
are allowed), not starting with `-`; `repo.verify-subset` must contain `{files}`. `200` with the
CLI's object (`ok`, `key`, `previous`, `value`). Writes serialize on one server-wide config lock
(`409 busy`). Unknown run `404`. Timeout 60 s.

### `GET /api/config/profiles?run=<key>` and `POST /api/config/profiles`

The run is resolved as for `/api/config`: the repository is the run's root when that is an
existing absolute directory, else the run's own `repo` file, and a missing directory is `409`.
An unknown run is `404`. A key that is not 12 hex, or any query parameter other than `run`, is
`400` before the CLI runs. `GET` does not take the config lock.

`GET` runs `config profile list --json --repo <repo>`, then `config profile show <name> --json
--repo <repo>` once per row, and answers with the list object with each profile's `body` added.
One request is enough for the Settings page. Each row is `{name, level, shadowed, default, problems, body}`:

- `level` is `user`, `repo` or `builtin` (user hides repo hides builtin).
- `shadowed` is the levels that copy hides, in that order, or `[]`.
- `default` is whether this profile is the default in effect.
- `problems` is why forge would refuse a run with it, one string each, or `[]`.
- `body` is the winning profile object, the one `show` prints.

The top-level `default` is `{name, level}` of the default in effect (`default_profile` in the
user file, else the repo file), or `{name: null, level: null}` when none is selected. The
top-level `errors` says which file or profile was skipped, and why. A list or
a show that does not print that object, or a row whose name is not a profile name, is `502`.
Timeout 60 s per CLI call.

`POST` takes `{"run": <key>, "action", "level": "user"|"repo", ...}`. `level: "repo"` adds
`--repo <repo>` before `--json` and writes `<repo>/.forge/decide.json`; `user` writes the user
file and passes no `--repo`. `--json` is always last. The answer is the CLI's `--json` object,
`{"ok": true, "name", "level", "body"}` (`rm` returns the removed profile's `name` and
`"body": null`; both `name` and `body` are `null` when `use --none` cleared the default).
A failure uses the exit mapping above, with `result`
set to `{"ok": false, "error"}` when the CLI printed one.

| `action` | other fields | CLI |
|---|---|---|
| `create` | `name`, and exactly one of `from` (another profile's name) or `body` (an object) | `config profile create NAME --from OTHER` or `--file -` |
| `edit` | `name`, `body` | `config profile edit NAME --file -` |
| `set` | `name`, `key`, `value` | `config profile set NAME KEY VALUE` |
| `unset` | `name`, `key` | `config profile unset NAME KEY` |
| `rm` | `name` | `config profile rm NAME` |
| `use` | `name`, or `"none": true` (not both) | `config profile use NAME` or `config profile use --none` |

A `body` is written to the CLI's stdin as JSON (`--file -`). That text is refused at 64 KiB
with `400`; the HTTP body is already capped at 64 KiB (`413`) by the server, and a re-encode
can be the larger of the two. A brief answer is the other write that passes stdin (the answer text,
not a JSON object). Checked before any CLI
runs, and a failure there calls nothing: `action` is one of the six; `name` and `from` match
`^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$`; `key` matches `^(routing|policy)\.[a-z_.]+$` (the CLI still
rejects a key of that shape that is not a real profile key); `value` is a string with no
control characters, newline and tab included, and not starting with `-`; `level` is `user` or
`repo`; `body` is a JSON object. Any other field is `400`.

Writes take the same server-wide config lock as `/api/config` (`409 {"error": "busy"}`) and the
same token and Origin checks. Timeout 60 s. Exit 2 is `400` (`invalid`). Exit 3 is `409`
(`refused`), as for every other write. That includes editing, setting, unsetting or removing a
built-in profile (`balanced`, `lite`) that has no copy at the level being written: the detail
says it is read-only and names `forge config profile create NAME --from <name>`. The CLI does the validation and the writing, so a profile created here is
byte-for-byte the file `forge config profile create` writes.

### Skills and agents (`forge_ui/skillsctl.py`, #239)

The Skills, Marketplace and Agents screens read and change skills and agents through the forge CLI only, so
they show exactly what `forge skills list --json`, `forge skills search --json` and `forge agents list --json`
say. Every route checks the shape of its query or body first (an unknown field is `400`) and calls nothing on a
`400`. One skills write and one agents write at a time: a second is `409 {"error": "busy"}`, except an install's
dry run, which writes nothing and needs no turn. Reads are answered in read-only mode; writes need the token.

| Request | CLI call (after `forge`) |
|---|---|
| `GET /api/skills[?project=<id>]` | `skills list --json --as-saved`, with `--repo <root>` of the project (180 s) |
| `POST /api/skills/scan` `{}` | `skills scan --json --as-saved` (180 s) |
| `GET /api/skills/market[?refresh=1]` | `skills search --json [--refresh]` |
| `POST /api/skills/install` `{name, harnesses?, force?, dry_run?}` | `skills install NAME [--harness H]... --json --as-saved --dry-run` or `--yes [--force]` (300 s) |
| `POST /api/skills/update` `{names?, force?, check?}` | `skills update [NAME]... --json --as-saved [--check] [--force]` (300 s) |
| `POST /api/skills/remove` `{name, harnesses?, force?}` | `skills remove NAME [--harness H]... --yes --json --as-saved [--force]` |
| `GET /api/agents[?run=<key>\|project=<id>]` | `agents list --json --check` with `--repo <root>` of the run or project, else `--no-project` (180 s) |
| `POST /api/agents` `{action: "save", name, level, create?, description?, skills?, mode?, fallback?, roles?, instructions?, run?\|project?}` | `agents create NAME --level L [--force] [--description=D] [--skill=S]... --mode M --fallback F [--role R]... --instructions-file - --json` plus `--repo` or `--no-project`; the instructions go on stdin |
| `POST /api/agents` `{action: "remove", name, level, run?\|project?}` | `agents remove NAME --level L --json` plus `--repo` or `--no-project` |

`--as-saved` keeps the project folders the saved catalogue already covers (the server runs in no repository), and scans
again when a skill or a harness changed since. A repository that `--repo` names and the saved one does not cover is
scanned for that answer only.
`GET /api/skills`, the scan and the market add `home` (the server's home folder) so the page can show paths as
`~/...`, as the CLI's tables do. A market name matches `[a-z0-9][a-z0-9-]{0,63}`, an agent name
`[a-z0-9][a-z0-9_-]{0,63}`, a skill reference (an agent's skills) `[A-Za-z0-9_.][A-Za-z0-9_.:@-]{0,127}`, optionally
`#` and 8 hex (a catalogue id); `harnesses` is a list of `claude`, `openclaude`, `codex`, `opencode`,
`antigravity`, `grok`, `pi`, `kimi`, `copilot`, `qwen`, `vibe`. An agent has at most 64 skills, a one-line description of at most 300 characters and at most
32,000 characters of instructions. A save without `create` replaces the agent at its level with exactly the
editor's fields (`--force`); `create: true` is refused when the agent exists. A `repo` agent needs `run` or
`project`, whose repository keeps it in `.forge/agents`. A run whose repository folder is gone lists your agents only.

`forge skills install`, `update` and `remove` exit 1, with their JSON outcome on stdout, when they left a folder as
it was (installed by hand, changed since it was installed, or a link): that is `200` with the outcome and
`partial: true`. Exit 1 without an outcome (an unknown skill, an index that could not be read) is `409` with the
CLI's message whole. The outcomes: a dry run is `{name, version, commit, license, repo, path, description,
file_count, size, harnesses, notes, targets: [{folder, for, readers, holder}]}` (`holder` is `none`, `ours`,
`changed`, `hand` or `link`); an install adds `done`, `current` and `skipped: [{folder, why}]`; a removal is
`{removed, skipped, hand, lost}`; an update `{skills: [{name, from, to, status, folders, skipped, note}]}`. A refused
agent save (exit 2) keeps every line of the CLI's message in `detail`, and `result.check` holds the check's
`errors` and `warnings`.

## Status vocabulary for the page and the graph

Both the page and the graph mark a task by its status with the CSS class
`st-<status in lowercase>`, e.g. `st-merged`, `st-running`, `st-pending`. `style.css`
(owned by the page) defines, for every status above plus `pending`, a custom property
`--st` holding that status's color, e.g. `.st-merged { --st: #2f9e44; }`. No script
hard-codes status colors: `graph.js` and `gantt.js` give their SVG elements classes that
`style.css` fills with `var(--st, #888)` (the page CSP refuses style attributes, so a script
never writes one), and the 3D stage reads `--st` from a hidden `.st-<status>` probe. The
stage's own background and accent are `--stage-bg` and `--stage-accent` on `.stage-slot`.

Suggested meaning: merged and pass green, running blue, pending grey, fail, error and conflict
red, infra and timeout orange, blocked, interrupted, invalidated, unknown and nochanges muted
purple. `NEEDS_DECISION` takes the same waiting colour as `NEEDS_INPUT` (`--lamp-wait`, the
`st-needs_input` class in `style.css`): a task that waits for the user is neither done nor failed.
`SPLITTING` is painted as work under way, `AWAITING` as pending. `IMPLEMENTED` is the same kind of waiting status as `NEEDS_DECISION`: the
member's work is in and it is awaiting the group's review. `reader.status_class` returns `waiting` for it, and a task that depends on one
lists it in `waiting.on` and not in `waiting.stopped`. The page paints it with
`st-implemented`, the same waiting colour; until that class exists the stage falls back to `#888`.

## The graph (`forge_ui/static/graph.js`)

A plain script (no modules) that defines one global:

```js
window.ForgeGraph = {
  render(container, run, options)   // run: a RunDetail; options: {selected, onSelect}
};
```

`render` replaces the contents of `container` with one SVG showing every task of
`run.tasks` as a node and every dependency as an edge from the dep to the dependent.
Columns are waves (`task.wave`); a task with no wave is placed one column right of its
deepest dependency (column 1 when it has none). Each node shows the task id and its
`dwarf` spec; a node with `explored: true` is visibly marked (e.g. a dashed outline and a
`*` after the spec). `options.selected` is a task id drawn highlighted.
Clicking a node calls `options.onSelect(taskId)`. It must work with 0 tasks (renders an
empty-state message), with deps that name unknown tasks (edge skipped), and with cycles
(no infinite loop).

## The page's other scripts

Plain scripts unless noted; each defines one global and none parses API text as HTML.

| File | Global | What it is |
|---|---|---|
| `runmodel.js` | `ForgeRunModel` | pure data, no DOM: the plate layout (archivision's `plate()`), the atlas, plan and execution models, forge-schedule's rules projected forward, the critical path, concurrency, the run's clock (`runClock`: it runs as time does while anything ran and folds a long stretch in which nothing did; the execution and the replay go by it), the state of every node at a time `t` (replay, verification lanes included), the finish node's verification LEDs (`verifyLeds`: one per lane in lanes mode, else one per run), filters. Also a CommonJS module, for `node --test` |
| `gantt.js` | `ForgeGantt` | `render(container, run, {now, onSelect, sel, replay, critical, ghosts})`: attempts on the run's clock in lanes; `strip(container, run, {now, replay})`: busy attempts and model calls against `max_parallel`. Under the attempts, the finish rows: `verify` (single-command verifications; the newest split into its runs back to back from its start, dashed because that placement is approximate), a `verify · <lane>` row per lane of a lanes verification (each run and rerun at its own time; a run with no exit is UNKNOWN once it ended, never FAIL) and `final review`. A lane or run item opens the verification inspector |
| `panel.js` | `ForgePanel` | `render(host, ctx)`: the inspector for a run, task, execution, final review, verification or integration; a split task's `Decomposition` section lists its subtasks (`decompositionSection`); for a task it opens on its `header` (its Prompt, Approach and Acceptance criteria texts, from the lazy detail once loaded), then its `trail`, its `summary` with the `summaries_override` switch, and `ForgeBrief`'s questions; fetches the lazy endpoints once per node; `ctx.diffHash(spec)` links into the diff viewer, `ctx.onFractal(task, TaskFractal)` hands a task's tree to the stage |
| `verifyview.js` | `ForgeVerify` | `render(host, {run, now, fetchJSON, rerender})`: the verification inspector panel.js delegates to: while it runs, the elapsed time, step, last line and a flag past 5 minutes without output, and a live tail of the followed lane's log (or the single log) read again each poll; when it failed, the failing tests first, grouped by lane with new or known, each opening its lane's log at its line (in an export, the tail); a lanes table (state, time, reruns, counts). Pure helpers (`model`, `laneRow`, `groupFailing`, `idleWarning`, `openStep`, `tailLane`, `logPath`, `linesPath`, `tailLines`) are a CommonJS module too |
| `checksview.js` | `ForgeChecks` | where each task stands and the checks its agents ran: `cell(task, now, ctx)` (the task table's Now column: the running call and for how long, a `quiet N min` flag past 5 minutes without output, or why it waits), `nowSection`, `execSection` and the attempts' checks and acceptance-criteria lines (`taskChecks`, `underExecution`, `attemptCriteria`) for panel.js, `schedulerFields` (the run inspector), `banner(head, ctx)` (the run header: environment problems more than one task met, read again at most every 15 s while tasks run) and `tick(root, now)`, which app.js calls each refresh to move `data-since`, `data-until` and `data-quiet` times. Pure helpers (`nowModel`, `waitingModel`, `nowRank`, `checkRow`, `countsText`, `coverageModel`, `bannerProblems`, `schedulerModel`, `quietText`, `untilText`) are a CommonJS module too |
| `controls.js` | `ForgeControls` | the run and task control panels that panel.js mounts (`mountRun`, `mountTask`) and the pure model under them: what each key is called and where it applies (`KEYS`), `prepare` (a draft's request body and confirm text), `bodyFor`, `savedText` and `agoText`; a task's agent per role and skill chips, and agents per difficulty (#239: `agentState`, `planAgent`, `agentOptions`, `skillLine`). Every change goes through `ForgeUI` (uikit.js) to `POST /api/runs/<key>/controls`. Also a CommonJS module |
| `skillsinfo.js` | `ForgeSkillsInfo` | the inspector's read-only *Agent and skills* section of an attempt (`attemptSection(host, ExecutionDetail.skills)`: its agent, harness and mode, each skill with how it was given and whether the harness loaded it, the blocked ones as blocked, a fallback to additive) and *Agents and skills* of a task (`taskSection(host, TaskDetail.agents)`); in exports too. Pure helpers (`attemptRows`, `attemptHead`, `roleLine`, `fromText`) are a CommonJS module too |
| `skillsview.js` | `ForgeSkills` | `render(host, {tab, tablePrefs, saveTablePrefs})`: the `#/skills` matrix of the catalogue (as `forge skills list`), its rescan, update and remove, and `#/skills/market` (the marketplace, an install that starts with a dry run). Pure helpers (`cellOf`, `sourceText`, `updateOf`, `marketState`, `filterSkills`, `targetLines`, …) are a CommonJS module too |
| `agentsview.js` | `ForgeAgents` | `render(host, {project})`: the `#/agents` list, editor (skills picked from the catalogue) and delete. Pure helpers (`validate`, `saveBody`, `skillRef`, `resolve`, `pickable`, `checkOf`) are a CommonJS module too |
| `briefview.js` | `ForgeBrief` | a task's brief questions in the inspector (`taskSection(host, ctx, task)`: each question with its flags and answer, the parked ones in a collapsed *Parked (wider scope)*, and an answer box per question where the page can write, which posts to `POST …/brief/<qid>`), and the run's open questions above the task table (`renderList(host, {run, projections, now, href})`, flagged first, then by projected start). Pure helpers (`openQuestions`, `orderQuestions`, `startLine`) are a CommonJS module too |
| `diffview.js` | `ForgeDiff` | `render(host, {run, spec, fetchJSON, rerender, href, closeHref})`: a DiffDetail with its findings under their lines; `spec` is `{kind: task, task, source, file}`, `{kind: final, name, file}` or `{kind: fractal, task, node, file}` |
| `convo.js` | `ForgeConvo` | `render(host, {run, spec: {task, exec}, brief, live, fetchJSON, rerender, diffHash, closeHref, focus})`: an ExecutionTranscript as a timeline, with search, the errors and, while the execution runs, a read of its log every 2.5 s; `focus` (an event index) opens it at that event once and stops following the end |
| `files.js` | `ForgeFiles` | `matrix(data, run, opts)` (pure: Files as rows of dirs and files against task columns by wave) and `render(host, data, {run, sel, onSelectTask, diffHref, prefs, savePrefs})`: the run's Files mode. Also a CommonJS module |
| `cloudmodel.js` | `ForgeCloudModel` | pure: projects, per-run facts, the cloud's filters, its five layouts (anchors from every run, dragged runs kept), label picking, layout files. Also a CommonJS module |
| `cloudui.js` | `ForgeCloudUI` | `create(root, ctx)`: the cloud's filter panel, layout and shape switches, position tools, legend and run card; a list of the same runs without 3D |
| `modelstats.js` | `ForgeModelStats` | pure: the leaderboard's aggregation of `/api/models` (`leaderboard`, `wilson`, `options`). Also a CommonJS module |
| `leaderboard.js` | `ForgeLeaderboard` | `render(host, data, {runs, prefs, savePrefs, modelHref, now})`: the `#/models` page |
| `search.js` | `ForgeSearch` | `init({runs, commands, go, cloudFilter})`: the quick jump (Ctrl/⌘ K, `/`), ranked by `ForgeRunModel.searchRank` |
| `notify.js` | `ForgeNotify` | `init({go})`, `observe(runs)` on each poll of the run list (`ForgeRunModel.statusEvents`), `open()`, `background()`: the bell, its log, the title count, the favicon dot and browser notifications |
| `map3d.js` | `ForgeMap3D` | `load()` imports `scene3d.js` (and so three.js) on first use, with a 12 s timeout, or in an export the bundled stage from a `blob:` URL; `state` is `idle`, `loading`, `ready` or `unavailable`, `message()` says why |
| `scene3d.js` | (ES module) | `createStage(host, {onSelect, onOpenRun, onBack, onMode, alone, between, cloud})` (`alone`: the wheel is the stage's before a press on it; `between(from, to)`: how the page writes from when to when, in epoch seconds, `to` null for what runs now): the atlas, plan and execution scenes, live status updates without rebuilding, overlays, replay, Fractal trees over opened tasks (`setFractal`), and `showCloud(runs, opts)` |
| `cloud3d.js` | (ES module) | `createCloud(engine, host, callbacks)`: the run cloud on the stage's engine (blocks or orbs, labels, frames, drag and drop kept per layout in this browser) |
| `iso.js` | (ES module) | the iso-glow engine ported from archivision: renderer, materials, blocks, labels, cables, camera (plate and free profiles), picking and grabbing, shared solids, sprites, drawn on demand |

Routes (the URL hash): `#/` the map of every run; `#/cloud`, `#/cloud/runs/<key>` (a run
selected), `#/cloud/projects/<id>` (a project in focus), `#/cloud/models/<alias>` (the cloud
filtered to that model); `#/models` the leaderboard; `#/skills` and `#/skills/market` the Skills screen; `#/agents` and `#/agents/<project id>` the Agents screen (your agents, and a repository's as well); `#/runs/<key>`; `…/tasks/<id>`;
`…/tasks/<id>/executions/<name>`; `…/executions/<name>` (an execution that belongs to no
task); an agent's conversation, `…/executions/<name>/conversation[/event/<n>]` after either; `…/final-review[/<name>]`; `…/verification`; `…/integration`; a subtask is a task of its sub-plan's run, `#/runs/<sub-plan key>/tasks/<id>`;
and the diff viewer: `…/tasks/<id>/diff[/<source>][/file/<path>]` (`source` is `current`, `prev`,
`committed`, `existing` or an execution) and `…/final-review/<name>/diff[/file/<path>]`
(`path` percent-encoded whole).

Kept in the browser (localStorage, every access guarded): `forge-ui-view`, `-mode`, `-overlay`,
`-speed`, `-map-filter`; `forge-ui-cloud` (filter, layout, shape, panel) and
`forge-ui-cloud-layout-v1` (dragged positions per layout, at most 5,000 per layout);
`forge-ui-models` (leaderboard filters); `forge-ui-recent` (quick-jump picks); `forge-ui-notify`,
`-notify-log` (the last 100) and `-notify-seen` (ten minutes, to notify once across tabs).
