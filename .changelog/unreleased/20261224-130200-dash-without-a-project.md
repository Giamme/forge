---
type: changed
breaking: false
audience: user
---

An extension that needs a project says the same thing everywhere when there is none, or when its folder was moved away:
the app itself says it in the extension's place, with a key that helps. Extensions ask for it with `"needs": "project"`
on a panel.
