// The workbench's state and commands: which layout is on, which panels and docks it shows, and every
// docking action, for the header, the rail, the panel menus and the keyboard alike. React reads it
// through useWorkbench (context.tsx); dockview holds the layout itself.
import type { DockviewApi, DockviewGroupPanel, IDockviewPanel, LayoutChangeEvent, SerializedDockview } from 'dockview-react'
import { DEFAULT_UI_SCALE, isUIScale, stepScale, UI_SCALE_KEY } from '@/theme/theme'
import { toast } from '@/components/ui/toast'
import type { PrefsStore } from '@/lib/prefs'
import { showSection, type SectionId } from '@/lib/settings'
import { LAYOUTS, LAYOUT_BY_ID, build, clearAll, ensureDock, topHeaders, type DockSide } from './layouts'
import { available, type Command, type Direction } from './keys'
import { PANELS, type PanelDef } from './panels'
import { registry, rendererOf } from './registry'
import {
  cleanName,
  exportText,
  isUserLayout,
  LayoutsStore,
  migrate,
  newLayoutId,
  PANELS_VERSION,
  readLayoutFile,
  skippedWords,
  uniqueName,
} from './saved-layouts'
import { Selection } from './selection'

export const RAIL_PANELS: readonly PanelDef[] = PANELS.filter((p) => p.rail)

const CURRENT = 'layout.current'
const working = (layout: string) => `layout.${layout}` // the layout's shape as the user left it
const CHANGED = 'layouts.changed' // the layouts whose shape is not the one saved (or built in) any more
const LOCKED = 'layouts.locked'
const PER_PROJECT = 'layouts.perProject'
const PLACES = 'layouts.places' // layout → panel → where it was when it closed, so it comes back there
const RAIL_LABELS = 'rail.labels'
const BY_PROJECT = 'layouts.byProject' // project → the layout its runs open in
// The layouts One layout per project remembers: those that show a run, the user's own among them.
const RUN_LAYOUTS = new Set(['run', 'review'])
// A working copy carries the version of the panel names it was made with, as a saved layout does.
const VERSION_KEY = 'forge_panels'

export interface LayoutEntry {
  id: string
  name: string
  user?: true // one of the user's own
  extension?: string // an extension's, by its name
}

// The run fields One layout per project needs: its project is its repository.
export interface RunProject {
  key: string
  repo: string | null
  repo_root?: string | null
}

const POSITION: Record<Direction, 'left' | 'right' | 'top' | 'bottom'> = { left: 'left', right: 'right', up: 'top', down: 'bottom' }

// Place is where a panel was in a layout when it closed: a dock and its place among the dock's tabs, a
// group of the centre grid (and, should that group be gone, the panel it sat beside and its size), or
// floating over the workbench.
export type Place =
  | { at: 'edge'; side: DockSide; index: number }
  | { at: 'grid'; group: string; index: number; beside?: { panel: string; direction: 'left' | 'right' | 'above' | 'below' }; width?: number; height?: number }
  | { at: 'floating' }

export class WorkbenchStore {
  api: DockviewApi | null = null
  layout = 'home'
  readonly selection: Selection
  readonly saved: LayoutsStore // the user's own layouts

  private readonly prefs: PrefsStore
  private version = 0
  private listeners = new Set<() => void>()
  private disposables: { dispose(): void }[] = []
  private saveTimer: ReturnType<typeof setTimeout> | undefined
  // A panel asked for before the dock was ready (from the first-launch page): opened once it is.
  private wanted: string | null = null
  private loading = false
  // settling: the dock's own events for a layout just laid out (they come a moment later) are not the
  // user's changes; quiet: nor is maximising a panel.
  private settling = false
  private quiet = false
  private lockApplied: boolean | null = null
  private projects = new Map<string, string>()
  // Where each panel is, taken just before the dock changes, so a panel that closes is known by where it
  // was; the panels a change closed, until it ends; the last close the user can undo.
  private before = new Map<string, Place>()
  private closing: { id: string; title: string; place: Place | undefined }[] = []
  private lastClosed: { layout: string; ids: string[] } | null = null
  private resizing = false // the user drags a sash or a floating panel's edge
  // The command palette and the keys sheet (#309).
  paletteOpen = false
  keysOpen = false

  constructor(prefs: PrefsStore, saved: LayoutsStore = new LayoutsStore()) {
    this.prefs = prefs
    this.selection = new Selection(prefs)
    this.saved = saved
    saved.subscribe(() => this.savedChanged())
    // An extension's layouts join the bank while it is on.
    registry.subscribe(() => this.changed())
    // Another window can lock the panels: this one follows.
    prefs.subscribe(() => {
      if (this.api && this.lockApplied !== this.locked()) {
        this.applyLock()
        this.changed()
      }
    })
  }

