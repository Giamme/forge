---
name: motion
description: How a 3D model is made to move well. Skeletons for characters and animals that walk, run and wave, skins and their weights, poses, forms for faces, joints and pivots, keys, eases and timing, loops, and what to do with the movement in a web page or a game. Use before anything of a model is to bend, move, nod, spin, open, walk, talk or play.
---

# Having a model move

## The joint first

Whatever turns, turns about its own place. So the joint comes before the keys.

- **A joint is a group whose place is the pivot**: a head's is at the neck, a door's at the hinge, a lid's at its back
  edge, a wheel's at the hub, a leaf's at the stem. In the group lies what hangs there.
- Joints lie in one another: `Lower arm` holds `Upper arm`, that holds `Head`. Turn the lower one, and all above goes
  along.
- Parts that lie side by side already: `group` them with `pivot`, a point or a side such as `"bottom"`. `measure`
  says what something turns about.
- To see whether a joint is right, `change` its rotation by 30 degrees and look. Then `undo`.

## Something that lives: `rig`, then `motion`

A person, an animal, a robot, a snake gets bones first; a lid, a wheel, a lamp needs none.

1. **Build it so that it can bend.** Upright, looking to the front (+z), arms 30 to 60 degrees off the body, legs apart,
   nothing in its hands. One soft body: a `join` with `blend`, or remeshed. At elbows, knees and shoulders it needs
   five rings of points or more. What does not bend (helmet, sword, eyes) stays an object of its own.
2. **`rig` with `skeleton`** and the body's name. Read all three pictures: do the bones run inside the limbs, with the
   joints at the elbows and knees? Does each limb have one colour, up to its joint? Does the pose look like a body?
3. **Mend the worst thing.** A joint is off: `undo`, and `rig` again with `joints: { "Left lower arm": [x, y, z] }`, a
   bone's own name for where it begins; the other side goes along. A part follows the wrong bone: `weights`, with
   `show` to see one bone. A crease at the elbow: `weights: { "smooth": 1.5 }`; a robot's hinge: 0.
4. **`motion`**: `walk`, `run`, `idle`, `jump`, `wave`, `sit`, `attack`, `look around`; `trot` for four legs, `flap`,
   `slither`; `blink` and `talk` by the forms of a face. It fits the size, and planted feet do not slide.
5. **Put one over the other** in one clip: `walk`, then `wave` with the same `clip`. It takes the arm only.

Clothes, hair and hats come later: `rig` with `bodies` and `to`, a bone of the skeleton. Hair and tails are a `chain`
with `parent: "Head"` and `set: { "Hair 1": { "spring": {} } }`: they lag and swing by themselves in every clip.

A foot that stays on a step, a hand on a wheel: `rig` with `handles: ["Left hand"]` makes an empty group that the hand
reaches for. Move the group in a clip, and the elbow follows. Eyes and heads look at something with `set: { "Head":
{ "aim": { "at": "Ball" } } }`.

A model of separate parts, a robot say, takes the same `rig`: each part goes into its bone and stays stiff.

## Poses

`animate` with `poses` sets many bones at a time, told from how they stand at rest: `[[0, { "Left upper arm": { "by":
[0, 0, 80] } }], [0.6, { … }]]`. For ready skeletons, about x: below 0 brings what hangs down to the front, and a knee
bends by +. About z: + raises a left arm, - a right one.

- Begin with the two or three poses that tell the story, `play: "once"`, and look. Then the poses between.
- **Half a walk makes the other**: `copy: [{ "from": 0, "to": 0.5, "mirror": true }, { "from": 0, "to": 1 }]`.
- `mirror` for the other hand, `reverse` to get up again from `sit`, `like` to begin as another clip.
- `delay: [{ "objects": ["head"], "by": 0.08 }]` has the head follow the chest. Nothing is as cheap and looks as good.

## Things: `motion`

