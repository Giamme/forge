---
name: game
description: The whole way of a game asset, from the rough form over a high-poly sculpt to a light version with baked bumps and colours, exported for Unity, Unreal, Godot, glTF or the web. How many triangles and pixels props, weapons, characters and phones have, what goes wrong on the way and how to see it. With three tested recipes. Use when a thing is for a game or a phone, when a sculpt is too heavy, and for all that is about high-poly, low-poly, baking and normal maps.
---

# From a sculpt to a game asset

A game draws hundreds of things sixty times a second, so each has few triangles. What is finer than those is a picture of
bumps. So the thing is made twice: **high-poly**, with as many faces as it likes, and as a **light version** in the same place,
which wears what the other looks like. Only the light one goes into the game. The sculpt stays in the model: change it, bake
again, and the game has it.

## Which things need it

| It is | Then |
|---|---|
| seen from near, with dents, folds, scales, bolts, letters | the whole way below |
| a machine, a case, a tool, a piece of furniture of many parts | build it fine (skill `model-build`), put all in one group, and `light` the group |
| meant to look low-poly: a tree of cones, a toy | build it light at once, no sculpt, no bake |
| only ever far away | build it light, and give it a material |
| for a printer or a film | the sculpt itself: `export` with `high: true` |

## The way

**The fine one comes first, and it is never too fine.** How good the game's version looks is settled there: a bake shows what the fine body
has and nothing else. A plain box with a texture, "to save triangles", bakes to a plain box. Finish it as skill `model-build` has
it, through three rounds of `review`, and only then make it light.

1. **The rough form**, of balls, boxes and tubes (skills `model-build` and `model-form`), in real metres. Look at its outline from
   three sides: whatever comes later, that stays.
2. **High-poly.** Give it a name that says so, "Helmet high". `remesh` it finely, `smooth` it by about three of its edges (a new mesh has small steps), sculpt the
   middle forms, then the fine ones. Do not save faces here: `check` leaves alone what says `high: true`. A body may have a
   million: leave half of them for stamps and letters, which make the mesh finer where they are.
3. **Its colours**, by `texture` and `paint`, on the high one: rust in its hollows and worn edges then know where those are.
4. **`light`**: `{ "object": "Helmet high", "triangles": 5000 }`. It makes the body "Helmet", bakes bumps, colours and hollows
   onto it, marks and hides the sculpt, and answers with a picture of both, and of the edges of the one over the other.
5. **Look at it** as below. Other numbers are the same call again: what you did to the light body since stays.
6. **Changed the sculpt?** `check` says that the bake is old. `{ "object": "Helmet" }` for `bake` is all it takes: it knows
   from what, how large and how dark.
7. **Bones** (`rig`) and movement are for the light one. Forms, a smile or a blink, are made on the sculpt: `light` has the light one
   go along with them, says how far, and leaves out what is finer than its faces. A clip that moves the sculpt's moves both.
8. **`export`** with `for` your program writes the pictures as it takes them, and a .glb. High-poly bodies stay out by themselves.

## Budgets

Triangles of the light version, for a computer or a console. For a phone or a web page take a quarter to a half of them.

| What | Triangles | Its pictures |
|---|---|---|
| a small thing: cup, book, stone, bottle | 100 to 800 | 256 to 512 |
| a prop one walks up to: chair, lamp, barrel, tool box | 2,000 to 8,000 | 1024 to 2048 |
| a large one, or with much in its outline: engine, statue, chest with guards and latches | 5,000 to 15,000 | 2048 |
| a thing that is shown by itself, and looked at from near | 20,000 to 60,000 | 2048 for each group of its parts, 4096 where it has words |
| a weapon or tool in one's own hands | 5,000 to 20,000 | 2048 |
| the same in the hands of others | 1,500 to 5,000 | 1024 |
| a vehicle | 15,000 to 50,000 | 2048, one for each part |
| a figure among many | 2,000 to 8,000 | 1024 |
| a hero, or who one talks to | 15,000 to 60,000 | 2048 for the body, one more for the head |

- **On a phone**: a prop 100 to 1,000, a weapon 1,500 to 5,000, a figure 3,000 to 10,000, and all that is in view 100,000 to
  300,000. Pictures of 512 to 1024.
- **The outline decides.** Where it is right in `mode: "silhouette"`, more triangles are not seen. A flat side needs few, a wheel, a
  guard that stands out, a hand and a face need many.
