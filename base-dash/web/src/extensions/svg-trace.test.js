// The SVG studio's tracer: a picture comes back as the shapes it was drawn from.
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { box as boxOf, measure, read } from '../../../internal/extensions/builtin/svg/geo/path.js'
import { outline } from '../../../internal/extensions/builtin/svg/trace/lines.js'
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
const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * Math.min(1, Math.max(0, t)))
// A photo's grain, from -0.5 to 0.5: not the same twice, but the same each time the test runs.
const noise = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5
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

  it('does not draw a ground that it leaves out, also where something parts it', () => {
    // A bar from edge to edge: white above it and below.
    const { text, gone } = trace(paint(64, 64, drawn([true, WHITE], [box(-1, 20.4, 65, 43.6), INK])))
    expect(gone).toBe('#fff')
    expect(text).not.toMatch(/fff/)
    expect(elements(text)).toHaveLength(1)
  })

  it('leaves out paper only: a coloured ground is part of the drawing', () => {
    const { text, gone } = trace(paint(80, 80, drawn([true, BLUE], [disc(40, 40, 20.3), WHITE])))
    expect(gone).toBeNull()
    expect(elements(text).map((node) => node.name)).toEqual(['rect', 'circle'])
  })

  it('draws white that lies between colours, and leaves a hole where one colour is all around it', () => {
    // An o, and an eye with white around what is in it.
    const { text } = trace(paint(120, 60, drawn([true, WHITE], [disc(30, 30, 20.3), RED], [disc(30, 30, 9.6), WHITE], [disc(90, 30, 20.3), BLUE], [disc(90, 30, 12.4), WHITE], [disc(90, 30, 5.7), INK])))
    const white = elements(text).filter((node) => values(node).fill === '#fff')
    expect(white).toHaveLength(1)
    close(values(white[0]).cx, 90)
  })

  it('keeps what goes on beneath a line there: it does not look out, and leaves no gap', () => {
    // A yellow face with a line around it that is open at the sides.
    const ring = (x, y) => Math.abs(Math.hypot(x - 60, y - 60) - 45) < 3 && Math.abs(y - 62) > 11
    const { text } = trace(paint(120, 120, drawn([true, WHITE], [disc(60, 60, 47), [252, 234, 43]], [ring, INK])))
    const face = elements(text).find((node) => /^#f[a-f\d]e/.test(values(node).fill))
    const { d, cy, r, ry = r } = values(face)
    const top = d ? boxOf(read(d)).y : cy - ry
    // Between the line's outer edge and its inner one.
    expect(top).toBeGreaterThan(11.7)
    expect(top).toBeLessThan(18.3)
  })

  it('ends a line where something lies in it beside a hole, unless its colour is between theirs', () => {
    // A frame, with a part of its own on the left and what is beneath it on the right.
    const holeOf = (ground, frame, part) => {
      const picture = drawn([true, ground], [box(10, 10, 110, 70), frame], [box(15, 15, 105, 65), ground], [box(15, 15, 60, 65), part])
      const { text } = trace(paint(120, 80, picture))
      const line = elements(text).find((node) => values(node).fill === `#${frame.map((v) => v.toString(16).padStart(2, '0')).join('')}`)
      const way = read(values(line).d)
      return boxOf(way.slice(way.findLastIndex(([name]) => name === 'M')))
    }
    // Dark between two that are light would show as a hair line.
    expect(holeOf([200, 225, 240], INK, [250, 200, 120]).x).toBeLessThan(20)
    // Grey between light and dark is what a soft edge looks like: the frame goes on beneath the part.
    close(holeOf([40, 40, 40], [168, 170, 172], [232, 232, 232]).x, 60, 0.5)
  })

  it('leaves the ground out when it is asked to: all of it, or only around', () => {
    const hole = paint(80, 80, drawn([true, WHITE], [disc(40, 40, 30), RED], [disc(40, 40, 12), WHITE]))
    const shapes = (ground) => elements(trace(hole, { ground }).text).map((node) => node.name)
    expect(shapes('keep')).toEqual(['rect', 'circle'])
    expect(shapes('around')).toEqual(['circle', 'circle'])
    expect(shapes('all')).toEqual(['circle'])
  })
})

