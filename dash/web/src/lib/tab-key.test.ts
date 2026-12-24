import { afterEach, expect, it } from 'vitest'
import { nameTab } from './tab-key'

let stop: (() => void) | undefined
afterEach(() => stop?.())

const heard = (init: KeyboardEventInit) => {
  let key = ''
  document.body.addEventListener('keydown', (event) => (key = event.key), { once: true, capture: true })
  document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }))
  return key
}

it('gives Shift and Tab the name that WebKit on Linux does not know', () => {
  expect(heard({ key: 'Unidentified', code: 'Tab', shiftKey: true })).toBe('Unidentified')
  stop = nameTab(window)
  expect(heard({ key: 'Unidentified', code: 'Tab', shiftKey: true })).toBe('Tab')
  expect(heard({ key: 'Unidentified', code: 'F13' })).toBe('Unidentified')
  expect(heard({ key: 'a', code: 'KeyA' })).toBe('a')
})
