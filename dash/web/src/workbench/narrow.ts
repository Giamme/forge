// A narrow window (Z28, the Narrow board). Under 1,100 px the sidebar lays over the page instead of
// pushing it, starts closed, and closes after a choice; under 900 px the detail pane does the same. The
// area bar stays. Widths are window pixels at the default interface size (90%): the app's own CSS
// pixels times that zoom, so a larger interface size reaches them in a wider window, a smaller one in a
// narrower one. An unknown width (no layout, as in unit tests) counts as wide.
import { useSyncExternalStore } from 'react'
import { DEFAULT_UI_SCALE, zoomOf } from '@/theme/theme'

const AT_DEFAULT = zoomOf(DEFAULT_UI_SCALE)

export const SIDEBAR_OVER = 1100 // under it, the sidebar lays over the page
export const DETAIL_OVER = 900 // under it, the detail pane does

export class NarrowWindow {
  private width = 0
  private sidebarOpen = false
  private version = 0
  private listeners = new Set<() => void>()

  // measure follows el's width until the returned function is called.
  measure(el: HTMLElement): () => void {
    const take = () => this.setWidth(el.clientWidth * AT_DEFAULT)
    take()
    if (typeof ResizeObserver === 'undefined') return () => {}
    const observer = new ResizeObserver(take)
    observer.observe(el)
    return () => observer.disconnect()
  }

  setWidth(width: number) {
    const was = [this.sidebarOver(), this.detailOver()].join()
    this.width = width
    if (was === [this.sidebarOver(), this.detailOver()].join()) return
    this.sidebarOpen = false // a sidebar that lays over starts closed
    this.changed()
  }

  sidebarOver(): boolean {
    return this.width > 0 && this.width < SIDEBAR_OVER
  }

  detailOver(): boolean {
    return this.width > 0 && this.width < DETAIL_OVER
  }

  // The sidebar laid over the page: open or not. The pref that hides the sidebar of a wide window is
  // left as it is.
  isSidebarOpen(): boolean {
    return this.sidebarOpen
  }

  setSidebarOpen(open: boolean) {
    if (open === this.sidebarOpen) return
    this.sidebarOpen = open
    this.changed()
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getVersion = () => this.version

  private changed() {
    this.version++
    for (const listener of [...this.listeners]) listener()
  }
}

// narrowWindow is the app's one window.
export const narrowWindow = new NarrowWindow()

// useNarrow reads narrowWindow again when what it says changes.
export function useNarrow(): NarrowWindow {
  useSyncExternalStore(narrowWindow.subscribe, narrowWindow.getVersion)
  return narrowWindow
}
