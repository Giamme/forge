---
type: added
breaking: false
audience: user
commits: 
---

**A run that your agent starts opens in the dashboard app, where you have it.** At the start of a run your agent asks "Open a
live view of this run?" now. After a yes the app's window comes forward on the run, or the app starts with it; an app that is open
keeps its terminals. Without the app the run opens in forge-ui as before, and `FORGE_UI=forge-ui` in your environment keeps it
there also with the app. You can approve the plan in the app too: the agent is told how to follow the run that this starts.
`forge dash show RUN_DIR` shows any run so, and `forge setup` says how to get the app.
