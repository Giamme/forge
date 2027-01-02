// The changes that work on the faces, edges and points of a body, and the tool that an AI makes them with. Volumes and
// areas are reckoned by hand where they can be; for the rest a body has to stay sound (model-health.js).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { check } from '../../../extensions/model/doc/check.js'
import { filled } from '../../../extensions/model/doc/fields.js'
import { readChanges, readScene } from '../../../extensions/model/doc/scene.js'
import { areaVector, finish, heldIn, pointOf, subdivide, together } from '../../../extensions/model/geo/body.js'
import { bodyIn } from '../../../extensions/model/geo/build.js'
import { CHANGES, changed, step } from '../../../extensions/model/geo/change.js'
import { netOf } from '../../../extensions/model/geo/net.js'
import { DEFORM } from '../../../extensions/model/geo/ops/deform.js'
import { EDITS } from '../../../extensions/model/geo/ops/edit.js'
import { MARKS } from '../../../extensions/model/geo/ops/marks.js'
import { REMESH } from '../../../extensions/model/geo/ops/remesh.js'
import { SCULPT } from '../../../extensions/model/geo/ops/sculpt.js'
import { UNWRAP } from '../../../extensions/model/geo/ops/unwrap.js'
import { edgesOf, facesOf, pointsOf } from '../../../extensions/model/geo/select.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { boxCentre, boxOf, boxSize, dot, length, unit } from '../../../extensions/model/geo/vec.js'
import { meshOf, readFile } from '../../../extensions/model/in/files.js'
import { glbOf } from '../../../extensions/model/out/glb.js'
import { starterOf } from '../../../extensions/model/starter/list.js'
import { control } from '../../../extensions/model/view/fields.js'
import { brokenIn, tidied } from '../../../extensions/model/geo/tidy.js'
import { healthOf } from './model-health.js'
import { built, one, project, sceneOf, serve, solids, worker } from './model-kit.js'

afterEach(() => vi.unstubAllGlobals())

let kit
beforeAll(async () => void (kit = await solids()))

const make = (kind, fields = {}) => shaped(kind, filled(SHAPES[kind].fields, fields))
const box = () => make('box', { size: [2, 2, 2] })
const said = (list) => readChanges(list, true).map(({ kind, ...fields }) => ({ kind, ...filled(CHANGES[kind].fields, fields) }))
const doing = (of, ...list) => changed(of, said(list))
const at = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]
// joining does changes that name another body, B, which stands at a place.
const joining = (of, other, place, ...list) => changed(of, said(list), { kit, others: { B: [{ mesh: finish(other), matrix: at(...place), material: 'red' }] } })
const sound = (of, how) => {
  const health = healthOf(of, how)
  expect(health.faults).toEqual([])
  return health
}
// solid is a sound body with no rim: it says how much it holds, how much skin it has and how many faces.
const solid = (of, how) => {
  const { rims, volume, area, faces } = sound(of, how)
  expect(rims).toBe(0)
  return { volume, area, faces }
}
const only = (of, list) => list.map((f) => of.faces[f].length).sort((a, b) => a - b)
const UP = { facing: 'up' }
// meets are the numbers of the points that a choice meets.
const meets = (of, choice) => [...pointsOf(of, choice)].flatMap((n, i) => (n > 0 ? [i] : []))
const grid = () => doing(box(), { kind: 'loopcut', near: [1, 0, 1], count: 3 }, { kind: 'loopcut', near: [0, 1, 1], count: 3 }, { kind: 'loopcut', near: [1, 1, 0], count: 3 })
const cylinder = () => make('cylinder', { sides: 16 })
const comb = () => make('extrude', { path: 'M0 0H4V4H3V1H2V4H1V1H0Z', depth: 1 })
const holes = () => make('extrude', { path: 'M0 0H10V10H0Z M1 1V9H4V1Z M6 1V9H9V1Z', depth: 1 })

it('has each kind of change in one table only, as the last would take the place of the others', () => {
  const kinds = [DEFORM, EDITS, MARKS, REMESH, SCULPT, UNWRAP].flatMap((table) => Object.keys(table))
  expect(kinds.filter((kind, i) => kinds.indexOf(kind) !== i)).toEqual([])
})

describe('faces that are pulled', () => {
  // A box of 2 by 2 by 2: its volume is 8 and its skin 24.
  it.each([
    ['out', { by: 1 }, 12, 32, 10],
    ['out and smaller', { by: -1, size: 0.5 }, 8 - 7 / 3, null, 10],
    ['to a tip', { by: 1, size: 0, steps: 4 }, 8 + 4 / 3, 20 + 4 * Math.SQRT2, 21],
    ['in steps', { by: 1, steps: 3 }, 12, 32, 18],
    ['along a way', { by: 1, along: [1, 1, 0] }, 8 + 4 * Math.SQRT1_2, null, 10],
    ['through places', { through: [[0, 2, 0], [0, 3, 0]] }, 16, 40, 38],
  ])('go %s', (_, fields, volume, area, faces) => {
    const out = solid(doing(box(), { kind: 'extrude', select: UP, ...fields }))
    expect(out.volume).toBeCloseTo(volume, 9)
    if (area !== null) expect(out.area).toBeCloseTo(area, 9)
    expect(out.faces).toBe(faces)
  })

  it('go round a bend, and end where they look to its side', () => {
    const of = doing(box(), { kind: 'extrude', select: UP, by: 2, bend: 90, to: 'right', steps: 6 })
    solid(of)
    const [end] = facesOf(of, { tag: 'new' })
    expect(unit(areaVector(of.points, of.faces[end])).map((n) => Math.round(n * 1e6) / 1e6 + 0)).toEqual([1, 0, 0])
  })

  it('go as one, or each by itself', () => {
    const together_ = doing(grid(), { kind: 'extrude', select: UP, by: 1 })
    expect(solid(together_)).toMatchObject({ faces: 96 + 16 })
    const each = doing(grid(), { kind: 'extrude', select: UP, by: 1, each: true, size: 0.5 })
    expect(solid(each)).toMatchObject({ faces: 96 + 16 * 4 })
    // Sixteen stumps of a foot of 0.25 and a head of 0.0625.
    expect(solid(each).volume).toBeCloseTo(8 + (16 * (0.25 + 0.0625 + 0.125)) / 3, 9)
  })

  it('keep their distance on every side when they swell over an edge', () => {
    const of = doing(box(), { kind: 'extrude', select: { any: [UP, { facing: 'right' }] }, by: 0.5, swell: true })
    expect(solid(of).volume).toBeCloseTo(8 + 2 * (2.5 * 2.5 - 4), 9)
    expect(boxOf(of.points).max).toEqual([1.5, 1.5, 1])
  })

  it('stay sound round a hole, and have to begin at an edge', () => {
    solid(doing(holes(), { kind: 'extrude', select: { facing: 'front' }, by: 0.5 }))
    solid(doing(grid(), { kind: 'dissolve', select: { near: [0.75, 1, 0.75] } }, { kind: 'extrude', select: { facing: 'up', not: { near: [0.25, 1, 0.25] } }, by: 0.5 }))
    expect(() => doing(box(), { kind: 'extrude', select: 'all', by: 0.5 })).toThrow('make it larger with move and out')
  })

  it('go on from an open rim', () => {
    const cup = doing(cylinder(), { kind: 'delete', select: { facing: 'up', within: 10 } })
    const higher = doing(cup, { kind: 'extrude', select: { rim: true }, by: 0.5 })
    expect(sound(higher)).toMatchObject({ rims: 16 })
    expect(boxSize(boxOf(higher.points))[1]).toBeCloseTo(1.5, 9)
    solid(doing(cup, { kind: 'extrude', select: { rim: true }, by: 0.3, size: 0 }))
  })

  it('are framed, all as one or each, and lie deeper when it is said', () => {
    const framed = doing(box(), { kind: 'inset', select: UP, by: 0.5 })
    expect(solid(framed)).toMatchObject({ faces: 10 })
    expect(solid(framed).volume).toBeCloseTo(8, 9)
    const [inner] = facesOf(framed, { tag: 'new' })
    expect(length(areaVector(framed.points, framed.faces[inner])) / 2).toBeCloseTo(1, 9)
    // The frustum of a pit: 0.5 deep, 4 at its mouth and 1 at its ground.
    expect(solid(doing(box(), { kind: 'inset', select: UP, by: 0.5, depth: -0.5 })).volume).toBeCloseTo(8 - (0.5 * (4 + 1 + 2)) / 3, 9)
    expect(solid(doing(grid(), { kind: 'inset', select: 'all', by: 0.05, each: true }))).toMatchObject({ faces: 96 * 5 })
    solid(doing(comb(), { kind: 'inset', select: { side: [0.5, 0.5, 0.5] }, by: 0.05 }))
  })
})

