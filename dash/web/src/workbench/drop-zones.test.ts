// Where a dragged panel would land: what dockview measures says its size in the window's pixels, as the pointer's
// place is said, at any interface size.
import { afterEach, expect, it, vi } from 'vitest'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { dropZonesAsSeen } from './drop-zones'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
  vi.restoreAllMocks()
})

it('is measured as it is seen, for the page and for every panel, those that come later too', () => {
  mounted = mountWorkbench({}, [], '#/runs/k1/tasks')
  const { api, store } = mounted
  // At 90% a box of 1000 by 500 in the desk's pixels takes 900 by 450 of the window.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 900, 450.4))
  const root = document.body.lastElementChild!
  dropZonesAsSeen(api, root)
  const page = root.querySelector('.dv-dockview')!.parentElement!
  expect([page.offsetWidth, page.offsetHeight]).toEqual([900, 450])
  const groups = new Set(api.groups.map((group) => group.id))
  for (const { element } of api.groups) expect([element.offsetWidth, element.offsetHeight]).toEqual([900, 450])
  store.addFromHeader('worktrees')
  store.moveTo(api.getPanel('worktrees')!, 'drawer')
  api.addGroup({ direction: 'right' })
  const later = api.groups.filter((group) => !groups.has(group.id))
  expect(later.length).toBeGreaterThan(0)
  for (const { element } of later) expect(element.offsetWidth).toBe(900)
})

it('leaves no empty place at the edge of the page when a drop there is undone', async () => {
  mounted = mountWorkbench({}, [], '#/terminals')
  const { api, store } = mounted
  const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
  for (const id of ['a', 'b', 'c']) store.openInstance('terminal', id, { title: id, beside: id === 'a' ? undefined : 'terminal:a' })
  await settled()
  const grid = () => JSON.stringify(api.toJSON().grid)
  const before = grid()
  const root = document.body.lastElementChild!
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1000, 800))
  dropZonesAsSeen(api, root)
  const dataTransfer = { items: [], types: [], setData: vi.fn(), setDragImage: vi.fn() }
  const tell = (type: string, at: Element) =>
    at.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer, clientX: 500, clientY: 797 }))
  tell('dragstart', root.querySelector('.dv-tab[data-tab-panel-id="terminal:b"]')!)
  const page = root.querySelector('.dv-dockview')!
  for (const type of ['dragenter', 'dragover', 'drop']) tell(type, page)
  await settled()
  expect(store.undoLabel()).toMatch(/^Moved b beside /)
  expect(grid()).not.toBe(before)
  store.undo()
  await settled()
  expect(api.groups.filter((group) => group.api.location.type === 'grid' && !group.panels.length)).toHaveLength(0)
  expect(grid()).toBe(before)
})
