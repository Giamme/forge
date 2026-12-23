---
name: trace
description: How to tell what the code does from a place on, what a change of something would reach and which tests would notice, and how the project came to be as it is. Use when asked how something works, what happens when somebody does something, what breaks if a function changes, what is safe to touch, or why something is as it is.
---

# What the code does

These tools read the code itself, function by function:

| The question | Ask |
|---|---|
| What happens when somebody does this? | `follow` |
| What is this function for, and who calls it? | `part` with `path#name` |
| What if I change this? Is it safe to touch? | `reach` with `of` |
| Who feels what this run changed, and what tests it? | `reach` with the run, or with nothing |
| Why is it like this, and since when? | `grew` |

They read the text of the code and run nothing. What a library calls, what is handed over while the program runs and
what is put together out of words can be missing. So where a way ends early, open the file there before you say that
nothing more happens.

## What happens when

1. `follow` with the address, the page or the command, in the user's own words. With nothing it lists every place where
   something comes in. Where the words fit several it says which: take the one the user means, or ask.
2. Read the answer from the top. It is in the order of the code, and what a step calls stands under it. Where a step
   matters and its line does not tell enough, take `part` with its `path#name`, or open the file at that line.
3. Tell it as the story of what moves, not of the calls: "The cart becomes an order, the money is taken, and only then
   is the stock held back." Four to eight sentences, with the place of each step that decides something: what is
   checked, what is written down, what leaves the project.
4. `show` with `flow` and the place where it begins. The user can play it on the map, step by step.

Say what you would worry about on the way, if there is something: money that is taken before the order is written down.

## What if I change this

1. `reach` with `of`: a function as `path#name`, a file, or a small folder.
2. Say who feels it by what people do with it, "the checkout and the refund", rather than by the functions between.
3. Name the tests that would notice, since they are the ones to run first. What no test comes to is told with the
   smallest test that would be worth writing.
4. Then how it can be changed so that few feel it: a new function beside the old one, something that may be left out,
   one caller after the other.

What feels a change need not break. Look at the callers that hand it something the others don't.

## Why it is like this

`grew` tells the life of the project in its stops, or that of one part: when it came, when it began to talk to
something, when a circle closed. `changes` with `from` and `to` of two stops next to each other tells what that was, and
the commits between them mostly say why. Tell what came when, then what it explains. What the commits do not say is a
guess: call it one.

`show` with `past` brings the project as it was onto the user's map.
