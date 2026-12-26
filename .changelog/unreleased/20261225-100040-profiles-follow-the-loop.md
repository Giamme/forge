---
type: changed
breaking: false
audience: user
commits: 3514596e6, 2fc1bcb49
---

The built-in profiles have other models. `balanced` builds medium tasks with `sonnet:low` and high ones with `opus:low` (before: `sonnet:medium` and `opus:high`), `lite` builds both with `sonnet:low`, and in both `sonnet:low` reviews every task and repairs what it confirms. A task that failed twice gets its third try one effort higher. In the benchmark `lite` cost a third of a plain Claude Code session and scored level too, except on whole programs, where it was 7.6 points behind. To keep the old routing, save it as a profile of your own (`forge config profile create`).
