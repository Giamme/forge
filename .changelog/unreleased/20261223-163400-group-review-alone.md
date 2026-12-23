---
type: fixed
breaking: false
audience: user
---
A group that is reviewed as one (`plan --group-review`) no longer gets stuck when its tasks changed the same lines, or when their diff is too large for one review. `forge group set PLAN GROUP --review task` has the next run review each task alone, with no attempt spent, and the dashboard app offers it as **Review each alone**. The edits that forge named before (another `review` or smaller groups in `groups.tsv`, then `plan` again) now work too: such tasks used to wait for a review that never came.
