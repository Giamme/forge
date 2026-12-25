---
type: security
breaking: false
audience: user
commits: 
---
In the dashboard app, the page of an extension that began with a tag or a comment written in an odd way could run a
script of its own before the app's, which takes calls to other browsers (WebRTC) out of the page. The app's script comes
first now, however a page begins.
