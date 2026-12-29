// The panel registry: the app's own panels (PANELS, typed and fixed) and the panels extensions add,
// in one list that the sidebar, the palette, the pages, saved workspaces and the workbench read. An
// extension panel's id is `ext.<extension>.<panel>`; its dock component is the one 'extension'
// component, which finds its panel here by id, so a saved layout keeps an extension panel even while
// its extension is not installed (the panel says so).
import { useSyncExternalStore } from 'react'
import type { ExtensionCommand, ExtensionLayout } from '@/lib/extension-contributions'
import type { IconName } from '@/components/icons'
import type { Piece, SlotName } from '@/lib/extension-pieces'
import { isPanelId, PANEL_BY_ID, PANELS, type PanelDef, type Scope } from './panels'

// EXTENSION_COMPONENT is the dock component of every extension panel.
export const EXTENSION_COMPONENT = 'extension'

const EXT_ID = /^ext\.([a-z][a-z0-9-]{1,31})\.([a-z][a-z0-9-]{0,31})(?::([A-Za-z0-9._-]{1,128}))?$/

// ExtensionPanelDef is a panel an extension adds: a PanelDef whose body the extension's frame draws.
export interface ExtensionPanelDef extends PanelDef {
  extension: string // the extension's id
  panel: string // the panel's id inside the extension
  src?: string // its page's address under the extension's frame key (/ext/<id>/<key>/<page>), while it is on
  host?: string // the name that page may come from (lib/frame-names.ts)
  extensionName?: string // the extension's name, for the frame's title
  extensionKey?: string // the extension's key (where it was found): whose frame a bridge serves
  needs?: 'project' // what its page cannot be without: the app says so in its place (WithoutProject.tsx)
  rail?: boolean // the manifest's panels[].rail: listed under its extension in the Extensions sidebar
  capabilities?: readonly string[] // what its frame may use beyond drawing (lib/bridge.ts)
  frame?: string // where the extension's files are served (/ext/<id>/<key>/), while it is on
  chat?: PanelChat // the panel is a chat with an agent of the extension's, which the app draws
}

// PanelChat is a chat of an extension's (its manifest's chats): who answers, and how a talk may start.
export interface PanelChat {
  agent: string // the agent's title
  hello: string
  starters: readonly string[]
  tools: boolean // it works in the extension with tools
}

// ExtensionApp is an extension that is an app of its own (its manifest's app): a tile on the area bar, and
// a page that is all its own, its panel over the whole width with the rest in the detail pane and the drawer.
// Its panels go by their ids in the workbench.
export interface ExtensionApp {
  extension: string // the extension's id
  key: string // where it was found: whose activity its page names
  name: string // the extension's name
  title: string
  icon: IconName
  open: string // the panel its page opens on: the first of its tabs
  tabs: string[]
  detail: string[]
  drawer: string[]
  detailOpen: boolean // the detail pane shows at first
  tile: boolean // on the bar: not one the user took off it
}

// ExtensionParts is all that one extension has in the registry of panels: its panels, and its app when it is one.
export interface ExtensionParts {
  id: string
  panels: Omit<ExtensionPanelDef, 'extension' | 'id'>[]
  app: ExtensionApp | null
}

// rendererOf is how dockview keeps a panel's body. An extension's frame would reload whenever its element
// moves in the page (a drag to another group, a float, a tab behind another), so its panels stay drawn
// in one place, over their group; the app's own panels are drawn only while visible.
export function rendererOf(component: string): 'always' | 'onlyWhenVisible' {
  return component === EXTENSION_COMPONENT ? 'always' : 'onlyWhenVisible'
}

// isExtensionPanel says whether a panel is an extension's.
export function isExtensionPanel(def: PanelDef | undefined): def is ExtensionPanelDef {
  return !!def && 'extension' in def
}

// extensionPanelId names an extension's panel in the workbench.
export function extensionPanelId(extension: string, panel: string): string {
  return `ext.${extension}.${panel}`
}

// isExtensionPanelId says whether id names an extension's panel, installed or not, or a document in it.
export function isExtensionPanelId(id: string): boolean {
  return EXT_ID.test(id)
}

// extensionOf is the extension and panel an extension panel's id names, or null; with key it is a document's
// (documents.ts).
export function extensionOf(id: string): { extension: string; panel: string; key?: string } | null {
  const match = EXT_ID.exec(id)
  if (!match) return null
  const [, extension, panel, key] = match
  return key === undefined ? { extension, panel } : { extension, panel, key }
}

// A panel instance's id is <kind>:<key> (Z19): terminal:<id> for a terminal tile, and ext.<extension>.<panel>:<key>
// for a document of an extension's. The key is plain: letters, digits, . _ -, and / in the path of a task's part.
const INSTANCE_ID = /^(.+):([A-Za-z0-9._/-]{1,512})$/