- **A wheel that shows corners has too few.** Look at the largest round part from near: where its outline is a row of straight pieces, give `light`
  twice as many triangles, or make that part a group with a light version of its own.
- **Pixels go by size**: 1,000 to a metre for what one walks by, 2,000 for what one stops at, 4,000 for what is held in the hand or has words to read.
- `budget` on the light body has `check` say when it has more. `light` writes it down.
- **For far away**: `light` again with another `name` and a quarter of the triangles. Hide those that are not to be exported.

## High-poly, so that it bakes well

- **Bumps need a slope.** A groove with walls straight down is not seen in a picture of bumps: let it be a little wider at the
  top. A `bevel` on each edge of the high one, 1 to 3 mm wide for a thing one holds, is what makes a machine look real.
- **From large to small**, each finer by a third. `sculpt` with `keep: 0.02` shapes the large forms while all that is smaller
  than 2 cm rides along on top.
- **Repeated detail is stamped**, not drawn: the brush `stamp` with a picture of the project as `file` presses it in once, or
  along a path with `spacing` and `scatter`; the brush `pattern` and the modifier `displace` take a `file` as well.
- **What only lies on it is a body of its own**: bolts, rivets, buckles, stitches, letters. Put all in one group and give `light` the
  group. Parts that are smaller than a face stay out of the light form, and are in its bumps.
- What has no depth is no sculpting: scratches, stains and print are layers of `texture` and `paint`. Their `height` is baked too.

## The light version

- **`how`**: left out, the best of three is taken. `parts` builds the same parts once more with few faces: edges stay straight,
  bolts round, and what a brush did is on the picture. It is for all that you built of shapes, so leave those shapes and their
  changes in the file instead of turning them into a mesh. `fewer` takes faces of the sculpt away and keeps its edges: what
  came from a file. `soft` leaves out what is finer than its faces first: skin, stone, cloth.
- **What nobody sees from outside is left out**, such as the inside of a closed crate. Should it be opened or walked into, say
  `inside: true`.
- **One thing that opens is several**: a lid, a door, a drawer, each a group with a light version of its own, or nothing moves.
- **Of many parts, early and part by part**: make the light version of one group as soon as that group looks right, look at it, and go on
  with the next. What goes wrong in one is then seen where it is, and a later change makes only one anew.
- **Glass** comes out solid. Keep a pane out of the group: a body of few faces that stays as it is, beside the light one.
- **Small print needs dots**: the answer says which words cannot be read. Say `size: 4096`, or give what bears them (a screen, a
  name plate) a group and a light version of its own.
- **Somebody has them already**: a `person` keeps its rows of faces round eyes, mouth and joints in its light version, with all that was
  sculpted on it, and its face in one piece of the picture. So do not `remesh` it, and leave out `flow`. `eyes` and `teeth` stay objects of
  their own, with `detail: 0`, or 1 where one looks at them from near. A head is good at 8,000 to 12,000 triangles, a figure at 25,000. A
  head that is shown by itself wants `size: 4096` and 20,000 to 30,000 triangles: folds and lids are seen in its outline.
- **What bends** (faces, shoulders, knees) needs rings of faces round its eyes, mouth and joints. The tool `flow` draws them:
  `light` with `flow: { "mirror": "x", "lines": [{ "round": [0.03, 1.6, 0.1], "radius": 0.02 }] }` makes the light body of
  four-cornered faces along those lines. An eye with open lids wants a closed path along their rim, as in the head below. `lay`
  puts single faces down by hand.
- **A person draws it in the page**, and it is the same text in the file: `Draw the edge flow…` on the sculpt, then lines, rings
  and smaller faces by dragging. Say so when somebody wants to place a loop by eye. Read the file again before you go on: lines
  that a hand has drawn are places in `lines` like yours, so `flow` with `add` and `drop` keeps them, and `lines` alone would not.
- **Faces one by one** begin with a mesh that has nothing in it: `{ "shape": "mesh", "points": [], "faces": [], "looksOf": ["Head high"] }`,
  then `mesh` with `lay`. Of a piece that is the same on both sides say both: `lay` has no mirror.
- **By hand** it is another body in the same place and about as large, such as a box with one op of `mesh`,
  `{ "kind": "bevel", "select": { "sharp": 30 }, "width": 0.01, "steps": 1 }`: say `change` with `looksOf: ["Board high"]`, then `bake`.
