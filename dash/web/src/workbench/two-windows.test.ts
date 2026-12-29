// One page in two windows of the app: what is arranged in one stays, whatever the other had on screen. The other window
// is what the settings say, as the app tells them to this one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountWorkbench, where, type Mounted } from '@/test/workbench'
import type { PrefsStore } from '@/lib/prefs'

const PAGE = 'page.runs.all'
let mounted: Mounted | undefined

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.useRealTimers()
})

const settled = () => vi.advanceTimersByTimeAsync(1000)

async function open(values: Record<string, unknown> = {}) {
  mounted = mountWorkbench(values, [], '#/runs/all')
  await settled()
  return mounted
}

interface Kept {
  edgeGroups: Record<string, { size: number; visible: boolean; group: { views: string[] } }>
}
const kept = (m: Mounted) => m.prefs.get(PAGE) as Kept

// elsewhere has another window keep an arrangement of the page: here it is told as a setting that changed.
function elsewhere(prefs: PrefsStore, change: (page: Kept) => void) {
  const all = Object.fromEntries(prefs.keys().map((key) => [key, structuredClone(prefs.get(key))]))
  change(all[PAGE] as Kept)
  prefs.replace(all)
}
const wider = (page: Kept) => void (page.edgeGroups.right.size = 512)

describe('a page that shows in two windows', () => {
  it('keeps what the other window arranged when this one, untouched, leaves it', async () => {
    const m = await open()
    elsewhere(m.prefs, wider)
    m.store.go('#/home')
    await settled()
    expect(kept(m).edgeGroups.right.size).toBe(512)
    m.store.go('#/runs/all')
    await settled()
    expect(kept(m).edgeGroups.right.size).toBe(512)
  })

  it('and when this one only brought another tab to the front, or its window got another size', async () => {
    const m = await open()
    elsewhere(m.prefs, wider)
    m.api.panels.find((panel) => !panel.api.isActive)!.api.setActive()
    m.api.layout(1100, 700)
    await settled()
    expect(kept(m).edgeGroups.right.size).toBe(512)
  })

  it('has what the person did in this one, later', async () => {
    const m = await open()
    elsewhere(m.prefs, wider)
    m.store.toggleRegion('detail')
    await settled()
    expect(kept(m).edgeGroups.right.visible).toBe(false)
    expect(kept(m).edgeGroups.right.size).not.toBe(512)
    const panel = m.api.panels.find(({ id }) => where(m.api, id) === 'right')!
    elsewhere(m.prefs, wider)
    m.store.moveTo(panel, 'drawer')
    await settled()
    expect(kept(m).edgeGroups.bottom.group.views).toContain(panel.id)
    elsewhere(m.prefs, (page) => void (page.edgeGroups.bottom.size = 333))
    m.store.undo()
    await settled()
    expect(kept(m).edgeGroups.bottom?.size).not.toBe(333)
  })
})

describe('what is kept of a page', () => {
  it('is saved once there is something to save, not at each visit', async () => {
    const m = await open()
    m.store.go('#/home')
    await settled()
    const set = vi.spyOn(m.prefs, 'set')
    for (const hash of ['#/runs/all', '#/home', '#/runs/all', '#/home']) {
      m.store.go(hash)
      await settled()
    }
    expect(set.mock.calls.map(([key]) => key).filter((key) => key.startsWith('page.'))).toEqual([])
  })

  it('has the size of a dock as soon as its edge is let go', async () => {
    const m = await open()
    const dock = m.api.getGroup(m.api.getEdgeGroup('right')!.id)!
    const edge = document.body.appendChild(document.createElement('div'))
    edge.className = 'dv-sash'
    edge.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    dock.api.setSize({ width: 444 })
    edge.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
    await settled()
    edge.remove()
    expect(kept(m).edgeGroups.right.size).toBe(dock.width)
    expect(dock.width).toBeGreaterThan(400)
  })
})
