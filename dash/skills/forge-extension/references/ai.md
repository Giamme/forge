# Tools for an AI, their skill, and a chat with an agent of its own

## Tools

`tools` in the manifest is what an AI may call: from a harness session, through `forge dash mcp` (an MCP
server: `claude mcp add forge-dash -- forge dash mcp`) or `forge dash ext call`, and from the extension's own
chats. The AI sees a tool as `<extension id>__<tool>`, for example `tagger__tag`. Tools are on the card:
adding one turns the extension off until the person accepts the card again.

**A tool that runs an action:**

```json
"tag": { "action": "tag", "description": "Tag a commit with a version.",
         "fields": { "name": "The version, like v1.2.0", "commit": "The commit's hash" } }
```

The action's permissions, patterns and limits hold. One that changes something asks the person first, in the
app, with the exact line; the AI is told when they decline.

**A live tool**, which the extension's background page answers:

```json
"write": {
  "handler": "page", "changes": "document", "title": "Write a note",
  "description": "Writes a note: a new one, or a new text for one that is there. Give the whole text.",
  "input": { "type": "object", "required": ["name", "text"], "properties": {
    "name": { "type": "string", "description": "The note's name, as list gives it", "maxLength": 80 },
    "text": { "type": "string", "description": "The whole note, as Markdown", "maxLength": 200000 } } }
}
```

```js
forge.tools.handle('write', async ({ name, text }, call) => {
  await call.files.write({ folder: 'notes', path: `${name}.md`, text })
  return `"${name}" is written.`
})
```

- `input` is a JSON Schema of an object. It may use type, properties, required, items, enum, const, pattern,
  the limits, description and default. The app checks each call against it.
- `call` is the bridge for the project the AI works in, which need not be the one on screen: use
  `call.files`, `call.store`, `call.project.get()`, not `forge`'s. `call.by` is who asks, `call.signal` ends when the
  call is given up.
- Two AIs may call at once. `desk.on(call, work)` of `~kit/desk.js` takes the calls of a project one after the other
  and keeps what was read before at hand, and its `inside()` reads a path however an AI writes it.
- Answer with a text, a value (sent as JSON), or `{ content: [text, await forge.picture(canvas)] }`: 8
  parts, 64 KB of text, 2 MB a picture.
- An error you throw is what the AI reads. Say what to do next: `There is no note "x". The tool list gives
  the names.`
- `"changes": "document"` is for a tool that changes the extension's own document: its declared folders and
  its store. It needs no dialog, and read-only mode refuses it. Without it, the tool can only read: the app
  refuses what it writes in the project. Tell the page of each change, so that it is one step to undo (see
  [app.md](app.md)).
- 120 seconds, or `timeout` in the manifest, up to 600.

**Tools an AI uses well:**

- One to see everything (a list or a tree with ids), one to read a thing whole, then the few that change
  something. Four good tools are better than fifteen.
- The description says when to use it and what to call first. Every property has a description with an
  example.
- Let it do many things in one call (a list of changes), and answer with the new ids and what is there now,
  so that it need not read it all again.
- An AI that draws should see what it drew: a tool that answers with a picture of the result.
  `pictureOf(element)` of `~kit/picture.js` gives a canvas of anything the page shows, on the hidden
  background page too.
- Never answer with more than it needs. Say how much was left out and how to ask for it.

Try each as an AI would, with the app open:

```bash
forge dash ext tools
forge dash ext call notes__write name=Hello text='# Hello'
forge dash ext call notes__write --fields '{"name": "Hello", "text": "# Hello"}'
```

## The skill that goes with the tools

```json
"skills": ["skills/my-notes"]
```

Every extension with tools brings one: `ext check` warns while there is none. It is for the agent that a person runs in a
terminal, in Claude Code, Codex or another harness. The card offers it with the permissions, and the app copies it to where
those load their skills, updates it with the extension and takes it out with it.

`skills/my-notes/SKILL.md` begins with its head, and stays short, for an agent reads all of it each time:

```markdown
---
name: my-notes
description: Read and write the project's notes with the Notes extension of the Forge dashboard app. Use when the user asks for a note, or to look something up in them.
allowed-tools: ["Bash(forge dash ext tools*)", "Bash(forge dash ext call my-notes__*)"]
---
```

- **`name`** is the folder's name, and one that no other skill of the person has: begin it with your extension's id.
- **`description`** is all that an agent sees until it needs the skill: what it does, and "Use when …" in the words that a
  person would say.
- **`allowed-tools`** is what Claude Code then does without asking. The person reads it on the card, so ask for the skill's own
  tools and no more. Never use a command that runs as the skill loads (`` !`git log` ``).

The text says, in this order:

1. **When** to use it, and when something else serves better.
2. **How to call the tools**: over MCP they are `my-notes__write`; in a shell
   `forge dash ext call my-notes__write name=plan text="# Plan"`, with `--fields -` for what is long. `forge dash ext tools`
   lists each with its fields.
3. **The order of work**: what to read first, what to change then, how to see that it is right.
4. **The main mistakes**, each with what to do instead.
5. **While the app is closed**, the tools do not answer. Say which files the agent may write itself, or that it has to ask the
   person to open the app.

What the work needs only now and then goes into `references/`, with a line in the text that says when to read it. If a skill of
your chat says it already, copy that file there. The check knows your tools: it warns where the skill names one, or a field of
one, that is not there. It names a tool only by its whole name, `my-notes__write`.

A change of the skill turns nothing off. The extension's page shows the person what is different, and they update their copy.
One that they changed by hand stays as it is.

## A chat with an agent of its own

```json
"agents": { "writer": { "title": "Writer", "about": "Writes and tidies the notes with you",
                        "file": "agents/writer.md", "skills": ["skills/writing"] } },
"chats": [ { "id": "writer", "title": "Write with AI", "icon": "sparkles", "agent": "writer",
             "tools": ["list", "read", "write"], "hello": "Say what to write down.",
             "start": "Write a note", "hint": "Say what to write down, and where you read of it",
             "starters": ["Write a note on how this project is built and tested"] } ]
```

The app draws the chat, and the person picks the model. The agent reads the project and changes nothing
there but through the tools. Without `tools` it has all of the extension's; with `[]` it has none.

- **The agent's file** is short: who it is, what the person sees while it works, which tool to call first,
  what it must leave alone, how it answers (in a sentence or two: the work is on the screen).
- **A skill** of the chat (`agents.<id>.skills`, not the `skills` above) holds what it takes to do the work well: the format of the document, the rules of a good one,
  the steps, an example. Its `SKILL.md` has a `name` and a `description`. The agent sees it as
  `<extension id>-<folder>`, so name it so in the agent's file.
- **Starters** are first messages a person would really send. Three are enough.
- **`start` and `hint`** are for Home, where a chat may begin with your agent: `start` is what one picks it for there, as a
  person would say it ("Draw a screen"), and `hint` is what the empty composer asks for then.
- **What it is about** goes with the next message: `forge.chat.context({ chat, items: [{ id, title, icon,
  text, image }] })`, again each time the selection changes. Put the ids the tools take in `text`. `image` is
  a Blob; the person sees each item as a chip and may leave it out. 8 items, 8,000 characters, 4 pictures.
- `forge.chat.open({ chat, text })` opens it with words written in for the person to send.
  `forge.chat.send({ chat, text })`, from a click, sends words the person typed in your page.
- `chat.changed` says when its agent starts and ends: `{ chat, running, project }`.
