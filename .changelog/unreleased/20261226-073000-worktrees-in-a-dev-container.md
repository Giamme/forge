---
type: fixed
breaking: false
audience: user
commits: 
---

**Runs in a dev container.** VS Code mounts a project in `/workspaces`, a folder of root's, and forge has the worktrees of a run
beside the project: no run started there, and all it said was “could not create integration worktree”. Where nothing can be made
beside a project, its worktrees go into forge's own data folder now, and the run says so. `forge runs rm` and the Worktrees and Disk
pages know both places.
