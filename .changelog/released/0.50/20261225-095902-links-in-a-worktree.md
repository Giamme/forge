---
type: fixed
breaking: false
audience: user
commits: 769fb0212
---

**On Windows a run no longer empties a folder that a worktree links to.** A task's worktree can hold a link to another folder (`mklink /J`), as a `.forge/setup` or an agent makes one to the project's `node_modules`. When forge removed that worktree, git for Windows before 2.54 went through the link and deleted what is in there; a later one left the link, and the worktree's folder with it. forge takes such links out first now, and what they lead to stays.
