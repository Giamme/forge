// Where things line up on the design board.
import { describe, expect, it } from 'vitest'
import { distances, snap, spotIn, spread, union } from '../../../internal/extensions/builtin/design/view/snap.js'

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
})

it('spreads boxes evenly', () => {
  expect(spread(box(153, 0), [box(0, 0), box(300, 0)], 6)).toMatchObject({ x: -3, gaps: [{ from: 100, to: 150 }, { from: 250, to: 300 }] })
  expect(spread(box(318, 0), [box(0, 0), box(160, 0)], 6)).toMatchObject({ x: 2, gaps: [{ from: 100, to: 160 }, { from: 260, to: 320 }] })
  expect(spread(box(500, 0), [box(0, 0), box(160, 0)], 6).gaps).toEqual([])
})

it('measures from one box to another', () => {
  expect(distances(box(10, 10, 20, 20), box(0, 0, 100, 100)).map((d) => [d.axis, d.to - d.from])).toEqual([['x', 10], ['x', 70], ['y', 10], ['y', 70]])
  expect(distances(box(0, 0, 10, 10), box(50, 0, 10, 10))).toEqual([{ axis: 'x', from: 10, to: 50, at: 5 }])
  expect(union([box(0, 0), null, box(200, 100)])).toEqual(box(0, 0, 300, 150))
  expect(union([])).toBeNull()
})

describe('a spot in a container', () => {
  const column = [box(0, 0), box(0, 60), box(0, 120)]
  const outer = box(0, 0, 100, 200)
  it('is between two of a column', () => {
    expect(spotIn(outer, column, 'y', false, { x: 50, y: 10 })).toMatchObject({ index: 0 })
    expect(spotIn(outer, column, 'y', false, { x: 50, y: 40 })).toEqual({ index: 1, line: { x: 0, y: 55, width: 100, height: 0 } })
    expect(spotIn(outer, column, 'y', false, { x: 50, y: 199 })).toMatchObject({ index: 3 })
    expect(spotIn(outer, [], 'y', false, { x: 50, y: 199 })).toEqual({ index: 0, line: null })
  })
  it('is in the line of a grid the point is in', () => {
    const grid = [box(0, 0), box(110, 0), box(220, 0), box(0, 60), box(110, 60)]
    const wide = box(0, 0, 330, 120)
    expect(spotIn(wide, grid, 'x', false, { x: 200, y: 20 })).toMatchObject({ index: 2, line: { x: 215, y: 0, height: 50 } })
    expect(spotIn(wide, grid, 'x', false, { x: 320, y: 20 })).toMatchObject({ index: 3, line: { y: 0 } })
    expect(spotIn(wide, grid, 'x', false, { x: 5, y: 90 })).toMatchObject({ index: 3, line: { y: 60 } })
    expect(spotIn(wide, grid, 'x', false, { x: 300, y: 90 })).toMatchObject({ index: 5 })
  })
  it('runs the other way where the container does', () => {
    const row = [box(220, 0), box(110, 0), box(0, 0)]
    expect(spotIn(box(0, 0, 320, 50), row, 'x', true, { x: 310, y: 20 })).toMatchObject({ index: 0 })
    expect(spotIn(box(0, 0, 320, 50), row, 'x', true, { x: 200, y: 20 })).toMatchObject({ index: 1, line: { x: 215 } })
    expect(spotIn(box(0, 0, 320, 50), row, 'x', true, { x: 1, y: 20 })).toMatchObject({ index: 3 })
  })
})
