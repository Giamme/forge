// The one move from today's shell to this one (Z24, contract 5), made once, at the first launch that
// finds today's settings. Today's shell kept a layout's shape as the user left it under layout.<id>,
// listed the layouts whose shape was not their own any more under layouts.changed, and named the
// layout shown under layout.current. Here:
//   - a built-in layout the user changed becomes a workspace named after it;
//   - a saved layout already is a workspace (the same file); the shape the user left it in becomes the
//     workspace's arrangement as left, marked Customized, so Reset still brings back the saved one;
//   - rail.labels becomes bar.labels;
//   - the old settings are kept, all of them, under layouts.v1 until the next release, then forgotten.
// planV1 only says what to do, from the settings as they are; the store does it. Run again, it finds
// none of today's settings and does nothing.
import { BAR_LABELS_KEY } from './bar-views'
import { LAYOUT_BY_ID } from './layouts'
import { isUserLayout, uniqueName } from './saved-layouts'

export const V1_KEY = 'layouts.v1'
export const MOVED_KEY = 'shell.moved' // what the move made, for the "What moved" sheet (Z29)

const CURRENT = 'layout.current'
const CHANGED = 'layouts.changed'
const LOCKED = 'layouts.locked' // today: one switch; here: one per page
const PLACES = 'layouts.places' // today: by layout; here: by page
const BY_PROJECT = 'layouts.byProject'
const RAIL_LABELS = 'rail.labels'
const PAGES_CHANGED = 'pages.changed'
const SHAPE = /^layout\.([a-z0-9-]+)$/

// MovedLayout is a layout of today's and where it is now.
export interface MovedLayout {
  from: string // the layout's name today
  name: string // the workspace's
  address: string
}

export interface Moved {
  at: number // when, in seconds
  layouts: MovedLayout[]
  seen?: true // the sheet was shown
}

export interface V1Plan {
  workspaces: { id: string; name: string; arrangement: Record<string, unknown>; panels: number }[] // to keep as the user's
  set: [string, unknown][] // settings to set, in order (undefined forgets one); layouts.v1 first
  moved: Moved
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// workspaceIdOf is the workspace a changed built-in layout becomes: always the same one, so two
// windows making the move at once make one workspace.
export function workspaceIdOf(layout: string): string {
  return `u-was${layout.replace(/[^a-z0-9]/g, '')}`.slice(0, 34)
}

// isOld says whether a setting is one of today's shell's.
function isOld(key: string): boolean {
  return key === CURRENT || key === CHANGED || key === BY_PROJECT || key === RAIL_LABELS || SHAPE.test(key)
}

// planV1 is the move, from the settings (read, and the names of all of them) and the user's saved
// layouts; null when there is nothing to move.
export function planV1(read: (key: string) => unknown, keys: string[], saved: { id: string; name: string }[], now = Date.now()): V1Plan | null {
  if (read(V1_KEY) !== undefined) return null
  const old = keys.filter(isOld)
  const lockedOld = typeof read(LOCKED) === 'boolean'
  if (!old.length && !lockedOld) return null

  const changed = Array.isArray(read(CHANGED)) ? (read(CHANGED) as unknown[]).filter((id): id is string => typeof id === 'string') : []
  const shapes: Record<string, unknown> = {}
  for (const key of old) {
    const id = SHAPE.exec(key)?.[1]
    if (id && key !== CURRENT) shapes[id] = read(key)
  }
  const versionOf = (shape: Record<string, unknown>) => (typeof shape.forge_panels === 'number' && shape.forge_panels >= 1 ? shape.forge_panels : 1)

  const workspaces: V1Plan['workspaces'] = []
  const layouts: MovedLayout[] = []
  const names = saved.map((l) => l.name)
  const marked: string[] = []
  const set: [string, unknown][] = []
  for (const id of changed) {
    const shape = shapes[id]
    if (!isObject(shape) || !isObject(shape.grid)) continue
    const builtIn = LAYOUT_BY_ID[id]
    if (builtIn) {
      const to = workspaceIdOf(id)
      const own = saved.find((l) => l.id === to)
      const name = own?.name ?? uniqueName(builtIn.name, names)
      if (!own) {
        names.push(name)
        workspaces.push({ id: to, name, arrangement: shape, panels: versionOf(shape) })
      }
      layouts.push({ from: builtIn.name, name, address: `#/workspaces/${to}` })
    } else if (isUserLayout(id)) {
      const own = saved.find((l) => l.id === id)
      if (!own) continue
      // The workspace as the user left it: the page's working arrangement (store.working).
      set.push([`page.workspace.${id}`, shape])
      marked.push(`workspace:${id}`)
    }
  }
  for (const l of saved) {
    if (!isUserLayout(l.id) || layouts.some((m) => m.address === `#/workspaces/${l.id}`)) continue
    layouts.push({ from: l.name, name: l.name, address: `#/workspaces/${l.id}` })
  }

  // Today's places are by layout; a page's are by page. Those of a layout go with the rest.
  const places = read(PLACES)
  const oldPlaces: Record<string, unknown> = {}
  const keptPlaces: Record<string, unknown> = {}
  if (isObject(places)) {
    for (const [key, value] of Object.entries(places)) {
      if (LAYOUT_BY_ID[key] || isUserLayout(key)) oldPlaces[key] = value
      else keptPlaces[key] = value
    }
  }

  const v1 = {
    at: Math.floor(now / 1000),
    current: read(CURRENT),
    changed,
    shapes,
    places: oldPlaces,
    locked: lockedOld ? read(LOCKED) : undefined,
    byProject: read(BY_PROJECT),
    railLabels: read(RAIL_LABELS),
  }
  const out: [string, unknown][] = [[V1_KEY, v1], ...set]
  if (marked.length) {
    const before = read(PAGES_CHANGED)
    const list = Array.isArray(before) ? before.filter((k): k is string => typeof k === 'string') : []
    out.push([PAGES_CHANGED, [...list, ...marked.filter((k) => !list.includes(k))]])
  }
  if (typeof read(RAIL_LABELS) === 'boolean' && read(BAR_LABELS_KEY) === undefined) out.push([BAR_LABELS_KEY, read(RAIL_LABELS)])
  if (Object.keys(oldPlaces).length) out.push([PLACES, Object.keys(keptPlaces).length ? keptPlaces : undefined])
  if (lockedOld) out.push([LOCKED, undefined])
  for (const key of old) out.push([key, undefined])
  const moved: Moved = { at: v1.at, layouts }
  out.push([MOVED_KEY, moved])
  return { workspaces, set: out, moved }
}
