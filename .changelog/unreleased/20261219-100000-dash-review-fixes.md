---
type: fixed
breaking: false
audience: user
commits: 
---
The dashboard app no longer ends open terminals without asking: `forge dash open` (when the running app must be replaced) and `forge dash stop` name them and ask first, `--force` skips the question, and with no terminal to ask on they exit 6. A page whose app stopped or started again says so instead of showing stale data under "reconnecting". Home's Start a run box keeps its height in a small window, a second `forge dash open` brings the open window forward instead of opening another, `forge dash --help` and `forge dash serve --help` print clean help, and `forge install` makes the skills folder of an installed harness that has none yet.
