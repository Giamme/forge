---
name: map
description: How a project's architecture map is read and written with its tools. Which tool answers what, how to describe parts so that the words help, flows and tours, links the code does not show, and what to do when the map is wrong. Use before describing a project, showing somebody around in it, or writing on its map.
---

# Working on the map

The map is made anew from the code, for any version of the project. Folders are parts. What one file uses of
another is a link, and what one folder uses of another is all the links between their files. Tests are left out.

| To know | Ask |
|---|---|
| What the project is made of | `overview`, with `path` for one folder |
| All about one part, or one function | `part` |
| Why two parts are joined, or how one comes to the other | `links` |
| Where something is defined, answered or stored | `find` |
| What happens from a place on | `follow` |
| Who feels a change, and which tests notice | `reach` |
| How the project came to be as it is | `grew` |
| What the user means by "this" | `selection` |
| What a run, a branch or a commit changes | `changes` |
| What is worth mending | `health` |
| Which lines the tests ran | `coverage` |
| What the project is to do, and which code answers to it | `specs` |
| What to know before changing a place, in one answer | `brief` |
| Whether a change keeps to the architecture | `check` |
| Which repositories work together | `system` |
| What it looks like | `look` |

A part goes by its path, or by its name on the map. Take the path where two parts share a name. A function, a class
or a type is `path#name`, a method `path#Class.name`.

## Several repositories

A system is several repositories on one map, whose top folders they are. With `system: true` nearly every tool answers for
all of them, and a path begins with the repository: `shop-api/src/orders.ts`. Ask so when a change touches an address, a
message or a package that another repository uses. `health` with it tells the calls that no repository answers.
`set_system` makes one: ask the user which repositories belong to it, and in which one it is to be written.

## Requirements and their code

Where the project has an `openspec` folder, `specs` with a `path` tells what a place has to do. If nothing joins a
requirement with code, find the code, make sure of it, and `link_spec` them. Better still is a test that names the
scenario by its code, `SHOP-ORD-001`: that needs no link, and it proves something.

## Describe a project for the first time

1. `overview`, and the README if there is one. Know in two sentences what the product does, and for whom.
2. `undescribed` lists the parts nobody described, with what their code says of them. Most can be told from that.
   Where the names don't make it plain, open one file: the one that others ask for most.
3. `describe` them in one call: `about` for the whole project, then the parts from the top down. A file needs
   words only where its name misleads.
4. `look`, as somebody who is new here. Does each name say what is in it? Do two parts sound alike?

## A good description

One sentence, two at most, for somebody who never opened the folder. It says what the part does for the rest, and
where it ends.

- Good: "Takes the money, and is the only one that knows who carries it." "Every call of the API, with its types.
  The pages reach the services by nothing else."
- Bad: "Contains payment-related functionality and utilities." "Handles orders, including cart.ts and refund.ts."

Say what it decides, keeps or promises. Leave out what the map shows by itself: how many files it has, which
ones, what it uses. Leave out "module for", "responsible for", "various" and "helpers". Write in the language of
the project's own documents.

`title` is for a folder whose name does not say what people call it: `pkg/authn` is "Logging in". Leave it out
where the name is good. `icon` lets one find a part at a glance. Give one to the parts at the top: `database` to
what stores, `globe` to what people see, `terminal` to what is run by hand.

## Flows

A flow tells how one thing goes through the project, from what sets it off to what is there at its end. Write one
for what the product is for: a login, an order, a run.

- Follow the code, not your idea of it. `follow` tells the way as the code takes it, and `set_flow` with `way` keeps
  it as it is. That is a beginning: the order and the lines are right, but it has more steps than one can keep in
  mind, and says little of what happens. So write it with `steps` of your own.
- Five to ten steps. Each goes from what acts to the next, a part or a function, with a sentence on what happens, and
  `where` names the line that does it.
- Say what moves: "The order is written down, not paid yet", not "Calls insertOrder".
- What begins with a person or a clock has no `from`.
- The answer names the steps whose ends nothing in the code joins. Look at those again: either a part in between
  is missing, or it is a link that the code does not show.

## A tour

Who is new in a project is best shown around: a flow that goes from part to part, which they play on the map at their
own pace.

- Five to eight stops, each with `to` only: a part, or a function where a few lines of code say more than a folder.
- Begin where people or programs come in, go on to where things are decided, and end where they are kept.
- `says` has two short sentences: what this is for, and the one thing to know there that its name does not tell.
- Call it "A tour of" the project, and `show` it at its first step.

## Links the code does not show

One part puts a job on a queue and another takes it off; a webhook calls back; two programs write one table. No
import says so. `health` finds such pairs when their files keep changing together (kind `together`). Make sure of
it in the code, then `add_link` with how the one reaches the other.

## When the map is wrong

- **Imports lead nowhere** (`health` with kind `lost`): the project gives a folder a short name in its code. Find
  where, and tell it with `set_scan` and `aliases`.
- **Folders that are not the project's own work**: generated and copied code buries the rest. `set_scan` with
  `hide` takes it off.
- **Two parts share a name**: give one of them a `title`.

Every write is a step in your name. `undo` takes back your own last ones, never the user's.
