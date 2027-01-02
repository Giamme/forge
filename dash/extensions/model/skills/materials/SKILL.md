---
name: materials
description: Smart materials and smart masks for 3D models, as in Substance Painter. How one is built of layers so that it fits any body, which mask finds what, how a formula is written, which parameters a user gets to turn, and how it is kept on the shelf. Use when somebody asks for a material that shows wear, dirt, age or weather, for a mask such as rain streaks or worn edges, or for sliders on one.
---

# Smart materials and masks

A smart material fits a body that it was not made for. Its wear lies on whatever edges there are, its dirt in whatever
hollows, and two to five parameters turn what somebody wants another way. It is a thing on the shelf, with a name, a
line about it and a picture. When a user asks for one, it is done when it is there.

## The way

1. **Look at the shelf first**: `shelf` with `find`. Something near to it is quicker to change than to begin anew: `texture`
   with `base`, or `add` with `from`.
2. **Say what happened to the thing**, in the order in which it happened: what it is made of, what was put on it, what
   wore that off, what gathered on it, what the weather did. That order is the order of the layers, from the lowest up.
   The ready worn ones are made so, and are the best thing to learn from: `texture` with `base: "worn painted steel"` lists its 15.
3. **Make it on a real body**, one with edges and hollows: the one that the user has, or a box with a bevel and a groove.
   A sphere shows neither. One `texture` call with all layers, each with a `name`.
4. **Look at each mask alone**: `mask` with the layer and nothing else shows it in black and white. Most of what is wrong
   with a material is a mask that is everywhere or nowhere.
5. **Give it parameters and save it**: `shelf`, `do: "save"`, with `about`, `tags` and `parameters`.
6. **Put it on two other bodies**, a round one and a large one, and turn each parameter to 0 and to 1: `shelf`, `do: "look"`
   with `turn`. What breaks there is mended before the user sees it. Save again with `replace`.
7. **Tell the user its name and what they can turn.** Nothing else: they see it.

## Layers that make it real

- **Vary the roughness more than the colour.** Two kinds of metal in one tint are told apart by their shine alone. Every
  layer says a `roughness`.
- **Bare metal under paint** is the material itself or the lowest layer, with `metalness` 1; the paint is a `fill` over it
  with `metalness` 0 and a mask by `wear` with `invert`. So the metal shows where paint is gone, and is not painted on.
- **What happens where the paint is gone asks for the paint**: `{ "by": "layer", "name": "Paint", "invert": true }` as the mask of the rust
  has it in the chips alone; `grow` takes it over their rim, `band` is the rim alone, `down` what runs down from there. So every layer
  above knows the one below.
- **Dirt and shade are weak and wide, rust and moss strong and narrow.** An `opacity` of 0.4 to 0.8 for the first, a hard
  border (`from` and `to` close together) for the second.
- **What stands out has a `height`**: moss 0.004, a sticker 0.0002, a thread 0.001, a padding 0.01, rust 0.0005. What is
  only another colour says `height: 0`, or it is a bump.
- **Lighter or darker of the same is `adjust`**, not a colour: `{ "kind": "adjust", "only": ["color"], "lightness": 0.2 }`
  with a mask. When the user turns the colour of the wood, its grain and its light edges go along. Wet is `adjust` as
  well: the colour darker, and `only` the roughness with `darkest` 0.06 and `lightest` 0.22.
- **What light goes into** has `scattering` and a `scatterColor` beside its colour: skin 0.35 and the red of blood, wax, leaves, marble, jade, milk, soap.
  It glows where it is thin and a light is behind it. In a `.glb` it goes along for those that can show it.
- **What belongs together is a group** with one mask: a sticker and its print, wet with its dark and its shine.
- Sizes are those of the real thing, in metres: `scale` of the noise in rust 0.03, of clouds in tarnish 0.1.

## Which mask

| It is | Then |
|---|---|
| chipped, knocked, worn off | `wear`: it goes by edges and corners, and is broken as real wear is; `amount` how much, `size` of the chips, `patchy` how uneven, `open` how much on plain faces |
| only where another layer is, is not, or at its rim | `layer` with the `name` of that one; `invert`, `grow`, `band`, and `down` for what runs out of it |
| polished or faded along edges, softly | `edges`; `ragged` 0.3 to 0.7 so that it is no line |
| dirt, grease, verdigris, shade | `hollows` |
| dust, snow, moss, bird droppings | `facing` up; with `hollows` and `how: "plus"` it creeps down |
| wet from below, mud, a fade | `height` with a `ragged` border |
| patches | `noise`, `from` and `to` near one another |
| only in the joints of bricks, or only on top of them | `relief`, with `invert` for the joints |
| as a pattern: dots, a weave, a picture | `pattern` |
| on a part that a body has a name for: the ears, lids, lips or knuckles of a `person` | `mark` with its `name` (`guide people` has them) |
| on this body here | `select`, `near`, or painted by hand with `brush` and `mask: true` |
| all of these at once, or with a rule of its own | `formula` |

