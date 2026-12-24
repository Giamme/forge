// The app's own menu, for an extension's frame (ui.menu): the frame says where and what, the app draws
// it over everything (components/extension-menu.tsx), and the frame learns only which entry was picked. An
// entry may be the app's own Paste: with it goes the text of the clipboard, which a frame may not read itself.
// One menu is open at a time.
import { useSyncExternalStore } from 'react'
import type { IconName } from '@/components/icons'
import { BridgeError } from './bridge-host'
import { iconOf } from './extension-icons'
import { bare } from './hidden'

export interface MenuEntry {
  id: string
  title: string
  icon?: IconName
  keys?: string // shown on the right: Ctrl D, which a Mac shows as ⌘D
  checked?: boolean // a tick, or its room
  disabled?: boolean
  danger?: boolean
  paste?: boolean // it is the app's own Paste, whatever the frame calls it
  items?: MenuItem[] // a submenu
}
export type MenuItem = MenuEntry | null // null is a line between entries

// Signs says what stands in front of the titles of a list, so that they are in a line: nothing or an icon where nothing
// can be ticked, else the tick and the icon in one place, or each in its own once an entry has both.
export type Signs = 'icons' | 'one' | 'two'

export function signsOf(items: readonly MenuItem[]): Signs {
  const ticked = items.filter((item) => item?.checked !== undefined)
  return !ticked.length ? 'icons' : ticked.some((item) => item?.icon) ? 'two' : 'one'
}

// Picked is how a menu ended: with an entry's id, or null. After a Paste the clipboard's text is on its way.
export interface Picked {
  id: string | null
  pasted?: Promise<string>
}

const MAX_ENTRIES = 100
const MAX_DEPTH = 3

const words = (value: unknown, most: number, name: string): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > most) throw new BridgeError('invalid', `${name} is a text of ${most} characters at most`)
  return value
}

const short = (value: unknown, most: number, name: string): string | undefined => (value === undefined || value === null || value === '' ? undefined : words(value, most, name))

// menuItems reads a menu as a frame writes it. frame is where its own icons are served from, and pastes says whether the
// extension may have a Paste.
export function menuItems(value: unknown, of: { frame?: string; pastes?: boolean } = {}, count = { left: MAX_ENTRIES }, depth = 1): MenuItem[] {
  if (!Array.isArray(value)) throw new BridgeError('invalid', 'items is a list of entries: [{id, title}]')
  if (depth > MAX_DEPTH) throw new BridgeError('invalid', `a menu has ${MAX_DEPTH} levels at most`)
  return value.map((item): MenuItem => {
    if (count.left-- <= 0) throw new BridgeError('invalid', `a menu has ${MAX_ENTRIES} entries at most`)
    const it = item as Record<string, unknown> | null
    if (!it || typeof it !== 'object') throw new BridgeError('invalid', 'an entry is {id, title}, or {separator: true}')
    if (it.separator === true) return null
    const id = words(it.id, 128, 'an entry’s id')
    if (it.paste === true) {
      if (!of.pastes) throw new BridgeError('permission', 'an entry that pastes needs the capability clipboard in the manifest')
      return { id, title: 'Paste', icon: iconOf('clipboard-paste'), keys: 'Ctrl V', disabled: it.disabled === true, paste: true }
    }
    return {
      id,
      title: bare(words(it.title, 80, 'an entry’s title')),
      icon: iconOf(short(it.icon, 80, 'an entry’s icon'), of.frame),
      keys: short(it.keys, 24, 'an entry’s keys'),
      checked: typeof it.checked === 'boolean' ? it.checked : undefined,
      disabled: it.disabled === true,
      danger: it.danger === true,
      items: it.items === undefined || it.items === null ? undefined : menuItems(it.items, of, count, depth + 1),
    }
  })
}

export interface OpenMenu {
  id: number
  frame: HTMLIFrameElement
  x: number // in the frame's own pixels
  y: number
  items: MenuItem[]
}

const NOTHING: Picked = { id: null }
let shown: (OpenMenu & { end(picked: Picked): void }) | null = null
let next = 1
const listeners = new Set<() => void>()

function changed() {
  for (const listener of [...listeners]) listener()
}

// askMenu opens the menu and answers what was picked, once it closed.
export function askMenu(menu: Omit<OpenMenu, 'id'>, signal?: AbortSignal): Promise<Picked> {
  shown?.end(NOTHING)
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(NOTHING)
    const gone = () => mine.end(NOTHING)
    const mine = {
      ...menu,
      id: next++,
      end: (picked: Picked) => {
        if (shown === mine) {
          shown = null
          changed()
        }
        signal?.removeEventListener('abort', gone)
        resolve(picked)
      },
    }
    signal?.addEventListener('abort', gone, { once: true })
    shown = mine
    changed()
  })
}

// endMenu closes the menu shown, with the entry picked.
export function endMenu(id: number, picked: Picked = NOTHING) {
  if (shown?.id === id) shown.end(picked)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useOpenMenu(): OpenMenu | null {
  return useSyncExternalStore(subscribe, () => shown)
}