describe('edges and corners that are bevelled', () => {
  it('has a box lose what is reckoned', () => {
    const w = 0.5
    const { volume, faces } = solid(doing(box(), { kind: 'bevel', select: { sharp: 30 }, width: w }))
    expect(volume).toBeCloseTo(8 - 12 * (w * w * 0.5) * (2 - 2 * w) - 8 * w ** 3 * (5 / 6), 9)
    expect(faces).toBe(6 + 12 + 8)
  })

  it.each([2, 3, 4, 5])('comes nearer to a round edge with %i steps, and stays closed', (steps) => {
    const round = 8 - 12 * (0.25 - (Math.PI * 0.25) / 4) - 8 * (0.125 - (Math.PI * 0.125) / 6)
    const { volume } = solid(doing(box(), { kind: 'bevel', select: { sharp: 30 }, width: 0.5, steps }))
    expect(volume).toBeLessThan(round)
    expect(volume).toBeGreaterThan(8 - 12 * 0.125 - 8 * 0.125 * (5 / 6))
  })

  it.each([
    ['one edge', { near: [1, 1, 0] }],
    ['two that meet', { any: [{ near: [1, 1, 0] }, { near: [0, 1, 1] }] }],
    ['a ring of four', { facing: 'up', outline: true }],
    ['all', 'all'],
  ])('works on %s', (_, select) => {
    for (const steps of [1, 2, 3]) {
      const { volume } = solid(doing(box(), { kind: 'bevel', select, width: 0.3, steps }))
      expect(volume).toBeLessThan(8)
      expect(volume).toBeGreaterThan(6)
    }
  })

  it('takes a corner off, and all rims of a round body, and edges in a flat surface', () => {
    expect(solid(doing(box(), { kind: 'bevel', select: { near: [1, 1, 1] }, what: 'points', width: 0.6 })).volume).toBeCloseTo(8 - 0.6 ** 3 / 6, 9)
    solid(doing(cylinder(), { kind: 'bevel', select: { sharp: 60 }, width: 0.05, steps: 3 }))
    solid(doing(comb(), { kind: 'bevel', select: { sharp: 30 }, width: 0.1, steps: 2 }))
    const flat = doing(grid(), { kind: 'bevel', select: { loop: [0.5, 1, 0.25] }, width: 0.05, steps: 2 })
    expect(solid(flat).volume).toBeCloseTo(8, 9)
  })
})

describe('faces that are cut', () => {
  it('goes round a body as often as is said, and where', () => {
    for (const [fields, faces] of [[{}, 10], [{ count: 3 }, 18], [{ slide: 0.9 }, 10], [{ count: 2, spread: 0.9 }, 14]]) {
      const out = solid(doing(box(), { kind: 'loopcut', near: [1, 0.5, 1], ...fields }))
      expect(out).toMatchObject({ faces })
      expect(out.volume).toBeCloseTo(8, 9)
      expect(out.area).toBeCloseTo(24, 9)
    }
    const here = doing(box(), { kind: 'loopcut', near: [1, 0.2, 1], here: true })
    expect(here.points.filter((n, i) => i % 3 === 1 && Math.abs(n - 0.2) < 1e-9)).toHaveLength(4)
  })

  it.each([
    ['both sides kept', box, { at: [0, 0.3, 0] }, 8, 10],
    ['what lies behind', box, { at: [0, 0.5, 0], keep: 'behind' }, 6, 6],
    ['what lies ahead, through edges', box, { way: [1, 1, 0], keep: 'ahead' }, 4, 5],
    ['a body with teeth, cut in three pieces', comb, { at: [0, 2, 0], keep: 'behind' }, 6, 26],
    ['a frame with two holes', holes, { way: 'front', keep: 'behind' }, 26, null],
  ])('is cut by a plane: %s', (_, shape, fields, volume, faces) => {
    const out = solid(doing(shape(), { kind: 'knife', ...fields }))
    expect(out.volume).toBeCloseTo(volume, 9)
    if (faces) expect(out.faces).toBe(faces)
  })

  it('leaves the cut open when it is said, and only cuts the faces that are chosen', () => {
    expect(sound(doing(box(), { kind: 'knife', at: [0, 0.5, 0], keep: 'behind', close: false }))).toMatchObject({ rims: 4 })
    const part = doing(box(), { kind: 'knife', way: 'right', select: UP })
    expect(facesOf(part, UP)).toHaveLength(2)
    expect(facesOf(part, { facing: 'down' })).toHaveLength(1)
    solid(part)
  })

  it('is divided, joined by edges and made of three-cornered faces, and loses nothing', () => {
    for (const list of [
      [{ kind: 'divide', select: UP, times: 3 }],
      [{ kind: 'divide', select: UP, times: 3 }, { kind: 'triangulate' }],
      [{ kind: 'connect', select: { any: [{ near: [1, 1, 1] }, { near: [-1, 1, -1] }] } }],
      [{ kind: 'connect', select: { ring: [1, 0, 1] }, what: 'edges' }],
    ]) {
      const out = solid(doing(box(), ...list))
      expect(out.volume).toBeCloseTo(8, 9)
      expect(out.area).toBeCloseTo(24, 9)
    }
    expect(solid(doing(comb(), { kind: 'triangulate' })).area).toBeCloseTo(42, 9)
  })

  it('has no face without an area, where points lie in one line, nor a pocket with nothing in it', () => {
    // A box with a point in the middle of an edge, and a line for a face there: 0, 8, 1 and back.
    const [a, b] = [box(), box()]
    const middle = [0, 1, 2].map((k) => (a.points[k] + a.points[3 + k]) / 2)
    const line = { ...a, uvs: null, points: [...a.points, ...middle], faces: a.faces.map((face) => face.slice()) }
    const at = line.faces.findIndex((face) => face.some((i, k) => i === 0 && face[(k + 1) % 4] === 1))
    line.faces[at].splice(line.faces[at].indexOf(0) + 1, 0, 8)
    line.faces.push([0, 1, 8])
    expect(healthOf(line).faults).toEqual(['a face with no area (1)'])
    const out = tidied(line)
    expect(solid(out)).toMatchObject({ faces: 6, volume: 8 })
    // Two faces back to back come out, and what lay beside them lies side by side.
    const pocket = { ...b, uvs: null, faces: [...b.faces, b.faces[0].slice().reverse(), b.faces[0].slice()] }
    expect(tidied(pocket).faces).toHaveLength(6)
    expect(brokenIn(pocket)).toBe('two faces in one place')
    expect(brokenIn(b, { rims: true })).toBeNull()
    expect(brokenIn({ ...b, faces: b.faces.slice(1) }, { rims: true })).toBe('a hole')
  })
})

