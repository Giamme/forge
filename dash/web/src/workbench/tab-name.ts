// dockview names a tab after its panel's title alone (aria-label). A tab that shows more than that, or
// something else, takes the words it shows as its name here.
import { useEffect, useRef } from 'react'
import type { DockviewPanelApi } from 'dockview-react'

// useTabName names the tab its ref stands in; null leaves dockview's name. dockview writes its own again when
// the panel's title changes, and on the new tab it makes for a panel that goes to another group.
export function useTabName<T extends HTMLElement>(words: string | null, api: Pick<DockviewPanelApi, 'title' | 'onDidGroupChange'>) {
  const inside = useRef<T>(null)
  const { title } = api
  useEffect(() => {
    if (words === null) return
    const name = () => inside.current?.closest('.dv-tab')?.setAttribute('aria-label', words)
    name()
    // The new tab is there once dockview is done with the move.
    const moved = api.onDidGroupChange(() => queueMicrotask(name))
    return () => moved.dispose()
  }, [words, title, api])
  return inside
}
