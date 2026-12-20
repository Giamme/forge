// forge's status words as the app shows them: each with a lamp and the words a person reads. Tasks keep
// forge-ui's meaning (runmodel.js: DONE, BAD and WAITING); the lamps follow the app's own rule that a
// lamp means one thing (components/forge/states.ts). status.test.ts checks every word forge-ui knows.
import type { LampState } from '@/components/forge/states'
import { working, type RunSummary } from './forge'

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
  INTERRUPTED: { lamp: 'hollow-amber', word: 'interrupted' },
  INFRA: { lamp: 'hollow-amber', word: 'stopped by the provider' },
  FAIL: { lamp: 'red', word: 'failed' },
  ERROR: { lamp: 'red', word: 'error' },
  CONFLICT: { lamp: 'red', word: 'merge conflict' },
  TIMEOUT: { lamp: 'red', word: 'timed out' },
  BLOCKED: { lamp: 'red', word: 'blocked' },
  BOUNCED: { lamp: 'red', word: 'sent back' },
  INCOMPLETE: { lamp: 'red', word: 'unfinished' },
  CUTOFF: { lamp: 'red', word: 'cut off' },
  NEEDS_INPUT: { lamp: 'hollow-red', word: 'needs your answer' },
  NEEDS_DECISION: { lamp: 'hollow-red', word: 'needs your decision' },
  EXTERNAL: { lamp: 'hollow-red', word: 'waiting on a person' },
  IMPLEMENTED: { lamp: 'hollow-red', word: 'awaiting group review' },
  PENDING: { lamp: 'off', word: 'pending' },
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

// taskLook: accepting a merge does not change a task's status, only what the page says once merged.
export function taskLook(task: { status: string; accepted: boolean }): Look {
  return look(task.status === 'MERGED' && task.accepted ? 'ACCEPTED' : task.status)
}

const DONE = ['MERGED', 'PASS', 'NOCHANGES']

// What a run is, for its lamp and the Every run filters.
export type RunState = 'running' | 'needs-you' | 'planned' | 'finished' | 'failed' | 'stopped'

export const RUN_STATES: Record<RunState, Look> = {
  running: { lamp: 'amber', word: 'Running' },
  'needs-you': { lamp: 'hollow-red', word: 'Needs you' },
  planned: { lamp: 'off', word: 'Planned' },
  finished: { lamp: 'green', word: 'Finished' },
  failed: { lamp: 'red', word: 'Failed' },
  stopped: { lamp: 'hollow-amber', word: 'Stopped' },
}

const count = (counts: Record<string, number>, words: string[]) => words.reduce((sum, word) => sum + (counts[word] ?? 0), 0)

export function runState(run: Pick<RunSummary, 'counts' | 'task_count' | 'verification_status'>): RunState {
  const counts = run.counts
  if (working(run)) return 'running'
  if (count(counts, ['NEEDS_INPUT', 'NEEDS_DECISION', 'EXTERNAL', 'IMPLEMENTED']) > 0) return 'needs-you'
  const total = Math.max(run.task_count, Object.values(counts).reduce((a, b) => a + b, 0))
  if (total === 0 || (counts.PENDING ?? 0) === total) return 'planned'
  if (count(counts, ['FAIL', 'ERROR', 'CONFLICT', 'TIMEOUT', 'BLOCKED']) > 0) return 'failed'
  if (count(counts, DONE) === total) return 'finished'
  return 'stopped' // interrupted, stopped by the provider, or left part done
}

// What waits on a person in a run, in a word for its row: "Needs input", "Needs decision".
export function runWaitingWord(run: Pick<RunSummary, 'counts'>): string | null {
  const c = run.counts
  if (c.NEEDS_INPUT) return 'Needs input'
  if (c.NEEDS_DECISION) return 'Needs decision'
  if (c.EXTERNAL) return 'Waiting on a person'
  if (c.IMPLEMENTED) return 'Needs group review'
  return null
}

// stripOf is a run's tasks as lamps, in plan order.
export function stripOf(run: Pick<RunSummary, 'task_statuses'>): LampState[] {
  return run.task_statuses.map((t) => taskLook(t).lamp)
}
