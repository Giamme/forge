// useNarrow says whether an element is narrower than width: a panel in a dock shows its short form. It
// gives a ref to put on the element, which may change (a panel's root while it loads, then its body).
import { useEffect, useState } from 'react'

export function useNarrow(width: number): [boolean, (element: HTMLElement | null) => void] {
  const [element, setElement] = useState<HTMLElement | null>(null)
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const size = entry.contentRect.width
      if (size > 0) setNarrow(size < width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [element, width])
  return [narrow, setElement]
}
