// forge's status words as the app shows them: each with a lamp and the words a person reads. Tasks keep
// forge-ui's meaning (runmodel.js: DONE, BAD and WAITING); the lamps follow the app's own rule that a
// lamp means one thing (components/forge/states.ts). status.test.ts checks every word forge-ui knows.
import type { LampState } from '@/components/forge/states'
import { finalVerdict, working, type FinalReviewSummary, type RunDetail, type RunSummary, type Task } from './forge'
import { shared } from './words'

export interface Look {
  lamp: LampState
  word: string
}

export const STATUS: Record<string, Look> = {
  MERGED: { lamp: 'green', word: 'merged' },
  PASS: { lamp: 'green', word: 'passed' },
  ACCEPTED: { lamp: 'hollow-green', word: 'accepted' }, // merged with findings a person accepted
  NOCHANGES: { lamp: 'hollow-green', word: 'nothing changed' },
  RUNNING: { lamp: 'amber', word: 'running' },
  SPLITTING: { lamp: 'amber', word: 'being split' }, // a planner reads it, to make parts of it
  INTERRUPTED: { lamp: 'hollow-amber', word: 'interrupted' },
  INFRA: { lamp: 'hollow-amber', word: 'stopped by the provider' },
  FAIL: { lamp: 'red', word: 'failed' },
  ERROR: { lamp: 'red', word: 'error' },
  CONFLICT: { lamp: 'red', word: 'merge conflict' },
  TIMEOUT: { lamp: 'red', word: 'timed out' },
  BOUNCED: { lamp: 'red', word: 'sent back' },
  INCOMPLETE: { lamp: 'red', word: 'unfinished' },
  CUTOFF: { lamp: 'red', word: 'cut off' },
  NEEDS_INPUT: { lamp: 'hollow-red', word: 'needs your answer' },
  NEEDS_DECISION: { lamp: 'hollow-red', word: 'needs your decision' },
  EXTERNAL: { lamp: 'hollow-red', word: 'waiting on a person' },
  IMPLEMENTED: { lamp: 'hollow-amber', word: 'awaiting group review' }, // forge reviews the group once all of it is in
  PENDING: { lamp: 'off', word: 'pending' },
  BLOCKED: { lamp: 'off', word: 'blocked' }, // nothing is wrong with it: a task it waits on stopped
  AWAITING: { lamp: 'off', word: 'waits for another task' }, // its review asks for a change in a file of that one: once it is in, forge looks again
  UNKNOWN: { lamp: 'hollow-amber', word: 'no clear verdict' },
  INVALIDATED: { lamp: 'hollow-amber', word: 'needs a new review' }, // files changed under its review, or after it
  STALE: { lamp: 'hollow-amber', word: 'starts over' }, // its plan changed while it was at work
  OUTDATED: { lamp: 'off', word: 'outdated' },
}

// The provider's reasons for an infrastructure stop, as forge-ui words them.
export const INFRA_CAUSES: Record<string, string> = {
  capacity: 'at capacity',
  rate_limit: 'rate limited',
  usage_limit: 'usage limit',
  budget: 'out of budget',
  auth: 'login needed',
  network: 'network down',
  provider_down: 'provider down',
  empty: 'empty answer',
  cancelled: 'cancelled',
}

// look is a status word's lamp and words; a word the app does not know keeps its own, unlit.
export function look(status: string | null | undefined): Look {
  if (!status) return STATUS.PENDING
  return STATUS[status] ?? { lamp: 'off', word: status.toLowerCase().replace(/_/g, ' ') }
}

// VERDICTS are what a review came to, each with a lamp and words that go on after "Final review" or "Review of try 2",
// the same on every page. ACCEPTED is forge's word for a review that asked for changes and held nothing back: all that it
// confirmed is less severe than what the run holds work back for.
const VERDICTS: Record<string, Look> = {
  PASS: STATUS.PASS,
  ACCEPTED: { lamp: 'hollow-green', word: 'passed with findings' },
  FAIL: { lamp: 'red', word: 'asks for changes' },
  UNKNOWN: STATUS.UNKNOWN,
  INVALIDATED: { lamp: 'hollow-amber', word: 'does not count' }, // files changed while it read them
}

// verdictLook is a verdict's. A word that the app does not know settles nothing either.
export const verdictLook = (verdict: string): Look => VERDICTS[verdict.toUpperCase()] ?? VERDICTS.UNKNOWN

