---
name: forge-svg-studio
description: Draw, change, check and look after the SVG files of a project with SVG Studio, an app in the Forge dashboard. Logos, icons and illustrations from words, from a picture, or from a set of 2,199 line icons, in the style of the drawings that are there; a folder of icons as one set; an app's own icons and favicon; code for React, Vue, Svelte, CSS and Android. Work through its tools while the app is open, which show you what you drew, or on the files without it. Use when asked to draw or change an SVG, an icon, a logo or an illustration, to turn a picture into one, or to put a project's icons in order.
allowed-tools: [Read, Write, Edit, Grep, Glob, "Bash(forge dash ext tools*)", "Bash(forge dash ext call svg__*)"]
---

# Forge SVG Studio

The person has every SVG file of the project on one wall in **SVG Studio**, an app inside the Forge dashboard,
and opens one to draw on it by hand. There is no format of its own: a drawing is an `.svg` file, wherever the
project keeps it, and what you write there is what they see, a moment later.

## Two ways to work

**With the studio's tools, while the app is open.** Prefer them, for they let you see. Every answer to a change has
a picture of it and says what is wrong with it. Each call is one step in your name, which the person can take back,
and new drawings follow the folder they go to. Look for tools named `svg__…` among your own. With a shell instead:

```sh
forge dash ext tools                                  # what there is
forge dash ext call svg__drawings folder=src/icons    # a call, its fields as FIELD=VALUE
forge dash ext call svg__draw --fields - <<'JSON'     # or as JSON
{"folder": "src/icons", "drawings": [{"name": "cup", "svg": "<svg viewBox=\"0 0 24 24\">…</svg>"}]}
JSON
```

A picture in an answer is a file: the shell prints where it put it. Open it and look at it. The tools work in the
folder you are in. Exit 1 says that the app is not open, and exit 4 with "none is open" that it has no window: ask the
person to open one. If no `svg__…` tool is listed, SVG Studio is off: the person turns it on under Extensions in the
app, and you must not try to.

**On the files, always.** Read and write them as any other. You cannot see them then: build a drawing by its numbers
(`references/drawing.md`), and say that nobody has looked at it yet.

## How to draw something

1. **See what it goes beside.** `svg__drawings` says what the drawings of a folder share: size, lines, ends, corners,
   colour. `svg__look` at the folder shows its hand. "This" and "these" are what `svg__selection` answers.
2. **Take the shortest way that is good:**

   | What is asked for | How |
   |---|---|
   | An everyday sign | `svg__find_icons`, then `svg__add_icons`: they come in the folder's own style |
   | What a picture shows already | `svg__trace`, by the tracer or by the small model on the person's computer |
   | What is this project's own | `svg__draw`, from SVG that you write |
   | An app's icons, a favicon | `svg__app_icons`, from its mark |

3. **Read the page that the work is about** before you draw: `references/drawing.md` for anything you draw yourself,
   `references/icons.md` for icons, sets, logos and code, `references/tracing.md` for pictures.
4. **Look, and mend the worst thing**, with `svg__change` or `svg__arrange`: three rounds are usual. `svg__read` gives
   the names and the boxes of a drawing's parts.
5. **`svg__check` before you say you are done**, and `svg__mend` what it finds.
6. `svg__show` gives the person a key that opens the drawing.

When they want ideas, or are to choose, draw several with `as: "results"`: those wait in the studio and are no files
until the person takes one, or you `svg__keep` the one they name.

## Hard rules

- What the person drew is theirs. Change what was asked, and do not delete, rename or draw over one of their drawings
  unless they say so. `svg__undo` takes back your own steps only.
- What `svg__read` calls locked, `data-locked` in the file, stays as it is: draw beside it, and ask the person to unlock
  it if the work needs it changed.
- A logo that belongs to somebody else is used as its owner draws it: size it and tidy its file, no more.
- No scripts in a drawing, nothing loaded from elsewhere, no `<text>` in a logo.
- Code that names a file is not changed when you `svg__move` it: do that yourself.
- Do not say that a drawing is good which you have not looked at.
