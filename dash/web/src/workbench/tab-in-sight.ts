// The tab in front of a group that is too narrow for all its tabs stays in sight. dockview scrolls to it when it comes
// to the front, but the widths change afterwards: the head's keys come and go, a tile is split, a name grows, its
// letters are read later than the name.
import { useEffect, type RefObject } from 'react'
import type { DockviewPanelApi } from 'dockview-react'
import { tendRow, type TabRow } from '@/components/tab-row'

// The rows of tabs that are seen to, each by the tabs in it.
const rows = new WeakMap<HTMLElement, { row: TabRow; tabs: number }>()

function join(strip: HTMLElement, tab: HTMLElement) {
  const own = rows.get(strip) ?? { row: tendRow(strip, () => strip.querySelector<HTMLElement>(':scope > .dv-active-tab')), tabs: 0 }
  rows.set(strip, own)
  own.tabs++
  own.row.watch(tab)
  return {
    strip,
    tab,
    show: own.row.show,
    leave() {
      own.row.unwatch(tab)
      if (--own.tabs) return own.row.look()
      own.row.stop()
      rows.delete(strip)
    },
  }
}

export function useFrontTabInSight(inside: RefObject<HTMLElement | null>, api: Pick<DockviewPanelApi, 'isVisible' | 'onDidVisibilityChange' | 'onDidGroupChange'>) {
  useEffect(() => {
    let place: ReturnType<typeof join> | undefined
    const show = () => {
      const tab = inside.current?.closest<HTMLElement>('.dv-tab')
      const strip = tab?.parentElement
      if (!tab || !strip) return
      if (place?.strip !== strip || place.tab !== tab) {
        // A panel that goes to another group has a new tab there.
        place?.leave()
        place = join(strip, tab)
      }
      if (api.isVisible) place.show()
    }
    show()
    const subscriptions = [api.onDidVisibilityChange(show), api.onDidGroupChange(() => queueMicrotask(show))]
    return () => {
      place?.leave()
      subscriptions.forEach((s) => s.dispose())
    }
  }, [inside, api])
}
