---
name: __ID__
description: Read, write and tidy the notes of a project with __NAME__, an app in the Forge dashboard. They are Markdown files in the project's notes folder. Use when asked to write something down for the project, or what is noted about it.
allowed-tools: [Read, Write, Edit, "Bash(forge dash ext tools*)", "Bash(forge dash ext call __ID____*)"]
---

# __NAME__

The person has the project's notes before them in **__NAME__**, an app inside the Forge dashboard. A note is a Markdown
file, `notes/<name>.md`.

**With its tools, while the app is open.** Prefer them: each call is one step on the person's page, in your name, that they
can take back. Look for tools named `__ID____…` among your own. With a shell instead:

```sh
forge dash ext call __ID____list                                  # what is there
forge dash ext call __ID____write name=Hello text='# Hello'       # a call, its fields as FIELD=VALUE
```

Exit 1 says that the app is not open, and exit 4 with "none is open" that it has no window: ask the person to open one. If
no `__ID____…` tool is listed, the extension is off: the person turns it on in the app, and you must not try to.

**On the files, while it is closed.** Read and write them as any other.

## Writing a note

1. `__ID____list` first: is there a note about this already? Then `__ID____read` it.
2. `__ID____write` takes the whole text, not only what changes: what you leave out is gone.
3. The first line is `# ` and the title. Then what a reader needs to know if they stop there, then `## ` sections.

What the person wrote is theirs: change what was asked, and `__ID____remove` a note only when they say so.