// instanceOf is the kind and key an instance's id names, or null for a panel that is no instance.
export function instanceOf(id: string): { kind: string; key: string } | null {
  const match = INSTANCE_ID.exec(id)
  return match ? { kind: match[1], key: match[2] } : null
}

// instanceId names an instance of a kind of panel.
export function instanceId(kind: string, key: string): string {
  return `${kind}:${key}`
}

// PanelName is what a panel is called, and its icon once it is known.
export interface PanelName {
  title: string
  icon?: IconName
}

const NONE: readonly Piece[] = []

// documentDefs are the panels of the documents open in an extension's page: that page under the document's own id. Each is
// the same object for as long as the page's panel is.
const documentDefs = new WeakMap<ExtensionPanelDef, Map<string, ExtensionPanelDef>>()

function documentDef(page: ExtensionPanelDef, id: string): ExtensionPanelDef {
  const mine = documentDefs.get(page) ?? new Map<string, ExtensionPanelDef>()
  documentDefs.set(page, mine)
  const def = mine.get(id) ?? { ...page, id, instances: true, closable: true }
  mine.set(id, def)
  return def
}

// inWords names an extension's panel after its id, when nothing here knows its title: kit-gallery is Kit gallery.
const inWords = (id: string) => extensionOf(id)?.panel.replace(/-+/g, ' ').trim().replace(/^./, (first) => first.toUpperCase()) ?? id

class PanelRegistry {
  private extensions = new Map<string, ExtensionPanelDef[]>()
  // The kinds of instances (Z19) are no panels of their own: their instances are.
  private all: readonly PanelDef[] = PANELS.filter((p) => !p.instances)
  private listeners = new Set<() => void>()
  // What the extensions that are on add besides panels (lib/extension-contributions.ts).
  private extensionCommands: readonly ExtensionCommand[] = []
  private extensionLayouts: readonly ExtensionLayout[] = []
  private extensionApps: readonly ExtensionApp[] = []
  private extensionPieces: ReadonlyMap<string, readonly Piece[]> = new Map()
  private away: ReadonlyMap<string, PanelName> = new Map()
  // complete: what the extensions add is all in, the picked project's own among them. Until then, one
  // that is not here may still come: the app shows its first page before it has read the extensions.
  complete = false

  setCommands(commands: readonly ExtensionCommand[]) {
    if (JSON.stringify(commands) === JSON.stringify(this.extensionCommands)) return
    this.extensionCommands = commands
    this.changed()
  }

  // setLayouts puts the extensions' workspaces in the registry, the last thing a list of extensions adds.
  // complete: with them everything is in.
  setLayouts(layouts: readonly ExtensionLayout[], complete = true) {
    if (complete === this.complete && JSON.stringify(layouts) === JSON.stringify(this.extensionLayouts)) return
    this.extensionLayouts = layouts
    this.complete = complete
    this.changed()
  }

  setPieces(pieces: readonly Piece[]) {
    if (JSON.stringify(pieces) === JSON.stringify([...this.extensionPieces.values()].flat())) return
    const bySlot = new Map<string, Piece[]>()
    for (const piece of pieces) bySlot.set(piece.slot, [...(bySlot.get(piece.slot) ?? []), piece])
    this.extensionPieces = bySlot
    this.changed()
  }

  // pieces are what the extensions add to a slot of the app's own panels (lib/extension-pieces.ts).
  pieces(slot: string): readonly Piece[] {
    return this.extensionPieces.get(slot) ?? NONE
  }

  // commands are the extensions' palette commands; layouts their layouts for the bank.
  commands = (): readonly ExtensionCommand[] => this.extensionCommands
  layouts = (): readonly ExtensionLayout[] => this.extensionLayouts
  layout(id: string): ExtensionLayout | undefined {
    return this.extensionLayouts.find((l) => l.id === id)
  }

  // apps are the extensions that are apps of their own, by title; app is one by its extension's id.
  apps = (): readonly ExtensionApp[] => this.extensionApps
  app(extension: string | undefined): ExtensionApp | undefined {
    return extension ? this.extensionApps.find((a) => a.extension === extension) : undefined
  }

  // setExtension puts an extension's panels in the registry, and its app when it is one, in place of the
  // ones it had; an empty list takes them out. A panel whose id is not of an extension's shape is left out.
  setExtension(extension: string, panels: Omit<ExtensionPanelDef, 'extension' | 'id'>[], app?: ExtensionApp | null) {
    const defs = panels
      .map((p) => ({ ...p, extension, id: extensionPanelId(extension, p.panel) }))
      .filter((p) => extensionOf(p.id)?.panel === p.panel)
    const others = this.extensionApps.filter((a) => a.extension !== extension)
    const apps = app && defs.some((p) => p.id === app.open) ? [...others, app].sort((a, b) => a.title.localeCompare(b.title)) : others
    if (defs.length) this.extensions.set(extension, defs)
    else if (!this.extensions.delete(extension)) return
    if (JSON.stringify(apps) !== JSON.stringify(this.extensionApps)) this.extensionApps = apps
    this.changed()
  }