  // attach takes the dock once it is ready and lays out the layout the user had on.
  attach(api: DockviewApi) {
    this.detach()
    this.api = api
    const changed = () => this.changed()
    this.disposables = [
      api.onDidLayoutChange((event: LayoutChangeEvent) => {
        // A size counts as the user's change only while they drag a sash or a floating panel's edge: the
        // window's own resizing, and the sizes a layout settles into after it is laid out, are not.
        if (event.reasons.has('structure') || (event.reasons.has('geometry') && this.resizing)) this.markChanged()
        changed()
        this.scheduleSave()
      }),
      api.onDidActivePanelChange(changed),
      api.onDidActiveGroupChange(changed),
      api.onDidMaximizedGroupChange(() => {
        this.quiet = true
        queueMicrotask(() => (this.quiet = false))
        changed()
      }),
      api.onWillMutateLayout(() => {
        if (!this.loading) this.before = this.places()
        this.closing = []
      }),
      api.onDidRemovePanel((panel) => {
        if (!this.loading) this.closing.push({ id: panel.id, title: panel.title ?? panel.id, place: this.before.get(panel.id) })
        this.hideEmptyDocks()
        changed()
      }),
      api.onDidMutateLayout(() => this.closed()),
      listen(window, 'pointerdown', (event) => {
        if ((event.target as Element | null)?.closest?.('.dv-sash, [class*="dv-resize-handle-"]')) this.resizing = true
      }),
      listen(window, 'pointerup', () => {
        if (this.resizing) setTimeout(() => (this.resizing = false), 150)
      }),
    ]
    this.lockApplied = null
    this.applyLock()
    const current = this.prefs.get(CURRENT)
    this.load(typeof current === 'string' && this.known(current) ? current : 'home')
    const wanted = this.wanted
    this.wanted = null
    if (wanted) this.openPanel(wanted)
  }

