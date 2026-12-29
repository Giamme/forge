// Where in a container of the design board something is put.
import { describe, expect, it } from 'vitest'
import { spotIn } from '../../../internal/extensions/builtin/design/view/spot.js'

const box = (x, y, width = 100, height = 50) => ({ x, y, width, height })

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
  it('is beside what stands in a line, whatever stands below it', () => {
    // The name of a page and its button, with the links under both.
    const head = [box(0, 0), box(0, 60, 300), box(200, 0)]
    const wide = box(0, 0, 300, 110)
    expect(spotIn(wide, head, 'x', false, { x: 120, y: 20 })).toMatchObject({ index: 2, line: { x: 150, y: 0 } })
    expect(spotIn(wide, head, 'x', false, { x: 290, y: 20 })).toMatchObject({ index: 3 })
    expect(spotIn(wide, head, 'x', false, { x: 10, y: 80 })).toMatchObject({ index: 1, line: { y: 60 } })
  })
  it('runs the other way where the container does', () => {
    const row = [box(220, 0), box(110, 0), box(0, 0)]
    expect(spotIn(box(0, 0, 320, 50), row, 'x', true, { x: 310, y: 20 })).toMatchObject({ index: 0 })
    expect(spotIn(box(0, 0, 320, 50), row, 'x', true, { x: 200, y: 20 })).toMatchObject({ index: 1, line: { x: 215 } })
    expect(spotIn(box(0, 0, 320, 50), row, 'x', true, { x: 1, y: 20 })).toMatchObject({ index: 3 })
  })
})
