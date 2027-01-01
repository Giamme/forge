// The extensions (internal/extensions): what the app found in its extensions folder, built in, in a
// folder being written and in the picked project, each with its state, problems and, while it is on,
// the address its pages are served under. The "extensions" topic carries the list; its panels go into
// the panel registry (workbench/registry.ts) while the extension is on, and out when it is not.
import { useEffect, useSyncExternalStore } from 'react'
import { api } from './api'
import { syncContributions, takeIn, takenAnew } from './extension-contributions'
import { HIDDEN_KEY, isHidden, isHiddenPieces, piece, setHidden } from './extension-hidden'
import { iconOf } from './extension-icons'
import { piecesOf } from './extension-pieces'
import { extensionsOff } from './extensions-off'
import { useTopic } from './live'
import { usePref } from './prefs'
import { usePickedRow, useProjects } from './projects'
import { keepExtensions } from '@/workbench/kept-extensions'
import { extensionPanelId, registry, type ExtensionApp, type ExtensionPanelDef, type ExtensionParts, type PanelName } from '@/workbench/registry'
import { ROLE_OF_HOME, type Home, type Role, type Scope } from '@/workbench/panels'

export type ExtensionState = 'on' | 'off' | 'consent' | 'changed' | 'problems' | 'replaced' // replaced: a copy of it is being written, and runs in its place
export type ExtensionSource = 'dev' | 'built-in' | 'user' | 'project'

// A Problem is one thing wrong with an extension, as `forge dash ext check --json` gives it.
export interface ExtensionProblem {
  file: string
  field?: string // a JSON pointer into the file
  line?: number
  problem: string
  fix?: string
  // A call refused while it ran: the method, how many times, and when last (epoch ms).
  method?: string
  count?: number
  at?: number
  newer?: boolean // nothing is wrong with the extension itself: it is made for a newer forge
}

export interface ManifestPanel {
  id: string
  title: string
  summary?: string
  page: string
  icon?: string
  role?: 'main' | 'detail' | 'stream' | 'tool'
  scope?: Scope
  home?: Home
  needs?: 'project'
  rail?: boolean
  min_height?: number
}

// An action: a declared command line, {field} filled from the call (Contract 3).
export interface ManifestAction {
  title: string
  run: string[]
  fields?: Record<string, { pattern?: string; title?: string }>
  stdin?: string
  cwd?: 'project' | 'none'
  changes?: boolean
  destructive?: boolean
  timeout?: number
}

// A setting: one entry of the form the Extensions panel draws.
export interface ManifestSetting {
  type: 'text' | 'number' | 'choice' | 'switch'
  title: string
  help?: string
  default?: unknown
  options?: string[]
  min?: number
  max?: number
}

export interface ManifestSecret {
  title: string
  header: string
  prefix?: string
  hosts?: string[] | null // where net.fetch may send it
  local?: string // in place of hosts, the id of the local program it goes to
}

// A program of the user's computer that its pages may talk to (Contract 12).
export interface ManifestLocal {
  id: string
  title: string
  about?: string
  port: number
  optional?: boolean
  probe: { path: string; has: string }
  calls: { method: string; path: string; title?: string; stream?: boolean; changes?: boolean }[]
}

// A trigger: what to do when a run event happens (Contract 5).
export interface ManifestTrigger {
  event: string
  when?: Record<string, string>
  act: string
  fields?: Record<string, string>
  title: string
}

// ManifestApp makes the extension an app of its own: a tile on the area bar, and a page laid out as it
// says (round 2, contracts 7 and 8).
export interface ManifestApp {
  title?: string
  icon: string
  open: string // the main panel its page opens on
  detail?: string[] // panels and chats of the detail pane, in order
  drawer?: string[]
  detail_open?: boolean
  opens?: string[] // kinds of files its page opens (lib/extension-openers.ts)
}

// ManifestAgent is who answers in one of its chats, and ManifestChat the chat: a panel the app draws.
export interface ManifestAgent {
  title: string
  about?: string
  file: string
  skills?: string[]
}

