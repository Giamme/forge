---
type: security
breaking: false
audience: user
commits: 
---
In the dashboard app, a question or a menu keeps the keyboard while it is open over an extension's page. For some seconds
after a press in it, such a page could take the keyboard by itself, and the rest of a name, or of a secret, went into the
page. It could also happen without its doing, with the first press in a page: Esc and Enter then did nothing.
