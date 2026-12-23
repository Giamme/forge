---
name: issues
description: How to write an issue somebody can act on, find the ones that say the same, and keep a repository's issues in order with the GitHub tools. Use before writing, sorting, closing or splitting issues.
---

# Issues

## Before you write one

`list` with `everywhere` and two or three of the words a person would use, open and then closed. If it was reported,
read that one: a comment with what is new there helps more than a second issue. If it was closed as done and came
back, say so in the new one with its number.

## Writing one

The title says what is wrong or wanted, as a sentence somebody would search for: "The basket is empty after going
back", not "Basket bug". No tags in the title: labels do that.

For something that is broken:

1. What happens, and what should. Two sentences.
2. How to see it: the steps, numbered, from a fresh start.
3. Where: the version, the browser, the file and line if you know it. Quote the message word for word, in a block of
   code, and only the part that matters.

For something that is wanted: who needs it and for what, then what would be enough. How to build it comes last, and
only as a proposal.

When the repository has templates, `choices` gives them: fill one in, and leave out the parts that do not fit rather
than writing "n/a". Look the code up before you name a cause, and say "probably" when you did not.

End with what tells that it is done, as a list of tasks (`- [ ]`) when it is more than one thing. More than about
five tasks are several issues: write one for each, and name the others.

## Keeping them in order

- Labels and milestones: only those the repository has, for what they say they are for. `choices` has both.
- The same thing twice: keep the one that says more. In the other, name it ("The same as #12") and close it as not
  planned.
- Done already: find the pull request that did it, name it, and close it as completed.
- Old and unclear: ask the one question that would make it clear, and leave it open.

Closing, labelling and giving away are asked of the user one by one. When there are many, say first which ones and
why, as a short list, and begin once they agree.