export interface ManifestChat {
  id: string
  title: string
  icon?: string
  agent: string
  tools?: string[]
  hello?: string
  start?: string // what one would pick it for on Home: Draw a screen
  hint?: string // what the empty composer asks for then
  starters?: string[]
}

// ManifestPiece is something it adds to one of the app's own panels (Contract 10).
export interface ManifestPiece {
  id: string
  slot: string
  kind: 'key' | 'menu' | 'mark' | 'section' | 'provider'
  title: string
  icon?: string
  when?: Record<string, string>
  act?: string
  fields?: Record<string, string>
  open?: string
  page?: string
  height?: number
  state?: boolean // the background page says whether a key or a menu entry shows, and what it says
}

// ManifestModel is a model its pages run (Contract 11), fetched by the app once the user says so.
export interface ManifestModel {
  id: string
  title: string
  about?: string
  license: string
  home?: string
  needs?: string[]
  memory?: number // MB
  files: { path: string; url?: string; sha256?: string; size?: number }[]
}

export interface Permissions {
  runs?: 'read' | 'control' | boolean | ''
  controls?: string[]
  projects?: 'read' // the projects that are not picked, to read in them
  notify?: boolean
  terminal?: boolean
  programs?: string[]
  hosts?: string[]
  folders?: string[]
  files?: { read?: string[]; write?: string[] } // kinds of files it opens wherever the project keeps them
}

// Asks is what an extension asks to do, as its consent card shows it; the digest is its hash.
export interface Asks {
  permissions?: Permissions | null
  actions?: Record<string, ManifestAction> | null
  secrets?: Record<string, ManifestSecret> | null
  on?: ManifestTrigger[] | null
  tools?: Record<string, ManifestTool> | null
  paths?: Record<string, string> | null // each program's full path on PATH when the card was made ("" for none)
  places?: Record<string, { role?: string; scope?: string }> | null // where its panels show, when one says (Z18)
  capabilities?: string[] | null
  app?: ManifestApp | null
  agents?: Record<string, ManifestAgent> | null
  chats?: ManifestChat[] | null
  pieces?: ManifestPiece[] | null
  models?: ManifestModel[] | null
  local?: ManifestLocal[] | null
}

export interface Manifest {
  forge_dash_extension: number
  id: string
  name: string
  about?: string
  version?: string
  panels?: ManifestPanel[]
  commands?: {
    id: string
    title: string
    open?: string
    context?: Record<string, string | number | boolean>
    needs?: 'project'
    act?: string
    fields?: Record<string, string>
    keys?: string
  }[]
  layouts?: string[]
  background?: string
  actions?: Record<string, ManifestAction>
  permissions?: Permissions
  secrets?: Record<string, ManifestSecret>
  settings?: Record<string, ManifestSetting>
  on?: ManifestTrigger[]
  tools?: Record<string, ManifestTool>
  capabilities?: string[]
  app?: ManifestApp
  agents?: Record<string, ManifestAgent>
  chats?: ManifestChat[]
  pieces?: ManifestPiece[]
  models?: ManifestModel[]
  local?: ManifestLocal[]
  skills?: string[] // folders of its skills for the person's agents outside the app (lib/extension-skill.ts)
}

// secretPlace is where a secret goes, in words: its hosts, or a program of this computer.
export function secretPlace(secret: ManifestSecret, local: readonly ManifestLocal[] | null | undefined): string {
  if (!secret.local) return (secret.hosts ?? []).join(', ')
  return `${local?.find((one) => one.id === secret.local)?.title ?? secret.local} on this computer`
}

// ManifestTool is what the extension offers an AI in a harness session: one of its actions (X26), or a
// live tool its background page answers (handler page, Contract 9).
export interface ManifestTool {
  action?: string
  title?: string
  description: string
  fields?: Record<string, string>
  handler?: 'page'
  input?: unknown
  changes?: 'document'
  timeout?: number
}

