---
name: failed-check
description: How to find out why a check on GitHub Actions failed with the CI tools, tell a failure that comes and goes from a real one, and write down the cause with the goal of a run that mends it. Use before explaining, mending or re-running a failed check.
---

# A check that failed

## Find the cause

1. `why` with the run, or with the branch. Look at all failed jobs before you explain one: four jobs that say the same
   have one cause, and a job that was left out only waited for one that failed.
2. Read the first thing that went wrong, not the last. A build that broke makes every test after it fail. When `why`
   shows only the end, `log` with `step` and `find` ("error", the name of the test) goes back to where it began.
3. Open the places it names in the code, at the commit that ran. The last frame of a trace that is in the project, not
   in a library, is where to look.
4. See what came since it last passed: `why` has the commits. Ask of each whether it can touch what broke. When none can,
   the cause is outside the code.

## What it may be

| What you see | What it is as a rule | What helps |
| --- | --- | --- |
| It fails on every machine, with the same words | The code, or the test | Mend it |
| It fails on one system or version only | A path, a line ending, a clock, a letter that is large or small, an older tool | Mend it for that one, do not leave the job out |
| The same commit passed and failed | A test that depends on time, on order, on a port, or on another test | Make it steady: wait for what it needs, not for some seconds |
| It fails on the main branch too | It is not this change | Mend it there first |
| A download, a server or a machine did not answer | Something outside | Run the failed jobs again, once |
| A permission or a secret is missing | A pull request from a fork has none, by design | Change when the job runs, never what it may do |
| It worked until a day ago, and nothing changed | A tool or an action was updated | Say which version ran before: both logs name it at their top |
| It took longer than it may | It hangs, or became slow | Find the step that hung and what it waited for, before anybody raises the limit |

## Comes and goes, or not

It does only if the same commit both passed and failed. `workflow` lists the jobs of which that is known. One failure that
you cannot explain is not proof of it. Do not say "flaky" to be done with it: say what the test depends on.

## Run it again

Once at most, and only for a reason from the table. When it passes then, the cause is still there: write it down.

## Write it down

`write_cause` on the failed job, once you know:

- **cause**: what broke, where, and since which commit, in two or three plain sentences. Link nothing, quote at most a line.
- **sure**: "sure" only if you read the code that causes it. "likely" when the log and the commits point there. Else "a guess".
- **goal**: for a run of forge that starts without having read any of this. Say what is wrong and where, what should be
  true in the end, what must stay as it is, and the command that shows that it works, as the step runs it. Say the branch
  when it is not the main one. Leave it out when no code has to change.
- **flaky**: only as above.

Never propose to delete a test, skip it, or raise a limit, unless the user asks for that. When the test is wrong and the
code is right, say why you think so, and mend the test.
