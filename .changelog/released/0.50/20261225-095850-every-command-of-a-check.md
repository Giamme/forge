---
type: fixed
breaking: false
audience: user
highlight: true
commits: 6db2dc6e9
---

**A check of several commands passes only when each of them does.** With `npm test` on the first line of `.forge/verify` and the linter on the second, only the linter decided: tests that failed counted as passed, and the work was merged. All of them run as before, and the check fails when one did; its log ends with their names. Let a command that may fail end with `|| true`. A line such as `[ -d web ] && npm test`, above the last one, passes where there is nothing to do. A script with `set -e` or `exit` decides by itself, as it did. The same goes for `--verify` and for verification lanes.
