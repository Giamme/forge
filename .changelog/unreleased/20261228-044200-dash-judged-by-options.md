---
type: security
breaking: false
audience: user
commits: 
---

**An extension of the app can no longer hide in an option that a command changes something.** The app asks before such a command
runs, and went by the command alone: with a field for an option's name, as in `gh api --{how}`, or with an option of git's that
writes a file or starts a program, it ran without a question. Now each of these must say that it changes something, and no field can
turn a command into one that prints your sign-in.