// reviewLook is a final review's: its verdict, or how it stands without one.
const STANDS: Record<string, Look> = { running: { lamp: 'amber', word: 'at work' }, infra: STATUS.INFRA, orphaned: { lamp: 'hollow-amber', word: 'cut off' } }
export const reviewLook = ({ verdict, state }: Pick<FinalReviewSummary, 'verdict' | 'state'>): Look => (verdict ? verdictLook(verdict) : (STANDS[state] ?? STATUS.PENDING))

// verdictOn is what forge took the review of a task's try for, null without one. The reviewer's own word is in the trail;
// how the try ended says what came of it. forge also sends work back that a reviewer passed, when it lists a finding that
// is severe, or tests that fail.
export function verdictOn(task: Pick<Task, 'trail' | 'attempts'>, attempt: number | null): string | null {
  const said = task.trail.find((one) => one.attempt === attempt)?.verdict ?? null
  const came = task.attempts?.findLast((one) => one.attempt === attempt && (one.status === 'PASS' || one.status === 'FAIL'))?.status
  if (said === 'FAIL' && came === 'PASS') return 'ACCEPTED'
  return said === 'PASS' && came === 'FAIL' ? 'FAIL' : said
}

// taskLook: accepting a merge does not change a task's status, only what the page says once merged. One that was split
// looks as its parts have it stand.
export function taskLook(task: { accepted: boolean; unchanged?: boolean } & Splits): Look {
  return look(task.status === 'MERGED' && task.accepted ? (task.unchanged ? 'NOCHANGES' : 'ACCEPTED') : standing(task.status, below(task)))
}

const DONE = ['MERGED', 'PASS', 'NOCHANGES']
// What a task stops on by itself; one that is blocked only waits on such a task.
const BROKEN = ['FAIL', 'ERROR', 'CONFLICT', 'TIMEOUT']

export const isBroken = (status: string) => BROKEN.includes(status)
export const isDone = (status: string) => DONE.includes(status)

const ASKS = ['NEEDS_INPUT', 'NEEDS_DECISION', 'EXTERNAL']
const OFF = ['INTERRUPTED', 'INFRA', 'UNKNOWN', 'INVALIDATED', 'STALE']

// inTheWay are the tasks that do not go on by themselves: first those that ask something, then those that broke, then
// those that were stopped or whose review does not count.
export const inTheWay = <T extends { status: string }>(tasks: readonly T[]): T[] => [ASKS, BROKEN, OFF].flatMap((states) => tasks.filter((task) => states.includes(task.status)))

// ---- the parts of a task that was split (lib/parts.ts)

interface Splits {
  status: string
  decomposition?: { tasks?: readonly Splits[] }
}

// below are the states of a task's parts, through every level. A part that is in has none any more that count: what
// became of them is over.
const below = (task: Splits): string[] => (isDone(task.status) ? [] : (task.decomposition?.tasks ?? []).flatMap((part) => [part.status, ...below(part)]))

const WAITS = ['PENDING', 'BLOCKED', 'AWAITING', 'RUNNING']

// standing is how a task stands that waits for its parts, which forge calls blocked: as the one that asks something, else
// as one that broke, else at work while one of them is split again, else as one that was stopped.
function standing(status: string, parts: readonly string[]): string {
  if (!parts.length || !['PENDING', 'BLOCKED', 'INTERRUPTED'].includes(status)) return status
  const holds = parts.find((one) => ASKS.includes(one)) ?? parts.find(isBroken)
  if (holds) return holds
  return parts.includes('SPLITTING') ? 'RUNNING' : (parts.find((one) => !isDone(one) && !WAITS.includes(one)) ?? status)
}

type TaskStatus = RunSummary['task_statuses'][number]
type WithParts = Partial<Pick<RunSummary, 'task_statuses' | 'decomposition'>>

