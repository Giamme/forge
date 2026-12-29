#!/usr/bin/env python3
"""Routing helpers for `plan` and retries: exploratory picks with their odds, and escalation.

Every task in the run history ran on the model the router chose for it, so the data says
how that model did and nothing about how another would have done on the same task. A
small, recorded share of random assignments is what lets that be estimated later without
bias (inverse-propensity weighting needs the probability each choice had).

  forge-route.py explore --plan P --task ID --tier T --epsilon E --default SPEC --pools FILE
      Called by `plan` for a row the user left to forge, after the pool's own turn picked
      SPEC (the pool counters advance exactly as without exploration). The candidates are
      exactly two: SPEC and its neighbour, the model one tier away in the user's own pools
      (the next cheaper tier for medium and high, the next stronger for low). With
      probability 1-E it keeps SPEC; with probability E it picks uniformly between the two.
      Prints the spec to use. Appends the decision, with the tier of its choice, to
      <plan>/tasks/<id>/route.jsonl (never rewritten) and marks a changed pick in tasks/<id>/route.explored for the table. A row
      with no neighbour is not explored and records nothing.

  forge-route.py assign --plan P --task ID --tier T --default SPEC --pools FILE [--epsilon E]
      Called by `plan` for each row it resolves (one the user left to forge): `explore` above when E is
      above 0, then tasks/<id>/running.tier for the spec it prints, with the tier of that pick (T, or the
      neighbour's tier an exploration chose). A re-plan that re-resolves a row thus replaces whatever an
      older escalation or pin recorded (#106); a row whose dwarf the plan keeps is never assigned.

  forge-route.py escalation --plan P --task ID [--check] [--qa-only-next yes|no]
      The retry policy: after <plan>/escalate_after (default 3; 0 = off) failed attempts on
      one spec, the next attempt goes to the next tier up of the user's pools instead of
      repeating the same dispatch. Prints that spec when one is due. When none exists, writes
      tasks/<id>/escalation.stop and split.suggested and exits 3. When <plan>/escalate_effort
      contains `on` and no higher tier has another model, the same alias and harness is tried
      once more at the next effort its pairing accepts (weakest above the current one; a spec
      that names no effort counts as medium, a dwarf dispatch's default) before that stop.
      The streak then counts per effort, so the new effort starts again. At the pairing's
      highest effort the task still stops, and split.suggested says that effort was tried too.
      A lateral move recorded in tasks/<id>/lateral.tsv does not end the count (see failed_streak).
      With the file absent the streak and the stop are exactly as before. `--check` (run after
      every attempt) also records a due escalation in escalation.next, and clears the markers
      once the streak no longer holds. A pending tasks/<id>/escalation.pin (a human's one-shot
      choice, applied by prepare_retry) is what `--check` reports as the next model instead
      (escalation.next = its spec), whatever escalate_after says, unless the next retry is a
      QA-only resume. `--qa-only-next` is
      that fact as the caller measured it; without the option, a resume marker or an
      unreviewed commit is taken as QA-only. Nothing has applied the pin yet, so the policy's
      own stop and split markers stay as the policy decided them beneath it: they are what
      holds again if the pin is withdrawn. The marker writes take <plan>/control.lock and
      re-read escalate_after inside it: a policy decision made before a human switched the
      policy off writes nothing.

  forge-route.py per-model --plan P --task ID
  forge-route.py worst-case --plan P
      `plan --retry-per-model N` (<plan>/retry_per_model, 1-99): a task may fail N times on each
      rung the retry policy gives it (the stronger tiers of the pools, then the efforts when
      escalate_effort is on), and the count starts again after each escalation. It replaces
      escalate_after as the trigger. `per-model` prints {retry, rung, failed_on_rung, rungs_left,
      per_model} as JSON (exit 2 when the plan has no valid file); `worst-case` prints the dispatches
      the unmerged tasks can spend, per task and in total, and the tasks N*rungs takes past
      max_attempts. Without the file nothing else here changes.

  forge-route.py fallback --plan P --task ID [--exclude harness/model,...]
      The lateral move of an infrastructure stop: prints the next free model of the pool of the
      tier the task runs in (the newest record of it: see running_tier), or exits 1 when there is none.
      Never a model of another tier.
      The move is recorded by `lateral` below, not as an escalation.

  forge-route.py qa-fallback --plan P --task ID [--exclude harness/model,...] [--if-same | --repair]
      The lateral move of a review stopped on infrastructure: prints the peer reviewer from
      plan/qa-routing.json (the --qa, --qa-low, --qa-medium and --qa-high pools `plan` was given): the
      next member of the task's difficulty pool and then of `any`, never the stopped reviewer's model nor
      the implementer's (a task is not reviewed by the model that wrote it), or exits 1 when there is none.
      A plan with no qa-routing.json, or a reviewer no pool lists, has no peer. With `--if-same`, only for
      a task whose implementer runs its reviewer's model: an escalation or a pin can move it there. With
      `--repair`, who reads what that reviewer changed itself: where no other peer is left, one that runs
      the implementer's model, which did not write that part.

  forge-route.py record --plan P --task ID (--probe | --line TEXT)
      Internal. Probe or append tasks/<id>/escalations.tsv through forge-control.py, which
      walks from the plan one directory at a time and refuses a symlink at any component.
      An appended row also writes tasks/<id>/running.tier: its target tier, spec and time.
      `--probe` exits 0 when every component below the plan is a real directory and the file
      is absent or a regular file. `--line` appends one record under those same conditions.
      A missing parent exits 1 and writes nothing: the walk has no directory descriptor then,
      and opening the leaf would create it in the process's current directory.

  forge-route.py lateral --plan P --task ID (--probe | --line TEXT)
      Internal. The same probe and append, for tasks/<id>/lateral.tsv: the record of a dwarf
      lateral move (epoch, attempt, role, from, to, cause). Its appended row writes running.tier
      too: a move keeps the tier, and the spec it moved to is the one that tier is recorded for.

  forge-route.py attempt-cap --plan P --task ID
      Prints "<used> <cap>": the attempts a task has spent and its attempt cap (#69), or "-" for
      no cap. Used by the shell and the scheduler, and by `forge control show`. See attempt_cap.

The propensity of the chosen spec is (1-E)*[chosen == SPEC] + E/2. Forge never picks a
model the user did not name: both helpers read only the pools `plan` stored in
dwarf-routing.json, and "stronger" means only "in a higher tier of those pools" --
registry.tsv has no cost or capability column to say more. FORGE_ROUTE_EXPLORE_SEED makes
the draws reproducible (tests only). Any failure prints SPEC (explore) or nothing
(escalation): neither ever changes a run by breaking.
"""
from __future__ import annotations

import argparse
import contextlib
import errno
import hashlib
import json
import math
import os
import random
import re
import secrets
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path

