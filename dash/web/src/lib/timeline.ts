// A run on the clock, as the flat Run map draws its execution: a lane for each task with a bar for each step
// it took, then one for the run's verification and one for its final review. A dwarf's work says nothing of
// how it went, its review does: a bar of work is plain and a review has the lamp of its verdict.
import type { LampState } from '@/components/forge/states'
import { cutOff, type Execution, type RunDetail, type Task } from './forge'
import { reviewLook, verdictLook } from './status'
import { duration } from './time'
import { stepEnd, stepVerdict } from './transcript'

export type BarKind = 'work' | 'passed' | 'failed' | 'stopped' | 'now'

export interface Bar {
  id: string
  kind: BarKind
  start: number // epoch seconds
  end: number
  words: string // what it is: "try 2, review by sol:high, asks for changes"
}

export interface Lane {
  id: string
  name: string
  task: Task | null // null: the run's own
  bars: Bar[]
  ready: number | null // when the task could start (all it waits on had merged), if it started later
}

export interface Span {
  start: number
  end: number
}

const ROLE: Record<string, string> = { dwarf: 'work', solo: 'work', qa: 'review' }

// The kind of a review's bar, by its lamp.
const KIND: Partial<Record<LampState, BarKind>> = { green: 'passed', 'hollow-green': 'passed', red: 'failed', 'hollow-amber': 'stopped', amber: 'now' }

function kindOf(step: Execution, task: Task | null): BarKind {
  if (step.state === 'running') return 'now'
  if (step.timed_out) return 'failed'
  if (cutOff(step) || step.infra_class) return 'stopped'
  const verdict = stepVerdict(step, task)
  if (verdict) return KIND[verdictLook(verdict).lamp] ?? 'work'
  return step.exit_code ? 'failed' : 'work'
}

// barOf is a step cut at `at`: a replay shows what had happened by then, and what ran then as at work. said is how it
// ended.
function barOf(step: Pick<Execution, 'id' | 'started' | 'ended' | 'duration_s'>, kind: BarKind, words: string, said: string, now: number, at: number | null): Bar[] {
  if (step.started === null) return []
  const end = step.ended ?? (kind === 'now' ? now : step.started + (step.duration_s ?? 0))
  if (at !== null && step.started > at) return []
  const cut = at !== null && end > at
  return [{ id: step.id, kind: cut ? 'now' : kind, start: step.started, end: cut ? at : Math.max(step.started, end), words: [words, cut ? 'at work' : said].filter(Boolean).join(', ') }]
}

function taskLane(task: Task, run: RunDetail, now: number, at: number | null): Lane {
  const steps = task.executions.filter((step) => !step.shadow && step.role in ROLE).sort((a, b) => (a.started ?? 0) - (b.started ?? 0))
  const bars = steps.flatMap((step) =>
    barOf(
      step,
      kindOf(step, task),
      [step.attempt ? `try ${step.attempt}` : null, `${ROLE[step.role]}${step.model?.spec ? ` by ${step.model.spec}` : ''}`].filter(Boolean).join(', '),
      stepEnd(step, task),
      now,
      at,
    ),
  )
  const merged = task.deps.map((dep) => run.tasks.find((t) => t.id === dep)?.merged_at ?? null)
  const could = merged.length ? (merged.every((t) => t !== null) ? Math.max(...(merged as number[])) : null) : run.timeline.started
  const ready = could !== null && bars.length && bars[0].start > could ? could : null
  return { id: task.id, name: task.id, task, bars, ready }
}

// lanesOf is the run's lanes at now, or as they were at `at`: the tasks by when they started, those that have
// not in the plan's order, then the run's verification and its final reviews if it had any.
export function lanesOf(run: RunDetail, now: number, at: number | null = null): Lane[] {
  const begun = (task: Task) => Math.min(...task.executions.flatMap((step) => step.started ?? []), Infinity)
  const tasks = [...run.tasks].sort((a, b) => {
    const [x, y] = [begun(a), begun(b)]
    return x === y ? 0 : x - y
  })
  const lanes = tasks.map((task) => taskLane(task, run, now, at))
  const checks = run.timeline.verifications.flatMap((step) => {
    const kind = kindOf(step, null)
    return barOf(step, kind === 'work' ? 'passed' : kind, 'verification', kind === 'work' ? 'passed' : kind === 'failed' ? 'failed' : stepEnd(step), now, at)
  })
  if (checks.length) lanes.push({ id: ' verification', name: 'Verification', task: null, bars: checks, ready: null })
  const reviews = run.final_reviews.flatMap((review) => {
    const { lamp, word } = reviewLook(review)
    return barOf({ id: review.name, started: review.started, ended: review.ended, duration_s: review.duration_s }, KIND[lamp] ?? 'work', `final review${review.spec ? ` by ${review.spec}` : ''}`, word, now, at)
  })
  if (reviews.length) lanes.push({ id: ' review', name: 'Final review', task: null, bars: reviews, ready: null })
  return lanes
}

// spanOf is from the first bar to the end of the last; null before anything started.
export function spanOf(lanes: readonly Lane[]): Span | null {
  const bars = lanes.flatMap((lane) => lane.bars)
  if (!bars.length) return null
  return { start: Math.min(...bars.map((bar) => bar.start)), end: Math.max(...bars.map((bar) => bar.end)) }
}

const M = 60
const H = 3600
const D = 86400
const STEPS = [1, 2, 5, 10, 15, 30, M, 2 * M, 5 * M, 10 * M, 15 * M, 30 * M, H, 2 * H, 3 * H, 6 * H, 12 * H, D, 2 * D, 7 * D, 14 * D, 30 * D]

// ticksOf is the round times in a run of `seconds`, at most `most` of them after 0.
export function ticksOf(seconds: number, most = 8): number[] {
  const step = STEPS.find((s) => seconds / s <= most) ?? STEPS[STEPS.length - 1] * Math.ceil(seconds / most / STEPS[STEPS.length - 1])
  return Array.from({ length: Math.floor(seconds / step) + 1 }, (_, i) => i * step)
}

// tickWords: 0, 30s, 10m, 1h, 1h30m, 2d.
export function tickWords(seconds: number): string {
  if (seconds === 0) return '0'
  if (seconds < M) return `${seconds}s`
  if (seconds < H) return seconds % M ? duration(seconds) : `${seconds / M}m`
  if (seconds < D) return seconds % H ? duration(seconds) : `${seconds / H}h`
  return seconds % D ? duration(seconds) : `${seconds / D}d`
}

// laneWords says a lane for who does not see it: its bars in order.
export function laneWords(lane: Lane): string {
  return lane.bars.map((bar) => `${bar.words}, ${duration(bar.end - bar.start)}`).join('; ')
}
