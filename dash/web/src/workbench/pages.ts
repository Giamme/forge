// Areas and pages (contract 3 of the new shell). The area bar goes to an area; an area has pages; a page
// is an address pattern, a sidebar, a set of tabs and a default arrangement built from roles: its tabs
// in the main area, its detail panels in the detail pane on the right (dockview's right edge group), its
// stream panels in the drawer at the bottom (the bottom edge group). There is no left edge group: the
// sidebar does that job. The user rearranges any page; the app keeps one arrangement per page, not per
// item (every run page shares the run page's), and builds it from here the first time or after Reset.
import type { DockviewApi, SerializedDockview } from 'dockview-react'
import type { IconName } from '@/components/icons'
import { address, format, match, type Address } from './address'
import { wellFormed } from './address-items'
import { LEAST_DRAWER } from './layouts'
import { extensionOf, extensionPanelId, isExtensionPanel, registry, rendererOf, type ExtensionApp } from './registry'
import type { Role, Scope } from './panels'

export type AreaId = 'chats' | 'home' | 'runs' | 'projects' | 'terminals' | 'library' | 'extensions' | 'workspaces' | 'settings'

export interface AreaDef {
  id: AreaId
  title: string
  icon: IconName
  root: string // the area's root address
}

// AREAS in the bar's order: the chats, whose tile at the top begins a new one on Home, the seven areas (Ctrl 1 to 7),
// Settings at the foot.
export const AREAS: readonly AreaDef[] = [
  { id: 'chats', title: 'Chats', icon: 'chat', root: '#/chats' },
  { id: 'home', title: 'Home', icon: 'home', root: '#/home' },
  { id: 'runs', title: 'Runs', icon: 'pulse', root: '#/runs' },
  { id: 'projects', title: 'Projects', icon: 'folder', root: '#/projects' },
  { id: 'terminals', title: 'Terminals', icon: 'term', root: '#/terminals' },
  { id: 'library', title: 'Library', icon: 'layers', root: '#/library' },
  { id: 'extensions', title: 'Extensions', icon: 'blocks', root: '#/extensions' },
  { id: 'workspaces', title: 'Workspaces', icon: 'layout', root: '#/workspaces' },
  { id: 'settings', title: 'Settings', icon: 'sliders', root: '#/settings' },
]

// BAR_AREAS are the seven areas with a number key, in order.
export const BAR_AREAS: readonly AreaDef[] = AREAS.filter((a) => a.id !== 'chats' && a.id !== 'settings')

export const AREA_BY_ID = Object.fromEntries(AREAS.map((a) => [a.id, a])) as Record<AreaId, AreaDef>

export function isAreaId(value: string): value is AreaId {
  return Object.hasOwn(AREA_BY_ID, value)
}

export interface PageTab {
  id: string // in the address
  title: string
  panel: string
  extension?: true // an extension's tab: after the divider
  holds?: string[] // panels the tab's panel draws inside it (Changes: the diff and the files): opening one opens the tab
}

export interface PageDef {
  id: string
  area: AreaId
  title: string
  match: string // '/runs/:run?/:tab?'
  tabs: PageTab[] // in order
  detail?: string[] // the first is the one shown
  drawer?: string[]
  needs?: 'run' | 'project' // what the address must name; without it the page's panels show pick in place
  sidebar?: false // the page has no sidebar (Home)
  aside?: true // its sidebar stays hidden until it is asked for there: what the page shows has the whole width (a chat)
  opensFirst?: true // an address that names no tab shows the first, not the one last in front: it is what an item is about
  detailOpen?: false // the detail pane starts hidden
  drawerOpen?: true // the drawer starts shown
  drawerSize?: number // how high the drawer starts, in px, where the window has the room (REGION_SIZE)
  // build lays out the main area when it is not a row of tabs (Home); the tabs group is the group of
  // the panel it returns.
  build?: (api: DockviewApi) => string
  // tiles: the main area is tiles, each group with its own header, and no tabs group (Terminals).
  tiles?: true
}

// tab writes a page tab.
const tab = (id: string, title: string, panel: string, holds?: string[]): PageTab => (holds ? { id, title, panel, holds } : { id, title, panel })

