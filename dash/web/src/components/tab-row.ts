// A row of tabs that may hold more of them than it has room for: it scrolls without a bar, fades out where it goes on,
// and keeps the chosen tab in sight, clear of where it fades.
import { useEffect, useRef } from 'react'

const FADE = 28 // px, as the masks have it: these, and dock.css for the tabs of panels
const SLACK = 2 // px that a browser may round away at the ends (WebKit does, at the app's usual size)

const FADES = [
  'data-[more=start]:[mask-image:linear-gradient(to_left,black_calc(100%-28px),transparent)]',
  'data-[more=end]:[mask-image:linear-gradient(to_right,black_calc(100%-28px),transparent)]',
  'data-[more=both]:[mask-image:linear-gradient(to_right,transparent,black_28px,black_calc(100%-28px),transparent)]',
]

// bringIntoRow scrolls a row just far enough to show one of its tabs whole and clear of the fade, or its start when it is
// wider than the row.
export function bringIntoRow(row: HTMLElement, tab: HTMLElement) {
  const start = tab.offsetLeft
  const end = start + tab.offsetWidth
  if (end + FADE > row.scrollLeft + row.clientWidth) row.scrollLeft = end + FADE - row.clientWidth
  if (start - FADE < row.scrollLeft) row.scrollLeft = Math.max(0, start - FADE)
}

const isWhole = (row: HTMLElement, tab: HTMLElement) =>
  tab.offsetLeft >= row.scrollLeft - SLACK && tab.offsetLeft + tab.offsetWidth <= row.scrollLeft + row.clientWidth + SLACK

export interface TabRow {
  show(): void // the chosen tab, in sight
  look(): void // where the row goes on
  watch(tab: Element): void
  unwatch(tab: Element): void
  stop(): void
}

// tendRow sees to a row of tabs as its size changes and as the names in it grow and shrink. A person who scrolled away
// from the chosen tab stays there as names change.
export function tendRow(row: HTMLElement, chosen: () => HTMLElement | null): TabRow {
  let away = false
  const look = () => {
    const before = row.scrollLeft > SLACK
    const after = row.scrollLeft + row.clientWidth < row.scrollWidth - SLACK
    row.dataset.more = before && after ? 'both' : before ? 'start' : after ? 'end' : ''
  }
  const show = () => {
    const tab = chosen()
    if (tab) bringIntoRow(row, tab)
    away = false
    look()
  }
  const scrolled = () => {
    const tab = chosen()
    away = !!tab && !isWhole(row, tab)
    look()
  }
  const sizes = new ResizeObserver((changes) => {
    if (away && !changes.some((change) => change.target === row)) look()
    else show()
  })
  sizes.observe(row)
  row.addEventListener('scroll', scrolled, { passive: true })
  return {
    show,
    look,
    watch: (tab) => sizes.observe(tab),
    unwatch: (tab) => sizes.unobserve(tab),
    stop() {
      sizes.disconnect()
      row.removeEventListener('scroll', scrolled)
    },
  }
}

// useTabRow is for a row of the app's own: its chosen tab has data-chosen, and it scrolls with the wheel too. of names
// what the row shows: the chosen tab, and how many there are.
export function useTabRow<T extends HTMLElement>(of: string) {
  const ref = useRef<T>(null)
  useEffect(() => {
    const row = ref.current
    if (!row) return
    const tended = tendRow(row, () => row.querySelector<HTMLElement>('[data-chosen]'))
    for (const tab of row.children) tended.watch(tab)
    const turn = (event: WheelEvent) => {
      // With Ctrl it is no wheel but two fingers that pinch, as browsers tell of them.
      if (event.ctrlKey || event.deltaX || !event.deltaY || row.scrollWidth <= row.clientWidth) return
      event.preventDefault()
      row.scrollLeft += event.deltaY
    }
    row.addEventListener('wheel', turn, { passive: false })
    tended.show()
    return () => {
      tended.stop()
      row.removeEventListener('wheel', turn)
    }
  }, [of])
  return { ref, className: ['no-scrollbar relative overflow-x-auto overscroll-x-contain', ...FADES].join(' ') }
}
