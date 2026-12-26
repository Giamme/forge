---
type: fixed
breaking: false
audience: user
commits: 
---

A check whose last line is one such as `[ -f dist/app.js ] && node dist/app.js` fails where the file is missing. It passed there. On the
lines above it a second question, as in `[ -d web ] && [ -f web/package.json ] && npm test`, and `command -v shellcheck >/dev/null && …`
count as questions too, and no longer fail the check where the answer is no. What follows a `;` on such a line runs in any case.
