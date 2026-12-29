---
type: fixed
breaking: false
audience: user
commits: 
---

**Settings that you keep in a folder of dotfiles.** Where `decide.json`, `setup.json` or an agent's file in `~/.config/forge` is a
link, `forge config`, `forge setup` and `forge agents` put a plain file in its place, and your dotfiles no longer saw what you changed.
They save through the link now. Also, `forge setup` no longer writes over a `setup.json` that it cannot read, and each says in one
sentence which file it could not save, as on a full disk.
