---
name: looks
description: Materials, light, ground and cameras of a 3D model. Which numbers make metal, wood, glass and glow look right, how few colours it takes, and how to light and frame a scene. Use when a model looks flat, plastic or gaudy, or when somebody asks for a mood, a render or a better material.
---

# Materials, light and pictures

## Materials

Three to five for a model: a main one, a second, a metal or a dark one, an accent. Name them after what they are,
`Enamel`, not `Red 2`: a change of one is then a change everywhere.

- **Begin from a ready one**: `{ "base": "oak", "color": "#8a5a33" }`. `guide materials` lists them.
- **Roughness tells the stuff, more than colour.** Polished metal and glazed clay 0.05 to 0.2, plastic 0.35, painted
  metal 0.4 with a `clearcoat`, wood 0.6, stone and plaster 0.9. Two parts of one colour and another roughness are two
  materials to the eye.
- **`metalness` is 1 or 0.** Bare metal is 1; paint, wood, skin and cloth are 0. Its colour is the metal's: grey for
  steel, `#e3c281` for brass. Metal shows what is around it: it needs a light all around (`studio`, `day`), and looks
  black in `none`.
- **No pure colours.** Real reds are near `#b3261e`, greens near `#4f8b3b`, whites `#eeeae0`, blacks `#1c1d1f`. One
  bright colour is enough, on the part that matters.
- **Glass**: `transmission: 1`, roughness 0.02, and a `thickness` in metres as it is. It shows only when there is
  something behind it, and an edge: give it a real `wall`. Coloured glass has a light colour, not a deep one.
- **What glows** has `emissive` and `emissiveIntensity` 2 to 5. It lights nothing by itself: put a light into it.
- **A picture on it**: `map`, a .png, .jpg or .webp of the project.

## Textures

What is seen from near needs more than one colour. The tool `texture` gives a material layers, `guide textures` has them
all.

- **Begin from a ready one** and change what is wrong: `{ "material": "Hull", "base": "worn painted metal", "change":
  [{ "at": 2, "set": { "color": "#b3261e" } }] }`. Four to six layers do.
- **From what it is to what happened to it**: the stuff (wood, stone, bare metal), what was put on it (paint, varnish),
  what wore it down (`edges`), what gathered on it (`hollows`, `facing` up), and last a few scratches.
- **Sizes are those of the real thing.** Growth rings are 5 mm apart, a brick is 22 cm long. A model that is smaller than
  the thing says `scale` on the material, once for all layers. The answer says which layers are too large or too fine.
- **Quiet beats loud.** Two colours of one pattern lie near one another; stains have an `opacity` of 0.2 to 0.5; `height`
  is a few millimetres. Vary the roughness as well: it shows where light runs over it.
- **A ground or a wall** has `tile`, one to four metres, and a pattern large enough that it is not seen to come again.
- **One thing alone** is painted: `paint` puts words, pictures and stains on one body, over its material, and `brush` strokes, with
  tips, stencils, clone and smudge.
- **What a user should be able to turn**, wear, dust, a colour, gets parameters and goes on the shelf: `guide smart`. Ready ones
  are there: `shelf` lists them.
- **Judge it from near**, in the picture with the lamp at its side, and once more in the whole scene.

**What tells a painted thing from a coloured one:**

- **A patch that is sewn or glued on** is two layers with the same mask: a `fill` with `height` 0.001 and `levels` 1, which
  raises it flat over the weave, then its own stuff. A stitched line is a `stroke` with `dash`, a little inside its edge.
- **Lettering** says `facing`, or it bends with what is under it. A letter is about 0.8 as wide as it is high: seven of them
  at 0.05 are 0.3 wide, and `paint` says when that is more than the side has. A mask of `noise` wears it off.
- **All round a horn, a cuff, a leg**: a mask by `near` with `points` along its middle. A mask by `stroke` stays on the side
  that it was stroked on: a belly, a stripe.
- `select` with a `tag` that `mesh` gave colours just those faces: spikes, the rims of lids, the inside of a cut.

**Light enough for a game.** Paint a fine body, make a copy with few faces, and `bake` the looks of the one onto the other:
its bumps, edges and letters are pictures then. The drum below has 1,500 triangles for 9,500, and only its outline tells.
Bake again after a change of either.

## Light

`world` sets it for all of the scene.

| | |
|---|---|
| `studio` | even and bright, soft shadows: for a thing by itself. The one to begin with |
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
| like plastic | roughness 0.3 to 0.5 on what is wood, stone or cloth: 0.6 and more |
| gaudy | too many pure colours: take the brightest one out |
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

**A worn drum with lettering, baked onto 1,500 triangles.** `change` gives the ready texture another colour. The fine drum goes
at the end; hide it instead while you still work on it.
```json
[{ "add": { "objects": [
   { "name": "Drum", "join": "union", "position": [0, 0, 0], "children": [
     { "name": "Barrel", "shape": "cylinder", "radius": 0.29, "height": 0.86, "bevel": 0.012, "position": [0, 0.43, 0] },
     { "name": "Hoops", "shape": "torus", "radius": 0.29, "tube": 0.012, "position": [0, 0.29, 0], "repeat": { "count": 2, "offset": [0, 0.28, 0] } },
     { "name": "Rims", "shape": "torus", "radius": 0.288, "tube": 0.014, "position": [0, 0.016, 0], "repeat": { "count": 2, "offset": [0, 0.83, 0] } },
     { "name": "Cap", "shape": "cylinder", "radius": 0.035, "height": 0.02, "bevel": 0.004, "position": [0.17, 0.865, 0] } ] } ] } },
 { "texture": { "material": "Barrel paint", "base": "worn painted metal", "objects": ["Drum"], "change": [{ "at": 2, "set": { "color": "#2f5d50" } }, { "at": 4, "set": { "opacity": 0.6 } }] } },
 { "paint": { "object": "Drum", "size": 2048, "layers": [
   { "kind": "text", "text": "OIL 07", "at": [0, 0.43, 0.29], "facing": "front", "size": 0.1, "weight": 0.8, "color": "#efe7d6", "metalness": 0, "mask": { "by": "noise", "scale": 0.05, "from": 0.3, "to": 0.38 } } ] } },
 { "copy": { "objects": ["Drum"] } },
 { "rename": { "from": "Drum 2", "to": "Drum light" } },
 { "paint": { "object": "Drum light", "layers": [] } },
 { "mesh": { "object": "Drum light", "ops": [{ "kind": "fewer", "to": 1500 }] } },
 { "bake": { "object": "Drum light", "from": ["Drum"], "size": 2048, "occlusion": 0.6 } },
 { "remove": { "objects": ["Drum"] } }]
```
