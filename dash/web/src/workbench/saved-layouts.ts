// The user's own layouts (C3, #307): each a name and an arrangement of the dock, kept by the app on disk
// (/app/layouts: layouts.json beside the settings), so they outlive a restart and a change of browser.
// An arrangement says which version of the panel names it was made with: one made with older names is
// migrated as it loads (RENAMED), and a panel this app does not have is left out, and named.
import type { SerializedDockview } from 'dockview-react'
import { api } from '@/lib/api'
import { arr, bool, int, obj, problemsOf, str, unknown, type Infer } from '@/lib/shape'
import { withoutLaunches } from './layout-launches'
import { registry, rendererOf } from './registry'

// PANELS_VERSION is the version of the panel names (panels.ts): raise it, and add the renames to
// RENAMED, when a panel's id changes.
export const PANELS_VERSION = 1

// RENAMED[n] maps the panel names of version n to those of version n + 1.
export const RENAMED: Record<number, Record<string, string>> = {}

export const NAME_MAX = 60 // as internal/layouts.MaxName

const SavedLayoutShape = obj('saved layout', { id: str, name: str, panels: int, arrangement: unknown, saved: int })
export type SavedLayout = Infer<typeof SavedLayoutShape>
const LayoutsAnswer = obj('layouts', { layouts: arr(unknown), read_only: bool })

export function isUserLayout(id: string): boolean {
  return /^u-[a-z0-9]{6,32}$/.test(id)
}

// isExtensionWorkspace: the id is of a workspace an extension brings (x-<extension>-<n>), here or not.
export function isExtensionWorkspace(id: string): boolean {
  return id.startsWith('x-')
}

// newLayoutId is an id for a layout of the user's: u- and ten letters or digits.
export function newLayoutId(): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = crypto.getRandomValues(new Uint8Array(10))
  return 'u-' + Array.from(bytes, (b) => letters[b % letters.length]).join('')
}

// cleanName is a name as the app keeps it: one line, trimmed, at most NAME_MAX characters.
export function cleanName(name: string): string {
  return [...name.replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('')
}

// uniqueName is name, or name 2, name 3... when another layout has it (letter case aside).
export function uniqueName(name: string, taken: string[]): string {
  const used = new Set(taken.map((n) => n.toLowerCase()))
  if (!used.has(name.toLowerCase())) return name
  for (let n = 2; ; n++) {
    const next = `${[...name].slice(0, NAME_MAX - String(n).length - 1).join('')} ${n}`
    if (!used.has(next.toLowerCase())) return next
  }
}

// ---- the store

type Send = {
  put: (id: string, body: { name: string; panels: number; arrangement: SerializedDockview }) => Promise<unknown>
  remove: (id: string) => Promise<unknown>
}

const SEND: Send = {
  put: (id, body) => api.put(`/app/layouts/${id}`, body),
  remove: (id) => api.delete(`/app/layouts/${id}`),
}

// LayoutsStore is the user's layouts as the app keeps them: read on start, and again from the
// "layouts" topic whenever a window changes them.
export class LayoutsStore {
  loaded = false
  failed = false // they could not be read
  readOnly = false // layouts.json is a later app's: it is read, never written
  private layouts: SavedLayout[] = []
  private listeners = new Set<() => void>()
  private readonly send: Send

  constructor(send: Send = SEND) {
    this.send = send
  }

  list(): SavedLayout[] {
    return this.layouts
  }

  get(id: string): SavedLayout | undefined {
    return this.layouts.find((l) => l.id === id)
  }

  // replace takes what /app/layouts answers: a layout that is not one is left out.
  replace(body: unknown) {
    if (problemsOf(LayoutsAnswer, body).length) return
    const answer = body as Infer<typeof LayoutsAnswer>
    this.layouts = answer.layouts.filter((l): l is SavedLayout => problemsOf(SavedLayoutShape, l).length === 0)
    this.readOnly = answer.read_only
    this.loaded = true
    this.failed = false
    this.notify()
  }

  // giveUp: the layouts could not be read; the page goes on without them.
  giveUp() {
    if (this.loaded) return
    this.loaded = true
    this.failed = true
    this.notify()
  }

  // put saves a layout, new or not, and keeps the app's answer. panels: the version of the panel names
  // the arrangement was made with.
  async put(id: string, name: string, arrangement: SerializedDockview, panels = PANELS_VERSION): Promise<SavedLayout> {
    const answer = await this.send.put(id, { name, panels, arrangement })
    const saved = problemsOf(SavedLayoutShape, answer).length
      ? { id, name, panels, arrangement, saved: Math.floor(Date.now() / 1000) }
      : (answer as SavedLayout)
    const at = this.layouts.findIndex((l) => l.id === id)
    this.layouts = at < 0 ? [...this.layouts, saved] : this.layouts.map((l, i) => (i === at ? saved : l))
    this.notify()
    return saved
  }

  async remove(id: string) {
    await this.send.remove(id)
    this.layouts = this.layouts.filter((l) => l.id !== id)
    this.notify()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify() {
    for (const listener of [...this.listeners]) listener()
  }
}

// ---- migration

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// isArrangement: the dock's JSON, as dockview writes it (a grid and its panels).
export function isArrangement(value: unknown): value is SerializedDockview {
  return isObject(value) && isObject(value.grid) && isObject(value.grid.root) && isObject(value.panels)
}

export interface Migrated {
  arrangement: SerializedDockview
  skipped: string[] // the panels left out: names this app has no panel for
}

// migrate brings an arrangement made with version `from` of the panel names up to this app's: renamed
// panels take their new names, and a panel the app does not know is left out of every group and tab
// group. null: it is no arrangement.
export function migrate(
  value: unknown,
  from: number,
  renamed: Record<number, Record<string, string>> = RENAMED,
  known: (id: string) => boolean = (id) => registry.known(id),
  placeholders = false, // a panel this app does not have becomes a gone panel in its place (Z26), not left out
): Migrated | null {
  if (!isArrangement(value)) return null
  const arrangement = structuredClone(value)
  const rename = (id: string) => {
    let name = id
    for (let v = from; v < PANELS_VERSION; v++) name = renamed[v]?.[name] ?? name
    return name
  }
  const skipped: string[] = []
  const panels: SerializedDockview['panels'] = {}
  const gone = new Map<string, string>() // a panel's name → its gone panel's id
  for (const [id, state] of Object.entries(arrangement.panels)) {
    const name = rename(id)
    if (placeholders && !known(name) && isObject(state)) {
      const placeholder = goneId(name)
      gone.set(name, placeholder)
      state.id = placeholder
      state.contentComponent = 'gone'
      state.title = typeof state.title === 'string' && state.title ? state.title : name
      own(state, 'gone')
      state.params = { was: name }
      panels[placeholder] = state
      continue
    }
    if (!known(name) || !isObject(state)) {
      skipped.push(id)
      continue
    }
    state.id = name
    if (state.contentComponent) state.contentComponent = registry.component(name)
    own(state, registry.component(name))
    // A panel takes its kind's title as it is now; an instance keeps its own (a terminal's name).
    const def = registry.get(name)
    if (def && !(def.instances && typeof state.title === 'string')) state.title = def.title
    panels[name] = state
  }
  arrangement.panels = panels
  const named = (id: string) => {
    const name = rename(id)
    return gone.get(name) ?? name
  }
  const keep = (ids: unknown) => (Array.isArray(ids) ? ids.map((id) => named(String(id))).filter((id) => id in panels) : [])
  // Every group (grid leaves, floating, popout and dock groups) holds `views`; tab groups `panelIds`.
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit)
    if (!isObject(node)) return
    if (Array.isArray(node.views)) {
      node.views = keep(node.views)
      const views = node.views as string[]
      if (typeof node.activeView === 'string') {
        const active = named(node.activeView)
        if (views.includes(active)) node.activeView = active
        else if (views.length) node.activeView = views[0]
        else delete node.activeView
      }
    }
    if (Array.isArray(node.panelIds)) node.panelIds = keep(node.panelIds)
    for (const child of Object.values(node)) visit(child)
  }
  visit(arrangement.grid)
  visit(arrangement.floatingGroups)
  visit(arrangement.popoutGroups)
  visit(arrangement.edgeGroups)
  // dockview folds a dock to a strip when its last panel leaves it, for a window of its own too, and the panel comes home
  // to the strip. The app shows docks and hides them, and folds none.
  for (const dock of Object.values(arrangement.edgeGroups ?? {})) if (dock) delete dock.collapsed
  return { arrangement, skipped }
}

