// The SVG studio's tracer: a picture comes back as the shapes it was drawn from.
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { measure, read } from '../../../internal/extensions/builtin/svg/geo/path.js'
import { trace } from '../../../internal/extensions/builtin/svg/trace/trace.js'

const FINE = 6 // looks per pixel, each way

// paint makes the picture that a canvas would give of what color(x, y) says: soft edges and all. A color is
// [red, green, blue, opacity], 0 to 255; nothing is null.
function paint(width, height, color) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0, 0]
      for (let i = 0; i < FINE * FINE; i++) {
        const [r, g, b, a = 255] = color(x + ((i % FINE) + 0.5) / FINE, y + (Math.floor(i / FINE) + 0.5) / FINE) ?? [0, 0, 0, 0]
        sum[0] += r * a
        sum[1] += g * a
        sum[2] += b * a
        sum[3] += a
      }
      data.set(sum[3] ? [sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3], sum[3] / FINE / FINE] : [0, 0, 0, 0], (y * width + x) * 4)
    }
  }
  return { width, height, data }
}

const [WHITE, RED, BLUE, INK] = [[255, 255, 255], [220, 40, 40], [30, 90, 220], [20, 20, 30]]
const disc = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) < r
const box = (x0, y0, x1, y1) => (x, y) => x > x0 && x < x1 && y > y0 && y < y1
const line = (x0, y0, x1, y1, wide) => (x, y) => {
  const t = Math.min(1, Math.max(0, ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2)))
  return Math.hypot(x - x0 - t * (x1 - x0), y - y0 - t * (y1 - y0)) < wide / 2
}
// The topmost of some shapes, [inside, color] from the lowest up.
const drawn = (...shapes) => (x, y) => shapes.findLast(([inside]) => inside === true || inside(x, y))?.[1] ?? null

const elements = (text) => {
  const drawing = new Drawing(text)
  expect(drawing.problem).toBeNull()
  const below = (node) => node.kids.filter((kid) => kid.kind === 'element').flatMap((kid) => [kid, ...below(kid)])
  return below(drawing.root)
}
const named = (text, name) => elements(text).filter((node) => node.name === name)
const values = (node) => Object.fromEntries(node.attrs.map((one) => [one.name, /^-?[\d.]+$/.test(one.value) ? Number(one.value) : one.value]))
const close = (value, wanted, off = 0.12) => expect(Math.abs(value - wanted), `${value} is not about ${wanted}`).toBeLessThan(off)

describe('a drawing', () => {
  let done
  beforeAll(() => {
    done = trace(paint(96, 96, drawn([disc(30.3, 40.6, 18.2), RED], [box(56, 20, 84, 70), BLUE])))
  })

  it('comes back as a circle and a rectangle, where they were', () => {
    expect(done.kind).toBe('drawing')
    const circle = values(named(done.text, 'circle')[0])
    close(circle.cx, 30.3)
    close(circle.cy, 40.6)
    close(circle.r, 18.2)
    const rect = values(named(done.text, 'rect')[0])
    for (const [name, wanted] of Object.entries({ x: 56, y: 20, width: 28, height: 50 })) close(rect[name], wanted)
    expect(circle.fill).toBe('#dc2828')
    expect(rect.fill).toBe('#1e5adc')
    expect(done.shapes).toBe(2)
  })

  it('has its size, and nothing beneath it when there was nothing', () => {
    expect(done.text).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 96 96">/)
  })

  it('keeps its corners sharp and its lines straight', () => {
    const triangle = (x, y) => y < 80 && y > 80 - 1.4 * (x - 10) && y > 80 - 1.4 * (86 - x)
    const { text } = trace(paint(96, 96, drawn([triangle, INK])))
    const commands = read(named(text, 'path')[0].attrs.find((one) => one.name === 'd').value)
    expect(commands.filter((one) => one[0] === 'C' || one[0] === 'A')).toEqual([])
    const corners = commands.filter((one) => one[0] !== 'Z').map((one) => one.slice(-2))
    expect(corners).toHaveLength(3)
    for (const [x, y] of [[10, 80], [86, 80], [48, 26.8]]) expect(corners.some(([u, v]) => Math.hypot(u - x, v - y) < 0.4), `${corners} has no ${x} ${y}`).toBe(true)
  })

  it('knows a rounded rectangle and a ring', () => {
    const round = (x, y) => {
      const [dx, dy] = [Math.max(0, Math.abs(x - 32) - 12), Math.max(0, Math.abs(y - 48) - 22)]
      return Math.hypot(dx, dy) < 8
    }
    const ring = (x, y) => Math.abs(Math.hypot(x - 72, y - 48) - 14) < 3
    const { text } = trace(paint(96, 96, drawn([round, RED], [ring, BLUE])))
    const rect = values(named(text, 'rect')[0])
    for (const [name, wanted] of Object.entries({ x: 12, y: 18, width: 40, height: 60, rx: 8 })) close(rect[name], wanted, 0.3)
    const circle = values(named(text, 'circle')[0])
    expect(circle).toMatchObject({ fill: 'none', stroke: '#1e5adc' })
    close(circle.r, 14)
    close(circle['stroke-width'], 6)
  })
})

