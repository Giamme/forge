import { afterEach, expect, it } from 'vitest'
import { heedPresses, keysAgain } from './pressed'

let stop: (() => void) | undefined
afterEach(() => stop?.())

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

it('leaves no mark behind when it stops', () => {
  stop = heedPresses(window)
  press()
  stop()
  expect(pressed()).toBe(false)
  press()
  expect(pressed()).toBe(false)
})
