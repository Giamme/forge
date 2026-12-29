---
type: fixed
breaking: false
audience: user
commits: bfcd9200b, e1ff865f0, bb69a0678
---

forge runs in a repository whose folder has a name that git cannot use in a branch, such as `caffè & crème (v2)`: it was planned and then never ran. A repository without a commit, and a folder that is no repository, are refused before the planner is paid for. `forge runs rerun --run` works with a space in the path, and forge-ui finds a project whose folder ends with one.
