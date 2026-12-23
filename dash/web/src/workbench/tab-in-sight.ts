// The tab in front of a strip that is too narrow for all its tabs stays in sight. dockview scrolls to it when it comes
// to the front, but the strip changes its width afterwards: the head's keys come and go, a tile is split.
import { useEffect, type RefObject } from 'react'
import type { DockviewPanelApi } from 'dockview-react'

// bringIntoStrip scrolls a strip of tabs just far enough to show one of them whole, or its start when it is wider; beside
// says how much of what lies on either side of it shows too.
export function bringIntoStrip(strip: HTMLElement, tab: HTMLElement, beside = 0) {
  const start = Math.max(tab.offsetLeft - beside, 0)
  const end = tab.offsetLeft + tab.offsetWidth + beside
  if (end > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = end - strip.clientWidth
  if (start < strip.scrollLeft) strip.scrollLeft = start
}

export function useFrontTabInSight(inside: RefObject<HTMLElement | null>, api: Pick<DockviewPanelApi, 'isVisible' | 'onDidVisibilityChange' | 'onDidGroupChange'>) {
  useEffect(() => {
    let watched: Element | undefined
    const show = () => {
      const tab = inside.current?.closest<HTMLElement>('.dv-tab')
      const strip = tab?.parentElement
      if (!tab || !strip) return
      if (strip !== watched) {
        // A panel that goes to another group has a new tab there.
        if (watched) observer.unobserve(watched)
        watched = strip
        observer.observe(strip)
      }
      if (api.isVisible) bringIntoStrip(strip, tab)
    }
    const observer = new ResizeObserver(show)
    show()
    const subscriptions = [api.onDidVisibilityChange(show), api.onDidGroupChange(() => queueMicrotask(show))]
    return () => {
      observer.disconnect()
      subscriptions.forEach((s) => s.dispose())
    }
  }, [inside, api])
}
