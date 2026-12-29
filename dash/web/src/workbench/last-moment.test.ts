// What a page gets that is left: a moment to write what it has begun, and more when it says that it is not saved.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { BridgeHost, Left } from '@/lib/bridge-host'
import { clearFace, setFace, type PanelFace } from '@/lib/panel-face'
import { askBeforeClosing, lastMoment } from './last-moment'

const proto = Element.prototype as unknown as Record<string, unknown>
beforeEach(() => {
  vi.useFakeTimers()
  proto.moveBefore = Element.prototype.insertBefore // jsdom has none
})
afterEach(() => {
  vi.runAllTimers()
  vi.useRealTimers()
  delete proto.moveBefore
  document.body.replaceChildren()
})

// leave has a page's frame taken over, and answers what its kit says from there on.
function leave(first: (frame: HTMLIFrameElement) => void = () => {}) {
  const frame = document.body.appendChild(document.createElement('iframe'))
  frame.title = 'Notes'
  frame.dataset.extension = 'notes'
  let says = (how: Left) => void how
  const host = { leave: vi.fn((told: typeof says) => (says = told)), close: vi.fn() }
  const late = vi.fn()
  first(frame)
  const taken = lastMoment(frame, host as unknown as BridgeHost, late)
  return { frame, host, late, taken, says: (more: boolean, unsaved = false) => says({ more, unsaved }) }
}

it('lives on out of sight until its page is done', () => {
  const { frame, host, taken, says } = leave()
  expect(taken).toBe(true)
  expect(frame.parentElement).toMatchObject({ id: 'extension-pages-left', inert: true })
  expect(document.querySelector('iframe[title], iframe[data-extension]')).toBeNull() // the one in the panel is meant
  says(true)
  vi.advanceTimersByTime(4000)
  expect([frame.isConnected, host.close.mock.calls.length]).toEqual([true, 0])
  says(false)
  expect([frame.isConnected, host.close.mock.calls.length]).toEqual([false, 1])
})

it('takes no keys with it, and ends when it goes on taking them', () => {
  const field = document.body.appendChild(document.createElement('input'))
  const { frame, host, says } = leave((frame) => frame.focus())
  expect(document.activeElement).toBe(document.body)
  field.focus()
  says(true, true)
  for (let i = 0; i < 4 && frame.isConnected; i++) {
    vi.advanceTimersByTime(100)
    expect(document.activeElement).toBe(field)
    frame.focus()
  }
  vi.advanceTimersByTime(100)
  expect([frame.isConnected, host.close.mock.calls.length]).toEqual([false, 1])
})

it('goes after some seconds when its page says nothing or does not come to an end, and not while it is busy', () => {
  const stuck = leave()
  const busy = leave()
  vi.advanceTimersByTime(4900)
  expect([stuck, busy].map(({ frame }) => frame.isConnected)).toEqual([true, true])
  busy.says(true)
  vi.advanceTimersByTime(100)
  expect([stuck.frame.isConnected, stuck.host.close.mock.calls.length]).toEqual([false, 1])
  expect(busy.frame.isConnected).toBe(true)
  const endless = leave()
  endless.says(true)
  vi.advanceTimersByTime(5000)
  expect([endless.frame.isConnected, endless.late.mock.calls.length]).toEqual([false, 0])
})

it('has ten minutes while it is not saved: the app says so, and the browser asks before the window closes', () => {
  const stop = askBeforeClosing()
  const asks = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  const { frame, late, says } = leave()
  expect(asks()).toBe(false)
  says(true, true)
  expect(asks()).toBe(true)
  vi.advanceTimersByTime(5000)
  expect(late).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(300_000)
  expect(frame.isConnected).toBe(true)
  says(true)
  expect(asks()).toBe(false)
  says(false)
  expect([frame.isConnected, late.mock.calls.length]).toEqual([false, 1])

  const never = leave()
  never.says(true, true)
  vi.advanceTimersByTime(600_000)
  expect([never.frame.isConnected, asks()]).toEqual([false, false])

  // The same for one that is still in its panel.
  setFace('ext.notes.main', { dirty: true } as PanelFace)
  expect(asks()).toBe(true)
  clearFace('ext.notes.main')
  expect(asks()).toBe(false)
  stop()
})

it('ends at once where the browser cannot move a frame, and where its place is gone already', () => {
  delete proto.moveBefore
  const old = leave()
  expect([old.taken, old.host.leave.mock.calls.length, old.frame.title]).toEqual([false, 0, 'Notes'])
  proto.moveBefore = Element.prototype.insertBefore
  const frame = document.createElement('iframe')
  expect(lastMoment(frame, {} as BridgeHost, () => {})).toBe(false)
})
