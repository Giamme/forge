---
type: fixed
breaking: false
audience: user
commits: 
---

**On Windows forge says what Codex's sandbox does to it.** In two of the three that Codex has there Git Bash cannot start, so every
command of forge's ended with "fatal error - CreateFileMapping", or with a number and no word. It says now that Git Bash could not
start and that the command has to run outside of the sandbox. In the third Codex keeps `~/.config` from its agent, where the list of
the runs is: `forge runs`, `forge watch`, `forge handoff` and `forge pr` said that there was no run while one was at work, and
`forge setup show` that the setup was never done. They say that they cannot read it, also where it is `sudo` that closed the file.
