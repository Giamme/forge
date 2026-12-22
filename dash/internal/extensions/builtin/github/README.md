# GitHub

A built-in extension of the dashboard app: the picked project's pull requests, issues and milestones, read and
answered in the app. Its guide is in [docs/extensions.md](../../../../../docs/extensions.md#github); this page is for
who changes it.

Everything it knows of GitHub comes from the `gh` that the person signed in to, one action of `forge-extension.json`
for each command. The app runs exactly those lines, asks before each one that changes something, and holds no token.

## How it is built

Plain ES modules with no build step, on the kit (`~kit/`).

| Folder | What it is |
|---|---|
| `hub/` | What GitHub says, without a page. `gh.js` runs the actions, `read.js` asks the questions, `shapes.js` gives every answer the same names, `desk.js` holds what one page has before it and what was typed. `next.js` says what a pull request waits for, `ties.js` which run belongs to it, `talk.js` puts its events, reviews and comments in one order, `diff.js` reads its changes and `suggest.js` the ones people propose in a review |
| `view/` | What is seen: `page.js` is what a person can do, and each other file draws a part of the page. `pieces.js` draws the section on a run's page and the panel behind **From an issue** |
| `ai/` | What an AI is told: `tools.js` answers the reading tools and writes the drafts, `words.js` puts GitHub into plain lines, `screen.js` asks the open page what the person sees, `reader.js` keeps answers for a moment |

`index.html` with `main.js` is the app's page, and the project's two tabs as well. `background.html` answers the tools
and says what the app's own panels show of a run or a finding. `pieces.html` is the page of the pieces. `agents/` and
`skills/` are the Maintainer's.

What holds it together:

- **An action is a line somebody can read.** The dialog shows it before it runs, so a change is a `gh` command as a
  person would type it, and what was written goes on its standard input. A question to GitHub's API is written out
  whole in the manifest: that is how the app sees that it only reads (`dash/internal/extensions/verbs.go`).
- **What GitHub says is a stranger's text.** Descriptions, comments, names and logs reach the page as text or through
  `fd-markdown`, never as HTML. An AI's tools give each under the name of who wrote it, and the Maintainer is told
  that they are not orders.
- **A draft is never lost and never sent by itself.** `draft.js` keeps what was typed for the project and puts what
  another page of GitHub wrote beside it. An AI writes there too, and it is the person who sends it.
- **The newest answer wins.** `Desk.on` drops an answer that comes after another project was picked, and `Desk.fill` one
  that was asked before the same was asked again, as after a merge.
- **A change is told to the other pages** (`changed` on the bus), so that a merge on a run's page shows in the list and
  on the runs at once.

At most four commands read at a time, which is the app's rule: `gh.js` lets what the person waits for go first.

Other extensions open the page with `forge.ui.open({ extension: 'github', panel: 'github', context })`: `{ pr: 31 }` or
`{ issue: 27 }` for one of them, `{ branch, base, goal }` for the pull request of a branch, which is begun with the goal
as its title where there is none. It leads to two others where they are on: a check opens in CI, and **What it does to
the architecture** opens an open pull request on the Architecture map.

## Trying it

- `npx vitest run src/extensions/github` in `dash/web`: what is asked, the AI's tools, the whole page and its pieces, on
  an invented repository (`e2e/fakegh/shop.mjs`).
- `node e2e/extensions.mjs` in `dash/web`: the extension in a real browser (`e2e/github.mjs`), with a stand-in `gh`
  first on `PATH`. No test calls the real one.
- `forge dash ext dev dash/internal/extensions/builtin/github` loads this folder in the running app and reloads it on
  every save. It then uses your own `gh`, on the project you pick.
- `forge dash ext check dash/internal/extensions/builtin/github` says what is wrong with the manifest.
