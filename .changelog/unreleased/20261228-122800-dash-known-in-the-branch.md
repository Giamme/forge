---
type: fixed
breaking: false
audience: user
commits: 
---

**Home no longer asks about a run that is in your branch already.** A run that you merged by hand, or through a pull request, was known to
be there only from when its page was opened, and only until the app started again. The app looks in git by itself now: in the branch the
run began on, and in the one that is checked out. The runs' list, Home and the run's own page say the same.
