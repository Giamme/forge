// What must not happen to a surface under a brush, by numbers: that it lies over itself when a hand takes it further than the brush is
// wide, that a crease or a bump comes where both sides of a mirror meet, that the pores on it are crumpled, and that one sees on its
// way at which places the brush worked.
import { describe, expect, it } from 'vitest'
import { filled, readStrictly } from '../../../extensions/model/doc/fields.js'
import { begin, bodyOf, close, dab, finish, start, stroke } from '../../../extensions/model/geo/brush.js'
import { areaVector } from '../../../extensions/model/geo/body.js'
import { CHANGES, step } from '../../../extensions/model/geo/change.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { RAD, dot, unit } from '../../../extensions/model/geo/vec.js'
import { healthOf } from './model-health.js'

const make = (kind, fields = {}) => shaped(kind, filled(SHAPES[kind].fields, fields))
const done = (of, kind, said = {}) => step(of, { kind, ...filled(CHANGES[kind].fields, readStrictly(CHANGES[kind].fields, said)) })
const ball = done(make('sphere', { radius: 0.5 }), 'remesh', { edge: 0.012 })
const skin = done(ball, 'displace', { pattern: 'pores', size: 0.04, height: 0.008, detail: 0 }) // which is another one on either side

const stroked = (of, ...list) => {
  const state = begin(of)
  for (const said of list) stroke(state, said)
  return bodyOf(state)
}

// sharper counts the edges whose two faces look apart by more than so many degrees; within leaves out those further from the middle.
function sharper({ points, faces }, degrees, within = Infinity) {
  const looks = faces.map((face) => unit(areaVector(points, face)))
  const known = new Map()
  let out = 0
  faces.forEach((face, f) => face.forEach((a, n) => {
    const b = face[(n + 1) % face.length]
    const key = a < b ? a * 1e7 + b : b * 1e7 + a
    if (known.has(key) && Math.abs(points[a * 3]) < within && dot(looks[f], looks[known.get(key)]) < Math.cos(degrees * RAD)) out++
    known.set(key, f)
  }))
  return out
}

// sheet is a flat piece that is long along x, with a height that only what lies across it changes: so it is the same all along. Its
// height(x, z) is how high it is there now.
function sheet(height, { edge = 0.005, long = 1, wide = 0.3 } = {}) {
  const [n, m] = [Math.round(long / edge), Math.round(wide / edge)]
  const at = (i, j) => i * (m + 1) + j
  const points = Array.from({ length: (n + 1) * (m + 1) }, (_, p) => {
    const z = ((p % (m + 1)) - m / 2) * edge
    return [(Math.floor(p / (m + 1)) - n / 2) * edge, height(z), z]
  })
  const faces = Array.from({ length: n * m }, (_, f) => [Math.floor(f / m), f % m]).map(([i, j]) => [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)])
  return { of: { points: points.flat(), faces, uvs: null, crease: 40 }, height: ({ points }, x, z) => points[at(Math.round(x / edge + n / 2), Math.round(z / edge + m / 2)) * 3 + 1] }
}
const all = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step)

describe('the smoothing brush', () => {
  // A ridge of a centimetre, that is smoothed along.
  const ridge = sheet((z) => 0.01 * Math.exp(-((z / 0.03) ** 2)))
  const ROWS = all(0, 0.08, 0.005)

  it.each([
    ['alone', {}, 0],
    ['with detail that rides on it', { keep: 0.02 }, 0],
    ['with a falloff that is steep at its rim', { falloff: 'flat' }, 0],
    ['on both sides of a mirror', { mirror: ['z'] }, 0.01],
    ['through the middle of a mirror', { mirror: ['x'] }, 0],
  ])('is even along its way, whether the hand is quick or slow: %s', (_, more, z) => {
    const ways = [2, 14, 61].map((places) => {
      const state = begin(ridge.of)
      const live = start(state, { brush: 'smooth', radius: 0.1, ...more })
      for (const x of all(-0.4, 0.4, 0.8 / (places - 1))) dab(live, [x, 0, z])
      close(live)
      const { stroke: told } = finish(live)
      const out = bodyOf(state)
      expect(stroked(ridge.of, JSON.parse(JSON.stringify(told))).points).toEqual(out.points)
      return ROWS.map((row) => all(-0.2, 0.2, 0.005).map((x) => ridge.height(out, x, row)))
    })
    for (const way of ways) {
      expect(way[0][0]).toBeLessThan(0.0085) // it does smooth
      way.forEach((row, r) => {
        expect(Math.max(...row) - Math.min(...row)).toBeLessThan(1e-4)
        row.forEach((high, n) => expect(Math.abs(high - ways[0][r][n])).toBeLessThan(5e-5))
      })
    }
  })

  it('takes away what is small on a mesh as fine as that of a million faces too, and leaves no pit where a bump was', () => {
    const edge = 0.1 / 64
    for (const wave of [8, 12, 16, 22, 32]) {
      const waves = sheet((z) => 0.002 * Math.cos((z / (wave * edge)) * Math.PI * 2), { edge, long: 0.24, wide: 0.24 })
      const out = stroked(waves.of, { brush: 'smooth', at: [0, 0, 0], radius: 0.1 })
      const left = (waves.height(out, 0, 0) - (waves.height(out, 0, (wave / 2) * edge) + waves.height(out, 0, (-wave / 2) * edge)) / 2) / 0.004
      expect(left).toBeLessThan(0.1)
      expect(left).toBeGreaterThan(-0.05)
    }
  })
})