describe('what lies on what', () => {
  const picture = paint(80, 80, drawn([true, WHITE], [disc(40, 40, 30), RED], [disc(40, 40, 12), BLUE]))

  it('is stacked: the one beneath goes on under the one on top', () => {
    const { text } = trace(picture)
    expect(named(text, 'circle').map((node) => Math.round(values(node).r))).toEqual([30, 12])
  })

  it('or cut out: nothing lies beneath anything', () => {
    const { text } = trace(picture, { layers: 'cut' })
    // A ring is a line around what is in it.
    const [ring, inner] = named(text, 'circle').map(values)
    close(ring.r, 21)
    close(ring['stroke-width'], 18)
    close(inner.r, 12)
  })

  it('leaves the ground out when it is asked to: all of it, or only around', () => {
    const hole = paint(80, 80, drawn([true, WHITE], [disc(40, 40, 30), RED], [disc(40, 40, 12), WHITE]))
    const shapes = (ground) => elements(trace(hole, { ground }).text).map((node) => node.name)
    expect(shapes('keep')).toEqual(['rect', 'circle'])
    expect(shapes('around')).toEqual(['circle', 'circle'])
    expect(shapes('all')).toEqual(['circle'])
  })
})

describe('a colour that changes evenly', () => {
  const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * Math.min(1, Math.max(0, t)))

  it('is one gradient, along a line', () => {
    const { text, gradients } = trace(paint(90, 90, (x, y) => (box(10, 10, 80, 80)(x, y) ? mix(RED, BLUE, (x - 10) / 70) : null)))
    expect(gradients).toBe(1)
    const line = values(named(text, 'linearGradient')[0])
    close(line.x1, 10, 1)
    close(line.x2, 80, 1)
    expect(line.y1).toBe(line.y2)
    const stops = named(text, 'stop')
    expect(stops).toHaveLength(2)
    expect(values(named(text, 'rect')[0]).fill).toBe('url(#shade)')
  })

  it('is one around a point', () => {
    const { text, gradients } = trace(paint(90, 90, (x, y) => (disc(45, 45, 36)(x, y) ? mix(WHITE, BLUE, Math.hypot(x - 38, y - 36) / 48) : null)))
    expect(gradients).toBe(1)
    const point = values(named(text, 'radialGradient')[0])
    close(point.cx, 38, 1.5)
    close(point.cy, 36, 1.5)
  })

  it('is found beside a plain part that it runs into', () => {
    const { gradients, colors } = trace(paint(120, 60, (x, y) => (box(6, 6, 114, 54)(x, y) ? mix(RED, BLUE, (x - 50) / 60) : null)))
    expect(gradients).toBe(1)
    expect(colors.length).toBeLessThan(4)
  })

  it('or falls into flat colours when one wants it so', () => {
    const { text, gradients } = trace(paint(90, 90, (x, y) => (box(10, 10, 80, 80)(x, y) ? mix(RED, BLUE, (x - 10) / 70) : null)), { gradients: false, colors: 4 })
    expect(gradients).toBe(0)
    expect(text).not.toContain('Gradient')
    expect(new Set(text.match(/fill="#[0-9a-f]+"/g)).size).toBeLessThan(5)
  })
})

describe('one colour', () => {
  it('is ink on whatever ground, and takes the colour of the text around it', () => {
    const { text, kind } = trace(paint(80, 80, drawn([true, [240, 236, 220]], [disc(40, 40, 20), INK])), { kind: 'ink', paint: 'currentColor' })
    expect(kind).toBe('ink')
    expect(elements(text)).toHaveLength(1)
    const circle = values(named(text, 'circle')[0])
    expect(circle.fill).toBe('currentColor')
    close(circle.r, 20, 0.2)
  })

  it('may be light on dark', () => {
    const { text } = trace(paint(80, 80, drawn([true, INK], [box(20, 30, 60, 50), WHITE])), { kind: 'ink' })
    const rect = values(named(text, 'rect')[0])
    for (const [name, wanted] of Object.entries({ x: 20, y: 30, width: 40, height: 20 })) close(rect[name], wanted, 0.3)
  })
})

