# Architecture

A built-in extension of the dashboard app: the picked project as a map, read from its code, and every change of it
told as what it does to that architecture. Its guide is in
[docs/extensions.md](../../../../../docs/extensions.md#architecture-the-map-of-a-project); this page is for who
changes it.

## How it is built

Plain ES modules with no build step, on the kit (`~kit/`). Each folder knows only those above it:

| Folder | What it is |
|---|---|
| `read/` | What a project is at a commit, or as its files are now: what is in its files, in almost fifty languages, and what uses what |
| `map/` | The model: the parts inside parts, and what people, the health, a comparison or a walkthrough say of them |
| `system.js` | Several projects as one: a desk whose states are put together from those of its repositories |
| `desk.js` | One project with its states, its comparisons, its past and its book, as the page and the tools both work with it |
| `view/` | What is seen, and how one moves in it |
| `ai/` | The AI's tools, what an AI means by a name, and the words it is answered with |

**`read/`, a project's files.** `git.js` asks git. `languages.js` says which files are source (the boards of Design are
none: they are pictures of the product), and what the text of one says of the architecture; its readers are in `lang/`,
one file for a language or some that are alike. `manifests.js` reads the packages, and with `lang/bundler.js` the short
names of folders in the settings of Vite, webpack and their like. `resolve.js` finds where an import leads, and what Nuxt brings to a file without one; `outside.js` which system
stands behind a package, `wires.js` who calls whose addresses, `pages.js` the addresses a framework takes from the
names of files, with what it loads for a page and lays around it, and `papers.js` what a README says of the folders.
`lang/views.js` reads what a page that a server draws is put together from, and which page code names; `drawn.js` finds
that page, the way each framework does. `made.js` tells what a program wrote, and `helpers.js` what only tests use.
`hidden.js` knows the letters that do not show, for all that people and an AI are shown of the files. `scan.js` puts it
together: a *state*. `shares.js` gives every folder its share where there are more files than are read. `keep.js` keeps
what was read. The work goes on in threads of its own (`aside.js`, `worker.js`).

**`read/`, what is in a file.** `inside.js` cuts a file into its functions, classes and types, and `calls.js` says what
each of them uses. Both are asked when somebody looks into a file, not when the project is read. `types.js` and
`lang/gotypes.js` know what a name in Go is of, `near.js` what files of one folder use of each other without an import,
and `markup.js` the code in what a component of Vue, Svelte or Astro shows. Such a file counts as one (`isComponent`):
who shows it runs all that is in it. `deep.js` finds, over all files, which function a call means. On it stand
`walk.js`, which goes from a place on to what happens there, up to the page that is shown, and `reach.js`, which goes
back to who calls it. `members.js` says which names of a value changed, so that a new setting is not felt by all who ask
for another one. Ruby says no types and imports nothing: a constant is looked for in the modules around it, from the
inside out, a class has what the modules it includes have, and `order` or `current_order` is an `Order` where the file
knows one (`calls.js`, `habit`), but only for a method that is written there. A page of Rails calls the helpers of the
project by their bare names, and so does one helper another (`lang/ruby.js`, `helped`).

**`read/`, more than the code.** `join.js` puts the states of several repositories together to one, whose top folders they
are, and finds what one asks of another (`services.js` knows which of them an address means). `plan.js` makes the state
that a design would bring, so that it is compared like any other. `coverage.js` reads what test tools write of the lines
they ran, and `ran.js` holds it against a version: when a report is first seen, it is kept what each file held then, and a
file that holds something else, or that the report's lines can't be of, is not told of. `specs.js` reads an OpenSpec folder.

**`map/`.** `atlas.js` holds the parts and the links between them at every level, of one state or of two that are
compared; `steady.js` keeps a link that nobody touched from being told as new or gone because something else in the
project changed; `things.js` and `ties.js` add what is in the files that are open. On it stand `compare.js` (what a
change does, in words), `health.js`, `cycles.js`, `rules.js`, `layered.js`, `found.js` (the walkthroughs in the code),
`felt.js` (how far a change is felt), `past.js` (how the project grew), `crowds.js` (the groups of a crowded folder),
`trunks.js` (its main roads), `words.js` and `tales.js` (all of it in words, for an AI), and `book.js`, which reads and
writes what people say: `docs/architecture/map.json`, and `system.json` beside it for a system. `joins.js` says what lies
between repositories, `covered.js` what the tests ran of a part, `specs.js` which code answers to a requirement, and
`talks.js` keeps what an AI presented with the answers to it, in the store and not in the repository.

**`view/`.** `layout.js` finds the places, `scene.js` lays folders inside folders, `paint.js` draws them flat and
`solid.js` standing up, `map.js` moves. `camera.js` says from where one looks, `heights.js` how high a part is,
`bows.js` and `lights.js` draw what goes through the air. `studio.js` holds what is open and picked and is how everything
acts; `commands.js` has each thing one can do once, with its key; the panes stand beside the map.

`index.html` is the app's page and a run's tab. `background.html` answers the tools and says where a piece shows
(`signs.js`). `pieces.html` is the page of the pieces in the app's own panels: what a run changes, a project's small
map, the parts to attach. `agents/` and `skills/` are the Architect's; `dash/skills/forge-architecture` is for an AI in
a terminal.

What holds it together:

