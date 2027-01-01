# Decomposed runs: several repositories

One run can change several repositories: a service and the page that calls it, a library and the
programs that use it. They are planned as one, reviewed as one and landed at once. Read this file when a
goal needs that, or when a plan directory has a `repos.tsv`. Everything else about decomposed runs holds as
it stands ([planning](decompose.md), [reviews](decompose-review.md), [recovery](decompose-recovery.md),
[integration](decompose-integration.md)); below is only what is different.

## Contents

- [Starting one](#starting-one)
- [Tasks](#tasks)
- [What an agent sees of the other repositories](#what-an-agent-sees-of-the-other-repositories)
- [Commands, checks and reviews](#commands-checks-and-reviews)
- [Landing](#landing)
- [Runs that follow each other](#runs-that-follow-each-other)
- [What stays within one repository](#what-stays-within-one-repository)
- [In the plan directory](#in-the-plan-directory)

## Starting one

Give `--repo` once for each repository. The planner starts in the first and reads them all.

```bash
forge run plan --repo ~/dev/shop-api --repo ~/dev/shop-web --goal-file goal.md   # with no session
bash <skill_dir>/scripts/forge-parallel.sh auto "$PLAN" --repo ~/dev/shop-api --repo ~/dev/shop-web \
  --goal-file goal.md --planner <spec>
bash <skill_dir>/scripts/forge-parallel.sh plan "$PLAN" --repo ~/dev/shop-api --repo ~/dev/shop-web   # your own tasks.tsv
```

Ask which repositories a goal is about when the user has not said: a run cannot take in one more once it has
started. The approval table names them, and has a `repo` column:

```
run forge/gift-cards   2 repositories
  shop-api  /home/me/dev/shop-api  (2 tasks)
  shop-web  /home/me/dev/shop-web  (1 task)
```

- Each one is called what its folder is called. Of two folders with the same name, each has its parent's in
  front: `blog-api` and `shop-api`. That name is how the run speaks of it everywhere.
- They are git repositories with a commit, 12 at most. Two folders in one repository are one, and the run works in
  the whole of it. Two worktrees of one repository are refused, for the run's branches would be the same ones in both.
- The run has the same branch names in every one of them (`forge/<run>-integration`, `forge/<run>/<task>`).
- A goal for several repositories always gets a planner, whatever its size: one task changes one repository, so
  `auto --plan never` is refused, and `forge-solo.sh` takes one `--repo` alone.
- The profile and the decision-model settings are the user's or those of the first repository, and `.forge/decide.json`
  with `"privacy": "never-send"` in any of them keeps the whole run's text to itself.
- An agent or a skill that you name is, for each task, the one that its own repository calls so, else the one of
  the first repository that has the name. The approval table shows both where two of them use it, as `NAME` and
  `REPOSITORY/NAME`.

## Tasks

**A task changes one repository.** `tasks/<id>/repo.name` holds its name, and `files` in `tasks.tsv` begin at the
top of that one. A task without the file is in the first repository. The planner says it with the key `repo`, which
every task of its reply has then ([the planner contract](planning.md#the-planner-contract-forge-plannerpy)).

- Work that needs a change in two repositories is two tasks. A repository that needs none gets no task: it is
  there to be read, and no branch of it is touched.
- `deps` go from one repository to another as they do within one: the later task starts with what the
  earlier one merged there to read, and to test against.
- Where both sides only have to agree on a form (what an endpoint answers, a type, a message), write that form
  in the approach of both tasks and let them run at once. Neither implementer sees the other one's prompt.
- The same path in two repositories is two files, so such tasks run side by side.
- A subtask works in the repository of its task.

```bash
printf 'shop-web\n' > "$PLAN/tasks/voucher-field/repo.name"
```

## What an agent sees of the other repositories

An implementer works in a worktree of its own repository. Its capsule has a section `## Repositories`: which one it
changes, and for each of the others the checkout that holds everything the run has merged there by now. They are for reading only.
Where two repositories stand side by side on the disk, `../shop-api` leads there from the worktree too, so a build or a test
that looks for its neighbour finds the run's version of it. A task's reviewer has the same, beside its copy.

What one repository's work needs from another belongs to a task there. A reviewer who finds that names the file with
the repository in front (`shop-web/src/cart.js:12`), and the finding goes to the tasks of that one: to the retry
of the task that has the file, to [fix tasks](decompose-review.md#the-finding-sweep-opt-in), to
[issues](findings.md) in that repository.

## Commands, checks and reviews

Each repository is set up and checked as its own files say (`.forge/setup`, `.forge/verify`, `.forge/verify.d/`,
`.forge/verify-subset`, `.forge/screenshots`), beside the run's version of the others. A command given by hand
says whose it is, for `run` and for `retry`:

```bash
bash <skill_dir>/scripts/forge-parallel.sh run "$PLAN" --setup 'shop-web=npm ci' \
  --verify 'shop-api=make test' --verify-lane 'shop-web=unit=npm test'
```

- Only repositories in which something merged are checked. The run's verification is `PASS` when every one of
  them passed, and the summary says which one did not.
- `attribute <plan> --repo NAME` looks for the merge that broke the checks of one repository, and
  `adopt <plan> --repo NAME …` takes a commit made outside forge into it. Both find it themselves where only one fits.
- `review <plan>` and `integrate --final-review` are one review of all of it: the reviewer reads one folder with a
  folder for each repository, those that the run did not change included, and one diff. It is asked whether both sides of what
  passes between them agree. Its paths, and those of its findings, begin with the repository's name.

## Landing

`integrate <plan> --approved` takes the run's work into the branch that each repository is on: **into all of them,
or into none**.

1. What stands in the way is looked for in every one of them first, and told at once: changes that are not
   committed, files of the user's where the run brings its own, no branch checked out.
2. The work is merged in a candidate of each, and each candidate is checked beside the others' candidates. With
   `--final-review`, one review reads them all.
3. Only then do the branches move, one after the other. Where one cannot, those that moved go back.

A conflict or a failed check in one repository so leaves the others as they were, and the message names the one it was in. Once that is
put right, the same command lands all of them. A repository whose branch has the work already, because
the user merged the integration branch there by hand or an integrate was cut off, is passed over.

`forge pr <plan>` writes a pull request's text for each repository, naming the others; `--create` opens a draft in
each, once every branch is pushed ([forge pr](../docs/commands.md#forge-pr)).

## Runs that follow each other

`--after <prev>` works between runs in different sets of repositories, as long as they share one. In each one they
share, the new run starts from the work of the earlier one; in the others from the branch that is checked out.
`integrate` of the last one brings what every run before it did in the last one's repositories; what an earlier one
did elsewhere waits for the `integrate` of that run. A plan that starts from a merge that failed its checks names
it for each: `--at shop-api=<commit> --at shop-web=<commit>`.

`handoff`, `handoff resume`, `forge runs rm|rerun|compare`, `forge issues`, `forge du` and `forge worktrees` take the run as a whole,
and forge lists it in each of its repositories.

## What stays within one repository

- `split` and `combine` move tasks between plans of one repository and refuse a run in several.
- A group with one shared review has its members in one repository. `--groups waves` makes them so.
- `--collapse-chains` leaves a chain that goes from one repository to the next.
- A run keeps its repositories. A plan that has not run yet takes others with a new
  `plan <dir> --repo … --repo …`.
- Project memory (`.forge/`), findings and worktree places belong to each repository, as ever.

## In the plan directory

| Path | What it holds |
|---|---|
| `repos.tsv` | `name<TAB>path`, one line for each repository, the first being the plan's `repo`. A plan without the file works in one |
| `tasks/<id>/repo.name` | the repository that the task changes |
| `repos/<name>/` | of each repository but the first, what a plan directory keeps of its only one: `repo`, `wt_root`, `integration.base`, `accepted.integration`, `setup_cmd`, `verify_cmd`, `verify.d/`, `tasks/_integration/` |
| `repos/<name>/verification.*`, `integrated` | of every repository, the first too: what its checks said, and how its branch took the work in. The plan's own `verification.*` and `integrated` say it of all of them together |
| `integrate-*/repos/<name>/integrate.result` | how one integrate went there. `held` is one with which nothing was wrong while another stopped it. The `integrate.result` above them has `repos`, those that had work to take in, and `repo`, the one that stopped it |

The worktrees of the first repository are where every run's are, those of another in `_repo-<name>/` beside them.
