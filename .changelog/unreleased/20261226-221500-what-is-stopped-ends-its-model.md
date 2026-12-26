---
type: fixed
breaking: false
audience: user
commits: 
---

**A command that is stopped ends the model that it has at work**, with everything the model started, before it returns. A closed
terminal left a run's models at work, and so did a kill of the command, or an agent such as Codex, which kills a command 50 ms
after it has asked it to end: they went on at your cost, and nobody took their work in. That holds for `run`, `retry`, `plan`,
`auto`, `next`, `review`, `integrate`, a solo run and a dispatch by itself. Ctrl-C is no failure any more either: a solo run says
`INTERRUPTED` and ends with 130, where it said `ERROR` and 4, a review and an `integrate` no longer end like a reviewer's no (5),
and a task whose retry was stopped can be retried again, where it went on saying `RUNNING`. What was told to outlive its terminal
(`nohup`, `forge run start`, a run of the app's) goes on.