// own gives a panel what is the app's to say, not the arrangement's: how its body is kept, and what draws its tab. With
// a name dockview cannot read there, the panel stays empty, or the window hangs.
function own(state: SerializedDockview['panels'][string], component: string) {
  state.renderer = rendererOf(component)
  delete state.tabComponent
}

// goneId is the id of the gone panel that holds the place of a panel named name.
export function goneId(name: string): string {
  return `gone:${name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 128) || 'panel'}`
}

// ---- export and import

const FILE_FORMAT = 1

export interface LayoutFile {
  name: string
  arrangement: SerializedDockview
  skipped: string[]
}

// exportText is a layout as a file: its name, the version of the panel names, the arrangement.
export function exportText(name: string, arrangement: SerializedDockview): string {
  return JSON.stringify({ forge_dash_layout: FILE_FORMAT, name, panels: PANELS_VERSION, arrangement: withoutLaunches(structuredClone(arrangement)) }, null, 2) + '\n'
}

// fileName is the name a layout is exported under.
export function fileName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `${slug || 'layout'}.forge-layout.json`
}

// readLayoutFile reads an exported layout; a string says what is wrong with it.
export function readLayoutFile(text: string): LayoutFile | string {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return 'This file is not JSON.'
  }
  if (!isObject(value) || typeof value.forge_dash_layout !== 'number') return 'This file is not a layout exported from the dashboard.'
  if (value.forge_dash_layout > FILE_FORMAT) return 'This layout was exported from a later dashboard: update this one to import it.'
  const panels = typeof value.panels === 'number' && Number.isInteger(value.panels) && value.panels >= 1 ? value.panels : 1
  const migrated = migrate(value.arrangement, panels)
  if (!migrated) return 'This file holds no arrangement of panels.'
  withoutLaunches(migrated.arrangement)
  const name = cleanName(typeof value.name === 'string' ? value.name : '') || 'Imported layout'
  return { name, ...migrated }
}

// skippedWords says which panels an import or a load left out.
export function skippedWords(skipped: string[]): string {
  if (!skipped.length) return ''
  const names = skipped.map((id) => `“${id}”`)
  return skipped.length === 1
    ? `Skipped the panel ${names[0]}: this version of the app has no such panel.`
    : `Skipped ${skipped.length} panels this version of the app does not have: ${names.join(', ')}.`
}
