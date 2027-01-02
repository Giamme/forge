# Model

An extension of forge's dashboard app for making 3D models, by hand and with your AI: a lamp, a creature, a game's
props, a character that walks. You put them together from shapes, edit and sculpt them, paint their textures, give them
bones and have them move, and take them out as a `.glb` that browsers, game engines and Blender open.

<p align="center">
  <img src="../../docs/media/model.webp" width="880" alt="Model with a small robot open: its parts on the left, the robot in the middle with the handles on the arm that is picked, the arm's place, turn and size on the right, and the keys of its wave below.">
</p>

- **A model is a file you can read.** `models/<name>/scene.json` says "a cylinder, 7.5 cm wide, red" and not a million
  numbers. A cylinder stays one: change its radius next week, see the change in a diff, take it back.
- **You and your AI work on the same thing.** It has your means, in 41 tools. What it does shows before your eyes, in
  its name, as one step that you can take back. It also looks at its work: it takes pictures from any side, and is
  told what hangs in the air.
- **It is all on your computer.** Model needs no account and no download, and works with the network off.

```bash
forge dash ext add model        # from the index, or from a clone: forge dash ext add dash/extensions/model
```

## What you can do with it

**Begin.** Say on the first page what to build, open a starter (a desk lamp, a robot, a rocket, a cup, an island, a worn crate), or
bring a file.

**Build.** Boxes, cylinders and cones, spheres, capsules, rings, tubes along a line, a profile turned round its axis, an
outline with a thickness. Round their edges, make them hollow, bend, twist, taper, smooth or roughen them. Join
bodies, cut one out of another, or have them run into one another like clay. Each keeps its parts, so that you can
still move the hole. Copies in a row, round a circle or in a mirror stay one object. A section runs along a line for a
handrail or a moulding, and several sections one after the other make a blade or a hull.

**Take what is ready.** The shelf has 76 parts that many things are made of: bolts, latches, hinges, handles, vents, lamps,
screens, panels, feet. Drag one onto a body, and it lies on the face under your hand, turned as that is. Each has sizes of its own.
What you make yourself can go on the shelf beside them.

**Write on it.** Letters in ten typefaces, standing out, pressed in or printed, and rubbed off where the paint is. Labels with rows
of words, signs and barcodes lie flat on what they are stuck to, and have corners that come up with age.

**Give it a look.** 112 ready materials, from walnut to neon: drag one onto a part. Change its colour, how rough it is,
how clear, or lay a picture over it: one of the project, or one that Imagine makes from your words, where that extension
is on. 65 of them have a texture, such as mossy stone, denim, or paint that is chipped to the metal where its body has edges. It is made of layers: wood under
varnish under dust, each with its colours, its bumps, and where it is, as on edges, in hollows or on what looks up. It
runs through the body, so there are no seams and nothing to unwrap. Your AI makes others, paints on a body, writes words
on it, and bakes all of it into pictures where a game wants those. Six kinds of light all around, and lamps, spots and suns of your own. Hold still for a moment, and the shadows
turn soft.

**Ask for a smart material.** "Old brass with green in the hollows, and let me turn the green": the Modeller makes it, tries it on
other bodies, and puts it on the shelf with its picture and its sliders. It fits any body, since its wear goes to the edges
that are there and its dirt to the hollows. Masks work the same way: rain streaks, fingerprints, a water line. What is on
the shelf is a readable file, of this project or of all of yours.

**Work on one body by hand.** Pick it, and change the way you work in the bar or with a key; `Escape` goes back.

- **Mesh** (`Tab`): its points, edges and faces. Click, drag a box, `Alt` click for a loop. Move, turn and size them
  with the handles, also softly; pull out, inset, bevel, cut a loop or with a knife, bridge, fill, merge, dissolve.
