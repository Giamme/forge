# Solo runs

One implementer builds the request, one reviewer checks the change, and forge prints both reports.
Hand the request over as it was given: forge keeps it as `request.md` in the run directory, and both
roles read it word for word, with the acceptance criterion `auto` gives a one-task plan.

```bash
bash <skill_dir>/scripts/forge-solo.sh [<run dir>] [--repo <dir>] \
  --profile <name> | --dwarf <spec> [--qa <spec>] \
  --request <file> | --request - <<'FORGE_REQUEST'
```

Without a run directory forge makes one beside its plans and prints it; one you name must be outside
the repository. `--repo` is the current directory unless you say otherwise. A request that is already in a
file needs no copying: pass its path. Writing a pasted one out again takes a session about two seconds per
1,000 characters. Useful flags:

| Flag | What it does |
|---|---|
| `--approach <file>` | an approach the user agreed to; both roles read it beside the request |
| `--review-fixes`, `--no-review-fixes` | the reviewer repairs small findings itself ([below](#what-the-reviewer-repairs)); a profile may turn it on |
| `--qa-threshold P0..P3` | the least severe finding that fails the run (default `P2`) |
| `--yolo-dwarf`, `--yolo-qa` | remove that role's fence; only on the user's word |
| `--timeout <seconds>`, `--no-memory`, `--dry-run`, `--ui`, `--no-ui` | as in a decomposed run |

A profile routes the run by the size of the request, as it does a one-task plan: its medium tier builds
up to 3,000 characters (code blocks not counted), its high tier anything larger. In a repository that
holds no program yet a request goes to the high tier at any size, and the implementer is told to build a
whole program and to work out what the request leaves open, unless the request brings the description of
a service (OpenAPI, AsyncAPI, a GraphQL schema or gRPC).

The older form still works: write the implementation instruction to `prompt.md` and one line about the
goal to `goal.txt` in a run directory of yours, and leave `--request` out.

## What the reviewer repairs

With `--review-fixes`, or a profile with `policy.review_fixes` (`balanced` and `lite` have it), the
reviewer may repair a small finding it confirmed in its own copy, and reports it as `[P2][FIXED]`. forge
takes the repair into the working tree, uncommitted like the rest of the change, under the rules of a
[decomposed run](decompose-review.md#fixes-in-review-opt-in): only what the findings report. A repair of more
than 200 changed lines gets a second review by the same model in a new session before the run passes, and the
run prints both. `review.fixes` says `taken`, `refused` with the reason, or `left`, and
`review.fixes.diff` holds the repair. A refused repair leaves the tree as the implementer left it, and its
findings are open again. After a `FAIL` nobody else has read a large repair: the last lines say so, so tell the user.

## After a FAIL

The change stays in the working tree. List what is still open and ask the user what to do. For another
round, commit or keep the change as they prefer, then run the same command in a new run directory with
the open findings added below the request: the implementer sees the current tree, and `existing.diff`
keeps the earlier change apart from the new one.

`--ui` opens the run in its [live view](ui.md), the dashboard app where that is installed and else
forge-ui, before the first dispatch, and prints one line to relay. It is fail-open (a view that cannot
open never changes the exit code), is not remembered, and is ignored with `--dry-run`. Ask once for a
new run; do not ask on a re-run or `--retry`.

The run directory also holds these, for forge-ui and for you:

| File | Meaning |
|---|---|
| `status` | `RUNNING` while it works, then this invocation's outcome: a verdict word (`PASS`, `FAIL`, `UNKNOWN`, `NOCHANGES`, `INVALIDATED`) or `TIMEOUT`, `INFRA`, `INTERRUPTED`, `ERROR` |
| `dwarf.spec`, `qa.spec` | the specs this run was given, one line each |
| `new_program` | `--new-program` when the request asked for a whole program (above), else an empty line |
| `attempts.tsv` | one row per invocation: epoch, attempt number, status, infrastructure class, dwarf spec |
| `solo.out` | the reason, when an error of its own ended the run |
| `pipeline.holder` | the process of the run that holds `pipeline.lock`: `{pid, command, at, id}` |

Both roles receive offline preflight before implementation starts. The runner records a
starting tree with a private index, then captures the net filesystem changes since that
snapshot, including staged, unstaged, binary and untracked files. It does not alter the
user's staging choices. `existing.diff` distinguishes pre-existing work from `changes.diff`. A run
that ends before its review (a timeout, an error, a stop) has in `changes.diff` what the dwarf had
changed until then.
Ignored files and Forge memory are outside the implementation diff. Concurrent writers
cannot be attributed reliably: keep one implementer per source tree.

QA receives the full implementation input, approach and actual diff in a disposable Git
repository. Source and review fingerprints are checked afterwards; mutations invalidate QA.
This detects mutations; it is not an operating-system security sandbox for unrestricted Bash.

The run prints `dwarf.last`, `qa.last` and the verdict when it ends, each report up to 12,000
characters (the rest is in the file it names). Preserve CONFIRMED/PLAUSIBLE labels
when relaying findings. Report scope drift and unsupported implementation claims. Do not
automatically retry. A solo run is one implementation followed by one review.

Statuses: PASS, FAIL, UNKNOWN, NOCHANGES, INVALIDATED. Exit codes: 0 completed review
(inspect verdict), 2 usage, 3 precondition, 4 dispatch failure, 5 no changes or invalidated
review, 7 timeout, 8 infrastructure failure (quota, auth, rate limit, network, empty output:
nothing was judged — fix the cause and run again; a dwarf that returns nothing *and* changes
nothing is reported as 8, not 5). The default dispatch timeout is 2700 seconds, scaled up for
`xhigh`/`max` effort (so the default planner effort gets 3600; QA defaults to `high`), overridable per model in the
registry; 0 disables that dispatch timeout. See [dispatch timeouts](../docs/commands.md#scriptsforge-dispatchsh).

The dwarf prompt carries implementer rules (no commits, no background processes, finish every
measurement before the last message). forge records what it observes: if the dwarf committed
anyway the run still reviews its changes, says so, and prints `git reset --soft <old HEAD>` —
it never resets anything itself; leftover processes (stopped) and promises of later work appear
under "implementer guard notes". The QA prompt asks for `P0..P3`-labelled findings.

forge decides the verdict from the findings, at a blocking threshold: `P2` unless
`--qa-threshold` sets another. A CONFIRMED finding at the threshold or worse, or one with no
severity, blocks: a PASS that lists one becomes FAIL. A CONFIRMED finding below the threshold
never blocks: a FAIL made only of those is accepted, and either way they are recorded in
`known_issues.md`, which `forge issues` and the sweep pick up. PLAUSIBLE findings never block.
`--qa-threshold P3` (or `none`) makes every CONFIRMED finding block.

`--qa-threshold P0|P1|P2|P3|none` sets this run's threshold and is written to `<run>/qa_threshold`
only when given. The gate, the same as in a decomposed run, writes `qa.gate` and `known_issues.md`
in the run directory. See [the verdict rule](decompose-review.md#qa-verdicts).

`--native-review` is an explicit Codex-only alternative: native review cannot accept the
custom requirements prompt or verdict instruction. Its result is informational and UNKNOWN;
it cannot establish requirements coverage. The disposable repository supplies the recorded
baseline via `--review-base`.

`--fail-first` runs the change's new tests against the code without its non-test changes
first and gives the reviewer the result (`failfirst.json`); see
[fail-first evidence](decompose-review.md#fail-first-evidence-opt-in).

When the change can show on a web page, forge opens the project's page before the review, with the change and
without it, and gives the reviewer the pictures and what stood out, such as a button that a click does not reach
(`screens/` in the run directory). A `## Screens` section in the request names other views than the start page.
When it says that nobody sees the pages, tell the user why; `forge screens on` lets forge start the project's own
server for it, and is theirs to decide. See
[what a change looks like](decompose-opt-in.md#what-a-change-looks-like).

Changes remain in the source working tree. Forge does not commit or integrate solo work.

Solo defaults to `--output summary`; `--output full` includes raw CLI output. Inspect the
logs only as needed. `forge-dispatch.sh report <run-dir>`
reports immutable attempt metrics and native usage independently of project memory. Shared
context is assembled from original requirements and approach; QA does not embed dwarf
execution instructions. Review snapshots use self-contained object packs and one checkout, with
the repo's dependency directories (`node_modules`, `.venv`, `vendor`, Mix's `deps` and the others
listed under [worktree setup](decompose-integration.md#worktree-setup)) linked in, at the root and in workspace
packages, when it has them; the prompt says what is there, and the reviewer reports `FORGE_TESTS` as in
[worktree setup](decompose-integration.md#worktree-setup). The snapshot is removed when the review ends
(`FORGE_KEEP_SNAPSHOTS=1` keeps it).

Optional [Ripwire context](ripwire.md) is enabled by default. Use `--no-ripwire`
or `FORGE_RIPWIRE=off` to disable preparation and installation offers.

A closed terminal, Ctrl-C or a TERM stops the dwarf or the reviewer and everything it started, and only
then does the run return (exit 129, 130 or 143, status `INTERRUPTED`). `forge control stop <run-dir> --now`
stops it from anywhere else, as the app does. What the dwarf changed so far stays
in the source tree, and no review has seen it. A run that was killed outright leaves `RUNNING` in `status`,
though its model ends within a second; the app and `forge runs` tell it from a live one by `pipeline.holder` and the
lock.

## Fractal, removed in 0.23

A solo run has one implementer and one reviewer. `--fractal`, `--no-fractal`, every
`--fractal-…` flag and the `--dwarf-low|medium|high` pools that routed Fractal's child tasks exit
2 with one line saying they were removed. A solo directory an earlier forge ran under Fractal
(`fractal-selection.json`) is refused, exit 3: it can be read, not run again. A change too large
for one implementer is a decomposed run, where a task can be
[split into subtasks](decompose.md#subtasks-a-task-split-at-any-level).
