// A row of tabs that may hold more of them than it has room for: it scrolls without a bar, with the wheel too, fades
// out where it goes on, and keeps the chosen tab (data-chosen) in sight.
import { useEffect, useRef } from 'react'
import { bringIntoStrip } from '@/workbench/tab-in-sight'

// Before the row's end is reached, its last 28 pixels fade: the chosen tab stands clear of them.
const FADE = 28
const FADES = [
  'data-[more=start]:[mask-image:linear-gradient(to_left,black_calc(100%-28px),transparent)]',
  'data-[more=end]:[mask-image:linear-gradient(to_right,black_calc(100%-28px),transparent)]',
  'data-[more=both]:[mask-image:linear-gradient(to_right,transparent,black_28px,black_calc(100%-28px),transparent)]',
]

// of names what the row shows: the chosen tab, and how many there are.
export function useTabRow<T extends HTMLElement>(of: string) {
  const ref = useRef<T>(null)
  useEffect(() => {
    const row = ref.current
    if (!row) return
    const fade = () => {
      const before = row.scrollLeft > 2
      const after = row.scrollLeft + row.clientWidth < row.scrollWidth - 2
      row.dataset.more = before && after ? 'both' : before ? 'start' : after ? 'end' : ''
    }
    const settle = () => {
      const chosen = row.querySelector<HTMLElement>('[data-chosen]')
      if (chosen) bringIntoStrip(row, chosen, FADE)
      fade()
    }
    const turn = (event: WheelEvent) => {
      if (event.deltaX || !event.deltaY || row.scrollWidth <= row.clientWidth) return
      event.preventDefault()
      row.scrollLeft += event.deltaY
    }
    const sizes = new ResizeObserver(settle)
    sizes.observe(row)
    row.addEventListener('scroll', fade, { passive: true })
    row.addEventListener('wheel', turn, { passive: false })
    settle()
    return () => {
      sizes.disconnect()
      row.removeEventListener('scroll', fade)
      row.removeEventListener('wheel', turn)
    }
  }, [of])
  return { ref, className: ['relative overflow-x-auto [scrollbar-width:none]', ...FADES].join(' ') }
}
