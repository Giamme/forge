---
type: fixed
breaking: false
audience: user
commits: 
---
`forge auto` and `forge plan` split a goal when you give `--decompose-level`, however short the goal is. It ran as one task up to 30,000 characters, and the level had no effect. `--plan auto` or `--plan never` beside the level still keeps such a goal as one task.