- **Sculpt** (`C`): sixteen brushes and a mask. The ring lies on the body. `Shift` smooths, `Ctrl` goes the other way,
  `[` and `]` change the width, and a pen that you press less has a narrower brush. **Stamp** presses a picture of yours
  in: click to put it down, drag to turn and size it, or have it follow the drag. `Page up` and `Page down` say what a brush
  works on, from the large forms to the fine detail: what is finer stays on top as it is, and `W` hides it meanwhile.
- **Texture** (`P`): paint on the body or on its texture laid flat beside it; what you do on the one shows on the other
  under your hand. `B` paints, `E` rubs out, `Shift` draws a straight line, `I` takes up what is under the pointer.
  Smudge, blur, sharpen and clone work on all that lies beneath. Fill a side, press a picture or words on.

In Texture the layers of a body are a tree: groups, names, small pictures of each layer and of its mask, how it blends and
how much it covers. Drag them, or use the keys. Press the picture of a mask, and the brush paints that. Look at one map
alone: colour, roughness, metal, height, normal, occlusion, glow. The **shelf** beside it has materials, masks, tips of
brushes and stencils. Drag one onto a body, a layer or between two of them; save your own, for this project or for all of
yours. What can be turned of a smart material is a slider. `Ask for a material…` opens the chat with what you have picked.
`Export` has textures for Unity, Unreal, Godot, glTF or the web, called and packed as each wants them.

**Make somebody.** `Add` has a head, a figure and a hand, with eyes that look where you say and teeth. In the pane on the right there
is a slider for all that makes a face: age, build, more than a hundred features from the brow to the chin, what the face does, each fold, moles.
Far beyond what people have it becomes a creature. Skins come with it: red where they are thin, with spots and pores, and light goes into them.
Your AI says "left brow" or "corner of the mouth" where it wants to work, and the strokes find it. Then sculpt on.

**Take a sculpt into a game.** Sculpt as finely as you like, a body may have a million faces, and mark it as high-poly:
nobody tells you then that it is too heavy. `Make the light version…` gives it a twin of a few thousand triangles that looks
the same: its bumps, colours and hollows are pictures on it. What is built of shapes is built once more out of the same shapes with few
faces each, so its edges stay straight and its bolts round. Look at the one, the other, or both, the edges of the light one
over the sculpt. Change the sculpt later, and the pane says that the pictures are old; `Bake again` is one press. What you
export has the light one alone. A sculpt that can smile has a light version that smiles along. Your AI does all of it with
one call, and knows how many triangles a crate, a sword or a hero may have.

<p align="center">
  <img src="../../docs/media/ext-model-sculpt.webp" width="880" alt="Model with an old diving helmet open: the hammered brass of its sculpt with green in the hollows, the edges of its light version over it in rings round the windows, and on the right which of the two shows, the triangles of the sculpt and the budget of the light one.">
</p>

**Draw the edge flow of a light body.** What bends and speaks needs its edges in the right places. Pick the sculpt and press
`Draw the edge flow…`: a mesh of four-cornered faces lies on it, the same on both sides, and a line over the view says what comes
next. Drag along a brow or round the lips, press a neck for a ring, drag from the middle of an eye outward for rings
about it: each time the mesh follows in a moment. Press a line to pick it, pull its dots, or `Delete` it. Say how many faces
there are, and drag out the places where they are smaller. Under **Lay faces** you put down single faces, rows, bands and
fields by hand, on what is there or on a bare sculpt (`Lay a light mesh by hand…`), and see each before you let go. Under
**Points** they stay on the sculpt while you move, slide and even them out, and `E` pulls the next row of faces out of an open
edge. What you moved or deleted stays where it was when a line comes later or the sculpt changes. The pane says how good it is, and
shows the points that do not have four edges, and what lies on one side only when the mirror would leave that out. `Light`,
`High` and `Both` say what you see of the two. Your AI has the same with the tools `flow` and `mesh`, and what either of you
writes the other can go on with.

<p align="center">
  <img src="../../docs/media/ext-model-flow.webp" width="880" alt="Model with a head that can smile: over its sculpt lies a mesh of four-cornered faces, which goes in rings round the eyes and the lips. The line round the lips is picked and shows its dots. On the right are the lines one below the other, how many faces have four corners, and how far the mesh lies from the sculpt.">
