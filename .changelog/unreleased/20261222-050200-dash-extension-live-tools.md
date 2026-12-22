---
type: added
breaking: false
audience: user
---
An extension's tools for AIs can be answered by its own page (`"handler": "page"`), not only by a command:
they read, draw or edit its document, hand back pictures, and each change is one step in the extension's
undo list, under the AI's name. An extension's page under Manage shows what its tools did, by whom and how
long each took. `forge dash mcp --tools A,B` offers a harness only the tools you name, and
`forge dash ext call TOOL --fields JSON` calls one from a shell.
