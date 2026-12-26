---
type: fixed
breaking: false
audience: user
commits: 
---

**A disk that was full for a moment no longer stops a run for good.** A task whose state could not be written was never
started, and one that forge could not finish was refused at each `retry`, because its work was the same as before. And
where git stopped in the middle of `integrate`, on a full disk or on Windows at a file that another program held open, your
checkout was left with some of the run's files, and the next `integrate` refused because of them. They are put back now,
and a file of your own is not touched.
