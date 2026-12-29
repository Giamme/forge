// What WebKit leaves out around a drag of the browser's own, and what the kit makes of it (kit/drags.js). jsdom lets nobody
// say that an event is the browser's, so the window here is a stand-in, which hands the events of WebKit to who listens.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mendDrags } from '../../../internal/extensions/kit/drags.js'

class DragEvent extends Event {
  constructor(type, init) {
    super(type, init)
    this.dataTransfer = init.dataTransfer
  }
}

let early, late, stop
beforeEach(() => {
  early = {}
  late = {}
  const list = (capture) => (capture ? early : late)
  stop = mendDrags({
    PointerEvent,
    DragEvent,
    addEventListener: (type, heard, capture) => (list(capture)[type] = heard),
    removeEventListener: (type, heard, capture) => list(capture)[type] === heard && delete list(capture)[type],
  })
  document.body.innerHTML = '<div id="around"><button id="key">Key</button></div>'
})

const key = () => document.getElementById('key')
const around = () => document.getElementById('around')

// sent is an event of the browser's as it comes to the window, over the key.
const sent = (type, more, on = key()) => {
  const event = {
    type,
    composedPath: () => [on],
    isTrusted: true,
    pointerType: 'mouse',
    pointerId: 1,
    button: 0,
    buttons: 1,
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX: 40,
    clientY: 12,
    pressure: 0.5,
    shiftKey: true,
    stopImmediatePropagation: vi.fn(),
    preventDefault: vi.fn(),
    ...more,
  }
  early[type]?.(event)
  late[type]?.(event)
  return event
}
const moved = () => sent('pointermove', { button: -1, buttons: 0 })

describe('the press after a drag', () => {
  it('has its pointerdown again, with all that the browser said of it', () => {
    const heard = vi.fn()
    around().addEventListener('pointerdown', heard)
    const move = sent('pointermove')
    expect(heard).toHaveBeenCalledTimes(1)
    const [down] = heard.mock.calls[0]
    expect(down.target).toBe(key())
    expect(down).toMatchObject({ button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', clientX: 40, clientY: 12, pressure: 0.5, shiftKey: true, cancelable: true })
    expect(move.stopImmediatePropagation).toHaveBeenCalled() // it was no move
    // The mouse's own events go on.
    expect(sent('mousedown').stopImmediatePropagation).not.toHaveBeenCalled()
    // The other buttons too, each with its bit.
    sent('pointermove', { button: 2, buttons: 2 })
    sent('pointermove', { button: 1, buttons: 4 })
    expect(heard).toHaveBeenCalledTimes(3)
  })

  it('goes to what lies in a shadow root, which hears of it as from the browser', () => {
    const inner = around().attachShadow({ mode: 'open' }).appendChild(document.createElement('i'))
    const heard = vi.fn((event) => [event.target, event.composedPath()[0]])
    around().addEventListener('pointerdown', heard)
    sent('pointermove', {}, inner)
    expect(heard).toHaveReturnedWith([around(), inner])
  })

  it('is made of no other move', () => {
    const heard = vi.fn()
    key().addEventListener('pointerdown', heard)
    moved()
    sent('pointermove', { button: -1, buttons: 1 }) // with the button held
    sent('pointermove', { button: 2, buttons: 3 }) // a second button beside the one that is held
    sent('pointermove', { button: 2, buttons: 1 }) // and up again
    sent('pointermove', { button: 0, buttons: 0 })
    sent('pointermove', { pointerType: 'pen' })
    sent('pointermove', { isTrusted: false }) // the app's own
    expect(heard).not.toHaveBeenCalled()
  })

  it('has no events of the mouse where its pointerdown was prevented, and the next one has them', () => {
    key().addEventListener('pointerdown', (event) => event.preventDefault(), { once: true })
    sent('pointermove')
    for (const type of ['mousedown', 'mouseup']) {
      const event = sent(type)
      expect(event.stopImmediatePropagation).toHaveBeenCalled()
      expect(event.preventDefault).toHaveBeenCalled() // so the keyboard stays where it is
    }
    expect(sent('mousedown').stopImmediatePropagation).not.toHaveBeenCalled()
  })
})

describe('the end of a drag that nothing took', () => {
  const dataTransfer = { dropEffect: 'none' }
  let ended
  beforeEach(() => {
    ended = vi.fn()
    around().addEventListener('dragend', ended)
  })

  it('is told once the pointer moves again', () => {
    sent('dragstart', { dataTransfer })
    moved() // WebKit's stray move, as the drag starts
    sent('dragover')
    moved()
    moved()
    expect(ended).not.toHaveBeenCalled()
    moved()
    expect(ended).toHaveBeenCalledTimes(1)
    expect(ended.mock.calls[0][0]).toMatchObject({ target: key(), dataTransfer })
    for (let i = 0; i < 9; i++) moved()
    expect(ended).toHaveBeenCalledTimes(1)
  })

  it('is told before the next press, whichever way that comes', () => {
    const heard = []
    around().addEventListener('dragend', () => heard.push('end'))
    around().addEventListener('pointerdown', () => heard.push('press'))
    sent('dragstart', { dataTransfer })
    sent('pointermove')
    expect(heard).toEqual(['end', 'press'])
    sent('dragstart', { dataTransfer })
    sent('pointerdown')
    expect(heard).toEqual(['end', 'press', 'end'])
  })

  it('is not told again where the browser told it, nor of a drag that was prevented or the page’s own', () => {
    sent('dragstart', { dataTransfer })
    sent('dragend')
    sent('dragstart', { dataTransfer, defaultPrevented: true })
    sent('dragstart', { dataTransfer, isTrusted: false })
    for (let i = 0; i < 9; i++) moved()
    expect(ended).not.toHaveBeenCalled()
  })
})

it('hears nothing any more once it is stopped', () => {
  expect(Object.keys(late)).toEqual(['dragstart']) // after whoever may prevent it
  stop()
  expect([early, late]).toEqual([{}, {}])
})
