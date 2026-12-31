---
name: forge-design-board
description: Draw and change screens on a Forge design board, a folder of HTML pages in design/boards that the person sees on a canvas in the Forge dashboard app. Work through Design's tools while the app is open, or on the files without it; check the board, look at each frame as a picture, and act on the notes the person pins. Use when asked to design, mock up or prototype a screen or a flow, or to work through a board's notes.
allowed-tools: [Read, Write, Edit, "Bash(forge dash board *)", "Bash(forge dash ext tools*)", "Bash(forge dash ext call design__*)"]
---

# Forge design board

A board is a folder of the repository, `design/boards/<board>/`:

| File | What it holds |
|---|---|
| `board.json` | The board's name, what it designs, and where each frame stands on the canvas |
| `frames/*.html` | A whole HTML page for each screen, or each state of a screen |
| `components/*.html` | What comes back on several pages, a page each; `components.css` dresses them |
| `tokens.css` | The design tokens: colours, type, spacing, corners, as CSS variables |
| `assets/` | The board's pictures and fonts |
| `comments.json` | The notes pinned on the frames, with what was answered |

`design/system/` holds the same files once more: the project's **design system**, for all boards. A board with
`"system": true` in its `board.json` uses it: its pages link the system's `tokens.css` and `components.css` before their own.
Take a token or a component from there before you make one, and change one there only when it should change everywhere.

The person sees it in **Design**, an app inside the dashboard: every page is a frame on one canvas, where
they pick, move and change things by hand, and play the frames as a prototype. Their changes and yours go to
the same files. What you write is what they see, a moment later.

## Two ways to work

**With Design's tools, while the app is open.** Prefer them. Each call is one step on the person's canvas,
under your name, that they can take back; the copies of a component follow it; and you can ask what the person
has picked. Look for tools named `design__…` among your own. With a shell instead:

```sh
forge dash ext tools                                  # what there is
forge dash ext call design__read board=checkout       # a call, its fields as FIELD=VALUE
forge dash ext call design__write --fields - <<'JSON' # or as JSON
{"board": "checkout", "frame": "cart", "element": "main", "html": "<p class=\"total\">Total 42.00</p>"}
JSON
```

Exit 1 says that the app is not open. If no `design__…` tool is listed, Design is off: the person turns it on
under Extensions in the app, and you must not try to. Either way, go on with the files.

**On the files, always.** Read and write them as any other, then check and look with `forge dash board`. If
the app is open, the canvas follows within a second.

## With the tools

1. `design__boards` lists the boards; `design__read` says what is on one: its frames, components, tokens and
   open notes. `design__new_board` makes one, with `tokens_from` in the look of another. "This" and "here" are what
   `design__selection` answers.
2. Tokens first, on a new board: `design__set_tokens` for the look, the dark values too if the product has a
   dark. Its `fonts` makes typefaces of font files: those in the board's `assets/`, or the project's own, by their paths.
3. Draw with `design__add_frame` and `design__write`. Change what is there with `design__change`, not by
   writing it anew: the person's own changes would go with it. `design__copy` makes a state of a screen or, with
   `same_page`, the same screen at another size: on a phone's frame what has no room gives way at once, and a style you
   change there holds there alone, unless you say `sizes: "every"`. `design__make_component` makes a component (`alike` for a whole list of them). An icon is
   `<svg data-icon="truck"></svg>`, by its name in Lucide; `design__icons` finds names. The project's own logo and
   photos go by their paths, as `<img src="public/logo.svg">`: `design__read` lists them, and they are copied into
   `assets/` for you. `design__replace_words` says a word another way on every frame. What dresses a component goes to
   `component:<name>`, and every copy follows. A quiet or a small one of it is a variant, not a component of its own: a
   rule there such as `.button[data-kind="quiet"] { … }`, which `design__write` and `design__change` then take as
   `variant`. `design__change` with `component` has a copy be one of another component, with its own words kept.
4. `design__look` after each change, and mend what you see. From a shell it prints where it put the picture:
   open that file.
5. `design__check` before you say you are done: contrast, what covers words, what sticks out, small targets, dead links.
6. `design__notes`, then `design__answer_note` for each that you acted on.
7. `design__show` gives the person a key that opens the board where you worked.

## On the files

1. **Read the format:** `forge dash board schema` gives every field of `board.json`, `comments.json` and
   `components.json`, with its bounds. Do not guess a field: only the schema's exist.
2. **Open the board.** Read its `board.json`, `tokens.css` and `comments.json` first. For a new one, run
   `forge dash board new "<Name>"` in the project's root. (`--in DIR` puts it elsewhere, but the app shows only
   `design/boards`.) It uses the project's design system where there is one; `forge dash board new --system` makes that.
3. **Draw a frame:** a whole page in `frames/<id>.html`, with `<!doctype html>`, `lang`, a `<title>` and
   `<link rel="stylesheet" href="../tokens.css">` in its head. Link `../components.css` too where it has a copy
   of a component. On a board that uses the design system `../../../system/tokens.css` and
   `../../../system/components.css` come before these. A copy is the component's own HTML with `data-component="<name>"` on its outer element. What
   dresses it goes in `components.css`: a `<style>` in the component's own page reaches no copy. A variant is a rule
   there, `.button[data-kind="quiet"]`, and a copy that is one says `data-kind="quiet"`. When you change a component's
   HTML on the files, change its copies as well.
