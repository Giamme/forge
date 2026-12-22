// The workbench's state and commands, for the new shell (contracts 1 to 5): the address shown and its
// history, the page it resolves to, that page's arrangement in dockview, and every docking action, for
// the area bar, the sidebar, the page header, the panel menus and the keyboard alike. React reads it
// through useWorkbench (context.tsx).
//
// Going to an address is the only way the app navigates. It loads the page's arrangement (built from the
// page's roles the first time) and shows the tab the address names; it never adds, moves or closes a
// panel the user placed. The user rearranges freely: each change is kept per page, can be undone, marks
// the page Customized, and Reset puts the default back.
import type { DockviewApi, DockviewGroupPanel, IDockviewPanel, LayoutChangeEvent, SerializedDockview } from 'dockview-react'
import { DEFAULT_UI_SCALE, isUIScale, stepScale, UI_SCALE_KEY } from '@/theme/theme'
import { toast } from '@/components/ui/toast'
import type { PrefsStore } from '@/lib/prefs'
import { HIDDEN_KEY, isHiddenPieces, piece, withPiece } from '@/lib/extension-hidden'
import { isListed, manifestScope } from '@/lib/extensions'
import { SECTIONS, showSection, type SectionId } from '@/lib/settings'
import type { RunState } from '@/lib/status'
import { noteOpened, terminalShown, wantedTerminal, type TerminalInfo } from '@/lib/terminals'
import { format, parse, withQuery, type Address } from './address'
import { narrowWindow } from './narrow'
import { History } from './history'
import { available, type Command, type Direction } from './keys'
import {
  addPanel,
  appAddress,
  areaOf,
  AREA_BY_ID,
  BAR_AREAS,
  buildPage,
  canonical,
  clearAll,
  ensureRegion,
  hasTabsGroup,
  pageAddress,
  pageOfPanel,
  panelsOf,
  partsOf,
  PAGE_BY_ID,
  REGION_SIDE,
  regionOf,
  resolve,
  SCOPE_OF_PAGE,
  TERMINALS_VIEW,
  topHeaders,
  type AreaId,
  type PageDef,
  type PageTab,
  type Region,
  type Resolved,
} from './pages'
import { build as buildTemplate, LAYOUT_BY_ID } from './layouts'
import { planV1 } from './migrate-v1'
import { extensionOf, extensionPanelId, instanceId, isExtensionPanel, registry, type ExtensionApp } from './registry'
import {
  cleanName,
  exportText,
  isExtensionWorkspace,
  LayoutsStore,
  migrate,
  newLayoutId,
  PANELS_VERSION,
  readLayoutFile,
  skippedWords,
  uniqueName,
} from './saved-layouts'
import { FLOATING, withPopoutsHome } from './popouts'
import { Selection } from './selection'
import { describeChange, UNDO_DEPTH, type ChangeKind } from './undo-steps'
import { BAR_VIEWS_KEY, barViewsOf, MAX_BAR_VIEWS, newViewId, type BarView } from './bar-views'
import { BLANK, templateMark, templateOf } from './templates'
import { draggedTab, endTabDrag, isTabDrag } from './tab-drag'
import { focusPanel, keepFocus, takesFocus } from './panel-focus'
import { draggedSession, endSessionDrag, isSessionDrag, launchOf, splitOf, TASK_KIND, taskOf, taskTileId, terminalOf, TILE_KIND, tileId, type TerminalLaunch } from './tiles'
import {
  copyName,
  freeName,
  gridPanels,
  PRESET_BY_ID,
  tile,
  viewId,
  viewsOf,
  VIEWS_KEY,
  type PresetId,
  type TerminalViewDef,
} from './terminal-views'

// appAt is the extension's app an address is in, if any.
function appAt(text: string): ExtensionApp | undefined {
  const a = parse(text)
  return (a && resolve(a)?.app) || undefined
}

// working is the setting that keeps a page's arrangement as the user left it. A setting's name takes only
// a-z, digits, dot, dash and underscore, 64 at most (internal/prefs): a page key's other signs become dots,
// and a key that still does not fit (a project's name, say) is named by its hash.
export function working(key: string): string {
  const safe = key.replace(/[/:@]/g, '.')
  return /^[a-z][a-z0-9._-]{0,58}$/.test(safe) ? `page.${safe}` : `page.h${fnv(key)}`
}

function fnv(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}
const CHANGED = 'pages.changed' // the pages whose arrangement is not their default any more
const LOCKED = 'layouts.locked' // page key → true: the page's panels stay put
const PER_PROJECT = 'layouts.perProject'
const PLACES = 'layouts.places' // page key → panel → where it was when it closed, so it comes back there
const BAR_LABELS = 'bar.labels'
const BAR_APPS = 'bar.apps' // the extensions' apps in the order the user gave their tiles
const SIDEBAR_HIDDEN = 'sidebar.hidden'
const NAV_LAST = 'nav.last' // the last address, and the last of each area
const PICKED_PROJECT = 'projects.picked'
const WORKSPACE_PICKS = 'workspaces.picked' // workspace → the run and project it shows
const WALK = 1000 // runs picked within this many ms of each other are one walk through a list

// InstanceOptions are what a new panel instance starts with, and where it goes (openInstance).
export interface InstanceOptions {
  title?: string
  params?: Record<string, unknown>
  beside?: string // the panel it opens beside
  direction?: 'right' | 'below' | 'left' | 'above' | 'within'
}
// An arrangement carries the version of the panel names it was made with, its tabs group and, on an
// extension's page, the parts the page had (partsOf).
const VERSION_KEY = 'forge_panels'
const TABS_KEY = 'forge_tabs'
const PARTS_KEY = 'forge_parts'
// A panel the app put on a page as the tab of an extension says so in its parameters: once the extension
// is gone, its manifest is no longer there to say what the panel was.
const PAGE_TAB = 'page_tab'

export interface LayoutEntry {
  id: string
  name: string
  user?: true // one of the user's own
  extension?: string // an extension's, by its name
}

// What the store needs of a run: its project, which is its repository (One arrangement per project), and
// its state, which says whether its plan has started.
export interface RunProject {
  key: string
  repo: string | null
  repo_root?: string | null
  state?: RunState
}

const POSITION: Record<Direction, 'left' | 'right' | 'top' | 'bottom'> = { left: 'left', right: 'right', up: 'top', down: 'bottom' }

type DockSide = 'left' | 'right' | 'bottom'

// Place is where a panel was on a page when it closed: a dock and its place among the dock's tabs, a
// group of the main grid (and, should that group be gone, the panel it sat beside and its size), or
// floating over the workbench. away: the app took the panel out, not the user (an extension's tab whose
// extension went), so it comes back there by itself.
export type Place = (
  | { at: 'edge'; side: DockSide; index: number }
  | { at: 'grid'; group: string; index: number; beside?: { panel: string; direction: 'left' | 'right' | 'above' | 'below' }; width?: number; height?: number }
  | { at: 'floating' }
) & { away?: true }

// Step is one change of an arrangement the user can undo: the arrangement before it.
interface Step {
  key: string
  label: string
  kind: ChangeKind | 'reset' | 'tile'
  arrangement: SerializedDockview
  tabs: string | null
  wasChanged: boolean
}

interface NavLast {
  address?: string
  areas?: Partial<Record<AreaId, string>>
  apps?: Record<string, string> // the last address of each extension's app
}

export class WorkbenchStore {
  api: DockviewApi | null = null
  readonly selection: Selection
  readonly saved: LayoutsStore // the user's workspaces
  readonly history: History
  resolved: Resolved | null = null
  key = '' // the arrangement on now
  private parts: string | undefined // what the arrangement on now was made of (partsOf)
  tabsGroup: string | null = null // the group whose tabs the page header draws

  private readonly prefs: PrefsStore
  private version = 0
  private listeners = new Set<() => void>()
  private disposables: { dispose(): void }[] = []
  private saveTimer: ReturnType<typeof setTimeout> | undefined
  private wanted: string | null = null // a panel asked for before the dock was ready
  private loading = false
  private settling = false
  private quiet = false
  // silent: a panel taken out by the app itself (a tile whose terminal ended): no Undo, no place kept.
  private silent = false
  private lockApplied: boolean | null = null
  private projects = new Map<string, string>()
  private knownRuns: Set<string> | null = null
  private knownProjects: readonly string[] | null = null // the newest first
  // The plans that have started: the ones the run list says so of, and the ones started here, which the
  // list calls planned until their first task runs.
  private startedRuns = new Set<string>()
  private startedHere = new Set<string>()
  private before = new Map<string, Place>()
  private closing: { id: string; title: string; place: Place | undefined }[] = []
  private lastClosed: { key: string; ids: string[] } | null = null
  private resizing = false
  private showing = false
  private fill: string | null = null // a workspace just laid out from its template, to keep as it is
  // The page shown is an extension's workspace, before its extension came: empty, and not kept so.
  private waiting = false
  private extensionNames = new Map<string, string>() // the extensions' workspaces seen, by id
  // One Undo history for arrangement changes, newest last, UNDO_DEPTH deep; the change under way.
  private steps: Step[] = []
  private pending: (Omit<Step, 'label' | 'kind'> & { places: Map<string, Place> }) | null = null
  private stepQueued = false
  private restoring = false
  private moving = false // the move from today's shell is under way (or done)
  paletteOpen = false
  keysOpen = false
  movedOpen = false // the "What moved" sheet, asked for again
  barDialog: { mode: 'add'; fromPage?: boolean } | { mode: 'edit'; id: string } | null = null // "Add a view to the bar"

  constructor(prefs: PrefsStore, saved: LayoutsStore = new LayoutsStore(), history: History = new History()) {
    this.prefs = prefs
    this.selection = new Selection(prefs)
    this.saved = saved
    this.history = history
    saved.subscribe(() => this.savedChanged())
    this.moveV1()
    this.nameExtensions()
    registry.subscribe(() => this.registryChanged())
    prefs.subscribe(() => {
      if (this.api && this.lockApplied !== this.locked()) {
        this.applyLock()
        this.changed()
      }
    })
    history.subscribe(() => this.show(history.current()))
    this.selection.subscribe(() => this.selectionChanged())
  }

