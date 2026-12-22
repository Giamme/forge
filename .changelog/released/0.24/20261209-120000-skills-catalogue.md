---
type: added
breaking: false
audience: user
commits: bac20e8
---
`forge skills scan`, `list` and `show` catalogue every agent skill on this machine: which of claude, openclaude, codex, opencode, antigravity and grok load it (their plugins and the repository's own folders too), under what name, and where it came from. Two different skills with one name are flagged as a clash. `forge setup` offers the first scan, and the new `forge doctor` reports the catalogue's age, skills no harness loads, broken links and clashes.
