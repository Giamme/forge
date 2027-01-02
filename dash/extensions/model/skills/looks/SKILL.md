---
name: looks
description: Materials, wear, words, labels, light and pictures of a 3D model. Which ready worn materials there are and how their knobs are turned, what is written on a real thing, which numbers make metal, wood, glass and glow look right, and how to light and frame it. Use when a model gets its colours, when it looks flat, plastic, new or gaudy, or when somebody asks for a mood, a render, a label or a better material.
---

# Materials, light and pictures

What one sees of a thing is its surface. A good form in one even colour looks like plastic out of a mould, and no light mends that. So
nothing larger than a coin stays one even colour, and each kind of part is of its own stuff.

## Materials

Four to six for a thing that one walks up to, more for one that is seen from near: what it is made of, what was put on it, bare metal for what
holds and turns, rubber or cloth where something soft is, a dark one, one accent. Name them after what they are, `Enamel`, not `Red 2`:
a change of one is then a change everywhere.

**Begin from a ready worn one.** They know their own edges and hollows, and have knobs that the tool `texture` turns with `turn`:

| Base | For | Its knobs |
|---|---|---|
| `worn painted steel` | machines, cases, vehicles, tools, signs | Paint, Wear, Rust, Dents, Scratches, Dirt, Dust |
| `worn steel`, `worn gunmetal` | what holds and turns: bolts, hinges, latches, blades, weapons | Metal, Wear, Scratches, Rust, Dirt |
| `old aluminium` | aircraft, pans, trim, cases | Metal, Dull, Streaks, Scratches, Dirt |
| `cast iron` | stoves, machine feet, drain covers, old tools | Iron, Rough, Wear, Rust, Dirt, Dust |
| `chipped enamel` | old signs, mugs, stoves | Enamel, Chips, Rust, Scratches, Dirt |
| `worn brass` | plates, fittings, instruments | Metal, Tarnish, Wear, Scratches, Dirt |
| `worn plastic` | housings, grips, toys | Plastic, Wear, Scratches, Dirt, Dust |
| `old rubber` | tyres, feet, seals, hoses | Rubber, Age, Scuffs, Dirt, Dust |
| `worn varnished wood`, `flaking painted wood` | furniture, handles; doors, boats, fences | Varnish or Paint, Wear, Dirt, Dust |
| `old leather`, `worn canvas` | bags, straps, seats; covers, tents, clothes | Leather, Wear, Creases, Dirt; Cloth, Wear, Stains, Dirt, Dust |
| `dusty glass` | panes, lenses, bottles | Glass, Dust, Scratches |
| `human skin`, `dark skin`, `old skin`, `green skin`, `grey skin` | what the shape `person` makes | the colours Skin, Blood, Round the eyes, Lips and Moles; Ruddy, Spots, Coarse, Shine |
| `teeth`, `gums`, `wet eye`, `iris` | teeth, claws and horns; eyes, which wear theirs by themselves | Teeth, Stains … (`shelf` says all) |

```text
texture  { "material": "Green paint", "base": "worn painted steel", "set": { "size": 2048 }, "turn": { "Paint": "#4d5236", "Wear": 0.5, "Rust": 0.3 }, "objects": ["Body", "Lid"] }
```

- **Turn them for each thing.** As they come they are for something that was used for years. New: Wear 0.1 to 0.2, Rust 0, Dust 0.1. In use:
  0.3 to 0.5. A wreck: 0.8. Wear of 0.5 on everything looks as if somebody had sprayed it on, so give the knobs, the latches and the body
  different amounts. Narrow things, such as ribs and frames, are all edge: they want less than the plate that they lie on.
- **Paint is darker and greyer than one thinks.** Army green is `#4d5236`, machine yellow `#c99a2e`, a red fire door `#8f2a22`, white enamel
  `#dcd8cc`, black `#1c1d1f`. Light and chips make them lively; a bright colour looks like a toy.
- **Skin lives by what is under it.** Red shows where it is thin: ears, nose, lids, lips, knuckles; Blood is its colour and Ruddy how much. It is never one
  colour and never evenly dull. Give `Skin` the colour that it has in full light, `#8f9657` for a green one: a dark colour with a shine on it is rubber. Light goes into it, so put one behind an ear or beside the nose, and look from near with the light `dark`.
