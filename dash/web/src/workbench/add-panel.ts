// What Add panel offers: the panels that are not on the page yet, under the part of the app each belongs to, the
// page's own part first and what the extensions bring next. What is typed is looked for in a panel's name, in what
// it says it shows and in its part.
import type { IconName } from '@/components/icons'
import { AREAS, pageOfPanel, regionOf, type AreaId, type Resolved } from './pages'
import { rank } from './palette-search'
import type { PanelDef } from './panels'
import { isExtensionPanel } from './registry'

export interface PanelGroup {
  value: string // its heading
  items: PanelDef[]
}

// The part of the panels no page holds.
const PART: Record<string, AreaId> = { 'needs-you': 'home', runs: 'runs', files: 'runs', chats: 'chats', settings: 'settings' }

const FROM_EXTENSIONS = 'From extensions'

// Part is what the list is grouped by: a part of the app, or what the extensions bring.
export type Part = AreaId | 'extension'

const partOf = (def: PanelDef): Part | null => (isExtensionPanel(def) ? 'extension' : (PART[def.id] ?? pageOfPanel(def.id)?.page.area ?? null))

// partShown is the part of the page shown: an extension's own page is among what the extensions bring.
export const partShown = (r: Resolved | null | undefined): Part | undefined => (r?.page.id === 'extensions/panel' ? 'extension' : r?.page.area)

// lands is where a panel goes, when that is not the main area.
export function lands(def: PanelDef): { icon: IconName; words: string } | null {
  const region = regionOf(def.role)
  if (region === 'detail') return { icon: 'dock-r', words: 'detail pane' }
  if (region === 'drawer') return { icon: 'dock-b', words: 'drawer' }
  return null
}

// panelGroups is the list for the page of a part of the app. In a workspace, which is of no part, the panels of a
// run come first: they are what most workspaces are made of.
export function panelGroups(defs: readonly PanelDef[], here: Part | undefined, query = ''): PanelGroup[] {
  const first = !here || here === 'workspaces' ? 'runs' : here
  const order = [...new Set([first, 'extension', ...AREAS.map((area) => area.id), null])]
  const groups = order.map((part) => {
    const value = part === 'extension' ? FROM_EXTENSIONS : (AREAS.find((area) => area.id === part)?.title ?? 'Others')
    const found = defs
      .filter((def) => partOf(def) === part)
      .flatMap((def) => {
        const name = isExtensionPanel(def) ? def.extensionName : ''
        const score = rank({ title: def.title, meta: def.summary, words: `${value} ${name}` }, query)
        return score === null ? [] : [{ def, score }]
      })
      .sort((a, b) => a.score - b.score)
    return { value, items: found.map(({ def }) => def), best: found[0]?.score ?? Infinity }
  })
  // Once something is typed, the part with the best match comes first.
  if (query.trim()) groups.sort((a, b) => a.best - b.best)
  return groups.filter((group) => group.items.length > 0).map(({ value, items }) => ({ value, items }))
}
