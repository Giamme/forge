// The run filters of Every run (board 13): by state, repository, kind, model, age and final review.
// A run that does not match fades and stays where it is, as in forge-ui. Filters are kept per layout.
import { repoName, repoOf, type RunSummary } from './forge'
import { dayKey, endingOf } from './results'
import { runState, type RunState } from './status'

export type Age = 'today' | '7d' | '30d' | 'all'
export type Review = 'any' | 'pass' | 'fail' | 'none'
export type Kind = 'any' | 'plan' | 'solo'

export interface RunFilter {
  hiddenStates: RunState[] // states left out: a state forge adds later is shown
  hiddenRepos: string[] // repository names left out
  kind: Kind
  model: string | null // a model the run used: a spec ("sonnet:high"), or an alias for every effort ("sonnet")
  age: Age // started within
  review: Review // the final review's verdict
  ended?: string | null // ended on this day (2026-12-14), as a chart's column opens
}

export const NO_FILTER: RunFilter = { hiddenStates: [], hiddenRepos: [], kind: 'any', model: null, age: 'all', review: 'any', ended: null }

const AGES: Record<Age, number> = { today: 0, '7d': 7, '30d': 30, all: Infinity }

export function isRunFilter(value: unknown): value is RunFilter {
  const v = value as Partial<RunFilter> | null
  return (
    typeof v === 'object' &&
    v !== null &&
    Array.isArray(v.hiddenStates) &&
    Array.isArray(v.hiddenRepos) &&
    ['any', 'plan', 'solo'].includes(v.kind as string) &&
    (v.model === null || typeof v.model === 'string') &&
    ['today', '7d', '30d', 'all'].includes(v.age as string) &&
    ['any', 'pass', 'fail', 'none'].includes(v.review as string) &&
    (v.ended === undefined || v.ended === null || isDay(v.ended))
  )
}

export function isDay(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

export function filtering(filter: RunFilter): boolean {
  return (
    filter.hiddenStates.length > 0 ||
    filter.hiddenRepos.length > 0 ||
    filter.kind !== 'any' ||
    filter.model !== null ||
    filter.age !== 'all' ||
    filter.review !== 'any' ||
    !!filter.ended
  )
}

function startOfDay(now: number): number {
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  return day.getTime()
}

// matches says whether run passes filter at time now (ms).
export function matches(run: RunSummary, filter: RunFilter, now: number): boolean {
  if (filter.hiddenStates.includes(runState(run))) return false
  if (filter.hiddenRepos.includes(repoName(repoOf(run)))) return false
  if (filter.kind !== 'any' && run.kind !== filter.kind) return false
  if (filter.model !== null && !run.models.some((spec) => usesModel(spec, filter.model as string))) return false
  if (filter.age !== 'all') {
    const since = filter.age === 'today' ? startOfDay(now) : now - AGES[filter.age] * 86_400_000
    if (!run.created || run.created * 1000 < since) return false
  }
  if (filter.ended && (!endingOf(run) || !run.updated || dayKey(run.updated * 1000) !== filter.ended)) return false
  if (filter.review !== 'any') {
    const verdict = run.final_review
    if (filter.review === 'none' ? verdict !== null : verdict?.toUpperCase() !== filter.review.toUpperCase()) return false
  }
  return true
}

// usesModel says whether spec is model: the same spec, or any effort of an alias.
export function usesModel(spec: string, model: string): boolean {
  return spec === model || (!model.includes(':') && spec.split(':')[0] === model)
}

// filterKey is the setting that keeps the filters of a page (its arrangement's key; Home before the
// workbench shows one). A setting's name takes a-z, digits, dot, dash and underscore only.
export function filterKey(page: string): string {
  const safe = (page || 'home').toLowerCase().replace(/[^a-z0-9._-]/g, '.').slice(0, 52)
  return `runs.filter.${safe}`
}
