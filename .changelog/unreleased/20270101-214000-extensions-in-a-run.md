---
type: added
breaking: false
audience: user
commits: 713728218,66f3a17d8
---

A task of a run can work with an extension of the dashboard app. The planner names it for a task that cannot do well
without it, such as SVG Studio for an icon or Design for a screen that has a board. The task's agent gets the extension's
skill, and its tools while the app is open. **Works with** on the plan's page takes one away or gives another, as does
`forge control extensions PLAN TASK +ID -ID`. `FORGE_EXTENSIONS=off` leaves extensions out.