describe('an edge', () => {
  const OPTIONS = { sigma: 0.07, price: 16, corner: 0.495, stride: 1 }
  const roomOf = ({ from, pieces }) => boxOf([['M', ...from], ...pieces.map(({ to, round, c }) => (c ? ['C', ...c[0], ...c[1], ...to] : round ? ['A', round.r, round.r, 0, round.large, round.sweep, ...to] : ['L', ...to]))])

  it('that runs beneath a line for a while stays there', () => {
    // Round, 64 wide: it shows at both sides between two heights, and runs two pixels further in elsewhere.
    for (const [from, to] of [[88.6, 102], [70, 120], [96, 104]]) {
      const [points, hidden] = [[], []]
      for (let t = 0; t < Math.PI * 2; t += 1 / 62) {
        const y = 96 + 64 * Math.sin(t)
        const shows = y > from && y < to
        points.push([96 + (shows ? 64 : 62) * Math.cos(t), 96 + (shows ? 64 : 62) * Math.sin(t)])
        hidden.push(shows ? 0 : 3)
      }
      const { x, y, width, height } = roomOf(outline({ points, hidden, count: points.map(() => 1) }, OPTIONS))
      close(x, 32)
      close(width, 128)
      close(y, 34)
      close(height, 124)
    }
  })

  it('of thousands of points that turns back on itself again and again is there all the same', () => {
    const points = Array.from({ length: 2400 }, (_, i) => {
      const [turn, far] = [(i / 2400) * Math.PI * 2, 200 + (i % 4 < 2 ? 0 : 3)]
      return [300 + far * Math.cos(turn), 300 + far * Math.sin(turn)]
    })
    const { x, y, width, height } = roomOf(outline({ points, count: points.map(() => 1), hidden: points.map(() => 0) }, OPTIONS))
    for (const at of [x, y]) close(at, 98.5, 3)
    for (const long of [width, height]) close(long, 403, 6)
  })

  it('of a thin piece that hardly bends stays what it is: nothing of it goes elsewhere', () => {
    // Cut out of a real picture. Its two long sides would cross far behind it, and one of them hardly bends.
    const points = [[105.5, 152.82], [106.5, 152.82], [107.5, 152.82], [108.5, 152.82], [109.5, 152.78], [110.5, 152.76], [111.5, 152.76], [112.5, 152.73], [113.5, 152.7], [114.5, 152.68], [115.5, 152.68], [116, 153.5], [116.5, 154.08], [116.92, 154.5], [116.5, 154.92], [115.5, 154.9], [114.5, 154.88], [113.5, 154.85], [112.5, 154.81], [111.5, 154.77], [110.5, 154.72], [109.5, 154.65], [108.5, 154.57], [107.95, 154.5], [107.5, 154.48], [106.5, 154.37], [105.5, 154.25], [105, 153.5]]
    const { x, y, width, height } = roomOf(outline({ points, count: points.map(() => 1), hidden: points.map(() => 0) }, OPTIONS))
    close(x, 105, 0.5)
    close(x + width, 117, 0.5)
    close(y, 152.7, 0.5)
    close(y + height, 154.9, 0.5)
  })
})