  detach() {
    this.saveNow()
    for (const d of this.disposables) d.dispose()
    this.disposables = []
    this.api = null
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getVersion = () => this.version

  private changed() {
    this.version++
    for (const listener of [...this.listeners]) listener()
  }

  // ---- what is shown

  // layouts are the layouts of the bank, in its order: the built-in ones, then the user's own. A screen
  // (New run, Review...) is not one.
  layouts(): LayoutEntry[] {
    return [
      ...LAYOUTS.filter((l) => l.bank !== false).map(({ id, name }) => ({ id, name })),
      ...this.saved.list().map(({ id, name }): LayoutEntry => ({ id, name, user: true })),
      ...registry.layouts().map(({ id, name, extension }): LayoutEntry => ({ id, name, extension })),
    ]
  }

  // screens are the layouts outside the bank that the layouts menu opens (board 14 to 18 and 20): New
  // run is not one, its own key opens it with a plan.
  screens(): { id: string; name: string }[] {
    return LAYOUTS.filter((l) => l.bank === false && l.id !== 'new-run').map(({ id, name }) => ({ id, name }))
  }

  // layoutName is the name of a layout, of the bank's or not.
  layoutName(id: string): string {
    return LAYOUT_BY_ID[id]?.name ?? this.saved.get(id)?.name ?? registry.layout(id)?.name ?? id
  }

  // known: a built-in layout, or one of the user's that the app keeps.
  known(id: string): boolean {
    return !!LAYOUT_BY_ID[id] || !!this.saved.get(id) || !!registry.layout(id)
  }

  hasPanel(id: string): boolean {
    return !!this.api?.getPanel(id)
  }

  dockVisible(side: DockSide): boolean {
    const api = this.api
    return !!api?.getEdgeGroup(side) && api.isEdgeGroupVisible(side)
  }

  activePanel(): IDockviewPanel | undefined {
    return this.api?.activePanel
  }

  // ---- layouts

  switchLayout(id: string) {
    if (!this.known(id)) return
    if (!this.api) {
      // No dock yet (the first-launch page): the dock opens on this layout.
      void this.prefs.set(CURRENT, id)
      return
    }
    if (id === this.layout) return
    this.saveNow()
    this.load(id)
    this.remember(id)
  }

  // resetLayout brings the current layout back to what it was: a built-in one to its definition, one of
  // the user's to its saved shape. Undo in its notice puts the arrangement it replaced back.
  resetLayout() {
    if (!this.api) return
    const layout = this.layout
    const before = this.arrangement()
    const wasChanged = this.isChanged(layout)
    const own = this.saved.get(layout) ?? registry.layout(layout)
    if (own) {
      this.restore(layout, false)
    } else {
      this.loading = true
      try {
        build(this.api, LAYOUT_BY_ID[layout] ?? LAYOUTS[0])
      } finally {
        this.loading = false
      }
      this.settle()
    }
    this.clearChanged(layout)
    this.forgetPlaces(layout)
    this.lastClosed = null
    this.saveNow()
    this.changed()
    if (before) {
      toast.add({
        title: `Reset ${this.layoutName(layout)}`,
        actionProps: { children: 'Undo', onClick: () => this.undoReset(layout, before, wasChanged) },
      })
    }
  }

  // undoReset puts back the arrangement a reset replaced, while its layout is still on.
  private undoReset(layout: string, arrangement: SerializedDockview, wasChanged: boolean) {
    const api = this.api
    if (!api || this.layout !== layout) return
    this.loading = true
    try {
      clearAll(api)
      api.fromJSON(arrangement)
      topHeaders(api)
    } catch (error) {
      console.warn(`The ${this.layoutName(layout)} layout did not come back as it was.`, error)
    } finally {
      this.loading = false
    }
    this.hideEmptyDocks()
    this.settle()
    if (wasChanged) {
      const list = this.changedLayouts()
      if (!list.includes(layout)) void this.prefs.set(CHANGED, [...list, layout])
    }
    this.saveNow()
    this.changed()
  }

  private load(id: string) {
    if (!this.api) return
    this.restore(id, true)
    void this.prefs.set(CURRENT, this.layout)
    this.changed()
  }

  // restore lays out layout id: from the shape the user left it in (when fromWorking), else from the
  // shape saved (one of the user's), else from its definition. A panel the app does not have any more
  // is left out, and the user told so.
  private restore(id: string, fromWorking: boolean) {
    const api = this.api
    if (!api) return
    this.loading = true
    let skipped: string[] = []
    try {
      const sources: [unknown, number][] = []
      const shape = this.prefs.get(working(id))
      if (fromWorking && shape && typeof shape === 'object') sources.push([shape, versionOf(shape)])
      const own = this.saved.get(id)
      if (own) sources.push([own.arrangement, own.panels])
      const extension = registry.layout(id)
      if (extension) sources.push([structuredClone(extension.arrangement), extension.panels])
      let restored = false
      for (const [json, version] of sources) {
        const migrated = migrate(json, version)
        if (!migrated) {
          console.warn(`The ${this.layoutName(id)} layout did not load as it was kept: it is not an arrangement of panels.`)
          continue
        }
        try {
          clearAll(api)
          delete (migrated.arrangement as unknown as Record<string, unknown>)[VERSION_KEY]
          api.fromJSON(migrated.arrangement)
          topHeaders(api)
          dropEmptyGroups(api)
          skipped = migrated.skipped
          restored = true
          break
        } catch (error) {
          console.warn(`The ${this.layoutName(id)} layout did not load as it was kept.`, error)
        }
      }
      if (!restored) {
        if (!LAYOUT_BY_ID[id]) id = 'home' // one of the user's that will not load: Home instead
        build(api, LAYOUT_BY_ID[id] ?? LAYOUTS[0])
      }
    } finally {
      this.loading = false
    }
    this.layout = id
    this.hideEmptyDocks()
    this.settle()
    if (skipped.length) toast.add({ title: `The ${this.layoutName(id)} layout lost a panel`, description: skippedWords(skipped), data: { lamp: 'amber' } })
  }

  // settle lets the dock's events for what was just laid out pass, before changes count as the user's.
  private settle() {
    this.settling = true
    queueMicrotask(() => (this.settling = false))
  }

  // arrangement is the dock's shape now, without the panels popped out into windows of their own: the
  // browser would not reopen those without a click.
  arrangement(): SerializedDockview | null {
    if (!this.api) return null
    const json = this.api.toJSON()
    delete json.popoutGroups
    return json
  }

  // ---- the user's own layouts

  // changedLayouts are the layouts whose shape is not the saved (or built-in) one any more.
  private changedLayouts(): string[] {
    const value = this.prefs.get(CHANGED)
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  }

  isChanged(id = this.layout): boolean {
    return this.changedLayouts().includes(id)
  }

  private markChanged() {
    if (this.settling || this.quiet || this.loading || !this.api) return
    const list = this.changedLayouts()
    if (list.includes(this.layout)) return
    void this.prefs.set(CHANGED, [...list, this.layout])
    this.changed()
  }

  private clearChanged(id: string) {
    const list = this.changedLayouts()
    if (list.includes(id)) void this.prefs.set(CHANGED, list.filter((other) => other !== id))
  }

  // names are every layout's name, the screens' too: a layout of the user's takes none of them.
  names(except?: string): string[] {
    return [...LAYOUTS.map((l) => l.name), ...this.saved.list().filter((l) => l.id !== except).map((l) => l.name)]
  }

  // nameProblem says what is wrong with name for a layout of the user's (except: the one renamed).
  nameProblem(name: string, except?: string): string | null {
    const clean = cleanName(name)
    if (!clean) return 'Give the layout a name.'
    if (this.names(except).some((other) => other.toLowerCase() === clean.toLowerCase())) return 'Another layout has that name.'
    return null
  }

  // saveLayout keeps the current shape of the current layout, one of the user's, as its saved shape.
  async saveLayout(): Promise<void> {
    const own = this.saved.get(this.layout)
    const arrangement = this.arrangement()
    if (!own || !arrangement) return
    await this.saved.put(own.id, own.name, arrangement)
    this.saveNow()
    this.clearChanged(own.id)
    this.changed()
  }

  // saveAsNew makes a layout of the user's from the current shape, and puts it on. The layout it came
  // from keeps its shape.
  async saveAsNew(name: string): Promise<string> {
    const arrangement = this.arrangement()
    if (!arrangement) throw new Error('The workbench is not ready.')
    const id = newLayoutId()
    await this.saved.put(id, cleanName(name), arrangement)
    this.saveNow()
    void this.prefs.set(working(id), { ...arrangement, [VERSION_KEY]: PANELS_VERSION })
    this.layout = id
    void this.prefs.set(CURRENT, id)
    this.remember(id)
    this.changed()
    return id
  }

  async renameLayout(id: string, name: string): Promise<void> {
    const own = this.saved.get(id)
    if (!own) return
    await this.saved.put(id, cleanName(name), own.arrangement as SerializedDockview, own.panels)
    this.changed()
  }

  // deleteLayout forgets one of the user's layouts; when it is on, Home takes its place.
  async deleteLayout(id: string): Promise<void> {
    if (!this.saved.get(id)) return
    await this.saved.remove(id)
    this.forget(id)
  }

  private forget(id: string) {
    void this.prefs.set(working(id), undefined)
    this.forgetPlaces(id)
    this.clearChanged(id)
    const map = this.byProject()
    const kept = Object.fromEntries(Object.entries(map).filter(([, layout]) => layout !== id))
    if (Object.keys(kept).length !== Object.keys(map).length) void this.prefs.set(BY_PROJECT, kept)
  }

  // savedChanged follows the user's layouts: one deleted in another window, while on here, gives way
  // to Home.
  private savedChanged() {
    if (this.api && isUserLayout(this.layout) && this.saved.loaded && !this.saved.get(this.layout)) {
      this.forget(this.layout)
      this.load('home')
      return
    }
    this.changed()
  }

  // exportLayout is the current layout as a file to keep or share.
  exportLayout(): { name: string; text: string } | null {
    const arrangement = this.arrangement()
    if (!arrangement) return null
    const name = this.layoutName(this.layout)
    return { name, text: exportText(name, arrangement) }
  }

  // importLayout makes a layout of the user's from an exported file and puts it on. It says which panels
  // it left out: those this app does not have.
  async importLayout(text: string): Promise<{ name: string; skipped: string[] }> {
    const file = readLayoutFile(text)
    if (typeof file === 'string') throw new Error(file)
    const name = uniqueName(file.name, this.names())
    const id = newLayoutId()
    await this.saved.put(id, name, file.arrangement)
    this.switchLayout(id)
    return { name, skipped: file.skipped }
  }

  // ---- lock

  locked(): boolean {
    return this.prefs.get(LOCKED) === true
  }

  // setLocked keeps every panel where it is: no dragging, no resizing, no moving by key or menu.
  setLocked(on: boolean) {
    void this.prefs.set(LOCKED, on)
    this.applyLock()
    this.changed()
  }

  private applyLock() {
    const on = this.locked()
    this.lockApplied = on
    this.api?.updateOptions({ disableDnd: on, locked: on })
  }

  // ---- one layout per project

  perProject(): boolean {
    return this.prefs.get(PER_PROJECT) === true
  }

  setPerProject(on: boolean) {
    void this.prefs.set(PER_PROJECT, on)
    if (on) this.remember(this.layout)
    this.changed()
  }

  // setRuns tells the store each run's project, from the run list.
  setRuns(runs: readonly RunProject[]) {
    this.projects = new Map(runs.map((run) => [run.key, run.repo_root ?? run.repo ?? '']))
  }

  private projectOf(run: string | null): string | null {
    return (run && this.projects.get(run)) || null
  }

  private byProject(): Record<string, string> {
    const value = this.prefs.get(BY_PROJECT)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    return Object.fromEntries(Object.entries(value).filter(([, id]) => typeof id === 'string')) as Record<string, string>
  }

  // layoutFor is the layout a run opens in: its project's, with One layout per project on.
  layoutFor(run: string): string {
    const project = this.perProject() ? this.projectOf(run) : null
    const remembered = project ? this.byProject()[project] : undefined
    return remembered && this.known(remembered) ? remembered : 'run'
  }

  // remember keeps layout id as the picked run's project's, when it shows a run.
  private remember(id: string) {
    if (!this.perProject() || !(RUN_LAYOUTS.has(id) || isUserLayout(id))) return
    const project = this.projectOf(this.selection.get().run)
    if (!project) return
    const map = this.byProject()
    if (map[project] !== id) void this.prefs.set(BY_PROJECT, { ...map, [project]: id })
  }

  private scheduleSave() {
    if (this.loading) return
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.saveNow(), 400)
  }

