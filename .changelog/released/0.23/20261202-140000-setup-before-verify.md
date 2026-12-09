---
type: added
breaking: false
audience: user
commits: f25f86d, 8704051
---
When a run's verification fails after a lockfile or a path in `.forge/setup-inputs` changed since setup ran, forge now says that generated files may be out of date instead of leaving you to hunt for a broken merge. `--setup-before-verify` re-runs setup in the integration checkout before verification so those files are rebuilt.
