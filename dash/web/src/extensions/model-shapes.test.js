// Model's shapes: each is closed, faces outwards, has the size it was told, and changes and joins as it should.
import { describe, expect, it } from 'vitest'
import { filled, readAll } from '../../../extensions/model/doc/fields.js'
import { areaOf, closed, edges, finish, refine, slice, volumeOf, weld } from '../../../extensions/model/geo/body.js'
import { boxAround, copiesOf, placed } from '../../../extensions/model/geo/build.js'
import { CHANGES, changed, noise } from '../../../extensions/model/geo/change.js'
import { linesOf, nest, roundOff, signed, through } from '../../../extensions/model/geo/path.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { boxOf, boxSize, cross, dot, moved, sub, unit } from '../../../extensions/model/geo/vec.js'
import { built, one, sceneOf } from './model-kit.js'

const make = (kind, given = {}) => {
  const fields = readAll(SHAPES[kind].fields, given, (_, message) => {
    throw new Error(message)
  })
  return shaped(kind, filled(SHAPES[kind].fields, fields))
}
const near = (a, b, by = 1e-4) => a.forEach((n, i) => expect(Math.abs(n - b[i]), `${a} is not ${b}`).toBeLessThan(by))

// outward says that no triangle's normals look away from the way it faces.
function outward(mesh) {
  const at = (i) => [0, 1, 2].map((k) => mesh.positions[i * 3 + k])
  for (let i = 0; i < mesh.index.length; i += 3) {
    const [a, b, c] = [mesh.index[i], mesh.index[i + 1], mesh.index[i + 2]]
    const face = cross(sub(at(b), at(a)), sub(at(c), at(a)))
    if (Math.hypot(...face) < 1e-10) continue
    for (const v of [a, b, c]) if (dot(unit(face), [0, 1, 2].map((k) => mesh.normals[v * 3 + k])) < 0) return false
  }
  return true
}

const GEAR = 'M-1 -1H1V1H-1Z M-0.5 -0.5V0.5H0.5V-0.5Z'
const HEART = 'M0 -0.5C-0.1 -0.35 -0.5 -0.1 -0.5 0.2C-0.5 0.5 -0.1 0.55 0 0.25C0.1 0.55 0.5 0.5 0.5 0.2C0.5 -0.1 0.1 -0.35 0 -0.5Z'

const SOLID = [
  ['a box', 'box', { size: [1, 2, 3] }, 6, [1, 2, 3]],
  ['a round box', 'box', { size: [1, 2, 3], bevel: 0.1 }, 5.95, [1, 2, 3]],
  ['a box as round as it goes', 'box', { size: 1, bevel: 9 }, 0.51, [1, 1, 1]],
  ['a cylinder', 'cylinder', {}, Math.PI / 4, [1, 1, 1]],
  ['a round cylinder', 'cylinder', { bevel: 0.1 }, 0.77, [1, 1, 1]],
  ['a cone', 'cylinder', { top: 0 }, Math.PI / 12, [1, 1, 1]],
  ['a prism of six sides', 'cylinder', { sides: 6 }, 0.6495, [0.866, 1, 1]],
  ['a pipe', 'cylinder', { wall: 0.1 }, 0.2827, [1, 1, 1]],
  ['a slice of a cylinder', 'cylinder', { arc: 90 }, Math.PI / 16, [0.707, 1, 0.5]],
  ['half a pipe', 'cylinder', { arc: 180, wall: 0.1, bevel: 0.02 }, 0.141, [1, 1, 0.5]],
  ['a ball', 'sphere', {}, 0.52, [1, 1, 1]],
  ['a dome', 'sphere', { part: 0.5 }, 0.26, [1, 0.5, 1]],
  ['an icosphere', 'icosphere', { steps: 3 }, 0.518, [1, 1, 1]],
  ['a gem', 'icosphere', { steps: 0 }, 0.317, [0.851, 0.851, 0.851]],
  ['a capsule', 'capsule', {}, 0.163, [0.5, 1, 0.5]],
  ['a ring', 'torus', {}, 0.112, [1.04, 0.24, 1.04]],
  ['half a ring', 'torus', { arc: 180 }, 0.056, [1.04, 0.24, 0.52]],
  ['a vase', 'lathe', { smooth: true }, 0.259, [0.8, 0.8, 0.8]],
  ['a glass', 'lathe', { profile: [[0, 0], [0.3, 0], [0.35, 0.4], [0.3, 0.8]], smooth: true, wall: 0.02 }, 0.037, [0.7, 0.8, 0.7]], // prettier-ignore
  ['a turned ring', 'lathe', { profile: [[0.3, 0], [0.5, 0], [0.5, 0.2], [0.3, 0.2], [0.3, 0]] }, 0.1, [1, 0.2, 1]], // prettier-ignore
  ['a plate with a hole', 'extrude', { path: GEAR, bevel: 0.05 }, 0.586, [2, 2, 0.2]],
  ['a heart with a wide bevel', 'extrude', { path: HEART, bevel: 0.08 }, 0.12, [1, 0.95, 0.2]],
  ['a twisted column', 'extrude', { depth: 2, twist: 90, taper: 0.5 }, 1.2, null],
  ['a cable', 'tube', {}, 0.0096, null],
  ['a horn with a tip', 'tube', { radius: [0.1, 0.05, 0] }, 0.0143, null],
  ['a rod with flat ends', 'tube', { points: [[0, 0, 0], [0, 1, 0]], radius: 0.1, round: false }, 0.0309, [0.2, 1, 0.2]], // prettier-ignore
  ['a closed tube', 'tube', { closed: true, points: [[1, 0, 0], [0, 0.4, 1], [-1, 0, 0], [0, -0.4, -1]], radius: 0.1 }, 0.19, null], // prettier-ignore
  ['a pyramid of points', 'mesh', {}, 0.2667, [1, 0.8, 1]],
]