TIERS = ('low', 'medium', 'high')
SCRIPTS = Path(__file__).resolve().parent
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))
import forge_flock as fcntl  # noqa: E402
import forge_legacy  # noqa: E402
import forge_models  # noqa: E402
import forge_posix  # noqa: E402
import forge_proc  # noqa: E402
REGISTRY = SCRIPTS.parent / 'registry.tsv'
FAILED = ('FAIL', 'TIMEOUT', 'BOUNCED', 'INCOMPLETE', 'CUTOFF')   # a judgment against the spec that ran
NEUTRAL = ('INFRA', 'UNKNOWN', 'INVALIDATED', 'ERROR', 'RUNNING', 'INTERRUPTED', 'NEEDS_INPUT', 'NEEDS_DECISION', 'STALE')   # say nothing about it
DEFAULT_ESCALATE_AFTER = 3
DEFAULT_MAX_ATTEMPTS = 8                          # `plan --max-attempts`; a plan without the file
DEFAULT_EFFORT = 'medium'                         # forge-dispatch.sh dwarf default
LOCK_WAIT = 5.0                                    # seconds to wait for P/control.lock
# forge-dispatch.sh rank_of. Only for "which accepted effort is above this one"; the set of
# efforts a pairing accepts comes from `forge-dispatch.sh efforts`, not from this table.
# ultra and ultracode share a rank: each is its own harness's top, under different names.
EFFORT_RANK = {'low': 0, 'medium': 1, 'high': 2, 'xhigh': 3, 'max': 4, 'ultra': 5, 'ultracode': 5}


def rng_for(task: str):
    seed = os.environ.get('FORGE_ROUTE_EXPLORE_SEED')
    return random.Random('%s:%s' % (seed, task)) if seed else secrets.SystemRandom()


def row_inputs(plan: Path, task: str) -> str:
    """The sha of what the task is, so a decision can be told apart from one about a rewritten task."""
    row = ''
    try:
        for line in (plan / 'tasks.tsv').read_text().splitlines():
            cells = line.split('\t')
            if cells and cells[0] == task:
                row = '\t'.join(cells[i] for i in (1, 3, 6) if i < len(cells))   # deps, files, title
                break
    except OSError:
        pass
    try:
        prompt = (plan / 'tasks' / task / 'prompt.md').read_text()
    except OSError:
        prompt = ''
    return hashlib.sha256(('%s\0%s' % (row, prompt)).encode()).hexdigest()[:16]


# --- the user's ladder -------------------------------------------------------------

def registry_models(path=None) -> dict:
    """{alias: {harness: model id}} from registry.tsv (or FORGE_REGISTRY, as dispatch and the scheduler read
    it); the first row of an alias is its default."""
    path = Path(path or os.environ.get('FORGE_REGISTRY') or REGISTRY)
    out = {}
    try:
        lines = path.read_text().splitlines()
    except OSError:
        return out
    for line in lines:
        if not line.strip() or line.startswith('#'):
            continue
        cells = line.split('\t')
        if len(cells) >= 3:
            out.setdefault(cells[0], {}).setdefault(cells[1], cells[2])
    return out


def canonical(spec: str, registry: dict) -> str:
    """The model a spec runs, so `sol` and `sol:xhigh` count as one model and `gpt-6.2-sol` too."""
    parts = str(spec).split(':')
    alias = parts[0]
    harness = parts[2] if len(parts) > 2 else None
    rows = registry.get(alias)
    if not rows:
        return alias                       # a literal model id is its own identity
    if harness and harness in rows:
        return rows[harness]
    return next(iter(rows.values()))


def model_key(spec: str, registry: dict) -> str:
    """The model a spec runs, named so that one model reached through two harnesses compares equal
    (`gpt-6.2-sol` on codex and `github-copilot/gpt-6.2-sol` on opencode): the id it resolves to, without
    its provider prefix and with dots and dashes alike. Two ids are compared, never two aliases: an
    alias names one model on every harness now (#187), but a literal id has no alias at all."""
    return forge_models.model_key(canonical(spec, registry))


def same_model(a: str, b: str, registry: dict) -> bool:
    return model_key(a, registry) == model_key(b, registry)


def arm(spec: str, registry: dict) -> tuple:
    """What exploration compares on: the model and the effort as written.

    `sol` and `sol:xhigh` are one model but two arms, so pools that differ only in effort
    still explore and the routing table measures whether the effort was needed. A bare
    spec and one naming the effort its harness defaults to count as two arms: a wasted
    comparison at worst, never a wrong one.
    """
    parts = str(spec).split(':')
    return canonical(spec, registry), parts[1] if len(parts) > 1 else ''


def load_pools(path) -> dict:
    """{tier: [spec, ...]} for low/medium/high. `any` (plain --dwarf) has no rank, so it is left out."""
    try:
        data = json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return {}
    out = {}
    for tier in TIERS:
        specs = data.get(tier) if isinstance(data, dict) else None
        if isinstance(specs, list):
            specs = [str(s).strip() for s in specs if str(s).strip()]
            if specs:
                out[tier] = specs
    return out


def rank_of(spec: str, pools: dict, registry: dict):
    """The tier a spec escalates from: the highest whose pool holds this very arm (model and effort),
    else the highest whose pool runs its model, or None when no pool does.

    One model can sit in several pools at different efforts (sonnet:medium on the medium tier and
    sonnet:high on the high one, say). Placed by its model alone, sonnet:medium would count as
    high-tier already, with nothing above it, and a medium task failing on it stopped for a decision
    instead of moving to the high pool."""
    own = arm(spec, registry)
    exact = [i for i, tier in enumerate(TIERS) for s in pools.get(tier, ()) if arm(s, registry) == own]
    if exact:
        return max(exact)
    model = canonical(spec, registry)
    ranks = [i for i, tier in enumerate(TIERS) for s in pools.get(tier, ()) if canonical(s, registry) == model]
    return max(ranks) if ranks else None


def effort_laddered(spec: str, pools: dict, registry: dict) -> bool:
    """Whether the pools name this spec's model at two or more efforts, this spec's among them: the
    profile escalates that model by effort, so a failure streak counts per effort and each step up
    gets its own patience. A bare spec (the harness's default effort) names none."""
    model = canonical(spec, registry)
    efforts = {arm(s, registry)[1] for tier in TIERS for s in pools.get(tier, ()) if canonical(s, registry) == model}
    efforts.discard('')
    return len(efforts) > 1 and arm(spec, registry)[1] in efforts


def _aligned(spec: str, pool_of_spec: list, other: list, key):
    """The spec in `other` at this spec's position in its own pool, else the first distinct one.

    Users list one family per position (`--dwarf-low luna,haiku --dwarf-medium sol,sonnet`),
    so position keeps a comparison within a family without forge guessing what a family is.
    `key` says what distinct means: the arm for exploration, the model for escalation.
    """
    own = key(spec)
    distinct = [s for s in other if key(s) != own]
    if not distinct:
        return None
    try:
        i = [key(s) for s in pool_of_spec].index(own)
    except ValueError:
        return distinct[0]
    pick = other[i % len(other)]
    return pick if key(pick) != own else distinct[0]


def neighbour(spec: str, tier: str, pools: dict, registry: dict):
    """The exploration alternative and its tier: the nearest cheaper tier for medium/high, the nearest
    stronger for low. (None, None) when there is none, or when the nearest tier runs the same spec: a tier
    further away is another question, and too large a step to take by chance."""
    if tier not in TIERS:
        return None, None
    i = TIERS.index(tier)
    order = TIERS[i + 1:] if i == 0 else tuple(reversed(TIERS[:i]))
    for other in order:
        if pools.get(other):
            pick = _aligned(spec, pools.get(tier) or [spec], pools[other], lambda s: arm(s, registry))
            return (pick, other) if pick else (None, None)
    return None, None


