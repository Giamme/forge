---
type: added
breaking: false
audience: user
commits: 
---
A reviewer that may fix what it finds (`plan --review-fixes`) can mark a finding `[DECISION]`: the task leaves the choice open, asks for what causes the problem, or the problem was there before the change. What the task says must hold is never left that way, whoever wrote the code that breaks it. Such a finding no longer sends the task back for a round that could not settle it. The run's report lists it under "for you to decide", and `known_issues.md` keeps it.
