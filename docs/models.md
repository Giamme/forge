# Models, efforts and harnesses

[← README](../README.md) · [All docs](README.md)

How forge names a model (`alias:effort:harness`), what each harness offers, how effort is validated and clamped, when to drop the sandbox, and how to teach forge a new model.

## The spec: `alias:effort:harness`

Everywhere forge takes a model, it takes the same three-field spec. Each field after the
first is optional:

| Spec | Resolves to |
|---|---|
| `sol` | alias `sol`, default effort for the role, its default harness (codex) |
| `sol:xhigh` | `sol` at `xhigh` effort on its default harness |
| `sol:xhigh:openclaude` | same model and effort, run through the `openclaude` CLI |
| `opus::claude` | explicit harness, effort left to the role default — the middle field may be empty |
| `gpt-5.6-sol::codex` | not in the registry? passed through as a literal model id — but only with an explicit harness |

An alias with no registry row still works, provided you name the harness. forge won't guess
a default harness for a model it has never seen; that guess would silently spend quota on
the wrong provider.

**Role defaults when you leave things out:**

- `--dwarf` missing → forge **asks**. Every dispatch spends real quota on your account, so
  picking for you isn't its call.
- `--qa` missing → `opus`, which runs locally through `claude` and adds no cost surprise.
- effort missing → dwarf builds at `medium`, qa reviews at `high`, a planner plans at `xhigh`. A
  reviewer thinking *less* than the implementer tends to wave things through, which wastes the
  stage entirely; `xhigh` reviews cost about twice as much as `high` ones for the same verdicts in
  the SWE-bench Pro benchmark (#89), so `high` is the default and `xhigh` is yours to ask for.

## Recommended routing

What follows is measured, not a rule. It comes from benchmark #86 (SWE-bench Pro,
decomposed runs, every role on the claude harness), dated 2026-10-28. It will be
re-measured, and this table replaced, on the next benchmark round.

Measured over dwarf attempts across four decomposed runs. Times are model session times.

| Spec | Attempts | Mean time | Mean cost | Review outcome |
|---|---|---|---|---|
| `haiku:max` | 7 | 7.8 min | $0.25 | 7/7 passed first time; up to 5.1M tokens in one attempt |
| `haiku:xhigh` | 4 | 1.9 min | $0.02 | 4/4 passed first time |
| `sonnet:medium` | 15 (14 tasks) | 1.1 min | $0.14 | 13 passed first time, 1 on retry |
| `sonnet:high` | 5 | 3.3 min | $0.33 | 5/5 passed first time, including the high tasks of three HARD-51 problems |
| `sonnet:xhigh` | 2 | 3.6 min | $0.54 | 2/2 passed first time |
| `opus:high` | 2 (hard set, high tier) | 5.9 min | $1.13 | 2/2 passed first time |

What it says:

- `haiku:max` was the slowest dwarf in every run that used it, about 4x `haiku:xhigh`,
  for no gain in pass rate.
- `sonnet:medium` is the workhorse: about a minute, $0.14, and enough for every medium
  task.
- Above medium, `sonnet:high` held up even on HARD-51 high tasks, and `opus:high` is the
  safer choice where a high task's failure costs a whole chain.
- Escalation never triggered: no task failed twice on one model.

The recommendation:

- Dwarfs: low `haiku:xhigh`, medium `sonnet:medium`, high `opus:high` (`sonnet:high` for a
  cheaper run).
