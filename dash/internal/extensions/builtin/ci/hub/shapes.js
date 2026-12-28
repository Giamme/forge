// shapes.js: workflow runs, their jobs and steps as the rest of the extension knows them. Times are in ms. A state is
// {lamp, word, live, bad}: its lamp, what is said of it, whether it still goes on, and whether it went wrong.
import { short } from './words.js'

const state = (lamp, word, { live = false, bad = false } = {}) => ({ lamp, word, live, bad })
const GOING = {
  in_progress: state('amber', 'running', { live: true }),
  queued: state('hollow-amber', 'waiting for a machine', { live: true }),
  requested: state('hollow-amber', 'waiting to begin', { live: true }),
  pending: state('hollow-amber', 'waiting its turn', { live: true }),
  waiting: state('hollow-amber', 'waiting for approval', { live: true }),
}
const ENDED = {
  success: state('green', 'passed'),
  failure: state('red', 'failed', { bad: true }),
  timed_out: state('red', 'ran out of time', { bad: true }),
  startup_failure: state('red', 'could not start', { bad: true }),
  cancelled: state('off', 'cancelled'),
  skipped: state('off', 'left out'),
  neutral: state('off', 'ended'),
  stale: state('off', 'given up'),
  action_required: state('hollow-amber', 'waiting to be let in'),
}
// KINDS are the words by which GitHub picks out runs of a kind, where the newest of all are not enough.
export const KINDS = { bad: ['failure', 'timed_out', 'startup_failure'], live: ['in_progress'], waits: ['waiting', 'action_required', 'queued', 'pending'], good: ['success'], off: ['cancelled'] }
const UNKNOWN = state('off', 'ended')
export const stateOf = ({ status, conclusion }) => (status && status !== 'completed' ? (GOING[status] ?? GOING.pending) : (ENDED[conclusion] ?? UNKNOWN))

const ms = (iso) => (iso ? Date.parse(iso) || null : null)

// What a run was started by, as words after "on".
export const EVENTS = {
  push: 'a push',
  pull_request: 'a pull request',
  pull_request_target: 'a pull request',
  schedule: 'its schedule',
  workflow_dispatch: 'a start by hand',
  repository_dispatch: 'a call from outside',
  workflow_run: 'another workflow',
  workflow_call: 'another workflow',
  release: 'a release',
  merge_group: 'the merge queue',
  issue_comment: 'a comment',
  issues: 'an issue',
  create: 'a new branch or tag',
  delete: 'a deleted branch',
  dynamic: 'GitHub',
}