</p>

Each time you let go there is one change more in the file, which you and your AI can read, and one step to undo. The pane
lists all that was done to a body, its forms and its layers: open a line to change any number, put it earlier or later, or
take it away. `?` shows all the keys.

**Have it move.** Ten ready movements: nod, shake, sway, spin, bob, bounce, pulse, slide, orbit, arrive. Or set keys in
the timeline, or record: move the time, move the part. A model can have many clips, each with a name. On the first page
it plays them while the pointer rests on its picture.

**Give it bones.** Ask your AI to rig a character: it finds where the joints go in a person, an animal on four legs, a bird
or a snake, and the body bends with them. Then it walks, runs, sits, waves or flaps its wings, as large as it is, with feet
that stand still on the ground. Hands and feet reach for things, heads look at them, tails and hair swing. All of it goes
into the `.glb` for a game, and a rigged `.glb` of somebody else comes in with its bones.

**Bring something.** Drop a `.glb`, `.gltf` or `.obj` on it, a drawing (`.svg`), which gets a thickness, or a picture.
Many downloads are several files, a `.gltf` with its `.bin` or an `.obj` with its `.mtl`, and pictures beside them: open
the folder that they lie in, or drop them all together. A 3D file comes in one piece. Take it apart, and each of its
parts is an object that you can move, recolour or leave out; its paint is a material of the model, and a change of it is
on all that has it; and the movements it has are clips in your timeline, mostly in the few keys that somebody drew them
with.

**Look at any 3D file of the project.** The first page shows them all. A press opens one as it is, with its parts, its
materials and its movements, and writes nothing. "Make a model of it" makes one of its parts, for you to go on with.
Save a file or a picture again in another program, and Model shows it as it is now. What of it is missing, it says.

**Have two open.** The middle button on a picture of the first page, `Ctrl Enter` or "Open in a new tab" in its menu gives
a model or a file a tab of its own. Drag the tab to a side and two stand beside one another. The chat, and an AI that
asks what is open, go by the one where you pressed something last.

**Have your AI think first.** For a thing of any size the Modeller writes down a plan: what the real one consists of, its forms, parts,
details, materials and marks. It stands beside the objects, and you may change it. Model says what of it is still missing. Then the
Modeller looks again, as a strict eye would: from afar, in clay, from near and under a low lamp. This is what two agents made out of
one sentence each, "a sci-fi medical supply crate for my game" and "a goblin's head". Afterwards we changed the
struck places in the crate's paint by hand, and brought the materials of both up to what Model has now, with a lighter skin for the goblin:

<p align="center">
  <img src="../../docs/media/ext-model-crate.webp" width="436" alt="A white medical crate with dark guards at its corners, two latches, a lit screen, a keypad and lettering. Its paint is chipped along the edges and at two places that were struck.">
  <img src="../../docs/media/ext-model-goblin.webp" width="436" alt="A goblin's head on a turned wooden foot with a brass plate: wrinkled green skin that is redder at the ears and the nose, yellow eyes under a heavy brow with a scar, a crooked smile with pointed teeth, and two rings in an ear that lacks a piece.">
</p>

**Take it out.** As `.glb` into the project or your downloads, with its names, materials, lights and clips; as `.stl` in
millimetres for a printer; as a picture of the view, also without a background. The `.glb` lies beside the scene, or in
the folder that you or your AI say, as where a game has its models. It says of itself which model it is: so Model knows it
wherever you move it, writes it there again when you export the model anew, and says so when the model has changed since.
A copy that you make of it, to keep one as it was, stays as it is.

**Show it.** The dark studio puts a model on concrete between strip lights, and a camera can blur what it does not look at. "Sheet of
several views" makes one picture of it from all sides, with captions.
"Picture that moves" writes one turn of a movement, or once round the model, as a `.gif` for a README, a chat
or a mail, or as a `.png` that moves with nothing behind the model. You see it play before you save it. This is one:

