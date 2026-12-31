---
name: words
description: Write and edit the words of a design. Labels, buttons, errors, empty states, headings, tone, one name for one thing. Use for "edit the copy", "rename this everywhere", placeholder text, a new language, or when a screen needs explaining.
---

# The words

Words are the largest part of most screens. If a screen needs a sentence to explain it, change the screen first.

1. **Hear how the product speaks.** Read its screens and its message files: does it say "you", how long are its sentences,
   what does it call things? Write like that. The names in the code are not the names people use.
2. **Collect.** `read` each frame, `find` for a word. Look for one thing with two names and two things with one.
3. **Change in one step.** A name everywhere: `change` with `words: {"basket": "bag"}`, on all frames and components at once.
   Different texts on several frames: `change` with `frames`, or a call for each frame. Never write a frame anew for its words.
4. **Look.** Longer words break lines and push things. `look`, `check`, and the phone.

## How it reads

- **A button** says what happens: "Send invoice", "Delete 3 photos". Not "OK", "Submit", "Yes".
- **A heading** says what is here, in the words one would look for.
- **An error** says what happened, and what to do. No blame, no code alone: "The card was declined. Try another one, or call
  your bank."
- **An empty place** says what will be here and gives the key that begins it.
- **Before something is lost:** what goes, and whether it comes back. The two keys say the two things: "Delete", "Keep it".
- **A label** is a noun, in the case the product uses. A hint is there only where people go wrong.
- **Figures and dates** as the reader has them: "12 March", "1,284", "in 2 minutes".

Leave out: "please", "simply", "just", "successfully", "in order to", "Welcome to". The same thing said twice. Exclamation
marks. Lorem ipsum, "John Doe", and praise of the product.

## What must not be lost

What the user wrote is theirs: a name, a price, a legal text. Mend its spelling, and ask before you change what it says. In a
copy of a component the words are the copy's own: change them there (`set`), not in the component. Words you had to guess,
such as a price or a promise, get a pinned `note`.

For another language, `copy` the frames, `title` them by language, and change the words there. Leave 30 % more room for German
or Italian, and say what you did not know how to say.
