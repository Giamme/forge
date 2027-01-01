---
name: build
description: How a 3D model is made so well that it looks like the work of somebody who does this for a living. What the real thing consists of, written down first; large forms, parts, details, materials, words, wear; ready parts and how they are set on; real sizes; how to judge it from far and near, in rounds. With a whole tested example. Use before building or rebuilding any model that is to look good, or that has more than three objects.
---

# Building a model

Most models that an AI makes stop too early. They can be recognised, and nobody would put them into a game. What they lack is
never the large form. It is everything after that: what holds the parts together, what opens, what is written on it, what has
happened to it. A professional's tool chest has a hundred and fifty bolts, ribs, latches, seams and labels where a first try has nine
things. Nothing keeps you from making them all: one call sets twenty bolts.

So the numbers below are the **least** that is enough. When you think that you are done, you are half way.

## How much is enough

The plan has a `level`, and it says what there is to be at the least:

| level | for | parts | details | materials | words and signs | wear | finest thing | light version |
|---|---|---|---|---|---|---|---|---|
| `simple` | a stand-in, an icon, a low-poly look, a toy | | | | | | | 50 to 1,500 triangles |
| `phone` | seen small | 5 | 7 | 3 | 2 | 2 | 1/60 of its length | 2,000 |
| `game` | one walks up to it. Take this one when nobody said | 8 | 14 | 4 | 4 | 4 | 1/120 | 8,000 |
| `hero` | held in one's hands, or seen in a picture of its own | 12 | 22 | 5 | 6 | 6 | 1/250 | 30,000 |

Only when somebody asks for something simple, flat, cute or low-poly is less better. Then it is the outline and the colours that
count, and the recipes at the end are all you need.

## 1. Know the real thing

Before the first object, call `plan`. Think of one real thing, not of the kind: not a camera, but the camera that a reporter
carried through 1962. Write its `story`: how large, who made it, who uses it, how old. Then go round it in your mind, side by side, and
write down what is there. These questions find it:

- **Forms.** What makes its outline from the front, the side and above?
- **Parts.** What is put on, set in or stands out on each side, also behind, on top and beneath? Where does a hand take hold?
  What does it stand or hang on? What opens, and which way?
- **Details.** What holds each part on: screws, rivets, welds, stitches, straps? What turns, and on what? Where do two sheets or
  boards meet, and what closes the gap? What lets air, light, sound or a cable through? What makes a large plate stiff: a rib, a
  pressed groove, a folded edge?
- **Materials.** What is each part made of, and what was put on it? What is soft, what is clear, what shines?
- **Marks.** What is it called, who made it, what is its number? What warns, what explains? What did somebody add by hand?
- **Wear.** Where do hands, feet, ground, rain and sun touch it? What was hit, rubbed, mended? Where does dirt stay?

A thing that lives has the same lists: bones and fat are its forms, lids and nostrils its parts, folds and pores its details, spots and veins its
marks, scars and dirt its wear. **Somebody, or a creature that has the build of one, begins with the shape `person`**, which has real anatomy, lids,
ears, folds and a skin that light goes into: `guide people`, then skill `model-form` under "Somebody". Never with a ball.

If there is a picture of what is wanted, give it as `goal`, open it, and **write down all that you can count on it**. Then build that.

## 2. Large forms, in clay

Build only what makes the outline, in metres, in one grey material. Look at it from the corner, from the front and in `mode:
"silhouette"`. Would somebody name it at once? Are the proportions those of the real thing? Measure one against another: how many
times does the lid go into the height? Whatever comes later, this stays, so mend it now.

- **How large is it in real life?** A mug is 0.09 high, a chair's seat 0.45, a table 0.74, a door 2.1, a hand 0.18 long.
- **What stands on what?** The first form stands on the ground: `origin: "bottom"` with its position at y 0.
- **What moves** hangs in a group that stands at the joint (skill `model-motion`), also when nothing moves yet.
- **No large form is a plain box.** A case is pressed, ribbed, stepped or bent; its lid is wider than its body; its walls lean by
  a degree or two. Give each large face one thing that breaks it: a raised frame, a sunk panel, a groove, a belt round it.
- **Every edge is rounded**, as wide as the stuff would be: sheet metal 1 to 3 mm, moulded plastic 2 to 5, cast iron 3 to 8, wood 1 to 3,
  a cushion 20. An edge without it catches no light, and the thing looks like paper.

