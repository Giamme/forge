// Faces that somebody lays on the surface of another body by hand, and points that stay on it while they are moved. All is
// done as the document has it; what comes of it has to lie on that surface, join where it should, and be one sound sheet.
import { describe, expect, it } from 'vitest'
import { filled } from '../../../extensions/model/doc/fields.js'
import { readChanges } from '../../../extensions/model/doc/scene.js'
import { areaVector, body, pack, pointOf } from '../../../extensions/model/geo/body.js'
import { CHANGES, changed } from '../../../extensions/model/geo/change.js'
import { denseIn, groundOf, onto, pieceOn } from '../../../extensions/model/geo/lay.js'
import { netOf } from '../../../extensions/model/geo/net.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { SAME, distance, dot, length, matrixOf, turnOf } from '../../../extensions/model/geo/vec.js'
import { healthOf } from './model-health.js'

const make = (kind, fields = {}) => shaped(kind, filled(SHAPES[kind].fields, fields))
// parts is a body as a change gets it that names an object by itself.
let count = 0
const parts = (of, matrix = SAME) => [{ key: `body ${count++}`, packed: pack(of), matrix }]
const ball = parts(make('sphere', { radius: 0.5, detail: 'high' }))
const shell = parts(changed(make('box', { size: [1, 1, 1] }), said([{ kind: 'solidify', by: 0.02 }])))
const pipe = parts(make('cylinder', { radius: 0.2, height: 1, sides: 64, bevel: 0.05 }))

function said(list) {
  return readChanges(list, true).map(({ kind, ...fields }) => ({ kind, ...filled(CHANGES[kind].fields, fields) }))
}
const doing = (of, over, ...list) => changed(of, said(list), { others: { 'Sculpt by itself': over } })
const laying = (over, faces, more = {}) => doing(body(), over, { kind: 'lay', over: 'Sculpt', faces, ...more })
const farIn = (of, over) => Math.max(...Array.from({ length: of.points.length / 3 }, (_, i) => groundOf(denseIn(over)).near(pointOf(of.points, i)).far))
// sheet looks a mesh over: no edge with more than two faces, all of them looking out of the middle, and how many points lie on
// its rim.
function sheet(of, from = [0, 0, 0]) {
  expect(healthOf(of).faults).toEqual([])
  const net = netOf(of)
  net.looks.forEach((look, f) => expect(dot(look, net.middles[f].map((n, k) => n - from[k]))).toBeGreaterThan(0))
  return { faces: of.faces.length, points: of.points.length / 3, rim: net.edges.filter(({ faces }) => faces.length === 1).length }
}

