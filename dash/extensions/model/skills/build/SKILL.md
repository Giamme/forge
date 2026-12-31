---
name: build
description: How a 3D model is put together from shapes so that it looks made and not generated. Real sizes, parts that hold together, which shape for what, joints, cuts and soft joins, with tested parts to start from. Use before building or rebuilding a model of more than three objects.
---

# Building a model

You cannot see while you write, so build a model that is right by its numbers, then look at it.

## Before the first object

- **How large is it in real life?** Metres. A mug is 0.09 high, a chair's seat 0.45, a table 0.74, a door 2.1, a hand
  0.18 long. Light, bevels and movement all go by the size.
- **What are its parts?** Five to fifteen, the large ones first. Each is one object with the name a person would use:
  `Shade`, not `Lathe 3`.
- **What stands on what?** The first part stands on the ground: `origin: "bottom"` with its position at y 0. Each other
  one touches one that is there already.
- **What moves?** Each joint is a group that stands at the joint, and what hangs there lies in it (skill
  `model-motion`). Do it even when nothing moves yet: it can be posed then.

## Which shape for what

| It is | Take |
|---|---|
| a box, a board, a wall, a screen | `box`, always with a `bevel` when a person would hold it: 2 to 5 % of its short side |
| a rod, a leg, a can, a coin, a knob | `cylinder`; `top` narrows it; `sides: 6` is a nut, `wall` a pipe |
| round about one axis: cup, vase, bottle, lampshade, wheel, chess piece | `lathe`: half of its outline, from below to above |
| the same all through: a sign, a gear, a bracket, a gable, a star, a letter | `extrude`: its outline as an SVG path, y up |
| a cable, a handle, a branch, a tail, a spring | `tube` through points, with a `radius` for each when it thins out |
| a stone, a treetop, a gem, a cloud | `icosphere`, `flat: true`, with `noise` |
| a limb, a pill, a cushion's edge | `capsule` |
| anything else with corners | `mesh`: a rough cage of few faces, then `subdivide`; or a `box` that is cut and bevelled (skill `model-form`) |
| a creature, a face, hair, a shoe, a helmet, a case with panels | a body that is worked on by hand: skill `model-form` |
| in the project already as a `.glb`, `.gltf` or `.obj` | `bring` it, with `apart` where its parts or its colours are to change, or something moves |

**Several into one.** `join: "subtract"` cuts all others out of the first: a mug's inside, a window, a screw hole. Let
what cuts reach past the surface on both sides. `union` with a `blend` melts limbs into a body: the blend is about half
the thickness of the thinner one. `hull` wraps parts tightly: a bar of soap from two spheres.

**Alike ones are one object.** `mirror: "x"` for a pair, `["x", "z"]` for four legs, `repeat: { "count": 12, "around":
"y" }` for a ring, `{ "count": 8, "offset": [0, 0.18, 0] }` for steps. A change of one is a change of all.

## Parts that hold together

- **Parts that touch share a number.** The seat is at 0.45 and 0.03 thick: the legs end at 0.42. Round parts go 1 to
  3 mm into what they stand on.
- Two faces at the very same place flicker. Let a label, a stripe or a screen stand out by a tenth of a millimetre to
  a millimetre.
- Where the number is not plain, build the part anywhere and `place` it: `beside` goes until the two touch.
- A tilted part has its `origin` at the end that is fixed: a leg at its top, a lamp's arm at its foot.
- Inside a group count from the group. A group's own position is the joint, its children stand around it.

## What makes it look made

- **Large, middle, small.** One or two large forms, some middle ones, few small ones: screws, a switch, a seam, feet,
  a cable. The small ones tell its size. When all is of one size it looks like a toy of blocks.
- Edges catch light. No edge of a real thing is perfectly sharp.
- Things have a thickness: a lampshade 2 mm, a cup 3.5, a table top 25, a wall 200. `wall` does it for a `lathe` or a
  `cylinder`.
- Nature is not even: lean the tree, scale the stone, turn each copy a little (`turn` and `grow` in `repeat`).
- Leave out what nobody sees, but close what they will see from below and behind.

## For a game or the web

Keep it light: `read` says how many triangles there are. A prop has 500 to 3,000, a hero 15,000 to 60,000, a figure on a
phone 3,000 to 10,000. `detail: "low"` on round things that stay small, `sides: 6` to `12` and `flat: true` for a low-poly
look, no `subdivide` above 2. Few materials: each is one more thing to draw. A sculpted body becomes a light one that looks
the same by `light`: skill `model-game` has the whole way, with budgets for everything.

## Parts to start from

All tested; take one, then change its numbers. Materials are ready ones.

