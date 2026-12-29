---
name: review
description: How to review a pull request with the GitHub tools so that it helps the person who wrote it. Which order to read in, what is worth a comment, how to word it, which verdict to propose. Use before reviewing a pull request or judging whether one can be merged.
---

# Reviewing a pull request

## Read in this order

1. `read`: what it is for, which issue it closes, what others said. Do not say again what was said, and see whether
   the open conversations were answered by later commits.
2. `checks`: a failed one says more than a guess. Its log is the first thing to explain.
3. `changes`: first the list of files, for how the work hangs together, then the lines. Read the tests beside what
   they test.
4. `file`, for the function around a change, and the project's own files, for whoever calls it. A change is most
   often wrong where it does not show: at a caller nobody touched, at a value that is empty, at a second place that
   does the same thing.

## What is worth a comment

Ask of each change: does it do what the pull request says, for all that can come in? In this order:

1. It is wrong: a case that breaks, data that gets lost, a door left open, something done twice.
2. It will hurt later: a name that misleads, a rule written down in two places, a test that passes whatever happens.
3. It could be simpler: only when you can say how in a line or two.

Leave out what a formatter or the checks find, what is a matter of taste, and praise for single lines. Five comments
that matter do more than twenty. When there is nothing wrong, say so in a sentence and propose to approve.

## How to write one

- Say what happens, with the case that shows it: "With an empty basket `total` is `NaN`, and the button shows it."
  Not: "Consider handling edge cases."
- Then what would mend it. A small change goes in as a suggestion, which GitHub can apply with a press:

  ````
  ```suggestion
  const total = items.length ? sum(items) : 0
  ```
  ````

  A suggestion stands in place of the lines the comment is on, so put the comment on exactly those.
- Ask when you are not sure: "Is this also called for refunds? There `amount` is negative."
- Say so when something may stay as it is: "Not for this pull request:".

`draft_review` takes the comments with their lines, as `changes` counts them. For a line that was taken away, `side`
is `old` and the number is the one before the change.

## The verdict

- `request_changes` when something of the first kind is there.
- `approve` when you read all of it and would answer for it yourself. Say what you did not check.
- `comment` for all else. On their own pull request, the user can only comment.

The words about all of it are two or three sentences: what it does well enough to say, what has to change, what you
did not look at. The lines say the rest.
