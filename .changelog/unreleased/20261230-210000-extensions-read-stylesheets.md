---
type: added
breaking: false
audience: user
commits: 
---

**Extensions can read a project's stylesheets and token files**, when you allow it: `css`, `scss`, `sass`, `less`, and `tokens` for
`tokens.json`, `*.tokens.json`, `tailwind.config.*` and the like, in `permissions.files.read`. Only by those names, only what git
does not ignore, and never to write. `files.list` goes on past 2,000 files with `after`.