def stronger(spec: str, pools: dict, registry: dict):
    """The escalation target: a distinct model in the next tier up, or (None, why)."""
    rank = rank_of(spec, pools, registry)
    if rank is None:
        return None, 'its model is in none of this plan\'s tier pools, so there is no configured escalation'
    own = pools.get(TIERS[rank]) or [spec]
    for tier in TIERS[rank + 1:]:
        pick = _aligned(spec, own, pools.get(tier) or [], lambda s: canonical(s, registry))
        if pick:
            return pick, None
    # No other model above: a higher tier may run this one at another effort (sonnet:high over the medium
    # tier's sonnet:medium). That is the escalation the profile configured.
    for tier in TIERS[rank + 1:]:
        named = [s for s in pools.get(tier) or [] if arm(s, registry)[1]]   # a bare spec is no step up
        pick = _aligned(spec, own, named, lambda s: arm(s, registry))
        if pick:
            return pick, None
    return None, 'it is already in the highest tier of this plan\'s pools (%s)' % TIERS[rank]


# --- capacity fallback ---------------------------------------------------------------

def pair_of(spec: str, registry: dict):
    """(harness, model id) a spec runs on, as forge-dispatch.sh's lookup resolves it; None when it cannot."""
    parts = str(spec).split(':')
    alias, harness = parts[0], ':'.join(parts[2:])
    rows = registry.get(alias)
    if rows:
        if not harness:
            return next(iter(rows.items()))
        return harness, rows.get(harness, alias)
    return (harness, alias) if harness else None


def parse_excluded(text: str) -> set:
    """`harness/model` items, comma-separated; `harness/*` excludes every model on that harness."""
    out = set()
    for item in (text or '').split(','):
        harness, slash, model = item.strip().partition('/')
        if harness and slash and model:
            out.add((harness, model))
    return out


def fallback_pick(current: str, pools: dict, registry: dict, excluded: set, tier: str, reviewer: str = None):
    """The next member of the pool of `tier`, the tier the task runs in (running_tier), in pool
    order and wrapping around, that runs another model on a pair nobody paused, and not the task's
    reviewer's model: a task is never reviewed by the model that wrote it. None when there is none,
    or when that pool does not run the current model (a model the user named by hand)."""
    pool = pools.get(tier) or []
    own = canonical(current, registry)
    keys = [canonical(s, registry) for s in pool]
    if own not in keys:
        return None
    judge = reviewer if reviewer and reviewer not in ('-', 'UNASSIGNED') else None
    start = keys.index(own)
    for step in range(1, len(pool) + 1):
        candidate = pool[(start + step) % len(pool)]
        pair = pair_of(candidate, registry)
        # The reviewer's model on any harness (sol on opencode is codex's sol), as qa_fallback_pick compares.
        if canonical(candidate, registry) == own or (judge and same_model(candidate, judge, registry)) or pair is None:
            continue
        if pair in excluded or (pair[0], '*') in excluded:
            continue
        return candidate
    return None


def load_qa_pools(path) -> dict:
    """{'any'|'low'|'medium'|'high': [spec, ...]} from plan/qa-routing.json, the reviewer pools `plan` was
    given. Empty for a plan made before the file existed."""
    try:
        data = json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return {}
    out = {}
    for key in ('any',) + TIERS:
        specs = data.get(key) if isinstance(data, dict) else None
        if isinstance(specs, list):
            specs = [str(s).strip() for s in specs if str(s).strip()]
            if specs:
                out[key] = specs
    return out


def qa_fallback_pick(current: str, implementer: str, pools: dict, registry: dict, excluded: set, difficulty: str):
    """The peer reviewer of a review stopped on infrastructure: the next member, in pool order and
    wrapping around, of the task's difficulty pool and then of `any`, that runs another model than the
    stopped reviewer and than the implementer, on a pair nobody paused. A reviewer that no such pool
    lists (named by hand) has no peer, since its strength is unknown. None when there is none."""
    order = [pools.get(key) or [] for key in (difficulty, 'any') if key in TIERS or key == 'any']
    own = canonical(current, registry)
    if not any(canonical(s, registry) == own for pool in order for s in pool):
        return None
    # `script` names the command that implements the task, not a model, so it cannot
    # exclude a reviewer that shares a registry alias of that name.
    wrote = implementer if implementer not in ('', '-', 'UNASSIGNED', 'script') else None
    for pool in order:
        keys = [canonical(s, registry) for s in pool]
        start = keys.index(own) if own in keys else -1
        for step in range(1, len(pool) + 1):
            candidate = pool[(start + step) % len(pool)]
            model, pair = canonical(candidate, registry), pair_of(candidate, registry)
            if model == own or (wrote and same_model(candidate, wrote, registry)) or pair is None:
                continue
            if pair in excluded or (pair[0], '*') in excluded:
                continue
            return candidate
    return None


def escalation_target(source: str, frm: str, to: str, running: str, pools: dict, registry: dict) -> str:
    """The tier an escalations.tsv row moved the task to. The same model at another effort stays.
    The policy (stronger) went to the first pool with its target above the highest pool of `frm`;
    a person named a model, which is in the nearest pool to the tier the task was running in."""
    model = canonical(to, registry)
    if model == canonical(frm, registry):
        # Except where the policy climbed a profile's effort ladder: the tier whose pool runs that arm.
        rank = rank_of(frm, pools, registry) if source == 'policy' else None
        if rank is not None:
            for tier in TIERS[rank + 1:]:
                if any(arm(s, registry) == arm(to, registry) for s in pools.get(tier, ())):
                    return tier
        return running
    rank = rank_of(frm, pools, registry) if source == 'policy' else None
    first = rank + 1 if rank is not None else TIERS.index(running)
    for tier in TIERS[first:] + tuple(reversed(TIERS[:first])):
        if any(canonical(s, registry) == model for s in pools.get(tier, ())):
            return tier
    return running


def running_tier(plan: Path, task: str, current: str = '') -> str:
    """The tier a task runs in, from what forge recorded when it assigned the model, never from which
    pools list the model: one model can sit in several, and a re-plan can change them. Two records
    say it, each with its time: tasks/<id>/running.tier, written at every assignment (the plan's
    resolution of the row, an escalation, a pin, `retry --dwarf`, a lateral move), and the last
    exploration decision in route.jsonl, all an older plan has. The newer one counts, and only while
    the task still runs its spec: an older record never beats a newer pick of the same model (#106).
    With neither, or when the newest is for another spec (the table was edited by hand), the
    difficulty. `current` is the spec the task runs, read from tasks.tsv when not given. '' when the
    difficulty is no tier, and when the task is scripted: `script` is not a model, so nothing is recorded."""
    if current == 'script' or _is_script(plan, task):
        return ''
    tier = _row_cell(plan, task, 2)
    if tier not in TIERS:
        return ''
    tdir = plan / 'tasks' / task
    current = current or _dwarf_of(plan, task)
    records = []
    with contextlib.suppress(OSError, ValueError):
        path = tdir / 'running.tier'
        cells = path.read_text().strip().split('\t')
        if len(cells) > 1 and cells[0] in TIERS:
            # Written before records carried their time (forge 0.14): as old as the file.
            records.append((float(cells[2]) if len(cells) > 2 else path.stat().st_mtime, cells[1], cells[0]))
    with contextlib.suppress(OSError, ValueError, AttributeError, TypeError):
        lines = (tdir / 'route.jsonl').read_text().splitlines()
        decision = json.loads(lines[-1]) if lines else {}
        if decision.get('chosen_tier') in TIERS:
            records.append((float(decision.get('at') or 0), decision.get('chosen'), decision['chosen_tier']))
    if records:
        _, spec, recorded = max(records, key=lambda record: record[0])
        if spec == current:
            return recorded
    return tier


