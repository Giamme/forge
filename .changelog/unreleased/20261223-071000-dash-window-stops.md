---
type: added
breaking: false
audience: user
---
A dashboard window that stops now says so and what went wrong, and offers to load it again, to start without
extensions, or to copy the details for a report. Before, a fault around the panels left the window empty, also after
a reload when the cause was an extension or a setting. When the app's own code does not run, for example in a browser
that is too old, the window says that too.

`forge dash open --no-extensions` opens a window with nothing in it that extensions add, at Manage, where the one that
breaks the app can be turned off. Your extensions stay as they are and other windows keep theirs. The command palette
has it as "Start this window without extensions".
