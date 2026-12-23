# Design

A built-in extension of the dashboard app: a tool to draw screens in, by hand and with an AI. Its guide is in
[docs/extensions.md](../../../../../docs/extensions.md#design-and-its-boards); this page is for who changes it.

A board is a folder of the project, `design/boards/<board>/`: `board.json`, a whole HTML page for each frame
(`frames/`) and component (`components/`), `tokens.css`, `components.css`, `assets/` and `comments.json`. The
format's schemas and its check are in `dash/internal/boards` (`forge dash board schema|check`), and `starter/`
holds the sheets that a new board begins with, the same as `forge dash board new` writes.

## How it is built

Plain ES modules with no build step, on the kit (`~kit/`). Three layers, each of which knows only those under
it:

| Folder | What it is |
|---|---|
| `doc/` | The document: files read into pages with stable keys (`markup.js`, `css.js`, `json.js`), and changes as small edits of their text. A `Draft` is a change being made; `Board.commit` writes it as one step, which `steps` takes back and does again. No layout, no page: it is tested in plain JavaScript |
| `view/` | What is seen: `frame.js` draws a page in a shadow root, `canvas.js` and `gestures.js` are the canvas, `studio.js` holds what is open and picked and is how everything acts on the board, and the panes stand beside it |
| `ai/` | The AI's tools (`tools.js`), which draw on a board out of sight (`desk.js`), say what is on it in words (`words.js`) and as pictures (`look.js`) |

`index.html` is the app's page. `background.html` answers the tools and says where a piece shows. `pieces.html` is
the page of the pieces in the app's own panels: a run's frames, a project's boards, the frames to attach.
`agents/` and `skills/` are the Designer's.

Three rules hold it together:

- **The files are the truth.** Nothing about a board is kept elsewhere but the steps to take back. A page is
  never written anew: an edit is a range of its text and what comes in its place, so a hand edit is a small diff
  and what somebody else writes at the same time stays.
- **What is only of use while drawing stays out of the picture.** A locked element carries the bare attribute
  `data-locked`: the pointer goes past it (`view/canvas.js`, `picks`), and the AI's tools refuse to touch it
  (`ai/desk.js`, `mind`). The guides of a frame stand in `board.json`, not in its page.
- **A page is looked at, not run.** `frame.js` makes the elements itself, one by one, with neither scripts nor
  handlers nor addresses that lead out of the board's folder. Only **Play** (`view/play.js`) shows a page as a
  browser does, in a frame of its own from `~project-light/` or `~project-dark/`, whose rules let it load only the
  project's files and connect nowhere. The app has such a page say where it is and which link would leave the
  board (`dash/internal/server/live.js`), so Play follows it and no link breaks it.

The board's fonts are files in `assets/` with an `@font-face` in the sheet of the tokens (`doc/fonts.js`). A
shadow root does not load a font that a sheet inside it names, so `useFonts` in `view/frame.js` says those rules
once more in the page's own sheet, with the addresses of the files.

The project's own pictures and typefaces (`doc/library.js`: every file of those kinds outside of `design/boards`) are
offered among the assets (`view/library.js`), and an AI names one by its path in the HTML, the CSS or the attribute that
it writes. Because a page shows only what is in its board's folder, `takeIn` in `view/files.js` copies the file there
first, once; it goes again with the step that brought it. A tool that fails after it copied one takes it away
(`ai/desk.js`, `come`). Another extension has one put on the open board with
`ui.open({ extension: 'design', panel: 'design', context: { put: ['brand/logo.svg'] } })`.

An icon is said by its name, `<svg data-icon="truck">`: the tools draw its lines when an AI writes one
(`doc/icons.js`) and leave them out when it reads the page again. What is built alike on a page, such as the rows of a
list (`doc/alike.js`), is picked together with Ctrl Alt A, and becomes copies of one component together.

A board's folder can go while it is open, as when another branch is checked out. `Board.follow` then fails and leaves the
board as it was held; `Studio.miss` looks once more, closes it, keeps it to be put back, and opens it again when the
folder returns. Nothing is written where there is no `board.json`.

One known limit of Play: when a page there has a link to another host pressed, or its script goes to one, the
browser may look that host up and open a connection to it before the app stops it. The host's name leaves the
machine; no request is sent, and nothing comes back. Chrome and browsers like it do not, from version 152 on: the app
names the one address that such a page may reach (`Connection-Allowlist`). `forge dash board check` warns of every
link that leaves a board.

## Trying it

- `npx vitest run src/extensions` in `dash/web`: the document, the tools and the words they answer with.
- `node e2e/extensions.mjs` in `dash/web`: Design in a real browser, on a board of 31 frames.
- `forge dash ext dev dash/internal/extensions/builtin/design` loads this folder in the running app and reloads it
  on every save.
