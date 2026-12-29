---
type: fixed
breaking: false
audience: user
commits: 
---

**An agent's sandbox no longer takes the place of your open app.** Where a sandbox may write in forge's data folder, `forge dash open`
and `forge ui open` started a second one in there. It ended with the command, and forge no longer knew of the one that you had open.
Now neither starts or stops anything from inside the sandbox of Codex or Claude Code: the agent reads that the command is one for
outside. `forge dash status` and an extension's tools no longer say that the app is not running where it only cannot be reached.
