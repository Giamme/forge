// The right-click menu of a list's rows, and the menu key's (or Shift F10) for the picked row: put onContextMenu
// on the list and menu beside it. Each row carries data-row, its id.
import { useState, type MouseEvent, type ReactNode } from 'react'
import { inDesktop } from '@/lib/desktop'
import type { SlotName } from '@/lib/extension-pieces'
import { RowMenu, type RowThing } from './RowMenu'
import type { Point } from './use-pieces'

// useRowMenu opens a row's menu. thingOf says what the row with an id is about, or null when it has no menu;
// picked is the list's own picked row, which the keyboard asks for (the list holds the focus, not the row).
export function useRowMenu(slot: SlotName, thingOf: (row: string) => RowThing | null, picked?: string | null): { onContextMenu: (event: MouseEvent<HTMLElement>) => void; menu: ReactNode } {
  const [open, setOpen] = useState<{ thing: RowThing; point: Point; key: number } | null>(null)
  const onContextMenu = (event: MouseEvent<HTMLElement>) => {
    const target = event.target as Element
    // A field keeps the browser's own menu, and so does a link in a browser: the app's own window has nothing to say of one.
    if (event.defaultPrevented || target.closest(inDesktop() ? 'input, textarea' : 'input, textarea, a[href]')) return
    const row = target.closest<HTMLElement>('[data-row]') ?? (byKey(event) ? rowIn(event.currentTarget, picked) : null)
    const thing = row?.dataset.row ? thingOf(row.dataset.row) : null
    if (!row || !thing) return
    event.preventDefault()
    // The menu opens where the pointer is; from the keyboard, at the row.
    const { left, right, top, bottom } = row.getBoundingClientRect()
    const { clientX: x, clientY: y } = event
    const over = x >= left && x <= right && y >= top && y <= bottom
    const point = over ? { x, y, at: row } : { x: left + 24, y: Math.min(bottom, top + 28), at: row }
    setOpen((was) => ({ thing, point, key: (was?.key ?? 0) + 1 }))
  }
  return { onContextMenu, menu: open && <RowMenu key={open.key} slot={slot} thing={open.thing} point={open.point} onClose={() => setOpen(null)} /> }
}

// byKey says whether the menu key asked, in a list that holds the focus for its rows.
const byKey = (event: MouseEvent<HTMLElement>) => event.target === event.currentTarget && event.button !== 2 && !event.ctrlKey

const rowIn = (list: HTMLElement, id: string | null | undefined) => (id ? ([...list.querySelectorAll<HTMLElement>('[data-row]')].find((row) => row.dataset.row === id) ?? null) : null)
