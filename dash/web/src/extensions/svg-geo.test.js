import { describe, expect, it } from 'vitest'
import { smooth, thin } from '../../../internal/extensions/builtin/svg/geo/fit.js'
import { apply, invert, mul, parts, read as readMatrix, rotate, scale, translate, write as writeMatrix } from '../../../internal/extensions/builtin/svg/geo/matrix.js'
import { digitsFor, length, number } from '../../../internal/extensions/builtin/svg/geo/number.js'
import { areas, backwards, box, curves, flat, join, measure, near, partsOf, read, runs, shift, transform, within, write } from '../../../internal/extensions/builtin/svg/geo/path.js'
import { commandsOf, ring } from '../../../internal/extensions/builtin/svg/geo/shapes.js'
import { strokeBox } from '../../../internal/extensions/builtin/svg/geo/stroke.js'
import { together } from '../../../internal/extensions/builtin/svg/geo/together.js'

const area = (commands) => areas(commands, 0.001).reduce((a, b) => a + b, 0)

describe('numbers', () => {
  it('are written short', () => {
    expect([0.5, -0.5, 0, -0.0001, 12, 100, 1.2345, 1e-7, 0.05].map((n) => number(n))).toEqual(['.5', '-.5', '0', '0', '12', '100', '1.235', '0', '.05'])
    expect(number(10, 0)).toBe('10')
    expect(['12', '1.5px', '50%', '1in', '2em', 'auto', ''].map((t) => length(t, 200))).toEqual([12, 1.5, 100, 96, 32, undefined, undefined])
    expect([16, 24, 200, 4000, 0].map(digitsFor)).toEqual([3, 3, 2, 0, 3])
  })
})

describe('transforms', () => {
  it('are read as SVG writes them, and done in that order', () => {
    const m = readMatrix('translate(10, 20) rotate(90) scale(2)')
    expect(apply(m, [1, 0])).toEqual([10, 22])
    expect(readMatrix('matrix(1 0 0 1 5-6)')).toEqual([1, 0, 0, 1, 5, -6])
    expect(readMatrix('rotate(180 12 12)')).toEqual([-1, 0, 0, -1, 24, 24])
    expect(readMatrix('spin(3)')).toBeNull()
    expect(readMatrix('')).toEqual([1, 0, 0, 1, 0, 0])
  })

  it('are written the short way', () => {
    for (const text of ['translate(3 4)', 'translate(3)', 'scale(2)', 'scale(-1 1)', 'rotate(45)', 'rotate(30 12 12)', 'translate(1 2) scale(.5)', 'matrix(1 0 .5 1 0 0)']) expect(writeMatrix(readMatrix(text))).toBe(text)
    expect(writeMatrix(mul(translate(5, 5), translate(-5, -5)))).toBe('')
  })

  it('come apart, and are taken back', () => {
    const m = mul(translate(3, 4), mul(rotate(30), scale(2, 3)))
    const p = parts(m)
    expect([p.x, p.y, p.rotate, p.sx, p.sy, p.skew].map((n) => Math.round(n * 1e6) / 1e6)).toEqual([3, 4, 30, 2, 3, 0])
    expect(apply(invert(m), apply(m, [7, 8])).map((n) => Math.round(n * 1e9) / 1e9)).toEqual([7, 8])
    expect(invert([1, 1, 1, 1, 0, 0])).toBeNull()
  })
})

