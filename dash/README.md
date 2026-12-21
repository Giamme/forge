# forge dash: the dashboard app

An optional desktop-style workbench for forge: runs, terminals and harnesses in panels you can
dock, float and rearrange. It is one Go program, `forge-dash`, with the page built in. forge works
the same without it; `forge dash` is the only command that knows about it.

How to install and use it is in [docs/dashboard.md](../docs/dashboard.md). This page is for working
on it: how it is built, how it works, and its tests. It was milestone U (#294 to #351).

## Build and run

Needs Go 1.21 or later (it fetches the one `go.mod` names) and Node 22 or later. `forge dash build`
(`scripts/forge-dash-build.py`) offers both when they are missing, into `<data home>/forge/toolchains`,
and on Linux the window's GTK 4 and WebKitGTK 6.0, then builds what `make` builds.

```
forge dash build             # what the build needs (asks first), then the same build as make -C dash
make -C dash                 # the page (web/dist), bin/forge-dash, stamped with forge's version, and bin/forge-dash-window
forge dash open              # start it, or reuse the running one, and open it in a window of its own
forge dash status            # exit 0 when it runs, 1 when not; --json for the details
forge dash stop              # stop it and everything it started; exit 0 when nothing ran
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
| `FORGE_DASH_BIN` | the program `forge dash` runs |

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
  and outside links through `POST /app/open-url`. `FORGE_DASH_WINDOW_SMOKE=FILE` makes the window check
  its title bar and buttons, write the result and close (`window/smoke.sh`, in CI).
- **A Chrome window** (`internal/browser`). Without the desktop window, `open` gives a Chromium-family browser `--app` and a
  profile of the app's own (`<state home>/forge/dash/window`), so the window has no tabs and no
  address bar; with no such browser, or `--tab`, it opens a tab of the default browser. Either way the
  browser gets `open.html`, a page only this user can read that sends it on to the link, never the
  token on a command line. A snap browser (Ubuntu) reads no hidden folder of the home folder, so its
  page and profile go in `~/snap/<name>/common/forge-dash`. In the window, a link to another site
  goes to `POST /app/open-url`, which opens it in the default browser, where the user is signed in.
- **Local only.** The server listens on `127.0.0.1`. The link carries a per-launch token that becomes
  a cookie; every request needs it, writes must be JSON from the same origin, and the page loads
  nothing from another host (a Content-Security-Policy says so, and `npm run build` checks it). The
  data server takes no write and answers only the app, with a token of its own. See
  [SECURITY-REVIEW.md](SECURITY-REVIEW.md).
- **forge's data comes from forge.** The app finds forge (the checkout that ran `forge dash`, else
  the usual places), starts forge-ui's JSON server headless with Python, restarts it if it dies, and
  passes `/api/...` through to it. Changes go through `forge` commands. Nothing of forge is rewritten
  in Go. Without forge (or with one older than the app supports, or without Python) a page takes the
  workbench's place and gives the commands that fix it; while the data server is down, a banner over
  the workbench says why and when it tries again.
- **Live updates** come on one websocket, `/app/ws`, on topics: `status`, `prefs`, `terminals`, the
  run list and each run a page shows.
- **Terminals live in the app** (`internal/term`): a shell or program on a PTY (ConPTY on Windows)
  keeps its newest 2 MB of output, so a page that reloads finds it running and sees what it missed.
  Each has a websocket of its own that never sends far ahead of what the page has drawn: fast output
  slows the program rather than the page, and nothing is lost. Closing a terminal, or stopping the
  app, ends every process it started (on Unix, every member of the terminal's session; a program
  that leaves it with `setsid` is its own). Read-only mode opens none. A program's questions to its
  terminal (its colours, the cursor's place) get one answer: from the page typed in last, and never
  again from a page that redraws old output after a reload.
- **The Terminals panel** (xterm.js) has a tab per terminal and up to four on screen, side by side
  or in a grid. A tab's × ends the terminal; a pane's − only takes it off the screen. Keys go to the
  terminal, except the app's Alt+Shift keys; copy, paste and find are Cmd C, Cmd V and Cmd F on a
  Mac, Ctrl Shift C, V and F elsewhere (Ctrl C copies when text is selected). Ctrl or Cmd and a click
  opens a link. Settings has the text size and how many lines each terminal keeps.
- **Settings** (theme, layouts, terminals) are kept in `<config home>/forge/dash/prefs.json` and reach
  every open window.

## The workbench

The header holds the layout bank (Home, Run, Terminals, Harnesses), the command field, New run, the
dock toggles, the layouts menu and the settings. The rail shows any panel in the current layout,
where it is or where it was when it closed; it never closes one. Panels sit in the centre grid or in the left, right and bottom docks; drag a tab to move it,
split a group or float it. Each layout keeps its own arrangement.

Every docking action has a key. Alt+Shift is the app's own modifier, so the browser keeps Ctrl+1..8,
Ctrl+W, Ctrl+T and Ctrl+N. On a Mac, Ctrl is Cmd and Alt is Option.

| Keys | Action |
|---|---|
| Alt Shift 1..9 | switch to a layout |
| Ctrl Alt 1..9, 0 | show a rail panel |
| Alt Shift L / J / R | show or hide the left, bottom or right dock |
| Alt Shift ← → ↑ ↓ | focus the next panel that way |
| Ctrl Alt Shift ← → ↑ ↓ | move the active panel that way |
| Alt Shift M | maximise or restore the active panel (centre panels) |
| Alt Shift F | float the active panel, or dock it back |
| Alt Shift O | open the active panel in its own window |
| Alt Shift W | close the active panel |
| Alt Shift PgDn / PgUp | next or previous tab |
| Alt Shift N | start a run |
| Ctrl K | the command palette (#309) |

dockview's own keyboard docking, compass and layout history are paid features; the app does not use
them. A dock holds one group of tabs (split it in the centre instead).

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
| forge-ui, the data server | `cd ui && python3 -m unittest discover -s tests` | `test.yml` |
| Dependencies | `cd dash && go run golang.org/x/vuln/cmd/govulncheck@v1.11.0 ./...`, and `npm audit --omit=dev` in `dash/web` | Dependencies, Linux |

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
| `internal/prefs` | the settings file |
| `internal/term` | the terminals: sessions on a PTY or ConPTY, their scrollback, streams and clean-up |
| `web/src/theme` | `tokens.json` (the component library's tokens) and the CSS it gives (`npm run tokens`) |
| `web/src/components/forge`, `components/ui` | Forge's own parts, and shadcn's restyled with the tokens |
| `web/src/workbench` | the header, the rail, the docks and their keys |

### shadcn and ReUI

The parts in `web/src/components/ui` come from shadcn/ui's Base UI sources (`components.json`,
style `base-nova`), restyled with Forge's tokens; the Stepper comes from ReUI. To add one:
`npx shadcn@latest add <name>` or `npx shadcn@latest add @reui/<name>` from `web/` (both need the
registries' hosts, ui.shadcn.com and reui.io), then replace its colours with tokens: the tests fail
on any hex colour, colour function or stock Tailwind colour outside `tokens.json`.

Third-party code and licences: `THIRD_PARTY_NOTICES.md`.
