---
type: changed
breaking: false
audience: user
commits: 
---
`forge dash build` shows each phase on a live line: a spinner and the time it has taken while it looks up Go and Node, a bar for each download, and, for each numbered build step, the last line the step printed (a first `go build` says nothing for minutes otherwise). A step that fails prints its output, with the whole of it kept in `<data home>/forge/dash-build.log`. Off a terminal it writes a line when each phase starts and ends.
