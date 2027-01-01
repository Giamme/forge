# Development

[← README](../README.md) · [All docs](README.md)

The repository layout, the offline checks, and how forge measures its own runtime cost.

## Repository layout

```
forge/
├── SKILL.md                     the skill itself — what the orchestrating model reads
├── registry.tsv                 alias → (harness, model, effort). Add a row to teach forge a model
├── README.md                    the short overview
├── docs/                        the full documentation, one page per topic
├── LICENSE                      MIT
├── package.json                 the npm package: its name, version and the files it ships
├── forge                        launcher, on PATH from npm: `forge install`, `jev`, `dataset` and `ui`
├── scripts/
│   ├── forge-dispatch.sh        resolve a spec → run one role on one harness
│   ├── forge-solo.sh            the whole single-task run: dwarf → diff → qa
│   ├── forge-parallel.sh        plan / run / retry / integrate for decomposed runs
│   ├── forge-parallel-options.sh flags shared by several forge-parallel.sh subcommands
│   ├── forge-lib-task.sh        attempt log, infra stops, QA-only resume, guards, severity gate, report blocks
│   ├── forge-lib-verify.sh      verify command lookup and the coverage report
│   ├── forge-lib-plans.sh       accept / split / combine
│   ├── forge-lib-review.sh      the opt-in whole-run review (review, integrate --final-review)
│   ├── forge-schedule.py        readiness scheduler: in-run retries, infrastructure pauses
│   ├── forge-contract.py        the shared QA/dwarf prompt contract and the severity gate
│   ├── forge-guard.py           implementer guards: session wrapper, orphan reaping, promise scan
│   ├── forge-verify-coverage.py suites the project defines that the verify command skips
│   ├── forge-memory.sh          inject / note / record / spend project memory
│   ├── forge-lib-decompose.sh   subtasks: a split task's sub-plan, `retry --decide split`, `run --auto-split`, `next`
│   ├── forge_decompose.py       the node model of a split: limits, validation, the tree, `decomposition.json`
│   ├── forge-lib-repos.sh       a run in several repositories: each one's place in the plan, its commands and its checks
│   ├── forge_repos.py           the same for the Python parts: `repos.tsv`, which repository a task and a file are of
│   ├── forge-planner.py         the planner's prompt and the strict parse of its reply (tasks, subtasks, later stages)
│   ├── forge_legacy.py          read-only compatibility for runs made with Fractal, removed in 0.23
│   ├── forge-compare.py         `forge runs rerun|compare`: a plan under another implementer, side by side
│   ├── forge-ui.py              `forge ui open|status|stop`: the one shared forge-ui server
│   ├── forge-ui-options.sh      `--ui|--no-ui` and the fail-open launch, sourced by the runners
│   ├── forge-watch.py           `forge watch`: follow runs, notify, run hooks (reads with forge-ui's reader)
│   ├── forge_start.py           how `forge` starts a command: its output may be cut, and Ctrl-C prints no traceback
│   ├── forge_registry.py        the run registry: where run dirs are noted, read by forge-ui
│   ├── forge-dataset.py         `forge dataset` entry point
│   ├── forge_dataset/           the run dataset: capture hooks, readers, importer, status checks
│   ├── forge-pr.py              `forge pr`: a draft PR description for a finished run (reads with forge-ui's reader)
│   └── forge-install.sh         install into every harness that needs it (opencode and grok find it themselves)
├── ui/                          forge-ui: local run viewer (`forge_ui` package, tests, API contract)
├── dash/                        the optional dashboard app (`forge dash`): a Go server with a React page; see dash/README.md
├── site/                        the website and plain-language docs, published by GitHub Pages (see site/README.md)
└── references/
    ├── ui.md                    forge-ui: commands, env vars, shared server, state, privacy
    ├── harnesses.md             per-harness invocation, ladders, failure modes
    ├── decompose.md             planning a decomposed run: tasks.tsv, routing, waves, plan gates, plan shape
    ├── decompose-review.md      QA verdicts, opt-in review modes, severity and known issues
    ├── decompose-recovery.md    retries, NEEDS_DECISION, INFRA stops, accept, split and combine
    ├── decompose-integration.md chained plans, branches and worktrees, verification
    ├── decompose-opt-in.md      groups, retro notes, brief mode, task summaries
    ├── decompose-repos.md       one run in several repositories
    ├── memory.md                FORGE_LEARNING grammar, promotion and pruning rules
    └── dataset.md               the run dataset: what is captured, where, and its invariants
```