describe('a grab that goes further than its brush is wide', () => {
  const grab = (by, more = {}) => ({ brush: 'grab', at: [0, 0, 0.5], radius: 0.15, by, ...more })

  it.each([1, 1.5, 2, 3])('does not lay the surface over itself: %s radii aside', (far) => {
    const by = [0.15 * far, 0.02, 0]
    const out = stroked(ball, grab(by))
    expect(healthOf(out).faults).toEqual([])
    expect(sharper(out, 90)).toBe(0)
    expect(sharper(stroked(skin, grab(by, { keep: 0.12 })), 120)).toBe(0)
    // Its middle is where the hand is.
    const near = Math.min(...Array.from({ length: out.points.length / 3 }, (_, i) => Math.hypot(out.points[i * 3] - by[0], out.points[i * 3 + 1] - by[1], out.points[i * 3 + 2] - 0.5)))
    expect(near).toBeLessThan(0.012)
  })

  it('is what it was on a way that does not fold anything: as far as the brush has each point, no more and no less', () => {
    const by = [0.05, 0, 0.2] // mostly out of the body
    const { points } = stroked(ball, grab(by))
    let most = 0
    for (let i = 0; i < points.length; i += 3) {
      const t = Math.min(1, Math.hypot(ball.points[i], ball.points[i + 1], ball.points[i + 2] - 0.5) / 0.15)
      for (let k = 0; k < 3; k++) most = Math.max(most, Math.abs(points[i + k] - ball.points[i + k] - by[k] * (1 - t * t) ** 2))
    }
    expect(most).toBeLessThan(1e-3)
  })

  it('goes on without a jump as the hand goes on, and the file has the body of the hand', () => {
    const state = begin(ball)
    const live = start(state, { brush: 'grab', radius: 0.15, mirror: ['x'] })
    dab(live, { at: [0.2, 0.1, 0.45], by: [0, 0, 0.001] })
    let before = null
    for (let far = 0; far <= 0.3; far += 0.005) {
      dab(live, { by: [-far, far * 0.3, 0] })
      const now = state.points.slice()
      // Nothing goes much further than the hand did.
      if (before) expect(Math.max(...now.map((n, i) => Math.abs(n - before[i])))).toBeLessThan(0.007)
      before = now
    }
    dab(live, { by: [-0.24, 0.02, 0] }) // and back a bit
    const { stroke: told } = finish(live)
    const [hand, file] = [bodyOf(state), stroked(ball, JSON.parse(JSON.stringify(told)))]
    expect(file.points).toEqual(hand.points)
    // It crossed the middle, where the other side came to meet it: neither goes through the other.
    expect(sharper(hand, 120)).toBe(0)
  })
})

describe('both sides of a mirror', () => {
  const WAYS = [0, 1, 2, 3].map((i) => [[0.02 + i * 0.03, 0.2, 0.45], [0.08 - i * 0.02, -0.1, 0.48]])
  const over = (brush, more = {}) => WAYS.map((path) => ({ brush, path, radius: 0.09, ...more }))

  it.each(['clay', 'draw', 'layer'])('flow into one another where they meet: %s', (brush) => {
    expect(sharper(stroked(ball, ...over(brush, { mirror: ['x'] })), 60, 0.01)).toBe(0)
  })

  const flat = sheet(() => 0)

  it.each(['draw', 'clay', 'smooth'])('are one stroke where they run into one another, no wider there than elsewhere: %s', (brush) => {
    const { of, height } = brush === 'smooth' ? sheet((z) => 0.01 * Math.exp(-((z / 0.03) ** 2))) : flat
    const out = stroked(of, { brush, path: [[-0.4, 0, 0], [0.4, 0, 0]], radius: 0.1, mirror: ['x'] })
    for (const z of [0.04, 0.06, 0.08]) for (const x of all(0, 0.1, 0.01)) expect(Math.abs(height(out, x, z) - height(out, 0.2, z))).toBeLessThan(1e-4)
  })

  it('flow into one another too where a stroke ends beside its other side, once the hand goes up', () => {
    const state = begin(flat.of)
    const live = start(state, { brush: 'draw', radius: 0.1, mirror: ['x'] })
    for (const x of all(-0.4, -0.04, 0.02)) dab(live, [x, 0, 0])
    expect(close(live).points.length).toBeGreaterThan(0)
    // No fold between the two ends: right beside the middle it is as high as in it.
    expect(flat.height(state, 0.005, 0) - flat.height(state, 0, 0)).toBeLessThan(0.005 * 0.05)
    const { stroke: told } = finish(live)
    expect(stroked(flat.of, told).points).toEqual(bodyOf(state).points)
  })

  it('are one brush where they are in one place', () => {
    const top = (x) => Math.max(...stroked(ball, { brush: 'draw', at: [x, 0, 0.5], radius: 0.12, mirror: ['x'] }).points.filter((_, i) => i % 3 === 2))
    expect(top(0.004) - top(0)).toBeLessThan(0.001)
  })

  it('do not crumple what rides on a form that is another one on either side', () => {
    const was = sharper(skin, 60)
    const [one, both] = [{}, { mirror: ['x'] }].map((more) => sharper(stroked(skin, ...over('clay', { keep: 0.08, ...more })), 60) - was)
    expect(both).toBeLessThanOrEqual(one * 2 + 3)
  })
})
