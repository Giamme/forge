---
name: forge-architecture
description: Read a project's architecture before changing its code, and see what a change does to it, from the map that the Forge dashboard app draws of any repository. Its parts and what uses what with file and line, what the code does from an address or a function on, who feels a change and which tests would notice, its layers and rules, circles, two versions compared, and how it grew. Work through Architecture's tools while the app is open, or on docs/architecture/map.json without it. Use when asked how a project is built or how something in it works, what a branch or a run does to its architecture, what is safe to change, to describe its parts, set layers or rules, or write a flow or a tour; and before and after a change that touches more than one part.
allowed-tools: [Read, Write, Edit, Grep, Glob, "Bash(forge dash ext tools*)", "Bash(forge dash ext call architecture__*)"]
---

# Forge architecture

The person sees the project as a map in **Architecture**, an app inside the Forge dashboard. It has two halves:

| What | Where it comes from |
|---|---|
| The parts, their functions, what uses what, circles, what two versions differ in | Read from the code each time, at any commit. Nobody writes it down |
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

1. `architecture__brief` with `of`, the files or functions (`path#name`) you are about to touch, up to ten at once. One
   answer has the layer and the rules that bind them, who uses them and on which line, the pages and addresses that feel a
   change, the tests that would notice, the lines no test runs, the requirements they answer to, and what usually
   changes with them. A file you are about to write is told by its folder.
2. `architecture__overview` when you don't know the project yet: the parts, the layers from the top, the rules.
3. When the change is large, or there is something to decide, show it first: `architecture__present` puts the design on the
   person's map as a `plan`, with your questions, and `architecture__answers` has what they said.
   `architecture__check` with the `plan` says before a line is written whether it breaks a rule.
4. Before one part uses another that it did not use before, `architecture__links` says whether they are joined
   already, and in which direction. A link that goes up a layer or against a rule needs another way: move what both
   need down a layer, or hand it in from above.

## After it

`architecture__check` answers PASS or FAIL for what is not committed yet, or else for the branch. Run it before you say
that you are done. FAIL names each broken rule, new circle or unanswered call with its lines: mend them. What stands under
"Look at these" does not fail it: changed lines no test ran, requirements whose code changed. Go through them all the same.

`architecture__changes from=HEAD` tells what your change, not committed yet, does to the architecture;
`from=main` tells it for the whole branch. Mend what stands under "Look at these first" before you say that you are
done: a broken rule, a link against the layers, a new circle. If it has to stay, say so to the person, with the
reason. Do not change a rule to make it fit, and do not accept a finding in their name.

`architecture__reach` with the same names the tests that would notice, so run those first, and what you changed that
no test comes to: write one, or say that there is none.

## When you are asked about the architecture

- **How is it built?** `overview`, then `part` and `links` for what the question is about. Give the place of what you
  claim, as `path:line`. `look` gives you a picture of the map: from a shell it prints where it put it, so open that
  file. `show` brings a part, a link or a change onto the person's own map.
- **How does something work?** `follow` with an address, a page, a command or a function tells what happens from there
  on, each step with its line. It reads the text of the code and runs nothing, so open the file where a way ends early.
- **What breaks if this changes?** `reach` with `of`. Name who feels it by what people do with it.
- **Why is it like this?** `grew`: when a part came, when a circle closed, and at which commit.
- **What does this change do?** `changes` with a `run`, a `branch`, or `from` and `to`. Say what it means, not what is
  in the list: what it moves, whether that is good, the smallest mend for what is not. `explain` keeps that as a note
  over the change, in three to eight sentences.
- **Does it touch another repository?** Nearly every tool takes `system=true` where several repositories are on one map:
  `reach`, `changes` and `check` then tell who calls an address from outside, and which call has no answer.
- **What do the tests cover?** `coverage`, by the reports the project's own test tools left, of a folder, a file, or the
  lines of a change. It says so where a report is older than the file.
- **What is it to do?** `specs`: the requirements and proposals of an OpenSpec folder, with the code and tests that answer to
  each. `link_spec` joins a requirement with its code where nothing says it.
- **What is wrong with it?** `health`: circles, broken rules, hidden links and more, each with what would mend it.
- **Say what the parts are for.** `undescribed` lists those without a word, with what their code says; `describe`
  writes many at once. One sentence for somebody who never opened the folder: what it does for the rest and where it
  ends. Not which files it has, and no "module responsible for".
- **Layers and rules.** Find them in the code before you write them. `set_layers` takes them from the top down and
  answers with each line that goes up: a few are mistakes, many mean that the layers are wrong. `set_rule` keeps
  something to one part (`only`, `to`) or two parts asunder (`from`, `never`), with a reason in `why`.
- **Write down how something goes through it.** `follow` first, then `set_flow`: five to ten steps from part to part,
  each with a sentence and the line that does it. The person plays it on the map. A tour for somebody who is new is a
  flow too, whose steps have `to` only.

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
