---
type: fixed
breaking: false
audience: user
commits: b41faba42
---

**A run no longer throws away uncommitted work where your shell names one repository for every git.** With `GIT_DIR` and `GIT_WORK_TREE` set to the project, every git of a run worked in your own folder: a scripted task emptied it of what was not committed, and forge's commits came onto the branch you were on, while the run said that it had touched neither. `GIT_DIR` alone, as git sets it for hooks and for its own aliases in a worktree, moved the branch too. forge goes by its own folders now, whatever the shell names.
