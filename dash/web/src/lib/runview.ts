// A run as the run panels word it: its title, age and tag.
import { reposText, working, type RunSummary } from './forge'
import { allDone, countTasks, goesOn, judged, notIn, runState, runWaitingWord, type RunState } from './status'
import { ago, duration } from './time'
import { shared } from './words'

// runTitle is what a run is called: its goal, or its id when it has none.
export function runTitle(run: Pick<RunSummary, 'goal' | 'run_id' | 'key'>): string {
  return run.goal?.trim() || run.run_id || run.key
}

// tookOf is how long forge has worked on a run, or worked on it so far, in seconds; now is in epoch seconds. The hours
// its plan waited for a yes, or the run stood still, are not work: only of a run in a terminal they are not known.
export function tookOf(run: Pick<RunSummary, 'approval' | 'created' | 'updated' | 'worked' | 'at_work' | 'counts' | 'verification_status'>, now: number): number | null {
  if (run.approval) return null // nothing ran yet
  const at = working(run) ? (run.at_work?.at ?? run.created) : null
  if (at) return (run.worked ?? 0) + Math.max(0, now - at)
  if (run.worked !== null && run.worked !== undefined) return run.worked
  return run.created ? Math.max(0, (run.updated ?? run.created) - run.created) : null
}

// runAge: how long a working run has worked, or how long ago another last changed.
export function runAge(run: Parameters<typeof tookOf>[0], working: boolean, now: number): string {
  const took = working ? tookOf(run, now / 1000) : null
  if (took !== null) return duration(took)
  return run.updated ? ago(now - run.updated * 1000) : ''
}

// takenIn says of a finished run whose work is in a branch of the user's which one that is, null of every other: one that
// went on after it was taken in has work that is not there.
export function takenIn(run: RunSummary): string | null {
  if (!run.landed || runState(run) !== 'finished') return null
  const branch = run.repos ? shared(run.repos.flatMap((repo) => (repo.changed ? [repo.landed?.branch] : []))) : run.landed.branch
  return branch ? `In ${branch}` : 'Taken in'
}

// The tag a run's row carries: what it waits for, or how it ended. A row that has the strip with its count beside the tag
// is counted: "3 of 4" would say again what stands there, and of a single task the lamp says all there is.
export function runTag(run: RunSummary, { counted = false }: { counted?: boolean } = {}): { text: string; alert: boolean } | null {
  const waiting = runWaitingWord(run)
  if (waiting) return { text: waiting, alert: true }
  const state = runState(run)
  if (run.approval) return run.approval === 'waiting' ? { text: 'Plan waiting', alert: true } : { text: 'No plan', alert: true }
  if (state === 'running') return null
  const { done, total } = countTasks(run)
  if (!allDone(run)) return counted || total === 1 ? null : { text: `${done} of ${total}`, alert: false }
  const taken = takenIn(run)
  if (taken) return { text: taken, alert: false }
  if (goesOn(run)) return { text: 'Goes on', alert: false }
  const out = notIn(run)
  if (out) return { text: out.word, alert: out.lamp === 'red' }
  if (run.verification_status === 'FAIL') return { text: 'Checks fail', alert: true }
  const review = judged(run)
  if (review === 'changes') return { text: 'Review failed', alert: true }
  if (review === 'unclear') return { text: 'No clear verdict', alert: false }
  if (run.final_review) return { text: run.final_review_outdated ? 'Review outdated' : 'Reviewed', alert: false }
  return null
}

export type Scope = 'active' | 'all'

const RANK: Record<RunState, number> = { running: 0, 'needs-you': 1, planned: 2, stopped: 3, failed: 3, finished: 3 }
const DAY = 86_400_000

// hasWords tells whether a run has every word of text in its goal, repository or id.
export function hasWords(run: RunSummary, text: string): boolean {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const branches = run.repos?.map((repo) => repo.branch) ?? [run.repo_branch]
  const hay = `${runTitle(run)} ${reposText(run)} ${branches.filter(Boolean).join(' ')} ${run.run_id ?? ''} ${run.key}`.toLowerCase()
  return words.every((word) => hay.includes(word))
}

// order puts the runs at work first, then those that wait on someone, then the rest, newest first.
export function orderRuns(runs: RunSummary[], scope: Scope, text: string, now: number): RunSummary[] {
  return runs
    .map((run) => ({ run, state: runState(run) }))
    .filter(({ run, state }) => scope === 'all' || RANK[state] < 3 || (run.updated ?? 0) * 1000 > now - DAY)
    .filter(({ run }) => hasWords(run, text))
    .sort((a, b) => RANK[a.state] - RANK[b.state] || (b.run.updated ?? 0) - (a.run.updated ?? 0))
    .map(({ run }) => run)
}
