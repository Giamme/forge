// What the extensions that are on have in the frame, as this window last showed it: their panels and their apps by name,
// icon and place. The app reads its extensions a moment after its first page is there. Until then the bar, the page of an
// extension and the tabs it adds stand as they were, and nothing moves once the extensions are read. Nothing of an
// extension runs from here: its pages open when the app has read that it is on.
import { extensionsOff } from '@/lib/extensions-off'
import { ROLES, type Role } from './panels'
import { registry, type ExtensionApp, type ExtensionParts } from './registry'

const KEY = 'forge-dash-extensions'

const isText = (value: unknown): value is string => typeof value === 'string'
const areTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)
const fields = (value: unknown) => (value ?? {}) as Record<string, unknown>

// Another version of the app may have kept it: what does not have today's shape is left out.
function isPanel(value: unknown): boolean {
  const { panel, title, summary, icon, role, scope } = fields(value)
  return [panel, title, summary, icon].every(isText) && ROLES.includes(role as Role) && (scope === undefined || scope === 'project' || scope === 'run')
}

function isApp(value: unknown): value is ExtensionApp {
  const { extension, key, name, title, icon, open, tabs, detail, drawer, detailOpen, tile } = fields(value)
  return [extension, key, name, title, icon, open].every(isText) && [tabs, detail, drawer].every(areTexts) && [detailOpen, tile].every((said) => typeof said === 'boolean')
}

function isParts(value: unknown): value is ExtensionParts {
  const { id, panels, app } = fields(value)
  return isText(id) && Array.isArray(panels) && panels.every(isPanel) && (app === null || isApp(app))
}

// keptExtensions is what was kept, or nothing. A window whose extensions are turned off has none of them, and leaves what
// is kept as it is for the next one.
export function keptExtensions(): ExtensionParts[] {
  if (extensionsOff()) return []
  try {
    const kept = JSON.parse(window.localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(kept) ? kept.filter(isParts) : []
  } catch {
    return []
  }
}

// keepExtensions keeps what the registry has now, without what a page needs to run.
export function keepExtensions() {
  if (extensionsOff()) return
  const plain = ({ panel, title, summary, icon, role, scope, rail, closable, needsRun, minHeight, extensionName }: ExtensionParts['panels'][number]) => {
    return { panel, title, summary, icon, role, scope, rail, closable, needsRun, minHeight, extensionName }
  }
  try {
    const text = JSON.stringify(registry.parts().map(({ id, panels, app }) => ({ id, panels: panels.map(plain), app })))
    if (window.localStorage.getItem(KEY) !== text) window.localStorage.setItem(KEY, text)
  } catch {
    // No storage: the next start shows them once they are read.
  }
}
