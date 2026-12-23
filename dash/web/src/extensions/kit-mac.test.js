// What the kit does on a Mac, where Ctrl and a press are the right button.
import { expect, it, vi } from 'vitest'

it('Ctrl and the left button are the right one on a Mac, for a page that reads event.button', async () => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
  await import('../../../internal/extensions/kit/controls.js')
  const heard = []
  const button = document.body.appendChild(document.createElement('button'))
  for (const type of ['pointerdown', 'mousedown']) button.addEventListener(type, (event) => heard.push(event.button))
  const press = (how) => ['pointerdown', 'mousedown'].forEach((type) => button.dispatchEvent(new MouseEvent(type, { bubbles: true, ...how })))
  press({ ctrlKey: true })
  press({ metaKey: true })
  press({})
  press({ button: 2 })
  expect(heard).toEqual([2, 2, 0, 0, 0, 0, 2, 2])
})