- Reviewers by difficulty: `sonnet:medium` / `sonnet:high` / `opus:high` (see #89).
- Planner: `sonnet:high`. In #86, `sonnet:xhigh` cost about what `opus:xhigh` did per plan
  and was slower, and most of a planner's cost is exploring the repository.

```
--dwarf-low haiku:xhigh --dwarf-medium sonnet:medium --dwarf-high opus:high --qa-low sonnet:medium --qa-medium sonnet:high --qa-high opus:high
```

forge ships two built-in profiles carrying this routing, `balanced` and `lite` — `lite` is
the same with the high tier on `sonnet:high` for both dwarf and reviewer — both using
`--retry-failed 2 --escalate-after 2`; select one with `--profile balanced` (see
[commands.md](commands.md)), and `forge config profile show balanced` prints it.

| Profile | High tier (dwarf and reviewer) |
|---|---|
| `balanced` | `opus:high` |
| `lite` | `sonnet:high` |

forge notes a spec measurably slower than a lower effort of the same model with no gain
(today `haiku:max` against `haiku:xhigh`), in `doctor` and under the plan table, and never
changes the spec.

## Effort, ceilings and clamping

Every harness has its own effort ladder:

| Harness | Ladder |
|---|---|
| codex | `low medium high xhigh max ultra` |
| claude | `low medium high xhigh max` |
| openclaude | `low medium high xhigh max ultracode` |
| antigravity | `low medium high` |
| grok | `low medium high xhigh max` (grok-4.7 offers up to `xhigh`) |
| opencode | provider-specific; forwarded verbatim |

And support is more irregular than one ceiling per backend:

- **Ceilings** — `luna` tops out at `max` on codex, so `luna:ultra` clamps down.
- **Gaps** — `gemini-pro` offers `low` and `high` but *not* `medium`, so `gemini-pro:medium`
  clamps to `low`.
- **None at all** — Claude models on antigravity take no effort flag; passing one errors, so
  forge reports it and drops it.

When forge clamps, it says so (`clamped=ultra -> max`) and the orchestrator passes that on
to you. Getting less thinking than you paid for, silently, is exactly the failure worth ten
lines of validation to prevent — and it's a real one: **codex accepts an invalid effort
without complaint and quietly runs at some other level.** forge validates first.

A word that isn't a recognized effort at all is an error, not a clamp.

## Yolo mode

`--yolo-dwarf` and `--yolo-qa` drop that role's permission and approval gates, and on codex its
sandbox:

| Harness | Flag used |
|---|---|
| codex | `--dangerously-bypass-approvals-and-sandbox` |
| claude / openclaude / antigravity | `--dangerously-skip-permissions` |
| opencode | `--auto` |
| grok | `--always-approve` |

Each flag applies to **one role only**, so `--yolo-dwarf` alone is the normal combination:
the implementer gets a free hand, the reviewer stays fenced in and still can't edit the code
it's judging.

You mostly don't need it. Without yolo the dwarf already edits files and runs tests on codex,
claude, openclaude, opencode and grok, and qa reads and runs commands without its editing
tools. Only codex puts a role in an OS sandbox: on claude, openclaude, opencode and grok a role
with a shell can already install dependencies, write outside the repo and reach the network, and
yolo adds only the tools and prompts the permission mode held back. On opencode the dwarf gets
`--auto` either way, so `--yolo-dwarf` changes nothing there. [Safety](safety.md#what-each-role-can-do-per-harness)
has the table of what each role can do on each harness.

> **Antigravity is the exception worth knowing.** Without yolo it cannot run *any* shell
> command, and a single denied command **aborts the whole run** rather than degrading — a
> dwarf that tries to run the test suite ends with an error and an empty diff. forge detects
> this and appends a note telling that role not to attempt commands, which is why an
> antigravity dwarf reports its work as unverified by execution. If you want a Gemini dwarf
> that can actually run the tests it writes, it needs `--yolo-dwarf`.

## Model registry

`registry.tsv` is the single source of truth for alias resolution. Four tab-separated
columns, plus an optional fifth:

```
# alias	harness	model	effort	[timeout]
sol	codex	gpt-6.2-sol	<=ultra
sol	openclaude	gpt-6.2-sol	<=max
gemini-pro	antigravity	gemini-3.1-pro	low,high
opus-4.6	antigravity	claude-opus-4-6-thinking	none
grok	grok	grok-4.7	<=xhigh
grok-4.6	opencode	github-copilot/grok-4.6	-
```

| `effort` form | Means |
|---|---|
| `<=X` | any effort on that harness's ladder up to and including `X` |
| `a,b,c` | exactly these efforts — gaps are real, and this is how they're expressed |
| `none` | takes no effort flag at all; passing one errors |
| `-` | no validated ladder; forwarded verbatim |

The optional fifth column, `timeout`, is a per-model default dispatch limit in seconds (`-`
or absent = the built-in default). It applies only when neither `--timeout` nor
`FORGE_TIMEOUT` was given and is scaled by the resolved effort (see
[timeout precedence](commands.md#scriptsforge-dispatchsh)). Rows without it behave exactly as before.

**Row order is meaningful:** the *first* row for an alias is that alias's default harness.
`--dwarf sol` means sol on codex; `--dwarf sol:high:openclaude` moves the same model
elsewhere.

**An alias is one model on every harness.** Every row of an alias names the same model family
and version; only a provider prefix (`github-copilot/`) or a `-preview` suffix may differ. A
harness that serves only another version gets an alias of its own: Antigravity's Claude models
are `opus-4.6` and `sonnet-4.6`, GitHub Copilot's older Fable and Grok are `fable-5.1` and
`grok-4.6`, and Gemini Pro on opencode is a second `gemini-pro` row, never a `gemini` one. So
`opus::antigravity` no longer picks a different Opus under the same name: it passes `opus` as a
literal model id, with a note that Antigravity serves `opus-4.6`, and the statistics that count by alias never mix two models. `tests/test_model_registry.py` fails on an
alias whose rows disagree.

**The approval table says which model each spec runs.** Under the waves, a `models` block lists
every spec of the plan with the model id it resolves to today (`sol:high  gpt-6.2-sol on codex`),
so a moved alias is never a surprise. `python3 scripts/forge_models.py describe SPEC` prints
the same line for any spec.

**Claude models are named by exact id.** The claude and openclaude rows pass
`claude-opus-5-6`, `claude-sonnet-5-6`, `claude-haiku-5-5` and `claude-fable-5-2`, not the
claude CLI's own `opus` or `sonnet`, which the CLI moves to a newer model on its own. So the
version that runs is the one the registry, the approval table and the statistics show, and a
new Claude release is a registry edit like any other: move the alias and keep the old model
under a versioned alias.

**Opus 5.6 and Sonnet 5.6 need Claude Code 2.1.354 or later** (`claude update`). On an Enterprise
plan an admin has to allow them first, and Opus 5.6 is not available under zero data retention
unless Anthropic has agreed to it. Until then, name the models before them: `opus-5.5` and
`sonnet-5.5`, in a spec or in a [profile](commands.md#profile-and---no-profile).

Adding a model is one line in this file. Nothing else needs to change.

**Moving an alias to a newer model.** Keep the old model under a versioned alias, as
`terra-5.6` keeps gpt-5.6-terra now that `terra` is gpt-6.1-terra, `sol-6.1` and `astra-6`
keep gpt-6.1-sol and gpt-6-astra now that `sol` and `astra` are the 6.2 models, and `opus-5.5` and
`sonnet-5.5` keep the Claude models before 5.6. Each dispatch records
the model id it ran, so the statistics that count by alias (`forge dataset reviewers`, review
history, forge-ui's model leaderboard) count an old `terra` dispatch under `terra-5.6`, the
alias that resolves to its model today, and never under the newer `terra`. Without a versioned
alias for the old model, its dispatches stay counted with the alias's new ones. Statistics that count by
model id (routing, forecasts, effort notes, shadow pairs) were already separate.
