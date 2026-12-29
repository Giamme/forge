---
type: fixed
breaking: false
audience: user
commits: 5a2df7b95, 6be3bf0e5
---

On a Mac whose Python comes from python.org, forge no longer fails with `CERTIFICATE_VERIFY_FAILED` when it fetches skills or looks for a newer release: it goes by the Mac's own certificates there. It also leaves no temporary file behind when git cannot read a checkout's files.
