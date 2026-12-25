---
type: security
breaking: false
audience: user
commits: 
---
In the dashboard app on Linux, the page of an extension cannot get at a file of yours by having you drag something
within it. WebKit took the address of a file in a page's own drag for the file itself (CVE-2025-13947). Forge's own
window now keeps such a drag from being dropped, whichever WebKit your system has.
