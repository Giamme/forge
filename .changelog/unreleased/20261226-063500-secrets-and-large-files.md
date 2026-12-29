---
type: fixed
breaking: false
audience: user
commits: 
---

**Repositories with secrets in git-crypt.** No run started in one: git makes no worktree there without the keys, and Forge said only
“could not create integration worktree”. The worktrees of a run have the keys now, where you have unlocked the repository. So its agents
can read the secrets, as they could in your own checkout; in git and in what is reviewed they stay encrypted. And when git makes no
worktree, as without a large file that Git LFS cannot get, Forge gives git's reason, and says how a run goes without the large files.
