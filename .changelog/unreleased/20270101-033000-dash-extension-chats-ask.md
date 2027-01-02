---
type: added
breaking: false
audience: user
commits: 07751ec9e, 410795122, 482054d02, 8cc194b37
---

The chat of an extension can keep a talk for each of its documents and turns to the one that belongs to what its page shows; you can open any other all the same. Its agent can ask with answers to press, at the end of the talk: one press answers, and several questions are answered together. For who makes extensions: `talk` in `chat.open`, `chat.send`, `chat.context` and `chat.changed`, `asks` in `chat.context`, `call.talk` for a live tool, and `behind` in `chat.send`, which leaves in front what the person looks at. `chat.changed` tells of each answer now: one that was over within a second or two, and one that began right after another, could pass the app by.