export interface Extension {
  key: string
  id: string
  name: string
  about?: string
  version?: string
  source: ExtensionSource
  trust: 'built-in' | 'index' | 'folder'
  dir?: string
  project?: string
  state: ExtensionState
  replaced_by?: string // the key of the copy being written that runs in its place
  hash: string
  files_changed?: boolean
  draft?: boolean // started in the app (New extension): Remove deletes its folder
  origin?: ExtensionOrigin // the repository and commit it was installed from (forge dash ext add owner/repo)
  asks?: Asks
  digest?: string
  allowed?: Asks // what the user accepted, when the extension asks for something else now
  manifest?: Manifest
  problems: ExtensionProblem[]
  frame?: string // /ext/<id>/<key>/ while it is on
  host?: string // the name its pages may have for themselves then (lib/frame-names.ts)
  settings?: Record<string, unknown> // its settings in effect, while it is on
  runtime?: ExtensionProblem[] // the calls the broker refused, newest first
  programs?: Record<string, string> // each program it may run, with its full path on PATH ("" for none)
  secrets_set?: string[] // its secrets the user typed in (names only; a value never leaves the app's server)
  triggers?: TriggerInfo[] // its triggers (manifest on), with their switches for the picked project
  fired?: FiredRecord[] // what its triggers did lately, newest first
  unsure?: string[] // programs whose commands the app does not know, so it cannot tell which actions change something
}

// Where an installed extension came from (internal/extensions Origin).
export interface ExtensionOrigin {
  repo: string
  url: string
  path?: string
  ref?: string
  commit: string
  at: string
  index?: string // its id in the index, when installed from there: updates follow the index's pin
}

// One extension of the index (Giamme/forge-skills extensions.json; internal/extensions IndexEntry).
export interface IndexEntry {
  id: string
  name?: string
  about?: string
  repo: string
  path: string
  ref?: string
  homepage?: string
  license?: string
  tags?: string[]
  version?: string
  commit: string
  updated?: string
  permissions?: Permissions | null
  capabilities?: string[]
  changes?: string[]
  tools?: number // how many tools it has for AIs
  models?: IndexModel[]
  local?: IndexProgram[]
  newer?: boolean // it is made for a newer forge than this one
  installed?: string // the key of the installed extension with this id
  current?: boolean // that one is the index's, at the commit the index pins now
  elsewhere?: boolean // that one did not come from the index
}

// A model an extension of the index runs on the user's computer: whose it is, and what the app fetches for it once the
// user asks (nothing, when it ships in the extension's folder).
export interface IndexModel {
  id: string
  title: string
  about?: string
  license: string
  size: number
  hosts: string[]
  home?: string
  needs?: string[]
  memory?: number // MB
}

// A program of the user's computer it talks to while that runs.
export interface IndexProgram {
  id: string
  title: string
  about?: string
  port: number
  optional?: boolean
}

export interface ExtensionIndex {
  url: string
  extensions: IndexEntry[]
  at: string
  note?: string // the index could not be read now: the copy of `at` answers
}

// What looking for an update found (internal/extensions UpdateResult).
export interface ExtensionUpdate {
  id: string
  repo: string
  ref?: string
  from: string
  to: string
  updated: boolean
}

// A trigger as the app lists it for the picked project (internal/extensions TriggerInfo).
export interface TriggerInfo {
  index: number // its place in the manifest's on
  event: string
  when?: Record<string, string>
  title: string
  act: string
  line: string // the action's command line, with its {fields}
  changes: boolean
  auto?: boolean // the user lets it run its change without asking, in this project
}

// One firing of a trigger (internal/extensions FiredRecord), newest first.
export interface FiredRecord {
  at: number
  event: string
  seq: number
  trigger: number
  title: string
  outcome: 'ran' | 'offered' | 'missed' | 'limited' | 'read-only' | 'refused' | 'failed'
  line?: string
  detail?: string
}

// setTriggerAuto turns a trigger's "Run without asking" switch on or off in a project: only the user
// does, from the Extensions panel (no command line can).
export async function setTriggerAuto(key: string, project: string, index: number, on: boolean): Promise<void> {
  await api.post('/app/extensions/trigger', { key, project, index, on })
  refreshExtensions()
}

