---
type: fixed
breaking: false
audience: user
commits: 
---

**A run that you started in a terminal keeps its time when the app takes it into your branch.** The app then counted only
the commands it had started itself, so a run of an hour read "3s in all" on its page and in the runs' table. The time that
the run worked in the terminal is in it now.
