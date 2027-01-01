<h1 align="center">forge</h1>

<p align="center">
  <b>Multi-model coding with a reviewer that reads the code: plan, build in parallel worktrees, review every real diff, merge only what passes.</b>
</p>

<p align="center">A skill for Claude Code, Codex, OpenCode, OpenClaude, Antigravity, Grok, Pi, Kimi Code, Copilot CLI, Qwen Code and Mistral Vibe, with an app of its own.</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@giamme/forge"><img src="https://img.shields.io/npm/v/@giamme/forge?label=npm" alt="npm version"></a>
  <a href="https://github.com/Giamme/forge/releases"><img src="https://img.shields.io/github/v/release/Giamme/forge?label=release" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="License: MIT"></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/changelog-what's%20new-blue" alt="Changelog"></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#the-dashboard-app">The app</a> ·
  <a href="#forge-ui">forge-ui</a> ·
  <a href="https://giamme.github.io/forge/">Website</a> ·
  <a href="docs/README.md">Docs</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <img src="ui/docs/media/hero.webp" width="880" alt="A decomposed run in forge-ui's 3D view: eight tasks on a plate in their planned waves, five merged in green and two running in amber, with a mark over each block for every review finding, then the same run on wall-clock time, where two first attempts that failed review show in red beside the retries that passed.">
</p>
<p align="center"><sub>The run from <a href="#quick-start">Quick start</a> in <a href="#forge-ui">forge-ui</a>: its tasks in the waves the plan gave them, then as they really ran, the failed attempts and their retries included. Demo data.</sub></p>

---

You hand forge a coding goal and pick the models. **Dwarves** implement it. A **qa** reviewer
reads each dwarf's real diff, never the dwarf's summary of its own work. A model grading its own
homework isn't a check: the second stage is worth having because it sees the code, not the claim.

- **Any model, any CLI.** `--dwarf sol:xhigh --qa opus` runs GPT through Codex and Claude Opus
  through Claude Code in one command, from whichever CLI you are in. → [Models](docs/models.md)
- **Parallel when you want it.** `--decompose-level` splits the goal into tasks, routes each to a
  model by difficulty, and runs them concurrently in isolated git worktrees.
  → [Decomposed runs](docs/decomposed-runs.md)
