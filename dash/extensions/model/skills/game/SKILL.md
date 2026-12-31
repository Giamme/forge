---
name: game
description: The whole way of a game asset, from the rough form over a high-poly sculpt to a light version with baked bumps and colours, exported for Unity, Unreal, Godot, glTF or the web. Budgets in triangles and pixels for props, weapons, characters and phones, what goes wrong on the way and how to see it. With two tested recipes. Use when a thing is for a game or a phone, when a sculpt is too heavy, and for all that is about high-poly, low-poly, baking and normal maps.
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
| plain, or meant to look low-poly: a tree of cones, a toy | build it light at once (skill `model-build`), no sculpt, no bake |
| far away, or smaller than a hand | build it light, and give it a material |
| for a printer or a film | the sculpt itself: `export` with `high: true` |

## The way

1. **The rough form**, of balls, boxes and tubes (skills `model-build` and `model-form`), in real metres. Look at its outline from
   three sides: whatever comes later, that stays.
2. **High-poly.** Give it a name that says so, "Helmet high". `remesh` it finely (a body may have a million faces), sculpt the
   middle forms, then the fine ones. Do not save faces here: `check` leaves alone what says `high: true`.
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
| a prop one walks up to: crate, chair, lamp, barrel | 500 to 3,000 | 512 to 1024 |
| a large one, or with much in its outline: engine, statue | 3,000 to 10,000 | 2048 |
| a weapon or tool in one's own hands | 5,000 to 20,000 | 2048 |
| the same in the hands of others | 1,500 to 5,000 | 1024 |
| a vehicle | 15,000 to 50,000 | 2048, one for each part |
| a figure among many | 2,000 to 8,000 | 1024 |
| a hero, or who one talks to | 15,000 to 60,000 | 2048 for the body, one more for the head |

- **On a phone**: a prop 100 to 1,000, a weapon 1,500 to 5,000, a figure 3,000 to 10,000, and all that is in view 100,000 to
  300,000. Pictures of 512 to 1024.
- **The outline decides.** Where it is right in `mode: "silhouette"`, more triangles are not seen. A box needs few, a wheel, a
  hand and a face need many.
- **Pixels go by size**: 500 to a metre for what is seen from a few steps, 1000 to 2000 for what is held in the hand.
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

- **`how`**: left out, two ways are tried and the nearer one is taken. `fewer` keeps edges: machines, weapons. `soft` leaves out
  what is finer than its faces first: skin, stone, cloth. Its faces are even then, and its picture is of few pieces.
- **What bends** (faces, shoulders, knees) needs rings of faces round its eyes, mouth and joints. The tool `flow` draws them:
  `light` with `flow: { "mirror": "x", "lines": [{ "round": [0.03, 1.6, 0.1], "radius": 0.02 }] }` makes the light body of
  four-cornered faces along those lines. `lay` puts single faces down by hand.
- **A person draws it in the page**, and it is the same text in the file: `Draw the edge flow…` on the sculpt, then lines, rings
  and smaller faces by dragging. Say so when somebody wants to place a loop by eye. Read the file again before you go on: lines
  that a hand has drawn are places in `lines` like yours, so `flow` with `add` and `drop` keeps them, and `lines` alone would not.
- **Faces one by one** begin with a mesh that has nothing in it: `{ "shape": "mesh", "points": [], "faces": [], "looksOf": ["Head high"] }`,
  then `mesh` with `lay`. Of a piece that is the same on both sides say both: `lay` has no mirror.
- **By hand is right for plain things.** A crate is a box and one op of `mesh`, 44 triangles in all:
  `{ "kind": "bevel", "select": { "sharp": 30 }, "width": 0.01, "steps": 1 }`. The field `bevel` of a box makes it round in many
  steps, 972 triangles: that is for the high one. Build it over the high one, say `change` with `looksOf: ["Crate high"]`, then
  `bake`. It has to stand in the same place, and be about as large.
- Moving the light one moves it away from the sculpt, no more. Bake it all the same: it knows its place.
- Deleted sculpts are gone for good: the light one stays as it is, but nothing can be baked again. Better leave them hidden.

