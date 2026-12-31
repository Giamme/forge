---
name: directions
description: Several ideas for one screen, side by side, that differ in the concept and not in the colour, then compare, choose or combine. Use for "show me options", "three directions", "explore", a new product, or when the user is not sure what they want.
---

# Directions

Options are worth having only if they answer the question in different ways. Three takes with another accent are one idea.

1. **Say the question.** "How does somebody find a tea they will like?" What is fixed: the system, the content, the size.
2. **Name the ideas before you draw**, each in one sentence with what it bets on and what it costs:
   - *Shelf*: everything at a glance, by picture. Good for browsing, poor for 400 teas.
   - *Three questions*: we choose for you. Good for beginners, slow for regulars.
   - *Again*: what you bought comes first. Good for regulars, empty on the first day.
   They should differ in at least two of these: what comes first, how it is laid out, how one gets from one thing to the next,
   how much is on one screen. If two would lead to the same page, drop one.
3. **Draw them beside each other**, with the same content, or they cannot be compared. One `add_frame` with `frames` and a
   `section` of their own, such as "Ideas for the shelf": titled "A, shelf" and "B, three questions", with the idea in the `note`. Each one whole: a real screen, not a
   sketch. In the project's system, all of them. The idea may break a habit of the product, not its colours.
4. **Look at all three together**, `look` with `frames`, and be honest about the weakest. Mend it or say what is wrong with it.
5. **Tell the user** in three lines: what each bets on, and which you would take, and why. Then wait. `show` brings them there.

## Then

- **One is chosen:** go on in that frame. Put the others away and do not delete them: `arrange` with a last row of them, whose
  name in `sections` is "Not taken", and say so. They are the user's to delete.
- **"A, but with the search of B":** `copy` A, then bring the part over: `copy` of elements with `to_frame`, or `move`.
  `compare` the new one with A.
- **None of them:** ask what is missing in one question, and try again with other bets. Not three more of the same.

You draw them one after the other: a chat here cannot start others that work at the same time. If the user wants many, they
can open a second chat of the Designer on the same board. Each works on frames of its own.
