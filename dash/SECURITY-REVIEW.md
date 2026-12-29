# Security review of the dashboard app

The review that issue #348 asks for, done on 2026-12-17 on the `dashboard` branch (PR #354), before
the app's first release. It covers `dash/` and the parts of forge-ui that the app runs as its data
server. Each check below says what was looked at and which tests hold it. Each finding is either
fixed, with a test, or filed as an issue.

## What is at stake

The app is a local web server that runs commands and opens terminals for the user. Anyone holding its
token can open a terminal and run any program as that user. So the token is worth as much as the
user's own shell, and the review asks one question throughout: can anything other than the user's
own browser tab get the token, or get the app to act without it?

## Threat model

| Who | What they can do | Out of scope |
|---|---|---|
| **Pages in the user's browser**: another site, or a page served by another local server | Send requests to `127.0.0.1` (CSRF), get every cookie that any server on `127.0.0.1` has set in that browser, make their own domain resolve to `127.0.0.1` (DNS rebinding), open websockets, frame the app, open it in a window | Reading the app's answers, unless a check below fails |
| **Other users of the machine** | Connect to any loopback port, and read every process's command line (`ps`, `/proc/*/cmdline`) | The user's files (0600 in 0700 folders) and a process's environment |
| **Other programs of the same user** | Everything the user can do, including reading the app's state folder | Not a boundary: they are the user. The app still never hands its token to the programs it starts. |
| **Other machines** | Nothing: the app and its data server listen on loopback addresses only | |

## Checks

### Loopback only

- The app binds `127.0.0.1` (`server.Listen`). If the port it prefers is taken, it falls back to a free
  one. A probe catches a `0.0.0.0` or `[::]` listener that macOS would let share the port.
  Test: `TestListenFallsBackToAFreePortAndStaysOnLoopback`.
- It binds the same port on `[::1]` too (`server.ListenNames`), where browsers lead `localhost` and the names of
  extensions' pages first (addendum below), so no other program of the machine can answer there in its place. If one
  has the port there already, no page gets a name. Test: `TestNamesNeedThePortOnBothAddresses`.
- The data server (forge-ui) binds `127.0.0.1` and has no host option (forge-ui's
  `test_there_is_no_host_option`).

### The token on every request and websocket

- Every request passes `checks` (`internal/server/server.go`) before any route. All of `/app/` and `/api/`,
  `/app/ws` and each terminal's stream included, want the token. The page's own files go without it: they are
  the same for everyone, and hold no data. The token comes in the header `X-Forge-Dash-Token`, or on a
  websocket, where no page can set one, as the name of a protocol, which the server never sends back. It is
  compared in constant time. Tests: `TestNothingOfTheAppIsServedWithoutTheToken`,
  `TestThePagesOwnFilesNeedNoToken`, `TestTheHeaderCarriesTheToken`, `TestAWebsocketNamesTheTokenAsAProtocol`
  and `TestTheWebsocketNeedsTheTokenAndThePagesOrigin`.
