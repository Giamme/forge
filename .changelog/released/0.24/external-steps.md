---
type: added
breaking: false
audience: user
commits: 145cdc0
---
A plan can hold steps forge does not run: a `tasks.tsv` row whose dwarf cell is `external` (a spike, a sign-off, a look check against a design, a deploy) names its owner and a `done when:` line in its `prompt.md`. It takes part in deps but is never dispatched, reviewed or counted as an attempt; once its deps merge it waits as `EXTERNAL` ("waiting on a person"), its dependents wait for it, and `forge control done <plan> <id> --evidence "<url or text>"` marks it done and lets them start. The `run` output, the run summary, `forge handoff`, `forge runs` and forge-ui say what each waits for, whose it is and since when, `results.tsv` keeps its evidence, and `plan --after` refuses to chain after a plan with an open step, naming it and its owner.
