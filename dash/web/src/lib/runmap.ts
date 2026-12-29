// The Run map's view (#319): what forge-ui's stage draws (its layers), how it sizes and colours the blocks
// and which marks it lays over the plate, in forge-ui's words (app.js, the View menu), kept in the app's
// settings; and the part of forge-ui's run model (runmodel.js) the replay and the critical path read.
import * as code from '@forge-ui-static/runmodel.js'
import type { StageLayers, StageOverlay } from '@/stage/load'
import type { RunDetail } from './forge'

export const LAYERS_KEY = 'runmap.layers'
export const OVERLAY_KEY = 'runmap.overlay'
export const SPEED_KEY = 'runmap.speed'

export const LAYERS: { id: keyof StageLayers; label: string; hint: string }[] = [
  { id: 'cables', label: 'Cables', hint: 'The cables from each task to the tasks that wait on it' },
  { id: 'beads', label: 'Flow', hint: 'Beads flowing down the cables into running tasks' },
  { id: 'lamps', label: 'Lamps', hint: 'The lamps on each block: one for each try' },
  { id: 'roof', label: 'Roof text', hint: 'Task id, title, models and finding counts on each roof' },
  { id: 'labels', label: 'Readouts', hint: 'The status line on the front of each block' },
  { id: 'beacons', label: 'Findings', hint: 'A mark over the block per review finding, shaped by its severity' },
  { id: 'finish', label: 'Finish line', hint: 'Integration, verification and the final review' },
  { id: 'districts', label: 'Districts', hint: 'The wave and repository names on the plate' },
  { id: 'halos', label: 'Halos', hint: 'The glow under running and chosen blocks' },
  { id: 'route', label: 'Route', hint: 'A chosen task keeps its route lit: what it waits on and what waits on it' },
]

export const MARKS: { id: 'critical' | 'arcs' | 'ghosts'; label: string; hint: string }[] = [
  { id: 'critical', label: 'Critical path', hint: 'The chain of dependencies that bounded the wall time' },
  { id: 'arcs', label: 'Review marks', hint: 'Where a second review came to another verdict' },
  { id: 'ghosts', label: 'Projected', hint: "Where the tasks that have not started would run, by forge-schedule's rules" },
]

export const HEIGHTS: { value: StageOverlay['height']; label: string }[] = [
  { value: 'none', label: 'Difficulty' },
  { value: 'duration', label: 'Duration' },
  { value: 'tokens', label: 'Tokens' },
  { value: 'attempts', label: 'Tries' },
]

export const COLOURS: { value: StageOverlay['color']; label: string }[] = [
  { value: 'status', label: 'Status' },
  { value: 'model', label: 'Model' },
  { value: 'duration', label: 'Duration' },
  { value: 'tokens', label: 'Tokens' },
]

// forge-ui's own starting view (scene3d.js): every layer on, the critical path off.
export const DEFAULT_LAYERS: StageLayers = Object.fromEntries(LAYERS.map((l) => [l.id, true])) as unknown as StageLayers
export const DEFAULT_OVERLAY: StageOverlay = { height: 'none', color: 'status', critical: false, arcs: true, ghosts: true }

export const SPEEDS = [10, 60, 600] as const
export type Speed = (typeof SPEEDS)[number]

export function isLayers(value: unknown): value is StageLayers {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const v = value as Record<string, unknown>
  return LAYERS.every((l) => typeof v[l.id] === 'boolean')
}

export function isOverlay(value: unknown): value is StageOverlay {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const v = value as Record<string, unknown>
  return (
    HEIGHTS.some((h) => h.value === v.height) &&
    COLOURS.some((c) => c.value === v.color) &&
    MARKS.every((m) => typeof v[m.id] === 'boolean')
  )
}

export function isSpeed(value: unknown): value is Speed {
  return SPEEDS.includes(value as Speed)
}

// speedFor is the speed of a replay until one is picked: the fastest that leaves the run some seconds to be watched.
export function speedFor(seconds: number): Speed {
  return SPEEDS.findLast((speed) => seconds / speed >= 12) ?? SPEEDS[0]
}

// changed counts what differs from forge-ui's starting view, for the View key's badge.
export function changed(layers: StageLayers, overlay: StageOverlay): number {
  let n = 0
  for (const l of LAYERS) if (layers[l.id] !== DEFAULT_LAYERS[l.id]) n++
  for (const key of ['height', 'color', 'critical', 'arcs', 'ghosts'] as const) if (overlay[key] !== DEFAULT_OVERLAY[key]) n++
  return n
}

// A run's clock, from its first start to its last end. It runs as time does while anything ran, and passes over a long
// stretch in which nothing did (a night, the hours until a usage limit lifted), so that the work can be seen.
export interface RunClock {
  start: number // epoch seconds
  end: number
  total: number // how many seconds it counts between them
  fold: number // how many it counts for each of these stretches
  folds: { from: number; to: number }[]
  at(time: number): number // where a moment is on it, in its seconds since the start
  time(at: number): number // the moment there
  // The moments a scale names: one every `step` seconds, and the first after each fold. It says none twice, by `words`,
  // which gets the seconds since the start.
  ticks(step: number, until: number, words?: (seconds: number) => string): number[]
}

// What the app calls of forge-ui's run model (runmodel.js).
export interface RunModel {
  // null before the run starts
  runClock(run: RunDetail, options?: { now?: number | null }): RunClock | null
  // each task's status at time t, and the finish line's
  stateAt(run: RunDetail, t: number): { t: number; tasks: Record<string, { status: string; role: string | null }> }
  // the chain that bounded the wall time (mode exec), or before anything ran the heaviest chain by difficulty (mode plan)
  criticalPath(run: RunDetail, options?: { now?: number | null }): { mode: 'exec' | 'plan'; ids: string[]; waits: { from: string; to: string; seconds: number }[] }
  fmtDur(seconds: number): string
}

// It comes with the code of the panels that show a run, so that nothing is missing when they are first drawn. How the app
// takes it from there: forge-ui.ts.
window.ForgeRunModel ??= code.default
export const runModel = window.ForgeRunModel as RunModel

// The run as it was at time t, for the views drawn by the app: each task's status then. What an agent does
// now, or why a task waits now, is no part of it.
export function runAt(model: RunModel, run: RunDetail, t: number): RunDetail {
  const state = model.stateAt(run, t)
  return { ...run, tasks: run.tasks.map((task) => ({ ...task, status: state.tasks[task.id]?.status ?? task.status, now: null, waiting: null })) }
}
