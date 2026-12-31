---
name: bring
description: Bring an existing app's screens onto a board and make a clean board of them, with names, sections, tokens, components and the source files behind each. Use for "map my app", "import our UI", "design on top of what we have", or to clean up a board that came from a capture.
---

# An app that exists, on a board

## Take the screens

`take_screens` opens the project's app in a browser and keeps its screens in `design/captures/<name>`. The user confirms the
exact command first. Say in a sentence what it opens and that personal data is replaced, and then call it:

- Find out by yourself how the app runs: its `package.json`, a `Procfile`, a README. `start: "start"` has forge start it;
  with an app that runs already give its `url` and `start: "json"`.
- `routes` come from the router: read it, and name the screens that matter, twenty at most, with an example for `/orders/:id`.
- `widths: "1440,390"`, `schemes: "light"`, or both where the product has a dark. `data: "json"` replaces names, addresses and
  amounts by others of the same shape: leave it so unless the user says otherwise.
- Behind a sign-in: `look: "visible"` opens a window for the user. Tell them what to do there.
- The user said no? Do not ask again. Draw from the code instead, below.

Then `bring_in` with the capture's name makes frames of it: a new board, or `board` for one that is there. `into: "system"`
gives its colours and type to the design system. Say in `start` how the app was started, and it is known the next time.

## Make a board of it

What comes looks like the app and is not yet easy to work with. In this order, looking after each step:

1. **See it.** `look` for all frames, then `read` the board. `compare` a frame with `imported: true` when something looks
   wrong: it shows how it came in.
2. **Names and order.** Give each frame the title that the product uses for the screen, and `arrange` them by flow, each row in
   a section with its name (`sections`). Of a large app each area can have a `page` of the board (`set_frame`). Links between
   them came along: `read` of `flow` says what is missing.
3. **Tokens.** Near-equal colours are one: `check`, then `set_tokens` with `replace`. Name what has no name by what it is for.
4. **Components.** `read` of `suggestions` says what is drawn alike and how often. Take the ones that are one thing in the
   code, too, in one call: `component` with `do: "take"` and `names`, such as `{"row": "order-row", "card": "stat-card"}`, each
   by the name that the code has for it. Then `describe` each with its `source`, where that is not known yet. Variants are the
   values of its props. Look once more: what is left in `suggestions` may be a part of these.
5. **Sources.** Each frame says which files made it, where the capture could tell. Fill in the others from the router:
   `set_frame` with `source`.
6. **Check.** What the check finds may be a fault of the app and not of the board. Do not mend those in silence: say what you
   found, and pin a note where the product should change.

Never redraw a frame that came from the app to make it cleaner. Change it in small steps, or what it stands for is lost, and
it cannot be brought in again.

## When the app has moved on

`read` of the board, and what this chat begins with, say when the code behind its screens has changed since.

1. `bring_in` with `again: true` and the `board`, or only some `frames`. It answers how `take_screens` takes the same screens
   as the last time. Call that as it says, with another `url` where the app runs elsewhere by now.
2. `bring_in` with `again: true` once more brings what changed in the app, and keeps what was changed on the board. Where both
   changed one thing it says so and writes nothing: say in `theirs` where the app is right, and ask the user where you cannot
   tell.
3. `history` with `do: "keep"` before it, for a board that somebody has worked on much.

## When the app cannot run

Draw from the code, and say that you did.

1. Set up the look first (the skill `system`): tokens, fonts, logo and the components from their source.
2. Read a screen's file and what it renders, down to the components. Take its words from the code and the message files, and
   its data from fixtures or tests. What only shows at times is a state: a frame of its own.
3. Write it with the components, one frame at a time, laptop first. `set_frame` with `source` names the files.
4. Say what you could not know: heights that depend on data, what a library draws.
