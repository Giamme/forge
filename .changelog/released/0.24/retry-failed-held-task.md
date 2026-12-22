---
type: fixed
breaking: false
audience: user
---
`run --retry-failed` now says which task it does not re-queue and why (for example a task whose decided attempts are used up), with the `retry` command that resumes it, instead of ending with the same summary and no word. The end-of-run hint offers `run --retry-failed` only when a run would retry one of the failed tasks, and lists the others under `retry` with their reason.