- **Its pieces on the picture** are cut where it bends sharply. To say so yourself: `unwrap` with `seams`, such as
  `{ "faces": [12, 13, 14], "outline": true }` for one piece; `any` takes several. Best are seams along edges and where nobody looks.
- **An open one**, a cap, a leaf, a shell without a floor, shows its back too: `doubleSided: false` on its material where
  nobody sees the inside.
- Moving the light one moves it away from the sculpt, no more. Bake it all the same: it knows its place.
- Deleted sculpts are gone for good: the light one stays as it is, but nothing can be baked again. Better leave them hidden.

## How to look at it

- **Both side by side**, as `light` shows them, from the same side. Then `change` both to `hidden: false`: the edges of the light one
  lie over the sculpt. Where the outline of the sculpt comes far out of them, it wants more triangles.
- **`map: ["normal"]` is the bumps alone.** Good is an even violet with clean forms in it. Hard steps, speckles and patches of
  another colour are faults.
- **`mode: "uv"`**: squares of about one size, not drawn out, and few seams. Many tiny pieces waste the picture. `flat: true` shows
  the picture itself as a square, with the borders of its pieces.
- **Turn the light**: `world` with `set: { "turn": 200 }`, then look again. False bumps show when the light moves, not in one picture.
- **`mode: "mesh"`**: long thin triangles are fine on a flat side, and wrong where it is round or bends.

## When it goes wrong

| It looks | Then |
|---|---|
| a patch wears the bumps of a part close by (fingers, a strap, teeth) | the bake looked too far: `reach`, about as far as the two bodies are apart, 0.01 for a head |
| holes, or "has nothing before it" in the answer | `reach` is too short, or the light body lies outside the sculpt |
| angular against the sky | more `triangles`: no picture mends an outline |
| bent or slanted bumps near edges and bolts | faces that are too large there: more `triangles`, or `loose: 0` so that they are form |
| shaded like a pillow on flat sides | the light body has no edges: `how: "fewer"`, or a `bevel` on its large edges |
| a dark or bright rim beside an edge of a round light body | the edge is drawn as round: `hold` on it before `unwrap`, `{ "kind": "hold", "select": { "faces": [40], "outline": true } }`, and `bake` again |
| lines where two pieces of the picture meet | a larger `size`; fewer pieces by `how: "soft"` |
| blurred letters and scratches | `size: 2048`, or the part with them as a light body of its own |
| hollows black as ink | less `occlusion`: 0.3 to 0.6, as the game has shadows of its own |
| bumps turned inside out in the game | green the wrong way: `export` with `for` that program, and no switch there |
| right here, grey or shiny there | the surface picture was imported as a colour: turn sRGB off for it, as the answer of `export` says |

## Recipes

Each is a list of calls: the tool, and what it takes. All tested.

**A hard thing: a battery in a painted case**, 7,700 triangles down to 300. The bolts and the round of the edges are only in its
bumps. `Vents` is what is cut out.
```json
[{ "add": { "materials": { "Steel": { "color": "#8b8f94", "metalness": 1, "roughness": 0.35 } }, "objects": [
   { "name": "Battery high", "children": [
     { "name": "Shell", "shape": "box", "size": [0.4, 0.26, 0.22], "position": [0, 0.13, 0] },
     { "name": "Bolts", "shape": "cylinder", "radius": 0.007, "height": 0.006, "sides": 6, "bevel": 0.0012, "position": [-0.172, 0.215, 0.1115], "rotation": [90, 0, 0], "material": "Steel", "repeat": [{ "count": 2, "offset": [0.344, 0, 0] }, { "count": 2, "offset": [0, -0.17, 0] }] },
     { "name": "Handle", "shape": "tube", "points": [[-0.09, 0.25, 0], [-0.085, 0.29, 0], [-0.06, 0.305, 0], [0.06, 0.305, 0], [0.085, 0.29, 0], [0.09, 0.25, 0]], "radius": 0.01, "sides": 24, "material": "Steel" } ] },
   { "name": "Vents", "shape": "box", "size": [0.09, 0.006, 0.02], "bevel": 0.002, "position": [0.08, 0.1, 0.105], "repeat": { "count": 5, "offset": [0, 0.014, 0] }, "hidden": true } ] } },
 { "mesh": { "object": "Shell", "ops": [
   { "kind": "bevel", "select": { "sharp": 30 }, "width": 0.018, "steps": 4 },
   { "kind": "loopcut", "near": [0.2, 0.19, 0.08], "here": true }, { "kind": "loopcut", "near": [0.2, 0.196, 0.08], "here": true },
   { "kind": "extrude", "select": { "ring": [0.2, 0.193, 0.08] }, "by": -0.004, "swell": true },
   { "kind": "boolean", "with": "Vents" },
   { "kind": "bevel", "select": { "sharp": 35 }, "width": 0.0012, "steps": 3 } ] } },
 { "texture": { "material": "Battery paint", "base": "worn painted metal", "objects": ["Shell"], "turn": { "Paint": "#b8862b" } } },
 { "light": { "object": "Battery high", "triangles": 300, "size": 1024 } },
 { "export": { "for": "unity", "objects": ["Battery"] } }]
```