describe('faces that are joined, filled, taken away', () => {
  const LEFT = { facing: 'left' }
  const RIGHT = { facing: 'right' }

  it('makes a tunnel through a body', () => {
    const of = doing(box(), { kind: 'inset', select: { any: [LEFT, RIGHT] }, by: 0.5 }, { kind: 'bridge', from: { tag: 'new', ...LEFT }, to: { tag: 'new', ...RIGHT } })
    expect(solid(of).volume).toBeCloseTo(6, 9)
    expect(healthOf(of).turns).toBe(0)
    solid(doing(box(), { kind: 'inset', select: { any: [LEFT, RIGHT] }, by: 0.5 }, { kind: 'bridge', from: { tag: 'new', ...LEFT }, to: { tag: 'new', ...RIGHT }, steps: 8, twist: 90, size: 0.5 }))
  })

  it('makes a handle, and says why a straight one is none', () => {
    const post = doing(make('box', { size: [1, 4, 1] }), { kind: 'loopcut', near: [0.5, 0, 0.5], count: 6 })
    const handle = { kind: 'bridge', from: { near: [0.5, 1.2, 0] }, to: { near: [0.5, -1.2, 0] } }
    const of = doing(post, { ...handle, bow: 1 })
    expect(solid(of).volume).toBeGreaterThan(4)
    expect(healthOf(of).turns).toBe(0)
    expect(() => doing(post, handle)).toThrow(/say bow/)
  })

  it('joins two rims with as many points, or not', () => {
    const tube = (sides, up) => {
      const of = make('cylinder', { sides })
      return { ...of, points: of.points.map((n, i) => (i % 3 === 1 ? n + up : n)) }
    }
    const caps = { kind: 'delete', select: { any: [{ facing: 'up', within: 10 }, { facing: 'down', within: 10 }] } }
    for (const sides of [16, 10]) {
      const of = doing(together([tube(16, 0), tube(sides, 3)]), caps, { kind: 'bridge', from: { rim: [0, 0.5, 0.5] }, to: { rim: [0, 2.5, 0.5] }, steps: 3 })
      expect(sound(of)).toMatchObject({ rims: 16 + sides })
    }
  })

  it.each(['face', 'fan', 'grid'])('fills a rim with a %s', (how) => {
    const whole = healthOf(cylinder()).volume
    const cup = doing(cylinder(), { kind: 'delete', select: { facing: 'up', within: 10 } })
    const of = doing(cup, { kind: 'fill', how })
    expect(solid(of).volume).toBeCloseTo(whole, 9)
    if (how === 'grid') expect(only(of, facesOf(of, { tag: 'new' })).every((n) => n === 4)).toBe(true)
  })

  it('takes edges away without a change of the form', () => {
    const sides = ['up', 'down', 'left', 'right', 'front', 'back'].map((facing) => ({ kind: 'dissolve', select: { facing } }))
    const of = doing(grid(), ...sides)
    expect(solid(of)).toMatchObject({ faces: 6 })
    expect(of.points).toHaveLength(8 * 3)
    expect(solid(doing(grid(), { kind: 'dissolve', what: 'edges', select: { loop: [1, 0, 0.25] } }))).toMatchObject({ faces: 80 })
    expect(solid(doing(box(), { kind: 'dissolve', what: 'points', select: { near: [1, 1, 1] } })).volume).toBeCloseTo(8 - 8 / 3, 9)
  })

  it('has points become one, and faces a piece of their own', () => {
    expect(solid(doing(grid(), { kind: 'split', select: UP }, { kind: 'merge' }))).toMatchObject({ faces: 96 })
    expect(sound(doing(grid(), { kind: 'split', select: UP }), { doubles: false })).toMatchObject({ rims: 32 })
    expect(solid(doing(grid(), { kind: 'merge', how: 'one', select: { near: [0, 1, 0], radius: 0.6 } }))).toMatchObject({ faces: 92 })
    expect(() => doing(box(), { kind: 'merge' })).toThrow('no two of the 8 points are within 0.001 m of one another')
  })
})

describe('points that are moved', () => {
  it('moves, turns and sizes them about their middle', () => {
    const of = doing(box(), { kind: 'move', select: UP, by: [0, 1, 0], size: 0.5 })
    // The frustum of a pyramid, 3 high.
    expect(solid(of).volume).toBeCloseTo((3 * (4 + 1 + 2)) / 3, 9)
    expect(solid(doing(box(), { kind: 'move', select: 'all', out: 0.5 })).volume).toBeCloseTo(27, 9)
    const turned = doing(box(), { kind: 'move', select: UP, turn: [0, 90, 0], about: [1, 0, 1] })
    const middle = boxCentre(boxOf(meets(turned, { box: [[-9, 0.9, -9], [9, 9, 9]] }).flatMap((i) => pointOf(turned.points, i))))
    expect(middle).toEqual([0, 1, 2].map((n) => expect.closeTo(n, 9)))
  })

  it('takes those near along when the choice is soft', () => {
    const of = doing(grid(), { kind: 'move', select: { near: [0, 1, 0], radius: 0.1, soft: 0.9 }, by: [0, 1, 0] })
    const heights = [0, 0.5, 1].map((x) => pointOf(of.points, meets(of, { box: [[x - 0.01, 0.9, -0.01], [x + 0.01, 3, 0.01]] })[0])[1])
    expect(heights[0]).toBeCloseTo(2, 9)
    expect(heights[1]).toBeGreaterThan(1)
    expect(heights[1]).toBeLessThan(2)
    expect(heights[2]).toBeCloseTo(1, 9)
  })

  it('levels, rounds, slides and evens', () => {
    const middle = { facing: 'up', box: [[-0.6, 0, -0.6], [0.6, 2, 0.6]] }
    const round = doing(grid(), { kind: 'circle', select: middle, radius: 0.6 })
    const rim = new Set(edgesOf(round, { ...middle, outline: true }).flatMap((e) => [netOf(round).edges[e].a, netOf(round).edges[e].b]))
    expect(rim.size).toBe(8)
    for (const i of rim) expect(Math.hypot(round.points[i * 3], round.points[i * 3 + 2])).toBeCloseTo(0.6, 9)
    expect(solid(round).volume).toBeCloseTo(8, 9)

    const slant = doing(box(), { kind: 'move', select: { near: [1, 1, 1] }, by: [0, 0.5, 0] })
    expect(solid(doing(slant, { kind: 'level', select: { facing: 'up', within: 60 }, way: 'up', at: [0, 1, 0] })).volume).toBeCloseTo(8, 9)

    const slid = doing(grid(), { kind: 'slide', select: { loop: [1, 0.5, 0.25] }, to: 'up', part: 0.5 })
    expect(slid.points.filter((n, i) => i % 3 === 1 && Math.abs(n - 0.75) < 1e-9)).toHaveLength(16)
    expect(solid(slid).volume).toBeCloseTo(8, 9)

    const rough = doing(grid(), { kind: 'move', select: { near: [0, 1, 0] }, by: [0, 0.5, 0] })
    expect(solid(doing(rough, { kind: 'relax', select: UP, times: 10 })).area).toBeLessThan(solid(rough).area)
  })
})

describe('a whole body', () => {
  it('gets walls, inwards, outwards or both', () => {
    expect(solid(doing(box(), { kind: 'solidify', by: 0.1 })).volume).toBeCloseTo(8 - 1.8 ** 3, 9)
    expect(solid(doing(box(), { kind: 'solidify', by: 0.1, side: 'out' })).volume).toBeCloseTo(2.2 ** 3 - 8, 9)
    expect(solid(doing(box(), { kind: 'delete', select: UP }, { kind: 'solidify', by: 0.05 })).volume).toBeCloseTo(8 - 1.9 * 1.9 * 1.95, 9)
    expect(solid(doing(make('plane', { size: [2, 1] }), { kind: 'solidify', by: 0.1, side: 'both' })).volume).toBeCloseTo(0.2, 9)
  })

  it('is the same on both sides of a mirror, to the last digit, and welded where they meet', () => {
    const of = doing(grid(), { kind: 'extrude', select: { near: [1, 0.25, 0.25] }, by: 1, size: 0.5, bend: 40 }, { kind: 'mirror' })
    solid(of)
    const all = new Set(Array.from({ length: of.points.length / 3 }, (_, i) => pointOf(of.points, i).map((n) => n + 0).join()))
    for (let i = 0; i < of.points.length / 3; i++) expect(all).toContain([-of.points[i * 3], of.points[i * 3 + 1], of.points[i * 3 + 2]].map((n) => n + 0).join())
  })

  it('has its faces look outward again', () => {
    const wrong = doing(box(), { kind: 'flip', select: { any: [UP, { facing: 'left' }] } })
    expect(healthOf(wrong).faults).not.toEqual([])
    expect(solid(doing(wrong, { kind: 'outward' })).volume).toBeCloseTo(8, 9)
    expect(solid(doing(box(), { kind: 'flip' }, { kind: 'outward' })).volume).toBeCloseTo(8, 9)
    // The inner side of a wall looks inward.
    expect(solid(doing(box(), { kind: 'solidify', by: 0.1 }, { kind: 'flip' }, { kind: 'outward' })).volume).toBeCloseTo(8 - 1.8 ** 3, 9)
  })

  it('keeps the edges that are held through a subdivision, by as much as they are', () => {
    const [none, half, all] = [0, 0.5, 1].map((part) => solid(doing(box(), { kind: 'hold', select: { sharp: 30 }, part }, { kind: 'subdivide', times: 2 })).volume)
    expect(all).toBeCloseTo(8, 9)
    expect(half).toBeLessThan(all)
    expect(none).toBeLessThan(half)
    expect(none).toBeCloseTo(healthOf(subdivide(subdivide(box()))).volume, 9)
    const cut = doing(box(), { kind: 'hold', select: { facing: 'up', outline: true } }, { kind: 'loopcut', near: [0, 1, 1] })
    const held = heldIn(cut)
    expect(netOf(cut).edges.map(({ a, b }) => held(a, b)).filter(Boolean)).toEqual(Array(6).fill(1))
  })
})

