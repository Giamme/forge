// What the kit does on a Mac: Ctrl and a press are the right button there, and the keys have signs of their own.
import { beforeAll, expect, it, vi } from 'vitest'

let kit
beforeAll(async () => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
  kit = await import('../../../internal/extensions/kit/controls.js')
})

it('Ctrl and the left button are the right one on a Mac, for a page that reads event.button', () => {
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

it('keys have the signs of a Mac there, in a tooltip too', () => {
  expect(kit.onMac).toBe(true)
  expect(kit.caps('Ctrl Shift G')).toEqual(['⇧', '⌘', 'G'])
  const key = Object.assign(document.createElement('button'), { textContent: 'Group' })
  Object.assign(key.dataset, { tip: 'Group', keys: 'Ctrl G' })
  document.body.append(key)
  vi.useFakeTimers()
  key.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
  vi.runAllTimers()
  vi.useRealTimers()
  expect([...document.querySelectorAll('.fd-tip kbd')].map((one) => one.textContent)).toEqual(['⌘G']) // as the app's tips have it
})
