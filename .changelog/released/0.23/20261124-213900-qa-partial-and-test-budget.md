---
type: added
breaking: false
audience: user
commits:
---
Reviewers now run the checks a task's acceptance criteria require even when they take longer than the usual five-minute test guideline, and report `FORGE_TESTS: PARTIAL` when a check was stopped or skipped, so an incomplete review stands out in the summary and in forge-ui. `--qa-test-minutes N` changes the guideline (`0` removes it).