// partStatuses are the parts of a run's tasks as the run list has them, each by its path in the run (cart/cart-code), but
// for those of a task that is in.
function partStatuses({ task_statuses: tasks = [], decomposition }: WithParts): TaskStatus[] {
  if (!decomposition?.statuses.length) return []
  const over = new Set(tasks.filter((task) => isDone(task.status)).map((task) => task.id))
  const repos = new Map(tasks.map((task) => [task.id, task.repo]))
  return decomposition.statuses.flatMap(({ id, status, title }) => {
    const gone = over.has(id.slice(0, id.lastIndexOf('/')))
    if (gone || isDone(status)) over.add(id)
    return gone ? [] : [{ id, status, title: title ?? id, difficulty: null, accepted: false, repo: repos.get(id.split('/')[0]) }]
  })
}

// statusesOf are a run's tasks as the run list has them, each followed by its parts.
export function statusesOf(run: Pick<RunSummary, 'task_statuses' | 'decomposition'>): TaskStatus[] {
  const parts = partStatuses(run)
  return parts.length ? run.task_statuses.flatMap((task) => [task, ...parts.filter((part) => part.id.startsWith(`${task.id}/`))]) : run.task_statuses
}

// standingsOf are the same as a person sees them: one that was split as its parts have it stand.
export function standingsOf(run: Pick<RunSummary, 'task_statuses' | 'decomposition'>): TaskStatus[] {
  const all = statusesOf(run)
  if (all === run.task_statuses) return all
  return all.map((task) => ({ ...task, status: standing(task.status, all.filter((part) => part.id.startsWith(`${task.id}/`)).map((part) => part.status)) }))
}

// taskThatStopped is the one to look at first in a run: a task that asks something, else one that broke.
export function taskThatStopped<T extends { status: string }>(tasks: readonly T[]): T | null {
  return tasks.find((task) => ASKS.includes(task.status)) ?? tasks.find((task) => isBroken(task.status)) ?? null
}

// What a run is, for its lamp and the Every run filters.
export type RunState = 'running' | 'needs-you' | 'planned' | 'finished' | 'failed' | 'stopped'

export const RUN_STATES: Record<RunState, Look> = {
  running: { lamp: 'amber', word: 'Running' },
  'needs-you': { lamp: 'hollow-red', word: 'Needs you' },
  planned: { lamp: 'hollow-red', word: 'Plan waiting' },
  finished: { lamp: 'green', word: 'Finished' },
  failed: { lamp: 'red', word: 'Failed' },
  stopped: { lamp: 'hollow-amber', word: 'Stopped' },
}

const count = (counts: Record<string, number>, words: string[]) => words.reduce((sum, word) => sum + (counts[word] ?? 0), 0)

type Counted = Pick<RunSummary, 'counts' | 'task_count'>

// countTasks is how many tasks a run has, and how many are done or not begun.
export function countTasks(run: Counted): { total: number; done: number; pending: number } {
  const total = Math.max(run.task_count, Object.values(run.counts).reduce((a, b) => a + b, 0))
  return { total, done: count(run.counts, DONE), pending: run.counts.PENDING ?? 0 }
}

// countAtWork is how many tasks of a run agents work on: in place of one that was split its parts, until they are in.
export function countAtWork(run: Pick<RunSummary, 'counts'> & WithParts): number {
  const parts = partStatuses(run)
  const running = [...(run.task_statuses ?? []), ...parts].filter((task) => task.status === 'RUNNING')
  const waiting = running.filter((task) => parts.some((part) => part.id.startsWith(`${task.id}/`) && !isDone(part.status)))
  return (run.counts.RUNNING ?? 0) + parts.filter((part) => part.status === 'RUNNING').length - waiting.length
}

// has tells whether a task of the run, or a part of one, stands like that.
const has = (run: Pick<RunSummary, 'counts'> & WithParts, words: string[]) => count(run.counts, words) > 0 || partStatuses(run).some((part) => words.includes(part.status))

// hasBroken: a task of it broke, or a part of one.
export const hasBroken = (run: Pick<RunSummary, 'counts'> & WithParts): boolean => has(run, BROKEN)

// allDone: every task is in, so what the checks and the final review say is about the whole run.
export function allDone(run: Counted): boolean {
  const { total, done } = countTasks(run)
  return total > 0 && done === total
}

// mayWork: a task of it works, or one may yet. In a run whose tasks are all in there is nothing to follow, nor in one of
// a single task that has ended: nobody takes it up again.
export const mayWork = (run: Counted & Pick<RunSummary, 'kind'> & Parameters<typeof working>[0]): boolean => working(run) || (run.kind !== 'solo' && !allDone(run))

