# SVG Studio

A built-in extension of the dashboard app: the project's icons, logos and illustrations on one wall, an editor for each
of them, and three that can draw new ones: a tracer, a small model on this computer, and the person's AI. Its guide is
in [docs/extensions.md](../../../../../docs/extensions.md#svg-studio-the-projects-drawings); this page is for who
changes it.

## How it is built

Plain ES modules with no build step, on the kit (`~kit/`). Each folder knows those above it:

| Folder | What it is |
|---|---|
| `geo/` | Numbers, matrices, paths: their commands, booleans, curves through points, what a line covers. It knows nothing of drawings |
| `doc/` | A drawing and what can become of it. `xml.js` reads the text, `drawing.js` gives its elements their keys and turns a change into edits of the text, `edit.js` is what a hand or an AI does, `held.js` knows what must keep its own numbers meanwhile. On it stand `check.js`, `tidy.js`, `family.js` (what a folder's drawings share), `export.js`, `tile.js` and `pack.js` (an app's icons), `run.js` (what a run changed). `library.js` and `takes.js` are the project's drawings and the results that are no files yet; what was done to them is the kit's `steps.js` |
| `trace/` | The tracer: a picture's pixels in, a drawing out |
| `model/` | The small model. `room.js` is where it works, `writer.js` how it writes one token after the other, `text.js` what becomes a drawing of that, `door.js` how the page asks for it, `notes.js` what there is of a drawing until it is done |
| `view/` | What is seen. `studio.js` holds what is open and marked and is how everything acts; the gallery, the canvas, the ways to make a drawing and the panes stand beside it. What looks at pixels is here too (`picture.js`, `pixels.js`, `tile.js`), and the AI's tools use it |
| `ai/` | The AI's 26 tools (`tools.js`), at work on the same drawings out of sight (`desk.js`), what they say in words (`words.js`) and as pictures (`look.js`) |

`index.html` is the app's page. `background.html` answers the tools, has the model, and says where a piece shows.
`pieces.html` is the page of the pieces in the app's own panels: a run's drawings, a project's, the drawings to attach.
`agents/` and `skills/` are the Illustrator's, but for `skills/forge-svg-studio`: that is for an AI in a terminal, and its
references are the others: after a change of one, `UPDATE_SKILLS=1 go test ./skills` in `dash` writes them again.
`vendor/` holds ONNX Runtime for browsers, as its npm package has it (`dash/THIRD_PARTY_NOTICES.md`).

What holds it together:

- **The files are the truth.** A drawing is what its file says. An edit is a range of that text and what comes in its
  place, in the spelling the file has, so the rest stays to the byte. A key goes with an element from one version to the
  next, also when somebody else wrote the next one, and no file ever says it.
- **Each act is one step**, in somebody's name, over as many files as it takes (`acts.js`, the kit's `steps.js`). There is one
  list for the project, and the editor, the gallery and the tools add to it. A person can take back everybody's steps, an
  AI only its own.
- **An edit changes nothing else that is seen.** An element that a `<use>` draws again, or that is animated, keeps its
  own numbers: what is done to where it is, is done to a `<g>` around it (`held.js`), and once it is deleted its copies
  find it in the `<defs>`. What is painted, cut or dashed in a way that its numbers do not carry along takes a transform
  (`tied` in `edit.js`). A group that says something its elements cannot say themselves stays one around them.
- **A new shape asks no question** (`brush.js`). It is painted as what was painted or picked last, else as most of the
  drawing is, and never in the colour of what it begins on while the drawing has another. The first line of a drawing is
  as wide as its page asks for, with the ends of those beside it. What a page says of its lines, as an icon does, holds.
- **What is locked is locked in the file**, by the attribute `data-locked` (`lock.js`), as in Design. The pointer and the
  keys go past it, the AI's tools refuse to touch it, and what is copied or made of a drawing goes without.
- **A hand and an AI can be at the same drawing.** What the AI writes waits while a hand holds something (`Doc.hand`),
  and a field that is being typed in keeps its words (`typing` of the kit; `live` only where each key is written).
- **On the wall a drawing is a picture**: an `<img>` runs and loads nothing. **On the canvas its elements stand in the
  studio's own page**, so `scene.js` makes them one by one and leaves out scripts, handlers, pages in the page and where
  links lead. What would load something from elsewhere stays without it: the rules of an extension's page allow none of
  that. `public/hostile.svg` in `dash/web/e2e/svg.mjs` tries all of it.
