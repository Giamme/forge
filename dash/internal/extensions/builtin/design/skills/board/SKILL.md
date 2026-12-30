---
name: board
description: How a Design board is made and changed with its tools. Its frames, tokens, components, pictures and notes, and which tool does what. Use before drawing on a board or changing one.
---

# Working on a board

| On the board | What it is | Read it | Change it |
|---|---|---|---|
| Frame | One screen, or one state of it: a page of HTML and CSS | `read`, `look`, `find` | `add_frame`, `write`, `change`, `move`, `copy`, `remove` |
| Tokens | The colours, type, spacing and corners all frames share, and the board's own fonts | `tokens` | `set_tokens` |
| Component | A thing that comes back, drawn once, with its variants | `read` and `look` with frame `component:<name>` | `make_component`, `write` with `component` and `variant`, `set_frame`, `remove` |
| Note | What the user pinned on a spot of a frame | `notes` | `answer_note`, `pin_note` |

`board` can be left out while the user has one open.

A project can have a **design system**, the board `design/system`: tokens and components for every board. `read` says when a
board uses it, and which components are from there. Use those first. A change of one of them changes it on every board: make
it when that is what the user wants, and else say so and ask. What should differ on this board alone is a token of the
board's own by the same name, `set_tokens` with `own: true`, or a variant.

## A new board, in this order

1. `new_board`, with `tokens_from` where the project has a board to look like. Else `set_tokens` for the look: ground, raised ground, line, text, quiet text, accent, and the
   text on the accent; one or two typefaces; five or six sizes of type; a spacing scale; one or two corners.
   Give the colours a `dark` value if the product has a dark.
2. `add_frame` for the screen that matters most, drawn whole. `look`, mend, `look`. Its `size` goes by name: `phone`,
   `laptop`, and for what is no screen `slide`, `square-post`, `story`, `a4` and others. Those keep their height: what
   goes past the lower edge is lost, and the check says so.
3. `make_component` of what the next screens need again: the header, a card, a row, the main button. For the rows of a
   list or a set of cards, `alike: true` makes all of them copies in one step.
4. The other screens, with `add_frame` and `write` with `component`. `arrange` them in rows, a flow each: the frames
   you do not name stay where they are.
5. `check`, then `mend`.

## The HTML and CSS of a frame

- `html` is what stands in `<body>`; `css` goes to the page. The page links the board's tokens by itself.
- Say what things are: `header`, `nav`, `main`, `section`, `h1` to `h3`, `ul`, `button`, `label` with its
  field. Give a class to what you dress, by what it is (`.total`, `.person`), not by how it looks.
- Every colour, size of type, gap and corner is `var(--…)`. A value used twice that has no token gets one.
- Some words of a text in another colour, or as a link, go among the others: `<span style="color: var(--accent)">the
  river</span>`, `<a href="tea.html" style="color: inherit">the river</a>`. It stays one text, for the user to write on.
  In a button or a row (flex, grid) put all of the words into one `<span>` first, `<span>Add <b>two</b></span>`: side by
  side each piece is a thing of the row, and the space between them goes.
- Lay out with flex and grid and with `gap`. Use `max-width` and `minmax(0, 1fr)` rather than fixed widths, so
  that the page holds at another size. `position: absolute` is for what lies over something else: a badge, a
  menu, a dialog. Say the sides it belongs to, `right: 16px` for a badge at the right, `left: 0; right: 0` for a bar, and
  not a `left` that fits this width alone.
- An icon is `<svg data-icon="truck" width="20" height="20"></svg>`, by its name in Lucide: its lines are drawn for
  you, in the colour of the words around it. Use the names you know, and `icons` for the others. `change` with the
  attribute `data-icon` shows another. No emoji and no letters in their place.
- Use the project's own logo, icons and photos: `read` lists them. Say one's path in the project where its address
  goes (`<img src="public/logo.svg" alt="Harbour">`, or `url("public/hero.jpg")` in CSS). It is copied into the
  board's folder, from which alone a page loads, and the answer says so. Where a photograph belongs and the project
  has none, draw a calm box of the right shape in a token's colour, with an icon in it.
