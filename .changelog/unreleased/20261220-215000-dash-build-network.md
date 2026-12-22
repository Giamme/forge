---
type: fixed
breaking: false
audience: user
commits: 
---
`forge dash build` no longer sits silent for minutes on a network where IPv6 goes nowhere: each address of go.dev and nodejs.org gets a few seconds before the next is tried, alternating IPv6 and IPv4. It says what it is looking up and shows how much of each download has come, and an Enter pressed while it was busy is no longer taken as the answer to its question (`forge dash install` too).