export const PAGES: readonly PageDef[] = [
  {
    id: 'home',
    area: 'home',
    title: 'Home',
    match: '/home',
    tabs: [],
    sidebar: false,
    drawer: ['terminals'],
    // One feed, no tabs (the Main board).
    build(api) {
      addPanel(api, 'home')
      return 'home'
    },
  },
  {
    id: 'chats',
    area: 'chats',
    title: 'All chats',
    match: '/chats',
    tabs: [tab('all', 'Chats', 'chats')],
    sidebar: false, // it would say the same once more
  },
  {
    // One chat, with the whole page for it. It begins on Home.
    id: 'chats/chat',
    area: 'chats',
    title: 'Chat',
    match: '/chats/:chat',
    tabs: [tab('chat', 'Chat', 'chat')],
    aside: true,
  },
  {
    // A plan: being made, or waiting for approval. Once it is approved it is a run.
    id: 'runs/plan',
    area: 'runs',
    title: 'Plan',
    match: '/plans/:plan',
    tabs: [tab('plan', 'Plan', 'approval')],
    detail: ['plan-settings'],
    // The plan's own page shows the planner at work: the drawer keeps its log for later.
    drawer: ['planner'],
  },
  {
    id: 'runs/all',
    area: 'runs',
    title: 'All runs',
    match: '/runs/all/:tab?',
    tabs: [tab('table', 'Table', 'every-run'), tab('cloud', 'Cloud', 'run-cloud')],
    detail: ['selected-run', 'run-filters'],
    drawer: ['terminals'],
  },
  {
    id: 'runs/run',
    area: 'runs',
    title: 'Run',
    match: '/runs/:run?/:tab?',
    needs: 'run',
    tabs: [
      tab('tasks', 'Tasks', 'tasks'),
      tab('map', 'Map', 'run-map'),
      tab('changes', 'Changes', 'run-changes', ['diff']),
      tab('verification', 'Verification', 'verification'),
      tab('conversation', 'Conversation', 'conversation'),
      tab('chat', 'Chat', 'run-chat'),
      tab('controls', 'Controls', 'run-controls', ['controls', 'finish-line']),
    ],
    detail: ['task-controls', 'inspector', 'change-log'],
    drawer: ['session', 'terminals'],
    drawerOpen: true,
    // An agent's session is read while it works: it needs more lines than a list of terminals.
    drawerSize: 290,
  },
  {
    id: 'projects/all',
    area: 'projects',
    title: 'All projects',
    match: '/projects/all',
    tabs: [tab('all', 'Projects', 'projects')],
    drawer: ['terminals'],
  },
  {
    id: 'projects/project',
    area: 'projects',
    title: 'Project',
    match: '/projects/:project?/:tab?',
    needs: 'project',
    tabs: [tab('runs', 'Runs', 'project-runs'), tab('findings', 'Findings', 'findings'), tab('memory', 'Memory', 'memories'), tab('worktrees', 'Worktrees', 'worktrees')],
    detail: ['project-detail', 'triage'],
    drawer: ['terminals'],
  },
  {
    id: 'terminals',
    area: 'terminals',
    title: 'Terminals',
    match: '/terminals/:view?',
    // Each terminal is a tile of the view (Z20): terminal:<id> panel instances, no tabs of the page.
    tabs: [],
    tiles: true,
  },
  {
    id: 'library/models',
    area: 'library',
    title: 'Models',
    match: '/library/models/:tab?',
    tabs: [tab('registry', 'Models', 'models'), tab('machine', 'On this machine', 'machine-models'), tab('profiles', 'Profiles', 'profiles'), tab('reviewers', 'Reviewers', 'reviewers')],
    detail: ['model'],
  },
  {
    id: 'library/skills',
    area: 'library',
    title: 'Skills',
    match: '/library/skills/:tab?',
    tabs: [tab('installed', 'Installed', 'skills'), tab('marketplace', 'Marketplace', 'skill-market')],
    detail: ['skill-install'],
  },
  {
    id: 'library/agents',
    area: 'library',
    title: 'Agents',
    match: '/library/agents/:tab?',
    tabs: [tab('list', 'Agents', 'agents'), tab('editor', 'Editor', 'agent-editor')],
    detail: ['agent-check'],
  },
  {
    id: 'library/harnesses',
    area: 'library',
    title: 'Harnesses',
    match: '/library/harnesses/:tab?',
    tabs: [tab('installed', 'Installed', 'harnesses'), tab('marketplace', 'Marketplace', 'marketplace'), tab('in-use', 'In use', 'harness-use'), tab('history', 'History', 'harness-history')],
    detail: ['harness'],
  },
  {
    // Every extension there is, and the ways to get more (?get=index, ?get=from, ?get=new).
    id: 'extensions',
    area: 'extensions',
    title: 'Manage',
    match: '/extensions/manage',
    tabs: [tab('manage', 'Extensions', 'extensions')],
  },
  {
    // One extension: what it adds and where, its problems, what it did; beside it, what it may do.
    id: 'extensions/extension',
    area: 'extensions',
    title: 'Extension',
    match: '/extensions/manage/:extension/:tab?',
    tabs: [tab('overview', 'Overview', 'extension-overview'), tab('problems', 'Problems', 'extension-problems'), tab('activity', 'Activity', 'extension-activity')],
    detail: ['extension-permissions'],
    // What one asks for is on its first tab: a link to it must not land on another's Problems.
    opensFirst: true,
  },
  {
    // An extension's own panel: its tabs are made from the address (tabsOf). An extension that is an app
    // of its own has the page its manifest says instead (appPage). Without a panel it only waits for the
    // extensions' list (canonical).
    id: 'extensions/panel',
    area: 'extensions',
    title: 'Extension',
    match: '/extensions/:extension/:panel?',
    tabs: [],
  },
  {
    // A workspace: a free arrangement of the user's or an extension's (its arrangement is the
    // workspace's own, not built from roles).
    id: 'workspaces',
    area: 'workspaces',
    title: 'Workspace',
    match: '/workspaces/:workspace?',
    tabs: [],
  },
  {
    id: 'settings',
    area: 'settings',
    title: 'Settings',
    match: '/settings/:section?',
    tabs: [
      tab('app', 'The app', 'app-settings'),
      tab('forge', 'forge configuration', 'forge-config'),
      tab('harnesses', 'Harness defaults', 'harness-settings'),
      tab('storage', 'Storage', 'disk'),
    ],
  },
]

