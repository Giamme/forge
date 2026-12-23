---
type: added
breaking: false
audience: user
commits: 
---
`forge findings apply --prepare` runs forge's plan step on a plan you approve, so that `forge run start` is all that is left to do. `forge findings triage` is refused when no finding is open for it to read, rather than asking a model about nothing, and `triage-status` keeps what the harness said of a triage that failed (`detail`). A plan that comes from a triage has the title of its proposal in the lists of runs.
