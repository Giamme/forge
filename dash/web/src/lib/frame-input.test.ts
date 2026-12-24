import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { givenTo, hearHead, inputFor, isPressed, isWith, lastInputIn, pressedIn, watchInput } from './frame-input'

// The focus as the browser moves it, which jsdom does not do for frames, and the page's activation.
let active: Element | null = null
let activated = false
beforeEach(() => {
  Object.defineProperty(document, 'activeElement', { configurable: true, get: () => active ?? document.body })
  Object.defineProperty(navigator, 'userActivation', { configurable: true, get: () => ({ isActive: activated, hasBeenActive: true }) })
  watchInput()
})
afterEach(() => {
  delete (document as unknown as Record<string, unknown>).activeElement
  delete (navigator as unknown as Record<string, unknown>).userActivation
  document.body.innerHTML = ''
  active = null
  activated = false
  vi.useRealTimers()
})

const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

function frame(extension?: string): HTMLIFrameElement {
  const f = document.createElement('iframe')
  if (extension) f.dataset.extension = extension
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
  it('is no page that is out of sight, though it can take the focus by itself', async () => {
    const hidden = frame()
    let seen = false
    hidden.checkVisibility = () => seen
    await clickInto(hidden)
    expect(lastInputIn(hidden)).toBe(false)
    // What was pressed in it before counts on: a link may open once its page is behind another one.
    seen = true
    await clickInto(hidden)
    seen = false
    active = null
    expect(lastInputIn(hidden)).toBe(true)
  })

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
  })
})

describe('the extension the person is at', () => {
  it('is that of the page they pressed in last, for each of its pages, however long ago', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    const [canvas, layers, other] = [frame('draw'), frame('draw'), frame('notes')]
    expect(isWith(canvas)).toBe(false)
    await clickInto(canvas)
    vi.advanceTimersByTime(60_000)
    expect([canvas, layers, other].map(isWith)).toEqual([true, true, false])
    // A dialog of the app's has the focus for a moment.
    active = null
    expect(isWith(layers)).toBe(true)
    await clickInto(other)
    expect([canvas, layers, other].map(isWith)).toEqual([false, false, true])
    window.dispatchEvent(new PointerEvent('pointerdown'))
    active = null
    expect([canvas, layers, other].map(isWith)).toEqual([false, false, false])
  })

  it('is the one whose entry they picked on the app’s page, until they press something elsewhere', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    const [canvas, layers, other] = [frame('draw'), frame('draw'), frame('notes')]
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    inputFor(canvas)
    vi.advanceTimersByTime(60_000)
    expect([canvas, layers, other].map(isWith)).toEqual([true, true, false])
    await clickInto(other)
    expect([canvas, layers, other].map(isWith)).toEqual([false, false, true])
  })

  it('is not one whose page the app only showed them', () => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout'] })
    const canvas = frame('draw')
    window.dispatchEvent(new PointerEvent('pointerdown'))
    activated = true
    givenTo(canvas)
    active = canvas
    window.dispatchEvent(new FocusEvent('blur'))
    vi.advanceTimersByTime(1)
    expect(isWith(canvas)).toBe(false)
  })
})

