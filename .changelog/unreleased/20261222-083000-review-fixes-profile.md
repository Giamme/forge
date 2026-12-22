---
type: added
breaking: false
audience: user
commits: 
---
A profile can turn the reviewers' fixes on: `forge config profile set NAME policy.review_fixes on`. A plan made from that profile behaves as if `plan --review-fixes` had been given, and `--no-review-fixes` still turns it off for one plan.