<p align="center">
  <img src="../../docs/media/model-robot.gif" width="400" alt="The robot leans its head to one side and waves.">
</p>

**In the rest of the app** a project's page shows its models, a run's page the models that it changed, before and
after, and a message can take a picture of one along. From a run you open the change itself: what is new, what is gone,
what is another, in the view and line by line.

| | |
|---|---|
| Drag, right drag, wheel | turn the view, slide it, come nearer |
| Click, double click, Escape | pick a thing or its group, go into it, come out |
| G, R, S, then X, Y or Z, then a number | move, turn, size, along one direction, by just so much |
| Shift A | add something |
| Ctrl D, Alt drag | a copy |
| Ctrl G | a group |
| Alt Shift U, S, I | join, cut out, keep what they share |
| End | put it on the ground |
| F, Home | see what is picked, see everything |
| 1, 3, 7, 2 | from the front, the right, above, a corner |
| Space, K, Shift K | play, set a key, record |
| Ctrl E | export |
| Ctrl Z | take the last step back, your AI's too |
| ? | every key |

On a Mac it is Cmd in place of Ctrl, and the page says so.

## Your AI

**Model with AI** opens a chat with the Modeller beside the view. It knows what you have picked: "make this one of brass"
is enough. Any other AI that works in the project can use the same tools: `forge dash ext tools` lists them, and
`forge dash ext call model__look model=desk-lamp` runs one. For an AI in a terminal there is a skill,
[`skills/forge-model`](skills/forge-model/SKILL.md), that tells it how to work with the tools, or on the files when the
app is closed: the card that turns Model on offers to put it where your harnesses have their skills.

Every answer to a change says where things stand now, shows a picture, and tells what the check newly finds: a part that
touches nothing, two faces in the same place, a lamp shut in a body, a clip that jumps. A task of a run may say "a
low-poly tree as `assets/tree.glb`", and the file is there when the run ends.

## The file

A model is JSON in a folder of `models/`. Lengths are metres, angles are degrees, y goes up, and the front looks along z.
This is a whole one, a lamp that nods:

```json
{
  "forge_model": 1,
  "title": "Small lamp",
  "materials": {
    "red": { "color": "#d4512a", "roughness": 0.36, "clearcoat": 0.7 },
    "steel": { "color": "#c4c9cf", "metalness": 1, "roughness": 0.28 },
    "bulb": { "color": "#fff1d6", "emissive": "#ffc98a", "emissiveIntensity": 5 }
  },
  "objects": [
    {
      "name": "Foot", "shape": "cylinder", "radius": 0.075, "height": 0.018, "bevel": 0.006, "origin": "bottom",
      "material": "red"
    },
    {
      "name": "Post", "shape": "cylinder", "radius": 0.005, "height": 0.285, "position": [0, 0.018, 0],
      "origin": "bottom", "material": "steel"
    },
    {
      "name": "Head", "position": [0, 0.288, 0], "rotation": [0, 0, 25],
      "children": [
        {
          "name": "Shade", "shape": "cylinder", "radius": 0.055, "height": 0.085, "top": 0.006, "wall": 0.002,
          "position": [0, 0.012, 0], "origin": "top", "material": "red"
        },
        { "name": "Bulb", "shape": "sphere", "radius": 0.018, "position": [0, -0.03, 0], "material": "bulb" },
        { "name": "Light", "light": "spot", "intensity": 0.6, "position": [0, -0.04, 0] }
      ]
    }
  ],
  "clips": {
    "nod": {
      "length": 2,
      "tracks": {
        "Head": { "rotation": [[0, [0, 0, 25]], [0.4, [0, 0, 3]], [0.8, [0, 0, 32]], [1.4, [0, 0, 25]], [2, [0, 0, 25]]] }
      }
    }
  }
}
```

What is left out is as it usually is. An object that has nothing but `children` is a group, and turns about its own
place: that is the joint. [The whole format](skills/forge-model/references/format.md) is in the skill. When a file does
not read, the page shows the line where it stops, and goes back to the last text that read if you like.

