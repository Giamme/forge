// How the runs table puts its runs under headings: by repository, by state, by the day a run last changed,
// or not at all.
import { repoName, repoOf, type RunSummary } from './forge'
import { dayKey } from './results'
import { runState, type RunState } from './status'
import { dated } from './time'

export const RUN_GROUPS = ['repo', 'state', 'day', 'none'] as const
export type RunGroup = (typeof RUN_GROUPS)[number]

export const isRunGroup = (value: unknown): value is RunGroup => RUN_GROUPS.includes(value as RunGroup)

// STATE_ORDER: what is at work or waits for you first, then how the others ended.
export const STATE_ORDER: readonly RunState[] = ['running', 'needs-you', 'planned', 'failed', 'stopped', 'finished']

export function groupOf(run: RunSummary, by: RunGroup): string {
  if (by === 'state') return runState(run)
  if (by === 'day') return run.updated ? dayKey(run.updated * 1000) : ''
  return by === 'repo' ? repoName(repoOf(run)) : ''
}

// groupOrder is the headings' order where it is not the order the runs come in: the states by STATE_ORDER,
// the days newest first, a run with no day last.
export function groupOrder(runs: readonly RunSummary[], by: RunGroup): readonly string[] | undefined {
  if (by === 'state') return STATE_ORDER
  if (by !== 'day') return undefined
  return [...new Set(runs.map((run) => groupOf(run, 'day')))].sort((a, b) => b.localeCompare(a))
}

const DAY = dated({ weekday: 'long', day: 'numeric', month: 'long' })
const FAR_DAY = dated({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

// dayWords is a day as a heading: Today, Yesterday, or its name and date.
export function dayWords(key: string, now: number): string {
  if (!key) return 'No date'
  const [year, month, day] = key.split('-').map(Number)
  const at = new Date(year, month - 1, day)
  const today = new Date(now)
  if (key === dayKey(now)) return 'Today'
  if (key === dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1).getTime())) return 'Yesterday'
  return (at.getFullYear() === today.getFullYear() ? DAY : FAR_DAY)(at.getTime())
}
