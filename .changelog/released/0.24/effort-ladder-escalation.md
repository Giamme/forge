---
type: fixed
breaking: false
audience: user
commits: e2448a9,b69703d
---
A profile that runs one model at different efforts in different tiers (for example `sonnet:medium` on the medium tier and `sonnet:high` on the high one) now escalates a failing task to the higher effort instead of stopping for a decision with "already in the highest tier". The step up gets its own failed attempts before the next escalation. Profiles with one model per tier route as before.
