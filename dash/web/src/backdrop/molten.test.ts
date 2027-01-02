// The metal in letters, without a page to draw it on: what its numbers do, and that only what changed is drawn.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cast } from './cast'
import type { Order } from './cast-worker'
import type { Effect, Look } from './effect'
import { cutSigns, letters } from './letters'
import { AWAY, metal } from './metal'
import { molten } from './molten'

const nobody = { x: AWAY, y: AWAY, wasX: AWAY, wasY: AWAY, there: 0 }
const at = (x: number, y: number) => ({ x, y, wasX: x - 4, wasY: y, there: 1 })

describe('the metal', () => {
  const warmest = (iron: ReturnType<typeof metal>, x: number, y: number) => iron.heat[Math.floor(y / iron.cell) * iron.wide + Math.floor(x / iron.cell)]

  it('grows hot under the pointer, throws light from there, and cools again', () => {
    const iron = metal(800, 480)
    for (let i = 0; i < 60; i++) iron.step(0.033, at(400, 240), [])
    const hot = warmest(iron, 400, 240)
    expect(hot).toBeGreaterThan(0.6)
    iron.form()
    const light = iron.light[Math.floor(240 / iron.cell) * iron.wide + Math.floor(520 / iron.cell)]
    expect(light).toBeGreaterThan(0.05)
    for (let i = 0; i < 200; i++) iron.step(0.1, nobody, [])
    expect(warmest(iron, 400, 240)).toBeLessThan(hot / 2)
  })

  it('stays within its bounds, whatever a hand does', () => {
    const iron = metal(400, 300)
    for (let i = 0; i < 200; i++) iron.step(i % 7 ? 0.1 : 0.004, { ...at((i * 971) % 400, (i * 613) % 300), wasX: (i * 331) % 400 }, i % 5 ? [] : [{ x: 200, y: 150 }])
    iron.form()
    for (const sheet of [iron.heat, iron.light, iron.foldX, iron.live, iron.fine]) expect(sheet.every(Number.isFinite)).toBe(true)
    expect(Math.min(...iron.heat)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...iron.heat)).toBeLessThanOrEqual(1)
  })
})

// A canvas that says what it was asked for and what was put on it. Each sign that is drawn has a little more ink than the one
// before it.
const asked: string[] = []
let sent: number[][] = []

beforeEach(() => {
  asked.length = 0
  sent = []
  vi.stubGlobal('ImageData', class {
    constructor(
      readonly data: Uint8ClampedArray,
      readonly width: number,
      readonly height: number,
    ) {
      if (data.length !== width * height * 4) throw new Error('not as many dots as it is large')
    }
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => {
    asked.push(kind)
    const nothing = () => {}
    return {
      getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => (((i >> 2) % width) / width) * 255) }),
      putImageData: ({ width, height }: ImageData, x: number, y: number) => void sent.push([x, y, width, height]),
      ...Object.fromEntries(['fillRect', 'save', 'beginPath', 'rect', 'clip', 'fillText', 'restore'].map((name) => [name, nothing])),
    }
  }) as never)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the letters', () => {
  it('draws a place only when it is to look otherwise, and gives no more than the lines that it is in', () => {
    const page = letters(cutSigns(8, 14)!, 10, 10, 8, 14)
    const [ink, white, black] = [new Float32Array(6).fill(0.5), new Float32Array([255, 255, 255]), new Float32Array(3)]
    for (let i = 0; i < 100; i++) page.put(i, ink, white, black)
    const first = page.changed()
    expect(first.pieces).toEqual([{ x: 0, y: 0, width: 80, height: 140 }])
    expect(first.dots).toHaveLength(80 * 140 * 4)
    const red = new Set([23, 25, 34, 71])
    for (let i = 0; i < 100; i++) page.put(i, ink, red.has(i) ? new Float32Array([255, 0, 0]) : white, black)
    const second = page.changed(first.dots.buffer)
    expect(second.pieces).toEqual([
      { x: 24, y: 28, width: 24, height: 28 },
      { x: 8, y: 98, width: 8, height: 14 },
    ])
    expect(second.dots).toHaveLength((24 * 28 + 8 * 14) * 4)
    expect(second.dots.buffer).toBe(first.dots.buffer) // the room is used again
    const reddest = Math.max(...[...second.dots].filter((_, i) => i % 4 === 0).map((red, i) => red - second.dots[i * 4 + 1]))
    expect(reddest).toBeGreaterThan(100)
    page.put(5, ink, white, black)
    expect(page.changed()).toMatchObject({ pieces: [], dots: { length: 0 } })
  })
})

