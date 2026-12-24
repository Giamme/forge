// Models (H2, #341): how each model did as an implementer and as a reviewer. The facts are forge-ui's
// (GET /api/models, and /api/models/reviewers for how the work a reviewer passed held up), and so is the
// counting: forge-ui's modelstats.js, loaded as it is (like the stage), so a rate here is forge-ui's to
// the last bit and one change to the counting reaches both pages.
import { useMemo } from 'react'
import { working } from './forge'
import { useForgeUI } from './forge-ui'
import { useRead, useRuns } from './live'
import { usePref } from './prefs'
import { arr, bool, nullable, num, obj, optional, unknown, type Infer, type Shape } from './shape'
import { useNow } from './time'

export const ModelFacts = obj('the model facts', {
  generated: optional(nullable(num)),
  runs: optional(nullable(num)),
  truncated: optional(bool),
  tasks: arr(unknown),
  reviews: arr(unknown),
  warnings: optional(arr(unknown)),
  recommended: optional(nullable(unknown)),
})
export type ModelFacts = Infer<typeof ModelFacts>

// `forge dataset reviewers --json`: read as it is by modelstats.js's heldUp.
export const ReviewerOutcomes = obj('the reviewer outcomes', {
  reviewers: optional(arr(unknown)),
  horizon_days: optional(nullable(num)),
  min_landed: optional(nullable(num)),
})
export type ReviewerOutcomes = Infer<typeof ReviewerOutcomes>

export type Difficulty = 'low' | 'medium' | 'high' | 'none'
export const DIFFICULTIES: Difficulty[] = ['low', 'medium', 'high', 'none']
export const DIFFICULTY_WORD: Record<Difficulty, string> = { low: 'Low', medium: 'Medium', high: 'High', none: 'Not set' }

export interface Interval {
  p: number | null
  lo: number | null
  hi: number | null
}

export interface ImplementerRow {
  alias: string
  tasks: number
  first: Interval & { k: number; n: number; censored: number; reasons: Record<string, number> }
  attempts: { pass: number; fail: number; censored: number; total: number }
  retries: number
  escalationsAway: number
  timeouts: number
  timeoutKinds: { implementer: number; reviewer: number; forge: number }
  gateAccepts: number
  humanAccepts: number
  small: boolean
  medianModelS: number | null
  medianDurationS: number | null
  tokens: { input: number; cached: number; output: number; attempts: number; coverage: number | null }
}

export type Severity = 'P0' | 'P1' | 'P2' | 'P3'

export interface ReviewerRow {
  alias: string
  reviews: { primary: number; shadow: number; final: number; total: number }
  verdicts: { PASS: number; FAIL: number; other: number }
  findings: { n: number } & Record<Severity | 'unlabelled' | 'plausible', number | null>
  findingTotals: Record<Severity | 'unlabelled' | 'plausible', number>
  agreement: Interval & { k: number; n: number; unknown: number }
  medianDurationS: number | null
  tokens: { input: number; cached: number; output: number; reviews: number; coverage: number | null }
}

export interface ModelFilter {
  project: string // a repository root, or '' for every project
  difficulty: '' | Difficulty
  kind: '' | 'plan' | 'solo'
  days: number // runs created in the last this many days; 0: any time
  exploratoryOnly: boolean
  minN: number
}

export interface Leaderboard {
  implementers: ImplementerRow[]
  reviewers: ReviewerRow[]
  byDifficulty: Record<Difficulty, ImplementerRow[]>
  totals: {
    runs: number
    tasks: number
    tasksRun: number
    attempts: number
    reviews: number
    allTasks: number
    allReviews: number
    first: Interval & { k: number; n: number; censored: number }
    truncated: boolean
  }
  caveats: string[]
  filter: ModelFilter
}

export interface ModelChoices {
  projects: { repo: string; name: string; tasks: number }[]
  difficulties: { value: Difficulty; label: string; tasks: number }[]
  explored: number
  aliases: string[]
}

export type HeldUp =
  | { state: 'unavailable' }
  | { state: 'none'; horizon: number | null }
  | { state: 'few'; need: number | null; n: number; k: number; reverted: number; rewritten: number; horizon: number | null }
  | { state: 'rate'; p: number; lo: number; hi: number; n: number; k: number; reverted: number; rewritten: number; horizon: number | null }

// What the app calls in forge-ui's modelstats.js (ui/forge_ui/static/modelstats.js documents each).
export interface ModelStats {
  DEFAULT_MIN_N: number
  wilson(k: number, n: number): Interval
  normFilter(filter: unknown): ModelFilter
  taskMatch(task: unknown, filter: ModelFilter, now: number): boolean
  options(data: unknown, runs?: unknown): ModelChoices
  leaderboard(data: unknown, filter: unknown, now: number, runs?: unknown): Leaderboard
  heldUp(report: unknown, alias: string): HeldUp
  recommendedLine(recommended: unknown, tier: string, rows: ImplementerRow[]): string | null
}

// useModelStats is forge-ui's counting, once it has loaded.
export function useModelStats(): { stats: ModelStats | null; failure: string | null } {
  const { module, failure } = useForgeUI<ModelStats>('modelstats')
  return { stats: module, failure }
}

// How the models did, and what became of what reviewers found: read again when a run is added, starts or ends.
function useOfRuns<T>(path: string, shape: Shape<T>) {
  const runs = useRuns().value?.runs
  return useRead(path, shape, runs && `${runs.length} ${runs.filter(working).length}`)
}

export const useModelFacts = () => useOfRuns('/api/models', ModelFacts)
export const useReviewerOutcomes = () => useOfRuns('/api/models/reviewers', ReviewerOutcomes)

