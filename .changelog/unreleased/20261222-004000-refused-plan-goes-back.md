---
type: fixed
breaking: false
audience: user
commits: 
---
`forge auto` sends a planner reply it cannot use back to the planner once, with the reason and the reply to correct, instead of ending the run with nothing built (#452). When the acceptance criteria are hidden by a code block left open, the refusal says which line opened it, and the planner is told to fence such examples with a longer fence.
