---
type: fixed
breaking: false
audience: user
commits: 
---

**A project without a `.forge` folder no longer reads as if something were wrong with it.** Settings said "`.forge` is not a real
directory; contents not read" beside each of its commands, and `forge config show` said it too. It is said only where `.forge` is a
link or a file.
