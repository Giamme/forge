// The light mesh of a dense body, by numbers: that all its faces have four corners and few points another number of edges than
// four, that what is closed stays closed and a thin wall keeps both its sides, that it lies on the dense body and its edges on
// the lines that somebody drew, that both halves are one in a mirror, and that the same input gives the same mesh.
import { beforeAll, describe, expect, it } from 'vitest'
import { filled, readStrictly } from '../../../extensions/model/doc/fields.js'
import { finish, weld } from '../../../extensions/model/geo/body.js'
import { begin, bodyOf, stroke } from '../../../extensions/model/geo/brush.js'
import { bodyIn } from '../../../extensions/model/geo/build.js'
import { CHANGES, step } from '../../../extensions/model/geo/change.js'
import { denseOf, meshOver } from '../../../extensions/model/geo/flow.js'
import { measured } from '../../../extensions/model/geo/flow/measure.js'
import { joined } from '../../../extensions/model/geo/join.js'
import { netOf } from '../../../extensions/model/geo/net.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { Tree } from '../../../extensions/model/geo/tree.js'
import { distance, matrixOf, turnOf } from '../../../extensions/model/geo/vec.js'
import { healthOf } from './model-health.js'
import { built, sceneOf, solids } from './model-kit.js'

const make = (kind, fields = {}) => shaped(kind, filled(SHAPES[kind].fields, fields))
const done = (of, kind, said = {}, context = {}) => step(of, { kind, ...filled(CHANGES[kind].fields, readStrictly(CHANGES[kind].fields, said)) }, context)
const leaf = (kind, fields, at = [0, 0, 0], turn = [0, 0, 0]) => ({ name: kind, shape: { kind, fields: filled(SHAPES[kind].fields, fields) }, mesh: finish(make(kind, fields)), material: null, matrix: matrixOf(at, turnOf(turn), [1, 1, 1]) })
const join = async (how, blend, children) => weld(joined(await solids(), { name: 'x', join: how, blend, detail: 'normal', material: null, matrix: null, children }))

// lookedAt is how good a mesh is: how much of it has four corners, how many points within it have not four edges, and how far the
// middles of its faces and its points are from the dense body.
function lookedAt(mesh, dense) {
  const net = netOf(mesh)
  const count = mesh.points.length / 3
  const tree = dense.tree ?? new Tree(Float64Array.from(dense.points), Uint32Array.from(dense.faces.flat()))
  const farOf = (p) => (tree.nearest(...p), tree.far)
  const at = (i) => mesh.points.slice(i * 3, i * 3 + 3)
  const rims = new Set(net.edges.filter(({ faces }) => faces.length === 1).flatMap(({ a, b }) => [a, b]))
  const all = Array.from({ length: count }, (_, i) => i)
  const middles = net.middles.map(farOf)
  const long = net.edges.reduce((sum, { a, b }) => sum + Math.hypot(...at(a).map((n, k) => n - at(b)[k])), 0) / net.edges.length
  return {
    quads: mesh.faces.filter((face) => face.length === 4).length / mesh.faces.length,
    odd: all.filter((i) => !rims.has(i) && net.at(i).length !== 4).length,
    off: Math.max(...all.map((i) => farOf(at(i)))),
    mean: middles.reduce((sum, n) => sum + n, 0) / middles.length,
    most: Math.max(...middles),
    long,
  }
}

function sound(of, rims = 0) {
  const { faults, rims: open } = healthOf(of)
  expect(faults).toEqual([])
  if (rims !== null) expect(open).toBe(rims)
}

const bodies = {}
beforeAll(async () => {
  bodies.ball = done(make('sphere', { radius: 0.5 }), 'remesh', { edge: 0.02 })
  bodies.block = done(make('box', { size: [1, 0.6, 0.8], bevel: 0.08 }), 'remesh', { edge: 0.015 })
  bodies.shell = done(await join('subtract', 0, [leaf('sphere', { radius: 0.5 }), leaf('sphere', { radius: 0.485 }), leaf('box', { size: [2, 1, 2] }, [0, 0.6, 0])]), 'finer', { edge: 0.03 })
  bodies.arm = done(await join('union', 0.12, [leaf('capsule', { radius: 0.3, height: 1.2 }), leaf('capsule', { radius: 0.1, height: 1 }, [0.5, 0.25, 0], [0, 0, -65])]), 'remesh', { edge: 0.02 })
  bodies.sheet = done(done(make('plane', { size: [1, 1.4] }), 'finer', { edge: 0.03 }), 'displace', { pattern: 'cells', height: 0.05, size: 0.5 })
})