// GitHub calls a workflow whose file gives it no name by the path of that file.
const calledBy = (name, path = '') => (!name || name === path || /^\.github\/workflows\//.test(name) ? (name || path).split('/').at(-1) : name) || 'A workflow'

// queueOf is what a branch of the merge queue stands for: {base, pull}, or null for any other. GitHub makes one for each
// pull request that waits in it.
export function queueOf(branch) {
  const [, base, pull] = /^gh-readonly-queue\/(.+)\/pr-(\d+)-[0-9a-f]{40}$/.exec(branch ?? '') ?? []
  return pull ? { base, pull: Number(pull) } : null
}

// workOn is the branch that a run of forge would have to be on to mend what ran, and its newest commit that is known:
// {branch, commit}. Neither is there where the project cannot be on the branch, as for a fork's, a tag, the merge queue, and
// one that is gone as far as the heads know. newest is the last run on it.
export const workOn = ({ branch, fork }, { heads, newest } = {}) => (branch && !fork && !queueOf(branch) && !heads?.lacks(branch) ? { branch, commit: newest?.sha || heads?.get(branch)?.sha } : {})

export function runOf(raw) {
  const own = stateOf(raw)
  const from = ms(raw.from) ?? ms(raw.made)
  const path = (raw.path ?? '').replace(/@.*$/, '')
  const queue = queueOf(raw.branch)
  return {
    id: String(raw.id),
    name: calledBy(raw.name, path),
    // GitHub calls a run by the clock, or one started by hand, like its workflow: what it ran on says more.
    title: (raw.title !== raw.name && !raw.title?.startsWith('.github/workflows/') && raw.title) || raw.said || raw.title || raw.name || `Run ${raw.id}`,
    n: raw.n,
    flow: String(raw.flow),
    suite: raw.suite ?? null,
    path,
    branch: raw.branch ?? '',
    sha: raw.sha ?? '',
    event: raw.event,
    by: raw.by ?? '',
    who: raw.event === 'schedule' ? 'the clock' : (raw.by ?? ''), // for the clock GitHub names whoever set it
    again: raw.again && raw.again !== raw.by ? raw.again : null,
    attempt: raw.attempt ?? 1,
    made: ms(raw.made),
    from,
    to: own.live ? null : ms(raw.to),
    touched: ms(raw.to), // GitHub's word for when it changed last, also while it goes on
    pulls: queue ? [queue.pull] : (raw.pulls ?? []),
    fork: !!raw.fork,
    said: raw.said ?? '',
    url: raw.url,
    held: raw.conclusion === 'action_required',
    state: own,
  }
}

// placeOf splits a job's name into what it is and which one of several: "unit (macos, 22)" is unit and "macos, 22",
// "deploy / build" is a job of the workflow that deploy calls.
export function placeOf(name) {
  const [, group, leaf] = /^(.+?) \((.+)\)$/.exec(name) ?? /^(.+?) \/ (.+)$/.exec(name) ?? []
  return group ? { group, leaf } : { group: name, leaf: '' }
}

export function jobOf(raw, run) {
  const from = ms(raw.from)
  const own = stateOf(raw)
  // GitHub gives a time also for one that no machine has taken yet, or that ended before one did.
  const idle = own.live ? own.lamp !== 'amber' : !raw.steps?.length && !raw.runner
  return {
    id: String(raw.id),
    run: String(run.id),
    name: raw.name,
    ...placeOf(raw.name),
    made: ms(raw.made),
    from: idle ? null : from,
    to: ms(raw.to),
    // When only the failed jobs were run again, the others stand there with their times from before.
    kept: run.attempt > 1 && !!from && !!run.from && from < run.from - 1000,
    machine: (raw.machine ?? []).join(', '),
    runner: raw.runner ?? '',
    url: raw.url,
    state: own,
    steps: (raw.steps ?? []).map((step) => ({ name: step.name, number: step.number, from: ms(step.from), to: ms(step.to), state: stateOf(step), skipped: step.conclusion === 'skipped' })),
  }
}

// neverBegan says that a job failed before a machine took it: it has no steps and no log, and the reason is elsewhere.
export const neverBegan = (job) => job.state.bad && !job.from

// A job's step that failed, or the one it was cancelled in.
export const brokeAt = (job) => job.steps.find(({ state: own }) => own.bad) ?? (job.state.word === 'cancelled' ? job.steps.find(({ state: own }) => own.word === 'cancelled') : null) ?? null

export const spanOf = ({ from, to }, now = Date.now()) => (from ? Math.max(0, (to ?? now) - from) : 0)
export const nameOf = (run) => `${run.name} #${run.n}`
export const commitOf = (run) => short(run.sha)

// The lamp of several: one that failed says it for all, then one that is going on.
const ORDER = ['red', 'amber', 'hollow-amber', 'green', 'off']
// familiesOf puts the jobs of a run together that are of one kind, those of a matrix or of a workflow that it calls:
// [{name, jobs, bad, state}].
export const familiesOf = (jobs) => [...Map.groupBy(jobs, ({ group }) => group)].map(([name, own]) => ({ name, jobs: own, bad: own.filter(({ state: is }) => is.bad), state: worst(own.map(({ state: is }) => is)) }))

// byNeed puts jobs in the order somebody needs them: what failed, what goes on, and then the rest, each as they came.
export const byNeed = (all) => [...all].sort((a, b) => ORDER.indexOf(a.state.lamp) - ORDER.indexOf(b.state.lamp))
export const worst = (states) => [...states].sort((a, b) => ORDER.indexOf(a.lamp) - ORDER.indexOf(b.lamp))[0] ?? UNKNOWN

// flowOf is a workflow. GitHub keeps several words for one that is off, and goes on naming one whose file was deleted.
export const flowOf = ({ id, name, path, state: is, url }) => ({ id: String(id), name: calledBy(name, path), path, file: path.split('/').at(-1), on: is === 'active', idle: is === 'disabled_inactivity', gone: is === 'deleted', url, own: path.startsWith('.github/') })

export const headOf = ({ name, target, associatedPullRequests }) => ({
  name,
  sha: target?.oid ?? '',
  title: target?.messageHeadline ?? '',
  at: ms(target?.committedDate),
  by: target?.author?.user?.login ?? target?.author?.name ?? '',
  pull: associatedPullRequests?.nodes?.[0] ?? null,
})
