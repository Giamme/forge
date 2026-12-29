---
type: fixed
breaking: false
audience: user
commits: e481061ef, b918fb52c, d7ba8f7dc, 12a43a49e, 794132faa
---

The subtasks of a split task follow their run. It takes a subtask up again as soon as you answer, retry or accept it, holds them all when you pause or stop it, gives them what `forge control` sets, and has them wait for a free place under `--max-parallel` instead of marking them `BLOCKED`. It says at once which subtask needs you, by its path (`cart/cart-code`).
