---
type: added
breaking: false
audience: user
---
In the dashboard app, an extension with a mistake in its code says so where its page would be, with the file and the
line, instead of staying empty: a mistyped word, a file that is not there, a package that cannot be imported. `forge dash
ext dev` prints it as it comes, `forge dash ext check --live` fails on it and looks at the background page and the parts
in the app's own pages too, and an AI that calls one of its tools hears it at once. The check no longer calls an extension
broken because its page names itself or keeps a state, as the starter of an app does.
