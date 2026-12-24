---
type: fixed
breaking: false
audience: user
---
What `forge control` sets for a run now reaches the subtasks of its split tasks: a findings threshold, a timeout, the budgets for retries, and the models and agents of a difficulty for the ones that have not started. Until now they kept what they had when the task was split. `forge control show` counts them in its tiers and lists what was asked of them, by path.
