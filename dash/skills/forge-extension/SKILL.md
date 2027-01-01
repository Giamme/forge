---
name: forge-extension
description: Make or change an extension for the Forge dashboard app from a description. A panel beside forge's runs, or an app of its own with a document, an AI beside it and tools for it; keys, marks and sections in forge's own panels; models that run on the user's computer. Check it with forge until the app takes it, try it in the running app, and add it. Use when asked for a Forge dashboard extension, panel, app or tool.
allowed-tools: [Read, Write, Edit, "Bash(forge dash ext *)"]
---

# Forge dashboard extension

An extension is a folder: a manifest, `forge-extension.json`, and plain web files (HTML, CSS, ES
modules, no build step). The app shows each panel in a sandboxed frame and talks to it over a
bridge. The page reaches nothing by itself: it asks the app, and the app answers only what the
manifest declares and the person accepted on the extension's card. You write the folder, forge
checks it, and the person accepts the card. **No command accepts a card, and you must not try:**
the person reads what the extension may do and decides.

## Two shapes

- **A panel** shows something beside forge's own panels, and runs a command or two. Most requests are
  this. Everything it needs is on this page.
- **An app** has an icon on the bar and a page that fills the window. It keeps a document in the
  project, often with an AI beside it that works on the document through tools. For "a tool like …", "an
  editor", "a studio", "a map". Read [references/app.md](references/app.md) before you write one.

Either may also have these. Read the page before you use one:

- **tools an AI calls, the skill that tells an AI how to use them well, and a chat with an agent of its own**:
  [references/ai.md](references/ai.md)
- **pieces**, which are keys, marks and sections inside forge's own panels:
  [references/pieces.md](references/pieces.md)
- **a model that runs on the user's computer**: [references/models.md](references/models.md)
- **a program that the user already runs**, such as Ollama or ComfyUI:
  [references/local.md](references/local.md)

## Steps

1. **Read the contract:** `forge dash ext schema`, one JSON text. Its parts:
   - `manifest`: every key of `forge-extension.json`, with its pattern, bounds and meaning.
   - `slots`: the places in forge's own panels where a piece may show, and what each one tells you.
   - `bridge`: every method the page may call, with the permission it needs. `click` means it works
     only from a click or a key in the frame. It also lists the events, the requests the app makes of
     the background page, the error kinds and the limits.
   - `kit`: the `fd-*` elements, with their attributes, properties and events, each with an example;
     the layout classes; the modules beside `forge-kit.js`.
   - `icons`: every icon's name.
   Do not guess a name: only the schema's exist.
2. **Settle what it does** with the person, if their description leaves it open: what it shows, what it
   may change, and which programs (git, gh, glab) or web hosts it needs. Ask for the fewest permissions
   that do the job. An extension that only reads is the easiest card to accept.
3. **Start the folder:** `forge dash ext new "<Name>" --in <dir>`, and `--template app` for an app. Each
   starter passes the check and works as it is. Read all of it, then change it into what was asked: a
   part you do not need goes, with its line in the manifest. Or start from one of this skill's examples
   (see below).
4. **Write the manifest.**
   - `panels`: each with `id`, `title`, `summary`, `page`, `icon` and `role` (main, detail, stream or
     tool). A main panel may add `scope` (project or run): it is then a tab on every project or run page,
     `forge.scope.get()` gives it that project or run, and `forge.project.get()` the project of that one,
     whichever the person picked last. A panel that is about a project says
     `needs: "project"`: while none is open, or its folder is gone, the app says so in the page's
     place, with keys that help, and the page draws nothing. `home` is the old way to say the role and
     `ext check` warns about it. Give `commands` an `open` entry for each panel, so the palette can open
     it, and one for what a person begins most, such as "New note": `context` is what the page then
     hears in `opened`, and `needs: "project"` keeps it out of the palette while no project is picked.
   - `actions`: each command the extension may run, as a fixed argument list. `run[0]` is a bare
     program named in `permissions.programs`. A `{field}` is filled from a field whose `pattern` is
     anchored (`^…$`) and as narrow as you can make it. Use `cwd: "project"` to run it in the picked
     project. `stdin` pipes a field in as text.
   - An action that changes anything needs `changes: true`. The app then shows the person the exact
     command in its confirm dialog before it runs, and read-only mode refuses it. Add
     `destructive: true` to an action that deletes, closes, or force-pushes. The check knows the
     commands of git, gh, glab and openspec that change something, and refuses such an action without
     `changes: true`. An option whose name a field fills (`--{how}`) counts as one: write it out, with
     the field as its value (`--limit={count}`).
   - `permissions`: everything not listed is refused. That covers `runs` (true, "read" or
     "control"), `programs`, `hosts` (for `forge.net.fetch`), `folders` (for `forge.files.*`),
     `notify` and `terminal`.
   - `folders`: folders of the picked project, relative to its root, such as `"design"`. Never a
     dot folder (.git, .env…) or `.`: the check refuses those.
   - `on` (triggers, needs `runs`): run one of the actions when a run event happens, with no panel
     open. Each has an `event` (plan.ready, task.status, task.needs_you, task.failed,
     run.verification, run.review, run.ended), an optional `when` (event fields that must have
     these values, such as `{"outcome": "finished"}`), the `act` to run, its `fields`, and a
     `title`. A field's value may hold `{event.<name>}`, filled from the event (run.ended carries
     run, project, goal, outcome and branch). A read runs at once. A change is only offered in the
     app's bell: the person reviews its exact line there, or lets that trigger run it without asking
     in a project from the Extensions panel. Nothing else can turn that on. The check says which
     fields each event carries.