## What it does not do

- Its films are short and silent: one turn of a movement, or once round the model. For a longer one, with cuts and sound,
  open the `.glb` in Blender.
- Of a 3D file it takes the bodies, their materials, the lights and cameras, bones with their skins, forms (morph
  targets), and how all of it moves. Points and lines stay behind, and it says so. So do pictures in the form of a graphics
  card (KTX2).
- A skin bends as a game's does, each point with four bones at most: no muscles, and cloth falls once, when it is
  laid, and not while the model moves. Tails, hair and
  antennas swing by a spring, and do not bump into anything.
- It does not make a mesh out of a photo, and no model guesses a shape: your AI builds it from parts, as you would.
- It needs WebGL 2, which every browser of today has. Without it, it says so, and the files stay as they are.

## How it is built

Plain ES modules without a build step, on the kit of the app (`~kit/`). Each folder knows those above it, not those
below:

| Folder | What it is |
|---|---|
| `doc/` | A model. `scene.js` reads the file, out of the fields that `fields.js` knows, `format.js` writes it, `edit.js` is all that can be done to it, `doc.js` an open model that several write in, `check.js` what is likely wrong, `pair.js` and `high.js` which body is the light version of which sculpt, `lacks.js` what becomes of a picture that is gone, `library.js` what the project has, `run.js` what a run changed |
| `geo/` | From a shape to triangles. `shapes.js` has the shapes, `change.js` what bends and roughens them, `join.js` and `field.js` join and cut, hard and soft, `build.js` makes a scene of it. `brush.js` sculpts: `stamp.js`, `picture.js` and `unroll.js` lay a picture on a surface, `walls.js` and `loops.js` give it straight walls, `drag.js` keeps a grab from folding it, `large.js` and `riding.js` find the large form and have the detail ride on it, and `limits.js`, `links.js` and `met.js` in `view/` are for bodies of a million faces. `flow.js`, with `flow/`, makes the light mesh of a sculpt along lines, `lay.js` lays faces on one by hand. `reach.js` says what is at a place of a body, `section.js` cuts one open, `faults.js` finds what is wrong with a mesh, `across.js` has both sides of a mirror be the same |
| `anim/` | Where everything is at a moment of a clip, the ready movements of things and of skeletons (`gaits.js`, `acts.js`), and poses |
| `rig/` | Bones: a skeleton found in a body (`fit.js`), whose each point is (`weigh.js`), what bones do by themselves (`solve.js`, `swing.js`), and a body as it is bent (`bend.js`) |
| `out/`, `in/` | `.glb`, `.stl` and pictures that move (`film.js`), the looks of a sculpt on its light version (`onto.js`, `lightened.js`); files and drawings of others, one that lies in several (`pack.js`, `mtl.js`, `sets.js`), what of them is read beside the page (`aside.js`), the parts of a file (`apart.js`) and its movements (`moves.js`) |
| `ai/` | The 38 tools, what they say, and the pictures they take |
| `view/` | The page. `studio.js` is what its parts share, `stage.js` the view, `painter.js` what draws it, `commands.js` everything a key or a menu does, `ways.js` the ways to work on one body by hand (`meshing.js`, `sculpting.js`, `painting.js`, with `held.js` and `live.js` for what is drawn under the hand, `draped.js` for the picture that lies there before it is pressed in, `flat.js` for the texture laid flat, `texturing.js` and `layer-tree.js` for its layers, `stock.js` and `shelf-pane.js` for the shelf, `handing.js` for textures that go to another program, `pairing.js` and `lightening.js` for sculpts and their light versions, `flow-start.js`, `pen.js`, `flowing.js`, `laying.js`, `tracing.js` and `beneath.js` for a light mesh that is drawn over one, `staying.js` for its points, which stay on it, `lying.js` for how it shows there, `covering.js` for what is picked of it, told by where it lies, and `about-flow.js` and `goodness.js` for how good it is), `wall.js` the first page, `pieces.js` what shows in the app's own pages |
| `starter/` | The six starters, models as any other |
| `vendor/` | three.js, Manifold, earcut and the decoder of Draco, `faces.js`: the outlines of nine typefaces, and `people.js`: the body of a human being with its forms |

