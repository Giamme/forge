## Planning

One implementation needs no plan: the implementer reads the code and decides, and a plan written
for it costs as much as the run does. Pass an approach (`forge-solo.sh --approach <file>`) only when
the user agreed to one or asked for one first.

A decomposed run needs one, because the capsule prevents two dwarves from touching one *file* but
nothing stops them inventing incompatible *interfaces* at a seam they share. By default **you** write
it: read the repository, decide the approach, and put it in the tasks' prompts.

Before you plan screens that nobody has drawn, or a change whose reach you cannot tell, see whether one of the
[app's extensions](extensions.md) should come first. A task can also [work with one](extensions.md#inside-a-run).

`--planner <spec>` hands that stage to a named model instead — one dispatch for the whole
run, never one per task. A single planner is the point: one mind designs both sides of every
seam, where N independent planners would recreate the problem. Effort defaults to `xhigh`,
since a bad plan is executed at full price by every dwarf downstream of it.

Offer optional installation once before a direct planner dispatch with
`bash <skill_dir>/scripts/forge-install-ripwire.sh`. Propagate `FORGE_RIPWIRE=off`
when the user opted out. Supply `--ripwire-query-file` when requirements are separate
from the assembled planner prompt; see [Ripwire context](ripwire.md).

```bash
bash <skill_dir>/scripts/forge-dispatch.sh planner <spec> \
  --repo "$REPO" --run-dir "$FORGE_RUN" --prompt-file "$FORGE_RUN/planner.prompt"
```

The planner is instructed to read only and uses QA permission flags. These flags alone do not enforce filesystem immutability.
Ask it for the approach only: in a decomposed run, `tasks.tsv` rows plus a few lines of
approach per task; in a single-task run, just the approach. Ask too for tasks small enough to
pass on a first attempt, each ending its prompt with an `## Acceptance criteria` section of
checks the reviewer can verify, and, for a task about timeouts, parsing or an input format, an
`## Out of scope` section listing the cases it need not handle (reviewers do not block on them);
see [task size](decompose.md#task-size-and-acceptance-criteria). Write each task's approach to
`tasks/<id>/approach.md`, where the runner picks it up for both the dwarf and qa.

If `plan` exits 4 (the prompt or coverage gate is `on` and sent work back), read
`<plan>/plan.sendback.md` and re-dispatch the planner with that file appended to its prompt: it
rewrites the listed `prompt.md` files and extends or adds tasks for each uncovered requirement.
Then run `plan` again, once; forge never sends the same task or requirement back twice. Under
the table, the `decision-model gates:` block lists what drift and forward added to
`tasks.tsv` (files and deps, `on` only) and what is still flagged; see
[decomposition](decompose.md#plan-gates-sent-back-and-the-block-under-the-table).

Show the approach before dispatching and let the user change it. That gate is the last
moment the plan is free; after it, changing the plan costs a whole run.

## The planner contract (`forge-planner.py`)

`scripts/forge-planner.py` is the contract between a planner and forge, so no session has to
turn a free-form reply into `tasks.tsv` by hand. A later `forge-parallel.sh auto` calls
`prompt` and `parse`; you can call them yourself. Standard library only. `prompt`, `parse`,
`gate` and `one-task` refuse (exit 2) a plan dir that already has `tasks.tsv`; `node-prompt` and
`node-parse` are about one task of a plan that exists.

```bash
python3 <skill_dir>/scripts/forge-planner.py prompt --plan "$PLAN" --goal-file goal.md [--level low|medium|high] [--repo DIR [--at [NAME=]COMMIT]...]
                                                       [--reads NAME=DIR]...
python3 <skill_dir>/scripts/forge-planner.py parse  --plan "$PLAN" --reply reply.txt
python3 <skill_dir>/scripts/forge-planner.py gate     --plan "$PLAN" --goal-file goal.md
python3 <skill_dir>/scripts/forge-planner.py one-task --plan "$PLAN" --goal-file goal.md [--difficulty medium] [--repo DIR [--at COMMIT]]
python3 <skill_dir>/scripts/forge-planner.py node-prompt --plan "$PLAN" --task ID [--start keep|fresh]
python3 <skill_dir>/scripts/forge-planner.py node-parse  --plan "$PLAN" --task ID --reply reply.txt [--out FILE]
```

**`prompt`** writes `$PLAN/planner.prompt` and prints its path: the planner's role (read-only),
the request verbatim, the decomposition rules and the reply format. The rules are those of
[decompose.md](decompose.md) plus: one task is a valid answer; a pure chain is worse than one
task (prefer parallel branches); never two tasks on one file unless a dep orders them; a
single-file deliverable is split by module, each task owning its own source file, with one final
low-difficulty task assembling the required file (a module task told to run the build is told not
to commit its output); each task prompt ends with `## Acceptance
criteria` and never asks for the whole suite; and a task says what to do and leaves how to its
implementer, whose rules on building what was asked, user interfaces and hostile input the prompt
quotes. A planner you dispatch by hand (above) can be given this same prompt file as `--prompt-file`.

**The reply** holds exactly one fenced block opened by ```` ```forge-plan ```` whose body is JSON
with the key `tasks` and, optionally, `groups` and `later`:

```
{"tasks": [{"id": "parse-config", "deps": [], "difficulty": "medium", "risk": "low",
            "files": ["src/config.py", "tests/test_config.py"],
            "title": "Parse the new config section", "approach": "…",
            "prompt": "… ## Acceptance criteria …"}],
 "groups": [{"id": "config-limits", "title": "Config limits",
             "goal": "The limits section is read into Config with the defaults the request names.",
             "members": ["parse-config"]}]}
```

`groups` names steps the user will think of as one: tasks that together deliver one goal, usually
one group per wave of the plan's dependency order. Each group has a short title and a goal
sentence that says what is true once its tasks are done. A group may hold one task, and a task
may be left out of every group. Omit the key to return no groups.

**Subtasks and later stages (optional).** A task that is itself several pieces that can be
built and reviewed apart may carry `subtasks`: a list of 2 to 20 objects with the same keys as a
task. Each subtask's `files` are inside its parent's `files`, its `deps` name sibling subtasks
only, and a subtask may carry `subtasks` of its own (at most 6 levels in a reply; the run's
limits decide what is made). A task may also carry `reason`, one line of at most 500 characters:
why it is split this way, or why it is kept whole. A split is never required. When the request
is too large for one plan, the reply puts the first coherent stage in `tasks` and lists the
stages that follow in `later`: 1 to 10 objects with exactly `title` (one line) and `goal` (at
most 4000 characters).

```
{"tasks": [{"id": "config", "deps": [], "difficulty": "high", "files": ["src/config/", "docs/config.md"],
            "title": "The limits section", "approach": "…", "prompt": "… ## Acceptance criteria …",
            "reason": "the parser and its documentation can be reviewed apart",
            "subtasks": [{"id": "parser", "deps": [], "difficulty": "medium", "files": ["src/config/"], …},
                         {"id": "docs", "deps": ["parser"], "difficulty": "low", "files": ["docs/config.md"], …}]}],
 "later": [{"title": "Serve the limits", "goal": "The API returns the limits the config holds. …"}]}
```

**Several repositories.** In a plan with a `repos.tsv` ([several repositories](decompose-repos.md)) the prompt lists them, with
where the planner reads each (`--reads`, for one that is not read in its checkout), and says how a goal is divided over them.
Every task of the reply then has one key more, `repo`: the name of the repository that it changes. Its `files` begin at the
top of that one, and so do those of its subtasks, which change the same one and need no `repo`. `parse` refuses a task
without it, or with a name that is not in the list, and writes the name to `tasks/<id>/repo.name`. `gate` always prints
`plan` there, and `one-task` refuses (exit 2): a task changes one repository.

```
{"tasks": [{"id": "redeem", "repo": "shop-api", "deps": [], "difficulty": "medium", "files": ["src/redeem.py"], …},
           {"id": "voucher-field", "repo": "shop-web", "deps": ["redeem"], "difficulty": "low", "files": ["src/voucher.js"], …}]}
```

**`parse`** is strict and never guesses or repairs. It refuses a reply unless: there is exactly
one `forge-plan` block whose body is an object with the key `tasks` and no keys other than the
optional `groups` and `later`; `tasks` is 1 to 20 objects with exactly the keys `id, deps, difficulty, files,
title, approach, prompt` (and `repo` with several repositories); each `id` matches `^[a-z0-9][a-z0-9-]{0,39}$` and is unique; `deps` are
known ids with no cycle; `difficulty` is `low`, `medium` or `high`; `files` is a non-empty list of
repo-relative paths (no absolute path, no `..`, no tab, comma or newline); `title` is one
non-empty line without a tab; `approach` is a string (it may be empty); `prompt` is non-empty and
has a `## Acceptance criteria` heading. A task has three optional keys: `subtasks` and `reason`
(above; a `subtasks` list that breaks a rule, or a `reason` that is not one line, refuses the
reply) and `risk` (#122), which never refuses a reply: `low`, `medium` or `high` is written to `tasks/<id>/risk`, anything else (or no
key) writes nothing.

`groups`, when present, is a list of objects with exactly the keys `id`, `title`, `goal` and
`members`. `id` matches the same slug as a task id, is unique among the groups, and is not a task
id. `title` and `goal` are one non-empty line each, at most 200 characters, with no tab or other
control character. `members` is a non-empty list of task ids from this reply, kept in reply order;
a member that is not a task of the reply, a task in two groups (or listed twice in one), a
duplicate id, an id equal to a task id, a missing field, or a multi-line title or goal refuses
the reply. The planner never sets
`review`: every row is written `review` `task` and `qa` `-`. Group review is the user's opt-in.

On success it writes `tasks.tsv` (dwarf and qa `-`), `tasks/<id>/prompt.md` (the task's prompt,
then `## The whole request` and `$PLAN/request.md` verbatim, so no requirement is lost) and, for
a non-empty approach, `tasks/<id>/approach.md`. A task with `subtasks` also gets
`tasks/<id>/split.proposal.json`, which `forge-parallel.sh plan` turns into its sub-plan within
the run's limits; a task with only a `reason` gets `tasks/<id>/split.reason`, recorded with the
decision to keep it whole. `later` is written to `later.json`. When the reply includes `groups`, it also writes
`groups.tsv` (`id`, `review`, `qa`, `members`, `title`, `goal`; a header alone when the list is
empty) in that same pass. A reply with no `groups` key writes no `groups.tsv`, and the other
files are unchanged. `$PLAN/request.md` must hold the user's request (exit 2 when missing). On a
refusal it writes only `$PLAN/planner.refused` (the first reason and the reply's path), prints
both and exits 4; nothing else is written, including `groups.tsv`. Fix the reply (or re-dispatch
the planner with the reason appended) and run `parse` again.

Those rows are how a wave gets a purpose. Brief mode's wave questions are about a group: the
title is the step and the goal is what the question is deciding. The approval table prints a
`groups:` block under the tasks (id, title, goal, members). `plan --group-review` opts the groups
into one review each (`review` becomes `group`, one QA pass for the members). Without that flag
every group stays `review` `task` and `qa` `-`, and each member is reviewed on its own. Editing
`groups.tsv` is the other way to opt in.

**`gate`** decides before any planner is paid for: `one-task` when the request has at most 30,000
characters, else `plan`. It prints the decision and records the signals (`requirements` is counted
by `split_requirements` of `forge_jev/coverage.py`), the threshold and the rule in
`$PLAN/plan-gate.json`. On every benchmark that ran the same requests both ways, up to
12,400 characters, one task on the high tier did at least as well as a plan
([One task or a plan](../docs/bench-loop.md#one-task-or-a-plan)); the limit leaves some room above that.

**`one-task`** writes a one-row plan with no planner: id `task`, files `.`, the request as the
prompt followed by one acceptance criterion, and the request's first line as the title. Without
`--difficulty` the task is `medium` when the request has at most 3,000 characters outside its code
blocks, and `high` when it is larger. With `--repo` naming a repository that holds no program yet
it is `high` at any size: there a few sentences ask for a whole program. `--at COMMIT` looks at that
commit instead of the checkout, for a plan that follows another one; `prompt` takes both flags too. A
request that brings the description of a service (OpenAPI, AsyncAPI, a GraphQL schema or gRPC) has said
what to build, and goes by its size there too.

**`node-prompt`** asks about one task of a plan that already exists: split it into subtasks
inside its own files, or keep it whole and say why. It writes `tasks/<id>/split.prompt` and
prints its path: the task's prompt verbatim, why it stopped (`decision.md`) and the tail of its
last review when there are any, the rules, the run's limit on subtasks per split, and the reply
format. `--start fresh` says the work so far is set aside; the default `keep` says the subtasks
build on it. `forge-parallel.sh retry <plan> <id> --decide split --planner SPEC` and
`run --auto-split` call it and dispatch the planner (read-only, in the task's worktree).

**`node-parse`** is the strict parse of that reply, or of subtasks a person wrote: the
`forge-plan` block when the text has one, else the text as the bare JSON object. The object has
`tasks` (1 to 20; one task means keep it whole) and optionally `reason`. It writes
`tasks/<id>/split.proposal.json` (or `--out FILE`). On a refusal it writes
`tasks/<id>/split.refused`, prints `subtasks refused: <reason>` and exits 4. `retry --decide
split --subtasks FILE` calls it on FILE.
