---
type: fixed
breaking: false
audience: user
commits: 
---
An implementer that runs out of output room before it writes anything (for example a model that tries to write a whole large file in one tool call) is now a failed attempt instead of an infrastructure pause. It is sent back without a review as `CUTOFF`, counts toward `--retry-failed` and escalation like any failed attempt, and the next attempt is told to write large files in parts. Before, the run paused on `empty` and, with no infrastructure retries configured, stopped with exit 8 having tried nothing else.
