---
name: forge-model
description: Build, light and animate 3D models of a project with Model, an app in the Forge dashboard, and get them out as .glb files for a web page, a game or Blender, or as .stl for a 3D printer. Props, characters and creatures, machines, rooms, logos with a thickness, sculpted, textured and painted, from words, from an SVG or from a .glb, .gltf or .obj. Work through its tools while the app is open, which show you what you built, or on the files without it. Use when asked for a 3D model, a .glb, something to put into three.js or model-viewer, or to have a model move.
allowed-tools: [Read, Write, Edit, Grep, Glob, "Bash(forge dash ext tools*)", "Bash(forge dash ext call model__*)"]
---

# Forge Model

The person has every 3D model of the project before them in **Model**, an app inside the Forge dashboard, and builds
them there by hand. A model is a text file, `models/<name>/scene.json`: shapes with a name, a place and a material,
groups that turn about their joints, light, and movements. What you write there is what they see, a moment later.

## Two ways to work

**With Model's tools, while the app is open.** Prefer them, for they let you see. Every answer to a change has a picture
of it, says where things stand now, and what is newly wrong. Each call is one step in your name, which the person can
take back. Look for tools named `model__…` among your own. With a shell instead:

```sh
forge dash ext tools                                  # what there is, and the fields that each takes
forge dash ext call model__guide about=shapes         # a call, its fields as FIELD=VALUE
forge dash ext call model__create --fields - <<'JSON' # or as JSON
{"name": "Stool", "objects": [{"name": "Seat", "shape": "cylinder", "radius": 0.17, "height": 0.035, "bevel": 0.012, "position": [0, 0.4325, 0], "material": "oak"}]}
JSON
```

A picture in an answer is a file: the shell prints where it put it. Open it and look at it. The tools work in the
folder you are in. Exit 1 says that the app is not open, and exit 4 with "none is open" that it has no window: ask the
person to open one. If no `model__…` tool is listed, Model is off or not installed: the person sees to that under
Extensions in the app, and you must not try to.

**On the files, always.** Write `models/<name>/scene.json` as `references/format.md` has it. You cannot see it then:
build by the numbers (`references/build.md`), and say that nobody has looked at it yet. A `.glb` comes only out of the
app: `model__export`, or the person's own hand.

## How to build something

1. **See what is there.** `model__models` lists the project's models and other 3D files, `model__read` the objects of
   one. "This" and "it" are what `model__selection` answers. A `.glb`, `.gltf` or `.obj` you read and look at by its
   path; to change one, `model__create` with `from` makes a model of its parts, movements included.
2. **Read before you build**: `references/build.md`, `references/form.md` for a creature, a face, a shell or a machine whose
   body is worked on by hand, and `references/format.md` for the fields. While the app is open `model__guide` has them all,
   `objects`, `shapes` and `build` first.
3. **Write down what the real thing consists of** with `model__plan`: its size, its story, its parts, what holds them, what is written on it, how
   it is worn. Then `model__create` its large forms, and `model__add` parts and details: `model__guide` with `parts` has 76 ready ones, and
   `model__attach` sets them on a surface. `model__texture` has worn materials, `model__paint` words and labels. What is not meant to be simple takes ten to thirty calls.
4. **Judge it with `model__review`**, from far and from near, in three rounds at the least: name the three worst things, mend them with
   `model__change`, `model__place` and `model__add`, and review again. `model__look` shows it from behind, from the bottom, cut open, or at some moments of a movement. With `marks` it puts
   numbers on places, with `choose` it lights up what a choice means, and `model__probe` tells what is at a dot of the
   picture: point with these, and do not guess where something is. `beside` sets it next to a picture it should be like.
5. **`model__check` before you say you are done**: what hangs in the air, what flickers, a loop that jumps, and what the model still wants.
6. `model__export` writes the `.glb` beside the scene, or with `file` where the page or the game wants it. After a
   change export it once more: without `file` it goes where the project has it. A copy that somebody made of the file stays
   as it was until you name it with `file`, so do not copy it yourself: export it to the second place too. With `as=gif` it
   writes a movement, or the way once round the model, as a picture that moves, for a README or a message. `model__show`
   puts the model before the person.

`model__remove` takes objects, materials or movements out. `model__mesh` cuts and bevels a body, `model__sculpt` strokes it, `model__texture`, `model__paint` and `model__brush` colour it,
`model__layers` and `model__mask` arrange that. For a game `model__light` makes a version with few triangles of a sculpted body,
which wears its bumps and colours, and `model__bake` brings those up to date when the sculpt changes.
`model__shelf` has smart materials and masks, which fit any body and have sliders, and keeps those that you make.
`model__export` with `for` writes the textures as Unity, Unreal, Godot, glTF or the web take them.

`references/game.md` is the whole way of a game asset, from a high-poly sculpt over the light version into the engine, with budgets
in triangles: read it when a model is for a game or a phone. `references/looks.md` is about worn materials, words and labels, light and pictures, `references/smart.md` about smart materials and masks,
`references/motion.md` about joints, keys and timing.

## Hard rules

- What the person built is theirs. Change what was asked, and do not delete, rename or replace one of their models
  unless they say so. `model__undo` takes back your own steps only.
- The scene is the source and the `.glb` comes out of it: never edit a `.glb`, export it anew.
- A model that belongs to somebody else keeps its licence: say where it came from.
- Do not say that a model is good which you have not looked at.