describe('a path', () => {
  it('is read in every form SVG has', () => {
    const all = read('m1 2 3 4-1-1h2v3z l1 1')
    expect([...all]).toEqual([['M', 1, 2], ['L', 4, 6], ['L', 3, 5], ['L', 5, 5], ['L', 5, 8], ['Z'], ['L', 2, 3]])
    expect(all.whole).toBe(true)
    expect(read('M0 0C1 1 2 2 3 3S5 5 6 6')[2]).toEqual(['C', 4, 4, 5, 5, 6, 6])
    expect(read('M0 0Q1 1 2 0T4 0')[2]).toEqual(['Q', 3, -1, 4, 0])
    expect(read('M0 0a1 1 0 01.5.5')[1]).toEqual(['A', 1, 1, 0, 0, 1, 0.5, 0.5])
    expect(read('M.5.5.6-.7')[1]).toEqual(['L', 0.6, -0.7])
    const half = read('M0 0L1 1 x')
    expect([half.whole, half.to]).toEqual([false, 'M0 0L1 1'.length])
    expect(read('M0 0L1').length).toBe(1)
    expect(read('L1 1')).toHaveLength(0)
  })

  it('is written short, and says the same', () => {
    const tight = (d, digits) => write(read(d), digits)
    expect(tight('M 4 4 L 20 4 L 20 20 L 4 20 Z')).toBe('M4 4h16v16H4z')
    expect(tight('M10 10 L12.5 12.5 L-3 0.25')).toBe('M10 10l2.5 2.5L-3 .25')
    expect(tight('M0 0C1 1 2 2 3 3C4 4 5 5 6 6')).toBe('M0 0c1 1 2 2 3 3s2 2 3 3')
    expect(tight('M0 0A 1 1 0 0 1 .5 .5')).toBe('M0 0a1 1 0 01.5.5')
    expect(tight('M1.00004 2.99996L5 5', 3)).toBe('M1 3l4 2')
    expect(tight('M0 0L1 1M5 5L6 6')).toBe('M0 0l1 1m4 4 1 1')
    // Rounding each point where it is, a long path of small steps ends where it should.
    const steps = [['M', 0, 0], ...Array.from({ length: 300 }, (_, i) => ['L', (i + 1) * 0.0333, (i + 1) * 0.0666])]
    expect(read(write(steps, 1)).at(-1).slice(1).map((n) => Math.round(n * 10) / 10)).toEqual([10, 20])
    for (const d of ['M5 3a2 2 0 0 0-2 2', 'M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6', 'M1 1q2 2 4 0t4 0T20 3s1-1 2 2zm3 3l1 0']) {
      const [a, b] = [read(d), read(tight(d))]
      expect(b).toHaveLength(a.length)
      a.forEach((c, i) => c.slice(1).forEach((v, k) => expect(b[i][k + 1]).toBeCloseTo(v, 3)))
    }
  })

  it('moves as it is written: what says where it is changes, the rest stays to the letter', () => {
    const moved = (d, dx = 2, dy = 1) => shift(d, dx, dy)
    expect(moved('M 12 2 L2 7l10 5 10-5-10-5z')).toBe('M 14 3 L4 8l10 5 10-5-10-5z')
    expect(moved('m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10')).toBe('m5 10 9-7 9 7v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM11 23V13h6v10')
    expect(moved('M1 1A5 5 0 01.5.5 3 3 0 1012-4z')).toBe('M3 2A5 5 0 012.5 1.5 3 3 0 1014-3z')
    expect(moved('M.5.5L1-3-2-1 .25,.75Q1 1 2 2T3-1S1 1 2 2')).toBe('M2.5 1.5L3-2 0 0 2.25,1.75Q3 2 4 3T5 0S3 2 4 3')
    // It draws the same as the path moved the other way.
    for (const d of ['M1 1A5 5 0 01.5.5 3 3 0 1012-4z', 'M.5.5L1-3-2-1 .25,.75Q1 1 2 2T3-1S1 1 2 2M0 0h1v1H5V-6', 'm1-1 2 2m3 3L-4-4']) {
      expect(read(moved(d, -1.5, 3.25)).flat().map((v) => (typeof v === 'number' ? Math.round(v * 1000) : v))).toEqual(transform(read(d), translate(-1.5, 3.25)).flat().map((v) => (typeof v === 'number' ? Math.round(v * 1000) : v)))
    }
  })

  it('has a box, a length and an area, curves and arcs too', () => {
    expect(box(read('M0 0C0 10 10 10 10 0'))).toEqual({ x: 0, y: 0, width: 10, height: 7.5 })
    const circle = commandsOf('circle', (k) => ({ cx: '12', cy: '12', r: '10' })[k])
    const b = box(circle)
    expect([b.x, b.y, b.width, b.height].map((n) => Math.round(n * 1000) / 1000)).toEqual([2, 2, 20, 20])
    expect(measure(circle)).toBeCloseTo(2 * Math.PI * 10, 1)
    expect(area(circle)).toBeCloseTo(Math.PI * 100, 0)
    expect(box([['M', 3, 3]])).toBeNull()
  })

  it('moves by a transform, its arcs kept where they can be', () => {
    const arc = read('M2 12A10 10 0 0 1 12 2')
    expect(write(transform(arc, translate(1, 1)))).toBe('M3 13A10 10 0 0113 3')
    expect(write(transform(arc, scale(-1, 1, [12, 0])))).toBe('M22 12A10 10 0 0012 2')
    expect(transform(arc, scale(2, 1)).map((c) => c[0])).toEqual(['M', 'C'])
    const m = mul(rotate(40), scale(1, 2))
    const turned = box(transform(commandsOf('ellipse', (k) => ({ rx: 5, ry: 3 })[k]), m))
    const flatBox = box(flat(commandsOf('ellipse', (k) => ({ rx: 5, ry: 3 })[k]), 0.001).flatMap((part) => part.map((p, i) => [i ? 'L' : 'M', ...apply(m, p)])))
    for (const k of ['x', 'y', 'width', 'height']) expect(turned[k]).toBeCloseTo(flatBox[k], 1)
  })

  it('is points with handles, and back', () => {
    const d = 'M4 4h16v10c0 4-4 6-8 6S4 18 4 14z'
    const [one] = runs(read(d))
    expect(one.closed).toBe(true)
    expect(one.points).toHaveLength(5)
    expect(one.points[2]).toMatchObject({ x: 20, y: 14, in: null })
    expect(write(join([one]))).toBe('M4 4h16v10c0 4-4 6-8 6s-8-2-8-6z')
    // A path that comes back to its start before it closes has that point once.
    expect(runs(read('M0 0L4 0L4 4L0 0Z'))[0].points).toHaveLength(3)
    expect(partsOf(read('M0 0h1zm2 2h1z')).map((p) => write(p))).toEqual(['M0 0h1z', 'M2 2h1z'])
    expect(area(backwards(read('M0 0h4v4H0z')))).toBeCloseTo(-area(read('M0 0h4v4H0z')))
  })

  it('knows its place nearest to a point', () => {
    const at = near(read('M0 0L10 0C20 0 20 10 10 10'), [4, 3])
    expect(at).toMatchObject({ at: 1, t: 0.4, point: [4, 0], away: 3 })
    const on = near(read('M0 0C0 10 10 10 10 0'), [5, 9])
    expect(on.t).toBeCloseTo(0.5, 2)
    expect(on.point[1]).toBeCloseTo(7.5, 2)
  })

  it('knows what lies inside it', () => {
    const [star] = flat(read('M10 0L16 20L0 7H20L4 20z'))
    expect([[10, 3], [2, 7.5], [10, 19], [21, 7], [10, 7.1]].map((point) => within(star, point))).toEqual([true, true, false, false, false])
  })

  it('is cubic curves where a tool needs those', () => {
    expect(curves(read('M0 0Q3 3 6 0A3 3 0 0 0 0 0')).every((c) => 'MC'.includes(c[0]))).toBe(true)
  })
})