  // attach takes the dock once it is ready and shows the address: the one the page was opened at, else
  // the last one the user saw.
  attach(api: DockviewApi) {
    this.detach()
    this.api = api
    const changed = () => this.changed()
    this.disposables = [
      api.onDidLayoutChange((event: LayoutChangeEvent) => {
        if (event.reasons.has('structure') || (event.reasons.has('geometry') && this.resizing)) this.markChanged()
        changed()
        this.scheduleSave()
      }),
      api.onDidActivePanelChange(() => {
        this.activeChanged()
        changed()
      }),
      api.onDidActiveGroupChange(changed),
      api.onDidMaximizedGroupChange(() => {
        this.quiet = true
        queueMicrotask(() => (this.quiet = false))
        changed()
      }),
      api.onWillMutateLayout(() => {
        if (!this.loading) this.before = this.places()
        this.closing = []
        if (!this.pending && this.recording()) {
          const arrangement = this.arrangement()
          if (arrangement) this.pending = { key: this.key, arrangement, tabs: this.tabsGroup, wasChanged: this.isChanged(), places: this.before }
        }
      }),
      api.onDidRemovePanel((panel) => {
        if (!this.loading && !this.silent) this.closing.push({ id: panel.id, title: panel.title ?? panel.id, place: this.before.get(panel.id) })
        this.hideEmptyDocks()
        changed()
      }),
      api.onDidMutateLayout(() => {
        this.closed()
        this.queueStep()
      }),
      // A page tab dragged out of the page header: dockview offers its drop zones, and the store moves the
      // panel where it lands.
      api.onUnhandledDragOver((event) => {
        if (isTabDrag(event.nativeEvent) && !this.locked()) event.accept()
        else if (isSessionDrag(event.nativeEvent) && this.resolved?.page.tiles && !this.locked()) event.accept()
      }),
      api.onDidDrop((event) => {
        const session = draggedSession()
        if (session && isSessionDrag(event.nativeEvent)) {
          endSessionDrag()
          return this.dropSession(session, event.group, event.position)
        }
        const panel = draggedTab()
        if (!panel || !isTabDrag(event.nativeEvent)) return
        endTabDrag()
        this.dropFromHeader(panel, event.group, event.position)
      }),
      listen(window, 'pointerdown', (event) => {
        if ((event.target as Element | null)?.closest?.('.dv-sash, [class*="dv-resize-handle-"]')) this.resizing = true
      }),
      listen(window, 'pointerup', () => {
        if (this.resizing) setTimeout(() => (this.resizing = false), 150)
      }),
    ]
    this.lockApplied = null
    this.key = ''
    this.resolved = null
    const start = this.history.hasHash() ? this.history.current() : (parse(this.navLast().address ?? '') ?? { path: ['home'], query: {} })
    this.history.go(start, { replace: true })
    this.show(this.history.current())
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

  // ---- addresses

  // address is the address shown.
  address(): Address {
    return this.history.current()
  }

  // go shows an address (a string such as "#/runs/x/changes", or a parsed one): a new history entry,
  // or with replace, in place of the current one. The address shown already shows again: a panel that has
  // no address of its own may be in front of the tab it names.
  go(target: string | Address, options: { replace?: boolean } = {}) {
    const a = typeof target === 'string' ? parse(target) : target
    if (!a) return
    const here = this.history.current()
    this.history.go(a, options)
    if (this.history.current() === here) this.show(here)
  }

  back() {
    this.history.back()
  }

  forward() {
    this.history.forward()
  }

  // area is the area shown.
  area(): AreaId | null {
    return this.resolved?.page.area ?? areaOf(this.address())
  }

  // appShown is the extension whose own app is the page shown.
  appShown(): ExtensionApp | undefined {
    return this.resolved?.app
  }

  // goArea goes to an area: where the user last was in it, unless that is over, or to its root when it is
  // the area shown. An extension's app is a place of its own, not one of Extensions.
  goArea(id: AreaId) {
    const here = this.area() === id && !this.appShown()
    const last = here ? undefined : this.navLast().areas?.[id]
    this.go(last && !appAt(last) && !this.isOver(last) ? last : AREA_BY_ID[id].root)
  }

  // goApp goes to an extension's app: where the user last was in it, or its first panel when it is shown.
  goApp(extension: string) {
    const app = registry.app(extension)
    if (!app) return
    const last = this.appShown()?.extension === extension ? undefined : this.navLast().apps?.[extension]
    this.go(last && appAt(last)?.extension === extension ? last : appAddress(app))
  }

  // isOver says that what an address showed is over: a plan that has started is a run now, and New run a
  // new goal; a run or a project may be gone since.
  private isOver(address: string): boolean {
    const a = parse(address)
    const r = a && resolve(a)
    if (!r) return false
    const { run, project } = r.params
    const { plan } = a.query
    if (r.page.id === 'new') return !!plan && (this.startedRuns.has(plan) || this.startedHere.has(plan))
    if (r.page.id === 'runs/run') return !!this.knownRuns?.size && !this.knownRuns.has(run)
    if (r.page.id === 'projects/project') return !!project && !this.knowsProject(project)
    if (r.page.id === 'workspaces') return this.workspaceGone(r.params.workspace)
    if (r.page.tiles) return this.viewGone(r.params.view)
    return false
  }

  // workspaceGone: no one has the workspace. An extension's is not here before its extension is.
  private workspaceGone(id: string | undefined): boolean {
    if (!id || this.saved.get(id) || registry.layout(id)) return false
    return isExtensionWorkspace(id) ? registry.complete : this.saved.loaded
  }

  private viewGone(id: string | undefined): boolean {
    return !!id && !this.terminalViews().some((view) => view.id === id)
  }

  // planStarted says that a plan was just approved and started here.
  planStarted(key: string) {
    this.startedHere.add(key)
  }

  private navLast(): NavLast {
    const value = this.prefs.get(NAV_LAST)
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as NavLast) : {}
  }

  // show makes the page show an address: called for every address, from the history. With no dock (the
  // first setup, a forge that cannot be read) what the address names is picked all the same.
  private show(a: Address) {
    if (this.showing) return
    this.showing = true
    try {
      const r = this.api ? null : resolve(a)
      if (r) this.applyParams(r, canonical(a))
      else if (this.api) this.showResolved(a)
    } finally {
      this.showing = false
    }
    this.changed()
  }

  private showResolved(a: Address) {
    const c = canonical(a)
    if (c !== a) {
      this.history.go(c, { replace: true })
      a = c
    }
    let r = resolve(a)
    if (!r) return this.nearest(a, 'There is nothing at that address')
    // A page that shows one run or one project, at an address that names none: the one picked, if any.
    const fill = this.fillItem(r, a)
    if (fill) {
      this.history.go(fill, { replace: true })
      r = resolve(fill)
      if (!r) return
      a = fill
    }
    if (r.page.tiles && this.viewGone(r.params.view)) return this.nearest({ path: ['terminals'], query: {} }, 'That view is gone', true)
    if (r.page.id === 'workspaces' && this.workspaceGone(r.params.workspace)) {
      return this.nearest({ path: ['workspaces'], query: {} }, 'That workspace is gone', true)
    }
    this.applyParams(r, a)
    const key = this.arrangementKey(r)
    if (key !== this.key) {
      this.saveNow()
      this.load(r, key)
    }
    this.resolved = r
    if (r.tab) this.reveal(r.tab.panel, true)
    else this.revealNamed(r)
    this.remember(a, r)
  }

  // revealNamed shows the panel an app's address names when it is no tab of the app: one of its detail pane
  // or drawer.
  private revealNamed(r: Resolved) {
    const named = r.app && extensionPanelId(r.params.extension, r.params.panel)
    if (named && panelsOf(r).includes(named)) this.reveal(named, true)
  }

  // registryChanged follows the extensions: on a project or run page their scoped tabs come and go with
  // them, and a tab the address named before their list came is shown once it has; so is a workspace of
  // theirs. One whose extension went leaves the page, and keeps its arrangement for when it is back. An
  // extension's own page follows its extension.
  private registryChanged() {
    this.nameExtensions()
    const r = this.resolved
    if (r && this.api && !this.loading && !this.showing) {
      const now = resolve(this.history.current())
      const again = now?.page.id === r.page.id ? now : null
      if (r.page.id === 'extensions/panel') {
        if (again) this.extensionChanged(again)
      } else if (SCOPE_OF_PAGE[r.page.id]) {
        if (again?.key === r.key) {
          this.resolved = again
          this.syncScopedTabs(again)
          if (!r.tab && again.tab) this.reveal(again.tab.panel, true)
        }
      } else if (r.page.id === 'workspaces') {
        const { workspace } = r.params
        if (this.workspaceGone(workspace)) {
          const name = this.extensionNames.get(workspace)
          return this.leave('workspaces', name ? `${name} is gone with its extension` : 'That workspace is gone')
        }
        if (this.waiting && registry.layout(workspace)) {
          this.key = ''
          return this.show(this.address())
        }
      }
    }
    this.changed()
  }

  // extensionChanged lays the page of an extension out again once its panels are other ones: the
  // extensions' list came after the page, the extension became an app or stopped being one, or it was
  // turned off. An arrangement the user made stays as it is.
  private extensionChanged(r: Resolved) {
    const key = this.arrangementKey(r)
    const parts = partsOf(r)
    if (key === this.key && (!parts || parts === this.parts || this.isChanged(key))) {
      this.resolved = r
      return
    }
    this.saveNow()
    this.load(r, key)
    this.resolved = r
    if (r.tab) this.reveal(r.tab.panel, true)
    else this.revealNamed(r)
    this.remember(this.history.current(), r)
  }

  // nameExtensions remembers the names of the extensions' workspaces, for when one is gone.
  private nameExtensions() {
    for (const { id, name } of registry.layouts()) this.extensionNames.set(id, name)
  }

  // syncScopedTabs puts each extension tab of a project or run page among its tabs, behind the one in
  // front, and takes out the ones whose extension is off, gone or hidden from that page. It is the app's
  // doing: no Undo, no notice, and the page is no more Customized than it was.
  private syncScopedTabs(r: Resolved) {
    this.quietly(() => this.syncScopedTabsNow(r))
    this.settle()
  }

  private syncScopedTabsNow(r: Resolved) {
    const api = this.api
    const scope = SCOPE_OF_PAGE[r.page.id]
    if (!api || !scope) return
    const want = new Set(r.tabs.filter((t) => t.extension).map((t) => t.panel))
    for (const id of want) {
      if (!api.getPanel(id)) {
        const place = this.placeOf(id)
        if (place && !place.away) continue // the user closed it on this page
        this.addTab(api, id, place)
      }
      const panel = api.getPanel(id)
      if (panel && !panel.params?.[PAGE_TAB]) panel.api.updateParameters({ [PAGE_TAB]: true })
    }
    for (const panel of [...api.panels]) {
      const from = extensionOf(panel.id)
      if (!from || want.has(panel.id) || !(panel.params?.[PAGE_TAB] || manifestScope(panel.id) === scope)) continue
      // An extension that is not listed is gone only once the list is complete.
      if (!isListed(from.extension) && !registry.complete) continue
      const place = this.places().get(panel.id)
      if (place) this.keepPlaces({ [panel.id]: { ...place, away: true } })
      this.removeQuietly(panel.id)
    }
  }

  // addTab puts an extension's tab on the page, behind the one in front: where it was when it left with
  // its extension, else among the page's tabs. A dock the user hid stays hidden.
  private addTab(api: DockviewApi, id: string, place: Place | undefined) {
    const side = place?.at === 'edge' ? place.side : null
    const dock = side && api.getEdgeGroup(side)
    const hidden = !!dock && !!api.getGroup(dock.id)?.panels.length && !this.dockVisible(side)
    const group = this.tabsGroup && api.getGroup(this.tabsGroup) ? this.tabsGroup : null
    this.inactive = true
    try {
      if (!this.reopen(id, place)) this.add(api, id, group ? { referenceGroup: group } : undefined)
    } finally {
      this.inactive = false
    }
    if (hidden) api.setEdgeGroupVisible(side, false)
  }

  // nearest goes to the nearest address above a that shows something, with a notice.
  private nearest(a: Address, words: string, exact = false) {
    let path = exact ? a.path : a.path.slice(0, -1)
    while (path.length && !resolve({ path, query: {} })) path = path.slice(0, -1)
    const to: Address = path.length ? { path, query: {} } : { path: ['home'], query: {} }
    toast.add({ title: words, description: `Showing ${format(to)} instead.`, data: { lamp: 'amber' } })
    this.history.go(to, { replace: true })
    this.showResolved(to)
  }

  // leave goes from the page of an item that is gone to its area's root, in place, and says so if asked.
  private leave(area: AreaId, words?: string) {
    this.go(AREA_BY_ID[area].root, { replace: true })
    if (words) toast.add({ title: words, description: `Showing ${format(this.address())} instead.`, data: { lamp: 'amber' } })
  }

  // runGone leaves the page of a run forge no longer has. The run's own read says so (RunStrip): the run
  // list alone may only be older than the run.
  runGone(key: string) {
    this.dropRun(key, 'That run is gone')
  }

  // runDeleted leaves the page of a run the user just deleted.
  runDeleted(key: string) {
    this.dropRun(key)
  }

  private dropRun(key: string, words?: string) {
    if (this.resolved?.page.id === 'runs/run' && this.resolved.params.run === key) this.leave('runs', words)
    if (this.selection.get().run === key) this.selection.pickRun(null)
  }

