---
type: fixed
breaking: false
audience: user
---
Pausing or stopping a run (`forge control drain`, `forge control stop`) now holds the subtasks of a split task too. The ones at work finish and no other starts, and they go on with the run. Until now a split task kept starting its remaining subtasks while the run was paused or told to end.