describe('a colour that changes evenly', () => {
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

  it('or a wide one, which has its middle where it is', () => {
    const { text } = trace(paint(120, 90, (x, y) => mix(WHITE, BLUE, Math.hypot(x - 50, (y - 36) / 0.6) / 90)))
    const { cx, cy, r, gradientTransform } = values(named(text, 'radialGradient')[0])
    // Left out, cx and cy would be the middle of the page.
    expect([cx, cy, r]).toEqual([0, 0, 1])
    const [, x, y, , wide, high] = gradientTransform.match(/^translate\((\S+) (\S+)\) rotate\((\S+)\) scale\((\S+) (\S+)\)$/).map(Number)
    close(x, 50, 2)
    close(y, 36, 2)
    close(high / wide, 0.6, 0.05)
  })

  it('goes on in what a line goes around, though it hardly changes there: a sketch on paper in uneven light', () => {
    // The light's middle is in the frame that is drawn on the paper, and the paper has a grain.
    const paper = (x, y) => mix([246, 242, 233], [215, 208, 189], Math.hypot(x - 70, (y - 50) / 0.8) / 130)
    const frame = (x, y) => box(40, 25, 104, 76)(x, y) && !box(44, 29, 100, 72)(x, y)
    const grain = (x, y) => ((Math.floor(x) * 7 + Math.floor(y) * 13) % 5 ? 0 : 2)
    const { text, colors, gradients, shapes } = trace(paint(160, 120, (x, y) => (frame(x, y) ? INK : paper(x, y).map((v) => v + grain(x, y)))), { kind: 'drawing' })
    expect([colors, gradients, shapes]).toEqual([['#14141e'], 1, 2])
    expect(read(values(named(text, 'path')[0]).d).filter(([name]) => name === 'M')).toHaveLength(2)
  })

  it('is found beside a plain part that it runs into', () => {
    const { gradients, colors } = trace(paint(120, 60, (x, y) => (box(6, 6, 114, 54)(x, y) ? mix(RED, BLUE, (x - 50) / 60) : null)))
    expect(gradients).toBe(1)
    expect(colors.length).toBeLessThan(4)
  })

  it('is no one colour with another that was meant: a cream disc on white is cream', () => {
    const cream = [247, 243, 232]
    const { text, colors } = trace(paint(96, 96, drawn([true, WHITE], [disc(48, 48, 40), cream], [disc(48, 48, 14), INK])))
    expect(values(named(text, 'circle')[0]).fill).toBe('#f7f3e8')
    expect(colors).toHaveLength(3)
    // Between the grains of a wall the same difference is none.
    const wall = box(8, 8, 88, 88)
    const grain = (x, y) => ((Math.floor(x) * 7 + Math.floor(y) * 13) % 5 ? WHITE : cream)
    expect(trace(paint(96, 96, (x, y) => (wall(x, y) ? grain(x, y) : INK)), { kind: 'drawing' }).colors).toHaveLength(2)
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

  it('is what a photo of a sketch is by itself: the paper goes, however the light falls on it', () => {
    const grain = noise()
    const sketch = (...more) => {
      const lines = drawn(...[[30, 30, 130, 34], [130, 34, 118, 92], [118, 92, 44, 90], [44, 90, 30, 30]].map((ends) => [line(...ends, 5), INK]), ...more)
      const picture = paint(160, 120, (x, y) => lines(x, y) ?? mix([246, 242, 233], [196, 188, 170], Math.hypot(x - 40, y - 20) / 160))
      for (let i = 0; i < picture.data.length; i++) if (i % 4 < 3) picture.data[i] += grain() * 10
      return trace(picture)
    }
    const { kind, text, colors } = sketch()
    expect([kind, colors.length]).toEqual(['ink', 1])
    const [around] = elements(text)
    const { x, y, width, height } = boxOf(read(values(around).d))
    for (const [is, wanted] of Object.entries({ [x]: 27.5, [y]: 27.5, [width]: 105, [height]: 67 })) close(Number(is), wanted, 1.5)
    expect(elements(text)).toHaveLength(1)
    // With a second colour in it, it is not.
    expect(sketch([disc(80, 62, 12), RED]).kind).toBe('photo')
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
  const grain = noise()
  const { width, height, data } = paint(72, 72, (x, y) => (disc(36, 36, 20)(x, y) ? [200, 120, 60] : [40 + x, 80 + y, 120]))
  for (let i = 0; i < data.length; i++) if (i % 4 < 3) data[i] += grain() * 26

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
