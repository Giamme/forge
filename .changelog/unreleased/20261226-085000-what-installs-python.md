---
type: fixed
breaking: false
audience: user
commits: 
---

**Where the app finds no Python or no forge, its page hands over commands that work there.** It said that Python is missing, and
not what installs one: now it does, for Windows, a Mac and Linux. On Windows each command stands by itself and is called `forge.cmd`
or `npm.cmd`, since the PowerShell that Windows opens by itself knows no `&&` and runs no scripts as it comes. Where forge was
missing, the page's last command named the app's own program, which is on nobody's `PATH`.
