// A real dockview in jsdom, sized by hand (jsdom has no layout), with the workbench store attached:
// what the component tests of the workbench drive.
import { createDockview, type DockviewApi } from 'dockview-react'
import { PrefsStore } from '@/lib/prefs'
import { LayoutsStore, type SavedLayout } from '@/workbench/saved-layouts'
import { WorkbenchStore } from '@/workbench/store'

export interface Mounted {
  api: DockviewApi
  store: WorkbenchStore
  prefs: PrefsStore
  saved: Map<string, unknown>
  layouts: Map<string, SavedLayout> // the user's layouts as the app keeps them
  unmount(): void
}

// memoryLayouts is a layouts store whose app is a map: what a PUT saves, a DELETE removes.
export function memoryLayouts(initial: SavedLayout[] = []): { store: LayoutsStore; kept: Map<string, SavedLayout> } {
  const kept = new Map(initial.map((layout) => [layout.id, layout]))
  const store = new LayoutsStore({
    put: async (id, body) => {
      const layout = { id, ...body, saved: 1797500000 }
      kept.set(id, layout)
      return layout
    },
    remove: async (id) => {
      if (!kept.delete(id)) throw new Error('no layout has that id')
      return {}
    },
  })
  store.replace({ layouts: initial, read_only: false })
  return { store, kept }
}

export function mountWorkbench(values: Record<string, unknown> = {}, layouts: SavedLayout[] = []): Mounted {
  const saved = new Map<string, unknown>()
  const prefs = new PrefsStore(async (key, value) => {
    if (value === undefined) saved.delete(key)
    else saved.set(key, value)
  })
  prefs.replace(values)
  const element = document.createElement('div')
  document.body.append(element)
  const api = createDockview(element, {
    createComponent: () => ({ element: document.createElement('div'), init: () => {} }),
  })
  api.layout(1396, 830)
  const own = memoryLayouts(layouts)
  const store = new WorkbenchStore(prefs, own.store)
  store.attach(api)
  return {
    api,
    store,
    prefs,
    saved,
    layouts: own.kept,
    unmount() {
      store.detach()
      api.dispose()
      element.remove()
    },
  }
}

// where says where a panel is: "grid", "floating", "popout", or the dock's side.
export function where(api: DockviewApi, id: string): string | undefined {
  const panel = api.getPanel(id)
  if (!panel) return undefined
  const location = panel.api.location
  return location.type === 'edge' ? location.position : location.type
}
