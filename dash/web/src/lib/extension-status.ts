// The status bar items extensions set (ui.status): one per extension, with its text and a lamp. An
// item goes when the extension takes it away, or when the last of its frames closes.
import { useSyncExternalStore } from 'react'
import type { LampState } from '@/components/forge/lamp'

export interface StatusItem {
  extension: string // the extension's key
  name: string
  text: string
  lamp?: LampState
}

let items: readonly StatusItem[] = []
const listeners = new Set<() => void>()

function changed(next: readonly StatusItem[]) {
  items = next
  for (const listener of [...listeners]) listener()
}

// setStatus puts the extension's item in the bar, in place of the one it had; an empty text takes it away.
export function setStatus(item: StatusItem) {
  const rest = items.filter((i) => i.extension !== item.extension)
  changed(item.text ? [...rest, item] : rest)
}

export function clearStatus(extension: string) {
  if (items.some((i) => i.extension === extension)) changed(items.filter((i) => i.extension !== extension))
}

export function statusItems(): readonly StatusItem[] {
  return items
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useStatusItems(): readonly StatusItem[] {
  return useSyncExternalStore(subscribe, statusItems)
}
