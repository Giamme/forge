---
type: changed
breaking: false
audience: user
commits: 
---
A run spends another quarter less time in forge itself: 11 s instead of 15 s for one task on a busy 4-core machine. Helpers that have nothing to do for a plan no longer start, the records of a run and the check for new versions are written beside it, and forge's scripts load their network code only when they use the network.
