# forge dash: the dashboard app

An optional desktop-style workbench for forge: runs, terminals and harnesses in panels you can
dock, float and rearrange. It is one Go program, `forge-dash`, with the page built in. forge works
the same without it; `forge dash` is the only command that knows about it.

How to install and use it is in [docs/dashboard.md](../docs/dashboard.md). This page is for working
on it: how it is built, how it works, and its tests. It was milestone U (#294 to #351).

## Build and run

Needs Go 1.21 or later (it fetches the ones the two `go.mod` name) and Node 22 or later. `forge dash build`
(`scripts/forge-dash-build.py`) offers both when they are missing, into `<data home>/forge/toolchains`,
and on Linux the window's GTK 4 and WebKitGTK 6.0, then builds what `make` builds.

```
forge dash build             # what the build needs (asks first), then the same build as make -C dash
make -C dash                 # the page (web/dist), bin/forge-dash, stamped with forge's version, and bin/forge-dash-window
forge dash open              # start it, or reuse the running one, and open it in a window of its own
forge dash open .            # and with a folder, open that one as a project
forge dash status            # exit 0 when it runs (also when it does not answer), 1 when not; --json for the details
forge dash stop              # stop it and everything it started; exit 0 when nothing ran
forge dash icon              # put it among the computer's programs; --remove takes it away, --json says where it is
```

`forge dash` looks for the program in this order: `FORGE_DASH_BIN`, this checkout's
`dash/bin/forge-dash`, `<data home>/forge/dash/forge-dash` (where `forge dash install` puts the
release's), then `PATH`. Without one it offers the download on a terminal, and otherwise says how to
get it and exits 127.

| Setting | Effect |
|---|---|
| `--tab`, `FORGE_DASH_BROWSER=tab` | a tab of the default browser, not a window of its own |
| `--no-browser`, `FORGE_DASH_BROWSER=off` | print the link, open no browser |
| `FORGE_DASH_BROWSER=chrome` | a Chrome window, not the desktop window |
| `FORGE_DASH_CHROME` | the Chromium-family browser for the Chrome window (else Chrome, Edge, Brave or Chromium) |
| `FORGE_DASH_WINDOW` | the desktop window's program (else `forge-dash-window` beside `forge-dash`) |
| `--port N`, `FORGE_DASH_PORT` | the preferred port (8766); a taken one falls back to a free one |
| `--read-only`, `FORGE_DASH_READONLY=1` | show everything, change nothing |
| `FORGE_DASH_BIN` | the program `forge dash` runs. The app gives the forge commands it starts its own, so a run finds the app that started it |
| `FORGE_DASH_APPLICATIONS` | the folder for `Forge.app` on a Mac (else `/Applications`, then `~/Applications`): for tests, too |

## How it works

- **One app per user.** `open` starts the server detached and records its pid, port and build in
  `<state home>/forge/dash/server.json`, behind a lock; a second `open` reuses it and prints the same
  link. Its log is `server.log` beside it.
- **A desktop window** (`window/`, `internal/browser/desktop.go`, `web/src/lib/desktop.ts`).
  `forge-dash-window` is a Go module of its own: a frameless [Wails 3](https://v3.wails.io) window on
  the system's web view, built without cgo (`-tags purego` on Linux and macOS) so one machine builds it
  for every system, as it does `forge-dash`. `open` starts it first, hands it the link on standard
  input (never a command line) and waits up to 45 s for its `--ready-file`, which it writes once the
  page has found the window's bridge (`window._wails.invoke`); a window that fails, or says nothing,
  gives way to the Chrome window, and `open` prints the window's last words from `window.log`. The page
  is the title bar: `[data-window-drag]` drags the window (`wails:drag`, on the first move with the
  button held), its edges resize it (`wails:resize:<edge>`), and `WindowControls` sends the buttons as
  bare events (`forge:window:minimise` and the rest); the window tells the page it is maximised through
  `window.__forgeWindowState`. A page of another site that gets into the window is sent back to the
  app. What the web view lacks, the app does: exports go through `POST /app/save-file` to Downloads,
  and outside links through `POST /app/open-url`. A page whose process ends by itself is loaded again:
  Wails does so on macOS and Windows, `window/files_linux.go` on Linux, and the page counts how often
  (`web/src/lib/page-ended.ts`). `FORGE_DASH_WINDOW_SMOKE=FILE` makes the window check
  its title bar and buttons, write the result and close (`window/smoke.sh`, in CI).
- **An icon** (`window/programs.go`, `internal/launcher/icon.go`). The window knows how each system wants a program among
  the others, and `forge dash icon` has it do so: `--icon add`, `remove` or `where`. On a Mac it is `Forge.app`, the bundle
  that the window runs from anyway (`bundle.go`), which moves from the state folder to Applications; on Windows a shortcut
  (`startmenu_windows.go`); on Linux the entry that is there already, listed now (`entry_linux.go`). Nothing keeps whether
  it is there but the computer itself, which is asked each time, as people take programs away by hand; `icon.json` in the
  state folder says that it was there once, for `--once`. Its press runs the window with `--start`, or the bundle, and that
  runs `forge dash open --keep` with what `start.json` kept of the last `open`. The window is there before the app is: it
  opens on a page of its own (`window/opening.html`) with Forge's mark, which the app's page goes on with, from where it was,
  until the desk is drawn (`web/index.html`; `web/src/theme/opening.test.ts` holds the two to each other). Folders that are
  let go of on it come after `--start` on Windows and Linux, and as an event on a Mac: the window has `forge dash open FOLDER`
  open each (`window/start.go`, `openFolders`), and goes to the last one. On a Mac it also lists the projects of late
  (`window/recent.go`): the system has them for the menu of the icon in the Dock, and the menu bar for File, Open Recent.
- **A Chrome window** (`internal/browser`). Without the desktop window, `open` gives a Chromium-family browser `--app` and a
  profile of the app's own (`<state home>/forge/dash/window`), so the window has no tabs and no
  address bar; with no such browser, or `--tab`, it opens a tab of the default browser. Either way the
  browser gets `open.html`, a page only this user can read that sends it on to the link, never the
  token on a command line. A snap browser (Ubuntu) reads no hidden folder of the home folder, so its
  page and profile go in `~/snap/<name>/common/forge-dash`. In the window, a link to another site
  goes to `POST /app/open-url`, which opens it in the default browser, where the user is signed in.
- **Local only.** The server listens on `127.0.0.1` and `[::1]`. The link carries a per-launch token, which the page
  keeps in its own storage and sends in a header (`internal/server/enter.go`, `web/src/lib/token.ts`); no cookie holds it,
  since a browser sends those to every port of a host. Every request but those for the page's own files needs it,
  writes must be JSON from the same origin, and the page loads nothing from another host (a Content-Security-Policy says so, and `npm run build` checks it). The
  data server takes no write and answers only the app, with a token of its own. See
  [SECURITY-REVIEW.md](SECURITY-REVIEW.md).
- **forge's data comes from forge.** The app finds forge (the checkout that ran `forge dash`, else
  the usual places), starts forge-ui's JSON server headless with Python, restarts it if it dies, and
  passes `/api/...` through to it. Changes go through `forge` commands. Nothing of forge is rewritten
  in Go. Without forge (or with one older than the app supports, or without Python) a page takes the
  workbench's place and gives the commands that fix it; while the data server is down, a banner over
  the workbench says why and when it tries again.
- **Live updates** come on one websocket, `/app/ws`, on topics: `status`, `prefs`, `terminals`, the
  run list and each run a page shows. The rest a page reads once for each version it is about (`useRead` in
  `web/src/lib/live.tsx`). What forge keeps in files that other programs change too (its settings, profiles, agents and
  skills) is read with `useFresh` (`lib/fresh.ts`) instead: again when its page opens, when the person comes back to the
  window or from a terminal, and after each change the app made. What runs add to as well (a project's findings and
  memory, the counts of the list) has `progressOf` of its runs as its version (`lib/projects.ts`): a word that changes when
  a task goes on or a review is in, so an answer is read again then and not at every heartbeat.
- **What gets lost is asked for again** (`web/src/lib/again.ts`). A browser drops the requests that wait for a
  connection when the computer's network changes, those to this computer too, and tells nobody when it is over.
  A read, a setting and a panel's code are asked for again; an extension's page says what of it did not come
  (`internal/server/watch.js`) and is loaded again (`web/src/workbench/whole-page.ts`). A command is never sent twice.
- **An extension's page that crashed or is stuck** tells nobody either, so the app asks each page twice a minute whether
  it is there (`web/src/workbench/pulse.ts`), and `watch.js` answers. One that is silent for two minutes, or under the
  pointer, says so in its place, with a key that loads it again; a background page comes back by itself, three times in
  an hour. The pages that come from one address share a process, so they stop and come back together.
- **Each extension has a process of its own** where the browser gives one to every site, as Chrome does: its pages come
  from `http://x-<id>-<mark>.localhost:<port>`, a name that leads to the app like its own address
  (`internal/server/names.go`), so one that crashes or never ends its work leaves the others as they are. The page
  first asks at `http://forge.localhost:<port>/ext/~names` whether such a name leads here (`web/src/lib/frame-names.ts`):
  not in every browser, nor through every tunnel. Then the pages come from the app's own address.
- **Terminals live in the app** (`internal/term`): a shell or program on a PTY (ConPTY on Windows)
  keeps its newest 2 MB of output, so a page that reloads finds it running and sees what it missed.
  Each has a websocket of its own that never sends far ahead of what the page has drawn: fast output
  slows the program rather than the page, and nothing is lost. Closing a terminal, or stopping the
  app, ends every process it started (on Unix, every member of the terminal's session; a program
  that leaves it with `setsid` is its own). Read-only mode opens none. A program's questions to its
  terminal (its colours, the cursor's place) get one answer: from the page typed in last, and never
  again from a page that redraws old output after a reload.
- **On the page a terminal** (xterm.js) is a tile of a view (`web/src/workbench/tiles.ts`), split, tabbed
  and floated as any panel, or a tab of the drawer's small panel. Closing a tile leaves its terminal
  running; ending one is a command of its own, and asks first while it runs. Keys go to the terminal,
  except the app's Alt+Shift keys; copy, paste and find are Cmd C, Cmd V and Cmd F on a Mac, Ctrl Shift C,
  V and F elsewhere (Ctrl C copies when text is selected). Ctrl or Cmd and a click opens a link. Settings
  has the text size and how many lines each terminal keeps. What the terminals of a window print is drawn in
  turns (`web/src/lib/terminal-turns.ts`): a frame draws as much as it has time for, the terminal with the keys
  first, so eight programs that print at once do not hold up the window.
- **Settings** (theme, pages, terminals) are kept in `<config home>/forge/dash/prefs.json`, saved
  workspaces in `layouts.json` beside it. Both reach every open window. A new setting is a row of
  `web/src/panels/setting-parts.tsx` on its page and a name in `web/src/lib/settings.ts`, which the
  sidebar's filter and the setting's address go by.

## The workbench

What a person sees and which key does what is in [docs/dashboard.md](../docs/dashboard.md). Here is what
one needs to change it, in `web/src/workbench`.

- **Every view has an address** (`address.ts`), and going to one is the only way the app moves: the bar,
  the sidebar, the palette, a notice and `forge dash open` all do that (`store.ts`, `history.ts`). Going
  somewhere never adds, moves or closes a panel.
- **A page** (`pages.ts`) is a pattern of addresses, a sidebar, a set of tabs and the panels it starts
  with. **A panel** (`panels.ts`) says what it is, its role, and the role says where it goes: a tab of the
  page, the detail pane on the right or the drawer at the bottom. A new panel is one file in
  `web/src/panels` and one entry in `panels.ts`.
- **The arrangement** of a page is dockview's, one for each page and not for each run. A person moves panels
  freely; each change is kept, marks the page Customized and can be undone and done again (`undo-steps.ts`
  words it), and Reset brings the page's own back. What one saves under a name is a workspace.
- **Keys** are in one table, `keys.ts`, which the tooltips, the keys sheet and Settings read too. Alt Shift
  is the app's own modifier, since a browser tab keeps Ctrl 1 to 8, W, T and N. On a Mac Ctrl is Cmd and
  Alt is Option. A terminal keeps every Ctrl key, a field every key that writes in it.
- **Who has the keys** is part of every change. What a key opens has them, what closes gives them back, both
  there and then (`lib/dialog-keys.ts`; Base UI waits for a drawn frame, and what one types meanwhile is lost).
  An element that goes away or moves in the page loses them without a word: `panel-focus.ts` and
  `lib/keys-home.ts` see to that. A dialog that the palette opens has no `autoFocus`. A terminal is there a
  moment after its key: what one types until then waits for it (`type-ahead.ts`).
- **What waits for the person** (`lib/waiting.ts`) is read from the runs and the terminals; a note gives it only
  its words. So it is gone once it is done, and there with its kind switched off too. The bell lists it, and
  `go-to-need.ts` leads to it.
- **What ends late** (an install, a new terminal, a plan) takes a person who has gone elsewhere nowhere: it
  asks `fromHere` (`from-here.ts`) and shows a notice with a key that goes there.
- **Extensions** add panels, pieces of rows and headers, keys and tools: `registry.ts`, `Pieces.tsx`,
  `ExtensionFrame.tsx`. [docs/extensions.md](../docs/extensions.md) has what they may do.

dockview's own keyboard docking, compass and layout history are paid features; the app does not use them.

## The look

One ground, and sheets on it. To change a page and keep that:

- **Every value is a token** (`web/src/theme/tokens.json`), because a theme may change it: never a colour, a
  face or a shadow by hand. `npm run tokens` writes the CSS from it, and `scripts/themes.py` the built-in themes.
- **Two faces.** Inter is for words and for numbers, which stand in columns of equal width. JetBrains Mono is
  for code alone: a path, a branch, an id, a command (`mono-code`). Both come with the app, cut to what it
  needs by `scripts/fonts.py`, so it looks the same on every system. D-DIN Condensed names the models.
- **Space before lines.** Sheets stand apart on the ground, and a part starts with its title. A line is for the
  rows of one list, and for a head that something scrolls under.
- **What is on is a tile with a ring of one pixel**: `tile-on` on a sheet, `tile-raised` on the ground and in the
  groove of a bank, `tab-shown` for the tabs of a page. Never a coloured edge. In a row of choices the tile
  glides to the next one (`components/ui/glide.tsx`).
- **Colour says a state**, with its word beside it. **Light says that something runs**: the halo of its lamp
  (`lamp-live`), what passes along its stage (`bar-live`). Nothing else moves by itself. Glass is for what a machine
  says: a terminal, a session, a command before it runs.
- **The keyboard's ring is on every element by itself** (`index.css`). A list that would cut it off draws it inside
  (`-outline-offset-2`); `outline-none` never stands alone.
- **One primary key in a region**. The others are plain, or ghosts.
- **Motion has three times**: `motion-fast` under the hand, `motion-base` for what opens (`opens`, from where it was
  asked for), `motion-slow` for what crosses the page. Where less motion is asked for they are none, in an
  extension's page too.

An extension's page gets all of it from the kit (`internal/extensions/kit/forge-kit.css`), whose tokens are the same
file's. `~kit/gallery.js` shows its parts, as `#/gallery` shows the app's.

## Development

```
cd dash/web && npm ci && npm run dev               # Vite on 127.0.0.1:5173
cd dash && go run . serve --dev http://127.0.0.1:5173   # the app, its page from Vite; open the printed link
```

In a development build, `#/gallery` shows every part in both themes. `make -C dash check` runs the
page's type check, lint, tests and licence check, then `go vet` and `go test`.

### Tests

| Kind | Run it | In CI (`.github/workflows/dash.yml`) |
|---|---|---|
| The page: type check, lint, unit tests (Vitest in jsdom), licences | `cd dash/web && npm run check` | Page and binary, Linux |
| The Go code | `cd dash && go vet ./... && go test -race ./...` | Go, on Linux, macOS and Windows |
| The desktop window's Go code | `cd dash/window && CGO_ENABLED=0 go test -tags purego,production .` (Windows: `-tags production`) | Go, on Linux, macOS and Windows |
| The desktop window, opened by `forge dash open`, its title bar and buttons tried by its smoke run, a screenshot kept | `make -C dash && dash/window/smoke.sh OUT` (Linux: under a display) | after the end-to-end pass, on each system |
| `forge dash` with the built binary: open, reuse, status, stop, where the token goes | `make -C dash && cd tests && python3 -m unittest test_dash` | Page and binary, Linux |
| End to end: the binary, forge-ui's demo runs and a real Chrome. It opens a run, a confirm dialog and a terminal, then shows every panel in both themes: a panel that fails to draw, a page error, a critical or serious axe finding, a focus stop with no ring, or an animation that keeps going with less motion fails it | `make -C dash && cd dash/web && npm run e2e` | Linux in both themes; macOS and Windows in one |
| WebKit, the engine of the app's own window on macOS and Linux (the passes above and below drive Chrome): every page, each built-in extension and a terminal. A panel with nothing in it, a tab or a key of the header that no pointer finds, or an extension's page that does not fill its panel fails it | `make -C dash && cd dash/web && npm run e2e:webkit` (Linux: under a display) | Linux, and macOS through Safari |
| forge-ui, the data server | `cd ui && python3 -m unittest discover -s tests` | `test.yml` |
| Dependencies | `cd dash && go run golang.org/x/vuln/cmd/govulncheck@v1.11.0 ./...`, and `npm audit --omit=dev` in `dash/web` | Dependencies, Linux |

The app's own window is WebKit on macOS and Linux, and some faults show only there. On Linux, `WebKitWebDriver`
(package `webkitgtk-webdriver`, before Ubuntu 26.04 `webkit2gtk-driver`) opens the app's link in GTK's MiniBrowser,
for scripts, pictures and keys; `xdotool` does the drags, in small steps. Three things that WebKit does otherwise:
`mix-blend-mode` over a terminal's text covers it; under the interface size's zoom `scrollLeft` is a whole number, so
what reads it and writes it back creeps; a drop counts only where the pointer moved once more after it came in.

The end-to-end pass needs Google Chrome (or `FORGE_DASH_E2E_CHROME=/path/to/chrome`) and Python 3; it
keeps its HOME, XDG folders and runs in one temporary folder, and keeps that folder, with a screenshot,
when it fails. `FORGE_DASH_E2E_LAYOUTS=run,terminals` and `FORGE_DASH_E2E_THEMES=dark` make it shorter
(`e2e/pass.mjs` lists its other settings). The manual checks no machine can make, a pass with
VoiceOver and one with NVDA, are in [ACCESSIBILITY.md](ACCESSIBILITY.md).

| Where | What |
|---|---|
| `main.go`, `internal/cli` | the commands |
| `internal/launcher` | one app per user: state, lock, detach, reuse, stop |
| `window/` | the desktop window, `forge-dash-window`: a Go module of its own (Wails 3) |
| `internal/browser` | starting the desktop window, the Chrome window (a Chromium-family browser's `--app`), a tab, and outside links |
| `internal/server` | the HTTP server, its checks, the page and the websocket hub |
| `internal/forgefind`, `internal/dataserver` | finding forge and Python, supervising forge-ui's JSON server |
| `internal/live`, `internal/notify` | what changed in the runs, sent to every page; the notifications |
| `internal/command`, `internal/plans`, `internal/chats` | every change, as a forge command the user saw first; the plans and the chats |
| `internal/harness` | the harnesses on this machine: which, which version, their updates, and Forge's own (`self.go`) |
| `internal/extensions` | finding extensions, checking them, what the user allowed them |
| `internal/prefs`, `internal/layouts`, `internal/themes` | the settings file, the saved workspaces, the theme files |
| `internal/userfile` | reading and replacing the small files kept for the user: links, edits by hand, files that cannot be read |
| `internal/term` | the terminals: sessions on a PTY or ConPTY, their scrollback, streams and clean-up |
| `web/src/theme` | `tokens.json` (the component library's tokens) and the CSS it gives (`npm run tokens`) |
| `web/src/components/forge`, `components/ui` | Forge's own parts, and shadcn's restyled with the tokens |
| `web/src/workbench` | the shell: the bar, the sidebar, the page header, the pages and their panels, the keys |
| `web/src/panels` | what each panel shows, loaded the first time it opens |
| `web/src/lib` | what the panels read and share: forge's answers and their shapes, the live feed, the settings |

### shadcn and ReUI

The parts in `web/src/components/ui` come from shadcn/ui's Base UI sources (`components.json`,
style `base-nova`), restyled with Forge's tokens; the Stepper comes from ReUI. To add one:
`npx shadcn@latest add <name>` or `npx shadcn@latest add @reui/<name>` from `web/` (both need the
registries' hosts, ui.shadcn.com and reui.io), then replace its colours with tokens: the tests fail
on any hex colour, colour function or stock Tailwind colour outside `tokens.json`.

Third-party code and licences: `THIRD_PARTY_NOTICES.md`.