- Fonts too load only from the board's folder. `tokens` lists the board's own: those that are set up, and the
  files that are not yet. `set_tokens` with `fonts: ["assets/Fraunces.woff2"]` sets a file up for every page, and
  one of the project (`fonts: ["src/fonts/Inter-Variable.woff2"]`) is copied to the board first.
  Without one, use what the system has: `check` tells of a typeface that nobody has, whose words then show in
  another. You cannot fetch a font: name the one you would take and let the user drop its file on the canvas.
- Nothing runs: no scripts. What moves or opens is another frame, or a state (`:hover`, `:focus-visible`).

## Changing a frame

- `read` gives each element a selector to call it by. A line that begins with `>` goes on from the line it
  stands under.
- `change` for looks, words, attributes and links. Put what belongs together into one call: it is one step.
  A selector that has a rule (`.card`) changes the rule, and so every card. To change one of them, say which:
  `.card:nth-of-type(2)`.
- `replace_words` when a word changes everywhere, such as the name of a product: one step for all frames.
- `write` for new parts. `where` says the place; `replace` puts yours in place of what was there. Do not write
  a whole frame anew to change a part of it: the user's own changes would go with it.
- What `read` calls `locked` the user has put out of reach: leave it, and what is in it, as it is. The tools
  refuse to change, move or remove it. When a rule would reach it with others, name the others:
  `.card:not([data-locked])`. If the work needs it changed, say so and let the user unlock it.
- A frame's columns and guides are what the user or you set things on: `read` says where they stand. Keep to them.
  `set_frame` with `grid` lays a frame out on columns, `{"columns": 12, "gap": 24, "margin": 40}`; with `guides` it
  sets single lines worth holding to.
- The answer says what is there now, what the check finds in it, which of your rules nothing fits, what the change does
  to another frame of the same page, and which of your CSS no browser takes: that is left out, with the line and the
  word you may have meant. Read it.
- `check` gives each finding a name in brackets, `[k3f9z]`, and says its mend. `mend` with `ids` does those, with
  `ids: "all"` every one that takes nothing away. What has none is yours to see to. It looks at the light and the dark,
  at each variant of a component, and at what is under the pointer, has the focus or is off.
- Where the answer says **Our system only**, the board is held to its design system. What you wrote is there, and the
  answer has the declaration to write instead, or the component to take: do that with `change` before you go on. If
  nothing of the system fits, say so to the user and do not make a token up in silence.
- `undo` takes back your own last steps, not the user's.

## Components

A copy follows its component and keeps what is its own: its words, icons, pictures and links, and a class it has
more than the others, such as `.late`. So a list of eight people is eight copies of one row with other words. Change
the look of them all in `component:<name>`, `:hover` and the other states too; change one copy where it stands. The
answer says how many copies follow, and in which frames: look at those. A component for what appears once is only a
detour. `set_frame` on `component:<name>` with a `title` renames it, and `remove` takes it away and leaves its copies as
they look.

**Variants** are what one thing is in several ways: a quiet button and a dangerous one, a small one, a card that is
picked. Do not make a component of each, and do not style copy after copy. A variant is a rule of the component's page:
the class it goes by, and a data attribute for the property.

```css
.button[data-kind="quiet"] { background: none; color: var(--text); }
.button[data-kind="quiet"]:hover { background: var(--hover); }
.button[data-size="small"] { min-height: 32px; padding-inline: 12px; }
```

Give them with `css` to `change`, on `component:button`. `read` then says which there are, `look` at the component shows
them side by side, and `write` puts a copy that is one: `component: "button", variant: "quiet, small"`. For a copy that
is there, `change` takes `variant` too, and `"default"` for none. `set_frame` with `variant` and `title` renames one, and
`remove` with `variant` takes it away. What a page says of its own state, `disabled` or `aria-selected="true"`, is a
variant as well, and better than a made-up attribute. When the user has a component open as a variant, `selection` says
so: what they ask for is about that one.

To have a copy be one of another component, a card a row or a button a link, give `change` that one's name:
`{"element": ".teas .card", "component": "row"}`. The words, pictures and links of the copy go to the same things there,
and it keeps its place. The answer says what had no place in the new one. Do not take the copy away and write another:
what the user wrote in it would go too.

## Notes

`notes` gives the open ones with the place they are pinned on. Do what each asks, look at the result, then
`answer_note` with what you did in a sentence. Leave one open (`done: false`) when you have a question. Never
answer a note you did not act on.
