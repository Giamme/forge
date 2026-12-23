---
type: fixed
breaking: false
audience: user
commits: 
---
A skill you add, change or delete by hand, and a harness you install, show on the pages of the dashboard app and forge-ui without **Rescan**: forge looks at the names and times in the skills folders, and scans them again only when something changed. An agent of a repository that uses a skill of the same repository no longer reads "unknown skill" there, and the editor offers such skills to that repository's agents. `forge agents list --check`, `show` and `check` notice a skill that was deleted since the last scan, and `forge skills list --repo DIR` includes that repository's skills even when the saved catalogue does not.
