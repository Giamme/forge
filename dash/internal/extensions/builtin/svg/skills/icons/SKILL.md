---
name: icons
description: Icons and sets of them, logos and app icons as SVG. The grid and the weight of an icon, making many drawings one set, names, dark grounds, how drawings go into code, and an app's own icons from one drawing. Use for drawing or changing icons, for looking after a folder of drawings, for putting them into the code, and for favicons and the icons of apps.
---

# Icons and sets

## A folder is a set

`drawings` says in one line what the drawings of a folder share, and which stand out. A new one is made as they
are: `add_icons` does it by itself, `draw` with `match: true`. To make a folder one set:

1. `look` at the folder, then `check` it. "Unlike the others" comes with an id for each thing: `set-size`,
   `set-lines`, `set-ends`, `set-corners`, `set-paint`.
2. `match` the folder: the few become as the many. `match` with `like` makes them as another folder's are.
3. `look` again. An icon that was drawn for another size may be too thin in its details or too crowded now: draw
   that one anew.

Do not match what is no icon: logos, flags and illustrations keep their own look.

## An icon on 24 × 24

| | |
|---|---|
| Room | 2 units free all around: from the outer edge of its lines, it lies between 2 and 22 |
| Lines | 2 wide, round ends and corners, all alike. A set is all lines or all filled shapes |
| Same weight | A circle of 20, a square of 18, a lying box of 20 × 16 and a standing one of 16 × 20 look alike large |
| Gaps | 2 free between two lines, so 4 from middle to middle. What is closer runs together at 16 pixels |
| Corners | 2 outside, 1 inside |
| Directions | Level, upright and 45°. Others only where the thing has them |
| Numbers | Ends and corners on whole ones: a line 2 wide is sharp there |

- One thing in an icon. A second one says what happens to it (a plus, a check, a slash): small, at the lower
  right, with the first cut away around it.
- One idea has one form: the folder of `folder-plus` is the folder of `folder`. `copy` it and add to it.
- What lies in the middle by its numbers may look off: a play sign moves 1 to its point, a cup with a handle 1
  away from it.
- Take the sign that people know: a magnifier, a bin, a gear. If a thing has none, words do it better: say so.
- Judge it at 16, 20 and 24 pixels: `look` shows them beside the large one. What you cannot tell there, leave out.

## Names

As the folder's others are; the tools follow its spelling by themselves. An icon is called after what it shows
(`bin`) or after what it is for (`delete`): look at which the folder does.

## Colour and dark grounds

- An icon is in `currentColor`: it takes the colour of the words around it and is right in the dark by itself.
  `recolor` with `{"from": "all", "to": "currentColor"}` does it for one with one colour.
- Logos, flags and illustrations have their own colours. `look` with `ground: "dark"`: one that vanishes there, in
  part or whole, needs a second drawing for the dark. `copy` with `ground: "dark"` makes it, and calls it so
  (`logo-on-dark`). Look at it, and give a colour that became too pale a better one with `recolor`. Or put a plate of
  its own behind it.
- Somebody else's logo is used as its owner draws it. Size it and tidy its file; do not restyle or recolour it.

## Into the code

Look first at how the project uses its icons now, and do the same. `export` gives the text for it:

- `react`, `jsx`, `vue`, `svelte`: a component. `svg`: the tidied file, to be written into a page.
- `sprite`: many icons in one file, used as `<svg><use href="icons.svg#bell"/></svg>`.
- `css`: a class; an icon is a mask in it, so it takes the colour of the words. `address`: to be put into a `src`.
- `android`: a vector drawable.

`currentColor` works only where the `<svg>` stands in the page itself, or as a mask. In an `<img>` it is black.
Beside words an icon gets `aria-hidden="true"`; alone in a button, the button gets an `aria-label`.

## The icons of an app

`app_icons` turns one drawing into all that a web page or an app asks for: the browser's tab, a phone's home
screen, an installed web app, Xcode's and Android's, each where the project keeps them.

1. Take a mark, not a logo with its name: in a tab it is 16 pixels wide. Of a logo it takes the mark by itself. If
   the project has none, draw one: one shape, two colours at most, no words.
2. When you are not sure, call it with `make: false` first and judge the picture. Can you tell it at 16 pixels, on
   light and on dark? Is there room around it on the phone? `space`, `ground` and `tab` are what needs a hand.
3. Make them. Then write the texts it answers into the project's files if you can, or say what is left to write.

When the drawing changes, call it again with the drawing alone: it does what it did last.

## Many at once

Say a folder instead of names, and it is one step in the history: `check` and `mend` the folder, `tidy` it (it
looks the same after, which is compared), `recolor` it. Code that names the files is not changed by `move`: do
that yourself where you can, or say so.
