// The tile under the choice that is on, in a row of tabs or a bank: it glides to the next one instead of jumping
// there. It stands behind the choices, as large as the one that is on, which it finds in the row by `on`, a selector;
// the row is `relative`, and so is each choice, to stand over it. It moves only when the choice changes: in a row laid
// out anew (another width, other words) it is where it belongs at once.
import { useLayoutEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

export function Glide({ on, className }: { on: string; className?: string }) {
  const tile = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = tile.current
    const row = el?.parentElement
    if (!el || !row) return
    let was: Element | null = null
    const place = () => {
      const now = row.querySelector<HTMLElement>(on)
      el.hidden = !now
      if (now) {
        el.style.transitionProperty = was && was !== now ? '' : 'none'
        el.style.width = `${now.offsetWidth}px`
        el.style.height = `${now.offsetHeight}px`
        el.style.translate = `${now.offsetLeft}px ${now.offsetTop}px`
      }
      was = now
    }
    place()
    const changes = new MutationObserver(place)
    changes.observe(row, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-selected', 'data-pressed', 'data-active'] })
    const sizes = new ResizeObserver(place)
    sizes.observe(row)
    return () => {
      changes.disconnect()
      sizes.disconnect()
    }
  }, [on])
  return (
    <span
      ref={tile}
      aria-hidden="true"
      data-slot="glide"
      className={cn('pointer-events-none absolute top-0 left-0 rounded-small transition-[translate,width,height] duration-(--fd-motion-slow) ease-out', className)}
    />
  )
}
