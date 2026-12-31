---
name: system
description: Set up a design system from the project's own code, keep it in order, and move things to and from it. Tokens, modes, text styles, fonts, logo, components with what they are for. Use when a board or design system is empty and the project has an interface, for "set up the design system", an audit, a rebrand, or before a component is changed for every board.
---

# The design system

It is the board `design/system`: `tokens.css`, `components.css` and a page for each component. Every board that uses it
follows it.

## From the project's own code

Do this by yourself when the board or the system is empty and the project has an interface. **Never ask the user where the
tokens are, and never have them paste or name a file.** You can read the whole project.

1. **Look what is there.** `read` of `project` says where its look stands, which typefaces and pictures it has, and which
   screens were taken. Then look for yourself: the folder of its components, `components.json` of shadcn, a theme in code.
2. **Make the place.** `board` with `do: "new_system"`: it begins with the look that the project's stylesheets, token files and
   Tailwind config have, with its typefaces, and the answer says what came. `make_system` where a board has the look already.
3. **The tokens of one that is there.** `set_tokens` with `project: "found"`, `board: "design/system"` takes the same. Their text
   need not pass through you. Where the theme is code that Design cannot read, a `.ts` or a CSS-in-JS object, read the file and
   give what it says with `bring`, as CSS variables, or with `set`.
4. **Names.** Keep the project's own. Where it has a scale and names for use (`--blue-600`, `--accent: var(--blue-600)`),
   both come. Say with `about` what the few are for that a screen begins with: ground, text, line, accent. When the code
   moves on, `project: "again"` brings what changed there and keeps what was changed here.
5. **Text styles, modes and fonts.** Sizes that go with a weight and a line height become `styles`. A dark theme, a density or
   a brand comes as a mode by itself: check that it did. Give the font files to `fonts`, by their paths.
6. **The logo and the icons.** `board` with `do: "pictures"` brings the logo. If the project uses an icon set, say which: icons
   on a board are Lucide's, by name.
7. **The components.** Read the folder of them. Take those that most screens use, a dozen at most: button, field, card, row,
   header, dialog. For each, from its source: what it draws, its props, and the values of those that change how it looks.
   `component` with `do: "new"`, its HTML and CSS with the tokens; a variant is a rule for each value
   (`.button[data-kind="danger"]`). Then `do: "describe"`: `about`, `use` and `avoid` from the code's own comments and from how
   the screens use it, `properties` by the names of the props, and `source` with `file`, `export` and the `import` line.
8. **Look and check.** `matrix` of each against how the code has it. `check` on the system.

Then say in two sentences what you found and took: "From `src/styles/theme.css` and `tailwind.config.ts`: 34 tokens with a
dark mode, Inter, and your logo. Button, Field, Card and Table are components, each tied to its file." Ask only about a real
clash, one question at a time, with what you would do: "Two blues are called primary; I kept the one the buttons use."

## Is it in order

`check` without a frame says how well a board keeps to its system: values written out, near-equal colours, things drawn by
hand that a component does, copies that have gone far, tokens and components nobody uses.

- `mend` with `ids: "all"` does what is safe. What takes something away has to be named: read what it is first.
- Several colours that nobody can tell apart: keep the one that is used most, `replace` the others with it, then remove them.
- What is drawn alike in several places: `read` of `suggestions`, then `component` with `do: "take"`.
- A copy that differs in many things is a variant that has no name yet, or it should follow again. Look before you choose.
- Do not take a token or a component away because nobody uses it *here*: on the system, `check` counts all boards.

## Changing it

- A value: `set_tokens`. On a board that uses the system it changes there, for every board, and the answer says so. Tell the
  user before you do that; `own: true` keeps it on one board.
- A name: `rename`, everywhere at once. One that is to go: `outdated` with `instead`, and later `replace`.
- A component: change its page. Then `look` at frames on more than one board that use it.
- To and from: `component` with `to_system` takes one there with all it needs; `to_board` makes it this board's own.
- A new brand: set the tokens, not the frames. `try: true` first, then `look` at three frames in the light and in the dark.
- For the code: `read` of `tokens` with `form` gives them as CSS, W3C tokens, a Tailwind theme or `DESIGN.md`. You cannot write
  into the project's code: give the user the text, or start from the board with a run.
