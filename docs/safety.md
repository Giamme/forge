# Safety

[← README](../README.md) · [All docs](README.md)

What forge never does to your branch and working tree, what it refuses to run on, and how it keeps reviewed work and merged work the same.

## Safety guarantees

- Solo runs leave source changes uncommitted. Forge creates private review commits, but
  does not commit on the solo source branch, push, or reset the user tree.
- In a decomposed run, commits and merges happen **only** on the `forge/<run-id>/*` task
  branches and the `forge/<run-id>-integration` branch — branches forge created for itself.
  Never your branch, never a push. Your branch and working tree are untouched for the whole
  run.
- The repository's commit hooks (`pre-commit`, `commit-msg`, `prepare-commit-msg`, `pre-merge-commit`)
  do not run on the commits and merges forge makes, and those of a run are not signed: see
  [commit hooks and signatures](#commit-hooks-and-signatures).
- Bypass flags are never added on forge's own initiative. `--yolo-dwarf` / `--yolo-qa` remove
  whatever fence forge put around a role, so that choice is always explicit and visible. How
  much fence there is without them depends on the harness: forge sets an OS sandbox only on
  codex. See [what each role can do](#what-each-role-can-do-per-harness).
- **One dwarf per working tree, always.** Two agents editing one tree interleave their edits
  into a diff neither of them wrote and qa cannot untangle. Parallelism comes from separate
  worktrees, which is why worktrees are mandatory there rather than an optimization.
- A failed task's branch and worktree are **never** deleted — they're the only record of what
  went wrong and the only thing to retry from. A successful task's worktree is removed only
  after `results.tsv` is written and read back. Of a link in it, such as one to the project's
  `node_modules`, only the link goes, on Windows (`mklink /J`) too.
- QA runs in a disposable repository. Mutations to the source or review snapshot invalidate
  acceptance. Disabled editing tools alone do not prevent writes through Bash.
- A review snapshot is as large as the repository's tree, so forge removes it once its review
  ends: task, final, shadow, solo and adopt reviews, whatever the outcome. `review.base`,
  `review.deps`, the prompt, the log and the verdict stay beside it. `FORGE_KEEP_SNAPSHOTS=1`
  keeps snapshots, for debugging. A review ended by a signal can leave its snapshot behind; the
  task's next review, or the plan's next final review, removes it, and so does `forge runs compact`.
- `forge runs compact` and the background compaction at run start never touch an active run (they
  hold its lock), a worktree, or a file forge does not create, and they import the run into the
  dataset strictly before anything goes. Log copies are gzipped, never deleted.

## What each role can do, per harness

forge sets an operating-system sandbox only on **codex**. On the other harnesses a role without
yolo is limited by the harness's permission mode, and a role that has a shell can use it for
anything your user account can do: install dependencies, write outside the repository, reach the
network. Disabled editing tools stop the editor tools, not a shell command that writes a file.
Your own harness settings (a sandbox in its config, deny rules) still apply on top of what forge
passes.

| Harness | Dwarf without yolo | Reviewer (QA, planner) without yolo | What yolo changes |
|---|---|---|---|
| codex | `--approve-for-me`: commands run inside the sandbox your codex configuration gives `codex exec`; forge does not choose one | **read-only sandbox**: reads everything, writes only its own temp dir, no edits to the tree | drops the sandbox and approvals (`--dangerously-bypass-approvals-and-sandbox`) |
| claude, openclaude | `--permission-mode acceptEdits --allowedTools Bash Read`: edits, an unrestricted shell and any file it can read | the same shell, with `Edit`, `Write` and `NotebookEdit` disabled; it can still write through Bash | `--dangerously-skip-permissions`: every tool, no prompts |
| opencode | `--auto`, always: every tool, including the shell | `--auto --agent plan`: opencode's read-only agent, not a permission boundary | nothing for the dwarf (it already has `--auto`); a reviewer loses `--agent plan` |
| grok | `--permission-mode acceptEdits --allow Bash --allow Edit`: edits plus an unrestricted shell | the same shell, with `Edit` and `Write` denied; it can still write through Bash | `--always-approve`: every tool, no prompts |
| pi | every tool, including the shell: pi has no permissions to set | the same shell, without `edit` and `write`; it can still write through bash | nothing for the dwarf; a reviewer gets the edit tools back |
| kimi | every tool, including the shell: with `-p` it never asks | the same shell, in an agent without the edit tools; it can still write through it | nothing for the dwarf; a reviewer gets the edit tools back |
| copilot | `--allow-all-tools --allow-all-paths`: every tool, including the shell, and any file | the same shell, without `create`, `edit` and `apply_patch`; it can still write through it | `--allow-all`: the web's addresses too; a reviewer gets the edit tools back |
| qwen | `--approval-mode yolo`: every tool, including the shell | the same shell, without the edit tools; it can still write through it | nothing for the dwarf; a reviewer gets the edit tools back |
| vibe | `--auto-approve --trust`: every tool, including the shell, and the project's own instructions count | the same shell, without the edit tools; it can still write through it | nothing for the dwarf; a reviewer gets the edit tools back |
| antigravity | `--mode accept-edits`: edits, but **no shell command at all** (a denied command aborts the run) | `--mode plan`: reads only, no shell | `--dangerously-skip-permissions`: the only way to run commands |

What protects your work whatever the harness: a dwarf works in a worktree or on your uncommitted
tree as described above, a reviewer works on a disposable snapshot, and forge fingerprints the
tree before and after each review, so a reviewer that changed what it was judging does not pass.
The exception is [fixes in review](reviews.md#fixes-in-review-opt-in), which the built-in profiles
turn on: the reviewer then has the dwarf's permissions in its own snapshot, may repair the small
findings it confirms there, and forge takes the repair (one more commit on the task's branch, or an
uncommitted change in a solo run) only when it is small and is what the findings report.
`--no-review-fixes` turns it off.
None of that stops a shell command from writing elsewhere on your machine. If you need that, run
the harness inside its own sandbox (a container, or the harness's sandbox setting).

## When your agent's commands run in a sandbox

Codex runs the commands of its agent in a sandbox by default, and Claude Code does so once you turn it on with `/sandbox`. A
command in there may write in the project and in a temporary folder. Codex also keeps the project's `.git` and the network
from it, and Claude Code every website that you have not allowed.

A run needs more than that: its records are in forge's data folder, its worktrees stand beside the project, its branches are
in `.git`, and the agents that it starts talk to their models. So a run starts outside of the sandbox. A command of forge's
that cannot write says so in one line before it does anything, and your agent can run it again outside: by default Codex asks
you first, and Claude Code goes by your permission rules. What only reads works inside, such as `forge runs`, `forge watch`,
`forge handoff show` and `forge control show`.

On native Windows only Codex has such a sandbox, of [three kinds](https://learn.chatgpt.com/docs/windows/windows-sandbox). In
two of them, `mxc` and `unelevated`, Git Bash cannot start, and forge needs it: there every command of forge's runs outside. In
the third, `elevated`, they work as above, but Codex keeps `~/.config` from its agent, and with it the list of your runs:
`forge runs` says so and runs outside, while `forge watch` with the run's folder works inside.

To allow it once and for all, put the full path of the folder that has forge's `SKILL.md` in place of `SKILL`:

- **Codex**, in `~/.codex/rules/default.rules`. Then start Codex again:

  ```
  prefix_rule(pattern=[["forge", "forge.cmd"]], decision="allow")
  prefix_rule(pattern=["bash", ["SKILL/scripts/forge-solo.sh", "SKILL/scripts/forge-parallel.sh"]], decision="allow")
  ```

- **Claude Code**, in `~/.claude/settings.json`:

  ```json
  {"sandbox": {"excludedCommands": ["forge *", "bash SKILL/scripts/*"]}}
  ```

This lets out what forge starts as well, and [most dwarfs have a shell](#what-each-role-can-do-per-harness) that can do anything
your account can. Both agents go by how a command begins, so one with the goal written into it (`<<`) or with a `cd` in front
stays inside, and is run again outside as above.

## Commit hooks and signatures

A run commits each attempt and merges each task by itself, on its own branches and in its own worktrees, for the
review and the checks to judge. That is a record forge keeps, not a commit a person makes, so what your repository sets
up for those stays out of it:

- **Commit hooks do not run.** A worktree may lack what they call (`node_modules`), a `commit-msg` hook would
  refuse forge's own messages, and one that formats files (black, Prettier, lint-staged) would change them after the
  reviewer's diff was taken. A hook kept in the repository (`.husky/pre-commit`) could also be one the task has just
  written. `plan` names the hooks it finds. **What they check goes unchecked unless your check command runs it**:
  `--verify 'npm test && npx eslint .'`, or `pre-commit run --all-files` in `.forge/verify`.
- **Commits are not signed**, whatever `commit.gpgsign` says: a signature would say that you made them, and could
  ask for a passphrase while nobody is there. The one that `integrate` makes on your own branch is yours, and is
  signed when you sign your commits. If git cannot make it, nothing changes in your branch and the reason is in
  `integrate-*/merge.log`; in the dashboard, "Open a terminal" has the merge typed for you.
- **`post-checkout` does run** in every new worktree, for it may be what sets one up. If it fails, forge goes on.
- **Merges are in your name**, or in forge's where git knows none for you.

`FORGE_COMMIT_HOOKS=on` in forge's environment leaves hooks and signatures to git, as for any commit. A commit that a
hook then refuses fails its task (`ERROR`), with the hook's words in `tasks/<id>/commit.out`.

## Your own git settings

What git prints in a run is for forge and the agents to read: the patch that a reviewer judges, the names of what changed.
So forge asks for it as git writes it by default, whatever your `~/.gitconfig` says of prefixes (`diff.mnemonicPrefix`,
`diff.noprefix`), colors, a diff viewer (`diff.external`, `textconv`), lines of context, signatures in a log or new files left
out of a status. Your name, your signature on the merge into your branch, line endings and filters such as Git LFS go by
your settings as ever, and so does each `git` that an agent or your check command runs. If you take in signed commits only
(`merge.verifySignatures`), `integrate` keeps to it and does not make the merge, for forge's commits are not signed.

## Preconditions

- Not a git repo → decomposed runs refuse. Worktrees are impossible and there's no honest
  fallback.
- Uncommitted changes → **warned prominently.** Worktrees branch from a commit, so your local
  edits are invisible to every dwarf. This is the likeliest route to a confusingly wrong
  result.

## Execution integrity

Forge now captures solo changes against a recorded starting snapshot, including staged edits,
without altering the user's index. Existing work is recorded separately in `existing.diff`.
QA receives the full implementation requirements and reviews a disposable repository; source
or snapshot changes invalidate the result. Only the recorded reviewed task commit can merge.

Parallel execution rechecks dependencies before each task and retry. Failed prerequisites leave
consumers BLOCKED. Directory and child file declarations are serialized.

`forge-dispatch.sh doctor --spec sol --role dwarf` validates a selected model recipe using local
CLI help. Solo and parallel runners preflight the whole selected pipeline before implementation.
These checks do not establish authentication, billing or live model availability.

Use `forge-parallel.sh run <plan> --verify 'your check command'` or put the command in
`.forge/verify` to verify the combined result. Of a file with several commands, one on each line, all have to pass.
Output and exit status are saved with the plan.
Integration checks a candidate containing the current user branch before updating it. A missing
command is reported as UNVERIFIED; a failing configured check blocks integration. The project's
own test suites that the command does not run are named as warnings (advisory), and a failing
command is rerun once so a flaky lane is reported rather than failing the run — see
[verification coverage and flaky reruns](reviews.md#verification-coverage-and-flaky-reruns).
`integrate` also names any task that is not merged and therefore not part of what it delivers.