## 3. Parts

Put each part on its place, with its name, such as a person would use: `Shade`, not `Lathe 3`. Two ways are quick:

- **Ready parts.** `guide parts` lists 76 of them: bolts, screws, rivets, welds, latches, hinges, handles, knobs, vents, fans,
  lamps, switches, gauges, framed panels, cast corners, ribs, castors, feet, buckles, zips, chains, springs, gears. Each is a shape like any other:
  `{ "shape": "toggle latch", "size": 0.05 }`. Give it its real size. Those that stand in the list are better than what one builds in a hurry.
- **`onto` sets a thing on the surface of another**, once or many times, turned as the surface is, and nothing has to be reckoned:
  `"onto": { "object": "Lid", "side": "top", "pattern": "edges", "inset": 0.015, "spacing": 0.08 }`. It works with objects of
  your own too. `attach` does the same to one that is there.
- **What runs along or round a body is a `sweep`**: steel angle, a frame, a seal, a strap, a hose, a moulding. Bolts on a frame, a frame on a
  body: that is how things are built, and it looks so.
- **What changes its section on the way is a `loft`**: a blade, a wing, a hull, a grip, a horn.

### What lies between large and small

Most tries jump from a smooth box to its screws. What a professional has in between is about a tenth to a thirtieth of the length,
and it is this that makes a thing look designed. Give each large side two or three of them, before any small detail:

- **Frames and sunk panels**: the ready part `panel`, a `sweep` round an edge, or `inset` and `extrude` of a face by `mesh` (skill `model-form`).
- **Ribs, steps and pressings**: the ready part `rib`, two or three side by side; a belt; a foot that is narrower than the body.
- **Thick plates where it is struck or held**: a `corner block` or a plate of 6 to 10 mm with **one large bolt and small ones round it**, not a smooth cap.
- **A seam with a lip.** Where a lid lies on a body, or a door in a wall, one goes over the other, with a seal between, and 1 to 2 mm are left. A
  black slit that one can look into is a fault: put a rim behind it.
- **On what is soft or lives**: folds, pads, hollows, cords and swellings. No cheek, belly or cushion is one smooth curve.

`look` with `mode: "clay"` shows whether they are there, as paint hides what the form lacks. `review` shows the clay too.

Do not forget the sides that nobody asked for. Behind are a data plate, a vent, hinges; beneath are feet. A user turns the model within the first second.

## 4. Details

This is where it turns from a toy into a thing. **Each part that you have put on is held by something**: four screws on a
plate, two rivets on a hinge, a bead of weld round a foot, stitches along a strap. Go through your parts one by one and give each
its own. Then seams where two pieces meet, a gasket in the gap, slots, a cable and its gland, a chain on a pin.

- Small things in rows of other sizes: bolts of 16 mm on the guards, screws of 6 mm on the plates. All of one size looks like a toy of blocks.
- One or two things **once only**: a valve, a hook, a mended spot, a number plate that hangs askew. Without them it looks copied.
- Things have a thickness: a lampshade 2 mm, a cup 3.5, a table top 25, a wall 200. `wall` does it for a `lathe` or a `cylinder`.
- Leave some faces quiet. Detail sits round what is used, and the eye needs a plain place beside it.

Now call `review` for the first time, and mend before you colour anything.

## 5. Materials, words and wear

Skill `model-looks` has it. In short:

- `texture` with a ready worn material as `base`, and its knobs by `turn`: `worn painted steel`, `worn steel`, `old rubber`, `worn
  plastic`, `old leather` and others. Nothing real has one even colour. Say `size: 2048` on the material of the main body.
- **Another material for each kind of part**: painted body, bare bolts, rubber feet, dark latches, one accent of colour.
- **Words, labels and signs** by `paint`, kinds `text` and `label` (`guide marks`): what it is called, a number, a data plate, a
  warning, something stencilled, something stamped in. They do more for a machine than any other single thing.
- Wear goes where the story has it. More at the foot, at the handle and at the corners that are struck, less in the middle; and two or three
  knocks that only this one thing has (skill `model-looks`, "Textures").

## 6. Light and picture

`world` with `set: { "light": "dark" }` is a dark studio in which metal, edges and scratches show; `studio` is bright and even. `export` with `as:
"sheet"` shows the thing from several sides in a frame, as professionals do: give it to the user when it is done.

