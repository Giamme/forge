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
- effort missing → dwarf builds at `medium`, qa reviews at `high`, a planner plans at `xhigh`.
  `xhigh` reviews cost about twice as much as `high` ones for the same verdicts in the SWE-bench Pro
  benchmark (#89), so `high` is the default and `xhigh` is yours to ask for. The recommended
  routing below goes lower on both sides, which is where the measurements point today.

## Recommended routing

What follows is measured, not a rule. It comes from [the benchmark loop](bench-loop.md#who-builds), dated 2026-12-22:
the same requests given to plain Claude Code (one session, opus at high effort) and to forge with three builders. Each
request is one task, and `sonnet:low` reviews it and repairs the small things it confirms. A cell is score · cost · wall
time against plain.

| Builder | Web-Bench, 11 projects of 20 features | SusVibes, 9 features that once shipped a CVE | Cost of a run |
|---|---|---|---|
| `opus:low` | +4.5 ± 2.5 · 0.81× · 1.03× | +33.3 ± 16.7 · 0.75× · 1.17× | $0.98 and $0.52 |
| `sonnet:medium` | −1.4 ± 1.8 · 0.38× · 0.78× | +33.3 ± 16.7 · 0.51× · 1.22× | $0.46 and $0.35 |
| `sonnet:low` | +2.7 ± 2.1 · 0.34× · 0.64× | +33.3 ± 16.7 · 0.46× · 1.04× | $0.41 and $0.32 |
| plain, opus at high effort | 87.3 | 33.3 | $1.20 and $0.69 |

What it says:

- **Low effort is enough to build.** All three builders pass twice as many security tasks as plain, and both low-effort
  ones score at least as high on the projects.
- **`opus:low` scores highest**, at about 19% less than plain's cost and about its time.
- **`sonnet:low` is the bargain**: −1.8 ± 1.5 points against `opus:low` on the projects and the same result on the
  security tasks, for 34 to 46% of plain's cost.
- **More effort did not help sonnet.** `sonnet:medium` cost more than `sonnet:low` and scored −5.9 ± 3.4 against `opus:low`.
- **Nor does it pay in a task's reviewer.** On ten lost security runs `sonnet:high` cost 3.7 times as much as `sonnet:low`, and
  `opus:high` 2.7 times as much as `opus:low`. Each won [one run more at most](bench-loop.md#what-the-review-earns).
- **On tasks that forge was not tuned on, the lead on security holds, in projects it had seen.** The 20 tasks above are
  ones that forge's rules were made on. On [129 others](bench-loop.md#the-third-verdict) `balanced` ships 60 of 100
  security features working and safe, where plain ships 43. The lead comes from projects whose other tasks the loop
  learned from. On the 12 tasks from projects new to it, `balanced` ships 18 of 36 and plain 17, so do not count on it for
  a project of yours. On web projects, small servers, whole programs and large changes the two score level. `balanced`
  takes 0.67× plain's money and 0.82× its time over all of them.
- **`lite` takes 0.32× the money and 0.60× the time there.** Its lead on security is not proven, and on whole programs it is
  7.6 points behind plain, so give an open request for a whole page or program to `balanced`.
- **Part of the saving is forge's shorter prompt cache.** With an API key, where plain's is as short, the costs are 0.81×
  and 0.38×.

The recommendation:

- Dwarfs: low `haiku:xhigh`, medium `sonnet:low`, high `opus:low` (`sonnet:low` for a cheaper run).
- Reviewer: `sonnet:low` for every task, with `--review-fixes`, so that a small finding is repaired in the review
  instead of buying another attempt.
- One last look at a plan whose result goes to users: `--final-review opus:high`. In the results of four web plans it found
  14 problems, 13 of them confirmed, and `sonnet:low` found 6, for $0.83 and $0.31 a plan.
  [No score changed](bench-loop.md#one-task-or-a-plan).
- A task that failed twice gets its third attempt one effort higher (`--escalate-after 2 --escalate-effort`). Since
  iteration 5 of the loop two of more than 1,500 runs failed twice, so this step is a precaution, not a measurement.
- Planner: `sonnet:high`. In an earlier round (#86, SWE-bench Pro, 2026-10-28) `sonnet:xhigh` cost about what
  `opus:xhigh` did per plan and was slower, and most of a planner's cost is exploring the repository. The low tier comes
  from there too: `haiku:xhigh` passed 4 of 4 low tasks at the first attempt, for $0.02 and 1.9 minutes each.

As flags, the first line for `plan` and the second for `run` (after `--` with `auto`):

```
--dwarf-low haiku:xhigh --dwarf-medium sonnet:low --dwarf-high opus:low --qa sonnet:low --review-fixes --planner sonnet:high
--retry-failed 2 --escalate-after 2 --escalate-effort
```

forge ships two built-in profiles with this routing; select one with `--profile balanced` (see
[commands.md](commands.md)). `forge config profile show balanced` prints it.

| Profile | Builds high tasks |
|---|---|
| `balanced` | `opus:low` |
| `lite` | `sonnet:low` |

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
| pi | `low medium high xhigh max`; what each model has is in the registry |
| kimi | `low medium high xhigh max` (Kimi K3 offers `low`, `high` and `max`) |
| copilot | `low medium high xhigh max`; what each model has is in the registry |
| qwen | `low medium high xhigh max` |
| vibe | `low medium high xhigh max` (Mistral Large 4 offers up to `high`) |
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
| copilot | `--allow-all` |
| pi, kimi, qwen, vibe | none: they never ask, so only the reviewer changes, which gets its edit tools back |

Each flag applies to **one role only**, so `--yolo-dwarf` alone is the normal combination:
the implementer gets a free hand, the reviewer stays fenced in and still can't edit the code
it's judging. (With [fixes in review](reviews.md#fixes-in-review-opt-in) it may repair its own copy, and forge
decides what to take from there.)

You mostly don't need it. Without yolo the dwarf already edits files and runs tests on codex,
claude, openclaude, opencode, grok, pi, kimi, copilot, qwen and vibe, and qa reads and runs commands without its editing
tools. Only codex puts a role in an OS sandbox: on the others but antigravity a role
with a shell can already install dependencies, write outside the repo and reach the network, and
yolo adds only the tools and prompts the permission mode held back. On opencode the dwarf gets
`--auto` either way, so `--yolo-dwarf` changes nothing there. [Safety](safety.md#what-each-role-can-do-per-harness)
has the table of what each role can do on each harness.

## Pi and Kimi Code

**[Pi](https://pi.dev)** (`pi`) reaches most models through whichever provider you signed it in to:
`opus:high:pi`, `sol:high:pi`, `gemini:high:pi`, `grok:high:pi`. The registry names the model and no
provider, and pi takes the one that has it. Signed in to several that do, pi stops before it calls anything and says the name is
ambiguous. Then say which: `anthropic/claude-opus-5-6:high:pi`. `forge models --scan` lists each under the name to type.

**[Kimi Code](https://github.com/MoonshotAI/kimi-code)** (`kimi`) runs Kimi K3 on the plan you signed in to with
`kimi login`. It is where the alias `kimi` runs when you name no harness: `kimi:high`. Before Kimi Code was a harness
that was opencode; to stay there, write `kimi:high:opencode`.

Neither asks before it edits or runs a command, and neither has a sandbox. A dwarf on them can do what
your user account can, with `--yolo-dwarf` or without. Neither can continue a session, take a message while it runs, or
use the fast tier. [The harness reference](../references/harnesses.md#pi) has the rest.

## Copilot CLI, Qwen Code and Mistral Vibe

**[Copilot CLI](https://github.com/github/copilot-cli)** (`copilot`) runs GPT, Claude and Grok models on your GitHub Copilot
plan, signed in with `copilot login`: `opus:high:copilot`, `sol:high:copilot`, `grok:high:copilot`. Which of them you get depends on
the plan.

**[Qwen Code](https://github.com/QwenLM/qwen-code)** (`qwen`) runs Qwen's models with the account or key you gave it with
`/auth` in a session. It is where the alias `qwen` runs when you name no harness: `qwen:high`. Before Qwen Code was a
harness that was opencode; to stay there, write `qwen:high:opencode`.

**[Mistral Vibe](https://github.com/mistralai/mistral-vibe)** (`vibe`) runs Mistral Large 4, set up with `vibe --setup`:
`mistral:high`. A model that you added to vibe's own settings goes by its name there: `<name>:high:vibe`.

The three ask nothing before they edit or run a command, and have no sandbox: a dwarf on them can do what your user
account can, with `--yolo-dwarf` or without. None can continue a session, take a message while it runs, or use the
fast tier, and none can list its models, so `forge models --scan` does not ask them.
[The harness reference](../references/harnesses.md#copilot-cli) has the rest.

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
