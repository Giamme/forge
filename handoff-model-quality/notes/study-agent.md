# agent: why the maker stopped, and what would have it go on (begun 21:08, 31 Dec)
Nobody had left a file before me.
## Diagnosis (read: 6 skills, modeller.md, words.js, manifest, check.js, beside.js, look.js)
- The goal picture is the maker's own crate one level up: same places of dents, same framing (corner/front). So 1:1 comparable.
- Maker: 9 objects in the sculpt (Shell, guards, bolts, side bolts, latch plate, latch lever, mounts, handle, skids). Goal: about 45 kinds of parts, 180+ copies counted on the two views.
- EVERY number an agent is told is a ceiling, none a floor:
  build: "five to fifteen parts", "few small ones", "What can go?", "Keep it light", "500 to 3,000"; looks: "Three to five" materials, "Four to six layers do", "Quiet beats loud";
  game: crate 500-3,000 tri / 512-1024 px, "A crate is a box with a bevel: 44 triangles", "A box needs few"; check: heavy/fine/budget push down, else "X is fine: the check finds nothing";
  light: 5000 tri, 1024 px when left out; modeller: "Two or three rounds are usual", "Mend the worst thing", "Would somebody know what it is?" (= recognisable, not good).
- game gives 500 px/m "seen from a few steps": goal needs ~2000-4000 px/m (label text 3 mm high). Maker's crate: 2048 px on 5.0 m2 of surface.
- Nothing about: collecting the real thing's parts, function, label/print layers (barcode, plates), story of wear in depth (dent = chipped paint + bright rim + rust), light for a hero picture, or a list to judge by from near.
- `look beside` compares OUTLINES only, whole picture, one side; a picture with two views on it or a grey background with a shadow is not found. No near pairs, no measure of detail, no light.
## Measure (goal/agent/bands.mjs: share of light-dark per width, DoG bands of the front view at the same scale, 586 px/m)
rms per band 2/4/8/16/32 px (= 3/7/14/27/55 mm): goal front 10.9/5.6/6.9/8.0/8.2; maker's SCULPT 6.3/5.1/7.3/8.7/10.4. Quiet quarter of the front panel: goal 3.0/1.1/1.0/1.2/1.7, maker 0.9/0.6/0.8/0.9/1.3. Latch 2 px: 18.0 against 6.8; guard 12.2 against 5.3.
=> the large forms are as good as the goal's; ALL that is missing is finer than 1 cm. An agent can be told so by numbers.
Page of my own: port 47833 (desk.mjs), call.sh, put.sh (pictures), puts.sh (text).
Plan: crate by new words with present tools (crate.mjs -> calls), then prototypes: check with a level, look beside with part + detail, skill 'finish'.
## Taking the agent's part with NEW words and the PRESENT tools (21:20)
goal/agent/crate.mjs writes one scene (124 forms, 24 bolts, 100+ rivets/screws, latches with bail and lever, lamps, valve, louvre, labels with barcode as thin bodies, layered paint: steel/old rust/primer/paint/runs/grime). ONE create, 255,000 triangles, 35 s for the first picture under load 180. First try (pics/a-front.png, a-corner.png) is already far nearer the goal than the maker's after a whole evening => "it had more in its hands" is PROVEN.
Trap: `bevel` with sharp:35 over all edges after a boolean through a rounded edge: "at most 0.000124 fits" -> whole bevel refused, body shown without it, only `check` says so. Bevel first, boolean with bevelled cutters after.
Worse than goal in a-*: green too bright, rust too much and orange, edges outlined like a cartoon, letters collide, floor too light.
