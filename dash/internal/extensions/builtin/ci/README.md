# CI

A built-in extension of the dashboard app: the picked project's GitHub Actions. It says which branches pass, reads the
log of what failed, says why it failed and since when, and runs, cancels, starts and approves what is to run. Its guide
is in [docs/extensions.md](../../../../../docs/extensions.md#ci); this page is for who changes it.

Everything it knows of GitHub comes from the `gh` that the person signed in to, one action of `forge-extension.json`
for each command. The app runs exactly those lines, asks before each one that changes something, and holds no token.

## How it is built

Plain ES modules with no build step, on the kit (`~kit/`).

| Folder | What it is |
|---|---|
| `hub/` | What GitHub says and what it means, without a page. `gh.js` runs the actions, `read.js` asks the questions, `shapes.js` gives every answer the same names, `desk.js` holds what one page has before it. `log.js` cuts a job's log into its steps, `why.js` reads in it why the job failed, `past.js` says since when and how a workflow goes as a rule, `yaml.js` with `flows.js` read a workflow's file and find the mistakes in it, `heads.js` knows the branches, `parts.js` puts together a log that comes in parts, `goals.js` puts a failure into words for a chat, a run or a message, `marks.js` says how the checks of a run stand, and `bell.js` what the person is told of |
| `view/` | What is seen: `page.js` is what a person can do, and each other file draws a part of the page. `log.js` is the log itself, `<ci-log>`, and `start.js` the form that starts a workflow. `keys.js` keeps the keyboard in its place when a press takes away the key that was pressed. `press.js` has the page wait with drawing while the mouse is down on something, so that nothing moves away from under it. `pieces.js` draws the sections on a run and on a project, and the panel behind **From a failed check** |
| `ai/` | What an AI is told: `tools.js` answers the tools, `words.js` puts runs and logs into plain lines, `screen.js` asks the open page what the person sees and shows them something, `reader.js` keeps answers for a moment |

`index.html` with `main.js` is the app's page, the tab on a run's page and the project's tab. `background.html` answers
the tools, says what the app's own panels show of a run, and has the bell tell of runs that ended. `pieces.html` is the
page of the pieces. `agents/` and `skills/` are the Mechanic's, but for `skills/forge-ci`: that is for an AI in a terminal,
and its references are the others: after a change of one, `UPDATE_SKILLS=1 go test ./skills` in `dash` writes them again.

What holds it together:

- **An action is a line somebody can read.** The dialog shows it before it runs, so a change is a `gh` command as a
  person would type it, and what was filled in goes on its standard input.
- **A log is a stranger's text.** It reaches the page as text with its colours, never as HTML, and the Mechanic is told
  that it is not orders. Letters that do not show stay behind when lines of it go into a run or a message, and an AI
  gets their numbers instead (`hidden.js`). Only the lines in sight are drawn, however long it is.
- **Why something failed is read, not guessed.** `why.js` knows how the usual test tools, compilers and linters write a
  failure. Where it knows none, it takes the lines that GitHub marks as errors. No model is asked: that is what
  **Ask why** and the tools are for.
- **Jobs that failed of the same count once.** The same test on three systems is one reason with three names, on the
  page, in the goal of a run and for an AI.
- **The newest run of a workflow counts,** for the commit a branch is at. `past.js` has the rules, and everything that
  shows a lamp goes by them.
- **The newest answer wins.** `Desk.on` drops an answer that comes after another project was picked, and `Desk.ask` one
  that was asked before the same was asked again.
- **A menu stands open while the page goes on.** An AI or a notice may lead it elsewhere before somebody picks. So an
  entry is about the run, the job or the branch that the menu was opened for (`page.attempt(run, n)`), never about what
  shows by then, and in another project it does nothing (`page.menu`, not `forge.menu`).
- **A change shows everywhere at once.** The app tells every page of the extension when an action has ended
  (`action.ended`), in any window and also when an AI asked for it, and each reads again what that may have changed.
- **What is kept is changed as it is at that moment** (`update` in `kept.js`), for another window of the page and the tools
  of an AI write there too. To read it, change it and write it back takes away what they wrote in between.
- **Nobody is offered what GitHub would refuse.** `desk.may` says whether the person can run, stop and start things, and
  `desk.bound` why not. A key that cannot work is not there, or says why.
- **What could not be read says so in its own place,** in one quiet line with its key. What was read before stays.
- **The app refuses words that are longer than it takes,** the whole menu, question or notice with them, and then nothing
  happens at all. So a name of GitHub's is cut on its way there (`clip`). `page-app.js` fails a test in which a page of
  the extension says more.

GitHub gives the log of a job only once the job has ended. Until then `read.js` asks for each step that has ended on
its own, and checks by its times that what it got is that step.

At most four commands read at a time, which is the app's rule: `gh.js` lets what the person waits for go first. After a
failure it leaves GitHub alone for a minute, and for five when GitHub asks for a pause, but not when a person asks.

## A repository of any size

A test may not call GitHub, so what follows is easily broken without a red test. `ci-large.test.js` holds most of it.

- **GitHub lists the newest hundred runs of all,** and in a busy repository that is an hour. The main branch is judged by
  its own runs, which are read for themselves (`runs-branch`), and is not called well before they were. What waits or
  still runs is asked for by its state, as it may be days old.
- **Since when something fails** can lie further back than any list. `past.js` says so (`before`), and `read.js` asks for
  what the workflow ran on that branch before a time (`runs-before`).
- **Branches come by their names, a hundred at once.** `heads.js` looks up those that runs name, and finds the others when
  somebody looks for them. One that is not among those that were read is not called deleted.
- **A log may be larger than the 4 MB that the app takes of an answer.** GitHub's store for logs gives any bytes of one
  (`Range`): up to 16 MB it is put together whole, and past that there is a hole in the middle that reads on.
- **A log has a terminal's codes in it,** for its colours. `gh api` refuses to print them since 2.97 unless it is told that
  they may come, which the app does (`runRead` in `act.go`). `gh run view` writes them in letters since 2.92, and
  `parts.js` reads them back.
- **A matrix has up to 256 jobs.** Those of one kind stand in a line that opens, with the ones that failed in it.
- **A run that could not start has no job and no log.** `flows.js` reads its file and names the line that is wrong.

## A test tool that it does not know yet

Add a reader to `why.js`. It takes the lines of the step that failed and answers what it found in them: a title, what
was said, the file and line it names, and which lines show it. Then add a few lines of that tool, as it writes them, to
`dash/web/src/extensions/ci-hub.test.js`.

## Trying it

- `npx vitest run src/extensions/ci` in `dash/web`: what is asked, logs and reasons, the AI's tools, the bell, the whole
  page and its pieces, on an invented repository (`e2e/fakegh/jobs.mjs`).
- `node e2e/extensions.mjs` in `dash/web`: the extension in a real browser (`e2e/ci.mjs`), with a stand-in `gh` first on
  `PATH`. No test calls the real one.
- `forge dash ext dev dash/internal/extensions/builtin/ci` loads this folder in the running app and reloads it on every
  save. It then uses your own `gh`, on the project you pick.
- `forge dash ext check dash/internal/extensions/builtin/ci` says what is wrong with the manifest.
