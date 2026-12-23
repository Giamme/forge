---
type: added
breaking: false
audience: user
commits: 
---
A reviewer that may fix what it finds (`--review-fixes`) can mark a finding `[DECISION]`: the task leaves the choice open, the task or a test that has to pass asks for what causes the problem, or the problem was there before the change. Such a finding no longer sends the task back for a round that could not settle it. The run's report lists it under "for you to decide", and `known_issues.md` keeps it. What the task says must hold is never left that way, and neither is what a hostile sender can do through the change.