  // projectGone leaves the page of a project forge no longer has, as its own read says (ProjectStrip).
  projectGone(id: string) {
    if (this.prefs.get(PICKED_PROJECT) === id) void this.prefs.set(PICKED_PROJECT, undefined)
    if (this.resolved?.page.id === 'projects/project' && this.resolved.params.project === id) this.leave('projects', 'That project is gone')
  }

  // fillItem is the address a page needs to name its item, when it names none and one is picked.
  private fillItem(r: Resolved, a: Address): Address | null {
    if (r.page.needs === 'run' && !r.params.run) {
      const run = this.selection.get().run
      if (run && (!this.knownRuns || this.knownRuns.has(run))) return pageAddress(r.page, { run }, r.tab?.id ?? this.lastTab(r.page), { task: this.selection.get().task })
    }
    if (r.page.needs === 'project' && !r.params.project) {
      const project = this.projectToShow()
      if (project) return pageAddress(r.page, { project }, r.tab?.id ?? null)
    }
    if (r.page.id === 'workspaces' && !r.params.workspace) {
      const first = this.workspaces()[0]
      if (first) return pageAddress(r.page, { workspace: first.id }, null, this.workspacePicks()[first.id] ?? {})
    }
    // A workspace shows its own run and project: the ones it showed last, when the address names none.
    if (r.page.id === 'workspaces' && r.params.workspace && !a.query.run && !a.query.project) {
      const picks = this.workspacePicks()[r.params.workspace]
      if (picks && (picks.run || picks.project)) return withQuery(a, picks)
    }
    if (r.page.tiles && !r.params.view) return pageAddress(r.page, { view: this.terminalViews()[0].id })
    return null
  }

  // lastTab is the tab a page showed last.
  private lastTab(page: PageDef): string | null {
    const last = this.navLast().areas?.[page.area]
    const a = last ? parse(last) : null
    const r = a ? resolve(a) : null
    return r && r.page.id === page.id ? (r.tab?.id ?? null) : null
  }

  // applyParams puts what the address names in the selection: the run and task, the project, the plan
  // or chat, the settings section.
  private applyParams(r: Resolved, a: Address) {
    const { run, project, section } = r.params
    if (run) this.selection.pickTask(a.query.task ?? null, run)
    if (project && this.knowsProject(project)) this.pickProject(project)
    if (r.page.id === 'workspaces' && r.params.workspace) {
      const { run: shows, project: in_ } = a.query
      if (shows && shows !== this.selection.get().run) this.selection.pickRun(shows)
      if (in_) this.pickProject(in_)
      this.keepPicks(r.params.workspace, { run: shows, project: in_ })
    }
    if (r.page.id === 'new') {
      // New run's address names its plan at every step: one that names none is about a new goal.
      this.selection.pickPlan(a.query.plan ?? null)
      if ('chat' in a.query || r.tab?.id === 'chat') this.selection.pickChat(a.query.chat ?? null)
    }
    if (r.page.id === 'settings' && section && SECTIONS.some((s) => s.id === section)) queueMicrotask(() => showSection(section as SectionId))
  }

  // remember keeps the address as the last one, and the last of its area or its app. The page of an
  // extension that is not here (yet) may turn out to be an app's: it is the last of neither.
  private remember(a: Address, r: Resolved) {
    const last = this.navLast()
    const text = format(a)
    const next: NavLast = { ...last, address: text }
    if (r.app) next.apps = { ...last.apps, [r.app.extension]: text }
    else if (partsOf(r) !== '') next.areas = { ...last.areas, [r.page.area]: text }
    if (JSON.stringify(next) !== JSON.stringify(last)) void this.prefs.set(NAV_LAST, next)
  }

  // tabAddress is the address of a tab of the page shown: of the same run and task, the same plan or
  // chat, the same run filter.
  tabAddress(tabId: string): Address | null {
    const r = this.resolved
    if (!r) return null
    const { task, plan, chat, show, model } = this.address().query
    const kept = r.page.id === 'runs/run' ? { task } : r.page.id === 'new' ? { plan, chat } : r.page.id === 'runs/all' ? { show, model } : {}
    return pageAddress(r.page, r.params, tabId, kept)
  }

  // leaveRunFilter takes the run filter All runs' address names out of it: the user changed it.
  leaveRunFilter() {
    const a = this.address()
    if (this.resolved?.page.id === 'runs/all' && (a.query.show || a.query.model)) this.go(withQuery(a, { show: null, model: null }), { replace: true })
  }

  // activeChanged follows a panel brought to the front in the tabs group: the address names its tab.
  private activeChanged() {
    const r = this.resolved
    const api = this.api
    if (!r || !api || this.loading || this.showing) return
    const active = api.activePanel
    if (!active || active.group.id !== this.tabsGroup) return
    const t = r.tabs.find((tab) => tab.panel === active.id)
    if (!t || t.id === r.tab?.id) return
    const to = this.tabAddress(t.id)
    if (to) this.history.go(to, { replace: true })
  }

  // selectionChanged keeps the address naming the run and task picked, when the page shows one: a task in
  // place of the address, another run as a page of its own in the history, so Back returns to the run
  // before. A list of runs walked with the arrows leaves only the run it stopped at.
  private walkedAt = 0

  private selectionChanged() {
    const r = this.resolved
    if (r && !this.showing && r.page.id === 'workspaces' && r.params.workspace) {
      // A workspace's address names the run it shows.
      const run = this.selection.get().run ?? undefined
      const a = this.address()
      if (run === a.query.run) return
      this.keepPicks(r.params.workspace, { run, project: a.query.project })
      return this.history.go(withQuery(a, { run: run ?? null }), { replace: true })
    }
    if (!r || this.showing || r.page.id !== 'runs/run') return
    const { run, task } = this.selection.get()
    const a = this.address()
    if (run && run !== r.params.run) {
      const walking = Date.now() - this.walkedAt < WALK
      this.walkedAt = Date.now()
      return this.history.go(pageAddress(r.page, { run }, r.tab?.id ?? null, { task }), { replace: walking })
    }
    if ((task ?? undefined) !== a.query.task) this.history.go(withQuery(a, { task }), { replace: true })
  }

  // ---- what is shown

  page(): PageDef | null {
    return this.resolved?.page ?? null
  }

  hasPanel(id: string): boolean {
    return !!this.api?.getPanel(id)
  }

  activePanel(): IDockviewPanel | undefined {
    return this.api?.activePanel
  }

  // frontTab is the page's tab in front: the one the address names, else the one whose panel is in
  // front of the tabs group (a bare page address shows the tab the page last had in front).
  frontTab(): PageTab | null {
    const r = this.resolved
    if (!r) return null
    if (r.tab) return r.tab
    const front = this.tabsGroup ? this.api?.getGroup(this.tabsGroup)?.activePanel?.id : undefined
    return r.tabs.find((t) => t.panel === front || t.holds?.includes(front ?? '')) ?? null
  }

  // frontPanel is the panel in front of the page's tabs, on the dock or not.
  frontPanel(): IDockviewPanel | undefined {
    return (this.tabsGroup && this.api?.getGroup(this.tabsGroup)?.activePanel) || undefined
  }

  // tabPanels are the panels of the tabs group, in order: what the page header's tabs show.
  tabPanels(): IDockviewPanel[] {
    const group = this.tabsGroup ? this.api?.getGroup(this.tabsGroup) : undefined
    return group && group.api.location.type === 'grid' ? [...group.panels] : []
  }

  // addedTabs are the panels among the page's tabs that are none of its own: the user added them. New
  // run's header draws them after its steps.
  addedTabs(): IDockviewPanel[] {
    const own = new Set(this.resolved?.tabs.map((t) => t.panel))
    return this.tabPanels().filter((panel) => !own.has(panel.id))
  }

  // shows: a panel in front of its group, with its region open.
  shows(id: string): boolean {
    const panel = this.api?.getPanel(id)
    // A panel a tab draws inside it shows when that tab does.
    const holder = !panel && this.resolved?.tabs.find((t) => t.holds?.includes(id))
    if (holder) return this.shows(holder.panel)
    if (!panel || !panel.api.isVisible) return false
    const location = panel.api.location
    return location.type !== 'edge' || this.dockVisible(location.position as DockSide)
  }

  // showsRun: the page shows a panel that follows the picked run.
  showsRun(): boolean {
    return !!this.api?.panels.some((panel) => registry.get(panel.id)?.needsRun && this.shows(panel.id))
  }

  dockVisible(side: DockSide): boolean {
    const api = this.api
    return !!api?.getEdgeGroup(side) && api.isEdgeGroupVisible(side)
  }

  // ---- regions

  regionShown(region: Region | 'sidebar'): boolean {
    // A narrow window's sidebar lays over the page, open only when asked for (Z28).
    if (region === 'sidebar') return this.resolved?.page.sidebar !== false && (narrowWindow.sidebarOver() ? narrowWindow.isSidebarOpen() : this.prefs.get(SIDEBAR_HIDDEN) !== true)
    return this.dockVisible(REGION_SIDE[region])
  }

  // regionUsed: the region holds a panel, shown or hidden.
  regionUsed(region: Region): boolean {
    return (this.api?.getEdgeGroup(REGION_SIDE[region]) && this.api.groups.some((g) => g.api.location.type === 'edge' && g.api.location.position === REGION_SIDE[region] && g.panels.length > 0)) ?? false
  }

  hasSidebar(): boolean {
    return this.resolved?.page.sidebar !== false
  }

  // toggleRegion shows or hides the sidebar, the detail pane or the drawer. Not a change to the page's
  // arrangement: it does not mark the page Customized.
  toggleRegion(region: Region | 'sidebar') {
    if (region === 'sidebar') {
      if (narrowWindow.sidebarOver()) narrowWindow.setSidebarOpen(!narrowWindow.isSidebarOpen())
      else void this.prefs.set(SIDEBAR_HIDDEN, this.regionShown('sidebar'))
      this.changed()
      return
    }
    const api = this.api
    if (!api) return
    const side = REGION_SIDE[region]
    if (!api.getEdgeGroup(side)) {
      ensureRegion(api, region)
      this.showDock(side)
    } else if (api.isEdgeGroupVisible(side)) {
      api.setEdgeGroupVisible(side, false)
    } else {
      this.showDock(side)
    }
    this.changed()
    this.scheduleSave()
  }

  // ---- arrangements

  // arrangementKey is the key the page's arrangement is kept under: per project too, when the user
  // wants one arrangement per project.
  private arrangementKey(r: Resolved): string {
    if (!this.perProject() || !r.page.needs) return r.key
    const project = r.page.needs === 'run' ? this.projectOf(r.params.run ?? null) : (r.params.project ?? null)
    return project ? `${r.key}@${project}` : r.key
  }

  private load(r: Resolved, key: string) {
    const api = this.api
    if (!api) return
    this.loading = true
    let skipped: string[] = []
    const workspace = r.page.id === 'workspaces' ? r.params.workspace : undefined
    try {
      const sources: [unknown, number][] = []
      const shape = this.prefs.get(working(key))
      if (shape && typeof shape === 'object') sources.push([shape, versionOf(shape)])
      const own = workspace ? this.saved.get(workspace) : undefined
      if (own) sources.push([own.arrangement, own.panels])
      const extension = workspace ? registry.layout(workspace) : undefined
      if (extension) sources.push([structuredClone(extension.arrangement), extension.panels])
      this.waiting = !!workspace && isExtensionWorkspace(workspace) && !sources.length
      let restored = false
      const parts = partsOf(r)
      this.parts = parts
      for (const [json, version] of sources) {
        const tabs = (json as Record<string, unknown>)[TABS_KEY]
        // Kept from before the extension changed its panels, and not the user's own: laid out anew.
        const had = (json as Record<string, unknown>)[PARTS_KEY]
        if (parts && typeof had === 'string' && had !== parts && !this.isChanged(key)) continue
        const migrated = migrate(json, version, undefined, undefined, true)
        if (!migrated) continue
        try {
          clearAll(api)
          const arrangement = migrated.arrangement as unknown as Record<string, unknown>
          delete arrangement[VERSION_KEY]
          delete arrangement[TABS_KEY]
          delete arrangement[PARTS_KEY]
          api.fromJSON(migrated.arrangement)
          topHeaders(api)
          dropEmptyGroups(api)
          skipped = migrated.skipped
          this.tabsGroup = this.tabsGroupOf(r, tabs)
          restored = true
          if (typeof had === 'string') this.parts = had
          break
        } catch (error) {
          console.warn(`The ${r.page.title} page did not load as it was kept.`, error)
        }
      }
      const template = !restored && own ? templateOf(own.arrangement) : null
      if (template && own) {
        // A workspace made from a template: laid out now, and kept so.
        clearAll(api)
        if (template !== BLANK) buildTemplate(api, LAYOUT_BY_ID[template])
        topHeaders(api)
        this.tabsGroup = null
        this.fill = own.id
      } else if (!restored) this.tabsGroup = buildPage(api, r) // a workspace has no roles: empty
    } finally {
      this.loading = false
    }
    this.key = key
    this.hideEmptyDocks()
    this.applyLock()
    this.applyTabsHeader()
    this.syncScopedTabs(r)
    if (this.fill) this.keepFilled(this.fill)
    if (skipped.length) toast.add({ title: `This page lost a panel`, description: skippedWords(skipped), data: { lamp: 'amber' } })
  }