export const PAGE_BY_ID = Object.fromEntries(PAGES.map((p) => [p.id, p])) as Record<string, PageDef>

// Resolved is a page as an address shows it: the page, the address's parameters, the tabs (an
// extension's panel page has its own), the tab the address names, and the key its arrangement is kept
// under.
export interface Resolved {
  page: PageDef
  params: Record<string, string>
  tabs: PageTab[]
  tab: PageTab | null
  key: string
  app?: ExtensionApp // the extension whose own app this page is
}

// The parameter of a page's pattern that names its tab, when it has one.
export const TAB_PARAMS = ['tab', 'step', 'section', 'panel']

// A bare area root that is no page of its own, and the page it stands for.
const ROOTS: Record<string, string[]> = { plans: ['runs', 'all'], runs: ['runs', 'all'], library: ['library', 'models'], extensions: ['extensions', 'manage'] }

// Addresses that moved, and where to: the harnesses' updates stood among the app's own settings.
const MOVED: Record<string, string[]> = { 'settings/harness-updates': ['settings', 'harnesses'] }

// fromNewRun is where an address of New run leads, which was a page of its own up to 0.50: its chats and its plans have
// their own addresses, and a new goal is written on Home. Notices, kept views and links of then name them still.
function fromNewRun({ path: [, step], query: { chat, plan } }: Address): Address {
  if (step === 'chat' && chat) return address(['chats', chat])
  return plan ? address(['plans', plan]) : address(['home'])
}

// canonical is the address a shows under: an area's bare root is its first page (#/library is
// #/library/models, #/runs is Every run), an address that moved is its new one, and an extension's bare one
// is its own page. No address at all is Home.
export function canonical(a: Address): Address {
  if (!a.path.length) return address(['home'])
  if (a.path[0] === 'new') return fromNewRun(a)
  const path = a.path.length === 1 ? ROOTS[a.path[0]] : (MOVED[a.path.join('/')] ?? extensionRoot(a))
  return path ? address(path, a.query) : a
}

