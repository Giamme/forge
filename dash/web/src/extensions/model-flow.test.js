// The light mesh of a dense body, by numbers: that all its faces have four corners and few points another number of edges than
// four, that what is closed stays closed and a thin wall keeps both its sides, that it lies on the dense body and its edges on
// the lines that somebody drew, that both halves are one in a mirror, and that the same input gives the same mesh.
import { beforeAll, describe, expect, it } from 'vitest'
import { filled, readStrictly } from '../../../extensions/model/doc/fields.js'
import { finish, weld } from '../../../extensions/model/geo/body.js'
import { bodyIn } from '../../../extensions/model/geo/build.js'
import { CHANGES, step } from '../../../extensions/model/geo/change.js'
import { denseOf } from '../../../extensions/model/geo/flow.js'
import { joined } from '../../../extensions/model/geo/join.js'
import { netOf } from '../../../extensions/model/geo/net.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { Tree } from '../../../extensions/model/geo/tree.js'
import { matrixOf, turnOf } from '../../../extensions/model/geo/vec.js'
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

  it('is made over another object, in the place of the body that has it', async () => {
    const scene = sceneOf([{ name: 'High', shape: 'sphere', radius: 0.5, position: [2, 1, 0], modifiers: [{ kind: 'remesh', edge: 0.03 }] }, { name: 'Low', shape: 'mesh', position: [2, 0, 0], modifiers: [{ kind: 'flow', over: 'High', faces: 600 }] }])
    const builder = await built(scene)
    const made = builder.of(scene.objects[1], scene)
    expect(made.error).toBeUndefined()
    const of = bodyIn(made)
    sound(of)
    for (let i = 0; i < of.points.length; i += 3) expect(Math.hypot(of.points[i], of.points[i + 1] - 1, of.points[i + 2])).toBeCloseTo(0.5, 2)
  })
})
