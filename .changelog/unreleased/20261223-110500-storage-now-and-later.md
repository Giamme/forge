---
type: fixed
breaking: false
audience: user
commits: 
---
What forge says can be taken back on disk is what `forge runs compact` takes back. Runs that are at work or changed in the last hour were counted too, though compact leaves them alone, so the dashboard app's Storage page offered space, its dry run then said "Would free 0 B across 15 runs", and it offered the same again. `forge du`, forge-ui's Disk screen and the Storage page now tell what can go now from what can go later, and a compact says how many runs it left out and why.
