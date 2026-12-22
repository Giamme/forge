// A real dockview in jsdom, sized by hand (jsdom has no layout), with the workbench store attached:
// what the component tests of the workbench drive.
import { createDockview, type DockviewApi } from 'dockview-react'
import { vi } from 'vitest'
import { PrefsStore } from '@/lib/prefs'
import { History } from '@/workbench/history'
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

// mountWorkbench starts at the bare app (no address in the location), or at hash when given: each test
// begins with a history of its own.
export function mountWorkbench(values: Record<string, unknown> = {}, layouts: SavedLayout[] = [], hash = ''): Mounted {
  window.history.replaceState(null, '', `/${hash}`)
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
  const history = new History()
  const store = new WorkbenchStore(prefs, own.store, history)
  store.attach(api)
  return {
    api,
    store,
    prefs,
    saved,
    layouts: own.kept,
    unmount() {
      store.detach()
      history.dispose()
      api.dispose()
      element.remove()
    },
  }
}

// fakeWindows lets the dock open panels in windows of their own, which jsdom has none of: each is a
// frame's, and closes as a window does. It answers the ones opened.
export function fakeWindows(): Window[] {
  const opened: Window[] = []
  vi.spyOn(window, 'open').mockImplementation(() => {
    const frame = document.body.appendChild(document.createElement('iframe'))
    const own = frame.contentWindow!
    let closed = false
    Object.defineProperty(own, 'closed', { get: () => closed })
    own.close = () => {
      if (closed) return
      closed = true
      own.dispatchEvent(new Event('beforeunload'))
      frame.remove()
    }
    setTimeout(() => own.dispatchEvent(new Event('load')), 0)
    opened.push(own)
    return own
  })
  return opened
}

// where says where a panel is: "grid", "floating", "popout", or the dock's side.
export function where(api: DockviewApi, id: string): string | undefined {
  const panel = api.getPanel(id)
  if (!panel) return undefined
  const location = panel.api.location
  return location.type === 'edge' ? location.position : location.type
}
