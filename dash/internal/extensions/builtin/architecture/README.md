# Architecture

A built-in extension of the dashboard app: the picked project as a map, read from its code, and every change of it
told as what it does to that architecture. Its guide is in
[docs/extensions.md](../../../../../docs/extensions.md#architecture-the-map-of-a-project); this page is for who
changes it.

## How it is built

Plain ES modules with no build step, on the kit (`~kit/`). Each folder knows only those above it:

| Folder | What it is |
|---|---|
| `read/` | What a project is at a commit, or as its files are now. `git.js` asks git, `languages.js` and `manifests.js` say what a file says, `resolve.js` where its imports lead, `wires.js` who calls whose addresses, `papers.js` what a README says of the folders. `scan.js` puts it together: a *state* |
| `map/` | The model. `atlas.js` holds the parts inside parts and the links between them at every level, of one state or of two that are compared. On it stand `compare.js` (what a change does, in words), `health.js`, `cycles.js`, `rules.js`, `layered.js`, `words.js` (all of it in words, for an AI), and `book.js`, which reads and writes what people say: `docs/architecture/map.json` |
| `desk.js` | One project with its states, its comparisons and its book, as the page and the tools both work with it |
| `view/` | What is seen. `layout.js` finds the places, `scene.js` lays folders inside folders, `paint.js` draws them, `map.js` moves. `studio.js` holds what is open and picked and is how everything acts; the panes stand beside it |
| `ai/` | The AI's tools (`tools.js`), and what an AI means by a name (`ask.js`) |

`index.html` is the app's page and a run's tab. `background.html` answers the tools and says where a piece shows
(`signs.js`). `pieces.html` is the page of the pieces in the app's own panels: what a run changes, a project's small
map, the parts to attach. `agents/` and `skills/` are the Architect's; `dash/skills/forge-architecture` is for an AI in
a terminal.

What holds it together:

- **What the code shows is never written down.** It is read again for each state. `map.json` has only what no code
  says, so nothing in it can be out of date but words about parts that are gone, and Health lists those.
- **A file is read once.** What `factsOf` says of a file depends on its text alone, so it is kept under git's own
  name for that text (`read/keep.js`), and another commit reads only the files that differ. Whoever changes what
  `languages.js`, `manifests.js` or `papers.js` answer raises `FORM` there, else the old answers stay.
- **Patterns, not compilers.** Any commit can be read, also one that does not build, and nothing of the project runs.
  What the patterns miss is small and shows: an import that leads nowhere is listed under Health.
- **A change is told once, as high as it is true.** A new link between two files is news of the two highest parts
  that had none, with every line that makes it; inside parts that were joined before it is no news.
- **The picture is one drawing.** `paint.js` draws the map on the page, the small maps in the app's own pages, the
  picture for an AI and the SVG (`pen.js` takes the same calls). What looks wrong in one is mended for all.
- **Each write is one step** in somebody's name. `Book` writes the file whole, in one order, so a change is a small
  diff in git, and somebody else's edit of the file in between is kept.
- **The app gives an extension four reads at a time and 1 MB an answer.** `git.js` waits in line and asks in parts:
  no other file may call `forge.act`.
- **What one writes in on the page is a `field` of `view/fields.js`.** The page is drawn anew at any moment, when a
  file is written or an AI says something. A bare `.value=` would then take back the word that somebody is typing.
- **What copies or saves goes through `view/hand.js`.** The app does either only for the page the last press went to. A
  choice in one of its own menus or its palette can be here before the keyboard is, or without it: then the file waits
  behind a key over the map.

**From elsewhere.** The page takes what a slot of the app knows of a run, a task or a finding, and what another
extension sends with `ui.open {extension: 'architecture', panel: 'map', context}`. `view/wish.js` takes it as a
stranger's words, and these are what others may count on:

| Context | What shows |
|---|---|
| `{branch, base, commit, pull, title}` | What a branch brings to another, as a pull request does. `commit` is its newest; when the clone has it not, the page offers to fetch it, and the app asks first. All but `branch` or `commit` may be left out |
| `{run, task}` | What a run of forge did, or one task of it |
| `{compare: {from, to, title}}` | Two versions of any kind |
| `{file: 'src/app.ts:12'}`, `{part: 'src/shop'}` | A file and one of its lines, or a folder, on the map |

**One more language** is an entry in `LANGUAGES` with a reader (`read/languages.js`), the way its imports lead to
files (`read/resolve.js`), what comes with the language itself (`read/outside.js`), and a project of a few files in
`architecture-languages.test.js` and `architecture-resolve.test.js`.

## Trying it

- `npx vitest run src/extensions/architecture` in `dash/web`: the scanner on small projects made for it, git on real
  repositories, the model, the tools and the words they answer with, the painter.
- `node e2e/extensions.mjs` in `dash/web`: the extension in a real browser, on a project of 250 files
  (`e2e/architecture.mjs`).
- `forge dash ext dev dash/internal/extensions/builtin/architecture` loads this folder in the running app and reloads
  it on every save.
- `forge dash ext call architecture__overview` in any project, with the app open: what the scan makes of it, in words.
