---
name: forge-design-board
description: Draw screens as frames on a Forge design board (a folder of HTML pages in design/boards), check them, look at each as a picture, and act on the notes the person pins on them. Use when asked to design, mock up or prototype a screen or a flow for the Forge dashboard app's Design board, or to work through a board's notes.
allowed-tools: [Read, Write, Edit, "Bash(forge dash board *)"]
---

# Forge design board

A design board is a folder in the repository, in `design/boards/<board>/`:

| File | What it holds |
|---|---|
| `board.json` | The board's name and what it designs, and where each frame sits on the canvas |
| `frames/*.html` | One whole HTML page per screen, or per state of a screen |
| `tokens.css` | The design tokens: colours, type, spacing, radii, as CSS variables |
| `comments.json` | The notes the person pinned on a spot of a frame, and your answers |

The person sees the board in the dashboard app's **Design board** panel. Each frame there is a live
page; the panel redraws a frame within a second of your saving it. **Prototype** plays the frames
through their links. Every frame runs in a sandbox with no network: it loads only files of the
project's `design/boards` folder.

## Steps

1. **Read the format:** `forge dash board schema`. It gives every field of `board.json` and
   `comments.json`, with its bounds. Do not guess a field: only the schema's exist.
2. **Open the board.** If the person named a board, read its `board.json`, `tokens.css` and
   `comments.json` first. For a new one, run `forge dash board new "<Name>"` in the project's root.
   It writes `design/boards/<name>/` with one frame, the tokens, an empty `comments.json` and a
   `.gitignore` for the pictures. `--in DIR` puts it elsewhere, but the app shows only
   `design/boards`.
3. **Draw a frame.**
   - Write a whole page in `frames/<id>.html`: `<!doctype html>`, `lang`, a `<title>`, and
     `<link rel="stylesheet" href="../tokens.css">` in its head.
   - Take colours, sizes, type and spacing from the tokens, as `var(--…)`. Add a token to
     `tokens.css` rather than a raw value used twice.
   - Draw it with plain HTML and CSS. Use real words, not lorem ipsum. A small inline script is fine
     for a tab or a menu that opens.
   - **Nothing from the network.** No CDN script, web font or remote image: the board cannot reach
     them. Copy a picture or font into the board's folder (for example `assets/logo.svg`) and load
     it by a path relative to the frame.
   - **Links make the prototype.** Link to another frame by its file name, such as
     `<a href="cart.html">`. A link to anywhere else goes nowhere on the board.
   - Make one frame per screen and per state worth seeing: empty, loading, an error, a long list.
4. **Place it in `board.json`:** add `{"id", "title", "file", "x", "y", "width", "height"}`, and a
   `note` saying what the frame is for if it helps. The id is lower case letters, digits and dashes,
   and `file` is `frames/<id>.html`. Width and height are the frame's viewport: 1280 × 800 for a
   laptop, 1440 × 900 for a desktop, 390 × 844 for a phone. Lay frames out left to right in the
   order of the flow, 120 px apart, and start a new row for another flow. Frames must not cover
   each other. Set `start` to the first frame of the prototype.
5. **Check it:** `forge dash board check design/boards/<name>`. Fix every problem: each names its
   file, field or line, and a fix. Fix the warnings too, unless the person wants a link that leaves
   the board. Check again until it says "a board the app shows". `--json` gives the same as JSON.
   Exit 5 means problems.
6. **Look at it:** `forge dash board shot design/boards/<name> <frame-id>`. It writes the frame as a
   PNG at its size, in `design/boards/<name>/.shots/<frame-id>.png`, and prints the path. Open the
   picture and look at it as the person will: alignment, spacing, contrast, text that overflows or
   is cut off, the hierarchy. Fix what is wrong, then take the picture again. `--scale 2` gives a
   sharper picture. Exit 4 means no browser was found; tell the person what it printed.
7. **Work through the notes.** Read `comments.json`. Each note has an `id`, the `frame` it is pinned
   on, the spot (`x`, `y`, in the frame's pixels from its top left corner) and its `text`. For each
   note that is not `done`:
   - Change the frame as it asks. Look at the spot it is pinned on.
   - Take the frame's picture again and look at it.
   - Set `"done": true` and an `"answer"`: one line saying what you changed.
   - If a note is unclear, leave it open and add your question as its `answer`.
   Keep `comments.json` valid JSON. Never delete a note or change its text: they are the person's.
   To ask the person something about a spot, add a note of your own with `"by": "ai"`, an id of
   your own, and `"at"` (the time, RFC 3339).
8. **Tell the person** which frames you added or changed and which notes you marked done. Point
   them to the Design board panel, where they pin new notes. The first time, they allow the Design
   board extension in the app's Extensions panel.

## Hard rules

- Stay inside the board's folder. Do not change another board unless asked.
- No file or folder whose name starts with a dot, except the board's own `.gitignore` and
  `.shots`. The app never shows them.
- Keep each file under 2 MB.
- Do not remove a frame the person made, or move it on the canvas, without asking.
- A board is a picture of the product, not its code: when the person wants it built, they start a
  run from the board (the Design board panel's **Start a run from this board**).

## Commands

| Command | What it does |
|---|---|
| `forge dash board schema` | The schemas of `board.json` and `comments.json` |
| `forge dash board new NAME` | A starter board in `design/boards/<name>` (`--in DIR`: elsewhere) |
| `forge dash board check PATH…` | Problems (exit 5) and warnings, each with its file, field or line, and a fix; `--json` |
| `forge dash board shot PATH FRAME` | The frame as a PNG at its size, with no network (`--out FILE`, `--scale N`); exit 4 with no browser |
