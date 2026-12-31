// What must not happen to a surface under a brush, by numbers: that it lies over itself when a hand takes it further than the brush is
// wide, that a crease comes where both sides of a mirror meet, and that the pores on it are crumpled.
import { describe, expect, it } from 'vitest'
import { filled, readStrictly } from '../../../extensions/model/doc/fields.js'
import { begin, bodyOf, dab, finish, start, stroke } from '../../../extensions/model/geo/brush.js'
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
