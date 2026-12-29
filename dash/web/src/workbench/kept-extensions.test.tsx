// The extensions before they are read: the bar, the page of one and its tabs stand as this window last showed them, and
// nothing of an extension runs until the app has read that it is on.
import { act, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { standIn, syncAll, type Extension, type Manifest } from '@/lib/extensions'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { testPrefs } from '@/test/prefs'
import { memoryLayouts, mountWorkbench, type Mounted } from '@/test/workbench'
import { AreaBar } from './AreaBar'
import { WorkbenchProvider } from './context'
import { History } from './history'
import { keptExtensions } from './kept-extensions'
import { PageHeader } from './PageHeader'
import { registry } from './registry'
import { WorkbenchStore } from './store'

const KEY = 'forge-dash-extensions'

const extension = (manifest: Omit<Manifest, 'forge_dash_extension'>, state: Extension['state'] = 'on'): Extension => ({
  key: `built-in:${manifest.id}`,
  id: manifest.id,
  name: manifest.name,
  source: 'built-in',
  trust: 'built-in',
  state,
  hash: 'h',
  problems: [],
  frame: state === 'on' ? `/ext/${manifest.id}/k/` : undefined,
  manifest: { forge_dash_extension: 1, ...manifest },
})

const DESIGN = {
  id: 'design',
  name: 'Design board',
  app: { title: 'Design', icon: 'palette', open: 'canvas', detail: ['inspect'], detail_open: true },
  panels: [
    { id: 'canvas', title: 'Canvas', page: 'canvas.html', role: 'main' as const },
    { id: 'inspect', title: 'Inspect', page: 'inspect.html', role: 'detail' as const },
  ],
}
const CHECKS = { id: 'checks', name: 'Checks', panels: [{ id: 'runs', title: 'Check runs', page: 'runs.html', role: 'main' as const, scope: 'run' as const }] }

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  syncAll([], true)
  registry.clear()
  window.localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

// startAgain is the app opened anew: nothing is read yet, and the window has what the last start left in it.
function startAgain() {
  const kept = window.localStorage.getItem(KEY)!
  syncAll([], true)
  registry.clear()
  window.localStorage.setItem(KEY, kept)
  standIn(keptExtensions())
}

function show(hash: string) {
  stubFetch({ '/app/prefs': {}, '/api/projects': { projects: [] } })
  mounted = mountWorkbench({}, [], hash)
  const { store, prefs } = mounted
  render(
    <Providers socket={fakeSocket()} prefs={prefs}>
      <WorkbenchProvider store={store}>
        <AreaBar />
        <PageHeader />
      </WorkbenchProvider>
    </Providers>,
  )
  return mounted
}

const bar = () => within(screen.getByRole('navigation', { name: 'Areas' }))
const panelsHere = (m: Mounted) => m.api.panels.map((p) => p.id)

describe('the extensions before they are read', () => {
  it('stand in the frame as the window last showed them, and nothing changes once they are read', () => {
    const list = [extension(DESIGN), extension(CHECKS)]
    syncAll(list, true)
    startAgain()
    const m = show('#/extensions/design/canvas')
    expect(m.store.resolved?.page).toMatchObject({ title: 'Design', sidebar: false })
    expect(bar().getByRole('link', { name: 'Design' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Design')
    const before = panelsHere(m)
    expect(before).toEqual(['ext.design.canvas', 'ext.design.inspect'])
    expect(m.api.getPanel('ext.design.inspect')?.title).toBe('Inspect')
    const laidOut = vi.spyOn(m.api, 'fromJSON')
    const cleared = vi.spyOn(m.api, 'clear')
    act(() => syncAll(list, true))
    expect(panelsHere(m)).toEqual(before)
    expect(laidOut).not.toHaveBeenCalled()
    expect(cleared).not.toHaveBeenCalled()
  })

  it('say which app is open before its page is laid out', () => {
    syncAll([extension(DESIGN)], true)
    startAgain()
    window.history.replaceState(null, '', '/#/extensions/design/canvas')
    const store = new WorkbenchStore(testPrefs().prefs, memoryLayouts().store, new History())
    expect(store.resolved).toBeNull()
    expect(store.appShown()?.title).toBe('Design')
  })

  it('hold names and places only: no page to run, nobody to call', () => {
    syncAll([extension(DESIGN)], true)
    startAgain()
    const kept = registry.get('ext.design.canvas')!
    expect(kept).toMatchObject({ title: 'Canvas', role: 'main', extensionName: 'Design board' })
    expect(Object.keys(kept)).not.toEqual(expect.arrayContaining(['src']))
    for (const name of ['src', 'frame', 'extensionKey', 'capabilities', 'chat']) expect(kept).not.toHaveProperty(name)
    expect(registry.complete).toBe(false)
  })

  it('go as soon as the list says one is off, and one it does not know once the list is whole', () => {
    syncAll([extension(DESIGN), extension(CHECKS)], true)
    startAgain()
    syncAll([extension(DESIGN, 'off')], false)
    expect(registry.app('design')).toBeUndefined()
    // It may be one of the project's own, which are read after the rest.
    expect(registry.get('ext.checks.runs')).toBeDefined()
    syncAll([extension(DESIGN, 'off')], true)
    expect(registry.get('ext.checks.runs')).toBeUndefined()
    expect(JSON.parse(window.localStorage.getItem(KEY)!)).toEqual([])
  })

  it('are in no window whose extensions are turned off, and stay kept for the next one', () => {
    syncAll([extension(DESIGN)], true)
    const kept = window.localStorage.getItem(KEY)
    window.history.replaceState(null, '', '/?extensions=off#/home')
    expect(keptExtensions()).toEqual([])
    syncAll([extension(DESIGN, 'off')], true)
    expect(window.localStorage.getItem(KEY)).toBe(kept)
    window.history.replaceState(null, '', '/#/home')
    expect(keptExtensions()).toHaveLength(1)
  })

  it.each(['no JSON', '{"id": 3}', '[{"id": "design"}]', '[{"id": "design", "panels": [{"panel": "canvas", "role": "door"}], "app": null}]', '[{"id": "design", "panels": [], "app": {"title": 3}}]'])(
    'are left out when what was kept is not of today’s shape: %s',
    (kept) => {
      window.localStorage.setItem(KEY, kept)
      expect(keptExtensions()).toEqual([])
    },
  )
})

describe('the page of an extension that is off', () => {
  it('has its name in the header, and no tab with nothing to show', () => {
    syncAll([extension(DESIGN, 'off')], true)
    registry.setLayouts([])
    const m = show('#/extensions/design/canvas')
    expect(panelsHere(m)).toEqual(['ext.design.canvas'])
    expect(screen.queryByRole('tablist')).toBeNull()
    // Beside a panel the user adds, its tab has the name its manifest gives it.
    act(() => void m.api.addPanel({ id: 'findings', component: 'findings', title: 'Findings', position: { referencePanel: 'ext.design.canvas' } }))
    expect(within(screen.getByRole('tablist', { name: 'Tabs of this page' })).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Canvas', 'Findings'])
  })
})