def write_running_tier(plan: str, task: str, tier: str, spec: str, control) -> None:
    """tasks/<id>/running.tier: `tier<TAB>spec<TAB>time`, the tier the task runs in while it runs `spec`."""
    control.write_atomic(plan, 'tasks/%s/running.tier' % task, '%s\t%s\t%.6f\n' % (tier, spec, time.time()))


def record_running_tier(plan: str, task: str, row: str, control) -> None:
    """tasks/<id>/running.tier for an escalations.tsv row: the tier the row moved the task to, decided
    here with the pools of this moment. A fallback stays in its tier. A scripted task has no model
    tier to record, and an existing file is left as it is."""
    if _is_script(Path(plan), task):
        return
    cells = row.rstrip('\n').split('\t')
    frm, to, source = cells[2], cells[3], cells[4] if len(cells) > 4 else 'policy'
    if to == 'script':
        return
    tier = running_tier(Path(plan), task, frm)
    if tier and source != 'fallback':
        tier = escalation_target(source, frm, to, tier, load_pools(forge_legacy.pools_path(plan)),
                                 registry_models())
    if tier:
        write_running_tier(plan, task, tier, to, control)


def fallback(args) -> int:
    plan = Path(os.path.realpath(args.plan))
    if _is_script(plan, args.task):
        return 1
    current = _dwarf_of(plan, args.task)
    if not current or current in ('-', 'UNASSIGNED'):
        return 1
    pick = fallback_pick(current, load_pools(forge_legacy.pools_path(plan)), registry_models(),
                         parse_excluded(args.exclude), running_tier(plan, args.task, current),
                         _row_cell(plan, args.task, 5))
    if not pick:
        return 1
    print(pick)
    return 0


def qa_fallback(args) -> int:
    plan = Path(os.path.realpath(args.plan))
    current, implementer, registry = _row_cell(plan, args.task, 5), _dwarf_of(plan, args.task), registry_models()
    if not current or current in ('-', 'UNASSIGNED') or (args.if_same and not same_model(current, implementer, registry)):
        return 1
    pools, excluded, difficulty = load_qa_pools(plan / 'qa-routing.json'), parse_excluded(args.exclude), _row_cell(plan, args.task, 2)
    pick = qa_fallback_pick(current, implementer, pools, registry, excluded, difficulty)
    if not pick and args.repair:
        pick = qa_fallback_pick(current, '-', pools, registry, excluded, difficulty)
    if not pick:
        return 1
    print(pick)
    return 0


# --- exploration -------------------------------------------------------------------

def explore(args) -> tuple:
    """(spec, tier): the pick and the tier it was picked from."""
    epsilon = float(args.epsilon)
    if not 0 < epsilon <= 1:
        return args.default, args.tier
    alternative, alternative_tier = neighbour(args.default, args.tier, load_pools(args.pools), registry_models())
    if not alternative:
        return args.default, args.tier
    candidates = [args.default, alternative]
    rng = rng_for(args.task)
    draw = rng.random()
    chosen = rng.choice(candidates) if draw < epsilon else args.default
    propensity = (1 - epsilon) * (chosen == args.default) + epsilon / len(candidates)
    plan = Path(args.plan)
    tdir = plan / 'tasks' / args.task
    tdir.mkdir(parents=True, exist_ok=True)
    decision = dict(at=time.time(), task=args.task, tier=args.tier, epsilon=epsilon, candidates=candidates,
                    default=args.default, chosen=chosen, explored=chosen != args.default,
                    chosen_tier=alternative_tier if chosen != args.default else args.tier,
                    propensity=round(propensity, 6), inputs=row_inputs(plan, args.task))
    decision['decision'] = hashlib.sha256(json.dumps(decision, sort_keys=True).encode()).hexdigest()[:16]
    with open(tdir / 'route.jsonl', 'a') as log:      # one line per resolution, never rewritten
        log.write(json.dumps(decision, sort_keys=True) + '\n')
    marker = tdir / 'route.explored'
    if decision['explored']:
        marker.write_text(chosen + '\n')
    elif marker.exists():
        marker.unlink()
    return chosen, decision['chosen_tier']


def assign(args) -> str:
    """`plan`'s resolution of a row: the exploration draw, then the record of the tier its pick runs in,
    newer than any record it replaces. A record that cannot be written is removed rather than left to
    speak for the new pick. Prints the pick; any failure prints SPEC, as explore does.

    A scripted row is not a model to explore or to record a tier for: the cell comes back unchanged."""
    if args.default == 'script' or _is_script(Path(args.plan), args.task):
        return 'script'
    chosen, tier = args.default, args.tier
    with contextlib.suppress(Exception):
        chosen, tier = explore(args)
    try:
        control = _load_control()
        plan = os.path.realpath(args.plan)
        try:
            write_running_tier(plan, args.task, tier, chosen, control)
        except Exception as error:
            print('%s: could not record the tier it runs in: %s' % (args.task, error), file=sys.stderr)
            control.remove_safe(plan, 'tasks/%s/running.tier' % args.task)
    except Exception:
        pass
    return chosen


# --- escalation --------------------------------------------------------------------

def _row_cell(plan: Path, task: str, index: int) -> str:
    for line in (plan / 'tasks.tsv').read_text().splitlines():
        cells = line.split('\t')
        if not line.startswith('#') and cells and cells[0] == task and len(cells) > index:
            return cells[index]
    return ''


def _dwarf_of(plan: Path, task: str) -> str:
    for line in (plan / 'tasks.tsv').read_text().splitlines():
        cells = line.split('\t')
        if not line.startswith('#') and cells and cells[0] == task and len(cells) > 4:
            return cells[4]
    return ''


def _is_script(plan: Path, task: str) -> bool:
    """True when the task's dwarf cell is the literal `script`: it runs tasks/<id>/run, not a model."""
    try:
        return _dwarf_of(plan, task) == 'script'
    except OSError:
        return False


def _spec_parts(spec: str):
    """(alias, effort, harness) of alias[:effort[:harness]]. Effort and harness are '' when unnamed."""
    alias, sep, rest = str(spec).partition(':')
    if not sep:
        return alias, '', ''
    effort, sep, harness = rest.partition(':')
    return alias, effort, harness if sep else ''


