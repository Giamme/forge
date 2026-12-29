// Where a dragged panel would land. dockview takes the pointer's place over a group or over the page in the window's
// pixels, and their size in the desk's, which the interface size (a zoom) makes others. So a landing zone stood beside
// what it named, the right and lower parts of a panel took a drop for the middle, and below 100% the page's right and
// lower edges could not be reached. What dockview measures says its size in the window's pixels too; the zone itself
// is drawn in them (dock.css).
import type { DockviewApi } from 'dockview-react'

function sizeAsSeen(element: Element | null | undefined) {
  if (!element) return
  const size = (side: 'width' | 'height') => ({ configurable: true, get: () => Math.round(element.getBoundingClientRect()[side]) })
  Object.defineProperties(element, { offsetWidth: size('width'), offsetHeight: size('height') })
}

export function dropZonesAsSeen(api: DockviewApi, root: Element | null) {
  sizeAsSeen(root?.querySelector('.dv-dockview')?.parentElement)
  for (const { element } of api.groups) sizeAsSeen(element)
  api.onDidAddGroup(({ element }) => sizeAsSeen(element))
}
