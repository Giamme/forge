---
name: forge-architecture
description: Read a project's architecture before changing its code, and see what a change does to it, from the map that the Forge dashboard app draws of any repository. Its parts and what uses what with file and line, its layers and rules, circles, and two versions compared. Work through Architecture's tools while the app is open, or on docs/architecture/map.json without it. Use when asked how a project is built, what a branch or a run does to its architecture, to describe its parts, set layers or rules or write a flow; and before and after a change that touches more than one part.
allowed-tools: [Read, Write, Edit, Grep, Glob, "Bash(forge dash ext tools*)", "Bash(forge dash ext call architecture__*)"]
---

# Forge architecture

The person sees the project as a map in **Architecture**, an app inside the Forge dashboard. It has two halves:

| What | Where it comes from |
|---|---|
| The parts, what uses what, circles, what two versions differ in | Read from the code each time, at any commit. Nobody writes it down |
| What parts are for, their names, layers, rules, flows, links that no import shows, notes on changes | `docs/architecture/map.json`, a file of the repository |

## Two ways to work

**With Architecture's tools, while the app is open.** Prefer them: they read the whole project in a second or two,
and what you write is one step on the person's map, in your name, that they can take back. Look for tools named
`architecture__…` among your own. With a shell instead:

```sh
forge dash ext tools                                      # what there is
forge dash ext call architecture__overview                # the project in words
forge dash ext call architecture__part path=services/api  # a call, its fields as FIELD=VALUE
forge dash ext call architecture__describe --fields - <<'JSON'   # or as JSON
{"parts": [{"path": "services/api", "about": "Everything the shop decides happens here."}]}
JSON
```

They work in the folder you are in, a git worktree too. Exit 1 says that the app is not open. If no
`architecture__…` tool is listed, Architecture is off: the person turns it on under Extensions in the app, and you
must not try to. Either way, go on without them.

**Without them**, read `docs/architecture/map.json` if it is there. It says what the parts are for and which layers
and rules hold; what uses what you find in the imports yourself.

## Before you change code

1. `architecture__overview`: the parts, the layers from the top, the rules. Put what you add where it belongs.
2. `architecture__part` for what you are about to change. "Used by" is what can break.
3. Before one part uses another that it did not use before, `architecture__links` says whether they are joined
   already, and in which direction. A link that goes up a layer or against a rule needs another way: move what both
   need down a layer, or hand it in from above.

## After it

`architecture__changes from=HEAD` tells what your change, not committed yet, does to the architecture;
`from=main` tells it for the whole branch. Mend what stands under "Look at these first" before you say that you are
done: a broken rule, a link against the layers, a new circle. If it has to stay, say so to the person, with the
reason. Do not change a rule to make it fit, and do not accept a finding in their name.

## When you are asked about the architecture

- **How is it built?** `overview`, then `part` and `links` for what the question is about. Give the place of what you
  claim, as `path:line`. `look` gives you a picture of the map: from a shell it prints where it put it, so open that
  file. `show` brings a part, a link or a change onto the person's own map.
- **What does this change do?** `changes` with a `run`, a `branch`, or `from` and `to`. Say what it means, not what is
  in the list: what it moves, whether that is good, the smallest mend for what is not. `explain` keeps that as a note
  over the change, in three to eight sentences.
- **What is wrong with it?** `health`: circles, broken rules, hidden links and more, each with what would mend it.
- **Say what the parts are for.** `undescribed` lists those without a word, with what their code says; `describe`
  writes many at once. One sentence for somebody who never opened the folder: what it does for the rest and where it
  ends. Not which files it has, and no "module responsible for".
- **Layers and rules.** Find them in the code before you write them. `set_layers` takes them from the top down and
  answers with each line that goes up: a few are mistakes, many mean that the layers are wrong. `set_rule` keeps
  something to one part (`only`, `to`) or two parts asunder (`from`, `never`), with a reason in `why`.
- **How does something go through it?** `set_flow`: five to ten steps from part to part, each with a sentence and the
  line that does it. The person plays it on the map.

`undo` takes back your own last steps. What the person wrote is theirs: change it only when they ask.

## The file

Paths are those of the repository. Everything but `forge_architecture` may be left out.

```json
{
  "forge_architecture": 1,
  "about": "What the project is, in two or three sentences.",
  "layers": [{ "id": "pages", "title": "Pages", "about": "What people see." }, { "id": "data", "title": "Data" }],
  "parts": {
    "services/api/src/db": { "title": "Database", "about": "One file for each table.", "layer": "data", "icon": "database" }
  },
  "rules": [
    { "id": "one-place-for-sql", "only": "services/api/src/db", "to": "system:postgres", "why": "One place knows the tables." },
    { "id": "pages-stay-out", "from": "apps", "never": "services", "why": "They go through the client." }
  ],
  "links": [{ "from": "services/api/src/queue", "to": "services/worker", "about": "Jobs, on a Redis stream." }],
  "flows": [{ "id": "an-order", "title": "An order is placed", "steps": [
    { "to": "apps/shop/src/checkout.tsx", "says": "The customer pays." },
    { "from": "apps/shop/src/checkout.tsx", "to": "services/api", "says": "The order goes out.", "where": "apps/shop/src/checkout.tsx:21" }
  ] }]
}
```

- `layers` go from the top down: each may use itself and those under it. A folder is in the layer that its entry in
  `parts` names, and all it holds with it.
- What is outside the project is `system:postgres` or `package:npm:zod`, as `to` or `never` of a rule.
- `notes` (by `from..to` of a comparison), `aliases` (short names of folders in imports), `hidden` (folders that are not
  the project's own work) and `accepted` (findings that may stay, with why) are written by the app. Leave them as they
  are.
- If the app is open, the map follows a change of the file by itself. When you move or rename a folder, move its path in
  this file too.
