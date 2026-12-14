---
type: fixed
breaking: false
audience: user
commits: 
---
A task's edit of a file that a later task owns no longer merges. When a task that depends on it, directly or through others, lists the exact path in its `files`, the runner restores that file to the task's base before the diff is captured, so two page tasks that each ran the build and committed a partial `index.html` no longer conflict over the file the assemble task writes. The review prompt names the dropped files, `tasks/<id>/drift.dropped` lists them, and the run summary shows them as `(dropped: owned by <task>)` instead of `(named in the brief)`. The planner is also told that a module task asked to run the build must not commit what it writes.
