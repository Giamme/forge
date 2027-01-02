---
type: fixed
breaking: false
audience: user
commits: 5a1ec29d0, a2ce09e0d
---

**A chat keeps all that the model said.** On its way to an answer a model says several things: what it looks at, what it found, what it would do. The app showed only the newest of them: as the model went on, its last message made way for the next one, and no more than its first line was left, folded into the line that counts the steps. Now each message stays where it came, and what the model read and ran between two of them is a line that opens. That holds for planning chats, for the chats of extensions and for the chat of a run, also where you stopped an answer or it broke off. Chats from before get their messages back, as far as their logs are still there.
