---
type: fixed
breaking: false
audience: user
commits: 
---

**A command of forge's that cannot write says so in one line, and what to do about it.** Codex runs the commands of its agent in a
sandbox, and so does Claude Code after `/sandbox`: they may write in the project and in a temporary folder, and Codex keeps `.git` and
the network from them too. A run needs all of that. Until now an agent that started one in there read something else from every
command, four times a Python error of up to 40 lines, and some had asked a model first. Now such a command stops before it does
anything, names the folder and the sandbox, and says to run it again outside. The same line tells of a folder that belongs to
somebody else and of a disk that is read-only.
