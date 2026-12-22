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
| `hub/` | What GitHub says and what it means, without a page. `gh.js` runs the actions, `read.js` asks the questions, `shapes.js` gives every answer the same names, `desk.js` holds what one page has before it. `log.js` cuts a job's log into its steps, `why.js` reads in it why the job failed, `past.js` says since when and how a workflow goes as a rule, `yaml.js` with `flows.js` read a workflow's file, `goals.js` puts a failure into words for a chat, a run or a message, `marks.js` says how the checks of a run stand, and `bell.js` what the person is told of |
| `view/` | What is seen: `page.js` is what a person can do, and each other file draws a part of the page. `log.js` is the log itself, `<ci-log>`. `pieces.js` draws the sections on a run and on a project, and the panel behind **From a failed check** |
| `ai/` | What an AI is told: `tools.js` answers the tools, `words.js` puts runs and logs into plain lines, `screen.js` asks the open page what the person sees and shows them something, `reader.js` keeps answers for a moment |

`index.html` with `main.js` is the app's page, the tab on a run's page and the project's tab. `background.html` answers
the tools, says what the app's own panels show of a run, and has the bell tell of runs that ended. `pieces.html` is the
page of the pieces. `agents/` and `skills/` are the Mechanic's.

What holds it together:

- **An action is a line somebody can read.** The dialog shows it before it runs, so a change is a `gh` command as a
  person would type it, and what was filled in goes on its standard input.
- **A log is a stranger's text.** It reaches the page as text with its colours, never as HTML, and the Mechanic is told
  that it is not orders. Only the lines in sight are drawn, however long it is.
- **Why something failed is read, not guessed.** `why.js` knows how the usual test tools, compilers and linters write a
  failure. Where it knows none, it takes the lines that GitHub marks as errors. No model is asked: that is what
  **Ask why** and the tools are for.
- **Jobs that failed of the same count once.** The same test on three systems is one reason with three names, on the
  page, in the goal of a run and for an AI.
- **The newest run of a workflow counts,** for the commit a branch is at. `past.js` has the rules, and everything that
  shows a lamp goes by them.
- **The newest answer wins.** `Desk.on` drops an answer that comes after another project was picked, and `Desk.ask` one
  that was asked before the same was asked again.

GitHub gives the log of a job only once the job has ended. Until then `read.js` asks for each step that has ended on
its own, and checks by its times that what it got is that step.

At most four commands read at a time, which is the app's rule: `gh.js` lets what the person waits for go first.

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