// sculpted is a head: a skull, a jaw and a neck in one, with sockets, a nose, a mouth and ears.
async function sculpted() {
  const of = done(await join('union', 0.05, [leaf('sphere', { radius: 0.094 }, [0, 0.142, -0.008]), leaf('sphere', { radius: 0.06 }, [0, 0.062, 0.03]), leaf('capsule', { radius: 0.048, height: 0.19 }, [0, 0, -0.02], [8, 0, 0])]), 'remesh', { edge: 0.005 })
  const state = begin(of)
  for (const one of [
    { brush: 'draw', at: [0.032, 0.118, 0.077], radius: 0.026, height: -0.012 },
    { brush: 'draw', path: [[0, 0.115, 0.084], [0, 0.088, 0.092]], radius: 0.014, height: 0.016 },
    { brush: 'crease', path: [[-0.02, 0.048, 0.082], [0, 0.046, 0.089], [0.02, 0.048, 0.082]], radius: 0.008, height: 0.003, detail: 0.002 },
    { brush: 'draw', at: [0.095, 0.115, -0.015], radius: 0.018, height: 0.014 },
  ]) stroke(state, { ...one, mirror: ['x'] }) // prettier-ignore
  return bodyOf(state)
}
const EYES = { round: [0.032, 0.118, 0.07], radius: 0.022, rings: 3 }
const MOUTH = { path: [[0, 0.056, 0.09], [0.022, 0.053, 0.08], [0.028, 0.047, 0.075], [0.022, 0.04, 0.078], [0, 0.037, 0.085]] }
const NECK = { ring: [0.03, -0.02, 0.02] }

// followed looks at a mesh with its lines: how far each place of a line that was drawn is from the nearest edge that is on it, in
// edges of the mesh, and how many of the points on it have not two edges of it.
function followed({ mesh: { points, lines }, drawings }, long) {
  const at = (i) => points.slice(i * 3, i * 3 + 3)
  return drawings.map(({ which, line }) => {
    const own = lines.filter((one) => one[2] === which)
    const ends = new Map()
    for (const [a, b] of own) for (const i of [a, b]) ends.set(i, (ends.get(i) ?? 0) + 1)
    const toEdge = (p, [a, b]) => {
      const [from, to] = [at(a), at(b)]
      const way = to.map((n, k) => n - from[k])
      const t = Math.min(1, Math.max(0, way.reduce((sum, n, k) => sum + n * (p[k] - from[k]), 0) / way.reduce((sum, n) => sum + n * n, 0)))
      return distance(p, from.map((n, k) => n + way[k] * t))
    }
    return { off: Math.max(...line.points.map((p) => Math.min(...own.map((edge) => toEdge(p, edge))))) / long, loose: [...ends.values()].filter((n) => n !== 2).length, many: own.length }
  })
}

// lone counts the points that have no other one, to the last bit, where the mirror has it.
function lone({ points }) {
  const all = new Set()
  for (let i = 0; i < points.length; i += 3) all.add(points.slice(i, i + 3).join())
  let many = 0
  for (let i = 0; i < points.length; i += 3) if (!all.has([-points[i] || 0, points[i + 1], points[i + 2]].join())) many++
  return many
}

