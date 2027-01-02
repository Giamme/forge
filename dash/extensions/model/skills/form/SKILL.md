---
name: form
description: How a body gets its form by hand: which way to begin for a face, a figure, a creature, a shell or a machine, how fine a mesh a detail needs, which strokes work and in what order, skin, scars and letters pressed in from pictures, how the large form still changes beneath them, clean cuts and bevels, and how to look at it. With tested recipes. Use before mesh, sculpt or remesh, and for anything that is not put together from plain shapes.
---

# Giving a body its form

Shapes put together (skill `model-build`) are enough for most things. This is for one body that is worked on: `mesh` cuts,
pulls and bevels its faces, `sculpt` strokes its surface, `paint` colours it. Every change stays in the body's list, and can
be told other numbers later.

## Which way to begin

| It is | Begin with | Then |
|---|---|---|
| anybody with the build of a person: a face, a figure, a hand, an elf, an ogre, a ghoul | the shape `person`, with `eyes` and `teeth`: `guide people` | its age, forms, face and folds, then strokes that go by the names of its places |
| a beast, a fish, fruit, a cushion | a blockout: 4 to 12 balls and tubes in a `join` with `blend` | `remesh` and `smooth` in its modifiers, then `sculpt`; for its eyes the shape `eyes` |
| clothes on a body | the body's own shapes a little larger, in a join | `remesh`, and creases from where it is held to where it hangs |
| a shoe, a helmet, a mask, a bowl that is not round | the solid outside, and inside it the hollow as a second body | `boolean`, then `smooth` round the rim |
| a machine, a case, a weapon, furniture | one `box` or `cylinder` | `bevel`, `loopcut`, `inset`, `extrude`, `boolean`, a fine `bevel` last |
| a strap, a stripe, a badge on a body | a `plane`, or a thin `extrude` without its back | `wrap` onto the body, `solidify` to the outside |

## Somebody

A head made of balls stays a toy, however long you work on it. The shape `person` has real anatomy, and is told in words what it is:

1. **Who is it?** Say it in a sentence before the first call: an old miller who has laughed a lot, a greedy thing that lives under
   a bridge. Then five to fifteen `form`s, some of them strong, `age`, a `face` that does something and `folds`. A creature
   goes further than people do, up to 4, and in few places: what goes everywhere at once is only swollen.
2. **Look at it in clay, from the front, the side and half from the side**, and go on with the numbers until the outline alone
   says who it is. This is where most of the time belongs. Nothing that comes later mends a dull form. Then go over the planes between the
   features: cheekbone and the hollow under it, the pad of the cheek, temple, corner of the jaw, chin, cords of the neck. Each
   swells or sinks where one sees it from across the room; smooth, it is a doll.
3. **Strokes on top, by name**: `"at": "left cheekbone"`, `"path": ["left nostril", "left smile fold", "left corner of the mouth"]`.
   What people do not have, such as horns, a crest or a broken nose, and what is to be deeper than its fold: `clay` and `crease` with `keep`.
4. **Skin, eyes, light.** One of the ready skins with its colours and knobs set and `size: 4096`, in one calm colour: patches of a second one are
   camouflage. Its eyes look a little to one side. The light (`world` with `light: "dark"`) comes warm from one side in front, so that every fold
   has a shadow, and cool from behind: turn it until half the face is darker than the other and the ears glow.
5. **Something of its own on one side**: a scar, a torn ear, a mole where it is seen. Two alike halves look like a mask. Such a mark has
   soft, swollen sides: a cut with straight edges looks like one of a machine.
6. **What it stands on.** A head by itself ends in a clean neck or shoulders on a base, as a sculptor's does: a turned foot of dark wood, a block of stone, a
   steel rod on a plate. Leave out hair, brows and whiskers: single strands look like wire.

## In this order, where it is a blockout

1. **The blockout is most of the work.** Look at it from the front, the right and the corner in `mode: "clay"` until the
   outline is right. A ball moved now costs nothing, and later all strokes hang on it. The `blend` is about half as thick as
   the thinner of two parts: 0.03 for a neck of 0.06, less for limbs and horns, in a join of their own inside the other.
2. **One even mesh.** `remesh` with an `edge` of 1 to 2 % of the size, `sharp: false` for what is soft, and a `smooth` about
   three edges wide after it, or the steps of the remesh show in the light.