**A soft thing: a toad**, 117,000 triangles down to 1,800, warts and pores and all. Its eyes are bodies of their own in the
sculpt, and one skin with it in the game, as it is small there. A face that is seen from near keeps them apart.
```json
[{ "add": { "materials": { "Hide": { "color": "#6f7a3c", "roughness": 0.55 }, "Eye": { "color": "#d9a02a", "roughness": 0.08 } }, "objects": [
   { "name": "Toad high", "children": [
    { "name": "Skin", "join": "union", "blend": 0.018, "material": "Hide", "children": [
     { "name": "Body", "shape": "sphere", "radius": 0.08, "scale": [1.1, 0.8, 1.2], "position": [0, 0.066, -0.02] },
     { "name": "Head", "shape": "sphere", "radius": 0.055, "scale": [1.2, 0.72, 1], "position": [0, 0.09, 0.07] },
     { "name": "Lids", "shape": "sphere", "radius": 0.019, "position": [0.036, 0.121, 0.068], "mirror": "x" },
     { "name": "Thighs", "shape": "sphere", "radius": 0.04, "scale": [0.8, 0.95, 1.35], "position": [0.082, 0.045, -0.05], "mirror": "x" },
     { "name": "Feet", "shape": "sphere", "radius": 0.021, "scale": [1, 0.5, 1.9], "position": [0.105, 0.013, 0], "mirror": "x" },
     { "name": "Arms", "shape": "tube", "points": [[0.055, 0.06, 0.045], [0.083, 0.035, 0.06], [0.08, 0.0145, 0.085], [0.078, 0.0115, 0.103]], "radius": [0.018, 0.014, 0.012, 0.008], "mirror": "x" } ],
     "modifiers": [{ "kind": "remesh", "edge": 0.0016, "sharp": false }, { "kind": "smooth", "size": 0.006 }] },
    { "name": "Eyes", "shape": "sphere", "radius": 0.0145, "position": [0.041, 0.1235, 0.0755], "mirror": "x", "material": "Eye" } ] } ] } },
 { "sculpt": { "object": "Skin", "mirror": "x", "strokes": [
   { "brush": "crease", "path": [[0, 0.083, 0.126], [0.03, 0.082, 0.118], [0.053, 0.085, 0.093], [0.064, 0.089, 0.068]], "radius": 0.008, "height": 0.003 },
   { "brush": "draw", "at": [0.012, 0.103, 0.121], "radius": 0.0045, "height": -0.0025 },
   { "brush": "draw", "path": [[0.02, 0.132, 0.03], [0.034, 0.128, -0.01], [0.036, 0.115, -0.06]], "radius": [0.008, 0.01, 0.006], "height": 0.004 } ] } },
 { "mesh": { "object": "Skin", "ops": [
   { "kind": "displace", "pattern": "warts", "height": 0.0022, "size": 0.011, "detail": 0 },
   { "kind": "displace", "pattern": "pores", "height": 0.0004, "size": 0.004, "detail": 0 } ] } },
 { "texture": { "material": "Hide", "objects": ["Skin"], "set": { "size": 1024 }, "layers": [
   { "kind": "fill", "color": "#c9b87a", "mask": { "by": "facing", "way": "down" } },
   { "kind": "noise", "scale": 0.03, "color": "#4c5428", "color2": "#7d8646", "opacity": 0.7 },
   { "kind": "fill", "color": "#2c2f18", "opacity": 0.7, "mask": { "by": "hollows" } } ] } },
 { "light": { "object": "Toad high", "triangles": 1800, "size": 1024 } },
 { "export": { "for": "godot" } }]
```

