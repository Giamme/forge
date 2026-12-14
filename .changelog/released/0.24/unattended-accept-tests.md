---
type: fixed
breaking: false
audience: user
commits: 6e3ca3e
---
`run --on-decision accept` (the fallback of `auto --approved`) no longer merges an attempt that breaks the tests it touches. When the repository has a `.forge/verify-subset` command, forge first runs the tests the attempt affects on the reviewed commit, as `plan --pre-review-tests` does; if one fails on it and passes on the task's base, the task is not accepted and waits for a person, with the failures in `tasks/<id>/accept.tests.md` and the reason in its `decision.md`.
