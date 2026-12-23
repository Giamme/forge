// A drag on the canvas of Design and of SVG Studio: it is over once the pointer is let go, however fast the hand was.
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
