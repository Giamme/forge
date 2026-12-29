// The strip of a run is as high as what comes next on that run. The app opens at the page one left, and there the strip
// has the height it had until it has been read: what stands under it is at its place from the first moment. The browser
// keeps it, one strip only, since it is true for one window.
import { useCallback, useMemo, type RefCallback } from 'react'

const KEY = 'forge-dash-strip'

function read(name: string): number | undefined {
  try {
    const kept = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as { name?: unknown; height?: unknown; width?: unknown } | null
    // In a window of another width its lines break elsewhere.
    return kept?.name === name && kept.width === window.innerWidth && typeof kept.height === 'number' ? kept.height : undefined
  } catch {
    return undefined
  }
}

function write(name: string, height: number) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ name, height, width: window.innerWidth }))
  } catch {
    // No storage: the next start guesses the height.
  }
}

// useKeptHeight is the height, in px, that the element of this name had when the window last showed it, and the ref that
// keeps it.
export function useKeptHeight(name: string): [number | undefined, RefCallback<HTMLElement>] {
  const kept = useMemo(() => read(name), [name])
  const keep = useCallback(
    (element: HTMLElement | null) => {
      if (!element) return
      const watch = new ResizeObserver(([entry]) => {
        const height = entry.borderBoxSize?.[0]?.blockSize
        if (height) write(name, height)
      })
      watch.observe(element)
      return () => watch.disconnect()
    },
    [name],
  )
  return [kept, keep]
}
