// @vitest-environment node
// Where Model puts something new: where it is wanted if there is room, beside what is there if not, and on a floor.
import { describe, expect, it } from 'vitest'
import { roomFor } from '../../../extensions/model/geo/room.js'

const cube = (size = 1) => ({ min: [-size / 2, 0, -size / 2], max: [size / 2, size, size / 2] })
const thing = (name, [x, y, z], [wide, high, deep]) => ({ name, box: { min: [x - wide / 2, y, z - deep / 2], max: [x + wide / 2, y + high, z + deep / 2] } })
const how = { square: 0.1, toward: [0.5, 1] }

describe('room for something new', () => {
  it('is where it is wanted, also beside what it only touches', () => {
    expect(roomFor(cube(), [0, 0, 0], [], how)).toEqual([0, 0, 0])
    expect(roomFor(cube(), [0, 0, 0], [thing('A', [1, 0, 0], [1, 1, 1]), thing('B', [0, 1, 0], [1, 1, 1])], how)).toEqual([0, 0, 0])
  })

  it('is to the right of what is there, then to its left and before it, as the eye sees them, and not behind it', () => {
    const all = []
    const add = (toward) => {
      const at = roomFor(cube(), [0, 0, 0], all, { square: 0.1, toward }).map((n) => Math.round(n * 1e6) / 1e6 + 0)
      all.push(thing(`${all.length}`, at, [1, 1, 1]))
      return at
    }
    expect([add([0.5, 1]), add([0.5, 1]), add([0.5, 1]), add([0.5, 1]), add([0.5, 1])]).toEqual([[0, 0, 0], [1.1, 0, 0], [-1.1, 0, 0], [0, 0, 1.1], [1.1, 0, 1.1]])
    // Seen from the right the scene's right is what lies behind.
    all.length = 1
    expect([add([1, 0]), add([1, 0]), add([1, 0])]).toEqual([[0, 0, -1.1], [0, 0, 1.1], [1.1, 0, 0]])
  })

  it('is on a floor and not beside it, as high as it is there', () => {
    const floor = thing('Floor', [0, 0, 0], [8, 0.2, 8])
    const floorAt = (x, z, floors) => (floors.has('Floor') && Math.abs(x) <= 4 && Math.abs(z) <= 4 ? 0.2 : null)
    expect(roomFor(cube(), [0, 0, 0], [floor], { ...how, floorAt })).toEqual([0, 0.2, 0])
    expect(roomFor(cube(), [0, 0, 0], [floor, thing('A', [0, 0.2, 0], [1, 1, 1])], { ...how, floorAt })).toEqual([1.1, 0.2, 0])
    // What is no three times as wide is in the way, however thin.
    expect(roomFor(cube(), [0, 0, 0], [thing('Wall', [0, 0, 0], [8, 3, 0.1])], how)).toEqual([0, 0, 1.1])
  })

  it('is beside a sheet that stands in it, and for a sheet beside what stands on it', () => {
    const poster = { min: [-0.5, 0, 0], max: [0.5, 1, 0] }
    expect(roomFor(cube(), [0, 0, 0], [{ name: 'Poster', box: poster }], how)).toEqual([1.1, 0, 0])
    expect(roomFor(poster, [0, 0, 0], [{ name: 'Poster', box: poster }], how)).toEqual([1.1, 0, 0])
    const sheet = { min: [-0.5, 0, -0.5], max: [0.5, 0, 0.5] }
    expect(roomFor(sheet, [0, 0, 0], [thing('A', [0, 0, 0], [1, 1, 1])], how)).toEqual([1.1, 0, 0])
    expect(roomFor(cube(), [0, 0, 0], [{ name: 'Sheet', box: sheet }], how)).toEqual([0, 0, 0])
  })

  it('is where it is wanted when all round it is full', () => {
    const all = Array.from({ length: 400 }, (_, i) => thing(`${i}`, [(i % 20) - 10, 0, Math.floor(i / 20) - 10], [1, 1, 1]))
    expect(roomFor(cube(), [0, 0, 0], all, how)).toEqual([0, 0, 0])
  })
})
