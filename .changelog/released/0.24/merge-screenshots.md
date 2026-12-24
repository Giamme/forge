---
type: added
breaking: false
audience: user
---
Screenshots of a UI task as soon as it merges (#267): with an executable `.forge/screenshots` in the repo and a `## Screens` section in a task's `prompt.md`, forge runs the hook on the merged integration commit in a throwaway checkout, detached from the scheduler, and keeps the PNGs in `tasks/<id>/screenshots/` with an `index.json`. The run prints `forge: screenshots for <id>: <dir>`, forge-ui shows a gallery on the task, and `forge handoff` lists the captures. The approval table suggests the section for tasks whose files look like UI. A failing or slow hook is one warning and never changes a task's status or the run's verdict; without the hook nothing changes.
