---
name: forge-imagine
description: Draw pictures from words for a project, on the person's own computer, with Imagine, an app in the Forge dashboard. A picture for the top of a page, an article or a card, a series in one look, a background. Also puts a picture into the project in the right shape and weight, and makes the project's heavy pictures lighter. Work through its tools while the app is open. Use when a page needs a picture, when asked to draw or generate an image, or when pictures load slowly. Not for logos, icons and diagrams, which are drawings in lines.
allowed-tools: [Read, Grep, Glob, "Bash(forge dash ext tools*)", "Bash(forge dash ext call imagine__*)"]
---

# Forge Imagine

**Imagine**, an app inside the Forge dashboard, draws what your words say with a model on the person's own computer. What
you draw is in its gallery at once, where they see it. What you keep becomes a file of the project, as one step that they
can take back.

## How to call it

Look for tools named `imagine__…` among your own. With a shell instead:

```sh
forge dash ext tools                                       # what there is
forge dash ext call imagine__engines                       # can it draw now, and how long does a picture take
forge dash ext call imagine__draw --fields - <<'JSON'      # fields as JSON, or as FIELD=VALUE
{"words": "Fishing boats in a small harbor at dawn, seen from the pier. Soft pink light.", "shape": "wide", "count": 2}
JSON
```

A picture in an answer is a file: the shell prints where it put it. Open it and look at it. The tools work in the folder
you are in. Exit 1 says that the app is not open, and exit 4 with "none is open" that it has no window: ask the person to
open one. If no `imagine__…` tool is listed, Imagine is off or not installed: the person sees to that under Extensions in
the app, and you must not try to.

**While the app is closed** nothing can be drawn. Say so, write the words and the shape for later, and go on with the rest
of the page. Do not take a picture from elsewhere in its place.

## How to make a picture

1. **Know the place.** Read the page that it goes into: what it says there, how wide the picture stands, which colours are
   around it. `imagine__pictures` and `imagine__see` show those that the project has.
2. **Read [references/pictures.md](references/pictures.md)**: how one writes for this model, what it cannot do, which shape
   and format a place needs.
3. **Decide the look first** when there will be more than one. `imagine__looks` says whether the project has one;
   `imagine__save_look` with `project` gives it one.
4. **`imagine__draw`** two, in the shape that the place needs, and **look at both** as the person will: hands, letters,
   doubled parts, the edges. Change a few words and draw again, two or three rounds at most.
5. **`imagine__keep`** the best, with a `path` that says what is on it and the width that the place needs. Then put it into
   the page yourself, with `width`, `height` and `alt`.
6. `imagine__show` opens it for the person. "This one" is what `imagine__selection` answers.

For pictures that load slowly: `imagine__pictures` with `heavy`, then `imagine__fit`, with `check` first. When a file's
ending changes, change what refers to it.

## Hard rules

- Look at every picture before you say that it is good, and say what is still wrong with it.
- Delete nothing, and write over no file (`replace`), unless the person asked for that. `imagine__undo` takes back your own
  steps only.
- Never pass a drawn picture off as a photograph of a real product, place or person.
- A logo, an icon, a chart or a diagram is drawn in lines: write an SVG, or use SVG Studio's tools if they are there.
