---
type: added
breaking: false
audience: user
commits: 
---

**A run that your agent starts opens in the dashboard app, where you have it.** At the start of a run your agent asks "Open a
live view of this run?" now. After a yes the app's window comes forward on the run, or the app starts with it; an app that is open
keeps its terminals. Without the app the run opens in forge-ui as before, and `FORGE_UI=forge-ui` in your environment keeps it
there also with the app. `forge dash show RUN_DIR` does the same for any run. `forge setup` says how to get the app.
