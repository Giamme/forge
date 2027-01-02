// A drag on the canvas of Design and of SVG Studio: it is over once the pointer is let go, however fast the hand was. That both
// pan without being drawn anew. And a press on the edge of what is picked that turns out to be none.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Canvas as Board } from '../../../internal/extensions/builtin/design/view/canvas.js'
import { Canvas as Drawing } from '../../../internal/extensions/builtin/svg/view/canvas.js'

describe.each([['Design', Board], ['SVG Studio', Drawing]])('%s', (_, Canvas) => {
  let waiting
  let canvas
  beforeEach(() => {
    waiting = new Map()
    let n = 0
    vi.stubGlobal('requestAnimationFrame', (work) => (waiting.set(++n, work), n))
    vi.stubGlobal('cancelAnimationFrame', (one) => waiting.delete(one))
    const el = document.createElement('div')
    el.setPointerCapture = () => {}
    const held = { show: vi.fn() }
    const studio = { doc: held, board: held, gesture: null, draw() {}, now() {}, attempt: (work) => work() }
    canvas = Object.assign(Object.create(Canvas.prototype), { el, studio, stage: { world: ({ clientX: x, clientY: y }) => ({ x, y }) }, reach: () => false })
  })
  afterEach(() => vi.unstubAllGlobals())

  const event = (type, x, y) => Object.assign(new MouseEvent(type, { clientX: x, clientY: y }), { pointerId: 1 })
  const send = (type, x, y) => canvas.el.dispatchEvent(event(type, x, y))
  const frame = () => {
    const works = [...waiting.values()]
    waiting.clear()
    for (const work of works) work()
  }

  it('stays let go when the last move still waits for its frame', () => {
    const went = []
    const drop = vi.fn()
    canvas.drag(event('pointerdown', 0, 0), { move: ({ x, y }) => (went.push([x, y]), (canvas.studio.gesture = { kind: 'move' })), drop })
    send('pointermove', 20, 0)
    frame()
    send('pointermove', 40, 5)
    send('pointerup', 50, 6)
    expect(went).toEqual([[20, 0], [50, 6]])
    expect(drop).toHaveBeenCalledOnce()
    frame()
    send('pointermove', 90, 90)
    frame()
    expect(went).toHaveLength(2)
    expect(canvas.studio.gesture).toBe(null)
  })

  it('is over as well when its last move fails', () => {
    const seen = vi.fn((e) => e.preventDefault())
    window.addEventListener('error', seen)
    canvas.drag(event('pointerdown', 0, 0), {
      move: () => {
        canvas.studio.gesture = { kind: 'move' }
        throw new Error('no such place')
      },
    })
    send('pointermove', 20, 0)
    send('pointerup', 20, 0)
    window.removeEventListener('error', seen)
    expect(seen).toHaveBeenCalledOnce()
    expect(canvas.studio.gesture).toBe(null)
    expect(waiting.size).toBe(0)
  })
})

it.each([['Design', Board], ['SVG Studio', Drawing]])('%s pans and zooms what is on its canvas as a picture of it', (_, Canvas) => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const canvas = new Canvas({ draw() {}, now() {} }, document.createElement('div'))
  const picture = canvas.world.parentElement
  expect([picture.parentElement, picture.style.willChange]).toEqual([canvas.el, ''])
  canvas.stage.set({ x: 10, y: 10, zoom: 1 })
  canvas.stage.set({ x: 30, y: 15 })
  expect([picture.style.willChange, picture.style.transform]).toEqual(['transform', 'translate(20px, 5px)'])
  canvas.stage.stop()
  vi.unstubAllGlobals()
})

describe('a press on an edge that did not pull it', () => {
  const picks = () => ({ pick: vi.fn(), toggle: vi.fn() })
  const press = (x, y, keys = {}) => ({ clientX: x, clientY: y, ...keys })

  it('means what lies there in Design, and at the line itself nothing', () => {
    const [heading, words, main] = ['heading', 'words', 'main'].map((key) => ({ frame: 'home', key }))
    const studio = { ...picks(), picked: [heading] }
    let under = words
    const canvas = Object.assign(Object.create(Board.prototype), {
      studio, at: () => null, item: () => under, ownOf: () => ({ x: 0, y: 0, width: 100, height: 20 }),
      contains: (outer, item) => outer === item || outer === main,
      stage: { at: { zoom: 0.5 }, world: ({ clientX: x, clientY: y }) => ({ x: x * 2, y: y * 2 }) },
    })
    canvas.through(press(20, 11))
    expect(studio.pick).not.toHaveBeenCalled()
    canvas.through(press(20, 14))
    expect(studio.pick).toHaveBeenCalledExactlyOnceWith([words])
    canvas.through(press(20, 11, { shiftKey: true }))
    expect(studio.toggle).toHaveBeenCalledExactlyOnceWith(words)
    // What holds the picked thing lies under its edge everywhere: that is no other thing.
    for (under of [main, heading, null]) canvas.through(press(20, 14, { shiftKey: true }))
    expect(studio.toggle).toHaveBeenCalledOnce()
  })

  it('means what lies there in SVG Studio', () => {
    const studio = { ...picks(), picked: ['a'] }
    let under = 'b'
    const canvas = Object.assign(Object.create(Drawing.prototype), { studio, item: () => under, within: (key, one) => key === one })
    canvas.through(press(0, 0))
    expect(studio.pick).toHaveBeenLastCalledWith(['b'])
    canvas.through(press(0, 0, { shiftKey: true }))
    expect(studio.pick).toHaveBeenLastCalledWith(['a', 'b'])
    for (under of ['a', null]) canvas.through(press(0, 0))
    expect(studio.pick).toHaveBeenCalledTimes(2)
  })
})
