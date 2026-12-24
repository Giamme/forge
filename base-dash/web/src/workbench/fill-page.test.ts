// A panel that fills the page has all of it: the detail pane and the drawer too, which are back as it is restored.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { narrowWindow } from './narrow'

const RUN = '#/runs/abc/tasks'
let mounted: Mounted | undefined

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const settled = () => vi.advanceTimersByTimeAsync(1000)

async function open(values: Record<string, unknown> = {}, at = RUN) {
  mounted = mountWorkbench(values, [], at)
  await settled()
  return mounted
}

const docks = (m: Mounted) => (['right', 'bottom'] as const).filter((side) => m.store.dockVisible(side))
const front = (m: Mounted) => m.store.frontPanel()!
const kept = (m: Mounted) => m.prefs.get('page.runs.run') as { edgeGroups: Record<string, { visible?: boolean }>; grid: { maximizedNode?: unknown } }

describe('a panel that fills the page', () => {
  it('covers the detail pane and the drawer, and gives them back as large as they were', async () => {
    const m = await open()
    m.api.getEdgeGroup('bottom')!.setSize({ height: 410 })
    m.store.toggleMaximize(front(m))
    expect(front(m).api.isMaximized()).toBe(true)
    expect(docks(m)).toEqual([])
    m.store.toggleMaximize(front(m))
    expect(docks(m)).toEqual(['right', 'bottom'])
    expect(m.api.getEdgeGroup('bottom')!.height).toBe(410)
  })

  it('leaves a dock closed that was', async () => {
    const m = await open()
    m.store.toggleRegion('drawer')
    m.store.toggleMaximize(front(m))
    m.store.toggleMaximize(front(m))
    expect(docks(m)).toEqual(['right'])
  })

  it('is restored by asking for what it covers', async () => {
    const m = await open()
    m.store.toggleRegion('drawer')
    m.store.toggleMaximize(front(m))
    m.store.toggleRegion('drawer')
    expect(front(m).api.isMaximized()).toBe(false)
    expect(docks(m)).toEqual(['right', 'bottom'])
  })

  it('still does on coming back to the page and in the next window, where Restore brings the docks back', async () => {
    const m = await open()
    m.store.toggleMaximize(front(m))
    await settled()
    m.store.go('#/home')
    await settled()
    expect(m.api.hasMaximizedGroup()).toBe(false)
    m.store.go(RUN)
    await settled()
    expect(front(m).api.isMaximized()).toBe(true)
    expect(docks(m)).toEqual([])
    const { edgeGroups, grid } = kept(m)
    expect(grid.maximizedNode).toBeDefined()
    expect([edgeGroups.right.visible, edgeGroups.bottom.visible]).not.toContain(false)
    expect(m.store.isChanged()).toBe(false)
    m.unmount()
    const next = await open({ 'page.runs.run': kept(m) })
    expect(docks(next)).toEqual([])
    next.store.toggleMaximize(front(next))
    expect(docks(next)).toEqual(['right', 'bottom'])
  })

  it('has the detail pane back in a wide window only', async () => {
    let over = false
    vi.spyOn(narrowWindow, 'detailOver').mockImplementation(() => over)
    const told = new Set<() => void>()
    vi.spyOn(narrowWindow, 'subscribe').mockImplementation((tell) => (told.add(tell), () => told.delete(tell)))
    const m = await open()
    const narrow = (is: boolean) => {
      over = is
      told.forEach((tell) => tell())
    }
    m.store.toggleMaximize(front(m))
    narrow(true)
    m.store.toggleMaximize(front(m))
    expect(docks(m)).toEqual(['bottom'])
    m.store.toggleMaximize(front(m))
    narrow(false)
    expect(docks(m)).toEqual([])
    m.store.toggleMaximize(front(m))
    expect(docks(m)).toEqual(['right', 'bottom'])
  })
})
