---
type: fixed
breaking: false
audience: user
commits: 
---

**Repositories of which you have checked out only some folders** (`git sparse-checkout`). When a task changed a file in a folder that
is not checked out, it was merged without that change, and nobody was told; when it made a new file in one, it ended as `ERROR`. All of a
task's work counts now, and its agent is told that a file which is not there may exist. And when git cannot take up what a task did,
as with a repository that was made inside of the project, the task gives git's reason.
