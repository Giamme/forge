The smoothing brush no longer leaves dots. It is even along its way at any speed and spacing, with `keep` and without, and mirrored. A dab is quicker than before. Last commit: **b7aa0bd14** on `model-high-poly-core` (6 commits, tree clean, nothing pushed).

## Cause (confirmed)
Your guess was half of it.
- `soften` smoothed again, at each press, what the press before had already smoothed.
- Its share `(f - most) / (1 - most)` is exactly 1 on the middle of the way at every press. So the middle took all of each extra smoothing, while points one or two edges aside took almost none. That made one dot a press.
- For the same reason, how much a stroke smoothed depended on the speed of the hand.
- `faired` does not settle in its 40 rounds on a fine mesh. At 64 edges a radius, small bumps came out as pits (-12 %).

## What changed
- **Smoothing:** it goes from where the surface was before the stroke, by a weighted mean, as the other brushes do. The mean is even for every falloff.
- **Fine meshes:** the brush has a smoothing of its own (`melted` in `geo/brush.js`) that settles there. The modifier `smooth` still uses `faired`; four bodies I compared, closed and open, are the same to the last bit.
- **Mirror, all brushes that press (draw, clay, …):** a mirrored stroke through the middle was up to half as high again beside it (draw: 12.8 mm became 19.5 mm). This came in with 5039443f8. It is now the same height all along.
- **Mirror, ends:** where a stroke ends right beside its other side, the gap between them closes when the hand goes up, so one sees a small change at that moment.
- **Small ones:** `Surface.about` replaces two copies of one loop (`surface.js`, `riding.js`), and `slots` is exported from `large.js`.

## Numbers

Unevenness along the way, on a flat piece with a 10 mm ridge, radius 100 mm:

| | before | after |
|---|---|---|
| usual falloff | 0.21 to 0.45 mm | at most 0.037 mm |
| `keep` | 0.20 to 0.39 mm | 0.06 mm (this is the form's own, not the presses) |
| mirrored, through the middle | 0.81 to 0.94 mm | at most 0.061 mm |
| falloff flat | 0.98 mm | at most 0.037 mm |
| ridge left, slow or quick hand | 4.7 to 5.2 mm | the same within 0.03 mm |

How far points stand out of those round them, on a bumpy ball. What is left after is mostly the ball's own form:

| | 1,000,000 faces | 240,000 faces |
|---|---|---|
| usual falloff | 0.31 → 0.10 mm | 0.42 → 0.26 mm |
| `keep` | 0.35 → 0.17 mm | 0.45 → 0.35 mm |
| mirrored | 0.79 → 0.10 mm | 0.68 → 0.26 mm |
| falloff flat | 0.87 → 0.10 mm | 1.01 → 0.27 mm |

- **Dab of the smoothing at a million faces** (`million.mjs`, Chrome): 11.5 to 11.8 ms before, 8.6 ms now. The other brushes are the same or slightly quicker. That script also confirms that hand and file give the same body.
- **Strength:** about as before up to some 60 edges a radius. With a brush wider than that on a million faces, one stroke takes off less of the wide forms: at 80 edges a radius, 46 % of a wave as wide as the radius is left, before about 30 %.

## Other brushes
Flatten, scrape, fill, clay, crease, pinch, draw, inflate and layer are even to 0.0000 mm along the way. With `keep` they show 0.01 to 0.4 mm. It is nearly the same at every speed, so it comes from the form that `largeOf` finds and not from the presses. I left that alone.

## Proof
- **Tests:** ten new cases in `model-folds.test.js`. I ran nine of them against the old brush and eight failed; the ninth (smooth through the middle of a mirror) passed there too. The tenth, falloff flat, I added later and did not run against the old brush; the script measured 0.98 mm there.
- **Picture, light from the side, before on the left:** `<old scratch folder>/check/core-smooth-side-light.png`. The row of dots and the mirrored line are gone.
- **Runs:** model-sculpt, stamp, million, folds and mesh pass, and the linter is clean. byhand, print, pair, dropped and edit pass too. In model-scale one test failed (below); its five digest tests pass since.

## You should know
- **A test was already red on `model-high-poly`:** "a sculpt of four strokes comes out as it did before" in `model-scale.test.js`. Since 0e1a43dda, a stroke with `detail` gives another mesh than on dev. My change alters that digest too, so I set it to today's value and said why in the comment. Whoever did 0e1a43dda should say whether that change was meant.
- `ripwire --quality-delta` over the branch still has gating rows, among them `cooled` and `spread` as alike and `slots` as newly exported. One function shared by the first two made a dab half as long again, so I kept both; the comment says so.
- I wrote no changelog fragments, as sculpting was never released.

Notes and scripts: `<old scratch folder>/check/core-smooth.md` and the folder `smooth` beside it.