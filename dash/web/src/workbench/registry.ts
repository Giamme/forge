// The panel registry: the app's own panels (PANELS, typed and fixed) and the panels extensions add,
// in one list that the sidebar, the palette, the pages, saved workspaces and the workbench read. An
// extension panel's id is `ext.<extension>.<panel>`; its dock component is the one 'extension'
// component, which finds its panel here by id, so a saved layout keeps an extension panel even while
// its extension is not installed (the panel says so).
import { useSyncExternalStore } from 'react'
import type { ExtensionCommand, ExtensionLayout } from '@/lib/extension-contributions'
import { isPanelId, PANEL_BY_ID, PANELS, type PanelDef } from './panels'

// EXTENSION_COMPONENT is the dock component of every extension panel.
export const EXTENSION_COMPONENT = 'extension'

const EXT_ID = /^ext\.([a-z][a-z0-9-]{1,31})\.([a-z][a-z0-9-]{0,31})$/

// ExtensionPanelDef is a panel an extension adds: a PanelDef whose body the extension's frame draws.
export interface ExtensionPanelDef extends PanelDef {
  extension: string // the extension's id
  panel: string // the panel's id inside the extension
  src?: string // its page's address under the extension's frame key (/ext/<id>/<key>/<page>), while it is on
  extensionName?: string // the extension's name, for the frame's title
  extensionKey?: string // the extension's key (where it was found): whose frame a bridge serves
  rail?: boolean // the manifest's panels[].rail: listed under its extension in the Extensions sidebar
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

// isExtensionPanelId says whether id names an extension's panel, installed or not.
export function isExtensionPanelId(id: string): boolean {
  return EXT_ID.test(id)
}

// extensionOf is the extension and panel an extension panel's id names, or null.
export function extensionOf(id: string): { extension: string; panel: string } | null {
  const match = EXT_ID.exec(id)
  return match ? { extension: match[1], panel: match[2] } : null
}

class PanelRegistry {
  private extensions = new Map<string, ExtensionPanelDef[]>()
  private all: readonly PanelDef[] = PANELS
  private listeners = new Set<() => void>()
  // What the extensions that are on add besides panels (lib/extension-contributions.ts).
  private extensionCommands: readonly ExtensionCommand[] = []
  private extensionLayouts: readonly ExtensionLayout[] = []

  setCommands(commands: readonly ExtensionCommand[]) {
    if (JSON.stringify(commands) === JSON.stringify(this.extensionCommands)) return
    this.extensionCommands = commands
    this.changed()
  }

  setLayouts(layouts: readonly ExtensionLayout[]) {
    if (JSON.stringify(layouts) === JSON.stringify(this.extensionLayouts)) return
    this.extensionLayouts = layouts
    this.changed()
  }

  // commands are the extensions' palette commands; layouts their layouts for the bank.
  commands = (): readonly ExtensionCommand[] => this.extensionCommands
  layouts = (): readonly ExtensionLayout[] => this.extensionLayouts
  layout(id: string): ExtensionLayout | undefined {
    return this.extensionLayouts.find((l) => l.id === id)
  }

  // setExtension puts an extension's panels in the registry, in place of the ones it had; an empty
  // list takes them out. A panel whose id is not of an extension's shape is left out.
  setExtension(extension: string, panels: Omit<ExtensionPanelDef, 'extension' | 'id'>[]) {
    const defs = panels
      .map((p) => ({ ...p, extension, id: extensionPanelId(extension, p.panel) }))
      .filter((p) => isExtensionPanelId(p.id))
    if (defs.length) this.extensions.set(extension, defs)
    else if (!this.extensions.delete(extension)) return
    this.changed()
  }

  // clear takes every extension's panels, commands and layouts out.
  clear() {
    if (!this.extensions.size && !this.extensionCommands.length && !this.extensionLayouts.length) return
    this.extensions.clear()
    this.extensionCommands = []
    this.extensionLayouts = []
    this.changed()
  }

  // panels is every panel: the app's own first, in their order, then the extensions', by extension.
  panels = (): readonly PanelDef[] => this.all

  // get is the panel with this id, or undefined (an extension that is not installed).
  get(id: string): PanelDef | undefined {
    if (isPanelId(id)) return PANEL_BY_ID[id]
    const ext = extensionOf(id)
    return ext ? this.extensions.get(ext.extension)?.find((p) => p.id === id) : undefined
  }

  // known says whether a layout may hold a panel with this id: one of the app's, or any extension's.
  known(id: string): boolean {
    return isPanelId(id) || isExtensionPanelId(id)
  }

  // component is the dock component that draws the panel.
  component(id: string): string {
    return isPanelId(id) ? id : EXTENSION_COMPONENT
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private changed() {
    this.all = [...PANELS, ...[...this.extensions.keys()].sort().flatMap((key) => this.extensions.get(key) ?? [])]
    for (const listener of this.listeners) listener()
  }
}

// registry is the app's one panel registry.
export const registry = new PanelRegistry()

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
