# Extensions of the dashboard app

The [dashboard app](dashboard.md) takes extensions: panels of your own beside the app's, keys and
marks inside its own panels, and whole apps, each with a page, a document in your project and an AI
beside it. They read forge's runs, run the commands they declare, and tell the bell when something
happens. Five come built in (GitHub, CI, Design, SVG Studio and Architecture); you can make your own in a few
minutes, or have your AI make one.

An extension is a folder with a `forge-extension.json` and plain web files. There is no build step,
no package to install and no server to run.

- [What an extension may do](#what-an-extension-may-do)
- [The built-in extensions](#the-built-in-extensions)
- [Make one](#make-one)
- [An app of its own](#an-app-of-its-own)
- [Chats with an agent of its own](#chats-with-an-agent-of-its-own)
- [Pieces in forge's own panels](#pieces-in-forges-own-panels)
- [Models on your computer](#models-on-your-computer)
- [Programs on your computer](#programs-on-your-computer)
- [What a frame may use](#what-a-frame-may-use)
- [Install and update](#install-and-update)
- [Actions, network, files and secrets](#actions-network-files-and-secrets)
- [Run events, controls and triggers](#run-events-controls-and-triggers)
- [Tools for your AI](#tools-for-your-ai)
- [The kit](#the-kit)
- [GitHub](#github)
- [CI](#ci)
- [Design and its boards](#design-and-its-boards)
- [SVG Studio, the project's drawings](#svg-studio-the-projects-drawings)
- [Architecture, the map of a project](#architecture-the-map-of-a-project)
- [Commands](#commands)
- [Reference](#reference)

## What an extension may do

Every extension is off until you accept its card in the app's **Extensions** panel, or, for one that
comes with Forge, at the app's [first launch](dashboard.md#the-first-launch). The card says, in plain
words, what it reads, each program it runs (with the full path your `PATH` gives it), each host it
reaches, each program on your computer that it talks to, each folder of the project it reads or writes,
and each of its actions as the exact command line. It also names each key, mark and section it adds to
forge's panels, each tool it offers your AI, its chats with their agents, and each model it would ask you
to download. The [skill for your agents](#a-skill-for-your-agents) that it brings is offered there too,
and you can leave that out. Accepting the card is the only way to turn an extension on: no command, and
no extension, can do it for you.

These hold for every extension, built in or not:

- **It never gets the app's token.** Its panels run in sandboxed frames, served from an address that
  opens only that extension's own files. They talk to the app through one message channel, and the
  app's server checks every call against the manifest and what you accepted.
- **It reaches no host that its card does not name.** A page loads only its own files. What it asks of
  the network goes through the app, which knows the hosts on the card. Chrome, Edge and their like hold
  a page to that in all it does. Safari, Firefox and forge's own window on a Mac and on Linux do not
  stop two things: a name that a page looks up, and a server that it only knocks at. An extension
  written for it could give a few words away with those, so try one that you do not trust in Chrome.
- **Anything that changes something asks first**, showing the exact command, in the same dialog as
  the app's own commands. A letter in it that does not show stands there by its number, such as
  U+202E, so what you read is what runs. It lands in the command log with the extension's name. The
  one thing an extension changes without a dialog is its own document: the folders the card names and
  its own store.
- **None of its code runs in the app's page.** The app draws the keys, menu entries and marks it adds
  to forge's panels from their words and an icon's name.
- **Read-only mode refuses every change.**
- **A change to what it asks for turns it off.** When an update, or your own edit, asks for a new
  permission, program, host, folder or action, or for a new call to a program on your computer, the
  extension stays off until you accept a card that shows only the difference. The built-in ones change
  with nearly every version of forge, so they stay on after an update of forge as long as they reach nothing
  new: no other program, host, folder, kind of file or secret, and nothing more that they do by themselves. What
  the update changed is beside their page, under **Permissions**.
- **An extension a repository carries** (in its `.forge/extensions` folder) is offered when that
  project is picked, never turned on: cloning a repository never runs its code. What it keeps, and a
  token you type for it, is for that clone alone: another repository's extension with the same id has none of it.

## The built-in extensions

| Extension | What it shows | What it runs |
|---|---|---|
| **GitHub** | The project's pull requests, issues and milestones as an app of its own: what waits for you, each conversation, the changes with your review on their lines, the checks with their logs, and a maintainer to work with ([more](#github)). In the app's own pages, a run's pull request, **File as an issue** on a finding and **From an issue** in a message | `gh`, which you are already signed in to, and `git`, to read the project's branches and push one. Every change asks first. When a run is finished, the bell offers to open its pull request |
| **CI** | The project's GitHub Actions as an app of its own: which branches pass, why something failed and since when, the logs, the workflows, and a mechanic to work with ([more](#ci)). In the app's own pages, the checks of a run and of the main branch, and **From a failed check** in a message | `gh`. Run again, cancel, start, approve, delete and turn a workflow on or off ask first. The bell tells of your runs that failed and of those that wait for your approval |
| **Design** | A design tool for the project's screens, by hand and with an AI: a canvas, layers, styles, tokens, components, a design system, a prototype and notes, over boards of plain HTML and CSS in `design/` ([more](#design-and-its-boards)) | `git`, to read which commit the project is at, what changed since another one, and your name for your notes. `forge screens capture` takes the screens of your running app, and asks first |
| **SVG Studio** | The project's icons, logos and illustrations on one wall, an editor for each, and three ways to make new ones: a tracer, a small model on your computer, and your AI ([more](#svg-studio-the-projects-drawings)). In the app's own pages, the drawings that a run changed, before and after, and **Attach a drawing** in a message | `git`, to read what a run changed. It reads and writes the project's `.svg` files, reads its pictures, and writes an app's icons (`.png`, `.ico`). The small model is a download of 2.5 GB that you start yourself |
| **Architecture** | What the project is made of, as a map, flat or in 3D, that you can zoom from the whole down to a function and its code; what a branch or a run does to it, in words and on the map; how its code runs, step by step; what is worth mending ([more](#architecture-the-map-of-a-project)) | `git`, to read. It asks first before it fetches a branch that is not in the clone yet. What you and your AI write on the map is one file, `docs/architecture/map.json` |

The app holds no GitHub token anywhere: GitHub and CI both go through `gh`.

All five are apps, each with a page that fills the window. GitHub's pull requests and issues and CI's
workflows are also tabs of each project's page, after the app's own tabs, and CI's runs and Architecture are
tabs of each run's page. A project's page shows how its main branch stands, its boards and its drawings, and a
run's page its pull request, its checks, the frames it builds and the drawings it changed.

## Make one

```bash
forge dash ext new my-panel                  # a starter: a panel with the runs and the last commits, two actions that read
forge dash ext new my-notes --template app   # a starter that is an app: a page, a document, an AI beside it
forge dash ext dev my-panel                  # load it in the running app; its panels reload on every save
forge dash ext check my-panel                # what is wrong, each problem with the field and how to fix it
```

`dev` keeps the folder loaded until you stop it. The app shows the extension's card once; accept it
and its panels are in the palette and the Extensions sidebar. Each save reloads them. A change to what
it asks for shows the card again.

### When something is wrong

A mistake in a module keeps the whole page from running. The page then says so in its place, with the
file and the line, such as `main.js:11: SyntaxError: Unexpected token '='`, or `nots.js, which main.js
imports, is not there`, and **Try again** loads it once more. So does a page that stays empty after an
error. The same words are printed by `dev` as they come, and stand under **Problems** in Extensions,
Manage, with every other script error and every call that the app refused, until the files change. So does
what goes wrong in a listener, a piece or a tool; what a tool throws on purpose is its answer to the AI. A tool
whose background page did not start answers with them too, and `ext tools` marks it.

A page that only loses a file on the way is loaded again by the app: a browser drops what it asks for while
the computer's network changes, as when a laptop wakes. So keep what a page does as it starts such that it
can start twice.

A page that does not answer for two minutes has stopped: a loop in it never ends, or the browser closed it
because the memory ran out. A panel says so, with a key that loads it again, and a background page comes
back by itself, up to three times in an hour and not while you write it, so that it can wait at a breakpoint.
All pages of an extension share one process: a loop in one holds up the others, and work that takes long
belongs in a worker (`forge.worker`, with the capability `workers`).

In Chrome, Edge and their kin each extension has a process of its own, so that no other suffers from it. For that
its pages come from an address of their own, `http://x-<id>-<16 characters>.localhost:<port>/ext/…`, and in other
browsers from the app's. Name your files by relative addresses (`./view/list.js`), which hold at both.

`forge dash ext check --live PATH` loads every page of the extension in the running app, out of sight,
and exits with 5 when one met a problem.

While `dev` loads a folder, an installed extension with the same id stands back, and the one being written runs in its
place, with a card of its own; once `dev` ends, the installed one is there again.

### Which forge it needs

`forge_dash_extension` in the manifest is the version of the contract that an extension needs. A forge that is older does
not put it in, and says that it needs a newer one. Write the lowest that has what you use: each forge takes the older ones too.

| Version | From forge | What came with it |
|---|---|---|
| `1` | 0.50 | everything that is in no row below |
| `2` | 0.50.1 | `commit` in `ui.start_run`, and the colour `--fd-chip` |
| `3` | the one after 0.50.1 | the permission `projects` with `projects.list`, a run's pictures (`runs.pictures`, `runs.picture`), stylesheets and token files among the kinds in `files.read`, `after` in `files.list`, up to 12 skills in place of 8, up to 96 tools in place of 32, in an extension and in one of its chats, and the talks of a chat: `talk` in `chat.open`, `chat.send`, `chat.context` and `chat.changed`, `asks` and `talks` in `chat.context`, `behind` in `chat.send`, `call.talk` in a tool; `start` and `hint` of a chat, `planning` and `tasks` |

### With TypeScript or React

Nothing has to be built: every extension of forge's is plain modules, the design board and the 3D modeller too, and the
app brings no bundler. If you write TypeScript or React all the same, keep the sources and `node_modules` beside the
extension's folder, and have your own bundler write into it:

```bash
forge dash ext new my-panel                                # what the app loads
mkdir -p src/~kit
forge dash ext schema --types > src/~kit/forge-kit.d.ts    # the kit's types, for your editor and for tsc
npx esbuild src/main.tsx --bundle --format=esm --jsx=automatic '--external:./~kit/*' --outfile=my-panel/main.js --watch
forge dash ext dev my-panel                                # in another terminal: each build is loaded
```

`import { forge } from './~kit/forge-kit.js'` stays in what is built as it is, since the app has the kit. React 19 gives the
kit's elements their properties and hears their events: `<fd-list items={runs} onselect={pick} />`. A page can run no
`eval`, which some bundlers write while one develops.

### Where a panel shows

A panel's `role` says what it is, and the app places it: `main` is a tab of a page (the extension's
own page, `#/extensions/<id>/<panel>`; `#/extensions/<id>` leads to its first), `detail` opens in the
detail pane, `stream` in the drawer and `tool` in the detail pane beside the page. A main panel with a
`scope` of `project` or `run` is also a tab on every project page or run page, after the app's own tabs;
`forge.scope.get()` gives it the project or run that page shows, and `scope.changed` tells it when the
page shows another. Its project is that one, or the run's, whichever the person picked last:
`forge.project.get()` gives it, every call about a project goes to it, and `project.changed` comes when the
page shows a run of another. Until the app has read whose run it is, there is none. Opened from elsewhere,
such a tab comes up on the page of the project that is picked, or of the run that its `context` names:
`forge.ui.open({ panel: 'checks', context: { run } })`. Role and scope are on the consent card. The older
`home` still works and is read as a role; `ext check` warns about it. Under Extensions, Manage, an
extension's page lists each of its panels, commands and workspaces with where it shows, and a switch hides
any one of them.

A tab that is behind another one when the page around it opens loads your page a few seconds later, so that what is seen
comes first, and at once when somebody goes there. Until then it has the title of the manifest, and no badge or keys.

A panel that is about a project says so with `"needs": "project"`. While there is none to work in, the app says that in
its place, with **Open a folder**; when the project's folder was moved away, it says so too, with **Look again** and a
menu of the other projects. The page is loaded all the same and hears `project.changed`: draw nothing until
`forge.project.get()` gives a project, and nothing while it says `missing`. Once the folder is back, the same project
comes with the same `id` and without `missing`: begin then if you had not, and go on as you were if you had. Meanwhile
the header has none of your keys, and a notice of an error of yours (`ui.toast` with `lamp: 'red'`) is not shown: it
would say the same again.

The header of an extension that reads runs, files or folders, or runs a command in the project, names the project after
the extension's name, with a menu that picks another one. It is one project for the whole app. A document's tab stays
with the project it was opened in.

### With your AI

In the Extensions area, **New extension** asks whether it is a panel or an app, for a name and a
sentence of what it should do, and which of your AI CLIs builds it. The app writes that starter and the
`forge-extension` skill into a new folder, loads it, and opens a terminal with that CLI there, the
description typed in for you to send.
When the panel meets a problem, **Send to the AI** types it into that session, again for you to send.
For an AI elsewhere, the app copies the prompt instead.

`forge dash ext schema` prints the manifest's schema, the places a piece may show, the bridge's methods
and the kit's elements and icons as one JSON text, which is what an AI reads, and with `forge dash ext
check --live` it can check its own work.

## An app of its own

```json
"app": { "icon": "notebook-pen", "open": "notes", "detail": ["writer"], "detail_open": true }
```

With `app` in its manifest, an extension has an icon on the area bar and a page that fills the window
beside it: the panel `open` names, the panels and chats of `detail` on its right, those of `drawer` along
its bottom. The page draws its own surface; the app draws what is around it, as the page asks:

| The page calls | What you see |
|---|---|
| `forge.panel.set({ title, dirty, badge })` | the open document's name in the header, with a dot while it is not saved. With `home: true` your extension's name before it is a key that leads back to all of them: `panel.action` says `home` |
| `forge.panel.actions({ actions })` | up to 8 keys in the header, with a menu where one has it; a press comes back as `panel.action`. A press with the pointer leaves the keyboard with your page, and a field being typed in takes its value first |
| `forge.menu(event, entries)` | the app's own menu at that point: titles, icons, keys, ticks, menus inside, and `{ paste: true, run }`, the app's own **Paste** ([`clipboard`](#what-a-frame-may-use)). Write keys as `Ctrl D`: a Mac shows ⌘D, in `data-keys` too |
| `forge.ui.confirm(…)`, `forge.ui.prompt(…)` | the app's own dialogs |
| `forge.commands.set({ commands })` | commands in Ctrl K while the page is open |
| `forge.ui.save({ name, data })` | a file among your downloads |
| `forge.jobs.start({ title })` | something long in the status bar, with how far it is and a Stop key |

A page takes nobody away from what they do. `ui.open`, `ui.start_run` and `chat.open` go there at once, and answer
`{opened}`, while the user's last click or key was in a page of your extension, or on something of its that the app
draws, such as its menu or a command. For a page they left, for the background page and for a tool that answers an AI,
the user gets a notice with a **Show** key, and the call answers `{offered}`. `ui.menu` and `selection.pick` answer
`unavailable` then. What the user was writing where your goal or your words go comes back with **Undo**.

A question of yours (`ui.confirm`, `ui.prompt`, a change to allow) waits until a user who is elsewhere stops typing.
After three noes in a row your questions answer `busy` for a minute, or until the user presses something in a page of
yours.

What the manifest lists as `commands` is in Ctrl K at all times, also while no page of the extension is
open:

```json
"commands": [
  { "id": "open", "title": "Open Notes", "open": "notes" },
  { "id": "new", "title": "New note", "open": "notes", "context": { "new": true }, "needs": "project" }
]
```

`context` is what to begin there: the page gets it as `opened` with `{ context, from: "command" }`, or as
`hello.context` when it opens for it. One that `needs` a project is left out while none is picked. When the
open page offers a command of the same `id` itself, that one stands there alone.

Its pages, and the background page that runs while none is open, tell one another things with
`forge.bus.send({ topic, data })`, in every window of the app. With `here: true` it stays in this window
and may hold a Blob.

The background page runs in one window only, often not the one your page is in, and may start after it.
`background.js` of [the kit](#the-kit) asks it wherever it is, as soon as it is there:

```js
// the background page
const tell = answers(forge, { draw: async ({ words }) => (await picture(words)).path })
tell({ at: 'a kettle' }) // every page hears it

// any other page
const background = new Background(forge, { told: ({ at }) => show(at) })
const path = await background.ask('draw', { words: 'a kettle' })
```

A picture goes along as one of [its own files](#actions-network-files-and-secrets), with its path in the question.

Its document is best kept as plain files in the project, in a folder the manifest declares: git keeps
them, any AI reads them, and the page hears `files.changed` when one changes elsewhere. `history.js` of
[the kit](#the-kit) gives undo and redo over it, for your changes and an AI's alike.

`forge dash ext new NAME --template app` writes a small one that does all of this: notes in Markdown,
with a page, four tools, a chat, and a mark on the runs that have a note.

### Several documents at once

A board, a drawing or a model can have a tab of its own beside the page's, so that a user has two of them open, or sees
them side by side once they drag one there:

```js
card.onauxclick = () => forge.ui.open({ panel: 'studio', document: 'models/kettle', title: 'Kettle' })

const hello = await forge.hello
show(hello.document ?? 'all of them') // 'models/kettle' in the page of that tab, and in no other
```

`document` is what your page knows it by, such as its path. The app opens the same page for it once more, in the project
where it was opened, and there it stays while the user picks another one. Asked for again, its tab comes to the front,
and a `context` goes along as with any panel. A file that a user opens with your extension comes up in the tab of its
path, if it has one.

With `tab: false` the call makes no tab: the document shows in the one that it has, or else in your page itself. That is
for what shows something rather than opens it, such as a piece or a tool.

The tabs are the user's. They are there again when the app starts, a closed one comes back with **Undo**, and a page
that waits behind other tabs loads once it is in front. Up to 12 documents of a page can be open; then `ui.open` answers
`busy`.

Three things are for your page to do:

- Say the name when it changes: `forge.panel.set({ title: 'Teapot' })`. When the page shows another document from then
  on, as after a rename, say that too: `forge.panel.set({ document: 'models/teapot', title: 'Teapot' })`.
- Keep what belongs to one document, such as the zoom, with `forge.state`: each tab has its own. What `forge.store`
  holds is one for all of them.
- Expect your page several times at once. Two of them may show the same document: each hears `files.changed`. One that
  waits behind another tab need not draw: `hello.visible` and `visible.changed` say so. If your tools ask which document is
  open, the page that the person came to last is the one to answer.

`~kit/tabs.js` has what Design, SVG Studio and Model do for this. Their page without a document has the overview, and the
one of a tab has its document alone:

```js
import { cameLast, openTab, Tab } from './~kit/tabs.js'

const notes = { panel: 'notes', title: nameOf, all: 'All notes', find: (path) => files.has(path), open: show, draw }
const tab = hello.document ? new Tab(forge, hello.document, notes) : null

menu.push({ title: 'Open in a new tab', run: () => openTab(forge, notes, path) }) // in the overview
await tab?.show() // or, in the page's place, that it is not there any more, with a key to all of them
const open = (path) => (tab && !tab.is(path) ? tab.other(path) : show(path)) // another one has a tab of its own
const say = () => last && forge.store.set({ key: 'open', scope: 'project', value: path }) // also when it shows another one
cameLast(forge, hello, (now) => ((last = now), say()), 'open') // your tools find open what the person came to last
```

### What an AI shows a user

An AI that is asked "where is that?" calls a tool of yours to show it. While a page of your extension is before the user,
that page goes there at once; otherwise they get a notice with a **Show** key, and stay where they are. `~kit/show.js`
finds out which:

```js
// the background page
const shown = showing(forge)

forge.tools.handle('show', async ({ name }, call) => {
  const { id } = await call.project.get()
  if (await shown(call, { project: id, name })) return `The user has ${name} before them now.`
  await call.ui.open({ panel: 'notes', document: name, tab: false, context: { open: name } })
  return 'The user has a key in the app that brings it before them.'
})

// every other page
const free = ({ project }) => project === picked.id && !isWriting() // of controls.js: nobody types here
shows(forge, hello, {
  has: (what) => free(what) && open === what.name,
  takes: (what) => free(what) && !hello.document, // the tab of one note shows no other
  show: ({ name }) => show(name),
})
```

Of several pages in sight the one that has it open shows it. One where the user drags or writes something says no to both:
what they are at stays before them.

## Chats with an agent of its own

```json
"agents": {
  "writer": { "title": "Writer", "about": "Writes and tidies the notes with you",
              "file": "agents/writer.md", "skills": ["skills/writing"] }
},
"chats": [
  { "id": "writer", "title": "Write with AI", "agent": "writer", "tools": ["list", "read", "write"],
    "start": "Write a note", "hint": "Say what to write down",
    "starters": ["Write a note on how this project is tested"] }
]
```

A chat is the app's own chat, with the model you pick, answered by one of the extension's agents. The
agent's file says how it works, its skills load for that chat only, and it is given the extension's
[tools](#tools-for-your-ai), or those the chat names. It reads the picked project and changes nothing
there but through those tools, so each change shows on the page at once and can be taken back there. It may
run commands that only read (`git log`, a search); any other is refused by the harness, whatever the agent's
file or a skill says. What you have allowed Claude Code to run without asking, in its own settings, runs here
too. With Claude Code, OpenClaude, OpenCode and, on macOS and Linux, Codex it reads the project's files alone.
Grok, and Codex on Windows, can also read other files on your computer; Codex has no network. Grok on Windows
knows no such limit yet. So a skill there needs no `allowed-tools` or `hooks` (Claude Code then leaves it out),
and a command in its text (`` !`git diff` ``) does not run: `ext check` points at both.

What goes with your next message stands over the text box as chips, each with a key to leave it out: what
the page says it is about (`forge.chat.context`, such as the selected frame and its picture), pictures
you paste or drop, and what you attach from an extension. A page can open the chat with words written in
for you to send (`forge.chat.open`), or send the words you typed in the page (`forge.chat.send`, after a
click). With `behind: true` the chat stays behind what is in front, for a page that shows the answer itself: the status at
the top says that the agent is at work, and the chat comes to the front where the words cannot go out.

**A talk for each thing.** A chat holds many talks, and you can go back to each. Where every document of yours has a talk
of its own, keep which one it is: a [live tool](#tools-for-your-ai) hears in `call.talk` in which talk the agent uses it, so
the background page can note it beside the document that it changed. The page then says which talk belongs to what it shows,
and the chat turns to it when that changes. The user can open another one all the same.

```js
await forge.chat.context({ chat: 'writer', items, talk: talks[note] ?? null })          // null: none yet, a new one
await forge.chat.send({ chat: 'writer', text: 'Write a note on the release', talk: null })
```

**A question with answers to press.** A model that has to ask does it in its text, and the user types an answer. An agent of
yours can ask with a tool of your extension instead: the tool keeps the question, and the page hands it to the chat, which
shows it at the end of that talk. One press answers. Several questions are answered together, and the user can type
something else each time. What goes out is the title of the question with that of the answer, as the user's own message.

```js
await forge.chat.context({
  chat: 'writer', items, talk,
  asks: [{ talk, title: 'Who reads this note?', options: [{ title: 'The team' }, { title: 'Everybody', text: 'It goes on the site.' }] }],
})
```

Take a question away once the agent of its talk starts again, which `chat.changed` tells with `running` and `at`: it was
answered by then. What the user was writing in one talk stays there while the chat shows another.

Claude Code, OpenClaude, Codex and OpenCode are given the tools directly, and Grok calls them from its
shell. Antigravity has no way to take them for one chat: the chat says so instead of answering. The talk
is kept with forge's other chats (`forge run chat list`), a list for each project.

## Pieces in forge's own panels

An extension can add small things to the app's own panels: a pull request's state on a run's row, "File
as an issue" on a finding, a Checks section on a run's page.

```json
"pieces": [
  { "id": "pr", "slot": "runs.row", "kind": "mark", "title": "Its pull request" },
  { "id": "file", "slot": "finding.row", "kind": "key", "title": "File as an issue", "icon": "circle-dot",
    "act": "file", "fields": { "title": "{context.title}" }, "when": { "status": "open" } },
  { "id": "checks", "slot": "run.sections", "kind": "section", "title": "Checks", "page": "checks.html" }
]
```

| Kind | What it is |
|---|---|
| `key` | a key with an icon: it runs an action, its fields filled from the row, or opens a panel or a chat about it |
| `menu` | an entry of the row's right-click menu, doing the same |
| `mark` | a lamp, up to 24 characters, or both |
| `section` | a small page of the extension, up to 320 pixels high, with a heading that folds it |
| `provider` | an entry of what **@** offers in a text box (on Home, in a chat): it opens a panel to pick something in, which goes with the message |

[The slots](#the-slots) lists the twelve places, the kinds each takes, and what each tells the extension.
`when` shows a piece only where those values hold. An action that changes something asks first, as
everywhere.

What a mark says comes from the background page. So does what a key, a menu entry or a section shows, when it
has `state: true`: a section then shows only on the runs or projects it has something for. While its page reads, a
section keeps the room that it had the last time: for as long as something in the page has `aria-busy="true"`, so put
that on what stands there meanwhile, and for up to four seconds while there is nothing in it at all.

```js
forge.pieces.handle('pr', async (rows) =>
  rows.map(({ branch }) => (open.has(branch) ? { lamp: 'green', text: open.get(branch) } : null)))
```

It is asked about the rows on screen, 50 at most at a time, and answers one state for each, or null for
none. The rows are drawn without waiting; the app asks again after 30 seconds, or at once after
`forge.pieces.changed({ piece: 'pr' })`.

A piece never replaces, hides or moves a control of the app's. Two keys of an extension show in a place
and the rest are under More. Each piece has a switch in **Where it shows**, and **Hide** in its own menu.

### What a run changed

A run works on a branch that is not checked out, so the project's folder does not have yet what the run made. Git
does, and `~kit/run-files.js` asks it, by three actions of your manifest that only read. `commit` and `changed` are
called so; the third reads one of your files, and is called as you like:

```json
"permissions": { "runs": "read", "programs": ["git"] },
"actions": {
  "commit": { "title": "Find the commit of a run's branch", "cwd": "project",
    "run": ["git", "rev-parse", "--verify", "--quiet", "--end-of-options", "{ref}^0"],
    "fields": { "ref": { "pattern": "^[A-Za-z0-9][A-Za-z0-9._/@+=,-]{0,250}$" } } },
  "changed": { "title": "List the recipes that are others between two commits", "cwd": "project",
    "run": ["git", "diff", "--name-status", "-z", "-M", "{from}", "{to}", "--", "recipes"],
    "fields": { "from": { "pattern": "^[0-9a-f]{7,64}$" }, "to": { "pattern": "^[0-9a-f]{7,64}$" } } },
  "recipe": { "title": "Read a recipe as a commit holds it", "cwd": "project",
    "run": ["git", "cat-file", "blob", "{at}"],
    "fields": { "at": { "pattern": "^[0-9a-f]{7,64}:recipes/[^\\x00-\\x1f]{1,900}$" } } }
}
```

```js
import { bothOf, changesOf, read } from './~kit/run-files.js'

const { goal, list } = await changesOf(forge, { run }) // the files: { path, was, how }, and the two commits, from and to
await bothOf(list, (commit, path) => read(forge, 'recipe', { at: `${commit}:${path}` }))
for (const { path, how, before, after } of list) show(path, how, before, after) // changed, new, moved or gone
```

`{ run, task }` counts in what one task of the run has on its own branch. A run that was merged has no branch any
more: then it is the commit that was accepted.

A section on a run's page is kept when the person goes to another run, and hears of eight runs at most. `following`
lets go of the one before:

```js
const follow = following(forge) // from ./~kit/run-files.js too
await follow(run)               // as the page starts, and at each context.changed: runs.changed tells of this run alone
```

Pictures and sounds come as bytes, and one more action says what each weighs before any is read:

```json
"actions": {
  "weights": { "title": "Weigh recipes as commits hold them", "cwd": "project", "stdin": "names",
    "run": ["git", "cat-file", "--batch-check=%(objectsize)"],
    "fields": { "names": { "pattern": "^[0-9a-f]{7,64}:[^\\x00-\\x09\\x0b-\\x1f]+$" } } }
}
```

```js
const names = list.map((one) => nameAt(one, 'after')).filter(Boolean) // or 'before'; null where there is none
const weights = await weigh(forge, names)                             // a Map: name -> bytes
const file = await blobAt(forge, 'recipe', names[0], { type: 'image/png', weights })
```

Where there is nothing to have, the error of `blobAt` says why: git does not know it, it is over 16 MB, or Git LFS
keeps it outside of the repository. With `sameThings` as its third argument `changesOf` takes `door.wav` that went while
`door.ogg` came as one sound that changed, and not as two.

## Models on your computer

An extension can bring a model that runs here: no server, no account, nothing sent anywhere.

```json
"models": [
  { "id": "tracer", "title": "Tracer", "about": "Turns a picture into shapes", "license": "MIT", "needs": ["gpu"],
    "files": [
      { "path": "models/tracer.json" },
      { "path": "model.onnx", "url": "https://example.com/tracer/model.onnx", "size": 812345678,
        "sha256": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08" }
    ] }
]
```

A model is data, not a program: the extension's own page runs it, with WebAssembly or on the graphics
card (WebGPU), inside its sandbox. A file with only a `path` comes in the extension's folder. The others
are fetched by the app, and only after you say yes to a dialog that names the size, the licence and where
they come from. Each is checked against the hash in the manifest and kept once, whichever extension
asks for it (8 GB a file, 16 GB an extension); a download you pause or lose goes on from where it was.
Pickles, scripts and pages are refused: they can hold code.

```js
await forge.models.get({ model: 'tracer' })            // asks the first time; models.changed tells how far it is
const model = await forge.models.open('tracer')        // once it is ready
const weights = await fetch(model.file('model.onnx'))  // with ranges
```

A large file you read in parts, to show how far it is: `for await (const part of partsOf(weights))`, with `partsOf` from
`~kit/memory.js`. Copy each part, for it is gone when the next one is asked for. Where the reading breaks off, as it may on
a computer that is short of memory, it goes on from there. `for await (const part of weights.body)` works in Chrome, and not
in Safari or in forge's own window on a Mac and on Linux; and these two keep the parts that their `getReader()` gave for
minutes, gigabytes of them.

`forge.models.device()` says what this window can run one on: whether there is a graphics card, its name (as a
sentence has it: "runs on the *NVIDIA graphics card*") and largest buffer, how many threads WebAssembly can have, and
how many GB of memory the computer has. No page can ask how much of it a graphics card has.

| Where the app is open | Graphics card (WebGPU) | Several threads (`threads`) |
|---|---|---|
| Chrome and Edge, on Windows and macOS | yes, but for Windows on an ARM processor | yes |
| Chrome on Linux | Intel from the 12th generation on, and NVIDIA with a driver from 535 on under Wayland; others with a flag of Chrome's | yes |
| forge's own window on Windows | as Edge, whose engine it has | as Edge |
| Safari, and forge's own window on macOS | from macOS 26 on | no |
| forge's own window on Linux | no | no |
| Firefox | on Windows, and on a Mac with Apple's chip | no |

That is how it stood in December 2026 ([WebGPU](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status),
[`Document-Isolation-Policy`](https://caniuse.com/wf-document-isolation-policy), which gives the threads). So a model runs
on the processor where it can, or says what is missing.

Work goes on while nobody looks. In a window behind others, or in another tab, a page's timers come once a second and no
frame is drawn, so a loop on `requestAnimationFrame` stands still: a worker is not slowed, nor is a promise of the
graphics card.

A library asks a graphics card for a whole step of a model in one go, which takes a small card many seconds. macOS and
Windows take a card away from who keeps it for so long, and so does Safari from 27.2 on, where each piece of work has to be
done three seconds after it was asked for, whatever lay before it. `~kit/card.js` hands the work on in portions of a few
hundredths of a second, two ahead: the screen stays quick meanwhile, and Stop works at once.

```js
import { Card, regain } from './~kit/card.js'

const card = await Card.open('Tracer')   // a library that takes a device gets card.device
// ONNX Runtime makes its own with the first session: new Card(ort.env.webgpu.device, 'Tracer')

const said = await card.during(session.run(feeds))  // throws once the card is gone
if (card.full) …                         // something found no memory: what comes of it is wrong, and nothing else says so
if (await card.gaveUp()) await regain()  // on a background page, once something failed
await card.close()                       // gives back all that was put on it
```

`during` and `regain` are for Safari and forge's own window on a Mac. Who waits there for something on a card that is gone
may wait for ever: `during` tells them. And a page that lost its card gets no other until it is loaded again: that is what
`regain` does, once the page has answered.

On a Mac with 16 GB of memory or less these two also end a page that takes more than 8 GB, and all that it has on the
graphics card counts. What a library gives back there is free only once the browser collected it, and it may take minutes to
begin with that: it does not count what lies on the card, 16 KB for each command. So the card has it done whenever 256 MB
came together, and `close` ends once everything is free. For what your page lets go of itself, such as a file that it gave to
a library, `~kit/memory.js` does the same: `const sweep = new Sweep()` before, and `await sweep.over()` after.

A model that writes gives back a hundred megabytes with each word, so the card keeps them for the next word: up to 256 MB,
or as many bytes as `Card.open('Tracer', { spare })` says. For a library that uses its buffers again by itself that is 0.

ONNX Runtime takes more with each word there for a reason of its own. WebKit compiles what runs often once more, on the side,
and at the build that `ort.webgpu` brings it takes gigabytes over that ([bug 304810](https://bugs.webkit.org/show_bug.cgi?id=304810)).
SVG Studio's `model/engine.js` gives the library a program that WebKit leaves alone. The build with JSPI (`ort.jspi`) does not
have the fault, but runs in Safari from version 27 on, and in forge's own window from macOS 27 on.

The extension's page under Manage lists its models with the room they take, and deletes them. `forge dash ext models`
lists those of all extensions in a terminal.

To start from one that works, take Speak's `engine/` for a model on the processor (`dash/extensions/speak`: the worker and
the page's side of it are 170 lines), and Imagine's or SVG Studio's for one on the graphics card.

## Programs on your computer

An extension can also talk to a program that you run yourself: [Ollama](https://ollama.com),
[LM Studio](https://lmstudio.ai), [ComfyUI](https://www.comfy.org) or one of your own. It names the program, how
to tell it from another, and every call:

```json
"local": [
  { "id": "ollama", "title": "Ollama", "about": "It writes the summaries.", "port": 11434, "optional": true,
    "probe": { "path": "/api/version", "has": "version" },
    "calls": [
      { "method": "GET", "path": "/api/tags" },
      { "method": "POST", "path": "/api/chat", "stream": true },
      { "method": "POST", "path": "/api/pull", "title": "Fetch a model", "stream": true, "changes": true }
    ] }
]
```

A frame reaches no port of your computer by itself. The app makes each call, and only one that the card lists:

- It goes to this computer (`127.0.0.1` or `::1`) and nowhere else, and a redirect is not followed. The app's
  token and your browser's cookies never go with it; its `User-Agent` names the extension.
- Before the first call the app asks for `probe.path`, and goes on only when the answer is a JSON object that
  has the name in `probe.has`. When nothing answers, or something else does, nothing is sent.
- A call with `changes: true` asks you each time, with the call and its body in the dialog, and is refused in
  read-only mode. `DELETE`, `PUT` and `PATCH` always count as changes. A `*` may end a path and stands for the
  rest of it.
- The app's own ports, ports below 1024, and the ports of debuggers, containers, notebooks and databases, where a
  plain request can do harm, are refused.

The card also says what the app cannot check: what the program does with what it hears is up to that program.

```js
const ollama = forge.local('ollama')
const { state } = await ollama.status()            // running, missing, locked (it wants a key) or off
const { models } = await ollama.json('/api/tags')  // or fetch, which answers a Response
for await (const part of ollama.stream('/api/chat', { body: { model, messages }, signal })) {
  add(part.message.content)                        // each line, or event, as the program writes it
}
```

Leaving the loop, or aborting the signal, ends the call, and the program hears that. A body is 16 MB at most and an
answer 64 MB; four calls go on at a time, and one ends after 10 minutes, or when a stream says nothing for as long.
The app starts and installs no program: with none running, say so, and keep the rest of the extension useful.

The extension's page under Manage has a **Local programs** section: whether each runs, the port to look for it on
when you moved it, a switch that shuts the way to it, and the last 20 calls.

## What a frame may use

A frame draws with HTML, canvas, WebGL and WebGPU without asking. A canvas is sharp when it has as many pixels as the
screen has dots there: `canvas.width = Math.round(canvas.clientWidth * dots())`, with `dots` of `~kit/forge-kit.js`. Do
not take `devicePixelRatio` for it: WebKit, which draws the app's own window on a Mac, leaves the interface size out of
that one. Set it again on `theme.changed`, which comes with another interface size too, and when the window is carried to a
screen with more dots or fewer.

For 3D bring the library in the extension's folder, as Model does with three.js (`dash/extensions/model/vendor/`). The
kit has none, so each extension keeps the version that it was written for. WebGL 2 is there in every window that the app
opens in, WebGPU [not in all](#models-on-your-computer).

`capabilities` lists what else a frame needs, and each is on the card:

| Capability | What it allows |
|---|---|
| `wasm` | compiling WebAssembly |
| `workers` | background threads from its own files, with `forge.worker(path)`. A library that starts workers itself runs in such a thread, and its own start there too |
| `threads` | memory that a page and its workers share, for WebAssembly on several cores of the processor at once. Chrome and Edge give it, Safari and Firefox do not: ask `forge.models.device()` how many `threads` there are, and go on with one |
| `fullscreen`, `pointer-lock` | taking the screen, holding the pointer |
| `clipboard` | writing to the clipboard on a click or a key (`navigator.clipboard.write`), and the app's own **Paste** in its menus: `{ paste: true, run: (text) => … }`. No page can read the clipboard by itself: a browser that once let the app do so would let every page do it at any time. What the user pastes with the keys comes to a page as a `paste` event, with no capability: words, or a picture (`clipboardData.files`) |
| `large-files` | files of up to 512 MB, written as bytes with `forge.files.put`; 2 MB without it |
| `own-files` | files that it keeps for itself on this computer, 2 GB in all: `files.*` takes them in the folder `~own` |
| `sound` | being heard with no click in the frame, also as the background page. Without it a page plays sound only after a click or a key in it |

A browser lets no page be heard before you have clicked in the app once, so right after a start a page may have to
wait: an `AudioContext` is `suspended` then. Safari, and forge's own window on Linux, ask for more: a click in that very
page, and an `<audio>` element that was loaded at the click. `~kit/sound.js` has such elements ready. Nobody can click in
a background page, so there the app's own page plays the sound: `new AppPlayers(forge)` of the same module.

Files that a user lets go of over your page come as in any page (`drop`, with `dataTransfer.files`). In forge's own window
on Linux WebKit keeps them from a page, and a pasted picture too. There the kit brings both, in events that it makes itself,
so do not ask whether these are `isTrusted`. A whole folder does not come: Chrome gives an entry there that cannot be read,
and `getAsFileSystemHandle()` ends the page. Offer a field for it, `<input type="file" webkitdirectory>`, which works in
every window.

A frame never has storage or cookies of the browser's: `forge.store` keeps 5 MB of values for the extension,
`forge.state` 64 KB with each panel, and `own-files` whole files. Nor does it have `RTCPeerConnection`: a call to another
browser would reach hosts that no card names.

## Install and update

```bash
forge dash ext add ./my-panel                      # a folder: copied into the extensions folder
forge dash ext add owner/repo@v1.2.0               # a repository, at the commit the ref names now
forge dash ext add owner/repo --path extensions/x  # one of several extensions of a repository
forge dash ext add tagger                          # an extension of the index
forge dash ext index                               # what the index has
forge dash ext update                              # bring each one to its ref's newest commit
```

In the app, **From a repository** (Extensions, **Get more**) takes the same: a repository, its page's
address on GitHub or a link to a folder in it, or a folder of your computer. An extension that is the
only one of its repository is found in whichever folder it is; where there are several, you are asked
which one.

An install never turns anything on: the extension waits for its card. One from a repository is
pinned to the commit its ref named at the install; `ext update` (or **Look for an update** on its
page) puts in a newer commit when you ask. An update that asks for the same stays on; one that asks
for something else is off until you allow the change, and its card says what is new, what it no longer
asks for, and what is different in the rest, such as the words of a tool for your AI; one that has a
problem is not put in, and the app says which. One from the index follows the commit the index pins,
never a newer one upstream.

One that is made for a newer forge than yours is not put in either, by the version of the contract in its
manifest ([Which forge it needs](#which-forge-it-needs)): the index says **Needs a newer forge** where it
would offer the install, and the one that you have goes on as it is until you update forge.

The fetch runs `git` with no history, no hooks, no credential helper and only the https protocol.
The app keeps where it came from in a `.forge-origin.json` beside the manifest; dot files are never
served to its pages.

**The index** is a section of [Giamme/forge-skills](https://github.com/Giamme/forge-skills)
(`extensions.json`), checked and pinned by that repository's workflows as the skills are. The
Extensions area lists it under **From the index**, and says before the install what each extension
asks for: the models it runs, with their size and license, the programs of your computer it talks
to, how many tools your AI gets, and its permissions. `forge dash ext index` says the same in a
terminal. To list yours, open a pull request there with its `id`, `repo`, `path`, `license` and
`tags`; one tagged `example` comes last. The check there refuses an extension whose model names no
license, or a file without an https address, a size and a SHA-256.

Some in it are forge's own, too large or too particular for everybody to have. Their sources are in
`dash/extensions/`:

- [Speak](../dash/extensions/speak/README.md) says things aloud, with ten voices that run on your computer: scripts
  with several people, sounds with captions for the project, documents read to you, and a word when a run ends or has
  a question for you.
- [Imagine](../dash/extensions/imagine/README.md) draws pictures from words, with a model of its own on your graphics
  card or with ComfyUI while you run it, puts them into the project in the right shape and weight, and makes the
  project's heavy pictures light.
- [Model](../dash/extensions/model/README.md) is a 3D modeller for you and your AI: shapes, mesh editing, sculpting with
  up to a million faces and light versions of it for a game, textures and paint, bones and movement, kept as one readable
  file per model and written out as `.glb` for browsers, game engines and Blender.
- [OpenSpec](../dash/extensions/openspec/README.md) is for projects that use [OpenSpec](https://openspec.dev): it shows
  the changes of a project and where each stands, writes one with you, takes your comments on its words, has forge build
  it, and puts it into the specs once its work is in your branch.

The extensions live in the `extensions` folder beside the app's settings (`forge dash ext dir`
prints it). `forge dash ext list`, `enable`, `disable` and `rm` work on them; `enable` never turns
on one whose card you have not accepted.

An extension runs in frames of its own, so one that fails takes only its own panel with it. Should one break the
app's window all the same, `forge dash open --no-extensions` opens a window with nothing in it that extensions add.
Every extension stays as it is, and Manage is there to turn off the one that did it.

## Actions, network, files and secrets

An extension runs no program of its own choosing. It declares **actions**, each a command line with
fields:

```json
"permissions": { "programs": ["git"] },
"actions": {
  "branches": { "title": "Read the project's branches", "run": ["git", "branch", "--list", "{pattern}"],
                "fields": { "pattern": { "pattern": "^[a-z0-9/*-]{1,40}$" } }, "cwd": "project" },
  "tag": { "title": "Tag a commit", "run": ["git", "tag", "{name}", "{commit}"], "changes": true }
}
```

- The program is a bare name listed in `permissions.programs`. Shells and interpreters (`sh`, `bash`,
  `cmd`, `powershell`, `python`, `node` and the like), `env`, `xargs`, `sudo` and `ssh` are refused.
- A field fills a whole argument, matches its pattern (by default letters, digits and `._/@:+=,-`),
  and may not start with `-`. Arguments go to the program as a list: there is no shell.
- An action that reads runs at once (4 at a time, 30 seconds, 4 MB of output). One with
  `changes: true` goes through the confirm dialog with its exact line. `check` knows which verbs of
  `git`, `gh`, `glab` and `openspec` change something, and that `forge screens capture` does, and refuses an action that
  uses one without saying so. It takes these for a change too: an option whose name a field fills (`--{how}`, `-n{count}`: give it a value behind `=` or as the next
  argument), one of git's that writes a file or starts a program (`--output`, grep's `-O`), and `git -C` and `git -c`, but
  for settings that no program can stand in, such as `core.quotePath`.
- What a program prints is a text. For a picture, or any other bytes, ask for base64:
  `const { data } = await forge.act('picture', { at }, { base64: true })`. That is for an action that reads, and gives
  up to 16 MB.
- What GitHub sends comes as it is, also a log with its colours in it. `gh` from 2.97 on refuses such an answer unless it is
  given `--allow-escape-sequences`: the app adds that to an action that reads, for a `gh` that knows it, since what an
  action prints never reaches a terminal. Take the codes out, or draw them. In JSON `gh` writes them as letters: `^[[31m`.
- After each change the extension's pages hear `action.ended {action, fields, project, code}`, whoever asked for
  it: a page, a key in forge's own panels, an AI, a trigger. That is the moment to read anew what they show.
- The environment is your `PATH`, `HOME`, the XDG folders, the locale, where `gh`, `glab` and `git` keep your
  settings (`GH_CONFIG_DIR`, `GLAB_CONFIG_DIR`, `GIT_CONFIG_GLOBAL`) and what says that no program should count you
  (`DO_NOT_TRACK`, `OPENSPEC_TELEMETRY`), plus `LANGUAGE=en`, `NO_COLOR=1`, `GH_PROMPT_DISABLED=1` and
  `GIT_TERMINAL_PROMPT=0`: nothing of the app's. A program answers in English, whatever
  language the computer speaks, so a page may look for its words. What it prints still follows the user's settings
  (`log.showSignature`, `diff.renames`): say each flag that counts in the command.

**Network.** `net.fetch` reaches only the hosts in `permissions.hosts`, over https on the default
port, never a loopback, private or link-local address, and follows a redirect only to a listed host.
A request that is not a GET or HEAD asks first. With `HTTPS_PROXY` set it goes through that proxy, which may
also be the only one that can look the host up, as in many a company.

**Project files.** `files.list`, `files.read`, `files.write` and `files.watch` work inside the folders
listed in `permissions.folders`, in the picked project, never in a dot folder and never through a link
out of it. A page can show those files as `~project/<folder>/<path>`, in a sandbox of their own, and as
`~project-dark/…` or `~project-light/…` the way a browser that prefers that colour scheme shows them. A listed
file's `href` is that address, ready to load. One you make yourself takes each part of the path through
`encodeURIComponent`: a name may hold a `#`, a `?` or a `%`.

With `permissions.files` an extension opens the files of some kinds wherever the project keeps them: the folder is `.` then,
`forge.files.list({ folder: '.', kinds: ['svg'] })`. Git says which files there are: one that it ignores is not listed. A listing has
2,000 entries at most, and goes on where it ended with `after`, the last path of it. What your product is built from can be read
and never written: the stylesheets (`css`, `scss`, `sass`, `less`) and the token files, which are one kind, `tokens`, and go by their
names: `*.tokens`, `*.tokens.json`, `tokens.json`, `theme.json`, `*.resolver.json` and `tailwind.config.*`. No other `.json`, `.js` or `.ts`
is among them, for those can hold a key. `files.read` gives their text, 2 MB at most; no frame loads them by an address, one that git
ignores is refused, and so is a `tokens.json` that holds the tokens of a sign-in.

**More than one at a time.** The same page may be open in two windows, a tool of yours may answer an AI on the
background page, and a file may be changed by an agent or an editor. What you read is old by the time you write,
so change a stored value or a file with what makes the new one from the old:

```js
await forge.store.update({ key: 'pinned', scope: 'project' }, (pinned = []) => [...pinned, id])
await forge.files.update({ folder: 'notes', path: 'todo.md' }, (text = '') => `${text}- ${title}\n`)
```

Your function is asked again when somebody else was faster, and gets `undefined` where there is nothing yet. An
answer of `undefined` changes nothing. Underneath, `store.get` and `files.read` answer a `version`, and
`store.set` and `files.write` with that version are refused as `changed` once there is another.

**Another project may be picked at any moment**, here or in another window. A call goes to the project that is picked
when the app takes it, so the last part of a change would end up in a file of the same name in the other project. Give
`forge.for(project)` to whatever changes the files of a project, or keeps something with it. It is the bridge for that
one:

```js
const shop = forge.for(await forge.project.get())
await shop.files.update({ folder: 'notes', path: 'todo.md' }, add)
```

What it asks still goes there for ten minutes after another project was picked, and is refused as `cancelled` later.

**The projects that are not picked.** With `"projects": "read"` in its permissions an extension reads in all projects of the
app, for what no single one of them tells:

```js
const { projects } = await forge.projects.list()
for (const project of projects.filter((one) => !one.missing)) await forge.for(project).act('branches')
```

There it runs the actions that change nothing, reads the listed folders and kinds of files, and has what it stored for that
project. Whatever changes something in such a project is refused as `permission`: that goes only where the user is.

**Answers take their time, and come in any order.** On a busy computer each may take half a second, and git takes longer
in a large repository than in a small one. Your page is used meanwhile, and what comes late must not undo what somebody
did since. Give each reading a number, and drop the answer once there is a newer one:

```js
let reading = 0

async function open(path) {
  const mine = ++reading
  const { text } = await forge.files.read({ folder: 'notes', path })
  if (mine !== reading) return // another one was opened, or another project picked
  show(path, text)
}

forge.on('project.changed', () => reading++)
```

Take words out of their field when they are sent, before the first `await`, and put them back if that fails. Then what is
typed next is not lost, and Enter pressed twice sends them once.

**Your page may be left at any moment**, such as right after the last letter was typed. Nobody sees it any more, but it
lives on until it has written: the field in use loses the focus, what you begin to write within a second after the last
key still arrives, and a change that has begun comes to its end. That may take five seconds, or ten minutes while the
page says that it is not saved (`forge.panel.set({ dirty: true })`), so that it can try again. While a page says so, the
browser also asks before the window closes. A page that was left can only call `files.*`, `store.*` and `ui.toast`, the
rest is refused as `cancelled`. Stop there what makes a sound:

```js
forge.on('page.left', () => player.pause())
```

A browser that cannot move a frame without loading it again ends the page at once.

An extension that is for a kind of file, whatever folder it is in, names the kind instead:

```json
"permissions": { "files": { "read": ["png", "jpg"], "write": ["svg"] } }
```

`files.*` then takes those files under the folder `"."`, with their path from the project's root, one file at a
time. A listing has what git knows or would take in, so nothing that git ignores. In a project that takes longer
than ten seconds to look through it has what git knows, and says `late: true`: tell your user that some may be
missing. The kinds are pictures, sound, captions, video, 3D models, fonts, `csv` and `pdf`. To read only there are
`md` and `txt`, and `bin` and `mtl`, where a 3D model has its numbers and its colours. None that it may write is run,
built from or taken as instructions. An `.svg` written this way may not bring a script, a handler or a `javascript:`
address that the file did not have.

**Files of its own.** What an extension made or fetched and no project has yet, such as a picture that nobody has
chosen, goes into the folder `~own`, with the capability `own-files`:

```js
await forge.files.put({ folder: '~own', path: `made/${id}.png`, data: blob })
img.src = `./~own/made/${id}.png`
```

Every `files.*` method takes that folder, by the rules of a project's: no dot files, only the types the app serves,
and what is removed can be put back, unless you say `gone: true` of a file that was only passing through. No project
has to be picked. The files take 2 GB at most, and are not in the
store's 5 MB. They stay when the extension is removed. The extension's page under Manage says how much they take
and deletes them, and **Settings**, **Storage** lists those of every extension, removed ones too: let your page cope
with files that are gone.

`"opens": ["svg"]` in its `app` offers it wherever the app shows such a file (**Open in SVG Studio** over a
diff, say): its page opens with `{file, project, run, task}` as its context. Another extension finds it with
`ui.openers {file}` and opens it with `ui.open {file, with}`.

One extension leads to another's page, where the user would want to go on there: from a failed check to CI, say.

```js
const { openers } = await forge.ui.openers({ extension: 'ci', panel: 'ci' })
if (openers.length) button.onclick = () => forge.ui.open({ extension: 'ci', panel: 'ci', context: { run: '812', job: '4401' } })
```

`openers` is empty while that extension is not there or off: leave the key out then, and ask again when you hear
`openers.changed`. The page that opens gets `{context, from}`, with `from` as `github/github`. Whatever another
extension sends is a wish: look it up, show it, and change nothing because of it.

A page shown in a colour scheme also tells the page around it where it is, with a window message:
`{forge: 'page', path, title}` when a page shows, `{forge: 'away', href}` for a link out of the folders,
which is not followed, `{forge: 'press'}` for a press on nothing, and `{forge: 'escape'}`. Send it
`{forge: 'links'}` and it shows for a moment where its links are. Send it `{forge: 'wear', words: [{name, value}]}` and its
root wears those words, a class or an attribute `data-…`, as a theme needs that a script of the product sets; from the first
picture on it does so when the frame's `name` is `wears ` and that list as JSON. Send it `{forge: 'moves'}` and it follows no
link by itself that says in `data-motion…` how the next page comes (with `all: true` none at all), but tells you:
`{forge: 'go', path, way, time, ease, opens, box, boxes, from}`, or `{forge: 'go', back: true}`. You show the next page in a frame of
your own then, and may send that one `{forge: 'from', boxes, time, ease}`, for what is alike on both to go from its old place to the
new, and `{forge: 'scroll', x, y}`. Take a message only from your frame
(`event.source === frame.contentWindow`), and trust what it says as little as the page itself.

**Secrets.** A secret (a token for a listed host, say) is typed into a box the app owns, kept in a file
only you can read, filled into the header the manifest names on requests to its hosts, and never
handed to the extension's pages. One for a program on your computer names it with `"local": "ollama"` in place
of `hosts`.

## Run events, controls and triggers

- **Events.** With `"runs": true`, a page hears forge's run events as they happen
  (`forge.on('run.ended', fn)`): a plan to approve, a task's status, a task that needs you, a failed
  verification, a review's verdict, a run that ended, with the `branch` its work lands on. A part of a task that
  was split is told of like a task, by its path: `cart/cart-code`. `runs.events` catches up on what it missed.
- **Notifications.** With `"notify": true`, `forge.ui.notify({ key, title, meta, panel, context })` puts a note
  in the bell, once per key, also from the background page. It leads to `panel`, a page of the extension, in the
  project the call was about; the page hears `opened` with that `context`. The bell keeps the newest 50 of
  an extension. More than ten in a minute go in the bell without a notice on the page.
- **Controls.** `"runs": "control"` with a `controls` list (`control.answer`, `control.retry` and the
  like) lets an extension ask for forge's own control commands; each opens the confirm dialog with the
  exact `forge` line.
- **Triggers.** A manifest's `on` runs an action when an event happens, with no panel open. A read
  runs at once. A change only puts a note in the bell, which opens the confirm dialog. In the
  Extensions area, a changing trigger has a **Run without asking** switch per project, off until you
  turn it on, and off again when its command line changes. At most 10 firings an hour per extension;
  an event older than 10 minutes is listed as missed.

## Tools for your AI

An extension may offer tools to the AI in a harness session, and to the agents of its own chats:

```json
"tools": {
  "tag": { "action": "tag", "description": "Tag a commit with a version.",
           "fields": { "name": "The version, like v1.2.0", "commit": "The commit's hash" } },
  "write": { "handler": "page", "changes": "document", "description": "Writes a note: give its whole text.",
             "input": { "type": "object", "required": ["name", "text"],
                        "properties": { "name": { "type": "string" }, "text": { "type": "string" } } } }
}
```

```bash
claude mcp add forge-dash -- forge dash mcp     # once: the harness starts it in the project it works in
forge dash ext tools                            # what the extensions that are on offer here
forge dash ext call tagger__tag name=v1.2.0 commit=4f2a9c1
```

`forge dash mcp` is an MCP server on the standard input and output (protocol 2026-07-28, and the
versions before it). It holds nothing itself: each call goes to the running app, which checks it
against the manifest and the card you accepted, as it checks a panel's call. A tool is named
`<extension id>__<tool>`.

**A tool that runs an action** (`action`) has that action's permissions, and its description tells the AI
the exact command line.

- One that reads runs at once, and is in the command log with its name.
- One that changes something opens the confirm dialog in the app, with its exact line and "Your AI
  asks", and the call waits for your answer. Nothing runs until you confirm; the AI is told when you
  decline. Read-only mode refuses it before anything is shown.
- The dialog is in every window of the app until you answer it in one. It waits until you stop typing, takes
  no key or press in its first half second, and several questions come one after the other.

**A live tool** (`"handler": "page"`) is answered by the extension's background page:

```js
forge.tools.handle('write', async ({ name, text }, call) => {
  await call.files.write({ folder: 'notes', path: `${name}.md`, text })
  return `"${name}" is written.`
})
```

- The app checks what the AI gives against `input`, a JSON Schema, before the page is asked. `call` is the
  bridge for the project the AI works in, which need not be the one on screen. `call.by` says who asks, and `call.talk` is
  the key of the talk that it asks in, when that is one of the extension's own chats.
- It answers with text, JSON or pictures (`await forge.picture(canvas)`): 8 parts at most, 64 KB of text,
  2 MB a picture. `pictureOf(element)` of `~kit/picture.js` gives the canvas for what stands on the page. An
  error it throws is what the AI reads.
- With `"changes": "document"` it changes the extension's own document, which is its declared folders and
  its store. That needs no dialog; read-only mode refuses it. Without it, the tool can only read: a file of the
  project that its handler wants to write, move or remove is refused. What it worked out it may keep in the store.
- It has 120 seconds, or as many as `timeout` says, up to 600. The app's header shows which AI is using
  which tool while it works.

With no window of the app open, the AI is told to ask you to open one. What an extension offers AIs is on
its card: a new tool turns it off until you accept the card again, unless it is a built-in one and came with an
update of forge.

### A skill for your agents

Tools say what an AI can do, and a **skill** how to do it well: when to use the extension, in which order, what goes
wrong, how to call the tools from a terminal, and what to do while the app is closed. Every extension of forge's brings one
(`forge-github`, `forge-ci`, `forge-design-board`, `forge-svg-studio`, `forge-architecture`, `forge-speak`, `forge-imagine`,
`forge-model`, `forge-openspec`), and any other may, with one line in its manifest:

```json
"skills": ["skills/my-notes"]
```

It is a folder with a `SKILL.md`, and what the work needs only now and then in `references/`. It is for the agents that you
run in a terminal. The skills of the extension's own chats are apart from it, under `agents`.

**The card offers it.** A skill adds instructions to your agents, so it stands on the card that asks for the permissions: its
name and its whole text to read, the folders it would go into and for which harnesses, and what Claude Code does without asking
while it uses it. One key does both. Take the tick away, and the extension is turned on without it. An extension that was
on before it brought a skill stays on, and its page has the offer.

**Where it goes.** Into the folders of the harnesses on your `PATH`, in as few copies as they can share, as
[a skill of the marketplace](skills-and-agents.md#the-marketplace) does. The skill of an extension that a repository carries
goes into that repository's own skills folders, since its tools are offered nowhere else: git sees it there.

**It follows the extension**, and each step is a `forge skills` command in the app's log:

- An update of forge brings the skills of the built-in extensions along, and the bell says so.
- Where an update of another extension changed its skill, your agents keep the one you read. The extension's page shows what is
  different, with a key to update it. The extension stays on meanwhile.
- **Turn off** asks, when your agents have the skill, whether it goes too. Removing the extension takes it along, in the app and
  with `forge dash ext rm`.

**What is yours stays.** A skill of the same name that you have already, and a copy that you changed by hand, are never written
over or deleted unless you say so: with **Replace what is there** on the page, or `--force` in a terminal. Two extensions whose
skills have one name do not take each other's place either. Read-only mode changes none of it.

`ext check` warns of an extension that has tools and no skill, and of a skill that names a tool or a field that its extension
does not have. Keep in the skill's `allowed-tools` to its own tools, such as `"Bash(forge dash ext call my-notes__*)"`: the
person reads that line on the card.

### What forge knows of it

Before a run is planned, forge knows which extensions there are and can suggest one: a drawing of a checkout costs less to
change than a run that built it. What it knows is what your extension says of itself, so there is nothing to write twice:

- `description` says what it is for, and the `description` of its skill when to use it. Say there what a person would be
  talking about when your extension helps: "before a run builds screens that nobody has drawn yet".
- **With a chat of its own** (`chats`) it can take over the conversation in the app, so forge can offer it: a card at the end of
  an answer, with one key. The key hands the conversation to your agent, with what it should do first; without one, or with
  **Not now**, forge goes on by itself and leaves your extension alone for the rest of that chat. Forge never hands over by
  itself. An extension that is not turned on can be suggested too, and its key asks for your card first.
- **With `planning`** in its manifest, forge itself uses some of its tools while you talk a run over, to answer a small question
  without asking you: what a change would reach, whether an issue is there already.

```json
"planning": ["overview", "why"]
```

Name a few that answer in short, and only tools that read: `ext check` refuses one that changes something. They need the
extension on, and an AI whose harness takes tools.

An agent in a terminal asks for the same list with `forge dash ext list --for-planning`, with the app open or closed. `/forge`
does before it plans new screens, icons, or a change whose reach it cannot tell.

### In a run

A task of a run can work with your extension too. The planner hears what it is for, in the same words, and names it for a task
that cannot do well without it: one that draws an icon, or builds a screen from a board. A goal that stays one task gets your
extension when it names a file in one of your `folders`. The plan shows it, and the person takes it away or gives it to another
task before they approve ([a plan](dashboard.md#a-plan)).

The task's agent then has:

- **your skill**, as it was when the plan was made. It has to say how to do the work from the files alone, for the app may be closed.
- **your tools, while the app is open**, in the harnesses that take them. They work in the task's own copy of the project, so
  what they write is part of the task, reviewed and merged with it. Nobody sits in front of a run: an agent gets only tools that
  need nobody's yes. Those are the ones that your page answers, and never one that runs an action.

Its reviewer is told where your files are, to compare what was built with the board or the map that the task names.

`tasks` names the tools that are of use there. Without it a task gets all that your page answers, but for `ask`, `show`, `tell`
and `selection`, which are for a person who looks at the page:

```json
"tasks": ["board", "read", "add_frame", "check"]
```

A run starts from the last commit. When the goal names a file of yours that no commit has, the run commits it as it starts, and
nothing else. That is for folders with a name of their own, such as `design/boards`; of one that may be anything in a
project, such as `models`, the person commits what they want in the run.

An extension that the project itself carries takes no part: it was allowed for that folder, and a task works in another one.

## The kit

Every page can load the app's kit from `~kit/`:

```html
<link rel="stylesheet" href="./~kit/forge-kit.css">
<script type="module">
  import { forge } from './~kit/forge-kit.js'
  const { runs } = await forge.runs.list()
</script>
```

It brings the theme's tokens (the page follows the app's theme, light and dark, its typefaces, and how long
things move, which is not at all for a person who asked for less motion), a client for every bridge method,
and elements that look like the app's own. [The kit's elements](#the-kits-elements) lists
them all. For a panel: `fd-lamp`, `fd-button`, `fd-list`, `fd-table`, `fd-log`, `fd-diff`, `fd-markdown`,
`fd-empty` and the rest. For an app: numbers you drag, sliders, switches, menus to pick from, colours with
a picker, a search field, a tree that draws ten thousand rows as easily as ten, a bar between two panes,
tooltips with their keys, and about 400 icons.

A page wears the app's theme from its first picture on, before any script of its own runs, and comes in once, when it
stands: the kit holds it back while it still asks for what the app has at hand (the project, its state, its files) and
while it draws, 400 ms at the most, so nobody sees it built up. A program, the network or a model takes longer: say in
the page what it waits for.

Beside it are twenty-two modules, for a page that needs them:

| Module | What it gives |
|---|---|
| `~kit/html.js` | templates that redraw only what changed ([lit-html](https://lit.dev/docs/libraries/standalone-templates/)), with no build step |
| `~kit/history.js` | undo and redo with titles, and who did each step |
| `~kit/css.js` | a stylesheet with the place of everything in it, to change it as a person would |
| `~kit/markdown.js` | a text in Markdown as elements, which is what `fd-markdown` shows, and the boxes of its task lists |
| `~kit/steps.js` | undo and redo over a project's files, one list for a page and the AI's tools, with who did each step |
| `~kit/run-files.js` | [what a run changed](#what-a-run-changed): the files that are others, as they were and as they are |
| `~kit/names.js` | what somebody calls a thing, as a file is called, in any script |
| `~kit/tabs.js` | [a document in a tab of its own](#several-documents-at-once): opening one, what its page needs, and which page the person came to last |
| `~kit/show.js` | [what an AI shows a user](#what-an-ai-shows-a-user): in a page that they look at, or by a key of the app |
| `~kit/desk.js` | a project as the AI's live tools work on it: one call after the other, with what was read kept at hand, and paths as an AI says them |
| `~kit/background.js` | what a page asks of the background page, in whichever window of the app that runs, and what it tells every page |
| `~kit/patch.js` | what a change did to a text, small enough to keep, and how to take it back when the text has changed since; two changes of one text made into one |
| `~kit/stage.js` | a surface that pans and zooms, for a canvas or a map, also one that takes long to draw |
| `~kit/snap.js` | where boxes line up while a person moves them, and the lines to show |
| `~kit/cursor.js` | the arrows over the sides and corners of a box, which lean as it does |
| `~kit/ramp.js` | the colours of a gradient on a bar, `fd-ramp`, to pull, add and take away |
| `~kit/picture.js` | an element of the page as a picture, to save or for an AI to look at |
| `~kit/sound.js` | what a page's sounds play in, so that Safari lets them be heard too |
| `~kit/card.js` | [the graphics card](#models-on-your-computer) for a model that a page runs itself |
| `~kit/memory.js` | a large file read in parts, and what has Safari give back at once the memory that a page let go of |
| `~kit/icons.js` | the drawings of the icons |
| `~kit/lucide.js` | every icon of Lucide, for a page that puts icons in what it makes |

`fd-markdown` reads a text as GitHub does and is safe with one from a stranger: nothing in it runs, and it loads
nothing. A picture of another host shows once your page brings it, and a name can lead somewhere:

```js
const text = document.querySelector('fd-markdown')
text.picture = async (address) => {
  const { body, headers, base64 } = await forge.net.fetch({ url: address }) // its host is in permissions.hosts
  return base64 ? `data:${headers['content-type']};base64,${body}` : null
}
text.reference = ({ kind, number }) => (kind === 'issue' ? { href: `https://github.com/acme/shop/issues/${number}` } : null)
text.text = 'Fixes #12\n\n- [x] The form\n- [ ] The session'
```

`<body class="fd-app">` with `.fd-bar`, `.fd-columns`, `.fd-pane` and `.fd-status` lays a page out as the
app's own are. A panel can be narrow, with a chat beside it on a laptop: an `<fd-pane-key>` with a `room` has a
side pane give way there, and lie over the middle when a person asks for it.

A few classes give a text the app's looks: `mono-code` for a path, a command or an id, `mono-value` for one that stands
alone, and `mono-meta` for the quiet detail beside a name, such as an age or a count. What moves takes as long as things
in the app do: `var(--fd-motion-fast)` for an answer to the pointer, `--fd-motion-base` for what opens and
`--fd-motion-slow` for a pane that comes in. What moves for as long as something is at work may do so for hours: have it go in
steps (`animation-timing-function: steps(8)` in each keyframe, and `steps(1)` where it rests), as an amber `<fd-lamp>` does,
or the app's own window draws your page anew at every refresh of the screen. In a list of your own, a row under the pointer
has `var(--fd-row-hover)`, and the one that is picked `var(--fd-module-2)` with an edge in `var(--fd-tile-line)`, as in the
kit's and the app's. A small tile with a fact on it has `var(--fd-chip)`, as `<fd-badge>` does, which shows on a picked row
too.

In high contrast, a setting of Windows, the browser takes a page's fills, rings, shadows and gradients away. What says of
itself that it is on (`aria-selected`, `aria-pressed`, `aria-current`) has an outline there by the kit. What means nothing
without its own colours, such as a canvas or a swatch, keeps them with `forced-color-adjust: none`. Chrome's developer
tools show a page so: Rendering, "forced-colors".

The app's own window is a program and no web page, and the app sees to it on your page too: a right click brings the web
view's menu only in a field and on marked words, and a marking begins only on words. What can be pressed has an arrow
there, and a hand in a browser, where a page has one: write `cursor: var(--fd-hand, pointer)`, as the kit's elements do.
A menu of your own still opens with `contextmenu` and `preventDefault()`, and by the keyboard too: the menu key, Shift F10
and Control Return on a Mac bring that event to what has the keys. Two fingers that pinch on a trackpad come as a `wheel`
with Ctrl held (`event.ctrlKey`), in every browser and in the app's own window: what listens to that zooms by both, as
`~kit/stage.js` does. Where nobody does, nothing becomes larger in the app's own window.

A page is often drawn anew while somebody types in it: an AI's tool has just changed the same document. The
kit's number and colour fields keep what is being typed. A field of your own does with `typing`, which takes
its value and what the field is about, so that words typed for one thing are never kept for another:

```js
html`<input .value=${typing(note.title, note.id)} @change=${({ target }) => rename(note, target.value)}>`
```

Enter keeps the words, Escape takes them back, and leaving the field keeps them too. An Enter or an Escape that somebody
composes a word with, as in Japanese, Chinese or Korean, is for that word: with the kit no listener of your page hears
of it.

Arabic and Hebrew run from the right in the fields of a page and in `<fd-markdown>`, each line the way its own letters
do. Words of somebody's that you show in an element of your own do with `unicode-bidi: plaintext`. A field for code, a path
or an id says `spellcheck="false"`, and runs from the left.

Name the language of your page's words where it writes a date or a number, as in `new Intl.DateTimeFormat('en-GB', …)`.
Without one the browser's own is taken, which may be another.

A page has the keyboard as soon as somebody opens it with a click, from Ctrl K or from the bell, so your keys
work with no click in it first. `opened` and `command.run` reach the page once it has it: put the focus on a
field of yours there, and what is typed next lands in it.

A key that your page does not handle goes to the app when it is one of the app's, so Ctrl K and Alt ← work with the
focus in a panel. Every other stays with the browser, which finds and reloads with them; only Ctrl S does nothing. A
text field keeps all that writes or edits in it, Ctrl and an arrow or Backspace among it, and on a Mac everything with
Option or Control. Tab goes through a panel's page where the panel shows: from its tab into its first control, and on
past its last one to the rest of the app. What stands in an `<fd-popover>` comes right after the key that opened it, and
in a dialog Tab goes round. When a menu or a question of the app is closed, the focus is back where it was.

Page Down and Page Up, the space bar, Home, End and ↑ ↓ scroll your page as soon as somebody is on it, though only a
part of it scrolls and none has the focus: they go to the part that was pressed in last, else to the largest one that
shows. Page Down and Page Up do so from a field too, unless it scrolls itself. Where one of these keys means something
else on your page, call `preventDefault()`, and it is yours alone.

In the app's own window, which is no browser, Ctrl F (Cmd F on a Mac) opens a search of the app's. It goes through your
page too, and lights what it finds where that stands: you have nothing to do for it. It reads what shows, in shadow
roots as well, and passes over what only a screen reader hears, a field's text, and an element with `data-unfound`. A
page that has more than it draws, a canvas or an `fd-tree` say, does better with a search of its own: listen for
Ctrl F, open yours and call `preventDefault()`, and the app's stays closed.

What somebody types belongs where they are. So `focus()` does nothing while your panel is behind another tab, and while
they are elsewhere in the app, what you give the focus to has it once the page has the keyboard again: a question that
opens by itself, or a field that wants the focus back. A page that takes the keyboard all the same, by a way round the
kit, gives it back and gets nothing by it. The app ends one that goes on so, and says it in the panel and among the
problems.

A press with the middle button is yours too (`auxclick`), as to move a canvas or to open a document in a tab. On Linux the
browser pastes with it what was selected last, in whatever program: with the kit it does so in a field alone.

The ring around what has the focus stays away after a click, also after the one that opened your page, and comes
with the next key. Where you draw one of your own, on a canvas say, begin its rule with
`:root:not([data-fd-pressed])`: `:root:not([data-fd-pressed]) #canvas:focus-visible { … }`.

The app's own window is the system's own web view: as old as macOS itself on a Mac, and as WebKitGTK on Linux. An older
one lacks some of what a browser of today has. The WebKit of macOS 15 does not know:

| What it lacks | What to write |
|---|---|
| `field-sizing: content` | `<textarea class="fd-words">`: the kit measures the box, in every browser alike |
| `text-decoration` with more than one word, as `underline dotted` | `text-decoration-line`, `-style` and `-color`, each for itself |
| `scrollbar-color`, and `scrollbar-width: none` beside a mouse | `color-scheme: dark` on what is dark in a light theme too, and `.fd-no-scrollbar` on what has no bar |
| `document.caretPositionFromPoint()` | `document.caretRangeFromPoint()`, which sees nothing in a shadow root |
| `canvas.toBlob()` and `toDataURL()` of a WebP, which make a PNG | look at the `type` that came, and take JPEG |
| the things in a `<button>` that is a grid or a column stretching to its width | `align-items: stretch` |

None of them says that it failed: the box stays one line high, the line is not there. So look at your page once in the
window of an older system, or ask with `CSS.supports()`.

## GitHub

**GitHub** is where you read and answer what happens in the project's repository, on a page that fills the window.
It asks GitHub through the `gh` you signed in to, so it sees what you may see there, and the app never holds a token.

- **The overview** begins with what waits for you, however far back in the repository it is: reviews you were asked for,
  pull requests of yours that can be merged or need work, issues that are yours. Below are the finished runs that
  nobody opened a pull request for, how the milestones stand, and what changed last.
- **The list** groups the pull requests by what each waits for, such as your review, a merge or more work. The search
  field takes GitHub's own words (`author:@me`, `label:bug`, `no:assignee`), a number or a link. Where the list does
  not have everything, GitHub's own search looks through the rest.
- **A conversation** reads as it does on GitHub, with its tables, boxes and pictures, and the reviews with the lines
  they are about. What came since you last looked is marked in the list and in the conversation. At its end stands
  what is between a pull request and its merge, also what the branch it goes into wants first, and the key that merges
  it. Where GitHub holds it back, **Merge when ready** has GitHub merge it once nothing does any more, if the repository
  allows that. Once it is merged, the page says when your own branch on this computer does not have it yet, and **Bring
  it up to date** opens a terminal with the `git pull` typed.
- **The changes** are files with their lines, in one column or side by side, with the lines between them when you ask,
  of all commits together or of one that you pick. Pick a line, or several, and write, or suggest other lines in their
  place: your comments wait in the page until you send them as one review. They stay with their lines when the author
  pushes meanwhile, and an approval is for the commit that you read. Tick a file once you have seen it: the tick stays
  until the file changes.
- **The checks** show what the one that failed wrote, from the line that says what went wrong, also while others still
  run. **Ask why it failed** gives it to the maintainer, and **Start a run that mends it** writes it into Start a run.
- **What you began to write** is kept until you send it, for each pull request and issue, also when the app is closed.

`?` lists the keys. Its settings say how often it looks for news while its page is open, and whether it shows the
pictures in descriptions and comments, which come from GitHub's hosts and `img.shields.io`.

Nothing is changed on GitHub without the app's dialog, which shows the exact `gh` command and the text that goes with
it. When no project is picked, `gh` is missing or signed out, the folder has no repository on GitHub or there is no
network, the page says which it is and what helps. What it read last stays in view. In a repository that is archived,
or where you may only read, the page says so and offers only what works. It takes any `gh` from version 2.23 on.

**With an AI.** The Maintainer, in the chat beside the page, reads pull requests and issues with you, reviews the
changes and writes the answers. It has 32 tools. What it writes waits in the page as a draft, for you to read, change
and send; what would change something on GitHub at once opens the same dialog. It knows what you have open and which
words you picked. Any AI you run in a terminal can have the same tools (see [Tools for your AI](#tools-for-your-ai)).

**In the app's own pages.** A run shows its pull request on its row, as a key in its header and as a section of its
page, which merges it once nothing is in the way. A run without one offers to push its branch and open one, and so
does the bell when a run is finished (a switch in the extension's settings turns that off). **File as
an issue** on a finding writes it up with its file and line. The finding then shows its issue, and forge does not file
it a second time. **From an issue** in a message attaches an issue or a pull request with its text, and **Start a run**
on an issue makes it the run's goal. A run that mends a failed check goes on from the run whose work the check was about;
for any other branch, Start a run says which one is checked out, and types the line that switches. When GitHub has newer
commits of your branch than this computer, it says that too, for a run starts from what is here.

A run belongs to a pull request by its branch, or because its goal names an issue that the pull request closes. The
extension keeps no list of its own for it.

## CI

**CI** is where you see whether the project's branches pass, on a page that fills the window. It reads GitHub Actions
through the `gh` you signed in to, so it sees what you may see there, and the app never holds a token.

- **The overview** says how the main branch stands and why something fails on it, what waits for somebody's approval,
  what runs now, which other branches are broken, and how each workflow has gone of late.
- **The list** has the branches by how they stand, the runs day by day, or the workflows. It narrows to what failed, runs
  or waits, or to what is yours, and takes the link of a run or a job. A branch shows the newest run of each workflow,
  and the commits before it with theirs.
- **A run that failed** begins with the reason: the test or the error, the lines of the log that say it, and the file
  and line they name. Jobs that failed of the same, such as one test on three systems, are one reason. Below stands
  since when it fails, what was committed since it last passed, and the jobs with their steps on a line of time. A
  large matrix is one line that opens. A run that could not start names the line of its file that is wrong.
- **A log** is cut into its steps, which fold. The search goes through all of it, by words or by a pattern, and `N` goes
  to the next place where something went wrong. Pick lines by their numbers to copy them or to ask about them. While a
  job runs, you can read the steps that have ended.
- **A workflow** shows how its last runs went and how long they took, which jobs come and go, what makes it run and
  when it runs next, which job waits for which, and its file. You start it with the inputs it asks for, an environment
  picked from those the repository has.
- **Mend it in a run** writes a failure into Start a run, with what the log says, the places it names and the commits
  since it last passed. Where it failed on the branch of a run, the new run goes on from that one's work. **Run again**
  takes the jobs that failed, all jobs, or those that failed with a longer log.

`?` lists the keys. Its settings say which runs the bell tells you of: yours that fail, all of yours, or only those you
follow with the bell at their head. A run that waits for your approval is told too, unless you chose the last. They
also say how often the page looks for news while it is open. A press on what the bell tells opens that run.

Nothing is started, stopped, approved or deleted without the app's dialog, which shows the exact `gh` command. When no
project is picked, `gh` is missing or signed out, the folder has no repository on GitHub or there is no network, the
page says which it is and what helps. What it read last stays in view. In a repository that is archived, or where you
may only read, the page says so and offers only what works.

**With an AI.** The Mechanic, in the chat beside the page, finds out why something failed and whether trying again would
help. What it found stays on the failed job, with the goal of a run that mends it. It has 18 tools, and any AI you run
in a terminal can have the same ones (see [Tools for your AI](#tools-for-your-ai)): `why` says in one answer why the
newest run of a branch failed, `wait` answers once a branch's checks have ended, and `show` opens a line of a log in
front of you. What would run, stop or start something opens the same dialog.

**In the app's own pages.** A run has a lamp for its checks on its row, a key in its header, and a section and a tab on
its page. A project's page says how its main branch stands. They show only where there are checks. **From a failed
check** in a message attaches a failure with what its log says.

A run's checks are those of its own work branch, once that is on GitHub, and before that those of the branch it began
on.

## Design and its boards

**Design** is where you draw the screens of your product, by hand and with an AI on the same canvas. What you draw is
plain HTML and CSS in a folder of your project. So git keeps it, an AI can read it, and a run can build from it:
nothing has to be exported.

| You want to | Read |
|---|---|
| go on from the app that you have | [Your app as a board](#your-app-as-a-board) |
| draw something new | [A board](#a-board), then [Drawing](#drawing) |
| build a thing once and use it everywhere | [Components](#components), [the tokens of a board](#the-tokens-of-a-board), [one design system for every board](#one-design-system-for-every-board) |
| find what is wrong with a design | [The check](#the-check) |
| have an AI draw | [With an AI](#with-an-ai) |
| go back, compare, or leave a word | [Versions and notes](#versions-and-notes) |
| click through it | [Play](#play) |
| take it out as code, pictures or a PDF | [Code, pictures and paper](#code-pictures-and-paper) |
| have it built | [From a board to a run](#from-a-board-to-a-run) |
| check boards in CI | [In a terminal and in CI](#in-a-terminal-and-in-ci) |

### Your app as a board

**Bring in your app** makes frames of the screens of an app that runs. It stands on the first page of Design, in the
menu of a board, in Ctrl K, and among what a new board can begin with.

1. Say where the app runs, `localhost:3000` for example, or have forge start it by the command in `package.json`: in a
   copy of the project, or in the project's own folder where it needs what git ignores, such as `.env.local`. Choose
   the widths, the light, the dark or both, and which screens. Name none, and forge follows the links. If the app asks
   to sign in, a browser window opens for you, and that sign-in stays on this computer.
2. The app shows you the command, `forge screens capture …`, and runs it once you say yes. The screens show as they
   come.
3. Tick those that you want. Names, email addresses, amounts and people's pictures were replaced by made-up ones of
   the same shape, unless you turned that off. Design says what was made up, and names each word that may be a name
   and stayed.
4. The board opens, with a row for each part of the app and the widths of a screen beside each other.

What comes is plain HTML and CSS under the names that it has in your code:

- **One page for all widths** of a screen, from the conditions in the app's own rules. Where the app builds a screen
  another way on a phone, that is a page of its own, and Design says so.
- **Your variables become tokens** of the board, or of the design system if you turn that on. The other tokens that
  your project's files say come along, with their descriptions.
- **Rules that several screens share** stand once, in `shared.css`.
- **Links** between screens that came lead from frame to frame. Any other leads nowhere and keeps its address in
  `data-href`.
- **A page of more than about 1 MB of HTML** is left out, and named.

From then on the board and the app stay in touch:

- **These come back often** lists what stands many times and is built alike, with a picture and a name that you can
  change. What you tick becomes [components](#components), in one step.
- **Its code**, in the pane of a frame, has the address it came from and the files that make it, as far as a
  development build of the app tells them. Add those that are missing. **Compare with the app** lays the picture of
  the app over the frame.
- **The code moved on**: a small mark beside a frame's name says that one of those files has changed since. Design
  asks git when a board opens, when you name other files and when you come back to it.
- **Bring in again** takes the same screens once more and puts what changed in the app where it belongs on the board
  by now, also into a token or a component. What you changed stays. Where both changed the same thing, you see the two
  and choose. All of it is one step to take back.

What was taken lies in `design/captures/`, which git leaves out, until the board is there. Then it goes to the app's
trash, unless you keep it. [`forge screens capture`](commands.md#forge-screens-capture) does the first part from a
terminal.

### A board

**New design board** in Ctrl K begins one from anywhere in the app: with an empty frame, or with screens of a common
kind (an app with a sidebar, a day at a glance, settings, sign in and sign up, a landing page, a checkout, a phone app
with tabs, one screen empty, loading and gone wrong). They wear the board's colours and type. **Add frames from a
starting point** puts them on a board that is there. The **Tea shop** is a sample: a finished board to look around in.

A board is a folder, `design/boards/<board>/`, and each frame on the canvas is a page in it:

| File | What it holds |
|---|---|
| `board.json` | the board's name, what it designs, where each frame stands, and its pages and sections |
| `frames/*.html` | a page for each screen, or for each state of one |
| `components/*.html`, `components.css` | what comes back on several pages, and what dresses it and its variants |
| `components.json` | what each component is for, how the things that its copies can set are called, and the code it stands for |
| `tokens.css` | the colours, type, spacing and corners that every page shares |
| `assets/` | pictures and fonts |
| `comments.json` | the notes pinned on the frames |
| `versions/*.json` | the versions that somebody saved under a name |
| `shared.css`, `styles/*.css`, `imported/` | on a board of an app: what its screens share, what one says itself, and how each was when it came |

What all boards of the project share is in `design/system/`, the same kinds of files (see
[below](#one-design-system-for-every-board)).

- **Pages and sections**: a board with much on it can have several pages, over the layers, each with frames of its
  own. A section (Shift S, or around what is picked) has a name and takes the frames that stand in it along when it is
  moved. A board with a hundred frames stays quick: what is far away or small is a picture of itself until you come
  near.
- **Two at once**: the middle button on a board, Ctrl with the left one, or **Open in a new tab** in its menu gives it
  a tab of its own. Drag the tab to a side, and two boards stand beside one another. The chat, and an AI that asks
  what is open, go by the one where you pressed something last.
- **Room**: Ctrl \ puts the side panes away and brings them back. In a narrow panel, as with the chat open on a
  laptop, they give way by themselves and lie over the canvas when you ask for them.
- **Branches**: check out a branch that does not have the open board, and Design closes it. It opens again once the
  board is back, or you put it back into the branch you are on.

### Drawing

Pick, move, size, draw, group and link things on the canvas, and edit words where they stand. A thing in a row or a
column moves within it, with a line that shows where. One that you placed freely lines up with what is near. A hand
edit changes the few characters of HTML or CSS it is about and leaves the rest of the file as it was, and every step
can be taken back, also after a restart of the app.

`?` lists the keys, which are those that design tools share: V, T, R and F are the tools, Space pans, Ctrl D
duplicates and again goes on the same way, 4 and 5 make an opacity of 45 %. Ctrl F finds a layer or words on any
frame, and replaces the words on all of them at once. Shift I finds something to put in, and N goes to the next frame.

**Laying out**

- **Shift A** turns what you put where you liked into rows, columns and grids, nested as they stand. Nothing moves by
  it: the gaps and the room around things stay, as tokens where one fits. What is in the middle of a page, or at its
  foot, is so at any size then.
- **Boxes**: a box (R) that you draw around things takes them in. What you drag onto a box goes into it, with Alt a
  copy of it does, and with Ctrl it stays on the page.
- **What stands free** is held by the left and the top of its box. **Right**, **Left & right** or **Centre** in the
  pane, and the like for the way down, hold it there where the box is wider or higher. Dashed lines show it.
- **Grids**: **Edit its lines and cells** shows a grid on the canvas. Pull a line, press a column or a row to say what
  it is, and drag over cells to put there what is picked, or to name an area. **As many as fit** makes as many columns
  as there is room for.
- **Handles for the insides**: point at the box you picked and pull the line in its padding, the one in a gap, or the
  dot in a corner. They catch on the board's tokens. Alt takes the side across along, or one corner alone; Ctrl goes
  free.
- **Several at once**: pull the box around what you picked, elements or frames. Things in a row keep their gaps, and
  what stands free keeps its part of the box. Ctrl and an arrow size by a pixel, with Shift by ten.
- **Turning**: pull just outside a corner. It goes by whole degrees, with Shift by fifteen and with Ctrl by tenths.
- **Columns, rulers and guides**: Shift G lays the frame out on columns, whose number, gap, margin and width are in
  the pane. Shift R shows the rulers; drag a guide out of one. What you move, size or draw lines up with all of them.
- **Locks**: a locked element (Ctrl Shift L, or its lock in the layers) stays where it is. The pointer goes past it,
  and an AI's tools leave it alone.

**Other sizes.** With F in hand the right pane has the sizes of phones, tablets and desktops, a slide, posts and
paper. On a page that is there, a press adds the same page as a phone, a tablet or a desktop shows it:

- What has no room there gives way at once, at that width alone: a row goes one under another, a grid has fewer
  columns, tabs and tables scroll, wide edges get narrow, and on a phone large type gets smaller. Things that are
  alike do so alike, and a component does so in the component, for every page that has it.
- The first frame of a page is for every size. A change on another one holds up to its width alone, "Up to 768 px",
  unless you choose **Every size** in the pane. Where the page has widths of its own, it goes by those: "Under 640
  px", "640 to 1023 px". Words, and what is new, are on all of them.
- **Only here** lists what is said for that width, and a press takes it back.

**How things look**

- **The inspector** has the place, size, layout, type, fill, border and shadow of what is picked, and any value can
  take a [token](#the-tokens-of-a-board). **Colours in it** lists every colour of a frame or a box with all that is in
  it: change one, and it changes wherever those things say it, and nowhere else.
- **Fills, shadows and blurs** are rows, the first in front, each with an editor beside the pane: a gradient with its
  colours on a bar, a picture that covers the box or repeats as tiles, a shadow, a blur.
- **Finer looks**: the shape that a box keeps, staying in view while one scrolls, how lines of text break and after
  how many it is cut off, the part of a picture that shows, blending, filters, shapes to cut to, edges that fade.
  **How it changes** has a state, such as the one under the pointer, come softly.
- **States**: style a thing as it is under the pointer, with the focus, pressed or off. **Before it** and **After
  it**, in the same list, are the two parts that CSS can draw with an element, `::before` and `::after`.
- **Some words of a text**: choose them while you write, and a bar over them makes them bold, italic, underlined or
  struck out, gives them a colour, and has them lead to a frame or an address.
- **Classes**: the pane lists the classes of what you picked. The dot of one takes it off for a look, and the cross
  takes it away. A press on its name offers those of its kind, `p-4` beside `p-6`, and the arrow keys try one on the
  canvas before you take it.
- **Pages made with Tailwind**, or with other utility classes: a value that you change in the pane swaps the class for
  the one that says it, `p-6` for `p-4`, also `md:p-6` on the wide frame. Where no class says it, it is written on the
  element.
- **The CSS that you have** is read as a browser reads it: cascade layers, container queries, rules within rules,
  `@scope`, `@supports` and `!important`. A change goes where it shows. The **Code** tab names the layer, the
  container and the width of each rule, and says which line no browser takes and which word was meant:
  `font-siz: 12px`, `font-size`, a press away.

**What to put in**

- **Assets** has the board's pictures and fonts, those the project keeps elsewhere, such as its logo and its icons,
  and 2,199 line icons, to press or to drag in. What the project has is copied to the board when you use it. Drop a
  picture or a font file on the board, and every page can use it. **Open in SVG Studio** leads from a drawing to the
  place where it is drawn.
- **Parts**, there too, are buttons, fields, cards, lists and more, in the board's own tokens. The first button you
  put in becomes the component `button`, with a quiet variant, and the next ones are copies of it. The right button's
  menu puts in a loose one.
- **Paste** takes a piece of a web page with its look, SVG, and CSS, also what Figma copies as SVG or CSS. Pictures
  from the web stay behind, for a board loads nothing from there.

### Components

Ctrl Alt K makes a component of what you picked. Its copies follow it, in how it looks and in what it holds, and keep
the words, icons, pictures and links that are their own. That holds also when the component is built another way:
words find their place in a new box, and a list keeps its rows. What has no place any more is told by name.

- **To make one**: Ctrl Alt A picks everything built like what you have picked, such as the rows of a list, and Ctrl
  Alt K makes them all copies of one component. **New component** under Assets begins one from an empty box. A
  component's own frame is a look at it: Delete puts the frame away, and the component stays under Assets.
- **What a copy says**: with one picked, the pane is a form of what can be set of it: its texts, icons, pictures,
  variants and what is on or off. **Its own** lists what it says otherwise than its component. Reset one thing, or
  **Change the component to match**, and all copies follow. **Detach** cuts it off: it looks as it did, and nothing
  that the component says later reaches it.
- **Variants**: a quiet button, a small one. **Make a variant of how it looks** turns what you styled on a copy into a
  variant, for others to be too. The component shows all of its variants as pictures: press one to change it, or a
  second with Shift to say what the two look like together. A variant is a rule of `components.css`,
  `.button[data-kind="quiet"]`, and a copy that is one says `data-kind="quiet"`.
- **Slots**: pick something in a component and say **Let copies fill this in**. A copy then holds there what you drag,
  draw or put into it, other components too, and keeps it through every change. In the HTML it is
  `data-slot="content"`.
- **Another in its place**: the name in the pane, "A copy of button" or "Icon truck", opens the others. What you point
  at shows on the board, and a press takes it. A copy keeps its place, its words, its pictures and its links. Ctrl
  Shift R puts there what you copied.
- **What it is for**: its page takes a line about it, when to use it and when not, whether it is a draft, ready or
  outdated and what to use instead, names for what its copies can set, and the file, the export and the import of the
  code it stands for. Your AI reads all of that before it puts one in, and [copied code](#code-pictures-and-paper) and
  [runs](#from-a-board-to-a-run) use the import.

### The tokens of a board

A token is a colour, a type size, a space or a corner with a name. Change it, and every frame that uses it follows. In
the file it is a custom property of CSS:

```css
:root {
  --accent: #2f5fd0; /* What can be pressed */
  --brand: #2f5fd0; /* @deprecated use --accent */
  --space-4: 16px;
  --type-title: 650 28px/1.2 var(--font-sans);
  --type-title-tracking: -0.01em;
}
@media (prefers-color-scheme: dark) {
  :root {
    --accent: #8fb0ff;
  }
}
:root[data-density="compact"] {
  --space-4: 10px;
}
```

- **Where it is used**: the number beside a token says how often. A press on it lists where, and leads there.
- **What it is for** is said beside it, as is that it is outdated and what to use instead: in the file, the comment
  behind it on its line, with `@deprecated`. **Another one can take its place** everywhere, in one step.
- **Text styles** are a whole way of setting text as one token: size, weight, lines, typeface, spacing and capitals.
  Pick a text and press **+** beside **Text style** to make one of how it is set, or choose one from the list. To let
  go of it leaves the text as it looks.
- **Another value in the dark** stands under `prefers-color-scheme`, a class such as `.dark`, an attribute such as
  `data-theme="dark"`, or in a `light-dark()`: Design goes on in the way that the sheet has.
- **Modes** are other values for a density, a theme or a brand. The switches over the tokens show the whole canvas in
  one, and what you set then is of that mode. **What it shows** in a frame's pane has that frame show one by itself:
  the same page beside itself, compact and in the dark. In the file a mode is a rule for the root with
  `data-<group>="<name>"` or a class such as `.theme-ocean`. Play has the page's root wear it; in your product a
  script of yours does.
- **Names** that begin alike stand together. Drag one, or press Alt with an arrow on it, to put it elsewhere: the
  lines of the file have that order.

The sheet may be the one that your product has. Design reads `:root`, `:host`, `html`, `:where(:root)` and Tailwind's
`@theme`, in several rules, layers and imported files, and what wins in a browser is the value. It changes a value
where it stands, in the form it has there, also the bare numbers that a style puts into `hsl(var(--accent))`.

**The look that your product has.** Design finds by itself which files of the project say it: stylesheets, Sass, Less,
an `@theme` or a config of Tailwind, token files, a `DESIGN.md`. **Begin with this project's look**, in the forms of a
new board and of a design system, names the files and is on where there are some. The board then has the product's
colours, sizes and typefaces, with the font files that the project has. It is the first step on the board: undone, the
board has the set that every new one has.

**Bring in tokens**, in the menu over them, opens with those files, each to be read or not. Or paste some, choose a
file or let one go on the pane: CSS variables, a theme or a config of Tailwind (read as it is written, never run),
design tokens in the [format of the W3C's group](https://www.designtokens.org/tr/2025.10/format/) (2025.10, with its
resolver; what Tokens Studio writes, too), variables of Sass or Less, or a
[DESIGN.md](https://github.com/google-labs-code/design.md). You see first what is new, what changes and what clashes,
and leave out what you do not want.

**Look again**, over the tokens, compares them with what those files say now, and takes what is new, changed or gone
in one step. What you changed on the board, too, is a clash and stays as it is unless you tick it. Design only reads
the project's files. What it cannot take, it names: a theme in `.ts` or `.js` other than Tailwind's config, for such
files may hold keys, and what only Sass can count, such as `map-get`. Your AI can read those, and give the board what
they say.

**Copy or save as** gives the tokens as CSS, as design tokens in one file or in one for each mode, for Figma's import
of variables, as a Tailwind theme or config, or as a DESIGN.md with the components and what is said of them. A
DESIGN.md that you have is brought up to date: its values change, and no word of its text.

### One design system for every board

A project can have one design system, in `design/system/`: its tokens, its components with what dresses them, and
their pictures and typefaces. A board that uses it says `"system": true` in its `board.json`, and its pages link the
system's sheets before the board's own:

```html
<link rel="stylesheet" href="../../../system/tokens.css" />
<link rel="stylesheet" href="../../../system/components.css" />
<link rel="stylesheet" href="../tokens.css" />
<link rel="stylesheet" href="../components.css" />
```

So the look comes from there. What a board says otherwise in its own `tokens.css` or `components.css` holds on that
board alone, and a component of the board goes before one of the system by the same name.

- **To begin one**: **Start a design system** on the page of all boards begins with the project's own look, or with
  the tokens of a new board. **Make its look the design system**, in a board's menu and in its pane, takes that
  board's tokens and components, with the pictures and typefaces that they name.
- **To use it**: a new board does where the project has one, unless you turn that off in the form. On a board that is
  there, **Use the design system** links it. Tokens that say the same in both come from the system then, and those
  that differ stay the board's own: you are told how many.
- **To change it**: change a token or edit a component on any board, and every board that uses the system follows. The
  change is one step of the board where you made it, and is taken back there. **Another value on this board**, in a
  token's menu, says it anew here alone.
- **Components go either way**, from their menu under Assets or on the canvas. **Move to the design system** takes one
  there, with those that it is made of, its rules, and the tokens and pictures that only the board had. **Make it this
  board's own** gives the board one that looks the same and follows the system no more. One of an app that you brought
  in says all of its look itself there: the app's utility classes and resets stay behind on its board.

**Its page** shows all that it has, to look at and to tend. Press its card among the boards, **Open it** in the pane
of a board that uses it, or **The design system** in the menu of the boards and in Ctrl K. Shift B opens such a page
for any board. A list at the side leads to each kind of token, each component and Health, and a field above it finds
anything.

- *Tokens* are drawn as what they are for: colours in every mode side by side with what they stand on and how well
  that can be read, text styles as a line of your own words, spaces and corners at their true size. A press opens one.
- *A component* is a copy to try, with a small form of all that can be set of it, its variants in each state, when to
  use it and when not, and its code to copy. Below is where its copies are on every board, and which of them look
  otherwise. What you try changes nothing. **Put on the board** gives the board that you came from a copy.
- *Health* is what [the check](#the-check) says of the system over all boards that use it, with the same mends.
- What you change on the page is a step like any other, on another board as well, and Ctrl Z there takes it back.
- **Save as a page** makes one HTML file of the whole, in the light and in the dark, for somebody who has no forge. It
  loads nothing and runs no script.

The system opens on the canvas, too, from the menu of its card or of its page, and shows its components until you give
it frames of its own. It cannot be deleted or copied in the app, for boards link it. Where `design/system` is not
there, as on another branch, a board that uses it says so and shows what it has itself.

### The check

The check looks at each frame in the light and in the dark, at a component as each of its variants, and at what has a
rule for it under the pointer, with the focus, pressed or off. A finding says which, and a press on it shows that. It
names:

- **What is hard to read or to use**: too little contrast, words that run together or lie under something else, what
  sticks out or is squeezed, small targets, a typeface that nobody has. What lies over a page for a reason, as a
  dialog or a bar along an edge does, is left alone.
- **What somebody who hears the page or goes by the keys would miss**: buttons, fields, pictures and dialogs without a
  name, headings out of order, an id that two things have, a focus that does not show, a table without headers.
- **What is broken**: dead links, a copy that asks for a variant there is not, CSS that no browser takes, and what a
  merge left to settle.

Where a mend is safe a press does it, and **Mend all of these** does all of them as one step. When a change on one
frame makes trouble on another that shows the same page, as on the phone's, the finding names that change.

**Design system**, below the check, says in plain words how much of the board says a token, and what does not: values
written out though a token says them (`#fff`, `white` and `rgb(255 255 255)` are one colour), sizes off the scale,
tokens that nobody tells apart, nobody uses or that are outdated, things drawn again and again that are no component,
and copies that differ much from theirs. **Our system only** holds the board to it: every colour, size and typeface
that no token says is named then, and every part drawn by hand that a component does, to you and to your AI. It is on
from the start on a board that uses the project's design system. The switch is yours alone, and nothing of it is in
the board's files. A mend that would change the design system, and so every other board, is never among **Mend all**:
press it by itself.

### With an AI

The Designer, in the chat beside the canvas, has 25 tools, and can do on a board what you can. Each of its changes
shows on your canvas as it happens, with its name, as one step you can take back. The view goes along to what is out
of sight, but not while you have a hand on the canvas; **Follow what an AI does**, beside the zoom, turns that off.
What you locked it cannot touch. What would take back a step of yours, or delete a board of yours, it asks you about
first.

- **It knows the board.** Each message brings the open board in brief: its frames and where they lead, its components
  with what they are for, its tokens, and what you have picked. What you changed by hand since, it is told before it
  goes on.
- **It knows your project.** Ask it to **set up the design system from this project's code**: it finds the colours,
  type, corners and dark values in your files, the typefaces and the logo, and reads your components for their props
  and what they are for. It says what it took, and asks only where two things clash.
- **It brings your app in**, with your word for the exact command, and puts the frames in order: names, tokens,
  components, and which files made each. Where the app cannot run it draws from the code, and says so.
- **Mark what you mean.** With **Ask about this** in the tool bar, or Q, press a thing on the canvas, or draw a rough
  line around some, and write what you want of it. Several marks go together, each with its number on a picture, or
  one by one. Shift Q asks about the one thing that is picked.
- **Try before you change.** Ask it to show you first: it draws how it would be, and writes nothing.
- **Several ideas.** Ask for three directions: they differ in how the screen works, not in its colours, and stand side
  by side with a line on what each bets on.
- **It holds things against each other**: a frame beside how it was a step ago, beside another one, beside a picture
  in the project, or beside the app as it runs.
- **It reviews.** Ask what it thinks, whether everybody can use this, or what the words should say. Where you only
  asked, it changes nothing.

Any AI that you run in a terminal can have the same tools (see [Tools for your AI](#tools-for-your-ai)). The
`forge-design-board` skill, which comes [with the extension](#a-skill-for-your-agents), tells it how to work with them, or on
the files when the app is closed.

### Versions and notes

- **Versions**: **Save a version**, over the list of what was done, gives the board as it is a name. Look at one later
  on the canvas, hold it against today's, side by side or one over the other, read what changed in words, and bring
  back all of it or one frame. **Compare these two** does the same for two frames that you picked.
- **Notes** are pinned on a spot (C), answered by you or your AI, and marked done. A note is signed with the name that
  git has for you in the project, so that others see whose it is.

### Play

**Play** (Shift P) shows the frames as a prototype. Links and forms lead from frame to frame, each in its own size or
all in one you pick, in the light and the dark. A press beside a link shows where the links are.

With a link picked, **Leads to** says how the next frame comes: at once, fading in, sliding in, or with what is alike
on both going from one place to the other. It says how long that takes, and whether the frame opens over this one, as
a dialog, a sheet or a menu, until Escape or a press beside it. The page says it in attributes (`data-motion`,
`data-motion-opens`), for a run to build. To somebody who asks for less motion, Play shows none.

### Code, pictures and paper

**Copy as**, in the menu of a frame or of what is picked on one, gives:

- **React**, a component in JSX with a CSS module, or **Vue**, a single file. The page of a component in the design
  system does so, too, for the copy that you try there.
- **HTML**, as the page has it, or with its CSS so that it stands alone; the **CSS** of a thing; or an **SVG**.

In React and Vue, a copy of a component whose code the board knows is named and imported,
`<Button kind="quiet">Save</Button>`, and any other is written out. Icons come from `lucide-react` and
`lucide-vue-next`. Links lead to the route that a frame was taken from, else to one by the name of its file. Five rows
or more of one kind are an array. Utility classes stay as they are, and what your project's own CSS says of them stays
there. The lines above the code say which pictures to bring along, and where the custom properties are that it uses.

**Save as** (Ctrl Alt E) writes frames, sections or elements as PNG, JPG, WebP or SVG in the size you say, several in
a zip, and frames as one PDF whose words stay words. Chrome, Edge, Brave or Chromium prints it. Forge's own window on
a Mac writes no WebP, so it does not offer it. A page saved as SVG is for browsers: most drawing programs do not show
the HTML in it.

### From a board to a run

**Start a run** on a board, or on frames that you picked, writes the goal for you: the frames, what leads where, the
tokens and the open notes. A run starts from your last commit, so while the board is not in it, Start a run says so
and types the line that commits it. The goal is written so that a run changes what is there and builds nothing twice:

- **A screen that came from the app**: its route, the files that make it, what the board has otherwise by now, and
  whether that code has moved on since.
- **A component that the code has**: its import and its props, and that it is not to be drawn again.
- **Tokens that came from the project**: the files that keep them.

Once forge has [pictures of the run's pages](decomposed-runs.md), the run's page shows each frame beside the screen
that was built of it. It goes by the route and the nearest size, and you can pick another picture. Hold the two
against each other side by side, one over the other with an edge to pull, or as what is another in them, and larger in
Design. The reviewer of a task that builds a board [gets the frames as well](reviews.md).

**@** in a message takes a frame, or a whole board, with its picture.

### In a terminal and in CI

With no app open:

```bash
forge dash board new checkout                       # a starter board: board.json, one frame, the stylesheets
forge dash board new --system                       # the project's design system; the next new board uses it
forge dash board check design/boards/checkout       # problems (exit 5) and warnings, with a fix for each
forge dash board check design/boards/checkout --full   # the check of the app as well, on the pages as they are drawn
forge dash board shot design/boards/checkout home   # a PNG of the frame, from your browser, offline
forge dash board shot design/boards/checkout home --scheme dark --mode density=compact   # the same in the dark, compact
forge dash board shot design/boards/checkout --pdf  # all its frames in one PDF, a sheet of its size for each
```

Without more, `check` reads the files: what is missing, what loads from elsewhere, links to no frame. `--full` opens
the board in your Chrome, Edge, Brave or Chromium, without a window and with no network, and says what [the
check](#the-check) of the app says, in the same words. `--system-only` holds the board to its design system, as **Our
system only** does, `--strict` lets no warning pass, and `--json` gives each finding with its name, its frames and its
selectors. Where there is no browser it says so and exits 4: `FORGE_DASH_CHROME` names one that it does not find.

`shot` shows a frame in the modes that `board.json` says of it, in the light unless told otherwise.

In CI, a GitHub runner with Ubuntu has a Chrome:

```yaml
name: Design
on:
  pull_request:
    paths: ["design/**"]
jobs:
  boards:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm install --global @giamme/forge && forge dash install --yes
      - run: forge dash board check --full design/boards/*/ # and design/system, where the project has one
```

It fails for a problem; add `--strict` once the boards have no warnings left. A typeface that only your computer has
is not on the runner: keep it in the board's `assets/`.

### What a page and Design may do

On the canvas nothing of a page runs and nothing loads from the network. A page shows files of its board's folder, and
of the design system if the board uses it: the check names a stylesheet or a picture that counts from the root of a
site, such as `/_next/app.css`.

Play shows a page in a sandboxed window, where its own scripts run. They load only files of the project that Design
reads, and reach neither Design, the app nor the network. Its forms send nothing, and a link out of the board is not
followed: Play says where it goes. One known limit: full Chrome may open a connection (a DNS lookup and a TLS
handshake) to the host of an outside page that a press or a script there leads to, before the app stops it; nothing is
sent over it.

Design itself reads and writes three folders, `design/boards`, `design/system` and `design/captures`. Of the rest of
the project it reads pictures, typefaces, stylesheets, token files and `.md` files, to begin with the look that your
product has. It runs `git`, to read, and `forge`, to take the screens of your app, which asks first.

## SVG Studio, the project's drawings

**SVG Studio** is where a project's icons, logos and illustrations are made and looked after. A drawing is an `.svg`
file, wherever the project keeps it. There is nothing to import or to export: the studio shows the files that are
there, and what you or an AI change in it is a small change of that file, as if made by hand.

**The gallery** has every drawing of the project on one wall, by folder, on a light ground, a dark one or a checkered
one. A drawing that would fade there, such as a logo with dark words on a dark ground, lies on the other one. A folder
says what its drawings have in common, such as 24 pixels, lines 2 wide with round ends and the colour of the text, and
marks the few that stand out: one press makes them as the many are. Mark several to recolour, resize, tidy, move or copy
them at once, as one step. The pane beside the wall gives a drawing as code: the SVG itself, a React, Vue or Svelte
component, a CSS class, a data address, an Android drawable, or a sprite of many.

**The editor** opens with a press on **Edit it**: shapes, pen, pencil and text, points and curves, groups and layers,
fills, gradients and lines, join, subtract, intersect and exclude, on a grid with an icon's keylines. A gradient is
pulled and its colours are set on the drawing itself (`G`). A hand edit changes the few characters it is about and
leaves the rest of the file as it was. The code of the drawing stands
beside it when you ask, and either can be changed. Every step can be taken back, over many files too, and also after a
restart of the app. `?` lists the keys: they are the ones design tools share.

A few of them save the most work:

- A new shape takes the colour and the line you used last, or another one where nobody would see it on what it lies on.
- `Ctrl D` puts a copy over what is picked. Move it, and the next `Ctrl D` goes as far on again: stripes, windows,
  steps.
- `Ctrl Alt C` and `Ctrl Alt V` take the style of one shape to others. A number key sets how much of it shows.
- **Lock** a background (`Ctrl Shift L`, or its lock in the layers): the pointer goes past it, and an AI's tools leave
  it alone until you unlock it. **What lies here**, under the right button, picks what lies under something else.
- The colour picker has the drawing's own colours, then those of its folder and of the project.

**Two at once**: the middle button on a drawing of the gallery, `Ctrl Enter` or **Open in a new tab** in its menu gives it
a tab of its own. Drag the tab to a side and two drawings stand beside one another. The chat, and an AI that asks what is
open, go by the one where you pressed something last.

What a file draws more than once (`<use>`) stays one thing: its shape and its colours change in every copy, and moving
or deleting it leaves the copies where they are. The pane beside the canvas says what a copy is a copy of, leads to its
original, and detaches it, so that it follows that no more.

**New drawings** come from a picture, from words, from a set of 2,199 line icons ([Lucide](https://lucide.dev)) in the
style of the folder they go to, or from an empty page, which begins as large as the others of its folder. **Bring in
files** takes drawings you have elsewhere, many at once, and **A folder** a whole one with its folders. What could run
code is taken out of them. Three can draw, and **What can draw** says what each is good for:

| | From | How |
|---|---|---|
| **Tracer** | a picture | It follows the edges, at once and exactly, on your computer: logos, sketches, ink, pixel art, posters of photos |
| **Small model** | a picture | [Unlimited-SVG](https://huggingface.co/linoyts/Unlimited-SVG-ONNX) (MIT) draws what it sees as whole shapes in named layers, in a minute or some. It runs on your graphics card, and nothing leaves your computer. You fetch it once, 2.5 GB, under **What can draw**; it needs a card with WebGPU and 16-bit floats, and 4 GB of memory |
| **Your AI** | words | The Illustrator draws several ideas side by side in the chat, and changes them as you say |

Several pictures let go of at once are drawn one after the other. What they draw waits among the results, beside what it
was made from, until you put it into the project. What you throw away can be had back for a day.

A full picture takes the small model minutes. When the window closes in the middle and forge is open again within two minutes, it
goes on by itself. When that is later, or you stop it, what there is waits among the results too, and **Go on** has it draw on from
there, for a day.

**Put it on a board in Design**, in the menu of a drawing or a picture, sets it on the board that is open there.

**What is wrong with a drawing** stands beside it: what does not read, parts that are cut off, what loads something from
elsewhere, words in a font that others lack, what vanishes on a dark ground, what sets it apart from its folder.
**Mend** puts it right where that can be done without a choice of yours. **Tidy up** takes out what a file holds for
nothing, and compares the picture before and after.

**An app's icons** come from one drawing: `favicon.ico` and `.svg`, the icon of a phone's home screen, those of an
installed web app with its manifest, Xcode's in light, dark and tinted, and Android's in their layers. The page shows
the drawing in a browser's tab, on an iPhone and on Android as you set its ground, its room and its corners, and says
which files go where before it writes them, as one step.

**With an AI.** The Illustrator, in the chat beside the wall, has 26 tools: it reads and looks at drawings, draws,
changes, joins and cuts shapes, traces, finds icons, makes a folder one set, checks and mends. Each of its changes shows
in the studio as it happens, with its name, as one step you can take back. **Follow what an AI does** has the view go
along. Any AI you run in a terminal can have the same tools (see [Tools for your AI](#tools-for-your-ai)), and the
`forge-svg-studio` skill tells it how to draw with them, or on the files when the app is closed.

**In the app's own pages.** A run's page shows the drawings that it changed, as they were and as they are, and a press
opens them side by side, under a slider, or with only what differs. Once the run is merged, **Put the old one back**
undoes it for one drawing. A project's page shows the drawings that changed last, **Attach a drawing** takes one along
with a message, with its picture, and a diff of an `.svg` file leads to it.

## Architecture, the map of a project

**Architecture** draws what the picked project is made of. Its folders are the parts, and a line goes from one
part to another wherever its code uses the other's. All of it is read from the repository, at any commit and
without a checkout, so the same map shows a project as it is, as it was, and what a branch or a run makes of it.

**On the map** what uses something stands above what it uses. A closed folder names the largest things in it.
Scroll to zoom: a folder opens to the parts it holds, a file to its functions, and a function to its code. A press on a
part lights up what it uses and what uses it. A press on a line lists the places in the code, and a press on one of
those reads the file there. Beside the project's own parts stand the databases, services and programs it talks to.
`/` finds a file, a function, an address or a table, `0` shows the whole again, and `?` lists all keys: the arrows alone
are enough to walk over the map.

**In 3D.** `D` stands the map up. Every part is a block with its name on its roof, and an open folder is a floor with its
parts on it. How high a block is says how large it is, how much uses it, or how often it changes, as you choose. What
you pick is lit, and what it uses and what uses it go through the air in bows, over all that stands between. Drag to turn
and tilt, drag with the right button or with Shift to move, `Shift D` has it turn by itself, `0` goes back to where you
began. All that the flat map does works here too.

**Large projects.** Where a folder has more parts than one can read, those that have most to do with each other stand in
a group that opens like a folder (`J` shows them all alone again). Where nearly everything uses everything, only the
main lines are drawn, and the others when you look at a part (`A` draws them all).

| Tab beside it | What it shows |
|---|---|
| **Parts** | The folders, the files and what is in them, as a tree |
| **Changes** | What two versions differ in: what to look at first, then each part and link that is new or gone, with its lines of code |
| **Health** | What is worth mending: broken rules and layers, circles, packages that reach into each other's files, parts that keep changing together although nothing joins them, files that too much goes through, files nothing uses. Each says what it costs and what would mend it, and **Mend it with a run** hands it to a run, which goes on from the run that is compared. What may stay is accepted, with a reason |
| **Flows** | How something goes through the project, played step by step on the map: the ways found in its code, those you or your AI wrote, and what an AI presented |
| **Specs** | Where the project has an `openspec` folder: what it is to do, with the code and the tests that answer to it |

**The ways through the code.** Wherever something comes in, be it an address that is asked, a page that opens, a command,
a message or a program that starts, Flows follows it from function to function, down to the tables it reads and the
services it calls. A page is followed through its components, in React, Vue, Svelte and Astro, and through what Next.js,
Nuxt, SvelteKit or Remix loads for it. Where the server draws the page, as with Rails, Laravel or Django, the way ends at
the template that is shown. `K` plays it on the map, `N` goes to the next step. Open the code of one with **Read it**, and
it goes along with you from step to step. Keep a way, and it is a flow of the project that you can put in your own words.
**Follow it** does the same from any function you pick.

**What a change reaches.** `W` on a file or a function shows who would feel a change of it: what calls it, what calls
those, up to the pages, addresses and commands, the nearer the brighter, and the tests that would notice. On a
comparison it shows the same for all that changed in it. What nobody can feel is left out: a comment, or a new setting
beside the one that somebody reads.

**How it grew.** `G` plays the life of the project at the foot of the map, in up to 24 stops from its first code to now.
Each stop is the map as it was then, with what came, what went and what it began to talk to. Stop where you like, go on
with the arrows, or compare a stop with the project as it is now.

**What you say of it.** The code shows what uses what. You and your AI say the rest: what a part is for, what people
call it and which picture it has, the layers, the rules, the flows, and the links that no import shows, such as a
queue. All of it is one file of the repository, `docs/architecture/map.json`, so git keeps it and a change of it is a
small diff. Every step can be taken back, also after a restart of the app.

- **Layers** go from the top down: a part may use its own layer and those under it. `L` stands the parts in
  their layers, in 3D each on a floor of its own, and a line that goes up is red.
- **Rules** say one thing more, with a reason: "Only Storage uses PostgreSQL", "Pages never use the services".

**What a change does to it.** `C` compares two versions: branches, commits, runs, one task of a run, or your files
as they are now. The list says it in words, "web now uses Storage, against a rule", first what goes against a rule or
closes a circle. The map shows what is new in green and what is gone in red, before, after or both at once; `O`
leaves only what changed. A file opens to its functions here too, with those marked that are new, gone or changed.
Letters in the code that do not show, or turn the words around them, stand there by their numbers, as in `U+202E`.
**Explain it** has the Architect write a note over the change, which stays with it, and **Copy as text** takes all of it
along. With GitHub on, the menu of a comparison leads to the branch's pull request, or starts one with this text.

**Several repositories as one system.** `S` puts the repositories that work together on one map, each at the branch you
choose. A line goes from one to another where its code calls an address that the other answers, uses a package that the
other makes, or sends a message that it takes. A call that no repository answers is the first thing under Health: each
of the two builds and passes its tests, and only together do they fail. Changes tells what your branch in one of them does
to the others before either is merged. Which repositories belong to it is written in `docs/architecture/system.json`, in
the one of them that you choose, by their address on the server, so it is the same map for everybody who has them cloned.
For this Architecture reads your other projects in the app, which it asks for on its card under Extensions.

**What an AI wants to show you.** An AI can present on the map: scenes that you go through with the arrow keys, each at the
parts it speaks of, with notes beside them. A scene can show a design that nobody has written yet. New parts and links
are green then, and the map says already whether it breaks a rule or closes a circle. A scene may ask you something, and
you answer it there. The AI reads the answers when it goes on.

**What the tests ran.** Architecture reads the coverage reports that your own test tools leave in the project, also where
git ignores them: lcov, Istanbul (Jest, Vitest), Cobertura, coverage.py, JaCoCo, Go, Clover and SimpleCov. It runs nothing
itself. **By what the tests ran** among the colours shows it on the map, the code has a green or a red mark beside its line
numbers, and a comparison lists the changed lines that no test ran. A file that changed since Architecture first saw the
report, or whose lines the report does not fit, counts as not known, and not as covered.

**What is specified.** With an [OpenSpec](https://openspec.dev) folder in the project, the tab **Specs** lists its
requirements and the change proposals that are open. A requirement is joined with code where a scenario's name, such as
`SHOP-ORD-001`, stands in a test or another file, where a JSON file under `openspec` lists what each requirement is about
(`{"orders/Place an order": ["src/orders.ts"]}`), or where you or your AI said so on the map. A press on one lights its
code. A comparison tells which places a proposal names that were changed or not, and asks of each requirement whose code
changed whether it still holds. To write such proposals, build them and archive them there is an extension of its own,
[OpenSpec](../dash/extensions/openspec/README.md).

**In the app's own pages.** Every run has a tab **Architecture** and a section in its Run tab. A mark on its row and
in its header says when a rule broke or a circle closed, and the bell tells you when the run ends (a switch in the
extension's settings): a press on it opens that run on the map. A task's menu shows what that task alone did, a key over
a diff finds the file on the map, and a finding leads to its place. A project's page shows its map and what is worth
mending. **@** in a message takes a part, with what it is for, what it uses and what uses it.

**With an AI.** The Architect, in the chat beside the map, has 31 tools. It reads the parts, their functions and their
links, follows a way through the code, asks who would feel a change, how the project grew and what two versions differ
in, what the tests ran and what is specified, and looks at the map as a picture, flat or in 3D. It writes names, layers,
rules and flows. Two of the tools are for whoever writes code: `brief` tells in one answer what to know of a place before
changing it, and `check` holds a change against the architecture and answers PASS or FAIL. What it writes shows on
your map at once, as one step you can take back, and the view goes along with it unless you have a hand on the map.
Any AI you run in a terminal can have the same tools (see [Tools for your AI](#tools-for-your-ai)). The
`forge-architecture` skill tells it to ask for the brief before it changes code, and for the check afterwards.

**To take along**: the map as a picture, as SVG or as a Mermaid diagram for a README, and all of it as Markdown.

**How it reads.** It asks `git` for the files and looks in them for imports, what each function calls, the addresses one
part answers and another calls, messages, tables, and the systems behind the packages. It knows JavaScript and TypeScript
(in Vue, Svelte and Astro files too), Python, Go, Rust, Java, Kotlin, Scala, Groovy, C#, PHP, Ruby, Elixir, C, C++,
Objective-C, Swift, Dart, Lua, Zig, Haskell, Perl, shell scripts, CSS, HTML, SQL, Prisma, Protocol Buffers, GraphQL and
Terraform. The pages a server draws are on the map with the code that shows them: ERB, Haml, Slim, Blade, Twig, Jinja,
Liquid, Handlebars, EJS, Pug, HEEx, JSP, FreeMarker and Go's templates. Nothing of the project is run and nothing leaves
the machine. The folders are on the map at once; a project of 1,500 source files takes three to four seconds the first
time, and one after that. Of a project with more than 24,000 source files it reads that many, some of every folder. Of a
clone that left its files on the server (`git clone --filter`), git fetches those of the version you look at, many at
once. What a program puts together only while it runs, such as a plugin found by its name, no reading of the code shows:
write such a link down by hand. Imports that lead nowhere are listed under Health, where you say which folder a short name
stands for.

What it has read it keeps on this computer, up to 150 MB for all projects together, so that only what changed is read
again. The extension's page under Manage says how much that is, and deletes it.

## Commands

| Command | What it does |
|---|---|
| `forge dash ext new NAME [--in DIR] [--template panel\|app]` | Writes a starter extension: a panel, or an app of its own |
| `forge dash ext check PATH… [--live]` | The check, with each problem's field and fix (exit 5 on problems); `--live` also loads its pages in the running app |
| `forge dash ext dev PATH` | Loads a folder in the running app, reloads it on every save, and prints what goes wrong there |
| `forge dash ext add PATH \| owner/repo[@ref] [--path DIR] \| ID` | Installs from a folder, a repository or the index |
| `forge dash ext update [ID] [--ref REF] [--check]` | Puts in a newer commit, when you ask |
| `forge dash ext index [--refresh]` | Lists the index |
| `forge dash ext list`, `enable ID`, `disable ID`, `rm ID`, `dir` | The installed set. `list --for-planning` says in a line what each is for and when to use it ([what forge knows of it](#what-forge-knows-of-it)). `rm` takes [its skill](#a-skill-for-your-agents) out of your agents too, `disable` and `update` say where it stands |
| `forge dash ext models` | The models that the extensions that are on bring, and what of each is here; you get and delete them in the app |
| `forge dash ext tools [--project DIR]` | The tools the extensions that are on offer AIs in the project, and which of them do not answer |
| `forge dash ext call TOOL [FIELD=VALUE…] [--fields JSON] [--project DIR]` | Calls a tool through the running app; `--fields -` reads the JSON from the standard input; a change waits for your confirm (exit 4 when declined or refused) |
| `forge dash mcp [--project DIR] [--tools A,B]` | The tools as an MCP server, for a harness |
| `forge dash ext schema [--types]` | The schema, the slots, the bridge's methods, and the kit's elements and icons, as JSON; `--types`: the kit's types, for TypeScript |
| `forge dash board new\|check\|shot\|schema` | Design boards (see [In a terminal and in CI](#in-a-terminal-and-in-ci)) |

Every command takes `--json`.

## Reference

<!-- reference: written from dash/internal/extensions/schema.json, api.json and kit/components.json; UPDATE_DOCS=1 go test ./internal/extensions rewrites it -->

### The manifest's fields

Every field of `forge-extension.json`. A field not listed here is a problem, not a warning. `[]` is each item of a list, `{name}` each entry of an object.

| Field | Type | Needed | Rule | What it is |
|---|---|---|---|---|
| `forge_dash_extension` | one of the values | yes | `1`, `2`, `3` | The version of the contract that it needs: 1, or a later one for what came with it. |
| `id` | string | yes | `^[a-z][a-z0-9-]{1,31}$` | Unique among installed extensions. Panel ids become ext.&lt;id>.&lt;panel>. |
| `name` | string | yes | not empty; at most 60 characters | Shown as plain text. |
| `about` | string |  | at most 600 characters | One paragraph, shown as plain text on the consent card. |
| `version` | string |  | `^[0-9]+\.[0-9]+\.[0-9]+([-+][0-9A-Za-z.-]+)?$` |  |
| `app` | object |  |  | Makes the extension an app of its own inside forge: an icon on the area bar, and a page laid out as this says over the whole width, with the sidebar closed. |
| `app.detail` | list of string |  | each `^[a-z][a-z0-9-]{0,31}$`; at most 8 | Panels and chats of the extension in the page's detail pane, on the right, in order. |
| `app.detail_open` | boolean |  |  | The detail pane starts shown; it starts hidden when left out. |
| `app.drawer` | list of string |  | each `^[a-z][a-z0-9-]{0,31}$`; at most 8 | Its panels in the page's drawer, at the bottom. |
| `app.icon` | string | yes | `^([a-z0-9-]{1,24}\|[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*\.svg)$` | A name from the app's icon set, or an SVG file of the extension. |
| `app.open` | string | yes | `^[a-z][a-z0-9-]{0,31}$` | The panel its icon opens, with role main. |
| `app.opens` | list |  | each `svg`, `png`, `jpg`, `jpeg`, `webp`, `gif`, `avif`, `ico`, `glb`, `gltf`, `obj`, `mp3`, `ogg`, `wav`, `m4a`, `vtt`, `srt`, `mp4`, `webm`, `csv`, `pdf`, `woff2`, `woff`, `ttf`, `otf`, `md`, `txt`; at most 16 | Kinds of files its page opens, such as svg, each one of permissions.files. The app offers it for such a file, and gives the page {file, project, run, task} as its context. |
| `app.title` | string |  | not empty; at most 24 characters | Its name on the bar; the extension's name when left out. |
| `panels` | list |  | at most 32 |  |
| `panels[]` | object |  |  |  |
| `panels[].home` | one of the values |  | `left`, `right`, `bottom`, `center` | Read as a role when there is none: center is main, right is detail, bottom is stream, left is tool. Give role instead. |
| `panels[].icon` | string |  | `^([a-z0-9-]{1,24}\|[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*\.svg)$` | A name from the app's icon set, or an SVG file of the extension. |
| `panels[].id` | string | yes | `^[a-z][a-z0-9-]{0,31}$` |  |
| `panels[].min_height` | integer |  | from 0; up to 600 |  |
| `panels[].needs` | one of the values |  | `project` | What it cannot be without: the picked project. While there is none, or its folder is gone, the app says so in the panel's place, with keys that help; the page stays open and hears project.changed. |
| `panels[].page` | string | yes | `^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*\.html$`; at most 200 characters | An HTML file inside the folder. |
| `panels[].rail` | boolean |  |  | Listed under its extension in the Extensions sidebar. |
| `panels[].role` | one of the values |  | `main`, `detail`, `stream`, `tool` | What the panel is, which places it: main is a tab of a page, detail opens in the detail pane, stream in the drawer, tool in the detail pane beside the page. |
| `panels[].scope` | one of the values |  | `project`, `run` | With role main: the panel is a tab on every project page or run page, after the app's own tabs, and is given that project or run. |
| `panels[].summary` | string |  | at most 200 characters | What it shows, for its empty state and the layouts menu. |
| `panels[].title` | string | yes | not empty; at most 40 characters |  |
| `commands` | list |  | at most 64 |  |
| `commands[]` | object |  |  |  |
| `commands[].act` | string |  | `^[a-z][a-z0-9-]{0,31}$` | An action of this extension to act, with fixed fields. |
| `commands[].context` | object |  | at most 16 | With open: what to begin there, such as {"new": true}. The panel's page gets it as opened {context, from: "command"}, or in its hello. |
| `commands[].fields` | object |  | at most 16 |  |
| `commands[].id` | string | yes | `^[a-z][a-z0-9-]{0,31}$` |  |
| `commands[].keys` | string |  | at most 32 characters | A key chord; it never overrides an app shortcut. |
| `commands[].needs` | one of the values |  | `project` | Offered only while a project is picked. |
| `commands[].open` | string |  | `^[a-z][a-z0-9-]{0,31}$` | A panel of this extension to open. |
| `commands[].title` | string | yes | not empty; at most 80 characters |  |
| `layouts` | list of string |  | each `^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*\.json$`; at most 16 | Files in the app's layout export format (forge_dash_layout: 1). |
| `pieces` | list |  | at most 32 | Pieces it adds to the app's own panels. The app draws a key, a menu entry and a mark itself; a section is a small frame of the extension. A piece never replaces, hides or moves a built-in control, and the user can switch each off. |
| `pieces[]` | object |  |  |  |
| `pieces[].act` | string |  | `^[a-z][a-z0-9-]{0,31}$` | An action of this extension to run; one that changes something asks first. |
| `pieces[].fields` | object |  | at most 16 | The action's fields: literals, or {context.&lt;name>} from the slot's context. |
| `pieces[].height` | integer |  | from 40; up to 320 | With kind section: its height in pixels. Left out, it is as high as its page, up to 320. |
| `pieces[].icon` | string |  | `^[a-z0-9-]{1,24}$` | A name from the app's icon set. |
| `pieces[].id` | string | yes | `^[a-z][a-z0-9-]{0,31}$` |  |
| `pieces[].kind` | one of the values | yes | `key`, `menu`, `mark`, `section`, `provider` | key: a key with a title and an icon. menu: an entry of the row's or panel's menu. mark: a lamp, a short text, or both, that the background page reports (piece.state). section: a titled frame inside the panel. provider: a key of a composer that opens a panel to pick something, which comes back as a chip of context. |
| `pieces[].open` | string |  | `^[a-z][a-z0-9-]{0,31}$` | A panel or chat of this extension to open, which hears opened with the slot's context. With kind provider: the panel to pick in. |
| `pieces[].page` | string |  | `^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*\.html$`; at most 200 characters | With kind section: an HTML file inside the folder. |
| `pieces[].slot` | one of the values | yes | `app.header`, `runs.row`, `run.header`, `run.sections`, `task.row`, `task.actions`, `needs-you.item`, `finding.row`, `project.row`, `project.sections`, `diff.toolbar`, `composer` | Where it shows. |
| `pieces[].state` | boolean |  |  | With kind key, menu or section: the background page says for each row, run or project whether it shows, whether a key can be pressed and what it says (piece.state). It shows once the page has answered. |
| `pieces[].title` | string | yes | not empty; at most 40 characters |  |
| `pieces[].when` | object |  | at most 8 | Fields of the slot's context and the values they must equal for the piece to show. |
| `background` | string |  | `^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*\.html$`; at most 200 characters | One hidden page, for watching and notifications. |
| `settings` | object |  | at most 32 | A flat form the app draws in Settings. |
| `settings.{name}` | object |  |  |  |
| `settings.{name}.default` | string or number or boolean |  |  |  |
| `settings.{name}.help` | string |  | at most 200 characters |  |
| `settings.{name}.max` | number |  |  |  |
| `settings.{name}.min` | number |  |  |  |
| `settings.{name}.options` | list of string |  | at most 32 |  |
| `settings.{name}.title` | string | yes | not empty; at most 80 characters |  |
| `settings.{name}.type` | one of the values | yes | `text`, `number`, `choice`, `switch` |  |
| `permissions` | object |  |  | Everything not listed is refused. |
| `permissions.controls` | list of string |  | each `^(control\.[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*\|handoff\.note)$`; at most 16 | With runs: "control", forge's control commands the extension may ask for; each goes through the app's confirm dialog. |
| `permissions.files` | object |  |  | Kinds of files it opens wherever the picked project keeps them, such as svg: files.* takes them under the folder ".". What git ignores is not listed. |
| `permissions.files.read` | list |  | each `svg`, `png`, `jpg`, `jpeg`, `webp`, `gif`, `avif`, `ico`, `glb`, `gltf`, `bin`, `obj`, `mtl`, `mp3`, `ogg`, `wav`, `m4a`, `vtt`, `srt`, `mp4`, `webm`, `csv`, `pdf`, `woff2`, `woff`, `ttf`, `otf`, `md`, `txt`, `css`, `scss`, `sass`, `less`, `tokens` | Kinds it reads. The stylesheets, css, scss, sass and less, and tokens, which are the token files by their names (*.tokens, *.tokens.json, tokens.json, theme.json, *.resolver.json, tailwind.config.*), are what a program is built from: files.read gives their text, they have no address, and one that git ignores is refused. |
| `permissions.files.write` | list |  | each `svg`, `png`, `jpg`, `jpeg`, `webp`, `gif`, `avif`, `ico`, `glb`, `gltf`, `obj`, `mp3`, `ogg`, `wav`, `m4a`, `vtt`, `srt`, `mp4`, `webm`, `csv`, `pdf`, `woff2`, `woff`, `ttf`, `otf` | Kinds it reads and changes. An .svg it writes brings no script. |
| `permissions.folders` | list of string |  | each `^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$`; at most 16 | Folders of the picked project, relative to its root. |
| `permissions.hosts` | list of string |  | each `^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`; at most 32 |  |
| `permissions.notify` | boolean |  |  |  |
| `permissions.programs` | list of string |  | each `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`; at most 16 |  |
| `permissions.projects` | one of the values |  | `read` | Also the projects that are not picked: "read" lists them all (projects.list), and has forge.for(project) read in any of them: its actions that change nothing, the folders and the kinds of files listed here, and what it stored for that project. It changes nothing there. |
| `permissions.runs` | one of the values |  | `true`, `false`, `read`, `control` | Forge's runs, the picked project, the selection and the run events: true or "read" to read them, "control" to also ask for the commands listed in controls. |
| `permissions.terminal` | boolean |  |  |  |
| `capabilities` | list |  | each `wasm`, `workers`, `threads`, `fullscreen`, `pointer-lock`, `clipboard`, `large-files`, `own-files`, `sound`; at most 9 | What its frames may use beyond drawing. WebGL, canvas and WebGPU need nothing. wasm compiles WebAssembly; workers starts background threads from its own files (forge.worker); threads lets them share memory, which WebAssembly on several cores of the processor needs, in Chrome and Edge; fullscreen and pointer-lock let a view take the screen or hold the pointer; clipboard lets a page write to it on a click or key, and has the app's own Paste in its menus, which gives the text: no page reads the clipboard by itself; large-files lifts the 2 MB limit of files.* to 512 MB; own-files keeps up to 2 GB of files of its own on this computer, no project's, in the folder ~own of files.*; sound lets a page be heard with no click in it, also the background page. |
| `actions` | object |  | at most 64 | The commands the extension may run, as fixed argument lists. Nothing else runs. |
| `actions.{name}` | object |  |  |  |
| `actions.{name}.changes` | boolean |  |  | It changes something: it goes through the app's confirm dialog, and read-only mode refuses it. The check knows the commands of git, gh, glab and openspec that change something (gh api with a method other than GET, or with fields, counts; so does gh api graphql, unless its query is written out in run and holds no field) and refuses such an action without it; for other programs the app takes this word for it, and the consent card says so. |
| `actions.{name}.cwd` | one of the values |  | `project`, `none` |  |
| `actions.{name}.destructive` | boolean |  |  |  |
| `actions.{name}.fields` | object |  | at most 16 |  |
| `actions.{name}.fields.{name}` | object |  |  |  |
| `actions.{name}.fields.{name}.pattern` | string |  | at most 256 characters |  |
| `actions.{name}.fields.{name}.title` | string |  | at most 80 characters |  |
| `actions.{name}.run` | list of string | yes | at most 64 | run[0] is a bare program name listed in permissions.programs; {name} is filled from a field. Braces with a space inside stay as they are, for a GraphQL query. |
| `actions.{name}.stdin` | string |  | `^[a-z][a-z0-9_]{0,31}$` | A field piped in as text, 64 KB at most. |
| `actions.{name}.timeout` | integer |  | from 1; up to 600 | Seconds. |
| `actions.{name}.title` | string | yes | not empty; at most 80 characters |  |
| `tools` | object |  | at most 96 | Tools an AI may call from a harness session or from the extension's own chat (forge dash mcp, forge dash ext call). A tool runs one of the extension's actions under the same permissions, and one that changes something asks the user first, in the app; or, with handler page, the extension's background page answers it, on the document it keeps. |
| `tools.{name}` | object |  |  |  |
| `tools.{name}.action` | string |  | `^[a-z][a-z0-9-]{0,31}$` | An action of this extension. |
| `tools.{name}.changes` | one of the values |  | `document` | With handler page: "document" when it changes the extension's own document, which is its declared folders and its store. It runs without a dialog, is one undo step, and read-only mode refuses it. Left out for a tool that only reads. |
| `tools.{name}.description` | string | yes | not empty; at most 2048 characters | What it does and when to use it, for the AI. |
| `tools.{name}.fields` | object |  | at most 16 | What each of the action's fields means, for the AI. |
| `tools.{name}.handler` | one of the values |  | `page` | page: the extension's background page answers the call (forge.tools.handle). |
| `tools.{name}.input` | object |  | at most 16 | With handler page: what the tool takes, as a JSON Schema of type object (type, properties, required, items, enum, const, pattern, the limits, description and default). The app checks each call against it. |
| `tools.{name}.timeout` | integer |  | from 1; up to 600 | With handler page: seconds, 120 when left out. |
| `tools.{name}.title` | string |  | not empty; at most 80 characters | Its name for people, as the app shows it. |
| `agents` | object |  | at most 8 | The agents of its chats: a Markdown file of instructions, and skills from the extension's folder that load for that chat only. |
| `agents.{name}` | object |  |  |  |
| `agents.{name}.about` | string |  | at most 200 characters | What it is good at, in a sentence. |
| `agents.{name}.file` | string | yes | `^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*\.md$`; at most 200 characters | Its instructions, a Markdown file. |
| `agents.{name}.skills` | list of string |  | each `^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$`; at most 12 | Skill folders of the extension. |
| `agents.{name}.title` | string | yes | not empty; at most 40 characters |  |
| `chats` | list |  | at most 4 | Its own chats: the app's chat panel, with the AI the user picks, run as one of its agents and wired to its tools. Each is a panel of the extension, under its own id. The AI reads the project and changes nothing there but through the tools. |
| `chats[]` | object |  |  |  |
| `chats[].agent` | string | yes | `^[a-z][a-z0-9-]{0,31}$` | One of its agents. |
| `chats[].hello` | string |  | at most 300 characters | What an empty chat says it is for. |
| `chats[].hint` | string |  | not empty; at most 120 characters | What the empty composer asks for once it is picked: Say what to draw: a screen, a flow. |
| `chats[].icon` | string |  | `^[a-z0-9-]{1,24}$` | A name from the app's icon set. |
| `chats[].id` | string | yes | `^[a-z][a-z0-9-]{0,31}$` | A panel's id: no panel of the extension may have it too. |
| `chats[].start` | string |  | not empty; at most 32 characters | What one would pick it for on Home, in a few words: Draw a screen. Its title when left out. |
| `chats[].starters` | list of string |  | at most 6 | First messages to pick from. |
| `chats[].title` | string | yes | not empty; at most 40 characters |  |
| `chats[].tools` | list of string |  | each `^[a-z][a-z0-9_]{0,31}$`; at most 96 | The tools the chat's AI may call; all of them when left out. |
| `secrets` | object |  | at most 8 | Named secrets: the header each fills, and where it may go: hosts, or a program of local. A secret never reaches a frame. |
| `secrets.{name}` | object |  |  |  |
| `secrets.{name}.header` | string | yes | `^[A-Za-z][A-Za-z0-9-]{0,63}$` |  |
| `secrets.{name}.hosts` | list of string |  | each `^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`; at most 8 | Hosts of permissions.hosts that net.fetch may send it to. |
| `secrets.{name}.local` | string |  | `^[a-z][a-z0-9-]{0,31}$` | In place of hosts: the program of local it goes to, with each call, by the program's id. |
| `secrets.{name}.prefix` | string |  | at most 32 characters | Text before the secret in the header, such as 'Bearer '. |
| `secrets.{name}.title` | string | yes | not empty; at most 80 characters |  |
| `on` | list |  | at most 16 | Triggers: what to do when a run event happens. The app fires them with no frame open; an action that changes something only offers itself in the bell. |
| `on[]` | object |  |  |  |
| `on[].act` | string | yes | `^[a-z][a-z0-9-]{0,31}$` | An action of this extension. |
| `on[].event` | one of the values | yes | `plan.ready`, `task.status`, `task.needs_you`, `task.failed`, `run.verification`, `run.review`, `run.ended` |  |
| `on[].fields` | object |  | at most 16 | The action's fields: literals, or {event.&lt;name>} from the event. |
| `on[].title` | string | yes | not empty; at most 80 characters | What the bell says when it offers the action. |
| `on[].when` | object |  | at most 8 | Event fields and the values they must equal. |
| `skills` | list of string |  | each `^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$`; at most 8 | Skill folders, offered for install through forge's skills commands. |
| `planning` | list of string |  | each `^[a-z][a-z0-9_]{0,31}$`; at most 8 | Tools that forge calls by itself while a run is talked over, to answer a small question: ones that only read, a few of them. |
| `tasks` | list of string |  | each `^[a-z][a-z0-9_]{0,31}$`; at most 64 | Tools that the agent of a run's task gets, when the plan has the task use this extension: ones that the background page answers, which need nobody's yes. Left out, it gets all of those but `show`, `selection`, `ask` and `tell`. |
| `models` | list |  | at most 8 | Models it runs on the user's computer, in its own frame: the files are data, fetched by the app after a click or shipped in the folder, checked against their hash and served to this extension only. |
| `models[]` | object |  |  |  |
| `models[].about` | string |  | at most 300 characters | What it does, in a sentence. |
| `models[].files` | list | yes | at most 64 | Its files. One with only a path ships in the extension's folder; one with url, sha256 and size is fetched by the app into its model store. |
| `models[].files[]` | object |  |  |  |
| `models[].files[].path` | string | yes | `^[A-Za-z0-9_-][A-Za-z0-9._-]*(/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$`; at most 200 characters | Its path under ~models/&lt;model>/. |
| `models[].files[].sha256` | string |  | `^[0-9a-f]{64}$` |  |
| `models[].files[].size` | integer |  | from 1; up to 8.589934592e+09 | Bytes. |
| `models[].files[].url` | string |  | `^https://[^\s]+$`; at most 1000 characters | Where it is fetched from: https, a public address. |
| `models[].home` | string |  | `^https://[^\s]+$`; at most 300 characters | The page about it, over https. |
| `models[].id` | string | yes | `^[a-z][a-z0-9-]{0,31}$` |  |
| `models[].license` | string | yes | not empty; at most 80 characters | Its licence, as an SPDX name where there is one. |
| `models[].memory` | integer |  | from 1; up to 262144 | The graphics or main memory it takes, in megabytes, for the card. |
| `models[].needs` | list |  | each `gpu`; at most 1 | gpu: it runs only where the frame can use the graphics card (WebGPU). |
| `models[].title` | string | yes | not empty; at most 60 characters |  |
| `local` | list |  | at most 8 | Programs the user already runs on this computer, such as Ollama, that its pages may talk to with forge.local(id). The app makes each call itself, and only the calls listed here. |
| `local[]` | object |  |  |  |
| `local[].about` | string |  | at most 300 characters | What the extension uses it for, in a sentence. |
| `local[].calls` | list | yes | at most 32 | Each call it may make. A * may end a path and stands for the rest of it. |
| `local[].calls[]` | object |  |  |  |
| `local[].calls[].changes` | boolean |  |  | It changes something in the program or on the disk, such as fetching or deleting a model: the app asks the user each time. |
| `local[].calls[].method` | one of the values | yes | `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` |  |
| `local[].calls[].path` | string | yes | `^/[^\s?#]*$`; at most 200 characters |  |
| `local[].calls[].stream` | boolean |  |  | Its answer may be taken as it comes, line by line or event by event. |
| `local[].calls[].title` | string |  | not empty; at most 80 characters | What it does, in a few words, for the card and the dialog. |
| `local[].id` | string | yes | `^[a-z][a-z0-9-]{0,31}$` |  |
| `local[].optional` | boolean |  |  | The extension is useful without it. |
| `local[].port` | integer | yes | from 1024; up to 65535 | The port it listens on where nobody changed it. The user can give the app another. |
| `local[].probe` | object | yes |  | How the app tells the program: a GET of path answers a JSON object with the name has in it. The app asks before the first call, and sends nothing to a program that answers otherwise. |
| `local[].probe.has` | string | yes | not empty; at most 64 characters |  |
| `local[].probe.path` | string | yes | `^/[^\s?#]*$`; at most 200 characters |  |
| `local[].title` | string | yes | not empty; at most 40 characters | The program's name, as the user knows it. |

### The slots

Where a piece may show, the kinds each place takes, and the context it gives: what `when` tests, what `{context.<name>}` fills in an action's field, and what the extension's pages are given. Every value is a text, empty when the place has none. 

- `project`: the project's root folder. `run`: a run's key, and `task`: a task's id, as `runs.list` and `runs.get` give them, or the path of a part of one that was split: `cart/cart-code`.
- `status`: of a run, `running`, `needs-you`, `planned`, `failed`, `finished` or `stopped`; of a task, forge's word for it, such as `RUNNING` or `MERGED`, `SPLITTING` while a planner reads it to split it, and `AWAITING` while it waits for the work of another task; of an item in Needs you, `NEEDS_INPUT`, `NEEDS_DECISION`, `EXTERNAL` or `APPROVAL` (a plan, which has no task); of a finding, `open`, `to-file`, `filed`, `fixed`, `dismissed` and the like.
- `branch`: the branch a run's work lands on (`forge/<run id>-integration`). `base`: the branch the repository was on when the run started.
- `finding`: a finding's fingerprint. `file`: where a finding is, as `path:line`, or the file a diff shows.

| Slot | Where it is | Takes | Gives |
|---|---|---|---|
| `app.header` | The page header, beside the search | key | `project` |
| `runs.row` | A run's row in Runs | key, menu, mark | `project`, `run`, `status`, `branch`, `base`, `goal` |
| `run.header` | The strip at the top of a run's page | key, menu, mark | `project`, `run`, `status`, `branch`, `base`, `goal` |
| `run.sections` | The selected run's panel, below its own sections | section | `project`, `run`, `status`, `branch`, `base`, `goal` |
| `task.row` | A task's row in Tasks | key, menu, mark | `project`, `run`, `task`, `status` |
| `task.actions` | The Task controls panel | key | `project`, `run`, `task`, `status` |
| `needs-you.item` | An item in Needs you | key, menu | `project`, `run`, `task`, `status` |
| `finding.row` | A finding in Findings | key, menu, mark | `project`, `finding`, `title`, `severity`, `file`, `status` |
| `project.row` | A project in Projects | key, menu, mark | `project` |
| `project.sections` | A project's page, below its own sections | section | `project` |
| `diff.toolbar` | The toolbar of a diff | key, menu | `project`, `run`, `task`, `file` |
| `composer` | The composers of New run and of chats | provider | `project` |

### The bridge's methods

`forge.call(method, params)` in the kit, or the kit's helpers. "After a click" means the user's own click or key in the frame just before: a page that was just opened has the keyboard, but nobody has clicked in it yet. What they pick of yours in the app counts too: an entry of your menu, your key in the header, your command, and their yes to a question that you asked after a click.

| Method | Permission | Answered by | What it does |
|---|---|---|---|
| `hello` | none | the page | The contract version, the extension and panel, the theme, the granted permissions, the settings and the app's keys; the project, as project.get answers it, and the picked run when runs is granted |
| `runs.list` | runs | the page | Forge's runs, as the app's own panels read them, but for the chat that started one, which is the person's own. One is of the project whose root is its repo_root, or its repo where it has none: repo alone is the folder it was started in. One that works in several repositories names them in repos and is told as the page's project has it: repo_root, repo, repo_branch and landed are then of its repository there |
| `runs.get` | runs | the page | One run with its tasks: {run}. The parts of a task that was split are in its decomposition.tasks. Wherever else a task is named, a part is by its path: cart/cart-code. One in several repositories is told as in runs.list, integration too; repo of a task is the name of the one that it works in |
| `runs.pictures` | runs | the page | The pages that forge took pictures of in a run: {run}. Answers {pictures: [{id, name, route, width, wide, state, about, notes, before}]}, the newest look at each page: wide is its width in CSS pixels, null where it is not known, notes what stood out on it, and before says that there is one from before the run too. An id stays the same while the run goes on, and in another run with the same pages |
| `runs.picture` | runs | the page | One of those pictures: {run, id}, and {before: true} for how the page was before the run. Answers {type, data}, an ArrayBuffer |
| `runs.follow` | runs | the page | runs.changed for the list, or for one run with {run}; {on: false} stops it |
| `project.get` | runs | the page | The picked project, or for a tab with a scope that of its page or run: {id, name, root}, with missing: true while its folder is not there; null when there is none. A page that asks while it is missing has the app look again: project.changed says when the folder is back |
| `projects.list` | projects | the page | All projects of the app, the picked one among them: {projects: [{id, name, root}]}, each with missing: true while its folder is not there. forge.for(project) reads in any of them, and changes nothing in one that is not picked |
| `selection.get` | runs | the page | The picked run and task |
| `selection.pick` | runs | the page | Picks a run, and a task in it, for the user who just did in the extension: {run, task} |
| `scope.get` | runs | the page | What a tab with a scope is about: {scope: 'project', project: {id, name, root}} on a project page, {scope: 'run', run} on a run page; {scope: null} for a panel without one |
| `runs.events` | runs | the app's server | The run events after a number, to catch up: {after, limit}; answers {events, last, gap}. Each event also comes unasked while the frame is open |
| `runs.control` | control | the app's server | Asks for one of forge's run controls that its controls list names: {kind, run, ...that command's fields}. The confirm dialog shows the forge line and the extension that asks; it answers {stdout, stderr, code} once it ended, or cancelled |
| `ui.open` | none | the page | Opens one of its own panels or chats, or an app panel, by id: {panel, context}; its own panel hears opened with the context. With {panel, document, title, context}, one of its own pages in a tab of its own, for one document, such as a file’s path: the page finds it in hello.document, and the tab that a document has comes to the front when it is asked for again; busy with 12 open. With tab: false besides it makes none: the document shows in the tab that it has, or else in the page itself, which hears opened with the context. With {extension, panel, context}, a page of another extension, or unavailable when that is not on. With {file}, the page of an extension that opens such a file (app.opens), or of the one named by with. Answers {opened}; or {offered}, with a notice whose key opens it, when the user’s last click or key was not in the extension: from the background page, a page they left, or a handler that answers an AI |
| `ui.openers` | none | the page | The other extensions that open a kind of file, for an entry such as Open in SVG Studio: {file}. With {extension, panel}, that extension when it is on and has the page. Answers {openers: [{id, title, icon}]}; ui.open takes an id as with |
| `ui.toast` | none | the page | A toast: {title, description, lamp}, cut at 200 and 400 characters. Three of an extension show or wait at a time, and the next takes the place of one of them. The same words once more are the same toast |
| `ui.status` | none | the page | The extension's status bar item: {text, lamp}; an empty text takes it away |
| `ui.notify` | notify | the app's server | A notification in the bell, told once per key: {key, title, meta, panel, context}. A press on it opens panel, one of the extension's own, in the project the call was about, and that page hears opened with the context (4 KB at most); without panel, the extension's first page |
| `ui.start_run` | none | the page | Opens Home with the goal of a run written in, in the frame's project: {goal, after, branch, commit}; the user sends it, and has an Undo for what they were writing there. Where the chat beside the page came from Forge, it goes back to that chat instead, with the goal in its composer, unless the goal says after or branch. after is the key of a run that the new one goes on from, once every task of that one is in. branch is the one that has what the goal is about: where it is not checked out, the app says that the run would not see it, with a key that switches to it. commit is the newest commit of that branch, else of the one that is checked out, as its server has it: while it is not on this computer, the app says so, with a key that brings the branch up to date. Offered where ui.open is |
| `ui.open_url` | none, after a click | the page | Opens an http or https address in the browser: {url} |
| `ui.copy` | none, after a click | the page | Copies text: {text} |
| `ui.menu` | none | the page | The app’s own menu, at a point of the frame the user just pressed in: {x, y, items: [{id, title, icon, keys, checked, disabled, danger, items} or {separator: true}]}. Answers {picked}: the id, or null when the user closed it. An entry {id, paste: true, disabled} is the app’s own Paste, for the capability clipboard: with its id comes text, what the clipboard holds |
| `ui.confirm` | none | the page | Asks the user in the app’s dialog: {title, text, confirm, cancel, danger}. Answers {confirmed}. After three noes in a row the extension’s questions are busy for a minute, or until the user presses something in its page |
| `ui.prompt` | none | the page | Asks for a line of text in the app’s dialog: {title, text, label, value, placeholder, confirm}. Answers {value}, null when the user cancelled |
| `ui.save` | none, after a click | the page | Saves a file among the user’s downloads, 256 MB at most: {name, text} or {name, data} (an ArrayBuffer, a typed array or a Blob). Answers {path}, the file’s place when the app knows it |
| `ui.key` | none | the page | Hands a key the frame did not use to the app, so the workbench keys work from it: {key, code, ctrl, alt, shift, meta, repeat}. A Tab past the last control (Shift+Tab before the first) goes on through the app |
| `panel.set` | none | the page | This panel's own tab: {title, dirty, badge}. dirty marks work not saved yet, badge is a short count; null gives one back to the manifest. On an app's main panel the title joins the page's, after the extension's name. home: true makes a key of that name, for there is something to go back to, such as all documents: a press is told as panel.action with the id home. document is another one that the page shows by now, in the tab of a document |
| `panel.actions` | none | the page | The keys the app draws in the header of the page this panel is on: {actions: [{id, title, icon, label, on, disabled, primary, menu: [items as ui.menu's]}]}, 8 at most, in place of the last ones; a press comes back as panel.action |
| `commands.set` | none | the page | What the command palette offers of this frame while it is open: {commands: [{id, title}]}, 40 at most, in place of the last ones; a pick comes back as command.run |
| `bus.send` | none | the page | Tells the extension's other open frames something at once, in every window of the app: {topic, data, here}, 300,000 characters of JSON at most; with here: true only in this window, where data may hold a Blob. They hear bus.message |
| `state.get` | none | the page | This panel's own small state, kept with the layout |
| `state.set` | none | the page | Keeps this panel's state: {state}, 64 KB at most |
| `store.get` | none | the app's server | A stored value: {key, scope}; scope global (the default) or project. Answers {found, value, version} |
| `store.set` | none | the app's server | Stores a value: {key, value, scope}; 5 MB in all. The extension’s other frames hear store.changed. With the version that store.get answered it is refused as changed once another page wrote the value: store.update of the kit does both |
| `store.remove` | none | the app's server | Removes a stored value: {key, scope} |
| `store.keys` | none | the app's server | The stored keys: {scope, prefix} |
| `settings.get` | none | the app's server | The extension's settings, as the user set them or by default |
| `act` | programs | the app's server | Runs a declared action: {name, fields}. A read answers {stdout, stderr, code} at once; a change asks the user in the confirm dialog first and answers the same once it ended, or cancelled. 4 MB of output at most: past it the program is stopped, and truncated is true. Output that is no text, a picture for one, comes with base64: true: data then holds it in base64, 16 MB of it at most, and stdout is empty. In the kit that is act(name, fields, { base64: true }), for a read only |
| `net.fetch` | hosts | the app's server | A request to a listed host, over https: {url, method, headers, body, secret}. GET and HEAD answer at once; any other method asks the user in the app’s dialog first. A secret fills its header and never comes back. Answers {status, url, headers, body, base64}, a body of 4 MB at most: text, or base64 with base64: true |
| `secrets.status` | secrets | the app's server | Which of its secrets the user typed in: answers {set: [names]} |
| `local.status` | local | the page | Whether a program of the manifest's local runs on this computer: {program}. Answers {program, title, port, state, said, problem}: state is running, missing, locked (it wants a key) or off (the user switched it off), said what its probe has under its name, such as a version. local.changed tells of each change after, looked for every few seconds while the page shows |
| `local.fetch` | local | the page | Makes one of the calls that the manifest's local lists: {program, method, path, query, headers, body}, where body is text or bytes, 16 MB at most. Answers {status, headers, body}, the body an ArrayBuffer of 64 MB at most, whatever the status is. A call marked changes asks the user in the app's dialog first. forge.local(id) has it as fetch and json |
| `local.stream` | local | the page | As local.fetch, for a call marked stream, and its answer is taken as it comes: local.answer has the status and the headers, then each line, event or piece is a local.part, and the call answers once all of it came. cancel ends it. forge.local(id).stream has it as a loop |
| `secrets.ask` | secrets, after a click | the page | Opens the app’s dialog where the user types a secret in: {name}; answers {set} |
| `files.list` | folders | the app's server | A declared folder's files, in the picked project: {folder, path, deep}. Answers {entries: [{path, dir, size, modified, href}], truncated}; 2,000 entries at most; href loads the file in a frame. With the folder '.', the files of the kinds in permissions.files, wherever the project keeps them: files only, those git ignores left out; kinds, such as ['svg'], lists only those, and after, a path, only what comes after it, to go on where a listing was truncated. With late: true too, looking through the project took too long, and files that git does not have yet can be missing. The folder '~own', here and in every files.* method, holds the files the extension keeps for itself on this computer, with the capability own-files: no project is needed, and they are 2 GB in all at most |
| `files.read` | folders | the app's server | Reads a file of a declared folder, or of its kinds in the folder ".": {folder, path}. Answers {path, size, modified, version, href, text} or data (base64) for one that is not text; 2 MB at most |
| `files.write` | folders | the app's server | Writes a file of a declared folder, making its folders: {folder, path, text} or data (base64). No dot files, only the file types the app serves, 2 MB at most; refused in read-only mode. In the folder ".", only the kinds of permissions.files.write, and an .svg that brings a script is refused. With the version that files.read answered, or "" for a new file, it is refused as changed once somebody else wrote the file: files.update of the kit does both |
| `files.put` | folders | the page | Writes a file from bytes as they are: {folder, path, data}, data an ArrayBuffer, a typed array or a Blob. As files.write, and 512 MB at most with the capability large-files |
| `files.move` | folders | the app's server | Gives a file, or a folder of files the extension may write, another path in the same folder: {folder, path, to}. It never writes over a file; folders it leaves empty go |
| `files.remove` | folders | the app's server | Moves a file, or a folder of files the extension may write, to the extension's trash: {folder, path}. Answers {trash}, which files.restore takes. With gone: true one of its own files is deleted instead, for good |
| `files.restore` | folders | the app's server | Puts back what files.remove took: {folder, path, trash} |
| `files.watch` | folders | the app's server | files.changed when a file of a declared folder comes, changes or goes: {folder}; "." for the files of its kinds, which a very large project tells of after ten seconds or so, and "~own" for its own files |
| `terminal.open` | terminal, after a click | the page | Opens a terminal in the picked project (else the home folder) with one line typed in and not run: {line, title}; the user presses Enter. Answers {id} |
| `models.list` | none | the page | The models of the manifest, with what of each is here: {models: [{id, title, about, license, home, hosts, files, state, have, size, rate, problem, url}], memory}. memory is how many GB the computer has, where the app knows it; hosts are where it comes from, files its paths; state is missing, waiting, getting, paused, ready or failed; url is the folder its files load from (fetch, with ranges) once it is ready |
| `models.get` | none | the page | Asks the user, in the app’s dialog, to let the app fetch a model: {model}. Answers {state}; models.changed tells how it goes on. One that was paused or failed goes on without asking again |
| `models.pause` | none | the page | Stops a model's download and keeps what came: {model} |
| `jobs.start` | none | the page | Says that something long runs in this frame, such as a model at work: {title, text}. The status bar shows it with a Stop key; one runs at a time in the app, and another answers busy. Answers {id} |
| `jobs.progress` | none | the page | How far it is: {id, done, text}; done from 0 to 1, left out when it is not known |
| `jobs.end` | none | the page | It ended: {id} |
| `sound.play` | none | the page | With the capability sound: the app’s own page plays a sound once, for a page nobody sees, which Safari never lets be heard. {data} is a WAV, Ogg or MP3 file as an ArrayBuffer, a typed array or a Blob, 32 MB at most. Answers {id, seconds} when it begins, or {refused: true} as long as nobody has pressed anything in the app |
| `sound.stop` | none | the page | Stops one: {id} |
| `chat.open` | none | the page | Opens one of the extension's chats beside the page, with words in its composer for the user to send, if given: {chat, text, talk}. They have an Undo for what they were writing there. With talk it turns to that one of the talks in it: its key, or null for a new one. Offered where ui.open is, but only a panel may ask |
| `chat.send` | none, after a click | the page | Sends the user's words, typed in the frame, to one of the extension's chats, and opens it: {chat, text, talk}, talk as in chat.open. The chat's context goes with them; while its agent still answers, they wait in its composer. With behind: true the chat stays where it is, and comes only where they cannot go out |
| `chat.context` | none | the page | What one of its chats is about now, such as what is selected, as chips on the composer that go with each message: {chat, items: [{id, title, icon, text, image}]}, 8 at most, 8,000 characters in all, 4 with an image (a Blob); in place of the last ones. talk is the key of the talk that belongs to what the page shows, null for none yet: the chat turns to it when the page names another than before. asks is what the agent waits for, each with answers to press at the end of its talk: [{talk, title, text, options: [{title, text}]}], 16 at most with 8 options each; a press sends the title of the question with that of the answer. Answers {running, talks}, the keys of the talks that are being answered, and chat.changed tells when the agent starts and ends |
| `pieces.changed` | none | the page | What the extension's marks, keys and menu entries in the app's own panels say has changed: the app asks piece.state again for the rows it shows. {piece} names one; without it, all of them |
| `pieces.pick` | none | the page | In a panel a composer opened to pick something in (hello.piece.kind is provider): what the user picked, as chips on that composer that go with the next message: {items: [{id, title, icon, text, image}]}, as chat.context takes them. It closes the panel |
| `pieces.resize` | none | the page | In a section: how high its page is, in its pixels: {height, busy}; the section follows, up to 320, and gets smaller once the pointer has left the sections. With busy the page still waits for what it shows, and the section keeps the room that it had the last time; a height of 0 with it: there is nothing in the page yet, and the app says that it loads. The kit says it by itself when the manifest gives the section no height, and is busy while the page opens, asks for its files or the runs, or has something with aria-busy |

### The bridge's events

| Event | Permission | What it carries |
|---|---|---|
| `theme.changed` | none | The theme again, after the user changed it or the system went dark or light. The kit sends the same one once more when the window comes to a screen with other dots |
| `keys.changed` | none | The app's keys, after an extension with keys of its own came or went: {keys}, each {code, letter, ctrl, alt, shift}, as hello.keys. The kit hands the app these, and leaves every other to the browser |
| `openers.changed` | none | Another extension was turned on or off, or one of its pages came or went: ask ui.openers again |
| `visible.changed` | none | The panel was shown or hidden: {visible} |
| `page.left` | none | Nobody sees the page any more: its panel was closed, or another page of the app came in its place. It lives on until it has written what the person did last, a few seconds at most, and can only call files.*, store.* and ui.toast. The kit does what that takes: it leaves the field in use, and waits for what was typed. So this is for what has to stop, such as a sound |
| `focus.entered` | none | Tab brought the focus into the frame: {from: 'start' \| 'end'}; the kit puts it on the page's first or last control |
| `press.passed` | none | The browser gave the app a press that was in the frame, or its way down, as it may while another frame comes or changes its size: {type, button, times, x, y, ctrl, alt, shift, meta}, type mousedown, click, dblclick or contextmenu, x and y as shares of its width and height. The kit does the press there |
| `runs.changed` | runs | The run list, or the run followed: {runs} or {run, detail} |
| `project.changed` | runs | Another project, as project.get answers it |
| `selection.changed` | runs | The picked run and task |
| `scope.changed` | runs | The project or run a tab with a scope is about, when the page shows another |
| `settings.changed` | none | The settings, after the user changed them |
| `store.changed` | none | Another frame of the same extension stored or removed a value: {key, scope} |
| `files.changed` | folders | Files of a watched folder came, changed or went: {folder, paths}. For "~own", no path at all says that the user deleted every one of them |
| `opened` | none | Something opened this panel with a context: {context, from}; from is the piece's id, file for a file, bell for a notification, command for a command of the manifest, or the panel that called ui.open, written &lt;extension>/&lt;panel> when it is another extension's: take its words as you would a stranger's |
| `context.changed` | none | In a section: what it is about now, when the panel it is in shows another run or project, or the run's status changed: {context}, as hello.context. A page that does not listen to it is loaded again |
| `panel.action` | none | A key of panel.actions was pressed: {id, item, text}; item is the picked entry of its menu, text what an entry with paste gives |
| `action.ended` | none | An action of the extension that changes something ran, whoever asked for it: {action, fields, project, code, tool, trigger}. project is the root of the project it ran for; tool names the extension's tool an AI called, trigger the run event whose offer the user took. The page that asked hears it before its act answers. Show anew what it may have changed |
| `command.run` | none | The user picked one of the frame’s commands in the palette: {id} |
| `bus.message` | none | Another frame of the same extension sent something: {topic, data, from} |
| `local.changed` | local | A local program started, ended or was changed by the user: what local.status answers |
| `local.answer` | local | The program answers a local.stream: {call, status, headers}, call the id of the frame’s call |
| `local.part` | local | The next part of that answer: {call, text} for a line, with event and id for an event of a text/event-stream, or {call, bytes}, an ArrayBuffer, for anything that is not text |
| `models.changed` | none | A model started, came on, ended or went: {models}, as models.list |
| `jobs.stop` | none | The user pressed Stop on the job: {id} |
| `sound.over` | none | A sound of sound.play has ended, or was stopped: {id} |
| `chat.changed` | none | The agent of one of the extension's chats started or ended: {chat, talk, running, at, project}; talk is the key of the talk, at when it was, to the second, in ms, and project the root of the project it works in. One that works already as the page opens is told of too, and of a short answer, over before the app saw it, both come at once: the first then with the time at which something was last written there before |
| `plan.ready` | runs | A plan waits for its approval: data {run, goal, project, tasks}. Of a run in several repositories, project is that of the first, here and in every event of the run; in one of a task it is that of the repository the task works in |
| `task.status` | runs | The status of a task changed, or of a part of one: data {run, project, task, status, before} |
| `task.needs_you` | runs | A task, or a part of one, asks a question, needs a decision or waits on a person: data {run, project, task, which} |
| `task.failed` | runs | A task failed, or a part of one; forge may still retry it: data {run, project, task, status} |
| `run.verification` | runs | A run's verification failed: data {run, project, goal} |
| `run.review` | runs | A final review gave its verdict: data {run, project, verdict} |
| `run.ended` | runs | A run finished, ended with failures or stopped: data {run, project, goal, outcome, branch, base}; branch is the one its work lands on, missing when it has none of its own, and base the one the repository was on when it started |

### What the app asks of a page

Requests the app sends the background page over the same port. `forge.tools.handle` and `forge.pieces.handle` answer them.

| Request | What it asks |
|---|---|
| `page.find` | The user searches the page that has the keys, in the app’s own window, where no browser does. The kit answers it, and no page has to. {open: true} asks first whether the page has a search of its own: the kit gives it Ctrl F (Cmd F on a Mac) as a press, and a page that takes the key, with preventDefault, has opened its own, {own: true}. {words, to} looks for words and goes to a place that has them: here, next, before, first, last or none; answers {count, at, went, spot}. {over: true} ends it |
| `tool.call` | An AI calls one of the live tools (handler page): {tool, input, by, talk, changes}; by is who asks, talk the key of the talk that it asks in, when that is one of the extension’s chats. Answers a text, an object, or {content: [{type: "text", text} or {type: "image", data, mime}]}. The calls the handler makes with the call it was given work in the project the AI works in |
| `piece.state` | The app’s own panels show a mark of the extension, or a key, a menu entry or a section that has a state: {piece, rows: [the context of each row]}, 50 rows of one project at most. Answers {states: [{lamp, text, title, hidden, disabled} or null]}, one per row; null shows nothing there. The app keeps an answer for 30 seconds, or until pieces.changed. The calls the handler makes with the call it was given work in the rows’ project |

### The kit's elements

What a page writes once it imports `~kit/forge-kit.js`. An attribute stands in the HTML; a property (`el.items = […]`) and a method are for a script. An event's value is in `event.detail`.

| Element | What it is | Attributes | From a script | Events |
|---|---|---|---|---|
| `fd-lamp` | A state, with its word for a screen reader. Green is done, red failed, and amber beats: it is for what is at work now, and nothing else. Hollow red waits for a person, hollow amber is a remark or what stopped, off is still to come. | `decorative`: present where the words beside it say the same: a screen reader passes it by; `label`: the word a screen reader says (default: the state's word); `state`: off, green, amber, red, hollow-green, hollow-amber, hollow-red or route |  |  |
| `fd-strip` | A run's tasks as a row of blocks, with their count for a screen reader. | `label`: what a screen reader says (default: the count and the states); `states`: the lamps' states, separated by spaces or commas |  |  |
| `fd-plate` | The engraved name plate a panel's heading wears. |  |  |  |
| `fd-readout` | A value that stands alone, with its label and unit. | `label`: what the value is; `unit`: its unit; `value`: the value |  |  |
| `fd-badge` | A small mark beside a title. | `variant`: warn for a warning; none for a plain mark |  |  |
| `fd-button` | A button (a real &lt;button> inside). One primary button per panel. | `disabled`: present when it cannot be pressed; `label`: its accessible name when its text is only an icon; `pressed`: true or false, for a button that stays down; `size`: small; `type`: submit inside a form; button otherwise; `variant`: primary, ghost or danger; none for the plain key | `disabled`: true or false |  |
| `fd-field` | A labelled field around one input, select or textarea, with help and an error tied to it. | `error`: what is wrong with the value; `help`: a line under it; `label`: the field's label |  |  |
| `fd-toolbar` | A row of controls at a panel's top; a &lt;span class="fd-spacer">&lt;/span> pushes the rest to the end. |  |  |  |
| `fd-tabs` | Tabs over the sections inside it, each named by data-tab; arrow keys move between them. | `label`: the tab list's accessible name |  | `change`: detail {index, tab}: another tab was chosen |
| `fd-table` | A table of rows, set from script. | `label`: its caption | `columns`: [{key, title, mono}]; `rows`: [{&lt;key>: value, …}] |  |
| `fd-list` | A list to pick from, with a lamp and a line of meta per item; arrow keys move, Enter picks. | `label`: its accessible name | `current`: the picked item's id; `items`: [{id, title, meta, lamp}] | `select`: detail {id, item}: an item was picked |
| `fd-empty` | What a panel shows when it has nothing to show, and what to do about it. | `description`: what to do next; `heading`: the one line |  |  |
| `fd-log` | A log that follows its end and keeps its last 2,000 lines. |  | `append(...texts)`: add text, split into lines; `clear()`: empty it |  |
| `fd-diff` | A unified diff, with added, removed, hunk and file lines marked. |  | `text`: the diff |  |
| `fd-markdown` | Markdown as safe text: headings, lists in lists, tasks, tables, quotes, alerts, code with a copy key, notes, pictures and links, which open in the user's browser through the app. Never HTML of its own, no matter who wrote the text. | `comment`: present for a comment as on GitHub: a new line is a new line, and the tags people write there (details, img, table, kbd ...) are drawn; without it a tag is text; `tasks`: present when the boxes of a task list can be ticked | `link`: (address) => an address that is not whole, made whole, or null; `picture`: (address) => where a picture of another host is loaded from, such as a blob: address of what forge.net.fetch answered, or a promise of it; null shows a link; `reference`: ({kind, login, number, repo, sha, address}) => {href, title, text, ref} for what @ada (person), #12 (issue), a commit's number or a bare address stands for, or null for plain words; `text`: the markdown; set the rest first | `picture`: detail {address, src, alt}: a picture was pressed; `reference`: detail: what was pressed, as reference named it, with its href; preventDefault() keeps the browser from opening it. The middle button, Ctrl and ⌘ open it there without asking; `task`: detail {line, on, text}: a box was pressed, and the text with it changed; the box changes when the page sets text |
| `fd-icon` | An icon of the kit (icons.js, about 400 of them) in the text colour. The manifest names icons from the same set. | `name`: the icon, such as layers, pencil, git-branch; `size`: its size in pixels (default 16) |  |  |
| `fd-number` | A number field as design tools have it: type a number or a sum (24*2), step with the arrows (Shift for 10, Alt for a tenth), or drag its label. | `clearable`: present when it may be empty (the value is then null); `digits`: decimals kept; `disabled`: present when it cannot be changed; `icon`: an icon in place of the label; `in`: the unit of length that it is in where unit does not show it; `label`: the letter or word before it, which drags; `max`: the most; `min`: the least; `placeholder`: shown when there is no value, such as Mixed; `step`: one step (default 1); `tip`: its accessible name and tooltip; `unit`: the unit shown after it; where it is one of length (m, cm, mm, in …) others may be typed: 30 cm is 0.3 in a field of metres; `units`: other units a value may be typed in, such as % rem: the value is then a text with its unit, 50%; `value`: the number; `words`: words it also takes, such as auto | `disabled`: true or false; `value`: the number, one of the words, a text with another unit, or null | `change`: detail {value}: once, when it is done; `input`: detail {value}: while it moves |
| `fd-slider` | A slider. | `disabled`: present when it cannot be changed; `label`: its accessible name; `max`: the most (100); `min`: the least (0); `step`: one step (1); `value`: the value | `disabled`: true or false; `value`: the value | `change`: detail {value}: once, when it is done; `input`: detail {value}: while it moves |
| `fd-switch` | A switch with its words beside it. | `bare`: present to leave the words out; `checked`: present when it is on; `disabled`: present when it cannot be changed; `label`: what it turns on | `disabled`: true or false; `value`: true or false | `change`: detail {value}: it was turned |
| `fd-select` | A small menu to pick one value from. | `disabled`: present when it cannot be changed; `label`: its accessible name; `placeholder`: shown when the value is none of the options (default Mixed); `value`: the picked value | `disabled`: true or false; `options`: [{value, title, group}]; `value`: the picked value | `change`: detail {value}: another was picked |
| `fd-segmented` | A few choices side by side, as words or icons; the arrow keys move between them. | `clearable`: present when a second press picks none (the value is then null); `disabled`: present when it cannot be changed; `label`: its accessible name; `value`: the picked value | `disabled`: true or false; `options`: [{value, title, icon, keys, note}], note being a count beside the title; `value`: the picked value, or null | `change`: detail {value}: another was picked |
| `fd-color` | A colour: a chip that opens a picker (shade, hue, opacity, the screen, the document's own colours) beside a field that takes any CSS colour, or a token by its name. | `clearable`: present when it may be empty; `disabled`: present when it cannot be changed; `label`: its accessible name; `placeholder`: shown when there is none (default None); Mixed says that several have not the same; `value`: a CSS colour, or var(--token) | `disabled`: true or false; `shows`: the colour a var(--token) stands for, by the function el.resolve; `swatches`: [{value, title, token, shows, group}]: the document's own colours, offered first; those with a token are listed with their names, and those with a group stand under it, such as the colours of the others beside the document; `value`: the colour, or null | `change`: detail {value, token}: once, when it is done; `input`: detail {value}: while it moves |
| `fd-ramp` | The colours of a gradient on a bar, for a page that imports ./~kit/ramp.js beside the kit: a stop is pulled along it, a press between two makes another, and the keys do the same. | `disabled`: present when it cannot be changed; `label`: its accessible name; `least`: how few stops may stay (2) | `at`: which of them is picked; `disabled`: true or false; `resolve`: what a stop's colour stands for, a var(--token) say: (color, stop) => a colour; `space`: how a browser mixes them, as CSS says it: in oklab; `stops`: [{at, color}], at from 0 to 1; whatever else one holds stays with it; `takeOut(i)`: takes a stop away: the one that is picked, unless another is named | `change`: detail {value, at}: the stops in their order, once, when it is done; those from before, and {back: true}, when Escape took it back; `input`: detail {value, at}: the stops, while one is pulled; `pick`: detail {value}: another stop was picked |
| `fd-search` | A search field: Escape empties it. | `label`: its accessible name (default the placeholder); `placeholder`: shown when it is empty; `value`: the text | `value`: the text | `change`: detail {value}: Enter; `input`: detail {value}: the text changed |
| `fd-progress` | How far something is. | `label`: what it is, for a screen reader; `value`: from 0 to 1; left out when it is not known |  |  |
| `fd-popover` | A small panel that opens beside a control and closes with Escape or a press outside. |  | `opened`: whether it shows; `close()`: closes it; `open(anchor, {side, align, gap})`: shows it at an element or at {x, y}; side is bottom, top, left or right | `close`: it closed |
| `fd-handle` | The bar between two panes: it sets a width as a variable (--left, --right) on their parent, by dragging or with the arrows; a double click puts the first size back. A page that keeps the size gives it back as value. | `axis`: y for panes above each other; `end`: present when the pane it sizes is after it; `for`: the variable without its dashes: left or right; `label`: its accessible name; `max`: the most (640); `min`: the least (120); `size`: the size it has at first | `value`: the size it has now | `change`: detail {value}: once, when it is done; `input`: detail {value}: while it moves |
| `fd-pane-key` | Puts a side pane of .fd-columns away and brings it back. As a child of &lt;main> it stands in the corner beside its pane. Where &lt;main> would get less than its room, the pane lies over it and is away until it is asked for, the left one first. | `closed`: present when the pane is away side by side; a page that keeps this sets it at the start; `for`: left or right; `keys`: the keys that do the same, for the tooltip; `label`: what it calls the pane (the left pane, the right pane); `room`: the least width that &lt;main> keeps, in pixels; without it a pane never lies over it | `open`: whether the pane shows; setting it tells nothing; `over`: whether it lies over &lt;main> now | `change`: detail {value}: a person showed or hid it |
| `fd-tree` | A tree of any length: layers, files, modules. Rows are given flat, in order, and only those in view are drawn. Arrows move and open, Enter opens, F2 renames, Shift and Ctrl or Cmd pick more. | `label`: its accessible name; `moves`: present when rows can be dragged; `renames`: present when a double click or F2 renames a row; `tall`: present when rows are high enough for pictures | `hovered`: the id of the row to mark as under the pointer; `rows`: [{id, depth, title, note, icon, lamp, tone, open, takes, dim, locked, pictures: [{id, src, title, on}], actions: [{id, icon, title, on}]}]; open is true or false on a row with rows below it; `selected`: the ids of the picked rows; `land(x, y)`: marks where something dragged over it from elsewhere would go, and answers {to, where} as move does; without a place the mark goes; `rename(id)`: starts to rename it; `show(id)`: scrolls to a row | `action`: detail {id, action}: one of its keys; `hover`: detail {id} or {id: null}; `menu`: detail {id, x, y}: for forge.menu({x, y}, …); `move`: detail {ids, to, where}: dropped before, after or into a row; `open`: detail {id}: Enter or a double click; `picture`: detail {id, picture}: a press on one of its pictures, which picks the row as well; `rename`: detail {id, title}; `select`: detail {id, add, range, from}: add with Ctrl or Cmd, range with Shift, which picks the rows between from and id; `toggle`: detail {id, all}: open or close it |

| On any element | What it does |
|---|---|
| `data-keys` | beside data-tip: the keys that do the same, separated by spaces: Ctrl Shift G, which a Mac shows as ⇧ ⌘ G |
| `data-tip` | on any element: its tooltip, left out where the element says the same in full. A plain title shows as one too |
| `data-tip-side` | top, bottom, left or right |
| `data-tip-within` | beside data-tip, on a row that names a control: the tip shows over the control in it as well |

### The kit's classes and modules

| Class | What it lays out |
|---|---|
| `.fd-app` | On the &lt;body>: the page fills its frame and only its panes scroll. For an extension that is an app of its own. |
| `.fd-bar` | A bar of tools along the top or the bottom; &lt;hr> is a line between groups, .fd-spacer pushes the rest to the end, .fd-middle sits in the middle. |
| `.fd-columns` | Panes side by side: &lt;aside class="fd-pane">, &lt;main>, &lt;aside class="fd-pane" data-side="right">, as wide as --left and --right, which an &lt;fd-handle> between them sets. |
| `.fd-pane` | A side pane. Inside it .fd-pane-head is the heading row, .fd-scroll the part that scrolls, .fd-section a titled part (a &lt;section> with an &lt;h3>, or a &lt;details> with a &lt;summary>). |
| `.fd-props` | Two columns of controls in a section; .fd-wide takes both. .fd-line is a row of controls, .fd-grow the one that takes the room. |
| `.fd-tool` | A square key with an icon, for a &lt;button>; aria-pressed="true" when it is on. .fd-tools is a group of them. |
| `.fd-key` | A key with words, for a &lt;button> written by a template; data-variant primary, ghost or danger, data-size small. |
| `.fd-input` | A field of its own, for an &lt;input>, a &lt;select> or a &lt;textarea> outside &lt;fd-field>; data-size small beside &lt;fd-select> and &lt;fd-number>. |
| `.fd-status` | The thin line of facts along the bottom. |
| `.fd-reading` | A line that says what is being read, such as a &lt;p>. It shows after a moment, with three blocks before it that light in turn. |
| `.fd-float` | A small panel over a canvas. |
| `.fd-words` | For a &lt;textarea>: as high as the words in it, from its rows up to its max-height. The kit measures it, so it is so in every browser. |
| `.fd-no-scrollbar` | On what scrolls: with no bar, for a row of tabs or a small bar of tools. |
| `.fd-card` | A thing in a gallery, often a &lt;button>; aria-pressed="true" (or aria-selected in a listbox) when it is picked. .fd-checker is the ground under a picture that lets something through. |

| Module | What it has |
|---|---|
| `~kit/forge-kit.js` | forge (the bridge), connect, applyTheme, ForgeError, dots() (how many dots of the screen a px of the page is: what a canvas needs to be sharp), and every element. Beside the bridge: forge.tools.handle(name, async (input, call) => answer) and forge.pieces.handle(id, async (rows) => states) on the background page, forge.menu(event, entries), forge.picture(canvas), forge.worker(path), forge.models.open(id), forge.models.device(). |
| `~kit/html.js` | lit-html: html, svg, render, nothing, noChange, repeat, classMap, styleMap, ifDefined, live, ref, createRef, keyed, guard, until. Templates that redraw only what changed; what they are given is text, never HTML. .value=${typing(value, of)} is for a field that is kept on @change: what somebody is typing stays while the page is drawn anew, for as long as the field is about the same thing (of); Enter keeps it, Escape takes it back. |
| `~kit/stage.js` | stage(view, world, options): a surface that pans and zooms, for a canvas, a map or a picture. Its place is where somebody is, to be kept, and back(place) goes there in a window of any size. With heavy: true a world that takes long to draw, such as a board of pages, moves as a picture of itself, and is drawn anew where it rests. |
| `~kit/ramp.js` | &lt;fd-ramp>, the colours of a gradient on a bar; colorAt(stops, at, shows): the colour a gradient has at a place. |
| `~kit/snap.js` | snap(box, others, reach): how far to move a box for it to line up with others, and the lines to show; spread(…): the same for even gaps; distances(box, other), union, inside, touch, middle. |
| `~kit/cursor.js` | sizing(side, degrees): the arrow over a side or a corner of a box that may be turned; turning(corner, degrees): the one for turning it there. |
| `~kit/history.js` | history(options): undo and redo with titles, one step after the other. |
| `~kit/css.js` | parse(text): a stylesheet as rules and declarations that know their place in it; setDecl, dropDecl, addRule, dropBlock: a change as the few characters it replaces, which apply(text, edits) does; inline(text) for a style attribute; weight(selector). |
| `~kit/patch.js` | diff(before, after): what a change did to a text, small enough to keep; patch(text, hunks, back): does it again, or takes it back, on a text that has changed since in other places; merge(base, mine, theirs, {wins}): two changes of one text in one, undefined where both changed the same place, and null is a file that is not there; Changes: those that a file does not have yet, which go on with what others write in it: add({from, now}), onto(was, mine, there), written(change), undone(). |
| `~kit/steps.js` | Steps: what was done to a project's files, kept in the extension's store, for undo and redo that a page and the AI's tools share: Steps.open(forge, {folder}), run({title, by, join}, async (work) => work.write(path, text, from) \| create \| remove \| move), undo(touches(path)), redo(…). A path may be a folder. For files in two places, {at: (path) => ({folder, path})} says which one is where. With from, the text that was read, a write keeps what others wrote meanwhile. create and move answer the path; as a function, (taken) => path, it is asked for another name while a file has that one, also one that came after your last look at the project. An undo takes back what the step did, not what others wrote since. Owed: what the file of an open document did not get, as on a full disk, which is tried again until the file has it: new Owed(doc, again, tell), is(error or null). nowNamed(path, find): the name by which find(name) finds something, once a file has another or its folder has; names(path): all that the steps tell of. |
| `~kit/run-files.js` | The files that a run changed, or one task of it, at their commits: changesOf(forge, {run, task}, as) answers {goal, list: [{path, was, how, from, to}]}, how being changed, new, moved or gone, and as(files) makes the extension's own things of them, as sameThings does, to which door.wav that became door.ogg is one that changed; bothOf(list, async (commit, path) => …, came) gives each what it was and what it is, before and after; read(forge, action, fields, {base64}) runs a read and answers what it printed, or null. For pictures and sounds, nameAt(one, 'before' or 'after') is what git calls it, weigh(forge, names) a Map of how many bytes each has, and blobAt(forge, action, name, {type, weights}) the file itself, a Blob. const follow = following(forge), then await follow(run), hears runs.changed of the run that a page shows, and no more of the one before. The manifest declares the actions commit and changed, one that reads a file, and weights for weigh: the guide has them under What a run changed. |
| `~kit/names.js` | fileName(text, most): what somebody calls a thing, as a file is called: Arrow (left) is arrow-left, Łódź is lodz, and other scripts keep their letters. '' when it has no letter and no number. latin(text): the Latin letters of a text without their accents. |
| `~kit/tabs.js` | A document in a tab of its own: openTab(forge, {panel, title(name)}, name, look, more) opens one, which finds look in hello.context.look, and more beside it. new Tab(forge, hello.document, {panel, title, all, find, open, names, why, look, draw}) is what a page needs that is open for one: show(more) opens it, page(reads, more) is what stands there while there is nothing to see, with other keys in more, is(name), other(name) opens another in a tab of its own, home(context) goes to the page without a document, own(step) goes by which steps are about it. cameLast(forge, hello, (last) => …, key): whether this is the page that the person came to last, which answers when an AI asks what is open. With the key that your store has it under, it is told once more when the page that they left still writes there. |
| `~kit/show.js` | What an AI's tool shows a person, in a page that they look at: const shown = showing(forge) on the background page, then await shown(call, what) says whether a page brought it before them; if none did, ui.open leaves them a key. shows(forge, hello, {has(what), takes(what), show(what)}) on every other page: has says that it is open there and takes that the page would open it, both no while the person is at work in it. |
| `~kit/background.js` | Background: what a page asks of the extension's background page, which runs in one window of the app only and may start later than the page: new Background(forge, {told, opened}) and await background.ask(what, data), on every other page; answers(forge, {what: async (data) => answer}) on the background page, which gives tell(data) for every page to hear. |
| `~kit/sound.js` | Players: the &lt;audio> elements that a page's sounds play in, one after the other. Safari, and forge's own window on Linux, let a page be heard only through an element that was loaded at a press: new Players() as the page starts, element = players.take(), players.give(element) once the sound is over. For a background page, which nobody can press anything in, new AppPlayers(forge) with the same take and give: the app's own page plays them. |
| `~kit/card.js` | Card: the graphics card for a model that a page runs itself. It gets its work in portions of a few hundredths of a second, so the screen stays quick, and neither the browser nor the system takes it away for being busy too long. await Card.open(name) has a device for a library that takes one; ONNX Runtime makes its own with the first session: new Card(ort.env.webgpu.device, name). await card.during(promise) answers what some work on the card answers, and throws once the card is gone: Safari then says nothing to who waits for it. card.full: something found no memory, and what comes of it is wrong. await card.gaveUp(): whether something failed because of that, or because the card was taken away. card.tell = (share) => … hears how much of a long piece of work is done, card.skip() leaves out the rest of it, await card.close() gives everything back. What the library gives back on the way lies ready for when it asks for the like again, up to 256 MB, or so many bytes as Card.open(name, { spare }) says. await regain() is for a background page whose card gave up: Safari and forge's own window on a Mac give a page no other until it is loaded again, and this does that. |
| `~kit/memory.js` | partsOf(answer): what fetch answered, part by part, for a large file: for await (const part of partsOf(await fetch(model.file('model.onnx')))), each a Uint8Array, gone when the next one is asked for; it goes on where the reading broke off. Sweep: has Safari, and forge's own window on a Mac and on Linux, collect at once what a page let go of, which they may leave lying for minutes while they end a page that takes more than 8 GB on a Mac with 16 GB or less: const sweep = new Sweep() before, await sweep.over() after, or sweep.lets(bytes) each time, which has it done whenever 256 MB came together. A Card (card.js) sees to what a library has on it. |
| `~kit/desk.js` | Desk: a project as an AI's live tools work on it: new Desk(async (call, project, before) => …) and desk.on(call, (mine) => …) take one call after the other for each project and keep what was read, until nobody asked for a while ({close} is told of it); inside(said, project) is a path as an AI says it, as one of the project. |
| `~kit/picture.js` | pictureOf(element, {scale, box, background, most}): an element as it looks now, as a canvas, with its styles, pictures and fonts; toBlob(canvas, type); svgOf(element, {box}): the same as the text of an SVG file, with the page in it as HTML (a foreignObject), which browsers draw and most drawing programs do not. For a tool that shows an AI what it drew, and for saving a picture. |
| `~kit/markdown.js` | markdown(text, options): the elements &lt;fd-markdown> shows; tasksIn(text) counts the boxes of its task lists, {all, done}; tick(text, line, on) ticks one. |
| `~kit/icons.js` | ICONS: the drawings by name. controls.js exports icon(name, size), an &lt;svg>. |
| `~kit/lucide.js` | icons(): every icon of Lucide, about 2,200, for a page that puts icons in what it makes; findIcons(all, words); iconHtml(drawing). |
| `~kit/controls.js` | Beside the elements: sum(text) reads a number or a sum, rgba(colour) and hex([r, g, b, a]) read and write colours, chord(event) writes a key press as data-keys does ('Ctrl Shift G', where Cmd counts as Ctrl) on every keyboard, caps(keys) is that as this computer's keyboard has it, a list for &lt;kbd> (⌘ ⇧ G on a Mac), onMac says whether it is one (a press with Ctrl has button 2 there, the right one), isTyping(element) says that keys pressed there are text, isWriting() that somebody is in the middle of typing in a field, undoes(event) that a key press is the page's undo or redo, in a field too while nobody types there; keysBack(view, panes) gives the keys back to a canvas once a control in the panes beside it has done what it is for, so that the next letter is a tool; pressOnce(work) is a press that makes something new, of which a double click is one; steady(event, work) runs what a key does, and when the key is held no faster than that gets done, so that an undo ends when the key is let go. |

### Errors and limits

A refused call answers a JSON-RPC error whose `data.kind` is one of: `busy` (-32007), `cancelled` (-32004), `changed` (-32008), `invalid` (-32602), `permission` (-32003), `timeout` (-32006), `too_large` (-32005), `unavailable` (-32601).

What a page sends, what it keeps, and how many calls wait at once. What the app answers has the limit of its method, named with it above.

| Limit | Value |
|---|---|
| calls | 8 calls at once per extension |
| depth | parameters nest 200 levels deep |
| message | 1 MB |
| state | 64 KB |
| storage | 5 MB |

<!-- end of the written reference -->