3. **Strokes from large to small.** Sockets, brow, cheeks, belly first, then ridges, then lips and nostrils. What is wrong in
   the large does not get better by detail.
4. **What bends the surface much comes before the second `remesh`** (lids joined on, a nose), what is to stay crisp after it:
   mouth, toes, horns, spikes, and cuts last of all. A remesh rounds a crease, and tears the edge of a cut.
5. **Fine detail last**: stamps and patterns, when the form is right. If the form has to change after all, say `keep` with
   the stroke (below), and the skin stays on top as it is.
6. **`fewer` at the very end**, `part` 0.35 to 0.4: it does not show, and the model is quick again.

## Strokes that work

All in metres of a head 0.22 high; go by the radius for other sizes.

| For | Brush | Radius | Height |
|---|---|---|---|
| sockets, cheeks, chin, muscles | `draw` | 0.03 to 0.035 | 0.006 to 0.017, below 0 goes in |
| brow, bridge of the nose, ridges | `draw` along 3 places | 0.012 to 0.018 | 0.004 to 0.009 |
| tip of a nose, a lobe | `inflate` | 0.013 to 0.017 | 0.003 to 0.008 |
| lips | `draw` along 3 to 5 places | 0.005 to 0.01, thin at the ends | 0.003 to 0.004 |
| nostrils, dimples | `draw` | 0.005 | -0.003 |
| mouth, folds, toes, locks, seams | `crease` | 0.006 to 0.012 | a quarter to 0.4 of the radius, not more |
| horns, claws, fingers | `snake`, a `radius` for each place | as thick as it is | first place on the skin, the others out of it |
| a joint that looks glued on | `smooth` | as wide as the joint | |

- **The mesh has to be finer than the brush**: a radius is 4 to 5 edges. Where it is not, say `detail` with the stroke, a
  quarter of its radius: only that place gets finer. `sculpt` does it by itself when little is missing, and says so.
- `crease` goes in above 0, and `draw` out: only a crease has its height the other way round.
- `mirror: "x"` on the call does both sides. Leave it out once for a scar or a crooked smile.
- A `radius` that is a list has a stroke run out at its ends, in width and in height: one of a single width looks like a worm.
- **Mend, do not pile up.** `change: [{ "at": 3, "set": { "height": 0.004 } }]` gives a stroke of the last change other
  numbers, `drop: [5]` takes one out, and all others are done anew. `mesh` does the same for older changes, with `stroke`.

## Fine detail, and the form beneath it

- **`keep` is what a stroke leaves alone.** `keep: 0.02` on the call: the strokes shape the form, and all that is smaller than
  2 cm rides on top, as high as it was and turned with the form. Without it a `grab` leaves it slanted, and `smooth`, `flatten` and
  `pinch` wipe it out. Where the form is drawn out its detail is too, with `keep` as without: a `grab` further than its radius makes
  long bolts of round ones, so move a machine's panel before its bolts are on it.
- Take `keep` some two to four times as wide as the detail, and the brush wider than `keep`. More than about a third of the
  body leaves no form to work on: the tool says how much it takes.
- `without: 0.02` alone changes nothing and shows the body as it is, and without that detail. Judge the large forms there.
- A `grab` along the skin that goes further than about half its radius pushes what lies ahead on before it, so that nothing folds.
  To carry a whole part far, take a radius as wide as the part.
