---
type: changed
breaking: false
audience: user
commits: 
---
The built-in profiles follow forge's benchmark loop (`docs/bench-loop.md`). `balanced` builds medium tasks with `sonnet:low` and high ones with `opus:low` (before: `sonnet:medium` and `opus:high`), and `lite` builds both with `sonnet:low`. In both, `sonnet:low` reviews every task and repairs the small findings it confirms in its own copy, which forge takes as one more commit of the task; `--no-review-fixes` leaves the code to the implementers alone. A task that failed twice gets its third attempt one effort higher. On 64 benchmark tasks that forge was not tuned on, `balanced` scored level with one plain Claude Code session with Opus at high effort for about 0.7 times the cost, and `lite` for about a third, both in less time (0.85 and 0.42 times with an API key, where a plain session's prompt cache is as short as forge's). To keep the old routing, save it as a profile of your own (`forge config profile create`).