describe('what is drawn with a pen', () => {
  it('comes back as strokes with their width and their round ends', () => {
    const plus = drawn([line(20, 48, 76, 48, 6), INK], [line(48, 20, 48, 76, 6), INK])
    const { text, kind } = trace(paint(96, 96, plus), { kind: 'lines', paint: 'currentColor' })
    expect(kind).toBe('lines')
    const root = values(new Drawing(text).root)
    expect(root).toMatchObject({ fill: 'none', stroke: 'currentColor', 'stroke-linecap': 'round' })
    close(root['stroke-width'], 6, 0.2)
    const paths = named(text, 'path')
    expect(paths).toHaveLength(2)
    for (const path of paths) close(measure(read(values(path).d)), 56, 1.2)
  })

  it('has real circles', () => {
    const { text } = trace(paint(96, 96, drawn([(x, y) => Math.abs(Math.hypot(x - 48, y - 48) - 30) < 2.5, INK])), { kind: 'lines' })
    const circle = values(named(text, 'circle')[0])
    close(circle.r, 30)
    close(values(new Drawing(text).root)['stroke-width'], 5, 0.2)
  })
})

describe('pixel art', () => {
  const ART = ['..rr..', '.rwwr.', 'rwbbwr', 'rwbbwr', '.rwwr.', '..rr..']
  const cell = (x, y) => ({ r: RED, w: WHITE, b: BLUE })[ART[Math.floor(y / 9)]?.[Math.floor(x / 9)]] ?? null

  it('is counted in its own pixels', () => {
    const { text, kind } = trace(paint(54, 54, cell), { kind: 'pixels' })
    expect(kind).toBe('pixels')
    expect(text).toMatch(/^<svg [^>]*viewBox="0 0 6 6" shape-rendering="crispEdges">/)
    // One shape for each colour that hangs together or not, and not one for each pixel.
    expect(elements(text).length).toBeLessThan(6)
  })
})

describe('a photo', () => {
  // Not the same twice, but the same each time the test runs.
  let seed = 7
  const chance = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 26
  const { width, height, data } = paint(72, 72, (x, y) => (disc(36, 36, 20)(x, y) ? [200, 120, 60] : [40 + x, 80 + y, 120]))
  for (let i = 0; i < data.length; i++) if (i % 4 < 3) data[i] += chance()

  it('has as few colours as one asks for, and no gap between its shapes', () => {
    const { text, kind, colors } = trace({ width, height, data }, { colors: 6 })
    expect(kind).toBe('photo')
    expect(colors.length).toBeLessThanOrEqual(6)
    const [lowest] = named(text, 'rect')
    expect(values(lowest)).toMatchObject({ width: 72, height: 72 })
  })

  it('has fewer shapes when less detail is asked for', () => {
    const shapes = (detail) => trace({ width, height, data }, { detail }).shapes
    expect(shapes(0.1)).toBeLessThan(shapes(0.9))
  })
})

describe('in a thread of its own', () => {
  it('answers on the way and at the end, and only the newest order that waits', async () => {
    const told = []
    vi.stubGlobal('postMessage', (message) => told.push(message))
    await import('../../../internal/extensions/builtin/svg/trace/worker.js')
    const say = (data) => window.dispatchEvent(new MessageEvent('message', { data }))
    const picture = paint(40, 40, drawn([disc(20, 20, 12), RED]))
    say({ id: 1, pixels: { ...picture, data: picture.data.buffer }, settings: {} })
    say({ id: 2, settings: { paint: 'currentColor', kind: 'ink' } })
    await vi.waitFor(() => expect(told.some((one) => one.done)).toBe(true))
    expect(told[0]).toEqual({ id: 1, late: true })
    expect(told.filter((one) => one.stage).every((one) => one.id === 2)).toBe(true)
    expect(told.at(-1)).toMatchObject({ id: 2, done: { kind: 'ink', shapes: 1 } })
    say({ id: 3, settings: { palette: 5 } })
    await vi.waitFor(() => expect(told.at(-1)).toMatchObject({ id: 3, wrong: expect.stringContaining('map') }))
    vi.unstubAllGlobals()
  })
})
