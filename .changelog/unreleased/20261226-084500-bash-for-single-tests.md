---
type: fixed
breaking: false
audience: user
commits: 
---

**The command for single test files (`.forge/verify-subset`) may use bash's own words, as `.forge/verify` may.** It was run by
`/bin/sh`, which on Debian and Ubuntu knows neither `source .venv/bin/activate` nor `[[ … ]]`. Every new test then failed before
it began: `--fail-first` judged none of them, and `--pre-review-tests` sent the attempt back for it. A server that such a
command leaves at work is also no longer waited for until the time limit, and it ends with the command, as the command does when
the run is stopped.