describe('two bodies', () => {
  it.each([
    ['subtract', 7, 24],
    ['union', 15, 42],
    ['intersect', 1, 6],
  ])('come to one: %s', (how, volume, area) => {
    const of = joining(box(), box(), [1, 1, 1], { kind: 'boolean', with: 'B', how })
    expect(solid(of).volume).toBeCloseTo(volume, 5)
    expect(solid(of).area).toBeCloseTo(area, 5)
    // What was a flat face is one again, however many triangles it was cut in.
    expect(of.faces.length).toBeLessThanOrEqual(12)
  })

  it('has faces of the other one new, and of its material', () => {
    const of = joining({ ...box(), looks: Array(6).fill('oak') }, make('box', { size: [1, 4, 1] }), [0, 0, 0], { kind: 'boolean', with: 'B' })
    expect(solid(of).volume).toBeCloseTo(6, 5)
    const cut = facesOf(of, { tag: 'new' })
    expect(cut).toEqual(facesOf(of, { material: 'red' }))
    expect(cut).toHaveLength(4)
    expect(facesOf(of, { material: 'oak' })).toHaveLength(of.faces.length - 4)
  })

  it('goes on after: the edge of a cut is bevelled', () => {
    solid(joining(box(), box(), [1, 1, 1], { kind: 'boolean', with: 'B' }, { kind: 'bevel', select: { sharp: 30 }, width: 0.1, steps: 3 }))
  })

  it('stays sound where the two touch along an edge only', () => {
    const { volume } = solid(joining(box(), box(), [2, 2, 0], { kind: 'boolean', with: 'B', how: 'union' }), { doubles: false })
    expect(volume).toBeCloseTo(16, 5)
    // Two halves that a cut leaves with one edge of the body between them.
    const cut = joining(joining(box(), box(), [1, 1, 0], { kind: 'boolean', with: 'B' }), box(), [-1, -1, 0], { kind: 'boolean', with: 'B' })
    expect(solid(cut, { doubles: false }).volume).toBeCloseTo(4, 5)
  })

  it('pulls the band between two cuts out or in, as a groove', () => {
    const [low, high] = [{ kind: 'loopcut', near: [1, 0.2, 1], here: true }, { kind: 'loopcut', near: [1, 0.4, 1], here: true }]
    const out = solid(doing(box(), low, high, { kind: 'extrude', select: { ring: [1, 0.3, 1] }, by: -0.1, swell: true }))
    expect(out.volume).toBeLessThan(8 - 4 * 2 * 0.2 * 0.1 * 0.8)
    expect(out.volume).toBeGreaterThan(8 - 4 * 2 * 0.2 * 0.1 * 1.2)
  })

  it('says so when they do not meet', () => {
    expect(() => joining(box(), box(), [5, 0, 0], { kind: 'boolean', with: 'B' })).toThrow('B does not reach into it')
  })
})

describe('what goes along', () => {
  // An op that makes faces keeps what those said that they come of, and where a picture lies on them.
  it.each([
    ['extrude', { kind: 'extrude', select: UP, by: 0.5, steps: 2 }],
    ['inset', { kind: 'inset', select: UP, by: 0.3 }],
    ['bevel', { kind: 'bevel', select: { facing: 'up', outline: true }, width: 0.2, steps: 2 }],
    ['loopcut', { kind: 'loopcut', near: [1, 0, 1] }],
    ['knife', { kind: 'knife', at: [0, 0.2, 0], keep: 'ahead' }],
    ['divide', { kind: 'divide', select: 'all' }],
    ['mirror', { kind: 'mirror', at: [0.5, 0, 0] }],
    ['solidify', { kind: 'solidify', by: 0.1 }],
    ['triangulate', { kind: 'triangulate' }],
    ['subdivide', { kind: 'subdivide', times: 1 }],
  ])('has %s keep names, materials, marks and colours', (_, change) => {
    const lid = (f) => box().faces[f].every((i) => box().points[i * 3 + 1] > 0)
    const dressed = { ...box(), looks: box().faces.map((_, f) => (lid(f) ? 'red' : 'blue')), tags: box().faces.map((_, f) => (lid(f) ? ['lid'] : null)), marks: { soft: Array(8).fill(0.5) }, colours: Array(24).fill(0.25) }
    const of = doing(dressed, change)
    solid(of)
    expect(facesOf(of, { tag: 'lid' }).length).toBeGreaterThan(0)
    expect(new Set(of.looks)).toEqual(new Set(['red', 'blue']))
    for (const n of of.marks.soft) expect(n).toBeCloseTo(0.5, 9)
    for (const n of of.colours) expect(n).toBeCloseTo(0.25, 9)
  })
})

describe('a choice', () => {
  it('meets a whole side, round corners that are no edges', () => {
    const of = doing(grid(), { kind: 'dissolve', select: UP })
    expect(facesOf(grid(), { side: [0.1, 1, 0.1] })).toHaveLength(16)
    expect(facesOf(of, { side: [0.1, 1, 0.1] })).toHaveLength(1)
    expect(facesOf(cylinder(), { side: [0.5, 0, 0], within: 40 })).toHaveLength(16)
  })

  it('meets the edges round faces, every so many of them, and one rim of several', () => {
    expect(edgesOf(grid(), { facing: 'up', outline: true })).toHaveLength(16)
    expect(facesOf(grid(), { facing: 'up', every: 2 })).toHaveLength(8)
    const pipe = doing(cylinder(), { kind: 'delete', select: { any: [{ facing: 'up', within: 10 }, { facing: 'down', within: 10 }] } })
    expect(edgesOf(pipe, { rim: true })).toHaveLength(32)
    expect(edgesOf(pipe, { rim: [0, 0.5, 0.5] })).toHaveLength(16)
  })

  it('that meets nothing says what there is, and nothing is done in silence', () => {
    expect(() => doing(box(), { kind: 'extrude', select: { near: [0, 5, 0], radius: 0.1 }, by: 1 })).toThrow(/meets none of its faces: the nearest face is 4 from that place; there are 6 faces, from \[-1, -1, -1\] to \[1, 1, 1\]/)
    expect(() => doing(box(), { kind: 'bevel', select: { rim: true }, width: 0.1 })).toThrow(/meets none of its edges: /)
    expect(() => doing(box(), { kind: 'tag', select: { tag: 'lid' }, name: 'x' })).toThrow(/meets none of its faces: there are 6 faces.*1 look up/)
    // Each op with a choice says so, whatever else it is told.
    const more = { extrude: { by: 1 }, bridge: { from: { tag: 'no' }, to: UP }, tag: { name: 'x' }, mark: { name: 'x' }, slide: { to: 'up' }, move: { by: [0, 1, 0] }, dress: { material: 'red' } }
    for (const [kind, { fields, group }] of Object.entries(CHANGES)) {
      // fill looks at the rims first, and a box has none.
      if (group !== 'mesh' || !EDITS[kind] || kind === 'fill' || !(fields.select || fields.from?.kind === 'select')) continue
      expect(() => doing(box(), { kind, ...(kind === 'bridge' ? {} : { select: { tag: 'no' } }), ...more[kind] }), kind).toThrow(/meets none of its/)
    }
  })

  it.each([
    ['a bevel with no room', { kind: 'bevel', select: 'all', width: 1.2 }, /at most 0\.999/],
    ['an inset with no room', { kind: 'inset', select: UP, by: 1.2 }, /at most 0\.999/],
    ['walls that would meet', { kind: 'solidify', by: 1 }, /at most 0\.999/],
    ['a plane beside it', { kind: 'knife', at: [0, 5, 0] }, /does not go through it/],
    ['a mirror beside it', { kind: 'mirror', at: [2, 0, 0] }, /nothing of it lies on that side/],
    ['a closed body to fill', { kind: 'fill' }, /no open rim to fill/],
    ['all of it taken away', { kind: 'delete', select: 'all' }, /nothing would be left/],
    ['points with no edge that way', { kind: 'slide', select: { near: [1, 1, 1] }, to: 'up' }, /no edge leads that way/],
    ['a move that is none', { kind: 'move', select: UP }, /as it is nothing moves/],
    ['a name that has a meaning', { kind: 'tag', select: UP, name: 'new' }, /say another/],
  ])('refuses %s, and says why', (_, change, why) => {
    expect(() => doing(box(), change)).toThrow(why)
  })
})

