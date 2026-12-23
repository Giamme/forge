// A run as the run panels word it: its title, age and tag.
import { repoName, repoOf, working, type RunSummary } from './forge'
import { allDone, asksForChanges, countTasks, runState, runWaitingWord, type RunState } from './status'
import { ago, span } from './time'

// runTitle is what a run is called: its goal, or its id when it has none.
export function runTitle(run: Pick<RunSummary, 'goal' | 'run_id' | 'key'>): string {
  return run.goal?.trim() || run.run_id || run.key
}

// runAge: how long a working run has worked, or how long ago another last changed.
export function runAge(run: Pick<RunSummary, 'created' | 'updated'>, working: boolean, now: number): string {
  if (working && run.created) return span(now / 1000 - run.created)
  return run.updated ? ago(now - run.updated * 1000) : ''
}

// tookOf is how long a run took, or has worked so far, in seconds; now is in epoch seconds.
export function tookOf(run: RunSummary, now: number): number | null {
  if (!run.created) return null
  return Math.max(0, (working(run) ? now : (run.updated ?? run.created)) - run.created)
}

// The tag a run's row carries: what it waits for, or how it ended.
export function runTag(run: RunSummary): { text: string; alert: boolean } | null {
  const waiting = runWaitingWord(run)
  if (waiting) return { text: waiting, alert: true }
  const state = runState(run)
  if (run.approval) return run.approval === 'waiting' ? { text: 'Plan waiting', alert: true } : { text: 'No plan', alert: true }
  if (state === 'running') return null
  if (!allDone(run)) return { text: `${countTasks(run).done} of ${countTasks(run).total}`, alert: false }
  if (run.verification_status === 'FAIL') return { text: 'Checks fail', alert: true }
  if (asksForChanges(run)) return { text: 'Review asks changes', alert: true }
  if (run.landed) return { text: run.landed.branch ? `In ${run.landed.branch}` : 'Taken in', alert: false }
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
  const hay = `${runTitle(run)} ${repoName(repoOf(run))} ${run.repo_branch ?? ''} ${run.run_id ?? ''} ${run.key}`.toLowerCase()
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
