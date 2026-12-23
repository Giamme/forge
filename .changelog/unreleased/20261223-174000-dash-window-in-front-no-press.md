---
type: security
breaking: false
audience: user
---

An extension's page cannot take a window that opens or comes to the front for a press in it any more. The browser gives the keyboard to the window for a moment and then to the page that had it, and forge-dash read that as a press: the page could then open a link or copy something by itself.