// extensionRoot is where an extension's bare address (#/extensions/design) leads: to its first panel, or to
// its page under Manage when it shows none, which says why. Until the extensions are read that is not known.
function extensionRoot({ path: [area, extension, ...rest] }: Address): string[] | undefined {
  if (area !== 'extensions' || rest.length || extension === 'manage' || !wellFormed('extensions/panel', { extension })) return undefined
  const [first] = tabsOf(PAGE_BY_ID['extensions/panel'], { extension })
  if (first) return [area, extension, first.id]
  return registry.complete ? [area, 'manage', extension] : undefined
}

// resolve finds the page an address shows, or null when none of the app's patterns match it.
export function resolve(a: Address): Resolved | null {
  const target = canonical(a)
  for (const page of PAGES) {
    if ((page.id === 'runs/run' || page.id === 'projects/project') && target.path[1] === 'all') continue
    if (page.id === 'extensions/panel' && target.path[1] === 'manage') continue
    const params = match(page.match, target)
    if (!params) continue
    // An item of the wrong shape (a run key with a "/" in it) is no page: see address-items.ts.
    if (!wellFormed(page.id, params, target.query)) return null
    const app = page.id === 'extensions/panel' ? registry.app(params.extension) : undefined
    const tabs = tabsOf(page, params)
    const tabId = TAB_PARAMS.map((p) => params[p]).find(Boolean)
    let found: PageTab | null = null
    if (tabId) {
      found = tabs.find((t) => t.id === tabId) ?? null
      // Settings' section names a section of the app's settings, shown in its first tab.
      if (!found && page.id === 'settings') found = tabs[0]
      // An extension's panel that is no tab of its page (a detail, a stream) still has its page; so does
      // an extension's tab of a project or run page before the extension's list has come.
      if (!found && page.id !== 'extensions/panel' && !(SCOPE_OF_PAGE[page.id] && isExtensionTab(tabId))) return null
      // An address of an app that names a panel it no longer has is the app's.
      if (!found && app && !registry.get(extensionPanelId(params.extension, params.panel))) found = tabs[0]
    } else if (page.opensFirst) found = tabs[0]
    return { page: app ? appPage(page, app) : page, params, tabs, tab: found, key: keyOf(page, params), ...(app ? { app } : {}) }
  }
  return null
}

// appPage is the page of an extension that is an app of its own: no sidebar of Forge's, its detail pane and
// drawer as its manifest says.
function appPage(page: PageDef, app: ExtensionApp): PageDef {
  return { ...page, title: app.title, sidebar: false, detail: app.detail, drawer: app.drawer, ...(app.detailOpen ? {} : { detailOpen: false as const }) }
}

// appAddress is the address an extension's app opens at: its first panel.
export function appAddress(app: ExtensionApp): string {
  return format(address(['extensions', app.extension, extensionOf(app.open)?.panel ?? '']))
}

// hasTabsGroup says whether the page header draws the tabs of one of the page's groups (its tabs group),
// whose own strip is hidden then. On Terminals and Workspaces the header draws something else, so every
// group there keeps its strip.
export function hasTabsGroup(page: PageDef): boolean {
  return !page.tiles && page.id !== 'workspaces'
}

// tabsOf is a page's tabs. An extension's page has one tab per main panel of the extension, in its
// manifest's order (the panel named too, whatever its role); one that is not installed, the panel named, if any.
// An app's page has the app's own tabs, and a panel the address names that is nowhere else on its page.
export function tabsOf(page: PageDef, params: Record<string, string>): PageTab[] {
  const scope = SCOPE_OF_PAGE[page.id]
  if (scope) return [...page.tabs, ...scopedTabs(scope)]
  if (page.id === 'extensions/panel') {
    const named = params.panel ? extensionPanelId(params.extension, params.panel) : ''
    const app = registry.app(params.extension)
    if (app) {
      const more = registry.get(named) && ![...app.tabs, ...app.detail, ...app.drawer].includes(named) ? [named] : []
      return [...app.tabs, ...more].map((id): PageTab => ({ id: extensionOf(id)?.panel ?? id, title: registry.get(id)?.title ?? id, panel: id, extension: true }))
    }
    const mine = registry.panels().filter((p) => isExtensionPanel(p) && p.extension === params.extension && (p.id === named || regionOf(p.role) === 'main'))
    const tabs = mine.map((p): PageTab => ({ id: isExtensionPanel(p) ? p.panel : p.id, title: p.title, panel: p.id, extension: true }))
    return tabs.length || !named ? tabs : [{ id: params.panel, title: registry.nameOf(named).title, panel: named, extension: true }]
  }
  return page.tabs
}

