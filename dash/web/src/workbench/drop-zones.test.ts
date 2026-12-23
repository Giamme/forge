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