**Mug.** The coffee stands a little under the rim.
```json
{ "name": "Mug", "children": [
  { "name": "Cup", "shape": "lathe", "profile": [[0, 0], [0.034, 0], [0.04, 0.006], [0.041, 0.09]], "wall": 0.0035, "material": "ceramic" },
  { "name": "Handle", "shape": "tube", "points": [[0.039, 0.072, 0], [0.062, 0.07, 0], [0.066, 0.04, 0], [0.038, 0.022, 0]], "radius": 0.0045, "material": "ceramic" },
  { "name": "Coffee", "shape": "cylinder", "radius": 0.0375, "height": 0.002, "position": [0, 0.076, 0], "material": { "name": "Coffee", "color": "#3a2114", "roughness": 0.15 } } ] }
```

**Stool.** One leg and one rung, there four times. A leg leans outwards from its middle.
```json
{ "name": "Stool", "children": [
  { "name": "Seat", "shape": "cylinder", "radius": 0.17, "height": 0.035, "bevel": 0.012, "position": [0, 0.4325, 0], "material": "oak" },
  { "name": "Legs", "shape": "cylinder", "radius": 0.013, "top": 0.018, "height": 0.43, "position": [0.12, 0.214, 0.12], "rotation": [-7, 0, 7], "mirror": ["x", "z"], "material": "oak" },
  { "name": "Rungs", "shape": "cylinder", "radius": 0.009, "height": 0.27, "position": [0, 0.13, 0.135], "rotation": [0, 0, 90], "repeat": { "count": 4, "around": "y" }, "material": "oak" } ] }
```

**Desk lamp with joints.** The arm, the upper arm and the head are groups at their joints; the shade opens downwards.
```json
{ "name": "Lamp", "children": [
  { "name": "Foot", "shape": "cylinder", "radius": 0.075, "height": 0.018, "bevel": 0.005, "origin": "bottom", "material": "Enamel" },
  { "name": "Lower arm", "position": [0, 0.018, 0], "rotation": [-18, 0, 0], "children": [
    { "name": "Lower rod", "shape": "capsule", "radius": 0.006, "height": 0.2, "origin": "bottom", "material": "steel" },
    { "name": "Upper arm", "position": [0, 0.196, 0], "rotation": [62, 0, 0], "children": [
      { "name": "Upper rod", "shape": "capsule", "radius": 0.006, "height": 0.17, "origin": "bottom", "material": "steel" },
      { "name": "Head", "position": [0, 0.166, 0], "rotation": [-24, 0, 0], "children": [
        { "name": "Neck", "shape": "cylinder", "radius": 0.016, "height": 0.03, "bevel": 0.003, "material": "Enamel" },
        { "name": "Shade", "shape": "lathe", "profile": [[0.06, -0.09], [0.05, -0.05], [0.024, -0.016], [0.014, -0.012]], "smooth": true, "wall": 0.002, "material": "Enamel" },
        { "name": "Bulb", "shape": "sphere", "radius": 0.018, "position": [0, -0.034, 0], "material": "warm light" },
        { "name": "Light", "light": "spot", "color": "#ffd9a0", "intensity": 1.5, "angle": 80, "position": [0, -0.04, 0] } ] } ] } ] } ] }
```

**Low-poly tree.** Another `seed` is another tree.
```json
{ "name": "Tree", "children": [
  { "name": "Trunk", "shape": "cylinder", "radius": 0.12, "top": 0.06, "height": 0.9, "sides": 7, "flat": true, "origin": "bottom", "modifiers": [{ "kind": "bend", "angle": 8 }], "material": "bark" },
  { "name": "Crown", "shape": "icosphere", "radius": 0.5, "steps": 1, "flat": true, "scale": [1, 0.85, 1], "position": [0.05, 1.15, 0], "modifiers": [{ "kind": "noise", "amount": 0.08, "size": 0.4 }], "material": "leaf" },
  { "name": "Tuft", "shape": "icosphere", "radius": 0.3, "steps": 1, "flat": true, "position": [-0.3, 0.95, 0.22], "modifiers": [{ "kind": "noise", "amount": 0.05, "size": 0.3, "seed": 4 }], "material": "leaf" } ] }
```

**Animal, soft.** A body, a head, legs and a tail that melt together. Eyes and nose stand outside the join.
```json
{ "name": "Cat", "join": "union", "blend": 0.05, "material": { "name": "Fur", "color": "#c98a4b", "roughness": 0.9, "sheen": 0.4 }, "children": [
  { "name": "Body", "shape": "capsule", "radius": 0.075, "height": 0.32, "rotation": [90, 0, 0], "position": [0, 0.2, 0] },
  { "name": "Skull", "shape": "sphere", "radius": 0.08, "position": [0, 0.3, 0.17] },
  { "name": "Ears", "shape": "cylinder", "radius": 0.028, "top": 0.004, "height": 0.06, "position": [0.045, 0.375, 0.165], "rotation": [0, 0, -14], "mirror": "x" },
  { "name": "Legs", "shape": "capsule", "radius": 0.024, "height": 0.2, "position": [0.045, 0.1, 0.1], "mirror": ["x", "z"] },
  { "name": "Tail", "shape": "tube", "points": [[0, 0.24, -0.14], [0, 0.3, -0.24], [0, 0.42, -0.26], [0.03, 0.5, -0.2]], "radius": [0.022, 0.02, 0.018, 0.012] } ] }
```