def _effort_of(spec: str) -> str:
    """The effort a spec names, or medium when it names none (what a dwarf dispatch runs)."""
    _alias, effort, _harness = _spec_parts(spec)
    return effort or DEFAULT_EFFORT


def _effort_step(plan: Path) -> bool:
    try:
        return (plan / 'escalate_effort').read_text().strip() == 'on'
    except OSError:
        return False


def _accepted_efforts(spec: str) -> list:
    """Efforts `spec`'s pairing accepts, weakest first. Empty when dispatch cannot say."""
    try:
        done = subprocess.run(
            forge_proc.bash_cmd(SCRIPTS / 'forge-dispatch.sh', 'efforts', '--spec', spec),
            capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.SubprocessError):
        return []
    if done.returncode != 0:
        return []
    return [line.strip() for line in done.stdout.splitlines() if line.strip()]


def _effective_effort(requested: str, accepted: list):
    """The effort a dwarf dispatch runs when `requested` is asked of a pairing accepting
    `accepted`: as asked when accepted, else the strongest accepted at or below it, else the
    weakest accepted (forge-dispatch.sh's clamp)."""
    if requested in accepted:
        return requested
    want = EFFORT_RANK.get(requested)
    below = [e for e in accepted if want is not None and EFFORT_RANK.get(e, 99) <= want]
    return below[-1] if below else (accepted[0] if accepted else None)


def _next_effort_spec(spec: str):
    """The same alias and harness at the next accepted effort above the one a dispatch of
    `spec` actually runs, or None."""
    alias, _effort, harness = _spec_parts(spec)
    accepted = _accepted_efforts(spec)
    rank = EFFORT_RANK.get(_effective_effort(_effort_of(spec), accepted) or '')
    if not alias or rank is None:
        return None
    for effort in accepted:
        other = EFFORT_RANK.get(effort)
        if other is not None and other > rank:
            return '%s:%s:%s' % (alias, effort, harness) if harness else '%s:%s' % (alias, effort)
    return None


def failed_streak(rows: list, current: str, registry: dict, by_effort: bool = False, laterals=()) -> int:
    """Distinct trailing attempt numbers that failed on `current`'s model.

    rows: (attempt, status, spec-or-None) oldest first. A row without a spec predates the
    column and is taken as the current spec. Infra stops, missing verdicts and forge errors
    judge nothing and are skipped; a pass, a merge or another model ends the streak.
    laterals: (attempt, from, to) of each dwarf move in lateral.tsv. A model change between
    two counted attempts does not end the streak when dwarf moves recorded between them take
    the earlier attempt's spec to the later one's, through any chain of moves made in order
    (see _moved_between): a lateral move is an infrastructure stop, not a judgment that the
    model was too weak.
    With by_effort, another effort of the same model ends it too (a bump starts a new
    streak). A spec that names no effort counts as medium. With by_effort off the count
    is by model only, as before.
    """
    effort = _effort_of(current) if by_effort else None
    seen = set()
    expect, later = current, None        # the spec the last counted attempt ran (current to start), and its number
    for attempt, status, spec in reversed(rows):
        if status in NEUTRAL:
            continue
        if spec and canonical(spec, registry) != canonical(expect, registry):
            if later is None or not _moved_between(laterals, spec, expect, attempt, later):
                break
        if effort is not None and _effort_of(spec or current) != effort:
            break
        if status not in FAILED:
            break
        seen.add(attempt)
        expect, later = spec or expect, attempt
    return len(seen)


def _moved_between(laterals, frm: str, to: str, earlier: int, later: int) -> bool:
    """Whether dwarf moves took `frm` to `to` between two attempts: after attempt `earlier` was spent and
    before attempt `later` began. A move records the attempts spent at that moment (an infrastructure stop
    refunds its own), so a move straight after `earlier` is recorded as `earlier`. One stop can make several
    moves (sol -> astra -> sonnet) with no attempt on the middle model, so the moves in the window must chain
    in the order they were made: each one starts where the last ended. A move that starts elsewhere means
    the model changed in between by something no lateral row records (an explicit retry), and the window
    does not carry across it."""
    model = frm
    for n, f, t in laterals:
        if earlier <= n < later:
            if f != model:
                return False
            model = t
    return model == to


def attempt_rows(tdir: Path) -> list:
    rows = []
    try:
        lines = (tdir / 'attempts.tsv').read_text().splitlines()
    except OSError:
        return rows
    for line in lines:
        cells = line.split('\t')
        if len(cells) >= 3 and cells[1].isdigit():
            rows.append((int(cells[1]), cells[2], cells[4] if len(cells) > 4 and cells[4] else None))
    return rows


def held_attempts(tdir: Path, current: str) -> int:
    """N when the latest decision is `retry=N dwarf=<current>`: a person put the task on this model for N attempts.

    Only on that model: once the policy, or a later --dwarf, moves the task, the usual patience applies again."""
    try:
        lines = (tdir / 'decisions.tsv').read_text().splitlines()
    except OSError:
        return 0
    cells = lines[-1].split('\t') if lines else []
    match = re.fullmatch(r'retry=([0-9]{1,3}) dwarf=(\S+)', cells[2]) if len(cells) > 2 else None
    return int(match.group(1)) if match and match.group(2) == current else 0


def decided_attempt(tdir: Path) -> int:
    """The attempt number of the latest row of tasks/<id>/decisions.tsv (epoch, attempt, choice, reason);
    0 when the task has no decision. The attempts counted against a model start after it."""
    try:
        lines = (tdir / 'decisions.tsv').read_text().splitlines()
    except OSError:
        return 0
    return max([int(cells[1]) for cells in (line.split('\t') for line in lines)
                if len(cells) > 1 and cells[1].isdigit()] or [0])


def lateral_rows(tdir: Path) -> list:
    """(attempt, from, to) of each dwarf move in tasks/<id>/lateral.tsv, oldest first."""
    rows = []
    try:
        lines = (tdir / 'lateral.tsv').read_text().splitlines()
    except OSError:
        return rows
    for line in lines:
        cells = line.split('\t')
        if len(cells) >= 5 and cells[1].isdigit() and cells[2] == 'dwarf':
            rows.append((int(cells[1]), cells[3], cells[4]))
    return rows


def _setting(plan: Path) -> int:
    try:
        value = (plan / 'escalate_after').read_text().strip()
        return int(value) if value else DEFAULT_ESCALATE_AFTER
    except (OSError, ValueError):
        return DEFAULT_ESCALATE_AFTER


# --- per-model retries (#141) ------------------------------------------------------
# `plan --retry-per-model N`: a task may fail N times on each rung the retry policy gives it, and the
# count starts again after each escalation. The trigger lives in escalation(); the questions the
# scheduler and the plan table ask (may it retry, what is the worst case) are answered here.

MAX_RUNGS = 12
NON_MODEL_DWARFS = ('', '-', 'UNASSIGNED', 'script', 'external')


def per_model_setting(plan: Path):
    """<plan>/retry_per_model as an integer from 1 to 99, else None (missing, empty or malformed)."""
    try:
        value = (plan / 'retry_per_model').read_text().strip()
    except OSError:
        return None
    if not re.fullmatch(r'[0-9]{1,9}', value):
        return None
    return int(value) if 1 <= int(value) <= 99 else None


