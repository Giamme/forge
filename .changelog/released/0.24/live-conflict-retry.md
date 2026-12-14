---
type: fixed
breaking: false
audience: user
commits: c2e6ab6,3dcce71
---
A task that passed review and then hit `CONFLICT` merging onto the integration branch can now be retried on a live run with `forge control retry <plan> <task>` (it was refused), as well as with `forge-parallel.sh retry` after the run. The retry no longer implements and reviews the task again, and spends no attempt: its reviewed commit is re-based on the current integration branch, which merges with no model when that is clean. When it conflicts, the implementer resolves the conflicted files ("your change passed review; integration moved; make both hold") and the reviewer judges only the resolution. On a live run the retry waits while another running task works on one of the conflicted files. A live run now says `forge: needs you: <task> CONFLICT …` with the command, the run summary lists each conflicted task with both commands, and when a task drifts into a file another task of the run declares, the run output and the reviewer are told before the merge.
