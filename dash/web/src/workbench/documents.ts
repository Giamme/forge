// A document in a tab of its own: an extension's page opened for one thing of a project's, such as a board, a drawing or a
// model, beside the others that are open (ui.open with a document). It is an instance of the page's panel,
// ext.<extension>.<panel>:<key>, and the layout keeps with it what it is about. It stays about its own project, whichever
// one is picked.
import type { DockviewApi } from 'dockview-react'
import { sameFolder } from '@/lib/projects'
import { extensionOf, instanceId, instanceOf } from './registry'

// Document is what a tab is about.
export interface Document {
  document: string // what the extension calls it, most often its path in the project
  project: string // the root folder of its project, or '' where there is none
}

export const MOST_DOCUMENTS = 12 // open at once, of one page: each is a page of its own that the browser holds
export const MAX_DOCUMENT = 1024 // characters of what the extension calls one

interface Panel {
  id: string
  params?: Record<string, unknown>
}

// documentOf is what a panel is about; null for one that is no document's.
export function documentOf(panel: Panel | undefined): Document | null {
  const { document, project } = panel?.params ?? {}
  if (!panel || extensionOf(panel.id)?.key === undefined || typeof document !== 'string' || !document) return null
  return { document, project: typeof project === 'string' ? project : '' }
}

// documentsOf are the panels of the documents that are open in a page of an extension.
export const documentsOf = (api: DockviewApi, page: string) => api.panels.filter((panel) => instanceOf(panel.id)?.kind === page && documentOf(panel))

// panelOf is the panel that a document is open in. A page tells when it shows another one (panel.set), so its panel's
// parameters say which, not its id.
export const panelOf = (api: DockviewApi, page: string, { document, project }: Document) =>
  documentsOf(api, page).find((panel) => {
    const of = documentOf(panel)
    return of?.document === document && (of.project === project || sameFolder(of.project, project))
  })

// frameName is what a panel's frame goes by among those of its extension: the page's name, and with it the key of the
// document that it is open for.
export function frameName(id: string): string | undefined {
  const at = extensionOf(id)
  return at?.key === undefined ? at?.panel : `${at.panel}:${at.key}`
}

// documentKey is a key for the panel of a document that opens: always the same for the same one, so that it comes back
// where it was, unless a panel that shows something else by now still has that key.
export function documentKey(api: DockviewApi, page: string, { document, project }: Document): string {
  const key = hashOf(`${project}\n${document}`)
  for (let n = 1; ; n++) {
    const next = n === 1 ? key : `${key}-${n}`
    if (!api.getPanel(instanceId(page, next))) return next
  }
}

// hashOf is 64 bits of a text in hex (FNV-1a). It tells names apart, and keeps nothing secret.
function hashOf(text: string): string {
  let hash = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(text)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  return hash.toString(16).padStart(16, '0')
}
