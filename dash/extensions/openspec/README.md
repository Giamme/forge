# OpenSpec

An extension of forge's dashboard app for projects that use [OpenSpec](https://openspec.dev). Such a project keeps what it
does as specs in `openspec/`, and every change to it as a folder beside them: why, what will be true afterwards, and the
tasks. This page writes one with you, takes what you have to say about it, shows them all, says where each stands, has forge
build one, and puts it into the specs once its work is in your branch.

- **It reads the files itself.** You see the changes of a project also where the `openspec` command is not installed, and as
  soon as somebody writes a line of one.
- **It writes nothing by itself.** A change is written when you ask for it, and you can take back each step. A run starts
  from forge's own New run, after you read its goal. Archiving is OpenSpec's own command, `openspec archive`, and the app
  shows you the exact line before it runs. What was written is yours to commit.
- **No model says where a change stands.** That comes from its files, from forge's runs and from git. A model works only for
  the Writer, and for it only when you send a message.

```bash
forge dash ext add openspec      # from the index, or from a clone: forge dash ext add dash/extensions/openspec
```

## The way of a change

**Write, Check, Build, Take in, Archive**: the page shows at which of these a change is, and one key does what comes next.

| Where it stands | What the key does |
|---|---|
| Being written | **Go on with the Writer** opens the chat with the words for it, or **Answer it** where it asks you something |
| To mend | **Have it mended**: OpenSpec would refuse the change as it is, and the page says why |
| Commented | **Send 2 to the Writer**: it answers each of your comments |
| Answered | **It is ready**, once you read the answers and have nothing more to say |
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

## Writing one

**New change** takes what should be different, and why, in your words. The **Writer**, an agent in the chat beside the page,
reads your specs and the code, and writes the change while you look on: each file and each requirement is there the moment
it is written.

- **It asks what only you can decide.** The question stands in the change where the answer matters, and in the chat with
  answers to press. You can also say something else, or close the question.
- **Each thing that it writes is one step.** Undo and Redo over the change take it back and do it again, and what you wrote
  in your editor in between stays.
- **Each change has a talk of its own.** The chat turns to it when you open the change, so two can be written at once. Any
  other talk is a press away. You can ask for a new change in the chat too, whatever is open: it comes onto the page as soon
  as the Writer begins it.
- **It writes into open changes and nowhere else.** The specs, the archive and the code it only reads. How a file is written
  it learns from OpenSpec and from what your `config.yaml` says: your own rules and your own way of working count.

Each agent that forge knows can be the Writer, except Antigravity, which takes no tools for a single chat.

Or write it yourself: **Start empty** makes the folder with a proposal to fill in. You go on by hand on the page, or in your
editor, and the page shows what you save there.

## Saying what should be different

Mark words in a change, with the mouse or with M and the arrows, and write what should be different. Your comments stand at
their words, and in the list **Comments** beside the page.

- **Send them together.** The Writer goes through them, changes the files, and answers each one under it: what is different
  now, or why it stays as it was. Say more under any of them, and it goes on from there.
- **Since your comments** shows only what is different since you sent them, word by word: requirements, proposal, design and
  tasks.
- **You say when one is done.** An agent can answer a comment, and never close it.
- **They are kept in the folder of the change**, in `comments.json`. Once that is pushed, others see them too, and they go into
  the archive with the change. OpenSpec takes no notice of that file.
- **They find their words again** after the text changed, or say that those are not there any more.

**Copy** has all of them for an agent elsewhere. It answers with the tools below, or in `comments.json`.

## By hand

The pencil at a requirement, or E, makes fields of it: its name, what it says, and each scenario with its steps. The
proposal, the design and the tasks open as text, where you were reading them.

- **Only what you changed is written.** Each other line of the file stays as it is, and one press takes a save back.
- **What you typed is kept** until you save it or let go of it, also when you close the app. A ring at the tab says so.
- **Somebody else may write in the same file meanwhile**, an agent or your editor. Saving keeps both. Where you both changed
  the same words, the page shows you theirs before you save.
- **The file, beside this** shows the file as it becomes, with each letter that you type.
- **Add a requirement** starts a new one, in a spec that is there or in a new one, or takes one from a spec to change it or
  to let it go.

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
| M | mark words, and write a comment on them |
| E | change the requirement or the file before you by hand |
| C | what changes, or as it will read |
| W | a new change |
| B | what is next for it: go on with it, build it, take it in, archive it |
| Ctrl Z | take back what was written in it last, and with Shift do it again |
| O | open its run |
| ? | all keys |

## Your AI

An agent in a terminal writes changes as files, with OpenSpec's own commands or without them, and the page shows them while
it does. Eleven tools are there for it too:

| | |
|---|---|
| `openspec__changes`, `openspec__change` | all of them with where each stands, and one with what OpenSpec would say against it |
| `openspec__run` | what a run did of its change |
| `openspec__selection`, `openspec__show` | what you have before you, and bringing something there |
| `openspec__rules` | how a file of a change is written in this project |
| `openspec__write`, `openspec__requirement` | a file, or one requirement, as a step that you can take back |
| `openspec__check` | what OpenSpec says of it, and what is still to come |
| `openspec__comments`, `openspec__answer` | what you said about a change, and the answer under one of them |

For an AI in a terminal it brings a skill, [`forge-openspec`](skills/forge-openspec/SKILL.md), which tells it how to work
with them: the card that turns OpenSpec on offers it.

## What it runs

`git`, which only reads: what is committed, which branches forge's runs have, and which tests are there. And `openspec`, to
check a change that you open or that is being written, to say how its files are written, and when you archive one. OpenSpec's
makers count how often their command runs. Say no to that with `OPENSPEC_TELEMETRY=0` or `DO_NOT_TRACK=1`, which the app
passes on, or in OpenSpec's own settings.

It knows OpenSpec 2.5 and the folders of a project's own way of working (`openspec/schemas/`).

## What it does not do

- It keeps no list of its own. Delete a folder in `openspec/changes/`, and the change is gone from the page.
- It reads `openspec/` in the folder of the project, not in a repository beside it that OpenSpec calls a store.
- A change that somebody archives by hand, with no command, shows in the archive, and its specs stay as they were.
