# The high-poly step of Model: what it is, and the contract between its parts

The user asked (31 December): modelling for games goes through a step "High-poly modeling / sculpting: add bevels, organic creases,
and micro-detail (e.g. in ZBrush or Blender) without worrying about game frame budgets". Model can do it up to 250,000 faces a
body. The user wants all that is missing, in ONE new pull request into `dev`:

1. up to 1,000,000 faces a body; 2. sculpting with pictures of one's own; 3. detail levels: change the large forms while the fine
detail stays on top; 4. a high-poly mark, and the sculpt paired with its light version; 5. a guide to the whole way of a game asset
in the skill; 6. drawing the edge flow of the light version.

**Read `CONTRACT.md` beside this file first**: how the extension hangs together, house style, working rules. It was written for the
last build: where it names the branch `model-studio` read `model-high-poly`, and an extension may have 96 tools now (36 are taken).
Rule above all: **whatever a person can do in the page, an agent can do by a tool, and the other way round**, as one undo step, in
readable text in `scene.json`.

Before you open or search any file, run the one command that fits the question, then read every file range it names in one turn:
`ripwire . --for='<the question or change in plain words>'`, `--defs=X`, `--callers=X`, `--impact=X`, `--grep='<text>'`,
`--exemplar='<what it does>'` before you write something new, `--edit-check=X` after you changed a function. Quote globs (zsh). Before you
say done run `ripwire . --quality-delta` once and fix the rows that gate.

## Parts and files

| Part | Branch | Owns |
|---|---|---|
| SCALE | `model-high-poly-scale` | `geo/limits.js`, `surface.js`, `body.js`, `volume.js`, `remesh.js`, `finer.js`, `fewer.js`, `fit.js`, `make.js`, `build.js`, `bench.js`, `worker.js`, `shown.js`, `tree.js`, `faults.js`, `in/files.js`, `view/stage.js`, `view/held.js`, how `paint/ground.js` and `coats.js` cope with a million faces |
| BRUSH | `model-high-poly-brush` | `geo/brush.js`, `geo/pattern.js`, `geo/ops/sculpt.js`, `displace` in `geo/ops/deform.js`, `ai/sculpt.js`, `view/sculpting.js`, new `geo/picture.js`, `skills/form` |
| PAIR | `model-high-poly-pair` | `doc/scene.js`, `doc/check.js`, `doc/edit.js`, `ai/paint.js` (bake), `ai/tools.js`, `ai/words.js`, `out/`, `view/outliner.js`, `view/inspector.js`, `view/menu.js`, the new tool `light`, the new skill `skills/game`, `agents/modeller.md`, `README.md` |
| FLOW | `model-high-poly-flow` | new `geo/flow.js` and what it needs, new `geo/ops/flow.js`, new `ai/flow.js`, the new tool `flow`; later the page for it |

Touch a file of another part only where you must, and then as little as you can: say so in your report.

## 1. SCALE

- `LARGEST` becomes 1,000,000 and **everything that can meet such a body copes**: made, remeshed, subdivided, sculpted by hand and by a
  tool, looked at, pointed at, selected, checked, baked from, reduced, exported, saved with `bake what: form` and opened again.
- Measured on this Mac with Node before you began: at 1.5 million faces `begin` takes 0.7 s, a dab 9 ms (65 ms the slowest), the end of
  a stroke 0.4 s, `bodyOf` 0.1 s, and the process has 3.4 GB. At 390,000 `fewer` to 5,000 takes 6 s. A page has about 4 GB for a tab:
  a million faces with an undo or two must stay well below that. What is kept (`ROOM` in make.js, `KEPT` in ops/sculpt.js) has to go
  by room, not by number.
- `remesh` stops at a grid of 24 million places (`volume.js`): a ball of 1 m at 1.8 mm needs 180 million. Make the grid sparse (only
  blocks near the skin), or another way that keeps what remesh promises: closed, even, nearly all quads, sharp edges kept, `faces` met
  within a few percent, and no body that works today gets another mesh than before (the same file always gives the same body).
- Targets, measured in a real browser by a script you leave in the tests or in e2e: remesh to 1,000,000 below 25 s in the worker; a dab
  at 1,000,000 below 16 ms in the middle; the first picture after opening a frozen body below 5 s; `fewer` from 1,000,000 to 10,000
  below 20 s. Where you cannot reach one, say the number you got.

## 2 and 3. BRUSH

- **Pictures.** `context.pictures` = `{ [file]: { width, height, data: Float32Array 0..1 } }`, decoded before the body is made and part of its
  key, as `context.others` is. A picture is read in its full depth: 8-bit greys of a height picture make terraces, so 16-bit PNG has to
  come through as 16 bits, and an 8-bit one is evened out by less than one step. A field that names one is `{ kind: 'text', refers: 'picture' }`.
