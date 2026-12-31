All five hands for the edge flow of a light body work in the page, and everything is committed on `model-high-poly-page`. Last commit: 09c792006 (11 commits since c6b47e4c4). The worktree is clean and nothing was pushed.

## What works

The way in is `Draw the edge flow…`: in the pane and menu of a sculpt, or of its light body. It begins a light mesh as one step where there is none, with a mirror if both sides are alike. `Lay a light mesh by hand…` begins an empty one. In the way Mesh there are then three parts, **Edge flow**, **Lay faces** and **Points**, and a line over the view that says what comes next.

1. **Seeing both:** Light / High / Both stands in the bar. The light edges lie over the sculpt with a pale line under them.
2. **Lines:**
   - A line is a drag, a ring round a limb is one press (or a drag across it), and rings about an eye are a drag outward. Smaller faces are a drag too.
   - Lines are picked, pulled by dots, bent and deleted. The number of faces, rings and "smaller" are number fields.
   - The mesh is made in the worker, and the strip says "Making the mesh…".
3. **Laying:** a quad by four presses or by pulling an open edge out, rows, bands, and a field between four corners. A field's sides follow open edges or a drawn line. What will be laid shows before one lets go.
4. **Points:** move, slide (Shift G) and even out (Shift E) stay on the sculpt. The switch is on by itself. All of it goes to both sides.
5. **How good it is:** faces with four corners, points without four edges (marked on demand in two colours), distance to the sculpt, and a button that turns the view to the worst place.

Every tool is a visible button with a key, and the keys are in the help.

## How it is proved

- **Tests:** the new `model-edgeflow.test.js` has 41 tests: what is written, one undo step each, and both sides alike. The object equals what the tool `flow` writes for a line, a denser place and the number of faces, and what the tool `mesh` writes for a laid quad. Other hands are tested on what they write only.
- **Contract tests:** model-mesh, model-ai, model-scene, model-shapes and model-check passed on the code before the last commit. That commit touches only `view/meshing.js` and its test; after it I ran model-mesh, edgeflow, byhand, pair, menu, studio and hands again, 173 passed. The linter passes and the references were made anew.
- **Real browser (headless Chrome), pictures looked at:** the head through all three parts, and the toad through its edge flow, its marks and the look at the worst place.
- **Speed over a sculpt of 235,984 faces** (not quite 250,000): the middle time between pictures is 16.7 ms for every hover and drag, also while a mesh is being made. That is the screen's own rate, so slightly above your 16 ms. The page's own work in the middle is about 5 ms or less.
  - Dragging a band is the slowest, with about 20 ms of work in its slowest pictures.
  - Letting go of a band held the page for 128 ms once.
- **A mesh of 3000 faces** follows in about 2 s.

## Faults found on the way and fixed

- **A denser place without `times` hung the maker for good**, for an agent too, because the file drops the default. The fix is in `geo/ops/flow.js`, the other builder's file: one constant and one expression.
- **Dragging one picked face moved only one of its corners**, on any body and before my work. Fixed, with a test in `model-byhand.test.js`.
- **A mesh with nothing in it could not be said.** Now `"points": [], "faces": []` is allowed.

## What does not work, and doubts

- **Lines drawn after hand edits:** moves, deletions and laid faces come after the flow. A new line can leave them where they no longer fit, with red edges. The page says so; it does not mend it.
- **Rings through the middle with no `way`**, as an agent may write them, may be shown a little differently from how the change makes them. Rings drawn by hand always write their way there.
- **The outline of a denser place** is jagged where the sculpt folds, as at the toad's eye.
- **Soft moves near the middle** with both sides on may count twice for points that both sides reach. Not tested.
- **A band about an eye** is written as `ring` on one side and as a closed `strip` on the other, so that both begin at the same place.
- **Not done or not looked at:** `dash/web/e2e/model.mjs` is not extended and was not run. I did not look at dark theme, high contrast or WebKit. Laying and moving points were not tried on the toad.
- **`ripwire --quality-delta`** still has gating rows, mainly the size of `Meshing`, `Shift` and `WAY_COMMANDS`, the complexity of `paint`, and chance likenesses of very short functions.
- **Changelog:** I added no entries, because no commit of this branch line does. A hook asks for them, so whoever merges should decide.

## Files outside view/ that I touched

- **Extension:** `geo/ops/flow.js`, `geo/shapes.js`, `geo/worker.js`, `geo/bench.js`, `doc/fields.js`, `ai/words.js`, `model.css`, `README.md`, `skills/game/SKILL.md`, and the generated `format.md` and `game.md` in `skills/forge-model/references/`.
- **Tests:** `model-edgeflow.test.js` (new), `model-byhand.test.js`, `model-kit.js` (its worker measures too), and `model-pair.test.js` (two menu lists that grew).
- **New in view/:** `beneath.js`, `tracing.js`, `pen.js`, `flowing.js`, `laying.js`, `staying.js`, `goodness.js`, `about-flow.js`, `flow-start.js`.
