---
type: fixed
breaking: false
audience: user
commits: 
---

**On an older Git for Windows forge asks its questions in Git Bash's own window too.** Before version 2.47 (October 2024), and
where its pseudo consoles are turned off, forge took that window for no terminal: `forge setup` refused to ask, `forge install` left
its questions out, and `forge uninstall`, `forge runs rm` and `forge dash stop` wanted `--yes`. What a command says comes line by line
there now, and no longer all at its end.
