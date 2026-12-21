// The detail pane of a window under 900 px (Z28): it lays over the main area instead of taking its
// room. dockview's own way to do that (auto-hide edge groups) is a paid module, so the workbench is laid
// out wider by the pane's width, and dock.css slides the pane back over the main area's right edge: the
// main area keeps the whole window. The pane starts closed on each page, and closes after a choice: on
// Esc in it, or a click beside it. A pane this closed opens again once the window is wide.
import { useEffect, type CSSProperties, type RefObject } from 'react'
import { REGION_SIZE } from './pages'
import { narrowWindow } from './narrow'
import type { WorkbenchStore } from './store'

// Pages whose pane the narrow window closed, by their arrangement's key.
const closedHere = new Set<string>()

// detailOver says how the workbench is laid out: over (with the pane's width) or not.
export function detailOver(store: WorkbenchStore): { over: false } | { over: true; style: CSSProperties } {
  if (!narrowWindow.detailOver() || !store.dockVisible('right')) return { over: false }
  const width = Math.round(store.api?.getEdgeGroup('right')?.width || REGION_SIZE.detail)
  return { over: true, style: { '--fd-detail-over': `${width}px` } as CSSProperties }
}

// useDetailOver closes and reopens the pane as the window and the page change, and closes it on a
// choice beside it.
export function useDetailOver(store: WorkbenchStore, root: RefObject<HTMLElement | null>) {
  const narrow = narrowWindow.detailOver()
  const key = store.key
  useEffect(() => {
    if (!key) return
    const shown = store.dockVisible('right')
    if (narrow && shown && !closedHere.has(key)) {
      closedHere.add(key)
      store.toggleRegion('detail')
    } else if (!narrow && closedHere.has(key)) {
      closedHere.delete(key)
      if (!shown && store.api?.getEdgeGroup('right')) store.toggleRegion('detail')
    }
  }, [store, narrow, key])

  useEffect(() => {
    const el = root.current
    if (!el || !narrow) return
    const shown = () => store.dockVisible('right')
    const down = (event: PointerEvent) => {
      if (shown() && !inPane(el, event.target)) store.toggleRegion('detail')
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !shown() || !inPane(el, event.target)) return
      event.preventDefault()
      store.toggleRegion('detail')
    }
    el.addEventListener('pointerdown', down, true)
    el.addEventListener('keydown', key)
    return () => {
      el.removeEventListener('pointerdown', down, true)
      el.removeEventListener('keydown', key)
    }
  }, [store, root, narrow])
}

// PANE finds the detail pane's view: the outer row's view that holds an edge group (the drawer's edge
// group sits in the middle column, and there is no left one).
export const PANE = '.dv-shell > .dv-split-view-container > .dv-view-container > .dv-view:has(> .dv-edge-group)'

function inPane(root: HTMLElement, target: EventTarget | null): boolean {
  return target instanceof Node && [...root.querySelectorAll(PANE)].some((view) => view.contains(target))
}
