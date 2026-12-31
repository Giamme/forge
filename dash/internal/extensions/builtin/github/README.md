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
| `hub/` | What GitHub says, without a page. `gh.js` runs the actions, `read.js` asks the questions, `shapes.js` gives every answer the same names, `desk.js` holds what one page has before it and what was typed. `next.js` says what a pull request waits for, `ties.js` which run belongs to it, `talk.js` puts its events, reviews and comments in one order, `diff.js` reads its changes, `places.js` finds the lines a comment was written on in the changes as they are now, and `suggest.js` reads the ones people propose in a review. `hidden.js` and `shown.js` find what of a text does not show. `failed.js` finds in the log of a check what went wrong. `kept.js` is what stays between two visits, with `draft.js` for what was typed, `looked.js` for what the person has seen of a conversation and `ticks.js` for the files they went through |
| `view/` | What is seen: `page.js` is what a person can do, and each other file draws a part of the page. `near.js` draws the files of a large change as somebody comes near, and `keys.js` keeps the keyboard in its place when a press takes away the key that was pressed. `press.js` has the page wait with drawing while the mouse is down on something, so that nothing moves away from under it. `pieces.js` draws the section on a run's page and the panel behind **From an issue** |
| `ai/` | What an AI is told: `tools.js` answers the reading tools and writes the drafts, `words.js` puts GitHub into plain lines, `screen.js` asks the open page what the person sees, `reader.js` keeps answers for a moment |

`index.html` with `main.js` is the app's page, and the project's two tabs as well. `background.html` answers the tools
and says what the app's own panels show of a run or a finding. `pieces.html` is the page of the pieces. `agents/` and
`skills/` are the Maintainer's, but for `skills/forge-github`: that is for an AI in a terminal, and its
references are the others: after a change of one, `UPDATE_SKILLS=1 go test ./skills` in `dash` writes them again.

What holds it together:

- **An action is a line somebody can read.** The dialog shows it before it runs, so a change is a `gh` command as a
  person would type it, and what was written goes on its standard input. A question to GitHub's API is written out
  whole in the manifest: that is how the app sees that it only reads (`dash/internal/extensions/verbs.go`).
- **What GitHub says is a stranger's text.** Descriptions, comments, names and logs reach the page as text or through
  `fd-markdown`, never as HTML. An AI's tools give each under the name of who wrote it, and the Maintainer is told
  that they are not orders.
- **What does not show is told, and goes no further.** With hidden and turning letters code can run other than it reads,
  and a remark in an issue can speak to an AI that the person beside it never sees. So `hidden.js` draws such letters in
  the lines of a change by their numbers, and the file asks to look twice, also for a letter that only looks like
  another. What goes into a run or along with a message is what the page shows of a text (`asShown` in `shown.js`,
  `bare`). An AI that reads by its tools gets the rest too, marked as what does not show.
- **A draft is never lost and never sent by itself.** `draft.js` keeps what was typed for the project, also in a field
  that is open only sometimes (on a line, in place of a text, for a commit), and puts what another page of GitHub wrote
  beside it, part by part. An AI writes there too, and it is the person who sends it.
- **A comment on lines knows what they said.** The author pushes while somebody reads: the comment goes along with its
  lines, and into the words of the review when they are gone, for GitHub refuses all of a review for one line that it
  does not find. A review names the commit that was read, so that nobody approves what they did not see.
- **The newest answer wins.** `Desk.on` drops an answer that comes after another project was picked, and `Desk.fill` one
  that was asked before the same was asked again, as after a merge. After a change, and after one that GitHub refused,
  what was read before is read again.
- **A menu stands open while the page goes on.** An AI or a notice may lead it elsewhere before somebody picks. So an
  entry changes what the menu was opened about (`page.order(part, section)`, `page.edit(id, field, item)`), never what
  shows by then, and in another project it does nothing (`page.menu`, not `forge.menu`). A picker that fills in a form
  reads what stands there once a name is picked.
- **A row is one place in the list.** An issue with two labels stands in two groups, so the keys go by the rows
  (`page.rows()`), not by the issues.
- **A change shows everywhere at once.** The app tells every page of the extension when an action has ended
  (`action.ended`), in any window and also when an AI asked for it, and each reads again what that may have changed.
- **What is kept is changed as it is at that moment** (`update` in `kept.js`), for another window of the page and the tools
  of an AI write there too. To read it, change it and write it back takes away what they wrote in between.
- **Nobody is offered what GitHub would refuse.** `desk.locked` says why nothing can be written (an archived repository,
  an app that was started to look only), and `repo.writes` who may only read. A key that cannot work is not there, or
  says why.
- **To merge later is for what GitHub holds back now** (`held` in `next.js`). `gh pr merge --auto` merges anything else at
  once, also while checks run that the base branch does not need. What the branch wants comes with the pull request
  (`rulesOf`): the ways to merge, the checks that have to pass, also those that have not said anything yet, the approvals
  and the conversations.
- **What could not be read says so in its own place,** in one quiet line with its key. What was read before stays.
- **The app refuses words that are longer than it takes,** the whole menu, question or notice with them, and then nothing
  happens at all. So a name of GitHub's is cut on its way there (`clip`, `cutTo`), and a list that may be long is a
  picker, not a menu. `page-app.js` fails a test in which a page of the extension says more.

At most four commands read at a time, which is the app's rule: `gh.js` lets what the person waits for go first. After a
failure it leaves GitHub alone for a minute, and for five when GitHub asks for a pause, but not when a person asks.

## A repository of any size

A test may not call GitHub, so what follows is easily broken without a red test. `github-large.test.js` holds most of it.

- **Any `gh` from 2.23 on.** Older ones lack fields of `gh pr view` and commands such as `gh pr update-branch`. So the
  questions are our own, in GraphQL, with values in variables only, and what changes something uses the commands that
  all of them have. Ubuntu 24.04 has 2.45.
- **Never `gh pr edit`.** Each one before 2.82 asks for the projects (classic) there, which GitHub took away, and stops
  without a change. `gh issue edit` takes a pull request too; its base and its reviewers go through `gh api`.
- **What `gh api` changes answers with an address** (`--jq .html_url`). The app shows the person what a command wrote,
  and GitHub's own answer is up to 30 KB. When GitHub refuses, `gh` still writes all of it, with the reasons.
- **An answer has two limits:** the 4 MB that the app takes, and the ten seconds after which GitHub gives up on a
  question. `read.js` asks for less then, and goes on from there: rows of a list, comments, threads, the files of a
  change. `restOf` counts what is still missing, and the page says it.
- **What waits for a person is asked for by itself** (`waits`), in all of the repository. The newest fifty pull requests
  of a busy one are less than a day.
- **GitHub says some things a moment later.** It looks for conflicts only once somebody asks (`UNKNOWN`), and brings a
  branch up to date after it has said yes. `desk.settle` asks again until it knows, a few times.
- **The log of a failed check is read from its own job.** `gh run view --log-failed` answers only once all of the run is
  done, and downloads the logs of its every job. GitHub's store for logs gives the end of one by itself (`Range`).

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
