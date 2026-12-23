---
name: trace
description: Making an SVG drawing from a picture, a logo, a scan, a sketch, pixel art or a photo. Which kind it is, what to set when the result is off, what to clean up, and when to draw it anew instead. Use when a PNG or JPEG is to become a drawing.
---

# From a picture to a drawing

`drawings` with `pictures: true` lists what there is; `look` with `picture` shows one. Look at it before you trace
it: what it is decides how.

| The picture | `kind` | Then |
|---|---|---|
| A logo, a flat illustration, a sticker | `auto`, or `drawing` | `ground: "around"` cuts it out of its background |
| A scan or a photo of ink on paper, a signature | `auto`, or `ink` | The paper goes. `paint: "currentColor"` makes one colour of it |
| A drawing of lines of one width, a sketch | `lines` | Its lines are strokes: their width can be changed |
| Pixel art | `pixels` | Every pixel stays a square |
| A photo | `photo` | A poster of 8 to 24 `colors`. It is never the photo |

Start with a `name` and nothing else set. The answer shows the picture and the drawing side by side and says how
far they are from one another. When it is off, change one thing:

- Edges wobble, or steps show: `smooth` up, to 70 or 80. Sharp corners became round: `corners` up.
- Small parts are gone: `detail` up. Specks and dust: `detail` down.
- Many colours that are nearly one: `colors`, with the number you count.
- A colour that fades became stripes: `gradients` is on by default; if you turned it off, turn it on.
- A small or blurred picture has no more in it than you see. Ask for a larger one, or draw it anew.

## The two who can draw it

The tracer follows the edges: at once, exact, with as many bends as the picture has. With `by: "model"` a small
model on the user's graphics card draws what it sees: whole shapes in named layers, in a minute or some. That is
less exact and easier to change. Take it for an illustration or a badge of many parts that somebody goes on with,
not for pixel art, small icons, words, or what has to be right to the pixel. Compare the two when it matters:
`as: "results"` with each.

- If the answer says that the user does not have the model, say where they get it, and take the tracer for now.
- If it went round in circles or stopped half-way, try `freedom: 50` once.

## Then make a drawing of it

A traced file knows shapes, not things.

1. `read` it. Take out what is not part of it: a patch of background, a speck.
2. Give the parts names: `change` with `name`; put together what belongs together: `arrange` with `group`.
3. Bring its colours to the project's: `recolor`.
4. For an icon of a set: `match`, or `trace` with `match: true`. Then judge it at 16 to 24 pixels.
5. `check`.

## When to draw it anew

A trace follows every bump of the picture. If the thing is made of a few circles, boxes and lines, drawing it is
better than tracing it: a circle stays a circle, and three numbers change it. Trace it as a result, `read` where
its parts lie (each line has the box of a part), draw them as exact shapes on whole numbers with `draw`, and
compare the two with `look`. Do this for icons and simple marks. Leave what a hand drew, and what somebody else
owns, as it was traced.