- **One accent**, on what matters: a red handle, a yellow band, an orange lever, a lamp that is on.
- `size` is for the largest body that has the material; the small ones get as many pixels to a metre by themselves. Say 2048 on the one or two materials of the
  main bodies and nothing on the rest: each that has it takes the page much room and time. 1,000 to a metre are enough for what
  one walks by, 2,000 to 4,000 for what one holds or looks at from near. `check` says where there are too few.
- `guide materials` has the plain ones (`oak`, `steel`, `glass` …) for what is small or far away, and for a low-poly look.

**When you make one yourself:**

- **Roughness tells the stuff, more than colour.** Polished metal and glazed clay 0.05 to 0.2, plastic 0.35, painted metal 0.4,
  wood 0.6, stone and plaster 0.9. Two parts of one colour and another roughness are two materials to the eye. And it is never even.
- **`metalness` is 1 or 0.** Bare metal is 1; paint, rust, wood, skin and cloth are 0. Metal shows what is around it: it looks
  black in the light `none`.
- **Glass**: `transmission: 1`, roughness 0.02, and a `thickness` in metres as it is. It shows only when there is something behind
  it, and an edge: give it a real `wall`.
- **What glows** has `emissive` and `emissiveIntensity` 2 to 5. It lights nothing by itself: put a light into it.
- **A picture on it**: `map`, a .png, .jpg or .webp of the project.

## Words, labels and signs

Nothing says so quickly that a thing is real. `guide marks` has every field. Four to eight of them on a machine, a case, a tool or a bottle, in
this order:

1. **What it is called**, large, in paint: `{ "kind": "text", "text": "FIELD UNIT 7", "font": "stencil", "at": [0, 0.3, 0.2], "facing": "front", "size": 0.05, "color": "#e5ddc4" }`.
   Army and freight `stencil`, machines `block`, space and instruments `wide`, old shops `serif`, cars and fridges of the fifties `script`.
2. **A data plate** on a part `name plate` or a sticker: a `label` with a heading, rows such as `"SERIAL NO. | 87-20461\nWEIGHT | 42 kg"`, and a `code`.
3. **A warning** at the thing that it warns of: `"sign": "electric"`, `"band": "#c8321f"`.
4. **Signs for handling**: `{ "signs": ["up", "fragile", "dry"] }` with `clear: true`, as sprayed on.
5. **Something stamped or cast in**: a text with `"height": -0.0008, "only": ["height"]`.
6. **Something added later by hand**: a date of inspection, a number over an older one, a strip of tape.

They lie on the paint of a worn material by themselves (`on`), so chips and scratches go through them. What is stuck on rather than painted gets `worn` 0.1 to
0.4. Write what a maker would write: real words, numbers that could be, no filler. Letters for reading from a step away are 2 cm and more.

## Textures

`guide textures` has all layers and masks. Six to sixteen layers are usual for a surface that is seen from near, and each does one thing:

- **From what it is to what happened to it**: the stuff (wood, stone, bare metal), what was put on it (paint, varnish),
  what took that off (mask `wear`: edges, corners, knocks), what the open place did then (rust, grey wood), what gathered (`hollows`, `facing` up),
  what ran down, scratches, dust.
- **One layer knows another**: the mask `layer` has rust only where the paint is gone, a pale rim round each chip by `band`, a brown run below it by `down`. That is what tells real wear from stains.
- **Wear is broken.** An edge is whole for the most part, and off where it was struck. A line of one width along every edge looks drawn. `wear` with `patchy`
  0.9 leaves long stretches whole. `edges` goes all along, so it needs a second mask by `noise`, 0.1 to 0.2 wide.
- **A dent is form**: layer `dents` bends the light and takes the paint off. Few and large, not many and even.
- **Sizes are those of the real thing.** Growth rings are 5 mm apart, a brick is 22 cm long. A model that is smaller than
  the thing says `scale` on the material, once for all layers. The answer says which layers are too large or too fine.
- **Loud where something happened, quiet elsewhere.** Two colours of one pattern lie near one another; stains have an `opacity` of 0.2 to 0.5; `height`
  is a few tenths of a millimetre.
- **A ground or a wall** has `tile`, one to four metres, and a pattern large enough that it is not seen to come again.
- **One thing alone** is painted: `paint` puts words, pictures and stains on one body, over its material, and `brush` strokes, with
  tips, stencils, clone and smudge. A scrape by the handle, a run of oil under the cap, soot at the vent: two or three such places tell its story.