- **One run, several repositories.** Name a service and the page that calls it, each with a `--repo`. Each task
  changes one of them and finds the others beside it, one last review reads both sides together, and the work goes
  into every branch or into none. → [A run in several repositories](docs/decomposed-runs.md#a-run-in-several-repositories)
- **Only reviewed work merges.** Every task is reviewed on its own diff. A failed task keeps its
  branch for a retry with the reviewer's findings, and only passing tasks merge.
  → [Reviews](docs/reviews.md)
- **Web pages are looked at, not only their code.** Before a review forge opens the page in your browser, with the
  change and without it. The reviewer gets the pictures, next to the mockups the brief names, and every button
  that a click does not reach.
  → [What a change looks like](docs/decomposed-runs.md#what-a-change-looks-like)
- **Unattended runs still ship.** When nobody is there to decide, `run --on-decision` splits a stuck
  task or accepts its reviewed work with the findings as known issues, and a plan can hold the steps
  only a person can do (a sign-off, a deploy) so the tasks after them wait.
  → [Decomposed runs](docs/decomposed-runs.md)
- **You decide what gets spent and what lands.** A decomposed run shows you the task table and
  stops before any dispatch. Solo changes stay uncommitted, decomposed work lands on your branch
  only through `integrate --approved`, and forge never pushes. → [Safety](docs/safety.md)
- **Small findings are fixed in the review.** With review fixes on, as in the built-in profiles, the
  reviewer repairs the small problems it confirms, in its own copy of the change, and the task need
  not go back for another try. No second reviewer reads the fix: forge keeps its diff beside the
  review, and refuses one over 200 lines or outside the task's files.
  → [Fixes in review](docs/reviews.md#fixes-in-review-opt-in)
- **It learns your repo.** What a run discovers goes into a small `.forge/memory.md`, and every
  later run is given it. → [Project memory](docs/memory.md)
- **Each role gets the skills you choose.** `forge skills` shows which agent skills every CLI loads,
  installs more from the [forge-skills](https://github.com/Giamme/forge-skills) marketplace, and named
  agents (`forge agents`) hand a plan's implementers or reviewers exactly their skill set, on every
  harness. → [Skills and agents](docs/skills-and-agents.md)
- **You can watch it live, and steer it.** forge-ui draws every run in 3D, with diffs, findings and
  a model leaderboard. `forge control steer` (or a box in forge-ui) sends a task a message for its
  next attempt, or to a running claude or openclaude implementer right away.
  → [forge-ui](docs/forge-ui.md), [live controls](docs/decomposed-runs.md#changing-a-run-while-it-works)
- **Or run it all from one window.** The dashboard app takes a goal from a sentence to reviewed code
  on your branch, with no agent session open. Its extensions are apps of their own: a canvas to
  design on, a map of your architecture, GitHub, CI, OpenSpec, and small models that draw and speak
  on your own computer. → [The dashboard app](#the-dashboard-app)

## Install

```bash
npm install -g @giamme/forge
forge install                  # links forge into every agent CLI it finds, then runs forge setup
```

`forge setup` asks once what a first run needs (which models build and review, review preferences,
forge-ui, project memory, add-ons) and saves the answers as defaults; `forge setup show` lists them
and `forge setup --defaults` takes the recommended ones. → [Setup](references/setup.md)

Update with `npm install -g @giamme/forge@latest`, then `forge install`, or from
[the app](#the-dashboard-app). Or install from a git checkout:

```bash
git clone https://github.com/Giamme/forge.git ~/.claude/skills/forge
bash ~/.claude/skills/forge/scripts/forge-install.sh
```

forge runs on macOS, Linux, and Windows (Git Bash + native Python 3.9 or later). It needs bash,
git, Python 3.9 or later, and the agent CLIs you route models through;
[the doctor](docs/install.md#check-what-forge-can-reach) shows which ones it can reach. On
Windows, install Git for Windows alongside Python 3.9+; see [Windows notes](docs/install.md#windows)
for `FORGE_BASH`, junctions, and platform differences, or run it inside MSYS2 instead, an
opt-in mode ([MSYS2 mode](docs/install.md#windows-msys2-mode)). Foundry's `forge` shares the name: see
[the Foundry note](docs/install.md#from-npm).

The `opus` and `sonnet` models, `opus` being the default reviewer, need Claude Code 2.1.354 or later
(`claude update`), and on an Enterprise plan an admin has to allow them. Until then, name the models
before them, `opus-5.5` and `sonnet-5.5` ([model registry](docs/models.md#model-registry)).

→ [Install and update](docs/install.md)

## Quick start

Inside any agent CLI where forge is installed:

```text
/forge "add retry with exponential backoff to the HTTP client" --dwarf sol:high
```

That's the whole minimum. `sol` builds it at `high` effort on Codex and `opus` reviews the diff at
`high` (the default reviewer). Your words go to the dwarf as you wrote them. You get back its report,
qa's findings and the verdict, and the change stays uncommitted in your working tree.

```text
# a profile picks both models, by the size of the request
/forge "add rate limiting to the public API, per key and per address" --profile balanced

# pick both sides
/forge "fix the off-by-one in the pagination cursor" --dwarf luna:max --qa sol:xhigh

# the same model, through a different CLI
/forge "port the config loader to TOML" --dwarf sol:high:openclaude --qa opus

# let the dwarf leave the sandbox to install deps and run the suite
/forge "add integration tests against a real Postgres container" --dwarf sol:xhigh --yolo-dwarf

# several dwarves in parallel, routed by difficulty
/forge "add auth: middleware, token model, login route, and docs" \
  --decompose-level medium \
  --dwarf-high sol:xhigh --dwarf-low gemini:low:antigravity --dwarf luna:high
```

Two profiles come with forge, `balanced` and `lite`. Both have `sonnet:low` build medium tasks and
review every task, with review fixes on, and `haiku:xhigh` build the low ones of a decomposed run.
For high tasks `balanced` takes `opus:low` and `lite` stays on `sonnet:low`. In
[forge's benchmark](docs/bench-loop.md#the-third-verdict), on 129 tasks forge was not tuned on,
`balanced` beat plain Claude Code (one `opus` session at `high`) on the security tasks and scored
level on the rest, at 0.67× its cost on a Claude subscription (0.81× with an API key) and 0.82× its
time. The security lead did not show in projects new to forge.

A decomposed run plans the tasks, rates and routes each one, then **shows you the table and
stops** before spending anything. Before an interactive run, forge also asks whether to open
[forge-ui](docs/forge-ui.md).

No agent session at hand? `forge run plan --repo . --goal-file goal.md --planner opus` plans from a plain
terminal and stops at the same table, printed as JSON; `forge run start <plan-dir>` runs it, and
`forge run integrate <plan-dir> --approved` takes the result into your branch.
→ [forge run](docs/commands.md#forge-run)

→ [Every flag, with more examples](docs/commands.md)

## How it works

```mermaid
flowchart LR
    goal(["your goal"]) --> plan["plan: tasks and models,<br/>then you read the table"] --> dwarf["each task: a dwarf<br/>implements it in<br/>its own worktree"] --> qa["qa reads<br/>the real diff"]
    qa -. "FAIL: retry with<br/>the findings" .-> dwarf
    qa -- PASS --> merge["merged into<br/>integration"] --> deliver(["verification, final review,<br/>integrate --approved"])
```

Without `--decompose-level`, the whole goal is one task: one dwarf, and one review of its diff.
A task that proves too large can itself be [split into subtasks](docs/decomposed-runs.md#splitting-a-task-into-subtasks),
at any depth inside limits you approve. They merge into the task's branch, and forge reviews the
combined diff.

Every model is named by one spec, `alias:effort:harness`. Each field after the alias is optional:

| Spec | Means |
|---|---|
| `sol` | `sol` at the role's default effort, on its default CLI (codex) |
| `sol:xhigh` | the same model at `xhigh` effort |
| `sol:xhigh:openclaude` | the same model and effort, run through `openclaude` |

Either role can run through any of eleven agent CLIs:

| | codex | claude | openclaude | opencode | antigravity | grok | pi | kimi | copilot | qwen | vibe |
|---|---|---|---|---|---|---|---|---|---|---|---|
| binary | `codex` | `claude` | `openclaude` | `opencode` | `agy` | `grok` | `pi` | `kimi` | `copilot` | `qwen` | `vibe` |

`forge models` lists the models this computer can run.

→ [Effort ladders, clamping, sandboxes and adding a model](docs/models.md)

## The dashboard app

The dashboard app is an optional workbench in a window of its own. Say what you want, read the plan
and approve it, follow each task at work, and take the result in once its checks pass on your branch,
with no agent session open. What a run asks of you waits in one place, terminals keep running after
the window closes, every agent CLI on this computer is there with its models, skills and updates, and
so is all that forge-ui shows. Every change the app makes is a `forge` command, shown before it runs;
read-only mode changes nothing. It is one program for macOS, Linux and Windows, which forge downloads
from its release and checks against the release's SHA-256:

```sh
forge dash install
forge dash open
```

From then on it opens by its icon as well, like any other program on your computer. It tells you when
a newer forge is out, and brings it when you say so. On Linux its own window needs GTK 4 and
WebKitGTK 6.0; without them it opens in a browser.

<p align="center">
  <img src="dash/docs/media/run.webp" width="880" alt="The dashboard app on a run's page: the area bar and the runs in the sidebar, the run's stages and its tasks, the picked task beside them, and its session below.">
</p>

→ [The dashboard app](docs/dashboard.md)

Its extensions are apps of their own. Each has its page, its tools, and an AI that works on the same
thing as you, step by step, with undo. None does anything until you accept its card, which lists every
command, host and folder it may use.

<table>
<tr>
<td width="50%" valign="top"><img src="dash/docs/media/ext-design.webp" alt="Design: a tea shop's screens on the canvas, wide and on a phone. One tea is picked, with the layers on the left, a form of what this copy of the component says on the right, and the Designer's chat beside it."><br><b>Design.</b> Bring in the screens of your app or draw new ones, by hand and with an AI, over one design system. A board is plain HTML and CSS in your repo, so a run can build from it.</td>
<td width="50%" valign="top"><img src="dash/docs/media/ext-architecture.webp" alt="Architecture: the three repositories of a shop on one map, each part in the colour of how much the tests ran of it, with the layers and the least tested files on the right, and the Architect's chat beside them."><br><b>Architecture.</b> Your project as a map, read from its code: who uses what, down to the line, and what a branch or a run does to it.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="dash/docs/media/ext-svg.webp" alt="SVG Studio: the labels, logos and icons of a project on one wall, by folder."><br><b>SVG Studio.</b> Every icon and logo of the project on one wall, an editor for each, and an AI that draws new ones.</td>
<td width="50%" valign="top"><img src="dash/docs/media/ext-github.webp" alt="GitHub: the pull requests by what they wait for, and one of them open beside the list."><br><b>GitHub.</b> Pull requests, issues and milestones, beginning with what waits for you. Any issue can become a run.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="dash/docs/media/ext-ci.webp" alt="CI: a failed run that begins with its reason, read in the log, and since when it fails."><br><b>CI.</b> Which branches pass, why something failed and since when. A failure can become the goal that mends it.</td>
<td width="50%" valign="top"><img src="dash/docs/media/ext-imagine.webp" alt="Imagine: the pictures it drew from words, day by day, under the box for the next one."><br><b>Imagine.</b> Pictures from words, drawn on your graphics card, and kept in the project at the weight a page needs.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="dash/docs/media/ext-speak.webp" alt="Speak: a script for two voices, each line with its sound, while it plays."><br><b>Speak.</b> Ten voices on your computer. Write a script, hear it, save it with captions, or have runs tell you how they ended.</td>
<td width="50%" valign="top"><img src="dash/docs/media/ext-model.webp" alt="Model: a small dragon under the brush, its scaly body beside its texture laid flat, with the materials on the left and the layers on the right."><br><b>Model.</b> A 3D modeller for you and your AI: build, sculpt, paint, rig and animate, out as a <code>.glb</code>.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="dash/docs/media/ext-openspec.webp" alt="OpenSpec: the changes of a shop by where each stands, one of them open with the words that are different since two comments, and the Writer's answer under each."><br><b>OpenSpec.</b> For projects with <a href="https://openspec.dev">OpenSpec</a>: write a change with an AI, comment on its words, have a run build it, and archive it into the specs.</td>
<td width="50%" valign="middle"><b>Your own.</b> An extension is a folder of plain web files. <code>forge dash ext new</code> starts one, and your AI can make it with you.</td>
</tr>
</table>

Design, Architecture, SVG Studio, GitHub and CI come with the app; Imagine, Speak, Model and OpenSpec
are one press away, under Extensions. GitHub and CI work through the `gh` you are signed in to.

→ [Extensions](docs/extensions.md)

## forge-ui

forge-ui is an opt-in local page that watches any run live, drawn as a 3D map. It
shows every run on one plate, tasks in their waves and as they really ran, and the prompt, model,
timings and P0–P3 findings behind every step. It can also act: live controls, findings, brief
answers and deleting runs, unless you start it with `--read-only` (or `FORGE_UI_READONLY=1`).
forge offers it at the start of every new run and never opens it without a yes.

<p align="center">
  <img src="ui/docs/media/cloud.webp" width="880" alt="The run cloud: about seventy runs as blocks in five project spirals, orbited, then laid out as galaxies and as a timeline with one lane per project.">
</p>

<table>
<tr>
<td width="50%" valign="top"><img src="ui/docs/media/run.png" alt="forge-ui's window: the runs list, a run's eight tasks on a 3D plate in their planned waves with dependency cables, finding marks and the finish nodes, and the run's inspector."><br><b>A run, as planned.</b> Tasks in their waves with dependency cables, ending in integration, verification and the final review. Click a task to open its attempts, dwarves and reviews.</td>
<td width="50%" valign="top"><img src="ui/docs/media/execution.png" alt="The same run on wall-clock time: one block per attempt, failed attempts in red with their finding marks, a plane marking now, the concurrency strip, and the inspector's timeline and critical path."><br><b>And as it ran.</b> One block per attempt in the lane it ran in, failed ones in red, against <code>--max-parallel</code>; the inspector names the critical path.</td>
</tr>
<tr>
<td valign="top"><img src="ui/docs/media/diff.png" alt="The diff a reviewer read, with a P1 finding pinned under the line comparing token digests and a P2 finding under the revoke function."><br><b>Findings on their lines.</b> Any diff of a task, or exactly the diff one reviewer read, with each P0–P3 finding under the line it names.</td>
<td valign="top"><img src="ui/docs/media/models.png" alt="The model leaderboard: per implementer, tasks, first-attempt pass rate with a 95% interval bar, retries, escalations, timeouts, accepts, median model time and tokens."><br><b>Models, measured on your runs.</b> First-attempt pass rate with a confidence interval, retries, escalations, time and tokens; reviewers' verdicts and shadow agreement.</td>
</tr>
<tr>
<td valign="top"><img src="ui/docs/media/files.png" alt="The files heatmap: files grouped by directory against tasks grouped by wave, with planned, touched, drift and same-wave overlap marks."><br><b>Who touched which file.</b> Planned, changed, drifted into or conflicted on, wave by wave; a cell opens that file's diff.</td>
<td valign="top"><img src="ui/docs/media/map.png" alt="The map of every run: one block per run in a district per repo, green when done, amber while running, red with failures."><br><b>Every run, by repo.</b> One block per run with a lamp per task, filtered by state, repo, model, age or review verdict.</td>
</tr>
</table>

To look around before your first run, open it on made-up runs (the ones pictured here) from a
git checkout:

```sh
python3 ui/tools/demo_runs.py /tmp/forge-demo
(cd ui && python3 -m forge_ui --no-registry --root /tmp/forge-demo --open)
```

→ [forge-ui](docs/forge-ui.md)

## Documentation

| Page | What's in it |
|---|---|
| [Install and update](docs/install.md) | npm or a git checkout, the doctor, what the installer does per CLI, updating |
| [Command reference](docs/commands.md) | every `/forge` flag with examples, the `forge` command, the runner scripts and their exit codes |
| [Models, efforts and harnesses](docs/models.md) | the `alias:effort:harness` spec, effort ladders and clamping, yolo mode, the model registry |
| [Decomposed runs](docs/decomposed-runs.md) | decompose levels and difficulty, routing, waves, capsules, planning, splitting a task into subtasks, resuming, split and combine, `tasks.tsv` |
| [Reviews, retries and recovery](docs/reviews.md) | verdicts, retries, infrastructure stops, severity thresholds, accepting, whole-run and shadow reviews, guards, verification, fail-first |
| [Project memory](docs/memory.md) | `.forge/memory.md` and the ledger, what each role is told, whether to commit it, spend |
| [Skills and agents](docs/skills-and-agents.md) | the skill catalogue, the marketplace, named agents, an agent's skills in a run, a task's own skills |
| [forge-ui](docs/forge-ui.md) | the run viewer: commands, the shared server, environment variables, privacy |
| [The dashboard app](docs/dashboard.md) | the optional workbench: install, open, layouts, runs, terminals, harness updates, read-only mode, privacy, what it has of forge-ui |
| [Extensions of the app](docs/extensions.md) | the ones it has, what one may do, making your own, the kit, the manifest |
| [The benchmark loop](docs/bench-loop.md) | forge measured against plain Claude Code: score, cost and time |
| [Run dataset](docs/dataset.md) | every run's inputs and outcomes, kept for training decision models |
| [Run artifacts](docs/artifacts.md) | the run directory, a plan's files, worktrees and branches |
| [Safety](docs/safety.md) | what forge never does to your branch, preconditions, execution integrity |
| [Ripwire and Jev](docs/add-ons.md) | optional repository context and advisory judgments |
| [Troubleshooting](docs/troubleshooting.md) | symptoms, causes and fixes |
| [Development](docs/development.md) | repository layout, offline checks, runtime measurement |
| [Contributing](CONTRIBUTING.md) | setting up, running the tests, the rules reviewers check, pull requests |

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setting up,
running the tests and what reviewers look for. Please report security issues privately, as
[SECURITY.md](SECURITY.md) describes.

## License

forge is released under the [MIT License](LICENSE). forge-ui's 3D view ports code from
archivision, iso-glow and iso-figure, all MIT-licensed; their notices are in
[ui/THIRD_PARTY_NOTICES.md](ui/THIRD_PARTY_NOTICES.md).
