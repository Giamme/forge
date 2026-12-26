---
type: fixed
breaking: false
audience: user
commits: 
---

**git keeps your other worktrees when forge deletes a run while their folders are out of sight.** With a worktree of yours on a disk
that is not plugged in, or on the computer around a dev container, deleting a run with its worktrees made git forget yours as well:
their files stayed, but no git worked in them any more, and commits on no branch were lost. A review of a group of tasks could do the
same. forge has git forget only its own now, and the Worktrees page gives you a command that does so too.