Several masks in a list work one after the other: `times` leaves what both have, `plus` what one of them has, `less` cuts out.
On the shelf there are ready ones: `worn edges`, `rain streaks`, `fingerprints`, `worn by hands`, `water line`.

## A formula

It comes to 1 where the layer is and to 0 where it is not. `guide textures` has all that it can name. What works:

```text
smooth(0.45, 0.6, noise(x*8, y*8, z*8, 5))              patches; the closer the two numbers, the harder the border
g = hollow + (noise(x, y, z, 6) - 0.5) * 1.3            a rule with a ragged border: add a noise to it first,
smooth(1.05 - a, 1.3 - a, g)                            then cut it off. a from 0 to 1 is the slider for how much
noise(x, y * 0.05, z, 5)                                runs down: stretched along y
abs(ny) < 0.5                                           only on walls; ny > 0.5 on what looks up
smooth(0.02, 0, abs(by - a))                            a line around it at the height a
i = floor(across); j = floor(up)                        a square of a grid on each side of the body, and in it:
random(i, j, 1) < a                                     every so many of them,
length(fract(across) - 0.5, fract(up) - 0.5) - 0.3      a circle: below 0 inside, above 0 outside
```

- **No hard borders**: `s < 0` leaves steps. `smooth(0.01, -0.01, s)` is 1 inside and soft at the rim.
- `x`, `y`, `z` run through the body and have no seams. `across` and `up` lie flat on its six sides, and break off where
  one side meets the next: only for what has to lie flat.
- `bx`, `by`, `bz` and `hollow`, `edge`, `light` are from 0 to 1 on any body, `x`, `y`, `z` are metres over `scale`. For
  what should be as large as it really is take the second, for what goes by the form the first.
- The same `random(i, j, 1)` in two layers is the same number: so a print stays on its paper. Another last number is
  another one.
- Give `a` to `d` to what somebody could want to turn.

## Parameters

Two to five, each one word that a person would say: Wear, Dust, Paint, Green, Size. Not `from` or `opacity`.

- **How much** goes from none to a lot, and looks right all the way: `{ "at": "Rust/mask/1/from", "low": 0.9, "high": 0.1 }`.
  For masks by `edges` and `hollows` a lower `from` is more, so `low` is the larger number.
- **A colour** is the field itself: `"Paint/color"`.
- One slider may turn several things at once, as a list: the size of a seam, its thread and its padding.
- Each has an `about`, a line in the user's words: "how far the paint is gone".

## When it looks wrong

| It looks | Then |
|---|---|
| the same all over | the masks: look at each alone. Two layers with one mask by noise need another `seed` |
| like a drawing of dirt | borders too hard, or `opacity` 1: 0.5, and `ragged` |
| good here and wrong on the next body | a mask by `near` or `select`, or a size in metres where it should go by the form |
| flat | no layer has a `height`, or all have one roughness |
| broken off in a line | `across` and `up` on a round body: take `x`, `y`, `z` |
| nowhere: the answer says so | a sphere has no edges, a box no hollows; `from` lower takes softer ones too |

## Recipes

Each is a list of calls: the tool, and what it takes. All tested.