  // tabsGroupOf is the tabs group of the arrangement on now: the one it says, else the grid group holding
  // the page's first tab, else the first grid group. None on a page whose header draws no tabs, whatever
  // its arrangement says (one made of a page's, or kept by an earlier build).
  private tabsGroupOf(r: Resolved, said: unknown): string | null {
    const api = this.api
    if (!api || !hasTabsGroup(r.page)) return null
    if (typeof said === 'string' && api.getGroup(said)) return said
    for (const t of r.tabs) {
      const panel = api.getPanel(t.panel)
      if (panel && panel.api.location.type === 'grid') return panel.group.id
    }
    return api.groups.find((g) => g.api.location.type === 'grid')?.id ?? null
  }

  // applyTabsHeader hides the dockview header of the tabs group: the page header draws its tabs.
  applyTabsHeader() {
    const api = this.api
    if (!api) return
    for (const group of api.groups) {
      const hide = group.id === this.tabsGroup && group.api.location.type === 'grid'
      if (group.header.hidden !== hide) group.header.hidden = hide
    }
  }

  private settle() {
    this.settling = true
    queueMicrotask(() => (this.settling = false))
  }

  // arrangement is the dock's shape now, as it is kept: panels popped out into windows of their own are
  // where they came from.
  arrangement(): SerializedDockview | null {
    return this.api && withPopoutsHome(this.api.toJSON(), this.tabsGroup)
  }

  private changedPages(): string[] {
    const value = this.prefs.get(CHANGED)
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  }

  // isChanged: the page's arrangement is not its default any more (Customized).
  isChanged(key = this.key): boolean {
    return this.changedPages().includes(key)
  }

  // markChanged marks the page Customized after a change of the user's (forced: one the user asked for,
  // even while the page settles).
  private markChanged(forced = false) {
    if ((!forced && (this.settling || this.quiet)) || this.loading || this.showing || !this.api || !this.key) return
    this.applyTabsHeader()
    const list = this.changedPages()
    if (list.includes(this.key)) return
    void this.prefs.set(CHANGED, [...list, this.key])
    this.changed()
  }

  private clearChanged(key: string) {
    const list = this.changedPages()
    if (list.includes(key)) void this.prefs.set(CHANGED, list.filter((other) => other !== key))
  }

  // resetPage brings the page back to its default: a page to its roles, a workspace to its saved shape.
  // Undo in its notice puts the arrangement it replaced back.
  resetPage() {
    const api = this.api
    const r = this.resolved
    if (!api || !r) return
    const key = this.key
    const before = this.arrangement()
    const tabsBefore = this.tabsGroup
    const wasChanged = this.isChanged(key)
    void this.prefs.set(working(key), undefined)
    this.key = ''
    this.load(r, key)
    if (r.tab) this.reveal(r.tab.panel, true)
    this.clearChanged(key)
    this.forgetPlaces(key)
    this.lastClosed = null
    this.saveNow()
    this.changed()
    if (before) {
      const step = this.pushStep({ key, label: `Reset ${this.pageName()}`, kind: 'reset', arrangement: before, tabs: tabsBefore, wasChanged })
      toast.add({ title: step.label, actionProps: { children: 'Undo', onClick: () => this.undoTo(step) } })
    }
  }

  // ---- Undo (Z26)

  // recording: a change of the dock now is the user's, to keep as an Undo step.
  private recording(): boolean {
    return !!this.api && !!this.key && !this.loading && !this.showing && !this.silent && !this.restoring && !this.settling && !this.quiet
  }

  private queueStep() {
    if (!this.pending || this.stepQueued) return
    this.stepQueued = true
    queueMicrotask(() => {
      this.stepQueued = false
      this.commitStep()
    })
  }

  // commitStep keeps the change just made as a step, once the dock is done with it; a move says so with
  // Undo in its notice (a close has its own notice).
  private commitStep() {
    const p = this.pending
    this.pending = null
    if (!p || !this.api || p.key !== this.key || this.loading) return
    const change = describeChange(p.places, this.places(), (id) => this.api?.getPanel(id)?.title ?? registry.get(id)?.title ?? id)
    if (!change) return
    const step = this.pushStep({ key: p.key, label: change.label, kind: change.kind, arrangement: p.arrangement, tabs: p.tabs, wasChanged: p.wasChanged })
    if (change.kind === 'move') toast.add({ title: change.label, actionProps: { children: 'Undo', onClick: () => this.undoTo(step) } })
    this.changed()
  }

  // quietly makes a change of the app's own (a tile started again, a run's tasks joining its view, an
  // extension's tabs): no Undo step.
  private quietly<T>(change: () => T): T {
    const was = this.restoring
    this.restoring = true
    try {
      return change()
    } finally {
      this.restoring = was
    }
  }

  private pushStep(step: Step): Step {
    this.steps = [...this.steps, step].slice(-UNDO_DEPTH)
    return step
  }

  private lastStep(): Step | null {
    for (let i = this.steps.length - 1; i >= 0; i--) if (this.steps[i].key === this.key) return this.steps[i]
    return null
  }

  canUndo(): boolean {
    return !!this.lastStep()
  }

  // undoLabel is what Undo would undo on this page: "Moved Changes beside Tasks".
  undoLabel(): string | null {
    return this.lastStep()?.label ?? null
  }

  undo() {
    const step = this.lastStep()
    if (step) this.undoTo(step)
  }

  // undoTo puts the page back as it was before step: that change and the page's later ones are undone.
  undoTo(step: Step) {
    const at = this.steps.indexOf(step)
    if (at < 0 || step.key !== this.key || !this.api) return
    this.steps = this.steps.filter((s, i) => i < at || s.key !== step.key)
    this.lastClosed = null
    this.undoReset(step.key, step.arrangement, step.tabs, step.wasChanged)
  }

  private undoReset(key: string, arrangement: SerializedDockview, tabs: string | null, wasChanged: boolean) {
    const api = this.api
    if (!api || this.key !== key) return
    this.loading = true
    try {
      clearAll(api)
      api.fromJSON(arrangement)
      topHeaders(api)
      this.tabsGroup = this.resolved && this.tabsGroupOf(this.resolved, tabs)
    } catch (error) {
      console.warn('The page did not come back as it was.', error)
    } finally {
      this.loading = false
    }
    this.hideEmptyDocks()
    this.applyTabsHeader()
    if (this.resolved) this.syncScopedTabs(this.resolved)
    if (wasChanged) {
      const list = this.changedPages()
      if (!list.includes(key)) void this.prefs.set(CHANGED, [...list, key])
    } else this.clearChanged(key)
    this.saveNow()
    this.changed()
  }

  // pageName is the page's name as notices say it: "the Run page", a workspace's name.
  pageName(): string {
    const r = this.resolved
    if (!r) return 'this page'
    if (r.page.id === 'workspaces' && r.params.workspace) return this.workspaceName(r.params.workspace)
    if (r.app) return `the ${r.app.title} page`
    if (r.page.id === 'extensions/panel') {
      const def = registry.get(`ext.${r.params.extension}.${r.params.panel}`)
      return `the ${(def && isExtensionPanel(def) && def.extensionName) || r.params.extension} page`
    }
    return `the ${r.page.title} page`
  }