describe('the shapes', () => {
  it.each(SOLID)('%s is closed, faces outwards, and is as large as it was told', (_, kind, given, volume, size) => {
    const body = make(kind, given)
    const mesh = finish(body)
    expect(closed(body)).toBe(true)
    expect(outward(mesh)).toBe(true)
    expect(volumeOf(mesh)).toBeGreaterThan(volume * 0.97)
    expect(volumeOf(mesh)).toBeLessThan(volume * 1.03)
    if (size) near(boxSize(boxOf(mesh.positions)), size, 0.02)
    for (const list of [mesh.positions, mesh.normals, mesh.uvs]) expect(list.every(Number.isFinite)).toBe(true)
  })

  it('a plane lies on the ground, faces up, and is open', () => {
    const body = make('plane', { size: [2, 1] })
    const mesh = finish(body)
    expect(closed(body)).toBe(false)
    near(boxSize(boxOf(mesh.positions)), [2, 0, 1])
    expect([...mesh.normals.slice(0, 3)]).toEqual([0, 1, 0])
  })

  it('a mesh whose faces were wound the other way round is turned out', () => {
    const { points, faces } = filled(SHAPES.mesh.fields, {})
    const body = make('mesh', { points, faces: faces.map((face) => face.toReversed()) })
    expect(volumeOf(finish(body))).toBeGreaterThan(0)
  })

  it('a face that names a point that is not there is told', () => {
    expect(() => make('mesh', { points: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 7]] })).toThrow('names point 7, and it has points 0 to 2') // prettier-ignore
  })

  it('a flat face stays flat beside a round edge, and a hard edge stays hard', () => {
    const round = finish(make('box', { size: 1, bevel: 0.1 }))
    const top = [...Array(round.positions.length / 3).keys()].filter((i) => Math.abs(round.positions[i * 3 + 1] - 0.5) < 1e-6 && Math.abs(round.positions[i * 3]) < 0.41 && Math.abs(round.positions[i * 3 + 2]) < 0.41)
    expect(top.length).toBeGreaterThan(3)
    for (const i of top) expect(round.normals[i * 3 + 1]).toBeGreaterThan(0.99)
    expect(finish(make('box', {})).positions.length / 3).toBe(24)
    expect(edges(make('box', {})).length / 6).toBe(12)
    expect(edges(make('sphere', {})).length).toBe(0)
  })

  it('low, high and a number make it coarser and finer', () => {
    const faces = (detail) => make('sphere', { detail }).faces.length
    expect(faces('low')).toBeLessThan(faces('normal'))
    expect(faces('normal')).toBeLessThan(faces('high'))
    expect(faces(0.5)).toBe(faces('low'))
  })

  it('flat gives every face its own shade', () => {
    const mesh = finish(make('icosphere', { steps: 1, flat: true }))
    expect(mesh.positions.length / 3).toBe(mesh.index.length)
  })

  it('a mesh welds back to the body it came from', () => {
    const body = make('box', { bevel: 0.1 })
    const again = weld(finish(body))
    expect(closed(again)).toBe(true)
    expect(volumeOf(finish(again))).toBeCloseTo(volumeOf(finish(body)), 5)
  })
})