// Judged is what a final review means for the run. One with no clear verdict, or that does not count, says nothing of the
// work, good or bad: somebody has to have it reviewed again, or to take it in without.
export type Judged = 'passed' | 'changes' | 'unclear'
const JUDGED: Record<string, Judged> = { PASS: 'passed', ACCEPTED: 'passed', FAIL: 'changes' }
export const judgedBy = (verdict: string): Judged => JUDGED[verdict.toUpperCase()] ?? 'unclear'

type Reviewed = Pick<RunSummary, 'final_review_outdated'> & { final_review?: RunSummary['final_review'] | RunDetail['final_review'] }

// judged is what the final review of this very work means, null where it has none: the run may have done more since.
export function judged(run: Reviewed): Judged | null {
  const verdict = run.final_review_outdated ? null : finalVerdict(run)
  return verdict ? judgedBy(verdict) : null
}

// goesOn: another run took up this one's work, and it is not in your branch yet. What is wrong with it, or left to do,
// is looked at there.
export const goesOn = (run: Pick<RunSummary, 'landed' | 'followed_by'>): boolean => !run.landed && !!run.followed_by?.length

export type Stated = Counted &
  WithParts &
  Reviewed &
  Pick<RunSummary, 'verification_status' | 'approval' | 'at_work' | 'landed' | 'not_taken' | 'followed_by'>

export function runState(run: Stated): RunState {
  if (working(run)) return 'running'
  if (has(run, ASKS)) return 'needs-you'
  const { total, done, pending } = countTasks(run)
  if (total === 0) return 'planned'
  // One whose tasks are all to come was planned; without an approval to wait for, it ended before its first task.
  if (pending === total) return run.approval === 'waiting' ? 'planned' : run.approval === 'failed' ? 'failed' : 'stopped'
  if (hasBroken(run)) return 'failed'
  if (done === total) {
    if (run.landed || goesOn(run)) return 'finished'
    const review = judged(run)
    if (run.verification_status === 'FAIL' || review === 'changes') return 'failed'
    return review === 'unclear' ? 'stopped' : 'finished'
  }
  return 'stopped' // interrupted, stopped by the provider, or left part done
}

// KEPT_OUT are the ways in which a try to take a run in came to nothing, each with its lamp.
const KEPT_OUT: Record<string, LampState> = { conflict: 'red', refused: 'red', checks: 'red', moved: 'hollow-amber' }

// notIn is what a finished run is that somebody wanted in a branch of theirs and that did not get there, null of every
// other: its work is as good as before, and what stood in the way is for them to settle. A final review that asked for
// changes at that try is told by the run's state, one that passes since is over it, and without a verdict it never took
// place. With another run that goes on from it, all that is looked at there.
export function notIn(run: Stated): Look | null {
  const { state } = run.not_taken ?? {}
  if (!state || run.landed || goesOn(run) || runState(run) !== 'finished') return null
  const lamp = state === 'review' && !judged(run) ? 'hollow-amber' : KEPT_OUT[state]
  return lamp ? { lamp, word: `Not in ${wantedIn(run)}` } : null
}

// wantedIn is the branch that somebody wanted a run in; one of several repositories was wanted in one of each.
export function wantedIn({ not_taken: out }: Pick<RunSummary, 'not_taken'>): string {
  const tried = Object.values(out?.branches ?? {})
  return tried.length ? (shared(tried) ?? 'your branches') : (out?.branch ?? 'your branch')
}

// runLook is a run's lamp and its word, on every page and in every list: its state's, or that it is not where it was to go.
export const runLook = (run: Stated): Look => notIn(run) ?? RUN_STATES[runState(run)]

// What waits on a person in a run, in a word for its row: "Needs input", "Needs decision".
export function runWaitingWord(run: Pick<RunSummary, 'counts'> & WithParts): string | null {
  if (has(run, ['NEEDS_INPUT'])) return 'Needs input'
  if (has(run, ['NEEDS_DECISION'])) return 'Needs decision'
  if (has(run, ['EXTERNAL'])) return 'Needs a person'
  return null
}

// stripOf is a run's tasks as lamps, in plan order.
export const stripOf = (run: Pick<RunSummary, 'task_statuses' | 'decomposition'>): LampState[] => standingsOf(run).flatMap((task) => (task.id.includes('/') ? [] : [taskLook(task).lamp]))
