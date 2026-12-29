---
type: fixed
breaking: false
audience: user
commits: 
---

**`forge dash stop` in a dev container** says at once that the app has stopped. Where a container's first program never clears
away what has ended, as `sleep infinity` does not, it waited nine seconds and then said that the app did not exit, although
it had, and the first `forge dash open` after an update failed for the same reason.