describe('a frame that the app gave the keys', () => {
  // opened is a frame whose page the user just went to: a press on the page, and then the app gives it the focus.
  const opened = (extension: string, f = frame(extension)) => {
    window.dispatchEvent(new FocusEvent('focus'))
    window.dispatchEvent(new PointerEvent('pointerdown'))
    window.dispatchEvent(new PointerEvent('pointerup'))
    activated = true
    givenTo(f)
    active = f
    window.dispatchEvent(new FocusEvent('blur'))
    f.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    vi.advanceTimersByTime(1)
    return f
  }
  const says = (userActivation?: { isActive: boolean }) => Object.defineProperty(new MessageEvent('message'), 'userActivation', { value: userActivation ?? null })
  const said = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'userActivation')!
  const otherBrowser = () => delete (MessageEvent.prototype as unknown as Record<string, unknown>).userActivation
  beforeEach(() => vi.useFakeTimers({ toFake: ['performance', 'setTimeout'] }))
  afterEach(() => Object.defineProperty(MessageEvent.prototype, 'userActivation', said))

  it('was not pressed in: in Chrome until the browser says so of a message', () => {
    const f = opened('one')
    expect(lastInputIn(f)).toBe(false)
    pressedIn(f, says()) // the page's own word alone
    pressedIn(f, says({ isActive: false }))
    expect(lastInputIn(f)).toBe(false)
    pressedIn(f, says({ isActive: true }))
    expect(lastInputIn(f)).toBe(true)
  })

  it('shows by the time elsewhere: once no press from before can keep the page active, it was one there', () => {
    otherBrowser()
    const f = opened('two')
    pressedIn(f, says()) // no page of it was pressed yet
    expect(lastInputIn(f)).toBe('soon')
    vi.advanceTimersByTime(4900)
    expect(lastInputIn(f)).toBe('soon')
    activated = false // nobody did
    vi.advanceTimersByTime(200)
    expect(lastInputIn(f)).toBe(false)
    activated = true
    expect(lastInputIn(f)).toBe(true)
    // A page's own word is worth nothing later either, and until it is known nobody is taken away for it.
    const again = opened('two')
    pressedIn(again, says())
    expect([lastInputIn(again), isWith(again)]).toEqual(['soon', false])
  })

  // begins has a page come in a frame: the script at its head says so, with its end of a channel, and tells of presses there.
  const begins = (f: HTMLIFrameElement) => {
    const { port1, port2 } = new MessageChannel()
    window.dispatchEvent(new MessageEvent('message', { data: { forge: 'here' }, source: f.contentWindow, ports: [port2] }))
    return { press: (key: boolean) => port2.onmessage?.(new MessageEvent('message', { data: key })), close: () => port1.close() }
  }

  it('was pressed in as soon as the head of its page says so elsewhere, and not before', () => {
    otherBrowser()
    const f = frame('ten')
    const head = begins(f)
    opened('ten', f)
    const heard = vi.fn()
    hearHead(f, heard)
    pressedIn(f, says()) // the page's own word
    expect([lastInputIn(f), isWith(f), isPressed(f, says())]).toEqual([false, false, false])
    head.press(false)
    expect([lastInputIn(f), isWith(f)]).toEqual([true, true])
    head.press(true)
    expect(heard.mock.calls).toEqual([[false], [true]])
    head.close()
  })

  it('hears no channel that a page brings itself, nor the first one once the page came again', () => {
    otherBrowser()
    const f = frame('eleven')
    const [head, own] = [begins(f), begins(f)]
    opened('eleven', f)
    hearHead(f, vi.fn())
    own.press(false)
    head.press(false)
    expect([lastInputIn(f), isWith(f), isPressed(f, says())]).toEqual(['soon', false, true])
    head.close()
    own.close()
  })

  it('is left out by a press in the frame that opened it', () => {
    otherBrowser()
    const [f, g] = [opened('four'), frame('five')]
    vi.advanceTimersByTime(60_000)
    activated = true // a press in f, whose page has g opened
    givenTo(g)
    active = g
    g.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(lastInputIn(g)).toBe('soon')
    expect(lastInputIn(f)).toBe(false)
  })

  // through is the browser passing the focus through the window, as that opens or comes to the front: it says at first
  // that nothing there has it, or that the frame does.
  const through = (f: HTMLIFrameElement, first: Element | null = null) => {
    active = first
    window.dispatchEvent(new FocusEvent('focus'))
    active = f
    window.dispatchEvent(new FocusEvent('blur'))
    vi.advanceTimersByTime(1)
  }

  it('was not pressed in when its window opens or comes to the front', () => {
    const f = opened('seven')
    through(f)
    through(f, f)
    through(f)
    expect(lastInputIn(f)).toBe(false)
    // In another window of the app meanwhile, and back.
    window.dispatchEvent(new PointerEvent('pointerdown'))
    through(f, f)
    expect(lastInputIn(f)).toBe(false)
    pressedIn(f, says({ isActive: true })) // the press that brought it there may be one in the frame
    through(f, f)
    expect(lastInputIn(f)).toBe(true)
  })

  it('was pressed in once the focus goes there again from something on the page', async () => {
    const f = opened('eight')
    vi.advanceTimersByTime(10)
    window.dispatchEvent(new PointerEvent('pointerdown'))
    through(f)
    expect(lastInputIn(f)).toBe(true)

    // The same after the keys went from the frame to a field of the page, which has no press then.
    const g = opened('nine')
    const field = document.body.appendChild(document.createElement('input'))
    active = null
    window.dispatchEvent(new FocusEvent('focus'))
    active = field
    field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    active = g
    window.dispatchEvent(new FocusEvent('blur'))
    vi.advanceTimersByTime(1)
    expect(lastInputIn(g)).toBe(true)
  })

  it('has them back from a menu as it had them before', () => {
    otherBrowser()
    const f = opened('six')
    const back = () => {
      window.dispatchEvent(new FocusEvent('focus'))
      active = null
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      givenTo(f, true)
      active = f
      window.dispatchEvent(new FocusEvent('blur'))
      vi.advanceTimersByTime(1)
    }
    back()
    expect(lastInputIn(f)).toBe('soon') // it opened the menu by itself
    vi.advanceTimersByTime(6000)
    expect(lastInputIn(f)).toBe(true)
    back()
    expect(lastInputIn(f)).toBe(true)
  })
})
