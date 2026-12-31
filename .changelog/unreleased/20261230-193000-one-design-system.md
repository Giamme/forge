---
type: added
breaking: false
audience: user
commits: 
---

**Design: one design system for all boards of a project.** Its tokens, components, pictures and typefaces stand in `design/system`,
and a board that uses it takes its look from there. Change a button once, on any board, and its copies on every board follow. Start
one from scratch, or have a board's look become it: that board goes on looking as it did. A new board uses it by itself, and a
board from before does after one press, which keeps the tokens that differ. Components move there from a board and back. The design
system opens on the canvas like a board and stands first among them. `forge dash board new --system` makes one from a terminal.
Components of an app that you brought in look the same there and on every board: what the app's classes said becomes rules of their own.