  // saveNow keeps the current layout's shape in the settings, with the version of the panel names.
  saveNow() {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    if (!this.api || this.loading) return
    const json = this.arrangement()
    if (json) void this.prefs.set(working(this.layout), { ...json, [VERSION_KEY]: PANELS_VERSION })
  }

  // ---- panels and docks

  // togglePanel shows the panel, or closes it when the layout has it: the Layouts menu's chips, which
  // arrange the layout. The rail and the palette only show a panel (openPanel).
  togglePanel(id: string) {
    const panel = this.api?.getPanel(id)
    if (panel) panel.api.close()
    else this.openPanel(id)
  }

  // openPanel shows the panel, and never closes or moves one: where it is; else where it was when it
  // closed in this layout; else in its home dock (or the centre) when the layout has no place for it.
  openPanel(id: string) {
    const api = this.api
    if (!api) {
      this.wanted = id
      return
    }
    const existing = api.getPanel(id)
    if (existing) {
      const location = existing.api.location
      if (location.type === 'edge') this.showDock(location.position as DockSide)
      existing.api.setActive()
      return
    }
    const def = registry.get(id)
    if (!def) return // an extension's panel while the extension is not installed
    const component = registry.component(id)
    const base = { id, component, title: def.title, renderer: rendererOf(component) }
    if (this.reopen(base, this.placeOf(id))) return
    if (def.home === 'center') {
      api.addPanel({ ...base, position: { referenceGroup: this.centreGroup() } })
    } else {
      const dock = ensureDock(api, def.home)
      this.showDock(def.home)
      api.addPanel({ ...base, position: { referenceGroup: dock.id } })
    }
  }

