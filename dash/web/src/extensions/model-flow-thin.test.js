// Light meshes of what is hard to lay one over: limbs so thin that hardly four faces go round them, square bars, a body that is rough
// at its middle, a thin wall with holes; and what such a mesh says of itself: that it has more faces than were asked for, where a line
// has no edge along it, and what of the things that were said cannot be.
import { beforeAll, describe, expect, it } from 'vitest'
import { filled, readStrictly } from '../../../extensions/model/doc/fields.js'
import { finish, weld } from '../../../extensions/model/geo/body.js'
import { CHANGES, step } from '../../../extensions/model/geo/change.js'
import { denseOf, flowed } from '../../../extensions/model/geo/flow.js'
import { groundOf } from '../../../extensions/model/geo/lay.js'
import { measured } from '../../../extensions/model/geo/flow/measure.js'
import { joined } from '../../../extensions/model/geo/join.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { heard } from '../../../extensions/model/geo/told.js'
import { matrixOf, turnOf } from '../../../extensions/model/geo/vec.js'
import { healthOf } from './model-health.js'
import { solids } from './model-kit.js'

const make = (kind, fields = {}) => shaped(kind, filled(SHAPES[kind].fields, fields))
const done = (of, kind, said = {}) => step(of, { kind, ...filled(CHANGES[kind].fields, readStrictly(CHANGES[kind].fields, said)) }, {})
const leaf = (kind, fields, at = [0, 0, 0], turn = [0, 0, 0]) => ({ name: kind, shape: { kind, fields: filled(SHAPES[kind].fields, fields) }, mesh: finish(make(kind, fields)), material: null, matrix: matrixOf(at, turnOf(turn), [1, 1, 1]) })
const join = async (how, children) => weld(joined(await solids(), { name: 'x', join: how, blend: 0, detail: 'normal', material: null, matrix: null, children }))

// light is the light mesh of a body and what it says of itself.
function light(of, how) {
  const { out, told } = heard(() => flowed(denseOf(of), how))
  return { out, ...told.flow }
}

// piecesOf is how many pieces a body is of.
function piecesOf({ points, faces }) {
  const up = Array.from({ length: points.length / 3 }, (_, i) => i)
  const top = (i) => {
    while (up[i] !== i) i = up[i]
    return i
  }
  for (const face of faces) for (const i of face) up[top(i)] = top(face[0])
  return new Set(faces.map(([i]) => top(i))).size
}

const bodies = {}
beforeAll(async () => {
  const leg = { size: [0.03, 0.4, 0.03] }
  bodies.stool = done(await join('union', [leaf('box', { size: [0.4, 0.04, 0.4] }), ...[-1, 1].flatMap((x) => [-1, 1].map((z) => leaf('box', leg, [x * 0.17, -0.2, z * 0.17]))), leaf('box', { size: [0.31, 0.02, 0.02] }, [0, -0.25, 0.17])]), 'remesh', { faces: 12_000 })
  bodies.horn = done(make('tube', { points: [[0, 0, 0], [0.05, 0.15, 0], [0.15, 0.28, 0.02], [0.3, 0.33, 0.05]], radius: [0.02, 0.015, 0.008, 0.002], sides: 24 }), 'remesh', { faces: 12_000 }) // prettier-ignore
  const shell = [leaf('sphere', { radius: 0.13 }), leaf('sphere', { radius: 0.12 }), leaf('box', { size: [0.4, 0.2, 0.4] }, [0, -0.17, 0])]
  bodies.bowl = done(await join('subtract', shell), 'remesh', { faces: 2000 })
  bodies.helmet = done(await join('subtract', [...shell, leaf('box', { size: [0.12, 0.04, 0.2] }, [0, 0.02, 0.1])]), 'remesh', { faces: 16_000 })
})

describe('a light mesh of something thin', () => {
  it('has four faces round every bar, and says that it took more than it was asked for', () => {
    const { out, asked, wrong } = light(bodies.stool, { faces: 150 })
    expect(healthOf(out)).toMatchObject({ faults: [], rims: 0 })
    expect(piecesOf(out)).toBe(1)
    expect(wrong).toBeUndefined()
    expect(asked).toBe(150)
    expect(out.faces.length).toBeLessThan(900)
    // No face goes through the air from one leg to the other, which would be far from the stool in its middle.
    expect(measured(out, denseOf(bodies.stool)).most).toBeLessThan(0.02)
  })

  it('goes out to the tip of a horn', () => {
    const { out, wrong } = light(bodies.horn, { faces: 120 })
    expect(healthOf(out)).toMatchObject({ faults: [], rims: 0 })
    expect(piecesOf(out)).toBe(1)
    expect(wrong).toBeUndefined()
    expect(measured(out, denseOf(bodies.horn)).most).toBeLessThan(0.012)
  })

  it('says how many faces it takes when they are far too few, and where holes go through it', () => {
    expect(() => light(bodies.horn, { faces: 8 })).toThrow(/^parts of it are so thin, as at \[.+\], that it takes about \d+ faces for four to go round each of them: 8 are not enough/)
    // A thin wall that was remeshed with too few faces is like a net.
    expect(() => light(bodies.bowl, { faces: 200 })).toThrow(/^\d+ holes go through it, and faces have to go round each of them: of 200 there are not enough/)
  })

  it('is one piece where the middle that it is mirrored at is rough', () => {
    const { points, faces } = bodies.stool
    // Every point near the middle is off it, this way or that, so that slivers of it come over from the other side.
    const rough = points.map((n, i) => (i % 3 === 0 && Math.abs(n) < 0.006 ? n + (((((i / 3) * 7919) % 101) / 101) - 0.5) * 0.012 : n))
    const { out } = light({ ...bodies.stool, points: rough, faces }, { faces: 700, mirror: ['x'] })
    expect(healthOf(out)).toMatchObject({ faults: [], rims: 0 })
    expect(piecesOf(out)).toBe(1)
  })
})