// worksInProject says whether an extension is about the picked project: it hears which one that is, or has files or
// commands there.
export function worksInProject({ manifest }: Extension): boolean {
  const { runs, folders, files } = manifest?.permissions ?? {}
  return !!runs || !!folders?.length || !!files || Object.values(manifest?.actions ?? {}).some((action) => action.cwd === 'project')
}

// extensionBySlug is the extension an address names (#/extensions/manage/<slug>): the first with that id,
// else the one with that key.
export function extensionBySlug(list: readonly Extension[], slug: string): Extension | undefined {
  return list.find((e) => e.id === slug) ?? list.find((e) => e.key === slug)
}

// manageAddress is the address of an extension's page under Manage: it names it by its id, or by its key
// when its manifest gives none or another of the list has that id first (this one is listed with a problem).
export function manageAddress(e: Extension, list: readonly Extension[]): string {
  const slug = e.id && extensionBySlug(list, e.id)?.key === e.key ? e.id : e.key
  return `#/extensions/manage/${encodeURIComponent(slug)}`
}

export interface ExtensionList {
  dir: string
  project?: string
  extensions: Extension[]
  names?: string // there when their pages may have names of their own: the word to look for first (lib/frame-names.ts)
  heads?: string // what the app's own script at the head of a page shows (lib/frame-heads.ts): no page may see it
}

// roleOf is what a panel of an extension is: its role, else the one its home is read as.
export function roleOf(p: ManifestPanel): Role {
  return p.role ?? ROLE_OF_HOME[p.home ?? 'center']
}

// panelsOf is an extension's panels as the registry takes them, its chats among them: none unless it is
// on, and none the user hid.
export function panelsOf(e: Extension): Omit<ExtensionPanelDef, 'extension' | 'id'>[] {
  if (e.state !== 'on' || !e.frame || !e.manifest) return []
  const shown = (p: { id: string }) => !isHidden(e.id, piece.panel(p.id))
  const chats = (e.manifest.chats ?? []).filter(shown).map((c) => chatPanel(e, c))
  const panels = (e.manifest.panels ?? []).filter(shown).map((p) => ({
    panel: p.id,
    title: p.title,
    summary: p.summary ?? '',
    icon: iconOf(p.icon, e.frame) ?? 'blocks',
    role: roleOf(p),
    // A scope is a tab of a project or run page: only a main panel has one (ext check says so).
    scope: roleOf(p) === 'main' ? p.scope : undefined,
    needs: p.needs,
    rail: !!p.rail,
    closable: false,
    needsRun: false,
    minHeight: p.min_height,
    src: e.frame + p.page,
    host: e.host,
    extensionName: e.name,
    extensionKey: e.key,
    capabilities: e.manifest?.capabilities,
    frame: e.frame,
  }))
  return [...panels, ...chats]
}

// chatPanel is one of an extension's chats as a panel: the app draws it, in the detail pane unless the
// extension's app puts it in its drawer.
function chatPanel(e: Extension, c: ManifestChat): Omit<ExtensionPanelDef, 'extension' | 'id'> {
  const agent = e.manifest?.agents?.[c.agent]
  const tools = c.tools ?? Object.keys(e.manifest?.tools ?? {}) // all of them when it names none
  return {
    panel: c.id,
    title: c.title,
    summary: agent?.about ?? '',
    icon: iconOf(c.icon, e.frame) ?? 'chat',
    role: 'detail',
    closable: false,
    needsRun: false,
    extensionName: e.name,
    extensionKey: e.key,
    frame: e.frame,
    chat: { agent: agent?.title ?? c.title, hello: c.hello ?? agent?.about ?? '', starters: c.starters ?? [], tools: tools.length > 0 },
  }
}