**A head that speaks**, 210,000 triangles down to 7,800, with a smile. Skin and eyes stay apart: an eye that is baked into the
skin can neither turn nor shine, and the lid has no edge. `Lid balls` make the lids, `Lid slits` open them. The first line of
`flow` is the rim of a lid as a closed path; `probe` tells it: `{ "asks": [{ "object": "Head high", "select": { "tag": "lid rims",
"outline": true }, "as": "edges" }] }`. The second goes round the eye a little further out, two go round the lips, and a ring is at the neck.
```json
[{ "add": { "materials": { "Skin": { "color": "#c08e72", "roughness": 0.55 },
    "Eyeball": { "color": "#efe9e0", "roughness": 0.05, "size": 512, "layers": [
      { "kind": "fill", "color": "#22343c", "mask": { "by": "formula", "formula": "smooth(0.86, 0.875, nz)" } },
      { "kind": "fill", "color": "#4f7382", "mask": { "by": "formula", "formula": "smooth(0.88, 0.905, nz)" } },
      { "kind": "fill", "color": "#0c0d0f", "mask": { "by": "formula", "formula": "smooth(0.968, 0.974, nz)" } } ] } }, "objects": [
   { "name": "Head high", "join": "union", "blend": 0.012, "material": "Skin", "children": [
     { "name": "Core", "join": "union", "blend": 0.03, "children": [
       { "name": "Skull", "shape": "sphere", "radius": 0.085, "scale": [0.9, 1, 1.13], "position": [0, 0.215, -0.01] },
       { "name": "Jaw", "shape": "sphere", "radius": 0.055, "scale": [0.98, 0.92, 1.03], "position": [0, 0.126, 0.029] },
       { "name": "Neck", "shape": "capsule", "radius": 0.047, "height": 0.21, "position": [0, 0.07, -0.022], "rotation": [10, 0, 0] } ] },
     { "name": "Nose", "join": "union", "blend": 0.006, "children": [
       { "name": "Bridge", "shape": "tube", "points": [[0, 0.197, 0.078], [0, 0.176, 0.0845], [0, 0.155, 0.096]], "radius": [0.0075, 0.0105, 0.0105] },
       { "name": "Wings", "shape": "sphere", "radius": 0.0078, "position": [0.0105, 0.1485, 0.087], "mirror": "x" } ] },
     { "name": "Ears", "shape": "sphere", "radius": 0.028, "scale": [0.24, 1, 0.6], "position": [0.0775, 0.181, -0.014], "rotation": [-10, -28, -3], "mirror": "x" } ],
     "modifiers": [{ "kind": "knife", "way": "up", "keep": "ahead" }, { "kind": "remesh", "edge": 0.0024, "sharp": false }, { "kind": "smooth", "size": 0.006 }] },
   { "name": "Lid balls", "shape": "sphere", "radius": 0.0142, "position": [0.0315, 0.1875, 0.0605], "mirror": "x", "hidden": true },
   { "name": "Lid slits", "shape": "extrude", "path": "M-0.0145 -0.0015C-0.009 0.005 0.005 0.006 0.0145 0.0008C0.008 -0.0055 -0.006 -0.006 -0.0145 -0.0015Z", "depth": 0.03, "position": [0.033, 0.1875, 0.078], "rotation": [0, 12, 0], "mirror": "x", "hidden": true },
   { "name": "Left eye", "shape": "sphere", "radius": 0.0124, "sides": 24, "position": [0.0315, 0.1875, 0.0605], "material": "Eyeball" },
   { "name": "Right eye", "shape": "sphere", "radius": 0.0124, "sides": 24, "position": [-0.0315, 0.1875, 0.0605], "material": "Eyeball" } ] } },
 { "sculpt": { "object": "Head high", "mirror": "x", "strokes": [
   { "brush": "draw", "at": [0.032, 0.187, 0.073], "radius": 0.024, "height": -0.008 },
   { "brush": "draw", "path": [[0.01, 0.203, 0.085], [0.03, 0.2095, 0.079], [0.054, 0.2, 0.06]], "radius": [0.011, 0.014, 0.011], "height": 0.0045 },
   { "brush": "draw", "path": [[0.036, 0.1655, 0.073], [0.056, 0.17, 0.056]], "radius": [0.016, 0.02], "height": 0.004 },
   { "brush": "draw", "at": [0.042, 0.14, 0.064], "radius": 0.022, "height": -0.004 },
   { "brush": "draw", "path": [[0, 0.1275, 0.087], [0.006, 0.1285, 0.0865], [0.016, 0.1255, 0.082], [0.026, 0.1215, 0.0745]], "radius": [0.0085, 0.0095, 0.0095, 0.0085], "height": 0.0036 },
   { "brush": "draw", "path": [[0, 0.114, 0.0868], [0.013, 0.1148, 0.084], [0.0235, 0.1185, 0.0765]], "radius": [0.0105, 0.0105, 0.009], "height": 0.0042 },
   { "brush": "draw", "at": [0, 0.092, 0.078], "radius": 0.02, "height": 0.006 },
   { "brush": "draw", "at": [0.083, 0.184, -0.004], "radius": 0.013, "height": -0.005 } ] } },
 { "mesh": { "object": "Head high", "ops": [
   { "kind": "boolean", "with": "Lid balls", "how": "union" }, { "kind": "remesh", "edge": 0.0012, "sharp": false }, { "kind": "smooth", "size": 0.0036 },
   { "kind": "boolean", "with": "Lid slits" }, { "kind": "tag", "select": { "tag": "new" }, "name": "lid rims" } ] } },
 { "sculpt": { "object": "Head high", "mirror": "x", "strokes": [
   { "brush": "draw", "path": [[0, 0.1206, 0.0905], [0.013, 0.1202, 0.087], [0.027, 0.1208, 0.079]], "radius": [0.0045, 0.0045, 0.0035], "height": -0.0028 },
   { "brush": "draw", "at": [0.0062, 0.1445, 0.0975], "radius": 0.005, "height": -0.0035 },
   { "brush": "smooth", "path": [[0.017, 0.194, 0.072], [0.031, 0.2005, 0.0735], [0.0475, 0.194, 0.064]], "radius": 0.007 },
   { "brush": "crease", "path": [[0.0185, 0.152, 0.086], [0.0275, 0.139, 0.0815], [0.0345, 0.1245, 0.073]], "radius": 0.009, "height": 0.0016 } ] } },
 { "sculpt": { "object": "Head high", "form": "smile", "mirror": "x", "keep": 0.006, "strokes": [
   { "brush": "grab", "at": [0.0275, 0.1205, 0.0755], "radius": 0.022, "by": [0.004, 0.0075, -0.0035] },
   { "brush": "draw", "at": [0.041, 0.153, 0.07], "radius": 0.022, "height": 0.0035 },
   { "brush": "grab", "at": [0.032, 0.1825, 0.0735], "radius": 0.01, "by": [0, 0.0016, 0] } ] } },
 { "light": { "object": "Head high", "name": "Head", "triangles": 8000, "size": 2048, "flow": { "mirror": "x", "lines": [
     { "closed": true, "path": [[0.0174, 0.1861, 0.0739], [0.0212, 0.1895, 0.0725], [0.0276, 0.1912, 0.0735], [0.0364, 0.1914, 0.0732], [0.0432, 0.1894, 0.068], [0.0449, 0.1882, 0.0646], [0.0404, 0.1847, 0.0713], [0.0322, 0.1831, 0.074], [0.0238, 0.1837, 0.0716]] },
     { "closed": true, "path": [[0.0138, 0.1862, 0.076], [0.0185, 0.1945, 0.073], [0.0305, 0.1985, 0.0735], [0.0425, 0.1965, 0.067], [0.0505, 0.1882, 0.057], [0.0435, 0.179, 0.0665], [0.0322, 0.1755, 0.0725], [0.02, 0.1785, 0.0745]] },
     { "path": [[0, 0.1325, 0.0915], [0.014, 0.1325, 0.0865], [0.031, 0.121, 0.0735], [0.014, 0.109, 0.0855], [0, 0.1075, 0.0885]] },
     { "path": [[0, 0.1385, 0.0905], [0.019, 0.1375, 0.084], [0.0385, 0.121, 0.068], [0.019, 0.102, 0.08], [0, 0.0995, 0.086]] },
     { "ring": [0.045, 0.075, 0] } ],
     "dense": [{ "at": [0, 0.16, 0.08], "radius": 0.07 }, { "at": [0.0175, 0.187, 0.073], "radius": 0.012, "times": 2 }] } } },
 { "animate": { "clip": "Smile", "length": 2, "play": "swing", "tracks": { "Head": { "form smile": [[0, 0], [0.6, 0], [1.2, 1], [2, 1]] } } } },
 { "export": { "for": "unity", "objects": ["Head", "Left eye", "Right eye"] } }]
```

For more of the sculpting skill `model-form`; for layers and wear `model-looks` and `model-materials`; for bones `model-motion`.
