---
name: pull-request
description: How to describe a branch, or the work of a forge run, as a pull request that is quickly understood and reviewed, with the GitHub tools. Use before writing or rewriting a pull request.
---

# Writing a pull request

1. `branches` says which branches have none, and which finished runs of forge wait for one. A run's work is on
   `forge/<run>-integration`.
2. `branches` with `branch` gives its commits and all it changes. Read the change itself. Commit messages say what
   somebody meant to do, not what is there now.
3. `choices` has the repository's template, if there is one. Use its headings, and drop a part that has nothing to say.
4. `draft_pull_request` puts it into the page. When the branch is only on this computer, say that it has to be pushed:
   the page has a key for it.

## What it says

The title says what is different once it is merged: "Keep the basket when going back". No name of a branch, no full
stop. Where the repository's own pull requests begin with `fix:` or `feat:`, do as they do: `list` shows them.

The description, in this order:

1. Why: the problem, in a sentence or two, and `Closes #12` for the issue it closes.
2. What changed, as far as the files do not say it themselves: the idea, and the choice you made where there was more
   than one way.
3. How it was checked: the tests that are new, what was tried by hand. Say what was not tried.
4. What to look at closely, when one part is riskier than the rest.

Leave out a list of every file, and what the next step might be. Half a page is enough for most.

## When it is too large

A change that does two things takes more than twice as long to review. Say which commits would stand alone, and offer
to describe the first of them.
