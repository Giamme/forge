---
type: added
breaking: false
audience: user
commits: 
---
The reviewer of a solo run can repair the small findings it confirms, as in a decomposed run: `--review-fixes`, or a profile with `policy.review_fixes` (`balanced` and `lite` have it). forge takes the repair into your working tree with the rest of the change, uncommitted, and `review.fixes.diff` in the run directory shows it. `--no-review-fixes` turns it off.
