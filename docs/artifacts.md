# Run artifacts

[← README](../README.md) · [All docs](README.md)

What a run leaves on disk: the run directory, a decomposed plan's files, and where worktrees and branches live.

Each stage writes into the run directory, which lives **outside** the repo — anything forge
writes inside the working tree would show up in the dwarf's own diff and land in front of qa
as if the dwarf had written it.

```
<run-dir>/
  <role>.resolved     what the spec resolved to (model, effort, harness, any clamp)
  <role>.prompt       the exact prompt sent
  <role>.cmd          the exact command line executed
  <role>.log          full transcript
  <role>.clock        when the log grew: one `<epoch> <bytes>` line per second it grew (forge-ui times codex, grok, kimi and qwen events by it; FORGE_LOG_CLOCK=off)
  <role>.last         the final message — read this first
  <role>.infra        only after an infrastructure failure: class, retry_after, detail, harness, model
  <role>.orphans      only when processes were left running after the harness exited or timed out
  <role>.settled      only when claude/openclaude stayed up on a background task after its final result and forge ended it: ended_by=grace|timeout, backend_exit=; the result stands (not a timeout)
  <role>.session      session id reported by claude, openclaude or codex; absent when the dispatch published none
  <role>.continue     only when the dispatch was asked to continue a session (a reviewer's, or an implementer's): requested=, mode=continued|failed, reason=
  <role>.skills       only with an agent or a task's skill changes: the agent, the mode used, each skill and how it was given (native, staged, inline), what was blocked and hidden, notes; for claude also loaded= and unexpected=
  <role>.skillset/    that attempt's skill set: linked skill folders, claude-settings.json, the arguments and environment it added; outside the worktree, rebuilt each attempt
  changes.diff        the dwarf's real diff, which is qa's input
```

A solo run also records, for forge-ui and for you:

```
<run-dir>/
  status              RUNNING, then PASS|FAIL|UNKNOWN|NOCHANGES|INVALIDATED|TIMEOUT|INFRA|INTERRUPTED|ERROR
  request.md          with --request: the request as it was given
  origin.json         the chat that started the run (below)
  dwarf.spec, qa.spec the specs the run was given
  attempts.tsv        epoch, attempt number, status, infrastructure class, dwarf spec; one row per invocation
  pipeline.holder     the process of the run while it holds pipeline.lock: {pid, command, at, id}
  solo.out            why it stopped, when an error of its own ended it
  qa.gate, known_issues.md  the gate's decision (accept, fail or keep) and the findings the threshold tolerated
  review_fixes        on when the reviewer may repair small findings (--review-fixes, or the profile)
  review.fixes{,.diff}  what forge took from the reviewer's copy into the working tree (`taken <tree> <files> <lines>`, with ` unread <the tree before it>` over FORGE_FIX_MAX_LINES, `refused <why>`, or `left <lines>`), and the change
  review.fixes.tsv    that line for every review: epoch, attempt, the line
  retry_findings.md, changes.since.{diff,stat}  the review whose repair a second one read, and that repair
  screens/, screens.txt  the project's page with the change and without it, what stood out on it (index.json), and what the reviewer was told of it
  screens.unseen      why nobody could see the page
  qa_threshold        only with --qa-threshold: P0-P3 or none; without it the default P2 applies
```