// appOf is the extension as an app of its own, when its manifest says so and it is on: its first panel and
// its other main ones as tabs (one with a scope is a tab of a project or run page instead), what goes in
// the detail pane and the drawer, and its tile. Null while the user hides the panel it opens on.
export function appOf(e: Extension): ExtensionApp | null {
  const app = e.manifest?.app
  if (!app || e.state !== 'on') return null
  const there = new Set(panelsOf(e).map((p) => p.panel))
  if (!there.has(app.open)) return null
  const id = (panel: string) => extensionPanelId(e.id, panel)
  const beside = new Set([...(app.detail ?? []), ...(app.drawer ?? [])])
  const main = (e.manifest?.panels ?? []).filter((p) => p.id !== app.open && roleOf(p) === 'main' && !p.scope && !beside.has(p.id))
  const shown = (panels: string[] | undefined) => (panels ?? []).filter((p) => there.has(p)).map(id)
  return {
    extension: e.id,
    key: e.key,
    name: e.name,
    title: app.title ?? e.name,
    icon: iconOf(app.icon, e.frame) ?? 'blocks',
    open: id(app.open),
    tabs: shown([app.open, ...main.map((p) => p.id)]),
    detail: shown(app.detail),
    drawer: shown(app.drawer),
    detailOpen: app.detail_open === true,
    tile: !isHidden(e.id, piece.bar),
  }
}

// namesOf is what an extension's panels and chats are called, by their ids in the workbench.
const namesOf = (e: Extension): [string, PanelName][] =>
  [...(e.manifest?.panels ?? []), ...(e.manifest?.chats ?? [])].map(({ id, title, icon }) => [extensionPanelId(e.id, id), { title, icon: iconOf(icon, e.frame) ?? 'blocks' }])

// shown are the extensions whose panels syncPanels put in the registry; synced, the list it followed.
const shown = new Set<string>()
let synced: readonly Extension[] = []

// standIn puts in the registry what the extensions had there when this window last showed them (kept-extensions.ts), until
// they are read.
export function standIn(kept: readonly ExtensionParts[]) {
  for (const { id, panels, app } of kept) {
    registry.setExtension(id, panels, app)
    shown.add(id)
  }
}

// syncPanels puts the panels of the extensions that are on in the registry, and takes out the rest: one that is not in the
// list at all once the list is complete.
export function syncPanels(list: readonly Extension[], complete = true) {
  synced = list
  const now = new Set<string>()
  for (const e of list) {
    const panels = takeIn(e, 'its panels', () => panelsOf(e), [])
    if (!panels.length || now.has(e.id)) continue
    now.add(e.id)
    registry.setExtension(
      e.id,
      panels,
      takeIn(e, 'its app', () => appOf(e), null),
    )
  }
  registry.setAway(new Map(list.filter((e) => !now.has(e.id)).flatMap((e) => takeIn(e, 'what its panels are called', () => namesOf(e), []))))
  for (const id of [...shown]) {
    if (now.has(id) || (!complete && !isListed(id))) continue
    registry.setExtension(id, [])
    shown.delete(id)
  }
  for (const id of now) shown.add(id)
}

// The topic carries the list without a project's own extensions. The app's root (useExtensionPanels)
// reads the list with the picked project's each time the topic changes, and keeps it here for every
// reader; with no project picked, or before that read came back, the topic's list is the list.
let withProject: ExtensionList | null = null
const listeners = new Set<() => void>()

