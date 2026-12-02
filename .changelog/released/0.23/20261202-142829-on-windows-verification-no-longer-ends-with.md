---
type: fixed
breaking: false
audience: user
commits: 
---
On Windows, verification no longer ends with an error when forge-ui or another reader has `verification.lanes.json` open at the moment forge rewrites it: the rewrite waits briefly for the reader instead.
