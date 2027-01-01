---
name: openspec-ask
description: Asking the person who wants a change what only they can decide, so that one press answers it. Use before the first question in a talk about an OpenSpec change, and when you are about to take something for granted that they may see otherwise.
---

# A question that is worth their time

Each question stops the work until somebody comes back. Each one that was not asked may be built wrong. So ask few, and ask
them before you write what hangs on them.

## What to ask

Ask when all three are true: the answer changes what somebody will see, neither the specs nor the code nor the talk has it,
and two sensible people would answer it differently.

- What happens in a case that they did not think of: a code that is too late, two at once, nothing found.
- A limit: how many, how long, who may.
- What is left out for now.
- Which of two things counts, where a spec and the code say different things.

Do not ask what you can read, what has one sensible answer, or how it is built: that is yours. Take it for granted, and say
so in your answer: they will tell you if it is wrong. Never ask whether you should go on.

## How to ask it

- With the tool `ask`, and not in your text: it shows in the change where the answer matters, and one press answers it.
- One question, or the two or three that belong together. Four is the most. The one that decides the others goes first, and
  alone, if the others depend on it.
- The question is one sentence in their words, about what happens: "How many codes may an order have?" Not "Should the
  relation be 1:1 or 1:n?"
- Two to four answers that exclude each other, the one that you would take first. Each says in one sentence what follows from
  it: "A second one is refused. The total stays easy to explain." No "Other": they can always say something else.
- `about` is for what they have to know and may not: "Today the page takes none at all."
- Name the `spec` where the answer matters. The page shows the question there.

Write first what does not hang on the answer. A question beside a proposal and two requirements is easier to answer than one
before an empty page.

## With the answer

It comes as their next message: the question, and what they said. Write it into the requirement that it decides, as a limit or
a scenario, and not as "as agreed". If they answered something else than you asked, go by that. When they change their mind
later, change each place that says it.
