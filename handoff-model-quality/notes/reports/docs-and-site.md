The changelog, docs, site page and pictures are written and committed on `model-high-poly-docs`; the last commit is `ebbbf3043`, and the worktree is clean. While taking the pictures I found that **the app refuses the extension as it is joined now**. I changed no code.

## Faults found in the joined work
1. **The app does not run Model at all.** In `dash/extensions/model/forge-extension.json`, `/tools/flow/input`, the fields `lines` and `dense` use `anyOf`, which `dash/internal/extensions/tools.go` does not know.
   - `forge-dash ext check extensions/model` says "1 problem(s), the app would not run it".
   - `internal/cli/ext_test.go:462` goes over all extensions, so I expect it to fail in CI. I did not run it.
   - Mend: leave `anyOf` out of both and keep the description, as `mirror` does. I did that in my own copy, and the app took it.
2. **A baked picture above 2 MB is never shown.** The light body is white for a person and grey for an AI, and the check says "helmet-colour.png cannot be read as a picture".
   - I saw it with `light` at `size: 2048`, where the colours were 2.1 MB and the bumps 2.9 MB. At 1024 all was right.
   - Cause: `bytes()` in `doc/library.js` asks `forge.files.read`, which stops at 2 MB, because only 3D files are listed with their address.
   - `files.list` gives an address (`~project/…`) for the picture, and fetching that worked.
   - `bytes()` is the same in dev, but `light` takes 2048 by itself from 8,000 triangles on.
   - Proof: `<old scratch folder>/docs-pics/big.png` against `<old scratch folder>/docs-pics/small.png`.
3. **Small: the pane of a light body says "5 points, 5 faces" under Mesh.** That is the plain shape without its change (`view/about-object.js:166`).
4. **Small: the light mesh of my helmet has flaws.** For `light` with `flow` and `mirror: "x"`, the check told of 24 faces without area and a surface that runs through itself.

## Files
All paths are under `<old folder>/docs`.

**Changelog** (`2ba2429a7`, in `.changelog/unreleased/`)
- New:
  - `20261231-190000-model-stamps.md`
  - `20261231-190500-model-fine-detail-stays.md`
  - `20261231-191000-model-light-version.md`
  - `20261231-191500-model-hidden-has-no-handles.md`: a mended fault; 0.50 has the same code for the handles.
- Changed:
  - The fragment on a million faces no longer says "250,000 before" or tells of frozen bodies, since no release had either.
  - The edge flow fragment has one commit more.
  - The earlier sculpt fragment says sixteen brushes.
- `changelogger check` still names nine commits without a fragment. All nine came from dev and are other people's.

**README and pictures** (`667ecbdab`)
- `dash/extensions/model/README.md`: 38 tools (it said 37; the manifest has 38), a million faces, and the new picture.
- `dash/docs/media/ext-model-sculpt.webp` and `ext-model-sculpt-light.webp` are new, 1240 × 775, 67 and 73 KB, smaller than the dragon's. They show a brass diving helmet with the edges of its light version over it.
- `dash/docs/media/model.webp` (the robot) is made anew, 61 KB instead of 75. The old one was from before the ways to work by hand.
- `ext-model*.webp` (the dragon) stay. I opened the same model in today's page, and it still looks so.

**Docs** (`97120d775`)
- `docs/extensions.md`: the entry for Model.
- `docs/dashboard.md` does not tell of Model, and `dash/docs` has only pictures, so there was nothing to change there.

**Site** (`ebbbf3043`)
- `site/pages/docs/ext-model.html`: sixteen brushes, stamps, detail that stays, 38 tools, and a new part "From a sculpt to a game" with the picture.
- The short captions on the home page, the app page and the extensions page are still true, so I left them.

`test_site` passes, and so does `go test ./internal/extensions -run 'Docs|Reference|Manifest'`. I looked at the site page in Chrome at 1440 and 390 wide, in the dark and in the light.

## What is generated, and how
- **The site** is built by `python3 site/build.py` into `site/_site`, which git ignores. It copies the pictures out of `dash/docs/media` by itself, so nothing built is committed.
- **The pictures** come from the app itself, in a box of its own with an invented project. The extension was that of `check`, with the mend of fault 1. The app's binary was a copy of the one in `forge-design`, not built from this branch. I hid the version number in the status bar.
- **To take them again**, the scripts are in `<old scratch folder>/docs-pics`. Put a `forge-dash` binary beside them.
  - Start `serve.mjs`, and send the others through `do.sh`.
  - Helmet: `final.js`, `light.py`, `fin.js`, `snap2.js`, then `cwebp -q 78 -m 6`. `final.js` and `light.py` call the model `divers-helmet`; I renamed its folder to `diving-helmet` before the last pictures.
  - Robot: `robot.js`, `robot2.js`, `robot3.js`, then `cwebp -q 82 -m 6`.
- The numbers in the site's caption are from the page and the tool's answer: 675,958 triangles for the sculpt and 3,474 for the light one.

## To do again once the hand's edge flow is joined
- **Three texts say that the AI does it**, and need the hand's way:
  - the fragment `20261231-184500-model-edge-flow.md`
  - "Draw the edge flow" in the README, and perhaps its bullet on Mesh
  - the bullet "For what bends" in `ext-model.html`
- **"How it is built" in the README**: new files of `view/` belong in its table.
- **Where Edge flow, Lay faces and Points would show**: in a picture of the way Mesh, with the light body picked. It would go under "Draw the edge flow" in the README, and after the list in "From a sculpt to a game" on the site. The same helmet would do, with lines round its windows.
- **The helmet's and the robot's pictures** show the way Objects. They need renewing only if the part "For a game" or the bar changes.

My notes are in `<old scratch folder>/check/docs.md`. The programs I started are stopped, and the box and the binary are deleted.