- **A drawing can have a tab of its own** (`view/tab.js`, on the kit's `tabs.js`). Such a page has its one drawing: the
  wall, the results and every way to a new one are at the page without a drawing, and `studio.open` of another opens
  another tab. A drawing that gets another name or folder stays open, whoever did it (`follow`, the kit's
  `steps.nowNamed`). Of several pages the one that the person came to last says what is open (`cameLast`).
- **What takes long is not done on the page.** Checks, tidying and the tracer have workers of their own (`aside.js`,
  `tracing.js`), and an answer that comes too late is thrown away.
- **A page can be used while it reads.** What a person takes or says by then stays. So whoever waits for an answer looks
  whether it is still wanted (`studio.went`, `asked` in `pack.js` and `make-picture.js`), and words that go to the AI are
  taken from their field before the first wait, not after the last one.
- **What an engine drew is a result first** (`takes.js`), with what it was made from. It becomes a file when a person or
  an AI puts it somewhere. A value of the store holds 1 MB and all of them 5 MB, for every project together: so the list of
  the results is one value, the text and the picture of each are values of their own, and the oldest make room.
- **What comes from outside goes through `bring.js`.** It reads old encodings and entities, takes out what runs (the app
  refuses that, `bringsCode` in `kinds.go`, and `isCode` in `check.js` goes by the same), and lets one bad file keep no
  other out.
- **A tool never restyles by itself.** `draw` writes what it was given. Its answer says what sets the drawing apart from
  its folder and which tool mends that, so what an AI wanted is not lost.

**The small model** is [Unlimited-SVG](https://huggingface.co/linoyts/Unlimited-SVG-ONNX), 2.5 GB in half numbers. The
manifest names its files with their hashes, the app fetches and checks them when a person asks for it, and
`model/about.js` has the numbers it was made with. It works on the page that runs unseen, because WebGPU is there for
pages and not for workers. The app has one such page, in the window that was opened first, so the graphics card has the
model once, and every window asks there (`model/door.js`, on the kit's `background.js`). One whose graphics card has no
16-bit floats says so: the build for such cards is 3.5 GB, and is not offered. A full picture takes minutes, and a page may
end in the middle, so what the model has said is noted every ten seconds in a file beside the picture (`model/notes.js`): the
next page goes on from there when somebody still waits for the drawing, or when that was less than two minutes ago, and else
makes a result of it. Such a result, and one that somebody stopped, has a `rest`, by which the model goes on with it for a day.
Where one page after the other ended under it, only a person's press has the model go on. What sees the picture computes in 32
bits all the same: in 16 it saw badly. `model/graph.js` changes its file for that as it is read, and goes by the names that
things have in it. `model/engine.js` changes ONNX Runtime's program, for WebKit alone, which takes gigabytes over it as it
comes, and goes by the numbers of its functions. To take another build of either, change its files in the manifest and in
`about.js` together, and look there.

**From elsewhere.** Another extension opens the studio with `ui.open {extension: 'svg', panel: 'studio', context}`, and
the app itself does when a person opens an `.svg` file, from a diff for example. Others may count on these:

| Context | What shows |
|---|---|
| `{file: 'src/icons/cup.svg'}` | The drawing in the editor |
| `{folder: 'src/icons'}` | The wall, with that folder |
| `{run, task, file}` | What a run of forge changed, before and after, or one task of it, beginning with a drawing. Only `run` has to be there |
| `{make: 'words'}` | A way to make new ones: `words`, `picture`, `icons`, or `pack` for the icons of an app |

**One more** check is a function in `CHECKS` (`doc/check.js`) that answers what is wrong, where, and what mends it. One
more kind of code is an entry in `CODES` (`doc/export.js`), and one more place for an app's icons begins in `TARGETS`
(`doc/pack.js`).

## What it does not do

- The tracer turns soft shadows and blurs into bands of colour, and lines finer than half a pixel can break up.
- Words on the canvas are as this browser sets them. A drawing with a font that others lack says so among its checks.
- It does not turn lines or words into shapes.

## Trying it

- `npx vitest run src/extensions/svg` in `dash/web`: the geometry, the document, the tracer, the tools and the pages.
- `node e2e/extensions.mjs` in `dash/web`: the studio in a real browser, on a project of 309 drawings.
- `forge dash ext dev dash/internal/extensions/builtin/svg` loads this folder in the running app and reloads it on every
  save.