describe('shapes', () => {
  it('draw as the browser draws them', () => {
    const get = (o) => (k) => o[k]
    expect(write(commandsOf('rect', get({ x: 3, y: 3, width: 18, height: 18 })))).toBe('M3 3h18v18H3z')
    expect(write(commandsOf('rect', get({ width: 4, height: 4, rx: 9 })))).toBe('M2 0a2 2 0 012 2A2 2 0 012 4 2 2 0 010 2a2 2 0 012-2z')
    expect(write(commandsOf('rect', get({ width: '50%', height: '10', ry: 2 }), { width: 24, height: 24 }))).toBe('M2 0h8a2 2 0 012 2v6a2 2 0 01-2 2H2A2 2 0 010 8V2a2 2 0 012-2z')
    expect(write(commandsOf('polygon', get({ points: '1,1 5,1 3 4' })))).toBe('M1 1h4L3 4z')
    expect(write(commandsOf('line', get({ x1: 1, y1: 2, x2: 3 })))).toBe('M1 2l2-2')
    expect(commandsOf('text', get({}))).toBeNull()
    expect(ring(0, 0, 10, 10, 5, 0.5)).toHaveLength(10)
    expect(ring(0, 0, 10, 10, 4)[0].map(Math.round)).toEqual([0, -10])
  })
})

describe('curves through points', () => {
  it('stay as near as they are told, with few of them', () => {
    const circle = Array.from({ length: 200 }, (_, i) => [50 + 40 * Math.cos((i / 199) * Math.PI), 50 + 40 * Math.sin((i / 199) * Math.PI)])
    const curve = smooth(circle, 0.2)
    expect(curve.length).toBeLessThanOrEqual(3)
    const drawn = [['M', ...circle[0]], ...curve.map((c) => ['C', ...c.flat()])]
    for (const p of circle) expect(near(drawn, p).away).toBeLessThan(0.25)
    expect(smooth([[0, 0]], 1)).toEqual([])
    expect(smooth([[0, 0], [3, 0]], 1)).toEqual([[[1, 0], [2, 0], [3, 0]]])
  })

  it('can be told by fewer points', () => {
    const wave = Array.from({ length: 101 }, (_, i) => [i, i % 50 === 0 ? 0 : 0.01])
    expect(thin(wave, 0.1)).toEqual([[0, 0], [100, 0]])
    expect(thin([[0, 0], [5, 5], [10, 0]], 1)).toHaveLength(3)
  })
})

