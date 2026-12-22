// dockview names a tab after its panel's title alone (aria-label). A tab that shows more than that, or
// something else, takes the words it shows as its name here.
import { useEffect, useRef } from 'react'

// useTabName names the tab its ref stands in; null leaves dockview's name. title is dockview's own: when that
// changes, dockview writes its name over this one.
export function useTabName<T extends HTMLElement>(words: string | null, title: string | undefined) {
  const inside = useRef<T>(null)
  useEffect(() => {
    if (words !== null) inside.current?.closest('.dv-tab')?.setAttribute('aria-label', words)
  }, [words, title])
  return inside
}