// SCOPE_OF_PAGE is what the pages that show one project or one run are about: an extension's main
// panel with that scope is a tab of each, after the app's own (contract 8).
export const SCOPE_OF_PAGE: Record<string, Scope> = { 'projects/project': 'project', 'runs/run': 'run' }

// scopedTabs are the extensions' tabs of a page about scope, in the registry's order. A tab's id in the
// address is <extension>.<panel>: the app's own tab ids have no dot.
export function scopedTabs(scope: Scope): PageTab[] {
  return registry
    .panels()
    .filter((p) => isExtensionPanel(p) && p.scope === scope && regionOf(p.role) === 'main')
    .map((p) => ({ id: isExtensionPanel(p) ? `${p.extension}.${p.panel}` : p.id, title: p.title, panel: p.id, extension: true }))
}

// isExtensionTab says whether a tab id in an address names an extension's tab.
export const isExtensionTab = (id: string) => /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(id)

// The Terminals view an address that names none shows (Z21 lets the user make more).
export const TERMINALS_VIEW = 'scratch'

// keyOf is the key a page's arrangement is kept under: the page's id, except an extension's page or app,
// a workspace and a Terminals view, each of which is a page of its own.
export function keyOf(page: PageDef, params: Record<string, string>): string {
  if (page.id === 'extensions/panel') return `${registry.app(params.extension) ? 'app' : 'ext'}:${params.extension}`
  if (page.id === 'workspaces') return params.workspace ? `workspace:${params.workspace}` : 'workspaces'
  if (page.id === 'terminals') return `terminals/${params.view || TERMINALS_VIEW}`
  return page.id
}

// pageAddress writes the address of a page: its pattern filled from params, with tab in the tab's
// place, and a query.
export function pageAddress(page: PageDef, params: Record<string, string | undefined>, tab?: string | null, query: Record<string, string | null | undefined> = {}): Address {
  const filled = { ...params }
  const tabParam = page.match
    .split('/')
    .map((p) => p.replace(/^:|\?$/g, ''))
    .find((p) => TAB_PARAMS.includes(p))
  if (tabParam) filled[tabParam] = tab ?? undefined
  const path = page.match
    .split('/')
    .filter(Boolean)
    .map((part) => (part.startsWith(':') ? filled[part.replace(/^:|\?$/g, '')] : part))
  // A missing parameter ends the address: what comes after it would be read as it.
  const cut = path.findIndex((s) => !s)
  return address(cut < 0 ? path : path.slice(0, cut), query)
}

// runHref is the address of a run's page, at a tab (Tasks when left out) and a task.
export function runHref(run: string, task?: string | null, tab = 'tasks'): string {
  return format(pageAddress(PAGE_BY_ID['runs/run'], { run }, tab, { task }))
}

// chatHref is the address of a chat's own page (planHref, of a plan's: lib/plans.ts).
export function chatHref(chat: string): string {
  return format(address(['chats', chat]))
}

// projectHref is the address of a project's page, at a tab (Runs when left out).
export function projectHref(project: string, tab = 'runs'): string {
  return format(pageAddress(PAGE_BY_ID['projects/project'], { project }, tab))
}

// panelsOf is every panel a page shows by default.
export function panelsOf(r: Pick<Resolved, 'page' | 'tabs'>): string[] {
  return [...r.tabs.map((t) => t.panel), ...(r.page.detail ?? []), ...(r.page.drawer ?? []), ...(r.page.build ? HOME_PANELS : [])]
}

const HOME_PANELS = ['home']

// defaultOf names what a page shows until the user changes it: its own tabs, its detail pane and its
// drawer; on an extension's page, those of its app or its main panels, once it is here. A kept arrangement
// says which one it was made from (store.ts). Null: the page has none (a workspace, a view of terminals).
export function defaultOf({ page, params, app }: Pick<Resolved, 'page' | 'params' | 'app'>): string | null {
  const main = page.build
    ? HOME_PANELS
    : app
      ? app.tabs
      : page.id === 'extensions/panel'
        ? registry.panels().flatMap((p) => (isExtensionPanel(p) && p.extension === params.extension && regionOf(p.role) === 'main' ? [p.id] : []))
        : page.tabs.map((t) => t.panel)
  const { detail = [], drawer = [] } = app ?? page
  return main.length ? [main, detail, drawer].map((panels) => panels.join(' ')).join(' | ') : null
}