// A seeded chain of changes at random, over shapes of all kinds: whatever can be done leaves a body sound that was, and what
// cannot be done says so. This is what found most of the faults there were.
describe('any changes after one another', () => {
  const random = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const FROM = [
    () => make('box', { size: [1, 1, 1] }), () => make('box', { size: [1, 2, 0.5], bevel: 0.1 }), () => make('cylinder', { sides: 8 }), () => make('cylinder', { wall: 0.1, sides: 10 }),
    () => make('torus', { sides: 8 }), () => comb(), () => make('icosphere', { steps: 1 }), () => subdivide(box()), () => make('plane'), () => make('sphere', { sides: 10 }),
  ] // prettier-ignore
  const post = () => finish(make('box', { size: [0.3, 3, 0.3] }))

  // Where a surface has come to lie on itself no choice and no cut has a clear meaning any more: a chain ends there.
  const touches = (of) => {
    const net = netOf(of)
    for (let i = 0; i < of.points.length / 3; i++) {
      const ways = net.at(i).map((e) => unit(pointOf(of.points, net.edges[e].a === i ? net.edges[e].b : net.edges[e].a).map((n, k) => n - of.points[i * 3 + k])))
      if (ways.some((a, j) => ways.some((b, k) => k > j && dot(a, b) > 1 - 1e-9))) return true
    }
    return healthOf(of).faults.length > 0
  }

  function chain(seed, long) {
    const next = random(seed)
    const pick = (list) => list[Math.floor(next() * list.length)]
    let of = pick(FROM)()
    const list = []
    for (let n = 0; n < long && of.faces.length < 6000; n++) {
      const { min, max } = boxOf(of.points)
      const size = Math.max(...max.map((one_, k) => one_ - min[k]))
      const place = () => min.map((n, k) => +(n + (max[k] - n) * next()).toFixed(3))
      const way = () => pick(['up', 'down', 'left', 'right', 'front', 'back', [next() - 0.5, next() - 0.5, next() - 0.5]])
      const faces = () => pick([{ facing: way() }, { near: place() }, { near: place(), radius: size * 0.3 }, { near: place(), grow: 1 }, { tag: 'new' }, { ring: place() }, { side: place() }, { facing: way(), every: 2 }])
      const edges = () => pick([{ sharp: 30 }, { loop: place() }, { tag: 'new', outline: true }, { near: place() }, { facing: way(), outline: true }, { ring: place() }, 'all'])
      const far = (k) => +(size * k * (0.1 + next())).toFixed(4)
      const op = pick([
        () => ({ kind: 'extrude', select: faces(), by: far(0.3), each: next() < 0.3, steps: 1 + Math.floor(next() * 3), size: pick([1, 0.6, 0, 1.3]) }),
        () => ({ kind: 'extrude', select: faces(), by: far(0.1), swell: true }),
        () => ({ kind: 'extrude', select: faces(), by: far(0.4), bend: 60, size: 0.5 }),
        () => ({ kind: 'inset', select: faces(), by: far(0.05), each: next() < 0.5, depth: pick([0, far(0.05), -far(0.05)]) }),
        () => ({ kind: 'bevel', select: edges(), width: far(0.03), steps: 1 + Math.floor(next() * 4), round: pick([1, 0.5, 0]) }),
        () => ({ kind: 'bevel', select: { near: place() }, what: 'points', width: far(0.05), steps: 1 + Math.floor(next() * 3) }),
        () => ({ kind: 'loopcut', near: place(), count: 1 + Math.floor(next() * 3) }),
        () => ({ kind: 'knife', at: place(), way: way(), keep: pick(['both', 'ahead', 'behind']) }),
        () => ({ kind: 'divide', select: faces(), times: 1 }),
        () => ({ kind: 'connect', select: edges(), what: 'edges' }),
        () => ({ kind: 'bridge', from: { near: place() }, to: { near: place() }, bow: pick([0, 1]), steps: 4 }),
        () => ({ kind: 'delete', select: { near: place() } }),
        () => ({ kind: 'fill', how: pick(['face', 'fan', 'grid']) }),
        () => ({ kind: 'dissolve', select: { near: place() }, what: pick(['edges', 'points']) }),
        () => ({ kind: 'move', select: faces(), by: [far(0.1), 0, far(0.1)], turn: [0, 10, 0], size: 0.8 }),
        () => ({ kind: 'relax', select: faces(), times: 2 }),
        () => ({ kind: 'slide', select: { loop: place() }, to: way() }),
        () => ({ kind: 'solidify', by: far(0.02) }),
        () => ({ kind: 'mirror', from: way(), at: place() }),
        () => ({ kind: 'boolean', with: 'B', how: pick(['subtract', 'union', 'intersect']) }),
        () => ({ kind: 'hold', select: edges(), part: next() }),
        () => ({ kind: 'subdivide', times: 1 }),
      ])()
      const before = healthOf(of, { doubles: false })
      const others = { B: [{ mesh: post(), matrix: at(...place()), material: 'blue' }] }
      let out
      try {
        out = step(of, said([op])[0], { kit, others })
      } catch (error) {
        // A refusal is a sentence for the one who asked, never a slip of the code.
        expect((error.cause ?? error).constructor, `${seed}: ${error.stack}`).toBe(Error)
        continue
      }
      list.push(op)
      const now = healthOf(out, { doubles: false })
      const told = `seed ${seed}: ${JSON.stringify(list)}`
      expect(now.faults, told).toEqual([])
      if (!before.rims && op.kind !== 'delete') expect(now.rims, told).toBe(0)
      of = out
      if (touches(of)) break
    }
    return { of, list }
  }

  it('leave a sound body', () => {
    let done = 0
    for (let seed = 1; seed <= 80; seed++) done += chain(seed, 7).list.length
    expect(done).toBeGreaterThan(300)
  }, 60_000)

  it('make the same body each time', () => {
    for (const seed of [3, 14, 15, 92]) expect(JSON.stringify(chain(seed, 6).of)).toBe(JSON.stringify(chain(seed, 6).of))
  })
})

describe('a large body', () => {
  let large
  beforeAll(() => {
    large = make('box', { size: [1, 1, 1], bevel: 0.2 })
    while (large.faces.length < 40_000) large = subdivide(large)
  })

  it.each([
    [{ kind: 'extrude', select: { facing: 'up', within: 30 }, by: 0.2, steps: 4 }],
    [{ kind: 'inset', select: { facing: 'up', within: 30 }, by: 0.0003, each: true }],
    [{ kind: 'bevel', select: { facing: 'up', outline: true }, width: 0.001, steps: 3 }],
    [{ kind: 'loopcut', near: [0.5, 0.1, 0.1] }],
    [{ kind: 'knife', at: [0, 0.1, 0], way: [1, 1, 0.2], keep: 'behind' }],
    [{ kind: 'dissolve', select: { near: [0, 0.5, 0], radius: 0.05 } }],
    [{ kind: 'move', select: { near: [0, 0.5, 0], radius: 0.1, soft: 0.3 }, by: [0, 0.1, 0] }],
    [{ kind: 'mirror' }],
  ])('is changed in little time: $kind', (op) => {
    const before = process.cpuUsage()
    const out = step({ ...large }, said([op])[0])
    const { user } = process.cpuUsage(before)
    expect(out.faces.length).toBeGreaterThan(10_000)
    // Some 0.3 to 0.9 s on a desk; the rest is for a slow one that has much else to do, as where CI runs.
    expect(user / 1e6).toBeLessThan(20)
  })
})

