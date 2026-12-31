---
type: added
breaking: false
audience: developer
commits: 
---

**An extension can read the pictures that forge took in a run.** `forge.runs.pictures({ run })` lists the pages that were looked at,
with the route and the width of each, and `forge.runs.picture({ run, id })` gives one, as the page is now or as it was before the
run. Both need the permission `runs`.
