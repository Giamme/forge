---
type: added
breaking: false
audience: user
commits: 
---

A new project in the dashboard app without a terminal. A run needs a git repository with a commit in it, and whoever
opened a plain folder was told to run `git init` there first. Now the app asks, and has git do both: by **Make it a
repository** on a project's page, by **New run here**, and for a folder picked for a new run. It shows the exact lines
first, how many files the first commit takes in, what stays out of it (`node_modules`, `.env` and caches), and which
file may hold a password.
