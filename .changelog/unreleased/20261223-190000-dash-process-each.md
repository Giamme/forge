---
type: changed
breaking: false
audience: user
---

In the dashboard app, an extension that crashes or gets stuck no longer takes the pages of all other extensions with it.
In Chrome, Edge and their kin each one now has a process of its own, and connections of its own, so one that loads a
large model does not keep the others waiting either.
