// The box a terminal is drawn in: how the page shows it (what the app is told, lib/terminals.ts Sight), and
// when the terminal takes its size.
import type { Sight } from '@/lib/terminals'

// watchSight tells how the page shows an element, now and each time that changes: hidden (another tab of its
// tile, another page, a window that shows nothing), where the person sees it (its window is the one in front),
// and with their keys. A tile can move to a window of its own, so its window is asked for each time.
export function watchSight(element: HTMLElement, tell: (sight: Sight) => void): () => void {
  let intersecting = typeof IntersectionObserver === 'undefined'
  let home: Document | null = null
  let stopped = false
  const look = () => {
    if (stopped) return
    if (home !== element.ownerDocument) {
      leave()
      home = element.ownerDocument
      home.addEventListener('visibilitychange', look)
      home.defaultView?.addEventListener('focus', look)
      home.defaultView?.addEventListener('blur', look)
      home.addEventListener('focusin', keys)
    }
    const hidden = !intersecting || home.visibilityState === 'hidden'
    const looked = !hidden && home.hasFocus()
    tell({ hidden, looked, held: looked && element.contains(home.activeElement) })
  }
  const leave = () => {
    home?.removeEventListener('visibilitychange', look)
    home?.defaultView?.removeEventListener('focus', look)
    home?.defaultView?.removeEventListener('blur', look)
    home?.removeEventListener('focusin', keys)
  }
  // The keys go from one element to another by way of none: what counts is where they are after. An element that has them
  // and is taken out of the page, if only for a moment, says nothing: the next one that takes them does.
  const keys = () => queueMicrotask(look)
  const sight =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver((entries) => {
          intersecting = entries[entries.length - 1].isIntersecting
          look()
        })
  sight?.observe(element)
  element.addEventListener('focusout', keys)
  look()
  return () => {
    stopped = true
    sight?.disconnect()
    element.removeEventListener('focusout', keys)
    leave()
  }
}

// hasRoom tells whether an element has any: the panel of a drawer that is closed is as wide as ever, and has no height.
export const hasRoom = (element: HTMLElement) => element.clientWidth > 0 && element.clientHeight > 0

// LATEST is how long a box may change before its terminal takes the size it has by then, in milliseconds.
const LATEST = 120

// followBox calls fit when the element has another size, once that has stood still for two frames, or LATEST
// after it began to change. A tile that floats, or one whose neighbour is dragged, goes through many sizes: a
// shell that is told each of them draws its prompt again over the lines above. The first size is taken at once.
export function followBox(element: HTMLElement, fit: () => void): () => void {
  let frame = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let taken = '' // the size the terminal has
  let seen = '' // the size at the last look
  const size = () => (hasRoom(element) ? `${element.clientWidth} ${element.clientHeight}` : '')
  const take = () => {
    rest()
    const now = size()
    if (!now) return // hidden: it keeps the size it had
    taken = now
    fit()
  }
  const rest = () => {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    timer = undefined
  }
  const look = () => {
    const now = size()
    if (now && (now === seen || !taken)) return take()
    seen = now
    if (now) frame = requestAnimationFrame(look)
  }
  const changed = () => {
    if (size() === taken) return rest()
    cancelAnimationFrame(frame)
    seen = ''
    frame = requestAnimationFrame(look)
    timer ??= setTimeout(take, LATEST)
  }
  const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(changed)
  watch?.observe(element)
  changed()
  return () => {
    rest()
    watch?.disconnect()
  }
}

// ---- the size a terminal starts at. A shell whose terminal gets another width as it opens writes its prompt twice, so
// a new one starts at the size its tile is about to have, worked out from the terminal drawn last.

let last: { width: number; height: number; beside: number; above: number } | null = null

// noteDrawn is told how many characters a terminal's box holds, once it has taken a size.
export function noteDrawn(element: HTMLElement, cols: number, rows: number) {
  const screen = element.querySelector('.xterm-screen')?.getBoundingClientRect()
  const panel = element.closest('.dv-groupview')?.getBoundingClientRect()
  if (!screen?.width || !screen.height || !panel) return
  last = { width: screen.width / cols, height: screen.height / rows, beside: panel.width - screen.width, above: panel.height - screen.height }
}

// sizeIn is how many characters a terminal has in a panel of this size, in the window's pixels.
export function sizeIn(width: number, height: number): { cols: number; rows: number } | undefined {
  if (!last) return undefined
  const cols = Math.floor((width - last.beside) / last.width)
  const rows = Math.floor((height - last.above) / last.height)
  return cols > 1 && rows > 1 ? { cols, rows } : undefined
}
