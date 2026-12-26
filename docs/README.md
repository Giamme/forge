# forge documentation

[← README](../README.md)

The README is the short overview. These pages hold the rest, one topic each.

| Page | What's in it |
|---|---|
| [Install and update](install.md) | npm or a git checkout, the doctor, what the installer does per CLI, updating, taking forge off |
| [Command reference](commands.md) | every `/forge` flag with examples, the `forge` command, the runner scripts and their exit codes |
| [Models, efforts and harnesses](models.md) | the `alias:effort:harness` spec, effort ladders and clamping, yolo mode, the model registry |
| [Decomposed runs](decomposed-runs.md) | decompose levels and difficulty, routing, waves, capsules, planning, splitting a task into subtasks, resuming, split and combine, `tasks.tsv` |
| [Reviews, retries and recovery](reviews.md) | verdicts, retries, infrastructure stops, severity thresholds, accepting, whole-run and shadow reviews, guards, verification, fail-first |
| [Skills and agents](skills-and-agents.md) | the skill catalogue, the marketplace, named agents, loading an agent's skills into a run, a task's own skills, their forge-ui screens |
| [Project memory](memory.md) | `.forge/memory.md` and the ledger, what each role is told, whether to commit it, spend |
| [forge-ui](forge-ui.md) | the run viewer: commands, the shared server, environment variables, privacy |
| [The dashboard app](dashboard.md) | the optional workbench: install, open, layouts, runs, terminals, harness updates, read-only mode, privacy, what it has of forge-ui |
| [Extensions of the dashboard app](extensions.md) | panels of your own: the manifest, consent, actions, network, files, secrets, run events and triggers, the kit, Design and its boards, Architecture and its map, installing from a repository or the index, the reference |
| [Run dataset](dataset.md) | every run's inputs and outcomes, kept for training decision models |
| [Run artifacts](artifacts.md) | the run directory, a plan's files, worktrees and branches |
| [Safety](safety.md) | what forge never does to your branch, preconditions, execution integrity |
| [Ripwire and Jev](add-ons.md) | optional repository context and advisory judgments |
| [Troubleshooting](troubleshooting.md) | symptoms, causes and fixes |
| [Development](development.md) | repository layout, offline checks, runtime measurement |
| [The benchmark loop](bench-loop.md) | forge benchmarked against plain Claude Code, changed, and benchmarked again: what each change did to score, cost and time |
| [Contributing](../CONTRIBUTING.md) | setting up, running the tests, the rules reviewers check, pull requests |

Deeper material that the skill itself reads lives in [`references/`](../references/): the
per-harness details, the decomposition contract, memory internals, Jev and the
dataset schema.