  // setAway says what the panels are called of the extensions that are here and show none now: off, or waiting for an OK.
  setAway(away: ReadonlyMap<string, PanelName>) {
    if (JSON.stringify([...away]) === JSON.stringify([...this.away])) return
    this.away = away
    this.changed()
  }

  // nameOf is what a panel is called, whether it is here or not: a page keeps the place of one that is away. What nothing
  // here knows has the name it was kept with, and no icon while the extensions are still being read. A document has its own
  // name, and its page's icon.
  nameOf(id: string, kept?: string): PanelName {
    const { title, icon } = this.get(id) ?? this.away.get(instanceOf(id)?.kind ?? id) ?? { title: kept ?? inWords(id), icon: this.complete ? ('blocks' as const) : undefined }
    return { title: (extensionOf(id)?.key && kept) || title, icon }
  }

  // parts is what each extension has here, for the next start of the app (kept-extensions.ts).
  parts(): ExtensionParts[] {
    return [...this.extensions].map(([id, panels]) => ({ id, panels, app: this.app(id) ?? null }))
  }

  // clear takes out everything the extensions added.
  clear() {
    if (!this.extensions.size && !this.extensionCommands.length && !this.extensionLayouts.length && !this.extensionPieces.size && !this.complete) return
    this.extensions.clear()
    this.extensionApps = []
    this.extensionPieces = new Map()
    this.extensionCommands = []
    this.extensionLayouts = []
    this.away = new Map()
    this.complete = false
    this.changed()
  }

  // panels is every panel: the app's own first, in their order, then the extensions', by extension.
  panels = (): readonly PanelDef[] => this.all

  // get is the panel with this id, or undefined (an extension that is not installed). An instance is
  // its kind's panel under its own id.
  get(id: string): PanelDef | undefined {
    if (isPanelId(id)) return PANEL_BY_ID[id].instances ? undefined : PANEL_BY_ID[id]
    const ext = extensionOf(id)
    if (ext) {
      const page = this.extensions.get(ext.extension)?.find((p) => p.panel === ext.panel)
      return page && ext.key ? documentDef(page, id) : page
    }
    const instance = instanceOf(id)
    const kind = instance && isPanelId(instance.kind) ? PANEL_BY_ID[instance.kind] : undefined
    return kind?.instances ? { ...kind, id } : undefined
  }

  // known says whether a layout may hold a panel with this id: one of the app's, any extension's, or an
  // instance of a kind that has them.
  known(id: string): boolean {
    if (isPanelId(id)) return !PANEL_BY_ID[id].instances
    if (isExtensionPanelId(id)) return true
    const instance = instanceOf(id)
    return !!instance && isPanelId(instance.kind) && !!PANEL_BY_ID[instance.kind].instances
  }

  // component is the dock component that draws the panel: an instance's is its kind's.
  component(id: string): string {
    if (isPanelId(id)) return id
    const instance = instanceOf(id)
    if (instance && isPanelId(instance.kind)) return instance.kind
    return EXTENSION_COMPONENT
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private changed() {
    this.all = [...PANELS.filter((p) => !p.instances), ...[...this.extensions.keys()].sort().flatMap((key) => this.extensions.get(key) ?? [])]
    for (const listener of this.listeners) listener()
  }
}

// registry is the app's one panel registry.
export const registry = new PanelRegistry()

// scopeOf is what a tab that an extension has on such a page is about: one run, or one project. A document's tab is about
// its own project, and any other panel about the picked one.
export function scopeOf(id: string): Scope | undefined {
  const def = registry.get(id)
  return isExtensionPanel(def) && !def.instances ? def.scope : undefined
}

// usePanels is every panel, read again when an extension's panels change.
export function usePanels(): readonly PanelDef[] {
  return useSyncExternalStore(registry.subscribe, registry.panels)
}

// usePanel is one panel by id, read again when the extensions change; undefined while its extension is
// not installed.
export function usePanel(id: string): PanelDef | undefined {
  useSyncExternalStore(registry.subscribe, registry.panels)
  return registry.get(id)
}

// useComplete says whether what the extensions add is all in: until then a panel that is not here may come.
export function useComplete(): boolean {
  return useSyncExternalStore(registry.subscribe, () => registry.complete)
}

// useApps is every extension that is an app of its own, read again when the extensions change.
export function useApps(): readonly ExtensionApp[] {
  return useSyncExternalStore(registry.subscribe, registry.apps)
}

// usePieces is what the extensions add to a slot of the app's own panels.
export function usePieces(slot: SlotName): readonly Piece[] {
  return useSyncExternalStore(registry.subscribe, () => registry.pieces(slot))
}
