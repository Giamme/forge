---
type: added
breaking: false
audience: user
commits: b5fd71d,12e442a,04b0cf6
---
Retro now asks once. When a run's retro report has a "forge should fix this" pattern that was not answered yet, the run ends with a line naming `forge retro issues <plan>`, and the orchestrator shows the exact redacted drafts and asks once whether to file, comment or skip each. Nothing is posted without a yes; an unattended run asks nothing. Patterns filed, commented or skipped for a run are not offered again after a retry (`--all` brings them back). Retro also has a third level, `deep` (`plan --retro=deep`, `forge config set retro deep`, or `forge setup`): with no model call, forge checks the run's own records at the end for warning signs (an identical-diff failure after an unreviewed attempt, a task left running, a review without a verdict, attempt counts that disagree, repeated work, a request refused then applied). `forge retro signs` lists them and `forge retro review` records what the orchestrator found; a sign becomes a note only with a quote from the run record it cites. `plan --retro` still means `on`.
