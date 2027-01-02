# The dashboard app

[← README](../README.md) · [All docs](README.md)

The dashboard app is an optional workbench for forge on your own machine: your runs, a terminal for
each harness session, and the harnesses themselves, in panels you dock, float and arrange as you like.
It shows everything [forge-ui](forge-ui.md) shows, starts runs without an agent session, and keeps
your harnesses up to date. It is one program, `forge-dash`, with its page built in; `forge dash`
starts it and opens it in a window of its own, and so does its icon among your computer's programs. forge
works the same without it, and forge-ui stays.

<table>
<tr>
<td width="50%" valign="top"><img src="../dash/docs/media/home.webp" alt="Home in the light theme with its widgets open: a box to write in over molten metal set in letters, ways to start below it, then a plan that waits, two runs at work, three chats to go on with, the recent results and the projects."><br><b>Home.</b> A box that becomes a chat, and widgets that open when you want more.</td>
<td width="50%" valign="top"><img src="../dash/docs/media/plan.webp" alt="A plan that waits for approval, in the light theme: its six tasks in four waves on the left, the picked task with its models, the extension it works with and what its agent is told in the middle, the models of the plan by difficulty on the right."><br><b>A plan.</b> Read each task as its dwarf will, change its models and its extensions, then approve it.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="../dash/docs/media/run.webp" alt="A run's page in the dark theme: the area bar and the Runs sidebar on the left, the run's stages and its eight tasks in the middle, the picked task on the right with what it does now and its one try, and its reviewer's session below with a line to steer it."><br><b>A run.</b> Its stages, each task with where it is now, the picked one in full and its session below.</td>
<td width="50%" valign="top"><img src="../dash/docs/media/terminals.webp" alt="A Terminals view that follows a run, in the dark theme: the sessions of its two tasks at work and a shell in the same repository as three tiles, and the sidebar with what each of them is doing."><br><b>Terminals.</b> A view that follows a run: a tile for each task at work, and a shell of your own beside them.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="../dash/docs/media/project.webp" alt="A project's page in the light theme: how its runs ended in the last four weeks, its open findings, memory and models, the table of its runs, and the picked run in the detail pane on the right."><br><b>A project.</b> How its runs go, what is open in it, and the picked run beside the list.</td>
<td width="50%" valign="top"><img src="../dash/docs/media/workspace.webp" alt="A workspace named Review desk in the light theme: a task's diff with a finding under the line it names, the run's verification, its files and findings on the right, and a terminal below."><br><b>A workspace.</b> Panels of your own choice, showing the run picked in <b>Shows</b>.</td>
</tr>
</table>

