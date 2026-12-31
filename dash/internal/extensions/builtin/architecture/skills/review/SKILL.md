---
name: review
description: How to tell what a run, a branch or a pull request does to the architecture, whether that is good, and how to write it down as the note over the change. Use to explain or review a change by its architecture rather than line by line.
---

# What a change does to the architecture

Others read the lines. You say what the lines do to the whole: what is new in it, what leans on what now, and
whether the next person will be glad of it.

## Read it in this order

1. `changes` with the run, the task or the branch, or with nothing when the user has it open. What stands under
   "Look at these first" comes first.
2. What it set out to do: the goal of the run, or the commits of the branch. Every new part and link should follow
   from that. One that does not is what to ask about.
3. `check` with the same: PASS or FAIL, the changed lines no test ran, the requirements whose code changed, and what
   of a proposal is not built. Then `reach`: who feels it, and which tests would notice.
4. `part` for each new part, and `links` for each new link that surprises you. Then the few files that carry the
   change.
5. `look` at the comparison. Is the green in one place, or all over the map?

## Judge

- **It goes against a layer or a rule.** Either the change is wrong or the rule is. Say which, and why.
- **It closes a circle.** Name the one link that would open it again: mostly the new one, or the one with the
  fewest lines.
- **A part has a new neighbour.** One that did not know the database, an address or a provider before, and knows
  it now, has got a second job. Did it have to?
- **There is a new part.** It should hold one thing. One that has a single user may belong inside that user. One
  called "utils", "common" or "helpers" will collect what nobody wanted to place.
- **Something went away.** A link less is a gain, and worth a word.
- **It changes many parts for one purpose.** Then what belongs together stands apart.
- **Many feel it and no test comes to it.** Name the one function that matters most, and the smallest test for it.
- **The code of a requirement changed, and its words did not.** Read both. Either it still holds, or the change needs a
  word in the spec too.
- **Another repository calls what changed.** `changes` with `system: true` tells whether each call still has its answer,
  and which side has to go out first.
- **It adds what the code does not show**: a queue, a table that two programs write, an address that another
  repository calls. Name it.

Small things need no word: links inside one part, a helper that moved. If the architecture is the same after the
change as before it, say that in a sentence and stop.

## The note

`explain` writes the note that stands over the list of changes. The user reads it first, and it goes along when
they copy the change into a pull request. The list has the facts, so the note says what they mean.

- The first sentence says what the change does to the architecture, in words its author would agree with.
- Then whether that is good. Where it should be otherwise: what, why, and the smallest change that mends it, with
  its line.
- At the end what you would ask the author, if there is something.

Three to eight sentences, no headings, no list of files, no "overall, this change". Such as:

> Logging in no longer keeps sessions in the database: it signs a token. That is one table and one link less, and
> no other part had to change for it.
>
> One thing to mend: `login.ts:4` takes its cookies from a route, so logging in and the routes now need each
> other. Move `cookies.ts` into `auth`, and both stand by themselves again.
>
> To ask: how is somebody logged out everywhere, now that there is no session to delete?

Then `show` the user the place that matters most.

## One task of a run

`changes` with `run` and `task` tells what a single task did, from where it began. When a run brought something
bad, compare its tasks one by one: the one that brought it is the one to do again. A part of a task that was split goes
by its path, `cart/cart-code`.