def rungs_above(spec: str, plan: Path) -> list:
    """The specs the policy would move through from `spec`, in order: repeated stronger() until it
    returns None, then, with the effort step on, repeated _next_effort_spec on the last one. A spec
    in none of the pools (every spec of a plan without tier pools) has no stronger model, but still
    has its effort steps when the step is on, as escalation() moves it (#222). Stops on a repeat, and
    at MAX_RUNGS."""
    if spec in NON_MODEL_DWARFS:
        return []
    registry = registry_models()
    pools = load_pools(forge_legacy.pools_path(plan))
    pooled = rank_of(spec, pools, registry) is not None
    out, seen = [], {spec}
    current = spec
    while pooled and len(out) < MAX_RUNGS:
        target, _why = stronger(current, pools, registry)
        if not target or target in seen:
            break
        out.append(target)
        seen.add(target)
        current = target
    if _effort_step(plan):
        while len(out) < MAX_RUNGS:
            target = _next_effort_spec(current)
            if not target or target in seen:
                break
            out.append(target)
            seen.add(target)
            current = target
    return out


def _task_listed(plan: Path, task: str) -> bool:
    try:
        lines = (plan / 'tasks.tsv').read_text().splitlines()
    except OSError:
        return False
    return any(not line.startswith('#') and line.split('\t')[0] == task for line in lines)


def per_model(plan: Path, task: str) -> dict:
    """{"retry", "rung", "failed_on_rung", "rungs_left", "per_model"}: whether the task may be attempted
    again under the per-model budget. Pins and held decisions are the scheduler's other checks."""
    limit = per_model_setting(plan)
    out = {'retry': False, 'rung': '', 'failed_on_rung': 0, 'rungs_left': 0, 'per_model': limit}
    if limit is None or not task or not _task_listed(plan, task):
        return out
    current = _dwarf_of(plan, task)
    tdir = plan / 'tasks' / task
    decided = decided_attempt(tdir)
    rows = [row for row in attempt_rows(tdir) if row[0] > decided]
    registry = registry_models()
    by_effort = _effort_step(plan) or effort_laddered(current, load_pools(forge_legacy.pools_path(plan)), registry)
    failed = failed_streak(rows, current, registry, by_effort=by_effort, laterals=lateral_rows(tdir))
    left = len(rungs_above(current, plan))
    out.update(rung=current, failed_on_rung=failed, rungs_left=left, retry=failed < limit or left > 0)
    return out


def _shadow_rate(plan: Path) -> float:
    try:
        rate = float((plan / 'shadow_rate').read_text().strip())
    except (OSError, ValueError):
        return 0.1
    # As forge-shadow.py's rate_of reads it: a share past 1 samples every review, never more.
    return min(max(rate, 0.0), 1.0) if rate == rate else 0.1


def worst_case(plan: Path) -> dict:
    """The most dispatches the unmerged tasks can spend if every rung fails N times: the implementer's
    (`dwarf`), the reviewer's (`qa`) and the shadow reviews (`shadow`). N is 1 without retry_per_model."""
    limit = per_model_setting(plan)
    n = limit or 1
    cap = max_attempts_setting(plan)
    shadow_on = (plan / 'shadow_qa').exists()
    rate = _shadow_rate(plan)
    tasks, capped = [], []
    try:
        lines = (plan / 'tasks.tsv').read_text().splitlines()
    except OSError:
        lines = []
    for line in lines:
        cells = line.split('\t')
        if line.startswith('#') or not cells or not cells[0]:
            continue
        task = cells[0]
        if (plan / 'tasks' / task / 'merged').exists():
            continue
        dwarf = cells[4] if len(cells) > 4 else ''
        rungs = 1 if dwarf in NON_MODEL_DWARFS else 1 + len(rungs_above(dwarf, plan))
        qa = n * rungs
        tasks.append({'id': task, 'rungs': rungs, 'dwarf': 0 if dwarf == 'script' else n * rungs,
                      'qa': qa, 'shadow': math.ceil(qa * rate) if shadow_on else 0})
        if cap > 0 and n * rungs > cap:
            capped.append(task)
    total = sum(t['dwarf'] + t['qa'] + t['shadow'] for t in tasks)
    return {'per_model': limit, 'tasks': tasks, 'total': total, 'capped': capped}


# --- attempt cap (#69) -------------------------------------------------------------
# A task that keeps failing across runs stops for a person. The count and the cap live here, so
# the shell (do_task, the retry gate, the run summary), the scheduler and `forge control show`
# all read the same numbers.

def max_attempts_setting(plan: Path) -> int:
    """The plan's attempt cap (`plan --max-attempts N`, `forge control set max-attempts`): the file's
    number, DEFAULT_MAX_ATTEMPTS without the file, and 0 for no cap. An unreadable value is the default."""
    try:
        value = (plan / 'max_attempts').read_text().strip()
    except OSError:
        return DEFAULT_MAX_ATTEMPTS
    return int(value) if re.fullmatch(r'[0-9]{1,9}', value) else DEFAULT_MAX_ATTEMPTS


def attempts_spent(tdir: Path) -> int:
    """Attempts the task has used: the attempts.tsv rows whose status is not INFRA or STALE. An infrastructure
    stop spends none, and neither does an attempt whose prompt was edited while it ran (STALE). A QA-only
    resume re-reviews the same attempt number and writes a row of its own, and that
    row spends one too: a task whose reviews return no verdict reaches its cap like any other."""
    return sum(1 for _number, status, _spec in attempt_rows(tdir) if status not in ('INFRA', 'STALE'))


def granted_attempts(tdir: Path) -> int:
    """The attempts a person granted: N of every retry=N row in tasks/<id>/decisions.tsv. The retry CLI takes
    up to three digits, zero-padded ones too (retry=002), so the grant is read the same way."""
    total = 0
    try:
        lines = (tdir / 'decisions.tsv').read_text().splitlines()
    except OSError:
        return total
    for line in lines:
        cells = line.split('\t')
        if len(cells) > 2:
            match = re.match(r'retry=([0-9]{1,3})(?: |$)', cells[2])     # `retry=2 dwarf=<spec>` grants 2 as well
            if match:
                total += int(match.group(1))
    return total


def attempt_cap(plan: Path, task: str) -> tuple:
    """(attempts used, cap). The cap is max_attempts plus granted_attempts, and None when the plan has no
    cap (max_attempts 0): a decision adds attempts to a cap, it does not make one."""
    tdir = plan / 'tasks' / task
    used = attempts_spent(tdir)
    limit = max_attempts_setting(plan)
    if limit == 0:
        return used, None
    return used, limit + granted_attempts(tdir)


def attempt_cap_cmd(args) -> int:
    """`attempt-cap`: "<used> <cap>" on one line, cap "-" for no cap. Read only; a bad task id counts as
    no attempts, which the callers never pass."""
    plan = Path(os.path.realpath(args.plan))
    if not args.task or args.task in ('.', '..') or '/' in args.task or '\0' in args.task:
        print('0 -')
        return 0
    used, cap = attempt_cap(plan, args.task)
    print('%d %s' % (used, '-' if cap is None else cap))
    return 0


