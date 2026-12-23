---
type: fixed
breaking: false
audience: user
---
Two split tasks in one run, or a subtask that is split again, no longer stop the run when its other tasks take up all of `--max-parallel`. Their subtasks wait for a free place. They were marked `BLOCKED` before one of them had begun, and only the next run took them up.
