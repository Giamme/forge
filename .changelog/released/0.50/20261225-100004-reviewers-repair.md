---
type: added
breaking: false
audience: user
highlight: true
commits: ed252ffbf, 6d81a37e7, 2d4f04f5d, 3bb7e79d4, 128fa9104, 2fef8f219, ca5d2a7fb, da775084c, 554579da5, d5cb82129, e57ae0a00, e1f5116af, 44580373e, 971be42f3
---

**Reviewers that repair.** With `--review-fixes`, on `plan` and on a run of one task, a reviewer mends the small problems it confirms, in its own copy of the change, and forge takes that as one more commit instead of sending the task back. A fix over 200 changed lines or outside the task's files is refused, and `review.fixes.diff` beside the review shows it. A finding that another try could not settle is marked `[DECISION]` and listed for you, except a P0, which holds the task back as before. A reviewer also sees what a claude, openclaude or codex implementer ran on its finished change, copied by forge from the session's log. In `balanced` and `lite` this is on, `forge config profile set NAME policy.review_fixes on` turns it on in a profile of yours, and `--no-review-fixes` leaves the code to the implementers alone.
