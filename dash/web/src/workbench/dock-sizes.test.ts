import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { docksOf, withLeastDrawer } from './dock-sizes'
import { LEAST_DRAWER } from './layouts'
import type { SerializedDockview } from 'dockview-react'

const RUN = '#/runs/abc/tasks'
let mounted: Mounted | undefined

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.useRealTimers()
})

const settled = () => vi.advanceTimersByTimeAsync(1000)

async function open(values: Record<string, unknown> = {}) {
  mounted = mountWorkbench(values, [], RUN)
  await settled()
  return mounted
}

const drawer = (m: Mounted) => m.api.getEdgeGroup('bottom')!
const pane = (m: Mounted) => m.api.getEdgeGroup('right')!
const kept = (m: Mounted) => m.prefs.get('page.runs.run') as { edgeGroups: Record<string, { size: number; minimumSize: number }> } | undefined

describe('the size of the docks', () => {
  it('comes back when a window that was made small is large again', async () => {
    const m = await open()
    const [high, wide] = [drawer(m).height, pane(m).width]
    expect([high, wide]).toEqual([290, 320])
    m.store.resize(600, 340)
    expect(drawer(m).height).toBe(170)
    expect(pane(m).width).toBe(300)
    m.store.resize(620, 380)
    expect(drawer(m).height).toBe(190)
    m.store.resize(1396, 830)
    expect([drawer(m).height, pane(m).width]).toEqual([high, wide])
  })

  it('is the one that the person gave, after a small window too', async () => {
    const m = await open()
    drawer(m).setSize({ height: 410 })
    m.store.resize(1396, 500)
    expect(drawer(m).height).toBe(250)
    drawer(m).setSize({ height: 200 }) // made lower in the small window
    m.store.resize(1396, 830)
    expect(drawer(m).height).toBe(200)
  })

  it('keeps its part of a window that it had more than half of', async () => {
    const m = await open()
    drawer(m).setSize({ height: 664 })
    m.store.resize(1396, 800)
    expect(drawer(m).height).toBe(640)
    m.store.resize(1396, 830)
    expect(drawer(m).height).toBe(664)
  })

  it('is kept as it is in a large window', async () => {
    const m = await open()
    m.store.resize(1396, 400)
    m.store.toggleRegion('detail') // a change, so that the page is kept
    await settled()
    expect(kept(m)?.edgeGroups.bottom.size).toBe(290)
    expect(kept(m)?.edgeGroups.right.size).toBe(320)
  })

  it('is the whole one again for a drawer that was closed in a small window', async () => {
    const m = await open()
    m.store.resize(1396, 400)
    m.store.toggleRegion('drawer')
    expect(m.api.isEdgeGroupVisible('bottom')).toBe(false)
    m.store.resize(1396, 830)
    m.store.toggleRegion('drawer')
    expect(drawer(m).height).toBe(290)
  })
})

describe('a kept arrangement', () => {
  const arrangement = (size: number) =>
    ({ grid: { width: 1000, height: 600 }, edgeGroups: { bottom: { size, visible: true, minimumSize: 120 } } }) as unknown as SerializedDockview

  it('says how large its docks were, and which part of the page that was', () => {
    expect(docksOf(arrangement(200))).toEqual({ bottom: { size: 200, part: 0.25 } })
  })

  it('has the least drawer of this app', () => {
    expect(withLeastDrawer(arrangement(200)).edgeGroups?.bottom?.minimumSize).toBe(LEAST_DRAWER)
  })
})
