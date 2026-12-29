---
type: fixed
breaking: false
audience: user
commits: 
---

**What a reviewer repairs itself is no longer thrown away for being large.** forge refused a repair of more than 200 lines and had the
task done again, although the reviewer had already fixed what it found. Now forge takes such a repair and has a second review read it
before anything is merged: by another model of your reviewer list where there is one, else by the same one in a new session. A single
task's run does the same, and says so when nobody else has read a large repair. `FORGE_FIX_MAX_LINES` still sets the size, and with `0`
every repair is read.