function keepWithProject(list: ExtensionList | null) {
  withProject = list
  for (const listener of [...listeners]) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// useInstalledExtensions is the list of extensions as the app has them, the picked project's own included;
// undefined until the topic's arrives. Manage's pages read this one: what is on is on, also in a window whose
// extensions are turned off.
export function useInstalledExtensions(): ExtensionList | undefined {
  const topic = useTopic<ExtensionList>('extensions')
  const list = useSyncExternalStore(subscribe, () => withProject)
  return topic && list ? list : topic
}

// useExtensions is that list as this window has it: the one for all that an extension adds.
export function useExtensions(): ExtensionList | undefined {
  return inThisWindow(useInstalledExtensions())
}

// inThisWindow is the list as this window has it: one whose extensions are turned off (lib/extensions-off.ts)
// has every one that is on as off. The same list gives the same answer, so a reader is not drawn again for it.
const asOff = new WeakMap<ExtensionList, ExtensionList>()
function inThisWindow<L extends ExtensionList | undefined>(list: L): L
function inThisWindow(list: ExtensionList | undefined): ExtensionList | undefined {
  if (!list || !extensionsOff()) return list
  let off = asOff.get(list)
  if (!off) {
    off = { ...list, extensions: (list.extensions ?? []).map((e) => (e.state === 'on' ? { ...e, state: 'off' } : e)) }
    asOff.set(list, off)
  }
  return off
}

// usePickedRoot is the picked project's root folder, while it is there.
export function usePickedRoot(): string {
  const picked = usePickedRow()
  return picked?.exists ? picked.root : ''
}

// refreshExtensions reads the list again now, after a change the page made.
let refresh: () => void = () => {}
export function refreshExtensions() {
  refresh()
}

// whole: the list the registry follows has the picked project's own extensions in it, if it has any.
let whole = false

// syncAll puts what the extensions that are on add in the registry: panels, the pieces in the app's own
// panels, commands, layouts.
export function syncAll(list: readonly Extension[], complete: boolean) {
  whole = complete
  takenAnew()
  syncPanels(list, complete)
  if (complete) keepExtensions()
  registry.setPieces(list.flatMap((e) => takeIn(e, 'its pieces', () => piecesOf(e), [])))
  syncContributions(list, complete)
}

// manifestPanel is what an extension's manifest says of a panel (by the panel's id in the workbench), whether or not the
// panel is in the registry now (turned off, hidden).
function manifestPanel(id: string): ManifestPanel | undefined {
  for (const e of synced) {
    for (const p of e.manifest?.panels ?? []) if (extensionPanelId(e.id, p.id) === id) return p
  }
  return undefined
}

// manifestScope is the scope a manifest gives its panel: what tells a project or run page which of its tabs are an
// extension's to take out.
export function manifestScope(id: string): Scope | undefined {
  const p = manifestPanel(id)
  return p && roleOf(p) === 'main' ? p.scope : undefined
}

// listedExtensions is the list the registry follows, as it is now.
export function listedExtensions(): readonly Extension[] {
  return synced
}

// listedExtension is an extension as that list has it.
export function listedExtension(key: string): Extension | undefined {
  return synced.find((e) => e.key === key)
}

// listedAddress is the address of that extension's page under Manage; null when it is not listed.
export function listedAddress(key: string): string | null {
  const e = listedExtension(key)
  return e ? manageAddress(e, synced) : null
}

// isListed says whether the list the registry follows has an extension with that id, on or off.
export function isListed(id: string): boolean {
  return synced.some((e) => e.id === id)
}

// useExtensionPanels keeps the list with the picked project's extensions, and the registry's extension
// panels in step with it. The app's root calls it once.
export function useExtensionPanels() {
  const topic = inThisWindow(useTopic<ExtensionList>('extensions'))
  const root = usePickedRoot()
  // No root before the projects are read is not yet no project.
  const projectsRead = !!useProjects()[0].value
  const [hidden] = usePref(HIDDEN_KEY, {}, isHiddenPieces)
  // A piece hidden or shown again in "Where it shows" leaves or joins the registry at once.
  useEffect(() => {
    if (setHidden(hidden)) syncAll(synced, whole)
  }, [hidden])
  useEffect(() => {
    if (!topic) return
    if (!root) {
      keepWithProject(null)
      syncAll(topic.extensions ?? [], projectsRead)
      return
    }
    if (!withProject) syncAll(topic.extensions ?? [], false)
    let live = true
    const read = () =>
      api.get<ExtensionList>(`/app/extensions?project=${encodeURIComponent(root)}`).then(
        (list) => {
          if (!live) return
          keepWithProject(list)
          syncAll(inThisWindow(list).extensions ?? [], true)
        },
        () => {},
      )
    refresh = () => void read()
    void read()
    return () => {
      live = false
      refresh = () => {}
    }
  }, [topic, root, projectsRead])
}
