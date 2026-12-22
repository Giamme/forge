import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inputFor, lastInputIn, watchInput } from './frame-input'

// The focus as the browser moves it, which jsdom does not do for frames.
let active: Element | null = null
beforeEach(() => {
  Object.defineProperty(document, 'activeElement', { configurable: true, get: () => active ?? document.body })
  watchInput()
})
afterEach(() => {
  delete (document as unknown as Record<string, unknown>).activeElement
  document.body.innerHTML = ''
  active = null
})

const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

function frame(): HTMLIFrameElement {
  const f = document.createElement('iframe')
  document.body.append(f)
  return f
}

// clickInto is a click in frame f: the page's window blurs, and f has the page's focus.
async function clickInto(f: HTMLIFrameElement) {
  active = f
  window.dispatchEvent(new FocusEvent('blur'))
  await tick()
}

describe('where the last input went', () => {
  it('stays in the frame clicked when the app gives the focus back to the page', async () => {
    const a = frame()
    const field = document.createElement('input')
    document.body.append(field)
    expect(lastInputIn(a)).toBe(false)
    await clickInto(a)
    expect(lastInputIn(a)).toBe(true)
    // A closing palette puts the focus back on its opener: no input of the user's.
    active = field
    expect(lastInputIn(a)).toBe(true)
    // The user's own click or key in the page ends it.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }))
    expect(lastInputIn(a)).toBe(false)
  })

  it('belongs to the frame that has the focus, never to another', async () => {
    const a = frame()
    const b = frame()
    await clickInto(a)
    active = b // from frame to frame the page's window does not blur again
    b.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(lastInputIn(a)).toBe(false)
    expect(lastInputIn(b)).toBe(true)
    active = null
    expect(lastInputIn(b)).toBe(true)
    expect(lastInputIn(a)).toBe(false)
    window.dispatchEvent(new PointerEvent('pointerdown'))
    expect(lastInputIn(b)).toBe(false)
  })

  it('is a frame’s whose own entry the user picked on the page, wherever the focus goes then, for a moment', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    const [a, b] = [frame(), frame()]
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    inputFor(a)
    active = b // the palette was opened from there, and gives the focus back
    expect(lastInputIn(a)).toBe(true)
    window.dispatchEvent(new PointerEvent('pointerdown'))
    expect(lastInputIn(a)).toBe(false)
    inputFor(a)
    vi.advanceTimersByTime(5000)
    expect(lastInputIn(a)).toBe(false)
    vi.useRealTimers()
  })
})
