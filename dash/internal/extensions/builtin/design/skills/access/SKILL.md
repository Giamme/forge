---
name: access
description: Make a design usable by everybody, with a keyboard, a screen reader, low vision, large type, or little attention, and say what the build has to do for it. Use for "make it accessible", WCAG questions, forms, dialogs, or before a design is built.
---

# For everybody

`check` measures much of it: contrast in each state and in the dark, targets, names, headings, focus that cannot be seen.
Begin there: `check`, `mend`, and then see to what no program can.

## What to go through

- **Words on their ground:** 4.5 to 1, large type and signs 3 to 1. Mend it in the token, so that it holds everywhere. A
  placeholder and a disabled button are read as well.
- **Never by colour alone:** what is wrong, chosen or on also has a word, an icon or a shape.
- **The keyboard:** everything that can be pressed is a `button` or a link, in the order one reads. The focus shows on every
  one: `change` with `state: "focus"` on the component, a ring of 2 px at 3 to 1. `matrix` with `states: ["focus"]` shows it.
- **Names:** an icon alone gets `aria-label`. A field has a `label` that stays, not only a placeholder. An `alt` says what the
  picture is there for, and is empty where it is decoration.
- **The page's bones:** one `h1`, headings in order, `header`, `nav`, `main`, and lists as lists. A table has `th`.
- **Forms:** what is asked and why, the format before one types, and the mistake beside its field in words that help:
  "Use a card that is valid after today", not "Invalid". `autocomplete` for what the browser knows.
- **Dialogs:** `role="dialog"`, a heading that names it, a way out, and the focus within.
- **Targets:** 24 px at the least and 44 on a phone, with room between them.
- **Large type:** at 200 % nothing is cut off. Try it: `copy` the frame with `same_page` at `small-phone`.
- **Movement:** nothing blinks. What moves has a still version, `@media (prefers-reduced-motion: reduce)`.
- **Time and memory:** nothing goes away before it is read, and nothing has to be remembered from the last screen.

## What the picture cannot say

The build needs it in words. Give the frame a note with `set_frame`: the order of the focus where it is not that of the page,
what is announced when something changes, where the focus goes when a dialog closes. Pin a `note` where the user has to
decide.

Do not say that a design "is accessible" or meets a standard. Say what you checked, what you changed, and what only people
who use it can tell.
