---
type: fixed
breaking: false
audience: user
---
A task whose work is in the code already no longer holds up its run. Forge fails a try that changes nothing, and there was no way on from there: another try ended the same way, and `accept` refused it. `accept` (and `forge control accept`) now takes such a task as done, and the tasks that wait for it start. The dashboard app offers it as **Take it as done**, beside what the model said about it, for several tasks at once too.
