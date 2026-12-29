---
type: fixed
breaking: false
audience: user
commits: 
---

**Runs in a dev container**: where a container's first program never clears away what has ended, as `sleep infinity` does
not, forge took a program that had ended for one that still runs. It waited 20 seconds for nothing after a check that had left
something in the background, up to 10 after a Ctrl-C, and a task's last summary could wait for ever.
