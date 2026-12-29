---
type: fixed
breaking: false
audience: user
commits: 
---

**An agent in a sandbox is told that a run is at work, not that it failed.** Codex runs the commands of its agent in a sandbox on
Linux and in WSL, and so does Claude Code after `/sandbox`. A sandbox has a list of processes of its own, in which a run that was
started outside of it is not to be found: `forge watch` said "failed" while the run was at work, `forge runs` "interrupted" and
`forge control show` "live no". They go by the lock now that the run holds, so your agent waits for the run in place of starting
it again.
