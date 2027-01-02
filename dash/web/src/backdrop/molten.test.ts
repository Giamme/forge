// The metal in letters, without a page to draw it on: what its numbers do, and that only what changed is drawn.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Look } from './effect'
import { letters } from './letters'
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

describe('the letters', () => {
  const asked: string[] = []
  let sent: number[][] = []

  beforeEach(() => {
    asked.length = 0
    sent = []
    // each sign has a little more ink than the one before
    const film = (width: number, height: number) => ({ width, height, data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => (((i >> 2) % width) / width) * 255) })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => {
      asked.push(kind)
      const nothing = () => {}
      return {
        createImageData: film,
        getImageData: (_x: number, _y: number, w: number, h: number) => film(w, h),
        putImageData: (...to: [unknown, ...number[]]) => void sent.push(to.slice(1) as number[]),
        ...Object.fromEntries(['fillRect', 'save', 'beginPath', 'rect', 'clip', 'fillText', 'restore', 'clearRect'].map((name) => [name, nothing])),
      }
    }) as never)
  })
  afterEach(() => void vi.restoreAllMocks())

  it('draws a place only when it is to look otherwise, and sends the page no more than that part', () => {
    const page = letters(document.createElement('canvas'), 10, 10, 8, 14)!
    const [ink, white, black] = [new Float32Array(6).fill(0.5), new Float32Array([255, 255, 255]), new Float32Array(3)]
    for (let i = 0; i < 100; i++) page.put(i, ink, white, black)
    expect(page.show()).toBe(100)
    for (let i = 0; i < 100; i++) page.put(i, ink, i === 23 ? new Float32Array([255, 0, 0]) : white, black)
    expect(page.show()).toBe(1)
    expect(sent.at(-1)).toEqual([0, 0, 3 * 8, 2 * 14, 8, 14])
    page.put(5, ink, white, black)
    expect(page.show()).toBe(0)
    expect(sent).toHaveLength(2)
  })

  it('asks no graphics card for anything, and holds its letters to so many in a large window', () => {
    const canvas = document.createElement('canvas')
    const shine = vi.fn()
    const effect = molten(canvas, shine)
    const look: Look = { width: 3840, height: 2160, desk: [0.04, 0.05, 0.04], ink: [0.9, 0.9, 0.9], hot: [1, 0.4, 0.1], dark: true, quiet: [], shelves: [] }
    effect.lay(look)
    effect.draw(0.03, { x: 1900, y: 1000, wasX: 1890, wasY: 1000, vx: 300, vy: 0, there: 1 }, [{ x: 1900, y: 1000 }])
    expect(new Set(asked)).toEqual(new Set(['2d']))
    expect(shine).toHaveBeenCalledOnce()
    expect(canvas.width * canvas.height).toBeGreaterThanOrEqual(3840 * 2160)
    expect(effect.ease()).toBe(true) // first it throws no light on the page
    expect(shine).toHaveBeenLastCalledWith(null)
    expect(effect.ease()).toBe(false)
  })
})