`index.html` is the page and `background.html` runs unseen: it answers the tools, and says on which runs and projects a
piece shows (`pieces.html`).

What holds it together:

- **The file is the truth.** Whatever is drawn, measured, checked or exported comes from the scene in the file. A hand
  and an AI can both be in one model: a change writes the lines it is about, and what others wrote meanwhile stays.
- **A scene never changes.** Each function of `edit.js` gives a new one, in which all that was not touched is the same
  object as before. So only what is another is built and drawn anew, and a step back is a text.
- **What a field takes is said once** (`fields.js`, and the lists in `scene.js`, `shapes.js`, `change.js`, `looks.js`).
  The reader, the controls of the page, the AI's guide and the skill's references all come from there: a new shape is a
  new entry.
- **One mesh for everybody** (`build.js`). What you see is what the check measures and what the `.glb` holds.
- **It draws when something is another**, and then not again. While something moves it draws plainly; when all is still
  it takes many pictures, each with the light from another part of the sky, and shows their mean (`painter.js`). What is
  pointed at or picked is an outline over the picture that is there. The graphics card is asked for more pictures only once
  it has drawn the last ones (`pace.js`), so a hand never waits for a heap of them. A slow one, or a computer that has
  none, gets the same view: `stage.js` sees that it is slow and draws what moves at half the size.
- **It is there at once.** The small pictures of the first page are kept (`album.js`), those of the starters for all
  projects. While you look at them, the graphics card makes ready what the first model needs (`warm` in `stage.js`). The
  programs that it made for one picture stay for the next (`programs.js`), and it makes them beside the page where it can.
- **Joining runs beside the page** (`geo/worker.js`), so that a hand is never held up. Of several orders for one object
  only the last counts. What takes long with a file that comes in is done beside the page as well (`in/worker.js`): the
  text of a large `.obj`, and bodies that are packed with Draco.
- **What was read is let go of again.** Files that others made can be large, and a project can have hundreds: those that
  nobody asked for the longest go once they take more than some 200 MB (`Shelf` in `files.js`), and are read again when
  somebody does. What the open model is made of stays.
- **A model can have a tab of its own** (`view/tab.js`, on the kit's `tabs.js`). Such a page has its one model, and the first
  page and every other model are other pages. One that gets another name stays open, whoever gave it that. Of several
  pages the one that the person came to last says what is open (`cameLast`).
- **What comes late never moves a person.** After every wait the page asks whether they are still where they were
  (`studio.went`).

`vendor/` is written by `npm run kit` in `dash/web`, out of the packages its `package.json` pins; `kit.mjs --check` fails
when a file is not what they give. Two have another writer: `vendor/faces.js`, which `dash/web/scripts/faces.py` makes out of the typefaces' own files, and
`vendor/people.js`, which `people.py` beside it makes out of MakeHuman's body and its forms, as far as these are free for any use (CC0). `skills/forge-model/references/` is written by
`UPDATE_SKILLS=1 npx vitest run src/extensions/model-ai`.

### Trying it

- `forge dash ext dev dash/extensions/model` loads this folder in the running app and reloads it at every save.
- `npx vitest run src/extensions/model` in `dash/web`: the format, the shapes, the joins, the check, the movements, the
  tools, the page's parts, and every `.glb` before the Khronos Group's own validator.
- `npm run e2e:extensions` in `dash/web`: Model in a real browser with the other extensions, by hand and through its
  tools. One step has a lamp that nods built from one sentence and opens its `.glb` in another viewer.
- In the page's console, `model.studio` is what is open, and `model.stage` the view.

## Licence

MIT, as forge. The libraries it uses have their own licences: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
