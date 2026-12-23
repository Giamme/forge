// @vitest-environment node
// Outlines that cross or touch, as logos and icons are full of them: made into outlines of what they fill together, and
// into bodies that are closed.
import { describe, expect, it } from 'vitest'
import { filled, readAll } from '../../../extensions/model/doc/fields.js'
import { apart, united } from '../../../extensions/model/geo/apart.js'
import { closed, finish, volumeOf } from '../../../extensions/model/geo/body.js'
import { crossing, signed } from '../../../extensions/model/geo/path.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'

const box = (x, y, wide, high) => [[x, y], [x + wide, y], [x + wide, y + high], [x, y + high]]
const back = (loop) => loop.slice().reverse()
const areaOf = (loops) => loops.reduce((sum, loop) => sum + signed(loop), 0)
const dataOf = (loops) => loops.map((loop) => `M${loop.map((p) => p.join(' ')).join('L')}Z`).join('')
const thick = (path) =>
  shaped('extrude', filled(SHAPES.extrude.fields, readAll(SHAPES.extrude.fields, { path, depth: 1, bevel: 0 }, (_, message) => {
    throw new Error(message)
  })))

// turns is how often loops go round a place.
const turns = (loops, [x, y]) =>
  loops.reduce((sum, loop) => {
    loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length]
      if (a[1] > y !== b[1] > y && a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) > x) sum += b[1] > a[1] ? 1 : -1
    })
    return sum
  }, 0)

const seeded = (n) => () => {
  n = (Math.imul(n ^ (n >>> 15), 1 | n) + 0x6d2b79f5) | 0
  return ((n ^ (n >>> 14)) >>> 0) / 4294967296
}

describe('outlines taken apart', () => {
  const star = Array.from({ length: 5 }, (_, i) => [Math.cos((i * 4 * Math.PI) / 5), Math.sin((i * 4 * Math.PI) / 5)])

  it.each([
    ['two bars that cross', [box(28, 20, 8, 36), box(18, 28, 28, 8)], 448, 1],
    ['two that lie on one another with sides in one line', [box(0, 0, 10, 10), box(5, 0, 10, 10)], 150, 1],
    ['the same one twice', [box(0, 0, 10, 10), box(0, 0, 10, 10)], 100, 1],
    ['a hole that goes the other way round', [box(0, 0, 10, 10), back(box(2, 2, 4, 4))], 84, 2],
    ['one within another that goes the same way', [box(0, 0, 10, 10), box(2, 2, 4, 4)], 100, 1],
    ['a figure of eight', [[[0, 0], [10, 10], [10, 0], [0, 10]]], 50, 2],
    ['two that touch in a corner', [box(0, 0, 5, 5), box(5, 5, 5, 5)], 50, 2],
    ['a star drawn in one line', [star], areaOf(apart([star])), 1],
  ])('%s, as an SVG fills them', (_, loops, area, count) => {
    const got = apart(loops)
    expect(areaOf(got)).toBeCloseTo(area, 6)
    expect(got).toHaveLength(count)
    expect(crossing(got)).toBe(false)
  })

  it('by the other rule what is gone round twice is empty', () => {
    expect(areaOf(apart([box(0, 0, 10, 10), box(2, 2, 4, 4)], 'evenodd'))).toBeCloseTo(84, 6)
    expect(apart([box(0, 0, 10, 10), box(0, 0, 10, 10)], 'evenodd')).toEqual([])
    const [whole, hollow] = [apart([star]), apart([star], 'evenodd')]
    expect(turns(whole, [0, 0])).toBe(1)
    expect(turns(hollow, [0, 0])).toBe(0)
  })

  it('one after another, as somebody writes them for a shape: a hole lies within, and what crosses is one', () => {
    expect(areaOf(united([box(0, 0, 10, 10), box(2, 2, 6, 6)]))).toBeCloseTo(64, 6)
    expect(areaOf(united([box(0, 0, 10, 10), box(2, 2, 6, 6), box(4, -5, 2, 20)]))).toBeCloseTo(96, 6)
    expect(areaOf(united([back(box(0, 0, 10, 10)), box(5, 5, 10, 10)]))).toBeCloseTo(175, 6)
  })

  it('whatever crosses: what was filled is filled once, and nothing crosses any more', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const random = seeded(seed * 7919)
      // Every third one has its corners on a grid, where many meet.
      const n = () => (seed % 3 ? random() * 8 : Math.floor(random() * 8))
      const loops = Array.from({ length: 1 + Math.floor(random() * 4) }, () => Array.from({ length: 3 + Math.floor(random() * 8) }, () => [n(), n()]))
      for (const [rule, fills] of [['nonzero', (count) => count !== 0], ['evenodd', (count) => count % 2 !== 0]]) {
        const got = apart(loops, rule)
        expect(crossing(got), `${seed}`).toBe(false)
        for (let i = 0; i < 40; i++) {
          const at = [random() * 8, random() * 8]
          expect(turns(got, at), `${seed} ${rule} ${at}`).toBe(fills(turns(loops, at)) ? 1 : 0)
        }
      }
    }
  })
})

describe('a thick outline', () => {
  it.each([
    ['of bars that cross', [box(-0.4, -0.05, 0.8, 0.1), box(-0.05, -0.4, 0.1, 0.8)], 0.15],
    ['of an outline with a hole, whichever way it goes', [box(-0.5, -0.5, 1, 1), box(-0.2, -0.2, 0.4, 0.4)], 0.84],
    ['of a bar over a hole', [box(-0.5, -0.5, 1, 1), box(-0.4, -0.4, 0.8, 0.8), box(-0.05, -0.6, 0.1, 1.2)], 0.36 + 0.08 + 0.02],
    // The corners of these lie in one line across, which the cutting of a cap meets as flat triangles.
    ['with corners in one line', [[[3, 1], [6, 0], [3.5, 2.5], [4, 3], [3, 5], [2.6, 3.4], [1, 5], [2.33333, 2.33333], [2, 1], [2.66667, 1.66667]]], null],
  ])('%s is one closed body', (_, loops, volume) => {
    const made = thick(dataOf(loops))
    expect(closed(made)).toBe(true)
    expect(volumeOf(finish(made))).toBeCloseTo(volume ?? areaOf(loops), 4)
  })
})