describe('outlines', () => {
  it('reads every command of a path, also with nothing between the switches of an arc', () => {
    const [line] = linesOf('m0 0h2v1l-1 1-1-1z')
    expect(line).toEqual({ points: [[0, 0], [2, 0], [2, 1], [1, 2], [0, 1]], closed: true }) // prettier-ignore
    const [arc] = linesOf('M0 0a1 1 0 012 0a1 1 0 01-2 0z')
    expect(Math.abs(signed(arc.points))).toBeCloseTo(Math.PI, 1)
    const [curve] = linesOf('M0 0C0 1 1 1 1 0S2-1 2 0Q2.5 1 3 0T4 0')
    expect(curve.closed).toBe(false)
    expect(curve.points.at(-1)).toEqual([4, 0])
  })

  it('says what is wrong with a path', () => {
    expect(() => linesOf('L0 0')).toThrow('begins with M')
    expect(() => linesOf('M0 0 L1')).toThrow('2 at a time')
    expect(() => linesOf('M0 0 X1 1')).toThrow('cannot have "X"')
  })

  it('knows a hole from a shape within a hole, however they are drawn', () => {
    const square = (r) => [[-r, -r], [r, -r], [r, r], [-r, r]] // prettier-ignore
    const shapes = nest([square(1), square(3), square(2).toReversed()])
    expect(shapes.map((loops) => loops.length).sort()).toEqual([1, 2])
    for (const [outer, ...holes] of shapes) {
      expect(signed(outer)).toBeGreaterThan(0)
      for (const hole of holes) expect(signed(hole)).toBeLessThan(0)
    }
  })

  it('rounds corners by as much as their sides have room for', () => {
    const square = [[0, 0], [1, 0], [1, 1], [0, 1]] // prettier-ignore
    expect(signed(roundOff(square, 0.1, 8))).toBeCloseTo(1 - (4 - Math.PI) * 0.01, 3)
    expect(signed(roundOff(square, 50, 16))).toBeCloseTo(Math.PI / 4, 2)
  })

  it('goes through all points of a curve', () => {
    const points = [[0, 0, 0], [1, 1, 0], [2, 0, 1]] // prettier-ignore
    const curve = through(points, { parts: 4 })
    expect(curve).toHaveLength(9)
    near(curve[4], points[1])
    near(curve[8], points[2])
  })
})

describe('the modifiers', () => {
  const after = (kind, given, ...list) =>
    finish(changed(make(kind, given), list.map((one) => ({ kind: one.kind, ...filled(CHANGES[one.kind].fields, one) })))) // prettier-ignore

  it('bends a stem from its lower end on', () => {
    const mesh = after('box', { size: [0.1, 1, 0.1] }, { kind: 'bend', angle: 90 })
    const { min, max } = boxOf(mesh.positions)
    near(min, [-0.05, -0.5, -0.05], 0.01)
    // A quarter of a ring whose arc is a metre long reaches 2/pi to the side and as far up.
    near(max, [2 / Math.PI, -0.5 + 2 / Math.PI + 0.05, 0.05], 0.01)
    expect(volumeOf(mesh)).toBeCloseTo(0.01, 3)
    expect(outward(mesh)).toBe(true)
  })

  it('twists, tapers, softens and roughens, and what was closed stays closed', () => {
    expect(volumeOf(after('box', { size: [0.3, 1, 0.1] }, { kind: 'twist', angle: 180 }))).toBeCloseTo(0.03, 2)
    expect(volumeOf(after('box', {}, { kind: 'taper', to: 0 }))).toBeCloseTo(1 / 3, 2)
    expect(volumeOf(after('box', {}, { kind: 'subdivide', times: 3 }))).toBeLessThan(0.5)
    const rock = changed(make('icosphere', { steps: 2 }), [{ kind: 'noise', amount: 0.1, size: 0.4, seed: 3 }])
    expect(closed(rock)).toBe(true)
    expect(outward(finish(rock))).toBe(true)
  })

  it('are done one after the other', () => {
    const one = boxOf(after('box', { size: [0.1, 1, 0.1] }, { kind: 'bend', angle: 90 }, { kind: 'taper', to: 0.5 }).positions)
    const other = boxOf(after('box', { size: [0.1, 1, 0.1] }, { kind: 'taper', to: 0.5 }, { kind: 'bend', angle: 90 }).positions)
    expect(one).not.toEqual(other)
  })

  it('say when they make too much of it', () => {
    expect(() => after('sphere', { detail: 4 }, { kind: 'subdivide', times: 4 })).toThrow('too many faces')
  })

  it('the same seed gives the same bumps', () => {
    expect(noise([0.3, 1.2, -4.5], 7)).toBe(noise([0.3, 1.2, -4.5], 7))
    expect(noise([0.3, 1.2, -4.5], 7)).not.toBe(noise([0.3, 1.2, -4.5], 8))
  })

  it('cutting it finer leaves its form', () => {
    const box = make('box', {})
    expect(volumeOf(finish(slice(box, 1, [-0.2, 0, 0.2])))).toBeCloseTo(1, 6)
    const fine = refine(box, 0.2)
    expect(closed(fine)).toBe(true)
    expect(areaOf(finish(fine))).toBeCloseTo(6, 6)
  })
})

