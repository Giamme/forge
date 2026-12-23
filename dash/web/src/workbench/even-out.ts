// The gap between two panels evens them out at a double click: the row, or the column, that it is in. At the edge of a
// dock the dock has its usual size again.
import type { DockviewApi, DockviewGroupPanel } from 'dockview-react'
import { REGION_SIDE, REGION_SIZE } from './pages'

const viewsIn = (split: Element) => [...split.querySelectorAll<HTMLElement>(':scope > .dv-view-container > .dv-view')]

// evenOut takes the gap: dockview's sash. The page's drawer has a usual height of its own, where it says one.
export function evenOut(api: DockviewApi, sash: Element, drawer: number = REGION_SIZE.drawer) {
  const split = sash.closest<HTMLElement>('.dv-split-view-container')
  if (!split) return
  const along = split.classList.contains('dv-horizontal') ? 'width' : 'height'
  if (!split.closest('.dv-grid-view')) {
    const at = [...(sash.parentElement?.children ?? [])].indexOf(sash)
    const beside = viewsIn(split).slice(at, at + 2)
    for (const region of ['detail', 'drawer'] as const) {
      const dock = api.getEdgeGroup(REGION_SIDE[region])
      const group = dock && (api.getGroup(dock.id) as DockviewGroupPanel | undefined)
      if (group && beside.some((view) => view.contains(group.element) && !view.querySelector('.dv-grid-view'))) group.api.setSize({ [along]: region === 'drawer' ? drawer : REGION_SIZE.detail })
    }
    return
  }
  const views = viewsIn(split).filter((view) => view.classList.contains('visible'))
  const size = views.reduce((sum, view) => sum + (along === 'width' ? view.offsetWidth : view.offsetHeight), 0) / views.length
  // dockview takes a size from a panel: the one that a view is, or one of the row or column that it holds.
  for (const view of views) {
    const panel = api.groups.find(({ element }) => {
      const own = element.closest('.dv-view')
      return own === view || own?.parentElement?.closest('.dv-view') === view
    })
    panel?.api.setSize({ [along]: size })
  }
}
