---
type: added
breaking: false
audience: user
highlight: true
commits: 
---

**One run can change several repositories.** A service and the page that calls it, a library and the programs that use it: name each with a `--repo` of its own (`forge run plan --repo ~/dev/api --repo ~/dev/web`), or press **+** beside the repository in New run or in a planning chat. The planner reads them all and gives each task the one that it changes, tasks wait for each other across them, one review reads all the changes together, and the work goes into every branch or into none. The run is in the list of each of its projects, and `forge pr` writes a pull request for each.
