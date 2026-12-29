import { afterEach, expect, it } from 'vitest'
import { heedPresses, keysAgain } from './pressed'

let stop: (() => void) | undefined
afterEach(() => {
  stop?.()
  delete document.documentElement.dataset.pressed
})

const pressed = () => 'pressed' in document.documentElement.dataset
const press = () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
const key = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))

it('marks the page from a press until the next key', () => {
  stop = heedPresses(window)
  expect(pressed()).toBe(false)
  press()
  expect(pressed()).toBe(true)
  key()
  expect(pressed()).toBe(false)
})

it('hears of it before what moves the focus for it, and of a key from elsewhere', () => {
  stop = heedPresses(window)
  const seen: boolean[] = []
  const see = () => seen.push(pressed())
  document.body.addEventListener('pointerdown', see)
  document.body.addEventListener('keydown', see)
  press()
  key()
  expect(seen).toEqual([true, false])
  press()
  keysAgain(document)
  expect(pressed()).toBe(false)
  document.body.removeEventListener('pointerdown', see)
  document.body.removeEventListener('keydown', see)
})

// The page has it from its start on (index.html). In development React undoes and does each effect again.
it('leaves the mark as it is when it stops, for who listens next', () => {
  document.documentElement.dataset.pressed = ''
  heedPresses(window)()
  expect(pressed()).toBe(true)
  key() // nobody hears of it
  expect(pressed()).toBe(true)
  stop = heedPresses(window)
  key()
  expect(pressed()).toBe(false)
})