describe('shapes together', () => {
  const square = (x, y, s) => ({ commands: read(`M${x} ${y}h${s}v${s}h-${s}z`) })
  it('make one', () => {
    const [a, b] = [square(0, 0, 10), square(5, 5, 10)]
    expect(Math.abs(area(together('union', [a, b])))).toBeCloseTo(175, 3)
    expect(Math.abs(area(together('subtract', [a, b])))).toBeCloseTo(75, 3)
    expect(Math.abs(area(together('intersect', [a, b])))).toBeCloseTo(25, 3)
    expect(Math.abs(area(together('exclude', [a, b])))).toBeCloseTo(150, 3)
    expect(together('intersect', [square(0, 0, 1), square(5, 5, 1)])).toEqual([])
  })

  it('at the size of an icon or of a poster, with curves', () => {
    for (const k of [0.01, 1, 1000]) {
      const disc = (x) => ({ commands: commandsOf('circle', (n) => ({ cx: x * k, cy: 0, r: k })[n]) })
      const lens = Math.abs(area(together('intersect', [disc(0), disc(1)]).map((c) => c.map((v, i) => (i && typeof v === 'number' ? (c[0] === 'A' && i > 2 && i < 6 ? v : v / k) : v)))))
      expect(lens).toBeCloseTo((2 * Math.PI) / 3 - Math.sqrt(3) / 2, 1)
    }
  })

  it('make a hole that stays one with the nonzero rule', () => {
    const ring = together('subtract', [square(0, 0, 10), square(2, 2, 6)])
    expect(partsOf(ring)).toHaveLength(2)
    expect(Math.abs(area(ring))).toBeCloseTo(64, 3)
  })
})

describe('an arc under a hand', () => {
  const by = (d, change) => write(join(runs(read(d)).map((run, r) => ({ ...run, points: run.points.map((p, i) => change(p, i, r) ?? p) }))))
  const shifted = (p, dx, dy) => ({ ...p, x: p.x + dx, y: p.y + dy, in: p.in && [p.in[0] + dx, p.in[1] + dy], out: p.out && [p.out[0] + dx, p.out[1] + dy] })
  it('stays one that nobody touched, or that moves as a whole', () => {
    const heart = 'M20 4a5 5 0 0 0-8 2 5 5 0 0 0-8-2c-3 3-2 8 8 16 10-8 11-13 8-16z'
    expect(by(heart, () => null)).toBe(write(read(heart)))
    expect(by(heart, (p) => shifted(p, 1, 0))).toBe(write(transform(read(heart), [1, 0, 0, 1, 1, 0])))
    const round = 'M3 12a9 9 0 1 0 18 0 9 9 0 0 0-18 0zM8 8q4-4 8 0'
    expect(by(round, () => null)).toBe(write(read(round)))
  })
  it('becomes curves where a point of it moved, and only there', () => {
    const two = 'M2 12a4 4 0 0 1 8 0h4a4 4 0 0 1 8 0'
    // The top of the first arc goes up: the second stays an arc.
    const next = by(two, (p, i) => (i === 1 ? shifted(p, 0, -1) : null))
    expect(next).toMatch(/^M2 12c/)
    expect(next).toMatch(/h4a4 4 0 018 0$/)
  })
})

describe('what a stroke covers', () => {
  const room = (d, half, how) => {
    const { x, y, width, height } = strokeBox(read(d), half, how)
    return [x, y, x + width, y + height].map((v) => Math.round(v * 100) / 100)
  }

  it('ends where its ends say', () => {
    expect(room('M4 12h16', 1)).toEqual([4, 11, 20, 13])
    expect(room('M4 12h16', 1, { cap: 'round' })).toEqual([3, 11, 21, 13])
    expect(room('M4 12h16', 1, { cap: 'square' })).toEqual([3, 11, 21, 13])
    // Level with the page only its sides are.
    const s = Math.SQRT1_2
    expect(room('M4 4l8 8', 1)).toEqual([4 - s, 4 - s, 12 + s, 12 + s].map((v) => Math.round(v * 100) / 100))
  })

  it('reaches as far as its corners do', () => {
    expect(room('M4 4h16v16', 1)).toEqual([4, 3, 21, 20])
    // A sharp tip stands far out, unless it is too sharp, or round.
    const tip = 'M4 20L12 4l8 16'
    expect(room(tip, 1)[1]).toBeCloseTo(4 - Math.sqrt(5), 1)
    expect(room(tip, 1, { limit: 2 })[1]).toBeGreaterThan(3)
    expect(room(tip, 1, { join: 'round' })[1]).toBe(3)
    expect(room('M4 4h16v16h-16z', 1)).toEqual([3, 3, 21, 21])
  })

  it('follows a curve, and says nothing of what is not there', () => {
    expect(room('M4 12a8 8 0 0116 0', 1)).toEqual([3, 3, 21, 12])
    expect(room('M12 12h.0', 1, { cap: 'round' })).toEqual([11, 11, 13, 13])
    expect(strokeBox(read('M12 12h0'), 1)).toBeNull()
    expect(strokeBox(read('M12 12'), 1, { cap: 'round' })).toBeNull()
    // What goes on after a part is closed begins where that did.
    expect(room('M4 4h4v4zh-4', 1)).toEqual([0, 3, 9, 8 + Math.round((1 + Math.SQRT2) * 100) / 100])
  })
})
