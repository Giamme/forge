---
type: changed
breaking: false
audience: user
commits: 
---
forge's own bookkeeping no longer grows with the repository. In one of 6,000 files it took 33 to 40 seconds of a one-task run, and now takes 18: the checkout's own index says what is unchanged, instead of every file being read again, and the reviewer's copy takes the objects as they are instead of compressing them again.
