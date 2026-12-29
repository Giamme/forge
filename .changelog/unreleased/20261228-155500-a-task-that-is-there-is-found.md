---
type: fixed
breaking: false
audience: user
commits: 
---

**A plan is not refused for a task that it has.** On a busy computer, and more often on a Mac, `forge-parallel.sh plan`
could stop with "depends on unknown task" though that task stood in the plan's list, and `retry`, `accept` and `split`
with "no task … in this plan": forge had stopped reading the list at the word it looked for, and took it for a failure
that the list's writer was cut off by that. A second try went through. It reads the list to its end now, here and
wherever else it asks whether a word is in a list.