**Old brass with green in the hollows, and a slider for the green.** The green is a rule with a ragged border; the parameter
moves where it is cut off.
```json
[{ "add": { "objects": [
   { "name": "Bell", "shape": "lathe", "profile": [[0, 0], [0.13, 0], [0.14, 0.02], [0.1, 0.03], [0.1, 0.05], [0.115, 0.06], [0.1, 0.2], [0.05, 0.25], [0.02, 0.26], [0.02, 0.275], [0.035, 0.29], [0, 0.31]], "position": [0, 0, 0] } ] } },
 { "texture": { "material": "Bell brass", "objects": ["Bell"], "set": { "color": "#b28c48", "metalness": 1, "roughness": 0.32 }, "layers": [
   { "kind": "noise", "name": "Tarnish", "scale": 0.09, "detail": 6, "contrast": 0.3, "color": "#5d4728", "color2": "#94703a", "roughness": 0.6, "roughness2": 0.4, "metalness": 1, "height": 0, "opacity": 0.6 },
   { "kind": "fill", "name": "Dirt", "color": "#2b2112", "roughness": 0.85, "height": 0, "opacity": 0.85, "mask": { "by": "hollows", "from": 0.1, "to": 0.7 } },
   { "kind": "noise", "name": "Green", "scale": 0.018, "detail": 6, "contrast": 0.2, "color": "#86b8a2", "color2": "#4b8674", "roughness": 0.95, "metalness": 0, "height": 0.0004,
     "mask": { "by": "formula", "scale": 0.1, "a": 0.5, "formula": "g = hollow * 1.1 + (noise(x, y * 0.6, z, 6) - 0.5) * 1.3; smooth(0.95 - a, 1.2 - a, g)" } },
   { "kind": "fill", "name": "Polish", "color": "#ecd092", "roughness": 0.14, "metalness": 1, "height": 0, "opacity": 0.75, "mask": { "by": "edges", "from": 0.05, "to": 0.7, "ragged": 0.35 } } ] } },
 { "shelf": { "do": "save", "kind": "material", "name": "Bell brass", "material": "Bell brass", "about": "old brass with green in the hollows", "tags": ["metal", "old"], "parameters": {
   "Green": { "about": "how far the green has spread", "sets": { "at": "Green/mask/1/a", "low": -0.3, "high": 0.95 } },
   "Tarnish": { "about": "how brown the metal has become", "sets": "Tarnish/opacity" },
   "Polish": { "about": "how bright the edges are rubbed", "sets": "Polish/opacity" } } } },
 { "shelf": { "do": "turn", "material": "Bell brass", "turn": { "Green": 0.9 } } }]
```

**A smart mask: rain streaks, kept for any layer.** Then it lies on a layer of dirt, with other values.
```json
[{ "add": { "objects": [ { "name": "Wall unit", "shape": "box", "size": [0.8, 0.6, 0.3], "bevel": 0.02, "position": [0, 0.3, 0] } ] } },
 { "shelf": { "do": "save", "kind": "mask", "name": "Runs of rain", "about": "runs of water down every wall", "tags": ["rain", "dirt"],
   "thing": [{ "by": "formula", "scale": 0.03, "a": 0.5, "formula": "n = noise(x, y * 0.05, z, 5)\nwall = smooth(0.85, 0.45, abs(ny))\nsmooth(0.7 - a * 0.4, 0.95 - a * 0.4, n + (by - 0.5) * 0.3) * wall" }],
   "parameters": { "Amount": { "about": "how many runs there are", "sets": "mask/1/a" }, "Size": { "about": "how wide they are", "sets": { "at": "mask/1/scale", "low": 0.008, "high": 0.08 } } } } },
 { "texture": { "material": "Weathered paint", "objects": ["Wall unit"], "set": { "color": "#d9d4c4", "roughness": 0.5 }, "layers": [{ "kind": "fill", "name": "Dirt", "color": "#5d5344", "roughness": 0.9, "opacity": 0.7, "height": 0 }] } },
 { "mask": { "material": "Weathered paint", "layer": "Dirt", "mask": "Runs of rain", "turn": { "Amount": 0.7 } } }]
```

**One body made its own by hand**: a smart material from the shelf, a stitched line, a spot rubbed off for this body alone.
```json
[{ "add": { "objects": [ { "name": "Case", "shape": "box", "size": [0.4, 0.26, 0.12], "bevel": 0.03, "position": [0, 0.13, 0] } ] } },
 { "shelf": { "do": "put", "name": "worn leather", "objects": ["Case"] } },
 { "brush": { "object": "Case", "name": "Seam", "tip": "stitches", "radius": 0.003, "color": "#e8d9b8", "height": 0.0006, "strokes": [[[-0.15, 0.21, 0.06], [0.15, 0.21, 0.06]], [[-0.15, 0.05, 0.06], [0.15, 0.05, 0.06]]] } },
 { "brush": { "object": "Case", "name": "Stamp", "stencil": "chequer", "radius": 0.03, "soft": 0, "color": "#3a2418", "strokes": [[[0, 0.13, 0.06]]] } },
 { "brush": { "object": "Case", "layer": "Stamp", "does": "erase", "tip": "sponge", "radius": 0.03, "strokes": [[[0.02, 0.14, 0.06]]] } }]
```
