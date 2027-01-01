# The app's extensions

The dashboard app (`forge dash`) has extensions: Design draws screens on a board, Architecture maps the code, GitHub and CI
show what is on GitHub, SVG Studio draws icons, and the user can add more. Each has a page where the user sees what comes
of it, and a skill and tools for you. Some work is better settled there before a run is planned: a drawing of a screen costs
less to change than a run that built it.

## Which there are

```bash
forge dash ext list --for-planning          # in the project; --json for a program
```

It says of each in a line what it is for and when to use it, the ones that are not turned on too, whether the app is open or
not. It starts nothing. When `forge dash` says that the app is not installed, there are none: go on without.

Run it once, before you plan, when the goal has one of these. For anything else there is no need to:

- screens or a flow that nobody has drawn yet, or a look that the user is not sure of
- icons, a logo or an illustration
- a change whose reach you cannot tell, or a question of where the boundaries between parts should be
- a failing check, an issue or a pull request that the work begins with

## Suggest, never switch

- Say in one sentence what the extension would do and why before the run, and ask. Offer one, once: when the user says no or
  goes on without it, leave it for the rest of the conversation.
- When they say yes, work with its skill, which the list names. Its tools (`forge dash ext tools`, `forge dash ext call`) need
  the app open, which `forge dash open` does; the skill says what works without.
- The user can also do it in the app: a chat on Home takes an extension in with one key, and comes back with the goal.
- One that is not turned on is the user's to turn on, in the app under Extensions. Never do that for them.
- Small questions need no suggestion. What a change would reach, why a check failed or whether an issue is there already you can
  ask its tools yourself, as long as you only read.

## What goes into the plan

Name in the goal what came of it, by its path: `design/boards/checkout`, `docs/architecture/map.json`, the number of the issue.
Each task works in a worktree of its own, made from a commit, and sees nothing else. A board, a map or another file of an
extension that the goal or a task names is committed as the run starts, by itself, when a task of the plan works with an
extension; the approval table says which. Without one, commit it before.

## Inside a run

A task can work with an extension itself: one that draws an icon, or builds a screen from a board that is there. Its
implementer gets the extension's skill, and its tools while the app is open; the reviewer is told which files to compare with.
Most tasks need none.

- `forge run plan` and `auto` ask the app by themselves, and the planner names the extensions in a task's `extensions`.
- In a plan that you write, put the ids into `tasks/<id>/extensions`, one on a line, four at most. `plan` checks them and
  refuses one that is not on.
- `forge control extensions <plan> <task> +ID -ID` gives a task one or takes one away, until the task has started and for its
  next attempt after that. `forge run show <plan>` lists what the plan can use.
- `FORGE_EXTENSIONS=off` leaves extensions out of a run.
