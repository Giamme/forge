---
type: added
breaking: false
audience: user
commits: f341d08,916b185
highlight: true
---
A skills marketplace, [forge-skills](https://github.com/Giamme/forge-skills): `forge skills search` finds a skill, `forge skills install` shows its source, version, license and the folders it would write, then copies exactly the files the index pins into the folders your harnesses read, checking each and running none. `forge skills update` follows the index to newer versions and `forge skills remove` takes a copy away. A folder installed by hand or changed since is never replaced without asking, and forge says once a day, when a run ends, which installed skills have a newer version.