describe('a light mesh', () => {
  // Poles: a ball and a box have eight, a limb brings four at its tip and two where it begins.
  it.each([['ball', 1500, 8], ['block', 1500, 8], ['shell', 2000, 8], ['arm', 2000, 16]])('of a %s is all quads, closed, with few poles', (name, faces, poles) => {
    const out = done(bodies[name], 'flow', { faces })
    sound(out)
    const { quads, odd, off, mean, long } = lookedAt(out, denseOf(bodies[name]))
    expect(quads).toBe(1)
    expect(odd).toBeLessThanOrEqual(poles)
    expect(Math.abs(out.faces.length / faces - 1)).toBeLessThan(0.15)
    expect(off).toBeLessThan(1e-6)
    expect(mean).toBeLessThan(long * 0.05)
    expect(healthOf(out).volume / healthOf(bodies[name]).volume).toBeGreaterThan(0.97)
  }) // prettier-ignore

  it('of an open sheet keeps its rim', () => {
    const out = done(bodies.sheet, 'flow', { faces: 900 })
    sound(out, null)
    expect(lookedAt(out, denseOf(bodies.sheet))).toMatchObject({ quads: 1, odd: 0 })
  })

  it('keeps the edges of a box to the last bit, and those that somebody asks for', () => {
    const out = done(make('box', { size: [1, 0.6, 0.8] }), 'flow', { faces: 300 })
    sound(out)
    expect(healthOf(out).volume).toBeCloseTo(0.48, 9)
    expect(lookedAt(out, denseOf(out))).toMatchObject({ quads: 1, odd: 8 })
    expect(out.held.length / 3).toBeGreaterThan(40)
    // A prism of twelve sides turns by 30 degrees at each: said so, those are lines as well.
    const twelve = { ...make('cylinder', { radius: 0.5, height: 0.8, sides: 12 }), crease: 40 }
    const held = (lines) => done(twelve, 'flow', { faces: 1200, lines }).held.length / 3
    expect(held([{ sharp: 20 }])).toBeGreaterThan(held(undefined) * 1.8)
  })

  it('has smaller faces where that is said, and as many in all', () => {
    const at = [0, 0.5, 0]
    const wide = (of) => {
      const net = netOf(of)
      const own = net.edges.filter(({ a }) => distance(of.points.slice(a * 3, a * 3 + 3), at) < 0.15)
      return own.reduce((sum, { a, b }) => sum + distance(of.points.slice(a * 3, a * 3 + 3), of.points.slice(b * 3, b * 3 + 3)), 0) / own.length
    }
    const [plain, dense] = [undefined, [{ at, radius: 0.25, times: 2.5 }]].map((said) => done(bodies.ball, 'flow', { faces: 1200, ...(said ? { dense: said } : {}) }))
    sound(dense)
    expect(Math.abs(dense.faces.length / 1200 - 1)).toBeLessThan(0.15)
    expect(wide(plain) / wide(dense)).toBeGreaterThan(1.6)
  })

  it('gives a head rings round its eyes, its mouth and its neck, and both halves are the same to the last bit', async () => {
    const head = await sculpted()
    const dense = denseOf(head)
    const made = meshOver(dense, { faces: 3000, mirror: ['x'], lines: [EYES, MOUTH, NECK] })
    const of = { ...made.mesh, uvs: null, crease: 80 }
    sound(of)
    const { quads, odd, off, mean, long } = lookedAt(of, dense)
    expect(quads).toBeGreaterThan(0.99)
    expect(odd).toBeLessThan(of.points.length / 3 / 35)
    expect(Math.abs(of.faces.length / 3000 - 1)).toBeLessThan(0.15)
    expect(mean).toBeLessThan(long * 0.06)
    // The other half is that of the one that is made: only there it lies on the head to the last bit.
    expect(off).toBeLessThan(long * 0.05)
    expect(lone(of)).toBe(0)
    const lines = followed(made, long)
    expect(lines).toHaveLength(5)
    for (const line of lines) {
      expect(line.off).toBeLessThan(0.5)
      expect(line.loose).toBe(0)
      expect(line.many).toBeGreaterThanOrEqual(8)
    }
  })

  it('is tried with a few more or fewer faces where the first try does not come out well, and so keeps to its number', async () => {
    const ball = (radius, at) => leaf('sphere', { radius }, at)
    const ears = [-1, 1].map((side) => ball(0.018, [side * 0.095, 0.115, -0.015]))
    const neck = leaf('capsule', { radius: 0.048, height: 0.19 }, [0, 0, -0.02], [8, 0, 0])
    const face = done(await join('union', 0.01, [ball(0.094, [0, 0.142, -0.008]), ball(0.06, [0, 0.062, 0.03]), neck, ball(0.014, [0, 0.1, 0.09]), ...ears]), 'remesh', { edge: 0.003 })
    const lips = { round: [0, 0.046, 0.088], radius: 0.02, rings: 2 }
    const { mesh, wrong } = meshOver(denseOf(face), { faces: 500, mirror: ['x'], lines: [EYES, lips, NECK] })
    expect(wrong).toEqual([])
    // By the first try alone it had to be made anew with half as many again.
    expect(mesh.faces.length / 500).toBeLessThan(1.2)
    sound({ ...mesh, uvs: null, crease: 80 })
  })

  it('has no edge at the middle that is its own mirror, and no two halves fold on one another, also where two mirrors meet', () => {
    const rock = done(make('icosphere', { radius: 0.5, steps: 5 }), 'displace', { pattern: 'rough', height: 0.15, size: 0.4, detail: 0.04 })
    for (const [faces, ...mirror] of [[60, 'x'], [400, 'x', 'z'], [800, 'x', 'z'], [150, 'x', 'y', 'z']]) {
      const { mesh } = meshOver(denseOf(rock), { faces, mirror })
      const of = { ...mesh, uvs: null, crease: 80 }
      sound(of)
      expect(measured(of, denseOf(rock)).odd.filter(({ edges }) => edges < 3)).toEqual([])
      expect(lone(of)).toBe(0)
    }
  })

  it('is the same each time', () => {
    const [a, b] = [0, 1].map(() => done(bodies.arm, 'flow', { faces: 800, lines: [{ ring: [0.6, 0.4, 0] }] }))
    expect(JSON.stringify([a.points, a.faces])).toBe(JSON.stringify([b.points, b.faces]))
  })

  it.each([60, 250, 20_000])('has about as many faces as are asked for: %i', (faces) => {
    const out = done(bodies.ball, 'flow', { faces })
    sound(out)
    expect(Math.abs(out.faces.length / faces - 1)).toBeLessThan(0.15)
    expect(lookedAt(out, denseOf(bodies.ball))).toMatchObject({ quads: 1, odd: 8 })
  })

  it('has the materials and names that the body has there', () => {
    const two = done(done(bodies.ball, 'dress', { select: { facing: 'up' }, material: 'red' }), 'tag', { select: { facing: 'down' }, name: 'foot' })
    const out = done(two, 'flow', { faces: 800 })
    const { middles } = netOf(out)
    const heights = (is) => middles.filter((_, f) => is(f)).map(([, y]) => y)
    // Up and down are what looks there within half a right angle.
    expect(Math.min(...heights((f) => out.looks[f] === 'red'))).toBeCloseTo(0.5 * Math.SQRT1_2, 1)
    expect(Math.max(...heights((f) => out.looks[f] !== 'red'))).toBeCloseTo(0.5 * Math.SQRT1_2, 1)
    expect(Math.max(...heights((f) => out.tags[f]?.includes('foot')))).toBeCloseTo(-0.5 * Math.SQRT1_2, 1)
  })

  it('says what is wrong with a line, and what cannot be mirrored', () => {
    expect(() => done(bodies.ball, 'flow', { lines: [{ ring: [0, 0, 0.5], round: [0, 0, 0.5] }] })).toThrow('line 1 says ring and round of path, ring, round, sharp')
    expect(() => done(bodies.ball, 'flow', { lines: [{ round: [0, 0, 0.5] }] })).toThrow('line 1 says round, and no radius')
    const aside = { ...bodies.ball, points: bodies.ball.points.map((n, i) => (i % 3 ? n : n + 1)) }
    expect(() => done(aside, 'flow', { mirror: 'x' })).toThrow('all of it lies on one side of x 0')
    expect(() => done(bodies.ball, 'flow', { lines: [{ round: [0, 0, 0.5], radius: 2 }] })).toThrow('line 1: no ring of 2 m lies about')
  })

  it('is made over another object, as that is by itself, wherever the two stand', async () => {
    const scene = sceneOf([{ name: 'High', shape: 'sphere', radius: 0.5, position: [2, 1, 0], modifiers: [{ kind: 'remesh', edge: 0.03 }] }, { name: 'Low', shape: 'mesh', position: [2, 0, 0], modifiers: [{ kind: 'flow', over: 'High', faces: 600 }] }])
    const builder = await built(scene)
    const made = builder.of(scene.objects[1], scene)
    expect(made.error).toBeUndefined()
    const of = bodyIn(made)
    sound(of)
    for (let i = 0; i < of.points.length; i += 3) expect(Math.hypot(...of.points.slice(i, i + 3))).toBeCloseTo(0.5, 2)
  })
})