- **The ready wear is the same on every side, so add what happened only here.** Two or three knocks of different size, at the corners and edges that are
  struck first. Each is a dent with a cluster of chips round it, and never one bare blob: the top coat is off in flakes (`near` times a sharp `noise`),
  the primer shows, and bare metal lies within that, a few millimetres from its border:
```text
paint    { "object": "Body", "layers": [
  { "kind": "dents", "name": "Struck", "scale": 0.06, "amount": 0.7, "width": 0.03, "vary": 0.6, "height": -0.003, "mask": { "by": "near", "at": [0.2, 0.15, 0.15], "radius": 0.07 } },
  { "kind": "fill", "name": "Primer", "color": "#8f8b7e", "roughness": 0.8, "metalness": 0, "height": -0.0001, "mask": [{ "by": "near", "at": [0.2, 0.15, 0.15], "radius": 0.13, "soft": 1 },
    { "by": "noise", "scale": 0.03, "detail": 7, "from": 0.47, "to": 0.49 }, { "by": "near", "at": [0.2, 0.15, 0.15], "radius": 0.03, "how": "plus" }] },
  { "kind": "noise", "name": "Bare", "scale": 0.02, "color": "#c3c5c6", "color2": "#85878a", "roughness": 0.28, "roughness2": 0.45, "metalness": 0.95, "height": -0.0003, "mask": { "by": "layer", "name": "Primer", "grow": -0.0025, "torn": 0.002 } } ] }
```
- **What a user should be able to turn**, wear, dust, a colour, gets parameters and goes on the shelf: skill `model-materials`.
- **Judge it from near**, in the picture with the lamp at its side, and once more in the whole scene.

**What tells a painted thing from a coloured one:**

- **A patch that is sewn or glued on** is two layers with the same mask: a `fill` with `height` 0.001 and `levels` 1, which
  raises it flat over the weave, then its own stuff. A stitched line is a `stroke` with `dash`, a little inside its edge.
- **Lettering** says `facing`, or it bends with what is under it. A letter is about 0.8 as wide as it is high: seven of them
  at 0.05 are 0.3 wide, and `paint` says when that is more than the side has.
- **All round a horn, a cuff, a leg**: a mask by `near` with `points` along its middle. A mask by `stroke` stays on the side
  that it was stroked on: a belly, a stripe.
- `select` with a `tag` that `mesh` gave colours just those faces: spikes, the rims of lids, the inside of a cut.

**Light enough for a game.** Paint a fine body, and have `light` make a version of it with few faces: its bumps, edges and
letters are pictures then. The drum below has 1,500 triangles for 9,500, and only its outline tells. `bake` it again after a
change of the fine one. Skill `model-game` has the whole way, from the sculpt to the engine.

## Light

`world` sets it for all of the scene.

| | |
|---|---|
| `studio` | even and bright, soft shadows: to work in, and for white and light things |
| `dark` | a dark studio with a large lamp at the side: metal, edges and scratches show. The one to present a thing in |
| `soft` | hardly any shadow: for judging colours |
| `day`, `sunset` | a sun and a sky: for houses, landscapes, vehicles. `turn` brings the sun around |
| `night` | dark blue, so that lamps and windows show |
| `none` | only the lights of the scene |

- A lamp of the scene shows best with `strength` 0.2 to 0.5, and `ground: "floor"`, on which its light falls.
- Say what a light is for: the one that shapes the form comes from the side and a little above, never from the
  viewer. One is often enough beside `studio`.
- `intensity`: a desk lamp 1 to 2, a ceiling light 20, a sun 3. A spot shines down until it is turned or has a `look`.
- `background: "sky"` puts the sky of the light behind; a plain colour near the model's own keeps the eye on it.

## A picture of it

- A `camera` with `look` at the main part, saved in the scene, gives the same picture each time: `look` and `export` as
  `png` take its name as the view.
- `fov` 20 to 30 for a thing, 35 to 45 for a room, 60 only to exaggerate. A long lens from further away looks calmer.
- From a little above for small things (`lift` 15 to 25), from the height of the eyes for houses and people.
- Let it fill two thirds of the picture, and turn it by 25 to 40 degrees: two sides show.

## When it looks wrong

