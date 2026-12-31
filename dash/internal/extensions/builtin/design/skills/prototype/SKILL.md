---
name: prototype
description: Flows, states, other sizes and the dark on a Design board, and handing a board over to be built. Use when a board has more than one screen, for a phone version, for error and empty states, or before a run builds it.
---

# From screens to a flow

## Link the frames

A press that goes somewhere has `leads_to` with the frame it opens (`change`, or a row's own in `write`). A form leads
where its `action` says, once it is sent: `<form action="thanks.html">`. The user presses **Play** and goes through it. Set
`start` on the first frame of the flow (`set_frame`). `read` of `flow` lists each way through and its gaps: a screen that
nothing leads to, one that leads nowhere, a key that does nothing.

How it goes there is `goes`, beside `leads_to`: nothing for most, which is what a link on the web does. A dialog, a sheet or
a menu is a frame of its own, as wide as it is to be, and `goes: {opens: "sheet"}` has it open over the screen. What closes it
has `goes: {back: true}`. A list whose item grows into the next screen: `goes: {way: "alike"}`, and both have one name
(`change` with `name`). Motion says where one is: forward from the right, back the other way, 150 to 300 ms. It is no
decoration, and who has asked for less of it gets none.

Put each flow in a row of its own, its screens from left to right in the order one meets them (`arrange`).

## The states somebody will meet

For each screen of the flow, ask what it looks like when things are not as planned, and draw those that
matter. `copy` the frame, change the copy, and call it after its state: "Bag, empty". Several copies are one call with
`times`.

- **Nothing yet**: say what will be here and give the key that begins it.
- **At work**: what is known stays; what is not has a quiet shape of the same size. Nothing jumps when it comes.
- **Wrong**: what happened and what to do, where it happened. What the person typed is still there.
- **A lot**: a hundred rows, a name of 60 characters, five digits where there were two.
- **Over it**: a dialog, a sheet or a menu, as a frame that opens over the one it belongs to.

How a thing looks under the pointer or with the focus is a `state` in `change`, not a frame. Keep a clear focus. `matrix`
shows a component in all of its states at once, and `put: true` leaves that on the board for the build.

## Other sizes

- The same page on a phone: `copy` with `size: "phone"` and `same_page: true`. What has no room there gives way at once, at
  that width alone: rows go one under another, closer together or on in the next line, a grid has fewer columns, tabs and
  tables scroll, what says a width takes the room there is, edges and a large headline get smaller. What is only placed
  (`position: absolute`) makes no room: lay it out with flex or grid on the first frame before. What stands in a copy
  does so in its component, for all of its copies. The answer says what did. `look` at it, and `change` there what should
  be otherwise.
- A style you `change` on that frame holds up to its width alone, and the answer says so; `sizes: "every"` has it hold on
  all of them. The first frame of a page is the one for every size, and words, structure and new things are on all of its
  frames. One page then answers to both, as the product will.
- `check` names what you made too wide for it later. A row becomes `flex-direction: column` on that frame, and what says a
  width of its own in it `width: auto`.
- A phone version that is another design has a page of its own: `copy` with `size: "phone"`, then change it.
- On a phone: one column, things to press 44 px high, the main button within reach of the thumb, no hover.

## The dark

If the tokens have dark values, `look` with `scheme: "dark"` at the screens together and mend by the tokens, not by the
frames. A colour written out in a frame is the usual fault. Other modes, a density or a brand, go with `modes`.

## Before it is built

- `check` finds nothing grave.
- Colours, type and spacing come from the tokens, and what comes back is a component.
- Each frame has a `note` that says what the picture cannot: what is loaded when, what a field accepts, who
  may see it (`set_frame`).
- Open questions are notes on the board, where they arise (`note`).

Then the user presses **Start a run** above the canvas, or you open that for them with `hand_off`: the frames in their order
and what must hold when it is done. They read it, choose the models and start it. The run gets the frames, tokens,
components with their source files, and the open notes, and builds the product to look like them.

Do you build it yourself? `read` with `as: "react"` or `as: "vue"` writes a frame, or one thing on it, as a component with its
styles, and takes what the project's code has already from there. Once it is built, `compare` with `run: "latest"` holds a
frame against forge's picture of the page: see to what differs in the code, or say why the frame should follow.
