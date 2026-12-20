# Design board

A built-in extension of the dashboard app. It shows the design boards of the picked project: each
board is a folder of `design/boards` with `board.json`, its frames as HTML files, `comments.json` and
`tokens.css`. `forge dash board new NAME` writes one, `forge dash board check` checks it, and
`forge dash board shot BOARD FRAME` draws a frame to a PNG.

- **Board**: every frame is a live page on a canvas. Drag or use the arrow keys to move, Ctrl or ⌘
  with the wheel, or plus and minus, to zoom; 0 fits the board. Picking a frame in the list shows it.
- **Prototype**: one frame at a time, live; its links go to other frames of the board. Restart goes
  back to the board's start frame.
- **Notes**: Pin a note, then click a spot of a frame. Notes go to `comments.json`, where an AI reads
  them, changes the frame, and marks them done with an answer.

Each frame runs in a sandbox of its own. It loads only the files of the project's `design/boards`
folder, connects nowhere, and cannot reach the board's page, the app or the network: the board's page
frames only `~project/` files, and that holds every navigation inside a frame too.

One known limit: when a frame starts a navigation to another host (a link out of the board, or its
script), Chrome's own connection predictor may look up that host and open a connection to it before
the board's rule stops the navigation. The host name leaves the machine; no request is sent and
nothing comes back into the frame. `forge dash board check` warns of every link that leaves a board.
