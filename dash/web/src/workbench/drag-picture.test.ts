// What follows the pointer as a panel or a tile is dragged by the empty part of its head.
import { afterEach, expect, it, vi } from 'vitest'
import { mountWorkbench, type Mounted } from '@/test/workbench'
import { carry, dragPictures } from './drag-picture'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.unmount()
  mounted = undefined
})

// drag starts a drag of a group by its head, and answers the picture that the browser would take.
function drag(group: Mounted['api']['groups'][number]) {
  const taken: Element[] = []
  const dataTransfer = { items: [], types: [], setData: vi.fn(), setDragImage: (picture: Element) => taken.push(picture.cloneNode(true) as Element) }
  group.element.querySelector('.dv-void-container')!.dispatchEvent(Object.assign(new Event('dragstart', { bubbles: true, cancelable: true }), { dataTransfer }))
  expect(taken).toHaveLength(1)
  return taken[0]!.textContent
}

it('says what the front tab says, and how many tabs come with it', () => {
  mounted = mountWorkbench({}, [], '#/home')
  const { api } = mounted
  dragPictures(api)
  const alone = api.addPanel({ id: 'one', component: 'one', title: 'One', position: { direction: 'right' } })
  expect(drag(alone.group)).toBe('One')
  // A tab says more than its panel's title: a terminal's says its folder too.
  alone.group.element.querySelector('.dv-active-tab')!.setAttribute('aria-label', 'claude · payments-api')
  expect(drag(alone.group)).toBe('claude · payments-api')
  api.addPanel({ id: 'two', component: 'two', title: 'Two', position: { referencePanel: alone } })
  api.addPanel({ id: 'three', component: 'three', title: 'Three', position: { referencePanel: alone } })
  expect(drag(alone.group)).toBe('Three and 2 more')
})

it('is the same tile for a tab of the page and a terminal of the sidebar, taken while it stands on the page', async () => {
  const link = document.body.appendChild(document.createElement('a'))
  const taken: string[] = []
  const setDragImage = (picture: Element, x: number, y: number) => taken.push(`${picture.isConnected} ${picture.textContent} ${x} ${y}`)
  carry({ currentTarget: link, dataTransfer: { setDragImage } as unknown as DataTransfer }, 'Problems')
  expect(taken).toEqual(['true Problems 30 -10'])
  await vi.waitFor(() => expect(document.querySelector('[data-slot="drag-picture"]')).toBeNull())
  link.remove()
})
