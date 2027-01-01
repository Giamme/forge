// A list that is one stop of the Tab key, as a tree or a toolbar is, with the arrow keys going through it: the bar of
// areas, the sidebar's list, the heads of a table, a run's tasks. With a stop on every row, the page of all runs took
// some 120 presses from end to end.
//
// Which row is the stop is written into the page and not told to the rows: they come from many components, and come and
// go with what they show.
import type { KeyboardEvent } from 'react'

// What Tab stops at in a row. A row is one key, or holds a few: a table's head has its order, its menu and its edge, and its
// row a link or a box. A key that has data-by-arrows is no stop: what it does the arrow keys do as well.
const KEYS = ':is(a[href], button, input, [role="separator"]):not([data-by-arrows])'
const keysOf = (row: Element) => (row.matches(KEYS) ? [row] : [...row.querySelectorAll(KEYS)]) as HTMLElement[]

const SHOWS = '[aria-current]:not([aria-current="false"]), [aria-selected="true"], [data-holds-picked]'

// oneStop is the ref of such a list, in which rows finds the rows. Its stop is the row that has the keys, or had them
// last; else the row that is picked, or that holds the picked one, or the one of the page that shows, else the first.
export const oneStop = (rows: string) => (list: HTMLElement | null) => {
  if (!list) return
  let had: Element | undefined
  let shown: Element | undefined
  const settle = () => {
    const all = [...list.querySelectorAll(rows)]
    const now = all.find((row) => row.matches(SHOWS))
    if (now !== shown) [shown, had] = [now, undefined] // another page since
    const stop = all.find((row) => row.contains(document.activeElement)) ?? (had && all.includes(had) ? had : (now ?? all[0]))
    for (const row of all) {
      for (const key of keysOf(row)) {
        const index = row === stop ? 0 : -1
        if (key.tabIndex !== index) key.tabIndex = index
      }
    }
  }
  const took = (event: FocusEvent) => {
    const row = (event.target as Element).closest(rows)
    if (!row || !list.contains(row)) return
    had = row
    settle()
  }
  const watch = new MutationObserver(settle)
  watch.observe(list, { childList: true, subtree: true, attributeFilter: ['aria-current', 'aria-selected', 'data-holds-picked'] })
  list.addEventListener('focusin', took)
  settle()
  return () => {
    watch.disconnect()
    list.removeEventListener('focusin', took)
  }
}

// plain says whether a key was pressed in the list itself, without Ctrl, Alt or Shift. The keys of a menu that hangs
// from a row come by here too, though the menu is not in the list.
export const plain = (event: KeyboardEvent<HTMLElement>) =>
  event.currentTarget.contains(event.target as Node) && !event.defaultPrevented && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey

interface Way {
  across?: boolean // the rows stand beside each other: Left and Right go through them
  round?: boolean // after the last comes the first
}

// arrowsGo takes the keys that go through such a list, and says whether this was one: Up and Down, Home and End.
export function arrowsGo(event: KeyboardEvent<HTMLElement>, rows: string, { across = false, round = false }: Way = {}): boolean {
  if (!plain(event)) return false
  const all = [...event.currentTarget.querySelectorAll(rows)].filter((row) => keysOf(row).length > 0)
  const at = all.findIndex((row) => row.contains(document.activeElement))
  const [back, on] = across ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
  const to = { [back]: at - 1, [on]: at + 1, Home: 0, End: all.length - 1 }[event.key]
  if (to === undefined || !all.length) return false
  event.preventDefault()
  const next = round && at >= 0 ? (to + all.length) % all.length : Math.max(0, Math.min(all.length - 1, to))
  keysOf(all[next])[0].focus()
  return true
}
