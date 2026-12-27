---
type: added
breaking: false
audience: user
commits: 
---

**`forge uninstall` takes forge off a computer again.** `npm uninstall` runs nothing of a package's own, so it left the links in your
agents' folders, the dashboard app and its icon behind. `forge uninstall` closes the app and takes all of that away, says how much it
is, and asks first; `--dry-run` only says it. Your runs, what forge remembers of them and your settings stay, unless you add `--all`. Your
projects are never touched: it names the ones that have something of forge's in them, and the folders of your own that hold runs.
