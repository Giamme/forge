---
name: draw
description: How a drawing is built in SVG so that it looks drawn and not generated. The idea, few exact shapes, curves, symmetry, light and colour, with numbers and shapes to start from. Use before drawing an icon, a logo, a character or an illustration, or when a drawing looks off.
---

# Drawing in SVG

You cannot see while you write, so build a drawing that is right by its numbers, then look at it.

## Before the first shape

Say in one line what it shows and from which side. Name its parts: three to seven.

- Take the side that tells most. A cup, a car, a bird, a shoe: from the side. A face, a house, a clock: from the
  front. A plate, a map: from above. Mix no sides.
- The outline alone has to say what it is. If it would not as a black shape, change the pose, not the details.
- Make more of what makes it that thing (a fox's tail and ears, a kettle's spout), and leave out what everything
  has.

## Exact shapes, placed by numbers

- Draw in the page's own units, on whole and half numbers: `0 0 24 24` for an icon, `0 0 400 300` for a scene.
- `circle`, `ellipse`, `rect` with `rx`, `line` and `polygon` where the thing is one: exact, and easy to change
  later. `path` for the rest.
- **Parts that touch share their numbers.** If the body ends at y 20, the legs begin at y 20. Filled shapes go 1
  or 2 units under one another: where edges only meet, the ground shines through.
- Work out where a point lies. On a circle about cx, cy with radius r, at a° clockwise from the top:
  x = cx + r·sin a, y = cy − r·cos a. Sines: 30° 0.5, 45° 0.707, 60° 0.866, 72° 0.951, 36° 0.588, 18° 0.309.
- Both sides alike: draw one, then `arrange` with `copy: {"mirror": "x"}`. All around: draw one ray at the top,
  then `copy: {"times": 11, "rotate": 30}`: twelve in all.
- A hole or a bite is cut out with `combine`. A shape painted in the ground's colour shows on every other ground.

## Curves

- As few points as it takes: where the curve is furthest left, right, up and down, and where it turns sharply. A
  circle has four, and so has an egg.
- At those points the handles lie level or upright. For a quarter round of radius r they are 0.55·r long.
- A curve runs on smoothly where both handles of a point lie on one line with it: `S` and `T` do that by
  themselves.
- `A r r 0 0 1 x y` is a part of a true circle; the 1 before x turns clockwise on the screen. A corner of radius 2
  from right to down: `h4a2 2 0 0 1 2 2v4`.
- Small letters count from the last point: the numbers stay short, and the shape can be moved by its first two.

## A drawing with colour

- Large shapes first, from the back to the front, then middle ones, a few small ones last. When all parts are of
  one size it looks like a diagram.
- Four to six colours: a main one with a lighter and a darker step, a quiet one or two, an accent. The darker step
  leans to blue or red, the lighter to yellow. It is not the same colour with black in it.
- One light, from the upper left. The shade is one shape in the darker step, on the side away from it, cut to the
  part's own edge with a `clipPath`. No blur and no glow.
- No outlines, or one width for all of them, in a dark step of the main colour rather than black.
- Things stand on something: a flat ellipse under them, a line of ground, a plain field of colour behind.
- It fills 80 to 90 % of its page. Nothing stops just at the edge: it is well inside, or goes over it.

## People and animals

- Build them of circles, eggs and beans, the largest first: body, head, limbs.
- The eyes lie on one line, at the middle of the head or under it. Lower and further apart looks younger.
- Arms and legs are thick lines with round ends, not outlines: one path through shoulder, elbow and hand.
- Turn the head a little, lift one arm: a pose that is the same on both sides stands stiff.

## Shapes to start from

In 24 × 24, to be scaled and bent. The first eight are filled, the others lines.

| | |
|---|---|
| Drop | `M12 2c4 5 7 8.5 7 12a7 7 0 0 1-14 0c0-3.5 3-7 7-12z` |
| Heart | `M12 21 3.8 12.6A5.2 5.2 0 0 1 12 6.2a5.2 5.2 0 0 1 8.2 6.4z` |
| Leaf | `M4 20C3 10 9 4 20 4c0 11-6 17-16 16z` |
| Cloud | `M7 19a5 5 0 0 1-.5-10 6 6 0 0 1 11.4 1.6A4.2 4.2 0 0 1 17.8 19z` |
| Star | `M12 2l2.9 6.6 7.1.7-5.4 4.8 1.6 7L12 17.4 5.8 21.1l1.6-7L2 9.3l7.1-.7z` |
| Moon | `M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z` |
| Flame | `M12 22a7 7 0 0 0 7-7c0-4-3-6-4-9-1 2-2 3-3 3-1-3 0-5 1-7-5 2-8 7-8 13a7 7 0 0 0 7 7z` |
| Six corners | `M12 2l8.7 5v10L12 22l-8.7-5V7z` |
| Speech | `M21 12a8 8 0 0 1-8 8H4l2-3.3A8 8 0 0 1 11 4h2a8 8 0 0 1 8 8z` |
| Pin | `M12 22c5-5.5 7-9 7-12a7 7 0 0 0-14 0c0 3 2 6.5 7 12z` |
| Shield | `M12 22c5-2 8-5 8-10V5l-8-3-8 3v7c0 5 3 8 8 10z` |
| Cup | `M4 8h13v8a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h1a3 3 0 0 1 0 6h-1` |
| House | `M4 10v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V10M2 12l10-9 10 9` |
| Wave | `M2 12q2.5-4 5 0t5 0 5 0 5 0` |

Anything else that is near a thing you know: `find_icons`, `add_icons` as a result, `read` it, and build on it.

## The file

- Name each part after what it is, with an `id`: `cup`, `left-ear`. The user sees the names in the layers, and you
  call the parts by them later. Group what moves together.
- What all parts share stands once, on the root or the group: fill, stroke, its width and ends.
- Numbers, not transforms. No filters, no style sheet for three shapes, nothing loaded from elsewhere.
- `<text>` looks different where the font is missing. Letters of a logo are paths: draw them, or trace them.

## What gives a generated drawing away

- Parts that float beside what they belong to, or stop short of it. It is the most common fault by far.
- A gradient on everything, glows, soft shadows, sparkles and dots around it that mean nothing.
- Ten details of one size; lines of three widths; black outlines around plain red, blue and yellow.
- A smile on what has no face. The same on both sides what never is.
- Sides that do not agree: a cup from the side with its mouth from above and a flat foot.

## Look at it again

In this order: What would a stranger call it? Does something float, stick out, or lie over what it should lie
under? Is it heavy on one side? Are the gaps alike? What can go? Mend the worst one and look again: three rounds
are usual. `look` with `element` shows one part large.
