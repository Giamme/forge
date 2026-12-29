# Accessibility

Every panel of the app should work with the keyboard alone and with a screen reader, and no state
should be told by colour alone (PRODUCT.md, #312). This page says what the app does for that, what
checks it on every change, and the manual passes that no machine makes.

## What the app does, and what checks it

| What | How | Checked by |
|---|---|---|
| A focus ring you can see | Every control the keyboard reaches shows the route colour as a 2 px ring (`:focus-visible` in `web/src/index.css`). Lists, grids and scroll areas draw it inside their edge. A field turns its own line that colour, with a soft ring around it | The end-to-end pass walks every panel with Tab and fails a stop that shows no ring |
| Focus order | The order of the page: a panel's tab, its toolbar, then its content. No positive `tabindex` | The same walk |
| Moving between panels | Alt Shift and an arrow puts the focus on the tab of the panel group that way, the detail pane and the drawer too, and past the last one on the left in the sidebar; a field that a key took the cursor from has it again on the way back. A panel that a key moves keeps the focus. Alt Shift PgUp and PgDn go through a group's tabs; Ctrl K opens the palette, which opens or goes to any panel. The keys sheet (`?`) lists them all | The end-to-end pass (Alt Shift and each arrow), `keys.test.ts`, `next-that-way.test.ts` |
| State in words | A lamp is an image named by its state (done, running, failed, pending, needs you, interrupted, accepted) unless the text beside it says the state; a strip's name counts its tasks in words ("2 done, 1 running") | axe on every panel; `forge.test.tsx` |
| Tables | The data grid is an ARIA grid with column headers; the arrow keys move through its rows | axe |
| Dialogs | A dialog holds the focus while it is open and gives it back to the control that opened it | The end-to-end pass (a confirm dialog closed with Escape gives the focus back to Add note), axe in the dialog |
| Less motion | The system's reduced motion, or Settings › Appearance › Motion › Less: nothing loops (a running lamp has no halo), transitions end at once, and forge-ui's 3D stage and cloud move without animating | The end-to-end pass counts the animations that keep going, under each; `stage/load.test.ts` |
| Contrast | The tokens, in both themes | axe's colour contrast rule on every panel, in both themes |
| Names | Every control, field and region has a name a screen reader can say | axe: the WCAG 2.0, 2.1 and 2.2 A and AA rules; a critical or serious finding fails the pass |
| Terminals | Settings › Terminals › Screen readers turns on xterm.js's screen reader mode, which keeps what a terminal prints where a screen reader can read it. Off by default: it costs a copy of the screen in the page | `terminal-view.test.tsx` |

The end-to-end pass is `npm run e2e` in `web/` (README › Tests); CI runs it on every change to `dash/`.

## The manual passes

Not made yet: they need a Mac with VoiceOver and a Windows PC with NVDA (with Chrome or Firefox), and
a person to listen. Each pass follows the same script, on forge-ui's demo runs
(`python3 -I ui/tools/demo_runs.py DIR --runs 3`, each run registered with
`python3 -I scripts/forge_registry.py register RUN`), then `forge dash open`:

1. Home: go through Runs, Needs you and Start a run with Tab and with Alt Shift and the arrows. Each
   stop says its name and role; a run row says its goal and how far its tasks are.
2. Open a run (Enter on its row). In Tasks, the arrows move through the rows, and each row says its
   task, its state in words and its try. A run that asks something, stops or ends while its page is
   open says so by itself, in the line under its stages.
3. Controls › Notes for the next session › Add note: the confirm dialog says its title and the command
   it would run; Escape closes it and the focus is back on Add note.
4. Terminals: with Settings › Terminals › Screen readers on, open a terminal, type `echo hello`, and
   hear the answer; Alt Shift and an arrow leave the terminal.
5. Ctrl K: the palette says how many results there are and which one is highlighted; Enter opens it.
6. Settings: each control says its value, and the key it is kept under is read with it.
7. A notification (finish a demo task, or stop a demo run): the toast is read out without moving the
   focus, and the bell says how many notes are unread.
8. Settings › Appearance › Motion › Less, then the Run map: the stage still answers the keys and
   says what is selected.

What a pass finds is fixed here, or filed as an issue that names the screen reader, the browser and
the step.