| It looks | Then |
|---|---|
| flat, like cardboard | edges without a `bevel`; one roughness for everything; light `soft` |
| like plastic, or a toy | even colours: a worn material for each; roughness 0.3 to 0.5 on what is wood, stone or cloth: 0.6 and more |
| like a drawing, each edge with a pale line | a mask by `edges` that is everywhere: `wear` with `patchy` 0.7, or `Wear` turned down |
| as if dirt had been sprayed on | the same amount everywhere: less of all, and two or three places that were really used |
| empty | no words, no labels, no screws: skill `model-build`, its plan |
| gaudy | too many pure colours: darker and greyer ones, and one accent |
| black | metal in `none` or `night`; a light shut into a body; `exposure` |
| pale, washed out | `strength` or `exposure` over 1 with light materials |
| unreal in size | bevels or noise too large for what it is; no small part that tells the size |

## Recipes

Each is a list of calls: the tool, and what it takes. All tested.

**A leather patch, sewn on canvas.**
```json
[{ "add": { "materials": { "Canvas": { "color": "#40649a", "roughness": 0.9, "layers": [{ "kind": "weave", "scale": 0.002, "color": "#40649a", "color2": "#28436b", "height": 0.0003 }] } }, "objects": [
   { "name": "Pouch", "shape": "box", "size": [0.16, 0.1, 0.05], "bevel": 0.022, "position": [0, 0.05, 0], "material": "Canvas" } ] } },
 { "paint": { "object": "Pouch", "size": 2048, "layers": [
   { "kind": "fill", "color": "#7a4a2b", "height": 0.0009, "levels": 1, "mask": { "by": "near", "points": [[-0.045, 0.05, 0.025], [0.045, 0.05, 0.025]], "radius": 0.026, "soft": 0.03 } },
   { "kind": "leather", "scale": 0.0025, "color": "#8a5633", "color2": "#5f3a20", "mask": { "by": "near", "points": [[-0.045, 0.05, 0.025], [0.045, 0.05, 0.025]], "radius": 0.026, "soft": 0.03 } },
   { "kind": "stroke", "points": [[-0.045, 0.072, 0.025], [0.045, 0.072, 0.025], [0.062, 0.064, 0.025], [0.067, 0.05, 0.025], [0.062, 0.036, 0.025], [0.045, 0.028, 0.025], [-0.045, 0.028, 0.025], [-0.062, 0.036, 0.025], [-0.067, 0.05, 0.025], [-0.062, 0.064, 0.025], [-0.045, 0.072, 0.025]], "radius": 0.0006, "dash": 0.003, "color": "#efe4cb", "height": 0.0004 },
   { "kind": "text", "text": "NORD", "at": [0, 0.05, 0.025], "facing": "front", "size": 0.018, "weight": 0.7, "color": "#e8d9b8" } ] } }]
```

**A worn drum with lettering, baked onto 1,500 triangles.** `turn` gives the ready material another colour and more rust. The fine drum
stays in the model, hidden, and out of the game.
```json
[{ "add": { "objects": [
   { "name": "Drum", "join": "union", "position": [0, 0, 0], "children": [
     { "name": "Barrel", "shape": "cylinder", "radius": 0.29, "height": 0.86, "bevel": 0.012, "position": [0, 0.43, 0] },
     { "name": "Hoops", "shape": "torus", "radius": 0.29, "tube": 0.012, "position": [0, 0.29, 0], "repeat": { "count": 2, "offset": [0, 0.28, 0] } },
     { "name": "Rims", "shape": "torus", "radius": 0.288, "tube": 0.014, "position": [0, 0.016, 0], "repeat": { "count": 2, "offset": [0, 0.83, 0] } },
     { "name": "Cap", "shape": "cylinder", "radius": 0.035, "height": 0.02, "bevel": 0.004, "position": [0.17, 0.865, 0] } ] } ] } },
 { "texture": { "material": "Barrel paint", "base": "worn painted steel", "objects": ["Drum"], "turn": { "Paint": "#2f5d50", "Wear": 0.45, "Rust": 0.6 } } },
 { "paint": { "object": "Drum", "size": 2048, "layers": [
   { "kind": "text", "text": "OIL 07", "at": [0, 0.43, 0.29], "facing": "front", "size": 0.1, "weight": 0.8, "color": "#efe7d6", "font": "stencil" } ] } },
 { "light": { "object": "Drum", "triangles": 1500, "size": 2048 } }]
```