## 7. Review, in rounds

`review` shows it from far, from the middle and from near where it is barest, and counts what the plan lacks. **Three rounds are
the least**, and five are usual for a hero.

1. Judge it as somebody who did not make it. Put the real thing beside it in your mind, or the picture with `goal`.
2. Write down the three worst things, the large before the small: proportions, then what is missing, then what looks cheap.
3. Mend those three. Look at the spot from near. `review` again.

Do not ask whether one can tell what it is. Ask: **would somebody pay for it?** Stop when you cannot name three things that a
professional would still do. Then `check`, and mend what it calls wrong.

- From far: outline, two or three large colours, a clear light and dark side.
- From the middle: does each part have a purpose, and is it held by something? Is anything crossed by something else, sunk in, hung in the air?
- From near: an edge that catches light, a roughness that changes, words that can be read and lie straight.

## 8. The light version, for a game

`light` makes a version with few triangles that wears the bumps and colours of the fine one: skill `model-game`. So do not save triangles while you
build: that comes last, and 100,000 to 400,000 are fine for the fine one.

## A whole example

A fuel can, from the plan to the last word: 25 objects, all of it tested. Yours will be another thing with other lists, and the way is the
same. See how the plan names every small thing before it is made, how each part is held by something, and how few calls it takes.

```json
[{ "plan": { "level": "game", "story": "A 20 litre steel fuel can, 47 cm high, pressed of two halves and welded. Thirty years on lorries: dropped, scraped, painted over, rusty where water stands.",
   "forms": { "Can body": [], "Three handles": ["Handle"], "Spout": [] },
   "parts": { "Seam flange": ["Seam"], "Cap": [], "Cap lever": [], "Lever fork": [], "Hinge pin": [], "Air tube": [], "Name plate": [], "Foot rims": [] },
   "details": { "Cross pressings": [], "Handle welds": [], "Spout weld": [], "Spout lip": ["Spout"], "Cap gasket": [], "Cap dish": ["Cap"], "Cap rivet": [], "Lever spring": [], "Thumb tab": ["Cap lever"], "Locking pin": [], "Locking ring": [], "Pin chain": [], "Drain plug": [], "Plate rivets": ["Name plate"] },
   "materials": ["Olive paint", "Cap steel", "Gasket rubber", "Plate brass"],
   "marks": ["FUEL", "20 L", "Flammable label", "1987 stamp", "Inspection date"],
   "wear": { "Dropped corners": ["Dents"], "Paint off the handles": ["Paint"], "Rust runs": [], "Scrapes": ["Scratches"], "Dust": [] } } },
 { "add": { "objects": [
   { "name": "Can", "join": "subtract", "blend": 0.006, "children": [
     { "name": "Can body", "shape": "box", "size": [0.345, 0.43, 0.165], "bevel": 0.04, "position": [0, 0.215, 0] },
     { "name": "Cross pressings", "shape": "capsule", "radius": 0.016, "height": 0.36, "position": [0, 0.2, 0.0905], "rotation": [0, 0, 42], "mirror": ["x", "z"] } ] },
   { "name": "Seam", "shape": "sweep", "section": "flat bar", "size": [0.004, 0.009], "bevel": 0.001, "closed": true, "bend": 0.04, "position": [0, 0, -0.0045], "points": [[-0.1715, 0.0025, 0], [0.1715, 0.0025, 0], [0.1715, 0.429, 0], [-0.1715, 0.429, 0]] },
   { "name": "Handle front", "shape": "tube", "points": [[-0.1, 0.425, 0], [-0.1, 0.462, 0], [-0.085, 0.475, 0], [0.045, 0.475, 0], [0.06, 0.462, 0], [0.06, 0.425, 0]], "radius": 0.0095, "position": [0, 0, 0.048] },
   { "name": "Spout", "shape": "lathe", "profile": [[0, 0], [0.033, 0], [0.03, 0.012], [0.027, 0.03], [0.031, 0.034], [0.031, 0.042], [0, 0.042]], "position": [0.118, 0.415, 0], "rotation": [0, 0, -18] } ] } },
 { "add": { "objects": [
   { "name": "Handle middle", "shape": "tube", "points": [[-0.1, 0.425, 0], [-0.1, 0.462, 0], [-0.085, 0.475, 0], [0.045, 0.475, 0], [0.06, 0.462, 0], [0.06, 0.425, 0]], "radius": 0.0095 },
   { "name": "Handle back", "shape": "tube", "points": [[-0.1, 0.425, 0], [-0.1, 0.462, 0], [-0.085, 0.475, 0], [0.045, 0.475, 0], [0.06, 0.462, 0], [0.06, 0.425, 0]], "radius": 0.0095, "position": [0, 0, -0.048] },
   { "name": "Handle welds", "shape": "torus", "radius": 0.0105, "tube": 0.0028, "position": [-0.1, 0.4305, -0.048], "modifiers": [{ "kind": "noise", "amount": 0.0011, "size": 0.006 }], "repeat": [{ "count": 3, "offset": [0, 0, 0.048] }, { "count": 2, "offset": [0.16, 0, 0] }] },
   { "name": "Cap and lever", "position": [0.118, 0.415, 0], "rotation": [0, 0, -18], "children": [
     { "name": "Spout weld", "shape": "torus", "radius": 0.0335, "tube": 0.0036, "position": [0, 0.006, 0], "modifiers": [{ "kind": "noise", "amount": 0.0012, "size": 0.007 }] },
     { "name": "Cap gasket", "shape": "torus", "radius": 0.0295, "tube": 0.0026, "position": [0, 0.0435, 0] },
     { "name": "Cap", "shape": "lathe", "profile": [[0, 0.045], [0.032, 0.045], [0.034, 0.047], [0.034, 0.052], [0.03, 0.056], [0.018, 0.057], [0.014, 0.0545], [0, 0.0545]] },
     { "name": "Cap rivet", "shape": "rivet", "size": 0.012, "position": [0, 0.0545, 0], "rotation": [-90, 0, 0] },
     { "name": "Lever spring", "shape": "spring", "size": [0.016, 0.016, 0.01], "position": [0, 0.0552, 0], "rotation": [-90, 0, 0] },
     { "name": "Cap lever", "shape": "sweep", "section": "flat bar", "size": [0.022, 0.0035], "turn": 90, "bend": 0.012, "bevel": 0.0006, "points": [[-0.046, 0.02, 0], [-0.046, 0.066, 0], [0.03, 0.066, 0], [0.05, 0.05, 0], [0.058, 0.05, 0]] },
     { "name": "Lever fork", "shape": "box", "size": [0.022, 0.03, 0.0035], "bevel": 0.001, "position": [-0.043, 0.026, 0.0135], "mirror": "z" },
     { "name": "Hinge pin", "shape": "cylinder", "radius": 0.0032, "height": 0.036, "bevel": 0.0008, "position": [-0.046, 0.03, 0], "rotation": [90, 0, 0] },
     { "name": "Locking pin", "shape": "cylinder", "radius": 0.002, "height": 0.034, "bevel": 0.0006, "position": [0.034, 0.0615, 0], "rotation": [90, 0, 0] },
     { "name": "Locking ring", "shape": "torus", "radius": 0.007, "tube": 0.0011, "position": [0.034, 0.055, 0.0162], "rotation": [90, 0, 0] } ] },
   { "name": "Pin chain", "shape": "chain", "size": [0.055, 0.006, 0.006], "position": [0.172, 0.4275, 0.0155], "rotation": [0, 0, -84] },
   { "name": "Air tube", "shape": "cylinder", "radius": 0.004, "height": 0.034, "bevel": 0.0008, "position": [0.0835, 0.44, 0.026], "rotation": [0, 0, -18] },
   { "name": "Foot rims", "shape": "sweep", "section": "half round", "size": [0.01, 0.005], "closed": true, "bend": 0.03, "points": [[-0.13, 0.0005, -0.055], [0.13, 0.0005, -0.055], [0.13, 0.0005, 0.055], [-0.13, 0.0005, 0.055]] },
   { "name": "Drain plug", "shape": "hex bolt", "size": 0.02, "onto": { "object": "Can body", "side": "left", "at": [0.04, -0.15] } },
   { "name": "Name plate", "shape": "name plate", "size": [0.075, 0.036], "onto": { "object": "Can body", "side": "front", "at": [0, 0.155] } } ] } },
 { "texture": { "material": "Olive paint", "base": "worn painted steel", "set": { "size": 2048 }, "turn": { "Paint": "#4d5236", "Wear": 0.55, "Rust": 0.5, "Dents": 0.6 }, "objects": ["Can", "Seam", "Handle front", "Handle middle", "Handle back", "Handle welds", "Spout", "Spout weld", "Lever fork", "Air tube", "Foot rims"] } },
 { "texture": { "material": "Cap steel", "base": "worn steel", "set": { "size": 512 }, "objects": ["Cap", "Cap rivet", "Cap lever", "Lever spring", "Hinge pin", "Locking pin", "Locking ring", "Pin chain", "Drain plug"] } },
 { "texture": { "material": "Gasket rubber", "base": "old rubber", "set": { "size": 256 }, "objects": ["Cap gasket"] } },
 { "texture": { "material": "Plate brass", "base": "worn brass", "set": { "size": 512 }, "turn": { "Tarnish": 0.2 }, "objects": ["Name plate"] } },
 { "paint": { "object": "Can", "add": [
   { "kind": "text", "text": "FUEL", "font": "stencil", "at": [-0.05, 0.062, 0.0825], "facing": "front", "size": 0.034, "color": "#e5ddc4" },
   { "kind": "text", "text": "20 L", "font": "stencil", "at": [0.095, 0.372, 0.0825], "facing": "front", "size": 0.02, "color": "#e5ddc4" },
   { "kind": "text", "name": "1987 stamp", "text": "1987", "at": [-0.11, 0.345, 0.0825], "facing": "front", "size": 0.014, "height": -0.0009, "only": ["height"] },
   { "kind": "label", "name": "Flammable label", "at": [0.108, 0.16, 0.0825], "facing": "front", "size": 0.07, "paper": "#d9a22a", "border": 0.012, "sign": "flammable", "worn": 0.25, "rows": [{ "text": "FLAMMABLE", "high": 0.085 }, { "text": "No open fire.\nFill out of doors.", "high": 0.06 }] },
   { "kind": "text", "name": "Inspection date", "text": "INSP 04-09", "font": "old stencil", "at": [0, 0.3, -0.0825], "facing": "back", "size": 0.016, "color": "#d8b13a" } ] } },
 { "paint": { "object": "Name plate", "add": [
   { "kind": "label", "clear": true, "at": [0, 0.37, 0.0835], "facing": "front", "size": 0.056, "ink": "#1a1510", "font": "narrow", "rows": [{ "text": "FUEL CAN 20 L", "high": 0.1, "align": "center" }, { "line": 0.01 }, { "text": "MAKER | NORDWERK\nSERIAL NO. | 87-20461\nTEST PRESSURE | 0.3 bar", "high": 0.058 }] } ] } },
 { "world": { "set": { "light": "dark" } } }]
```

