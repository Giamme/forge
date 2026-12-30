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
- **One thing alone** is painted: `paint` puts strokes, words, pictures and stains on one body, over its material.
- **Judge it from near**, in the picture with the lamp at its side, and once more in the whole scene.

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
