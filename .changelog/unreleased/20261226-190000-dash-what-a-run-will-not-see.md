---
type: added
breaking: false
audience: user
commits: 
---

**Start a run says what the run will not see.** A run starts from the last commit of the branch that is checked out. When
its goal names files that are not committed yet, such as a design board you just drew, the app says so under the goal and
beside the plan, and a key opens a terminal with the commit typed. **Mend it with a run** in Architecture, CI and GitHub
goes on from the run that it is about, and says so when that is about another branch than the one checked out.
Extensions can say both to Start a run: `after` and `branch` in `ui.start_run`.