# --- live-control files ------------------------------------------------------------
# Markers are shared with `forge control` and the scheduler, so they are written the way
# every writer of the plan's control files writes: a task id the scheduler would accept, a
# real directory chain under the canonical plan dir, a regular file as the target, a temp
# file plus rename, and P/control.lock held around the check-and-write.

class Busy(Exception):
    """P/control.lock stayed held for LOCK_WAIT seconds."""


def _task_dir(plan: Path, task: str):
    """tasks/<task> under the canonical plan dir, or None when it is not a real directory."""
    if not task or task in ('.', '..') or '/' in task or '\0' in task:
        return None
    tdir = plan / 'tasks' / task
    try:
        if not stat.S_ISDIR(os.lstat(tdir).st_mode) or os.path.realpath(tdir) != str(tdir):
            return None
    except OSError:
        return None
    return tdir


@contextlib.contextmanager
def _control_lock(plan: Path):
    fd = forge_posix.open_nofollow(
        str(plan / 'control.lock'),
        os.O_RDWR | os.O_CREAT | forge_posix.O_NOFOLLOW | forge_posix.O_CLOEXEC,
        0o644,
    )
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise OSError(errno.EINVAL, 'control.lock is not a regular file')
        deadline = time.monotonic() + LOCK_WAIT
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError as exc:
                if exc.errno not in (errno.EAGAIN, errno.EACCES, errno.EWOULDBLOCK):
                    raise
                if time.monotonic() >= deadline:
                    raise Busy('control.lock is held') from None
                time.sleep(0.05)
        try:
            yield
        finally:
            fcntl.flock(fd, fcntl.LOCK_UN)
    finally:
        os.close(fd)


def _regular(path: Path) -> bool:
    try:
        return stat.S_ISREG(os.lstat(path).st_mode)
    except OSError:
        return False


MARKERS = ('escalation.stop', 'split.suggested', 'escalation.next')


def _clear(tdir: Path, *names) -> None:
    for name in names:
        if _regular(tdir / name):
            try:
                (tdir / name).unlink()
            except OSError:
                pass


def _write_marker(tdir: Path, name: str, text: str) -> None:
    target = tdir / name
    if os.path.lexists(target) and not _regular(target):
        raise OSError(errno.EINVAL, '%s is not a regular file' % name)
    fd, tmp = tempfile.mkstemp(dir=str(tdir), prefix='.%s.' % name)
    try:
        with os.fdopen(fd, 'w') as out:
            out.write(text)
        os.chmod(tmp, 0o644)
        os.replace(tmp, target)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def _pin(tdir: Path):
    """The pending pin's spec, or None. One line, one token: it goes into a TSV column."""
    path = tdir / 'escalation.pin'
    if not _regular(path):
        return None
    try:
        lines = path.read_text().splitlines()
    except (OSError, UnicodeDecodeError):
        return None
    spec = lines[0].strip() if lines else ''
    if not spec or spec in ('-', 'UNASSIGNED') or any(c.isspace() or ord(c) < 32 for c in spec):
        return None
    return spec


def _qa_next(tdir: Path) -> bool:
    """Fallback when `--qa-only-next` is absent: a resume marker, or an unreviewed commit.

    This does not look at the worktree. Callers that measured it (qa_only_next) pass
    `--qa-only-next` instead, so a marker the worktree no longer matches is a full retry.
    """
    if (tdir / 'resume').exists():
        return True
    try:
        return (tdir / 'status').read_text().strip() == 'UNKNOWN' and (tdir / 'reviewed.commit').stat().st_size > 0
    except OSError:
        return False


def _patience(plan: Path) -> int:
    """Failures on one model before the next tier: retry_per_model when set (#141, it replaces
    escalate_after for its plan), else escalate_after. 0 is off."""
    return per_model_setting(plan) or _setting(plan)


def _apply(plan: Path, tdir: Path, clear=(), writes=(), policy=True, pin=None):
    """Clear and write markers under the control lock. Returns (policy stood, pin reported).

    The policy re-reads its patience inside the lock (a human may have switched it off since
    the decision was made): it then writes nothing and its markers go, as `--escalate-after 0`
    clears them. retry_per_model, when set, is that patience, as in escalation(). A pin is reported as escalation.next only while it is still pending; the stop
    and split markers beneath it stay the policy's, because the pin has not been applied.
    """
    with _control_lock(plan):
        stood = policy and _patience(plan) > 0
        if policy and not stood:
            clear, writes = MARKERS, ()
        reported = pin is not None and _pin(tdir) == pin
        _clear(tdir, *clear)
        for name, text in writes:
            _write_marker(tdir, name, text)
        if reported:
            _write_marker(tdir, 'escalation.next', pin + '\n')
    return stood, reported


def _decide(plan: Path, tdir: Path, args, after: int):
    """What the policy wants done to the markers: (clear, writes, spec to print, exit code)."""
    current = _dwarf_of(plan, args.task)
    if current == 'script':
        # No implementer to escalate, and no pin to report: drop any markers a model once left.
        return MARKERS, (), '', 0
    if not current or current in ('-', 'UNASSIGNED'):
        return (), (), '', 0
    registry = registry_models()
    step = _effort_step(plan)
    # A person's decision (decisions.tsv) restarts the count: only attempts after it can fail the model.
    decided = decided_attempt(tdir)
    rows = [row for row in attempt_rows(tdir) if row[0] > decided]
    pools = load_pools(forge_legacy.pools_path(plan))
    streak = failed_streak(rows, current, registry, by_effort=step or effort_laddered(current, pools, registry),
                           laterals=lateral_rows(tdir))
    # `--decide retry=N --dwarf <spec>` (#118) is N attempts on that model, whatever the usual patience is.
    if streak < max(after, held_attempts(tdir, current)):
        return MARKERS, (), '', 0
    target, why = stronger(current, pools, registry)
    # Only once no higher tier has a model. A tier-up is still the stronger move.
    if target is None and step:
        target = _next_effort_spec(current)
    if target:
        writes = (('escalation.next', target + '\n'),) if args.check else ()
        return ('escalation.stop', 'split.suggested'), writes, target, 0
    if step:
        why = '%s. The highest effort this pairing accepts was tried as well' % why
    split = ('%s failed %d attempts on %s, and %s. Another attempt on the same model rarely passes, '
             'so split the task into smaller ones, or retry it with an explicit --dwarf <spec>.\n'
             % (args.task, streak, current, why))
    return ('escalation.next',), (('escalation.stop', '%d\t%s\n' % (streak, current)), ('split.suggested', split)), '', 3


