---
type: security
breaking: false
audience: user
---
An extension of the dashboard never reads or writes a dot file or anything in a dot folder (`.env`, `.git`, `.claude`), also when it asks by another name. A link inside one of its folders could lead it to one, and on Windows so could the short name the disk gives each (`GIT~1`).
