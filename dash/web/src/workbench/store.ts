// The workbench's state and commands, for the new shell (contracts 1 to 5): the address shown and its
// history, the page it resolves to, that page's arrangement in dockview, and every docking action, for
// the area bar, the sidebar, the page header, the panel menus and the keyboard alike. React reads it
// through useWorkbench (context.tsx).
//
// Going to an address is the only way the app navigates. It loads the page's arrangement (built from the
// page's roles the first time) and shows the tab the address names; it never adds, moves or closes a
// panel the user placed. The user rearranges freely: each change is kept per page, can be undone, marks
// the page Customized, and Reset puts the default back.
import { positionToDirection } from 'dockview-react'
import type { DockviewApi, DockviewGroupPanel, IDockviewPanel, LayoutChangeEvent, Position, SerializedDockview } from 'dockview-react'
import { sizeIn } from '@/panels/terminal-box'
import { DEFAULT_UI_SCALE, isUIScale, stepScale, UI_SCALE_KEY, zoomNow } from '@/theme/theme'
import { toast } from '@/components/ui/toast'
import { windowCommand } from '@/lib/desktop'
import { guardDroppedFiles } from '@/lib/dropped-files'
import { changeDesk, deskAt, NEW_RUN } from '@/lib/chat-desk'
import { checkHarnesses } from '@/lib/harnesses'
import { own } from '@/lib/own'
import type { PrefsStore } from '@/lib/prefs'
import { HIDDEN_KEY, isHiddenPieces, piece, withPiece } from '@/lib/extension-hidden'
import { isFrame } from '@/lib/elements'
import { isListed, manifestScope } from '@/lib/extensions'
import { planHref } from '@/lib/plans'
import { sameFolder } from '@/lib/projects'
import { SECTIONS, showSection, showSetting, UPDATES_ADDRESS, type SectionId } from '@/lib/settings'
import type { RunState } from '@/lib/status'
import { inSight } from '@/lib/frame-input'
import { byKey } from '@/lib/keys-home'
import { noteOpened, sessionOf, terminalShown, wantedTerminal, type TerminalInfo, type TerminalList } from '@/lib/terminals'
import { whyOf } from '@/lib/words'
import { format, parse, withQuery, type Address } from './address'
import { fromHere } from './from-here'
import { HOME_OPEN, isOpenList } from './home-cards'
import { narrowWindow } from './narrow'
import { neighbour } from './next-that-way'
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
  chatHref,
  clearAll,
  defaultOf,
  ensureRegion,
  hasTabsGroup,
  isAbsent,
  pageAddress,
  pageOfPanel,
  panelsOf,
  placeWords,
  putBack,
  PAGE_BY_ID,
  REGION_SIDE,
  REGION_SIZE,
  regionOf,
  resolve,
  SCOPE_OF_PAGE,
  TAB_PARAMS,
  TERMINALS_VIEW,
  topHeaders,
  type AreaId,
  type PageDef,
  type PageTab,
  type Region,
  type Resolved,
} from './pages'
import { showLanding } from './landing'
import { build as buildTemplate, DOCK_SIDES, ensureDock } from './layouts'
import { planV1 } from './migrate-v1'
import type { PanelDef, Scope } from './panels'
import { documentKey, documentOf, documentsOf, MOST_DOCUMENTS, panelOf, type Document } from './documents'
import { extensionOf, extensionPanelId, instanceId, instanceOf, isExtensionPanel, isExtensionPanelId, registry, scopeOf, type ExtensionApp } from './registry'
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
import { FLOATING, homesOf, windowOver, withPopoutsHome } from './popouts'
import { withWholeSizes } from './whole-sizes'
import { DockSizes, docksOf, withLeastDrawer, type Room } from './dock-sizes'
import { Selection } from './selection'
import { describeChange, rearranged, UNDO_DEPTH, type ChangeKind } from './undo-steps'
import { BAR_LABELS_KEY, BAR_VIEWS_KEY, barViewsOf, MAX_BAR_VIEWS, newViewId, type BarView } from './bar-views'
import { BLANK, TEMPLATE_BY_ID, templateMark, templateOf } from './templates'
import { draggedTab, endTabDrag, isTabDrag } from './tab-drag'
import { PageSearch, type Front } from './page-search'
import { closeInside } from './panel-close'
import { askerOf, findInside } from './panel-find'
import { focusEmptyGroup, focusEmptyView, focusGroup, focusPanel, focusSidebar, inSidebar, keepFocus, keysFree, leaveGroup, takesFocus, writtenIn } from './panel-focus'
import { didNotStart, terminalFor } from './terminal-for'
import {
  draggedSession,
  endSessionDrag,
  isSessionDrag,
  isTile,
  launchOf,
  nameOfPanel,
  roomiest,
  splitOf,
  startTerminal,
  TASK_KIND,
  taskOf,
  taskTileId,
  TILE_KIND,
  tileId,
  tileNow,
  tileOf,
  type TerminalLaunch,
  type Tile,
} from './tiles'
import { startToType } from './type-ahead'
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
const PER_PROJECT = 'layouts.per-project'
const PLACES = 'layouts.places' // page key → panel → where it was when it closed, so it comes back there
const BAR_APPS = 'bar.apps' // the extensions' apps in the order the user gave their tiles
const SIDEBAR_HIDDEN = 'sidebar.hidden'
const SIDEBAR_ASIDE = 'sidebar.chats' // shown on a page that asks for the whole width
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
  edge?: 'right' | 'below' | 'left' | 'above' // or the edge of the page it opens along
}

// StartOptions are the size a new terminal starts at, and where its tile goes (startTile).
export interface StartOptions {
  size?: { cols: number; rows: number }
  beside?: string
  prefer?: 'right' | 'below'
  replace?: string // the tile whose place it takes
  quiet?: boolean // it takes the tile's place, and no keys
}
const TILES_PLACED = 20 // the closed tiles whose places a page keeps: the last ones

// An arrangement carries the version of the panel names it was made with, its tabs group, and the
// default of its page that it was made from.
const VERSION_KEY = 'forge_panels'
const TABS_KEY = 'forge_tabs'
const DEFAULT_KEY = 'forge_default'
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
// group of the main grid (and, should that group be gone, the panel it sat beside and its size),
// floating over the workbench, or in a window of its own (home: the group it came from, or its dock).
// away: the app took the panel out, not the user (an extension's tab whose extension went), so it comes
// back there by itself.
export type Place = (
  | { at: 'edge'; side: DockSide; index: number }
  | { at: 'grid'; group: string; index: number; beside?: { panel: string; direction: 'left' | 'right' | 'above' | 'below' }; width?: number; height?: number }
  | { at: 'floating' }
  | { at: 'popout'; home?: string }
) & { away?: true }

// spotOf names the group whose tabs a place's index counts.
const spotOf = (place: Place) => (place.at === 'edge' ? `edge ${place.side}` : place.at === 'grid' ? `grid ${place.group}` : place.at)

// Step is one change of an arrangement the user can undo: the arrangement before it.
interface Step {
  key: string
  address: Address // where the page showed it: an Undo pressed on another page goes back there
  label: string
  kind: ChangeKind | 'reset' | 'tile'
  closed?: string[] // the panels a close took out
  added?: string[] // the panels that came
  arrangement: SerializedDockview
  tabs: string | null
  wasChanged: boolean
  follow?: Followed // on a view that follows a run: which tasks had joined it then
}

// Redo is a change that was undone: the page as it was after it.
interface Redo extends Pick<Step, 'arrangement' | 'tabs' | 'wasChanged' | 'follow'> {
  step: Step
}

// The changes of a page share one notice, so its key is always about the last of them.
const CHANGE_NOTICE = 'page-change'

// shapeOf is an arrangement without its sizes.
const shapeOf = (arrangement: object) => JSON.stringify(arrangement, (key, value: unknown) => (['size', 'width', 'height'].includes(key) ? undefined : value))

// Followed is what a view that follows a run keeps of the run's tasks.
type Followed = Pick<TerminalViewDef, 'seen' | 'hidden'>

interface TaskAtWork {
  id: string
  atWork: boolean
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
  private absent = false // the page on now is of an extension that is not here
  tabsGroup: string | null = null // the group whose tabs the page header draws
  private madeFrom: string | undefined // the default of the page that the arrangement on now was made from

