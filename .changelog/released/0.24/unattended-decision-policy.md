---
type: added
breaking: false
audience: user
commits: caf0146,ac278ca,08f2367
---
`run --on-decision stop|split|accept|split,accept` says what a task that stops for a decision does when nobody is there to decide. `split` has the planner split it, `accept` merges its last reviewed attempt with the reviewer's findings as known issues (recorded as forge's acceptance, listed apart in the run summary, and the run still exits 5 as for a failed review), and `split,accept` tries the split first. `accept` also covers a task that failed review with no automatic retry left. `auto --approved` now defaults to `split,accept`, so an unattended run no longer ends with nothing merged because a task waited for an answer nobody could give; `--on-decision stop` keeps the old behaviour, and a profile can set `policy.on_decision`.
