# Run dataset

Every forge run records its inputs and outcomes in one global store outside every repo,
so a decision model (Jev, Laya or any other) can later be trained or calibrated on what
forge actually did. Run and plan dirs hold nearly all of this, but they live in `/tmp`
and scratchpads and get deleted. `.forge/ledger.tsv` survives, but it keeps only spec
strings and verdicts. It has no inputs, no resolved models, no attempt numbers and no
tokens.

```
${FORGE_DATA_HOME:-${XDG_DATA_HOME:-~/.local/share}/forge}/dataset/
  dataset.sqlite        events (rid-keyed, append-only) and repos
  blobs/<aa>/<sha>.gz   prompts, diffs, messages, logs: capped, gzipped, deduplicated
  errors.log            capture failures
```

An empty or relative `XDG_DATA_HOME` counts as unset, as the XDG spec says.

Capture is on by default and costs a few milliseconds per execution. `FORGE_DATASET=off`
turns it off for one invocation.

## Raw events, not training examples

The store holds **what happened, when it happened**: the state each decision saw and the
outcomes that followed. It never holds (state, question, label) rows. Those are derived
per decision by an exporter, so a question nobody has asked yet can still be answered
from old runs without re-running anything. Labels come from folding a run's events in
time order: an attempt that PASSed, then a merge that CONFLICTed, then a human `accept`.