// isAbsent says that a page is one of an extension that is not here: turned off, removed, or not listed yet.
export const isAbsent = (r: Pick<Resolved, 'page' | 'params' | 'app'>) => r.page.id === 'extensions/panel' && defaultOf(r) === null

// pageOfPanel is the page a panel belongs to when it is not on the page shown: the first page with it
// as a tab, else in its detail pane, else in its drawer. An extension's tab of every project or run is on
// those pages, and what else an extension has on its own. Panels no page shows have none: they open on
// the page shown, in their role's region. A new goal is written on Home: the panel for it is a workspace's.
export function pageOfPanel(id: string): { page: PageDef; tab: PageTab | null } | null {
  if (id === 'start-run') return { page: PAGE_BY_ID.home, tab: null }
  for (const page of PAGES) {
    const t = page.tabs.find((t) => t.panel === id || t.holds?.includes(id))
    if (t) return { page, tab: t }
  }
  for (const page of PAGES) if (page.detail?.includes(id) || (page.build && HOME_PANELS.includes(id))) return { page, tab: null }
  for (const page of PAGES) if (page.drawer?.[0] === id) return { page, tab: null }
  for (const [page, scope] of Object.entries(SCOPE_OF_PAGE)) {
    const t = scopedTabs(scope).find((t) => t.panel === id)
    if (t) return { page: PAGE_BY_ID[page], tab: t }
  }
  return extensionOf(id) ? { page: PAGE_BY_ID['extensions/panel'], tab: null } : null
}

// ---- building a page

export type Region = 'detail' | 'drawer'

export const REGION_SIDE = { detail: 'right', drawer: 'bottom' } as const

export const REGION_SIZE = { detail: 320, drawer: 210 } as const

export const DOCK_ID = { right: 'dock-right', bottom: 'dock-bottom', left: 'dock-left' } as const

type Position = Parameters<DockviewApi['addPanel']>[0]['position']

// addPanel adds a panel by id, the app's own or an extension's.
export function addPanel(api: DockviewApi, id: string, position?: Position, extra: object = {}) {
  const component = registry.component(id)
  return api.addPanel({ id, component, title: registry.nameOf(id).title, renderer: rendererOf(component), position, ...extra })
}

// regionOf is the region a role lands in.
export function regionOf(role: Role): 'main' | Region | 'sidebar' {
  if (role === 'detail' || role === 'tool') return 'detail'
  if (role === 'stream') return 'drawer'
  if (role === 'nav') return 'sidebar'
  return 'main'
}

// A drawer higher than the usual one leaves what stands over it this part of the page at least.
const OVER_DRAWER = 0.6

// ensureRegion is the dock of a region, made (empty) when the page has none, size px wide or high.
export function ensureRegion(api: DockviewApi, region: Region, size: number = REGION_SIZE[region]) {
  const side = REGION_SIDE[region]
  const existing = api.getEdgeGroup(side)
  if (existing) return existing
  const room = region === 'drawer' ? Math.max(REGION_SIZE.drawer, Math.round(api.height * (1 - OVER_DRAWER))) : size
  const dock = api.addEdgeGroup(side, { id: DOCK_ID[side], initialSize: Math.min(size, room), minimumSize: region === 'drawer' ? LEAST_DRAWER : 220 })
  dock.setHeaderPosition('top')
  return dock
}

// topHeaders puts every dock's tabs on top: a saved arrangement does not keep "top" (it is the
// default it leaves out), so a restored one needs this.
export function topHeaders(api: DockviewApi) {
  for (const side of ['left', 'right', 'bottom'] as const) {
    const dock = api.getEdgeGroup(side)
    if (dock && dock.getHeaderPosition() !== 'top') dock.setHeaderPosition('top')
  }
}