5. **Write the pages.**
   - Each page links `./~kit/forge-kit.css` and loads a module that imports
     `{ forge } from './~kit/forge-kit.js'`. The app serves `~kit/`.
   - Call `forge.<group>.<method>(params)`, for example `forge.runs.list()` or
     `forge.ui.toast({title})`.
   - `forge.act(name, fields)` runs a declared action and answers `{stdout, stderr, code,
     truncated}`. A changing action answers once the person confirmed and it ended.
   - `forge.on(event, handler)` listens, for example to `runs.changed` or `project.changed`.
   - Files of a declared folder, in the picked project: `forge.files.list({folder, deep})`,
     `forge.files.read({folder, path})` (text, or `data` in base64), `forge.files.write({folder,
     path, text})` (2 MB at most; no dot files; refused in read-only mode). Call
     `forge.files.watch({folder})` once, then `forge.on('files.changed', …)` fires within a second
     of any change. An entry's `href` loads the file in the page, as an image's `src` for example.
   - A page may be open in two windows, and the background page changes the same things for an AI. Never
     write what you made from an older read: `forge.store.update({key, scope}, (value) => next)` and
     `forge.files.update({folder, path}, (text) => next)` ask your function again when somebody else was
     faster. It gets `undefined` where there is nothing yet, and answering `undefined` changes nothing.
   - Another project may be picked at any moment, also in another window, while a change is still on its way:
     the rest of it would go to a file of the same name there. Give `forge.for(project)`, the bridge for one
     project, to what changes a project's files or keeps something with it (`scope: 'project'`), and write what
     is still unsaved when `project.changed` comes.
   - Answers take their time and come in any order: half a second on a busy computer, longer from a large
     repository. The page is used meanwhile, and what comes late must not undo what the person did since. Give
     each reading a number and drop the answer once there is a newer one (`const mine = ++reading`, and after
     the `await`: `if (mine !== reading) return`), or another project's files show, or what was pressed
     before. `project.changed` counts as one. Take words out of their field when they are sent, before the
     first wait, and put them back if that fails.
   - A page may be left right after the last key. It lives on out of sight until what you began to write within a
     second is written, longer while it says `forge.panel.set({ dirty: true })`. Then only `files.*`, `store.*` and
     `ui.toast` answer. Stop a sound at `page.left`.
   - A refusal throws an error with a `kind`: permission, invalid, unavailable, timeout, busy,
     too_large, changed or cancelled. `cancelled` means the person said no, and `changed` that another
     version is there by now. Show the error. Never leave a promise uncaught: the app lists that as a
     problem.
   - The picked project may be none, or one whose folder is gone (`missing: true`): say so, and offer
     nothing that needs it.
   - Draw with the kit's elements, which wear the app's theme in every mode, and take every colour and
     size from its tokens (`var(--fd-ink)`, `var(--fd-module)`, `var(--fd-space-3)`): a colour of your own
     is wrong in half of the themes. A path, a command or an id wears the class `mono-code`, a quiet
     detail such as an age `mono-meta`, what moves takes `var(--fd-motion-fast)` or
     `--fd-motion-base`, and what can be pressed `cursor: var(--fd-hand, pointer)`, which is an arrow in
     the app's own window. Set text as text: set `textContent`, or an element's property,
     never `innerHTML` with data. A page that redraws itself uses `html.js` (lit-html), whose values are
     always text. On an `fd-button`, pass the words as its children in the HTML, and use `disabled` and
     `label`. Never set the button's `textContent` from script.
   - Call a `click` method (`ui.copy`, `ui.open_url`, `terminal.open`, `secrets.ask`) straight from
     the click handler, not after a wait.
   - A page loads only its own files and the kit. Remote scripts, styles, fonts, `eval` and
     `new Function` are blocked. It cannot use cookies, storage of the browser or `window.open`.
     Use `forge.store`, `forge.state` and `forge.ui.open_url` instead.
6. **Write its skill,** when it has tools: a folder `skills/<name>` with a `SKILL.md`, listed under `skills` in the
   manifest. The tools say what an AI can do, the skill how to do it well. The card offers it to the person, who has it put
   where their agents load skills. [references/ai.md](references/ai.md) says what belongs in it.
