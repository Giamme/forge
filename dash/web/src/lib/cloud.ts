// The run cloud's choices (E4, #320): forge-ui's five layouts of it (cloudmodel.js LAYOUTS and
// LAYOUT_INFO, which a test keeps in step) and its two shapes of a run; and the moved runs' positions the
// app keeps in its settings, trimmed so that they stay settings.
import type { CloudLayout, CloudShape } from '@/stage/load'

export type { CloudLayout, CloudShape } from '@/stage/load'

export const CLOUD_LAYOUTS: { value: CloudLayout; label: string; blurb: string }[] = [
  { value: 'helix', label: 'Helix', blurb: 'One spiral per project: oldest runs at the bottom, newest at the top.' },
  { value: 'sphere', label: 'Sphere', blurb: 'Runs spread evenly over a shell per project, oldest at the bottom pole.' },
  { value: 'galaxy', label: 'Galaxy', blurb: 'A flat spiral disc per project, newest at the centre.' },
  { value: 'timeline', label: 'Timeline', blurb: 'Left to right is when each run started; one lane per project.' },
  {
    value: 'constellation',
    label: 'Constellation',
    blurb: "Runs pulled together by project and by the models they share; lines join each project's nearest runs.",
  },
]

export const CLOUD_SHAPES: { value: CloudShape; label: string }[] = [
  { value: 'blocks', label: 'Blocks' },
  { value: 'orbs', label: 'Orbs' },
]

export function isCloudLayout(value: unknown): value is CloudLayout {
  return CLOUD_LAYOUTS.some((l) => l.value === value)
}

export function isCloudShape(value: unknown): value is CloudShape {
  return value === 'blocks' || value === 'orbs'
}

// Positions are cloud3d.js's store: per layout, each moved run's [x, y, z, when it was moved].
export interface Positions {
  layouts: Record<string, Record<string, number[]>>
}

export function isPositions(value: unknown): value is Positions | null {
  if (value === null) return true
  const layouts = (value as Partial<Positions> | undefined)?.layouts
  return typeof layouts === 'object' && layouts !== null && !Array.isArray(layouts)
}

export const KEPT_PER_LAYOUT = 400 // moved runs kept in the settings, per layout: the newest moves

// trimPositions keeps the newest `cap` moves of each layout, or null for anything else.
export function trimPositions(value: unknown, cap = KEPT_PER_LAYOUT): Positions | null {
  if (!isPositions(value) || value === null) return null
  const layouts: Positions['layouts'] = {}
  for (const [name, entries] of Object.entries(value.layouts)) {
    if (typeof entries !== 'object' || entries === null) continue
    const moves = Object.entries(entries).filter(([, at]) => Array.isArray(at) && at.length >= 3 && at.slice(0, 3).every((v) => typeof v === 'number' && Number.isFinite(v)))
    if (!moves.length) continue
    moves.sort((a, b) => (b[1][3] ?? 0) - (a[1][3] ?? 0))
    layouts[name] = Object.fromEntries(moves.slice(0, cap))
  }
  return { layouts }
}

// movedCount is how many runs of a layout the user moved.
export function movedCount(positions: Positions | null, layout: CloudLayout): number {
  return Object.keys(positions?.layouts[layout] ?? {}).length
}
