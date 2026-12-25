---
type: changed
breaking: false
audience: user
commits: 
---
`/forge "<goal>"` hands your request to the implementer word for word and starts at once. The session no longer reads the repository, rewrites the request and checks the result a second time, which on forge's benchmarks cost as much as the run itself. `forge-solo.sh` takes the request with `--request` (a file, or `-` for stdin) and makes its own run directory when you give none. It prints the implementer's report and the review in full at the end, and so does a plan of one task. With a profile, the size of the request picks the tier, as in `auto`; until now a solo run used the medium tier for everything.