Review snapshots (`review-*` directories, a full export of the reviewed tree) exist only while their
review runs. A dwarf's or reviewer's log copy under `attempts/` may be `<role>.log.gz` once `forge runs
compact --logs` has run: the same bytes, gzipped. See [forge runs compact](commands.md#forge-runs-compact).

Outside every repo, beside the run registry (`<config home>/forge/runs/`), `<config home>/forge/locations.jsonl`
lists every run dir and worktree forge created, with its repository, and when forge removed it. See
[forge du](commands.md#forge-du).

Plus, in the repo itself and surviving the run:

```
.forge/memory.md    what forge learned here, injected into future prompts
.forge/ledger.tsv   one row per dispatch, ever; never injected
```

A decomposed run adds:

```
<plan-dir>/
  goal.txt
  origin.json                          the chat that started the run (below)
  tasks.tsv
  waves.tsv, deferrals.txt
  tasks/<id>/{capsule.md,prompt.md,dwarf.*,qa.*,changes.diff,status}
  repos.tsv, tasks/<id>/repo.name, repos/<name>/   a run in several repositories only: which they are, which one a task changes, and what each has of its own ([below](#a-run-in-several-repositories))
  extensions.json, extensions/<id>/    the app's extensions that the plan can use, as they were when it was made, with their skills ([extensions in a run](extensions.md#in-a-run))
  tasks/<id>/extensions                the ids of those that the task uses
  tasks/<id>/run                       executable a dwarf cell of `script` runs
  tasks/<id>/script.log                stdout and stderr of that command
  tasks/<id>/attempts/script-<hex>/    one script run (16 hex digits): script.log, the run file, metrics.json
  tasks/<id>/attempt, attempts.tsv     attempts spent; one audit row per entry (incl. refunded stops)
  groups.tsv                           id, review, qa, members, title, goal; absent unless groups are on
  groups.frozen                        sha256 of the six columns, then each member's deps and files
  group_max_tasks, group_max_diff_kb   review-group bounds (defaults 6 members and 256 KB when absent)
  groups/<gid>/status, round, rounds.tsv, merged
                                       a review=group group's outcome; rounds.tsv is round, epoch, status, implicated, qa spec
  groups/<gid>/candidate.base, candidate.commit, fingerprint, members.tsv, members.paths, combined.diff
                                       the candidate the one review read; members.tsv is round, task, commit, attempt
  groups/<gid>/qa.input, qa.last, qa.out, qa.gate, qa.round-<n>.last, known_issues.md, infra.txt
  groups/<gid>/attribution.json, decision.md, decision.<round>.md, conflict.files
  groups/<gid>/attempts/qa-<id>/group.round
                                       the round that QA dispatch reviewed, read by a dataset import
  groups/<gid>/settled.round, settle.tasks, retries.used, invalidated.reason, review.base, merge.out, group.out
  tasks/<id>/reviewed.commit, source.fingerprint
                                       the commit and worktree fingerprint a review=group member stopped at
  tasks/<id>/settled.group             gid and round, once a group FAIL judged this member
  tasks/<id>/known_issues.md, qa.gate  findings the threshold tolerated, and the gate's decision (accept, fail or keep)
  tasks/<id>/accept.tests.json, .md, .log
                                       run --on-decision accept: the affected tests run before an unattended accept; .md when they failed and the task was not accepted
  sweep/plan.json, plan.md             run --sweep: the fix tasks, their findings, and every finding left out with its reason
  tasks/<id>/sweep.json                a fix task's findings (S1, S2, ...), each with its source task and key
  tasks/<id>/sweep.outcome.json        what the fix task's review said of each, written when it merged; forge issues reads it
  tasks/<id>/qa-screens/               the project's pages as the task's review saw them, with the change and without it, and what stood out (index.json); screens/ in groups/<gid>/ and in a whole-run review is the same for those
  tasks/<id>/screenshots/              the pages once the task had merged
  screens.unseen                       why nobody could see the pages of this run
  tasks/<id>/sweep.ahead.json          run --sweep-ahead: the open findings this task was handed
  sweep_ahead                          run --sweep-ahead is on for this plan
  tasks/<id>/setup.out, setup.commit   what the worktree setup (`.forge/setup`) printed, and the commit it last succeeded at; the integration checkout's are in tasks/_integration/
  tasks/<id>/setup.unfinished          only until the setup has ended, however it ended: a run that was stopped meanwhile does it once more when it goes on
  tasks/<id>/guard.txt                 what forge observed about the implementer (self-commit, orphans, promises)
  tasks/<id>/infra.txt, resume, noretry  infrastructure stop record (<role>.infra plus stage=); QA-only resume marker; no-progress marker
  tasks/<id>/answer.judged             the last retry kept its code, and a reviewer judged its answer to the findings; the next retry that keeps it is not reviewed
  tasks/<id>/<role>.harness            only while a guarded dispatch runs: its harness's pid and start time, for forge-guard.py stop
  tasks/<id>/qa_threshold              optional per-task blocking threshold: P0-P3, or none (P3; exempt from a looser plan threshold)
  tasks/<id>/escalations.tsv           epoch, attempt, from-spec, to-spec, source (policy|retry|pin|fallback); older rows have 4 columns
  tasks/<id>/running.tier              tier<TAB>spec<TAB>epoch: the tier the task runs in, written at each assignment (plan, escalation, pin, retry --dwarf, lateral move); the newer of it and route.jsonl's last pick counts, and neither once the task runs another spec
  agents.json                          the agents the plan names, frozen with their skills' folders and hashes; the agent per role and tier; skills tasks force
  tasks/<id>/agent                     the task's own agent per role (dwarf=ui, qa=-), from --task-agent or forge control agent
  tasks/<id>/skills                    the task's forced (+S) and blocked (-S) skills, qa: or dwarf: in front for one role
  tasks/<id>/<role>.agent.json         the agent spec of the task's current attempt (forge-dispatch.sh --agent-spec)
  tasks/<id>/escalation.pin            a human's one-shot model for the next full retry: one dwarf spec on one line
  tasks/<id>/escalation.pin.applying   the pin while a retry has claimed it; removed once the retry is recorded
  tasks/<id>/answers.jsonl             one JSON line per question the user answered: at, attempt (the one that asked), question, answer
  tasks/<id>/retry_findings.commit     commit the carried review judged
  tasks/<id>/retry_findings.session    session id of that review, when it recorded one
  tasks/<id>/retry_findings.resolved   that review's resolution (harness=, model=, effort=)
  tasks/<id>/changes.since.diff        diff from that commit to the one under review; omitted when there is no such range
  tasks/<id>/changes.since.range       the two commits, full hashes
  tasks/<id>/changes.since.stat        diff --stat of that range
  tasks/<id>/review.fixes{,.diff}      what plan --review-fixes took from the reviewer's copy (`taken <commit> <files> <lines>`, with ` unread <the commit before it>` over FORGE_FIX_MAX_LINES, `refused <why>`, or `left <lines>` when it reported no fix), and the change
  tasks/<id>/review.fixes.tsv          that line for every review, since the next one replaces review.fixes: epoch, attempt, the line
  tasks/<id>/qa.once                   the spec that reads such a repair, for the attempt's second review alone; absent when the task's own reviewer does
  tasks/<id>/retry_findings.fixes.diff what the last reviewer repaired and forge did not take, for the next attempt to go on from
  tasks/<id>/review_sessions.tsv       one row per review round while plan --reviewer-session is on: round, attempt, mode, reason (not-sampled for a task --reviewer-session-rate left out), session id
  tasks/<id>/implementer_sessions.tsv  one row per attempt while plan --implementer-session is on: row, attempt, mode (continued|fresh|failed), reason, session id
  tasks/<id>/reviewed.dwarf.{session,resolved}   the implementer session that made reviewed.commit, and what it ran as
  tasks/<id>/retry_findings.dwarf.{session,resolved}   the same, carried beside the retry findings; what --implementer-session continues
  tasks/<id>/retry_budget, retries.used   live per-task retry budget (a number); retries spent (kept after the run)
  results.tsv                          id  status  branch
  timeout, qa_threshold, verify_retries  options remembered from plan/run/retry/review flags (also escalate_after); no qa_threshold file means the default P2
  escalate_effort                      on: the retry policy's effort step (--escalate-effort; absent = off)
  infra_backoff, infra_fallback        --infra-backoff's shape; on while --infra-fallback is set
  max_parallel                         the concurrency limit: written by each run from --max-parallel, changed live by forge control
  reviewer_session                     holds on; present while plan --reviewer-session is on
  reviewer_session_rate, reviewer_session_tasks   --reviewer-session-rate's share, and the task ids it picked (one per line)
  implementer_session                  holds on; present while plan --implementer-session is on
  review_fixes                         present (empty) while plan --review-fixes is on
  <final-review-dir>/review.meta       final-review-<epoch>-<pid>/ or integrate-*/final-review/; base=, tip=, source=, spec=, threshold=, integration=, previous=, since=; session= and session_reason= while reviewer_session is set
  control.log                          one JSON line per human change made with forge control, and per request outcome
  control.requests/                    retry and add requests queued by forge control: one JSON file each, removed once settled
  scheduler.live                       only while a scheduler runs: {"pid", "started"}
  drain, stop                          only while a scheduler runs: forge control drain (empty) and stop (graceful|now)
  infra.paused                         only while something is paused on infrastructure: {"scopes": [...]}
  control.lock                         the lock that serialises changes to the plan's control files, created by whichever takes it first (forge control, the scheduler or an escalation record) and left in place
  retry_budget, infra_budget           only while a scheduler runs: its live budgets (a number each)
  after                                absolute path of the plan this one follows (`plan --after`)
  after.accepted                       only with `plan --after --at`: the accepted.integration of that plan as this one was planned; integration.base has it in it
  integration.base                     commit the integration branch started from
  verification.{status,exit,log,command,fingerprint}   the combined verification, absent until a task has merged; status PASS, FAIL, STALE (a merge moved accepted.integration past verification.commit), UNVERIFIED or INTERRUPTED (a signal stopped it)
  verification.{flaky,retry.log}       only when a failing command passed on rerun (lanes: flaky alone, per lane)
  verification.commit                  the integration commit that was verified
  verification.runs.tsv                one row per run of the verify command or of a lane (below)
  verification.run-<n>.log             single command: each run's own copy of its log
  verification.lanes.json              lanes only: every lane's state, runs, step and tests, rewritten as they change
  verification.lane.<name>.log         lanes only: the lane's run in progress
  verification.lane.<name>.run-<k>.log lanes only: each finished run of the lane
  verification.coverage.txt            suites the verify command does not run (advisory)
  verify_cmd, verify.d/                the plan's --verify command, or its --verify-lane lanes (one file per lane)
  verify_parallel                      lanes run at once (--verify-parallel; default 3)
  decomposition.json                   the split decisions of this plan's tasks: nodes (decision atomic|split|bounded, reason, by, at, limits_used); a root plan also holds limits (depth, children, nodes) and frozen
  auto_split, split_planner            present while run --auto-split is on; the planner it asks (--split-planner)
  on_decision                          run --on-decision: stop, split, accept or split,accept (an unattended auto --approved writes split,accept)
  later.json, chain.json               the stages a planner proposed after this plan; the stage this plan is, the first and the previous plan (written by next)
  tree.slots/                          root plan only: one lock file per task the whole tree may run at once (--max-parallel)
  tasks/<id>/sub/                      the subtasks of a split task: a plan dir of its own (tasks.tsv, run_id <run>--<id>, tasks/...), plus parent.json (task, run_id, start keep|fresh, by, at, reason)
  tasks/<id>/sub.merged                commit of the subtasks' work, once it is on the task's branch
  tasks/<id>/sub.waiting               the subtasks the task waits for, one per line (the task is BLOCKED and spent no attempt)
  tasks/<id>/sub.kept                  --decide split=fresh: the commit of the earlier work, kept on refs/forge/kept/<run>/<id>
  tasks/<id>/sub.out                   output of the subtasks' run
  tasks/<id>/split.prompt, split/      the question asked of a planner about this task, and that dispatch (planner.prompt, planner.out, planner.last)
  tasks/<id>/split.reason, split.refused   why the planner kept the task whole; why proposed subtasks were refused
  tasks/<id>/decisions.tsv             also holds `retry=1 split` or `retry=1 split=fresh`: the decision to split
```

`verification.runs.tsv` is tab-separated, one row per run: `n`, `kind` (`initial` or `rerun`; runs
from before 2026-10-27 can also hold `jev_retry`), `exit`, `tree_changed` (`0`/`1`), `duration_s` and `log`. With
lanes each row has two more columns, `lane` and `started` (epoch seconds); lanes run side by
side, so `tree_changed` is `1` only when the whole verification was a single lane run that
changed the tree (`verification.lanes.json`'s `mutated` says whether it changed at all). In lanes
mode `verification.flaky` holds `lanes=<names>` and, per flaky lane, `<lane>.first_exit=` and
`<lane>.retries_used=`.

with worktrees and branches at:

```
<repo>/../.forge-worktrees/<run-id>/<task-id>    worktree
<repo>/../.forge-worktrees/<run-id>/_group-<gid> group-review candidate; there until the group has merged and the run ends
forge/<run-id>/<task-id>                         task branch
forge/<run-id>-integration                       integration branch
<repo>/../.forge-worktrees/<run-id>--<task-id>/<subtask-id>   a subtask's worktree (its run id is <run-id>--<task-id>)
forge/<run-id>--<task-id>/<subtask-id>           a subtask's branch
forge/<run-id>--<task-id>-integration            the subtasks' integration branch, merged into forge/<run-id>/<task-id>
<repo>/../.forge-worktrees/<run-id>/_repo-<name>/<task-id>   a task's worktree in another repository of a run in several, beside those of the first
```

Where you cannot make a folder beside the project, `.forge-worktrees` stands in forge's own data folder instead, one for each project:
`~/.local/share/forge/worktrees/<project>-<key>/.forge-worktrees/` (`FORGE_DATA_HOME` moves it). So it is in a dev container, which
mounts the project in `/workspaces`: that folder is root's. The plan's `wt_root` file has the folder of its run.

A group review's files are what each outcome writes. The rules are in
[Groups and group review](../references/decompose-opt-in.md#groups-and-group-review-opt-in).

`control.log` lines look like
`{"at": 1761200000.5, "actor": "ui", "action": "set", "task": null, "key": "qa-threshold", "value": "P2", "previous": "P1"}`
(`actor` is `cli` or `ui`; `action` is `set`, `pin`, `unpin`, `drain`, `resume`, `stop`, `retry` or
`add`; `key` is the control's name, or `pin`; `task` is null for a plan-wide control). A queued
`retry` or `add` also carries its `request` id, and the scheduler later appends the outcome under
the same id:
`{"at": 1761200030.1, "actor": "scheduler", "action": "retry", "task": "docs", "key": null, "value": "sol:high", "previous": null, "request": "…", "outcome": "refused", "reason": "the task is running"}`
(`outcome` is `applied` or `refused`). `scheduler.live`, `retry_budget`, `infra_budget`, the
per-task `retry_budget`, `drain`, `stop` and `infra.paused` exist only while the scheduler is live:
it publishes the flags it was given when it starts, re-reads them at every decision and removes
them when it stops, which is why `forge control` refuses a budget change, a drain or a stop outside
a live run. A request still queued then is refused (`run ended`, or `left by an earlier run` at the
next start). See [live controls](decomposed-runs.md#changing-a-run-while-it-works).

`infra.paused` holds one entry per paused scope: `scope` (`all`, `harness:<h>` or
`model:<h>/<m>`), `class`, `harness`, `model`, the `tasks` it holds, `cycle` (which wait this is),
`until` (epoch seconds, null while not waiting) and `exhausted` (its waits are used up).

The worktree root is a **sibling of the repo, never `TMPDIR`**. Isolated worktrees are never
pushed, so a temp root that gets cleaned takes the only copy of that work with it.

## A run in several repositories

`repos.tsv` has a line `name<TAB>path` for each repository of [such a run](decomposed-runs.md#a-run-in-several-repositories),
the first being the plan's `repo`; a plan without the file works in one. `tasks/<id>/repo.name` says which one a task changes. The files
above are those of the first repository, and those of each other one are in `repos/<name>/`: `repo`, `repo.identity`, `wt_root`,
`integration.base`, `accepted.integration`, `setup_cmd`, `verify_cmd`, `verify.d/` and `tasks/_integration/`. What the checks said and how a
branch took the work in is in `repos/<name>/` for every one of them, the first too (`verification.*`, `integrated`); at the top the same
names say it of all together. An `integrate-<epoch>-<pid>/` has `repos/<name>/integrate.result` in the same way.

Every repository has the run's branches, under the same names, and the worktrees of all of them are in one folder, beside the
first.

## The chat that started a run

`origin.json` in a run directory says what started the run. forge writes it once, while it makes the directory, because only then
can anybody tell; the dashboard app [opens the chat](dashboard.md#the-chat-that-started-it) from it. It has one of three `kind`s:

- `chat`: a planning chat, `forge run plan --chat`: `chat` is its folder, `title` its title and `message` the number of the goal in it.
- `session`: an agent that ran forge in the shell of its own session. `harness` is which one, and `session` the id of its session,
  where the harness tells its shell: Claude Code and Codex do, and so do Pi, Kimi Code, Copilot CLI and Qwen Code; openclaude, opencode,
  Grok Build, Antigravity and Mistral Vibe do not. `dir` is the folder it was in, `home` the harness's own folder when that is not the usual one, and `file` the
  session's own file, which Pi names.
- `hand`: a person, in a terminal.

`at` is when, in seconds since 1970, and `terminal` names the app's terminal that it happened in. Codex can run the commands of all its
terminals from one background process, which knows only the first of them: then there is no `terminal`. A run that goes on from another
one, `--after` or `next`, has the origin of that one, unless an agent's session starts it. Nothing of the chat itself is copied, and
the file stays on your computer: it is in no export and no dataset.