| kind | one per | what it holds |
|---|---|---|
| `start` | execution | a receipt written by `begin()`. A start with no matching end is an execution that was killed or is still running |
| `dispatch` | model call | role, alias, harness, **resolved** model, effort after clamping, timeout and its source, delivery (custom or native review), phase timings, exit, timeout, infra class, tokens, parsed verdict and findings, `tests` (a reviewer's `FORGE_TESTS` line: `status`, `reason`; null when it has none), `FORGE_LEARNING` lines, `session_id`, `session_continue`, `service_tier`, `speed`, `speed_reason`. Blobs: the delivered prompt and the final message |
| `attempt` | task attempt or solo run | status, attempt number (with refund and resume flags), trigger (`initial`, `auto`, `human`), dwarf and qa spec, declared vs changed files, numstat, drift, guard notes, gate line (`thr<TAB>decision<TAB>worst<TAB>n_confirmed<TAB>n_unlabelled<TAB>n_below`; a solo attempt has it too, with the `known_issues` blob; null when the run wrote none), patch key, the files this execution wrote and the ones it only carried, `sent_back` (`prereview`, `bounce` or `message`: the send-back this attempt ended with, which leaves its status `FAIL`; null otherwise) and `retry_source` (where the retry findings it was given came from: `review`, `prereview`, `bounce`, `message` or `answer`; null on a first attempt). Blobs: the diff, retry findings, memory slices, capsule, Jev task files; `steered` (the messages `forge control steer` gave this attempt: `{actor, at, sha256, chars, mode}` with mode `queued`, or `live` for one sent while the implementer ran (#252), `[]` when none; their text is the `steer` blob) |
| `verification` / `verify_run` | verify, and each command execution | command and its source (flag, `.forge/verify`, Jev), status, flaky. One `verify_run` per execution, each with its own log |
| `plan` | `plan` | goal, original request, decompose level, exploratory routing decisions (`tasks[id].route`, with their odds), author (`planner` when a planner was dispatched into the plan dir, else `orchestrator`), `orchestrator` (the first line of the plan's `orchestrator` file: `auto` for a plan started by `forge-parallel.sh auto`; absent for a plan built by hand), per-task declared vs executed difficulty and who set it, pools, waves, Jev's plan-time judgments (stores from before 2026-10-27 also hold routing and coupling), options (`qa_threshold`, the effective blocking threshold, and `qa_threshold_source`, `set` when the plan's file held a valid value and `default` otherwise; plus `reviewer_session` when that file is present), `plan_gates` (the parsed `plan-gates.json`: what the plan-time gates did, with the `sent_back` history and `pending`; absent when the plan has no such file), `shape`, `widest` and `wave_count` from `plan-shape.json` (`shape` is `one`, `chain` or `branches`; `wave_count` is how many waves; `widest` is the largest wave). `waves` stays the task-to-wave map from `waves.tsv` on every plan. `collapsed` (true when `collapsed.json` exists) and `collapsed_from` (the task ids it merged), `plan_gate` (the parsed `plan-gate.json`: the planner's one-task-or-plan decision). `shape`, `widest`, `wave_count`, `collapsed`, `collapsed_from` and `plan_gate` are absent when their file is missing. Recursive decomposition (#153), each absent when the plan has no such record: `decomposition` (`limits` in force for the tree, `frozen`, and `nodes`: per task its `decision` (`atomic`, `split`, `bounded`), `reason`, `by` (`planner`, `user`, `auto`, `default`), `children` and the `limit` a bounded node met); `parent`, on the plan of a split task's subtasks (`run` and `run_id` of the plan above, `task`, `level`, `root`, `start` (`keep` or `fresh`), `by`, `reason`; its `orchestrator` is `split`); `chain`, on a stage of a larger goal (`stage`, `first`, `previous`, and `later`, the titles of the stages proposed after it). A split makes a new revision of the plan it happened in, and the sub-plan gets a plan record of its own, so a subtask's dispatches belong to a run like any task's. Blobs: both task tables, prompts, approaches, excerpts of the declared files at plan time, the file inventory, `memory.md` |
| `run_end` | `run` | results per task, the accepted integration commit, `memory.md` |
| `invocation` | user-facing `forge-parallel.sh` subcommand | argv, exit, duration, plus final review, accept, integrate and split/combine payloads |
| `event` | point event | `merge` (MERGED, CONFLICT with the files, INVALIDATED and why), `adopt` (a range made outside forge: base, tip, verdict, approved, adopted, spec, reason, authors, lineage and submission (the first submission's adopt directory and this one's number, #155); adopted 0 when the review refused it), `integrate_advanced`, `integrate_conflict`, `combine_conflict`, `sched_terminal`, `memory_record`, `memory_prune`, `attribution` (below) |
| `event` `escalation` | retry that changes the model | the model a retry escalated from and to, `after_attempt`, and `source` (`policy`, `retry` for an explicit `--dwarf`, or `pin`), recorded at the rewrite, before the retried attempt begins. Runs from before lateral moves had their own record may also hold `source` `fallback`: those rows are lateral moves |
| `event` `lateral` | dwarf-stage infrastructure stop moved the task to another model of its tier | `role` (`dwarf`), the model it moved `from` and `to`, `cause` (the stop's class, `-` when none was given) and `attempt` (the attempts spent when it moved). Recorded in `tasks/<id>/lateral.tsv`, not as an `escalation`; a streak of failures carries across it |
| `event` `control` | `forge control` change | a human's live change: `at`, `actor` (`cli`/`ui`), `action` (`set`, `pin`, `unpin`), `key`, `value`, `previous`; task events carry the task id. Also read back from `control.log` by `import` |
| `event` `worktree_created` / `worktree_removed` | forge adds or removes a worktree | `path`, `branch` (`-` when detached), `kind` (`task`, `integration`, `candidate` for integrate's scratch worktree, `attribute` for the culprit search's), `repo_path`, and the task for a task worktree; `forge runs rm` adds `by`. Written at task and `_integration` creation, the merged-task cleanup at the end of `run`, integrate's candidate, every prefix of `attribute`, `combine` and `split` (a moved worktree is removed from the old run and created in the new one), and `forge runs rm --worktrees`. A worktree removed outside forge has no `worktree_removed`. forge-ui's Worktrees screen reads them through `forge dataset worktrees` |
| `event` `run_delete_started` / `run_deleted` | `forge runs rm` | written strictly around a run's deletion: `path`, `run_id`, `archive`, and for `run_deleted` the bytes freed |
| `event` `run_compacted` | `forge runs compact` (by hand, or `auto` in the background at run start) | after the strict import and the removals, fail-open: `path`, `bytes_freed`, `snapshots_removed`, `snapshot_bytes`, `logs_compressed`, `log_bytes_freed`, `auto` |
| `event` `shadow_review` | shadow review | how an opt-in second review ended (`done`, `invalid`, `overtime`, `orphaned`, ...), with the reviewed commit and both specs. Its dispatch is recorded with role `qa_shadow` |
| `event` `side_dispatch` | a brief or summary dispatch that `forge run`, `forge brief write`, `forge summarize` or the scheduler's summaries started, or could not start | `kind` (`brief` or `summary`), `task`, `spec`, `ok`, and `reason`: null on success, else `timeout`, `error`, `missing` or `cap`. Its dispatch is recorded with role `side_brief` or `side_summary` |
| `event` `group_review` | one QA round of a `review=group` group | `group`, `round`, `members`, `reviewer`, `verdict`, `gated`, `implicated`, `ambiguous`, `findings`, `diff_bytes`, `prompt_bytes`. The dispatch itself is a separate `dispatch` with `scope` `group` |
| `event` `group_merge` | a group merge, conflict, or invalidation | `group`, `status` (`MERGED`, `CONFLICT`, or `INVALIDATED`). `MERGED` also has `commit`, `members` and `integration`. `CONFLICT` has `commit` and `conflicts`. `INVALIDATED` has `reason`. Each member's own `merge` event also carries `group` |
| `event` `retro_note` | a retro note stored by `forge retro note`, or by `forge retro record` after a dispatch | the note's fields (`type`, `fixable_by`, `summary`, `blocking`, `tried`, `evidence`), forge's context (`role`, `spec`, `alias`, `harness`, `effort`, `tier`, `task`, `attempt`, `run_id`, `version`, `os`, `t`) and `check` (`verified` or `claimed`). Fail-open: the plan's `retro/notes.jsonl` is the record |
| `event` `retro_sign` | a warning sign retro deep found in the run's own records (#275), one per sign when `forge retro signs --save` runs at the end of the run | `id`, `kind`, `task`, `attempt`, `record`, `detail`. Fail-open: the plan's `retro/signs.json` is the record |
| `event` `retro_sign_review` | the orchestrator's outcome for one sign, from `forge retro review` | `sign`, `outcome` (`forge`, `user`, `normal` or `unsure`), `kind`, `task`, `attempt`, `t`, and `record` and `quote` when it cites one. Fail-open: `retro/signs.reviewed.jsonl` is the record |
| `event` `brief_question` | a brief question stored by `forge brief write` | `task`, `qid`, `scope`, `must_answer` (kept only under `gated`), and `parked`: true for a `wave` or `plan` question, which is kept in `brief.parked.json` |
| `event` `brief_answer` | an answer given with `forge brief answer` | `task`, `qid`, `actor` (`cli`, or `ui` from forge-ui), and `late`: true once the task has started. The answer is also logged in `control.log` as an `answer` change |
| `jev` | Jev request | site, answers, usage, latency, mode. Blob: the **full request** (state and questions). Its original sha is `jev.jsonl`'s `key`. A per-attempt gate's request state carries `run`, `task` and `attempt` (`dwarf-message`, `retry-addressed`), so its key differs per attempt and per run; `attribution` carries `run` only |
| `fractal_step` / `fractal_node` | a step or node of a run made with Fractal (removed in 0.23) | written only by `import --fractal` now: decomposition decision, iteration, resolved model, cost, tokens, candidate diff |
| `ledger` | ledger row | imported `.forge/ledger.tsv` rows |
| `forecast` | forecast shown by `run` | the plan forecast printed before dispatch (see [plan forecast](#plan-forecast)), once per run and content. Also in the plan as `forecast.json` |
| `comparison` | `forge runs compare` | two runs of one plan side by side: `a` and `b` each with the run's uid, run id, starting commit and per-task status, attempts, tokens, time and diff size, and a `summary` (tasks merged in both, only in one, in neither). One event per pair and content; the event's run is the second one. Descriptive: nothing routes on it |
| `outcome` | integrated task, per horizon | written by `forge dataset outcomes`, which the end of every `run` and `integrate` also runs for its repository: how many of the lines a task added survive N days after it landed, and what reverted it |

An attempt that forge sent back without a review keeps the status `FAIL` in the dataset, and
`sent_back` says what sent it back (`prereview`, `bounce`, `message` or `cutoff`). `attempts.tsv` names
the `bounce`, `message` and `cutoff` cases `BOUNCED`, `INCOMPLETE` and `CUTOFF`; those statuses exist
only there. An
attempt that stopped for the user's answer has the status `NEEDS_INPUT` in the dataset.

A dispatch carries `session_id` and `session_continue`. `session_id` comes from the attempt
dir's `<role>.session`, and from `metrics.json` when that file is absent. `session_continue`
is null when the attempt dir has no `<role>.continue`. That file is written only when the
dispatch was asked to continue a session (a reviewer's, or with `plan --implementer-session` an
implementer's): `mode=continued` is `continued`, and
`mode=failed`, a missing mode or any other mode is `failed`. The file's presence means
continuing was requested, so a failed continue that still printed a verdict is tagged too.
The `attempt` event's `resumed` flag is a different fact: a QA-only re-run after an
infrastructure stop (the `tasks/<id>/resume` marker).

A dispatch also carries `service_tier`, `speed` and `speed_reason`, read from the attempt's
`metrics.json`. `service_tier` is the tier that was asked. When metrics has none, it falls
back to `<role>.resolved`'s `service_tier=`, which is written only when the dispatch asked
for a tier. `speed` is what the log reported: `fast`, `standard`, `default`, or null when
the log does not say. `speed_reason` is why it was not fast (claude's
`fast_mode_disabled_reason`, or codex's error message), or null. Each is null when absent,
so a dispatch that predates the keys is otherwise unchanged.

A brief or summary is a side dispatch (`forge-dispatch.sh side`, read-only). Its dispatch is
recorded as role `side_brief` or `side_summary` (`forge_dataset.is_side_role`), and its files on
disk stay `side.*`. Review history, finding facts, review exports and forge-ui's model views
skip every `side_*` role, so a brief or summary is never counted as a review. A bare `side` is
the dispatch role itself, not one of these.

A group review is one QA dispatch for several tasks (`forge-dispatch.sh qa` with
`--run-dir <plan>/groups/<gid>`). It is recorded with `scope` `group`, an empty task,
`group` (the group id), `members` (the task ids from `groups.tsv`, in order) and `round`
(the number in `groups/<gid>/round` when the dispatch was captured live; an import reads
the dispatch's own `attempts/qa-*/group.round`, and for a run recorded before that file, the
round from `members.tsv`, matched to `qa.round-<n>.last` when that file exists). It is
not a task attempt. Reviewer leaderboards, `forge dataset` reviewers, pairs, routing, tiers
and efforts, review history, finding facts, the review rows of `forge dataset export`, and
forge-ui's model views skip `scope` `group` the way they skip a side dispatch. The dispatch
stays in the store, flagged `scope` `group`, so a later measurement of group review quality
and cost can use it. A member attempt the group judged is linked on import (`review_scope`
`group`, plus `group` and `round`) and does not keep a copy of that review's `qa.last` or
`qa.gate`. It has no task-level QA dispatch of its own. A plan with no group review imports
the same events as before.

`plan --reviewer-session` writes `$PLAN/reviewer_session` (`on`). The plan event records
it in `options`, and `--reviewer-session-rate` adds `reviewer_session_rate`; which tasks were
sampled is in `$PLAN/reviewer_session_tasks`, and the others' `review_sessions.tsv` rows say
`not-sampled`. The file joins the plan id only when it is present, so every plan already
in a store keeps its id, and turning the experiment on stores a new plan event.
`plan --implementer-session` (`$PLAN/implementer_session`, `on`) is recorded the same way, and
`plan --pre-review-tests` and `plan --review-fixes` join the plan id the same way and are listed in
`flags`. `plan-gates.json`
joins it too, but with its parsed content rather than a first line: a plan without the file keeps
its id, and a re-plan that changes the file's content gets a new plan event. `plan-shape.json`,
`collapsed.json` and `plan-gate.json` join the same way, each only when it is present.
`forge dataset status` counts continued and failed continues for reviewers and implementers
apart.

The feature files `retro_mode`, `brief`, `brief_scope`, `brief_model`, `summaries` and
`summaries_model` join the plan id the same way, and the plan event's `options` records each
one under its file name. `brief_scope` and `brief_model` exist only when brief is on, and
`summaries_model` only when summaries is on. `retro_mode`, `brief` and `summaries` hold `off`
after an explicit off (`--no-retro`, `--brief off`, `--summaries off`); with no choice they
are absent. See [retro notes](decompose-opt-in.md#retro-notes-opt-in), [brief mode](decompose-opt-in.md#brief-mode-opt-in)
and [task summaries](decompose-opt-in.md#task-summaries-opt-in).

Each blob reference carries `sha` (the stored bytes), `original_sha`, `n` (the original
size), `kept`, and `cut`. A cut keeps the head and the tail, because a QA prompt ends with
the diff and a log ends with the failure. Caps: prompt 1 MiB, diff 2 MiB, message 256 KiB,
log 272 KiB. Transcripts (`*.log`) and `.cmd` (which some harnesses use to carry the
prompt in argv) are never stored. A harness without structured output has its final
message copied from the whole log, so for those harnesses only the tail is kept, flagged
`final_source: log_copy`.

The `attribution` event is written once an integration search stops (`forge-parallel.sh attribute`,
in [the command reference](../docs/commands.md)). It is a point event with no task. Its blob
`attribution` holds the search's `attribution.json`: `culprit`, `base_fails`, `inconclusive`,
`merges`, `steps` (each verified prefix, its status and its `source`), `verification_runs` and
`gate` (the decision model's ranking, the suspect it tried and the outcome, or null).

## How it is captured

All capture goes through a handful of hooks. Every one of them is fail-open: errors go
to `errors.log`, nothing is printed, and nothing changes an exit code.

- **`forge-runtime.py begin()/finish()`.** Every dispatch, task attempt, solo run,
  verification and parallel run already passes through these. `finish()` captures from a
  `finally:` block, so an extraction error cannot lose the record. This is the only
  hook that sees every exit path: an empty diff, INVALIDATED, a timeout, an infra stop
  or a `die`.
- **Provenance travels with the execution.** `begin()` writes
  `attempts/<role>-<uuid>/dataset.json` with the run id, task, starting attempt counter,
  trigger and a signature (inode, mtime, size) of every task file. `finish()` credits a
  file to this execution only when its signature changed. A dwarf that fails returns
  before `changes.diff` is refreshed, and without this check it would inherit the
  previous attempt's diff and verdict.
- **Point events** (`forge_dataset_event`) record facts that disappear before any EXIT
  trap could read them: a merge that gets aborted, a combine that rolls back, a user
  branch that moves just before a cleanup that may still fail.
- **An EXIT trap in `forge-parallel.sh`** records every user-facing subcommand, `die`
  included.
- **`forge_jev/client.py`** keeps the canonical request bytes of every live Jev call,
  including calls made without a run dir. It skips fixture replays and the setup probe.

Run identity is a uuid in `<plan-or-run-dir>/dataset.uid`, created once (`O_EXCL`) by
`plan` or by the first `begin()`. Split and combine copy attempt dirs unchanged, so a
copied execution keeps its original identity and collapses to one event by rid.

## Which forge produced an event

Outcomes depend on the prompts, contracts and registry forge ran with, and the skill is
often a live dev checkout that changes between releases. So every event carries four
provenance columns:

| column | what it identifies |
|---|---|
| `forge_version` | the release in `VERSION` |
| `registry_sha` | the effective `registry.tsv` (or `FORGE_REGISTRY`) |
| `code_sha` | the content of every file that shapes a run: `scripts/`, `references/`, `SKILL.md`, `VERSION`, `forge` and the effective registry. Two runs share it only if they ran the same code, uncommitted edits included |
| `forge_rev` | the skill checkout's `HEAD` (`git rev-parse`, read-only), or null for a copied skill dir |

An execution is stamped with what `begin()` saw, because its prompt was built then.
`finish()` runs in another process; if the code changed in between, the event carries
`code_changed: true` and can be left out of any per-regime analysis.

An imported run was produced by whatever forge ran it, so the importer stamps nothing,
unless a live `begin()` left its provenance in the attempt dir. Rows imported before
schema 2 carry the importer's version by mistake, so readers treat `forge_version` and
`registry_sha` on `src = 'import'` rows without a `code_sha` as unknown. The exporter
gives those a `forge_rev_estimate`: the last forge commit before the run started, which is a
guess and is labeled as one. Schema 2 added `code_sha` and `forge_rev`. The first
capture after an upgrade adds them in one `BEGIN IMMEDIATE` transaction, and an older
forge still running keeps writing.

## Commands

```sh
./forge dataset status [-v] [--json]    # where, how much, and what looks incomplete
./forge dataset dump [--kind K] [--run R] [--task T] [--since UNIX]   # events as JSON lines
./forge dataset blob <sha>              # print one stored blob
./forge dataset import <dir|archive|legacy-dir>... [--registry] [--fractal] [--ledger REPO] [--dry-run]
./forge dataset export [--slice S]... [--limit N] [--seed N] [--out DIR]   # labeled decision cases
./forge dataset outcomes [--horizon-days 14] [--repo PATH]... [--dry-run] [--deadline S] [--quiet]   # what integrated work became
./forge dataset routing [--repo PATH] [--since DAYS] [--json]   # pass rate and runtime per tier and model
# export, routing, reviewers and pairs leave a task out from its first steered attempt (forge control steer, #134); --include-steered keeps it
./forge dataset reviewers [--horizon-days 14] [--repo PATH] [--json]   # how each reviewer's PASSed work held up
./forge dataset risk [--repo PATH] [--json]    # tasks by difficulty and risk together, and how each pair fared
./forge dataset tiers [--repo PATH] [--tier T] [--json]   # what explains results inside each tier, held out by run
./forge dataset tiers --sample N --out DIR | --blind DIR   # past prompts to rate blind, then agreement with the recorded tier
./forge dataset pairs [--repo PATH] [--json]   # two reviewers of one attempt, by what differs (effort, model, family)
./forge dataset facts [--repo PATH] [--json]   # findings' reach, origin and evidence: agreement, and rules replayed
./forge dataset forecast <plan> [--repo PATH] [--json]   # likely cost and first-try PASS rate per task
./forge dataset worktrees [--json]      # the worktrees forge created and removed (forge-ui's Worktrees screen)
./forge dataset history [--json]        # every review's findings and every learning, by run (forge-ui's Projects screen)
```

`status` runs a different completeness check for each mode, because each mode
legitimately lacks different things. A solo run has no separate verification, and a
final review's QA has no task attempt. The checks are:

- executions that started but never ended
- task QA dispatches with no task attempt
- parallel PASSes with no merge outcome in a finished run
- parallel runs with no end
- blob references with no stored blob

## Exporting labeled decisions

`export` folds the events into cases in the System One wire format (one JSON object per
line with `id`, `state`, `questions` and `expected`), the format decision-model
benchmarks and fine-tuning recipes take. Each case is a decision Jev makes in forge,
with its state built the way `forge_jev` builds it for that site and its label taken
from what happened afterwards:

| slice | question | label |
|---|---|---|
| `routing` | will the first attempt at this task pass review? (state adds the dwarf and reviewer models) | the final status of the first real attempt (see below) |
| `routing` | which difficulty tier is this task? | the tier the orchestrator or planner declared. This is agreement, not an outcome |
| `retry` | will this retry pass, given the review findings it was handed? (state adds the attempt number and the previous review) | the final status of that attempt (see below) |
| `review` | will the independent reviewer pass this diff? (state names the reviewer's model, effort and harness) | the QA verdict. A diff whose reviews disagreed is dropped |
| `review` | will most of the lines this diff adds stay in the code, unrewritten and unreverted? | from `outcomes`: at least 80% of the added lines still blamed to the task's commits at the horizon, and no revert. Only the review of the diff that landed gets it |
| `review` | what is the most severe problem the reviewer will find? (`none`, `P3` to `P0`, the contract's scale) | the worst CONFIRMED finding, only when every CONFIRMED finding carries a severity and none is UNSTATED. A review whose findings cannot be fully read gets no label rather than a wrong `none` |
| `drift` | is this undeclared file likely to need editing? | whether the passing attempt changed it. Negatives are undeclared files near the task, plus random ones |
| `citation` | do the places this review cites appear in this diff? | the review paired with its own diff, or with another task's diff from the same repo that shares no file |
| `memory` | is this recorded fact worth including for this task? | the fact's anchor is a file the task edited (true), or lies in an area it never touched (false). Anything in between is left out |

The reviewer is part of the review state because strictness differs by reviewer: the
same kind of diff passes far more often under one reviewer than another, so a label
means little without knowing who gave it. Routing and retry states also carry a `size`
block (`prompt_chars`, `declared_files`, `plan_tasks`, `deps`, `decompose_level`, from
`forge_dataset/states.py`), since task size moves the first-try pass rate more than anything
else in the history.

An attempt is labeled by the last execution that carries its number, because a QA-only
rerun keeps the number. Refunded and infra-stopped executions spent no attempt. PASS is
true and FAIL is false. TIMEOUT is false only when the implementer's own dispatch ran out
of time. Everything else says nothing about the implementer and is left out, counted
under `censored` in `manifest.json`:
- a reviewer's TIMEOUT or ERROR
- a harness crash
- forge's own failures between dispatches
- UNKNOWN, INVALIDATED, INTERRUPTED

A later success is never labeled as the first attempt's.

Decisions with no outcome to label them are left out rather than labeled by opinion.
These are QA effort sizing (recorded until 2026-10-17) and the sites removed on 2026-10-27
(the five routing rubrics, review triage, verify flake triage, same-wave coupling), which stores from
before then still hold but no export labels. See
[decision models](decision-models.md#tried-and-removed).

Routing cases of tasks routed with `plan --explore` add `route` to their metadata: the
candidates, the pool's own pick, the choice, its propensity, and `followed`, which says
whether attempt 1 really ran the chosen spec (an approval-gate edit or `retry --dwarf` can
replace it). `assignments.jsonl` lists every such decision with its first attempt's outcome
or censoring reason, including tasks no case was exported for. It is the randomized cohort,
free of the export's own filters.

Review cases carry `gate` in their metadata: what forge's severity gate decided for that attempt's review, per
attempt (`accept`: reviewer FAIL, forge PASS; `fail`: reviewer PASS, forge FAIL; `keep`: forge agreed), or null
when the attempt has no `qa.gate` (a run from before the gate was always written). The label stays the reviewer's
raw verdict, so counting reviews with `passes` true and `gate` `fail` per reviewer measures how often a reviewer
applies a threshold of its own.

Review cases whose attempt also had a shadow review (`plan --shadow-qa`) add `shadow` (its
verdict, reviewer and worst finding) and `consensus` to their metadata. Only a shadow that
finished on an untouched snapshot and reviewed the same commit counts. The primary
labels never change, because `qa_shadow` dispatches are not reviews of record.
`./forge dataset status` prints the agreement rate, overall and per model pair.

A dispatch with `session_continue` set is left out of every slice built from QA rows
(review cases, citation cases) and out of the shadow agreement pairs. That covers a
continue that succeeded and one that failed after printing a verdict. A fresh fallback
dispatch in the same round has `session_continue` null and stays in. The slices have no
switch that puts the continued reviews back, so a group never mixes the two. Agreement
still selects the attempt's last verdict-bearing primary, and then drops the pair when
that primary continued a session: an earlier fresh verdict does not stand in for it.
`./forge dataset status` prints the number of continued reviews and the number of failed
continues on their own lines whenever either is non-zero, including in a store with no
shadow review. The experiment's comparison reads the `dispatch` events (`session_continue`,
tokens, verdicts, attempts), not these slices.

`meta.jsonl` records each case's slice, run, repo and label source. It also holds hosted
Jev's own answers where forge recorded them, as baselines that are never part of a case.
Routing and retry cases add:
- `decision_provenance` (the plan's) and `outcome_provenance` (the attempt's)
- `code_changed`
- the plan `options`
- `started`

Routing cases also add how the task went:
- `attempts_observed`
- `raw_verdict`
- `gate_pass`, a reviewer FAIL the severity gate accepted
- `gate_fail`, a reviewer PASS the gate turned into FAIL (a blocking CONFIRMED finding); false when there is no first attempt
- `first_raw_pass_attempt`
- `human_accept`
- `stop_reason`: `passed`, `accepted`, `noretry`, `interrupted` or `no_pass_observed`

A final FAIL is not proof a task cannot pass: the retry budget ended the observation.
The output defaults to `<data>/exports/forge-decisions/` (`0700`, files `0600`). It holds
prompts, diffs and reviews from your repos, so keep it out of public repos and pass it
only to local models. Builds are deterministic for a given store and `--seed`.

## Routing

`forge dataset routing` answers "which model should this tier use?" from the store, in two
tables kept apart because they answer different questions.

**Observational.** Every task's first attempt, by declared tier and the model and effort that
ran it (resolved, so `sol` and `gpt-6.2-sol:medium:codex` share a row):
- first-try pass rate with a Wilson 95% interval
- the share that passed review at some attempt, or that a human accepted
- unfinished tasks
- attempts per task
- the implementer's median runtime

Routing chose who ran what, so a model sent the hard tasks looks worse here than it is.
Runs made with Fractal (removed in 0.23) are left out, since their dispatches have identities of their own.

**Randomized.** The `plan --explore` draws, one row per (tier, pool pick, neighbour) pair.
Round-robin pools make the pair differ between rows, and a model has no chance at all
outside its own pairs, so pairs are never pooled. For each arm:
- assigned tasks
- first-try pass as a Hajek (self-normalized inverse-propensity) mean
- Kish's effective n
- attrition: tasks not run as assigned, and tasks with no outcome
- runtime

Every task stays in the arm it was *assigned* (intent to treat), whatever the approval gate
or a retry did afterwards. A task is bound to the last draw recorded before its first attempt
started, so a later re-plan never relabels it. Draws from before the two-candidate rule
(a pick among every spec of the plan) have no pair and are counted, not compared.

**The decision rule** is fixed in advance and only advises. A pair is judged once, at the
first of 30, 60 or 120 neighbour assignments it reaches, on exactly the assignments up to
that point. The interval is a run-cluster bootstrap, shown only with at least 10 neighbour
assignments across 3 runs.
- For a **low** pair the neighbour is the stronger model: switching is advised only when the
  interval is above 0.
- For **medium** and **high** pairs it is the cheaper one: it is called non-inferior when the
  interval's lower end is above -0.10 and its runtime is lower.

At the default `--explore 0.2` a row changes model 10% of the time, so a pair needs weeks of
normal use to reach its first window.

## Outcomes after merge

Every other label comes from a reviewer. `forge dataset outcomes` adds one that does not,
read from the repo's history after the fact. `integrate` merges the run branch with
`--no-ff` and fast-forwards your branch to that merge, never squashing, so each task's
attempt commits land as they are and `git blame` still attributes a task's lines to them.
For every integration, and every task it brought in, the harvester records:

- **Survival:** of the text lines the task added (`base_ref..reviewed_commit`), how many
  are still attributed to the task's commits at the horizon, per file. A deleted file
  counts as none surviving. Binary files are skipped, and a task that only deleted lines
  is `no_additions`.
- **Reverts:** later commits whose message says `This reverts commit <sha>` for one of the
  task's commits, its merge or the integration.
- **The horizon:** the last commit on your branch's first-parent chain, after the
  integration, dated before `integrate` + N days. The branch is resolved once, and the
  chain is walked by position, so commit dates out of order cannot skip a commit.

**Followed where it went** (#120). When the branch `integrate` advanced is gone, or the
integration is no longer on its first-parent chain, the harvester looks for it in every other
branch (local, then remote, never forge's own `forge/` branches): the commit where it entered
a branch's first-parent chain, a merge or the integration itself, is where the horizon is walked
from, on that branch. The outcome records `followed` (the branch) and `landed` (that commit). A
feature branch that a pull request merged and then deleted is followed this way. A run nobody
ran `integrate` for, its integration branch merged by hand, is followed the same way from its
last integration commit, and its horizon counts from when it landed (`merged_by_hand`).

Three cases leave a task without a survival count:
- **Pending:** the horizon has not been reached and no later commit has passed it yet.
  Nothing is written, and the next harvest tries again.
- **Not landed:** a run merged by hand whose integration no branch contains: not merged yet,
  or squashed. Nothing is written, and the next harvest tries again.
- **Lost:** an `integrate` that a squash, rebase or reset took off every branch. This means
  unobservable, not failed; `lost_cause` says whether its branch was deleted (`branch_gone`)
  or rewritten (`off_branch`).

**When it runs.** The end of every `run` (unless it was interrupted) and every `integrate`
harvests that plan's repository: bounded by `FORGE_OUTCOMES_TIMEOUT` seconds (default 20; it
starts no new integration after that, and is killed 10 s later), never changing the exit code,
with its errors in `errors.log`. `FORGE_OUTCOMES=off`, or the dataset off, skips it. A new
integration cannot have reached its horizon, so what it records is older work coming due. Every
harvest that writes leaves `outcomes.last` in the dataset dir, and `forge dataset status`
prints the outcomes recorded by status and what the last harvest did.

The rid names the integration, the reviewed commit and the horizon, so harvesting again
adds nothing, and two horizons are two outcomes. Survival describes the diff that landed,
with every retry in it, not the first model the task was routed to. That is why the
exporter attaches it to that diff's review.

Each verification event also records the commit it verified (`verification.commit`, named
before any early return), so a FAIL or UNVERIFIED result can be joined to its code too.

## Reviewer report card

`forge dataset reviewers` joins the survival outcomes above to the reviews that let the work
through. For each reviewed commit with an outcome at the horizon (`--horizon-days`, default 14,
only outcomes recorded at exactly that horizon), every primary reviewer (role `qa`) that gave
that attempt a PASS is credited with one landed outcome. A row is keyed by the reviewer's alias,
or its model when no alias was recorded, as the forge-ui Models view keys it. A landed outcome
**did not hold** when a later commit reverted it, or when under 80% of its added lines were kept
(rewritten): the export's `survives` rule.

- The rate of work that did not hold has a Wilson 95% interval, shown only from 10 landed
  outcomes on. Below that the row reads `not enough data (n/10)`, and the JSON has
  `enough: false` with `rate` and `ci` null.
- A shadow review's PASS decided nothing, so it is not credited. Work that landed after a FAIL
  (the severity gate or a human accepted it) and work with no recorded review are counted as
  unattributed. `lost` and `no_additions` outcomes are skipped.
- Survival is only followed for parallel integrations, so solo runs and hand merges are not here.
- It only advises: nothing that routes a task or builds a prompt reads it.

forge-ui shows the rate as the Reviewers table's **Did not hold** column, through
`GET /api/models/reviewers`, which runs this command with `--json`.

## Risk beside difficulty

A plan event's `tasks.<id>.risk` is the task's `tasks/<id>/risk` rating (`low`, `medium`,
`high`, or null when it was not rated), recorded beside its difficulty. Nothing routes on it.
`forge dataset risk` counts each task once, as its run's latest plan revision rated it:

- how many tasks are rated, how many have a risk equal to their difficulty, and Cohen's kappa
  between the two. A rating that only echoes difficulty adds nothing, and the question stops there.
- per (difficulty, risk) cell: tasks; first attempts that passed; tasks whose primary review
  found a CONFIRMED P0 or P1; landed work (`forge dataset outcomes`, the longest horizon followed)
  and how much of it did not hold. A cell under 10 tasks is flagged rather than read as an answer:
  outcomes take 14 days, and low difficulty with high risk, the case that matters, is rare.

## Inside a tier

`forge dataset tiers` asks whether a tier, `high` above all, mixes tasks that behave very
differently, before anyone adds a tier. It reads the tasks `routing` counts (first attempt says
something about the implementer, old Fractal runs left out) and changes nothing in a run. Facts come in
two kinds, reported apart:

- **plan time**, known before dispatch, so a rule could route on them: declared files,
  dependencies, wave, and the size of the task's prompt in KB;
- **afterwards**, known only once the first attempt ran, so they can explain a result but never
  route one: lines in that attempt's diff and files it changed.

Outcomes are first attempt passed, attempts taken, and unfinished (never passed, not accepted).
Per tier and fact:

- **bins**: the tier in thirds of the fact, each with tasks, runs, first pass (Wilson 95%), mean
  attempts and unfinished. Descriptive only: a run's tasks are correlated and routing chose who
  ran what.
- **held out by run**: runs go to 5 folds by a hash of their id. On the other folds, each
  threshold at the training values' quartiles is scored on outcomes adjusted for the implementer
  (an outcome minus its model's mean in the tier, shrunk toward the tier mean by 5 tasks), so a
  weaker model mix is not read as harder tasks. The best threshold and its direction are applied
  to the held-out runs. `lift` is the held-out difference between the side predicted higher and
  the other, in the outcome's units (points for rates, attempts for attempts): above 0 means the
  direction learned elsewhere held. The interval resamples held-out runs. It is omitted under 10
  runs, or when no threshold leaves 5 tasks on each side.
- **repos**: first pass per repo with 10 or more tasks in the tier, and the implementer-adjusted
  residual with a run bootstrap. Not held out: a repo's runs mostly stay in it.

Label noise is measured blind and never by the report itself, since rating costs model calls or a
person's time. `--sample N --out DIR` writes N past prompts, one task per run before any run gives
a second, to `DIR/prompts/<n>.md`, with `DIR/sample.tsv` mapping each number to its run and task.
The tier is not in either file, but a prompt can name it (2 of 663 did on one machine), so tell the
rater to ignore that. The rater writes `DIR/ratings.tsv` as `<n><TAB>low|medium|high`, and
`--blind DIR` reports the agreement rate with the recorded tier (Wilson 95%), Cohen's kappa and the
confusion table. Lines naming an unknown number or an invalid tier are counted, not guessed.

## Paired reviews

`forge dataset pairs` reads the usable shadow pairs (as `status` counts them) and groups them by
the two reviewers' recorded harness, model and effort, each pair ordered lower effort first
(side `a`), then by model name:

- `effort`: the same model, at another effort or through another harness
- `model`: another model of the same family (`forge-shadow.py`'s families)
- `family`: another family
- `control`: identical settings. Their disagreement is the noise the others are read against,
  and a control is never an effort comparison

Per pair of settings: `pairs`, `agree`, `agreement` with its Wilson 95% interval `ci`, and
`enough` from 30 pairs, the bar `forge dataset routing` uses. `only_a` and `only_b` count
blocking findings (CONFIRMED at the attempt's threshold or worse, or unlabelled) that the other
side did not name: nothing of it in the same file within 10 lines. An unlocated finding is always
unique, and a finding both sides name at different severities is not. `tokens_ratio` and
`time_ratio` are the medians over pairs of b's input plus output tokens and elapsed time as a
multiple of a's. A unique find is not a correct one: whether it was real is judged afterwards,
from outcomes or hidden tests. It only advises.

## Finding facts

A reviewer ends each finding's first line with `{reach=… origin=… evidence=…}`. Each QA dispatch
records it beside the finding's severity and status as `findings[].facts` = `{reach, origin,
evidence}` (a value that is not one of the fact's words is null), and the finding's `head` has the
suffix cut. A finding without the suffix has no `facts` key. No task's gate decides on them yet:
`forge dataset facts` measures whether one should. A final review's gate goes by the reach
(`gate --kind final`), and only its prompt has the reach `hostile`.

- **Coverage**: findings and reviews that carry facts, each fact's values, and reach by severity.
- **Agreement**: for every usable shadow pair (as `status` counts them), the findings both
  reviewers name (same file, lines at most 10 apart, nearest first). Severity and each fact are
  compared where both reviewers gave a value, as a raw share and as Cohen's kappa: severity has
  four values and reach three, so raw agreement alone would flatter reach.
- **Rules**: the review each task attempt ended on, replayed through the severity gate with and
  without a rule (the threshold its `qa.gate` recorded, else the plan's). `unusual`: reach=unusual
  does not block unless P0. `existing`: origin=existing does not block. `both`. A rule only
  releases a CONFIRMED or UNSTATED finding that has a severity; an unlabelled one still blocks.
  Counted: reviews that would have passed, and the attempts after the first such review that
  would not have run. Up to 50 released findings are listed with their run, task, attempt and head.

The replay without a rule is the gate itself. It agreed with every recorded gate decision on one
machine's store (545 of 545), so a difference is the rule's.

## Plan forecast

`forge dataset forecast <plan>` reads the plan's `tasks.tsv` (the declared tier from
`tasks.declared.tsv` when there is one) and, for each task not yet MERGED, looks up past tasks
that ran at the same tier on the same resolved model. The effort must match too when the task's
spec names one. It uses the same task history as `forge dataset routing`, without the plan's own
run.

- Tokens are input plus output (cached input is not added again), summed over every implement
  and review dispatch of the task, retries included. Time is the sum of those dispatches'
  durations. Both show median and p90 (nearest rank).
- The first-try PASS rate has a Wilson 95% interval. Tasks below 50% are flagged as likely to
  need a retry. Under 5 past tasks the row reads `not enough history (n/5)` and the JSON has
  `enough: false` with no rate.
- Totals add up the per-task medians and p90s, the wall time by wave (the slowest task of each
  wave), and the expected number of first-try passes.
- It never creates the store, and prints nothing when the store is missing or has no history.

`forge-parallel.sh run` prints the same block before it dispatches, shortened: the tasks without
enough history share one line instead of a row each, and when no task has enough, the whole block
is one line pointing at `forge dataset forecast <plan>`. It runs with a time budget
(`FORGE_FORECAST_BUDGET_S`, default 3 seconds; `inf` means no limit), prints one line and moves on if reading the
history takes longer, never prints errors and never changes the exit code. `--no-forecast` or
`FORGE_FORECAST=off` turn it off. The block is written to the plan as `forecast.json` and
recorded once as a `forecast` event, so it can later be compared to what the run did.

The history is observational: harder tasks tend to go to stronger models, so a rate describes
what happened to similar tasks, not what a model would do on this one. It only advises: nothing
that routes a task or builds a prompt reads it.

## Importing old runs

`import` reads run dirs that predate live capture through the same readers. An execution
seen both live and imported collapses to one event. Old dirs have no begin-time snapshot,
so the importer will not guess which execution wrote a mutable file:

- The **newest** task attempt gets the task dir's current files, flagged `legacy`.
- **Earlier** attempts get only what is immutable:
  - their own dispatch dirs
  - the diff QA was shown (the last `` ```diff `` block of the QA prompt)
  - the status that `attempts.tsv` logged, or failing that, the QA verdict, with
    `status_source` saying which
- Unfinished executions (still running, or killed) are skipped. The first write of a rid
  wins, so importing one now would block the real outcome that live capture records when
  it ends. Re-import the dir afterwards to fill anything live capture missed.
- Repos under temp dirs (test runs) are skipped unless `--include-temp` is given.
- Archives are extracted to a temp dir and mapped back to their original path. The legacy
  run id hashes that original path, so the archive and the original dir agree on it.

- **Import is strict when a caller must know.** `importer.import_run` is strict by default and
  `forge runs rm` relies on it: it stores through `record_strict`, which raises (and the deletion
  stops) if any event, blob included, was not stored, or any part of the run could not be read,
  instead of treating an unreadable file as absent. Live capture stays fail-open. Interventions import by content, not by time of capture:
  `tasks/<id>/escalations.tsv` (four or five columns; a missing `source` reads as `policy`) and
  `control.log` produce the same event ids as live capture, so a re-import fills gaps without
  duplicating. A line that does not parse is reported as failed.
- **Archives describe themselves.** `archive_run` writes `FORGE_ARCHIVE.json` first
  (`format`, `original_path`, `run_id`, `dataset_uid`, `created`), then `FORGE_ARCHIVE_EXCLUDED.txt`, then
  the run dir under its basename. Symlinks, files over 50 MB, `review-*` snapshots and what the
  importer never reads are left out and listed in the excluded file. Importing such an archive maps
  it back to `original_path`, so its run id and uid match the original dir's; an unreadable path
  during archiving is an error, not a silent omission. The archive is written to a temp name, fsynced
  and renamed. `<role>.session` and `<role>.continue` are plain files in the attempt dir, so a
  run archive carries them and import tags the dispatch from those files.

`~/.local/share/forge/legacy/` holds archives of run dirs taken before live capture, with a
`MANIFEST.tsv`. Passing that dir to `import` reads every archive, plus the ledger copies
listed in `ledgers/REPOS.tsv`.

## Invariants

- **Never inside the repo.** Capture refuses, silently and before any write, when the store
  resolves inside the run's repo or a forge worktree. `integrate` refuses a dirty tree.
- **Never read by a prompt builder.** Memory inject, the capsule and Ripwire must not read
  the store. A reviewer that could see earlier runs' verdicts would not be independent.
  `tests/test_dataset.py` enforces that outside its own package, the dataset is only
  imported for capture. The one read is `run`'s [plan forecast](#plan-forecast), which goes to
  the operator's terminal and `forecast.json`, never into a prompt.
- **Read-only in your repos.** Capture and the harvester run only object-store git queries
  in a repo: `rev-parse`, `rev-list`, `log`, `show`, `ls-tree`, `cat-file`, `diff` between
  commits and `blame` at a commit. All run with `GIT_OPTIONAL_LOCKS=0`. None takes the
  working tree or refreshes the index. `outcomes` reads the store through a read-only
  connection and writes only what it found.
- **Private.** Prompts, diffs and logs can contain secrets. The dir is `0700` and its files
  `0600`. Do not sync it. Redaction belongs to whatever exports a training set.

## Not captured

- **Token counts for openclaude, opencode and antigravity.** Those harnesses expose none.
  They are recorded as null.
- **Dispatches refused before `begin()`** (an unknown alias, bad flags). No model ran.
- **The orchestrator's own reasoning.** Only its outputs are recorded: the task table,
  `request.md` and the approval edits visible between the planner's message and the
  declared table.
- **Counterfactuals.** Each task runs on one model, so nothing here says whether another
  model would have done better. That needs deliberate head-to-head runs.