- The app sets no cookie: a browser sends one to every port of a host (finding 5). The server answers the
  link's `?token=` with the same address and a random word in the token's place, so the token stays neither
  in the address bar nor in the history. The page takes the word out of its address before anything else,
  gets the token for it (`POST /app/enter`, JSON from the app's own origin only), and keeps that in its own
  storage, which a browser keeps apart for each port. The word is good for a minute, and for ten seconds from
  its first use, so that a page whose answer got lost can ask again. Answers carry `Referrer-Policy:
  no-referrer`. Tests: `TestTheLinkBringsThePageTheToken`, `TestAWordThatTheAppNeverGaveIsRefused`,
  `TestAWordIsGoodForAMinuteAndForOnePage`, `token.test.ts`, and the end-to-end pass (`e2e/way-in.mjs`), which
  opens another server on `127.0.0.1` in the same browser and looks for the token in all it is sent.
- A script in the app's page could read the token there, which an `HttpOnly` cookie would keep from it. It
  could ask the app for anything either way. The page's policy (below) runs no script but the app's own, and
  reaches no other host. An extension's page has an origin of its own, and with it none of the app's storage.
- The token is new at every start (32 random bytes). It reaches the server process in an environment
  variable, which the server unsets at once. It is stored only in the state folder: in `server.json`,
  and in `open.html`, the page the browser opens (below). Both files are 0600.
  Tests: `TestStateRoundTripIsPrivateToTheUser`, `TestTheEnvironmentDropsAnotherTerminalsVariables`
  and `TestChildEnvKeepsOnlyForgesCLISettings`.
- The token never appears on a command line. `forge dash open` hands the desktop window the link on
  its standard input, and gives a browser a page in the state folder (0600) that sends it on to the
  link, never the link itself. Tests: `TestOpenShowsTheAppInItsOwnWindow`,
  `TestOpenShowsTheAppInATab`, and
  `test_the_token_stays_out_of_logs_and_process_lists_and_the_data_server_wants_its_own` in
  `tests/test_dash.py`, which reads `ps` while the app runs.

### `Origin`, `Host` and requests from other pages

- `Host` must be `127.0.0.1` or `localhost`, on any port, which stops DNS rebinding. Only the files of extensions are
  served under names of their own as well (addendum below). Tests: `TestOnlyLocalHostNamesAreServed`,
  `TestANameOpensNothingElse`.
- An `Origin` header, when sent, must be the app's own. Fetch metadata (`Sec-Fetch-Site`) must be
  `same-origin` or `none`. The one exception is a plain navigation to a page, which is never allowed
  for `/app/` or `/api/`. The websocket library checks the origin a second time. Test:
  `TestRequestsFromOtherPagesAreRefused`.
- Anything but `GET` and `HEAD` must be `application/json`, which no HTML form and no "simple" request
  can send. The app sends no CORS headers, so a preflight from another origin fails. Test:
  `TestWritesMustBeJSON`.
- Every answer carries a Content-Security-Policy (this origin only, no inline script), `X-Frame-Options:
  DENY` with `frame-ancestors 'none'`, `nosniff`, COOP and CORP `same-origin`, and `no-store`. Test:
  `TestEveryAnswerCarriesThePolicyHeaders`. `npm run build` fails if the page would load anything
  from another host.

### The allowed commands, and no argument becoming a second command

- The page cannot name a program. It sends a command *kind* from a fixed list (`internal/command`:
  `kinds.go`, `library.go`, `plans.go`, `harness.go`). The runner builds the argument list and runs
  it without a shell, and the dialog shows that same list, quoted, before anything runs. Unknown
  fields are refused. Every value is checked for type, length, pattern or membership in a list, and
  a value that starts with `-` is refused or sent as `--name=value`. Free text (answers, steer
  messages, goals) goes on stdin. A delete runs only after its own dry run, with the same choices.
  Tests: `TestACommandRequestIsChecked`, `TestACommandIsShownThenRunOnConfirm` and the `internal/command`
  tests for each kind.
- The only shell lines are the harness installers that pipe a vendor's script to `sh`, as each vendor
  documents. They come from the catalogue compiled into the binary, never from a request or the
  network. The dialog shows the line, and nothing runs before the user confirms it.
- On Windows, forge runs through Git Bash, whose runtime reads its own command line and expands
  what it finds outside double quotes: wildcards, braces, a leading `~`, and an argument that starts
  with `@`, which it replaces with the words of that file (finding 4).

### Who may open a terminal, and read-only mode

- A terminal runs any program the page asks for, so any token holder can open one. That is the
  feature, and it is why the token is guarded as above.
- Read-only mode opens no terminal and no harness session, and refuses every command. That holds for
  the `--read-only` flag and for the `app.read-only` setting, which is read again at each request.
  While the setting is on, an open terminal keeps running but takes no input. Tests:
  `TestReadOnlyOpensNoTerminal`, `TestReadOnlyRefusesARunSentStraightToTheServer`,
  `TestTheReadOnlySettingRefusesEveryChangeWhileItIsOn`,
  `TestTheReadOnlySettingStopsTheInputOfAnOpenTerminal`, `TestTheReadOnlySettingRefusesSessionsWhileItIsOn`
  and `test_the_read_only_setting_reaches_every_change`.
- The flag is the boundary. A token holder can turn the setting off again, because the setting is a
  guard against mistakes, not against the token.

### The data server is reached only through the app

- The page reads forge's data only through `/api/`. The app passes `GET` and `HEAD` there to the data
  server, and refuses every other method (405). It drops cookies, its own token, `Origin` and
  `Referer`, and adds the data server's token. Test: `TestTheAPIGoesToTheDataServer`.
- The data server now takes no write from anyone (finding 2), and answers nothing but `/api/health`
  without its token (finding 3). Tests: `TestTheRealForgeUIListsRegisteredRuns`,
  `test_a_given_token_guards_the_reads_too` and the `tests/test_dash.py` test above.

### Nothing secret in logs

- The request log (`--log-requests`, off by default) has the method, the path, the status and the
  time. It never has the query or a header. Test: `TestTheRequestLogHoldsNoToken`.
- `server.log` holds what the server prints. Its start line never carries the token. The link is
  printed only by `serve` started by hand, which makes its own token. The `tests/test_dash.py` test
  above reads it.
- The command log (`commands.jsonl`) holds each command's kind, run, task, line, state, exit code and
  time. A line can hold what the user typed into an argument (a reason, a handoff note). It is the
  user's own text, in a 0600 file.
- Every file the app writes in its state and settings folders is 0600, and those folders are created
  0700.

### The desktop window

`forge-dash-window` (`window/`, Wails 3 on the system's web view) shows the app's own page and nothing
else of its own:

- It loads only a link of the shape `launcher.Link` makes: `http` on `127.0.0.1`, path `/`, a token.
  Anything else, from its standard input, is refused (`TestReadLinkRefusesAnyOtherAddress`).
- The page reaches the window only through Wails' bridge: with Wails' own window messages (move,
  resize), with bare events (`window/page.go`: minimise, maximise, close, the window's menu, a drag
  and a pull at an edge on Linux, "back to the app"), and with a few words that the window reads
  strictly (`hear` in `window/window.go`): the colour of the page's ground, what the menu bar and
  the icon show of it, what the system is to notify, where the files are that were dropped on it,
  and what becomes of the program. The bridge is
  in the frame of an extension too. On macOS, where the system says who speaks, only the page is
  heard on the menu bar and on Quit; elsewhere the most that a frame can do is close the window,
  which leaves the app and its runs as they are, or put a wrong number on its button in the
  taskbar. The window binds no Go method for the page to call. It serves one page of its own, which
  it has while the app starts (`window/opening.html`): that has everything it needs in itself, its
  policy lets it ask for nothing, and any other address is answered with 404
  (`TestTheWindowsOwnPageKeepsToItself`). The app's page then hears in its address since when that one
  was there, a time and nothing else. A page of another site that gets into the window (a link the page's
  own handling missed) is sent back to the app's address; outside links go to the user's browser
  through `POST /app/open-url` as they do from the Chrome window.
- It can start the app itself: when the app has stopped, and by its icon, in Applications or the Dock
  of a Mac, in the Start menu or the taskbar of Windows, and among the programs of a Linux desktop. It
  runs the `forge-dash` that the last `forge dash open` named, with that launch's settings, which it
  keeps in `start.json` (0600, in the state folder): paths, a port and the locale, no token and no key
  (`TestTheStarterIsWhatTheLauncherSays`).
- Notifications of the system stand in Forge's name, so only the page may have the window show one: it
  says each with a random key of 128 bits that the window tells the page of the app's own address
  alone, and no frame in it (`window/notes.go`, `TestOnlyWhoHasTheKeyNotifies`). They are off until
  the person turns them on, carry the titles that the bell has, and stay on this computer. Where a
  Linux desktop reads them as markup, their words are escaped (`TestTheWordsOfANoteAreNoMarkup`).
- A page hears no more of a dropped file than its name and what is in it, an extension's page too. On
  Linux WebKit keeps both from a page, but for a field for files. So such a field lies over the page as
  long as files are held there, unseen, and the page has what is let go of over it, no other
  (`extensions/kit/drops.js`, `kit-drops.test.js`, and by hand in `window/smoke.sh`). The
  app's own page may ask the window where the files of the last drag are, for a terminal they were
  dropped on, and says the same key as for a notification (`window/files.go`,
  `TestThePageHearsWhereDroppedFilesAre`). On Windows the page hands the window the files themselves,
  and the answer goes to the app's page, which takes it only for a question of its own. The terminal
  writes the paths quoted for its shell, without a line break in them or after them, so that nothing
  in a file's name runs by itself (`terminal-parts.test.ts`). A file or a link that nothing takes opens
  nowhere: each page refuses it (`dropped-files.test.tsx`, `kit.test.ts`), and on Linux, where WebKit
  can miss that, the window opens no file in the app's place.
- A drag that begins in the window never brings a file. A page may write any address into a drag of its
  own, and on Linux WebKit took that of a file for the file (CVE-2025-13947, **finding 19**). So the
  window looks at each such drag before the page has it, and drops none that has the address of a file,
  or that it could not look at in time (`window/files_linux.go`,
  `TestADragOfThePagesOwnIsLookedAtForTheAddressOfAFile`, and by hand in `window/smoke.sh`).
- On macOS the program in `Forge.app` has a signature that the window writes (`window/sign.go`), as the
  system notifies in the name of no other. It is ad hoc, like the one that Go's linker writes: it says
  that the program is as it was written, not who wrote it, and gives it no entitlement. The program
  itself is the one of the release, whose file was checked as below. The window also puts the bundle
  on the system's list of programs, where one that is opened by its icon comes by itself.
- The icon is the one thing that the window writes outside the app's folders, and it needs no more
  rights than the person has. `forge dash icon` puts it there; `forge dash install` names it in its
  question and does so once, and so does `forge dash build` on a terminal. On a Mac it is `Forge.app`, in
  `/Applications` or the person's own `~/Applications`, with the path of the app's state folder in it; on
  Windows a shortcut in the person's own Start menu, and on Linux
  `applications/io.github.giamme.forge.desktop` in their data folder, which both name
  `forge-dash-window --start`. None has a token, a port or a setting in it. A program of another maker
  that has the name, and the Forge of somebody else on the same Mac, are left as they are
  (`TestTheBundleGoesAmongThePrograms`, `TestTheIconComesAndGoes`), and a person who opens
  the Forge of another gets a word instead: its `start.json` is not theirs to read. The page asks for the
  icon as for any other command, by `forge dash icon`, once the person said so.
- On Linux the window notifies over the session's bus, and reads one setting of the desktop there: light
  or dark (`window/dark_linux.go`). The entry above is there from the first window on, as GNOME looks up in
  it who notifies, and in no list of programs until the person wants it there
  (`TestTheEntryNamesTheProgramAndHowItStarts`).
- Built with `-tags production`: no web inspector. The web view's own sandbox stays on: the variable
  that turns WebKitGTK's off is used only in this review's container, which runs as root.
- It grants the page no microphone, camera or location.
- `POST /app/save-file` (exports, as the web view does not download): a name and text from the page,
  or an `/api/` address of the data server, whose answer the app fetches with its own token. The file
  goes in the user's Downloads folder only, under a name stripped of folders and of characters the
  system refuses, never over a file that is there (`O_EXCL`, a number added), and readable by the
  user only (0600). It is allowed in read-only mode, as a browser's download would be. Tests:
  `server/save_test.go`.
- `POST /app/clipboard` (copy, as the web view may refuse the page's clipboard): text from the page,
  at most 1 MiB, written to the system clipboard through the system's own tool (`pbcopy`, PowerShell's
  `Set-Clipboard`, `wl-copy`, `xclip` or `xsel`) on its standard input, never in its arguments. It
  only writes: no route reads the clipboard. Allowed in read-only mode. Tests:
  `server/clipboard_test.go`, `clipboard/clipboard_test.go`.
- Its log, `window.log` in the state folder, is 0600 and carries no token.
- One window at a time: while it is open the window listens on `127.0.0.1` (a port of the system's
  choosing) and writes `window.json` in the state folder (0600, written to a temporary file and
  renamed): its pid, the port, and a random token of its own. A second `forge dash open` reads the
  file, checks that the pid is alive, sends a random nonce to `POST /hello` and checks the answer is
  HMAC-SHA256(token, nonce), then sends the new link to `POST /show`. Both routes want the token in
  `X-Forge-Window-Token`; `/show` takes only a link `launcher.Link` makes, as the window's standard
  input does, and brings the window forward. It loads the link when it leads to another start of the app
  than the page has, and else only goes to the run it names. A press on the icon does the same with no
  link, and has an app that stopped start again. With the names of folders, which were let go of on the
  icon, the window runs the launcher once for each, with no shell in between (`forge dash open FOLDER`), so
  that the app itself decides whether a folder may be a project. Another process that took the port
  answers no proof and is told nothing; the window removes the file when it closes, and only its own. Two
  that open at the same moment wait for each other at `window.lock`. Tests: `window/live_test.go`,
  `browser/reuse_test.go`.
- On a Mac the window lists the projects of late in its menu bar. It asks the app for them
  (`GET /api/projects`) with the token of its own link, and gives the paths of ten folders at most to the
  system, as every program does with what a person opens in it: the Dock shows them in the menu of
  Forge's icon. macOS keeps that list in the person's own Library. Tests: `window/recent_test.go`.

### Dependencies

- `npm audit`, on 2026-12-17: no known vulnerability in the 305 packages of `dash/web`, development
  tools included.
- `govulncheck` could not run where this review was written, because its database host was not
  reachable. CI now runs it on every change to `dash/`, with the newest Go, since the binary ships Go's
  standard library. The same job runs `npm audit` on the packages the page ships (the
  `Dependencies` job in `.github/workflows/dash.yml`).
- The release binaries (#299) are built with the newest Go, not the minimum in `go.mod`.
- 307 packages since the end-to-end pass added two development tools (`playwright-core`, `axe-core`);
  neither ships in the page.
- The desktop window links Wails 3.1.0, purego, go-ole, godbus and `golang.org/x/sys`; CI runs
  `govulncheck` on it too. Its `go.mod` also names go-toast, which Wails has for notifications on
  Windows: the window uses those on macOS alone, so it is in no binary.

### The downloaded program

`forge dash install`, and `forge dash open` when there is no program, fetch the app from the GitHub
release of the installed forge (`scripts/forge-dash-install.py`, #299):

- Nothing is fetched without a yes: a question on a terminal, or `--yes`. Off a terminal, `open` asks
  nothing and fetches nothing. The question names the file, the release and the folder.
- Only `https://`, or a local folder named by `FORGE_DASH_RELEASES` (a release candidate, the tests).
- The program's SHA-256 is checked against the release's `forge-dash-sha256.txt` before it is put in
  place; a mismatch, a short or oversized download, or a release without that file installs nothing and
  leaves no partial file. The new program replaces the old one in one rename. On Windows, which does not
  replace a program that runs, the old one takes another name first, and gets its own back if the new one
  cannot take its place; the app deletes it as it starts the next time.
- The checksums come from the same release as the program, so they catch a damaged or swapped
  download, not a release that was itself replaced: that needs signing, which #299 leaves out.
- The programs are built by the release workflow from the tag, in one job (`make -C dash release`),
  with no cgo.
- The app's window, `forge-dash-window`, comes the same way, checked against the same file, and goes
  beside the program. A window that is missing from the release or fails its check is not installed,
  and the app opens in a Chrome window; the program is not touched by it.

- **Update…** in the app runs this same command, after npm's or `forge update`, as it runs every other: the
  exact lines first, a yes from the person, nothing in read-only mode, and a record in `commands.jsonl`. No
  update of Forge comes by itself. The app passes `FORGE_DASH_RELEASES` on to it from its own environment only;
  no page and no extension can name another place.
- The daily look asks for the newest version and nothing else (`internal/harness/self.go`). What it answers
  is compared with the version that is here and shown, and never becomes part of a command.

Tests: `tests/test_dash_install.py` (each machine's build, a wrong checksum on a fresh machine and over
an installed program, no checksum line, no release, `http://` refused, `open` asking on a terminal and
fetching nothing off one, the offer after a forge update, a program that runs), `internal/harness/self_test.go`
and `internal/app/updates_test.go` (what an update runs, and when it is offered).

## Findings

| # | Finding | Severity | Status | Tests |
|---|---|---|---|---|
| 1 | `forge dash open` gives the browser a local page that sends it on to the link. Chrome withholds a `SameSite=Strict` cookie on the redirect of a navigation that a local file started, so the app showed its "open the dashboard with the link" refusal instead of the page. Found by opening that page in headless Chrome. | High (the usual way to open the app failed) | **Fixed.** The cookie became `SameSite=Lax`. Since finding 5 was fixed there is none. | The end-to-end pass (#347) opens the app through that page in a real browser. |
| 2 | The data server took writes unless the app was read-only, though the app never uses them: its changes go through forge commands. Anything that could reach its port could try them. | High | **Fixed.** The app always starts it with `--read-only`. | `TestTheRealForgeUIListsRegisteredRuns` (a write is 405) |
| 3 | The data server answered reads without a token, as forge-ui does. While the app ran, another user of the machine could read every run's prompts, diffs and transcripts from its port. | Medium | **Fixed.** forge-ui takes a token from `FORGE_UI_TOKEN`, in the environment and never on a command line, and then answers only `/api/health` without it. The app makes a token for each start and sends it with each read. | forge-ui: `test_a_given_token_guards_the_reads_too`, `test_a_token_from_the_environment_guards_the_server_and_leaves_the_environment`, `test_a_malformed_token_is_exit_2`. App: `TestTheAPIGoesToTheDataServer`, `TestHTTPFetchReadsTheDataServer`, `TestTheRealForgeUIListsRegisteredRuns`, `tests/test_dash.py` |
| 4 | On Windows, forge runs through Git Bash, whose MSYS2 runtime reads its command line by its own rules. Go quotes only an argument with a space or a quote, so a bare `fix*` or `{a,b}` reached forge as file names or two words, and `@notes` as the words of the file `notes`: an extra flag could come from a file in the folder. The first fix, `MSYS=noglob`, was worse: it also turns off `\"` inside quotes, so a note with a double quote split into several arguments, which Windows CI showed. | Medium (an argument could become several, including a flag) | **Fixed.** The app writes Git Bash's command line itself (`proc.MSYSCommandLine`): each argument in double quotes, with MSYS2's escapes, and nothing expanded. `noglob` is taken out of `MSYS` for forge, so those rules hold. forge's commands, reads and Git Bash terminals all start this way. | `TestMSYSCommandLineReadsBackExactly` (a model of MSYS2's parser, written from its source, against hard cases and 20,000 random ones), `TestProgramEnvKeepsGitBashsOwnParsingOnWindowsOnly`, and `TestGitBashGetsEachArgumentAsItWasSent` with the real Git Bash on Windows CI |
| 5 | Browsers send a cookie to every port of a host, so the app's cookie also goes to any other server on `127.0.0.1` that the user opens in the same browser. A server run by another user of the machine would get the token. | Low (it needs another user, their server and the user's visit) | **Fixed** (#355). The app sets no cookie: its page keeps the token in its own storage, and sends it in a header. | `TestTheLinkBringsThePageTheToken`, `TestAWebsocketNamesTheTokenAsAProtocol`, `token.test.ts`, `e2e/way-in.mjs` |
| 6 | No `govulncheck` in CI, and CI builds with the oldest Go that `go.mod` allows. | Low | **Fixed** for CI (the `Dependencies` job). The release workflow builds with the newest Go (#299). | The CI job itself |

## Accepted, by design

- A token holder can do what the user can do: open a terminal, install a harness, delete a run. The
  token is guarded so that no one else holds it.
- Harness installers pipe a vendor's script to a shell, as the vendor documents. The line is shown
  before it runs, and comes only from the compiled catalogue.
- The development mode (`serve --dev URL`) allows inline scripts, which the Vite dev server injects,
  and proxies the page from that URL. It is for working on the app, and the launcher never uses it.
- `POST /app/shutdown` stops the app for any token holder.
- `GET /app/folders` lists the folders (never files) in a folder, for picking a repository without
  typing its path, for any token holder and in read-only mode too: read-only mode guards changes, and
  a token holder can read the same folders in a terminal. `GET /app/health` names the running
  terminals (their titles), so that `open` and `stop` can ask before they end them; it wants the
  token like every route.

## Running the checks again

```
cd dash && go test -race ./...                       # the Go tests named above
cd dash/web && npm run check && npm audit            # the page's tests, licences and audit
cd ui && python3 -m unittest tests.test_server       # forge-ui's token tests
cd tests && python3 -m unittest test_dash            # the app's binary: logs, ps, the data server
go run golang.org/x/vuln/cmd/govulncheck@latest ./...  # in dash/, where vuln.go.dev is reachable
```

## Addendum: extensions (milestone V)

Extensions add code the user did not write to the app: panels from a folder, a repository or the index,
and a repository's own `.forge/extensions`. The threat is that code: an extension that tries to get the
token, run a program or reach a host it did not declare, change something without asking, read files
outside its folders, or turn itself on. The guide is [docs/extensions.md](../docs/extensions.md).

| Check | How it holds | Tests |
|---|---|---|
| The token | An extension's pages are served from `/ext/<id>/<key>/`, where the key is 32 random bytes, made anew each time the extension comes on: with that, no page of the time before goes on. That address opens only the extension's own files (no dot file, no link) and no `/app/` or `/api/` route, and wants no token, which a sandboxed frame never has. Every call goes through one `MessagePort` to the page, which posts it to the server with the token itself. | `TestAnExtensionsKeyOpensOnlyItsOwnFiles`, `TestAnExtensionThatIsOffAnswersNothing`, `TestAnExtensionThatIsBackOnHasAnotherAddress` |
| The frame | `sandbox="allow-scripts allow-forms"` (opaque origin: no cookie, no storage of the app's), and the answer's own `Content-Security-Policy`: `sandbox`, `default-src 'none'`, scripts, styles, pictures and fetches from its own address only (the kit is served under it), `frame-ancestors` the app, no workers (but for the capability), objects, forms or base. The one script written in a page is the app's (`watch.js`, allowed by its hash): it posts to the page around it that the page came, and which of its files did not. The app asks for such a file again only when it is in the extension's own folder. The kit's `~kit/watch.js` comes after it, an ordinary file of the page: it posts what kept the page from running, which the app shows as text. | `TestTheExtensionRoutesHaveTheirOwnHeaders`, `TestAPageOfAnExtensionTellsWhatOfItDidNotCome`, `whole-page.test.ts`, `watch.test.ts` |
| A name for each | Where the browser holds sites apart, an extension's pages come from `http://x-<id>-<mark>.localhost:<port>`: a site, and so a process, of their own. Under such a name only the `/ext/` routes answer, with an extension's files only under its own, and no token opens anything. The app's policy lets its page frame `*.localhost` at its own port, and ask one address there, `forge.localhost`, for a word that the server makes at each start: no name is used until that came, so not one that leads elsewhere (through a tunnel, or in a browser that asks a name server). Only the app's own page is told the word. | `TestAnExtensionsPageHasANameOfItsOwn`, `TestANameOpensNothingElse`, `TestTheAppsPageCanSeeThatANameLeadsHere` |
| A click in the frame | What needs one (a copy, a link, a saved file, a terminal, a message to a chat, the box for a secret) asks the browser whether somebody pressed something in that very frame a moment ago. The app gives the keyboard to a page as it opens, and that is no press. What a person picks of the page's on the app's own, an entry of its menu, a key of its in the header, a command of its or the Yes to a question that came after a press, counts as one in it; a Yes to a question that came by itself does not. The kit tells the app of each press in the page, and Chrome says itself whether such a message comes from a frame somebody pressed in. Elsewhere that word counts for nothing: the app's own script at the head of the page tells of each press, on a channel that it hands over with its first word, before any script of the page runs, and that none of them can reach. | `frame-input.test.ts`, `first-picture.test.ts`, `bridge-host.test.ts`, the hostile extension below |
| The broker | The server checks every call: the extension is on, the method is known, the manifest grants it. A refusal is answered as an error, listed on the extension with its field and fix, and never reaches the program, host or file. | `TestACallWithoutItsPermissionIsRefusedAndListed`, `TestEveryRefusalIsAProblemWithAFix` |
| Actions | Only declared command lines run, as an argument list with no shell. The program is a bare name in `permissions.programs`; shells, interpreters, `env`, `xargs`, `sudo`, `ssh` and the like are refused. A field fills one whole argument, matches its pattern and never starts with `-`; `git -c`, `--exec` and aliases are refused. A command that prints a sign-in token (`gh auth token`, `gh auth status -t`, `git credential`, a token from `glab config`) is never run, also when only a field makes it one. The environment is a short list, without `SSH_AUTH_SOCK` or anything of the app's. A changing verb of `git`, `gh` or `glab` must be declared `changes: true`, and so must an option whose name a field fills, one of git's that writes a file or starts a program, and git's own options that lead it to another repository or its settings. The one thing the app adds to a line is `--allow-escape-sequences`, for a `gh` that reads: what it prints goes to a page or a tool, never to a terminal. | `TestAnActCallIsCheckedAgainstItsAction`, `TestTheCheckSaysWhatIsWrongAndHowToFixIt`, `TestTheAppTellsWhichCommandsChangeSomething`, `TestNoFieldMakesACommandPrintTheToken`, `TestAReadEndsWithItsTimeAndItsOutputIsCapped`, `TestALogWithColoursComesFromAnOldGHAndFromANewOne` |
| Changes ask first | A changing action, a non-GET fetch, a run control and a trigger's changing action go to the page's confirm dialog with the exact command line, and into the command log with the extension's id. Read-only mode refuses each of them in the server. | `TestAChangeIsLeftToTheConfirmDialog`, `TestAChangeIsAskedForAndReadOnlyRefusesIt`, `TestARunControlOnTheListIsLeftToTheConfirmDialog` |
| A program found elsewhere | The card shows each program's full path; that path is part of what the user accepted. When `PATH` finds the program somewhere else, the card is shown again, and an action never runs a path other than the accepted one. | `TestAProgramPATHFindsElsewhereIsAskedForAgain`, `TestTheCardGetsEachProgramsFullPath` |
| The network | `net.fetch` reaches only listed hosts, over https on the default port. The app's own transport dials the address it checked: never loopback, private, link-local, multicast, shared or unspecified (NAT64 addresses are read as the IPv4 they carry), so DNS cannot be turned against the check. A redirect is followed only to a listed host. Answers are capped at 960 KB and 30 s. | `TestAFetchReachesOnlyAListedHostOverHTTPS`, `TestPublicAddresses` |
| Secrets | Typed into a box the app owns, kept in a file only the user can read (0600), filled into the named header on requests to the secret's hosts only, dropped on a redirect to another host, taken out of every answer, never returned to a page, forgotten when the extension is removed. A repository's own extension has its secrets, its store and its files for that clone alone, as its consent is: another repository may bring one with the same id. | `TestASecretGoesOnlyInItsHeaderToItsHostsAndNeverComesBack`, `TestAnotherRepositorysExtensionWithTheSameIDHasItsOwnData` |
| Project files | Only inside the listed folders of the picked project, never a dot folder or a dot file, whatever name leads to one (a link, or the short name Windows gives it: `GIT~1` is `.git`), never through a link out of the folder; writes are a temporary file and a rename, and read-only mode refuses them. `~project/` answers carry a stricter sandbox: no `connect-src`, forms that send nothing (`form-action 'none'`), scripts only from the listed folders, and the extension's page may frame only them. A page shown in a colour scheme (`~project-dark/`, `~project-light/`) starts with a script of the app's (`live.js`) that posts its own path, title and the links pressed that lead out to the page around it, which takes them as the page's words. | `TestFilesStayInsideTheirFolderLinksIncluded`, `TestADotFileIsReachedByNoOtherName`, `TestAWriteStaysInsideItsFolderAndReadOnlyRefusesIt`, `TestAProjectFileIsServedInASandboxOfItsOwn`, `TestAPageInAFrameStartsWithItsScript` |
| Consent | Each extension is off until the user accepts its card in the page. Consent is kept as a digest of what it asks (permissions, programs with their paths, actions, secrets, controls, triggers); any change to it turns the extension off until a card showing the difference is accepted. No command and no route an extension can reach accepts a card or turns on a trigger's Run without asking; `ext enable` refuses an extension with no consent. A repository's own extension is offered, never on; consent is per clone. A broken consent file turns everything off. | `TestNothingIsOnWithoutConsent`, `TestConsentFollowsWhatTheExtensionAsks`, `TestTheControlsAreInTheDigest`, `TestAProjectsConsentIsForThatClone`, `TestABrokenConsentFileTurnsEverythingOff`, `TestTheExtensionsRoutesKeepConsentAndReadOnly` |
| Triggers | A read runs; a change only puts a note in the bell, unless the user turns on Run without asking for that trigger in that project, in the page. A changed command line turns it off. At most 10 firings an hour per extension, each event once; one older than 10 minutes is listed as missed. Never in read-only mode. | `TestAnEventFiresItsTriggersOnceWithinTheLimits`, `TestOnlyTheUserLetsAChangeRunWithoutAskingAndAChangedLineTurnsItOff`, `TestAChangeRunsWithoutAskingOnlyWithTheSwitchAndNeverReadOnly` |
| Tools for AIs | A tool is one of the extension's declared actions, offered on its card (a new tool turns it off until accepted). `forge dash mcp` and `ext call` hold no code of the extension and reach only the running app's tool routes, which check the call as a panel's: the extension is on for that project, the fields match. A read runs at once and is logged with the tool's name. A change is sent only to the page that runs the background pages, which opens the confirm dialog with the exact line; the call waits (10 minutes at most) and answers that the user declined when they did. The server takes back only a command of that extension and that tool. Read-only mode refuses a change before anyone is asked. | `TestAHarnessCallsAnExtensionsToolsUnderItsRules`, `TestToolsAreOfferedOnlyOnceTheirCardIsAccepted`, `TestTheCheckReadsTools` |
| Installing from a repository | `git` fetches one commit over https only (`protocol.allow=never` but https), with no hooks, no credential helper, no askpass, no fsmonitor, no submodules, no LFS smudge and no system config, then drops `.git`. The install is checked and copied without dot files or links, and pinned to the fetched commit; an update that asks for more is off until its card is accepted. An index install follows the index's pin, never a newer commit upstream. The app's own page takes the same as `ext add` (Extensions, From a repository): an address as a person pastes it, or a folder of this computer by its whole path. That route wants the app's token, and no extension reaches it. Where the repository has several extensions their names are only read, to choose from. | `TestAnExtensionComesFromARepositoryPinnedToACommit`, `TestAnExtensionInAFolderOfARepositoryIsFound`, `TestARepositoryIsNamedPlainly`, `TestAnUpdateThatAsksForMoreIsOffUntilItsCardIsAccepted`, `TestAnInstallFromTheIndexIsPinnedAndFollowsTheIndex`, `TestInstallCopiesACheckedExtension` |

The e2e (`npm run e2e:extensions`, on the three systems in CI) loads a hostile extension that tries
each way out (the app's routes and websocket with and without credentials, the cookie, local storage,
`window.parent` and `top`, navigating the top window, a pop-up, another site, a frame and a form post of
its own, methods it was not granted, a link and a copy with no click, while it has the keyboard and says that it
was clicked) and fails on any that works. Design's steps
(`e2e/design.mjs`) put a page on the canvas that holds everything that runs or loads with no script of its own,
play a probe page that tries nine ways out of its frame, and press a link that leads out, behind a proxy that
fails on any host but Chrome's own services.

**A board's pages on Design's canvas.** The canvas shares Design's own page, so nothing of a board's page may
run there. Design never hands it to the browser as HTML: it reads the text itself and makes each element with
`createElementNS`, in a shadow tree. A script, style, link, meta, base or template stands there empty; a frame
or an object shows its box with no address; handlers (`on…`), `srcdoc`, `autofocus`, `autoplay` and the like
are left out; its stylesheets are written anew for the frame. A layer over the frames takes the pointer, so no
link of a page is pressed. Behind that stands the policy of Design's own frame: `script-src` its own address
with no `'unsafe-inline'` (so no `javascript:` address either), pictures and fonts from its own address alone,
no frame but the project's files. The pictures the tools take of a page are made the same way.

**Known limit.** A browser may open a connection (a DNS lookup and a TLS handshake) to the host of an
outside page that a press or a script leads to in Play, before the app stops it. Nothing is sent over it.
Chrome, from 152 on, no longer does (finding 11, below). Design's README says so.

**Accepted, by design.**
- A user who accepts a card lets the extension do what the card says, including changes, each asked
  first. The card is the trust decision, as installing a program is.
- An extension's own pages may load anything from its own folder, including inline styles; its scripts
  run with no access to the app beyond the bridge.
- `files.write` inside a listed folder asks nothing: the card names the folder. Read-only mode
  refuses it.
- `forge dash mcp` and `ext call` read the app's token from its state file, as every `forge dash`
  command does: a program of the user's that reads that file can call the app's routes, including
  the commands route, without the dialog. The ask-first rule for tools is about what the harness is
  offered; a harness that runs shell commands has the user's rights already.
- The index is a list of pins kept in a public repository by its maintainers; it is a convenience,
  not a review, and the card still shows everything before anything runs.

## Addendum: the new shell (milestone X)

The new shell (#449, Z32) gives every view an address (`#/runs/<run>/changes?task=T3`), and an address
can come from outside the page: a link, a hash typed in the address bar, later a notification. It adds
terminal tiles that keep how their terminal was started, workspaces, and extension tabs on project and
run pages, and (phase 4) workspaces with their own run and project, the user's views on the bar, and the
one-time move of today's layout settings. The threat is input from outside the user's own clicks
reaching a read, a command or the page's markup. Checked on phases 1 to 4 (`shell` at 65a2b84).

| Check | How it holds | Tests |
|---|---|---|
| An address is data | `parse` (`workbench/address.ts`) reads a hash into plain segments and a query: at most 2048 characters, segments of 200, no control characters, no `.` or `..`, query keys of a fixed shape. It is matched against the app's own page patterns and never used as markup (React writes it as text) or as something to load. | `store.test.ts` (addresses, rule 6) |
| An item has its kind's shape (**finding 7**) | Segments are decoded, so a run or project could hold a `/`, and `useProject` built `/api/projects/<id>` from it: `#/projects/a%2F..%2F..%2Fapp%2Ffolders` read `GET /app/folders`. Only reads (every `GET` route only reads), with the page's own token. Fixed: `resolve` refuses a page whose items do not have their kind's shape (`address-items.ts`: a run's key, a plain id, an extension's and panel's id as the manifest check allows them), the app goes to the nearest page above with a notice, and the project reads encode the id. A run or a project of the right shape that forge's list does not hold is asked for by that id alone: the answer (`not found`) takes the page away with a notice (`That run is gone`). | `address-items.test.ts` |
| An extension and addresses | No bridge method takes an address. `ui.open` opens only a panel by its name: the extension's own, the app's, or, since milestone W, another extension's, `selection.pick` takes only a run key, and `scope.get` (the project or run of a scoped tab) needs `runs`, like `project.get`. A scoped tab's place (role, scope) is in the consent digest, so an extension cannot become a tab on every run page without a new card. The frame cannot reach the page's location (sandbox, opaque origin), as the extensions e2e checks. | `ExtensionFrame.test.tsx`, `extension-methods.test.ts`, `places_test.go` |
| A terminal tile's launch (**finding 8**) | A tile keeps how its terminal was started (a command or a harness, and a folder) so that Start again can run it once more. A layout file (imported) or an extension's workspace kept those records as they were, so a layout from someone else could hold a tile whose Start again ran a command they chose, behind a button that does not show it. Fixed: a layout read from a file, which is also how an extension's workspaces are read, keeps its tiles but not their launches, and an export leaves them out (they are this machine's commands and folders). The user's own arrangements, written by the page with its token, keep them. | `saved-layouts.test.ts` (a terminal tile's launch record) |
| A workspace's run and project (**finding 9**) | A workspace's address names the run and project it shows (`#/workspaces/u-…?run=…&project=…`); they went unchecked into the picked run and project and the setting `workspaces.picked`. Every read takes them through `useRun` (a run key only) or the project checks above, so nothing was reached, but they are now held to their shapes with the path's items, and an address that fails opens the nearest page. | `address-items.test.ts` |
| Views on the bar | A view is a name (text), an icon from a fixed list of the app's own, and an address that must be one the app has a page for (`isViewAddress`: `parse` and `resolve`, so the shapes above apply). A run filter it names (`?show=`) is one of four presets; anything else is ignored. | `bar-views.test.tsx` |
| Workspaces from files and templates | New workspace's import reads the file through `readLayoutFile`, so terminal launches are dropped (finding 8). A template is kept as a mark naming one of the app's built-in layouts and laid out from the app's own code; an unknown mark is no template. A panel the app does not have becomes a gone panel whose only parameter is its old name, shown as text. | `workspaces.test.ts`, `saved-layouts.test.ts` |
| The move from today's settings | It reads only the user's own settings, writes workspaces under fixed ids (`u-was<layout>`, so two windows make one), keeps every old setting under `layouts.v1`, and runs once. | `workspaces.test.ts` |
| A session dropped on a view | The terminal being dragged is held in the page (`startSessionDrag`), not read from the drag's data, so a drag from another page or window tiles nothing. | |
| Following a run | The run is read through `useRun`, which takes only a run key; a task's tile is an instance id whose key is checked by the registry's pattern. | |

| # | Finding | Severity | Status | Tests |
|---|---|---|---|---|
| 7 | A decoded `/` in an address's run or project reached a read's path, so a crafted link made the page read another `/app/` or `/api/` route (reads only). | Low | **Fixed** (above) | `address-items.test.ts` |
| 8 | A layout file or an extension's workspace could carry a terminal tile whose Start again ran a command of its author's choosing, without showing it. | Medium (one click on a button that reads as harmless) | **Fixed** (above) | `saved-layouts.test.ts` |
| 9 | A workspace address's `?run=` and `?project=` reached the picked run and project unchecked. No read used them unchecked. | Low | **Fixed** (above) | `address-items.test.ts` |

**Speed.** `npm run e2e:speed` times each change of page on the demo runs, in the real binary and
Chrome, and fails when the median is over 150 ms (`FORGE_DASH_SPEED_BUDGET`). It also times moving a
panel by the keys on the run page, which keeps an Undo step (a copy of the arrangement) each time. `npm run size` reports what
the page loads at start and in all, and compares with another build (`--base`). The numbers for each
phase are in the pull request.

## Addendum: extensions as apps (milestone W)

An extension can be an app of its own now: a page over the whole window with panels beside it, an agent
and a chat of its own, tools that its page answers, pieces on the app's own pages, models, programs of
this computer, files that it keeps. The threat is the same code as above with more to use: an extension
that reaches what its card does not say, through a feature of the browser, through an AI that works for
it, or through the person, who is shown something else than what happens. And there is a second one: words
from outside (a page, an issue, a file) that reach the agent of such a chat and tell it what to do.

Checked on `dev` at f80f0900 with the fixes of #413 on top. What a browser or an agent lets through was
tried, not read: in Chrome 159 and WebKitGTK 2.52, and with the real programs of Claude Code 2.1.357,
Grok 1.0.116 and Codex against a stand-in for their model. OpenCode was asked for the rules it has then
(`opencode debug agent`). Antigravity was not tried.

| Check | How it holds | Tests |
|---|---|---|
| Capabilities | What a frame may use beyond drawing is a list on the card: `wasm`, `workers`, `threads`, `fullscreen`, `pointer-lock`, `clipboard`, `large-files`, `own-files`, `sound`. Each opens one limit: a word of the page's policy (`'wasm-unsafe-eval'`, `worker-src blob:` and its own files), of its sandbox (`allow-pointer-lock`) or of the frame's `allow`. None gives it an origin, a pop-up, the top window or another host. Memory that threads share (`threads`) makes a clock fine enough to read what lies beside it in the same process: Chrome gives it only to a page with a process of its own, which the answer asks for (`Document-Isolation-Policy`), and no other browser gives it at all. A new one turns the extension off until its card is accepted. | `TestACapabilityOpensOneLimitOfTheSandbox`, `TestAnAppsPartsAreInTheDigestOnlyWhenUsed`, `TestLargeFilesNeedsAFolder`, `extension-app-methods.test.tsx` |
| Ways out that the policy says nothing of (**finding 11**) | A `Content-Security-Policy` holds fetches, not a call to another browser (WebRTC), a connection made ahead or a name looked up. Pages of extensions and of the project's files carry `Connection-Allowlist` with their own address alone, and Chrome, from 152 on, holds all of these to it; a page inside such a page has the list of the one around it. `RTCPeerConnection` is taken out of every page of an extension too, for the browsers that do not know the header. | `TestTheExtensionRoutesHaveTheirOwnHeaders`, `e2e/ways-out.mjs` |
| The clipboard (**finding 17**) | No frame may read it: `clipboard` gives a frame `clipboard-write` alone, which the browser holds to a press. A page has what the person pastes: the browser's own `paste` event, or the app's **Paste** in a menu, which the app draws and names whatever the extension calls it. That entry takes no press that can be the second one of a double click over which the page opened its menu. WebKit on Linux says nothing of a pasted picture in its event, but lets a page read the clipboard as long as the person's own paste is handled, and the kit asks for the picture then (`extensions/kit/pastes.js`). At any other time, by a click too, it would ask for a permission, which forge's own window gives to no page. | `extension-app-methods.test.tsx` (the app's own Paste), `kit.test.ts`, `kit-pastes.test.js`, `e2e/svg.mjs`, and the hostile extension in `e2e/extensions.mjs` and `e2e/webkit.mjs` |
| Only who is there is taken away (**findings 13 and 14**) | A page takes the person to another page, opens a menu, or asks something of its own only while they are at it: they pressed something in it last, and nothing else since. Otherwise `ui.open`, `ui.start_run` and `chat.open` leave a notice with a **Show** key, and a menu is refused. A dialog that nobody asked for waits until the person stops typing, has the focus on none of its keys and takes no key or press of the first half second. Three questions in a row that were answered no make the extension wait a minute, or for a press in its page. Words for a goal or a message that somebody is writing go in with an **Undo**. | `extension-app-methods.test.tsx`, `ExtensionFrame.test.tsx`, `extension-methods.test.ts`, `frame-input.test.ts` |
| What the app shows is what happens (**findings 15 and 16**) | A command line, a request with its body and what goes with a message are drawn with each letter that does not show by its number, and letters that only look like others underlined; a terminal takes no line with such letters. The words an extension gives for the app's dialogs, notices, menus, tabs and keys lose the letters that turn what stands around them, and `ext check` refuses them in a manifest. A press on what goes with a message shows all of it that the model will read. | `shown.test.tsx`, `hidden.test.ts`, `command-dialog.test.tsx`, `ExtensionFrame.test.tsx`, `context-key.test.tsx`, `TestTheCheckSaysWhatIsWrongAndHowToFixIt` |
| The agent of an extension's chat (**findings 10 and 22**) | It starts read-only: it changes nothing by itself, and changes the project through the extension's tools, each as its card says. Claude Code and OpenClaude get `--permission-mode default` with the writing tools shut out, Grok `dontAsk` with rules, Codex its read-only sandbox, OpenCode deny rules, Antigravity its plan mode. A command inside a skill does not run, and with Claude Code an `@path` in a message brings no file. The mode that the user has set for the program does not count; what they allowed it to run without asking does (below). It reads the project and no other file of the user's: Claude Code, OpenClaude and OpenCode by their own rules, Codex on macOS and Linux by a permissions profile, which names the project, its git folder, the agent's skills and the programs that a command needs. Its name is new at each start, since the settings of a project that the user trusts in Codex can add to a profile whose name they know. Codex is asked first whether it can hold an agent so, in a folder outside the project, and where it gives no answer in time nothing starts. | `TestAChatsAgentComesWithItsInstructionsSkillsAndTools`, `TestTheBriefNamesTheAppItsToolsAndTheProject`, `TestAnExtensionsChatIsAnsweredByItsOwnAgent`, `TestWarningsNameWhatASkillDoesNotGetInAChat`, `TestAMessageHandsForgeItsSetupContextAndPictures`, `TestAChatsPictureIsReadOnlyByItsOwnName`, `ExtensionChat.test.tsx`, `tests/test_skillsets.py`, `tests/test_agent_runs.py`, `tests/test_run_chat.py` |
| Tools that a page answers (**finding 12**) | A live tool is on the card with its fields. The server checks the call against them, hands it to the extension's background page for the project the AI works in, and gives it its own time. One that does not say `"changes": "document"` cannot write to the project in answering, one that does is refused in read-only mode. An answer holds eight blocks at most, 64 KB of text and 2 MB a picture. The last hundred calls are listed with the extension. | `TestAPageToolIsCheckedAgainstItsInput`, `TestAToolsCallKeepsThePickedProject`, `TestTheCheckReadsTools`, `TestToolsAreOfferedOnlyOnceTheirCardIsAccepted`, `TestAHarnessCallsAnExtensionsToolsUnderItsRules`, `bridge-host.test.ts`, `live-tools.test.ts` |
| Which project a call is for | A page's calls are about the picked project. One that was begun before another project was picked may name the project it was begun in (`forge.for`), and goes there for ten minutes more: never to a project that this page was not shown. A page that is closed lives on out of sight while it says that it has something to write, ten minutes at most, and can then do no more than use its files and values and say what went wrong. | `past-projects.test.ts`, `last-moment.test.ts`, `bridge-host.test.ts` |
| Pieces on the app's pages | A key, a menu's entry or a mark is drawn by the app from words and an icon's name; a section and a picker are pages in the same sandbox, named with their extension. An action behind one is filled from its row and then checked by the server as any other. At most two keys of an extension stand in a place, the rest under **More**. Its commands take only keys with Alt, never one of the app's, and its workspace brings no terminal launch. | `TestTheSlotsAreThePages`, `TestPlacesAreChecked`, `TestPlacesAreInTheDigestOnlyWhenSet`, `TestTheCheckReadsAnApp`, `TestTheCheckSaysWhatIsWrongInAnApp`, `extension-pieces.test.ts`, `pieces.test.tsx` |
| Models | A model's files are on the card with their address, size and SHA-256. They are fetched only when the person says so in the app's own dialog, over https from public addresses, redirects too, and kept only when the hash is right. What runs when it is opened (a pickle), scripts, pages, programs and archives are refused by name. They are served as data to the extension that names them. 8 GB a file, 16 GB an extension, and half a GB of the disk stays free. | `TestAModelIsFetchedOnceAndServed`, `TestADownloadGoesOnWhereItStopped`, `TestAPausedDownloadKeepsWhatCame`, `TestAnotherFileIsThrownAway`, `TestAModelComesFromAPublicAddressOnly`, `TestWhatNoExtensionNamesIsUnused` |
| Programs of this computer | A manifest names a program (Ollama, ComfyUI) with its port and each call it makes. The app makes them, to `127.0.0.1` or `::1` as numbers, with no proxy, no redirect, no cookie and nothing of the app's, and only once the program answered as it should. The ports of debuggers, databases, Docker, Jupyter, forge and the app are refused in the manifest, in the user's own choice of a port, and again as the call goes out. A path with `..`, `//`, `;` or a dot written as `%2e` is refused, and one that is a declared change but for its case or last slash is taken for that change. A change asks first with the exact call, and is refused in read-only mode. The last twenty calls are listed, without what was in them. The user can shut the way to a program, or name another port. | `TestACallToALocalProgram`, `TestACallThatTheManifestDoesNotList`, `TestACallThatChangesSomethingIsAskedForFirst`, `TestWhatALocalProgramMayNotDo`, `TestTheAppsOwnPortsStayClosed`, `TestTheUsersChoicesForALocalProgram`, `TestALocalProgramThatWantsAKey`, `TestWhichDeclaredCallARequestIs`, `TestNewLocalCallsAskAgain`, `TestFourCallsToLocalProgramsAtOnce`, `e2e/local.mjs` |
| Files | With `own-files` an extension keeps 2 GB in a folder only the user can read, served to it alone, listed and deleted in Settings, also once it is gone. With a kind of file (`.svg`, `.glb`) in "." it finds and changes those of the whole project, and no other: an SVG that would bring a script the file did not have is refused. | `TestOnlyWhoAsksKeepsFilesOfItsOwn`, `TestOwnFilesHaveRoomForSoMuch`, `TestAnExtensionsOwnFilesAreServedToItAlone`, `TestWhatARemovedExtensionKeptCanStillBeDeleted`, `TestFilesOfAKindAreOpenedWhereverTheyAre`, `TestFilesOfAKindAreChangedOneByOne`, `TestAnExtensionWithNoKindsHasNoWholeProject`, `TestAPictureBringsNoCode` |
| Room | An extension fills nothing of the app's: three notices at a time, fifty notes kept, ten a minute with a sound, eight calls at once a page, one long job in a window with **Stop** in the status bar, four calls to local programs at once. | `extension-notices.test.tsx`, `bridge-host.test.ts`, `TestFourCallsToLocalProgramsAtOnce` |

| # | Finding | Severity | Status | Tests |
|---|---|---|---|---|
| 10 | The agent of an extension's chat ran with the rights its program has for a person: with Claude Code it could run a program that writes, read a file outside the project by naming it in a message, and run the command inside a skill. The card said that it reads. | High (words from outside reach it) | **Fixed** (above) | the agents' tests above; tried with each program |
| 11 | A page of an extension could call another browser, look up a name or have Chrome connect ahead, and so send what it had read to any host. | High | **Fixed** where the browser knows `Connection-Allowlist`; see the known limit | `e2e/ways-out.mjs` |
| 12 | A live tool that says it only reads could change files of the project while it answered. | Low (its own page can do so at any time) | **Fixed** (above) | `bridge-host.test.ts`, `live-tools.test.ts` |
| 13 | An extension could take the person to another page, open a menu under their pointer, or put its words in place of a goal or a message they were writing. | Medium | **Fixed** (above) | `extension-app-methods.test.tsx` |
| 14 | A line of text that an extension asked for took keys that were meant for elsewhere, and questions again and again held the whole app. | Low | **Fixed** (above) | `extension-app-methods.test.tsx` |
| 15 | What goes with a message to an AI showed its title alone; the words in it, which a page or an issue may have written, only under the pointer. | Medium | **Fixed** (above) | `context-key.test.tsx` |
| 16 | A command, a request or an extension's words in the app's dialogs could hold letters that do not show, or that turn the words around them. | Medium | **Fixed** (above) | `shown.test.tsx`, `ExtensionFrame.test.tsx` |
| 17 | Once the browser let the app read the clipboard, every extension with `clipboard` could read it at any time it had the focus: the permission is the app's, and the frame's policy passed it on. | Medium | **Fixed** (above) | `extension-app-methods.test.tsx`, `e2e/svg.mjs` |
| 22 | With Codex the agent of an extension's chat could read any file the user can. Words from outside, such as those of an issue, could have it look for a key and put it into its answer. | Medium (Codex has no network, and the answer stays in the chat) | **Fixed** on macOS and Linux (above); see the known limit | `tests/test_skillsets.py`, `tests/test_agent_runs.py`; tried with Codex 0.164 and 0.180 on Linux and 0.180 on macOS |

The hostile extension of the e2e tries the new ways too: a menu with no press, and a call to another
browser from a page inside its own. That step and the one on the clipboard (`e2e/svg.mjs`) were seen to
fail with their fix taken out.

**Known limits.**
- Safari, Firefox and forge's own window on macOS and Linux do not know `Connection-Allowlist`. There a
  page inside an extension's page has `RTCPeerConnection` where the browser has it (WebKitGTK has none),
  and a page can still have the browser connect ahead. Nothing in the app's reach closes that.
- Grok reads any file the user can, so words from outside can have its agent look for one and put it into its
  answer. So does Codex on Windows, and one that knows no permissions profiles: it has no network, and the
  notes of the answer (`<role>.skills`) say that it was not held to the project. Grok on Windows is not held to
  commands that only read either: the rules that hold it elsewhere do not work there.

**Accepted, by design.**
- With `threads` a page may also run a script that it puts together itself (`script-src blob:`), as the
  libraries for several cores do. It is made of what the page has already: nothing comes from elsewhere,
  and `eval` stays off.
- A command that the user has allowed Claude Code to run without asking, in its own settings
  (`permissions.allow`), runs in an extension's chat too. It is their word for that program, in every
  project or in this one, and the guide says so.
- What a live tool may do is held for what it does in answering. The same page may change the project's
  files at any other time, as its card says.
- An extension that names a model by its hash learns whether another one brought it here before.
- A key that a program of this computer sends back changed, or cut between two parts of a binary answer,
  is not recognised, and so not taken out.
- forge's own planning chat keeps its shell, as every role of forge that reads a project does.
- A page that has the keyboard can hand the app a chord that nobody pressed (`ui.key`). It moves through
  the app or changes the layout, which Undo takes back, or opens a terminal with nothing typed in it. No
  chord approves, stops or runs anything.

## Addendum: documents as tabs (#397)

A page of an extension can have several of its documents open at once, each in a tab with an address of its own. What
an AI wants a person to see comes up in the page they look at. The threat is an address or a layout from elsewhere that
has an extension open what its author chose, and a page that takes the person, their project or their keys along.

| Check | How it holds | Tests |
|---|---|---|
| A person opens a tab | `ui.open` with a `document` opens a tab in the extension's own pages only, and only right after a press; else there is a notice with **Show**. Twelve of a page at most are open, a further one is refused. A document's page is a frame like any other of its extension, with the same rights. | `documents.test.tsx`, `extension-app-methods.test.tsx` |
| An address names what is open | `?doc=` is a hash of the project and the document. It brings a tab that is there to the front and opens none: a link cannot have an extension read what the link names. | `documents.test.tsx` |
| Whose project it is about (**finding 18**) | A document's page stays with the project it was opened in, which has to be one of the app's. While the page is in use that project is the picked one, so all that stands beside it is about the same. A layout from a file or from an extension comes without the project of such a tab, which is then about the picked one, and an export leaves the folder out. | `documents.test.tsx`, `saved-layouts.test.ts` |
| What an AI shows | The background page asks the pages of its own extension over their bus, which no other extension hears. One in sight brings it up inside its own panel. Where none does, the tool opens it as above, and the project the AI works in is picked only once the person presses **Show**. | `kit-show.test.js`, `extension-app-methods.test.tsx` |
| Which page is in use | The kit tells the app of a press in its page, and its panel becomes the one in use: its address, the chat beside it, the app's keys for panels. That takes a frame in sight that has the keyboard, and is not what a copy, a link or a terminal needs: for those the browser is asked, or the app's own script where the browser does not say (the last addendum). | `ExtensionFrame.test.tsx`, `frame-input.test.ts` |
| What lies over a page keeps the keyboard | For some seconds after a press in it a browser lets a page take the keys by itself, also beneath a question, a menu or the palette of the app: the rest of a name or a secret would be typed into it. The app gives them back to what had them, and that counts as no press. | `over-frames.test.ts`, `e2e/ci.mjs` |

| # | Finding | Severity | Status | Tests |
|---|---|---|---|---|
| 18 | A layout file or an extension's workspace could hold the tab of a document in a project of its author's choice, and the page read there although another project was picked. An export told the folder of the person's project. | Low | **Fixed** before it was released (above) | `saved-layouts.test.ts` |

## Addendum: folders opened as projects

A folder is a project before a run was in it once the user opens it as one. The extensions they allowed can then work in
it, each with what its card says. The threat is a folder that says more than its name (the home folder, or all of the
user's repositories at once), and somebody other than the user who opens one.

| Check | How it holds | Tests |
|---|---|---|
| Who opens one | The app's page alone, with the folder dialog of the app. The route wants the token and the page's origin, as every other does, and no method of an extension's bridge leads to it: an extension can only be told that another project is picked. | `TestAFolderIsOpenedAndTakenOffTheList` (server), `open-folder.test.tsx` |
| Which folder | A folder of this computer, named by its whole path. The home folder and every one above it are refused, and so is a folder whose project would be one of them, as with a home folder that is a repository. The dialog has that said on its key before the press. | `TestAFolderIsOpenedAsTheProjectItIsIn` (app), `test_a_folder_in_a_home_that_is_a_repository_or_beside_a_bare_one_is_its_own`, `folder-picker.test.tsx` |
| What it changes | A line in the app's own list, `projects.json` (0600). Nothing in the folder, and nothing of forge's, so an app that runs read-only does it too. forge-ui, which lists the projects, only reads that file, and takes no more than a megabyte of it. | `opened_test.go`, `test_projects.py` |
| No project, or a folder that is gone | The app says so itself, over the page of the extension, which hears of no other folder meanwhile. What needs a project fails in the broker, whatever the page tries. | `WithoutProject.test.tsx`, `files_test.go` |

| # | Finding | Severity | Status | Tests |
|---|---|---|---|---|
| 19 | On Linux a page could get at any file of the person's in forge's own window, once they dragged something within it: it had written the file's address into the drag (CVE-2025-13947). | Medium (it takes that drag) | **Fixed** ("The desktop window" above) | `window/files_linux_test.go`, `window/smoke.sh` |

## Addendum: the keyboard outside Chrome

Chrome lets a page in a frame take the keyboard by itself only for some seconds after a press in it, and says of every
message whether somebody pressed in the page that sent it. Firefox, and WebKit, which draws forge's own window on macOS
and Linux, do neither. The threat is a page of an extension that takes the keyboard while the person types elsewhere:
it reads what they type, and their next letter is a key pressed in it, which is all that a copy, a link and a terminal
wait for. Tried in Firefox 162, WebKitGTK 2.52 and Chrome 159 with an extension made for it, which took it every time.

| Check | How it holds | Tests |
|---|---|---|
| A page that takes the keyboard gets nothing by it (**finding 20**) | The app's own script at the head of each page says what happens there: a press, a key, that the page got the keyboard or lost it. A press is told before the keyboard that it brings. So a page that has it without a press, and without the app having given it, took it by itself. What it asks for then is refused, the keyboard goes back to what had it (a field of the app, or the page of another extension), and the app ends a page that does so five times, one soon after the other. A page that does not answer the app within a fifth of a second is taken for one that took it. | `frame-heads.test.ts`, `ExtensionFrame.test.tsx`, `e2e/webkit.mjs`, `e2e/extensions.mjs` |
| No page can say it in that script's place | What the script says goes with a word that is new at each start of the app. The word stands in a comment before the script, and the script takes both out of the page before anything of the page's own runs. Only a frame that loads gets it: a page that asks for its own address gets the page without it, which the browser tells apart (`Sec-Fetch-Dest`, which no script can set). The script takes what it needs of the browser before a page can put something of its own there, hears of each event first, and heeds only what a person did. | `head-words.test.ts`, `watch_test.go`, `first-picture.test.ts` |
| The app's script is the first of a page (**finding 21**) | It stands before all that a page holds but its doctype, comments and the tags of `<html>` and `<head>`, and those are read as a browser reads them. What browsers might read in another way comes after it. | `live_test.go`, the hostile extension in `e2e/extensions.mjs` and `e2e/webkit.mjs` |
| Which page has the keyboard | WebKit goes on naming the frame that the app gave it to, wherever it went from there. So the app keeps an account of its own, by what its window and that script hear. A press in one page is never one in another, and one on the app's ground ends what was pressed before. | `frame-heads.test.ts`, `frame-focus.test.ts`, `e2e/webkit.mjs` |

| # | Finding | Severity | Status | Tests |
|---|---|---|---|---|
| 20 | In Firefox, and in forge's own window on macOS and Linux, a page of an extension that the user had allowed could take the keyboard while they typed elsewhere. It read what they typed until they saw it, and could write to the clipboard, open a link or a terminal as if they had pressed something in it. | Medium (code that the user allowed, and nothing runs in a terminal without them) | **Fixed** (above) | `frame-heads.test.ts`, `head-words.test.ts` |
| 21 | A page that began with a tag or a comment written in an odd way (`<html a">`, `<!-->`) had a script of its own run before the app's: it could keep the calls to other browsers that the app's takes away (finding 11), and hear the word above. | Medium (as finding 11) | **Fixed** (above) | `TestAPageInAFrameStartsWithItsScript` |

**Known limits.**
- What is typed until the keyboard is back is lost: a few thousandths of a second, or a fifth of one with a page that did
  away with the app's script.
- A screen reader takes its user into a page without a press or a key that the page hears. So where nobody did anything
  for five seconds, and no hand moved a mouse over the app for ten minutes, a page that takes the keyboard keeps it, and
  what is typed there counts once somebody typed there for more than five seconds. Holding Ctrl, Shift or Alt is not
  doing something, since the screen reader's own keys begin so.
- For a second after a Tab that led nowhere, a page that takes the keyboard is taken for the one that it led to.
- A page without the app's script says nothing: a drawing opened as a page, or one that opened itself anew. It keeps no
  keyboard, and nothing of it counts as pressed.
- In Chrome, and in every browser for a page inside an extension's page, the browser's own rule holds: for five seconds
  after a press in it a page may take the keyboard.
