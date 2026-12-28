---
type: fixed
breaking: false
audience: user
commits: 
---

**CI names the command that failed when its log does not say why.** Once the log of such a job was read, the headline said only "It ended
with exit code 1", which told less than before. It says "npm run check ended with exit code 1" now. The lines that npm, pnpm and yarn add
after a script that failed are no longer taken for the reason.
