// Where a panel that is dragged over the page would land, in words on the landing zone: "Changes, right of Tasks". A
// zone that would change nothing does not show. The words go to dock.css, which draws them, as a variable of the page.
import type { DockviewApi, DockviewWillShowOverlayLocationEvent } from 'dockview-react'
import { namesOf } from '@/lib/terminal-names'
import { draggedTab } from './tab-drag'
import { draggedSession, tileId } from './tiles'

export type Zone = Pick<DockviewWillShowOverlayLocationEvent, 'kind' | 'position' | 'group' | 'nativeEvent' | 'getData' | 'preventDefault'>

const SIDES = { left: 'left of', right: 'right of', top: 'above', bottom: 'below' }
const HALVES = { left: 'on the left', right: 'on the right', top: 'on top', bottom: 'at the bottom' }
const EDGES = { left: 'along the left side', right: 'along the right side', top: 'along the top', bottom: 'along the bottom' }
const DOCKS = { left: 'in the left dock', right: 'in the detail pane', top: 'in the top dock', bottom: 'in the drawer' }

// showLanding gives the zone dockview is about to draw its words, or has it not show. titleOf is what a panel's tab says.
export function showLanding(api: DockviewApi, zone: Zone, titleOf: (panel: string) => string) {
  // With one panel on the page, a side of the page is a side of that panel: the panel's own zone shows.
  if (zone.kind === 'edge' && api.groups.filter((group) => group.api.location.type === 'grid' && group.api.isVisible).length === 1) return zone.preventDefault()
  const what = zone.kind === 'content' || zone.kind === 'edge' ? carried(api, zone, titleOf) : null
  if (what && zone.position === 'center' && what.from === zone.group?.id) return zone.preventDefault()
  const at = zone.nativeEvent.target instanceof Node ? zone.nativeEvent.target.ownerDocument : null
  const page = (at ?? document).documentElement
  page.style.setProperty('--landing', what ? JSON.stringify(`${what.title}, ${where(zone, what, titleOf)}`) : 'none')
}

type Carried = { title: string; panel?: string; from?: string }

// carried is what the pointer holds: a tab or a whole panel of the dock, a tab of the page's header, or a terminal of
// the sidebar; and the group it is in now, unless the whole group moves.
function carried(api: DockviewApi, zone: Zone, titleOf: (panel: string) => string): Carried | null {
  const data = zone.getData()
  if (data?.panelId) return { title: titleOf(data.panelId), panel: data.panelId, from: data.groupId }
  if (data) {
    const panels = api.getGroup(data.groupId)?.panels ?? []
    return { title: panels.length === 1 ? titleOf(panels[0].id) : `${panels.length} panels` }
  }
  const tab = draggedTab()
  if (tab) return { title: titleOf(tab), panel: tab, from: api.getPanel(tab)?.group.id }
  const session = draggedSession()
  if (!session) return null
  const tile = tileId(session.id)
  return { title: namesOf(session).name, panel: tile, from: api.getPanel(tile)?.group.id }
}

function where({ kind, group, position }: Zone, what: Carried, titleOf: (panel: string) => string): string {
  if (kind === 'edge' && position !== 'center') return EDGES[position]
  const at = group?.api.location
  if (position === 'center' && at?.type === 'edge') return DOCKS[at.position]
  const there = group?.activePanel?.id
  if (!there) return 'here'
  if (position === 'center') return `as a tab with ${titleOf(there)}`
  return there === what.panel ? HALVES[position] : `${SIDES[position]} ${titleOf(there)}`
}
