---
name: motion
description: How a 3D model is made to move well. Joints and pivots, keys, eases and timing, loops, several parts that move one after the other, and what to do with the movement in a web page or a game. Use before anything of a model is to move, nod, spin, open, walk or play.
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

## The shortest way: `motion`

It gives a ready movement to a group: `nod`, `shake`, `sway`, `spin`, `bob`, `bounce`, `pulse`, `slide`, `orbit`,
`arrive`. Its amount fits the size when left out. `animate` changes the keys it made. Several calls with one `clip`
make one movement: a head that nods while the foot taps.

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
- What is one object by `mirror` or `repeat` moves as one. For legs that go against each other, `ungroup` it first.
- Main thing first: when the head nods, the arm goes 3 degrees along, not 20.

## Movements to start from

| | |
|---|---|
| A nod | `rotation` x of the head: rest, +22 at 0.35 s, −3 at 0.8, rest at 1.1; wait until 2 |
| A walk on the spot, 1 s | each thigh ±25 in x, half a clip apart; the knee bends 40 while the leg goes forward; the body rises 2 % of its height twice |
| A jump, 1.2 s | `scale` y 0.85 and x, z 1.08 at 0.25 (it crouches), up by `position` y with `ease-out`, down with `ease-in`, 0.9 at landing, 1 |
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
- Unity, Unreal, Godot and Blender import the file as it is, clips and all.
- A `swing` is written there and back, so it loops everywhere.
- A README, a chat or a mail plays no `.glb`. `export` with `as: "gif"` and `clip` writes one turn of the movement as a
  picture that moves, with `round` once round the model, and says the line that a README shows it with. With `clear`
  there is nothing behind the model, and it is a `.png` that moves.