Every change the app makes is a `forge` command (or the harness's own installer), shown in full
before it runs, and run only once you confirm. Read-only mode turns every change off.

## Install

The app is for macOS, Linux and Windows, with Python 3.9 or later as forge itself needs. forge 0.24
and older have no `forge dash`: [update forge](install.md#updating-all-harness-installations) first.
The app opens in a desktop window of its own, with no title bar of the system's; on Linux that window
needs GTK 4 and WebKitGTK 6.0 (`sudo apt install libgtk-4-1 libwebkitgtk-6.0-4` on Debian and Ubuntu).
Without them it opens in a window of Google Chrome, Microsoft Edge, Brave or Chromium, and with none
of those in a browser tab.

```sh
forge dash install    # download the program for this machine from forge's GitHub release
forge dash open       # start it and open it
```

From then on it opens by its icon too, like any other program: `install` puts **Forge** in Applications on
a Mac, in the Start menu on Windows and among your desktop's programs on Linux ([By its icon](#by-its-icon)).
It also tells you when a newer Forge is out, and brings it when you say so ([Updates](#updates)).

`install` shows what it will download and asks first (`--yes` answers for it, off a terminal). It
fetches the program for your system and processor from the release of the forge you have, checks it
against the SHA-256 the release lists, and puts it in `<data home>/forge/dash/forge-dash` (`~/.local/
share` unless `XDG_DATA_HOME` says otherwise); a file that does not match is not installed. The
releases carry it for macOS (Apple silicon and Intel), Linux (x86_64 and arm64) and Windows (x86_64).
When `forge dash open` finds no program, it offers the download on a terminal; after a forge update it
offers the program that matches.

From a git checkout you can build it instead:

```sh
forge dash build      # the page, dash/bin/forge-dash and its window, dash/bin/forge-dash-window
```

The build needs Go 1.21 or later (when the app needs a newer one it fetches that by itself) and Node 22 or
later with npm. `forge dash build` looks for them, says what is missing, and offers to download it:
the newest Go from go.dev and the newest long-term-support Node from nodejs.org, each checked against
the SHA-256 its publisher gives, into `<data home>/forge/toolchains`. Nothing on your `PATH` changes;
forge uses them only for this build. On Linux it also offers to install the window's GTK 4 and
WebKitGTK 6.0 with your package manager (`sudo apt-get install libgtk-4-1 libwebkitgtk-6.0-4` on
Debian and Ubuntu). It asks first; `--yes` skips the question, and `--check` only says what is there.
Built on a terminal, the app gets its icon as with `install`. With Go and Node already installed,
`make -C dash` does the same build, without the icon.

`forge dash` runs the first program it finds: `FORGE_DASH_BIN`, the checkout's `dash/bin/forge-dash`,
the downloaded one, then `forge-dash` on `PATH`. To remove the app, run `forge dash icon --remove` and
`forge dash stop`, and delete the program and the folders under [Files](#files).

## Open, status, stop

```sh
forge dash open                       # start the app, or reuse the running one, and open it
forge dash open FOLDER                # open a folder as a project, such as . in a repository
forge dash open RUN_DIR               # open one run, by its run directory
forge dash status                     # exit 0 when it runs, 1 when it does not; --json for the details
forge dash stop                       # stop it and everything it started
forge dash icon                       # put it among your computer's programs; --remove takes it away
```

There is one app per user. `open` starts it in the background, prints its link, and opens that link;
a second `open` reuses the running app, and brings its desktop window forward rather than opening a
second one. The link carries a token made for this launch, which only the app's own page in your browser
keeps: anyone else on the machine can see the port, but not the token. A page of the app that was opened
without the link says so, and goes on by itself once you open the link in the same browser.

`open` replaces a running app that is another build (forge was updated or rebuilt), runs in the other
mode (read-only or not) or reads another forge checkout; `stop` ends it. Either way the app's
terminals end with it, so when some are open the command names them and asks first. With no terminal
to ask on it leaves the app running and exits 6; `--force` ends them without asking.

A window that was open while forge was updated goes on with the version it has, and says so: **Load it
again** in its notice, or **Updated, load again** in its status bar, brings the new one. It never does
so by itself, as what you were at would go.

An app that runs and does not answer (it hangs, or the computer is too busy) is not taken for one that
is gone: `open` and `stop` wait 10 seconds for it, then ask whether to end it, as it cannot say which
terminals are open in it. `status` says so too.

| Option | Effect |
|---|---|
| `--tab`, `FORGE_DASH_BROWSER=tab` | open it in a tab of your default browser, not in a window of its own |
| `FORGE_DASH_BROWSER=chrome` | open it in a Chrome window (see below), not in the app's desktop window |
| `--no-browser`, `FORGE_DASH_BROWSER=off` | print the link and open nothing (also, by itself, on Linux with no display) |
| `--port N`, `FORGE_DASH_PORT` | the port to try first (8766); a taken one falls back to a free one |
| `--read-only`, `FORGE_DASH_READONLY=1` | show everything, change nothing (see [Read-only mode](#read-only-mode)) |
| `--no-extensions` (`open`) | open a window with nothing in it that extensions add, at **Extensions**, **Manage**, to turn off one that breaks the app; other windows keep theirs |
| `--force` (`open`, `stop`) | end the running app without asking when it must be replaced or stopped, also with terminals open in it or when it does not answer |
| `--keep` (`open`) | open the running app as it is when it would have to be replaced and has terminals open: what the icon does |
| `FORGE_DASH_CHROME` | the browser for the Chrome window, a path or a command: one the app does not look for (Vivaldi, a Flatpak's command), or one of several |
| `FORGE_DASH_WINDOW` | the desktop window's program, when it is not the `forge-dash-window` beside `forge-dash` (a build of your own) |
| `FORGE_DASH_APPLICATIONS` | the folder for `Forge.app`, when your Mac's programs are not in Applications |

Exit codes: 0 done, 1 not running (`status`), 2 a usage error, 3 the folder cannot be opened, 4 the
app's state folder or its start failed (the message names `server.log`), 6 the running app has
terminals open, or does not answer, and was left running (answered no, or nothing to ask on: `--force`
ends it).

**Quit the app** (in the Settings menu, in the command palette, and Cmd Q on a Mac) does what `stop`
does, from the app. It lists what would end with it: the terminals with something at work in them, the
commands that still run, and what is not saved yet. forge's runs go on, as they run outside the app.
If the app stops or starts again while a page is open, the page says so over what it shows, which no
longer changes. In the desktop window **Start it again** brings the app back where you were; in a browser
the page gives the command that opens it again. The notice goes by itself when the app answers again.

If a window itself stops, through a fault of the app or of an extension, it says so and what went wrong. Your runs
and terminals go on. **Load it again** brings the window back. When it stops each time, **Start without extensions**
opens it at **Manage** with nothing in it that extensions add: turn off the one that did it, then press **Start with
them**. **Copy the details** has what a report of the fault needs. The palette has **Start this window without
extensions** too, to see whether one of them slows the app down.

The process that draws the window can end as well, above all when an extension took all the memory there was. In the
app's own window the page then comes back by itself, and a notice says so; a browser waits until you load it again.
After two in a row the window does not start the app once more, but shows the page with those ways on.

### By its icon

Forge is among your computer's programs, and its icon opens it with no terminal:

| System | Where it is |
|---|---|
| macOS | `Forge.app` in Applications, so the Finder, Spotlight and the Dock have it. Where you may not write to that folder, or it has another Forge, it goes into the `Applications` folder of your home folder |
| Windows | **Forge** in the Start menu, from where you can pin it to the taskbar |
| Linux | **Forge** among your desktop's programs, by an entry of its own: `~/.local/share/applications/io.github.giamme.forge.desktop` |

`forge dash install` and `forge dash build` put it there the first time. `forge dash icon` does so at any time, and
`forge dash icon --remove` takes it away again; Settings, About has both, in its line **Icon**. Once you took it away
no update brings it back. On a Mac you may also move `Forge.app` to another folder, and it goes on being brought up to
date there.

A press on the icon starts the app with the options of your last `forge dash open`, through your own shell, so that
`claude` and `codex` are found as in a terminal. The window is there at once, with Forge's mark, and the app comes into
it as soon as it has started; when it does not start, the window says why, and can try again. A window that is open
comes forward as you left it, and so it does for `forge dash open` in a terminal. The icon never ends anything: an app
from before an update that still has terminals open is opened as it is. The icon opens the app's own window
([below](#the-window)), so it needs that one: a browser's window has none.

A folder that you let go of on the icon opens as a [project](#projects-the-library-and-settings), and a run's folder
opens the run: on the icon in the Dock or in Applications, on the shortcut in Windows, and where your Linux desktop lets
you drop files on a program. You can let go of several, and the last one shows. On a Mac the Finder's **Open With** has
Forge for folders too. A double click on a folder does what it always did: Forge never takes that over.

On a Mac the projects that you worked in last are in the menu of Forge's icon in the Dock, also while Forge is not open,
and in the menu bar under **File, Open Recent**.

### Updates

Once a day the app looks for a newer Forge. When one is out the bell tells you, once, and the status bar goes on
saying so. A press there leads to Settings, About, which says which Forge you have and what is new in the next one. In
a Mac's menu bar **Check for Updates…** looks at once, and so does "update" in Ctrl K. Where nothing answers, as on a
computer that is offline, About says how old the last answer is, and the app looks again within half an hour.

**Update…** shows the exact commands and runs them once you agree. They go the way that Forge came to you:

| forge comes from | What **Update…** runs |
|---|---|
| npm | `npm cache add` for the new forge, `npm install -g` and `forge install`, then `forge dash install` for the app |
| a git checkout | `forge update`, then `forge dash install`, or `forge dash build` when the app was built in the checkout |

An app that is behind its forge, such as after an update of forge in a terminal, comes alone. The update waits for
forge's runs at work, also while they check what their agents made, and for plans and chats, and ends nothing: the app
that is open goes on as it was. Then a question offers to start again, and lists what would end with that: the
terminals with something at work in them and what is not saved yet. **Start again** brings the new Forge in the same
place, on the page where you were. With **Later** it comes the next time the app starts; until then About has **Start
again…**. It has that too once you updated forge and the app in a terminal, which the open app notices within seconds.
In a browser, quit the app and open it again.

The new forge is fetched before the old one makes room for it, so an update without a network changes nothing. One that
is cut off, because you quit the app or the computer goes off, leaves the Forge that you had: the app puts it back at
once, or as it starts the next time, and then the bell says so.

Where Node came with its own installer, as on many a Mac, npm keeps forge in a folder that only an administrator may
change. The app asks for no password, so About has **Open a terminal** then: one of Forge's own, with the command and
its `sudo` typed in. Press Enter there.

After an update a Mac asks again before a program in one of Forge's terminals may use the microphone, say, also where
you allowed that before. It knows a program by its signature, and each Forge has one of its own.

**Skip** passes over one version. No update of Forge comes by itself, whatever Settings say for the harnesses. The
daily look is part of the one for [the harnesses](#harnesses) and goes off with it. It also heeds what turns forge's
own check off: `FORGE_UPDATE_CHECK=off`, or your answer to `forge setup`. **Check for updates** in About looks all the
same.

### The window

`open` shows the app in a desktop window of its own, `forge-dash-window`, which `forge dash install`
puts beside the app. It is the system's own web view (WebKitGTK on Linux, WebKit on macOS, WebView2 on
Windows) with no title bar of the system's: the app's header is the title bar. Drag the window by it,
double-click it to maximise the window (on macOS, what your system's setting for a double click says),
and resize the window from its edges, down to 640 by 480 pixels. On Linux and Windows the minimise,
maximise and close buttons stand at the header's end; on macOS the window keeps its own three, at its top
left. All of this works while a question or the palette is open, too. A link to another site, such as a
harness's documentation, opens in your usual browser. Closing the window leaves the app running, and its
terminals with it: on Linux and Windows the first close says so once, with Quit beside it.

The window opens as you closed it: as large, where it stood, and in the colour of your theme. The first time, and
when the screen it stood on is not there, it opens in the middle of your first screen, no larger than fits there. On
a Linux desktop with Wayland the desktop itself says where a window opens. What the system draws in it, such as the menu
over a text and a Mac's three buttons, is dark or light as your theme is, also when the rest of your desktop is not. So
are the system's dialogs, but for those of Windows, which have the colours of Windows in every program.

Two fingers that pinch, on a trackpad or on a screen, go nearer and farther on what is a canvas: a run's 3D map, the
Architecture map, a board, a drawing or a model. Everywhere else they leave the window as it is.

On a Mac the window is a program like any other, **Forge**, with its icon in the Dock and a menu bar that has
the app's commands with their keys. Closing the window leaves Forge in the Dock, and a press on the icon brings
the window back. The icon has the number of what waits for you as well, once you let Forge notify you
([Notifications](#notifications)): without that macOS shows none. Cmd Q ends the whole app, and asks first only
when something would end with it. To keep the icon in the Dock for good, choose so in its menu, under Options.
The program is `Forge.app`, in Applications or, once you took it out there, in the app's state folder; each
start brings it up to date. What you type stays as you type it: for Forge the smart quotes and dashes of macOS
are off, which would make one long dash of the two in `--flag`.

On Windows the window's button in the taskbar has Forge's name and icon, and the number of what waits for you. Pinned
(in its menu, **Pin to taskbar**), it opens the app as the one in the Start menu does. On Windows and Linux a right
click on the header brings the window's own menu, as on any title bar.

The window behaves like a program and not like a web page. The pointer is an arrow, and a text cursor only over sentences,
code and what a machine says. A right click brings a menu where words can be cut, copied or pasted: in a field, and on
words that you marked (on a Mac also on a word of a sentence, to look it up); a row has its own menu there, which the menu
key or Shift F10 opens too, and on a Mac Control Return. A middle click on a row, or one with Ctrl or Cmd held, goes there
in the same window.

**Show in Finder** brings your file manager to the front with a file or a folder picked where it lies: on Windows it is
**Show in File Explorer**, on Linux **Show in the file manager**. It is on the notice about a file that Forge saved, in the
menu of a project and beside its folder, and as a key with a folder on it beside the other files and folders of this
computer that a page names. It opens nothing itself.

On Linux the window has round corners and a soft shadow, as GNOME's own programs have them; a desktop that cannot draw
them gets plain corners. Forge goes dark and light with the desktop, also while it is open, unless you chose one of the
two in Settings.

The graphics card draws it, also Nvidia's, which a window like this often leaves out: the processor then paints all of it
for the smallest change. Should the card not manage, the window closes once by itself and is there again a second
later, drawn by the processor, and stays with that until the card's driver or WebKitGTK is another version. Its log,
`window.log` in the app's [state folder](#files), says which of the two it is. Start the app with
`WEBKIT_DISABLE_COMPOSITING_MODE=1` to leave the card out yourself.

Ctrl F (Cmd F) looks for words on the page. It goes through the panel in use first, then through the others from
the left, and in a long table or diff through the rows out of sight too. Enter goes to the next place, Shift Enter
to the one before, Esc ends the search and leaves the words marked. It goes through the page of an extension as
well; Design, Architecture, a log in CI and a terminal have a search of their own, which opens in its place.

What a browser does that this window does not:

- **Panels in a window of their own** (Alt Shift O): the desktop window opens no second window, so
  the command is left out there. A panel can still float inside the window.
- **Downloads**: an export (a workspace, a run's report) is saved in your Downloads folder, and the app
  says where and shows it there.

If the desktop window cannot open (on Linux without GTK 4 and WebKitGTK 6.0, or with no display),
`open` says why and opens a Chrome window instead: a browser's app window, with no tabs and no address
bar but with the thin title bar your system draws. The app looks for Chrome, then Edge, Brave and
Chromium, where each installs on your system (on Linux, on `PATH`), and opens the window on a browser
profile of its own, in its state folder: it remembers the window's size and place, and it has none of
your sign-ins, bookmarks or extensions. With none of those browsers, or with `--tab`, the app opens in a
tab of your default browser, and `open` says so. `FORGE_DASH_BROWSER=chrome` skips the desktop window.

On Ubuntu, a browser installed as a snap (Chromium, and Firefox as the default browser) cannot read
the hidden folders of your home folder, so the app puts the page that opens it, and the window's
profile, in the snap's own folder, `~/snap/<name>/common/forge-dash`.

### The first launch

The first time it opens, five steps come before the workbench. **Skip setup** ends them at any of them, and Enter goes
on. Nothing is installed or changed before the confirm dialog has shown the command, and no extension comes on before you
accepted its card. A window that opens to show a run shows the run; the steps come the next time then.

1. **Look**: the theme, and light or dark, put on as you pick them. Settings: Theme has the rest.
2. **Harnesses**: the agent CLIs on this machine, each with its version, and what is missing for forge to use one.
   **Link forge** puts forge's skill into them. The others forge works with are listed too, with the models each runs and
   **Install**, which runs the harness's own installer (npm, Homebrew or its script, whichever you pick). When npm or
   Homebrew is not on the machine, the app says so instead, and what to install first.
3. **Models**: the profile that says which models write, check and plan. Each one is told in words, with what it needs
   that is not here. forge runs a model on the harness it names for it and does not look for another, so a profile that
   needs a missing harness would stop at once: then **Make one that does** starts a profile from the models you have, and
   asks to use it. Below, folded away, are all the models the harnesses here can run, from `forge models`, which asks the
   harnesses for their own lists the first time.
4. **Extensions**: those that come with Forge (Architecture, CI, Design, GitHub and SVG Studio), what each is for, and what
   it uses that is not on this computer. **Turn on** shows the extension's card, the same as [on its page](#extensions), with
   the skill that it brings for your agents; **Allow and turn on** accepts it, and its tile is on the bar when Forge opens.
5. **Start**: what to do first (sign in to the harness you installed, describe a change, open a terminal, find more
   extensions), and the projects forge has run in.

Settings: About shows the setup again, and the Library keeps the last two lists under Models: **Profiles** and **On this
machine**, which groups the models by family (opus, sol, gemini-pro...) and has a filter by name and by harness,
**Latest only** (on by default: the newest version of each family on each harness), **Scan again** to ask the harnesses
again, and **Update lists**, which has opencode fetch its list from models.dev first.

**New profile** makes a model profile of your own. It starts from one you choose, or from **one model for everything**:
that model then writes, checks and plans, with more effort for harder work. A model whose harness is missing here is taken
on one that has it, when there is one. Then change what you like: who writes and who reviews a task at each difficulty,
the planner and the final reviewer, picked from the models this machine can run (the arrow keys go through them, Enter
picks), and what happens to work that does not pass: which findings hold it back, how often a run tries again by itself,
after how many failed tries a stronger model takes over, whether a task gets a last try with more effort on the strongest
one, and whether the reviewer [repairs small findings](reviews.md#fixes-in-review-opt-in) itself (forge's own profiles have
both on). The gates, the budget and the other policies of the one it starts from come along. In the list, **Use** makes a profile the default, and its menu copies it, goes without a default,
and changes or deletes one of yours. Each is a `forge config profile` command, shown first, and a deleted profile can be
brought back from the notice.

After the setup, a short tour points at the bar, the sidebar, the page header and dragging with Undo,
one card at a time; **Skip** or Esc ends it, and it does not come back by itself. **Take the tour** in
Settings: About, and in the command palette, shows it again.

When the app cannot find forge, or finds one older than 0.24, or finds no Python, a page takes the
workbench's place, says where it looked, and gives the commands that fix it.

## The workbench

Down the left edge, the **area bar**: **New chat** at the top, then the seven areas (**Home**, **Runs**,
**Projects**, **Terminals**, **Library**, **Extensions**, **Workspaces**), and the bell and **Settings**
at the foot. A tile goes to its area, where you last were in it; a second click goes to the area's
first page. Names show in a tooltip with the key; **Names on the bar** (off unless you turn it on)
puts them under the icons.

Below the areas sit **your own views**: **+** (or **Pin to the bar** in a page's menu) adds one, with a
name, what it opens (a workspace, the page as it is, the page's address, a run filter such as **Runs
that need me**, or a project) and an icon from 28 of the app's own. A view opens the same address every
time; the first two take Ctrl 8 and Ctrl 9, and the bar holds twelve. Drag one to move it; a right click (or
the menu key) renames it, changes its icon, moves it or takes it off the bar, which deletes nothing it opens.

Beside the bar, the **sidebar** lists the open area's items: the runs by
state, the projects, the terminals, the library's pages, the extensions and their panels, your
workspaces, the sections of Settings. A press on a group's name folds it. What is open stays in sight, in a
folded group too, and the filter field above the list looks into every group. The sidebar remembers its
width per area, and hides with Ctrl B (Home has none).

Every page has an **address**, shown in the status bar (a click copies it) and in the browser's
location: `#/runs/<run>/changes?task=<task>` is one run's Changes tab with a task picked. Back and
Forward (the page header's arrows, Alt ← → or Cmd [ ] on a Mac, the mouse's side buttons) go through
the addresses you saw. An address that shows nothing goes to the nearest page above it, and says so.
What takes a while (an extension to install, a terminal, a plan) shows by itself while you are still on
the page you asked from. If you have gone to another page by then, you stay on it, and a notice with
**Show** says that it is ready.

The window's title says the place in words, and first how many notices you have not read:
`(3) Add CSV export · Runs · Forge`. The app opens at the place where you left it.

The **page header** says where you are (the area, the page, the item, the tab), and holds the page's
tabs, **Add panel**, the switches of the detail pane and the drawer, and the page's menu. A page has
three regions: the main area (its tabs, and any panel you split beside them), the **detail pane** on
the right (what follows the selection: the inspector, a harness, a skill) and the **drawer** below
(terminals, the session, the planner). Each panel declares a role, and the role decides its region.
**Add panel** lists every panel with what it shows and where it opens: those of the area you are in
first, then the extensions', then the rest by part of the app. Type to find one. Enter adds it, and
Ctrl Enter adds it and keeps the list open, to fill a page in one go.

Going somewhere never rearranges a page, and what you were writing on it and where you had scrolled
are there when you come back. Each page keeps one arrangement (every run's page shares one; **One
arrangement per project** keeps one per repository): drag a tab, from the page header or a group, to
split, move or float it. Where it would land is lit, and says in words what comes of it ("Changes,
right of Tasks"); at the very edge of the page it takes that whole side. The page then shows
**Customized** with **Reset** beside it (Reset can be undone from its notice). A panel opens on the page it belongs to; a panel you closed comes back where
it was. Each change of an arrangement (a move, a split, a close, a float, **Add panel**, a Reset)
says what it did with **Undo** beside it ("Moved Changes beside Tasks"), and the page's menu undoes
the last 20, newest first; going somewhere is no change, and an **Undo** pressed on another page goes
back to the page it is about. A panel's menu also opens it in a window of its own, to keep on another
screen: that is no change to the page, and the panel is back in its place when the window closes. The
app's keys work in that window too: those about a panel act on the one in it, and any other brings the
app's window to the front with what it shows. **Maximise** (or a double click on its tab) gives a panel the
whole page: the detail pane and the drawer close under it, and are back with **Restore**, or as soon as you
ask for one of them.
**Lock this page** (in the page's menu) stops a drag, a resize, a float or a close on that page; a key
that would change it says that the page is locked, with **Unlock** beside it. An
update that gives a page new panels shows them on a page you left as it came, and leaves one you
arranged alone (**Reset** has them); there, a panel an update took out leaves its place with its name
and **Remove it**, rather than moving its neighbours.

A **workspace** is a page of your own: any panels, anywhere, kept under a name at its own address
(`#/workspaces/<id>`), and going somewhere else never changes it. The **Workspaces** page shows each one
as a small picture of its arrangement, with the ways to a new one below: six ready ones, each for a job
(**Watch the runs**, **Review desk**, **Session and run**, **Plan with the project**, **Second screen**,
**This machine**), a blank page, an exported file you choose or drop there, and the layouts of the
earlier app (Home, Run, Review, Terminals and the rest). **Save as a workspace** in any page's menu keeps
that page as one. A workspace's menu renames, duplicates, exports or deletes it (with Undo), and **Keep
as it is now** makes its present arrangement the one Reset brings back. **Shows**, in the page header,
picks the run its panels show; the address names it, and the workspace comes back to it. An extension's
layouts are workspaces too, which you can copy to make your own.

The first time this version starts, it moves what the earlier app kept: a built-in layout you had
changed becomes a workspace named after it, a layout you had saved is a workspace already (as you left
it, marked Customized), and **Labels on the rail** becomes **Names on the bar**. The earlier settings are
kept, unused, until the next release. A sheet, **What moved**, then says where each thing you used is
now, each a link: your layouts, the rail's entries and the earlier layouts, with **Take the tour**
beside **Got it**. **What moved** in Settings: About, or **Show what moved** in the palette, shows it
again.

A click on a run in a list picks it: where a panel on screen follows the picked run it shows there,
and on Home, where none does, it opens the run. Enter or a double click opens it. A panel that waits
for a pick (a run, a task) lists what there is to pick, in place.

| Page | What it holds |
|---|---|
| **Home** | no sidebar: a box that begins a chat or a run, ways to start, and the widgets, each a tile that opens: **Needs you**, each item answered in place or put aside; the runs and plans at work, with what each agent does now; the chats to go on with; recent results; your projects and harnesses. Before the first run: how a run goes, and what is still to settle |
| **Runs: All runs** | Table (every run in rows, or as blocks) and Cloud; the selected run and the filters in the detail pane |
| **Runs: a run** | a strip with the run, its stage (Goal, Plan, Approval, Work, Review, Shipped) and what comes next; the tabs Tasks, Map, Changes (the diff with its files), Verification, Conversation, Chat (the one that started it) and Controls (with what stays of the run); the picked task, the inspector and the change log; the session and terminals below |
| **Chats** | every chat, with Forge or with an extension; each on its own page, with the whole width for it |
| **A plan** | the plan that waits, with each task in full and its settings beside it; one being made stays in the Runs sidebar; approved, the app goes to the run's page |
| **Projects: all of them** | a table: what each one does now, how its last runs ended, its open findings, its memory and its last run |
| **Projects: a project** | a strip with the folder, the branch, a terminal in that folder and **New run here**; the tabs Runs, Findings, Memory and Worktrees, then the extensions' tabs; what you pick there in full beside it; triage; terminals |
| **Terminals** | views (Scratch, and your own), each tiling its terminals; the sidebar lists the tiles in the view, the other sessions and those that ended today. A view with no tile offers each harness, a shell, the sessions still running and the runs at work to follow |
| **Library** | Models, Skills, Agents and Harnesses, each with its tabs, and the picked one in full beside them; the sidebar counts harness updates that are ready |
| **Extensions** | Views (each extension's panels) or Manage (all of them, and a page for each) |
| **Workspaces** | all of them, yours and then the extensions'; each a free arrangement with the run it shows |
| **Settings** | the app, forge's configuration, harness defaults and storage |

Every action has a key. In the app's own window the areas are on Ctrl 1..7; in a browser tab, which
keeps its Ctrl keys, they are on Alt Shift 1..7 (Option+Shift on a Mac). Both work in both; a
terminal keeps every Ctrl key for the shell. They work while you write in a field too, except those that
write there: `?`, and on a Mac the Option ones. On a Mac, Cmd takes the place of Ctrl in this table and
Option that of Alt, and a terminal leaves the Cmd ones to the app.

| Keys | Action |
|---|---|
| Ctrl K (Cmd K) | the command palette: every place, panel, run and action, by name; a sentence starts a run |
| ? | every key, outside a text field |
| Ctrl F (Cmd F) | look for words on the page, in the app's own window: a browser has a search of its own on this key. F3 and Shift F3 (Cmd G and Cmd Shift G) go to the next place and to the one before |
| Ctrl , (Cmd ,) | the settings (on a Mac in the app's own window: in a browser the key is the browser's) |
| Ctrl + / Ctrl − / Ctrl 0 (Cmd) | the interface size: one step bigger, one smaller, back to 90% |
| Ctrl 1..7, or Alt Shift 1..7 | go to an area of the bar |
| Ctrl 8, Ctrl 9 | open your first two views on the bar |
| Ctrl B or Alt Shift L | show or hide the sidebar |
| Ctrl J or Alt Shift J | show or hide the drawer |
| Alt Shift R | show or hide the detail pane |
| Alt Shift ← → ↑ ↓ | go to the next panel that way, the detail pane and the drawer too, and past the last one on the left to the sidebar; the cursor comes back to the field it left. With Ctrl, move the active panel that way |
| Alt Shift M / F / O / W | maximise, float, open in a window of its own, or close the active panel (in the app's own window on a Mac, Cmd W ends the terminal in front, then hides the drawer, or closes the window when there is neither, and Cmd Shift W always the window) |
| Alt Shift Page Up / Page Down | the tab before, the tab after |
| Space / Shift Space, or Page Down / Page Up | read on and back in the page you went to, with no press in it first; Page Down and Page Up also from the field of a chat, through what was said. Home and End go to its start and its end, ↑ ↓ line by line. Where the page is a table, they go from row to row, Enter opens the row that is picked, and Tab goes on past the table |
| Ctrl Z / Ctrl Shift Z, or Alt Shift Z / Y | undo the last change of the page's arrangement, or do it again |
| Ctrl A | mark the words of the panel you are in, to copy them |
| Alt Shift N | start a run (on a Mac also Cmd N, in the app's own window) |
| Alt Shift A | go to what waits for you, one after the other (on a Mac also Cmd Shift A, in the app's own window) |
| Alt Shift T | open a terminal (on a Mac also Cmd T, in the app's own window) |
| Alt Shift D / E | split the terminal in use to the right, or down (on a Mac also Cmd D / Cmd Shift D there) |
| Ctrl O (Cmd O on a Mac) | open a folder as a project, in the app's own window: a browser opens a file with it |

The **command palette** (Ctrl K, or **Search or go to** in the page header) opens with a short list: where
you were last, the commands that fit where you are, and your terminals. Type, and it finds the rest by any
words of theirs, also with a letter or two wrong: every place (the areas, the tabs of the run and the
project you are on, each sidebar's items, your views on the bar), the commands under **Do**, then
settings, terminals, runs, tasks, projects, skills, agents, models and harnesses. **Do** has every key's
command, what the menus of the page, its view and its terminals do (rename, duplicate, pin, add a panel,
open a harness in the folder you are in), and **Undo** with what it undoes. For the run you picked it has
what that run's page offers: take it into your branch, try again, go on, have it reviewed, plan a fix or a
follow-up, and, while it works, pause it or stop it. On the run's own page the first of these is there
before you type. Each asks first, as its key does. What the extensions offer for the run, the task or the
project you picked is there too. The line at the bottom has the address of the marked place,
and what Enter does; when Ctrl Enter does something else, such as opening a panel beside the active one,
it says so. A setting opens on its page, in sight and marked. A name always leads to one place. An address
or a whole link to the app, typed or pasted, goes to what it shows. A goal written there in a few words
starts a run: it opens on Home, and what you were writing there comes back with Undo.

The app fits a narrow window. Under 1,100 pixels the sidebar lays over the page instead of taking room
from it: Ctrl B or the page header opens it, and it closes once you pick something, press Esc or click
beside it. Under 900 pixels the detail pane does the same. The bar stays; a larger interface size
counts as a narrower window. Half of a small screen (640 pixels) is enough: a page's tabs scroll where
there is no room for all of them, the header stays one row, whose keys leave out their words, and
nothing else runs out of the window. An area with nothing in it yet (no runs, no projects, no extension
views, an empty workspace) says what goes there, with a way to start.

## Runs

The sidebar lists your plans, the runs at work, those that wait for you (a question, a decision, or a
run that stopped before its work was done or did not get into your branch, as on Home) and the last
thirty that ended. A run whose work is done says where that is: **In main**, or **Not in main** once it
was to go there and something stood in the way. **All runs** has two tabs. **Table** has a row for each
run: its state, its repository, its tasks, the final review, the checks after the last merge, its
models, how long its agents worked and when it last changed. The rows stand under their repository,
their state or their day, each heading with its totals. Find runs by the words of their goal, repository
or branch, and keep one state with a press; **Filters**, beside the selected run, has the rest
(repository, start, kind, model, final review), and each filter that is on stands over the table, to
take off. A run in several repositories stands under a heading with the names of all of them, and the filter for any of
them keeps it. **Columns** picks what the table shows, a heading sorts it, and an edge between two headings
can be dragged. The same runs also show as blocks by repository, each with a mark for each task, how it
ended and how long ago.
**Cloud** is forge-ui's run cloud in its five layouts. Opening a run shows its page.

### What comes next

Under its stages, a run's page says in one sentence where the run stands and why, with the one key that
moves it on. What waits for you stands on Home too, under **Needs you**, with the same words and keys. **Not
now** puts a run aside there until something changes in it, and a plan for good: it stays in **Runs**.

| The run | The app says | and offers |
|---|---|---|
| has a question | the task's question, with what waits for its answer | a field for the answer, or the choices the task gave |
| has a failed task to decide on | what its review found | more tries, the files it lacks, a lower bar, another model, parts instead of one task, or its work as it is |
| has a task whose review wants a file changed that another task has, and is still to change | whom it waits for, and for which file. forge reviews it again by itself then, so nobody is asked; the task's own page lets you decide before that | what the rest of the run needs |
| waits for a step outside forge | what to do, and where | **It is done** |
| has a plan to approve | that nothing runs before that | **Review plan** |
| has tasks that broke | why, in words: a failed review, a conflict and in which files, an error, a time limit | **Try again**, which goes on from the task's own work |
| has a task that a planner splits for you | which one, and for how long | **Stop it**, which leaves the task as it was |
| was stopped, or its process went away | how much is left | **Go on** |
| met a usage limit | which one, and when it lifts. A run that waits for it goes on by itself; one that lifts in more than six hours waits for you | **Go on** |
| met a harness that is not signed in | which one | **Sign in to Claude** (or Codex), a terminal with the command typed for you, then **Go on** |
| has a review of several tasks that is not clear | what it found | which of the tasks puts it right |
| has several tasks that one review cannot read together | that they changed the same lines, or are too much for one | **Review each alone** |
| has checks that fail, or a final review that asks for changes | how many | **Plan a fix**, with the goal written from what failed |
| passes its checks alone, and fails them together with your branch | how many tests fail, and that your branch is as it was | **See what failed**, and **Plan a fix**, which starts where the two are together |
| has a final review that says nothing clear, or that does not count since files changed while it read them | which of the two | **Review it again**, or **Take it into** your branch without one |
| has a final review that never took place, since its model was not signed in or had no usage left | which of the two, and when a limit lifts | **Sign in to Claude** (or Codex), and the same once more |
| is done | the size of the change, whether checks and review pass, what a review that passed it found all the same, and why it lets a bad finding through | **Take it into** your branch, a review of the whole, **See how it looks** where forge took pictures of its pages, **Plan a follow-up** |
| is the first part of a larger goal | which part comes next | **Plan the next stage** |
| was merged on GitHub, and your own branch does not have it yet | the branch that has it, such as `origin/main` | **Bring main up to date**, a terminal with the `git pull` typed for you |
| is in your branch | the branch | the next stage, if the goal has one |

Each key shows the `forge` command it runs first. A task of a run that has stopped can be tried again,
answered or taken as it is too: the app then starts the run again with it. **Take it into** merges the run
with a copy of your branch and runs the project's checks on both together; your branch moves only when they pass.
Where the run's profile names a final reviewer, **Have it reviewed as a whole first** is ticked there: take the tick
away, and the run goes in without that review, or over one that asked for changes.
When both changed the same lines, a terminal opens with the merge typed for you. A fix, a follow-up and
the next stage are new runs that start from the work of this one, and each of the two names the other.

### A run's page

**Tasks** has a line for each task: its state in words (what its agent does now and for how long, why it
waits, or how it ended), its models, tries and findings. The counts above keep the tasks of one state, and a
plan that has groups shows each under its heading. **Task**, beside it, has the picked one: what happened,
the ways on (**Try again**, **Another way** with a word to it or another model, **Split it into parts**, **Take
it as it is**), what its last review found, each try with its session and its review to read (and what it asked,
with your answer), what it was asked to do, and how forge runs it (the model of its next try, its retries, which
findings send it back, its agents and skills).

**How it looks** has the pictures that [forge took](decomposed-runs.md#what-a-change-looks-like) of the task's pages: each
page small, and whole after a press, with a key for each time it was taken. **Before** the task, **At work**, when its dwarf asked to see it, **In review**,
**Merged**, and **Wanted**, the picture that its brief names. They lie on one another, so what changed shows as you go from
one to the other; hold the picture down to see for a moment how it was, and go from page to page with `←` and `→`. The
run's own page has the same for all of its tasks, before the run and now, and a run that is done has **See how it looks**
among its keys. A group with [one review for all of its tasks](reviews.md#group-review-opt-in) has one set of pictures too: it
stands on the page of each of these tasks, and on the run's once the group has merged. What the review of the whole run saw
stands there as well, and in **Inspector** under what it found. Where a script failed, the task says how, and where to read
what it printed.

Under the pages stands what stood out on them: a button that a click does not reach, a file that did not load, an empty
page. What the change brought comes first, and what was so before is one press away. A press on one shows its page, where
the same stands beside the picture. A run that is ready to be taken in says it in a sentence, so you know before you take
it. None of it stops a run: it is for you and the reviewers to judge.

Where nobody saw the pages that a task changed, that stands in their place, with the reason: this computer has no browser, or
the pages need the project's own server, which forge starts only once you let it. **Let forge start it** asks for that with the
command, and counts from the next review on. A run that is ready to be taken in says it too.

**Inspector** has the numbers: each try with its models, times, tokens and verdict, the checks its criteria
name, the run's goal, totals and critical path, and the exact prompt of each step, to copy. **Run** there has what the review
of the whole run found, each finding with a key to its place in the diff, and with a word on
[what it takes](reviews.md#what-holds-a-whole-run-back) where ordinary use does not bring it about. **Change log**
lists the run's changes as sentences, each with who made it: you, a terminal, or forge.

A large task can be [split into parts](decomposed-runs.md#splitting-a-task-into-subtasks): by the planner, when
it writes the plan, or later by you. **Split it into parts**, on a task that stopped, asks the planner of the
plan, or another that you pick. It reads the code and what went wrong so far while the rest of the run goes on,
and the run goes on with the parts by itself. A planner may also keep the task in one piece: the app then says
why, and the task has its other ways on as before.

Each part is a task like the others here: its line stands under its task's until all of them are in, it has a
page of its own that leads back to its task, and it asks, breaks and is tried again in the same places and with
the same keys. The task says how many of its parts are done and which one holds it up. Once all are in, forge
puts them together and has the whole of it reviewed. In sentences and in `forge` commands a part goes by its
path: `cart/cart-code`.

**Map** draws the run as forge-ui does, on its 3D plate (**3D**), or flat (**2D**). **Plan** shows the
tasks in their waves; the flat one has a line from each task to what waits for it. **Execution** shows
them as they ran, one block per try; the flat one is a timeline of what ran when. **View** switches each
part of the 3D drawing, sizes the blocks by duration, tokens or tries, colours them by status, model,
duration or tokens, and lays the critical path, review marks and projected tasks over the plate.
**Replay** plays the run from its start, faster for a long run than for a short one until you pick a speed
(ten, sixty or six hundred times its own); the slider jumps to any moment, and **Live** goes back to the
run as it is now. A long stretch in which nothing ran, such as a night, or the hours until a usage limit
lifted, is only a narrow band in the execution, and the replay passes over it in a moment. Drag to turn
the 3D plate, with the right or the middle button to move it; the wheel, or two fingers that pinch, go
nearer and farther where the pointer is.

**Changes** has the whole of what the run changed, or one task, one try, or what a reviewer read, with the
changed files beside the diff. Each finding stands under its line, keys go from file to file and from
finding to finding, and a file says which tasks changed it. **Verification** shows each lane with the
failing tests first, and of a try to take the run in the same for the run together with your branch. **Conversation** shows what a dwarf or a reviewer said and ran, from its harness's
log, to filter and to search, with a key that goes from error to error.

**Controls** has what can still change. While the run works: **Pause** (tasks at work finish, nothing new
starts), **Stop after the tasks at work**, or **Stop now**, which cuts them off and keeps what they did. Then
the rules for what is still to come (which findings send a task back, the tasks at once, how often forge
tries again by itself, when a stronger model takes over, the time limit) and the models of the tasks that
have not started. They hold for the parts of a split task too. Below, **The run itself**: forge's report on how the run went, notes for the next session,
where the run lives, **Export** (one HTML file that opens in any browser; only its 3D map needs a network, see
[Privacy](#privacy)) and **Delete**, which says first what goes, what stays and which work would be lost.

**Session**, below the page, follows a task's dwarf or reviewer. With no task picked it reads the one at
work, and steps to the next. The line under it talks to the task: a word while its dwarf works, the answer to
its question, or what to do differently on its next try. A message to a task that is in review waits for its
next try, and the app says so when there was none. What you told a task holds for all its later tries.

### The chat that started it

A run notes the chat it comes from: the [talk in the app](#the-chat) whose goal was planned, or the session of an
agent that ran forge in a terminal, in the app or elsewhere. The run's header names it after **from**; the run's facts, **Its chat**
in the menu of its row, and the page of its plan lead to it too. The run's tab **Chat** shows it.

A talk in the app opens at the goal that the run was planned from, and goes on right there. A goal lists the runs that were
planned from it.

An agent's session opens where the run began in it, **This run started here**, with what was said before and after
a press away. It is there to read, and to go on with in a terminal. **Go to its terminal** leads to the one of the app that it is
open in. When it is in none, **Open in a terminal** opens it in a new one, as its harness does (`claude --resume`,
`codex resume`). When another terminal has it, outside the app, the app asks first, for both would then write to the same chat.

The app reads the sessions of Claude Code, openclaude, Codex, Pi and Kimi Code. It cannot read those of the others. Copilot
CLI and Qwen Code say which of their sessions ran forge, so the tab can go on with it in a terminal. opencode, Grok Build, Antigravity and
Mistral Vibe do not: the tab then says which agent it was, and opens that one in its folder. A session that its harness has cleared up is gone here too: Claude Code keeps one for 30 days, unless its settings
say otherwise.

For a run from before forge noted this, the app looks for the chat once you open the tab: a talk whose goal the run has, else the
first session that names the run. A run that you started yourself, with **Plan it** or with a command, has no chat, and the tab says so.

### A run of one task

`/forge` in an agent's session runs a single task without a plan
([a solo run](commands.md#scriptsforge-solosh)). Its dwarf works in your own files, not in a worktree, one review
reads what it changed, and forge commits nothing: the change is yours to look at and to commit. So its page has four
stages, Goal, Work, Review and Shipped, which is your commit.

While it works, leave those files as they are. **Stop it** ends its dwarf or its reviewer with all they started, and
what was changed so far stays in your files. Once it has ended, the page says how, whether anybody reviewed the change,
and where that is now: in your files, committed, or not there any more. **Commit it** opens a terminal with the line
typed for you, and leaves Enter to you. It takes the run's own files alone when you have changed others too.

Such a run is not taken up again: to go on, start it again where you started it.

### A run in several repositories

One run can change several of your projects, such as a service and the page that calls it
([what that means](decomposed-runs.md#a-run-in-several-repositories)). On Home and in a chat with Forge, the **+**
beside the repository adds another one for the run to change, and the cross on its chip leaves it out again. A chat keeps
the repository it began in; one that you add counts from your next message on, so a talk about one project can become one
about two.

The plan says which repository each task changes, before you approve it. The run is then among the runs of each of these
projects, and lists name it after all of them: `shop-api + shop-web`. Its page is that of any run, and says whose a thing is
where that matters. **Changes**, the pictures and what the review of the whole found have the repository in
front of each file, and **Verification** has the checks of each one.

**Take it into shop-api and shop-web** brings the work into both branches or into neither. When one of them stands in the
way, with a conflict, checks that fail or changes of yours that are not committed, the page says which and what to do there, and the same key
then takes it into both. Where you merged the run by hand in one of them, the key names only those that are left. **Plan a
fix** and **Plan a follow-up** begin with the repositories of the run, and the same **+** adds one more.

### Needs you

**Needs you**, on Home and as a panel, collects what waits for a person: a question to answer, a decision on
a failed task, a step outside forge to do, a plan to approve, a planning that failed, and the runs of the
last days that stopped, whose tasks, checks or final review failed, or that did not get into your branch. Each is
answered in its own row.

### Start on Home

Home begins with a box to write in. Below it are ways to start, such as **Draw a screen**, and under those your widgets.
Write what you want, pick the project, and press Enter. The widgets leave, and the page becomes the chat, at an address of its
own. Nothing runs yet: a run starts only from a plan that you approve. **+** at the top of the area bar brings you back to a new chat from anywhere.

In the box:

- **The project** is the one the chat is about: one that runs worked in, with a field that finds it, any other folder by its
  whole path, or **Browse folders**. A folder inside a repository will do, and the chat then starts there. **+** adds another
  repository, for [one run that changes several](#a-run-in-several-repositories). A folder that is no repository yet
  [is made one](#a-folder-that-is-no-repository-yet) first.
- **@** points at something: a file or a folder of the project, another project, or what an extension has to pick from, such
  as a board or an issue. Type on to find it. Another project that you point at is read and never changed.
- **Who answers** is [Forge or an extension](#hand-a-chat-to-an-extension).
- **The model**: those of your profiles first, then the others on this machine. Type to find one by its name, its family or its
  harness. The list then goes on with the efforts of that model, and with where it runs. A name that no list has is asked where
  it runs and kept under **Yours**, where you can change or delete it.
- **Plan it** skips the talk and plans what you wrote as it is. Alt+Enter does the same. Its arrow opens how it is planned.

**The widgets** are what needs you, what is at work, the chats to go on with, recent results, your projects and your
harnesses. Each is a tile with the one thing to know; point at it for more, and press it to open it as a card. What is open stays open.

**The metal behind Home** is set in letters. It cools slowly, and the pointer warms it. The flame beside the search turns it off and on, and so does
**Background effects** under [Settings](#settings), Appearance. Off stays off, for effects that come later too. From 20 to
31 December it snows there instead. It takes no graphics card, and is worked out beside the page, which so has its time for
you. It stands still with less motion and where the computer is too slow for it, and rests while the app's window is not in
front.

### The chat

The model reads the project, and what you pointed at. It can read files and run read-only commands, and changes nothing. It asks what is unclear
and suggests how to scope and split the work. Its answers show as formatted text, and while it works the chat shows what it reads
and runs, and the answer as it is written (claude and openclaude stream it; other harnesses show each message once it is whole).
Most models say several things before their answer: each stays where it came, and what was read and run between two of them is a
line that opens. On claude, openclaude and codex a message goes on with the model's own session, so only the new message is sent; another
model, or a harness without sessions, gets the whole talk. Enter sends, Shift+Enter starts a new
line, and the square key stops an answer: what was written of it stays. The model can change between two messages.

When no answer comes, the chat says why in a sentence: a usage limit and when it lifts, a harness that is
not signed in, an answer cut off. **Try again** asks the same once more, with the model the box has then,
and **What it said** opens the end of its log.

When the talk is done, **Draft the goal** has the model write the goal for forge's planner from it.
The goal shows as a card: **Plan it** plans it as any goal (the confirm dialog shows `forge run plan`
first), and **Edit the goal** changes it where it stands. The run then has [this chat](#the-chat-that-started-it)
as a tab of its page, and the card lists the runs that were planned from it.

**Chats** has all of them, those with an extension too, each with who it is with and when it was last used.

Each message runs `forge run chat say` ([forge run chat](commands.md#forge-run-chat)): forge keeps the
chats in its data folder, and an answer on its way survives closing the app. You can work on elsewhere
meanwhile: [the bell](#notifications) tells you once it is there. A message is a model call, so read-only
mode sends none, and a repository whose `.forge/decide.json` says never-send sends nothing.

### Hand a chat to an extension

A chat need not become a run. The box names who answers: **Forge**, or an extension with an agent of its own, such as
Design. Pick another one before the first message or in the middle of a talk. It has read all that was said, and the chat goes on
beside that extension's page, where you see what it makes. No run starts. Each answer says whose it is.

**Back to Forge** gives the chat back, and Forge knows what was made. So a talk can begin as a question, become a board in
Design, and end as a run that builds it.

Forge knows which extensions you have and what each is for, and suggests one when it would do the job better than a run: a card
that says why, with one key that hands the chat over and **Not now**, which Forge remembers for the rest of the chat. It never switches by itself,
and what an extension makes it leaves to that extension, on whose page you see it grow. An extension
that is not turned on yet is turned on from there, and one that you never allowed shows what it asks for first.
Small questions it asks Architecture, GitHub or CI itself, with their tools that only read.

### A plan

While forge plans, the page shows what the planner reads and says. Then it shows the plan, wave by wave,
as a list or as a map with the lines between the tasks. Pick a task to read what its agent will be told,
its files, what it waits for and who reviews it. A task that the planner split has its parts under it in the
list. Each is read as a task is, and the task itself says why it was split and what the parts together are
checked against. **Plan settings** beside it has the profile, the planner, how far to split the work, the tasks at once and the
time limit, and sends only what you change. **The models of this plan** there changes
them by difficulty before anything runs, those of the parts too (`forge control models`). forge takes any goal of up to 30,000 characters for one
task: pick a **Split**, or **Make a plan: Always**, to have a planner split it. Where tasks change a web page, a
line above **Approve and run** says how their [reviews will see it](decomposed-runs.md#what-a-change-looks-like), and where
nobody will, why, with the key that mends it.

**Works with** names the extensions that a task uses: its agent gets their skill and, while the app is open, their tools, which
need nobody's yes and write in the task's own copy of the project. The planner picks them, **×** takes one away and **+** gives
another (`forge control extensions`). [Extensions in a run](extensions.md#in-a-run) has the rest.

**What goes into your branch first.** A run starts from the last commit of the branch that is checked out. When the goal names a
file of an extension that no commit has, such as a board that was just drawn, the run commits it as it starts, and nothing else with it. The page says so under the
goal, beside the plan, and once more as you approve. Of other files that are not committed it says that the run will not see them:
**Commit it** opens a terminal with the line typed. When an extension wrote the goal about another branch, the page says
that too, with **Switch to it**. And when the branch on the server has commits that yours lacks, as after a pull request
that was merged there, the page says how many, with **Bring main up to date**. forge does not fetch by itself: it knows
what git fetched last, and of an issue or a failed check what the [GitHub](extensions.md#github) and CI extensions read.

**Approve and run** shows the exact `forge run start` and runs it, **Edit the goal** puts the goal back to change it, **Plan
again** plans the same goal with the settings beside it, and **Discard** drops the plan. A plan waits as long as you like, and
the sidebar lists it with its size. Once you approve one plan of a goal, its other plans no longer ask for you.

When no plan comes of a goal, the page says why in a sentence: a usage limit and when it lifts, a harness
that is not signed in, with the key that signs you in, a question the planner asks, a goal it had nothing to
do for. What the planner said stands below it, the goal is kept, and **Plan again** takes the place of the
planning that failed.

A goal can be too large for one plan. The planner then plans its first part and names the rest, and the app
offers **Plan the next stage** once the run is done.

## Terminals

The app runs terminals itself: a shell, or a harness session in the folder you pick. A terminal
keeps running when the page reloads (it keeps its newest 2 MB of output), and ends, with everything
it started, when you end it or stop the app. Keys go to the terminal, except the app's Alt+Shift
keys. Copy, paste and find are Cmd C, Cmd V and Cmd F on a Mac, and Ctrl Shift C, V and F elsewhere;
Shift Enter writes a new line in a harness, without sending. Ctrl +, Ctrl − and Ctrl 0 change the text size
of the terminals while one has the keys. Settings has the shell (on Windows also Git Bash), the text size, how many
lines each terminal keeps, and a screen reader mode.

In the app's own window you can drop files and folders on a terminal: it writes where they are, quoted as its shell
needs it, and runs nothing. A browser does not tell a page where a file is, so there a terminal takes none.

A **link** shows where it leads while the pointer rests on it. Ctrl or Cmd and a click opens it in your browser;
a click alone tells you that, with a key to open it. Right-click a link to open or copy it.

**Find** takes a word that is selected, or the one you looked for last. It starts from the newest match: Enter
goes to an older one, Shift Enter to a newer one, and Esc gives the keys back to the terminal. It says which
match shows and how many there are, and **Match case** (Aa) tells capitals apart.

The **Terminals** area tiles terminals. A view with no tile offers the ways to one: a card for each
harness on this machine, with the model it starts with, and one for a shell, all in the folder named above
them (the repositories runs worked in, or any folder you browse to); then the sessions still running with
no tile there, and the runs at work to follow. Each terminal is a tile you can drag, split, put as a tab of
another, float or pop out, like any panel; the empty part of a tile's head drags it with all its tabs, and
what you drop on an edge of the page takes that whole side. Its tab, and its row in the sidebar, show what its
program says it is doing (the window title it sets: Claude Code names its task there, most shells their
folder), or else the folder it started in. A lamp beside the name says whose turn it is: a harness works, it
has finished its turn, or it asks you something. **Rename** in the menu gives the terminal a name of your own.

A new terminal (**+** in the sidebar) takes half of the largest tile, or of the one in focus when that is as
large, while both halves stay at least 320 by 160 pixels, and opens as a tab after that. **Split right** and
**Split down** halve the tile they are on. What you type while a terminal opens waits for it, and goes into it.
Alt+Shift and an arrow moves the keys to the next tile. Closing a tile takes the terminal off the view and
leaves it running; **End the terminal** in a tile's menu ends it, and asks first while something runs in it. A
tile whose terminal ended, or is gone after the app restarted, offers **Start again** as it was started; where
several are gone, one key starts them all in their places. At most sixteen terminals are open at once.

The area's tabs are views: **Scratch**, and the ones you make, rename, duplicate or delete. Each view
keeps its own tiles at its own address (`#/terminals/<view>`). **Tiles** lays a view's terminals out at
once, in their order: one tile, two columns, two rows, two by two, one large with two stacked, or three
columns, each with Undo. **Follow a run** (or **Follow in Terminals** on a run's page) makes a view
whose tiles are the run's tasks at work, each showing its session with the line to steer it; a task
that stops dims, and **Hide ended** hides it until you turn that off or the task is at work again. The
sidebar lists the tiles in the view, the other sessions with the view that holds each, and those that
ended today; drag a session onto the view to tile it there.

On other pages the drawer keeps a small Terminals panel: one terminal with a tab for each, and **Open
in Terminals** to move it to a view. The drawer's key gives it the keys as it opens, and gives them back to
where you were as it closes. The × at the right of the drawer hides it too: what is in it goes on, and is there
when you open it again.

## Harnesses

**Harnesses**, in the Library, lists forge's eleven agent CLIs (claude, codex, openclaude, opencode,
antigravity, grok, pi, kimi, copilot, qwen and vibe): where each is, its version, whether forge's skill is in it, and whether a newer
version is out. **Open** on its row starts a session with it, in the folder and with the model you pick.
The app checks for new versions once a day (Settings, Harness defaults), and updates a harness only through
the channel it was installed with (npm, Homebrew, the vendor's installer), showing each command first;
`forge doctor` runs after. By default it updates when you say so; it can also update by itself once
no session and no run uses the harness. A command that wants an administrator's password is typed into a
terminal for you to run (**Open a terminal**). What you install, update or remove in a terminal shows here
within seconds, and one that has just come is asked about at once. **Skip** passes over one version.
**Marketplace** compares the harnesses, each claim with its source, and installs one; **In use** shows the
terminal sessions and forge's dwarves and reviewers running on each (an update waits for them), and
**History** what the app changed.

## Projects, the Library and Settings

A project is a repository that a run worked in, or any folder that you opened as one: **Open a folder** is on the Projects
page, in its sidebar, in Ctrl K, and in the menu behind the project's name in the header of an extension. A browser shows a
list of your folders to pick from. In the app's own window the system asks, with the dialog of your other programs, and you
can also drop folders on that page. Without going there, let go of one on [Forge's icon](#by-its-icon), or run
`forge dash open FOLDER`. A folder inside a repository opens the repository. One that is no repository is a project for
extensions and terminals, and for runs too [once it is made one](#a-folder-that-is-no-repository-yet). The home folder and
those above it are refused: they hold everything of yours. While no run was in a project, **Take it off the list** in its
menu takes it away again, and nothing in the folder changes.

| Page | What it has |
|---|---|
| **A finished run** | its page as for any run: the finish line under Controls, the diff with its files under Changes, the checks under Verification |
| **A project: Runs** | the last four weeks as a chart, with how a run ended there day by day (a press keeps one day), beside its open findings, its memory, how long a run takes and the models it uses; then its runs in a table |
| **A project: Findings** | the open findings by severity and by file, each a way to list only those; the picked one in full with every round that found it, and the diff its reviewer read; dismiss it, or file it as an issue on GitHub: you see what the issue will say before it is there, or keep a draft for later. **Triage** has a model read what is open and propose what to do: which repeat another, which are fixed already, tags, an issue to file, a plan of runs. You approve or reject each. An approved plan is ready to start, as any other, and nothing starts by itself |
| **A project: Memory** | what forge learned there, by kind, with who is told and what forge does with it. A line that somebody wrote into `.forge/memory.md` is told only until forge writes that file again: **Keep it** makes it a learning of yours |
| **A project: Worktrees** | the folders its runs left, each with the safe next step, and why one cannot go yet |
| **Library: Models** | how each model does on your runs, with a column for each difficulty; the picked one in full: which version it stands for here, its first tries, what came after its misses, its time and tokens. **On this machine** has the models this machine can run, **Profiles** the ones forge routes tasks by, with how each model of one does here, and **Reviewers** how much each reviewer finds and how its verdicts held up |
| **Library: Skills** | the skills on this machine by folder, with a column for each harness: it loads it, or skips it and why; the skill marketplace, installing, updating and removing one |
| **Library: Agents** | what each named agent is for, its skills and who loads them; its editor, and a check of each |
| **Settings** | the app's settings, forge's own configuration (`forge config`), the harnesses' defaults, and Storage: where the disk space goes |

What you pick in the Library is in the address (`?skill=`, `?model=`, `?agent=`, `?harness=`), so a link or
Back shows it again.

forge keeps its settings, profiles and agents in files, and finds your skills in the harnesses' folders. You can also
change all of these with its commands, in an editor or by hand. The app shows such a change when you come back to it,
and a moment after a command typed in one of its own terminals. When the file of an agent changed while you edit it
here, what you did not touch follows the file, and the app says so where both changed the same field. An agent or a
profile that was deleted meanwhile keeps what you wrote, and Save makes it again. A project's findings, memory and
branch follow what you do in a terminal the same way, and what its runs add while they go on. A file that forge cannot
read, or a part of one, is named with what is wrong with it and where it is, and the rest goes on working.

### A folder that is no repository yet

Each task of a run works on a copy of a repository's last commit. For a plain folder that you opened as a project,
**Make it a repository** on its page has git do what a run needs. So does **New run here**, a folder that you pick for a new run,
and the page of a planning that failed for want of a repository or of a commit. Forge shows the exact lines first (`git init`,
`git add --all` and `git commit`), how many files the first commit takes in, and which of them may hold a password, as a
`server.pem` does.

- What no commit should hold stays out of it: `node_modules`, `.venv`, `.env` and caches. The ones that are there go into a
  new `.gitignore`. A `.gitignore` of yours is left as it is.
- The commit has your name, as git knows it, or else forge's. It is not signed.
- Some folders are refused, with the reason: your home folder, one that holds repositories of its own, and one with more than
  20,000 files or 1 GB in it, for each task would get a copy of that.

Nothing leaves your computer: the new repository has no remote.

## Extensions

Panels and apps of your own beside the app's: GitHub, CI, Design, SVG Studio and Architecture come built
in, to turn on at [the first launch](#the-first-launch) or later, and `forge dash ext new` (or **New
extension** under Extensions, with your AI) starts one. Each is off until you accept its card, never gets
the app's token, and asks before any change with the exact command. [Extensions of the dashboard
app](extensions.md) has the guide and the reference.

The Extensions area opens on **your apps**: a tile for each extension that is an app of its own, which has a
page, a detail pane and a drawer of its own, its keys in the page's header, and a place on the bar when you
pin it. What else an extension can bring:

- **A chat** beside its page, with an agent of the extension's own on the model you pick. It can begin on Home too, or
  [take over a chat](#hand-a-chat-to-an-extension) from Forge. The agent reads the
  project and changes nothing there: it works through the extension's tools, each call shown in the chat, and
  what it changes in the extension's own document is one step you can undo.
- **Buttons, marks, sections and menu entries in the app's own panels**: on a run's row or header, a task, a
  finding, a project, the diff's bar, what **@** offers in a chat. The app draws them, under the
  extension's name, after its own.
- **A model on your computer**, for a small job of its own. The card names each file, its size and its licence;
  nothing is fetched until you press **Get**, and one heavy job works at a time, with its **Stop** in the
  status bar.

The Extensions sidebar shows **Views**, each extension's panels by name, or **Manage**: a list of all of
them, each with what it is for, what it adds and its state, with the key for that state (read what it asks,
turn it on or off, open it, see what is wrong), and two ways to get more, **From the index** and **New
extension**. Each has a page there. **Overview** has its card while it waits for you, its settings, its
models with the space they take, and **Where it shows**: each panel, command, workspace and piece it adds,
where it shows, and a switch that hides that one. **Problems** says what is wrong and what to do about it,
**Activity** what its commands, its tools and its triggers did, and **Permissions**, beside them, what you
allowed. An extension can make a panel a tab of every project page or run page, after the app's own:
GitHub's pull requests and issues and CI's workflows are project tabs, and CI's runs a run tab.

**Design** is such an app: a canvas for the project's screens, which you and your AI draw on together. It
can begin with the screens of your running app, and one design system holds for all of its boards. A board
is a folder of plain HTML and CSS in the project, so a run can build from it.
[Design and its boards](extensions.md#design-and-its-boards) has the rest.

**GitHub** is one too: the project's pull requests, issues and milestones, with what waits for you first, your
review on the lines of a change, and a maintainer to work with. A run shows its pull request, a finding can be
filed as an issue, and an issue can become a run. [GitHub](extensions.md#github) has the rest.

So is **CI**: which branches pass, why something failed and since when, the logs, and a mechanic to work with. A run
shows the checks of its branch, and a failure can become the goal of a run that mends it. [CI](extensions.md#ci) has
the rest.

And **Architecture**: the picked project as a map, read from its code, from the whole down to a line. Each run has
it as a tab, which says what the run does to the project's architecture: new parts and links, circles, and what goes
against your layers and rules.
[Architecture, the map of a project](extensions.md#architecture-the-map-of-a-project) has the rest.

## Notifications

The bell has two lists. **Needs you** is what waits for you now: a task that needs an answer or a decision, a
plan to approve, a harness in a terminal that asks you something or has finished its turn. What is settled
leaves it by itself, wherever you settled it. **Next** there, and Alt Shift A anywhere, goes to what waits, one
after the other: to the task, the plan or the very terminal. **What happened** has the rest: how a run ended, in one
line that has its checks and its final review too; what came of the checks, the review or the way into your branch
that you started on a run later; a planning that failed; an answer that came in a chat, or did not, while you were
elsewhere; a long command that is done or a program that ended in a terminal you were not looking at; a newer harness;
and forge's data going down. **Clear** empties that list alone, and looking at a terminal, a run, a plan or a chat
reads what the bell has about it.

Each kind has a switch in Settings (a failed task is off by default, since forge often retries it). A new one
also shows for some seconds on the middle of the status bar, where it covers nothing you may want to press. What is
about the run, the plan or the chat in front of you shows there alone, and what comes into **Needs you** while you look
at that list shows in it. The app tells each thing once.

**Also as system notifications**, in Settings and at the foot of the bell's list, has your system show them too,
while no window of the app is in front, and with them that an AI waits for you to confirm a change. It is off
until you turn it on; when you come back to something that has waited for you meanwhile, Forge offers it, once.
A press on one leads to what it is about, and one that you have read or answered goes by itself. In the app's
own window they come in Forge's name: macOS asks you first whether Forge may, and keeps your answer in System
Settings, under Notifications. On Linux the program that shows them for your desktop shows Forge's as well.
GNOME looks up who a notification comes from in the entry that Forge has among your programs
([By its icon](#by-its-icon)). Without an icon the entry stays, in no list of programs.

## Read-only mode

`--read-only` (or `FORGE_DASH_READONLY=1`), or Settings, Permissions, makes an app that shows
everything and changes nothing: no run starts, no control applies, no harness installs, no terminal
opens. Each action's key stays, and shows the command it would run, to copy and run yourself. A
banner says the app is read-only. The setting can be switched back while the app runs; `--read-only`
cannot.

## Settings

Settings has four pages, each a column of groups. Every setting says what it does, and one you changed
has a key beside it that puts it back. The sidebar marks the section you are reading, and its filter finds a
setting by its name, by another word for it (zoom, scrollback) or by forge's key for it (`brief.model`), and leads
to that very setting.

- **The app**: Appearance (light, dark or as the system is, interface size from 75% to 125%, 90%
  by default, which Ctrl +, Ctrl − and Ctrl 0 also change; less motion, which the app also takes from
  the system, as it does high contrast on Windows; the background effects on Home), Themes, Permissions (read-only), Terminals,
  Notifications, Pages (one arrangement per project; the locked pages, each with Unlock), Keyboard
  (every key), and About (which Forge this is and its [updates](#updates), which forge the app found, where its
  icon is and where its settings are kept, the first-launch setup and the tour again, and Quit).
- **forge configuration**: every key of `forge config` in words, with who set it, for this machine or for
  one repository. A change shows its command first. **Pages in its reviews** (`forge screens`) says who opens a
  repository's web pages when a task changes one: nobody, forge from their files, or the project's own server, which
  the command there starts in a throwaway copy. **Look now** shows the pages as a reviewer would get them, and what
  stands out on them. That one is kept in the git settings of your copy, for you alone.
- **Harness defaults**: the model and the folder a session starts with, one harness at a time, and the
  updates (daily checks or none; when to update).
- **Storage**: what takes the space, by kind, by project and by run, with the models that extensions keep.
  **Compact** packs what finished runs keep of their reviews and their logs, after a dry run that says how
  much each gives back. A run that is at work, or changed in the last hour, is left for later, and the page says
  how much it holds.

Each group and each setting has an address: `#/settings/terminals`, `#/settings/terminals?setting=text-size`.
The app keeps its settings in `<config home>/forge/dash/prefs.json`, where a setting has the key that shows when
you point at it, and every open window follows a change. The file is yours to edit too, also while the app runs,
and to link into your dotfiles: the app writes to the file the link leads to. When it cannot read the file, it
says so and leaves the file as it is.

### Themes

The app comes with four themes, each in light and dark, and each its own shape as well as its own
colours: **Forge** (green-black steel with a cream accent), **Slate** (cool blue-grey with a blue accent,
rounder corners, bolder titles), **Ember** (warm charcoal and sand with an orange accent, square corners,
strong frames, capital labels, glowing lamps, roomier rows) and **Quiet** (a calm chat-app look: neutral
greys, the roundest corners, models' names in the plain face too, a white or black primary key). Pick one in
Settings: Themes, where each shows as a small picture of the app in it (the arrow keys go through them), or
from the command palette ("Use the Slate theme"). Light or dark stays its own choice, so every theme follows it.

To make your own, pick a theme and press **Customise**. An editor opens on a copy of it, and the whole app
shows each change as you make it:

- **Quick**, a look from a few choices: an accent, a tint over every surface and how strong it is, a darker or
  lighter ground, square or round corners, how much room rows have, and the face of the words. **Surprise me**
  picks them for you. The colours are worked out for dark and for light together, so the text stays readable
  whatever you pick, and what you set by hand in the other parts stays as you set it.
- **Colours**, for dark and for light apart: surfaces, text, lines, the accent, lamps and warnings,
  finding severities, the diff, charts, the terminal and the 3D map.
- **Type**: the three faces (as the app comes, Inter for words, JetBrains Mono for code and terminals, and
  D-DIN Condensed for models' names: it brings all three), and for every type style (screen and panel titles, item titles, rows,
  body text, labels, key captions, tabs, clocks, code values, details) its size, weight, line
  height and tracking, and for labels and mono text its face and whether it is in capitals.
- **Shapes and sizes**: the header, rail, panel head, status bar, keys, rows and lamps; the corners;
  the spacing unit every padding is a multiple of (density) and the gap between panels; the shadows.
- **Emphasis**: how strongly the primary key (filled, outlined or like any key), the shown tab
  (underline, filled or bold), the panels (framed, flat or strong) and the lamps (flat or glowing)
  stand out.

Nothing is kept until **Save**: Undo takes the last change back, and changes you leave behind can be had back
from the notice that says so, as a theme you delete can. Values you leave alone follow the theme you started
from. The editor warns when a text colour falls under 4.5:1 against its ground, and **Make them readable** gives
each of those the lightness it needs. **Export** saves a theme as a `.forge-theme.json` file, and **Import** reads
one back, so a theme can be shared; a value in the file that a theme does not take is left out, and the app says
which. Your themes are kept with the other settings (`themes.custom`). One that this version of the app cannot
read stays there as it is.

#### Make a theme with AI

**Make one with AI** in Settings: Themes takes a description of the look ("cold Nordic blues, rounder
corners, compact rows, bold titles"), copies a prompt that carries the theme schema for any AI chat,
and adds the answer you paste back once it checks.

An agent in a terminal can do it end to end with the `forge dash theme` commands, which work without
the app running:

| Command | What it does |
|---|---|
| `forge dash theme schema` | every value a theme may set: what it is for, its default, its bounds or options, the contrast pairs |
| `forge dash theme check FILE…` | checks files as the app's Import does: problems (exit 5) and contrast warnings; `--json` |
| `forge dash theme add FILE` | checks a file and copies it into the themes folder |
| `forge dash theme dir` | prints the themes folder, `<config home>/forge/dash/themes` |

Settings: Themes lists the files in the themes folder, each with **Add** (or **Update**, for a file
added before) or what is wrong with it. The skill in [dash/skills/forge-theme](../dash/skills/forge-theme/SKILL.md)
walks an agent through it: copy that folder into your harness's skills folder (for Claude Code,
`~/.claude/skills/forge-theme`) and ask for a theme.

## Privacy

The app listens on this computer's own addresses only (`127.0.0.1` and `::1`), and its page loads nothing
from another host. It has no account and sends no telemetry. What leaves your machine:

- **The checks for updates**, once a day unless you turn them off: the package name of each harness and of
  forge, to the npm registry (`registry.npmjs.org`), Homebrew's API (`formulae.brew.sh`) or GitHub's API
  (`api.github.com`), for the newest version. A harness that has just come is asked about once then.
- **What you write in a chat** goes to the model you picked, through its harness, with the parts of the
  repository it reads: the same as a run's planner.
- **What you ask for**: a harness update or install downloads through its own installer, the skill
  marketplace reads its index from GitHub (kept for an hour) and a skill's files when you install
  one, an update of Forge comes from npm or from your checkout's upstream, and `forge dash install`
  downloads the program from GitHub.
- **The Chrome window's browser** keeps its own habits (its updates, Safe Browsing); the app's
  profile signs in to nothing. The desktop window loads only the app.

A run that you exported is a file of its own. Opened in a browser, it loads three.js from `cdn.jsdelivr.net` for its 3D map,
and sends nothing of the run there. Without a network it shows the run in 2D. [The chat that started the run](#the-chat-that-started-it)
is not in it, and no extension is told of that chat: the app reads an agent's session where its harness keeps it, once you open the
tab, and changes nothing there.

Without a network the app itself works as always. A list that comes from GitHub then says that GitHub cannot be reached and
has a key to try again, or shows the copy kept from earlier and says so. forge itself, and the harnesses your runs call,
reach the network as they always do.

## Files

| Where | What |
|---|---|
| `<state home>/forge/dash` (`~/.local/state` unless `XDG_STATE_HOME` says otherwise) | `server.json` (the running app's port, pid and token, readable by you only), `server.log`, `lock`, `open.html`, the desktop window's size and colour (`window-size.json`) and log (`window.log`), on Linux what the graphics card did not draw it with (`window-card.json`), the Chrome window's browser profile (`window/`), the notifications, the harnesses' state and history, the plans you made, and `commands.jsonl`, the log of every change the app made |
| `<config home>/forge/dash` (`~/.config`) | `prefs.json` (the settings), `layouts.json` (your workspaces) and `projects.json` (the folders you opened as projects) |
| `<data home>/forge/dash` (`~/.local/share`) | the downloaded program and a note of its version |
| Applications, the Start menu, or `<data home>/applications` | the icon, one file or bundle: see [By its icon](#by-its-icon) |

These are the same on every system, Windows included (under your user folder). The app reads forge's
runs through forge-ui's JSON server, which it starts itself, read-only; it writes nothing of forge's
but through `forge` commands.

## forge-ui beside it

forge-ui is unchanged: `forge ui open` works as before, with or without the app. The app starts its
own forge-ui server, headless and read-only, to read runs; it is not the one `forge ui open` starts,
so either can stop while the other runs. Both list the same runs.

A run that your agent starts opens in the app: after a yes to its question "Open a live view of this
run?" (or with `--ui`), the app's window comes forward on the run, or the app starts with it. An app
that is open stays as it is, with its terminals; in one of the app's own terminals nothing moves, and
one line says that the run is under **Runs**. `forge dash show RUN_DIR` does the same for any run. To
have such runs open in forge-ui as before, set `FORGE_UI=forge-ui` in your environment.

### What the app has of forge-ui

Board 22 of the app's design lists forge-ui's features and where each lives in the app. All 37 are
in, except the parts the last column names, and so is the gallery of a task's pictures, which the board did not have.

| forge-ui, or new | In the app | |
|---|---|---|
| A map of every run, with filters | Runs: All runs, as a table or as blocks, with Filters | ✓ |
| The run cloud and its five layouts | Runs: Cloud | ✓ |
| A run as planned and as it ran, 3D and 2D, replay | A run's Map: Plan and Execution, 3D or flat, Replay | ✓ |
| Plan and Files views of the run map, overlays, marks | A run's Map: Plan, and View for overlays and marks | ✓ but the map's Files view and its own window: forge-ui only |
| Task table with the Now column and summaries | Tasks | ✓ |
| Inspector for a task: attempts, checks, routing | Task, and Inspector's Task tab | ✓ |
| The gallery of a task's pictures, after its merge and in its review | Task, How it looks: each page with its looks on one another; on the run's page for all of its tasks | ✓ |
| New: whether the reviews see the pages, and a look at them now | a plan that waits, How it looks, and Settings: forge configuration, Pages in its reviews | ✓ |
| Inspector for a run: timeline, critical path, scheduler | Inspector, Run tab (critical path); Controls (scheduler); Map, Execution (the flat one is a timeline) | ✓ |
| The exact prompts of each step | Inspector, Prompts tab | ✓ |
| The finish line: integration, verification, final review | what comes next, under the run's stages; Verification; Finish line in a workspace | ✓ |
| Verification lanes, failing tests first | Verification | ✓ |
| Diffs with each finding under its line | Changes | ✓ |
| Files heatmap | Changes: the files with their counts and the tasks that changed them; Files in a workspace: drift and conflicts | ✓ but the files-by-tasks grid: forge-ui only |
| Conversations of a dwarf or a reviewer | Conversation | ✓ |
| Subtasks of a split task, as a tree | Tasks, each part with a page of its own | ✓ |
| Brief questions and their answers | Needs you | ✓ |
| Decisions: retry, switch dwarf, split, accept | Needs you: more tries, the files it lacks, lower the bar, another model, split it into parts, take it as it is | ✓ |
| Controls of a run and of one task | Controls, and Task: How forge runs it | ✓ |
| Drain, stop, retry and steer | Controls (Pause, Stop), Task (Try again, Another way), and the line under Session | ✓ |
| Open findings: file as issues, dismiss | Projects: Findings | ✓ |
| Projects: runs, findings, memories | Projects: Runs, Findings and Memory | ✓ |
| Model leaderboard, implementers and reviewers | Library: Models | ✓ |
| Skills: the matrix per harness, and the marketplace | Library: Skills (Installed and Marketplace) | ✓ |
| Agents and their editor | Library: Agents (Agents and Editor, with a check beside them) | ✓ |
| Worktrees, with the safe next step | Projects: Worktrees | ✓ |
| Disk: where the space goes | Settings: Storage | ✓ |
| Deleting a run after a dry run | the Delete dialog | ✓ |
| Export of a run as one HTML file | the Export dialog | ✓ |
| Retro, handoff and run details | Controls: The run itself | ✓ |
| Quick jump | the command palette, Ctrl K | ✓ |
| Notifications | the bell, toasts and system notifications | ✓ |
| Settings through forge config | Settings: forge configuration | ✓ |
| Light, dark and system theme | Settings: Appearance | ✓ |
| New: themes (colours, type, shapes, sizes, emphasis), your own, and made with AI | Settings: Themes, `forge dash theme` | ✓ |
| Read-only mode | Settings: Permissions, `--read-only`, and the banner | ✓ |
| New: a run started with no agent session | Home: a chat, then its goal and its plan | ✓ |
| New: a run taken to its end and gone on from, with no agent session | what comes next: Go on, Take it into your branch, Plan a fix, a follow-up or the next stage | ✓ |
| New: the chat that started a run, to read and to go on with | A run's Chat | ✓ |
| New: terminals inside the app | Terminals | ✓ |
| New: finding, updating and installing harnesses | the first launch, Harnesses and Marketplace | ✓ |
| New: areas on a bar, an address for every page, panels you move with Undo, workspaces of your own | the bar, the sidebar, the page header and Workspaces | ✓ |

No forge-ui test changed for the app. It added two things to forge-ui, each with tests of its own: an
optional token for forge-ui's server (`FORGE_UI_TOKEN`, so only the app reads the server it starts;
the tests' server helper takes it as an optional argument), and the approval view of a plan that
waits.

## Troubleshooting

| Symptom | What to do |
|---|---|
| `forge dash` says there is no program | `forge dash install`, or `forge dash build` in a checkout |
| Forge is not among your computer's programs | `forge dash icon` |
| `make -C dash` fails with no Go or no Node | `forge dash build`: it offers both |
| The app shows "forge was not found" or "too old" | install or update forge as the page says, then have the app start again: by the page's key in Forge's own window, else by `forge dash stop` and `forge dash open` |
| npm says `ENOTEMPTY: directory not empty, rename …` when you install or update forge | an install in a terminal was cut off, and what npm left behind is in its way. Delete the folder whose name begins with `.forge-`, which the message names last, and install again. The app does this by itself for an update of its own |
| An update of Forge fails | the question says which command failed and what it said; **Update…** tries again, and the app that is open goes on meanwhile |
| "This window stopped" | **Load it again**; when it comes back, **Start without extensions** and turn off the one that does it |
| It stopped, and says that the browser translated the page | turn the translation off for this page, then **Load it again**: the app writes its state into its words, which a translation puts others in place of |
| A window that does not answer, or stays empty | close it, then `forge dash open --no-extensions`; `forge dash ext disable ID` turns one off without a window |
| The status bar says "forge and the app differ" | forge answered in a way this app does not know, and the app goes on with a stand-in for that part: point at the words to see which. Bring forge and the app to the same version |
| A banner says forge's data is down | the app restarts forge-ui's server by itself and says when it tries again; `server.log` in the state folder says why it stopped |
| It opens in a Chrome window, not the desktop window | `open` says why; on Linux, install GTK 4 and WebKitGTK 6.0 (`sudo apt install libgtk-4-1 libwebkitgtk-6.0-4`); `window.log` in the state folder has the window's own words |
| It opens in a tab, not a window | install Chrome, Edge, Brave or Chromium, or name your Chromium-based browser in `FORGE_DASH_CHROME` |
| Port 8766 is taken | nothing to do: the app takes a free port and prints its link |
| On Windows `forge dash` says `Permission denied`, or that a policy has blocked the file | Windows does not let the app start. Its programs carry no signature, and Smart App Control, which is on in many a Windows 11, blocks such a one until Microsoft knows it. It makes no exception for a single program: to have the app, turn it off in **Windows Security**, under **App & browser control**. A Windows 11 that is up to date lets you turn it on again. On a computer that others manage, it is theirs to allow `forge-dash.exe` and `forge-dash-window.exe`. Without the app, `forge ui` shows your runs in the browser |
| `forge dash` says that the running app does not answer | wait a moment and try again; when it stays so, `forge dash stop --force` ends it and what runs in its terminals |

The app's security review is [dash/SECURITY-REVIEW.md](../dash/SECURITY-REVIEW.md), its
accessibility notes and the screen reader checks are [dash/ACCESSIBILITY.md](../dash/ACCESSIBILITY.md),
and building it, its tests and its code are in [dash/README.md](../dash/README.md).
