---
type: changed
breaking: false
audience: user
commits: 7a9235302, 3e85ba104
---

Claude Code and openclaude sessions that forge starts carry only the tools a worker uses, which makes each about 19,000 tokens smaller, and on a Claude subscription they write their prompt cache for five minutes instead of an hour, which made the same runs 14 to 19% cheaper. `FORGE_SESSION_TOOLS=full` and `FORGE_CACHE_TTL=1h` choose the old ways. A role with an agent or forced skills has the whole set as before.
