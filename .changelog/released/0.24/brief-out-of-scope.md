---
type: added
breaking: false
audience: user
commits: a57bfe0,463a654
---
A task's `prompt.md` can list cases it need not handle under `## Out of scope`. The review prompt lists those entries and says they bind: the reviewer records a case one of them covers as a `FORGE_OUT_OF_SCOPE:` note naming the entry, which never blocks, while a problem no entry covers still blocks as before. `plan` names tasks about timeouts, parsing or input formats that have no such section, and when a task's reviews stop converging its `decision.md` suggests an out-of-scope entry first, with the last reviews' new `reach=unusual` findings as candidates.