- Brush `stamp`: presses a picture into the surface at a place, or again and again along a path: `file`, `radius`, `height`, `turn`, `ground` (the
  grey that stays where it is: 0.5 or 0), `spacing`, `scatter`, `follow`. It lies as it was drawn on what is flat and is not smeared on what is curved.
  And brush `pattern` with `file` in the place of `pattern`: the picture again and again over the surface, without seams where it can be.
- `displace` (the change of a whole body) takes `file` too, by the body's own uv or from the sides.
- Everything that a hand does in the view gives to the last bit what the file gives later.
- **Detail levels.** A stroke may say `keep: 0.02`: all that is smaller than 2 cm stays as it is and rides on top, turned with what lies
  beneath, while the brush shapes the form below. It works on any mesh, also one that was brought from a file, and needs no levels that
  somebody made before. In the view: a slider or steps "Large forms … Fine detail" in the brush's pane, and a way to see the body without
  its fine detail while one works on the large forms. As one stroke each, in the order in which they were made.
- The skill `form` and the guide tell how: large forms, then `keep`, then stamps.

## 4 and 5. PAIR

- On an object: `"high": true` says that this is a high-poly body, for baking and not for the game. `"looksOf": ["Helmet high"]` on another says
  which bodies it takes its bumps and colours from (a names field, `refers: 'object'`, so that renames go along).
- The check: a high body is never "heavy"; a light one that nothing was baked on, or whose sculpt changed since the bake, is told of; so is a
  light one that has more than its `budget` (triangles) when it says one.
- `bake` without `from` on a body with `looksOf` takes those. `export` and the files of `for` leave high bodies out and say so; `high: true` takes them along.
- New tool `light`: makes the light version of a high body in one go: `{ object, triangles, name, flow?, bake?, size?, occlusion?, for? }`:
  even low mesh, uv, paired, marked, in the same place, baked, the high one hidden; and again on the same name renews it. `flow` hands over to FLOW's
  change (below) where the user or agent has drawn lines; without it `fewer` or `remesh` does it, whichever keeps the outline better.
- The page: a mark in the outliner and the inspector, a switch High / Light / both one over the other, `Make the light version…` and `Bake again` where they belong.
- Skill `skills/game` (read by the Modeller, and copied to `skills/forge-model/references/game.md` as the others are): the whole way of a game asset
  from rough form over high-poly, light version, uv, bake, texture, export with a preset, with budgets, what goes wrong and how to see it, and two tested
  recipes (a hard-surface prop, an organic one). The guide topics, the Modeller, the chat's starters and the README tell of it.

## 6. FLOW

- A change `flow`, group `remesh`, heavy: gives a body a light mesh of four-cornered faces whose edges run along lines that somebody drew, and
  along its own form where nobody did. `over`: takes its form from another object instead of itself, so that a light body is an object of
  its own: `{ "name": "Head", "shape": "mesh", "modifiers": [{ "kind": "flow", "over": "Head high", "faces": 3000, "mirror": "x", "lines": […] }] }`.
  Lines, each on the surface: `{ "path": [places], "closed"? }`; `{ "ring": place, "way"? }`, where a plane through the place cuts the body: round a neck,
  an arm; `{ "round": place, "radius", "rings"? }`: rings about an eye or a mouth; `{ "sharp": 40 }`: its sharp edges. `dense: [{ "at", "radius", "times" }]` has smaller
  faces there. Field-aligned quads (as Instant Meshes does it: an orientation field, a position field) held to the lines; closed bodies stay
  closed; mirrored ones are the same on both sides to the last bit; the same input gives the same mesh.
- A change `lay`, group `mesh`: lays faces on another body by hand: `{ "over", "faces": [ { "quad": [4 places] }, { "strip": path, "width", "count" }, { "ring": …, "width",
  "count" }, { "patch": [four sides, each a path], "along", "across" } ], "weld": 0.004 }`: corners go to the surface of `over`, and to points that are there already.
  `move`, `slide` and `relax` get a field `on`: what they move stays on the surface of that body.
- New tool `flow` that makes or changes such a light body from what an agent says, and answers with: faces, how many have four corners, where
  the points are that do not have four edges, how far it lies from the sculpt (mean and largest, where), and a picture with the mesh on it.
- The page (a second step, when the geometry stands): in the way `Mesh` of a light body its sculpt shows beneath; one draws lines and sees the mesh
  follow, lays quads with a pen, strips and rings by dragging, and moves points that stay on the surface.

## Working rules, beside those of CONTRACT.md

- Worktree `<old worktrees>/<part>`, on your branch, `node_modules` are there. Never touch another worktree.
- The computer is shared: at most 2 test workers, keep every command below about a minute, run independent ones side by side, stop only
  programs that you started, by their id.
- No tests of the whole repository. Your own, and at the end those that CONTRACT.md names.
- Never send anything about the user or the project to an outside service. Do not push, open or merge a pull request.
- Write your numbers down as you measure them. A claim in your report without a number, a test or a picture that you looked at is marked as such.
