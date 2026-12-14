---
type: fixed
breaking: false
audience: user
---
`forge handoff show` now suggests `forge handoff resume <plan> --harness HARNESS --take-over` when another driver was seen in the last 12 hours, since a plain resume would be refused, and its Launch choices list `max_parallel` and `timeout` once, with both values when the plan file and `run.flags.json` differ.
