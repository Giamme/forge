---
type: fixed
breaking: false
audience: user
commits:
---
On Windows in MSYS2 mode (`FORGE_WIN_MODE=msys2`), claude and openclaude implementers no longer run with live steering, as on native Windows. A claude implementer that writes `post_turn_summary` or `task_summary` after its final result (newer Claude Code versions do) is now ended after its grace and its work goes to review, instead of running until the watchdog records a `TIMEOUT`.
