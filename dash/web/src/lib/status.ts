// forge's status words as the app shows them: each with a lamp and the words a person reads. Tasks keep
// forge-ui's meaning (runmodel.js: DONE, BAD and WAITING); the lamps follow the app's own rule that a
// lamp means one thing (components/forge/states.ts). status.test.ts checks every word forge-ui knows.
import type { LampState } from '@/components/forge/states'
import { finalVerdict, working, type FinalReviewSummary, type RunDetail, type RunSummary } from './forge'

export interface Look {
  lamp: LampState
  word: string
}

export const STATUS: Record<string, Look> = {
  MERGED: { lamp: 'green', word: 'merged' },
  PASS: { lamp: 'green', word: 'passed' },
  ACCEPTED: { lamp: 'hollow-green', word: 'accepted' }, // merged with findings a person accepted
  NOCHANGES: { lamp: 'hollow-green', word: 'no changes needed' },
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
  UNKNOWN: { lamp: 'off', word: 'unknown' },
  INVALIDATED: { lamp: 'off', word: 'invalidated' },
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

// reviewLook is a final review's: its verdict, or how it stands without one.
const STANDS: Record<string, string> = { running: 'RUNNING', infra: 'INFRA', orphaned: 'INTERRUPTED' }
export const reviewLook = (review: Pick<FinalReviewSummary, 'verdict' | 'state'>): Look => look(review.verdict ?? STANDS[review.state])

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

const WAITS = ['PENDING', 'BLOCKED', 'RUNNING']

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
  return decomposition.statuses.flatMap(({ id, status, title }) => {
    const gone = over.has(id.slice(0, id.lastIndexOf('/')))
    if (gone || isDone(status)) over.add(id)
    return gone ? [] : [{ id, status, title: title ?? id, difficulty: null, accepted: false }]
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

// asksForChanges: the final review of this very work did not pass it.
export function asksForChanges(run: Pick<RunSummary, 'final_review_outdated'> & { final_review?: RunSummary['final_review'] | RunDetail['final_review'] }): boolean {
  const verdict = finalVerdict(run)
  return !!verdict && verdict.toUpperCase() !== 'PASS' && !run.final_review_outdated
}

// goesOn: another run took up this one's work, and it is not in your branch yet. What is wrong with it, or left to do,
// is looked at there.
export const goesOn = (run: Pick<RunSummary, 'landed' | 'followed_by'>): boolean => !run.landed && !!run.followed_by?.length

export type Stated = Counted &
  WithParts &
  Pick<RunSummary, 'verification_status' | 'approval' | 'at_work' | 'final_review_outdated' | 'landed' | 'followed_by'> & { final_review?: RunSummary['final_review'] | RunDetail['final_review'] }

export function runState(run: Stated): RunState {
  if (working(run)) return 'running'
  if (has(run, ASKS)) return 'needs-you'
  const { total, done, pending } = countTasks(run)
  if (total === 0) return 'planned'
  // One whose tasks are all to come was planned; without an approval to wait for, it ended before its first task.
  if (pending === total) return run.approval === 'waiting' ? 'planned' : run.approval === 'failed' ? 'failed' : 'stopped'
  if (hasBroken(run)) return 'failed'
  if (done === total) return (run.verification_status === 'FAIL' || asksForChanges(run)) && !run.landed && !goesOn(run) ? 'failed' : 'finished'
  return 'stopped' // interrupted, stopped by the provider, or left part done
}

// What waits on a person in a run, in a word for its row: "Needs input", "Needs decision".
export function runWaitingWord(run: Pick<RunSummary, 'counts'> & WithParts): string | null {
  if (has(run, ['NEEDS_INPUT'])) return 'Needs input'
  if (has(run, ['NEEDS_DECISION'])) return 'Needs decision'
  if (has(run, ['EXTERNAL'])) return 'Needs a person'
  return null
}

// stripOf is a run's tasks as lamps, in plan order.
export const stripOf = (run: Pick<RunSummary, 'task_statuses' | 'decomposition'>): LampState[] => standingsOf(run).flatMap((task) => (task.id.includes('/') ? [] : [taskLook(task).lamp]))