What a review of it would ask for next: a second way of closing, the fold where the two halves meet, a dent from a fall that bends the
form itself (skill `model-form`), straps or a rack that it stands in, and handles that are not worn in the very same places. Alike bodies
that stand side by side are worn alike: paint one scrape by hand on each.

**What a player opens is made to open.** A lid, a door, a drawer, a flap: hollow bodies, not a block with a line round it. What moves lies in a
group whose own place is on the hinge, the hinge's moving half and the handle with it. Open it once with `motion` or a turn of the group and
look inside: that needs a floor, walls of some thickness and a dark corner. For a game each of the two gets a light version of its own.

## Which shape for what

| It is | Take |
|---|---|
| a part as one buys it: bolt, latch, hinge, handle, vent, lamp, foot | its name from `guide parts` |
| a box, a board, a wall, a screen | `box` with a `bevel` |
| a pressed tank, a case with soft edges, a groove in a plate | a `box` with a large `bevel`, and what presses in taken away by `join: "subtract"` with a small `blend` |
| a rod, a leg, a can, a coin, a knob | `cylinder`; `top` narrows it; `sides: 6` is a nut, `wall` a pipe |
| round about one axis: cup, vase, bottle, wheel, cap, chess piece | `lathe`: half of its outline, from below to above |
| the same all through: a sign, a bracket, a gable, a star | `extrude`: its outline as an SVG path, y up |
| one section along a line: frame, seal, moulding, strap, rope | `sweep`; where a flat bar should lie across the line and stands on edge, `turn: 90` |
| a section that changes: blade, wing, hull, grip, claw, shoe | `loft` |
| a cable, a handle, a branch, a tail | `tube` through points, with a `radius` for each when it thins out |
| letters that stand out: a maker's name on a car or a radio | `text` |
| a stone, a treetop, a gem | `icosphere`, `flat: true`, with `noise` |
| a limb, a pill, a cushion's edge | `capsule` |
| anything else with corners | `mesh`, or a `box` that is cut and bevelled (skill `model-form`) |
| a head, a face, a figure, a hand, a foot, of a human being or of a creature that was one | `person`, with `eyes` and `teeth`: `guide people` |
| an animal, a shoe, a helmet, a body with panels | a body that is worked on by hand: skill `model-form` |
| in the project already as a `.glb`, `.gltf` or `.obj` | `bring` it, with `apart` where its parts or its colours are to change, or something moves |