def escalation(args) -> int:
    plan = Path(os.path.realpath(args.plan))
    tdir = _task_dir(plan, args.task)
    if tdir is None:
        return 0
    # A scripted task has no model to change. Idle, even with a pending pin or a failed streak:
    # print nothing, leave no escalation marker, and remove ones already there. The pin file
    # itself stays; nothing here applies it.
    if _is_script(plan, args.task):
        _clear(tdir, *MARKERS)
        return 0
    after = _patience(plan)
    # A QA-only resume spends no dwarf attempt, so it is not a moment to change the implementer.
    idle = after <= 0 or (tdir / 'resume').exists()
    # A pin is a human's choice and outranks the policy, so `--check` reports it as the next
    # model whatever escalate_after says; prepare_retry applies it and claims the file. The
    # policy is still decided underneath it and its markers kept current. The policy's own
    # idle test above is separate and stays on the raw resume marker.
    qa_only = _qa_next(tdir) if args.qa_only_next is None else args.qa_only_next == 'yes'
    pin = _pin(tdir) if args.check and not qa_only else None
    clear, writes, shown, rc = (MARKERS if after <= 0 else ()), (), '', 0
    if not idle:
        clear, writes, shown, rc = _decide(plan, tdir, args, after)
    if not (writes or shown or pin):
        _clear(tdir, *clear)
        return 0
    stood, reported = _apply(plan, tdir, clear, writes, policy=not idle, pin=pin)
    if reported:
        print(pin)
        return 0
    if not stood:
        return 0
    if shown:
        print(shown)
    return rc


def _load_control():
    """forge-control.py, by path: probe and append_line refuse a symlink at any component."""
    import importlib.util
    spec = importlib.util.spec_from_file_location(
        'forge_control', Path(__file__).resolve().with_name('forge-control.py'))
    module = importlib.util.module_from_spec(spec)
    sys.modules['forge_control'] = module
    spec.loader.exec_module(module)
    return module


def _record(args, name: str, after=None) -> int:
    """Probe or append tasks/<id>/<name>. 0 when that is safe; 1 when it is not.

    A missing parent is a refusal on both paths. probe() reports that as the file being
    absent, so the check has to look at the walk itself. append_line refuses the same case
    before it opens the leaf: with no directory descriptor that open would use the process
    cwd, including when the task directory disappears between this check and the append.
    `after(plan, task, line, control)` runs once the line is appended; its failure is printed,
    not returned, because the row stands.
    """
    if not args.task or args.task in ('.', '..') or '/' in args.task or '\0' in args.task:
        return 1
    try:
        control = _load_control()
        plan = os.path.realpath(args.plan)
        rel = 'tasks/%s/%s' % (args.task, name)
        parent, _leaf = control._open_parent(plan, rel)
        if parent is None:
            return 1
        forge_posix.close_dir(parent)
        if args.probe:
            control.probe(plan, rel)
        else:
            line = args.line if args.line.endswith('\n') else args.line + '\n'
            control.append_line(plan, rel, line)
            if after:
                try:
                    after(plan, args.task, line, control)
                except Exception as error:      # the row stands; without this record the task reads as its difficulty
                    print('%s: could not record the tier it runs in: %s' % (args.task, error), file=sys.stderr)
    except Exception:
        return 1
    return 0


def record_escalation(args) -> int:
    """Probe or append tasks/<id>/escalations.tsv, and the tier the row moved the task to."""
    return _record(args, 'escalations.tsv', record_running_tier)


def record_lateral(args) -> int:
    """Probe or append tasks/<id>/lateral.tsv, and the tier the move keeps (record_lateral_tier)."""
    return _record(args, 'lateral.tsv', record_lateral_tier)


def record_lateral_tier(plan: str, task: str, row: str, control) -> None:
    """tasks/<id>/running.tier after a lateral move: the tier the task ran in, now recorded for the spec
    it moved to. Without this a task moved sideways from a recorded spec would read as its difficulty again."""
    cells = row.rstrip('\n').split('\t')
    if cells[2] != 'dwarf':                  # a reviewer's move says nothing about the implementer's tier
        return
    frm, to = cells[3], cells[4]
    tier = running_tier(Path(plan), task, frm)
    if tier:
        write_running_tier(plan, task, tier, to, control)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog='forge-route.py')
    sub = ap.add_subparsers(dest='command', required=True)
    p = sub.add_parser('explore')
    for name in ('plan', 'task', 'tier', 'epsilon', 'default', 'pools'):
        p.add_argument('--' + name, required=True)
    p = sub.add_parser('assign', help="plan's resolution of a row: exploration, then the record of its tier")
    for name in ('plan', 'task', 'tier', 'default', 'pools'):
        p.add_argument('--' + name, required=True)
    p.add_argument('--epsilon', default='0')
    p = sub.add_parser('escalation')
    p.add_argument('--plan', required=True)
    p.add_argument('--task', required=True)
    p.add_argument('--check', action='store_true')
    p.add_argument('--qa-only-next', choices=('yes', 'no'), default=None,
                   help='whether the next entry only re-runs QA, as the caller measured it')
    p = sub.add_parser('attempt-cap', help='the attempts a task has used and its cap, "<used> <cap>" (- for none)')
    p.add_argument('--plan', required=True)
    p.add_argument('--task', required=True)
    p = sub.add_parser('fallback', help='the same-tier model a capacity stop moves to')
    p.add_argument('--plan', required=True)
    p.add_argument('--task', required=True)
    p.add_argument('--exclude', default='', help='harness/model pairs to skip, comma-separated (harness/* for all)')
    p = sub.add_parser('qa-fallback', help='the peer reviewer a review stopped on infrastructure moves to')
    p.add_argument('--plan', required=True)
    p.add_argument('--task', required=True)
    p.add_argument('--exclude', default='', help='harness/model pairs to skip, comma-separated (harness/* for all)')
    p.add_argument('--if-same', action='store_true', help="only where the implementer runs the reviewer's model")
    p.add_argument('--repair', action='store_true', help="who reads the reviewer's own repair: the implementer's model too")
    p = sub.add_parser('per-model', help='whether a task may retry under plan --retry-per-model (exit 2 without it)')
    p.add_argument('--plan', required=True)
    p.add_argument('--task', required=True)
    p = sub.add_parser('worst-case', help='the most dispatches the unmerged tasks can spend under --retry-per-model')
    p.add_argument('--plan', required=True)
    for name in ('record', 'lateral'):
        p = sub.add_parser(name, help=argparse.SUPPRESS)
        p.add_argument('--plan', required=True)
        p.add_argument('--task', required=True)
        mode = p.add_mutually_exclusive_group(required=True)
        mode.add_argument('--probe', action='store_true')
        mode.add_argument('--line')
    args = ap.parse_args(argv)
    if args.command == 'explore':
        try:
            print(explore(args)[0])
        except Exception:
            print(args.default)
        return 0
    if args.command == 'assign':
        print(assign(args))
        return 0
    if args.command == 'record':
        return record_escalation(args)
    if args.command == 'lateral':
        return record_lateral(args)
    if args.command == 'attempt-cap':
        return attempt_cap_cmd(args)
    if args.command == 'per-model':
        result = per_model(Path(os.path.realpath(args.plan)), args.task)
        print(json.dumps(result))
        return 0 if result['per_model'] is not None else 2
    if args.command == 'worst-case':
        print(json.dumps(worst_case(Path(os.path.realpath(args.plan)))))
        return 0
    if args.command in ('fallback', 'qa-fallback'):
        try:
            return (fallback if args.command == 'fallback' else qa_fallback)(args)
        except Exception:
            return 1
    try:
        return escalation(args)
    except Exception:
        return 0


if __name__ == '__main__':
    sys.exit(main())
