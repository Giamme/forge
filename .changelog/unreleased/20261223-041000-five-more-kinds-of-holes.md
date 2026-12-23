---
type: changed
breaking: false
audience: user
commits: 
---
Implementers and reviewers now know five more kinds of security holes: a check that looks at a value before it is decoded or resolved, a secret on a command line, an uploaded file that runs as a page of the site, a file name or a secret that depends on where a request is redirected, and new files or objects open to more people than the project's own. The implementer also gets a list of the usual kinds of holes, from tokens and sessions to archives and error pages, each with the way to build such a thing safely, and guards a place the way your program already guards others like it. In the benchmarks a reviewer that found a hole of a kind it was not told of mostly left it to you to decide. An implementer that is told of the kind builds it safely from the start.