  private readonly prefs: PrefsStore
  private readonly docks = new DockSizes()
  // The size of the dock's box now, and the one that it had last on each page (roomKey).
  private room: Room | null = null
  private rooms = new Map<string, Room>()
  private version = 0
  private listeners = new Set<() => void>()
  private disposables: { dispose(): void }[] = []
  private saveTimer: ReturnType<typeof setTimeout> | undefined
  private arranged = false // the person arranged the page in this window since it was read or kept
  // The page's arrangement as it was kept when this window read or wrote it last, and as it was here then, with its
  // sizes and without (shapeOf).
  private base = { kept: '', here: '', shape: '' }
  private wanted: string | null = null // a panel asked for before the dock was ready
  private loading = false
  private settling: object | null = null
  private quiet = false
  private windowing = false // a panel's own window is opening or closing
  private leftFrom = new Map<string, number>() // where among its tabs a panel in a window of its own was
  // silent: a panel taken out by the app itself (a tile whose terminal ended): no Undo, no place kept.
  private silent = false
  private lockApplied: boolean | null = null
  private projects = new Map<string, string>()
  private knownRuns: Set<string> | null = null
  private knownProjects: readonly string[] | null = null // the newest first
  private folders: Record<string, string> = {} // of the projects that are there
  // The plans that are over: started, as the run list says, or started here, which the list calls planned until
  // their first task runs, or discarded or replaced here.
  private startedRuns = new Set<string>()
  private overHere = new Set<string>() // plans and chats
  private before = new Map<string, Place>()
  private closing: Record<string, Place> = {} // the panels the user closes now, and where they were
  private resizing = false
  private showing = false
  private fill: string | null = null // a workspace just laid out from its template, to keep as it is
  // The page shown is an extension's workspace, before its extension came: empty, and not kept so.
  private waiting = false
  private extensionNames = new Map<string, string>() // the extensions' workspaces seen, by id
  // One Undo history for arrangement changes, newest last, UNDO_DEPTH deep; the change under way.
  private steps: Step[] = []
  private redos: Redo[] = [] // what Undo took back, for Redo: the last undone last
  private noticed: Step | null = null // the change that the notice of changes is about
  private ended = new Set<string>() // the tiles whose terminals the user ended: no Undo brings one back
  private pending: (Pick<Step, 'key' | 'arrangement' | 'tabs' | 'wasChanged'> & { places: Map<string, Place>; moved: Set<string>; told?: true }) | null = null
  private stepQueued = false
  private restoring = false
  private moving = false // the move from today's shell is under way (or done)
  // The tiles of the terminals that started while another page showed, by the page they were asked on.
  private late = new Map<string, (() => void)[]>()
  // The pages a narrow window shows, whose detail pane it lays over them: whether a wide one shows it.
  private paneShown = new Map<string, boolean>()
  private told = '' // what the panels were given, without what their pages keep
  paletteOpen = false
  keysOpen = false
  adding = false // the list of Add panel is open
  movedOpen = false // the "What moved" sheet, asked for again
  readonly search = new PageSearch()
  barDialog: { mode: 'add'; fromPage?: boolean } | { mode: 'edit'; id: string } | null = null // "Add a view to the bar"
  openingFolder = false // "Open a folder" (OpenFolder.tsx)
  forRun = false // a link brought a run: the one that the window was opened with, or one that it was given since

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
      this.projectPicked()
    })
    let over = narrowWindow.detailOver()
    narrowWindow.subscribe(() => {
      if (narrowWindow.detailOver() === over) return
      over = !over
      this.fitPane()
      this.changed()
    })
    history.subscribe(() => this.show(history.current()))
    this.selection.subscribe(() => this.selectionChanged())
    // Where the window opens: the address it was opened at, else the last one the user saw. It is settled before the
    // dock is there, so that the bar and the sidebar have its area from their first frame on.
    const atRun = () => resolve(history.current())?.page.id === 'runs/run'
    if (history.hasHash()) this.forRun = atRun()
    else history.go(parse(this.navLast().address ?? '') ?? { path: ['home'], query: {} }, { replace: true })
    history.subscribe(() => (this.forRun ||= atRun()))
  }

  // attach takes the dock once it is ready and shows the address.
  attach(api: DockviewApi) {
    this.detach()
    this.api = api
    this.room = null
    const changed = () => this.changed()
    this.disposables = [
      api.onDidLayoutChange((event: LayoutChangeEvent) => {
        if (event.reasons.has('structure') || (event.reasons.has('geometry') && this.resizing)) this.markChanged()
        if (!this.keepsOnly(event.reasons)) changed()
        this.scheduleSave()
      }),
      api.onDidActivePanelChange(() => {
        this.activeChanged()
        this.projectUsed()
        changed()
      }),
      api.onDidActiveGroupChange((group) => {
        this.noteUse(group as DockviewGroupPanel | undefined)
        changed()
      }),
      api.onDidMaximizedGroupChange(() => {
        this.quiet = true
        queueMicrotask(() => (this.quiet = false))
        this.coverDocks()
        changed()
      }),
      api.onWillMutateLayout(() => this.beginStep()),
      // For a drop on the page's edge dockview makes a place there before it says that it changes the page: an Undo
      // brought that empty place back.
      api.onWillDrop(() => {
        this.beginStep()
        this.queueStep()
      }),
      api.onDidRemovePanel((panel) => {
        const place = this.before.get(panel.id)
        if (place && !this.loading && !this.silent) {
          this.closing[panel.id] = place
          this.keepKeysSoon()
        }
        if (documentOf(panel)) this.settle() // what is open is no change of the page's layout
        this.hideEmptyDocks()
        changed()
      }),
      api.onDidMovePanel(({ panel }) => {
        if (this.loading) return
        this.pending?.moved.add(panel.id)
        if (panel.api.location.type === 'popout') this.unmarked()
        else this.windowClosed(panel)
        this.hideEmptyDocks()
      }),
      api.onDidMutateLayout(() => {
        if (this.key && Object.keys(this.closing).length) this.keepPlaces(this.closing)
        this.queueStep()
      }),
      api.onWillShowOverlay((zone) => showLanding(api, zone, (panel) => this.nameOf(panel))),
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
      listen(window, 'focusin', (event) => this.noteKeys(event.target)),
      listen(window, 'pointerdown', (event) => {
        if ((event.target as Element | null)?.closest?.('.dv-sash, [class*="dv-resize-handle-"]')) this.resizing = true
      }),
      // dockview says nothing of a dock that got another size.
      listen(window, 'pointerup', () => {
        if (!this.resizing) return
        setTimeout(() => {
          this.resizing = false
          this.arranged = true
          this.scheduleSave()
        }, 150)
      }),
    ]
    this.lockApplied = null
    this.key = ''
    this.resolved = null
    this.show(this.history.current())
    const wanted = this.wanted
    this.wanted = null
    if (wanted) this.openPanel(wanted)
  }

  detach() {
    this.saveNow()
    clearTimeout(this.keysSoon)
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

  // keepsOnly says that nothing but the state that a page keeps of its own (state.set) is another one. It shows nowhere around the
  // page, and a canvas keeps where somebody is on it while they move there: the whole window was drawn anew for that, several times
  // a second.
  private keepsOnly(reasons: LayoutChangeEvent['reasons']): boolean {
    if (!this.api || !reasons.has('panelParameters')) return false
    const told = JSON.stringify(this.api.panels.map(({ id, params }) => [id, { ...params, state: undefined }]))
    const same = told === this.told
    this.told = told
    return same && reasons.size === 1
  }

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
    return this.resolved ? this.resolved.app : appAt(format(this.address()))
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
    const last = this.appShown()?.extension === extension ? undefined : own(this.navLast().apps, extension)
    this.go(last && appAt(last)?.extension === extension ? last : appAddress(app))
  }

  // isOver says that what an address showed is over: a plan that has started is a run now, and a discarded one is gone;
  // a run or a project may be gone since.
  private isOver(address: string): boolean {
    const a = parse(address)
    const r = a && resolve(a)
    if (!r) return false
    const { run, project, plan, chat } = r.params
    if (r.page.id === 'runs/plan') return this.startedRuns.has(plan) || this.overHere.has(plan)
    if (chat) return this.overHere.has(chat)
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

  // planOver says that nothing leads back to a plan: it was just approved and started here, or another took its place.
  planOver(key: string) {
    this.overHere.add(key)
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
    const other = key !== this.key
    const front = this.frontPanel()?.id
    if (other) {
      this.adding = false
      this.saveNow()
      this.load(r, key)
    }
    this.resolved = r
    const open = this.documentAt(r, a, other)
    if (a.query.doc && !open) {
      a = withQuery(a, { doc: null })
      this.history.go(a, { replace: true })
    }
    if (other || !this.staying) this.bringFront(r, open)
    this.projectUsed(this.frontPanel())
    this.remember(a, r)
    if (!other) {
      if (this.frontPanel()?.id !== front) this.keepKeysSoon()
      return
    }
    this.openLate()
    // Who goes to a view of terminals goes to type in one. Another page has the keys when what had them went with the
    // last one, and the first page has them when nothing else took them.
    if (r.page.tiles) this.focusActiveTab()
    else this.keepKeysSoon()
  }

  // stay makes the address name what the user picked on the page, which stays as it is: the panel in use
  // keeps the keys, and a pane they hid stays hidden. Going to an address brings its tab to the front.
  private staying = false

  private stay(change: () => void) {
    this.staying = true
    try {
      change()
    } finally {
      this.staying = false
    }
  }

  // bringFront shows what an address names of its page: a document that is open, else its tab.
  private bringFront(r: Resolved, open: IDockviewPanel | undefined) {
    if (open) this.reveal(open.id)
    else if (r.tab) this.reveal(r.tab.panel, true)
    else this.revealNamed(r)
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
  // extension's own page has the panels the extension has now, unless the user changed the page.
  private registryChanged() {
    this.nameExtensions()
    const r = this.resolved
    if (r && this.api && !this.loading && !this.showing) {
      const at = this.history.current()
      // The bare address of an extension waited for this list to say which page it is.
      if (canonical(at) !== at) {
        this.key = ''
        return this.show(at)
      }
      const now = resolve(at)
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
    if (key === this.key && !this.isBehind(r, key, this.madeFrom)) {
      this.resolved = r
      return
    }
    this.saveNow()
    this.load(r, key)
    this.resolved = r
    this.bringFront(r, this.documentAt(r, this.history.current()))
    this.remember(this.history.current(), r)
    this.keepKeysSoon()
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
        this.addTab(api, id, place && this.amongThose(id, place))
      }
      const panel = api.getPanel(id)
      if (panel && !panel.params?.[PAGE_TAB]) panel.api.updateParameters({ [PAGE_TAB]: true })
    }
    const going = api.panels.filter((panel) => {
      const from = extensionOf(panel.id)
      if (!from || want.has(panel.id) || !(panel.params?.[PAGE_TAB] || manifestScope(panel.id) === scope)) return false
      // An extension that is not listed is gone only once the list is complete.
      return isListed(from.extension) || registry.complete
    })
    if (!going.length) return
    const places = this.places() // of all of them before the first goes, which moves the ones behind it
    for (const { id } of going) {
      const place = places.get(id)
      if (place) this.keepPlaces({ [id]: { ...place, ...('index' in place && { index: this.rowOf(place, places).indexOf(id) }), away: true } })
      this.removeQuietly(id)
    }
  }

  // rowOf is the tabs of the group that a place is in, with those that went with their extension where they
  // were. A tab that goes keeps its index in this row, so that the tabs of several extensions stand in the
  // order they had, whichever goes and comes back first.
  private rowOf(place: Place, places = this.places()): string[] {
    const here = (one: Place | undefined): one is Place => !!one && spotOf(one) === spotOf(place)
    const row = [...places].flatMap(([id, one]) => (here(one) ? [id] : []))
    const away = Object.keys(this.allPlaces()[this.key] ?? {}).flatMap((id) => {
      const kept = this.placeOf(id)
      return here(kept) && kept.away && 'index' in kept && !places.has(id) ? [{ id, index: kept.index }] : []
    })
    for (const { id, index } of away.sort((a, b) => a.index - b.index)) row.splice(index, 0, id)
    return row
  }

  // amongThose is the place of a tab that comes back, by the tabs that are there now.
  private amongThose(id: string, place: Place): Place {
    if (!('index' in place)) return place
    const row = this.rowOf(place)
    return { ...place, index: row.slice(0, row.indexOf(id)).filter((one) => this.api?.getPanel(one)).length }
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
    this.history.go(to, { replace: true })
    this.showResolved(to)
    this.sayInstead(words, a)
  }

  // sayInstead tells why another page shows than the one asked for, and which.
  private sayInstead(words: string, asked?: Address) {
    toast.add({ title: words, description: this.resolved ? `Showing ${placeWords(this.resolved, asked?.path)} instead.` : undefined, data: { lamp: 'hollow-amber' } })
  }

  // leave goes from the page of an item that is gone to its area's root, in place, and says so if asked.
  private leave(area: AreaId, words?: string) {
    this.go(AREA_BY_ID[area].root, { replace: true })
    if (words) this.sayInstead(words)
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
    // A workspace shows its own run and project: the ones it showed last, when the address names none.
    if (r.page.id === 'workspaces' && r.params.workspace && !a.query.run && !a.query.project) {
      const picks = this.workspacePicks()[r.params.workspace]
      const { run, task } = this.selection.get()
      if (picks && (picks.run || picks.project)) return withQuery(a, { ...picks, task: picks.run === run ? task : null })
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
  // or chat, the settings section or the one setting.
  private applyParams(r: Resolved, a: Address) {
    const { run, project, section, chat, plan } = r.params
    if (run) this.selection.pickTask(a.query.task ?? null, run)
    if (project && this.knowsProject(project)) this.pickProject(project)
    if (r.page.id === 'workspaces' && r.params.workspace) {
      const { run: shows, task, project: in_ } = a.query
      if (shows && (task || shows !== this.selection.get().run)) this.selection.pickTask(task ?? null, shows)
      if (in_) this.pickProject(in_)
      this.keepPicks(r.params.workspace, { run: shows, project: in_ })
    }
    if (chat) this.selection.pickChat(chat)
    if (plan) this.selection.pickPlan(plan)
    if (r.page.id !== 'settings') return
    const { setting } = a.query
    if (setting) queueMicrotask(() => showSetting(setting))
    else if (section && SECTIONS.some((s) => s.id === section)) queueMicrotask(() => showSection(section as SectionId))
  }

  // remember keeps the address as the last one, and the last of its area or its app. The page of an
  // extension that is not here (yet) may turn out to be an app's: it is the last of neither.
  private remember(a: Address, r: Resolved) {
    const last = this.navLast()
    const text = format(r.page.id === 'settings' ? withQuery(a, { setting: null }) : a) // led to a setting once, not each time
    const next: NavLast = { ...last, address: text }
    if (r.app) next.apps = { ...last.apps, [r.app.extension]: text }
    else if (!isAbsent(r)) next.areas = { ...last.areas, [r.page.area]: text }
    if (JSON.stringify(next) !== JSON.stringify(last)) void this.prefs.set(NAV_LAST, next)
  }

  // tabAddress is the address of a tab of the page shown: of the same run and task, the same run filter.
  tabAddress(tabId: string): Address | null {
    const r = this.resolved
    if (!r) return null
    const { task, show, model } = this.address().query
    const kept = r.page.id === 'runs/run' ? { task } : r.page.id === 'runs/all' ? { show, model } : {}
    return pageAddress(r.page, r.params, tabId, kept)
  }

  // leaveRunFilter takes the run filter All runs' address names out of it: the user changed it.
  leaveRunFilter() {
    const a = this.address()
    if (this.resolved?.page.id === 'runs/all' && (a.query.show || a.query.model || a.query.ended)) this.stay(() => this.history.go(withQuery(a, { show: null, model: null, ended: null }), { replace: true }))
  }

  // activeChanged follows a panel brought to the front in the tabs group: the address names its tab.
  private activeChanged() {
    const r = this.resolved
    const api = this.api
    if (!r || !api || this.loading || this.showing) return
    const active = api.activePanel
    if (!active || active.group.id !== this.tabsGroup) return
    const t = r.tabs.find((tab) => tab.panel === active.id)
    const to = t ? this.tabAddress(t.id) : this.documentAddress(active.id)
    if (!to || (t?.id === r.tab?.id && !this.address().query.doc)) return
    this.stay(() => this.history.go(to, { replace: true }))
  }

  // ---- documents, each in a tab of its own (documents.ts)

  // documentAddress is the address of a document that is open in the extension's page that is shown.
  documentAddress(id: string): Address | null {
    const r = this.resolved
    const at = extensionOf(id)
    if (!at?.key || r?.page.id !== 'extensions/panel' || r.params.extension !== at.extension) return null
    return pageAddress(r.page, r.params, at.panel, { doc: at.key })
  }

  // documentAt is the open document that an address of an extension's page names. Who comes from another page finds the
  // project that is picked now: one of another project waits among the tabs.
  private documentAt(r: Resolved, a: Address, arrives = false): IDockviewPanel | undefined {
    if (r.page.id !== 'extensions/panel' || !a.query.doc) return undefined
    const panel = this.api?.getPanel(instanceId(extensionPanelId(r.params.extension, r.params.panel), a.query.doc))
    const of = documentOf(panel)
    return of && !(arrives && this.elsewhere(of)) ? panel : undefined
  }

  // openDocument shows a document of an extension's page in its tab: a new one when it is not open, among the tabs of the
  // panel beside, else among those of the page, which shows first. It answers the tab's panel. With only the tab that it has
  // will do: without one the page itself shows, and there is no answer.
  openDocument(page: string, of: Document, { title, beside, only = false }: { title?: string; beside?: string; only?: boolean } = {}): string | undefined {
    const near = !!beside && !!this.api?.getPanel(beside)
    if (!near && !this.comesTo(page, of)) this.openPanel(page)
    const api = this.api
    if (!api) return undefined
    const there = panelOf(api, page, of)?.id
    if (!there && only) {
      if (near) this.openHere(page)
      return undefined
    }
    const id = there ?? this.addDocument(api, page, of, title, beside)
    const to = this.documentAddress(id)
    if (to) this.go(to)
    else this.reveal(id)
    return id
  }

  // comesTo goes from another page of the app straight to the tab that a document has in its extension's page: what else is
  // in front there stays as it was left. It says whether the document is open on the page shown.
  private comesTo(page: string, of: Document): boolean {
    const api = this.api
    const def = registry.get(page)
    if (!api || !def) return false
    if (!api.getPanel(page) && !this.opensHere(page, def)) {
      const own = PAGE_BY_ID['extensions/panel']
      const params = this.paramsFor(own, page)
      this.go(pageAddress(own, params, params.panel, { doc: documentKey(api, page, of) }))
    }
    return !!panelOf(api, page, of)
  }

  private addDocument(api: DockviewApi, page: string, of: Document, title?: string, beside?: string): string {
    this.inactive = true
    try {
      return this.quietly(() => this.openInstance(page, documentKey(api, page, of), { title, params: { ...of }, beside, direction: 'within' }))
    } finally {
      this.inactive = false
      this.settle()
    }
  }

  // mayOpen says whether a document is open in a page, or has room there.
  mayOpen(page: string, of: Document): boolean {
    return !this.api || !!panelOf(this.api, page, of) || documentsOf(this.api, page).length < MOST_DOCUMENTS
  }

  // A document stays about its own project. The one in use has that picked: the chat beside it, and all else in the app, is
  // about the picked one. Once another is picked, the page itself comes to the front, with what there is in that. A tab of a
  // run's page, or of a project's, stays about that one's in the same way.
  private projectUsed(panel: IDockviewPanel | undefined = this.api?.activePanel) {
    if (this.loading) return
    const scope = panel && scopeOf(panel.id)
    const own = documentOf(panel)?.project ?? (scope && this.projectInScope(scope))
    if (own) this.pickProjectAt(own)
  }

  // pickedFolder is the root folder of the project that the app is about now, or ''.
  pickedFolder = () => this.folders[this.projectToShow() ?? ''] ?? ''

  // pickProjectAt picks the project with that root folder, or that id, when it is one of the app's.
  pickProjectAt(at: string) {
    const project = this.knownProjects?.includes(at) ? at : this.projectAt(at)
    if (project) this.pickProject(project)
  }

  private pickedWas: unknown

  private projectPicked() {
    const picked = this.prefs.get(PICKED_PROJECT)
    if (picked === this.pickedWas) return
    this.pickedWas = picked
    const front = this.frontPanel()
    const of = documentOf(front)
    if (front && of && this.elsewhere(of)) this.reveal(instanceOf(front.id)!.kind)
  }

  // elsewhere: the document is in a project that is not the picked one.
  private elsewhere({ project }: Document): boolean {
    const id = this.projectAt(project)
    return !!id && id !== this.projectToShow()
  }

  private projectAt(root: string): string | undefined {
    return root ? Object.keys(this.folders).find((id) => sameFolder(this.folders[id], root)) : undefined
  }

  // bringDocuments puts the documents that were open among the tabs of a page that is laid out anew: Reset and an update of
  // the extension change the layout, not what is open.
  private bringDocuments(was: SerializedDockview | null) {
    const api = this.api
    const group = this.tabsGroup && api?.getGroup(this.tabsGroup)
    if (!api || !group) return
    for (const { id, title, params } of Object.values(was?.panels ?? {})) {
      if (documentOf({ id, params }) && !api.getPanel(id)) this.add(api, id, { referenceGroup: group.id }, { title, params, inactive: true })
    }
  }

  // selectionChanged keeps the address naming the run and task picked, when the page shows one: a task in
  // place of the address, another run as a page of its own in the history, so Back returns to the run
  // before. A list of runs walked with the arrows leaves only the run it stopped at.
  private walkedAt = 0

  private selectionChanged() {
    const r = this.resolved
    if (r && !this.showing && r.page.id === 'workspaces' && r.params.workspace) {
      // A workspace's address names the run it shows, and the task picked in it.
      const { run, task } = this.selection.get()
      const a = this.address()
      if ((run ?? undefined) === a.query.run && (task ?? undefined) === a.query.task) return
      this.keepPicks(r.params.workspace, { run: run ?? undefined, project: a.query.project })
      return this.stay(() => this.history.go(withQuery(a, { run, task }), { replace: true }))
    }
    if (!r || this.showing || r.page.id !== 'runs/run') return
    const { run, task } = this.selection.get()
    const a = this.address()
    if (run && run !== r.params.run) {
      const walking = Date.now() - this.walkedAt < WALK
      this.walkedAt = Date.now()
      return this.stay(() => this.history.go(pageAddress(r.page, { run }, r.tab?.id ?? null, { task }), { replace: walking }))
    }
    if ((task ?? undefined) !== a.query.task) this.stay(() => this.history.go(withQuery(a, { task }), { replace: true }))
  }

  // ---- what is shown

  page(): PageDef | null {
    return this.resolved?.page ?? null
  }

  // itemShown names the page shown and its item (the run, the project, the workspace and what it shows,
  // the plan), whichever of its tabs is in front.
  itemShown(): string {
    const r = this.resolved
    if (!r) return ''
    const { run, project, plan, chat } = this.address().query
    const items = Object.entries(r.params).flatMap(([name, item]) => (TAB_PARAMS.includes(name) ? [] : [item]))
    return [r.page.id, ...items, run, project, plan, chat].filter(Boolean).join('/')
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

  // tabWord is the page's own word for one of its tabs. A panel dragged out of them keeps it on this page: what was
  // Problems does not become Extension problems as it is dropped below. In a window of its own it has its whole title.
  tabWord(id: string): string | undefined {
    if (this.api?.getPanel(id)?.api.location.type === 'popout') return undefined
    return this.resolved?.tabs.find((t) => t.panel === id)?.title
  }

  // nameOf is what a panel is called on this page: by its head, by the words that say where it lands, in a menu and in
  // the notice of a change. title is what it was called, of one that is gone.
  nameOf(id: string, title?: string): string {
    return this.tabWord(id) ?? nameOfPanel({ id, title: this.api?.getPanel(id)?.title ?? title ?? registry.get(id)?.title })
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
    return region === 'sidebar' ? this.sidebarOn(this.resolved?.page) : this.dockVisible(REGION_SIDE[region])
  }

  // A narrow window's sidebar lays over the page, open only when asked for (Z28). A page that asks for the whole width has
  // its own word on it.
  private sidebarOn(page: PageDef | undefined): boolean {
    if (page?.sidebar === false) return false
    if (narrowWindow.sidebarOver()) return narrowWindow.isSidebarOpen()
    return page?.aside ? this.prefs.get(SIDEBAR_ASIDE) === true : this.prefs.get(SIDEBAR_HIDDEN) !== true
  }

  // regionUsed: the region holds a panel, shown or hidden.
  regionUsed(region: Region): boolean {
    return (this.api?.getEdgeGroup(REGION_SIDE[region]) && this.api.groups.some((g) => g.api.location.type === 'edge' && g.api.location.position === REGION_SIDE[region] && g.panels.length > 0)) ?? false
  }

  // inDrawer: the panel's place is in the drawer, whether that shows or not.
  inDrawer(id: string): boolean {
    const at = this.api?.getPanel(id)?.api.location
    return at?.type === 'edge' && at.position === REGION_SIDE.drawer
  }

  hasSidebar(): boolean {
    return this.resolved?.page.sidebar !== false
  }

  // toggleRegion shows or hides the sidebar, the detail pane or the drawer. Not a change to the page's
  // arrangement: it does not mark the page Customized.
  toggleRegion(region: Region | 'sidebar') {
    if (region === 'sidebar') {
      if (!this.hasSidebar()) return
      if (narrowWindow.sidebarOver()) narrowWindow.setSidebarOpen(!narrowWindow.isSidebarOpen())
      else if (this.resolved?.page.aside) void this.prefs.set(SIDEBAR_ASIDE, !this.regionShown('sidebar'))
      else void this.prefs.set(SIDEBAR_HIDDEN, this.regionShown('sidebar'))
      this.changed()
      return
    }
    const api = this.api
    if (!api || !this.holdsPanels()) return
    const side = REGION_SIDE[region]
    if (api.getEdgeGroup(side) && api.isEdgeGroupVisible(side)) {
      this.closeDock(api, side)
    } else {
      ensureRegion(api, region)
      this.showDock(side)
      if (region === 'drawer') this.takeKeys(side)
    }
    this.arranged = true
    this.changed()
    this.scheduleSave()
  }

  // The drawer is opened to type in its terminal: it takes the keys as it opens, an empty one on its key that makes a
  // terminal. As a dock closes that has them, they go back to what had them last outside it: what is typed must never go
  // to a terminal that is out of sight. A command of the palette closes one while the palette has them: they are due
  // once it has gone (giveKeys).
  private readonly keysWere = new Map<DockSide, HTMLElement>()
  private keysDue: DockSide | null = null

  private noteKeys(at: EventTarget | null) {
    if (!(at instanceof HTMLElement) || at === document.body || at.closest('[data-base-ui-portal]')) return
    this.keysDue = null
    for (const side of ['left', 'right', 'bottom'] as const) if (!this.dockGroup(side)?.element.contains(at)) this.keysWere.set(side, at)
  }

  // The same for the panel in use, which a key moves, floats or closes: as a dock closes that holds it, it is the one
  // that was in use last outside it, never one out of sight.
  private readonly usedWere = new Map<DockSide, string>()

  private noteUse(group: DockviewGroupPanel | undefined) {
    const at = group?.api.location
    if (!group || !at) return
    for (const side of ['left', 'right', 'bottom'] as const) if (at.type !== 'edge' || at.position !== side) this.usedWere.set(side, group.id)
  }

  private leaveHidden() {
    const api = this.api
    const at = api?.activeGroup?.api.location
    if (!api || at?.type !== 'edge' || this.dockVisible(at.position as DockSide)) return
    const was = api.getGroup(this.usedWere.get(at.position as DockSide) ?? '')
    const shows = was && (was.api.location.type !== 'edge' || this.dockVisible(was.api.location.position as DockSide))
    const group = shows ? was : (this.tabsGroup && api.getGroup(this.tabsGroup)) || (this.gridGroups().length ? this.centreGroup() : undefined)
    group?.activePanel?.api.setActive()
  }

  private dockGroup(side: DockSide): DockviewGroupPanel | undefined {
    const dock = this.api?.getEdgeGroup(side)
    return dock && (this.api!.getGroup(dock.id) as DockviewGroupPanel | undefined)
  }

  private holdsKeys(side: DockSide): boolean {
    return !!this.dockGroup(side)?.element.contains(document.activeElement)
  }

  private takeKeys(side: DockSide) {
    const group = this.dockGroup(side)
    if (!group) return
    const panel = group.activePanel
    if (!panel) return focusEmptyGroup(group.element)
    panel.api.setActive()
    if (!focusPanel(panel.id) && panel.id !== 'terminals') focusGroup(group.element, null)
  }

  private closeDock(api: DockviewApi, side: DockSide) {
    const held = this.holdsKeys(side)
    this.docks.note(api)
    if (!held && api.activeGroup === this.dockGroup(side)) this.keysDue = side
    api.setEdgeGroupVisible(side, false)
    this.leaveHidden()
    if (held) this.giveKeysBack(side)
  }

  private giveKeysBack(side: DockSide) {
    const was = this.keysWere.get(side)
    if (was?.isConnected) was.focus()
    if (was && document.activeElement === was) return
    if (!this.gridGroups().length) return focusEmptyView()
    this.centreGroup().activePanel?.api.setActive()
    this.focusActiveTab()
  }

  // fitPane closes the detail pane of a page that a narrow window shows, which lays it over the page when
  // asked for (detail-over.ts), and puts it back once the window is wide. What is kept of the page says
  // what a wide window shows.
  private fitPane() {
    const api = this.api
    if (!api?.getEdgeGroup('right') || !this.key) return
    const shown = api.isEdgeGroupVisible('right')
    if (narrowWindow.detailOver()) {
      this.paneShown.set(this.key, shown || this.covered.delete('right'))
      if (shown) this.closeDock(api, 'right')
      return
    }
    const wide = this.paneShown.get(this.key)
    this.paneShown.delete(this.key)
    if (!wide || shown) return
    if (api.hasMaximizedGroup()) return void this.covered.add('right')
    this.showDock('right')
    this.hideEmptyDocks()
  }

  // coverDocks has a panel that fills the page fill all of it: the docks close under it, and those that it covered are
  // back as it is restored. What is kept of the page has them open.
  private readonly covered = new Set<DockSide>()

  private coverDocks() {
    const api = this.api
    if (!api || this.loading) return
    if (!api.hasMaximizedGroup()) {
      for (const side of [...this.covered]) if (this.covered.delete(side)) this.showDock(side)
      return
    }
    for (const side of DOCK_SIDES) {
      if (!this.dockVisible(side)) continue
      this.closeDock(api, side)
      this.covered.add(side)
    }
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
    let asKept = false
    const workspace = r.page.id === 'workspaces' ? r.params.workspace : undefined
    try {
      this.roomFor(api, r.page)
      const sources: [unknown, number][] = []
      const kept = this.prefs.get(working(key))
      const shape = kept && typeof kept === 'object' ? (kept as Record<string, unknown>) : null
      const behind = !!shape && this.isBehind(r, key, shape[DEFAULT_KEY])
      if (shape && !behind) sources.push([shape, versionOf(shape)])
      const own = workspace ? this.saved.get(workspace) : undefined
      if (own) sources.push([own.arrangement, own.panels])
      const extension = workspace ? registry.layout(workspace) : undefined
      if (extension) sources.push([structuredClone(extension.arrangement), extension.panels])
      this.waiting = !!workspace && isExtensionWorkspace(workspace) && !sources.length
      this.absent = isAbsent(r)
      let restored = false
      for (const [json, version] of sources) {
        const { [TABS_KEY]: tabs, [DEFAULT_KEY]: from } = json as Record<string, unknown>
        const migrated = migrate(json, version, undefined, undefined, true)
        if (!migrated) continue
        try {
          clearAll(api)
          const arrangement = migrated.arrangement as unknown as Record<string, unknown>
          for (const carried of [VERSION_KEY, TABS_KEY, DEFAULT_KEY]) delete arrangement[carried]
          api.fromJSON(withLeastDrawer(migrated.arrangement))
          topHeaders(api)
          dropEmptyGroups(api)
          this.docks.begin(api, docksOf(migrated.arrangement))
          skipped = migrated.skipped
          this.tabsGroup = this.tabsGroupOf(r, tabs)
          this.madeFrom = typeof from === 'string' ? from : undefined
          restored = true
          asKept = json === shape && version === PANELS_VERSION && !skipped.length
          break
        } catch (error) {
          console.warn(`The ${r.page.title} page did not load as it was kept.`, error)
        }
      }
      const template = !restored && own ? templateOf(own.arrangement) : null
      if (template && own) {
        // A workspace made from a template: laid out now, and kept so.
        clearAll(api)
        const layout = TEMPLATE_BY_ID[template]
        if (layout) buildTemplate(api, layout)
        topHeaders(api)
        this.docks.begin(api, {})
        this.tabsGroup = null
        this.fill = own.id
      } else if (!restored) {
        this.tabsGroup = buildPage(api, r) // a workspace has no roles: empty
        this.docks.begin(api, { right: { size: REGION_SIZE.detail, part: 0 }, bottom: { size: r.page.drawerSize ?? REGION_SIZE.drawer, part: 0 } })
        this.madeFrom = defaultOf(r) ?? undefined
        if (behind) {
          this.keepRegions(shape as unknown as SerializedDockview)
          this.bringDocuments(shape as unknown as SerializedDockview)
        }
      }
    } finally {
      this.loading = false
    }
    this.key = key
    this.covered.clear()
    this.usedWere.clear() // the page before had groups of its own by the same names
    this.hideEmptyDocks()
    this.leaveHidden()
    this.fitPane()
    this.coverDocks()
    this.applyLock()
    this.applyTabsHeader()
    this.syncScopedTabs(r)
    this.arranged = false
    const now = asKept ? this.toKeep() : null
    this.base = { kept: this.keptNow(), here: now ? JSON.stringify(now) : '', shape: now ? shapeOf(now) : '' }
    if (this.fill) this.keepFilled(this.fill)
    if (skipped.length) toast.add({ title: `This page lost a panel`, description: skippedWords(skipped), data: { lamp: 'hollow-amber' } })
  }

  // isBehind: the page is as it came, and an update of the app or of its extension gave it another default
  // than the one its arrangement was made from.
  private isBehind(r: Resolved, key: string, from: unknown): boolean {
    const now = defaultOf(r)
    return now !== null && now !== from && !this.isChanged(key)
  }

  // keepRegions leaves a page laid out anew with the regions the user had shown and hidden, and the tabs
  // in front in them: neither makes the page Customized. A tab that stood alone in its region was nobody's
  // pick, so it does not stand before a new one.
  private keepRegions(shape: SerializedDockview) {
    const api = this.api!
    for (const side of Object.values(REGION_SIDE)) {
      const was = shape.edgeGroups?.[side]
      if (!was || !api.getEdgeGroup(side)) continue
      api.setEdgeGroupVisible(side, was.visible !== false)
      const { activeView, views } = (was.group ?? {}) as { activeView?: string; views?: string[] }
      const front = views && views.length > 1 ? api.getPanel(activeView ?? '') : undefined
      if (front?.group.id === api.getEdgeGroup(side)!.id) front.group.model.openPanel(front, { skipSetGroupActive: true })
    }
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

  // settle says that what the dock tells of its shape in a moment is the app's doing. One that comes while
  // another is on, such as a page gone to just after its tabs changed, keeps it on for its own.
  private settle() {
    const mine = (this.settling = {})
    queueMicrotask(() => {
      if (this.settling === mine) this.settling = null
    })
  }

  // resize gives the workbench the size of its box.
  resize(width: number, height: number) {
    if (!this.api || (this.room?.width === width && this.room.height === height)) return
    this.room = { width, height }
    this.docks.resize(this.api, width, height)
  }

  // roomFor empties the dock for another page, and gives it the size that it had on that one last. Its box takes its own as
  // the page is drawn, with the page's header and a sidebar or none: a page laid out in the room of the one before had each
  // of its panels styled, laid out and drawn twice, and its table show a column more, or one less, for a moment.
  private roomFor(api: DockviewApi, page: PageDef) {
    const was = this.resolved?.page
    if (was && this.room) this.rooms.set(this.roomKey(was), this.room)
    const room = this.rooms.get(this.roomKey(page))
    if (!room || (room.width === this.room?.width && room.height === this.room.height)) return
    clearAll(api)
    this.room = room
    api.layout(room.width, room.height)
  }

  // roomKey is a page, and what else the room of its panels hangs on. Another width of the sidebar is not in it: the dock
  // has that a moment later, as it had everything before.
  private roomKey(page: PageDef): string {
    return [page.id, this.sidebarOn(page), window.innerWidth, window.innerHeight, zoomNow()].join()
  }

  // arrangement is the dock's shape now, as it is kept: panels popped out into windows of their own are
  // where they came from, the docks as large as a large window has them, and the detail pane as a wide one has it.
  arrangement(): SerializedDockview | null {
    const json = this.api && withPopoutsHome(this.api.toJSON(), this.tabsGroup)
    if (json) {
      withWholeSizes(json.grid)
      this.docks.keep(this.api!, json)
    }
    for (const side of this.covered) if (json?.edgeGroups?.[side]) json.edgeGroups[side].visible = true
    const pane = json?.edgeGroups?.right
    if (pane) pane.visible = this.paneShown.get(this.key) ?? pane.visible
    return json
  }

  private changedPages(): string[] {
    const value = this.prefs.get(CHANGED)
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  }

  // isChanged: the page's arrangement is not its default any more (Customized).
  isChanged(key = this.key): boolean {
    return this.changedPages().includes(key)
  }

  // customized: the page differs from the one the app comes with, so its header says so and offers Reset. A Terminals
  // view comes empty, and so does a workspace made blank: what is there the user put there, not a change to anything.
  customized(): boolean {
    if (!this.isChanged() || this.resolved?.page.tiles) return false
    const kept = this.saved.get(this.workspaceShown() ?? '')?.arrangement as Partial<SerializedDockview> | undefined
    return !kept || Object.keys(kept.panels ?? {}).length > 0
  }

  // resetWords are what Reset is called on the page shown, before and after. A Terminals view comes empty, or with a
  // tile for each task at work in the run it follows.
  resetWords(): { ask: string; done: string } {
    const name = this.pageName()
    const view = this.terminalView()
    if (!view) return { ask: `Reset ${name}`, done: `Reset ${name}` }
    if (view.follows) return { ask: 'Lay the tiles out afresh', done: `Laid ${view.name} out afresh` }
    return { ask: 'Take every tile off this view', done: `Took every tile off ${view.name}` }
  }

  // markChanged marks the page Customized after a change of the user's (forced: one the user asked for,
  // even while the page settles).
  private markChanged(forced = false) {
    if ((!forced && (this.settling || this.quiet || this.windowing)) || this.loading || this.showing || !this.api || !this.key) return
    this.arranged = true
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
    const follow = this.followed()
    void this.prefs.set(working(key), undefined)
    this.key = ''
    this.load(r, key)
    this.bringDocuments(before)
    this.bringFront(r, this.documentAt(r, this.address()))
    this.clearChanged(key)
    this.forgetPlaces(key)
    if (follow) this.setFollowed({}) // the run's tasks at work join anew
    this.saveNow()
    this.changed()
    if (before) this.tellStep(this.pushStep({ key, label: this.resetWords().done, kind: 'reset', arrangement: before, tabs: tabsBefore, wasChanged, follow }))
  }

  // ---- Undo (Z26)

  // recording: a change of the dock now is the user's, to keep as an Undo step.
  private recording(): boolean {
    return !!this.api && !!this.key && !this.loading && !this.showing && !this.silent && !this.restoring && !this.settling && !this.quiet
  }

  // beginStep keeps the page as it is before a change.
  private beginStep() {
    if (!this.loading) this.before = this.places()
    this.closing = {}
    if (this.pending || !this.recording()) return
    const arrangement = this.arrangement()
    if (arrangement) this.pending = { key: this.key, arrangement, tabs: this.tabsGroup, wasChanged: this.isChanged(), places: this.before, moved: new Set() }
  }

  private queueStep() {
    if (!this.pending || this.stepQueued) return
    this.stepQueued = true
    queueMicrotask(() => {
      this.stepQueued = false
      this.commitStep()
    })
  }

  // commitStep keeps the change just made as a step, once the dock is done with it, and says so in a
  // notice with Undo; not of a panel the app opened by itself (Add panel says it was told to).
  private commitStep() {
    const p = this.pending
    this.pending = null
    if (!p || !this.api || p.key !== this.key || this.loading) return
    const titleOf = (id: string) => this.nameOf(id, p.arrangement.panels[id]?.title)
    const places = this.places()
    const change = describeChange(p.places, places, titleOf, [...p.moved], rearranged(p.arrangement.grid, this.api.toJSON().grid))
    if (!change) {
      // With its window closed, a panel is back where Undo would have put it.
      const last = this.lastStep()
      if (last?.kind === 'popout' && ![...places.values()].some((place) => place.at === 'popout')) this.steps = this.steps.filter((step) => step !== last)
      return
    }
    for (const [id, place] of p.places) if ('index' in place && places.get(id)?.at === 'popout') this.leftFrom.set(id, place.index)
    const { closed } = change
    const step = this.pushStep({ key: p.key, ...change, arrangement: p.arrangement, tabs: p.tabs, wasChanged: p.wasChanged })
    if (change.kind !== 'add' || p.told) this.tellStep(step, closed && closed.length > 1 ? closed.map(titleOf).join(', ') : undefined)
    // One the app opened by itself says nothing. The notice of a change before it would undo it too, so it goes;
    // that of a close stays: its Undo brings back what was closed, and nothing else.
    else if (this.noticed && !this.noticed.closed) this.dropNotice()
    this.changed()
  }

  // tellStep says a change of the page in its notice, with Undo.
  private tellStep(step: Step, description?: string) {
    this.tellChange(step, step.label, 'Undo', () => (step.closed ? this.undoClose(step, step.closed) : this.undoTo(step)), description)
  }

  private tellChange(step: Step, title: string, key: string, press: () => void, description?: string) {
    this.noticed = step
    toast.add({ id: CHANGE_NOTICE, title, description, actionProps: { children: key, onClick: press }, onRemove: () => this.noticed === step && (this.noticed = null) })
  }

  private dropNotice() {
    this.noticed = null
    toast.close(CHANGE_NOTICE)
  }

  // forgetSteps drops the steps of a page, with what was undone there and its notice.
  private forgetSteps(key: string) {
    this.steps = this.steps.filter((step) => step.key !== key)
    this.redos = this.redos.filter((redo) => redo.step.key !== key)
    if (this.noticed?.key === key) this.dropNotice()
  }

  // windowClosed is for a panel back from a window of its own that was closed. dockview tells that as a move
  // and as no change of the arrangement. The panel is where Undo would have put it, so the step that opened
  // the window goes, with its notice; and a dock that went with its last panel shows again.
  private windowClosed(panel: IDockviewPanel) {
    if (!this.api || this.pending || !this.recording()) return
    this.unmarked()
    const { location } = panel.api
    const { panels } = panel.group
    if (location.type === 'edge' && panels.length === 1) this.showDock(location.position as DockSide)
    // dockview puts it after the other tabs: back to its own place among them.
    const index = this.leftFrom.get(panel.id) ?? panels.length
    this.leftFrom.delete(panel.id)
    if (index < panels.length - 1) this.quietly(() => panel.api.moveTo({ group: panel.group, index }))
    const last = this.lastStep()
    if (last?.kind !== 'popout' || this.api.groups.some((group) => group.api.location.type === 'popout')) return
    this.steps = this.steps.filter((step) => step !== last)
    if (this.noticed === last) this.dropNotice()
    this.changed()
  }

  // unmarked keeps a window of a panel's own, opened or closed now, from marking the page Customized: the
  // panel comes home when its window closes, and when the page loads again.
  private unmarked() {
    this.windowing = true
    setTimeout(() => (this.windowing = false))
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

  private pushStep(made: Omit<Step, 'address'>): Step {
    const step = { follow: this.followed(), ...made, address: this.address() }
    this.steps = [...this.steps, step].slice(-UNDO_DEPTH)
    this.redos = this.redos.filter((redo) => redo.step.key !== step.key)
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

  // returnTo goes back to the page a step is about, when its Undo is pressed on another; false when the
  // step was undone already, or its page is gone.
  private returnTo(step: Step): boolean {
    if (!this.api || !this.steps.includes(step)) return false
    if (step.key !== this.key) this.go(step.address)
    return step.key === this.key
  }

  // undoTo puts the page back as it was before step: that change and the page's later ones are undone. Redo does
  // them again, one by one.
  undoTo(step: Step) {
    if (!this.returnTo(step)) return
    const undone = this.steps.slice(this.steps.indexOf(step)).filter((s) => s.key === step.key)
    const now = this.arrangement()
    if (now) {
      const last: Omit<Redo, 'step'> = { arrangement: now, tabs: this.tabsGroup, wasChanged: this.isChanged(), follow: this.followed() }
      const redos = undone.map((s, i): Redo => ({ ...(undone[i + 1] ?? last), step: s }))
      this.redos = [...this.redos, ...redos.reverse()].slice(-UNDO_DEPTH)
    }
    this.steps = this.steps.filter((s) => !undone.includes(s))
    this.putBackAs(step.key, step)
    // The notice whose key was pressed closes first.
    queueMicrotask(() => this.tellChange(step, `Undone: ${undone.length > 1 ? `${undone.length} changes` : step.label}`, 'Redo', () => this.redoOf(step)))
  }

  private lastRedo(): Redo | null {
    return this.redos.findLast((redo) => redo.step.key === this.key) ?? null
  }

  canRedo(): boolean {
    return !!this.lastRedo()
  }

  // redoLabel is what Redo would do again on this page.
  redoLabel(): string | null {
    return this.lastRedo()?.step.label ?? null
  }

  redo() {
    const redo = this.lastRedo()
    if (redo) this.redoOf(redo.step)
  }

  // redoOf does a change again that was undone last on its page.
  private redoOf(step: Step) {
    const redo = this.redos.findLast((r) => r.step.key === step.key)
    if (!this.api || redo?.step !== step) return
    if (step.key !== this.key) this.go(step.address)
    if (step.key !== this.key) return
    this.redos = this.redos.filter((r) => r !== redo)
    this.steps = [...this.steps, step].slice(-UNDO_DEPTH)
    this.putBackAs(step.key, redo)
    queueMicrotask(() => this.tellStep(step))
  }

  // putBackAs lays the page out as it was at a moment.
  private putBackAs(key: string, { arrangement, tabs, wasChanged, follow }: Omit<Redo, 'step'>) {
    this.undoReset(key, arrangement, tabs, wasChanged)
    if (follow) {
      // The tasks that joined the view since have no tile in it now: they come back as hidden ones do.
      const { seen = [], hidden = [] } = follow
      const joined = (this.followed()?.seen ?? []).filter((task) => !seen.includes(task))
      this.setFollowed({ seen: [...seen, ...joined], hidden: [...hidden, ...joined] })
    }
    this.keepKeys()
  }

  // undoClose brings back what a close took out: the page as it was before it or, once the page has
  // changed since, the panels alone, each where it was and as it was.
  private undoClose(step: Step, closed: string[]) {
    if (!this.returnTo(step)) return
    if (step === this.lastStep()) return this.undoTo(step)
    for (const id of closed) {
      if (this.hasPanel(id) || this.ended.has(id)) continue
      this.addHere(id)
      const { title, params } = step.arrangement.panels[id] ?? {}
      const back = this.api?.getPanel(id)
      if (title) back?.api.setTitle(title)
      if (params) back?.api.updateParameters(params)
    }
    this.keepKeys()
    this.changed()
  }

  private undoReset(key: string, arrangement: SerializedDockview, tabs: string | null, wasChanged: boolean) {
    const api = this.api
    if (!api || this.key !== key) return
    this.loading = true
    try {
      putBack(api, withLeastDrawer(arrangement))
      this.docks.begin(api, docksOf(arrangement))
      this.tabsGroup = this.resolved && this.tabsGroupOf(this.resolved, tabs)
      for (const { id } of [...api.panels]) if (this.ended.has(id)) this.removeQuietly(id)
    } catch (error) {
      console.warn('The page did not come back as it was.', error)
    } finally {
      this.loading = false
    }
    this.hideEmptyDocks()
    this.fitPane()
    this.applyTabsHeader()
    if (this.resolved) this.syncScopedTabs(this.resolved)
    if (wasChanged) {
      const list = this.changedPages()
      if (!list.includes(key)) void this.prefs.set(CHANGED, [...list, key])
    } else this.clearChanged(key)
    this.arranged = true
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

  // toKeep is the page's arrangement with what it carries (VERSION_KEY and the others).
  private toKeep() {
    const json = this.arrangement()
    return json && { ...json, [VERSION_KEY]: PANELS_VERSION, [TABS_KEY]: this.tabsGroup ?? undefined, [DEFAULT_KEY]: this.madeFrom }
  }

  private keptNow(): string {
    return JSON.stringify(this.prefs.get(working(this.key))) ?? ''
  }

  // saveNow keeps the page's arrangement, once it is another one here. Only what the person did in this window writes
  // over what another window kept of the same page since; and sizes that follow the window's are nothing to keep.
  // The page of an extension that is not here holds what an address named, and no arrangement to keep.
  saveNow() {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    if (!this.api || this.loading || !this.key || this.waiting || this.absent) return
    const now = this.toKeep()
    if (!now) return
    const { arranged, base } = this
    const here = JSON.stringify(now)
    const shape = shapeOf(now)
    this.arranged = false
    if (arranged ? here === base.here : shape === base.shape || this.keptNow() !== base.kept) return
    void this.prefs.set(working(this.key), now)
    this.base = { kept: here, here, shape }
  }

  // keepState is for what the page of an extension wants kept with its panel once another page of the app is on: it goes
  // into what is kept of the one it was on.
  keepState(page: string, panel: string, state: unknown) {
    const kept = this.prefs.get(working(page)) as SerializedDockview | undefined
    const was = kept?.panels?.[panel]
    if (!kept || !was || page === this.key) return
    void this.prefs.set(working(page), { ...kept, panels: { ...kept.panels, [panel]: { ...was, params: { ...was.params, state } } } })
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
    const way = fromHere(this)
    const id = newLayoutId()
    await this.saved.put(id, cleanName(name), arrangement)
    this.saveNow()
    void this.prefs.set(working(`workspace:${id}`), { ...arrangement, [VERSION_KEY]: PANELS_VERSION })
    if (go) way.go(() => this.go(`#/workspaces/${id}`), `${cleanName(name)} is in Workspaces`)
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

  // newWorkspace makes a workspace of the user's and goes to it: blank, laid out from a template (templates.ts;
  // run: the one it shows at first), or a copy of a workspace, the user's or an extension's, as it is now.
  async newWorkspace(name: string, from: { template: string; run?: string } | { copy: string } | { blank: true }): Promise<string> {
    const way = fromHere(this)
    const id = newLayoutId()
    let arrangement: Record<string, unknown> = templateMark(BLANK)
    let panels = PANELS_VERSION
    let places: unknown
    if ('template' in from) arrangement = templateMark(from.template)
    else if ('copy' in from) {
      const kept = this.workspaceKept(from.copy)
      if (!kept) throw new Error('That workspace is gone.')
      arrangement = withPopoutsHome(structuredClone(kept.shape) as SerializedDockview) as unknown as Record<string, unknown>
      panels = kept.panels
      places = this.allPlaces()[`workspace:${from.copy}`]
    }
    const named = uniqueName(cleanName(name), this.names())
    await this.saved.put(id, named, arrangement as unknown as SerializedDockview, panels)
    if (places) void this.prefs.set(PLACES, { ...this.allPlaces(), [`workspace:${id}`]: structuredClone(places) })
    const at = withQuery({ path: ['workspaces', id], query: {} }, { run: 'template' in from ? (from.run ?? null) : null })
    way.go(() => this.go(at), `${named} is in Workspaces`)
    return id
  }

  // workspaceKept is a workspace as it is now, whether or not it is on the page: as it was left, else as it is
  // saved or as its extension has it, with the version of the panel names it was made with. One made from a
  // template and never shown is still that template's mark.
  workspaceKept(id: string): { shape: unknown; panels: number } | null {
    if (id === this.workspaceShown()) {
      const shape = this.arrangement()
      if (shape) return { shape, panels: PANELS_VERSION }
    }
    const left = this.prefs.get(working(`workspace:${id}`))
    if (left && typeof left === 'object') return { shape: left, panels: versionOf(left) }
    const kept = this.saved.get(id) ?? registry.layout(id)
    return kept ? { shape: kept.arrangement, panels: kept.panels } : null
  }

  // holdsRunPanel: a panel on the page is about a run, in front of its group or behind.
  holdsRunPanel(): boolean {
    return (this.api?.panels ?? []).some(({ id }) => {
      const def = registry.get(id)
      return !!def && (def.needsRun || def.scope === 'run')
    })
  }

  // workspaceShows is the run a workspace showed last.
  workspaceShows(id: string): string | undefined {
    return this.workspacePicks()[id]?.run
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

  // deleteWorkspace deletes one of the user's workspaces and its pins on the bar, with Undo in its notice: Undo brings
  // it back as it was, with all that forget drops.
  async deleteWorkspace(id: string): Promise<void> {
    const own = this.saved.get(id)
    if (!own) return
    const key = `workspace:${id}`
    if (id === this.workspaceShown()) this.saveNow()
    const left = this.prefs.get(working(key))
    const places = this.allPlaces()[key]
    const changed = this.isChanged(key)
    const locked = this.locked(key)
    const picks = this.workspacePicks()[id]
    const steps = this.steps.filter((step) => step.key === key)
    const pins = this.barViews().filter((view) => parse(view.address)?.path.join('/') === `workspaces/${id}`)
    await this.saved.remove(id)
    this.forget(key)
    const unpinned = pins.length > 0 && this.takeOffBar(pins)
    toast.add({
      title: `Deleted ${own.name}`,
      description: unpinned ? 'It is off the bar too.' : undefined,
      actionProps: {
        children: 'Undo',
        onClick: () => {
          const back = () => {
            if (left) void this.prefs.set(working(key), left)
            if (places) void this.prefs.set(PLACES, { ...this.allPlaces(), [key]: places })
            if (changed && !this.isChanged(key)) void this.prefs.set(CHANGED, [...this.changedPages(), key])
            if (locked) void this.prefs.set(LOCKED, { ...this.lockedPages(), [key]: true })
            if (picks) this.keepPicks(id, picks)
            if (unpinned) unpinned()
            this.steps = [...steps, ...this.steps].slice(-UNDO_DEPTH)
            this.go(`#/workspaces/${id}`)
          }
          this.saved.put(own.id, own.name, own.arrangement as SerializedDockview, own.panels).then(back, (error: unknown) => {
            toast.add({ title: `${own.name} did not come back`, description: whyOf(error), data: { lamp: 'red' } })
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
    if (this.moving || !this.prefs.loaded || !this.saved.loaded || this.saved.failed || this.saved.readOnly) return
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

  // forget drops all that is kept of a page that is gone, a workspace or a view of terminals: another view
  // may take its name.
  private forget(key: string) {
    void this.prefs.set(working(key), undefined)
    this.forgetPlaces(key)
    this.clearChanged(key)
    this.unlock(key)
    if (key.startsWith('workspace:')) this.keepPicks(key.slice('workspace:'.length), {})
    this.forgetSteps(key)
    this.late.delete(key)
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

  // exportWorkspace is a workspace as a file, on the page or not. null: it holds no panel to export yet.
  exportWorkspace(id: string): { name: string; text: string } | null {
    const kept = this.workspaceKept(id)
    const shape = kept && migrate(kept.shape, kept.panels)
    if (!shape) return null
    const arrangement = shape.arrangement as unknown as Record<string, unknown>
    for (const carried of [VERSION_KEY, TABS_KEY, DEFAULT_KEY]) delete arrangement[carried]
    const name = this.workspaceName(id)
    return { name, text: exportText(name, withPopoutsHome(shape.arrangement)) }
  }

  async importWorkspace(text: string): Promise<{ name: string; skipped: string[] }> {
    const file = readLayoutFile(text)
    if (typeof file === 'string') throw new Error(file)
    const way = fromHere(this)
    const name = uniqueName(file.name, this.names())
    const id = newLayoutId()
    await this.saved.put(id, name, file.arrangement)
    way.go(() => this.go(`#/workspaces/${id}`), `${name} is in Workspaces`)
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
    this.catchUp()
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
    if (key === this.key) {
      this.applyLock()
      this.catchUp()
    }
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
    const was = this.projectInScope('run')
    this.projects = new Map(runs.map((run) => [run.key, run.repo_root ?? run.repo ?? '']))
    this.knownRuns = new Set(runs.map((r) => r.key))
    this.startedRuns = new Set(runs.filter((r) => r.state && r.state !== 'planned').map((r) => r.key))
    // With one arrangement per project, a run's page opened before the list came is of its project now.
    if (this.api && this.resolved && this.key && this.arrangementKey(this.resolved) !== this.key) return this.show(this.address())
    // And so are the tabs that extensions have there.
    if (this.projectInScope('run') === was) return
    if (!was) this.projectUsed(this.frontPanel())
    this.changed()
  }

  // setProjects tells the store which projects there are, by id, the newest first, and their folders.
  setProjects(ids: readonly string[], folders: Record<string, string> = {}) {
    const first = !this.knownProjects
    this.knownProjects = ids
    this.folders = folders
    if (first) this.projectUsed(this.frontPanel())
    const r = this.resolved
    if (!this.api || r?.page.id !== 'projects/project') return
    // A page that names no project names the one it shows, and a project that is new to the list is picked.
    const { project } = r.params
    if (project ? ids.includes(project) && this.prefs.get(PICKED_PROJECT) !== project : ids.length) this.stay(() => this.show(this.address()))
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

  // runInScope is the run that a tab of a run's page is about: the page's, or the one picked where the page names none.
  runInScope(): string | null {
    const r = this.resolved
    return r?.page.id === 'runs/run' ? (r.params.run ?? null) : this.selection.get().run
  }

  // projectInScope is the project that a tab with a scope is about, whichever is picked: that of the page, by its id, or that of
  // its run, by its root folder. It is null while the list does not have the run yet, and undefined where the tab goes by the
  // picked project: the page names none, the run that is picked there is gone, or nothing says where it was.
  projectInScope(scope: Scope): string | null | undefined {
    const r = this.resolved
    if (scope === 'project') return r?.page.id === 'projects/project' ? r.params.project : undefined
    const run = this.runInScope()
    if (!run) return undefined
    const root = this.projects.get(run)
    // A run's own page is left once the list shows that the run is gone.
    if (root === undefined && (this.runShown() || !this.knownRuns)) return null
    return root || undefined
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
    this.keepKeysSoon()
    const r = this.resolved
    // On the Terminals page a terminal another panel asks for (showTerminal) is a tile, not the drawer's.
    if (id === 'terminals' && r?.page.tiles) {
      const asked = wantedTerminal()
      if (asked) {
        terminalShown(asked.id)
        this.openTile(asked.id)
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
    if (own && !this.opensHere(id, def)) {
      const page = own.page
      const params = this.paramsFor(page, id)
      const query = page.id === 'runs/run' ? { task: this.selection.get().task } : {}
      this.go(pageAddress(page, params, own.tab?.id ?? params.panel, query))
      if (this.resolved?.page.id !== page.id) {
        // No run is picked: All runs shows, to open one from.
        if (page.needs === 'run' && !params.run) toast.add({ title: 'Open a run first', description: `${def.title} shows the run you open from this list.`, data: { lamp: 'hollow-amber' } })
        return
      }
      const shown = own.tab?.panel ?? id
      if (api.getPanel(shown)) return this.reveal(shown)
    }
    this.addHere(id)
  }

  // openOnRun shows a tab of the runs' pages on the page of a run, if forge has that run.
  openOnRun(id: string, run: string) {
    if (this.runShown() === run || !this.knownRuns?.has(run)) this.openPanel(id)
    else this.openRun(run, pageOfPanel(id)?.tab?.id)
  }

  // opensHere says that a panel opens on the page shown. A detail, a stream or a tool follows what this page shows: it opens
  // here, in its region. Only a main panel goes to its own page.
  private opensHere(id: string, def: PanelDef): boolean {
    const r = this.resolved
    return !r || panelsOf(r).includes(id) || !pageOfPanel(id) || regionOf(def.role) !== 'main' || (r.page.id === 'workspaces' && !!r.params.workspace)
  }

  // openInstance shows a panel instance (Z19), <kind>:<key>: the one on the page, else a new one with
  // its title and parameters, beside the panel named (split that way, or as a tab of its group), else
  // where it was when it closed here, else in its kind's region. It answers the instance's id.
  openInstance(kind: string, key: string, { title, params, beside, direction = 'right', edge }: InstanceOptions = {}): string {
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
    else if (edge) this.add(api, id, { direction: edge }, extra)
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
      this.changed() // dockview tells of none of this, and a narrow window lays the pane over the page (detail-over.ts)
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
  // here, else beside the tile named, else in half of the largest (roomiest), and gives it the keys.
  // A terminal named by its id alone (showTerminal) takes its title and launch record from the list,
  // once its tile has it.
  openTile(
    info: TerminalInfo | string,
    { beside, prefer, launch, focus = true }: { beside?: string; prefer?: 'right' | 'below'; launch?: TerminalLaunch; focus?: boolean } = {},
  ): string {
    const terminal = typeof info === 'string' ? info : info.id
    const id = tileId(terminal)
    const api = this.api
    if (!api) return id
    if (api.getPanel(id)) {
      this.reveal(id)
    } else {
      const options: InstanceOptions =
        typeof info === 'string' ? (launch ? { params: { launch } } : {}) : { title: info.title, params: { launch: launch ?? launchOf(info) } }
      if (api.hasMaximizedGroup()) api.exitMaximizedGroup() // so that the tiles have their sizes
      const next = beside ? api.getPanel(beside) : this.placeOf(id) ? undefined : this.tileToSplit()
      if (next && next.api.location.type === 'grid') {
        const split = splitOf(next.group, prefer)
        options.beside = next.id
        options.direction = split
        if (prefer && split === 'within') toast.add({ title: 'No room to split here', description: 'The terminal opened as a tab.' })
      }
      this.openInstance(TILE_KIND, terminal, options)
    }
    if (focus) focusPanel(id)
    return id
  }

  // splitTile opens a shell beside a tile, in the folder its terminal is in now.
  splitTile(panel: string, prefer: 'right' | 'below') {
    if (this.locked()) return
    const dir = tileNow(panel)?.dir
    void this.startTile(dir ? { dir } : {}, { beside: panel, prefer }).catch(didNotStart)
  }

  // launchHere is a shell as a new terminal opens from this page: in the folder of the tile in use, or of the
  // project that the page is about; else where a terminal opens by itself.
  launchHere(): TerminalLaunch {
    const { run, project } = this.resolved?.params ?? {}
    const tile = this.api?.activePanel?.id
    const dir = (tile && tileNow(tile)?.dir) || (project ? this.folders[project] : this.projectOf(run ?? this.runShown() ?? null))
    return dir && /^(\/|[a-z]:[\\/])/i.test(dir) ? { dir } : {}
  }

  // newTerminal opens a shell: a tile on the Terminals page, else in the drawer, beside what the page shows.
  newTerminal() {
    if (!this.resolved?.page.tiles) return void terminalFor(this, this.launchHere())
    if (!this.locked()) this.startTile(this.launchHere()).catch(didNotStart)
  }

  // tileEnded takes the tile of a terminal that the user ended off the view, for good: no Undo brings it back, and
  // its coming is no change to undo any more. The one in front then has the keys, when that tile had them.
  tileEnded(panel: string) {
    this.ended.add(panel)
    this.steps = this.steps.filter((step) => step.added?.length !== 1 || step.added[0] !== panel)
    if (this.noticed?.added?.length === 1 && this.noticed.added[0] === panel) this.dropNotice()
    const found = this.api?.getPanel(panel)
    if (!found) return
    const had = found.group.element.contains(document.activeElement)
    this.removeQuietly(panel)
    if (had) this.focusActiveTab()
    this.changed()
  }

  // openInTerminals moves a terminal to the Terminals page (Z23): a tile of the view shown last there. launch is how it was
  // started, where that says more than the terminal does.
  openInTerminals(info: TerminalInfo, launch?: TerminalLaunch) {
    noteOpened(info)
    if (!this.resolved?.page.tiles) this.goArea('terminals')
    this.openTile(info, { launch })
  }

  // startTile starts a terminal and shows it as a tile of this page: as openTile does, or in a tile's
  // place (Start again). When the user went elsewhere while it started, it waits for this page. It answers the tile.
  async startTile(launch: TerminalLaunch, { size, replace, quiet, ...place }: StartOptions = {}, page = this.key): Promise<string> {
    const start = quiet ? startTerminal : startToType
    const info = await start(launch, size ?? this.sizeOfNew(place))
    const open = () => void (replace ? this.replaceTile(replace, info, launch, quiet) : this.openTile(info, { ...place, launch }))
    if (this.key === page) {
      noteOpened(info)
      open()
    } else {
      this.late.set(page, [...(this.late.get(page) ?? []), open])
    }
    return tileId(info.id)
  }

  // goneTiles are the tiles here whose terminal the app no longer has, and can start again.
  goneTiles(list: TerminalList): Tile[] {
    return this.tilesHere().filter(({ terminal, launch }) => terminal && launch && !sessionOf(list, terminal))
  }

  // startAllAgain starts the terminals of these tiles again, each in its tile's place: they were lost together, as the
  // app was closed. The tabs in front stay in front. The tile named has the keys once it has started, unless the person
  // went to type somewhere else; no other one takes them.
  async startAllAgain(tiles: readonly Tile[], keys: string) {
    const page = this.key
    const free = keysFree()
    const failures: unknown[] = []
    // One after another, so that they are numbered as they stand.
    for (const { panel, launch } of tiles) {
      if (!launch) continue
      await this.startTile(launch, { replace: panel, quiet: true }, page).then(
        (id) => {
          if (panel === keys && this.key === page && free()) this.focusTile(id)
        },
        (error: unknown) => failures.push(error),
      )
    }
    if (failures.length) didNotStart(failures[0])
  }

  // sizeOfNew is the size, in characters, of the terminal of a tile that is about to open.
  private sizeOfNew({ beside, prefer }: { beside?: string; prefer?: 'right' | 'below' }) {
    const api = this.api
    if (!api || !this.resolved?.page.tiles) return undefined
    const next = beside ? api.getPanel(beside) : this.tileToSplit()
    const { width, height } = next?.group ?? api
    const split = next ? splitOf(next.group, prefer) : 'within'
    const zoom = zoomNow()
    return sizeIn((split === 'right' ? width / 2 : width) * zoom, (split === 'below' ? height / 2 : height) * zoom)
  }

  // openLate opens the tiles that waited for the page shown now: once it has settled, since they are the
  // user's doing.
  private openLate() {
    const page = this.key
    if (!this.late.has(page)) return
    queueMicrotask(() => {
      if (this.key !== page) return
      const waited = this.late.get(page)
      this.late.delete(page)
      waited?.forEach((open) => open())
    })
  }

  // tileToSplit is the panel in front of the group that a new tile takes half of: the roomiest of the main area,
  // else the one in focus there, whose tab it becomes.
  private tileToSplit(): IDockviewPanel | undefined {
    const groups = this.gridGroups()
    const active = this.api?.activeGroup
    const focused = groups.find((group) => group === active) ?? groups[0]
    return (roomiest(groups, focused) ?? focused)?.activePanel ?? undefined
  }

  // replaceTile puts a new terminal in a tile's place, and takes the old tile out. It has the keys then, unless it is
  // quiet.
  replaceTile(panel: string, info: TerminalInfo, launch?: TerminalLaunch, quiet = false): string {
    return this.quietly(() => this.replaceTileNow(panel, info, launch, quiet))
  }

  private replaceTileNow(panel: string, info: TerminalInfo, launch: TerminalLaunch | undefined, quiet: boolean): string {
    const api = this.api
    const old = api?.getPanel(panel)
    if (!api || !old) return this.openTile(info, { launch, focus: !quiet })
    const { group } = old
    const index = group.panels.indexOf(old)
    const front = group.activePanel === old
    this.inactive = quiet
    let id: string
    try {
      id = this.openInstance(TILE_KIND, info.id, { title: info.title, params: { launch: launch ?? launchOf(info) }, beside: panel, direction: 'within' })
    } finally {
      this.inactive = false
    }
    const added = api.getPanel(id)
    if (added && added.group.id === group.id) added.api.moveTo({ group, position: 'center', index, skipSetActive: quiet })
    if (quiet && front && added) group.model.openPanel(added, { skipSetGroupActive: true })
    this.removeQuietly(panel)
    if (quiet) return id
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

  // tilesHere are the view's tiles, terminals and tasks' sessions, in reading order (the main area's, then
  // the rest: floating, popped out, docked).
  tilesHere(): Tile[] {
    const api = this.api
    if (!api) return []
    const grid = gridPanels(api)
    return [...grid, ...api.panels.filter((p) => !grid.includes(p))].flatMap((p) => tileOf(p.id, p.title, p.params?.launch) ?? [])
  }

  // focusTile brings a tile to the front, by its panel, and gives it the keys.
  focusTile(panel: string) {
    if (!this.api?.getPanel(panel)) return
    this.reveal(panel)
    focusPanel(panel)
  }

  // showSession shows a terminal on the Terminals page: its tile, else a new one here beside the one in focus.
  showSession(info: TerminalInfo) {
    if (this.resolved?.page.tiles && !this.showTile(info.id)) this.openTile(info)
  }

  // showTile brings up the tile of a terminal, here or on the view of the Terminals page that has it; false when none
  // has.
  showTile(terminal: string): boolean {
    const id = tileId(terminal)
    const view = this.api?.getPanel(id) ? null : this.viewHolding(terminal)
    if (view) this.go(pageAddress(PAGE_BY_ID.terminals, { view: view.id }))
    if (!this.api?.getPanel(id)) return false
    this.focusTile(id)
    return true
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

  // dropSession tiles a terminal dragged from the sidebar where it was dropped: beside a tile, as a tab of it, or
  // along an edge of the page; a terminal the view shows already moves there.
  dropSession(info: TerminalInfo, group: DockviewGroupPanel | undefined, position: Position) {
    const api = this.api
    if (!api || this.locked()) return
    const id = tileId(info.id)
    const shown = api.getPanel(id)
    const direction = positionToDirection(position)
    const made = { title: info.title, params: { launch: launchOf(info) } }
    if (shown) {
      this.dropPanel(shown, group, position)
    } else if (group?.activePanel) {
      this.openInstance(TILE_KIND, info.id, { ...made, beside: group.activePanel.id, direction })
    } else if (!group && direction !== 'within' && gridPanels(api).length) {
      this.openInstance(TILE_KIND, info.id, { ...made, edge: direction })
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

  // moveTerminalView puts a view one place further along the row (by 1), or back (-1).
  moveTerminalView(id: string, by: 1 | -1) {
    const views = [...this.terminalViews()]
    const at = views.findIndex((view) => view.id === id)
    if (at < 0 || !views[at + by]) return
    views.splice(at + by, 0, ...views.splice(at, 1))
    this.setViews(views)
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
    this.setViews([...views.slice(0, at + 1), { ...view, id: copy, name }, ...views.slice(at + 1)])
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
    this.forget(key)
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
  // ones hidden, the tiles of tasks no longer at work go, and come back when they are shown, or once
  // their task is at work again. The tile in use stays so, and so does the field the user writes in.
  syncFollow(view: string, run: string, tasks: TaskAtWork[]) {
    this.atWork = { view, run, tasks }
    this.catchUp()
  }

  // The tasks of the run the view follows, as its live answer had them last.
  private atWork: { view: string; run: string; tasks: TaskAtWork[] } | null = null

  // catchUp puts the view in step with those: when they change, after a Reset or an Undo, once unlocked.
  // It is the app's doing: no Undo, and the view is no more Customized than it was.
  private catchUp() {
    const view = this.terminalView()
    if (!this.api || !view || !this.atWork || view.id !== this.atWork.view || view.follows !== this.atWork.run || this.locked()) return
    const { tasks } = this.atWork
    keepFocus(() => this.quietly(() => this.catchUpNow(view, tasks)))
    this.settle()
  }

  private catchUpNow(view: TerminalViewDef, tasks: TaskAtWork[]) {
    const run = view.follows!
    const seen = new Set(view.seen)
    const hidden = new Set(view.hidden)
    for (const { id, atWork } of tasks) {
      const back = hidden.has(id) && (atWork || !view.hideEnded)
      if (!back && (!atWork || seen.has(id))) continue
      this.openTaskTile(run, id)
      seen.add(id)
      hidden.delete(id)
    }
    if (view.hideEnded) {
      const ended = new Set(tasks.filter((t) => !t.atWork).map((t) => t.id))
      for (const panel of [...this.api!.panels]) {
        const shown = taskOf(panel.id)
        if (shown?.run !== run || !ended.has(shown.task)) continue
        this.removeQuietly(panel.id)
        hidden.add(shown.task)
      }
    }
    const same = (before: string[] | undefined, now: Set<string>) => (before?.length ?? 0) === now.size && [...now].every((id) => before?.includes(id))
    if (!same(view.seen, seen) || !same(view.hidden, hidden)) this.keepFollowed({ seen: [...seen], hidden: [...hidden] })
  }

  // followed is what the view shown keeps of the run it follows, if it follows one.
  private followed(): Followed | undefined {
    const view = this.terminalView()
    return view?.follows ? { seen: view.seen, hidden: view.hidden } : undefined
  }

  private keepFollowed({ seen, hidden }: Followed) {
    const id = this.terminalView()?.id
    this.setViews(this.terminalViews().map((v) => (v.id === id ? { ...v, seen: seen?.length ? seen : undefined, hidden: hidden?.length ? hidden : undefined } : v)))
  }

  private setFollowed(followed: Followed) {
    this.keepFollowed(followed)
    this.catchUp()
  }

  // setHideEnded hides the tiles of a followed run's tasks no longer at work, or shows them again.
  setHideEnded(view: string, on: boolean) {
    this.setViews(this.terminalViews().map((v) => (v.id === view ? { ...v, hideEnded: on } : v)))
    this.catchUp()
  }

  // openTaskTile tiles a task's session in half of the largest tile, or as a tab once a half would be too small. It
  // comes by itself, so a tile that fills the page goes on filling it.
  private openTaskTile(run: string, task: string) {
    const api = this.api
    if (!api) return
    if (api.getPanel(taskTileId(run, task))) return
    const options: InstanceOptions = { title: task, params: { run, task } }
    const filling = api.groups.find((group) => group.api.isMaximized())
    if (filling) api.exitMaximizedGroup()
    const beside = this.tileToSplit()
    if (beside) {
      options.beside = beside.id
      options.direction = splitOf(beside.group)
    }
    this.inactive = !!api.activePanel
    try {
      this.openInstance(TASK_KIND, `${run}.${task}`, options)
    } finally {
      this.inactive = false
      filling?.activePanel?.api.maximize()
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
    if (before) this.tellStep(this.pushStep({ key, label: `Tiled: ${PRESET_BY_ID[preset].label.toLowerCase()}`, kind: 'tile', arrangement: before, tabs: null, wasChanged }))
  }

  // add adds a panel; while inactive (openHere, a task that joins), the panel in use stays the active one.
  private inactive = false

  private add(api: DockviewApi, id: string, position?: Parameters<typeof addPanel>[2], extra: object = {}) {
    return addPanel(api, id, position, this.inactive ? { ...extra, inactive: true } : extra)
  }

  // paramsFor is what an address of page names: the picked run or project, if there is one, or the
  // extension's panel.
  private paramsFor(page: PageDef, panel: string): Record<string, string> {
    if (page.needs === 'run') {
      const run = this.selection.get().run
      return run ? { run } : {}
    }
    if (page.needs === 'project') {
      const project = this.projectToShow()
      return project ? { project } : {}
    }
    const ext = page.id === 'extensions/panel' ? extensionOf(panel) : null
    return ext ? { extension: ext.extension, panel: ext.panel } : {}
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

  // holdsPanels: the page is one to keep panels on. The page of all workspaces is not: it lists them.
  holdsPanels(): boolean {
    const r = this.resolved
    return !!r && !(r.page.id === 'workspaces' && !r.params.workspace)
  }

  // canAddPanel: the page holds panels of the user's, and is not locked.
  canAddPanel(): boolean {
    return this.holdsPanels() && !this.locked()
  }

  // addable are the panels Add panel offers on this page: those it does not show, a run's only where a
  // run is named (a project's follow the picked project on any page).
  addable(): PanelDef[] {
    const api = this.api
    const r = this.resolved
    if (!api || !r) return []
    return registry
      .panels()
      .filter((def) => !api.getPanel(def.id))
      .filter((def) => regionOf(def.role) !== 'sidebar')
      .filter((def) => !def.needsRun || r.page.needs === 'run' || r.page.id === 'workspaces')
  }

  // addFromHeader adds a panel to this page by its role: Add panel. A notice says so, with Undo.
  addFromHeader(id: string) {
    if (!this.canAddPanel()) return
    if (this.api?.getPanel(id)) return this.reveal(id)
    this.addHere(id)
    if (this.pending) this.pending.told = true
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

  // openWhole shows a plan that is that of a task which was split on the page of its run, which has its tasks as parts of
  // that one: at the tab shown, with the part picked that was.
  openWhole(run: string, task: string) {
    const r = this.resolved
    if (r?.page.id !== 'runs/run') return
    const picked = this.address().query.task
    this.go(pageAddress(r.page, { run }, r.tab?.id ?? null, { task: picked ? `${task}/${picked}` : task }), { replace: true })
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

  // begin goes to where a chat and a run begin: Home, whose composer takes the keys (lib/chat-desk.ts).
  begin(options: { replace?: boolean } = {}) {
    this.go('#/home', options)
    changeDesk(NEW_RUN, { focus: deskAt(NEW_RUN).focus + 1 })
  }

  // openOnHome shows one of Home's widgets open.
  openOnHome(widget: string) {
    const open = this.prefs.get(HOME_OPEN)
    const list = isOpenList(open) ? open : []
    if (!list.includes(widget)) void this.prefs.set(HOME_OPEN, [...list, widget])
    this.go('#/home')
  }

  // openPlan shows a plan on its page: one being planned or waiting for approval; null, a new goal on Home.
  openPlan(key: string | null, options: { replace?: boolean } = {}) {
    if (key) return this.go(planHref(key), options)
    this.selection.pickPlan(null)
    this.begin(options)
  }

  // showPlan shows a plan (null: none) from a panel about plans: on its own page at its address, as openPlan
  // does; on any other page that holds the panel (a workspace), in place.
  showPlan(key: string | null, options: { replace?: boolean } = {}) {
    if (this.resolved?.page.id === 'runs/plan') this.openPlan(key, options)
    else this.selection.pickPlan(key)
  }

  // leavePlan says that a plan was discarded here: nothing leads back to it, and its page gives way to Home, where a new
  // goal is written. It answers whether it did.
  leavePlan(key: string): boolean {
    this.planOver(key)
    if (this.selection.getPlan() !== key) return false
    const shown = this.resolved?.page.id === 'runs/plan'
    this.showPlan(null, { replace: true })
    return shown
  }

  // chatOver says that a chat was removed here: nothing leads back to it, and its page gives way to Home.
  chatOver(key: string) {
    this.overHere.add(key)
    if (this.resolved?.params.chat === key) this.begin({ replace: true })
    if (this.selection.getChat() === key) this.selection.pickChat(null)
  }

  // openChat shows a chat on its page; null, a new one on Home.
  openChat(key: string | null) {
    if (key) this.go(chatHref(key))
    else this.begin()
  }

  // openProject shows a project's page.
  openProject(id: string, tab?: string) {
    this.go(pageAddress(PAGE_BY_ID['projects/project'], { project: id }, tab ?? null))
  }

  // ---- places of closed panels, undo

  private reopen(id: string, place: Place | undefined): boolean {
    const api = this.api
    if (!api || !place) return false
    if (place.at === 'popout') return false
    if (place.at === 'edge') {
      const dock = place.side === 'left' ? ensureDock(api, 'left') : ensureRegion(api, place.side === 'right' ? 'detail' : 'drawer')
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
    const json = api.toJSON()
    const besides = this.besides(json.grid)
    const homes = homesOf(json)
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
        const from = api.getGroup(homes.get(group.panels[0]?.id) ?? '')
        const dock = from?.api.location.type === 'edge' ? from.api.location.position : undefined
        place = () => ({ at: 'popout', ...(from && { home: dock ?? from.id }) })
      }
      group.panels.forEach((panel, index) => out.set(panel.id, place(index)))
    }
    return out
  }

  // besides is, for each group of the main grid, a panel of a group next to it and on which side: read
  // from the grid's tree, so it holds without the page's geometry.
  private besides(grid: SerializedDockview['grid']): Map<string, NonNullable<Extract<Place, { at: 'grid' }>['beside']>> {
    const out = new Map<string, NonNullable<Extract<Place, { at: 'grid' }>['beside']>>()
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

  private allPlaces(): Record<string, Record<string, Place>> {
    const value = this.prefs.get(PLACES)
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, Record<string, Place>>) : {}
  }

  private placeOf(id: string): Place | undefined {
    const place = this.allPlaces()[this.key]?.[id]
    return place && typeof place === 'object' && typeof (place as { at?: unknown }).at === 'string' ? place : undefined
  }

  // keepPlaces keeps where panels of this page were, newest last. Of tiles, which come and go with their
  // terminals and tasks, it keeps the last few.
  private keepPlaces(places: Record<string, Place>) {
    const all = this.allPlaces()
    const mine = Object.entries(all[this.key] ?? {}).filter(([id]) => !(id in places))
    const now = [...mine, ...Object.entries(places)]
    const old = new Set(now.flatMap(([id]) => (instanceOf(id) ? [id] : [])).slice(0, -TILES_PLACED))
    void this.prefs.set(PLACES, { ...all, [this.key]: Object.fromEntries(now.filter(([id]) => !old.has(id))) })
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
    return this.prefs.get(BAR_LABELS_KEY) === true
  }

  setBarLabels(on: boolean) {
    void this.prefs.set(BAR_LABELS_KEY, on)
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

  // takeOffBar takes views off the bar, and answers what puts each back where it was.
  private takeOffBar(gone: BarView[]): () => void {
    const views = this.barViews()
    const isGone = (view: BarView) => gone.some(({ id }) => id === view.id)
    this.setBarViews(views.filter((view) => !isGone(view)))
    return () => {
      const now = this.barViews().filter((view) => !isGone(view))
      views.forEach((view, at) => isGone(view) && now.splice(Math.min(at, now.length), 0, view))
      this.setBarViews(now)
    }
  }

  // removeBarView takes a view off the bar, with Undo; what it opens stays.
  removeBarView(id: string) {
    const view = this.barViews().find((v) => v.id === id)
    if (!view) return
    const putBack = this.takeOffBar([view])
    toast.add({
      title: `Took ${view.name} off the bar`,
      description: 'What it opened is still there.',
      actionProps: { children: 'Undo', onClick: putBack },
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
    if (api.hasMaximizedGroup()) api.exitMaximizedGroup() // it would lie under the panel that fills the page
    this.noteKeys(document.activeElement) // an extension's frame tells no one that it has them
    api.setEdgeGroupVisible(side, true)
    const group = api.getEdgeGroup(side)
    if (group?.isCollapsed()) group.expand()
    this.docks.fit(api)
  }

  private hideEmptyDocks() {
    const api = this.api
    if (!api) return
    for (const group of api.groups) {
      const location = group.api.location
      if (location.type === 'edge' && group.panels.length === 0 && api.isEdgeGroupVisible(location.position)) this.closeDock(api, location.position as DockSide)
    }
    this.leaveHidden()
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
    if (open) this.keysOpen = this.adding = false
    this.changed()
  }

  // setAdding opens the list of panels that can be added to this page, at its key in the page header (AddPanel.tsx).
  setAdding(open: boolean) {
    if (this.adding === open || (open && !this.canAddPanel())) return
    this.adding = open
    this.changed()
  }

  setBarDialog(dialog: WorkbenchStore['barDialog']) {
    this.barDialog = dialog
    if (dialog) this.paletteOpen = this.keysOpen = false
    this.changed()
  }

  setOpeningFolder(open: boolean) {
    this.openingFolder = open
    if (open) this.paletteOpen = this.keysOpen = false
    this.changed()
  }

  // viewName is the name a view of the page shown takes at first: its item's, else its title.
  viewName(): string {
    const r = this.resolved
    if (!r) return ''
    if (r.page.id === 'workspaces' && r.params.workspace) return this.workspaceName(r.params.workspace)
    return r.tab && r.tabs.length > 1 ? `${r.page.title} ${r.tab.title}` : r.page.title
  }

  // goesToWaiting takes what goes to the next thing that waits for the person: the bell knows them (Bell.tsx).
  private nextWaiting: (() => void) | null = null
  goesToWaiting(next: (() => void) | null) {
    this.nextWaiting = next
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

  // closeFront is Cmd W. What it closes is what the person opened: the terminal in front, then the drawer that has the keys.
  // The pages of the app are not closed: their window is.
  private closeFront() {
    const id = this.api?.activePanel?.id
    if (id && this.shows(id)) {
      if (closeInside(id)) return
      if (this.inDrawer(id)) return this.toggleRegion('drawer')
      if (registry.get(id)?.closable) return this.run({ kind: 'close' })
    }
    windowCommand('close')
  }

  // find is Cmd F: a panel in use that has a search of its own opens that, as a terminal does, and else the page's opens.
  private find() {
    const id = this.api?.activePanel?.id
    if (!id || !this.shows(id) || !findInside(id)) void this.search.show()
  }

  // front is the panel in use, as the search within the page takes it (page-search.ts).
  front(): Front {
    const id = this.api?.activePanel?.id
    return { box: this.api?.activeGroup?.element.querySelector('.dv-content-container') ?? null, ask: id ? askerOf(id) : null }
  }

  // lockRefuses: the command would open, move or close something in a page that is locked.
  private lockRefuses(command: Command): boolean {
    if (!this.locked()) return false
    const panel = this.api?.activePanel
    switch (command.kind) {
      case 'terminal':
        return this.resolved?.page.tiles === true
      case 'split':
        return !!panel && isTile(panel.id)
      case 'close':
        return !!panel && !documentOf(panel)
      case 'move':
      case 'float':
      case 'popout':
        return !!panel
      default:
        return false
    }
  }

  // sayLocked answers a command that a locked page refuses, with the way out.
  private sayLocked() {
    const page = this.key
    toast.add({
      id: 'page-locked',
      title: 'This page is locked',
      description: 'Nothing opens, moves or closes in it.',
      data: { lamp: 'off' },
      actionProps: {
        children: 'Unlock',
        onClick: () => {
          toast.close('page-locked')
          this.unlock(page)
          this.keepKeys()
        },
      },
    })
  }

  run(command: Command): void {
    if (command.kind === 'palette') return this.setPalette(!this.paletteOpen)
    if (command.kind === 'keys') return this.setKeys(true)
    if (this.lockRefuses(command)) return this.sayLocked()
    if (command.kind === 'zoom') {
      const now = this.prefs.get(UI_SCALE_KEY)
      void this.prefs.set(UI_SCALE_KEY, stepScale(isUIScale(now) ? now : DEFAULT_UI_SCALE, command.by))
      return
    }
    switch (command.kind) {
      case 'area': {
        const area = BAR_AREAS[command.index]
        if (area) byKey(() => this.goArea(area.id))
        return
      }
      case 'view': {
        const view = this.barViews()[command.index]
        if (view) byKey(() => this.go(view.address))
        return
      }
      case 'region':
        return this.toggleRegion(command.region)
      case 'new-chat':
        return this.openPlan(null)
      case 'open-folder':
        return this.setOpeningFolder(true)
      case 'back':
        return this.back()
      case 'forward':
        return this.forward()
      case 'terminal':
        return this.newTerminal()
      case 'waiting':
        return this.nextWaiting?.()
      case 'undo':
        return this.undo()
      case 'redo':
        return this.redo()
      case 'settings':
        return byKey(() => this.goArea('settings'))
      case 'updates':
        void checkHarnesses().catch(() => {}) // the page it goes to has what is known, and the key once more
        return this.go(UPDATES_ADDRESS)
      case 'close-front':
        return this.closeFront()
      case 'find':
        return this.find()
      case 'find-next':
        return void this.search.step(1)
      case 'find-previous':
        return void this.search.step(-1)
    }
    const api = this.api
    if (!api) return
    const panel = api.activePanel
    if (!panel) return
    switch (command.kind) {
      case 'focus':
        return this.focusThatWay(panel.group, command.direction)
      case 'move': {
        // Out of the detail pane and the drawer an arrow moves a panel, into them its menu does: beside them it
        // splits the page.
        const at = panel.api.location.type
        const next = at === 'grid' || at === 'edge' ? neighbour(api, panel.group, command.direction, at === 'grid') : undefined
        if (next) panel.api.moveTo({ group: next, position: 'center' })
        else if (panel.group.panels.length > 1 && panel.api.location.type === 'grid') {
          panel.api.moveTo({ group: panel.group, position: POSITION[command.direction] })
        }
        return this.keepKeys()
      }
      case 'split':
        if (isTile(panel.id)) this.splitTile(panel.id, command.to)
        return
      case 'maximize':
        this.toggleMaximize(panel)
        return this.keepKeys()
      case 'float':
        this.toggleFloat(panel)
        return this.keepKeys()
      case 'popout':
        void this.popout(panel)
        return
      case 'close':
        panel.api.close()
        return this.keepKeys()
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

  // focusThatWay takes the keys to the next panel on a side. Past the last one is a panel that floats, and on
  // the left, before that, the sidebar.
  private focusThatWay(from: DockviewGroupPanel, direction: Direction) {
    if (inSidebar()) {
      if (direction !== 'right') return
      if (narrowWindow.sidebarOver()) this.toggleRegion('sidebar') // it lay over the page
      this.focusActiveTab()
      return
    }
    const api = this.api!
    leaveGroup(from.element)
    const beside = neighbour(api, from, direction)
    if (!beside && direction === 'left' && focusSidebar()) return
    const next = beside ?? api.groups.find((group) => group.api.location.type === 'floating')
    next?.activePanel?.api.setActive()
    // With nothing that way, who is in the panel stays where they are.
    if (next || !from.element.contains(document.activeElement)) this.focusActiveTab()
  }

  // pageKey names what shows: the arrangement, and which of the page's tabs is in front.
  pageKey(): string {
    return `${this.key} ${this.frontPanel()?.id ?? ''}`
  }

  // giveKeys gives the keys to the panel in front (lib/keys-home.ts), or, once a command of the palette closed the dock
  // that had them, back to where they were before that.
  giveKeys() {
    const from = this.keysDue
    this.keysDue = null
    if (from && !this.dockVisible(from)) this.giveKeysBack(from)
    else this.focusActiveTab()
  }

  // keepKeys does when nothing has them: after a key moved the panel on the page or closed the one that had them, or
  // the page that had them is gone. An element that is moved loses the focus, and Tab would start over from the top
  // of the window.
  keepKeys() {
    const at = document.activeElement
    // WebKit leaves them with the frame of a panel that went behind until it draws the next picture.
    const isLeft = isFrame(at) && !inSight(at)
    if (!at || at === document.body || isLeft || at.closest('[data-slot="toast"]')) this.giveKeys()
  }

  // keepKeysSoon does so once the page is drawn, since its tabs are in the page header: after another panel came to the
  // front, for the one behind it may be the one that had them, and after one was closed by its own key.
  private keepKeysSoon() {
    clearTimeout(this.keysSoon)
    this.keysSoon = setTimeout(() => this.keepKeys())
  }

  private keysSoon?: ReturnType<typeof setTimeout>

  private focusActiveTab() {
    const group = this.api?.activeGroup
    if (!group) return focusEmptyView()
    // A panel that takes the keys its own way: there. Terminals that are only being drawn, a chat that is only being
    // read, and an extension's page that is only being loaded, have them on their tab till then.
    const active = group.activePanel
    const own = (id: string) => takesFocus(id) || isTile(id) || writtenIn(id) || isExtensionPanelId(id)
    if (active && own(active.id) && focusPanel(active.id)) return
    focusGroup(group.element, group.id === this.tabsGroup ? document.querySelector<HTMLElement>('[data-slot="page-tabs"] [aria-current="page"]') : null)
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

  // hearsKeys takes what has a window hear the app's keys (App.tsx): each panel's own window does, as it opens.
  private hear: ((own: Window) => void) | null = null
  hearsKeys(hear: ((own: Window) => void) | null) {
    this.hear = hear
  }

  // popout opens a panel in a window of its own. dockview takes out a panel that is alone in its group by
  // taking the group, and does nothing when that group is a dock. With empty groups kept for the moment of
  // the call it takes the panel and leaves the dock empty, as a drag out of it does.
  async popout(panel: IDockviewPanel) {
    const api = this.api
    if (!api || this.locked() || panel.api.location.type === 'popout' || !available({ kind: 'popout' })) return
    const alone = panel.api.location.type === 'edge' && panel.group.panels.length === 1
    if (alone) api.updateOptions({ closeEmptyGroups: false })
    const opening = api.addPopoutGroup(panel, { popoutUrl: '/popout.html', position: windowOver(panel.group.element.getBoundingClientRect()) })
    if (alone) api.updateOptions({ closeEmptyGroups: true })
    if (await opening) {
      const own = panel.api.getWindow()
      guardDroppedFiles(own)
      this.hear?.(own)
      own.document.title = `${nameOfPanel(panel)} · Forge` // then as its tab says (tab-name.ts)
    } else {
      toast.add({ title: 'The browser opened no window', description: 'Allow pop-ups for this address, then try again.', data: { lamp: 'hollow-amber' } })
    }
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

  // dropFromHeader puts a page tab dragged out of the page header where it was dropped.
  dropFromHeader(panelId: string, group: DockviewGroupPanel | undefined, position: Position) {
    const panel = this.api?.getPanel(panelId)
    if (!panel || this.locked()) return
    this.dropPanel(panel, group, position)
    this.applyTabsHeader()
  }

  // dropPanel puts a panel where it was dropped: beside a group (a split), in it (a tab), or, with no group, along
  // that edge of the page.
  private dropPanel(panel: IDockviewPanel, group: DockviewGroupPanel | undefined, position: Position) {
    const api = this.api!
    if (group) {
      if (group.id !== panel.group.id || position !== 'center') panel.api.moveTo({ group, position })
      return
    }
    const main = gridPanels(api)
    if (position !== 'center' && main.some((other) => other !== panel)) {
      panel.api.moveTo({ group: api.addGroup({ direction: positionToDirection(position), skipSetActive: true }) })
    } else if (!main.includes(panel)) this.moveTo(panel, 'main')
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
