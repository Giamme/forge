// The app's own menu, for an extension's frame (ui.menu): the frame says where and what, the app draws
// it over everything (components/extension-menu.tsx), and the frame learns only which entry was picked.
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
  items?: MenuItem[] // a submenu
}
export type MenuItem = MenuEntry | null // null is a line between entries

const MAX_ENTRIES = 100
const MAX_DEPTH = 3

const words = (value: unknown, most: number, name: string): string => {
  if (typeof value !== 'string' || !value.trim() || value.length > most) throw new BridgeError('invalid', `${name} is a text of ${most} characters at most`)
  return value
}

const short = (value: unknown, most: number, name: string): string | undefined => (value === undefined || value === null || value === '' ? undefined : words(value, most, name))

// menuItems reads a menu as a frame writes it; frame is where its own icons are served from.
export function menuItems(value: unknown, frame?: string, count = { left: MAX_ENTRIES }, depth = 1): MenuItem[] {
  if (!Array.isArray(value)) throw new BridgeError('invalid', 'items is a list of entries: [{id, title}]')
  if (depth > MAX_DEPTH) throw new BridgeError('invalid', `a menu has ${MAX_DEPTH} levels at most`)
  return value.map((item): MenuItem => {
    if (count.left-- <= 0) throw new BridgeError('invalid', `a menu has ${MAX_ENTRIES} entries at most`)
    const it = item as Record<string, unknown> | null
    if (!it || typeof it !== 'object') throw new BridgeError('invalid', 'an entry is {id, title}, or {separator: true}')
    if (it.separator === true) return null
    return {
      id: words(it.id, 128, 'an entry’s id'),
      title: bare(words(it.title, 80, 'an entry’s title')),
      icon: iconOf(short(it.icon, 80, 'an entry’s icon'), frame),
      keys: short(it.keys, 24, 'an entry’s keys'),
      checked: typeof it.checked === 'boolean' ? it.checked : undefined,
      disabled: it.disabled === true,
      danger: it.danger === true,
      items: it.items === undefined || it.items === null ? undefined : menuItems(it.items, frame, count, depth + 1),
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

let shown: (OpenMenu & { end(picked: string | null): void }) | null = null
let next = 1
const listeners = new Set<() => void>()

function changed() {
  for (const listener of [...listeners]) listener()
}

// askMenu opens the menu and answers the id picked, or null once it closed without one.
export function askMenu(menu: Omit<OpenMenu, 'id'>, signal?: AbortSignal): Promise<string | null> {
  shown?.end(null)
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(null)
    const gone = () => mine.end(null)
    const mine = {
      ...menu,
      id: next++,
      end: (picked: string | null) => {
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
export function endMenu(id: number, picked: string | null) {
  if (shown?.id === id) shown.end(picked)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useOpenMenu(): OpenMenu | null {
  return useSyncExternalStore(subscribe, () => shown)
}
