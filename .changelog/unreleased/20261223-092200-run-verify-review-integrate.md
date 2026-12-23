---
type: added
breaking: false
audience: user
---
`forge run verify`, `forge run review` and `forge run integrate --approved` do for a finished run what an agent session did: they check it, review it as a whole and take it into your branch, in the background, with a log and an exit code beside the plan. A run remembers the branch it was taken into.
