---
type: fixed
breaking: false
audience: user
---
On Windows, the app no longer risks ending itself, or another program, when it stops a command. It found what a command had started by the number of its process alone, and Windows gives that number out again once a process is gone. The app now ends what the command really started.
