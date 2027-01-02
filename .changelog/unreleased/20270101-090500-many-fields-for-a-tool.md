---
type: fixed
breaking: false
audience: user
commits: af8f54a84
---

**`forge dash ext call` takes all of its fields from the standard input.** They were cut off at 64 KB, and what was left read as a
mistake in the JSON. Where they are too many, it says so now.
