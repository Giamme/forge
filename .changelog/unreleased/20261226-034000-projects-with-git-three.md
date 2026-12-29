---
type: fixed
breaking: false
audience: user
commits: 
---

**Projects and Worktrees know a repository as Git 3.0 makes it**: the branch a checkout is on shows also where git keeps its refs in
tables (reftable). And of a project that stands in worktrees of a bare repository, the page still tells which branches are merged,
though git no longer finds a bare repository by itself (`safe.bareRepository = explicit`).