**Gear.** A cut whose first part is itself a join.
```json
{ "name": "Gear", "join": "subtract", "material": "steel", "position": [0, 0.01, 0], "children": [
  { "name": "Wheel", "join": "union", "children": [
    { "name": "Disc", "shape": "cylinder", "radius": 0.055, "height": 0.02, "bevel": 0.001 },
    { "name": "Teeth", "shape": "box", "size": [0.014, 0.02, 0.013], "position": [0, 0, 0.058], "bevel": 0.001, "repeat": { "count": 16, "around": "y" } } ] },
  { "name": "Bore", "shape": "cylinder", "radius": 0.012, "height": 0.03 },
  { "name": "Windows", "shape": "cylinder", "radius": 0.009, "height": 0.03, "position": [0, 0, 0.034], "repeat": { "count": 6, "around": "y" } } ] }
```

**House.** A gable is an extruded outline; windows and door are cut out, their panes stand a little inside.
```json
{ "name": "House", "children": [
  { "name": "Walls", "join": "subtract", "material": { "name": "Plaster", "color": "#efe6d6", "roughness": 0.9 }, "children": [
    { "name": "Block", "shape": "extrude", "path": "M-2 0H2V2.6L0 4.4L-2 2.6Z", "depth": 5 },
    { "name": "Window holes", "shape": "box", "size": [0.4, 1, 0.9], "position": [2, 1.5, 1.2], "mirror": ["x", "z"] },
    { "name": "Door hole", "shape": "box", "size": [1, 2.1, 0.4], "position": [0, 1.05, 2.5] } ] },
  { "name": "Roof", "shape": "extrude", "path": "M-2.4 2.24L0 4.4L2.4 2.24V2.44L0 4.62L-2.4 2.44Z", "depth": 5.6, "material": "brick" },
  { "name": "Panes", "shape": "box", "size": [0.04, 1, 0.9], "position": [1.84, 1.5, 1.2], "mirror": ["x", "z"], "material": { "name": "Lit window", "color": "#ffd98a", "emissive": "#ffb84d", "emissiveIntensity": 1.2 } },
  { "name": "Door", "shape": "box", "size": [1, 2.1, 0.06], "position": [0, 1.05, 2.34], "material": "walnut" } ] }
```

A bottle is a `lathe` of glass with a label of paper around it, a `cylinder` with a `wall` of 0.4 mm. A bicycle's wheel
is two rings and 24 spokes by `repeat`. A simple person is a body turned on the lathe, a ball for the head, arms in groups
at the shoulders, and a leg with `mirror: "x"`; one with a face is a matter for skill `model-form`.

## What gives a generated model away

- Parts that float beside what they belong to, or stop short of it. It is the most common fault by far: `check` finds it.
- Every edge knife-sharp, every part a plain box or ball at right angles.
- Ten materials in ten bright colours.
- A front with much detail, and nothing behind.
- Sizes that do not agree: a mug as large as the chair.

## Look at it again

In this order: What would a stranger call it? Does something float or stick through? Is the outline good from the
corner, also in `mode: "clay"`? Are the thicknesses right? What can go? Mend the worst one and look again.

**See a place before you work on it, and do not guess its numbers.**

- `look` with `marks: 16` puts numbers on the surface and says where each is and which way it looks there. `at` with
  `wide` goes near one place, and `mode: "mesh"` shows the faces that there are.
- `look` with `choose: { "object": "Cup", "select": { "facing": "up" } }` lights up what a choice means before a change
  uses it.
- `probe` tells of a dot of the last picture, of a place or of a ray: the face, how thick the wall is, how it bends, and
  the choice to pass on to the next tool.
- `look` with `inside: { "way": "front" }` cuts it open: walls that are too thin, parts that do not reach one another.
- `mode: "relief"` shows dents and lumps, `normals` faces that are turned round, `uv` how a picture will lie.

**Is it better than before?** `look` with `before: 1` sets it beside itself as it was a step ago. **Is it like the
picture?** `beside: "art/lamp.png"` sets it beside that and says where the outline has too much and where too little.
Turn it the way the picture is taken first (`turn`, `lift`), or that is all it finds.