describe('faces laid by hand', () => {
  it('lays each kind of piece on the surface, looking out of it', () => {
    const quad = [[-0.1, -0.1, 0.5], [0.1, -0.1, 0.5], [0.1, 0.1, 0.5], [-0.1, 0.1, 0.5]] // prettier-ignore
    const pieces = {
      quad: [[{ quad }], { faces: 1, points: 4, rim: 4 }],
      crosswise: [[{ quad: [quad[0], quad[2], quad[1], quad[3]] }], { faces: 1, points: 4, rim: 4 }],
      'the other way round': [[{ quad: quad.toReversed() }], { faces: 1, points: 4, rim: 4 }],
      strip: [[{ strip: [[-0.3, 0, 0.4], [0, 0.1, 0.5], [0.3, 0, 0.4]], width: 0.1, count: 6 }], { faces: 6, points: 14, rim: 14 }],
      eye: [[{ ring: [0, 0, 0.5], radius: 0.15, width: 0.08, count: 10 }], { faces: 10, points: 20, rim: 20 }],
      limb: [[{ ring: [0.5, 0, 0], way: 'up', width: 0.1, count: 16 }], { faces: 16, points: 32, rim: 32 }],
      patch: [[{ patch: [[quad[0], quad[1]], [quad[1], quad[2]], [quad[2], quad[3]], [quad[3], quad[0]]], along: 4, across: 3 }], { faces: 12, points: 20, rim: 14 }],
    } // prettier-ignore
    for (const [name, [faces, is]] of Object.entries(pieces)) {
      const out = laying(ball, faces)
      expect([name, sheet(out)]).toEqual([name, is])
      expect(farIn(out, ball)).toBeLessThan(1e-6)
      expect(out.told.at(-1)).toMatchObject({ kind: 'lay', laid: is.faces, welded: 0, fresh: true })
    }
  })

  it('joins what lies beside it: two bands about an eye, a patch within the inner one, and a quad in a later change', () => {
    const rings = [0.06, 0.14].map((radius) => ({ ring: [0, 0, 0.5], radius, width: 0.08, count: 8 }))
    const two = laying(ball, rings)
    expect(sheet(two)).toEqual({ faces: 16, points: 24, rim: 16 })
    // Of the four quarters of the hole each is a side of the patch, and it finds the points that are there.
    const hole = netOf(two).edges.flatMap(({ faces, a, b }) => (faces.length === 1 ? [a, b] : [])).filter((i) => Math.hypot(...pointOf(two.points, i).slice(0, 2)) < 0.05)
    const round = [...new Set(hole)].map((i) => pointOf(two.points, i)).sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]))
    expect(round).toHaveLength(8)
    const patch = [0, 2, 4, 6].map((n) => [0, 1, 2].map((k) => round[(n + k) % 8]))
    const filled_ = doing(two, ball, { kind: 'lay', over: 'Sculpt', faces: [{ patch }] })
    expect(filled_.told.at(-1)).toMatchObject({ laid: 4, welded: 8 })
    expect(sheet(filled_)).toEqual({ faces: 20, points: 25, rim: 8 })
  })

  it('begins a mesh by hand: with alone nothing of what the body was stays, and later pieces join', () => {
    const quad = [[-0.1, -0.1, 0.5], [0.1, -0.1, 0.5], [0.1, 0.1, 0.5], [-0.1, 0.1, 0.5]] // prettier-ignore
    const first = { kind: 'lay', over: 'Sculpt', faces: [{ quad }] }
    const pyramid = make('mesh')
    expect(doing(pyramid, ball, first).faces.length).toBe(pyramid.faces.length + 1)
    const next = quad.map(([x, y, z]) => [x + 0.2, y, z - 0.03])
    const out = doing(pyramid, ball, { ...first, alone: true }, { kind: 'lay', over: 'Sculpt', faces: [{ quad: next }] })
    expect(sheet(out)).toEqual({ faces: 2, points: 6, rim: 6 })
  })

  it('says why a piece cannot be laid', () => {
    const quad = [[-0.1, -0.1, 0.5], [0.1, -0.1, 0.5], [0.1, 0.1, 0.5], [-0.1, 0.1, 0.5]] // prettier-ignore
    expect(() => laying(ball, [{ quad }, { quad }])).toThrow('piece 2, quad: the edge at')
    expect(() => laying(ball, [{ quad }, { quad: quad.map(([x, y, z]) => [x + 0.03, y + 0.03, z]) }], { weld: 0.001 })).toThrow('the pieces 1 and 2 cover the same place')
    expect(() => laying(ball, [{ quad: quad.map(([x, y, z]) => [x, y, z + 2]) }])).toThrow('m off the surface, which is nearest at')
    expect(() => laying(ball, [{ quad: quad.slice(1) }])).toThrow('4 points or more')
    expect(() => laying(ball, [{ quad, strip: quad, width: 0.1 }])).toThrow('piece 1 says quad and strip of quad, strip, ring, patch')
    expect(() => laying(ball, [{ strip: quad }])).toThrow('piece 1 says strip, and no width')
    expect(() => laying(ball, [{ patch: [quad, quad] }])).toThrow('4 paths')
    expect(() => laying(ball, [{ strip: [[-0.2, 0, 0.45], [0, 0.02, 0.5], [-0.2, 0.04, 0.45]], width: 0.3, count: 12 }])).toThrow('the line of piece 1 turns more tightly there than it is wide') // prettier-ignore
  })

  it('takes a part of a group as it lies in that, also turned, sized and in a mirror', () => {
    for (const size of [[0.5, 0.5, 0.5], [-1, 1, 1]]) {
      const there = parts(make('sphere', { radius: 0.5, detail: 'high' }), matrixOf([3, 1, 0], turnOf([20, 40, 10]), size))
      const r = 0.5 * Math.abs(size[0])
      const out = laying(there, [{ ring: [3, 1, r], radius: r * 0.3, width: r * 0.2 }])
      sheet(out, [3, 1, 0])
      for (let i = 0; i < out.points.length; i += 3) expect(distance(pointOf(out.points, i / 3), [3, 1, 0])).toBeCloseTo(r, 2)
    }
  })

  it('gives a piece at once while a hand moves', () => {
    const ground = groundOf(denseIn(ball))
    const line = ground.path([[-0.3, 0, 0.4], [0, 0.1, 0.5], [0.3, 0, 0.4]], { step: 0.01 }) // prettier-ignore
    expect(line.points.length).toBeGreaterThan(50)
    const first = performance.now()
    for (let k = 0; k < 50; k++) expect(pieceOn(ground, { strip: line.points.slice(0, 20 + k), width: 0.05 }).faces.length).toBeGreaterThan(1)
    expect((performance.now() - first) / 50).toBeLessThan(16)
  })
})