- **What the code shows is never written down.** It is read again for each state. `map.json` has only what no code
  says, so nothing in it can be out of date but words about parts that are gone, and Health lists those.
- **A file is read once.** What `factsOf` says of a file depends on its text alone, so it is kept under git's own
  name for that text (`read/keep.js`), and another commit reads only the files that differ. Whoever changes what
  `languages.js`, `manifests.js` or `papers.js` answer raises `FORM` there, else the old answers stay. It is kept among
  the extension's own files (`~own/read/<project>`), not in its store: the 5 MB there are for all projects together.
- **Nothing may hold up the page.** All pages of an extension share one thread, and outside Chrome and its kin the app
  and every other extension are on it too. So a project is read in workers, and what takes longer than a moment on the
  page stops now and then for the page to draw and to hear its keys (`read/breath.js`). Whoever comes back from an
  `await` looks first whether the person is still where they were.
- **Patterns, not compilers.** Any commit can be read, also one that does not build, and nothing of the project runs.
  What the patterns miss is small and shows: an import that leads nowhere is listed under Health. A call whose function
  cannot be told is left out: a missing step is better than one to the wrong place.
- **A change is told once, as high as it is true.** A new link between two files is news of the two highest parts
  that had none, with every line that makes it; inside parts that were joined before it is no news.
- **The picture is one drawing.** `paint.js` draws the map on the page, the small maps in the app's own pages, the
  picture for an AI and the SVG (`pen.js` takes the same calls). What looks wrong in one is mended for all.
- **3D is the same map, tilted.** There is no WebGL and no second model: a camera that is not turned nor tilted shows
  exactly the flat map (`camera.js`), and `solid.js` is the flat painter with walls, floors and bows. So what is new on
  the flat map stands up by itself, and everything one can do there works from any side.
- **A group or an open file changes the map, not the project.** `scene.js` works on an atlas that may have groups and
  functions in it, and the studio on that of the project. An id of the first may be unknown to the second: ask
  `scene.holds(id)` or `atlas.standing(id)`.
- **A system is a project whose top folders are repositories, and a plan is a version nobody wrote.** Both are states like
  any other, so the map, a comparison, the rules and the tools know nothing of them. What differs is in `SystemDesk` and
  `planned`.
- **What is not known is not said to be well.** A file that changed since its coverage report, a requirement nobody joined
  with code and a call to an address that is put together while it runs are told as unknown, never as covered, built or
  answered.
- **Each write is one step** in somebody's name. `Book` writes the file whole, in one order, so a change is a small
  diff in git. It writes only over the version it has read: what somebody else wrote in the meantime is taken in first.
- **The app gives an extension four reads at a time and 4 MB an answer.** `git.js` waits in line and asks in parts:
  no other file may call `forge.act`.
- **A clone may have left files on its server** (`git clone --filter`). git fetches such a one by itself the moment
  somebody asks what is in it, or only how long it is, and each with a call of its own. So `git.js` tells which are
  `away`, the map has them by their names, and `bring` fetches many at once: where somebody looks closer, compares two
  versions or opens the film. Where the server does not answer, the names stay, and nobody asks it again by itself.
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
| `{run, task}` | What a run of forge did, or one task of it; a part of a task that was split goes by its path, `cart/cart-code` |
| `{compare: {from, to, title}}` | Two versions of any kind |
| `{file: 'src/app.ts:12'}`, `{part: 'src/shop'}` | A file and one of its lines, or a folder, on the map |
| `{parts: ['src/shop', 'src/app.ts#start']}`, `{road: ['web', 'api']}` | Some parts, a function among them, or what joins two |
| `{way: 'POST /orders', step: 3}` | The way the code takes from an address, a page, a command or a function, all of it or at a step |
| `{reach: 'src/shop/price.ts#total'}` | What a change there would reach; `true` with a comparison, for all it changed |
| `{past: 'a1b2c3d'}` | The project as it was then, in the film of how it grew; `true` from its first code |
| `{system: true}` | Beside any of these: on the map of the system that the project belongs to |
| `{talk: 'the-id', scene: 2}` | What an AI presented, at one of its scenes |
| `{lens: 'coverage'}`, `{layers: true}` | Beside any of these: the colours of the parts, or their layers |
| `{solid: true}`, `{tab: 'health'}`, `{find: 'price'}` | Beside any of these: the map standing up, a tab, a word to look for |

**One more language** is an entry in `LANGUAGES` (`read/languages.js`) with a reader in `read/lang/`, the way its imports
lead to files (`read/resolve.js`), what comes with the language itself (`read/outside.js`), how its functions and types
begin (`read/lang/defines.js`), and a project of a few files in `architecture-languages.test.js`,
`architecture-resolve.test.js` and `architecture-inside.test.js`.

## Trying it

- `npx vitest run src/extensions/architecture` in `dash/web`: the reader on small projects made for it, git on real
  repositories, the model, the tools and the words they answer with, both painters, the page.
- `node e2e/extensions.mjs` in `dash/web`: the extension in a real browser, on a project of 250 files
  (`e2e/architecture.mjs`).
- `forge dash ext dev dash/internal/extensions/builtin/architecture` loads this folder in the running app and reloads
  it on every save.
- `forge dash ext call architecture__overview` in any project, with the app open: what the scan makes of it, in words.
