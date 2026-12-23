---
type: changed
breaking: false
audience: user
commits: 
---
A reviewer that may fix what it finds now reads what the implementer said it left open, and closes a security hole that is named there. In the benchmarks implementers had named the very hole that lost a run, and nobody acted on it. Compatibility with an unsafe way no longer keeps such a hole open: the safe way becomes the default, and the old one stays behind a setting.
