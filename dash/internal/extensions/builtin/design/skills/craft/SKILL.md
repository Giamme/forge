---
name: craft
description: What makes a screen look designed and what makes it look generated. Hierarchy, type, spacing, colour, density, words and states, with numbers. Use before drawing a screen, or when it looks off.
---

# Craft

A good screen makes one thing easy. Before you draw, say who is here, what they came to do, and what they need
to see to do it. That goes first and gets the room. Everything else is quieter, or on another screen.

## Hierarchy

- One thing is loudest: the number they came for, the list they work through, the one button. If everything is
  a card with a bold title, nothing is.
- Rank with size, weight and colour, in that order, and use two of them at most for one step. Quiet the rest
  rather than shout: a second text colour does more than a third size.
- One main button per view. The others are plain or outlined; what deletes is not beside what saves.
- What belongs together stands together. The gap inside a group is half the gap around it, or less.

## Type

- One family is enough; two if the second has a job (figures, code, headings).
- Text to work with is 14 to 16 px, small print 12 to 13, never under 11. Headings of an app are 18 to 28 px;
  only a page that sells goes over 40.
- Five or six sizes in all. Line height 1.4 to 1.6 for text, 1.1 to 1.25 for large headings. Lines of 45 to 75
  characters: set a `max-width`.
- Figures in columns are `font-variant-numeric: tabular-nums` and stand on the right.

## Space and line

- Take every gap from the scale (4, 8, 12, 16, 24, 32, 48). Things that share an edge share it exactly.
- Group with space first, then with a ground, then with a line. A box inside a box inside a box is one too many.
- Nothing lies over words by chance. `check` names what does, on every frame of the page: on a phone the text runs longer,
  and what was placed beside it is on top of it. What is to lie over a page says so by its role: `dialog`, `menu`, `tooltip`.
- Corners: small things get small corners. What stands in a rounded box has a smaller corner than the box.
- A tool is dense: rows of 36 to 44 px, much on one screen. A page that sells is airy. Decide which this is.

## Colour

- Most of a screen is ground and text. The accent marks what can be pressed or what is on, and little else.
- Red, amber and green say wrong, careful and right, always with a word or an icon beside them.
- Text on its ground has a contrast of 4.5 to 1 at least, 3 to 1 when it is large. `check` measures it, in the
  light and in the dark. In the dark, raised things are lighter, not shadowed.

## Words and content

- Real words from the first draft, as this product would say them, and content as it comes: a long name, an
  empty field, 0, 1 and 1,284. No lorem ipsum, no "John Doe", no numbers that prove how good the product is.
- A button says what it does: "Send invoice", not "Submit". A heading says what is under it. Leave out the
  sentence that says what the heading said.

## What makes it look generated

Leave these out, unless the product has them already:

- A coloured edge on the left of a card or of the item that is on. Mark it with a ground of its own and a
  ring of 1 px.
- Purple to blue gradients, gradient text, glows, frosted glass, coloured shadows.
- A row of three cards, each with an icon in a tinted circle, a bold title and two lines of text.
- Pills and badges on everything; a small capital label over each heading; emoji as icons.
- Everything centred; every box rounded to 16 px or more; every box with a shadow.
- Four figures in boxes on top of a page because dashboards have them. Show a figure somebody acts on.

## Look at it again

`look` at the frame, and `matrix` with `sizes` for the same one narrow and wide. Ask in this order: Is the first thing you see the right one? Do the edges line up? Is a gap
odd? Is a word cut off, or a line of one word left over? Is something said twice? What can go? Then mend the
worst one and look again.