describe('objects of a scene', () => {
  const health = async (objects, name = objects[0].name, more) => {
    const scene = sceneOf(objects, more)
    const builder = await built(scene)
    const made = builder.of(scene.objects.find((one_) => one_.name === name), scene)
    return { scene, builder, made, ...(made.error ? {} : healthOf(bodyIn(made))) }
  }

  it('is cut with another one where that stands in the scene, and in its material', async () => {
    const { made, faults, volume } = await health([
      { name: 'Block', shape: 'box', size: [2, 2, 2], position: [5, 0, 0], rotation: [0, 90, 0], material: 'oak', modifiers: [{ kind: 'boolean', with: 'Hole' }] },
      { name: 'Drill', position: [5, 0, 0], children: [{ name: 'Hole', shape: 'box', size: [1, 4, 1], hidden: true, material: 'steel' }] },
    ])
    expect(made.error).toBeUndefined()
    expect(faults).toEqual([])
    expect(volume).toBeCloseTo(6, 5)
    expect(made.mesh.runs.map((run) => run.material).sort()).toEqual([null, 'steel'])
  })

  it('has a join take parts that changes were made to, and joins within joins', async () => {
    const { made, volume, faults } = await health([
      { name: 'All', join: 'union', children: [
        { name: 'A', shape: 'box', size: [1, 1, 1], modifiers: [{ kind: 'extrude', select: UP, by: 1 }] },
        { name: 'B', join: 'subtract', position: [3, 0, 0], modifiers: [{ kind: 'extrude', select: { facing: 'down' }, by: 1 }], children: [
          { name: 'C', shape: 'box', size: [1, 1, 1] }, { name: 'D', shape: 'box', size: [0.5, 2, 0.5], position: [0.5, 0, 0.5] },
        ] },
      ] },
    ]) // prettier-ignore
    expect(made.error).toBeUndefined()
    expect(faults).toEqual([])
    expect(volume).toBeCloseTo(2 + 2 * (1 - 0.0625), 4)
  })

  it('says of a part that is open that it cannot be joined', async () => {
    const { made } = await health([{ name: 'All', join: 'union', children: [{ name: 'A', shape: 'box', size: [1, 1, 1], modifiers: [{ kind: 'delete', select: UP }] }, { name: 'B', shape: 'box', size: [1, 1, 1], position: [0.5, 0, 0] }] }])
    expect(made.error).toMatch(/A.*(not closed|open)/)
  })

  it('joins a 3D file, and cuts one', async () => {
    const { scene: cube, builder: of } = await one({ name: 'Cube', shape: 'box', size: [2, 2, 2], material: 'oak' })
    const file = await readFile(glbOf(cube, of), 'cube.glb')
    const load = async (_, part, alone) => meshOf(file, part, alone)
    const scene = sceneOf([
      { name: 'Both', join: 'union', children: [{ name: 'File', shape: 'file', file: 'cube.glb' }, { name: 'Box', shape: 'box', size: [2, 2, 2], position: [1, 1, 1] }] },
      { name: 'Less', shape: 'file', file: 'cube.glb', modifiers: [{ kind: 'boolean', with: 'Bore' }] },
      { name: 'Bore', shape: 'box', size: [1, 4, 1], hidden: true },
    ])
    const builder = await built(scene, load)
    const [both, less] = scene.objects.map((object) => builder.of(object, scene))
    expect([both.error, less.error]).toEqual([undefined, undefined])
    expect(solid(bodyIn(both)).volume).toBeCloseTo(15, 4)
    expect(solid(bodyIn(less)).volume).toBeCloseTo(6, 4)
  })
})

// ---- the tool ------------------------------------------------------------------------------------------------

const manifest = JSON.parse(readFileSync(join(import.meta.dirname, '../../../extensions/model/forge-extension.json'), 'utf8'))

// desk has a model called it in a project. mesh(input) is what an AI does with the first of its objects; body() is what that
// is made of then. No pictures are drawn.
function desk(objects, more = {}) {
  const lab = project({ 'models/it/scene.json': JSON.stringify({ forge_model: 1, objects, ...more }) })
  serve(lab)
  const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: starterOf, shown: async () => false })
  const call = async (name, input = {}) => {
    const { properties, required = [] } = manifest.tools[name].input
    for (const field of Object.keys(input)) expect(Object.keys(properties), `${name} takes ${field}`).toContain(field)
    for (const field of required) expect(Object.keys(input)).toContain(field)
    return tools[name]({ ...(properties.look ? { look: false } : {}), ...input }, { ...lab.bridge, by: 'Claude Code' })
  }
  const object = (name = objects[0].name) => lab.scene('it').objects.find((one_) => one_.name === name)
  const body = async (name = objects[0].name) => {
    const { scene } = readScene(lab.text('models/it/scene.json'))
    const made = (await built(scene)).of(scene.objects.find((one_) => one_.name === name), scene)
    expect(made.error).toBeUndefined()
    return bodyIn(made)
  }
  return { ...lab, call, object, body, mesh: (input) => call('mesh', { model: 'it', object: objects[0].name, ...input }) }
}
const BOX = { name: 'Body', shape: 'box', size: [2, 2, 2] }

