---
type: changed
breaking: false
audience: user
commits: 
---

**`forge doctor` says what mends an agent's link to forge.** After a change of Node (nvm, fnm) the link in an agent's skills folder
leads to the old one's packages: broken, or to an older forge that the agent goes on running. The doctor names both now, and
`forge install` mends them.
