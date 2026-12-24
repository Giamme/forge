---
type: added
breaking: false
audience: user
commits: 
---
`forge models --scan` asks the harnesses on this machine for the models they offer now (codex through its app-server, `opencode models`, `grok models`, `agy models`) all at the same time, and keeps the answer, so the models list is no longer only forge's registry. One that cannot start, or answers in a way forge cannot read, is named with the reason, and the others' lists stay; `--refresh` has opencode update its list from models.dev first. Each model gets a family and a version, and `--latest` keeps the newest of each family. The dashboard app has an **Available models** screen with a filter by name and harness, **Latest only**, **Scan again** and **Update lists**, and New profile's model picker filters the same way.
