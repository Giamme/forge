# The benchmark loop

[← README](../README.md) · [All docs](README.md)

A log of forge being benchmarked against plain Claude Code, changed, and benchmarked again. Each iteration is
one hypothesis taken from the data, one change, a paired run, and a decision to keep or revert it. It ends when
a forge setup **scores higher than plain at a similar cost and time**: a paired gain outside the noise on both
task sets, at no more than about 1.1× plain's cost and wall time.

- [How it is measured](#how-it-is-measured)
- [Where forge starts](#where-forge-starts)
- [What the lost features have in common](#what-the-lost-features-have-in-common)
- [Iterations](#iterations)

## How it is measured

- **Tasks.** [Web-Bench](https://github.com/bytedance/web-bench) projects: 20 features built on a starting app,
  each checked by hidden Playwright tests. The whole project is one request. A score is the share of the 20
  features whose tests all pass.
- **Two sets.** `dev` is 11 projects whose failures are read to find what to change. `hold` is other projects
  whose failures are not read, so a gain that comes from tuning to `dev` shows there as no gain.
- **Setups.** `plain` is one Claude Code session with the request (opus at high effort). A forge setup is
  `forge auto` with the flags given in its iteration, from a frozen checkout of that iteration's commit. The CLI
  and the models behind the aliases are pinned for the whole loop.
- **Same conditions.** Setups run on the same projects in the same batch, four at a time on one machine, so cost
  and wall time compare within a batch.
- **Noise.** One setup's score on one project moves by 5 to 10 points between runs. Comparisons are paired by
  project and repeat, with the standard error given. Some hidden tests race the page's load or a five-second
  limit, and a busy machine fails them: the failed specs run again twice with nothing else running, and a feature
  counts by the share of those runs it passes.
- **Cost** is what the runs' own logs report (`total_cost_usd`), planner, implementers, reviewers and forge's
  own calls alike. **Wall** is the setup's own time from start to finish.

The harness is `loop/` in Giamme/forge-bench.

## Where forge starts

Before the loop, on forge 0.24 (dev 37f7604) and the models of that week, 11 `dev` projects, one run each:

| Setup | Score | Cost | Wall | Cost vs plain | Wall vs plain |
|---|---|---|---|---|---|
| plain | 86.4 | $19.93 | 83m | 1.0× | 1.0× |
| forge one-task (`--plan never`) | 84.5 | $30.64 | 121m | 1.5× | 1.5× |
| forge balanced (planned) | 73.2 | $49.77 | 134m | 2.5× | 1.6× |

The first two scores are graded again on a quiet machine; graded beside other runs they were 84.5 and 83.6.

Where the one-task money goes, against plain's $19.93 and 83 minutes:

| Part | Cost | Time |
|---|---|---|
| first implementation (the same model and effort as plain) | $21.62 | 92m |
| first review | $7.47 | 21m |
| retries after a failed review (2 of 11) | $1.56 | 3m |

- The review adds 37% to plain's cost and changed the outcome of 2 projects of 11.
- The gate plans anything over 1,500 characters or 6 requirements. All 11 projects are over it, and the plan
  costs 2.5× plain for a lower score.

## What the lost features have in common

Plain and forge one-task together lost 41 different features of 220. Read against the request, they fall into
four groups:

| Group | Examples |
|---|---|
| **Extras nobody asked for** | an `editing` class beside the asked `selected`; a "Reset Theme" button beside the asked "Theme"; the title wrapped in a `span` inside the legend; clever placement of a minimum-size shape where the request's own geometry already says where it goes |
| **Checked one way only** | a shape dragged up and to the left comes out flipped; the cart badge counts products, so adding one three times shows 1 |
| **Open points, read one way in silence** | `.product_quantity` listed among `.product-card` and `.product-name`; links to an admin area shown to everyone |
| **Not in the request at all** | the request says "Edit Form", the test looks for "Edit Blog"; tests that need radio inputs the request never mentions |

The last group cannot be won, which puts the ceiling near 93. The reviewer often sees the other three and lets
them pass: on the cart badge it wrote that the request "doesn't say which it means, so I'm not counting this as
a bug", and three features failed on it.

## Iterations

| # | Change | Commit | Result | Kept |
|---|---|---|---|---|
| 0 | baseline: dev 58013b6 on today's models | 58013b6 | running | – |
| 1 | implementers build what was asked, and no more | ca63dd5 | running | – |
