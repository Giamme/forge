---
type: fixed
breaking: false
audience: user
commits: 
---

On a busy computer a command that prints nothing, such as `sleep 300`, shows as running in its terminal too, and the
question before the app quits counts it. The app looked for it once, a moment after the last key, and missed one that
the shell started later.
