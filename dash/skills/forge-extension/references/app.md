# An app of its own

An extension with `app` in its manifest has an icon on the area bar, and its page fills the window beside
it. It should feel finished: a person who opens it with nothing else around would take it for a whole
program. Start from `forge dash ext new "<Name>" --template app` and read its files first. Each part below
is in it.

```json
"app": { "icon": "notebook-pen", "open": "notes", "detail": ["writer"], "detail_open": true }
```

- `open`: the main panel its icon opens. `detail`: panels and chats on its right. `drawer`: panels along the
  bottom, for a log or a timeline.
- `detail_open` is true when what is there helps from the first minute, such as the chat.

## The page draws its surface, the app the rest

Do not draw a title, a menu bar, a dialog or a notice in the page. Ask the app, and it looks like the app:

| You want | Call |
|---|---|
| the open document's name, "not saved" | `forge.panel.set({ title, dirty, badge })`; with `home: true` the extension's name before it is the way back to all of them, and `panel.action` says `home` |
| keys in the header (8 at most): make, undo, redo, a mode | `forge.panel.actions({ actions: [{ id, title, icon, on, disabled, primary, menu }] })`, and `forge.on('panel.action', ({ id, item }) => …)` |
| a menu, on a right click or under a key | `forge.menu(event, [{ title, icon, keys, danger, run }, null, …])`; `null` is a line. `{ paste: true, run: (text) => … }` is the app's own Paste, with the capability `clipboard`: no page can read the clipboard itself |
| a question, a line of text | `forge.ui.confirm({ title, text, danger })`, `forge.ui.prompt({ title, label, value })` |
| a notice | `forge.ui.toast({ title, lamp })` |
| commands in Ctrl K while the page is open | `forge.commands.set({ commands })`, and `command.run` |
| a file for the person | `forge.ui.save({ name, data })`, from a click |
| something long at work | `forge.jobs.start({ title })`, `jobs.progress`, `jobs.end`; stop on `jobs.stop` |

Take nobody away from what they do. `ui.open`, `ui.start_run` and `chat.open` go there only while the person's last
click or key was in your extension, and answer `{ opened }`. Otherwise the person gets a notice with a key, and the
answer is `{ offered }`: do not say in the page that they are there. Call `forge.menu` from the click or key itself.
After three noes in a row your questions answer `busy` for a minute.

Lay the surface out with the kit's classes: `<body class="fd-app">`, then `.fd-bar` for tools of the
surface, `.fd-columns` with `.fd-pane` on a side and `<main>`, an `fd-handle` between them, `.fd-status` for
facts along the bottom. The kit has the controls such a page needs: `fd-number`, `fd-slider`, `fd-select`,
`fd-segmented`, `fd-color`, `fd-search`, `fd-tree`, `fd-popover`. `stage.js` pans and zooms a canvas or a map.

## The document

- Keep it as plain files in one declared folder of the project (`permissions.folders`), in a format a
  person can read: Markdown, HTML, SVG, JSON with one thing on a line. Git keeps it, and an AI can read it.
- Put reading and changing it in one module that both the page and the background page import. A change is
  plain data that says what was there and what is there now: `{ title, items: [{ name, before, after }] }`.
  It can then be told over the bus, taken back and done again.
- `forge.files.list` answers nothing for a folder that is not there yet, and the first write makes it.
  Never write only to open the page.
- `forge.files.watch({ folder })` works for the project that is picked: call it again on `project.changed`.
  Your own writes come back as `files.changed` too. Do not replace what a person is typing with what is on
  the disk.
- Name a file by what the person calls it with `fileName(title)` of `~kit/names.js`: every script keeps its letters.
- Undo and redo with `history.js`: `history({ changed })`, then
  `do({ title, by, join, done, undo, redo })`. `join` makes one step of what is done in one go. Show the
  title of the step on the key: "Undo: Rename Home".
- Small things that are not the document (a zoom, a folded pane) go in `forge.state`, never in its files.

## Two pages

`background` in the manifest is a page that runs while no panel of the extension is open, in one of the
app's windows. It answers the AI's tools and says what the pieces show. It has no document on screen, so
after a change it tells the page: `forge.bus.send({ topic: 'change', data })`, which the page hears as
`bus.message` and keeps as a step of its history, with who made it. The bus reaches every window of the app.

The background page is in one window only, often not the one the user looks at, and it may start after your
page. For what a page wants of it use `~kit/background.js`: `answers(forge, { draw: async (data) => … })` on the
background page, `new Background(forge, { told })` and `await background.ask('draw', data)` on the page. It asks
again until somebody is there. `bus.send` with `here: true` never leaves the window, so never use it for that.
A picture goes along as a file: put it in `~own` (capability `own-files`) and name it in the question.

## Several documents

When people will want two of them side by side, give each a tab of its own: `forge.ui.open({ panel, document, title })`,
from its menu, the middle button and Ctrl Enter. `~kit/tabs.js` has what the page of such a tab needs. A tool that shows
the person something uses `~kit/show.js`: the page they look at goes there, and only without one they get a notice.
`forge dash ext schema` says how both are called, under `kit`.

## Before you call it done

- A panel about a project says `"needs": "project"` in the manifest. The app then says in its place that no project is
  open, or that its folder is gone. `project.get` answers null, or `missing: true`: draw nothing, and begin when
  `project.changed` brings one: the same project, without `missing`, when its folder is back.
- The app is read-only (`hello.read_only`): it says so in its own words, and nothing that cannot work is offered.
- A first run with an empty folder says what to do, with the key that does it.
- Dates and numbers are in the language of the page's words: `new Intl.DateTimeFormat('en-GB', …)`. With no language
  named they come in the browser's.
- A file written by someone else shows within a second. A broken one is named, and the rest still works.
- Another project is picked while it is open: what was open and its history go.
- A long name, a thousand items, a window 900 pixels wide. `content-visibility: auto` on the rows makes a long list
  fast. Then no `:has()` may ask about such a row: Chrome loses one that is moved before it was drawn. Use
  `:focus-within`, or an attribute that the page sets.
- Every key has a tooltip with its shortcut (`data-tip`, `data-keys`). Ctrl K and the app's own shortcuts still
  work: handle only the keys you use, and call `preventDefault` only on those.
- What is cut short has the whole of it as its `title`, and an age the exact time. A title shows as the tooltips do, and
  only where it says more than can be read already. Two facts stand on two lines.
- Listen for a press on the key, not on the icon or picture in it: what lies in a key leaves the pointer to the key, so
  a press is not lost when its picture changes meanwhile. Only what has a `title` or a `data-tip` keeps it.
- Nothing moves by itself, but for work the person asked for.
