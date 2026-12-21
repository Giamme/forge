---
type: added
breaking: false
audience: developer
---
A dashboard app extension's panel can say its `role` (main, detail, stream or tool) and, for a main
panel, a `scope` of project or run: it is then a tab on every project or run page, after the app's
own tabs, and `scope.get` gives it the project or run that page shows. Both are on the consent card
only when given, so the extensions you allowed before keep your OK. `home` still works and `ext check`
warns about it. GitHub's pull requests and issues, CI's workflows and the design boards become project
tabs, CI's runs a run tab: the three built-in extensions ask for your OK once more.
