---
type: fixed
breaking: false
audience: user
---
`forge run start` and `forge run next` refuse a plan whose repository was moved or deleted (exit 3), and the plan goes on waiting. Before, the run ended in its first second and said that the repository has no commit yet. The dashboard app says why a run could not go on.