describe('points that stay on another body', () => {
  const band = laying(pipe, [{ ring: [0.2, 0, 0], way: 'up', width: 0.1, count: 16 }])
  const off = (of, over) => ({ far: farIn(of, over), points: of.points.length / 3 })

  it('moves, slides and relaxes them along its surface', () => {
    const some = { near: [0.2, 0, 0], radius: 0.12 }
    for (const change of [
      { kind: 'move', select: some, by: [0, 0.1, 0.1] },
      { kind: 'move', select: { all: true }, size: 1.5 },
      { kind: 'relax', select: { all: true }, times: 20 },
      { kind: 'slide', select: { rim: [0, 0.05, 0.2] }, to: 'down', part: 0.4 },
    ]) {
      const [on, free] = [doing(band, pipe, { ...change, on: 'Sculpt' }), doing(band, pipe, change)]
      expect(off(on, pipe).far).toBeLessThan(1e-6)
      const far = Math.max(...on.points.map((n, i) => Math.abs(n - band.points[i])))
      // The band is all but even: relax hardly moves it, and draws it together without the surface. A larger one stands off then.
      if (change.kind === 'relax') expect(far).toBeLessThan(0.01)
      else expect(far).toBeGreaterThan(0.02)
      if (change.kind === 'relax' || change.size) expect(off(free, pipe).far).toBeGreaterThan(0.005)
    }
    expect(() => doing(band, pipe, { kind: 'move', select: some, out: 0.1, on: 'Sculpt' })).toThrow('say one of them')
    const aside = { ...band, points: band.points.map((n, i) => (i % 3 ? n : n + 3)) }
    expect(() => doing(aside, pipe, { kind: 'relax', select: { all: true }, on: 'Sculpt' })).toThrow('what it moves does not lie on Sculpt, as the two are by themselves')
  })

  const areaOf = (of) => of.faces.reduce((sum, face) => sum + length(areaVector(of.points, face)), 0)
  const twins = (of) => {
    const all = Array.from({ length: of.points.length / 3 }, (_, i) => pointOf(of.points, i).join())
    return all.every((p) => all.includes(p.split(',').map((n, k) => (k ? n : -n || 0)).join()))
  }

  it('evens a band out without drawing its open rims together, however often', () => {
    const eye = laying(ball, [{ ring: [0, 0, 0.5], radius: 0.15, width: 0.08, count: 10 }])
    // One of its points stands askew along the rim, which is what there is to even out.
    const askew = doing(eye, ball, { kind: 'slide', select: { near: [0.15, 0, 0.48] }, to: 'up', part: 0.4, on: 'Sculpt' })
    const again = Array.from({ length: 4 }).reduce((of) => doing(of, ball, { kind: 'relax', select: { all: true }, on: 'Sculpt' }), askew)
    expect(areaOf(again) / areaOf(askew)).toBeGreaterThan(0.99)
    const long = (of) => netOf(of).edges.filter(({ faces }) => faces.length === 1).map(({ a, b }) => distance(pointOf(of.points, a), pointOf(of.points, b)))
    expect(Math.max(...long(again)) - Math.min(...long(again))).toBeLessThan(Math.max(...long(askew)) - Math.min(...long(askew)))
    expect(sheet(again)).toEqual({ faces: 10, points: 20, rim: 20 })
  })

  it('does the same on both sides of a mirror to the last bit, with the middle in the middle', () => {
    const mouth = laying(ball, [{ strip: [[0, 0.15, 0.48], [0.14, 0.05, 0.48], [0.13, -0.08, 0.48], [0, -0.15, 0.48]], width: 0.06, mirror: ['x'] }]) // prettier-ignore
    const eyes = laying(ball, [{ ring: [0.2, 0.2, 0.4], radius: 0.06, width: 0.04, count: 8, mirror: ['x'] }])
    const middles = (of) => Array.from({ length: of.points.length / 3 }, (_, i) => of.points[i * 3]).filter((x) => x === 0).length
    for (const [of, middle] of [[mouth, 4], [eyes, 0]]) {
      expect([twins(of), middles(of)]).toEqual([true, middle])
      sheet(of)
      const on = { on: 'Sculpt', mirror: ['x'] }
      for (const change of [{ kind: 'relax', select: { all: true }, ...on }, { kind: 'extrude', what: 'edges', select: { rim: [0.3, 0.2, 0.4] }, by: 0.03, ...on }]) {
        const out = doing(of, ball, change)
        // What goes on from a rim that comes through the middle comes through it too.
        expect([change.kind, twins(out), middles(out)]).toEqual([change.kind, true, middle && change.by ? middle + 2 : middle])
        expect(farIn(out, ball)).toBeLessThan(1e-3)
        sheet(out)
      }
    }
  })

  it('has an open rim go on over the surface as a new row, and says so where that folds', () => {
    const eye = laying(ball, [{ ring: [0, 0, 0.5], radius: 0.15, width: 0.06, count: 12 }])
    const rim = { rim: [0.2, 0, 0.45] }
    const out = doing(eye, ball, { kind: 'extrude', what: 'edges', select: rim, by: 0.06, on: 'Sculpt' })
    expect(sheet(out)).toEqual({ faces: 24, points: 36, rim: 24 })
    expect(farIn(out, ball)).toBeLessThan(1e-6)
    // Inward there is no more room than to the middle.
    expect(() => doing(eye, ball, { kind: 'extrude', what: 'edges', select: { rim: [0.1, 0, 0.49] }, by: 0.3, on: 'Sculpt' })).toThrow('folds over')
  })

  it('stays on the side of a thin wall that it is on', () => {
    const quad = laying(shell, [{ quad: [[-0.2, -0.2, 0.5], [0.2, -0.2, 0.5], [0.2, 0.2, 0.5], [-0.2, 0.2, 0.5]] }]) // prettier-ignore
    const out = doing(quad, shell, { kind: 'move', select: { all: true }, by: [0.1, 0, -0.015], on: 'Sculpt' })
    for (let i = 0; i < 4; i++) expect(out.points[i * 3 + 2]).toBeCloseTo(0.5, 6)
    const ground = groundOf(denseIn(shell))
    expect(onto(ground, [0, 0, 0.482], [0, 0, 1])).toBeNull()
    expect(length(onto(ground, [0, 0, 0.482]))).toBeCloseTo(0.48, 6)
  })
})
