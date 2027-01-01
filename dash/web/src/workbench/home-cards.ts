// Home's widgets (contract 8), from a registry: what waits, what works, and whatever else has something to say there. Only
// the app's own code adds to it.
import { useSyncExternalStore, type ComponentType } from 'react'

export interface HomeWidget {
  id: string
  // order places the widget among the others, lowest first.
  order: number
  // Widget draws it, as a tile or open, or nothing when it has nothing to say now.
  Widget: ComponentType<{ open: boolean }>
}

// HOME_OPEN is the setting that has which of them are open, by their ids.
export const HOME_OPEN = 'home.open'

export const isOpenList = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every((id) => typeof id === 'string')

const widgets = new Map<string, HomeWidget>()
const listeners = new Set<() => void>()
let list: readonly HomeWidget[] = []

function changed() {
  list = [...widgets.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  for (const listener of [...listeners]) listener()
}

// registerHomeWidget adds a widget, or replaces the one with the same id. It returns the remover.
export function registerHomeWidget(widget: HomeWidget): () => void {
  widgets.set(widget.id, widget)
  changed()
  return () => {
    if (widgets.get(widget.id) !== widget) return
    widgets.delete(widget.id)
    changed()
  }
}

// homeWidgets is the widgets in their order.
export function homeWidgets(): readonly HomeWidget[] {
  return list
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// useHomeWidgets is homeWidgets, kept current.
export function useHomeWidgets(): readonly HomeWidget[] {
  return useSyncExternalStore(subscribe, homeWidgets)
}
