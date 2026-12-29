// The shell in the gallery (Z30): the area bar, the sidebar and the page header around a workbench of
// their own. Its addresses live in a window of its own (the gallery stays at #/gallery), and it reads
// the app's settings once and writes none.
import { useState } from 'react'
import { PrefsProvider, PrefsStore, usePrefsStore } from '@/lib/prefs'
import { AreaBar } from '@/workbench/AreaBar'
import { WorkbenchProvider } from '@/workbench/context'
import { History } from '@/workbench/history'
import { PageHeader } from '@/workbench/PageHeader'
import { LayoutsStore } from '@/workbench/saved-layouts'
import { Sidebar } from '@/workbench/Sidebar'
import { WorkbenchStore } from '@/workbench/store'
import { Workbench } from '@/workbench/Workbench'

// pretendWindow is enough of a window for History: a hash, and a history whose entries are kept here.
function pretendWindow(hash: string): Window {
  const entries: { state: unknown; hash: string }[] = [{ state: null, hash }]
  let at = 0
  const location = { hash }
  const history = {
    get state() {
      return entries[at].state
    },
    pushState(state: unknown, _title: string, url?: string) {
      entries.splice(at + 1, entries.length, { state, hash: url ?? location.hash })
      at = entries.length - 1
      location.hash = entries[at].hash
    },
    replaceState(state: unknown, _title: string, url?: string) {
      entries[at] = { state, hash: url ?? location.hash }
      location.hash = entries[at].hash
    },
    back() {},
    forward() {},
  }
  return { location, history, addEventListener: () => {}, removeEventListener: () => {} } as unknown as Window
}

export function ShellPreview() {
  const real = usePrefsStore()
  const [{ prefs, store }] = useState(() => {
    const prefs = new PrefsStore(async () => {})
    prefs.replace(Object.fromEntries(real.keys().map((key) => [key, real.get(key)])))
    const layouts = new LayoutsStore({ put: async () => ({}), remove: async () => ({}) })
    layouts.giveUp()
    return { prefs, store: new WorkbenchStore(prefs, layouts, new History(pretendWindow('#/runs/all'))) }
  })
  return (
    <PrefsProvider store={prefs}>
      <WorkbenchProvider store={store}>
        <div className="relative flex h-[560px] w-full max-w-[1200px] overflow-hidden rounded-key border border-rule-2 bg-desk">
          <AreaBar waiting={2} />
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col">
            <PageHeader />
            <main className="relative min-h-0 flex-1" aria-label="Workbench (gallery)">
              <Workbench />
            </main>
          </div>
        </div>
      </WorkbenchProvider>
    </PrefsProvider>
  )
}
