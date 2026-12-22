---
name: workflow-file
description: How to read, write, change and speed up a workflow file of GitHub Actions, and which mistakes they often have. Use before explaining a workflow, proposing a change to one, or writing a new one.
---

# Workflow files

`workflow` gives the file as it is on a branch, when it runs, what it asks for, and how its last runs went. A change goes
into the project's folder, under `.github/workflows`, through a run of forge: write its goal with `write_cause` when it
mends a failed job, or say it to the user.

## Read it in this order

1. `on`: when it runs. `push` and `pull_request` together run twice for a branch with a pull request, unless `push` names
   branches. A `schedule` runs the file of the main branch only. `workflow_dispatch` runs the file of the branch it is
   started on, but it can be started at all only once the main branch has the file too.
2. `jobs`: they run side by side unless `needs` says otherwise. When a job fails or is left out, those that need it are
   left out too, unless they say `if: always()` or something like it.
3. `runs-on` and `strategy.matrix`: how many machines it takes. `fail-fast` is on unless it says otherwise: one failure
   cancels the rest, which then look cancelled and not failed.
4. The steps: each `run` is a shell of its own. What one step sets is gone in the next, unless it goes into `$GITHUB_ENV`
   or `$GITHUB_OUTPUT`.

## Mistakes that are often there

- No `timeout-minutes`: a job that hangs runs for six hours, and is paid for.
- No `concurrency` with `cancel-in-progress` on pull requests: each push leaves the runs before it going.
- An action by a tag that moves (`@main`, `@v4`): somebody else decides what runs. For an action that is not GitHub's own,
  the full number of a commit is the safe one.
- `permissions` not named: the token may do more than the job needs. Give `contents: read` for the whole file, and more
  only to the job that needs it.
- `${{ github.event… }}` or a branch's name inside a `run`: whoever writes that text runs commands in it. Hand it over
  through `env`, and write `"$NAME"` in the script.
- `pull_request_target` together with a checkout of the pull request's code: that code gets the secrets.
- A pipe hides a failure in `bash -e`: `shell: bash` turns `pipefail` on, a plain `run` does not.
- A cache whose key never changes, or changes each time.

## Make it faster

See where the time goes first: `run` has each job and step, and `workflow` how long it takes as a rule.

1. What waits: a job that `needs` another without using its result can run beside it.
2. What is fetched each time: the cache of the setup action (`cache: npm`), then one of your own.
3. What runs for nothing: `paths` for a change that only touches texts, one system for the lint, the others for the tests.
4. The longest job decides. Cut it in parts (`--shard`) before you touch the rest.

Do not trade what is checked for time without saying so.

## When you propose a change

Show only the lines that change, with the name of the file, and say what will be different at the next run. A workflow is
tried only by running it: say on which branch, and whether it can be started by hand. Keep the way the file is written,
its order and its names: other jobs and the rules of the repository name them, so renaming a job can block every pull
request.
