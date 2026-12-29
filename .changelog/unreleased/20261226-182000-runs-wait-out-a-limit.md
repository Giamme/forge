---
type: fixed
breaking: false
audience: user
commits: 
---

**A run that nobody watches waits out a usage limit.** One that the dashboard app or `forge run start` starts, or goes on with, waits
until the limit has lifted and goes on by itself, for up to six hours at a time. It ended at the first one, while the app said that it
waits. `--infra-retries`, or `infra_retries` in the profile's policy, says otherwise.
