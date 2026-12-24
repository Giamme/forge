---
type: added
breaking: false
audience: user
---
An extension of the dashboard app can bring a chat with an agent of its own, beside its page. You pick the
model; the extension gives the agent its instructions, its skills and its tools, and you attach what the
chat is about and up to four pictures. The agent reads the project and changes nothing there: each tool it
calls shows in the chat, what it changes in the extension's own document is one step you can undo, and
anything more asks first. It works on claude, openclaude, codex and opencode, and on grok through its shell.
In the terminal, `forge run chat` takes the same: `--setup` for the agent and its tools servers,
`--context-file` and `--image` for what a message is about, and it answers with the steps the model took.
