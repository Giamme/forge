---
name: openspec-write
description: Writing an OpenSpec change that a person can judge in a minute and a run can build without asking, from the proposal and its requirements to the design and the tasks. Use before writing or changing a file of a change in openspec/changes/.
---

# A change that can be built

Two people read a change. One decides whether they want it, in a minute. The other builds it, and was not there when it was
talked about. Write for both: what will be different, by examples that one can see, and no more.

## The proposal: why, and what

- **Why** is one or two sentences about somebody's trouble today: "People type the address of their office again with each
  order." Not the wish for the thing itself: "There is no address book."
- **What changes** is a list of what somebody will notice, three to six lines. How it is done belongs into the design.
- **Out of scope** saves the most time later: what one would expect with it, and does not get.
- Name the specs that it touches by their exact names. A new one is called after what the system can do (`discounts`), and
  not after the work (`add-discounts`).

The name of the change says what it does: `save-several-addresses`. Its folder has that name for good.

## A requirement: one thing that is true

> The system SHALL accept a code up to the end of its last day, and refuse it afterwards with the reason.

- Somebody outside of the code can see whether it holds. "The system SHALL cache prices" fails that; "SHALL show a price
  within a second" does not.
- One SHALL. With an "and" between two things that could be true one without the other, it is two requirements.
- It names limits: how many, how long, who may, what happens otherwise. "Several" and "quickly" are no limits. Where you do
  not know the number, ask.
- Its name is what one looks for, two to four words: "Valid codes".

## A scenario: one case, with real values

```
#### Scenario: Code too late
- **WHEN** SPRING10 is entered the day after its last one
- **THEN** it is refused with "This code has expired"
```

- Its name becomes the name of its test, word for word. Say the case, and not "Test 1" or "Success".
- **When** is one thing that happens, and **then** what one sees of it. What is so before goes into **given**, where it is
  not plain.
- Real values make it a test: "an order of 60.00 with a code of 10%", "its total is 54.00". Work them out. A wrong sum is
  built as well.
- First the plain case, then the one that goes wrong, then the edge: none, the last one, too many, at the same moment. Three
  that differ say more than ten that repeat.

## To change what a spec says

- Read the requirement in `openspec/specs/<spec>/spec.md`, and give `requirement` what becomes different. It keeps the rest,
  each scenario too: a change holds all of a requirement, and what it left out would be gone after the archive.
- Say the new truth, and not the difference: "SHALL keep up to ten addresses", not "SHALL now keep more addresses".
- If the old scenario is not true any more, change what it says under its name. OpenSpec lets no change drop it.
- Something new beside it is a new requirement. Only what makes the old words wrong changes them.
- One that goes needs a reason, and says what those who rely on it do instead.

## The design: only where there is something to decide

Leave it out when one could build it from the requirements alone. Else, for each decision: what, why, and what else was
possible. Name the files of the code by their paths, for they show on the page: `src/discounts.ts`. What the user has to
decide is asked before this is written.

## The tasks: an order in which it can be built

- Three to twelve, under headings, each done in one sitting. Each says what is there afterwards, and by what one sees it.
- A test stands with what it tests: "1.2 Refuse a code after its last day, with a test for “Code too late”".
- Every scenario has a task that builds it. Go through them once before you `check`.
- All boxes are empty. Who builds it ticks them. Archiving the change is no task.

## Before you say that it is done

Read it as the one who was not there. Does each limit have a number? Can you tell for each line of **What changes** which
requirement says it? Is there a word that only this talk explains? Then `check`.