// The filters the board offers: project, difficulty, period and exploratory picks. Kept in the settings,
// shared by the Models, Reviewers and Model panels.
export type SavedFilter = Pick<ModelFilter, 'project' | 'difficulty' | 'days' | 'exploratoryOnly'>
export const ANY_MODEL: SavedFilter = { project: '', difficulty: '', days: 0, exploratoryOnly: false }
export const PERIODS = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 0, label: 'All' },
]

function isSavedFilter(value: unknown): value is SavedFilter {
  const v = value as Partial<SavedFilter> | null
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof v.project === 'string' &&
    (v.difficulty === '' || DIFFICULTIES.includes(v.difficulty as Difficulty)) &&
    typeof v.days === 'number' &&
    v.days >= 0 &&
    typeof v.exploratoryOnly === 'boolean'
  )
}

export function useModelFilter() {
  return usePref('models.filter', ANY_MODEL, isSavedFilter)
}

function isAlias(value: unknown): value is string {
  return typeof value === 'string'
}

// The model picked in Models or Reviewers, which the Model panel shows: an alias ("sonnet").
export function usePickedModel() {
  return usePref('models.picked', '', isAlias)
}

export function filterOf(saved: SavedFilter, stats: ModelStats): ModelFilter {
  return stats.normFilter({ ...saved, kind: '', minN: stats.DEFAULT_MIN_N })
}

// useModelBoard counts what each model did with the filters of the Models panel: one count for every panel of
// the Models page. board is null until both the facts and forge-ui's counting are there.
export function useModelBoard() {
  const { stats, failure } = useModelStats()
  const [facts] = useModelFacts()
  const runs = useRuns()
  const [saved, setSaved] = useModelFilter()
  const now = useNow(3_600_000) / 1000
  const runList = runs.value?.runs
  const board = useMemo(() => {
    if (!stats || !facts.value) return null
    const filter = filterOf(saved, stats)
    return { stats, facts: facts.value, filter, now, choices: stats.options(facts.value, runList), lead: stats.leaderboard(facts.value, filter, now, runList) }
  }, [stats, facts.value, saved, now, runList])
  return { board, facts, failure, saved, setSaved }
}

interface Attempt {
  n?: unknown
  alias?: unknown
  spec?: unknown
  outcome?: unknown
}
interface Task {
  attempts?: unknown
  escalations?: unknown
}

const aliasOf = (a: Attempt): string | null =>
  typeof a.alias === 'string' && a.alias ? a.alias : typeof a.spec === 'string' && a.spec ? a.spec.split(':')[0] : null

// afterMisses is what came after this model's attempts that did not pass, in the tasks the filter
// counts: another attempt on the same model, or the task moved to another (forge's escalations, by the
// model they went to).
export function afterMisses(facts: ModelFacts, stats: ModelStats, filter: ModelFilter, now: number, alias: string) {
  let retried = 0
  const moved = new Map<string, number>()
  for (const raw of facts.tasks) {
    if (!raw || typeof raw !== 'object' || !stats.taskMatch(raw, filter, now)) continue
    const task = raw as Task
    const attempts = (Array.isArray(task.attempts) ? task.attempts : [])
      .filter((a): a is Attempt => !!a && typeof a === 'object')
      .sort((a, b) => (Number(a.n) || 0) - (Number(b.n) || 0))
    attempts.forEach((a, i) => {
      const next = attempts[i + 1]
      if (next && a.outcome !== 'pass' && aliasOf(a) === alias && aliasOf(next) === alias) retried++
    })
    for (const e of Array.isArray(task.escalations) ? task.escalations : []) {
      const from = e && typeof e === 'object' ? (e as { from?: unknown }).from : null
      const to = e && typeof e === 'object' ? (e as { to?: unknown }).to : null
      if (typeof from === 'string' && from.split(':')[0] === alias && typeof to === 'string' && to) moved.set(to, (moved.get(to) ?? 0) + 1)
    }
  }
  return { retried, moved: [...moved].map(([to, n]) => ({ to, n })).sort((a, b) => b.n - a.n || a.to.localeCompare(b.to)) }
}

// The efforts a model ran at, most used first ("high", "xhigh"), as an implementer, a reviewer or both:
// the rows count every effort together.
export function effortsOf(facts: ModelFacts, alias: string, as: 'implementer' | 'reviewer' | 'both' = 'both'): string[] {
  const seen = new Map<string, number>()
  const add = (spec: unknown) => {
    if (typeof spec !== 'string') return
    const [model, effort] = spec.split(':')
    if (model === alias && effort) seen.set(effort, (seen.get(effort) ?? 0) + 1)
  }
  if (as !== 'reviewer')
    for (const task of facts.tasks) for (const a of Array.isArray((task as Task)?.attempts) ? ((task as Task).attempts as Attempt[]) : []) add(a?.spec)
  if (as !== 'implementer') for (const review of facts.reviews) add((review as Attempt | null)?.spec)
  return [...seen].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([effort]) => effort)
}

export const pct = (p: number | null | undefined) => (p === null || p === undefined || !Number.isFinite(p) ? '—' : `${Math.round(p * 100)}%`)

// compact: 184k, 2.4M, as forge-ui's leaderboard writes token counts.
export function compact(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  const a = Math.abs(n)
  const f = (v: number, s: string) => `${Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10}${s}`
  if (a >= 999.5e6) return f(n / 1e9, 'G')
  if (a >= 999.5e3) return f(n / 1e6, 'M')
  if (a >= 1e3) return f(n / 1e3, 'k')
  return String(Math.round(n))
}
