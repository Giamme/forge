---
type: security
breaking: false
audience: user
---
The dashboard app holds every item a link or a typed address names (a run, a project, an extension's
panel, a workspace and the run and project it shows, a terminal view) to the shape of its kind before
it shows the page, so an address with a hidden `/` or `?` never reaches a read: it opens the nearest
page above it and says so.
