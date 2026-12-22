---
name: layers
description: How to find the layers of a project in its code, set them with the rules that keep them, and cut the circles that stand in the way. Use when asked for layers, boundaries or rules, or how to untangle parts that need each other.
---

# Layers, rules and circles

## Find the layers

Either the layers are in the code already, or they are a wish. So look for them before you write them.

1. `overview` with `depth` 2 or 3, and `look`. The map stands what uses above what is used, so its rows come close
   to the layers.
2. Ask of each part who in the project would miss it, and what it could not do without. What nobody inside uses is
   at the top: pages, commands, jobs. What uses nothing is at the bottom: storage, shared types.
3. Take three to six layers. Call each what it is in this project, "Pages", "Rules of the shop", "Storage", and not
   what a textbook calls it. `about` says what belongs in it.
4. `set_layers` with the parts of each, by the highest folder that fits. A part of that folder that belongs
   elsewhere goes there by its own path. The answer lists each line of code that goes up.

**Read those lines.** A few, in one or two places: the layers are right and these are the mistakes. Many between
the same two layers: those two are the wrong way round, or they are one. Many everywhere: the project has no such
layers, and it helps more to say so than to draw them.

Then `look` with `layers`. A row with one small part in it, and a part that everything goes past, want another
thought. Not everything needs a layer: scripts and tools may stay out.

## Rules

Layers say what must not go up. A rule says one thing more, with its reason.

- `only` and `to`: one part keeps something to itself, such as "Only Storage uses PostgreSQL" or "Only Payments
  uses Stripe". The best rules are of this kind, since they keep a change in one place.
- `from` and `never`: two parts stay apart although their layers would let them meet, such as "Pages never use the
  services", when there is a client in between.

Make a rule of what the code keeps to already, or of what the user decided. `why` is for the person who will break
it one day. Three to six rules are read, twenty are not. A rule that is broken on the day it is made comes with how
that will be mended.

## Cut a circle

Parts in a circle can only be understood, tested and changed together.

1. `health` with kind `cycle`, then `links` between its parts. The link with the fewest lines is mostly the one
   that should not be there.
2. See what it fetches on those lines, and take the smallest mend that fits:
   - A type or a constant: it moves to the part it is about, or a layer down.
   - A helper: it belongs to neither. Give it a part of its own under both.
   - A call back up: the lower part takes a function, or says that something happened, and the upper one acts.
   - The two always change together: they are one part. Put them together.
3. Say which lines go where, and what the map looks like then. The key **Mend it with a run** beside the finding
   hands it to a run.

If the user agrees, make the rule that keeps it open.