  // reopen adds a panel back where it was, when that place is still there to go back to.
  private reopen(base: { id: string; component: string; title: string; renderer: ReturnType<typeof rendererOf> }, place: Place | undefined): boolean {
    const api = this.api
    if (!api || !place) return false
    if (place.at === 'edge') {
      const dock = ensureDock(api, place.side)
      this.showDock(place.side)
      api.addPanel({ ...base, position: { referenceGroup: dock.id, index: Math.min(place.index, api.getGroup(dock.id)?.panels.length ?? 0) } })
      return true
    }
    if (place.at === 'floating') {
      api.addPanel({ ...base, floating: { width: 480, height: 360, position: { top: 80, left: 120 } } })
      return true
    }
    const group = api.getGroup(place.group)
    if (group && group.api.location.type === 'grid') {
      api.addPanel({ ...base, position: { referenceGroup: group.id, index: Math.min(place.index, group.panels.length) } })
      return true
    }
    const beside = place.beside && api.getPanel(place.beside.panel)
    if (place.beside && beside && beside.api.location.type === 'grid') {
      api.addPanel({
        ...base,
        position: { referencePanel: beside.id, direction: place.beside.direction },
        ...(place.beside.direction === 'left' || place.beside.direction === 'right' ? { initialWidth: place.width } : { initialHeight: place.height }),
      })
      return true
    }
    return false
  }

