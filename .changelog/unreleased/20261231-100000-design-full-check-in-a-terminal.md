---
type: added
breaking: false
audience: user
commits: 
---

**The check of a design board, in a terminal and in CI.** `forge dash board check PATH --full` opens the board's pages in your
browser, without a window and offline, and says what the check in the app says, in the same words: contrast, what sticks out,
small targets, names and headings, tokens and components, for every frame, in the light and the dark. It exits 5 for problems;
`--strict` fails for warnings too, `--system-only` holds the board to its design system, and `--json` is for a program. The
guide has a GitHub workflow to copy.
