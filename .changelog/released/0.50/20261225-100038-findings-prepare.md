---
type: added
breaking: false
audience: user
commits: f2c2a0c1d
---

`forge findings apply --prepare` runs forge's plan step on a plan that you approve, so that `forge run start` is all that is left to do. `triage` is refused when no finding is open for it to read, and `triage-status` keeps what the harness said of a triage that failed.