  private scheduleSave() {
    if (this.loading) return
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.saveNow(), 400)
  }

  // saveNow keeps the page's arrangement, with the version of the panel names and its tabs group. The page
  // of an extension that is not here holds what an address named, and no arrangement to keep.
  saveNow() {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    if (!this.api || this.loading || !this.key || this.waiting || this.parts === '') return
    const json = this.arrangement()
    if (json) void this.prefs.set(working(this.key), { ...json, [VERSION_KEY]: PANELS_VERSION, [TABS_KEY]: this.tabsGroup ?? undefined, [PARTS_KEY]: this.parts })
  }

  // ---- workspaces

  // workspaces are the user's workspaces, then the extensions'.
  workspaces(): LayoutEntry[] {
    return [
      ...this.saved.list().map(({ id, name }): LayoutEntry => ({ id, name, user: true })),
      ...registry.layouts().map(({ id, name, extension }): LayoutEntry => ({ id, name, extension })),
    ]
  }

  workspaceName(id: string): string {
    const name = this.saved.get(id)?.name ?? registry.layout(id)?.name ?? this.extensionNames.get(id)
    return name ?? (isExtensionWorkspace(id) && !registry.complete ? "An extension's workspace" : id)
  }

  // workspaceComing: the workspace shown is an extension's, and its extension is still being read.
  workspaceComing(): boolean {
    return this.waiting && !registry.complete
  }

  names(except?: string): string[] {
    return this.saved
      .list()
      .filter((l) => l.id !== except)
      .map((l) => l.name)
  }

  nameProblem(name: string, except?: string): string | null {
    const clean = cleanName(name)
    if (!clean) return 'Give the workspace a name.'
    if (this.names(except).some((other) => other.toLowerCase() === clean.toLowerCase())) return 'Another workspace has that name.'
    return null
  }

  // saveAsWorkspace makes a workspace of the user's from this page as it is, and goes to it. The page
  // keeps its arrangement.
  async saveAsWorkspace(name: string, go = true): Promise<string> {
    const arrangement = this.arrangement()
    if (!arrangement) throw new Error('The workbench is not ready.')
    const id = newLayoutId()
    await this.saved.put(id, cleanName(name), arrangement)
    this.saveNow()
    void this.prefs.set(working(`workspace:${id}`), { ...arrangement, [VERSION_KEY]: PANELS_VERSION })
    if (go) this.go(`#/workspaces/${id}`)
    return id
  }

  // saveWorkspace keeps the workspace shown as it is now, as its saved shape.
  async saveWorkspace(): Promise<void> {
    const id = this.resolved?.page.id === 'workspaces' ? this.resolved.params.workspace : undefined
    const own = id ? this.saved.get(id) : undefined
    const arrangement = this.arrangement()
    if (!own || !arrangement) return
    await this.saved.put(own.id, own.name, arrangement)
    this.saveNow()
    this.clearChanged(this.key)
    this.changed()
  }

  async renameWorkspace(id: string, name: string): Promise<void> {
    const own = this.saved.get(id)
    if (!own) return
    await this.saved.put(id, cleanName(name), own.arrangement as SerializedDockview, own.panels)
    this.changed()
  }

  // newWorkspace makes a workspace of the user's and goes to it: blank, laid out from a template (one of
  // today's layouts), or a copy of a workspace, the user's or an extension's, as it is now.
  async newWorkspace(name: string, from: { template: string } | { copy: string } | { blank: true }): Promise<string> {
    const id = newLayoutId()
    let arrangement: Record<string, unknown> = templateMark(BLANK)
    let panels = PANELS_VERSION
    let places: unknown
    if ('template' in from) arrangement = templateMark(from.template)
    else if ('copy' in from) {
      const own = this.saved.get(from.copy)
      const extension = registry.layout(from.copy)
      const left = this.prefs.get(working(`workspace:${from.copy}`))
      const shape = from.copy === this.workspaceShown() ? this.arrangement() : left && typeof left === 'object' ? left : (own?.arrangement ?? extension?.arrangement)
      if (!shape) throw new Error('That workspace is gone.')
      arrangement = withPopoutsHome(structuredClone(shape) as SerializedDockview) as unknown as Record<string, unknown>
      panels = shape === own?.arrangement ? own.panels : shape === extension?.arrangement ? extension.panels : shape === left ? versionOf(left) : PANELS_VERSION
      places = this.allPlaces()[`workspace:${from.copy}`]
    }
    await this.saved.put(id, uniqueName(cleanName(name), this.names()), arrangement as unknown as SerializedDockview, panels)
    if (places) void this.prefs.set(PLACES, { ...this.allPlaces(), [`workspace:${id}`]: structuredClone(places) })
    this.go(`#/workspaces/${id}`)
    return id
  }

  // freeName is name, or name 2, name 3... when a workspace of the user's has it.
  freeName(name: string): string {
    return uniqueName(cleanName(name), this.names())
  }

  // copyNameOf is the name a copy of the workspace takes.
  copyNameOf(id: string): string {
    return uniqueName(`${this.workspaceName(id)} copy`, this.names())
  }

  // workspaceShown is the workspace on the page, if one is.
  workspaceShown(): string | undefined {
    return this.resolved?.page.id === 'workspaces' ? this.resolved.params.workspace : undefined
  }

  // deleteWorkspace deletes one of the user's workspaces, with Undo in its notice: Undo brings it back
  // as it was, its arrangement as left and its places too.
  async deleteWorkspace(id: string): Promise<void> {
    const own = this.saved.get(id)
    if (!own) return
    const key = `workspace:${id}`
    const left = id === this.workspaceShown() ? this.arrangement() : this.prefs.get(working(key))
    const places = this.allPlaces()[key]
    const changed = this.isChanged(key)
    await this.saved.remove(id)
    this.forget(key)
    toast.add({
      title: `Deleted ${own.name}`,
      description: 'Pins to it on the bar stay, and say it is gone.',
      actionProps: {
        children: 'Undo',
        onClick: () => {
          void this.saved.put(own.id, own.name, own.arrangement as SerializedDockview, own.panels).then(() => {
            if (left && typeof left === 'object') void this.prefs.set(working(key), left)
            if (places) void this.prefs.set(PLACES, { ...this.allPlaces(), [key]: places })
            if (changed && !this.isChanged(key)) void this.prefs.set(CHANGED, [...this.changedPages(), key])
            this.go(`#/workspaces/${id}`)
          })
        },
      },
    })
  }

  // workspacePicks are the run and project each workspace showed last (setting workspaces.picked).
  private workspacePicks(): Record<string, { run?: string; project?: string }> {
    const value = this.prefs.get(WORKSPACE_PICKS)
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, { run?: string; project?: string }>) : {}
  }

  private keepPicks(id: string, picks: { run?: string; project?: string }) {
    const all = this.workspacePicks()
    const now = all[id] ?? {}
    if (now.run === picks.run && now.project === picks.project) return
    const next = { ...all }
    if (picks.run || picks.project) next[id] = { ...(picks.run ? { run: picks.run } : {}), ...(picks.project ? { project: picks.project } : {}) }
    else delete next[id]
    void this.prefs.set(WORKSPACE_PICKS, next)
  }

  // keepFilled keeps a workspace just laid out from its template as its arrangement.
  private keepFilled(id: string) {
    this.fill = null
    const own = this.saved.get(id)
    const arrangement = this.arrangement()
    if (!own || !arrangement) return
    this.saved.put(id, own.name, arrangement).catch((error: unknown) => console.warn(`${own.name} was not kept:`, error))
  }

  // ---- the move from today's shell (Z24, migrate-v1.ts)

  // moveV1 makes the move once the settings and the user's layouts are in; once a session. Should it
  // fail half way, today's settings are still there and the next launch makes it again.
  private moveV1() {
    if (this.moving || !this.prefs.loaded || !this.saved.loaded || this.saved.readOnly) return
    const plan = planV1((key) => this.prefs.get(key), this.prefs.keys(), this.saved.list())
    if (!plan) return
    this.moving = true
    void (async () => {
      try {
        for (const w of plan.workspaces) await this.saved.put(w.id, w.name, w.arrangement as unknown as SerializedDockview, w.panels)
      } catch (error) {
        console.warn('Your layouts did not move to Workspaces:', error)
        return
      }
      for (const [key, value] of plan.set) void this.prefs.set(key, value)
      this.changed()
    })()
  }

  private forget(key: string) {
    void this.prefs.set(working(key), undefined)
    this.forgetPlaces(key)
    this.clearChanged(key)
  }

  private savedChanged() {
    this.moveV1()
    const shown = this.workspaceShown()
    // A workspace of the user's deleted in another window. An extension's comes and goes in registryChanged.
    if (this.api && shown && !isExtensionWorkspace(shown) && this.workspaceGone(shown)) {
      this.forget(this.key)
      this.key = '' // nothing kept for the workspace that went
      this.go('#/workspaces', { replace: true })
      return
    }
    this.changed()
  }

  exportPage(): { name: string; text: string } | null {
    const arrangement = this.arrangement()
    if (!arrangement) return null
    const r = this.resolved
    const name = r?.page.id === 'workspaces' && r.params.workspace ? this.workspaceName(r.params.workspace) : (r?.page.title ?? 'Workspace')
    return { name, text: exportText(name, arrangement) }
  }

  async importWorkspace(text: string): Promise<{ name: string; skipped: string[] }> {
    const file = readLayoutFile(text)
    if (typeof file === 'string') throw new Error(file)
    const name = uniqueName(file.name, this.names())
    const id = newLayoutId()
    await this.saved.put(id, name, file.arrangement)
    this.go(`#/workspaces/${id}`)
    return { name, skipped: file.skipped }
  }

  // ---- lock

  private lockedPages(): Record<string, boolean> {
    const value = this.prefs.get(LOCKED)
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, boolean>) : {}
  }

  // locked: this page's panels stay put (no drag, no close, no move by key or menu).
  locked(key = this.key): boolean {
    return this.lockedPages()[key] === true
  }

  setLocked(on: boolean) {
    const all = { ...this.lockedPages() }
    if (on) all[this.key] = true
    else delete all[this.key]
    void this.prefs.set(LOCKED, all)
    this.applyLock()
    this.changed()
  }

  // lockedKeys are the pages that are locked, by their arrangement's key, with their names.
  lockedKeys(): { key: string; name: string }[] {
    return Object.keys(this.lockedPages())
      .filter((key) => this.lockedPages()[key] === true)
      .map((key) => ({ key, name: this.keyName(key) }))
  }

  unlock(key: string) {
    const all = { ...this.lockedPages() }
    if (!(key in all)) return
    delete all[key]
    void this.prefs.set(LOCKED, all)
    if (key === this.key) this.applyLock()
    this.changed()
  }

  // keyName is the name of the page an arrangement's key is of: "Run", a workspace's, "Terminals: Scratch".
  keyName(key: string): string {
    const [page, project] = key.split('@')
    const of = project ? ` (${project})` : ''
    if (page.startsWith('workspace:')) return this.workspaceName(page.slice('workspace:'.length)) + of
    if (page.startsWith('terminals/')) {
      const view = this.terminalViews().find((v) => v.id === page.slice('terminals/'.length))
      return `Terminals: ${view?.name ?? page.slice('terminals/'.length)}`
    }
    if (page.startsWith('ext:')) return `${page.slice(4)} (extension)`
    return (PAGE_BY_ID[page as keyof typeof PAGE_BY_ID]?.title ?? page) + of
  }

  private applyLock() {
    const on = this.locked()
    this.lockApplied = on
    this.api?.updateOptions({ disableDnd: on, locked: on })
  }

  // ---- one arrangement per project

  perProject(): boolean {
    return this.prefs.get(PER_PROJECT) === true
  }

  setPerProject(on: boolean) {
    void this.prefs.set(PER_PROJECT, on)
    this.changed()
  }

  // setRuns tells the store each run's project, from the run list, and which runs there are.
  setRuns(runs: readonly RunProject[]) {
    this.projects = new Map(runs.map((run) => [run.key, run.repo_root ?? run.repo ?? '']))
    this.knownRuns = new Set(runs.map((r) => r.key))
    this.startedRuns = new Set(runs.filter((r) => r.state && r.state !== 'planned').map((r) => r.key))
    // With one arrangement per project, a run's page opened before the list came is of its project now.
    if (this.api && this.resolved && this.key && this.arrangementKey(this.resolved) !== this.key) this.show(this.address())
  }

  // setProjects tells the store which projects there are, by id, the newest first.
  setProjects(ids: readonly string[]) {
    this.knownProjects = ids
    const r = this.resolved
    if (!this.api || r?.page.id !== 'projects/project') return
    // A page that names no project names the one it shows, and a project that is new to the list is picked.
    const { project } = r.params
    if (project ? ids.includes(project) && this.prefs.get(PICKED_PROJECT) !== project : ids.length) this.show(this.address())
  }

  private knowsProject(id: string): boolean {
    return !this.knownProjects || this.knownProjects.includes(id)
  }

  // projectToShow is the project a page that names none shows: the one picked, else the newest.
  private projectToShow(): string | null {
    const picked = this.prefs.get(PICKED_PROJECT)
    if (typeof picked === 'string' && picked && this.knowsProject(picked)) return picked
    return this.knownProjects?.[0] ?? null
  }

  private projectOf(run: string | null): string | null {
    return (run && this.projects.get(run)) || null
  }

  // ---- panels

  // openPanel shows a panel and never closes or moves one: where it is on this page; else, when a main
  // panel belongs to another page, that page; else on this page where it was when it closed, or in its
  // role's region.
  openPanel(id: string): void {
    const api = this.api
    if (!api) {
      this.wanted = id
      return
    }
    const r = this.resolved
    // On the Terminals page a terminal another panel asks for (showTerminal) is a tile, not the drawer's.
    if (id === 'terminals' && r?.page.tiles) {
      const asked = wantedTerminal()
      if (asked) {
        terminalShown(asked)
        this.openTile(asked)
        return
      }
    }
    if (api.getPanel(id)) return this.reveal(id)
    // A panel a tab draws inside it (the diff in Changes): that tab.
    const holder = r?.tabs.find((t) => t.holds?.includes(id))
    if (holder) return this.openPanel(holder.panel)
    const def = registry.get(id)
    if (!def) return // a panel no one adds now: an extension that is off or gone
    const own = pageOfPanel(id)
    // A detail, a stream or a tool follows what this page shows: it opens here, in its region. Only a
    // main panel goes to its own page.
    const here = !r || panelsOf(r).includes(id) || !own || regionOf(def.role) !== 'main' || (r.page.id === 'workspaces' && !!r.params.workspace)
    if (!here && own) {
      const page = own.page
      const params = this.paramsFor(page, id)
      if (params) {
        const query = page.id === 'runs/run' ? { task: this.selection.get().task } : {}
        this.go(pageAddress(page, params, own.tab?.id ?? (page.id === 'extensions/panel' ? params.panel : null), query))
        const shown = own.tab?.panel ?? id
        if (api.getPanel(shown)) return this.reveal(shown)
      }
    }
    this.addHere(id)
  }

  // openInstance shows a panel instance (Z19), <kind>:<key>: the one on the page, else a new one with
  // its title and parameters, beside the panel named (split that way, or as a tab of its group), else
  // where it was when it closed here, else in its kind's region. It answers the instance's id.
  openInstance(kind: string, key: string, { title, params, beside, direction = 'right' }: InstanceOptions = {}): string {
    const id = instanceId(kind, key)
    const api = this.api
    if (!api || !registry.get(id)) return id
    const panel = api.getPanel(id)
    if (panel) {
      if (params) panel.api.updateParameters(params)
      this.reveal(id)
      return id
    }
    const extra = { ...(title ? { title } : {}), ...(params ? { params } : {}) }
    const next = beside && api.getPanel(beside)
    if (next) this.add(api, id, { referencePanel: beside, direction }, extra)
    else {
      this.addHere(id)
      const added = api.getPanel(id)
      if (title) added?.api.setTitle(title)
      if (params) added?.api.updateParameters(params)
    }
    if (!this.inactive) this.reveal(id)
    return id
  }

  // openHere shows a panel on the page shown, never on another: what an extension's panel opens of its
  // own (going to another page would close the panel that asked). A main panel opens beside the page's
  // tab in front; any other in its role's region.
  // The frame that asked keeps the focus: the panel comes to the front of its group, which does not
  // become the active one (a click in a list shows the detail, and the arrows stay in the list).
  openHere(id: string) {
    const api = this.api
    const def = registry.get(id)
    if (!api || !def) return this.openPanel(id)
    const panel = api.getPanel(id)
    if (panel) {
      const location = panel.api.location
      if (location.type === 'edge') this.showDock(location.position as DockSide)
      if (!panel.api.isVisible) panel.group.model.openPanel(panel, { skipSetGroupActive: true })
      return
    }
    this.inactive = true
    try {
      if (regionOf(def.role) === 'main' && !this.placeOf(id) && !this.locked()) this.openPanelBeside(id)
      else this.addHere(id)
    } finally {
      this.inactive = false
    }
  }

  // ---- terminal tiles (Z20)

  // openTile shows a terminal as a tile of the view: the tile there, else where it was when it closed
  // here, else beside the tile named or the one in focus (splitOf), and gives it the keys.
  // A terminal named by its id alone (showTerminal) takes its title and launch record from the list,
  // once its tile has it.
  openTile(
    info: TerminalInfo | string,
    { beside, prefer, launch, focus = true }: { beside?: string; prefer?: 'right' | 'below'; launch?: TerminalLaunch; focus?: boolean } = {},
  ): string {
    const terminal = typeof info === 'string' ? info : info.id
    const id = tileId(terminal)
    if (typeof info !== 'string') noteOpened(info)
    const api = this.api
    if (!api) return id
    if (api.getPanel(id)) {
      this.reveal(id)
    } else {
      const options: InstanceOptions =
        typeof info === 'string' ? (launch ? { params: { launch } } : {}) : { title: info.title, params: { launch: launch ?? launchOf(info) } }
      const next = beside ? api.getPanel(beside) : this.placeOf(id) ? undefined : this.focusedTile()
      if (next && next.api.location.type === 'grid') {
        const split = splitOf({ width: next.group.width, height: next.group.height }, prefer)
        options.beside = next.id
        options.direction = split
      }
      this.openInstance(TILE_KIND, terminal, options)
    }
    if (focus) focusPanel(id)
    return id
  }

  // openInTerminals moves a terminal to the Terminals page (Z23): a tile of the view shown last there.
  openInTerminals(info: TerminalInfo) {
    if (!this.resolved?.page.tiles) this.goArea('terminals')
    this.openTile(info)
  }

  // focusedTile is the panel in focus in the main area, else the one in front of its first group.
  private focusedTile(): IDockviewPanel | undefined {
    const api = this.api
    const active = api?.activePanel
    if (active && active.api.location.type === 'grid') return active
    return this.gridGroups()[0]?.activePanel ?? undefined
  }

  // replaceTile puts a new terminal in a tile's place (Start again), and takes the old tile out.
  replaceTile(panel: string, info: TerminalInfo, launch?: TerminalLaunch): string {
    return this.quietly(() => this.replaceTileNow(panel, info, launch))
  }

  private replaceTileNow(panel: string, info: TerminalInfo, launch?: TerminalLaunch): string {
    const api = this.api
    const old = api?.getPanel(panel)
    if (!api || !old) return this.openTile(info, { launch })
    noteOpened(info)
    const index = old.group.panels.indexOf(old)
    const id = this.openInstance(TILE_KIND, info.id, { title: info.title, params: { launch: launch ?? launchOf(info) }, beside: panel, direction: 'within' })
    const added = api.getPanel(id)
    if (added && added.group.id === old.group.id) added.api.moveTo({ group: old.group, position: 'center', index })
    this.removeQuietly(panel)
    added?.api.setActive()
    focusPanel(id)
    return id
  }

  // removeQuietly takes a panel out with no Undo: the app's own doing, not the user's.
  removeQuietly(panel: string) {
    const found = this.api?.getPanel(panel)
    if (!found) return
    this.silent = true
    try {
      found.api.close()
    } finally {
      this.silent = false
    }
  }

  // tilesHere are the terminals the view shows as tiles, in reading order (the main area's, then the
  // rest: floating, popped out, docked).
  tilesHere(): string[] {
    const api = this.api
    if (!api) return []
    const grid = gridPanels(api).map((p) => p.id)
    const rest = api.panels.map((p) => p.id).filter((id) => !grid.includes(id))
    return [...grid, ...rest].map(terminalOf).filter((id): id is string => !!id)
  }

  // focusTile brings a tile to the front and gives it the keys.
  focusTile(terminal: string) {
    const id = tileId(terminal)
    if (!this.api?.getPanel(id)) return
    this.reveal(id)
    focusPanel(id)
  }

  // showSession shows a terminal on the Terminals page: its tile here, else the view that holds it,
  // else a new tile here beside the one in focus.
  showSession(info: TerminalInfo) {
    const r = this.resolved
    if (!r?.page.tiles) return
    if (this.api?.getPanel(tileId(info.id))) return this.focusTile(info.id)
    const other = this.viewHolding(info.id)
    if (other) {
      this.go(pageAddress(r.page, { view: other.id }))
      if (this.api?.getPanel(tileId(info.id))) return this.focusTile(info.id)
    }
    this.openTile(info)
  }

  // viewHolding is another view whose tiles show a terminal, by its kept arrangement.
  viewHolding(terminal: string): TerminalViewDef | null {
    const id = tileId(terminal)
    const here = this.resolved?.page.tiles ? this.resolved.params.view || TERMINALS_VIEW : null
    for (const view of this.terminalViews()) {
      if (view.id === here) continue
      const shape = this.prefs.get(working(`terminals/${view.id}`))
      const panels = shape && typeof shape === 'object' ? (shape as { panels?: unknown }).panels : undefined
      if (panels && typeof panels === 'object' && id in panels) return view
    }
    return null
  }

  // dropSession tiles a terminal dragged from the sidebar where it was dropped: beside a tile, or as a
  // tab of it; a terminal the view shows already moves there.
  dropSession(info: TerminalInfo, group: DockviewGroupPanel | undefined, position: 'top' | 'bottom' | 'left' | 'right' | 'center') {
    const api = this.api
    if (!api || this.locked()) return
    const id = tileId(info.id)
    const shown = api.getPanel(id)
    if (shown) {
      if (!(group && group.id === shown.group.id && position === 'center')) shown.api.moveTo({ group, position })
    } else if (group?.activePanel) {
      const direction = position === 'center' ? 'within' : position === 'top' ? 'above' : position === 'bottom' ? 'below' : position
      noteOpened(info)
      this.openInstance(TILE_KIND, info.id, { title: info.title, params: { launch: launchOf(info) }, beside: group.activePanel.id, direction })
    } else {
      this.openTile(info, { focus: false })
    }
    focusPanel(id)
  }

  // ---- Terminals views (Z21)

  terminalViews(): TerminalViewDef[] {
    return viewsOf(this.prefs.get(VIEWS_KEY))
  }

  // terminalView is the view shown, on the Terminals page.
  terminalView(): TerminalViewDef | null {
    const r = this.resolved
    if (!r?.page.tiles) return null
    const id = r.params.view || TERMINALS_VIEW
    return this.terminalViews().find((view) => view.id === id) ?? null
  }

  private setViews(views: TerminalViewDef[]) {
    void this.prefs.set(VIEWS_KEY, views)
    this.changed()
  }

  // addTerminalView makes a view after the others and shows it; it answers its id.
  addTerminalView(name: string, more: Partial<Pick<TerminalViewDef, 'follows'>> = {}): string {
    const views = this.terminalViews()
    const id = viewId(name, views)
    this.setViews([...views, { id, name: name.trim(), ...more }])
    this.go(pageAddress(PAGE_BY_ID.terminals, { view: id }))
    return id
  }

  renameTerminalView(id: string, name: string) {
    this.setViews(this.terminalViews().map((view) => (view.id === id ? { ...view, name: name.trim() } : view)))
  }

  // duplicateTerminalView makes a copy of a view, its tiles where they are, and shows it.
  duplicateTerminalView(id: string): string | null {
    const views = this.terminalViews()
    const view = views.find((v) => v.id === id)
    if (!view) return null
    if (this.terminalView()?.id === id) this.saveNow()
    const name = copyName(view.name, views)
    const copy = viewId(name, views)
    const shape = this.prefs.get(working(`terminals/${id}`))
    if (shape && typeof shape === 'object') void this.prefs.set(working(`terminals/${copy}`), structuredClone(shape))
    const at = views.indexOf(view)
    this.setViews([...views.slice(0, at + 1), { id: copy, name, ...(view.follows ? { follows: view.follows } : {}) }, ...views.slice(at + 1)])
    this.go(pageAddress(PAGE_BY_ID.terminals, { view: copy }))
    return copy
  }

  // deleteTerminalView forgets a view and its arrangement; its terminals keep running. The last view
  // stays. A view shown goes to the one beside it.
  deleteTerminalView(id: string) {
    const views = this.terminalViews()
    const at = views.findIndex((v) => v.id === id)
    if (at < 0 || views.length === 1) return
    const rest = views.filter((v) => v.id !== id)
    const key = `terminals/${id}`
    const shown = this.terminalView()?.id === id
    this.setViews(rest)
    if (shown) {
      this.key = '' // nothing kept for the view that goes
      this.go(pageAddress(PAGE_BY_ID.terminals, { view: rest[Math.min(at, rest.length - 1)].id }), { replace: true })
    }
    void this.prefs.set(working(key), undefined)
    this.clearChanged(key)
    this.forgetPlaces(key)
  }

  // ---- following a run (Z22)

  // followRun shows the view that follows a run: the one there is, else a new one named after it.
  followRun(run: string, name: string) {
    const views = this.terminalViews()
    const found = views.find((view) => view.follows === run)
    if (found) return this.go(pageAddress(PAGE_BY_ID.terminals, { view: found.id }))
    this.addTerminalView(freeName(name.trim() || run, views), { follows: run })
  }

  // syncFollow keeps a view that follows a run up with it: each task at work that has not joined the
  // view yet joins as a tile, taking room while a tile keeps 320 by 160 px, then as a tab; with ended
  // ones hidden, the tiles of tasks no longer at work go, and come back when they are shown. The tile in
  // use stays so, and so does the field the user writes in.
  syncFollow(viewId: string, run: string, tasks: { id: string; atWork: boolean }[]) {
    keepFocus(() => this.quietly(() => this.syncFollowNow(viewId, run, tasks)))
  }

  private syncFollowNow(viewId: string, run: string, tasks: { id: string; atWork: boolean }[]) {
    const api = this.api
    const view = this.terminalView()
    if (!api || !view || view.id !== viewId || view.follows !== run || this.locked()) return
    const seen = new Set(view.seen ?? [])
    const joined: string[] = []
    for (const task of tasks) {
      if (!task.atWork || seen.has(task.id)) continue
      this.openTaskTile(run, task.id)
      joined.push(task.id)
    }
    const ended = new Set(tasks.filter((t) => !t.atWork).map((t) => t.id))
    for (const panel of [...api.panels]) {
      const shown = taskOf(panel.id)
      if (view.hideEnded && shown && shown.run === run && ended.has(shown.task)) this.removeQuietly(panel.id)
    }
    if (!view.hideEnded) {
      for (const task of view.seen ?? []) if (ended.has(task) && this.hiddenEnded.has(`${view.id}/${task}`)) this.openTaskTile(run, task)
    }
    if (joined.length) this.setViews(this.terminalViews().map((v) => (v.id === view.id ? { ...v, seen: [...(v.seen ?? []), ...joined] } : v)))
  }

  // The ended tasks' tiles the switch hid, by view: shown again when the switch goes off.
  private hiddenEnded = new Set<string>()

  // setHideEnded hides the tiles of a followed run's tasks no longer at work, or shows them again.
  setHideEnded(viewId: string, on: boolean, ended: string[] = []) {
    const api = this.api
    if (on && api) {
      for (const task of ended) {
        const view = this.terminalViews().find((v) => v.id === viewId)
        if (view?.follows && api.getPanel(taskTileId(view.follows, task))) this.hiddenEnded.add(`${viewId}/${task}`)
      }
    }
    this.setViews(this.terminalViews().map((v) => (v.id === viewId ? { ...v, hideEnded: on } : v)))
  }

  // openTaskTile tiles a task's session beside the largest tile, or as a tab behind it once a half would
  // be too small.
  private openTaskTile(run: string, task: string) {
    const api = this.api
    if (!api) return
    const id = taskTileId(run, task)
    this.hiddenEnded.delete(`${this.terminalView()?.id}/${task}`)
    if (api.getPanel(id)) return
    const largest = this.gridGroups().reduce<DockviewGroupPanel | undefined>((best, g) => (!best || g.width * g.height > best.width * best.height ? g : best), undefined)
    const beside = largest?.activePanel
    const options: InstanceOptions = { title: task, params: { run, task } }
    if (beside) {
      options.beside = beside.id
      options.direction = splitOf({ width: largest.width, height: largest.height })
    }
    this.inactive = !!api.activePanel
    try {
      this.openInstance(TASK_KIND, `${run}.${task}`, options)
    } finally {
      this.inactive = false
    }
  }

  // tileAs lays the view's tiles out as a preset, with Undo.
  tileAs(preset: PresetId) {
    const api = this.api
    if (!api || !this.resolved?.page.tiles || this.locked()) return
    const before = this.arrangement()
    const key = this.key
    const wasChanged = this.isChanged(key)
    this.restoring = true // one step for the whole tiling, not one per tile moved
    try {
      tile(api, preset)
    } finally {
      this.restoring = false
    }
    this.markChanged(true)
    this.saveNow()
    this.changed()
    if (before) {
      const step = this.pushStep({ key, label: `Tiled: ${PRESET_BY_ID[preset].label.toLowerCase()}`, kind: 'tile', arrangement: before, tabs: null, wasChanged })
      toast.add({
        title: step.label,
        actionProps: { children: 'Undo', onClick: () => this.undoTo(step) },
      })
    }
  }

  // add adds a panel; while inactive (openHere, a task that joins), the panel in use stays the active one.
  private inactive = false

  private add(api: DockviewApi, id: string, position?: Parameters<typeof addPanel>[2], extra: object = {}) {
    return addPanel(api, id, position, this.inactive ? { ...extra, inactive: true } : extra)
  }

  // paramsFor is what an address of page needs to name: the picked run or project; null when the page
  // needs one and none is picked (the panel opens on the page shown instead).
  private paramsFor(page: PageDef, panel: string): Record<string, string> | null {
    if (page.needs === 'run') {
      const run = this.selection.get().run
      return run ? { run } : {}
    }
    if (page.needs === 'project') {
      const project = this.projectToShow()
      return project ? { project } : {}
    }
    if (page.id === 'extensions/panel') {
      const ext = extensionOf(panel)
      return ext ? { extension: ext.extension, panel: ext.panel } : null
    }
    return {}
  }

  // reveal brings a panel on this page to the front, with its region open. A tab of the page the user
  // closed comes back where it was (asked for by its address).
  private reveal(id: string, fromAddress = false) {
    const api = this.api
    if (!api) return
    const panel = api.getPanel(id)
    if (!panel) {
      if (fromAddress) this.addHere(id)
      return
    }
    const location = panel.api.location
    if (location.type === 'edge') this.showDock(location.position as DockSide)
    if (!panel.api.isActive || !panel.api.isVisible) panel.api.setActive()
  }

  // addHere adds a panel to the page shown: where it was when it closed here, else in its role's region
  // (a main panel as a tab of the tabs group).
  private addHere(id: string) {
    const api = this.api
    const def = registry.get(id)
    if (!api || !def) return
    if (this.reopen(id, this.placeOf(id))) return
    const region = regionOf(def.role)
    if (region === 'detail' || region === 'drawer') {
      const dock = ensureRegion(api, region)
      this.showDock(REGION_SIDE[region])
      this.add(api, id, { referenceGroup: dock.id })
      return
    }
    const group = this.tabsGroup && api.getGroup(this.tabsGroup)
    if (group && group.api.location.type === 'grid') this.add(api, id, { referenceGroup: group.id })
    else {
      const panel = this.add(api, id, { referenceGroup: this.centreGroup() })
      if (!this.tabsGroup && this.resolved && hasTabsGroup(this.resolved.page)) this.tabsGroup = panel.group.id
      this.applyTabsHeader()
    }
  }

  // openPanelBeside shows a main panel next to the active one: Ctrl click, Open beside.
  // The active panel when it is in the main area, else the page's tab in front (on a page with no tabs of
  // its own, the panel in front of the first group).
  openPanelBeside(id: string) {
    const api = this.api
    const def = registry.get(id)
    let active = api?.activePanel
    if (active && active.api.location.type !== 'grid') active = (this.tabsGroup && api?.getGroup(this.tabsGroup)?.activePanel) || this.gridGroups()[0]?.activePanel
    if (!api || !def || api.getPanel(id) || regionOf(def.role) !== 'main' || !active || active.api.location.type !== 'grid') return this.openPanel(id)
    this.add(api, id, { referencePanel: active.id, direction: 'right' })
  }

  // addable are the panels Add panel offers on this page: those it does not show, that fit it (a run's
  // panels where a run is named, a project's where a project is).
  addable(): { id: string; title: string; role: string }[] {
    const api = this.api
    const r = this.resolved
    if (!api || !r) return []
    return registry
      .panels()
      .filter((def) => !api.getPanel(def.id))
      .filter((def) => regionOf(def.role) !== 'sidebar')
      .filter((def) => !def.needsRun || r.page.needs === 'run' || r.page.id === 'workspaces')
      .map((def) => ({ id: def.id, title: def.title, role: def.role }))
  }

  // addFromHeader adds a panel to this page by its role: Add panel.
  addFromHeader(id: string) {
    if (this.locked()) return
    if (this.api?.getPanel(id)) return this.reveal(id)
    this.addHere(id)
  }

  // ---- the old helpers panels call: all go through addresses, which pick what they name. Picking first
  // would change the page the user is on, and with it the history entry Back returns to.

  // openRun shows a run's page, at the tab the run page showed last, with a task of it picked if named.
  openRun(key: string, tab?: string, task?: string | null) {
    const page = PAGE_BY_ID['runs/run']
    const last = this.resolved?.page.id === 'runs/run' ? this.resolved.tab?.id : this.lastTab(page)
    this.go(pageAddress(page, { run: key }, tab ?? last ?? 'tasks', { task }))
  }

  // openTask shows a task of a run on the run's page, picked.
  openTask(run: string, task: string) {
    this.openRun(run, 'tasks', task)
  }

  // openSession follows an agent at work in the Session panel, its run and task picked: on the page shown,
  // unless that is about another run (a run's page, a workspace that shows one); then on its run's page.
  openSession(run: string, task: string | null) {
    const shown = this.runShown()
    if (shown && shown !== run) this.openRun(run, undefined, task)
    else this.selection.pickTask(task, run)
    this.openPanel('session')
  }

  // runShown is the run the page shown is about: a run's page, or a workspace that shows one.
  private runShown(): string | undefined {
    const r = this.resolved
    return r?.page.id === 'runs/run' ? r.params.run : r?.page.id === 'workspaces' ? this.address().query.run : undefined
  }

  // showRunHere makes the workspace shown show a run: its address names it, picked already or not.
  showRunHere(run: string) {
    if (this.workspaceShown()) this.go(withQuery(this.address(), { run }), { replace: true })
  }

  // openSettings shows Settings at a section of the app's settings.
  openSettings(section: SectionId = 'appearance') {
    this.go(`#/settings/${section}`)
    showSection(section)
  }

  // openPlan shows a plan in New run: one being planned or waiting for approval; null, a new goal.
  openPlan(key: string | null, options: { replace?: boolean } = {}) {
    this.go(key ? `#/new/plan?plan=${encodeURIComponent(key)}` : '#/new/describe', options)
  }

  // showPlan shows a plan (null: none) from a panel about plans: on New run at its address, as openPlan
  // does; on any other page that holds the panel (a workspace), in place.
  showPlan(key: string | null, options: { replace?: boolean } = {}) {
    if (this.resolved?.page.id === 'new') this.openPlan(key, options)
    else this.selection.pickPlan(key)
  }

  // openChat shows a planning chat in New run; null, a new one.
  openChat(key: string | null) {
    this.go(key ? `#/new/chat?chat=${encodeURIComponent(key)}` : '#/new/chat')
  }

  // openProject shows a project's page.
  openProject(id: string, tab?: string) {
    this.go(pageAddress(PAGE_BY_ID['projects/project'], { project: id }, tab ?? null))
  }

  // ---- places of closed panels, undo

  private reopen(id: string, place: Place | undefined): boolean {
    const api = this.api
    if (!api || !place) return false
    if (place.at === 'edge') {
      if (place.side === 'left') return false
      const dock = ensureRegion(api, place.side === 'right' ? 'detail' : 'drawer')
      this.showDock(place.side)
      this.add(api, id, { referenceGroup: dock.id, index: Math.min(place.index, api.getGroup(dock.id)?.panels.length ?? 0) })
      return true
    }
    if (place.at === 'floating') {
      this.add(api, id, undefined, { floating: FLOATING })
      return true
    }
    const group = api.getGroup(place.group)
    if (group && group.api.location.type === 'grid') {
      this.add(api, id, { referenceGroup: group.id, index: Math.min(place.index, group.panels.length) })
      return true
    }
    const beside = place.beside && api.getPanel(place.beside.panel)
    if (place.beside && beside && beside.api.location.type === 'grid') {
      this.add(
        api,
        id,
        { referencePanel: beside.id, direction: place.beside.direction },
        place.beside.direction === 'left' || place.beside.direction === 'right' ? { initialWidth: place.width } : { initialHeight: place.height },
      )
      return true
    }
    return false
  }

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
        continue
      }
      group.panels.forEach((panel, index) => out.set(panel.id, place(index)))
    }
    return out
  }

  // besides is, for each group of the main grid, a panel of a group next to it and on which side: read
  // from the grid's tree, so it holds without the page's geometry.
  private besides(): Map<string, NonNullable<Extract<Place, { at: 'grid' }>['beside']>> {
    const out = new Map<string, NonNullable<Extract<Place, { at: 'grid' }>['beside']>>()
    const grid = this.api?.toJSON().grid
    if (!grid) return out
    type Node = { type: 'leaf'; data: { id: string; views: string[]; activeView?: string } } | { type: 'branch'; data: Node[] }
    const panelOf = (node: Node): string | undefined =>
      node.type === 'leaf' ? (node.data.activeView ?? node.data.views[0]) : node.data.map(panelOf).find(Boolean)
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

  private closed() {
    const closing = this.closing
    this.closing = []
    if (!closing.length || this.loading || !this.api || !this.key) return
    this.keepPlaces(Object.fromEntries(closing.flatMap(({ id, place }) => (place ? [[id, place]] : []))))
    const ids = closing.map((c) => c.id)
    this.lastClosed = { key: this.key, ids }
    const title = closing.length === 1 ? `Closed ${closing[0].title}` : `Closed ${closing.length} panels`
    toast.add({
      title,
      description: closing.length > 1 ? closing.map((c) => c.title).join(', ') : undefined,
      actionProps: { children: 'Undo', onClick: () => this.undoClose() },
    })
    this.changed()
  }

  canUndoClose(): boolean {
    const last = this.lastClosed
    return !!last && last.key === this.key && last.ids.some((id) => !this.hasPanel(id))
  }

  undoClose() {
    const last = this.lastClosed
    if (!last || last.key !== this.key) return
    this.lastClosed = null
    // The close's own step goes: the panels come back where they were, which is no new change.
    const step = this.lastStep()
    if (step?.kind === 'close') this.steps = this.steps.filter((s) => s !== step)
    this.restoring = true
    try {
      for (const id of last.ids) if (!this.hasPanel(id)) this.addHere(id)
    } finally {
      this.restoring = false
    }
    this.changed()
  }

  private allPlaces(): Record<string, Record<string, Place>> {
    const value = this.prefs.get(PLACES)
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, Record<string, Place>>) : {}
  }

  private placeOf(id: string): Place | undefined {
    const place = this.allPlaces()[this.key]?.[id]
    return place && typeof place === 'object' && typeof (place as { at?: unknown }).at === 'string' ? place : undefined
  }

  // keepPlaces keeps where panels of this page were.
  private keepPlaces(places: Record<string, Place>) {
    const all = this.allPlaces()
    void this.prefs.set(PLACES, { ...all, [this.key]: { ...(all[this.key] ?? {}), ...places } })
  }

  private forgetPlaces(key: string) {
    const all = this.allPlaces()
    if (!(key in all)) return
    const rest = { ...all }
    delete rest[key]
    void this.prefs.set(PLACES, rest)
  }

  // ---- the bar

  // barLabels: the bar shows each area's name under its icon (off unless the user turns them on).
  barLabels(): boolean {
    return this.prefs.get(BAR_LABELS) === true
  }

  setBarLabels(on: boolean) {
    void this.prefs.set(BAR_LABELS, on)
    this.changed()
  }

  // barApps are the extensions' apps with a tile on the bar: in the order the user gave them, then by title.
  barApps(): ExtensionApp[] {
    const order = this.appOrder()
    const at = (app: ExtensionApp) => (order.includes(app.extension) ? order.indexOf(app.extension) : order.length)
    return registry
      .apps()
      .filter((app) => app.tile)
      .sort((a, b) => at(a) - at(b))
  }

  private appOrder(): string[] {
    const value = this.prefs.get(BAR_APPS)
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  }

  // moveBarApp puts an app's tile at index (in bar order). An app that is off keeps its place in the order.
  moveBarApp(extension: string, index: number) {
    const shown = this.barApps().map((app) => app.extension)
    if (!shown.includes(extension)) return
    const next = shown.filter((id) => id !== extension)
    next.splice(Math.max(0, Math.min(next.length, index)), 0, extension)
    void this.prefs.set(BAR_APPS, [...next, ...this.appOrder().filter((id) => !next.includes(id))])
    this.changed()
  }

  // pickProject makes a project the picked one, by its id: the one the extensions' panels are about.
  pickProject(id: string) {
    if (this.prefs.get(PICKED_PROJECT) !== id) void this.prefs.set(PICKED_PROJECT, id)
  }

  // showPiece hides one of an extension's pieces (lib/extension-hidden.ts), or shows it again, as "Where it
  // shows" does.
  showPiece(extension: string, name: string, on: boolean) {
    const hidden = this.prefs.get(HIDDEN_KEY)
    void this.prefs.set(HIDDEN_KEY, withPiece(isHiddenPieces(hidden) ? hidden : {}, extension, name, on))
  }

  // setBarApp puts an app's tile on the bar or takes it off; its page stays.
  setBarApp(extension: string, on: boolean) {
    const app = registry.app(extension)
    this.showPiece(extension, piece.bar, on)
    if (on || !app) return
    toast.add({
      title: `Took ${app.title} off the bar`,
      description: 'It is still in the palette, and under Extensions.',
      actionProps: { children: 'Undo', onClick: () => this.setBarApp(extension, true) },
    })
  }

  // barViews are the user's own views on the bar, in bar order (Z25).
  barViews(): BarView[] {
    return barViewsOf(this.prefs.get(BAR_VIEWS_KEY))
  }

  private setBarViews(views: BarView[]) {
    void this.prefs.set(BAR_VIEWS_KEY, views)
    this.changed()
  }

  canAddBarView(): boolean {
    return this.barViews().length < MAX_BAR_VIEWS
  }

  addBarView(view: Omit<BarView, 'id'>): string {
    const id = newViewId()
    this.setBarViews([...this.barViews(), { ...view, name: view.name.replace(/\s+/g, ' ').trim(), id }].slice(0, MAX_BAR_VIEWS))
    return id
  }

  editBarView(id: string, change: Partial<Pick<BarView, 'name' | 'icon'>>) {
    const name = change.name?.replace(/\s+/g, ' ').trim()
    this.setBarViews(this.barViews().map((v) => (v.id === id ? { ...v, ...change, ...(name ? { name } : {}) } : v)))
  }

  // moveBarView puts a view at index (in bar order).
  moveBarView(id: string, index: number) {
    const views = this.barViews()
    const from = views.findIndex((v) => v.id === id)
    if (from < 0) return
    const [view] = views.splice(from, 1)
    views.splice(Math.max(0, Math.min(views.length, index)), 0, view)
    this.setBarViews(views)
  }

  // removeBarView takes a view off the bar, with Undo; what it opens stays.
  removeBarView(id: string) {
    const views = this.barViews()
    const at = views.findIndex((v) => v.id === id)
    if (at < 0) return
    const view = views[at]
    this.setBarViews(views.filter((v) => v.id !== id))
    toast.add({
      title: `Took ${view.name} off the bar`,
      description: 'What it opened is still there.',
      actionProps: {
        children: 'Undo',
        onClick: () => {
          const now = this.barViews().filter((v) => v.id !== id)
          now.splice(Math.min(at, now.length), 0, view)
          this.setBarViews(now)
        },
      },
    })
  }

  // openBarView goes to a view's address.
  openBarView(id: string) {
    const view = this.barViews().find((v) => v.id === id)
    if (view) this.go(view.address)
  }

  // ---- docks

  private showDock(side: DockSide) {
    const api = this.api
    if (!api) return
    api.setEdgeGroupVisible(side, true)
    const group = api.getEdgeGroup(side)
    if (group?.isCollapsed()) group.expand()
  }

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

  // centreGroup is a group in the main grid to put a panel in: the active one, or the largest, or a new
  // one when the grid is empty.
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

  setBarDialog(dialog: WorkbenchStore['barDialog']) {
    this.barDialog = dialog
    if (dialog) this.paletteOpen = this.keysOpen = false
    this.changed()
  }

  // viewName is the name a view of the page shown takes at first: its item's, else its title.
  viewName(): string {
    const r = this.resolved
    if (!r) return ''
    if (r.page.id === 'workspaces' && r.params.workspace) return this.workspaceName(r.params.workspace)
    return r.tab && r.tabs.length > 1 ? `${r.page.title} ${r.tab.title}` : r.page.title
  }

  setMoved(open: boolean) {
    if (this.movedOpen === open) return
    this.movedOpen = open
    if (open) this.paletteOpen = this.keysOpen = false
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
    switch (command.kind) {
      case 'area': {
        const area = BAR_AREAS[command.index]
        if (area) this.goArea(area.id)
        return
      }
      case 'view': {
        const view = this.barViews()[command.index]
        if (view) this.go(view.address)
        return
      }
      case 'region':
        return this.toggleRegion(command.region)
      case 'new-run':
        return this.openPlan(null)
      case 'back':
        return this.back()
      case 'forward':
        return this.forward()
    }
    const api = this.api
    if (!api) return
    const panel = api.activePanel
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
        if (this.locked()) return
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

  private focusActiveTab() {
    const group = this.api?.activeGroup
    if (!group) return
    // A panel that takes the keys its own way (a terminal tile): there.
    const active = group.activePanel
    if (active && takesFocus(active.id)) {
      focusPanel(active.id)
      return
    }
    if (group.id === this.tabsGroup) {
      document.querySelector<HTMLElement>('[data-slot="page-tabs"] [aria-current="page"]')?.focus()
      return
    }
    group.element.querySelector<HTMLElement>('.dv-tab.dv-active-tab')?.focus()
  }

  canMaximize(panel: IDockviewPanel): boolean {
    return panel.api.location.type === 'grid'
  }

  toggleMaximize(panel: IDockviewPanel) {
    if (!this.canMaximize(panel)) return
    if (panel.api.isMaximized()) panel.api.exitMaximized()
    else panel.api.maximize()
  }

  toggleFloat(panel: IDockviewPanel) {
    const api = this.api
    if (!api || this.locked()) return
    if (panel.api.location.type === 'floating') {
      const tabs = this.tabsGroup ? api.getGroup(this.tabsGroup) : undefined
      panel.api.moveTo({ group: tabs && tabs.api.location.type === 'grid' ? (tabs as DockviewGroupPanel) : this.centreGroup(), position: 'center' })
      return
    }
    api.addFloatingGroup(panel, FLOATING)
  }

  async popout(panel: IDockviewPanel) {
    if (!this.api || this.locked() || panel.api.location.type === 'popout' || !available({ kind: 'popout' })) return
    await this.api.addPopoutGroup(panel, { popoutUrl: '/popout.html' })
  }

  // moveTo moves a panel to a region of the page: the main area, the detail pane or the drawer.
  moveTo(panel: IDockviewPanel, region: 'main' | Region) {
    const api = this.api
    if (!api || this.locked()) return
    if (region === 'main') {
      const group = this.tabsGroup ? api.getGroup(this.tabsGroup) : undefined
      panel.api.moveTo({ group: group && group.api.location.type === 'grid' ? (group as DockviewGroupPanel) : this.centreGroup(), position: 'center' })
      return
    }
    const dock = ensureRegion(api, region)
    this.showDock(REGION_SIDE[region])
    const group = api.getGroup(dock.id) as DockviewGroupPanel | undefined
    if (group) panel.api.moveTo({ group, position: 'center' })
  }

  // dropFromHeader puts a page tab dragged out of the page header where it was dropped: beside a group
  // (a split) or in it (a tab).
  dropFromHeader(panelId: string, group: DockviewGroupPanel | undefined, position: 'top' | 'bottom' | 'left' | 'right' | 'center') {
    const api = this.api
    const panel = api?.getPanel(panelId)
    if (!api || !panel || this.locked()) return
    if (group && group.id === panel.group.id && position === 'center') return
    panel.api.moveTo({ group, position })
    this.applyTabsHeader()
  }
}

function listen<K extends keyof WindowEventMap>(target: Window, type: K, handler: (event: WindowEventMap[K]) => void): { dispose(): void } {
  target.addEventListener(type, handler, true)
  return { dispose: () => target.removeEventListener(type, handler, true) }
}

function versionOf(shape: object): number {
  const version = (shape as Record<string, unknown>)[VERSION_KEY]
  return typeof version === 'number' && Number.isInteger(version) && version >= 1 ? version : 1
}

function dropEmptyGroups(api: DockviewApi) {
  for (const group of [...api.groups]) {
    if (group.panels.length) continue
    const type = group.api.location.type
    const otherGrid = api.groups.some((other) => other !== group && other.api.location.type === 'grid')
    if (type === 'floating' || (type === 'grid' && otherGrid)) api.removeGroup(group)
  }
}
