---
type: changed
breaking: false
audience: user
commits: 
---

**A task is no longer reviewed by the model that wrote it while its pool of reviewers has another.** With the same models listed for writing and for reviewing, both lists were handed out in step, so each task was reviewed by its own author. Now a reviewer whose turn it is passes such a task to the next of the pool. This holds for a plan's table, for subtasks, for `forge control models`, for a single task under a profile, and when a retry moves a task to the model of its reviewer. In a pool of one model at several efforts the reviewer takes another effort. A reviewer that you name for a task stays.
