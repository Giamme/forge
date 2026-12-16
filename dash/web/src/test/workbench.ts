// A real dockview in jsdom, sized by hand (jsdom has no layout), with the workbench store attached:
// what the component tests of the workbench drive.
import { createDockview, type DockviewApi } from 'dockview-react'
import { PrefsStore } from '@/lib/prefs'
import { WorkbenchStore } from '@/workbench/store'

export interface Mounted {
  api: DockviewApi
  store: WorkbenchStore
  prefs: PrefsStore
  saved: Map<string, unknown>
  unmount(): void
}

export function mountWorkbench(values: Record<string, unknown> = {}): Mounted {
  const saved = new Map<string, unknown>()
  const prefs = new PrefsStore(async (key, value) => {
    saved.set(key, value)
  })
  prefs.replace(values)
  const element = document.createElement('div')
  document.body.append(element)
  const api = createDockview(element, {
    createComponent: () => ({ element: document.createElement('div'), init: () => {} }),
  })
  api.layout(1396, 830)
  const store = new WorkbenchStore(prefs)
  store.attach(api)
  return {
    api,
    store,
    prefs,
    saved,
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