describe('what a light mesh says of itself', () => {
  it('is measured from both sides: a face that spans a gap is far from the body, though all of that is near', () => {
    const balls = [-1, 1].map((side) => make('icosphere', { radius: 0.1, steps: 3 }).points.map((n, i) => (i % 3 ? n : n + side)))
    const { faces } = make('icosphere', { radius: 0.1, steps: 3 })
    const two = { points: balls.flat(), faces: [...faces, ...faces.map((face) => face.map((i) => i + balls[0].length / 3))], uvs: null }
    const web = { points: [-1, 0, 0.1, 1, 0, 0.1, 1, 0.01, 0.1, -1, 0.01, 0.1], faces: [[0, 1, 2, 3]], uvs: null }
    const { most, at } = measured(web, denseOf(two))
    expect(most).toBeGreaterThan(0.85)
    expect(Math.abs(at[0])).toBeLessThan(0.01)
  })

  const around = (w, h) => [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]].map(([x, y]) => [x * w, 0.02 + y * h, Math.sqrt(0.13 ** 2 - (x * w) ** 2 - (y * h) ** 2)]) // prettier-ignore

  it('has a path stay on its own side of a thin wall, and edges along all of it', () => {
    const ground = groundOf(denseOf(bodies.helmet))
    const { points } = ground.path(around(0.075, 0.032), { closed: true, step: 0.004 })
    for (const p of points) expect(Math.hypot(...p)).toBeGreaterThan(0.126)
    const { lines, gaps } = light(bodies.helmet, { faces: 1200, lines: [{ path: around(0.075, 0.032), closed: true }] })
    expect(lines[0]).toBeGreaterThan(25)
    expect(gaps).toBeUndefined()
  })

  it('has a ring about the middle of a hole go round that', () => {
    const ground = groundOf(denseOf(bodies.helmet))
    const middle = [0, 0.02, 0.128]
    const ring = ground.round(middle, 0.075)
    expect(ring.closed).toBe(true)
    for (const p of ring.points) expect(Math.abs(Math.hypot(...p.map((n, k) => n - middle[k])) - 0.075)).toBeLessThan(0.0002)
    expect(ground.holeAt(middle, 0.075)).not.toBeNull()
    expect(() => light(bodies.helmet, { faces: 1200, lines: [{ round: middle, radius: 0.015, rings: 1 }] })).toThrow(/^line 1: no ring of 0.015 m goes round the hole at \[0,0.02,0.128\]: its rim is 0.0\d+ m from there where it is nearest\. Take a radius that lies beyond the rim/)
    // It is a long one: this far from its middle there is surface above and below, and none to the sides.
    expect(() => ground.round(middle, 0.04)).toThrow('no ring of 0.04 m goes round the hole')
    // A place that only floats over the surface means the one beneath it.
    const beneath = [0, 0.1, 0]
    const over = ground.round(beneath.map((n) => n * 1.5), 0.04)
    const { at } = ground.near(beneath.map((n) => n * 1.5))
    for (const p of over.points) expect(Math.abs(Math.hypot(...p.map((n, k) => n - at[k])) - 0.04)).toBeLessThan(0.0002)
  })

  it('tells of a line along which there are no edges for a part of the way', () => {
    // Three lines that cross within a face: no edges can run along all of them.
    const cross = (y) => ({ path: [[-0.05, 0.05 + y, 0.13], [0.05, 0.05 - y, 0.13]] }) // prettier-ignore
    const { lines, gaps = [] } = light(bodies.helmet, { faces: 300, lines: [cross(0), cross(0.012), cross(-0.012), cross(0.024)] })
    expect(lines).toHaveLength(4)
    const less = lines.flatMap((many, n) => (many ? [] : [n]))
    expect(less.length + gaps.length).toBeGreaterThan(0)
    for (const { n, part, at } of gaps) {
      expect(lines[n]).toBeGreaterThan(0)
      expect(part).toBeGreaterThan(0)
      expect(part).toBeLessThanOrEqual(1)
      expect(Math.hypot(...at)).toBeGreaterThan(0.1)
    }
  })

  it('refuses what cannot be meant, and says what changes nothing', () => {
    expect(() => light(bodies.stool, { faces: 300, lines: [{ path: [[0, 0.02, 0.1], [0, 0.02, 0.1]] }] })).toThrow('line 1: its places are one and the same')
    expect(() => light(bodies.stool, { faces: 300, dense: [{ at: [3, 3, 3], radius: 0.02, times: 4 }] })).toThrow(/^dense 1: the place \[3,3,3\] is .+ m off the surface/)
    expect(light(bodies.horn, { faces: 200, dense: [{ at: [0.0503, 0.15, 0], radius: 1e-5, times: 4 }] }).small).toEqual([0])
  })

  it('names the edge where a body is no single skin, and what mends it', () => {
    const sheet = (faces, more = []) => ({ points: [0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, -1, 0, 0, -1, 1, 0, ...more], faces, uvs: null })
    expect(() => light(sheet([[0, 2, 3, 1], [4, 0, 1, 5], [0, 6, 7, 1]], [0, 0, 1, 0, 1, 1]), { faces: 100 })).toThrow(/^3 faces share the edge at \[0,0.5,0\], where one skin has two at most: split sets some of them loose there\. And no skin can be laid round all of it: it is open/) // prettier-ignore
    expect(() => light(sheet([[0, 2, 3, 1], [4, 5, 1, 0]]), { faces: 100 })).toThrow(/^two faces beside each other at \[0,0.5,0\] look different ways: outward turns those that look the wrong one/) // prettier-ignore
  })
})
