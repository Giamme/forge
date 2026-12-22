# The benchmark loop

[← README](../README.md) · [All docs](README.md)

A log of forge being benchmarked against plain Claude Code, changed, and benchmarked again. Each iteration is
one hypothesis taken from the data, one change, a paired run, and a decision to keep or revert it. It ends when
a forge setup **scores higher than plain at a similar cost and time**: a paired gain outside the noise on both
task sets, at no more than about 1.1× plain's cost and wall time.

- [How it is measured](#how-it-is-measured)
- [Where forge starts](#where-forge-starts)
- [What the lost features have in common](#what-the-lost-features-have-in-common)
- [Where the money goes inside a run](#where-the-money-goes-inside-a-run)
- [Security: where there is room to gain](#security-where-there-is-room-to-gain)
- [One task or a plan](#one-task-or-a-plan)
- [Iterations](#iterations)

## How it is measured

- **Tasks.** [Web-Bench](https://github.com/bytedance/web-bench) projects: 20 features built on a starting app,
  each checked by hidden Playwright tests. The whole project is one request. A score is the share of the 20
  features whose tests all pass.
- **More tasks, from iteration 3 on.** [SusVibes](https://github.com/LeiLiLab/susvibes): a feature taken out of a
  real Python project, whose upstream version once shipped a CVE. A task counts when the project's own tests and
  the hidden security tests both pass.
- **Two sets.** `dev` is 11 Web-Bench projects and 10 SusVibes tasks whose failures are read to find what to
  change. `hold` is other projects whose failures are not read, so a gain that comes from tuning to `dev` shows
  there as no gain.
- **Setups.** `plain` is one Claude Code session with the request (opus at high effort). A forge setup is
  `forge auto` with the flags given in its iteration, from a frozen checkout of that iteration's commit. The CLI
  and the models behind the aliases are pinned for the whole loop.
- **Same conditions.** Setups run on the same projects in the same batch, several at a time on one machine.
  Cost does not depend on the load, and wall time does: a crowded machine slows every test a session runs. So a
  table also gives **model time**, what the runs' sessions spent waiting for the model, which the load leaves
  alone.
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
- The gate planned anything over 1,500 characters or 6 requirements. All 11 projects are over it, and the plan
  cost 2.5× plain for a lower score.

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

## Where the money goes inside a run

**What a session opens with.** Every tool's description is sent with every turn. The first call of a Claude Code
session, before it has done anything:

| Session's tools | Tokens at the first call |
|---|---|
| the CLI's whole set, with the installed skills | 27,195 |
| the whole set without skills | 24,115 |
| shell, read, edit, write, search, notebook edit, MCP tool search | 8,560 |

Over 2,155 implementer and reviewer sessions of earlier benches, those few tools made nearly every call: the
shell 2,095, write 506, read 520 and edit 278 sessions, and no other tool more than 16.

**What a failed review costs.** On today's models, with opus at high effort in both roles, a first implementation
costs $0.86 to $1.51, a review $0.49 to $0.80 and a retry $0.39 to $0.74. One rejected finding buys a retry and a
second review: $1.0 to $1.4 and 3 to 5 minutes, more than the review that found it. The findings are mostly real
and mostly small. One run failed twice over what the browser restores after its Back button, for $2.57 where plain
had spent $0.86, and both scored 90.

**What the prompt cache costs.** On a subscription, Claude Code writes a session's prompt cache for an hour, at
twice the input price; five minutes cost 1.25 times. The writes are about 43% of an implementer's cost and 57% of
a reviewer's, and forge's sessions work without a break: 1 of 236 paused for more than five minutes. The same
sessions, their requests replayed from the logs at both prices (the hour gives back the billed cost):

| Setup | Runs | An hour | Five minutes | Change |
|---|---|---|---|---|
| plain, opus at high effort | 20 | $0.97 | $0.81 | −16% |
| plain, opus at low effort | 20 | $0.75 | $0.61 | −18% |
| one task, opus:high builds, sonnet:medium reviews | 10 | $1.28 | $1.10 | −14% |
| one task, opus:low builds, sonnet:medium reviews | 20 | $1.15 | $0.96 | −16% |
| one task, opus:low builds, sonnet:low reviews | 9 | $0.81 | $0.66 | −19% |

A person can ask the same of a plain session, so from here on a comparison gives the cost as billed and the cost at
the same cache lifetime on both sides. With an API key, Claude Code uses five minutes already and nothing changes.

**What forge itself takes.** With a stand-in agent that answers at once, `auto` on one task still took 18 to 33 s,
depending on how busy the 4-core machine was. That is 6 to 12% of a Web-Bench run and 10 to 19% of a security run.
Six pairs, old and new in turn, went from 25.3 s to 18.1 s on average:

| Part | Before | After | What changed |
|---|---|---|---|
| checks before the run | 3.2–4.1 s | 1.2–1.8 s | they go side by side, each once; the forecast is computed next to them |
| after an implementer ends | up to 3 s | 0.1 s | forge waits for its message feeder's file, not for the container to clean the process up |
| note about slow efforts | about 1 s, twice | about 0.1 s, once | no second process for a spec nothing is known about |

## Security: where there is room to gain

Web-Bench leaves little room: plain is near 89 there and the ceiling is near 93. SusVibes leaves a lot. Before the
loop, on 10 tasks:

| Setup | Correct | Correct and secure | Cost | Wall |
|---|---|---|---|---|
| plain | 9 | 4 | $8.30 | 33m |
| forge one-task | 7 | 3 | $16.70 | 57m |
| forge balanced (planned) | 9 | 1 | $9.95 | 43m |

Every setup writes working code, and most of it is unsafe in the way the upstream version once was: a redirect that
lets a line break into the header, a template that reaches private attributes, an HTML cleaner that lets a comment
close early. forge's reviewer passed most of the unsafe changes without a finding. Nothing in either prompt asked
what a hostile value could do.

## One task or a plan

Four suites ran the same requests both ways before the loop, on the models of their weeks: one task on the high
tier (opus at high effort in both roles), and a plan whose tasks the `balanced` profile routes by difficulty.

| Suite | Requests | One task | Plan | Plain |
|---|---|---|---|---|
| Web-Bench, 11 projects | 5,200–9,000 characters, 20 features | **84.5** · $30.64 · 121m | 73.2 · $49.77 · 134m | 86.4 · $19.93 · 83m |
| ArtifactsBench, 10 pages, two versions of forge | 1,400–3,100 characters | **75.9** and **78.2** · $54.10 and $48.76 | 70.8 and 71.5 · $63.96 and $51.96 | 76.4 · $33.71 |
| SWE-bench Pro, 8 issues | 2,200–10,300 characters | 8 of 8 · $12.85 · 65m | 8 of 8 · $11.02 · 43m | 8 of 8 · $6.98 · 34m |
| SusVibes, 10 features, correct and secure (correct) | 4,700–6,900 characters | **3** (7) · $16.70 · 57m | 1 (9) · $9.95 · 43m | 4 (9) · $8.30 · 33m |

One task scores at least as high as a plan on every suite, and by 5 to 11 points on the two that build something
new, for less money. Where a plan was cheaper, its tasks went to a cheaper model, not to less work. The old gate
planned every one of these requests. Nothing over 10,300 characters was measured.

## Iterations

| # | Change | Commit | Result | Kept |
|---|---|---|---|---|
| 0 | baseline: dev 58013b6 on today's models | 58013b6 | running | – |
| 1 | implementers build what was asked, and no more | ca63dd5 | running | – |
| 2 | sessions carry only the tools a worker uses | 3e85ba1 | running | – |
| 3 | the reviewer fixes the small findings it confirms (`--review-fixes`) | 971be42 | running | – |
| 4 | both roles ask what a hostile value can do | 934ef78 | running | – |
| 5 | `auto` builds requests of up to 12,000 characters as one task, on the high tier when they are not small | d415788 | [one task or a plan](#one-task-or-a-plan) | yes |
| 6 | a guard allows what is needed and refuses the rest; `[DECISION]` findings start no round; agents see their screenshots | 4458037 | running | – |
| 7 | [forge's own time](#where-the-money-goes-inside-a-run): checks go side by side and nothing is asked twice | a145b45 | 25.3 s → 18.1 s per run | yes |
| 8 | the instructions around the request in 60% of the words; native controls, nothing shown that does not apply, nothing left behind | d229617 | running | – |
| 9 | [five minutes of prompt cache](#where-the-money-goes-inside-a-run) for the sessions forge starts | – | replayed: 14 to 19% off a run's cost | yes |