// clearAll empties the workbench: the grid, floating groups and the docks.
export function clearAll(api: DockviewApi) {
  api.clear()
  for (const side of ['left', 'right', 'bottom', 'top'] as const) {
    if (api.getEdgeGroup(side)) api.removeEdgeGroup(side)
  }
}

// putBack puts an arrangement in the place of the one on now. The panels in both stay as they are: their
// terminals connected, their frames loaded, what the user wrote in them.
export function putBack(api: DockviewApi, arrangement: SerializedDockview) {
  api.fromJSON(arrangement, { reuseExistingPanels: true })
  for (const side of ['left', 'right', 'bottom', 'top'] as const) {
    if (api.getEdgeGroup(side) && !arrangement.edgeGroups?.[side]) api.removeEdgeGroup(side)
  }
  topHeaders(api)
}

// buildPage lays out a page's default arrangement and answers the id of its tabs group: the group whose
// tabs the page header draws.
export function buildPage(api: DockviewApi, r: Pick<Resolved, 'page' | 'tabs' | 'tab'>): string | null {
  clearAll(api)
  let first: string | null
  if (r.page.build) {
    first = r.page.build(api)
  } else {
    r.tabs.forEach((t, index) => {
      if (api.getPanel(t.panel)) return
      addPanel(api, t.panel, index === 0 ? undefined : { referencePanel: r.tabs[0].panel, direction: 'within' }, { inactive: index > 0 })
    })
    first = r.tabs[0]?.panel ?? null
  }
  for (const region of ['detail', 'drawer'] as const) {
    const panels = (region === 'detail' ? r.page.detail : r.page.drawer) ?? []
    if (!panels.length) continue
    const dock = ensureRegion(api, region, region === 'drawer' ? r.page.drawerSize : undefined)
    panels.forEach((id, index) => addPanel(api, id, { referenceGroup: dock.id }, { inactive: index > 0 }))
    const open = region === 'detail' ? r.page.detailOpen !== false : r.page.drawerOpen === true
    if (!open) api.setEdgeGroupVisible(REGION_SIDE[region], false)
  }
  const active = (r.tab && api.getPanel(r.tab.panel)) || (first ? api.getPanel(first) : undefined)
  active?.api.setActive()
  return active ? active.group.id : null
}

// The address of an area's root.
export function areaRoot(area: AreaId): Address {
  return { path: [area], query: {} }
}

// areaOf is the area an address is in, when its first segment names one.
export function areaOf(a: Address): AreaId | null {
  const first = a.path[0]
  if (first === 'plans') return 'runs'
  return first && isAreaId(first) ? first : null
}

// placeWords names a page inside a sentence, without its item: "All runs", "another project", or "the project" where it
// is the one of the address that was asked for.
export function placeWords(r: Resolved, asked: readonly string[] = []): string {
  const kind = (['run', 'project', 'workspace', 'chat', 'plan'] as const).find((one) => r.params[one])
  return kind ? `${asked.includes(r.params[kind]) ? 'the' : 'another'} ${kind}` : (r.app?.title ?? r.page.title)
}

// breadcrumb is what the page header says the user is looking at: the area, the item, the tab, each
// with its address (null: not a link). An app's page starts at the app: it is a place of its own.
export function crumbs(r: Resolved, itemName: string | null): { label: string; href: string | null }[] {
  if (r.app) {
    const root = { label: r.app.title, href: appAddress(r.app) }
    return r.tab && r.tabs.length > 1 ? [root, { label: r.tab.title, href: null }] : [root]
  }
  const area = AREA_BY_ID[r.page.area]
  const out: { label: string; href: string | null }[] = [{ label: area.title, href: format(areaRoot(area.id)) }]
  if (r.page.area === 'library' || r.page.id === 'runs/all' || r.page.id === 'projects/all') out.push({ label: r.page.title, href: format(pageAddress(r.page, r.params)) })
  // An extension's name leads to its first panel.
  const first = r.page.id === 'extensions/panel' ? r.tabs[0]?.id : null
  if (itemName) out.push({ label: itemName, href: format(pageAddress(r.page, r.params, first)) })
  // A page and its first tab can have one name (Models, Agents): it is said once.
  if (r.tab && r.tabs.length > 1 && r.tab.title !== out.at(-1)?.label) out.push({ label: r.tab.title, href: null })
  return out
}