// Aside is a worker that answers when it is told to. It does the same as the app's own (cast-worker.ts).
class Aside {
  static all: Aside[] = []
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  told: Order[] = []
  ended = false
  private metal = cast()
  constructor() {
    Aside.all.push(this)
  }
  postMessage(order: Order) {
    this.told.push(order)
  }
  terminate() {
    this.ended = true
  }
  works() {
    for (const order of this.told.splice(0)) {
      if ('look' in order) this.metal.lay(order.look, order.size, order.signs)
      else if ('dt' in order) this.onmessage?.({ data: { picture: this.metal.draw(order.dt, order.hand, order.strikes, order.spare), ms: 12 } })
      else if ('ease' in order) this.metal.ease()
      else this.metal.rest()
    }
  }
}

describe('the metal behind Home', () => {
  const look: Look = { width: 800, height: 600, desk: [0.04, 0.05, 0.04], ink: [0.9, 0.9, 0.9], hot: [1, 0.4, 0.1], dark: true, quiet: [], shelves: [] }
  const hand = { x: 400, y: 300, wasX: 390, wasY: 300, vx: 300, vy: 0, there: 1 }
  const hot = (effect: Effect) => {
    for (let i = 0; i < 12; i++) void effect.draw(0.1, hand, [])
  }

  it('asks no graphics card for anything, and holds its letters to so many in a large window', () => {
    const canvas = document.createElement('canvas')
    const shine = vi.fn()
    const effect = molten(canvas, shine)!
    effect.lay({ ...look, width: 3840, height: 2160 })
    expect(effect.draw(0.03, { ...hand, x: 1900, y: 1000 }, [{ x: 1900, y: 1000 }])).toBeUndefined() // there is no worker in a test
    expect(new Set(asked)).toEqual(new Set(['2d']))
    expect(shine).toHaveBeenCalledOnce()
    expect(sent).toEqual([[0, 0, canvas.width, canvas.height]])
    expect(canvas.width * canvas.height).toBeGreaterThanOrEqual(3840 * 2160)
    expect(effect.ease()).toBe(true) // first it throws no light on the page
    expect(shine).toHaveBeenLastCalledWith(null)
    expect(effect.ease()).toBe(false)
  })

  it('has the window draw no more than every second band of lines, and no light that is as it was', () => {
    const canvas = document.createElement('canvas')
    const shine = vi.fn()
    const effect = molten(canvas, shine)!
    effect.lay(look)
    hot(effect)
    sent = []
    shine.mockClear()
    void effect.draw(0.0001, { ...hand, there: 0 }, [])
    const lines = sent.reduce((sum, [, , , height]) => sum + height, 0)
    expect(sent.length).toBeGreaterThan(1)
    expect(lines).toBeLessThan(canvas.height * 0.6)
    expect(shine).not.toHaveBeenCalled()
  })

  describe('beside the page', () => {
    beforeEach(() => {
      Aside.all = []
      vi.stubGlobal('Worker', Aside)
    })

    it('is made by a worker, and the canvas keeps its old picture until the first one of a new size is there', async () => {
      const canvas = document.createElement('canvas')
      const effect = molten(canvas, vi.fn())!
      effect.lay(look)
      const first = effect.draw(0.03, hand, [])
      expect(sent).toEqual([])
      Aside.all[0].works()
      await expect(first).resolves.toBe(12)
      expect([canvas.width, canvas.height]).toEqual([800, 602])
      effect.lay({ ...look, width: 1000 })
      const second = effect.draw(0.03, hand, [])
      expect(canvas.width).toBe(800)
      Aside.all[0].works()
      await second
      expect(canvas.width).toBe(1000)
      expect(sent.at(-1)).toEqual([0, 0, 1000, 602])
    })

    it('puts nothing of a size that is gone, and answers each that waits', async () => {
      const canvas = document.createElement('canvas')
      const effect = molten(canvas, vi.fn())!
      effect.lay(look)
      const old = effect.draw(0.03, hand, [])
      effect.lay({ ...look, width: 1000 })
      const next = effect.draw(0.03, hand, [])
      Aside.all[0].works()
      await Promise.all([old, next])
      expect(sent).toEqual([[0, 0, 1000, 602]])
      effect.end()
      expect(Aside.all[0].ended).toBe(true)
    })

    it('goes on in the page where the worker does not start, with the picture that was waited for', async () => {
      const canvas = document.createElement('canvas')
      const effect = molten(canvas, vi.fn())!
      effect.lay(look)
      const first = effect.draw(0.03, hand, [])
      Aside.all[0].onerror!()
      await first
      expect(sent).toEqual([[0, 0, 800, 602]])
      expect(effect.draw(0.03, hand, [])).toBeUndefined()
      expect(sent.length).toBeGreaterThan(1)
      expect(Aside.all).toHaveLength(1)
    })
  })
})