  // places is where every panel of the dock is now.
  private places(): Map<string, Place> {
    const out = new Map<string, Place>()
    const api = this.api
    if (!api) return out
    const besides = this.besides()
    for (const group of api.groups) {
      const location = group.api.location
      let place: (index: number) => Place
      if (location.type === 'edge') {
        const side = location.position as DockSide
        place = (index) => ({ at: 'edge', side, index })
      } else if (location.type === 'floating') {
        place = () => ({ at: 'floating' })
      } else if (location.type === 'grid') {
        const beside = besides.get(group.id)
        const width = Math.round(group.width) || undefined
        const height = Math.round(group.height) || undefined
        place = (index) => ({ at: 'grid', group: group.id, index, ...(beside && { beside }), ...(width && { width }), ...(height && { height }) })
      } else {
        continue // a popped-out window: the panel comes back to its home
      }
      group.panels.forEach((panel, index) => out.set(panel.id, place(index)))
    }
    return out
  }

  // besides is, for each group of the centre grid, a panel of a group next to it and on which side of
  // that panel the group is: read from the grid's tree, so it holds without the page's geometry.
  private besides(): Map<string, NonNullable<Extract<Place, { at: 'grid' }>['beside']>> {
    const out = new Map<string, NonNullable<Extract<Place, { at: 'grid' }>['beside']>>()
    const grid = this.api?.toJSON().grid
    if (!grid) return out
    type Node = { type: 'leaf'; data: { id: string; views: string[]; activeView?: string } } | { type: 'branch'; data: Node[] }
    const panelOf = (node: Node): string | undefined =>
      node.type === 'leaf' ? (node.data.activeView ?? node.data.views[0]) : node.data.map(panelOf).find(Boolean)
    // A branch's children run across (horizontal) or down; each level turns the other way.
    const walk = (node: Node, across: boolean) => {
      if (node.type !== 'branch') return
      node.data.forEach((child, index) => {
        const before = node.data[index - 1]
        const after = node.data[index + 1]
        const next = before ?? after
        const panel = next && panelOf(next)
        if (child.type === 'leaf' && panel) {
          const direction = before ? (across ? 'right' : 'below') : across ? 'left' : 'above'
          out.set(child.data.id, { panel, direction })
        }
        walk(child, !across)
      })
    }
    walk(grid.root as unknown as Node, grid.orientation === 'HORIZONTAL')
    return out
  }

  // closed follows a change of the dock that closed panels: where each was is kept for this layout, and
  // the user can undo the close.
  private closed() {
    const closing = this.closing
    this.closing = []
    if (!closing.length || this.loading || !this.api) return
    const all = this.allPlaces()
    const mine = { ...(all[this.layout] ?? {}) }
    for (const { id, place } of closing) {
      if (place) mine[id] = place
    }
    void this.prefs.set(PLACES, { ...all, [this.layout]: mine })
    const ids = closing.map((c) => c.id)
    this.lastClosed = { layout: this.layout, ids }
    const title = closing.length === 1 ? `Closed ${closing[0].title}` : `Closed ${closing.length} panels`
    toast.add({
      title,
      description: closing.length > 1 ? closing.map((c) => c.title).join(', ') : undefined,
      actionProps: { children: 'Undo', onClick: () => this.undoClose() },
    })
    this.changed()
  }

  // canUndoClose: the panels closed last in this layout are still closed.
  canUndoClose(): boolean {
    const last = this.lastClosed
    return !!last && last.layout === this.layout && last.ids.some((id) => !this.hasPanel(id))
  }

  // undoClose opens the panels closed last again, where they were.
  undoClose() {
    const last = this.lastClosed
    if (!last || last.layout !== this.layout) return
    this.lastClosed = null
    for (const id of last.ids) this.openPanel(id)
    this.changed()
  }