describe('the tool mesh', () => {
  it('adds changes at the end, and says what each met, how the body is now and where the new faces are', async () => {
    const { mesh, object, body } = desk([{ ...BOX, position: [0, 1, 0] }])
    const text = await mesh({ ops: [{ kind: 'inset', select: UP, by: 0.5 }, { kind: 'extrude', select: { tag: 'new' }, by: 1 }] })
    expect(text).toContain('Done to Body:\n- 1 inset: met 1 face\n- 2 extrude: met 1 face\n')
    expect(text).toContain('Its mesh now: 14 faces, 28 edges, 16 points; 2 x 3 x 2 m')
    expect(text).toContain('All its faces have four corners.')
    expect(text).toContain('It is closed, and holds 9 m³.')
    expect(text).toContain('New are 1 face, which { "tag": "new" } finds until another change makes some:\n- 1 face round [0, 3, 0], looking up, 1 m²')
    expect(object().modifiers).toEqual([{ kind: 'inset', select: UP, by: 0.5 }, { kind: 'extrude', select: { tag: 'new' }, by: 1 }])
    expect(solid(await body()).volume).toBeCloseTo(9, 9)
  })

  it('says of an open body where its rims are, and which faces have not four corners', async () => {
    const { mesh } = desk([{ name: 'Cup', shape: 'cylinder', sides: 8 }])
    const text = await mesh({ ops: [{ kind: 'delete', select: { facing: 'up', within: 10 } }] })
    expect(text).toContain('It is open: 1 rim, one of 8 points round [0, 0.5, 0].')
    expect(text).toMatch(/8 faces do not have four corners: 8 of 3\./)
  })

  it('takes places as they are in the scene, and in the body when that is said', async () => {
    const turned = { ...BOX, position: [10, 0, 0], rotation: [0, 0, 90], scale: 2 }
    const scene = desk([turned])
    // In the scene the box goes from 8 to 12; what looks up there is its right side, which is 4 wide.
    await scene.mesh({ ops: [{ kind: 'extrude', select: { near: [10, 2, 0], facing: 'up' }, by: 1 }] })
    expect(scene.object().modifiers[0]).toMatchObject({ kind: 'extrude', by: 0.5 })
    expect(boxOf((await scene.body()).points)).toMatchObject({ max: [expect.closeTo(1.5, 9), 1, 1], min: [-1, -1, -1] })
    const own = desk([turned])
    await own.mesh({ places: 'body', ops: [{ kind: 'extrude', select: { near: [1, 0, 0], facing: 'right' }, by: 0.5 }] })
    expect((await own.body()).points).toEqual((await scene.body()).points.map((n) => expect.closeTo(n, 9)))
  })

  // A quarter turn about z has the body's right look up in the scene, and it is twice as large there.
  it.each([
    [{ kind: 'extrude', select: UP, through: [[10, 4, 0], [12, 6, 0]], size: 0.5 }, { kind: 'extrude', select: { facing: 'right' }, through: [[2, 0, 0], [3, -1, 0]], size: 0.5 }],
    [{ kind: 'extrude', select: { near: [10, 2, 0] }, by: 2, bend: 45, to: 'left' }, { kind: 'extrude', select: { near: [1, 0, 0] }, by: 1, bend: 45, to: 'up' }],
    [{ kind: 'inset', select: UP, by: 0.4, depth: -0.2 }, { kind: 'inset', select: { facing: 'right' }, by: 0.2, depth: -0.1 }],
    [{ kind: 'bevel', select: { near: [12, 2, 0] }, width: 0.4 }, { kind: 'bevel', select: { near: [1, -1, 0] }, width: 0.2 }],
    [{ kind: 'loopcut', near: [12, 0.5, 2], here: true }, { kind: 'loopcut', near: [0.25, -1, 1], here: true }],
    [{ kind: 'knife', at: [10, 1, 0], way: 'up', keep: 'behind' }, { kind: 'knife', at: [0.5, 0, 0], way: 'right', keep: 'behind' }],
    [{ kind: 'move', select: UP, by: [0, 1, 0], turn: [0, 30, 0], size: [1, 1, 2], about: [12, 2, 0] }, { kind: 'move', select: { facing: 'right' }, by: [0.5, 0, 0], turn: [30, 0, 0], size: [1, 1, 2], about: [1, -1, 0] }],
    [{ kind: 'move', select: UP, size: [3, 1, 1], out: 0.2 }, { kind: 'move', select: { facing: 'right' }, size: [1, 3, 1], out: 0.1 }],
    [{ kind: 'level', select: UP, way: [0, 1, 0], at: [10, 1, 0] }, { kind: 'level', select: { facing: 'right' }, way: 'right', at: [0.5, 0, 0] }],
    [{ kind: 'circle', select: UP, radius: 1 }, { kind: 'circle', select: { facing: 'right' }, radius: 0.5 }],
    [{ kind: 'slide', select: { near: [12, 2, 2], radius: 0.1 }, to: 'down' }, { kind: 'slide', select: { near: [1, -1, 1], radius: 0.05 }, to: 'left' }],
    [{ kind: 'mirror', from: 'up', at: [10, 0.5, 0] }, { kind: 'mirror', from: 'right', at: [0.25, 0, 0] }],
    [{ kind: 'solidify', by: 0.2 }, { kind: 'solidify', by: 0.1 }],
  ])('has $kind told in the scene come to the same as in the body', async (inScene, inBody) => {
    const turned = { ...BOX, position: [10, 0, 0], rotation: [0, 0, 90], scale: 2 }
    const [one_, other] = [desk([turned]), desk([turned])]
    await one_.mesh({ ops: [inScene] })
    await other.mesh({ places: 'body', ops: [inBody] })
    expect((await one_.body()).points).toEqual((await other.body()).points.map((n) => expect.closeTo(n, 6)))
  })

  it('changes nothing when one of the ops cannot be done, and says which and why', async () => {
    const lab = desk([{ ...BOX, position: [0, 1, 0] }])
    await lab.mesh({ ops: [{ kind: 'inset', select: UP, by: 0.5 }] })
    const before = lab.text('models/it/scene.json')
    const wrong = lab.mesh({ ops: [{ kind: 'extrude', select: { tag: 'new' }, by: 1 }, { kind: 'bevel', select: { near: [0, 9, 0], radius: 0.1 }, width: 0.1 }, { kind: 'mirror' }] })
    await expect(wrong).rejects.toThrow(/^Nothing was changed\. Change 3 of 4, bevel, cannot be done: the choice .* meets none of its edges: .* In the scene it goes x -1 to 1, y 0 to 3, z -1 to 1\./)
    expect(lab.text('models/it/scene.json')).toBe(before)
    await expect(lab.mesh({ ops: [{ kind: 'extrude', select: UP, high: 1 }] })).rejects.toThrow('takes no high for extrude')
    await expect(lab.mesh({ ops: [{ kind: 'pull' }] })).rejects.toThrow('kind is one of')
    await expect(lab.mesh({})).rejects.toThrow('Say ops')
    expect(lab.text('models/it/scene.json')).toBe(before)
  })

  it('takes changes back, puts others in their place, or before one', async () => {
    const { mesh, object } = desk([BOX])
    const kinds = () => (object().modifiers ?? []).map(({ kind }) => kind)
    await mesh({ ops: [{ kind: 'inset', select: UP, by: 0.5 }, { kind: 'extrude', select: { tag: 'new' }, by: 1 }, { kind: 'subdivide', times: 1 }] })
    expect(await mesh({ drop: [2], ops: [{ kind: 'extrude', select: { tag: 'new' }, by: -1 }] })).toContain('It has 3 changes: 1 inset, 2 extrude, 3 subdivide.')
    expect(object().modifiers[1].by).toBe(-1)
    await mesh({ before: 3, ops: [{ kind: 'hold', select: { sharp: 30 } }] })
    expect(kinds()).toEqual(['inset', 'extrude', 'hold', 'subdivide'])
    expect(await mesh({ drop: [3, 4] })).toContain('Changes 3, 4 are gone.')
    expect(kinds()).toEqual(['inset', 'extrude'])
    // The second stands on what the first named.
    await expect(mesh({ drop: [1] })).rejects.toThrow('Change 1 of the 1 there would be, extrude, cannot be done')
    await expect(mesh({ drop: [7] })).rejects.toThrow('There is no change 7: Body has 2 changes: 1 inset, 2 extrude.')
    await mesh({ drop: [1, 2] })
    expect(object().modifiers).toBeUndefined()
  })

  it('changes fields of a change that is there, or of one of its strokes', async () => {
    const { mesh, object } = desk([{ ...BOX, position: [5, 0, 0] }])
    await mesh({ ops: [{ kind: 'inset', select: UP, by: 0.5 }, { kind: 'extrude', select: { tag: 'new' }, by: 1, size: 0.5 }, { kind: 'remesh', edge: 0.1 }, { kind: 'sculpt', strokes: [{ brush: 'draw', at: [5, 0, 1], radius: 0.4 }] }] })
    const text = await mesh({ change: [{ at: 2, set: { by: 0.25, size: null } }, { at: 4, stroke: 1, set: { at: [5.5, 0, 1], height: 0.1 } }] })
    expect(text).toContain('Change 2, extrude: by 0.25, size is what it is when left out.\nChange 4, sculpt, stroke 1: at [5.5,0,1], height 0.1.')
    expect(object().modifiers[1]).toEqual({ kind: 'extrude', select: { tag: 'new' }, by: 0.25 })
    expect(object().modifiers[3].strokes).toEqual([{ brush: 'draw', at: [0.5, 0, 1], radius: 0.4, height: 0.1 }])
    await expect(mesh({ change: [{ at: 9, set: { by: 1 } }] })).rejects.toThrow('There is no change 9')
    await expect(mesh({ change: [{ at: 2, set: { width: 1 } }] })).rejects.toThrow('Change 2, extrude: it takes select, by')
    await expect(mesh({ change: [{ at: 2, stroke: 1, set: { by: 1 } }] })).rejects.toThrow('Change 2, extrude, has no strokes')
  })

  it('works on a form, which only moves points', async () => {
    const { mesh, object } = desk([{ ...BOX, modifiers: [{ kind: 'loopcut', near: [1, 0, 1], count: 3 }] }])
    const text = await mesh({ form: 'wide', ops: [{ kind: 'move', select: { facing: 'right' }, out: 0.2 }] })
    expect(text).toContain('Done to the form wide of Body:\n- 1 move')
    expect(text).toContain('The form wide moves 10 of 20 points, 0.346 m at most.')
    expect(object().forms.wide.modifiers).toHaveLength(1)
    expect(object().modifiers).toHaveLength(1)
    await expect(mesh({ form: 'wide', ops: [{ kind: 'subdivide', times: 1 }] })).rejects.toThrow('Nothing was changed.')
  })

  it('hides the body that it cuts with, as it would stand in the way', async () => {
    const { mesh, object, body, call } = desk([{ ...BOX, material: 'oak' }, { name: 'Bore', shape: 'cylinder', radius: 0.5, height: 4, material: 'steel' }])
    const text = await mesh({ ops: [{ kind: 'boolean', with: 'Bore' }] })
    expect(text).toContain('Bore is hidden now')
    expect(text).toContain('It is closed')
    expect(text).toMatch(/it: 2 objects; 2 x 2 x 2 m/)
    expect(text).toMatch(/- Body: .*in the scene x -1 to 1/)
    expect(object('Bore').hidden).toBe(true)
    expect(healthOf(await body()).turns).toBe(0)
    // What it is cut with stays what it is, and a change of it is seen in the cut.
    await call('change', { model: 'it', objects: [{ name: 'Bore', radius: 0.25 }] })
    expect(healthOf(await body()).volume).toBeCloseTo(8 - 2 * healthOf(make('cylinder', { radius: 0.25, height: 1 })).volume, 3)
  })

  it('says which of several choices met nothing', async () => {
    const { mesh } = desk([{ name: 'Body', shape: 'box', size: [2, 2, 2] }])
    const text = await mesh({ ops: [{ kind: 'extrude', select: { any: [{ near: [0, 1, 0], radius: 0.1 }, { near: [0, 3, 0], radius: 0.1 }, { near: [1, 0, 0], radius: 0.1 }] }, by: 0.2 }] })
    expect(text).toContain('- 1 extrude: met 2 faces; number 2 of its 3 choices in any met nothing')
  })

  it('says so when a remesh is too wide for the walls of a hollow body, and which would do', async () => {
    const objects = [{ name: 'Bowl', shape: 'sphere', radius: 0.1, modifiers: [{ kind: 'knife', at: [0, 0.02, 0], way: 'up', keep: 'behind', close: false }, { kind: 'solidify', by: 0.005 }] }]
    const { call } = desk(objects)
    const said = await call('mesh', { model: 'it', object: 'Bowl', ops: [{ kind: 'remesh', edge: 0.004 }] })
    expect(said).toMatch(/- 3 remesh: its walls are about 0\.00[45]\d* m thick, and with edges of 0\.00[345]\d* m their two sides and their rim come out torn: edges of 0\.001\d* m would do/)
    const { call: again } = desk(objects)
    expect(await again('mesh', { model: 'it', object: 'Bowl', ops: [{ kind: 'remesh', edge: 0.0015 }] })).not.toContain('torn')
  })

  it('says of what has no mesh what has', async () => {
    const { mesh } = desk([{ name: 'All', children: [{ name: 'Inner', shape: 'box' }] }])
    await expect(mesh({ ops: [{ kind: 'mirror' }] })).rejects.toThrow('All is a group, which has no mesh of its own. Name one of the bodies in it: Inner')
  })
})