7. **Check it:** `forge dash ext check <dir>`. Fix every problem. Each one names its file, the
   field and a fix. Fix every warning too: a method used without its permission, a permission not
   used, or a call the app would refuse. Check again until it says "an extension the app takes".
   `--json` gives the same as JSON. Exit 5 means problems.
8. **Try it in the app,** when the app is running.
   - Run `forge dash ext dev <dir>` in the background. It loads the folder, reloads its panels on
     every save, and prints `in the app: …` for what goes wrong there: read its output after a save.
   - The person accepts its card once, in the Extensions panel.
   - Then run `forge dash ext check --live <dir>`. It loads each page, hidden, for a few seconds and
     reports what they met: a mistake or a missing file that keeps a page from running, script errors,
     and calls the app refused, each with a fix. Fix them and check again.
   - Exit 4 means it could not look: the app is not running, no page of it is open, or the card is
     not accepted yet. Its words say which.
9. **Add it:** `forge dash ext add <dir>` (`--replace` updates one with the same id). Tell the person
   to open the Extensions panel, read its card, and accept it. Stop `ext dev` first.

## What makes it good

- It opens on something useful. With nothing to show, it says why, and offers the one next step.
- It tells the person what happened in their words: "Tagged 1a2b3c4 as v1.2.0", not "Success".
- One primary key at most. An icon alone has a tooltip and a name (`data-tip`, `aria-label`).
- What is picked is a filled tile with a thin ring around it (`--fd-module-2` and `--fd-tile-line`), and a row under
  the pointer is `--fd-row-hover`. Never mark what is picked with a coloured left edge.
- What is on says so with `aria-selected`, `aria-pressed` or `aria-current`: in high contrast, where fills are gone, the kit
  gives it an outline by that. A canvas or a swatch keeps its colours there with `forced-color-adjust: none`.
- Everything works from the keyboard, with the focus in sight. The page never takes the keyboard from where the user is:
  no field that gives itself the focus back when it loses it, no dialog that opens in a panel nobody sees.
- It stays usable at 320 pixels wide, unless it is an app's main page.

## Hard rules

- Never ask for a shell or an interpreter as a program (sh, bash, zsh, cmd, powershell, python,
  node, ruby, perl…). The check refuses them.
- Never declare an action that prints a token or a credential (`gh auth token`,
  `git credential …`). The check refuses those too.
- A field may never start with `-`. Put flags in the fixed part of `run`.
- Keep an action's output small. The app cuts it at 4 MB and stops it after its `timeout`.
- Do not copy the app's token, cookies or files into the extension. It has none of them, by design.

## Worked examples

They pass `forge dash ext check` with no problem and no warning. Read the nearest one before writing
your own.

- [examples/branches](examples/branches) is read-only. A panel lists the picked project's branches,
  newest first, through one fixed `git for-each-ref` action. It reads them again when another
  project is picked, and copies a branch name from a click.
- [examples/tagger](examples/tagger) has one action that changes something. A panel lists recent
  commits and tags. Its `tag` action (`git tag {name} {commit}`, `changes: true`) has a version
  field held to `^v[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$` and a commit field held to a hash. The app
  shows the exact command before it runs. The page handles `cancelled` and read-only mode. It also
  offers `tags` and `tag` as tools for an AI, with a short skill for them.
- [examples/ask-ollama](examples/ask-ollama) talks to a program that the person already runs. Its
  `local` names Ollama and three calls. A panel lists the models, shows an answer as one writes it, and
  has a key to stop it. It says what to do while Ollama does not run or has no model. Fetching a model
  is marked `changes`, so the app asks first.
- `forge dash ext new NAME --template app` writes the example of an app: notes in Markdown, with undo,
  four live tools with a skill for agents in a terminal, a chat with its agent and skill, and pieces on a run's row.

## Commands

| Command | What it does |
|---|---|
| `forge dash ext schema` | the manifest's schema, the slots, the bridge, and the kit's elements and icons; `--types`: the kit's types, for one who writes TypeScript with a bundler of their own (plain modules need neither) |
| `forge dash ext new NAME --in DIR` | a starter in a new folder: a panel, or an app with `--template app` |
| `forge dash ext check DIR…` | problems (exit 5) and warnings, as the app checks; `--live` also loads its pages in the running app |
| `forge dash ext dev DIR` | loads the folder in the running app, reloads on every save, and prints what goes wrong there, until Ctrl C |
| `forge dash ext add DIR` | copies it into the extensions folder, where the app shows its card |
| `forge dash ext list` | the extensions, their state and their problems (`--json`) |
| `forge dash ext models` | the models that the extensions that are on bring, and what of each is here (`--json`) |
| `forge dash ext tools` | the tools the extensions that are on offer |
| `forge dash ext call TOOL FIELD=VALUE…` | a call of one, as an AI makes it; `--fields JSON` for what is not text |
