// The keys, once an extension's page is out of sight: it may take them by itself for as long as the last press in it
// counts, and they go back to what had them.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { staysOut } from './out-of-sight'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
})

function setUp() {
  const frame = document.body.appendChild(document.createElement('iframe'))
  const field = document.body.appendChild(document.createElement('input'))
  const often = vi.fn()
  // As a browser does it. jsdom takes the focus from no frame.
  frame.blur = () => {
    const other = document.body.appendChild(document.createElement('input'))
    other.focus()
    other.remove()
  }
  frame.focus()
  const stop = staysOut(frame, often)
  return { frame, field, often, stop }
}
// takes has the page take the keys, and answers who has them a moment later.
const takes = (frame: HTMLIFrameElement) => {
  frame.focus()
  vi.advanceTimersByTime(100)
  return document.activeElement
}

it('have to leave it, and go back to where they were when it takes them', () => {
  const { frame, field, often } = setUp()
  expect(document.activeElement).toBe(document.body)
  expect(takes(frame)).toBe(document.body)
  field.focus()
  vi.advanceTimersByTime(100)
  expect(takes(frame)).toBe(field)
  expect(often).not.toHaveBeenCalled()
  // Five seconds after the last key that it can have got, a browser lets it take them no more: nobody looks any longer.
  vi.advanceTimersByTime(5100)
  expect(takes(frame)).toBe(frame)
})

it('are not its own when it is in sight again', () => {
  const { frame, stop } = setUp()
  stop()
  expect(takes(frame)).toBe(frame)
})

it('are taken too often', () => {
  const { frame, field, often } = setUp()
  field.focus()
  vi.advanceTimersByTime(100)
  for (let i = 0; i < 3; i++) expect(takes(frame)).toBe(field)
  expect(often).not.toHaveBeenCalled()
  takes(frame)
  expect(often).toHaveBeenCalledTimes(1)
})
