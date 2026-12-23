// Terminals views (Z21, contract 6): the Terminals page's tabs, "Scratch", "Deploys", each a page
// arrangement of its own (page.terminals.<id>) whose tiles keep their launch records. The list is the
// setting terminals.views, in tab order; a view that follows a run says which (Z22).
import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from 'dockview-react'
import type { IconName } from '@/components/icons'
import { TERMINALS_VIEW } from './pages'

export const VIEWS_KEY = 'terminals.views'

export interface TerminalViewDef {
  id: string // in the address: #/terminals/<id>
  name: string
  follows?: string // a run's key: its tasks at work join the view as tiles (Z22)
  seen?: string[] // the run's tasks that joined the view once: a tile closed by the user stays closed
  hideEnded?: boolean // the tiles of tasks no longer at work are hidden
  hidden?: string[] // the tasks whose tiles that took out: they come back without it, or once at work again
}

export const DEFAULT_VIEWS: readonly TerminalViewDef[] = [{ id: TERMINALS_VIEW, name: 'Scratch' }]

const VIEW_ID = /^[a-z0-9][a-z0-9-]{0,39}$/
export const MAX_VIEW_NAME = 40

const areTasks = (value: unknown) => value === undefined || (Array.isArray(value) && value.every((task) => typeof task === 'string'))

function isView(value: unknown): value is TerminalViewDef {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    typeof v.id === 'string' &&
    VIEW_ID.test(v.id) &&
    typeof v.name === 'string' &&
    !!v.name.trim() &&
    (v.follows === undefined || typeof v.follows === 'string') &&
    areTasks(v.seen) &&
    (v.hideEnded === undefined || typeof v.hideEnded === 'boolean') &&
    areTasks(v.hidden)
  )
}

// viewsOf is the views a setting keeps: the default one when it keeps none (or none that reads).
export function viewsOf(value: unknown): TerminalViewDef[] {
  const views = Array.isArray(value) ? value.filter(isView) : []
  const seen = new Set<string>()
  const unique = views.filter((view) => !seen.has(view.id) && seen.add(view.id))
  return unique.length ? unique : [...DEFAULT_VIEWS]
}

// viewId makes an id for a new view from its name, one no view has.
export function viewId(name: string, views: readonly TerminalViewDef[]): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-/, '')
      .slice(0, 32)
      .replace(/-$/, '') || 'view' // the dash a cut may end on too
  const taken = new Set(views.map((view) => view.id))
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`
}

// viewNameProblem says what is wrong with a view's name, or null.
export function viewNameProblem(name: string, views: readonly TerminalViewDef[], except?: string): string | null {
  const clean = name.trim()
  if (!clean) return 'A view needs a name.'
  if (clean.length > MAX_VIEW_NAME) return `A view's name is ${MAX_VIEW_NAME} characters at most.`
  if (views.some((view) => view.id !== except && view.name.trim().toLowerCase() === clean.toLowerCase())) return 'Another view has that name.'
  return null
}

// shortened is a name of so many characters at most, cut after a whole word.
function shortened(name: string, longest: number): string {
  if (name.length <= longest) return name
  const word = name.lastIndexOf(' ', longest - 1)
  return `${name.slice(0, word > longest / 2 ? word : longest - 1).replace(/[\s.,:;–-]+$/, '')}…`
}

// freeName is name, with an end that ends tells for each try (none at first, then " 2", " 3"...) until no
// view has it. A long name is cut to make room for its end, which stays whole: were the end cut, every try
// would be the same name.
export function freeName(name: string, views: readonly TerminalViewDef[], ends: (n: number) => string = (n) => (n === 1 ? '' : ` ${n}`)): string {
  const taken = new Set(views.map((view) => view.name.trim().toLowerCase()))
  for (let n = 1; ; n++) {
    const end = ends(n)
    const next = `${shortened(name.trim(), MAX_VIEW_NAME - end.length)}${end}`
    if (!taken.has(next.toLowerCase())) return next
  }
}

// copyName is the name a duplicate of a view takes.
export function copyName(name: string, views: readonly TerminalViewDef[]): string {
  return freeName(name, views, (n) => (n === 1 ? ' copy' : ` copy ${n}`))
}

// ---- presets: the six tilings a view can be put in at once

export type PresetId = 'one' | 'columns' | 'rows' | 'grid' | 'main' | 'three'

export interface Preset {
  id: PresetId
  label: string
  icon: IconName
  slots: number
}

export const PRESETS: readonly Preset[] = [
  { id: 'one', label: 'One tile', icon: 'tile-1', slots: 1 },
  { id: 'columns', label: 'Two columns', icon: 'tile-cols', slots: 2 },
  { id: 'rows', label: 'Two rows', icon: 'tile-rows', slots: 2 },
  { id: 'grid', label: 'Two by two', icon: 'tile-4', slots: 4 },
  { id: 'main', label: 'One large, two stacked', icon: 'tile-main', slots: 3 },
  { id: 'three', label: 'Three columns', icon: 'tile-3cols', slots: 3 },
]

