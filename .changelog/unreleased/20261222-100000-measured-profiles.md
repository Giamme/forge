---
type: changed
breaking: false
audience: user
commits: 
---
The built-in profiles follow the benchmark loop. `balanced` builds medium tasks with `sonnet:low` and high ones with `opus:low` (before: `sonnet:medium` and `opus:high`), and `lite` builds both with `sonnet:low`. In both, `sonnet:low` reviews every task and repairs the small findings it confirms in its own copy, which forge takes as one more commit of the task; `--no-review-fixes` leaves the code to the implementers alone. A task that failed twice gets its third attempt one effort higher. Against one plain Claude Code session with opus at high effort, both builders passed twice as many security tasks and scored at least as high on web projects, `opus:low` for about 0.8 times the cost and `sonnet:low` for less than half of it. To keep the old routing, save it as a profile of your own (`forge config profile create`).