## Offline checks

Run `bash tests/check.sh` for offline regression checks. See [tests](../tests/README.md) for skill
invocation scenarios and verification limits. Three CI workflows: `.github/workflows/test.yml` runs `tests/check.sh` on every pull request (Ubuntu with Python 3.9, and Windows with Git Bash; documentation-only changes skip it) and on every push to `dev` (also the latest 3.x on Ubuntu, and macOS with the system Bash 3.2), `.github/workflows/pages.yml` builds and publishes the website ([site/README.md](../site/README.md)), and `.github/workflows/npm-publish.yml` publishes the package to npm when a GitHub Release is published (npm trusted publishing, no token).

## When nobody reads what a command says

Agents cut it short (`2>&1 | head -20`), and a terminal is closed under a run. No command that does work may end on that, nor take a
line that could not be written for a failure of the work (`tests/test_reader_goes.py`):

- A Bash script that works on a plan or on this computer is started with `forge_proc.exec_or_exit`, by the step that gets the plan's
  lock or by `scripts/forge_start.py`. That puts a small process between the script and its reader.
- What `forge` starts goes through `start` in `forge`. A Python program that starts in another way calls `forge_posix.let_words_go()`
  before its first line.
- A failed `echo` gives its status to the function or script that it is the last command of: end those with `return 0` or `exit 0`.
- An EXIT trap of a script's own calls `forge_said` last, so that a caller that stops listening at its end has the last line too.
- A Mac's bash 3.2 keeps a line that it could not write, and puts it in front of the next `$(…)` or file. The `echo` and `printf` of
  `scripts/forge-lib-env.sh` take it out: a script that has that library writes with these, never with `builtin echo`.

## Runtime efficiency and measurement

Shell entrypoints require Python 3 (standard library only) in addition to Bash and Git.
The [runtime helper decision](../references/runtime.md) records the module boundaries and tradeoffs.
Solo and parallel runners default to `--output summary`; use `--output full` to include raw
backend output. Direct dispatch keeps its full-output default. Read each `dwarf.last` and
`qa.last` once, and retrieve `.log` or `.out` only when investigating a problem.

QA receives complete requirements, approach, ownership, retry findings and distinct memory
facts once, with review instructions separate from implementation instructions. Prompts and
full binary diffs remain on disk. Review repositories receive self-contained tree object packs,
create baseline/final commits, and check out the final tree once. Exact tree comparisons and
all source, review and integration fingerprint checks remain acceptance boundaries.

`FORGE_CAPABILITY_CACHE` optionally selects an offline help cache. Runners share a run-local
`capabilities/` cache across preflights and dispatches. Keys cover the executable's resolved
path, device/inode, size and modification/change timestamps, help command mode, registry
contents and dispatch recipe. Every selected spec, effort and permission recipe is still
validated; cached help never proves authentication or live model availability.

Run `bash scripts/forge-dispatch.sh report <run-dir>` for JSON attempt records, including
failures and timeouts, with project memory enabled or disabled. `attempts/<role>-<id>/`
retains prompts, final responses, raw logs, resolution, command and `metrics.json` per dispatch.
Pipeline records capture preparation, preflight, snapshot, verification and total time;
dispatch records capture preparation, preflight, model and total time. Nested pipeline
`dispatch` time includes dispatch overhead: do not add nested totals together. Timing uses
monotonic seconds. A still-running or forcibly killed record has a null exit code and may
have incomplete timings. A dispatch that stopped on an infrastructure failure records its class
(`quota`, `auth`, `rate_limit`, `network`, `empty`) as `infra_class`, and keeps the `.infra` and
`.orphans` files beside the other attempt artifacts.

Prompt bytes are separate from native input, cached-input and output token counts. Codex
uses `turn.completed` usage; Claude uses result usage (input includes uncached, cache-read
and cache-creation tokens). Unsupported or absent usage stays null, never estimated from
bytes. See [measurement and live evaluation](../tests/README.md).

Measured results, including the live comparison's higher total token use and latency, are
recorded in [the September 7 evaluation](../tests/benchmark-2026-09-07.md).