export const PRESET_BY_ID = Object.fromEntries(PRESETS.map((p) => [p.id, p])) as Record<PresetId, Preset>

// slotsOf puts n panels, in order, in a preset's slots: as many slots as there are panels, at most the
// preset's, each holding a run of panels in order (the extra ones as tabs).
export function slotsOf(n: number, slots: number): number[] {
  const k = Math.max(1, Math.min(slots, n))
  return Array.from({ length: n }, (_, i) => Math.floor((i * k) / n))
}

// A slot's place: beside which slot it splits off, and which way. Slot 0 is where the tiling starts.
const SPLITS: Record<PresetId, [number, 'right' | 'bottom'][]> = {
  one: [],
  columns: [[0, 'right']],
  rows: [[0, 'bottom']],
  grid: [
    [0, 'right'],
    [0, 'bottom'],
    [1, 'bottom'],
  ],
  main: [
    [0, 'right'],
    [1, 'bottom'],
  ],
  three: [
    [0, 'right'],
    [1, 'right'],
  ],
}

// gridOrder is the main area's groups in reading order: by row from the top, then from the left, as the
// grid's tree lays them out (each branch splits its room along its own direction, the next across).
export function gridOrder(api: DockviewApi): DockviewGroupPanel[] {
  const { grid } = api.toJSON()
  const found: { id: string; x: number; y: number }[] = []
  const visit = (node: unknown, across: boolean, x: number, y: number) => {
    if (!node || typeof node !== 'object') return
    const n = node as { type?: string; data?: unknown }
    if (n.type === 'leaf') {
      const id = (n.data as { id?: unknown } | undefined)?.id
      if (typeof id === 'string') found.push({ id, x, y })
      return
    }
    if (n.type !== 'branch' || !Array.isArray(n.data)) return
    let offset = 0
    for (const child of n.data as { size?: number }[]) {
      visit(child, !across, across ? x + offset : x, across ? y : y + offset)
      offset += typeof child.size === 'number' ? child.size : 0
    }
  }
  visit(grid.root, grid.orientation === 'HORIZONTAL', 0, 0)
  found.sort((a, b) => (Math.abs(a.y - b.y) > 2 ? a.y - b.y : a.x - b.x))
  return found.map(({ id }) => api.getGroup(id)).filter((g): g is DockviewGroupPanel => !!g && g.api.location.type === 'grid')
}

// gridPanels is the main area's panels in reading order: group by group, tab by tab.
export function gridPanels(api: DockviewApi): IDockviewPanel[] {
  return gridOrder(api).flatMap((group) => [...group.panels])
}

// tile lays the main area's panels out as a preset: all into the first one's group, then each slot
// split off the slot it says, then the rest of each slot's panels as its tabs; the columns or rows of
// a preset share the room evenly, the large tile of "one large" takes three fifths.
export function tile(api: DockviewApi, preset: PresetId): void {
  const panels = gridPanels(api)
  if (!panels.length) return
  const slotOf = slotsOf(panels.length, PRESET_BY_ID[preset].slots)
  const first = panels[0].group
  panels.forEach((panel, index) => {
    if (panel.group !== first || first.panels.indexOf(panel) !== index) panel.api.moveTo({ group: first, position: 'center', index, skipSetActive: true })
  })
  const groups: DockviewGroupPanel[] = [first]
  const splits = SPLITS[preset]
  panels.forEach((panel, index) => {
    const slot = slotOf[index]
    if (slot === 0 || groups[slot]) return
    const [from, direction] = splits[slot - 1]
    panel.api.moveTo({ group: groups[from], position: direction, skipSetActive: true })
    groups[slot] = panel.group
  })
  panels.forEach((panel, index) => {
    const group = groups[slotOf[index]]
    if (panel.group !== group) panel.api.moveTo({ group, position: 'center', skipSetActive: true })
  })
  for (const group of groups) group.panels[0]?.api.setActive()
  even(api, preset, groups)
  panels[0].api.setActive()
}

function even(api: DockviewApi, preset: PresetId, groups: DockviewGroupPanel[]) {
  const width = api.width
  const height = api.height
  if (!width || !height) return
  if (preset === 'three' && groups.length === 3) {
    groups[0].api.setSize({ width: width / 3 })
    groups[1].api.setSize({ width: width / 3 })
  } else if (preset === 'main' && groups.length >= 2) {
    groups[0].api.setSize({ width: (width * 3) / 5 })
  } else if ((preset === 'columns' || preset === 'grid') && groups.length >= 2) {
    groups[0].api.setSize({ width: width / 2 })
  }
  if (preset === 'rows' && groups.length === 2) groups[0].api.setSize({ height: height / 2 })
  if (preset === 'grid' && groups.length >= 3) groups[0].api.setSize({ height: height / 2 })
  if (preset === 'grid' && groups.length === 4) groups[1].api.setSize({ height: height / 2 })
  if (preset === 'main' && groups.length === 3) groups[1].api.setSize({ height: height / 2 })
}