**Several into one.** `join: "subtract"` cuts all others out of the first: let what cuts reach past the surface. `union` with a `blend`
melts limbs into a body: the blend is about half the thickness of the thinner one. `hull` wraps parts tightly.

**Alike ones are one object.** `mirror: "x"` for a pair, `["x", "z"]` for four legs, `repeat: { "count": 12, "around": "y" }` for a
ring, `onto` with a `pattern` for bolts. A change of one is a change of all.

## Parts that hold together

- **Parts that touch share a number.** The seat is at 0.45 and 0.03 thick: the legs end at 0.42. Round parts go 1 to 3 mm into what
  they stand on.
- Two faces at the very same place flicker: one stands out by a tenth of a millimetre to a millimetre.
- Where the number is not plain, take `onto`, or build the part anywhere and `place` it: `beside` goes until the two touch.
- A tilted part has its `origin` at the end that is fixed: a leg at its top, a lamp's arm at its foot.
- Inside a group count from the group. A group's own position is the joint, its children stand around it.
- Things that lie at a slant together (a cap, its lever, its pin) are one group that is turned, and straight within it.

## See a place before you work on it, and do not guess its numbers

- `look` with `marks: 16` puts numbers on the surface and says where each is. `at` with `wide` goes near one place.
- `look` with `choose: { "object": "Cup", "select": { "facing": "up" } }` lights up what a choice means before a change uses it.
- `probe` tells of a dot of the last picture, of a place or of a ray: the face, how thick the wall is, and the choice to pass on.
- `look` with `inside: { "way": "front" }` cuts it open. `mode: "relief"` shows dents and lumps, `normals` faces that are turned round.
- `look` with `before: 1` sets it beside itself as it was a step ago, `beside: "art/lamp.png"` beside a picture: turn it as
  the picture was taken first (`turn`, `lift`).

