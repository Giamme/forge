**Eight of the ten are mended and proved. Item 3 is only partly mended, and item 10 could not be done for Firefox, which is not on this machine.** Last commit: `7c4ac95cc` on `model-high-poly-polish` (14 commits since `c615cffdb`). The tree is clean and nothing is pushed.

All 50 `model-*` test files pass on the last commit (1,201 tests, all the named ones among them), and the linter is clean. The skill "form" is corrected and the references are made anew.

## The ten

**1. Prints along a drag: mended.** The prints that wait are shown first and pressed in bit by bit.
- Measured in Model's real page in Chrome, bolts along a drag from 160,000 faces. From 240,000 there is no room for a bolt below this branch's limit of 250,000 faces.

| Sculpting per picture | Before | After |
|---|---|---|
| median | not noted | 11.3 ms |
| 90 % are below | 178.7 ms | 17.4 ms |
| longest | 261.6 ms | 35.8 ms |

- One print still costs 201–323 ms in all, now in slices.
- Hand and file give the same body to the last bit (test).
- Left over: once the brush is up, one picture still takes 267–483 ms (633 before). That is finishing and writing, not prints.
- Pressing again while prints wait finishes those first, which blocks for a moment.

**2. Ragged walls: mended.** How far wall faces look aside:

| Height at radius 0.2 m | Before | After |
|---|---|---|
| 0.01 m | 6.5° | 2.4° |
| 0.04 to 0.2 m | 7.1–7.2° | 1.4–1.5° |

- The new tests fail on the old version.
- Left over: 4 of 6,363 wall faces on a plain slab lean up to 87° (about 1 mm²).

**3. Light on a round edge: only partly mended.**

| Unevenness | Before | After | `remesh` first |
|---|---|---|---|
| beside a stamp | 0.92° | 0.77° | 0.18° |
| beside "draw" | 1.26° | 0.72° | 0.19° |
| "draw" with 5 mm detail | 1.20° | 0.81° | 0.18° |

- The worst single spot beside a stamp got worse: 3.5° to 4.1°.
- In pictures of polished metal the lower line of the highlight is straight now. Where the round meets the flat top it is still ragged. Dull material shows nothing.
- About 40 % of the rest comes from how `finish()` in `geo/body.js` weighs faces. Weighing by angle alone gave 0.45–0.50° in a scratch copy. I left it, because it is SCALE's file and changes the look of every body. The remainder I put down to the change from coarse to fine mesh, which I did not test.
- The skill therefore still advises `remesh` first, now only for shiny boxes.

**4. Flat preview: mended.** It lies on the surface like a cloth.
- It is off by 0.2–3 % of the radius on average, and 12.8 % at most on a hard edge. The flat card stood off by 20–73 %.
- I looked at it on a ball and round the edge of a box.

**5. Drag wider than the brush: mended.** The brush now pushes on what lies ahead.
- Edges folded over at 1.5 / 2 / 3 radii: 8 / 6 / 20 before, 0 now. With pores and "keep": 8 / 16 / 28 before, 0 now.
- Mirrored sides no longer pass through each other.
- With "keep" at 3 radii, 37 edges are still sharper than 60° (77 before).
- Cost: a step of a very wide grab (radius 0.3 m, 240,000 faces) takes 22–43 ms (7 before), and 38–56 ms with "keep" (20 before).

**6. Crinkles: mended.** There were two causes: a crease where the mirrored sides overlap, and points that were paired with a wrong partner across the middle.
- Sharp edges after four strokes with "keep" on both sides: 65 before, 4 now, the same as on one side.
- I looked at the picture, and there are tests.
- "inflate" overlapping four times still leaves 26 sharp edges in the middle (37 before).

**7. "light" and forms: mended.** The light body moves along with the forms of its sculpt, and so do clips.
- The answer says how far each form moves it. A form finer than its faces is left out, and the answer says so.
- Example: 89.6 of 90 mm. In a picture a smile looks alike on 125,298 and 3,000 triangles.
- This adds a new readable change, `like`, in `scene.json`.

**8. Handles of a hidden body: mended.** They are gone, and grabbing says why nothing can be taken. The tests fail without the mend.

**9. Missing tests: written, and the drop was tried in Chrome.**
- Tests cover picking a picture of the shelf by its name (tool and page) and dropping a file.
- In the real page, a dropped file became a stamp and was pressed in.
- A misleading "stands here" ring during that drag is gone. Only a picture proves that, no test.

**10. Other browsers: WebKit yes, Firefox no.**
- `npx playwright` is not installed in this project. WebKit 18.0 was in the cache, and I ran it with the Playwright of another project on this machine, only reading from it. That is not today's Safari.
- Stamp, keep and "light" all work there, and hand and file agree exactly.
- Sculpting took 11 ms (median) and 16 ms (90 % are below), but one piece took 78 ms, over your 50.

## Doubts
- **Existing models change a little.** Files with stamps, "detail" strokes, overlapping mirrored strokes or long grabs (beyond about 0.55 radii) are played again by the new rules.
- **I made a bug on the way and mended it.** After "pattern", ten faces were drawn stale until the finished body arrived. `model-byhand` caught it, which is not among the named tests.
- **An older bug is mended too.** The first stroke on a body did not show until the brush was up.
- **`ripwire --quality-delta` still has rows that gate.** I ran it three times, the first on the wrong range. Left are:
  - two functions one over the limit (`bad`, `curve`)
  - two long classes (`Sculpting`, `Stamp`)
  - four changed signatures
  - look-alike one-liners, some of them in unrelated extensions
- **No changelog fragments are written,** though the hook asks for them. That is left to whoever puts the PR together.
- **A slip:** early on I wrote one scratch file, `base.mjs`, into `<old folder>/forge`. I removed it, and nothing else there was touched.

## Files of SCALE's
Only `geo/fit.js` (244 lines added, 90 removed), so expect a merge there. `surface.js`, `body.js`, `make.js`, `remesh.js`, `volume.js` and `view/live.js` are untouched.

Pictures are in `<old scratch folder>/polish-ten/out/` (the folder above it is 36 MB and can be deleted).