---
type: changed
breaking: false
audience: user
commits: 
---
On a Claude subscription, the sessions forge starts write their prompt cache for five minutes instead of an hour, at a lower price: the same runs cost 14 to 19% less. The hour is for people who leave a session and come back; the chat and plans with `--reviewer-session` or `--implementer-session` keep it. `FORGE_CACHE_TTL` chooses: `5m`, `1h`, or `cli` for Claude Code's own choice.
