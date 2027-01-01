# OpenSpec

An extension of forge's dashboard app for projects that use [OpenSpec](https://openspec.dev). Such a project keeps what it
does as specs in `openspec/`, and every change to it as a folder beside them: why, what will be true afterwards, and the
tasks. This page shows them, says where each change stands, has forge build one, and puts it into the specs once its work is
in your branch.

- **It reads the files itself.** You see the changes of a project also where the `openspec` command is not installed, and as
  soon as somebody writes a line of one.
- **It writes nothing by itself.** A run starts from forge's own New run, after you read its goal. Archiving is OpenSpec's
  own command, `openspec archive`, and the app shows you the exact line before it runs. What it wrote is yours to commit.
- **It asks no model.** Where a change stands comes from its files, from forge's runs and from git.

```bash
forge dash ext add openspec      # from the index, or from a clone: forge dash ext add dash/extensions/openspec
```

## The way of a change

**Write, Check, Build, Take in, Archive**: the page shows at which of these a change is, and one key does what comes next.

| Where it stands | What the key does |
|---|---|
| Being written | nothing yet: the page says what is still to come, or what OpenSpec would refuse |
| Ready to build | **Build it** opens New run with the goal written from the change |
| Being built | **Open its run** |
| Built | **Take it in** opens the run, where you read what it did and take it into your branch |
| In your branch | **Archive it** has OpenSpec write its requirements into the specs |

**What changes** shows each requirement with the words that are new and those that go, and **As it will read** shows it
without any marks. Beside it stand the run, other open changes that touch the same requirement, the files of the code that
it speaks of, what OpenSpec says of it, and whether its files are committed.

**A run belongs to a change** when its goal names `openspec/changes/<name>`, as **Build it** writes it, or the change itself,
as in `/opsx:apply add-discount-codes`. So a run that an agent started from a terminal counts too.

**Which scenario has a test** is told by name: the page looks for tests that are called as the scenario is, on the branch of
the run or in your files. It does not know whether a single one passes. The run's own checks say that for all of them
together, and stand beside it.

## In the rest of the app

- The page of a run has a tab **OpenSpec** with the scenarios and their tests, and the tasks that are ticked. A key
  **Its change** leads from the run to the change.
- The page of a project has a section with its open changes, and a tab **Changes**.
- **From a change or a requirement**, over any message, puts one or several of them into it, with the path of each.
- The bell tells you once that a change can be archived. Turn that off in the settings of the extension.
- With the Architecture map, a change leads to the files that it speaks of, and a spec to the map of all specs.

| | |
|---|---|
| 1 2 3 | changes, specs, the archive |
| / | find one by its name, or by a requirement or a scenario in it |
| J K | the next one, the one before |
| [ ] | the tab before, the next tab |
| N P | the next requirement, the one before |
| C | what changes, or as it will read |
| B | what is next for it: build it, take it in, archive it |
| O | open its run |
| ? | all keys |

## Your AI

An agent in a terminal writes changes as files, with OpenSpec's own commands or without them, and the page shows them while
it does. Five tools tell it what no file says: `openspec__changes` lists them with where each stands, `openspec__change` has
one with what OpenSpec would say against it, `openspec__run` says what a run did of its change, `openspec__selection` what you
have before you, and `openspec__show` brings something there. None of them changes anything.

For an AI in a terminal it brings a skill, [`forge-openspec`](skills/forge-openspec/SKILL.md), which tells it how to work
with them: the card that turns OpenSpec on offers it.

## What it runs

`git`, which only reads: what is committed, which branches forge's runs have, and which tests are there. And `openspec`, when
you open a change, to check it, and when you archive one. OpenSpec's makers count how often their command runs. Say no to that
with `OPENSPEC_TELEMETRY=0` or `DO_NOT_TRACK=1`, which the app passes on, or in OpenSpec's own settings.

It knows OpenSpec 2.5 and the folders of a project's own way of working (`openspec/schemas/`).

## What it does not do

- It keeps no list of its own. Delete a folder in `openspec/changes/`, and the change is gone from the page.
- It reads `openspec/` in the folder of the project, not in a repository beside it that OpenSpec calls a store.
- A change that somebody archives by hand, with no command, shows in the archive, and its specs stay as they were.