describe('the joins', () => {
  const ball = { name: 'Ball', shape: 'sphere', radius: 0.6, position: [0.5, 0.5, 0.5], material: 'red' }
  const box = { name: 'Box', shape: 'box', material: 'blue' }
  const looks = { materials: { red: { color: '#ff0000' }, blue: { color: '#0000ff' } } }

  it('cuts one body from another, and the cut has the material of what cut it', async () => {
    const { made } = await one({ name: 'Cut', join: 'subtract', children: [box, ball] }, looks)
    expect(made.error).toBeUndefined()
    expect(volumeOf(made.mesh)).toBeCloseTo(0.888, 2)
    expect(outward(made.mesh)).toBe(true)
    expect(closed(weld(made.mesh))).toBe(true)
    expect(made.mesh.runs.map((run) => run.material).sort()).toEqual(['blue', 'red'])
  })

  it('a cutter with no material of its own leaves that of the body', async () => {
    const { material: _, ...plain } = ball
    const { made } = await one({ name: 'Cut', join: 'subtract', children: [box, plain] }, looks)
    expect(made.mesh.runs.map((run) => run.material)).toEqual(['blue'])
  })

  it('joins, shares and wraps', async () => {
    const volume = async (join) => volumeOf((await one({ name: 'J', join, children: [box, ball] }, looks)).made.mesh)
    const [union, shared, wrapped] = [await volume('union'), await volume('intersect'), await volume('hull')]
    const alone = volumeOf(finish(make('sphere', { radius: 0.6 })))
    expect(union + shared).toBeCloseTo(1 + alone, 2)
    expect(wrapped).toBeGreaterThan(union)
  })

  it('runs parts softly into one another, with their colours', async () => {
    const parts = [{ name: 'A', shape: 'sphere', radius: 0.4, material: 'red' }, { name: 'B', shape: 'sphere', radius: 0.4, position: [0.6, 0, 0], material: 'blue' }] // prettier-ignore
    const hard = (await one({ name: 'J', join: 'union', children: parts }, looks)).made
    const soft = (await one({ name: 'J', join: 'union', blend: 0.2, detail: 'low', children: parts }, looks)).made
    expect(volumeOf(soft.mesh)).toBeGreaterThan(volumeOf(hard.mesh))
    expect(closed(weld(soft.mesh))).toBe(true)
    expect(soft.mesh.colours).toHaveLength(soft.mesh.positions.length)
    const [left, right] = [soft.mesh.positions.findIndex((n, i) => i % 3 === 0 && n < -0.35), soft.mesh.positions.findIndex((n, i) => i % 3 === 0 && n > 0.95)]
    expect(soft.mesh.colours[left]).toBeGreaterThan(0.95)
    expect(soft.mesh.colours[right + 2]).toBeGreaterThan(0.95)
  })

  it.each([
    ['box', { size: 0.5, bevel: 0.05 }],
    ['cylinder', { radius: 0.2, height: 0.6, top: 0.1 }],
    ['cylinder', { radius: 0.3, height: 0.4, wall: 0.1 }],
    ['cylinder', { radius: 0.3, height: 0.4, sides: 5 }],
    ['cylinder', { radius: 0.3, height: 0.4, arc: 200 }],
    ['sphere', { part: 0.5 }],
    ['icosphere', { steps: 3 }],
    ['capsule', {}],
    ['torus', {}],
    ['lathe', {}],
    ['lathe', { profile: [[0, 0], [0.3, 0], [0.35, 0.6]], wall: 0.06 }], // prettier-ignore
    ['extrude', { path: GEAR, depth: 0.5 }],
    ['tube', { radius: [0.1, 0.05, 0.1] }],
  ])('a %s alone in a soft join %o keeps its volume and its place', async (shape, given) => {
    const { made } = await one({ name: 'J', join: 'union', blend: 0.01, children: [{ name: 'A', shape, ...given }] })
    expect(made.error).toBeUndefined()
    const plain = finish(make(shape, given))
    expect(volumeOf(made.mesh) / volumeOf(plain)).toBeGreaterThan(0.9)
    expect(volumeOf(made.mesh) / volumeOf(plain)).toBeLessThan(1.1)
    near(boxSize(boxOf(made.mesh.positions)), boxSize(boxOf(plain.positions)), 0.06)
  }, 30_000)

  it('says which part cannot be joined, and why', async () => {
    const error = async (child, more) => (await one({ name: 'J', join: 'union', ...more, children: [box, child] }, looks)).made.error
    expect(await error({ name: 'Sheet', shape: 'plane' })).toContain('Sheet is not closed')
    expect(await error({ name: 'Bulb', light: 'point' })).toContain('Bulb is a light')
    expect(await error({ name: 'Sheet', shape: 'plane' }, { blend: 0.1 })).toContain('Sheet is not closed')
    expect(await error({ name: 'Form', shape: 'mesh' }, { blend: 0.1 })).toBeUndefined()
    expect((await one({ name: 'J', join: 'union' })).made.error).toContain('nothing in it')
  })

  it('a join in a join, a moved origin and copies all count', async () => {
    const { made } = await one({
      name: 'Plate',
      join: 'subtract',
      children: [
        { name: 'Slab', shape: 'box', size: [1, 0.1, 1], origin: 'bottom' },
        { name: 'Holes', join: 'union', children: [{ name: 'Hole', shape: 'cylinder', radius: 0.05, height: 1, position: [0.3, 0, 0], repeat: { count: 4, around: 'y' } }] },
      ],
    })
    near(made.box.min, [-0.5, 0, -0.5])
    expect(volumeOf(made.mesh)).toBeCloseTo(0.1 - 4 * Math.PI * 0.0025 * 0.1, 3)
  })
})

