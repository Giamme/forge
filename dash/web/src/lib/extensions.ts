// The extensions (internal/extensions): what the app found in its extensions folder, built in, in a
// folder being written and in the picked project, each with its state, problems and, while it is on,
// the address its pages are served under. The "extensions" topic carries the list; its panels go into
// the panel registry (workbench/registry.ts) while the extension is on, and out when it is not.
import { useEffect } from 'react'
import { ICON_NAMES, type IconName } from '@/components/icon-paths'
import { useTopic } from './live'
import { registry, type ExtensionPanelDef } from '@/workbench/registry'
import type { Home } from '@/workbench/panels'

export type ExtensionState = 'on' | 'off' | 'consent' | 'changed' | 'problems'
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
}

export interface ManifestPanel {
  id: string
  title: string
  summary?: string
  page: string
  icon?: string
  home?: Home
  rail?: boolean
  min_height?: number
}

export interface Manifest {
  forge_dash_extension: number
  id: string
  name: string
  about?: string
  version?: string
  panels?: ManifestPanel[]
  permissions?: Record<string, unknown>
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
  hash: string
  files_changed?: boolean
  asks?: unknown
  digest?: string
  allowed?: unknown
  manifest?: Manifest
  problems: ExtensionProblem[]
  frame?: string // /ext/<id>/<key>/ while it is on
  settings?: Record<string, unknown> // its settings in effect, while it is on
  runtime?: ExtensionProblem[] // the calls the broker refused, newest first
}

export interface ExtensionList {
  dir: string
  project?: string
  extensions: Extension[]
}

const ICONS = new Set<string>(ICON_NAMES)

// panelsOf is an extension's panels as the registry takes them: none unless it is on.
export function panelsOf(e: Extension): Omit<ExtensionPanelDef, 'extension' | 'id'>[] {
  if (e.state !== 'on' || !e.frame || !e.manifest) return []
  return (e.manifest.panels ?? []).map((p) => ({
    panel: p.id,
    title: p.title,
    summary: p.summary ?? '',
    icon: (p.icon && ICONS.has(p.icon) ? p.icon : 'blocks') as IconName,
    home: p.home ?? 'center',
    rail: !!p.rail,
    closable: false,
    needsRun: false,
    minHeight: p.min_height,
    src: e.frame + p.page,
    extensionName: e.name,
    extensionKey: e.key,
  }))
}

// shown are the extensions whose panels syncPanels put in the registry.
const shown = new Set<string>()

// syncPanels puts the panels of the extensions that are on in the registry, and takes out the rest.
export function syncPanels(list: readonly Extension[]) {
  const now = new Set<string>()
  for (const e of list) {
    const panels = panelsOf(e)
    if (!panels.length || now.has(e.id)) continue
    now.add(e.id)
    registry.setExtension(e.id, panels)
  }
  for (const id of shown) if (!now.has(id)) registry.setExtension(id, [])
  shown.clear()
  for (const id of now) shown.add(id)
}

// useExtensions is the list the "extensions" topic carries; undefined until it arrives.
export function useExtensions(): ExtensionList | undefined {
  return useTopic<ExtensionList>('extensions')
}

// useExtensionPanels keeps the registry's extension panels in step with the list.
export function useExtensionPanels() {
  const list = useExtensions()
  useEffect(() => {
    if (list) syncPanels(list.extensions ?? [])
  }, [list])
}
