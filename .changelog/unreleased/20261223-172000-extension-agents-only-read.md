---
type: security
breaking: false
audience: user
---

The AI of a dashboard extension's chat is held to reading by the harness itself, not only asked to: whatever the extension's instructions or skills say, it runs no command that could change something, and it changes your project only through the extension's tools, whose steps you can take back. With Claude Code, OpenClaude and OpenCode it cannot read files outside the project either. For programs of your own, `forge run chat --setup` takes `"commands": "read"`.
