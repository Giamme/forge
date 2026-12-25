---
type: changed
breaking: false
audience: user
commits: 
---
The built-in profiles follow forge's benchmark loop (`docs/bench-loop.md`). `balanced` builds medium tasks with `sonnet:low` and high ones with `opus:low` (before: `sonnet:medium` and `opus:high`), and `lite` builds both with `sonnet:low`. In both, `sonnet:low` reviews every task and repairs the small findings it confirms in its own copy, which forge takes as one more commit of the task; `--no-review-fixes` leaves the code to the implementers alone. A task that failed twice gets its third attempt one effort higher. On 129 benchmark tasks that forge was not tuned on, `balanced` shipped 60 of 100 security features working and safe where one plain Claude Code session with Opus at high effort shipped 43 (most of those tasks come from projects whose other tasks forge learned from; on 12 tasks from projects new to it the two were level), and scored level on web projects, small servers, whole programs and large changes, for 0.67 times the cost and 0.82 times the time. `lite` took 0.32 times the cost and scored level too, except on whole programs, where it was 7.6 points behind. With an API key, where a plain session's prompt cache is as short as forge's, the costs are 0.81 and 0.38 times plain's. To keep the old routing, save it as a profile of your own (`forge config profile create`).