4. **Place it in `board.json`:** `{"id", "title", "file", "x", "y", "width", "height"}`, and a `note` that says
   what it is for if that helps. Width and height are the frame's window: 1280 × 800 for a laptop, 390 × 844
   for a phone, 1280 × 720 for a slide, 794 × 1123 for A4. Two frames may show one page at two sizes: the first of them
   is for every size, and `@media (max-width: 768px) { … }` in the page is for the phone. Lay them
   out left to right in the order of the flow, 120 px apart, and begin a new row for another flow. Frames must
   not cover each other. `start` is the frame the prototype begins with. A frame's `guides` are lines the person
   set things on, and its `grid` (`{"columns": 12, "gap": 24, "margin": 40}`, in px) the columns: keep to both.
5. **Check it:** `forge dash board check design/boards/<board>`. Mend every problem: each names its file, field
   or line, and a fix. Mend the warnings too, unless the person wants a link that leaves the board. Exit 5 means
   problems; `--json` gives them as JSON. Then the same with `--full`: it draws the pages in a browser and finds what the
   files do not tell, such as words that are hard to read in the dark, what sticks out, and sizes that no token says.
6. **Look at it:** `forge dash board shot design/boards/<board> <frame-id>` writes the frame as a PNG at its
   size and prints where. Open the picture and look at it as the person will. `--scale 2` is sharper. Exit 4
   means that there is no browser: tell the person what it printed.
7. **Work through the notes** in `comments.json`: each has the `frame` it is pinned on, the spot (`x`, `y`, in
   the frame's pixels from its top left corner) and its `text`. For each that is not `done`, change the frame,
   look at it, then set `"done": true` and an `"answer"`, one line that says what you changed. If a note is
   unclear, leave it open and ask in its `replies`: `{"by": "ai", "text", "at"}`. Never delete a note or change
   its text.

Then tell the person which frames you added or changed and which notes you answered.

## What a page may hold

- **Plain HTML and CSS.** The canvas runs no script: what a page shows has to be in its HTML. (A small inline
  script for a tab or a menu runs only in the prototype.)
- **The tokens**, as `var(--…)`, for every colour, size of type, gap and corner. A value used twice that has no
  token gets one in `tokens.css`. Name what it is for, not what it looks like.
- **Nothing from the network:** no CDN, web font or remote picture, and nothing from outside the board's folder, but for `design/system` on a board that
  uses it.
  On the files, copy what you need into `assets/` and load it by a path relative to the page. A font gets an
  `@font-face` in `tokens.css`, with `src: url("assets/<file>")`, so that every page has it; name it in a token such
  as `--font-display`. The tools do both when you name a file of the project.
- **Links make the prototype:** `<a href="cart.html">` leads to that frame, and `<form action="thanks.html">` to
  that one once it is sent. A link to anywhere else leads nowhere.
- **Real words and real content**, as the product would have them: a long name, an empty list, 0 and 1,284. No
  lorem ipsum, no emoji for icons.
- **One screen, one job.** Say who is there and what they came for; that goes first and gets the room. Draw the
  states worth seeing as frames of their own: empty, loading, an error, a long list.

## Hard rules

- Stay inside the board's folder. Do not change another board, nor the design system, unless asked: every board that uses
  it changes with it.
- Do not take away a frame that the person made, or move one on the canvas, without asking.
- An element with the attribute `data-locked` is locked, with all that is in it: the person wants it to stay as it
  is. Leave it, and never write or take off the attribute. Design's tools refuse to touch it.
- Keep each page and sheet under 2 MB, and a picture or a font under 20 MB. The app never shows a file or folder whose name begins with a dot.
- A board shows the product, it is not its code. When the person wants it built, they start a run from it in
  Design, or with `forge run`: the run is told the frames, what leads where, the tokens and the open notes.

## Commands

| Command | What it does |
|---|---|
| `forge dash board schema` | The schemas of `board.json`, `comments.json` and `components.json` |
| `forge dash board new NAME` | A starter board in `design/boards/<name>` (`--in DIR`: elsewhere) |
| `forge dash board new --system` | The project's design system, in `design/system` |
| `forge dash board check PATH…` | Problems (exit 5) and warnings, each with its file, field or line, and a fix; `--json`. `--full`: also as the pages are drawn, by the check of the app; `--system-only` holds the board to its design system, `--strict` fails for warnings |
| `forge dash board shot PATH FRAME` | The frame as a PNG at its size, with no network (`--out FILE`, `--scale N`, `--scheme dark`, `--mode density=compact`); exit 4 with no browser |
| `forge dash ext tools` | The tools of the extensions that are on; exit 1 when the app is not open |
| `forge dash ext call design__NAME …` | One call of a Design tool, fields as `FIELD=VALUE` or `--fields JSON` (`-`: from the standard input) |
