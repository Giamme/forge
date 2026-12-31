---
name: board
description: How a Design board is made and changed with its tools. Its frames, tokens, components, pictures, notes and history, and which tool does what in the fewest calls. Use before drawing on a board or changing one.
---

# Working on a board

| On the board | What it is | Read it | Change it |
|---|---|---|---|
| Frame | One screen, or one state of it: a page of HTML and CSS | `read`, `look`, `find` | `add_frame`, `write`, `change`, `move`, `layout`, `copy`, `remove`, `set_frame` |
| Tokens | The colours, type, spacing and corners all frames share, their modes, and the board's own fonts | `read` of `tokens` | `set_tokens` |
| Component | A thing that comes back, drawn once, with its variants and what it is for | `read` of `components`, `look` with frame `component:<name>` | `component`, `write` with `component` and `rows` |
| Note | What the user pinned on a spot of a frame | `read` of `notes` | `note` |
| Page, section | A canvas of its own, and a titled ground round some frames | `read`, `look` with `page` | `page` of `add_frame` and `set_frame`, `arrange` with `sections`, `board` with `do: "set"` |
| History | What was done, by whom, and versions kept under a name | `history` | `history` with `undo`, `to`, `restore`, `keep` |

`board` can be left out while the user has one open. A message in the app's chat brings the board in brief: its frames,
components and tokens. Do not read all of that again; read the frame that you work on.

**One call for what belongs together.** It is one step for the user, and less to wait for:

- Several frames: `add_frame` with `frames`. The same change on several: `change` with `frames`.
- Several copies with their own words: `write` with `component` and `rows`, a row each, by the names that `read` of
  `components` gives. `change` with `set` does the same for a copy that is there.
- Several things to see: `look` with `frames` or `elements`. Without either it shows all frames, small.
- Not sure? `try: true` shows how it would be and writes nothing.

A project can have a **design system**, the board `design/system`: tokens and components for every board. Use those first.
A change of one of them changes it on every board: make it when that is what the user wants, and else say so and ask. What
should differ on this board alone is a token of the board's own by the same name, `set_tokens` with `own: true`, or a
variant. The skill `system` says how one is made and kept.

## A new board, in this order

1. `board` with `do: "new"`. It uses the design system, or begins with the look that the project's code has: the answer says
   so. The skill `system` says what more to take from there, and it asks the user nothing. Where there is nothing yet, `set_tokens` for the look: ground, raised ground, line, text,
   quiet text, accent, and the text on the accent; one or two typefaces; five or six text styles; a spacing scale; one or
   two corners. Give the colours a `dark` value if the product has a dark.
2. `add_frame` for the screen that matters most, drawn whole. For a screen of a kind that everybody knows, such as a sign-in or a
   checkout, `starts_with` brings frames in the board's look: make every word and picture of them this product's. `look`, mend, `look`. Its `size` goes by name: `phone`,
   `laptop`, and for what is no screen `slide`, `square-post`, `story`, `a4` and others. Those keep their height: what
   goes past the lower edge is lost, and the check says so.
3. `component` with `do: "make"` of what the next screens need again: the header, a card, a row, the main button. For the
   rows of a list or a set of cards, `alike: true` makes all of them copies in one step. Then `do: "describe"` says what it
   is for.
4. The other screens, with `add_frame` and `write` with `component`. `arrange` them in rows, a flow each: the frames
   you do not name stay where they are.
5. `check`, then `mend`.

## The HTML and CSS of a frame

- `html` is what stands in `<body>`; `css` goes to the page. The page links the board's tokens by itself.
- Say what things are: `header`, `nav`, `main`, `section`, `h1` to `h3`, `ul`, `button`, `label` with its
  field. Give a class to what you dress, by what it is (`.total`, `.person`), not by how it looks.
- Every colour, size of type, gap and corner is `var(--…)`. A value used twice that has no token gets one.
- A page that came from an app with utility classes stays that way: `style` puts the class on that says it, where the page
  has one, and `classes` puts on and takes off by name. `read` as `styles` says which others of a kind there are.
- Some words of a text in another colour, or as a link, go among the others: `<span style="color: var(--accent)">the
  river</span>`, `<a href="tea.html" style="color: inherit">the river</a>`. It stays one text, for the user to write on.
  In a button or a row (flex, grid) put all of the words into one `<span>` first, `<span>Add <b>two</b></span>`: side by
  side each piece is a thing of the row, and the space between them goes.
- Lay out with flex and grid and with `gap`. Use `max-width` and `minmax(0, 1fr)` rather than fixed widths, so
  that the page holds at another size. `position: absolute` is for what lies over something else: a badge, a
  menu, a dialog. Say the sides it belongs to, `right: 16px` for a badge at the right, `left: 0; right: 0` for a bar, and
  not a `left` that fits this width alone. What the user drew freely, `layout` with `do: "lay_out"` puts into rows and
  columns as it stands.
- An icon is `<svg data-icon="truck" width="20" height="20"></svg>`, by its name in Lucide: its lines are drawn for
  you, in the colour of the words around it. Use the names you know, and `find` with `icons` for the others. No emoji and
  no letters in their place.
