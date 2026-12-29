---
type: changed
breaking: false
audience: user
commits: 
---

**The app says what an exported run needs from the web.** The file opens without the app and without a network. For its
3D map it loads three.js from cdn.jsdelivr.net, which nothing in the app said; the Export dialog and the guide do now, and
that without a network the file shows the run in 2D.