## How to look at it

- **Both side by side**, as `light` shows them, from the same side. Then `change` both to `hidden: false`: the edges of the light one
  lie over the sculpt. Where the outline of the sculpt comes far out of them, it wants more triangles.
- **`map: "normal"` is the bumps alone.** Good is an even violet with clean forms in it. Hard steps, speckles and patches of
  another colour are faults.
- **`mode: "uv"`**: squares of about one size, not drawn out, and few seams. Many tiny pieces waste the picture.
- **Turn the light**: `world` with another `turn`. False bumps show when the light moves, not in one picture.
- **`mode: "mesh"`**: long thin triangles are fine on a flat side, and wrong where it is round or bends.

## When it goes wrong

| It looks | Then |
|---|---|
| a patch wears the bumps of a part close by (fingers, a strap, teeth) | the bake looked too far: `reach`, about as far as the two bodies are apart, 0.01 for a head |
| holes, or "has nothing before it" in the answer | `reach` is too short, or the light body lies outside the sculpt |
| angular against the sky | more `triangles`: no picture mends an outline |
| bent or slanted bumps near edges and bolts | faces that are too large there: more `triangles`, or `loose: 0` so that they are form |
| shaded like a pillow on flat sides | the light body has no edges: `how: "fewer"`, or a `bevel` on its large edges |
| lines where two pieces of the picture meet | a larger `size`; fewer pieces by `how: "soft"` |
| blurred letters and scratches | `size: 2048`, or the part with them as a light body of its own |
| hollows black as ink | less `occlusion`: 0.3 to 0.6, as the game has shadows of its own |
| bumps turned inside out in the game | green the wrong way: `export` with `for` that program, and no switch there |
| right here, grey or shiny there | the surface picture was imported as a colour: turn sRGB off for it, as the answer of `export` says |

## Recipes

Each is a list of calls: the tool, and what it takes. Both tested.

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
 { "texture": { "material": "Battery paint", "base": "worn painted metal", "objects": ["Shell"], "change": [{ "at": 2, "set": { "color": "#b8862b" } }] } },
 { "light": { "object": "Battery high", "triangles": 300, "size": 1024 } },
 { "export": { "for": "unity", "objects": ["Battery"] } }]
```

**A soft thing: a toad**, 117,000 triangles down to 1,800, warts and pores and all. Its eyes are bodies of their own in the
sculpt, and one skin with it in the game.
```json
[{ "add": { "materials": { "Hide": { "color": "#6f7a3c", "roughness": 0.55 }, "Eye": { "color": "#d9a02a", "roughness": 0.08 } }, "objects": [
   { "name": "Toad high", "children": [
    { "name": "Skin", "join": "union", "blend": 0.018, "material": "Hide", "children": [
     { "name": "Body", "shape": "sphere", "radius": 0.08, "scale": [1.1, 0.8, 1.2], "position": [0, 0.066, -0.02] },
     { "name": "Head", "shape": "sphere", "radius": 0.055, "scale": [1.2, 0.72, 1], "position": [0, 0.09, 0.07] },
     { "name": "Lids", "shape": "sphere", "radius": 0.019, "position": [0.036, 0.121, 0.068], "mirror": "x" },
     { "name": "Thighs", "shape": "sphere", "radius": 0.04, "scale": [0.8, 0.95, 1.35], "position": [0.082, 0.045, -0.05], "mirror": "x" },
     { "name": "Feet", "shape": "sphere", "radius": 0.021, "scale": [1, 0.5, 1.9], "position": [0.105, 0.013, 0], "mirror": "x" },
     { "name": "Arms", "shape": "tube", "points": [[0.055, 0.06, 0.045], [0.083, 0.035, 0.06], [0.08, 0.012, 0.085], [0.078, 0.011, 0.103]], "radius": [0.018, 0.014, 0.012, 0.008], "mirror": "x" } ],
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

For more of the sculpting skill `model-form`; for layers and wear `model-looks` and `model-materials`; for bones `model-motion`.