- Use the project's own logo, icons and photos: `read` lists them. Say one's path in the project where its address
  goes (`<img src="public/logo.svg" alt="Harbour">`, or `url("public/hero.jpg")` in CSS). It is copied into the
  board's folder, from which alone a page loads, and the answer says so. Where a photograph belongs and the project
  has none, draw a calm box of the right shape in a token's colour, with an icon in it.
- Fonts too load only from the board's folder. `read` of `tokens` lists the board's own and the files that are not set up
  yet. `set_tokens` with `fonts: ["src/fonts/Inter-Variable.woff2"]` sets one up for every page. Without one, use what the
  system has: `check` tells of a typeface that nobody has. You cannot fetch a font: name the one you would take and let the
  user drop its file on the canvas.
- Nothing runs: no scripts. What moves or opens is another frame, or a state (`:hover`, `:focus-visible`).

## Changing a frame

- `read` gives each element a selector to call it by. A line that begins with `>` goes on from the line it
  stands under.
- `change` for looks, words, attributes and links. A selector that has a rule (`.card`) changes the rule, and so every
  card. To change one of them, say which: `.card:nth-of-type(2)`. `::before` and `::after` can be named too.
- `words` of `change` says a word another way wherever it stands, such as the name of a product; `colors` does so with a
  colour in a thing and all it holds.
- `write` for new parts. `where` says the place; `replace` puts yours in place of what was there. **Never write a whole
  frame anew to change a part of it**: what the user did by hand would go with it.
- What `read` calls `locked` the user has put out of reach: leave it, and what is in it, as it is. The tools
  refuse to change, move or remove it. When a rule would reach it with others, name the others:
  `.card:not([data-locked])`. If the work needs it changed, say so and let the user unlock it.
- `layout` does what a hand does: group, line up, space evenly, bring to the front, take out of the flow and back into it.
- A frame's columns and guides are what the user or you set things on: `read` says where they stand. Keep to them.
- The answer says what is there now, what the check finds in it, which of your rules nothing fits, what the change does
  to another frame of the same page, and which of your CSS no browser takes: that is left out, with the line and the
  word you may have meant. Read it.
- `check` gives each finding a name in brackets, `[k3f9z]`, and says its mend. `mend` with `ids` does those, with
  `ids: "all"` every one that takes nothing away. What has none is yours to see to.
- Where the answer says **Our system only**, the board is held to its design system. What you wrote is there, and the
  answer has the declaration to write instead, or the component to take: do that with `change` before you go on. If
  nothing of the system fits, say so to the user and do not make a token up in silence.

## What the user did meanwhile

The first answer after a change of theirs says so in a line. `history` with `since: "mine"` tells what they changed, thing by
thing. That is how they want it: keep it, and do the same where it applies. `undo` takes back your own steps and not theirs.
`restore` has one frame be as it was after a step, and leaves everything else; `compare` with `step` shows the two beside
each other first. `to` goes back with the whole board, and asks the user where that takes back something of theirs. Before a
change of much, such as a rebrand, `keep` the board under a name: `version:<name>` goes for a step in all of these.

## Components

A copy follows its component and keeps what is its own: its words, icons, pictures and links, what stands in its slots,
and a class it has more than the others, such as `.late`. So a list of eight people is eight copies of one row with other
words. Change the look of them all in `component:<name>`, `:hover` and the other states too; change one copy where it
stands. The answer says how many copies follow, and in which frames: look at those. A component for what appears once is
only a detour.

**Variants** are what one thing is in several ways: a quiet button and a dangerous one, a small one, a card that is
picked. Do not make a component of each, and do not style copy after copy. A variant is a rule of the component's page:
the class it goes by, and a data attribute for the property.

```css
.button[data-kind="quiet"] { background: none; color: var(--text); }
.button[data-kind="quiet"]:hover { background: var(--hover); }
.button[data-size="small"] { min-height: 32px; padding-inline: 12px; }
```

Give them with `css` to `change`, on `component:button`; or style one copy as it should be, and `component` with
`do: "variant"` makes one of that. `matrix` shows all of them in each state in one picture, and with `put: true` on the
board. A copy that is one says `variant: "quiet, small"`, and `"default"` for none. What a page says of its own state,
`disabled` or `aria-selected="true"`, is a variant as well, and better than a made-up attribute.

A copy that has gone its own way: `component` with `reset` has it follow again, `match` has the component be as the copy is,
and `detach` lets it go. To have an element be a copy of a component, or a copy one of another, a card a row, give `change`
that one's name in `component`: its words, pictures and links go to the same things there. The answer says what had no place in the new one. Do
not take the copy away and write another: what the user wrote in it would go too.

## Notes, and showing

`read` of `notes` gives the open ones with the place they are pinned on. Do what each asks, look at the result, then answer
it with `note`, in a sentence. Leave one open (`done: false`) when you have a question. Never answer a note you did not act
on. `show` brings a place on the board before the user.
