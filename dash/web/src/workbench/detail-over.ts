// The detail pane of a window under 900 px (Z28): it lays over the main area instead of taking its
// room. dockview's own way to do that (auto-hide edge groups) is a paid module, so the workbench is laid
// out wider by the pane's width, and dock.css slides the pane back over the main area's right edge: the
// main area keeps the whole window. The pane starts closed on each page (the store's fitPane, which puts it
// back once the window is wide), and closes after a choice: on Esc in it, or a click beside it.
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type RefObject } from 'react'
import { REGION_SIZE } from './pages'
import { narrowWindow } from './narrow'
import type { WorkbenchStore } from './store'

// detailOver says how the workbench is laid out: over (with the pane's width) or not.
type Laid = { over: false } | { over: true; style: CSSProperties }
function detailOver(store: WorkbenchStore): Laid {
  if (!narrowWindow.detailOver() || !store.dockVisible('right')) return { over: false }
  const width = Math.round(store.api?.getEdgeGroup('right')?.width || REGION_SIZE.detail)
  return { over: true, style: { '--fd-detail-over': `${width}px` } as CSSProperties }
}

// roomIn is what an element has for what stands in it, across and down.
function roomIn(el: Element): [number, number] {
  const { paddingLeft, paddingRight, paddingTop, paddingBottom } = getComputedStyle(el)
  const less = (...all: string[]) => all.reduce((sum, one) => sum - (parseFloat(one) || 0), 0)
  return [Math.round(el.clientWidth + less(paddingLeft, paddingRight)), Math.round(el.clientHeight + less(paddingTop, paddingBottom))]
}

// useDetailOver says how the workbench is laid out, and closes the pane that lays over the page on a choice beside it.
export function useDetailOver(store: WorkbenchStore, root: RefObject<HTMLElement | null>): Laid {
  const laid = detailOver(store)
  // The dock takes the pane's room before anything is drawn. A frame later, the page would show once at a width that is not
  // its own: its words jumped, and it was no longer where one had scrolled to.
  const how = JSON.stringify(laid)
  const was = useRef(how)
  useLayoutEffect(() => {
    if (was.current === how) return
    was.current = how
    const dock = root.current?.querySelector('.dv-shell')
    const [width, height] = dock ? roomIn(dock) : []
    if (width && height) store.resize(width, height)
  }, [store, root, how])

  const narrow = narrowWindow.detailOver()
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
  return laid
}

// PANE finds the detail pane's view: the outer row's view that holds an edge group (the drawer's edge
// group sits in the middle column, and there is no left one).
export const PANE = '.dv-shell > .dv-split-view-container > .dv-view-container > .dv-view:has(> .dv-edge-group)'

function inPane(root: HTMLElement, target: EventTarget | null): boolean {
  return target instanceof Node && [...root.querySelectorAll(PANE)].some((view) => view.contains(target))
}