- `keep` adds no points, so what is too coarse for the detail stays so. It goes with all brushes but `pattern`, `stamp`, `snake`.
- **`stamp` presses a picture in**: `file`, a place, a `radius` (half the picture's longer side) and a `height`. For a scar,
  letters, a bolt, a buckle, a wound. `turn` turns it to the left. It lies on the body as a sticker, round forms and all.
- **Make a round body round before it gets a stamp**: a finer mesh keeps the flat sides that it has, and they show in the light.
  `sides: 192` for a bell or a shield, or a `remesh` with `sharp: false` and a `smooth`.
- With a `path` it is one print after the other: stitches, rivets, a zip. They lie side by side until `spacing` says how
  many radii they are apart; `follow: false` keeps each upright, `scatter` and `vary` make warts or gravel out of one.
- A `path` goes straight from place to place, so on a cone or a ball a row of two places sags, and letters with it: give it five
  or more at one height, or make the whole word one picture.
- **`pattern` with a `file`** lays the picture again and again under the brush, `size` wide each time: skin, leather, cloth. All
  over a body it is the change `displace` with `file`.
- The picture: light goes out, dark stays. On grey ground light goes out and dark goes in. A `.png` of 16 bits, 512 to 1024
  wide; one of 8 bits is evened out, and a `.jpg` shows its blocks in a high print. It has to be heights: the blue picture
  of normals is refused, and a photograph gives its light and shadow, not its form.
- A print makes the mesh fine enough by itself, up to some 20 000 triangles. Press ten bolts in as one `path`, not as ten bodies.
- On a plain box with a round edge that shines say `remesh` first, some 1 % of its size. Without it polished metal shows a
  slightly ragged light beside the print, where the round meets the flat side; dull things show nothing of it.
- Letters read well some 0.05 to 0.1 of their radius high, a scar 0.1. Walls stay straight in higher ones as well.

## Faces and edges

- `select` says which: `{ "sharp": 30 }` for a first bevel, `{ "tag": "new" }` for what the last change made, `near` with
  a `radius`, and `any` for several places in one change. Give what you need again a name with `tag`: it outlives a `remesh`.
- **A groove** is two `loopcut` with `here`, then `extrude` of the `ring` between them, inwards with `swell`. The place for
  `ring` lies on the short edge between the two cuts, not beside it.
- **A panel** is `inset` and then `extrude` by a few millimetres in. **A hole** is a `boolean` with a hidden body that reaches
  out of the surface. **A spike** is `extrude` with `size` 0.12 and `along`.
- One wide `bevel` first gives the outline, one of 1 to 2 mm with `sharp: 35` at the very end lets every edge catch light.
- Round the edge of a cut in a fine mesh with `smooth` and `{ "tag": "new", "outline": true, "grow": 2 }`: for a bevel
  there is no room.
- A thin wall comes from a `boolean` or a `solidify` after the `remesh`, never before it.
- Four corners to a face matter where it is subdivided or bends. What is only cut and painted may have any.

## Looking

- `look` with `marks: 16` before the first stroke, `probe` with rays (`from`, `way`) for a row of places. Never guess a number:
  a stroke that is a radius off goes into the air.
- After each round of strokes the picture in clay, and in its colours: clay hides one body that comes through another.
- From the front you judge a face, from the right its profile. Go near (`at`, `wide`) for each eye.
- `probe` with `as: "edges"` says through which places a rim goes: the `points` of a `tube` for a seal, a hem or piping.
- `mesh` says how many pieces a body is of. A soft body of more than one has a part that floats beside it.

## Recipes

Each is a list of calls: the tool, and what it takes. All tested, and good to begin from.

**A creature of one skin**, with lids, a mouth, toes, horns and spikes. `Lid balls` make the lids, `Lid slits` open them after
the last remesh, and the eyes lie behind. Pull the balls of the blockout about, and it is another animal.
```json
[{ "add": { "materials": { "Hide": { "color": "#5d8a66", "roughness": 0.6 }, "Eye": { "color": "#e9b93c", "roughness": 0.08 } }, "objects": [
   { "name": "Beast", "join": "union", "blend": 0.02, "material": "Hide", "children": [
     { "name": "Body", "shape": "sphere", "radius": 0.075, "scale": [1, 0.95, 1.05], "position": [0, 0.072, 0] },
     { "name": "Skull", "shape": "sphere", "radius": 0.06, "position": [0, 0.165, 0.035] },
     { "name": "Snout", "shape": "sphere", "radius": 0.034, "scale": [1.1, 0.85, 1], "position": [0, 0.15, 0.085] },
     { "name": "Paws", "shape": "sphere", "radius": 0.026, "scale": [1, 0.9, 1.3], "position": [0.045, 0.0235, 0.06], "mirror": "x" },
     { "name": "Tail", "shape": "tube", "points": [[0, 0.05, -0.06], [0, 0.035, -0.11], [0, 0.06, -0.155]], "radius": [0.032, 0.02, 0.006] } ],
     "modifiers": [{ "kind": "remesh", "edge": 0.004, "sharp": false }, { "kind": "smooth", "size": 0.01 }] } ] } },
 { "sculpt": { "object": "Beast", "mirror": "x", "strokes": [
   { "brush": "draw", "at": [0.032, 0.178, 0.085], "radius": 0.022, "height": -0.005 },
   { "brush": "draw", "at": [0, 0.075, 0.075], "radius": 0.045, "height": 0.006 },
   { "brush": "draw", "path": [[0.012, 0.2, 0.082], [0.035, 0.203, 0.075], [0.052, 0.19, 0.06]], "radius": [0.01, 0.013, 0.01], "height": 0.005 } ] } },
 { "add": { "objects": [
   { "name": "Lid balls", "shape": "sphere", "radius": 0.0172, "position": [0.031, 0.178, 0.0775], "mirror": "x", "hidden": true },
   { "name": "Lid slits", "shape": "extrude", "path": "M-0.014 -0.002C-0.008 0.009 0.006 0.0115 0.014 0.0025C0.008 -0.009 -0.006 -0.011 -0.014 -0.002Z", "depth": 0.03, "position": [0.037, 0.178, 0.0925], "rotation": [0, 25, 0], "mirror": "x", "hidden": true },
   { "name": "Eyes", "shape": "sphere", "radius": 0.0156, "position": [0.031, 0.178, 0.0775], "mirror": "x", "material": "Eye" } ] } },
 { "mesh": { "object": "Beast", "ops": [
   { "kind": "boolean", "with": "Lid balls", "how": "union" }, { "kind": "remesh", "edge": 0.0025, "sharp": false }, { "kind": "smooth", "size": 0.004 } ] } },
 { "sculpt": { "object": "Beast", "mirror": "x", "strokes": [
   { "brush": "crease", "path": [[0, 0.1385, 0.1165], [0.016, 0.138, 0.112], [0.03, 0.143, 0.1], [0.041, 0.153, 0.083]], "radius": 0.008, "height": 0.0032, "detail": 0.0015 },
   { "brush": "draw", "at": [0.011, 0.16, 0.1154], "radius": 0.005, "height": -0.003, "detail": 0.0012 },
   { "brush": "crease", "path": [[0.036, 0.04, 0.083], [0.036, 0.026, 0.091], [0.036, 0.01, 0.088]], "radius": 0.007, "height": 0.0028, "detail": 0.0016 },
   { "brush": "crease", "path": [[0.054, 0.04, 0.083], [0.054, 0.026, 0.091], [0.054, 0.01, 0.088]], "radius": 0.007, "height": 0.0028, "detail": 0.0016 },
   { "brush": "snake", "path": [[0.028, 0.215, 0.02], [0.04, 0.24, 0.005], [0.045, 0.262, -0.02]], "radius": [0.012, 0.008, 0.002], "detail": 0.002 } ] } },
 { "mesh": { "object": "Beast", "ops": [
   { "kind": "extrude", "select": { "any": [{ "near": [0, 0.17, -0.025], "radius": 0.007 }, { "near": [0, 0.125, -0.053], "radius": 0.008 }, { "near": [0, 0.08, -0.083], "radius": 0.008 }] }, "by": 0.02, "along": [0, 0.7, -1], "size": 0.12, "steps": 2 },
   { "kind": "tag", "select": { "tag": ["new", "around"] }, "name": "spikes" },
   { "kind": "boolean", "with": "Lid slits" }, { "kind": "tag", "select": { "tag": "new" }, "name": "lid rims" },
   { "kind": "fewer", "part": 0.4 } ] } }]
```

**Somebody with a scar, and the face changed after it.** `textures/scar.png` is a picture of yours: a dark line with light sides on
grey. The strokes go by the names of places. The last call draws chin and cheeks another way, and scar and folds stay what they are.
```json
[{ "add": { "objects": [
   { "name": "Smuggler", "shape": "person", "age": 58, "feminine": 0.1, "weight": -0.3, "material": "old skin",
     "form": { "nose hump": 0.8, "nose wide": 0.5, "jaw bones": 0.7, "brow ridge": 0.5, "eyes large": -0.4, "ears out": 0.6 },
     "face": { "eyes narrow": 0.5, "brows down": 0.3, "sneer": 0.3 }, "folds": { "crow's feet": 1.4, "smile": 1.2 }, "moles": 6 },
   { "name": "Eyes", "shape": "eyes", "of": "Smuggler", "iris": "#7d8f99", "gaze": [-12, 2] },
   { "name": "Teeth", "shape": "teeth", "of": "Smuggler", "uneven": 0.5 } ] } },
 { "sculpt": { "object": "Smuggler", "mirror": "x", "keep": 0.012, "strokes": [
   { "brush": "clay", "path": ["left inner brow", "left brow", "left outer brow"], "radius": [0.014, 0.018, 0.012], "height": 0.001 },
   { "brush": "draw", "at": "left hollow of the cheek", "radius": 0.024, "height": -0.004 } ] } },
 { "sculpt": { "object": "Smuggler", "strokes": [
   { "brush": "stamp", "file": "textures/scar.png", "at": "left cheekbone", "radius": 0.026, "turn": 60, "height": 0.002 } ] } },
 { "sculpt": { "object": "Smuggler", "keep": 0.012, "strokes": [
   { "brush": "grab", "at": "chin", "radius": 0.035, "by": [0.003, -0.004, 0.005] } ] } }]
```

**A shell with a rim.** The outside is solid, `Hollow` is all that is not there. The places of the seal are what `probe` said.
```json
[{ "add": { "materials": { "Shell": { "color": "#d8dadc", "roughness": 0.35, "clearcoat": 0.6 }, "Rubber": { "color": "#1d1e20", "roughness": 0.8 }, "Visor": { "color": "#4a2c18", "roughness": 0.1, "metalness": 1 } }, "objects": [
   { "name": "Helmet", "join": "union", "blend": 0.02, "material": "Shell", "children": [
     { "name": "Dome", "shape": "sphere", "radius": 0.135, "scale": [0.95, 1, 1.08], "position": [0, 0.11, 0] },
     { "name": "Chin", "shape": "sphere", "radius": 0.08, "scale": [1.15, 0.75, 1], "position": [0, 0.03, 0.075] } ],
     "modifiers": [{ "kind": "remesh", "edge": 0.005, "sharp": false }, { "kind": "smooth", "size": 0.008 }] },
   { "name": "Hollow", "join": "union", "hidden": true, "children": [
     { "name": "Inside", "shape": "sphere", "radius": 0.129, "scale": [0.95, 1, 1.08], "position": [0, 0.105, 0] },
     { "name": "Face", "shape": "extrude", "path": "M-0.1 0.02C-0.1 0.065 -0.06 0.075 0 0.075C0.06 0.075 0.1 0.065 0.1 0.02C0.1 -0.02 0.05 -0.035 0 -0.035C-0.05 -0.035 -0.1 -0.02 -0.1 0.02Z", "depth": 0.2, "position": [0, 0.105, 0.13] },
     { "name": "Neck", "shape": "box", "size": [0.4, 0.1, 0.4], "position": [0, -0.05, 0] } ] },
   { "name": "Visor", "shape": "sphere", "radius": 0.1315, "scale": [0.95, 1, 1.08], "position": [0, 0.1075, 0], "material": "Visor", "modifiers": [{ "kind": "knife", "at": [0, 0, 0.03], "way": "front", "keep": "ahead", "close": false }, { "kind": "knife", "at": [0, -0.055, 0], "way": "up", "keep": "ahead", "close": false }, { "kind": "solidify", "by": 0.002 }] } ] } },
 { "mesh": { "object": "Helmet", "ops": [
   { "kind": "boolean", "with": "Hollow" },
   { "kind": "smooth", "size": 0.004, "select": { "tag": "new", "outline": true, "grow": 2 } } ] } },
 { "probe": { "asks": [{ "object": "Helmet", "select": { "tag": "new", "outline": true }, "as": "edges" }] } },
 { "add": { "objects": [
   { "name": "Seal", "shape": "tube", "closed": true, "radius": 0.0035, "sides": 10, "material": "Rubber", "points": [[-0.0996, 0.1205, 0.0911], [-0.0924, 0.1531, 0.0898], [-0.0678, 0.1713, 0.1046], [-0.0372, 0.1782, 0.1186], [-0.0033, 0.1799, 0.1246], [0.0308, 0.1788, 0.1205], [0.0622, 0.1732, 0.1077], [0.0885, 0.158, 0.0919], [0.0999, 0.1269, 0.0896], [0.0899, 0.0979, 0.1031], [0.0662, 0.0814, 0.1215], [0.0368, 0.073, 0.1374], [0.0033, 0.0701, 0.1444], [-0.0306, 0.0721, 0.1396], [-0.0609, 0.0793, 0.1249], [-0.0861, 0.0938, 0.1066]] } ] } }]
```

**A machined case**, all of one box: a groove for the lid, panels, grips and vents.
```json
[{ "add": { "materials": { "Paint": { "color": "#c4601d", "roughness": 0.45 }, "Rubber": { "color": "#17181a", "roughness": 0.9 } }, "objects": [
   { "name": "Case", "shape": "box", "size": [0.5, 0.3, 0.3], "position": [0, 0.15, 0], "material": "Paint" },
   { "name": "Cutters", "join": "union", "hidden": true, "children": [
     { "name": "Grips", "shape": "box", "size": [0.05, 0.05, 0.14], "bevel": 0.01, "bevelSteps": 2, "position": [0.25, 0.13, 0], "mirror": "x" },
     { "name": "Vents", "shape": "box", "size": [0.1, 0.007, 0.03], "position": [0.12, 0.09, 0.14], "repeat": { "count": 4, "offset": [0, 0.015, 0] } } ] },
   { "name": "Handles", "shape": "tube", "points": [[0.225, 0.13, -0.066], [0.243, 0.13, -0.05], [0.243, 0.13, 0.05], [0.225, 0.13, 0.066]], "radius": 0.007, "sides": 10, "mirror": "x", "material": "Rubber" } ] } },
 { "mesh": { "object": "Case", "ops": [
   { "kind": "bevel", "select": { "sharp": 30 }, "width": 0.02 },
   { "kind": "loopcut", "near": [0.25, 0.216, 0.13], "here": true }, { "kind": "loopcut", "near": [0.25, 0.223, 0.13], "here": true },
   { "kind": "extrude", "select": { "ring": [0.25, 0.2195, 0.13] }, "by": -0.007, "swell": true },
   { "kind": "inset", "select": { "any": [{ "near": [0, 0.12, 0.15] }, { "near": [0, 0.12, -0.15] }] }, "each": true, "by": 0.02 },
   { "kind": "extrude", "select": { "tag": "new" }, "by": -0.007 },
   { "kind": "boolean", "with": "Cutters" },
   { "kind": "bevel", "select": { "sharp": 35 }, "width": 0.0015 } ] } }]
```

**A badge that follows what it lies on.** `way` is told in the badge's own place: it was turned, so it goes `down`.
```json
[{ "add": { "objects": [
   { "name": "Ball", "shape": "sphere", "radius": 0.1, "scale": [1, 0.8, 1.2], "position": [0, 0.08, 0], "material": "rubber" },
   { "name": "Badge", "shape": "plane", "size": [0.06, 0.03], "position": [0, 0.085, 0.16], "rotation": [90, 0, 0], "material": "brass", "modifiers": [{ "kind": "wrap", "onto": "Ball", "way": "down", "offset": 0.0002, "detail": 0.003 }, { "kind": "solidify", "by": 0.002, "side": "out" }] } ] } }]
```

## When it goes wrong

| It is | Then |
|---|---|
| lumpy, like clay in a hurry | too many small strokes over no large ones: `drop` them, `smooth` with a wide radius, begin larger |
| ragged along a fold | the crease is deeper than half its radius, or the mesh too coarse: less height, `detail` |
| without its pores after a stroke | the stroke had no `keep`: take it `back`, and do it again with that |
| terraced | `smooth` after the `remesh`, 2 to 3 edges wide |
| torn at a rim | a remesh wider than the wall: do it before the body is made hollow |
| slow | `fewer` at the end. When the form is final, `bake` with `what: "form"` freezes it as a mesh; its strokes are gone then |
| faceted where it is soft | `shade`, or `sharp: false` with the remesh |

A form that bends needs a mesh that is fine at its joints: `guide bones` for its bones, skill `model-motion` for how it moves.
Model it at rest first, limbs a little apart, looking straight ahead.
