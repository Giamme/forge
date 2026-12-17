// The workbench's state and commands: which layout is on, which panels and docks it shows, and every
// docking action, for the header, the rail, the panel menus and the keyboard alike. React reads it
// through useWorkbench (context.tsx); dockview holds the layout itself.
import type { DockviewApi, DockviewGroupPanel, IDockviewPanel, SerializedDockview } from 'dockview-react'
import type { PrefsStore } from '@/lib/prefs'
import { LAYOUTS, LAYOUT_BY_ID, build, clearAll, ensureDock, topHeaders, type DockSide } from './layouts'
import type { Command, Direction } from './keys'
import { PANELS, PANEL_BY_ID, type PanelId } from './panels'
import { Selection } from './selection'

export const RAIL_PANELS = PANELS.filter((p) => p.rail)

const CURRENT = 'layout.current'
const saved = (layout: string) => `layout.${layout}`

const POSITION: Record<Direction, 'left' | 'right' | 'top' | 'bottom'> = { left: 'left', right: 'right', up: 'top', down: 'bottom' }

export class WorkbenchStore {
  api: DockviewApi | null = null
  layout = 'home'
  readonly selection: Selection

  private readonly prefs: PrefsStore
  private version = 0
  private listeners = new Set<() => void>()
  private disposables: { dispose(): void }[] = []
  private saveTimer: ReturnType<typeof setTimeout> | undefined
  // A panel asked for before the dock was ready (from the first-launch page): opened once it is.
  private wanted: PanelId | null = null
  private loading = false

  constructor(prefs: PrefsStore) {
    this.prefs = prefs
    this.selection = new Selection(prefs)
  }

  // attach takes the dock once it is ready and lays out the layout the user had on.
  attach(api: DockviewApi) {
    this.detach()
    this.api = api
    const changed = () => this.changed()
    this.disposables = [
      api.onDidLayoutChange(() => {
        changed()
        this.scheduleSave()
      }),
      api.onDidActivePanelChange(changed),
      api.onDidActiveGroupChange(changed),
      api.onDidMaximizedGroupChange(changed),
      api.onDidRemovePanel(() => {
        this.hideEmptyDocks()
        changed()
      }),
    ]
    const current = this.prefs.get(CURRENT)
    this.load(typeof current === 'string' && LAYOUT_BY_ID[current] ? current : 'home')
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

  // layouts are the layouts of the bank, in its order: a screen a key opens (New run) is not one.
  layouts(): { id: string; name: string }[] {
    return LAYOUTS.filter((l) => l.bank !== false).map(({ id, name }) => ({ id, name }))
  }

  // screens are the layouts outside the bank that the layouts menu opens (board 14 to 18 and 20): New
  // run is not one, its own key opens it with a plan.
  screens(): { id: string; name: string }[] {
    return LAYOUTS.filter((l) => l.bank === false && l.id !== 'new-run').map(({ id, name }) => ({ id, name }))
  }

  // layoutName is the name of a layout, of the bank's or not.
  layoutName(id: string): string {
    return LAYOUT_BY_ID[id]?.name ?? id
  }

  hasPanel(id: PanelId): boolean {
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
    if (!this.api) {
      // No dock yet (the first-launch page): the dock opens on this layout.
      if (LAYOUT_BY_ID[id]) void this.prefs.set(CURRENT, id)
      return
    }
    if (id === this.layout) return
    this.saveNow()
    this.load(id)
  }

  // resetLayout builds the current layout from its definition again.
  resetLayout() {
    if (!this.api) return
    this.loading = true
    try {
      build(this.api, LAYOUT_BY_ID[this.layout] ?? LAYOUTS[0])
    } finally {
      this.loading = false
    }
    this.saveNow()
    this.changed()
  }

  private load(id: string) {
    const api = this.api
    if (!api) return
    this.loading = true
    try {
      const json = this.prefs.get(saved(id)) as SerializedDockview | undefined
      let restored = false
      if (json && typeof json === 'object' && 'grid' in json) {
        try {
          clearAll(api)
          api.fromJSON(json)
          topHeaders(api)
          restored = true
        } catch (error) {
          console.warn(`The saved ${id} layout did not load; it starts again from its default.`, error)
        }
      }
      if (!restored) build(api, LAYOUT_BY_ID[id] ?? LAYOUTS[0])
    } finally {
      this.loading = false
    }
    this.layout = id
    void this.prefs.set(CURRENT, id)
    this.hideEmptyDocks()
    this.changed()
  }

  private scheduleSave() {
    if (this.loading) return
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.saveNow(), 400)
  }

  // saveNow keeps the current layout's shape in the settings. A panel popped out into its own window
  // is not kept there: the browser would not reopen the window without a click.
  saveNow() {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    if (!this.api || this.loading) return
    const json = this.api.toJSON()
    delete json.popoutGroups
    void this.prefs.set(saved(this.layout), json)
  }

  // ---- panels and docks

  togglePanel(id: PanelId) {
    const panel = this.api?.getPanel(id)
    if (panel) panel.api.close()
    else this.openPanel(id)
  }

  // openPanel shows the panel: where it is, or in its home dock (or the centre) when the layout has
  // no place for it.
  openPanel(id: PanelId) {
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
    const def = PANEL_BY_ID[id]
    if (def.home === 'center') {
      api.addPanel({ id, component: id, title: def.title, position: { referenceGroup: this.centreGroup() } })
    } else {
      const dock = ensureDock(api, def.home)
      this.showDock(def.home)
      api.addPanel({ id, component: id, title: def.title, position: { referenceGroup: dock.id } })
    }
  }

  // openRun picks the run and shows it in the Run layout.
  openRun(key: string) {
    this.selection.pickRun(key)
    this.switchLayout('run')
  }

  // openPlan shows a plan in New run: one being planned or waiting for approval; null, a new goal.
  openPlan(key: string | null) {
    this.selection.pickPlan(key)
    this.switchLayout('new-run')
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

  run(command: Command) {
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
        if (def) this.togglePanel(def.id)
        return
      }
      case 'dock':
        return this.toggleDock(command.side)
      case 'new-run':
        return this.openPlan(null)
      case 'palette':
        return // the command palette is #309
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
    if (!api) return
    if (panel.api.location.type === 'floating') {
      panel.api.moveTo({ group: this.centreGroup(), position: 'center' })
      return
    }
    api.addFloatingGroup(panel, { width: 480, height: 360, position: { top: 80, left: 120 } })
  }

  // popout moves the panel into a window of its own (popout.html); it comes back when that closes.
  async popout(panel: IDockviewPanel) {
    if (!this.api || panel.api.location.type === 'popout') return
    await this.api.addPopoutGroup(panel, { popoutUrl: '/popout.html' })
  }

  moveToDock(panel: IDockviewPanel, side: DockSide | 'center') {
    const api = this.api
    if (!api) return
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
