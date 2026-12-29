// Where boxes line up (~kit/snap.js).
import { describe, expect, it } from 'vitest'
import { distances, inside, middle, snap, spread, touch, union } from '../../../internal/extensions/kit/snap.js'

const box = (x, y, width = 100, height = 50) => ({ x, y, width, height })

describe('snap', () => {
  it('moves a box to the nearest edge or middle within reach', () => {
    expect(snap(box(103, 300), [box(0, 0, 100), box(500, 0)], 6)).toMatchObject({ x: -3, y: 0, lines: [{ axis: 'x', at: 100, from: 0, to: 350 }] })
    expect(snap(box(448, 80), [box(450, 0, 96)], 6)).toMatchObject({ x: 0 }) // its middle is there
    expect(snap(box(200, 200), [box(0, 0)], 6)).toEqual({ x: 0, y: 0, lines: [] })
  })
  it('moves only the parts that may', () => {
    const other = [box(200, 0)]
    expect(snap(box(97, 0), other, 6, { x: [1], y: [] })).toMatchObject({ x: 3, y: 0 })
    expect(snap(box(97, 3), other, 6, { x: [0], y: [] })).toMatchObject({ x: 0, y: 0 })
  })
  it('works in small units as in large ones', () => {
    // An icon of 24 units at 30 pixels each: six pixels are a fifth of a unit.
    const got = snap(box(4.13, 10, 3, 3), [box(4, 2, 3, 3), box(12, 2, 0, 20)], 0.2)
    expect(got.x).toBeCloseTo(-0.13)
    expect(got.lines.map((l) => [l.axis, l.at])).toEqual([['x', 4], ['x', 5.5], ['x', 7]])
  })
})

it('spreads boxes evenly', () => {
  expect(spread(box(153, 0), [box(0, 0), box(300, 0)], 6)).toMatchObject({ x: -3, gaps: [{ from: 100, to: 150 }, { from: 250, to: 300 }] })
  expect(spread(box(318, 0), [box(0, 0), box(160, 0)], 6)).toMatchObject({ x: 2, gaps: [{ from: 100, to: 160 }, { from: 260, to: 320 }] })
  expect(spread(box(500, 0), [box(0, 0), box(160, 0)], 6).gaps).toEqual([])
})

it('measures from one box to another', () => {
  expect(distances(box(10, 10, 20, 20), box(0, 0, 100, 100)).map((d) => [d.axis, d.to - d.from])).toEqual([['x', 10], ['x', 70], ['y', 10], ['y', 70]])
  expect(distances(box(0, 0, 10, 10), box(50, 0, 10, 10))).toEqual([{ axis: 'x', from: 10, to: 50, at: 5 }])
  expect(distances(box(0, 0, 1, 1), box(1.2, 0, 1, 1), 0.01)).toHaveLength(1)
})

it('says what holds a place, what touches, and what is around them all', () => {
  expect([inside(box(0, 0), { x: 100, y: 50 }), inside(box(0, 0), { x: 101, y: 50 })]).toEqual([true, false])
  expect([touch(box(0, 0), box(99, 0)), touch(box(0, 0), box(100, 0))]).toEqual([true, false])
  expect(middle(box(10, 10))).toEqual({ x: 60, y: 35 })
  expect(union([box(0, 0), null, box(200, 100)])).toEqual(box(0, 0, 300, 150))
  expect(union([])).toBeNull()
})