describe('where things stand', () => {
  it('an origin says what an object turns about', async () => {
    const boxes = async (origin) => (await one({ name: 'A', shape: 'box', size: [1, 2, 3], origin })).made.box
    near((await boxes('bottom')).min, [-0.5, 0, -1.5])
    near((await boxes('top left')).min, [0, -2, -1.5])
    near((await boxes([0, 0, 1])).max, [0.5, 1, 0])
  })

  it('copies stand in a row, in a ring, in a grid, and mirrored', () => {
    const at = (object) => copiesOf({ position: [1, 0, 0], ...object }).map(({ pre }) => moved(pre, [1, 0, 0]))
    near(at({ repeat: { count: 3, offset: [2, 0, 0] } }).flat(), [1, 0, 0, 3, 0, 0, 5, 0, 0])
    near(at({ repeat: { count: 4, around: 'y' } }).flat(), [1, 0, 0, 0, 0, -1, -1, 0, 0, 0, 0, 1])
    near(at({ repeat: { count: 3, around: 'z', angle: 90 } }).flat(), [1, 0, 0, Math.SQRT1_2, Math.SQRT1_2, 0, 0, 1, 0])
    expect(at({ repeat: [{ count: 3, offset: [1, 0, 0] }, { count: 2, offset: [0, 0, 1] }] })).toHaveLength(6) // prettier-ignore
    near(at({ mirror: 'x' }).flat(), [1, 0, 0, -1, 0, 0])
  })

  it('a camera and a light look where they are told', async () => {
    const scene = sceneOf([
      { name: 'Ball', shape: 'sphere', position: [0, 1, 0] },
      { name: 'View', camera: true, position: [0, 1, 5], look: 'Ball' },
      { name: 'Spot', light: 'spot', position: [3, 1, 0], look: [0, 1, 0] },
    ])
    const list = placed(scene, await built(scene))
    const way = (name, axis) => {
      const m = list.find(({ object }) => object.name === name).matrix
      return [0, 1, 2].map((k) => -m[axis * 4 + k])
    }
    near(way('View', 2), [0, 0, -1])
    near(way('Spot', 1), [-1, 0, 0])
  })

  it('the box around some objects is that of their forms, not of their boxes', async () => {
    const scene = sceneOf([{ name: 'Ball', shape: 'sphere', rotation: [30, 45, 10], position: [1, 1, 1] }])
    near(boxSize(boxAround(placed(scene, await built(scene)))), [1, 1, 1], 0.01)
  })
})
