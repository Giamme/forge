// What the browser gave the app of a press on an extension's frame: the frame hears of it, and the app does not take it
// for a press of its own.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lastInputIn, watchInput } from '@/lib/frame-input'
import { strayPresses } from './stray-press'

let row: HTMLElement
let frame: HTMLIFrameElement
let off: () => void
const tell = vi.fn()
const onRow = vi.fn()
const giveKeys = vi.fn()
const NO_KEYS = { ctrl: false, alt: false, shift: false, meta: false }
beforeEach(() => {
  watchInput()
  row = document.createElement('div')
  for (const type of ['mousedown', 'click', 'contextmenu']) row.addEventListener(type, onRow)
  frame = document.createElement('iframe')
  vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 50, 200, 400))
  vi.spyOn(frame, 'contentWindow', 'get').mockReturnValue({ focus: giveKeys } as unknown as Window)
  row.append(frame)
  document.body.append(row)
  off = strayPresses(frame, tell)
})
afterEach(() => {
  off()
  row.remove()
  vi.clearAllMocks()
})

function hears(type: string, clientX: number, clientY: number, more: MouseEventInit = {}) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY, detail: 1, ...more })
  frame.dispatchEvent(event)
  return event
}

describe("a press that comes to a frame's element", () => {
  it('is told with its place as shares of the frame, which gets the keys, and counts as one in the frame', () => {
    window.dispatchEvent(new PointerEvent('pointerdown'))
    expect(lastInputIn(frame)).toBe(false)
    hears('mousedown', 150, 150)
    expect(tell.mock.calls).toEqual([[{ type: 'mousedown', button: 0, times: 1, x: 0.25, y: 0.25, ...NO_KEYS }]])
    expect(giveKeys).toHaveBeenCalledOnce()
    expect(lastInputIn(frame)).toBe(true)
    hears('click', 300, 450, { ctrlKey: true, shiftKey: true })
    expect(tell).toHaveBeenLastCalledWith({ type: 'click', button: 0, times: 1, x: 1, y: 1, ctrl: true, alt: false, shift: true, meta: false })
    hears('dblclick', 100, 50, { detail: 2 })
    expect(tell).toHaveBeenLastCalledWith({ type: 'dblclick', button: 0, times: 2, x: 0, y: 0, ...NO_KEYS })
    expect(giveKeys).toHaveBeenCalledOnce()
  })

  it('is none on what the frame stands in, and opens no menu of the app’s page', () => {
    expect(['mousedown', 'click', 'contextmenu'].map((type) => hears(type, 150, 150, { button: 2 }).defaultPrevented)).toEqual([true, true, true])
    expect(tell).toHaveBeenLastCalledWith({ type: 'contextmenu', button: 2, times: 1, x: 0.25, y: 0.25, ...NO_KEYS })
    expect(onRow).not.toHaveBeenCalled()
    off()
    hears('click', 150, 150)
    expect(tell).toHaveBeenCalledTimes(3)
    expect(onRow).toHaveBeenCalledOnce()
  })
})
