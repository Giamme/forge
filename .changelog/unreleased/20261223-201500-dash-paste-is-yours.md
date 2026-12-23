---
type: security
breaking: false
audience: user
---

An extension gets what you copied only when you paste. Once the browser had let the app read the clipboard, for a Paste in a terminal, an extension with `clipboard` on its card could read it at any time while you worked in it. Now none can: a page gets the text with your keys, or with the app's own **Paste** in a menu, which it draws and names itself.