// Three things as an AI makes them, from one plain body each, through the tool alone.
describe('a body of which one change cannot be made', () => {
  const box = (...modifiers) => ({ name: 'Box', shape: 'box', size: [1, 1, 1], modifiers })
  const wide = { kind: 'extrude', select: { facing: 'up' }, by: 0.5 }
  const none = { kind: 'extrude', select: { faces: [999] }, by: 0.2 }
  const late = { kind: 'inset', select: { facing: 'up' }, by: 0.1 }
  const of = async (...modifiers) => {
    const scene = sceneOf([box(...modifiers)])
    return { scene, made: (await built(scene)).of(scene.objects[0], scene) }
  }

  it('is there as it was before that one, without what comes after it, and says what is wrong', async () => {
    const { scene, made } = await of(wide, none, late)
    const { made: good } = await of(wide)
    expect(made.error).toContain('Box')
    expect(Array.from(made.mesh.positions)).toEqual(Array.from(good.mesh.positions))
    expect(made.box.max[1]).toBeCloseTo(1, 6)
    const found = check(scene, await built(scene)).filter(({ kind }) => kind === 'broken')
    expect(found).toHaveLength(1)
    expect(found[0].say).toContain('It is there as it was before that change, without what comes after it')
  })

  it('is whole again once that one can be made', async () => {
    const { made } = await of(wide, { ...none, select: { facing: 'up' } }, late)
    expect(made.error).toBeUndefined()
    expect(made.box.max[1]).toBeCloseTo(1.2, 6)
  })
})

describe('models made with the tool', () => {
  it('a hand with four fingers and a thumb, from one box', async () => {
    const { mesh, body } = desk([{ name: 'Hand', shape: 'box', size: [0.08, 0.1, 0.03], origin: 'bottom', position: [0, 0.03, 0], material: 'skin' }])
    const finger = (by, size, bend) => ({ kind: 'extrude', select: { tag: 'new' }, by, steps: 2, size, ...(bend ? { bend, to: 'front' } : {}) })
    const text = await mesh({ ops: [
      { kind: 'loopcut', near: [0, 0.13, 0.015], count: 3 }, { kind: 'loopcut', near: [0.04, 0.08, 0.015], count: 2 },
      { kind: 'inset', select: UP, by: 0.0015, each: true }, finger(0.03, 0.92), finger(0.025, 0.9, 14), finger(0.018, 0.75, 14),
      { kind: 'extrude', select: { facing: 'down' }, by: 0.03, size: 0.8, steps: 2 },
    ] }) // prettier-ignore
    expect(text).toContain('4 extrude: met 4 faces in 4 parts')
    expect(text).toContain('All its faces have four corners.')
    await mesh({ ops: [
      { kind: 'inset', select: { near: [0.04, 0.075, 0], facing: 'right' }, by: 0.005 },
      { kind: 'extrude', select: { tag: 'new' }, by: 0.028, steps: 3, size: 0.85, bend: 40, to: 'up' }, { kind: 'extrude', select: { tag: 'new' }, by: 0.024, steps: 2, size: 0.75, bend: 15, to: 'up' },
      { kind: 'tag', select: { any: [{ tag: 'new' }, { tag: 'around' }] }, name: 'thumb' }, { kind: 'subdivide', times: 2 },
    ] }) // prettier-ignore
    const of = await body()
    const { volume, faces } = solid(of)
    expect(healthOf(of).turns).toBe(2) // one piece without a hole
    expect(faces).toBeGreaterThan(2500)
    expect(volume).toBeGreaterThan(0.0003)
    expect(of.faces.every((face) => face.length === 4)).toBe(true)
    // Bodies tell of places before their origin and position: 0.08 is halfway up the fingers there, where it is four pieces; the thumb goes to the right of the palm.
    const across = changed(of, said([{ kind: 'knife', at: [0, 0.08, 0], keep: 'ahead' }]))
    expect(healthOf(across).turns).toBe(8)
    expect(boxOf(facesOf(of, { tag: 'thumb' }).flatMap((f) => of.faces[f].flatMap((i) => pointOf(of.points, i)))).min[0]).toBeGreaterThan(0.04)
  })

  it('a crate with bevelled panels and a hole for a pole', async () => {
    const { mesh, body, object } = desk([{ name: 'Crate', shape: 'box', size: [1, 0.7, 0.7], origin: 'bottom', material: 'steel' }, { name: 'Pole', shape: 'cylinder', radius: 0.05, height: 2, sides: 24, rotation: [0, 0, 90], position: [0, 0.5, 0] }])
    const sides = { any: ['front', 'back', 'left', 'right', 'up'].map((facing) => ({ facing })) }
    const text = await mesh({ ops: [
      { kind: 'inset', select: sides, by: 0.06, each: true }, { kind: 'extrude', select: { tag: 'new' }, by: -0.03, each: true },
      { kind: 'tag', select: { tag: 'new' }, name: 'panels' }, { kind: 'bevel', select: { tag: 'panels', outline: true }, width: 0.01, steps: 2 },
      { kind: 'bevel', select: { sharp: 80, not: { box: [[-0.49, 0.01, -0.34], [0.49, 0.69, 0.34]] } }, width: 0.008, steps: 2 },
    ] }) // prettier-ignore
    expect(text).toContain('1 inset: met 5 faces in 5 parts')
    expect(solid(await body()).volume).toBeLessThan(0.49)
    await mesh({ ops: [{ kind: 'boolean', with: 'Pole' }, { kind: 'dress', select: { tag: 'new' }, material: 'gold' }] })
    const of = await body()
    solid(of)
    expect(healthOf(of).turns).toBe(0) // one hole goes through
    expect(facesOf(of, { material: 'gold' })).toHaveLength(24)
    expect(facesOf(of, { tag: 'panels' }).length).toBeGreaterThanOrEqual(5)
    expect(object('Pole').hidden).toBe(true)
  })

  it('a mug whose handle is bridged', async () => {
    const { mesh, body } = desk([{ name: 'Mug', shape: 'cylinder', radius: 0.04, height: 0.1, sides: 16, origin: 'bottom', material: 'porcelain' }])
    await mesh({ ops: [{ kind: 'inset', select: UP, by: 0.004 }, { kind: 'extrude', select: { tag: 'new' }, by: -0.085 }, { kind: 'loopcut', near: [0.04, 0.05, 0], count: 7 }] })
    const text = await mesh({ ops: [{ kind: 'bridge', from: { near: [0.04, 0.077, 0.002] }, to: { near: [0.04, 0.025, 0.002] }, steps: 8, bow: 1.1 }, { kind: 'subdivide', times: 2 }] })
    expect(text).toContain('It is closed')
    const of = await body()
    solid(of)
    expect(healthOf(of).turns).toBe(0) // what a finger goes through
    // It is hollow: a plane at half its height cuts the wall and the handle.
    const { volume } = healthOf(of)
    expect(volume).toBeGreaterThan(0.0001)
    expect(volume).toBeLessThan(0.0003)
    expect(boxOf(of.points).max[0]).toBeGreaterThan(0.07)
  })
})

describe('the fields of a change in the inspector', () => {
  it('are there for each kind, also where nothing is said yet', () => {
    for (const [kind, { fields }] of Object.entries(CHANGES)) {
      for (const [name, field] of Object.entries(fields)) {
        for (const value of [field.of, null]) expect(() => control(field, { name, value, set: () => {}, of: kind }), `${kind} ${name}`).not.toThrow()
      }
    }
  })
})