## Smaller recipes

All tested; take one, then change its numbers.

**A lamp with joints.** The arm, the upper arm and the head are groups at their joints; the shade opens downwards.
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

**A body of several that melt into one.** Eyes and nose would stand outside the join. One that is seen from near is sculpted: skill `model-form`.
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

**Low-poly tree**, where little is right: three forms, flat faces, clear colours. Another `seed` is another tree.
```json
{ "name": "Tree", "children": [
  { "name": "Trunk", "shape": "cylinder", "radius": 0.12, "top": 0.06, "height": 0.9, "sides": 7, "flat": true, "origin": "bottom", "modifiers": [{ "kind": "bend", "angle": 8 }], "material": "bark" },
  { "name": "Crown", "shape": "icosphere", "radius": 0.5, "steps": 1, "flat": true, "scale": [1, 0.85, 1], "position": [0.05, 1.15, 0], "modifiers": [{ "kind": "noise", "amount": 0.08, "size": 0.4 }], "material": "leaf" },
  { "name": "Tuft", "shape": "icosphere", "radius": 0.3, "steps": 1, "flat": true, "position": [-0.3, 0.95, 0.22], "modifiers": [{ "kind": "noise", "amount": 0.05, "size": 0.3, "seed": 4 }], "material": "leaf" } ] }
```

## What gives a model away

- Nothing on it is smaller than a hand. No screws, no seams, nothing that holds.
- Every part is one even colour, or the same scratches are all over.
- A front with much detail, and nothing behind, on top and beneath.
- Parts that float beside what they belong to, or stop short of it: `check` finds it.
- Edges like knives; or a pale line along every edge, as in a drawing. Real wear is broken: most of an edge is whole.
- Nothing is written on it, or words of nonsense are. Say what a maker would say.
- Ten bright colours. One accent is enough, on what matters.
- Sizes that do not agree: a screw as large as the handle, a mug as large as the chair.