  private allPlaces(): Record<string, Record<string, Place>> {
    const value = this.prefs.get(PLACES)
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, Record<string, Place>>) : {}
  }

  // placeOf is where panel id was when it last closed in the current layout.
  private placeOf(id: string): Place | undefined {
    const place = this.allPlaces()[this.layout]?.[id]
    return place && typeof place === 'object' && typeof (place as { at?: unknown }).at === 'string' ? place : undefined
  }

  private forgetPlaces(layout: string) {
    const all = this.allPlaces()
    if (!(layout in all)) return
    const rest = { ...all }
    delete rest[layout]
    void this.prefs.set(PLACES, rest)
  }

  // ---- the rail

  // railLabels: the rail shows each panel's name under its icon (on unless the user turned them off).
  railLabels(): boolean {
    return this.prefs.get(RAIL_LABELS) !== false
  }

  setRailLabels(on: boolean) {
    void this.prefs.set(RAIL_LABELS, on)
    this.changed()
  }

  // shows: a panel the layout shows now, in front of its group and with its dock open.
  shows(id: string): boolean {
    const panel = this.api?.getPanel(id)
    if (!panel || !panel.api.isVisible) return false
    const location = panel.api.location
    return location.type !== 'edge' || this.dockVisible(location.position as DockSide)
  }

  // showsRun: the layout shows a panel that follows the picked run, so picking one shows it.
  showsRun(): boolean {
    return !!this.api?.panels.some((panel) => registry.get(panel.id)?.needsRun && this.shows(panel.id))
  }

  // openPanelBeside shows a centre panel next to the active one (a dock's panel opens in its dock).
  openPanelBeside(id: string) {
    const api = this.api
    const active = api?.activePanel
    const def = registry.get(id)
    if (!api || !def || api.getPanel(id) || def.home !== 'center' || !active || active.api.location.type !== 'grid') {
      return this.openPanel(id)
    }
    api.addPanel({
      id,
      component: registry.component(id),
      title: def.title,
      renderer: rendererOf(registry.component(id)),
      position: { referencePanel: active.id, direction: 'right' },
    })
  }

  // openRun picks the run and shows it in the Run layout, or in its project's layout (One layout per
  // project).
  openRun(key: string) {
    this.selection.pickRun(key)
    this.switchLayout(this.layoutFor(key))
  }

  // openSettings shows the Settings screen, at a section of the app's settings.
  openSettings(section: SectionId = 'appearance') {
    this.switchLayout('settings')
    this.openPanel('app-settings')
    showSection(section)
  }

  // openPlan shows a plan in New run: one being planned or waiting for approval; null, a new goal.
  openPlan(key: string | null) {
    this.selection.pickPlan(key)
    this.switchLayout('new-run')
  }

  // openChat shows a planning chat on the Chat screen; null, a new one.
  openChat(key: string | null) {
    this.selection.pickChat(key)
    this.switchLayout('chat')
  }

  toggleDock(side: DockSide) {
    const api = this.api
    if (!api) return
    if (!api.getEdgeGroup(side)) {
      ensureDock(api, side)
      this.showDock(side)
    } else if (api.isEdgeGroupVisible(side)) {
      api.setEdgeGroupVisible(side, false)
    } else {
      this.showDock(side)
    }
    this.markChanged()
    this.changed()
    this.scheduleSave()
  }

  private showDock(side: DockSide) {
    const api = this.api
    if (!api) return
    api.setEdgeGroupVisible(side, true)
    const group = api.getEdgeGroup(side)
    if (group?.isCollapsed()) group.expand()
  }

  // A dock whose last panel left is hidden rather than left as an empty strip.
  private hideEmptyDocks() {
    const api = this.api
    if (!api) return
    for (const group of api.groups) {
      const location = group.api.location
      if (location.type === 'edge' && group.panels.length === 0 && api.isEdgeGroupVisible(location.position)) {
        api.setEdgeGroupVisible(location.position, false)
      }
    }
  }

  private gridGroups(): DockviewGroupPanel[] {
    return this.api?.groups.filter((g) => g.api.location.type === 'grid') ?? []
  }

  // centreGroup is a group in the centre grid to put a panel in: the active one, or the largest, or a
  // new one when the centre is empty.
  private centreGroup(): DockviewGroupPanel {
    const api = this.api!
    const active = api.activeGroup
    if (active && active.api.location.type === 'grid') return active
    const largest = this.gridGroups().reduce<DockviewGroupPanel | undefined>(
      (best, group) => (!best || group.width * group.height > best.width * best.height ? group : best),
      undefined,
    )
    return largest ?? api.addGroup({ direction: 'right' })
  }

  // ---- commands

  setPalette(open: boolean) {
    if (this.paletteOpen === open) return
    this.paletteOpen = open
    if (open) this.keysOpen = false
    this.changed()
  }

  setKeys(open: boolean) {
    if (this.keysOpen === open) return
    this.keysOpen = open
    if (open) this.paletteOpen = false
    this.changed()
  }

  run(command: Command) {
    if (command.kind === 'palette') return this.setPalette(!this.paletteOpen)
    if (command.kind === 'keys') return this.setKeys(true)
    if (command.kind === 'zoom') {
      const now = this.prefs.get(UI_SCALE_KEY)
      void this.prefs.set(UI_SCALE_KEY, stepScale(isUIScale(now) ? now : DEFAULT_UI_SCALE, command.by))
      return
    }
    const api = this.api
    if (!api) return
    const panel = api.activePanel
    switch (command.kind) {
      case 'layout': {
        const layout = this.layouts()[command.index]
        if (layout) this.switchLayout(layout.id)
        return
      }
      case 'panel': {
        const def = RAIL_PANELS[command.index]
        if (def) this.openPanel(def.id)
        return
      }
      case 'dock':
        return this.toggleDock(command.side)
      case 'new-run':
        return this.openPlan(null)
    }
    if (!panel) return
    switch (command.kind) {
      case 'focus': {
        const next = api.adjacentGroupInDirection(panel.group, command.direction)
        if (next) next.activePanel?.api.setActive()
        else if (command.direction === 'left' || command.direction === 'up') api.activatePrevious()
        else api.activateNext()
        this.focusActiveTab()
        return
      }
      case 'move': {
        if (this.locked()) return
        const next = api.adjacentGroupInDirection(panel.group, command.direction)
        if (next) panel.api.moveTo({ group: next as DockviewGroupPanel, position: 'center' })
        else if (panel.group.panels.length > 1 && panel.api.location.type === 'grid') {
          panel.api.moveTo({ group: panel.group, position: POSITION[command.direction] })
        }
        return
      }
      case 'maximize':
        return this.toggleMaximize(panel)
      case 'float':
        return this.toggleFloat(panel)
      case 'popout':
        void this.popout(panel)
        return
      case 'close':
        return panel.api.close()
      case 'next-tab':
      case 'previous-tab': {
        const tabs = panel.group.panels
        const step = command.kind === 'next-tab' ? 1 : -1
        tabs[(tabs.indexOf(panel) + step + tabs.length) % tabs.length]?.api.setActive()
        this.focusActiveTab()
        return
      }
    }
  }

  // focusActiveTab puts the keyboard focus on the active panel's tab, so the focus ring shows where a
  // keyboard command went (the group's border turns route while it holds the focus).
  private focusActiveTab() {
    this.api?.activeGroup?.element.querySelector<HTMLElement>('.dv-tab.dv-active-tab')?.focus()
  }

  canMaximize(panel: IDockviewPanel): boolean {
    return panel.api.location.type === 'grid'
  }

  toggleMaximize(panel: IDockviewPanel) {
    if (!this.canMaximize(panel)) return
    if (panel.api.isMaximized()) panel.api.exitMaximized()
    else panel.api.maximize()
  }

  // toggleFloat floats the panel over the workbench, or puts a floating one back in the centre.
  toggleFloat(panel: IDockviewPanel) {
    const api = this.api
    if (!api || this.locked()) return
    if (panel.api.location.type === 'floating') {
      panel.api.moveTo({ group: this.centreGroup(), position: 'center' })
      return
    }
    api.addFloatingGroup(panel, { width: 480, height: 360, position: { top: 80, left: 120 } })
  }

  // popout moves the panel into a window of its own (popout.html); it comes back when that closes. Not
  // in the desktop window, which opens no second window (keys.available).
  async popout(panel: IDockviewPanel) {
    if (!this.api || this.locked() || panel.api.location.type === 'popout' || !available({ kind: 'popout' })) return
    await this.api.addPopoutGroup(panel, { popoutUrl: '/popout.html' })
  }

  moveToDock(panel: IDockviewPanel, side: DockSide | 'center') {
    const api = this.api
    if (!api || this.locked()) return
    if (side === 'center') {
      panel.api.moveTo({ group: this.centreGroup(), position: 'center' })
      return
    }
    const dock = ensureDock(api, side)
    this.showDock(side)
    const group = api.getGroup(dock.id) as DockviewGroupPanel | undefined
    if (group) panel.api.moveTo({ group, position: 'center' })
  }
}

// listen adds a listener that is taken away on dispose.
function listen<K extends keyof WindowEventMap>(target: Window, type: K, handler: (event: WindowEventMap[K]) => void): { dispose(): void } {
  target.addEventListener(type, handler, true)
  return { dispose: () => target.removeEventListener(type, handler, true) }
}

// versionOf is the version of the panel names a working copy was made with (1 before they said).
function versionOf(shape: object): number {
  const version = (shape as Record<string, unknown>)[VERSION_KEY]
  return typeof version === 'number' && Number.isInteger(version) && version >= 1 ? version : 1
}

// dropEmptyGroups removes the groups a migration emptied: an empty group in the centre (when it is not
// the last one) or floating. An empty dock is hidden by the store.
function dropEmptyGroups(api: DockviewApi) {
  for (const group of [...api.groups]) {
    if (group.panels.length) continue
    const type = group.api.location.type
    const otherGrid = api.groups.some((other) => other !== group && other.api.location.type === 'grid')
    if (type === 'floating' || (type === 'grid' && otherGrid)) api.removeGroup(group)
  }
}