It gives a ready movement to a group: `nod`, `shake`, `sway`, `spin`, `bob`, `bounce`, `pulse`, `slide`, `orbit`,
`arrive`. Its amount fits the size when left out. `animate` changes the keys it made. Several calls with one `clip`
make one movement: a lid that opens while the lamp nods.

## Keys

`animate` with `tracks: { "Head": { "rotation": [[0, [-24, 0, 0]], [0.4, [2, 0, 0]], [1.6, [-24, 0, 0]]] } }`: the time
in seconds, the value as the object's own field has it, and an ease for the way to the next key.

- **Begin and end with how the object stands at rest.** A loop ends as it began, or it jumps.
- **Fewer keys look better.** The furthest points only: down, up, rest. What is between, the ease does.
- **Nothing real starts at full speed.** `smooth` (as it is when left out) and `ease-in-out` are right for most things.
  `linear` is for what a motor turns: wheels, planets, a turntable. `overshoot` for what clicks into place, `bounce`
  for what falls, `sine` for what swings, `hold` for a switch.
- **A little back before it goes, a little past before it rests**: a tenth of the way is enough. It gives a thing its
  weight and its will.

## Timing

| | seconds |
|---|---|
| a blink, a click, a key pressed | 0.1 to 0.2 |
| a nod, a wave, a hop | 0.5 to 0.8 each way |
| a door, a lid | 0.8 to 1.5 |
| breathing, swaying, floating | 3 to 5 for all of it |
| a turntable | 8 to 12 for one turn |

Large things are slow, small ones quick. A pause belongs to it: a lamp that nods twice and then waits looks alive, one
that never stops looks like a machine.

## Several parts

- **Not all at once.** The part nearest the body leads, each next one follows by 0.05 to 0.15 s: shoulder, elbow,
  hand. The same goes for ears, tails and cables, which also swing on when the body has stopped.
- Alike ones move apart in time: `from` of `motion` begins later. Two legs are half a clip apart.
- What is one object by `mirror` or `repeat` moves as one. `rig` makes such legs objects of their own by itself.
- Main thing first: when the head nods, the arm goes 3 degrees along, not 20.

## Movements to start from

| | |
|---|---|
| A nod | `rotation` x of the head: rest, +22 at 0.35 s, −3 at 0.8, rest at 1.1; wait until 2 |
| A hop of a thing without legs, 1.2 s | `scale` y 0.85 and x, z 1.08 at 0.25 (it crouches), up by `position` y with `ease-out`, down with `ease-in`, 0.9 at landing, 1 |
| A lid | group at the back edge, x from 0 to −105, `ease-out`, `play: "once"` |
| A turntable | everything in one group, y from 0 to 360, `linear` |
| It appears | `arrive`, 0.6 s, one part after the other |

## Look at it

`look` with `clip` shows some moments side by side, from the side on which it shows best; `times` picks others. Does
something pass through its neighbour on the way? `check` says when a loop jumps and when keys move nothing. Then `show`
it with the `clip`: it plays before the user.

## Out into the world

`export` writes all clips into the `.glb` by their names, with their eases.

- A web page: `<model-viewer src="lamp.glb" autoplay animation-name="nod" camera-controls></model-viewer>`, or three.js
  with `GLTFLoader` and an `AnimationMixer`: `mixer.clipAction(gltf.animations[0]).play()`.
- Unity, Unreal, Godot and Blender import the file as it is: bones, skins, forms and clips. Reaches, aims and springs are
  written as keys. The skeleton's names are those of the engines'
  humanoids, in words, which their mapping finds as a rule.
- `create` with `from` brings such a file back, or one from elsewhere, with its bones, forms and clips as objects.
- A `swing` is written there and back, so it loops everywhere.
- A README, a chat or a mail plays no `.glb`. `export` with `as: "gif"` and `clip` writes one turn of the movement as a
  picture that moves, with `round` once round the model, and says the line that a README shows it with. With `clear`
  there is nothing behind the model, and it is a `.png` that moves.
