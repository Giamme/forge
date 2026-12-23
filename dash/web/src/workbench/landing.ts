// Where a panel that is dragged over the page would land: on which side of the panel under the pointer, and what comes
// of it, in words on the landing zone: "Changes, right of Tasks". A zone that would change nothing does not show. The
// words and the zone's place go to dock.css, which draws it, as variables of the page.
//
// dockview reads the pointer and the places of the panels in the window's pixels, but their sizes in the desk's, which
// the interface size makes smaller or larger (theme.ts). So at 90% the right side of a panel was half as wide to hit as
// its left, the page's own right edge was out of reach, and the zone showed beside the panel it was for; at 125% the
// page's edge took what was meant for the panels near it. Here everything is read in the desk's pixels.
import type { DockviewApi, DockviewWillShowOverlayLocationEvent, PositionResolver } from 'dockview-react'
import { zoomNow } from '../theme/theme'
import { draggedTab } from './tab-drag'
import { draggedSession, tileId } from './tiles'

export type Zone = Pick<DockviewWillShowOverlayLocationEvent, 'kind' | 'position' | 'group' | 'nativeEvent' | 'getData' | 'preventDefault'>

type Position = Zone['position']

// How far a side reaches in: a fifth of a panel, and 10 pixels at the edge of the whole page. Both as dockview has them.
const OF_A_PANEL = 0.2
const OF_THE_PAGE = 10

const SIDES = { left: 'left of', right: 'right of', top: 'above', bottom: 'below' }
const HALVES = { left: 'on the left', right: 'on the right', top: 'on top', bottom: 'at the bottom' }
const EDGES = { left: 'along the left side', right: 'along the right side', top: 'along the top', bottom: 'along the bottom' }
const DOCKS = { left: 'in the left dock', right: 'in the detail pane', top: 'in the top dock', bottom: 'in the drawer' }

// landingSides says which side of a panel, or of the whole page, the pointer is on. With one panel on the page, a side of
// the page is a side of that panel.
export const landingSides: PositionResolver = {
  resolve({ x, y, width, height, zones, event }) {
    const zoom = zoomNow()
    const page = event.currentTarget instanceof Element && !event.currentTarget.closest('.dv-groupview') ? event.currentTarget : null
    if (page && page.querySelectorAll('.dv-groupview').length === 1) return null
    const across = page ? OF_THE_PAGE : width * OF_A_PANEL
    const down = page ? OF_THE_PAGE : height * OF_A_PANEL
    const reached: [Position, boolean][] = [
      ['left', x / zoom < across],
      ['right', x / zoom > width - across],
      ['top', y / zoom < down],
      ['bottom', y / zoom > height - down],
      ['center', true],
    ]
    const side = reached.find(([position, there]) => there && zones.has(position))
    return side ? { position: side[0] } : null
  },
}

// showLanding readies the zone dockview is about to draw: its words and its place, or that it does not show. titleOf is
// what a panel's tab says.
export function showLanding(api: DockviewApi, zone: Zone, titleOf: (panel: string) => string) {
  const what = zone.kind === 'content' || zone.kind === 'edge' ? carried(api, zone, titleOf) : null
  if (what && zone.position === 'center' && what.from === zone.group?.id) return zone.preventDefault()
  const words = what && `${what.title}, ${where(zone, what, titleOf)}`
  const target = zone.nativeEvent.target instanceof Element ? zone.nativeEvent.target : null
  const over = zone.kind === 'content' ? zone.group?.element : target?.closest(OUTLINES[zone.kind])
  const page = (over ?? target ?? document.body).ownerDocument.documentElement
  page.style.setProperty('--landing', words ? JSON.stringify(words) : 'none')
  page.style.setProperty('--landing-off', over ? offset(over) : '0 0')
}

// What dockview draws the other zones over: a tab, the rest of a row of tabs, the whole page between its docks.
const OUTLINES = { tab: '.dv-tab', header_space: '.dv-void-container', edge: '.dv-dockview' }

// offset is how far beside its panel dockview draws the zone. It writes the panel's distance from the dock's corner in
// the window's pixels where the desk's are read.
function offset(over: Element): string {
  const at = over.getBoundingClientRect()
  const dock = over.closest('.dv-shell')?.getBoundingClientRect() ?? { left: 0, top: 0 }
  const off = 1 / zoomNow() - 1
  return `${((at.left - dock.left) * off).toFixed(2)}px ${((at.top - dock.top) * off).toFixed(2)}px`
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
  return { title: session.title, panel: tile, from: api.getPanel(tile)?.group.id }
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
