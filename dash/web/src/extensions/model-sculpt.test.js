// Sculpting, deforming and remeshing, by numbers: how much a brush raises, that both sides are the same where they are
// mirrored, that a hand and the file give the same body, that bodies stay closed whatever is done to them; and a head, a
// rock and a cushion, sculpted through the tool that an AI has.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { filled, readStrictly } from '../../../extensions/model/doc/fields.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { finish as meshOf, pointOf, subdivide, unpack, volumeOf } from '../../../extensions/model/geo/body.js'
import { BRUSHES, HOLDS, begin, bodyOf, cancel, dab, finish, start, stroke } from '../../../extensions/model/geo/brush.js'
import { bodyIn } from '../../../extensions/model/geo/build.js'
import { drape } from '../../../extensions/model/geo/cloth.js'
import { CHANGES, changed, step } from '../../../extensions/model/geo/change.js'
import { PATTERNS } from '../../../extensions/model/geo/pattern.js'
import { facesOf, pointsOf } from '../../../extensions/model/geo/select.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { Shown } from '../../../extensions/model/geo/shown.js'
import { Tree } from '../../../extensions/model/geo/tree.js'
import { SAME, boxOf, matrixOf } from '../../../extensions/model/geo/vec.js'
import { starterOf } from '../../../extensions/model/starter/list.js'
import { partsOf } from '../../../extensions/model/geo/draft.js'
import { crossingOf } from '../../../extensions/model/geo/faults.js'
import { healthOf } from './model-health.js'
import { built, one, project, sceneOf, serve, worker } from './model-kit.js'
import { letter, picture } from './model-picture-kit.js'

const make = (kind, fields = {}) => shaped(kind, filled(SHAPES[kind].fields, fields))
const done = (of, kind, said = {}, context = {}) => step(of, { kind, ...filled(CHANGES[kind].fields, readStrictly(CHANGES[kind].fields, said)) }, context)
const volume = (of) => volumeOf(meshOf(of))
const ball = (edge = 0.03) => done(make('sphere', { radius: 0.5 }), 'remesh', { edge })
const slab = (edge = 0.01) => done(make('box', { size: [1, 0.2, 1] }), 'finer', { edge })
const beside = (name, of, matrix = SAME) => ({ others: { [name]: [{ mesh: meshOf(of), matrix }] } })
const bytes = (of) => JSON.stringify([of.points, of.faces, of.uvs, of.crease])

const pictures = { 'letter.png': await picture(letter, { size: 64 }) }

// strokes does some and gives the body.
function stroked(of, ...list) {
  const state = begin(of)
  for (const said of list) stroke(state, said, { pictures })
  return bodyOf(state)
}

// sound: closed, each edge with one face on each side and gone along both ways, no face without an area.
function sound(of) {
  const { faults, rims } = healthOf(of)
  expect(faults).toEqual([])
  expect(rims).toBe(0)
}

// lone counts the points that have no other one, to the last bit, where the mirror has it.
function lone({ points }, axis = 0) {
  const all = new Set()
  const at = (i, turned) => [0, 1, 2].map((k) => (k === axis && turned ? -points[i + k] : points[i + k]) + 0).join()
  for (let i = 0; i < points.length; i += 3) all.add(at(i, false))
  let many = 0
  for (let i = 0; i < points.length; i += 3) if (!all.has(at(i, true))) many++
  return many
}

const FAR = { grab: { by: [0.05, 0.12, 0.08] }, twist: { angle: 60 }, stamp: { file: 'letter.png' } }
const onBall = (brush, more = {}) => ({ brush, ...(HOLDS.includes(brush) ? { at: [0.25, 0.3, 0.31] } : brush === 'snake' ? { path: [[0.25, 0.3, 0.31], [0.45, 0.5, 0.5], [0.5, 0.75, 0.5]] } : { path: [[0.1, 0.3, 0.39], [0.3, 0.3, 0.27], [0.4, 0.1, 0.28]] }), radius: brush === 'snake' ? 0.08 : 0.15, ...FAR[brush], ...more }) // prettier-ignore

describe('brushes', () => {
  it('raise what is flat by as much as they say: the heights under one dab have the sum that can be reckoned', () => {
    const of = slab()
    // A height of h that fades as (1 - t²)² holds h · π r² / 3.
    for (const [height, r] of [[0.05, 0.2], [-0.05, 0.2], [0.02, 0.3]]) {
      const by = volume(stroked(of, { brush: 'draw', at: [0, 0.1, 0], radius: r, height })) - volume(of)
      expect(by / ((height * Math.PI * r * r) / 3)).toBeCloseTo(1, 1)
    }
    const high = (said) => Math.max(...stroked(of, said).points.filter((_, i) => i % 3 === 1)) - 0.1
    expect(high({ brush: 'draw', at: [0, 0.1, 0], radius: 0.2 })).toBeCloseTo(0.06, 6) // 0.3 of its radius
    expect(high({ brush: 'draw', at: [0, 0.1, 0], radius: 0.2, strength: 0.5 })).toBeCloseTo(0.03, 6)
    expect(high({ brush: 'layer', at: [0, 0.1, 0], radius: 0.2, height: 0.01 })).toBeCloseTo(0.01, 6)
  })

  it('go the way that they are for', () => {
    const of = ball()
    const by = (brush, more) => volume(stroked(of, onBall(brush, more))) / volume(of) - 1
    for (const brush of ['draw', 'clay', 'inflate', 'layer', 'fill', 'grow', 'snake']) expect(by(brush), brush).toBeGreaterThan(0.0001)
    for (const brush of ['crease', 'smooth', 'scrape']) expect(by(brush), brush).toBeLessThan(-0.0001)
    for (const brush of ['draw', 'clay', 'inflate', 'layer']) expect(by(brush, { strength: -1 }), brush).toBeLessThan(-0.0005)
    for (const brush of ['twist', 'flatten', 'pinch']) expect(Math.abs(by(brush)), brush).toBeLessThan(0.002)
  })

  it('are as high all along, however many places a path has and however quickly a hand went', () => {
    const of = slab(0.02)
    const along = (many) => ({ brush: 'draw', path: Array.from({ length: many }, (_, i) => [-0.3 + (0.6 * i) / (many - 1), 0.1, 0]), radius: 0.1, height: 0.03 })
    const [two, forty] = [2, 40].map((many) => stroked(of, along(many)))
    expect(Math.max(...two.points.map((n, i) => Math.abs(n - forty.points[i])))).toBeLessThan(1e-3)
    const ridge = [...pointsOf(two, { box: [[-0.25, 0.1, -0.001], [0.25, 1, 0.001]] })].flatMap((n, i) => (n > 0.5 ? [two.points[i * 3 + 1] - 0.1] : []))
    expect(ridge.length).toBeGreaterThan(10)
    for (const high of ridge) expect(high).toBeCloseTo(0.03, 4)
  })

  it('do the same whatever order the faces of a body stand in', () => {
    const of = ball(0.05)
    const turned = { ...of, faces: of.faces.toReversed(), uvs: of.uvs?.toReversed() }
    for (const brush of ['draw', 'clay', 'crease', 'smooth', 'flatten', 'grab']) {
      const [a, b] = [of, turned].map((one) => stroked(one, onBall(brush)).points)
      expect(Math.max(...a.map((n, i) => Math.abs(n - b[i]))), brush).toBeLessThan(1e-9)
    }
  })

  it.each(Object.keys(BRUSHES))('%s is the same on both sides to the last bit, and leaves a closed body', (brush) => {
    const of = ball(0.04)
    expect(lone(of)).toBe(0)
    for (const detail of brush === 'snake' ? [undefined] : [0, 0.02]) {
      const out = stroked(of, onBall(brush, { mirror: ['x'], ...(detail === undefined ? {} : { detail }) }))
      expect(bytes(out)).not.toBe(bytes(of))
      expect(lone(out)).toBe(0)
      sound(out)
    }
  })

  it('mirror over several axes at once', () => {
    const out = stroked(ball(0.04), { brush: 'draw', at: [0.3, 0.3, 0.27], radius: 0.1, mirror: ['x', 'y', 'z'], detail: 0.015 })
    for (const axis of [0, 1, 2]) expect(lone(out, axis)).toBe(0)
    sound(out)
  })

  it('make the mesh as fine as they are told, under them alone', () => {
    const of = make('box', { size: [1, 1, 1] })
    const out = stroked(of, { brush: 'draw', at: [0, 0.5, 0], radius: 0.2, detail: 0.02 })
    sound(out)
    const long = (lies) => {
      const all = out.faces.flatMap((face) => face.map((a, i) => [pointOf(out.points, a), pointOf(out.points, face[(i + 1) % face.length])])).filter(([a, b]) => lies(a) && lies(b))
      return all.reduce((sum, [a, b]) => sum + Math.hypot(...a.map((n, k) => n - b[k])), 0) / all.length
    }
    expect(long(([x, y, z]) => y > 0.4 && Math.hypot(x, z) < 0.15)).toBeGreaterThan(0.012)
    expect(long(([x, y, z]) => y > 0.4 && Math.hypot(x, z) < 0.15)).toBeLessThan(0.028)
    expect(long(([, y]) => y < -0.4)).toBeGreaterThan(0.3)
    // What is flat beyond the brush stays flat, and what is round gets no flat sides.
    expect((volume(out) - 1) / ((0.06 * Math.PI * 0.04) / 3)).toBeCloseTo(1, 2)
    for (let i = 0; i < out.points.length; i += 3) if (Math.hypot(out.points[i], out.points[i + 2]) > 0.201) expect(Math.max(...out.points.slice(i, i + 3).map(Math.abs))).toBeCloseTo(0.5, 9)
    const round = stroked(make('sphere', { radius: 0.5 }), { brush: 'draw', at: [0, 0, 0.5], radius: 0.2, height: 1e-5, detail: 0.02 })
    for (let i = 0; i < round.points.length; i += 3) expect(Math.hypot(...round.points.slice(i, i + 3))).toBeCloseTo(0.5, 3)
  })

  it('make it coarser as well', () => {
    const of = ball(0.02)
    const out = stroked(of, { brush: 'smooth', at: [0, 0.5, 0], radius: 0.4, detail: 0.08 })
    sound(out)
    const under = ({ points }) => points.filter((n, i) => i % 3 === 1 && n > 0.35).length
    expect(under(out)).toBeLessThan(under(of) / 4)
    expect(lone(stroked(of, { brush: 'smooth', at: [0.1, 0.5, 0], radius: 0.3, detail: 0.08, mirror: ['x'] }))).toBe(0)
  })

  it('need no more faces on the long ones of a rounded edge than on a mesh that is even', () => {
    const round = done(make('box', { size: [1, 0.58, 0.64] }), 'bevel', { select: { sharp: 30 }, width: 0.03, steps: 10 })
    for (const at of [[0, 0.2, 0.32], [0, 0.29, 0.29]]) {
      const state = begin(round)
      const was = state.whole
      stroke(state, { brush: 'draw', at, radius: 0.1, height: 0.006, detail: 0.002 })
      // So many triangles with such sides lie under it.
      expect((state.whole - was) / ((Math.PI * 0.1 ** 2) / (0.433 * 0.002 ** 2))).toBeLessThan(1.8)
      sound(bodyOf(state))
    }
  })

  it('leave no face without an area on a body that another one cut, and nor do finer and displace', async () => {
    const cuts = [[[0.306, 0.262, 0.461], [0.241, 0.236, 0.21], [39.634, 24.173, 47.149]], [[0.497, 0.274, 0.329], [0.387, 0.149, 0.041], [85.016, 12.363, 29.825]], [[0.245, 0.393, 0.397], [0.23, 0.123, 0.153], [22.881, 2.542, 31.76]]] // prettier-ignore
    const ways = [{ kind: 'finer', edge: 0.06 }, { kind: 'displace', pattern: 'soft', height: 0.004, size: 0.2, detail: 0.05 }, { kind: 'sculpt', strokes: [{ brush: 'draw', at: [0, 0.25, 0], radius: 0.3, height: 0.02, detail: 0.03 }] }]
    for (const [size, position, rotation] of cuts) {
      for (const way of ways) {
        const scene = sceneOf([{ name: 'It', shape: 'box', size: [0.6, 0.5, 0.6], modifiers: [{ kind: 'boolean', with: 'Cut' }, way] }, { name: 'Cut', shape: 'box', size, position, rotation, bevel: 0.03, hidden: true }])
        const made = (await built(scene)).of(scene.objects[0], scene)
        sound(unpack(made.packed))
      }
    }
  })

  it('leave each edge its two faces where two faces meet along more than one side, as a cut leaves them', () => {
    // A roof with a point in the middle of its ridge that only its two slopes have: each of them is cut best from one end of the ridge to the other.
    const points = [-0.5, 1, 0, 0, 1.7, 0, 0.5, 1, 0, 0.5, 0, 1, -0.5, 0, 1, 0.5, 0, -1, -0.5, 0, -1]
    const roof = { points, faces: [[4, 3, 2, 1, 0], [5, 6, 0, 1, 2], [3, 5, 2], [6, 4, 0], [4, 6, 5, 3]], uvs: null, crease: 40 } // prettier-ignore
    sound(roof)
    for (const select of [undefined, { near: [0, 1.7, 0] }]) sound(done(roof, 'finer', { edge: 0.3, ...(select && { select }) }))
    sound(stroked(roof, { brush: 'draw', at: [0, 1.5, 0.1], radius: 0.4, height: 0.05, detail: 0.2 }))
  })

  it('stay off what a mask leaves out', () => {
    const of = { ...ball(0.04) }
    const half = pointsOf(of, { box: [[0, -1, -1], [1, 1, 1]] })
    const out = stroked({ ...of, marks: { right: half } }, { brush: 'draw', at: [0, 0.5, 0], radius: 0.3, mask: 'right' })
    out.points.forEach((n, i) => {
      if (half[Math.floor(i / 3)] === 0) expect(n).toBe(of.points[i])
    })
    expect(bytes(out)).not.toBe(bytes(of))
  })

  it.each(Object.keys(PATTERNS))('press the pattern %s in', (pattern) => {
    const of = ball(0.05)
    const out = stroked(of, { brush: 'pattern', at: [0, 0, 0.5], radius: 0.2, pattern, size: 0.05, height: 0.01, detail: 0.015 })
    sound(out)
    const lies = out.points.flatMap((_, i) => (i % 3 ? [] : [Math.hypot(out.points[i], out.points[i + 1], out.points[i + 2])]))
    expect(Math.max(...lies) - Math.min(...lies)).toBeGreaterThan(0.004)
    expect(Math.max(...lies)).toBeLessThan(0.53)
  })

  it('give the same bytes twice, and one after the other what they give at once', () => {
    const list = [onBall('draw', { detail: 0.02 }), onBall('crease', { mirror: ['x'], detail: 0.02 }), onBall('grab')]
    const all = { kind: 'sculpt', strokes: list }
    const [a, b] = [changed(ball(0.05), [all]), changed(ball(0.05), [all])]
    expect(bytes(a)).toBe(bytes(b))
    const single = CHANGES.sculpt.steps(all)
    expect(single).toHaveLength(3)
    expect(bytes(changed(ball(0.05), single))).toBe(bytes(a))
  })

  it('say what is wrong with a stroke, and how far it missed', () => {
    const of = ball(0.05)
    const wrong = (said) => () => stroked(of, said)
    expect(wrong({ brush: 'draw', at: [0, 0.8, 0], radius: 0.1 })).toThrow(/touches nothing: its place \[0, 0\.8, 0\] is 0\.[23]\d* m from the surface, which is nearest at \[.*and its radius is 0\.1 m/)
    expect(wrong({ brush: 'draw', at: [0.02, 0.5, 0.013], radius: 0.002 })).toThrow(/too coarse for a radius of 0\.002 m.*remesh/)
    expect(wrong({ brush: 'draw', radius: 0.1 })).toThrow('at or path')
    expect(wrong({ brush: 'draw', at: [0, 0.5, 0], path: [[0, 0.5, 0]], radius: 0.1 })).toThrow('not both')
    expect(wrong({ brush: 'grab', at: [0, 0.5, 0], radius: 0.1 })).toThrow('by: how far')
    expect(() => changed(of, [{ kind: 'sculpt', strokes: [onBall('draw'), { brush: 'draw', at: [3, 0, 0], radius: 0.1 }] }])).toThrow(/2/)
  })

  it('only move points where a form is made', () => {
    const of = ball(0.05)
    const out = done(of, 'sculpt', { strokes: [{ brush: 'pattern', at: [0, 0.5, 0], radius: 0.2 }] }, { form: true })
    expect(out.faces).toEqual(of.faces)
    expect(() => done(of, 'sculpt', { strokes: [{ brush: 'draw', at: [0, 0.5, 0], radius: 0.2, detail: 0.01 }] }, { form: true })).toThrow('a form only moves')
  })
})

describe('a horn', () => {
  it('does not run through itself at its root, however its path begins', () => {
    for (const lean of [0, 40, 65, 90]) for (const [start, radius] of [[0, [0.08, 0.06, 0.02]], [-0.02, [0.08, 0.06, 0.02]], [0.02, [0.08, 0.05, 0.02]]]) {
      const way = (angle, far) => [0, -Math.sin((angle * Math.PI) / 180) * far, Math.cos((angle * Math.PI) / 180) * far]
      const from = [0, 0, 0.5 + start]
      const middle = way(lean, 0.15).map((n, k) => n + (k === 2 ? 0.5 : 0))
      const end = way(lean + 50, 0.2).map((n, k) => n + middle[k])
      const of = stroked(ball(), { brush: 'snake', path: [from, middle, end], radius })
      sound(of)
      expect(crossingOf({ mesh: meshOf(of), key: `${lean} ${start}` })?.count ?? 0, `${lean} degrees, from ${start}`).toBeLessThan(3)
      expect(boxOf(of.points).max[2]).toBeGreaterThan(0.52)
    }
  })
})

describe('a fold', () => {
  it('is about as deep all along, whatever points lie under it', () => {
    const path = Array.from({ length: 9 }, (_, i) => [Math.sin((i - 4) / 5) * 0.5, 0.05 * Math.sin(i), Math.cos((i - 4) / 5) * 0.5])
    const of = stroked(ball(), { brush: 'crease', path, radius: 0.1, height: 0.03, detail: 0.02 })
    sound(of)
    // The lowest place of each bit of the way.
    const low = new Map()
    for (let i = 0; i < of.points.length; i += 3) {
      const [x, y, z] = of.points.slice(i, i + 3)
      const bit = Math.round(Math.atan2(x, z) / 0.05)
      if (z > 0.2 && Math.abs(bit) < 13) low.set(bit, Math.min(low.get(bit) ?? 1, Math.hypot(x, y, z)))
    }
    const all = [...low.values()]
    const mean = all.reduce((sum, n) => sum + n) / all.length
    expect(0.5 - mean).toBeGreaterThan(0.024)
    expect(Math.sqrt(all.reduce((sum, n) => sum + (n - mean) ** 2, 0) / all.length)).toBeLessThan(0.0011)
  })
})

describe('a brush in the hand', () => {
  const way = Array.from({ length: 25 }, (_, i) => [Math.sin(i * 0.05) * 0.5, 0.1 + Math.sin(i * 0.4) * 0.02, Math.cos(i * 0.05) * 0.49])

  it.each(Object.keys(BRUSHES))('%s: what the file plays again is the body that the hand left, to the last bit', (brush) => {
    const of = ball(0.05)
    const [state, again] = [begin(of), begin(of)]
    for (const more of [{ mirror: ['x'] }, { detail: 0.03 }]) {
      const live = start(state, { brush, radius: 0.12, ...(brush === 'pattern' ? { size: 0.07 } : {}), ...(brush === 'stamp' ? FAR.stamp : {}), ...more }, { pictures })
      if (HOLDS.includes(brush)) {
        dab(live, { at: way[8], ...(brush === 'grab' ? { by: [0, 0, 0.01] } : {}) })
        for (const part of [0.3, 0.8, 0.5]) dab(live, brush === 'grab' ? { by: [0, part * 0.1, part * 0.1] } : brush === 'twist' ? { angle: part * 80 } : { strength: part })
      } else for (const [i, place] of way.entries()) dab(live, i % 3 ? place : { at: place, radius: 0.1 })
      const { stroke: said, moved } = finish(live)
      expect(moved.far).toBeGreaterThan(0)
      stroke(again, JSON.parse(JSON.stringify(said)), { pictures })
    }
    expect(bytes(bodyOf(again))).toBe(bytes(bodyOf(state)))
    sound(bodyOf(state))
  }, 20_000)

  it('writes down how large a pattern was, where a pen has begun with another width', () => {
    const state = begin(ball(0.05))
    const live = start(state, { brush: 'pattern', radius: 0.12 })
    dab(live, { at: way[0], radius: 0.06 })
    const { stroke: said } = finish(live)
    expect(said).toEqual({ brush: 'pattern', at: way[0].map((n) => Math.round(n * 1e5) / 1e5), radius: 0.06, size: 0.03 })
    expect(bytes(stroked(ball(0.05), said))).toBe(bytes(bodyOf(state)))
  })

  it('can be taken back', () => {
    const of = ball(0.05)
    const state = begin(of)
    const live = start(state, { brush: 'draw', radius: 0.1 })
    for (const place of way) dab(live, place)
    cancel(live)
    expect(bodyOf(state).points).toEqual(of.points)
  })

  it('is drawn as it goes, from what each dab says has changed', () => {
    const state = begin(ball(0.05))
    const shown = new Shown(state)
    const live = start(state, { brush: 'clay', radius: 0.1, detail: 0.02, mirror: ['x'] })
    for (const place of way) shown.follow(dab(live, place))
    const triangles = ({ index }) => {
      const all = []
      for (let t = 0; t < index.length; t += 3) {
        const face = [...index.slice(t, t + 3)]
        const first = face.indexOf(Math.min(...face))
        if (face[0] !== face[1]) all.push([0, 1, 2].map((n) => face[(first + n) % 3]).join())
      }
      return all.sort()
    }
    const anew = new Shown(state)
    expect(triangles(shown)).toEqual(triangles(anew))
    for (let i = 0; i < state.count * 3; i++) if (!state.gone[Math.floor(i / 3)]) expect(shown.positions[i]).toBe(anew.positions[i])
  })
})

describe('a mesh made anew', () => {
  it('fills what the body did, with even faces of four corners', () => {
    for (const [of, near] of [[make('box', { size: [1, 0.6, 0.4] }), 0.001], [make('sphere', { radius: 0.4 }), 0.012], [make('torus', { radius: 0.3, tube: 0.1 }), 0.012]]) {
      const out = done(of, 'remesh', { edge: 0.03 })
      sound(out)
      expect(Math.abs(volume(out) / volume(of) - 1)).toBeLessThan(near)
      expect(out.faces.filter((face) => face.length === 4).length / out.faces.length).toBeGreaterThan(0.99)
    }
  })

  it('leaves no crumbs where a tip is thinner than the mesh, but every piece that the body had', () => {
    const pieces = (of) => partsOf(of, of.faces.map((_, f) => f)).length
    // A cone whose tip ends in a tiny ball on a thread: of thread and ball nothing is left that hangs together.
    const pin = make('tube', { points: [[0, 0, 0], [0, 0.06, 0], [0, 0.1, 0]], radius: [0.03, 0.0005, 0.006] })
    for (const edge of [0.004, 0.005, 0.006]) expect(pieces(done(pin, 'remesh', { edge }))).toBe(1)
    const pair = done(make('sphere', { radius: 0.01 }), 'mirror', { at: [0.02, 0, 0], from: 'left' })
    expect(pieces(done(pair, 'remesh', { edge: 0.004 }))).toBe(2)
  })

  it('gives about as many faces as it is told, and the same bytes twice', () => {
    const of = make('sphere', { radius: 0.4 })
    const [a, b] = [0, 1].map(() => done(of, 'remesh', { faces: 8000 }))
    expect(a.faces.length).toBeGreaterThan(6000)
    expect(a.faces.length).toBeLessThan(10_000)
    expect(bytes(a)).toBe(bytes(b))
  })

  it('keeps sharp edges sharp, or rounds them', () => {
    const of = make('box', { size: [1, 1, 1] })
    const corner = (out) => Math.max(...out.points.flatMap((_, i) => (i % 3 ? [] : [out.points[i] + out.points[i + 1] + out.points[i + 2]])))
    expect(corner(done(of, 'remesh', { edge: 0.06 }))).toBeCloseTo(1.5, 3)
    expect(corner(done(of, 'remesh', { edge: 0.06, sharp: false }))).toBeLessThan(1.48)
  })

  it('makes one body of what goes through itself, and closes or walls what is open', () => {
    const [a, b] = [make('box', { size: [1, 1, 1] }), make('box', { size: [1, 1, 1] })]
    const count = a.points.length / 3
    const both = { ...a, points: [...a.points, ...b.points.map((n) => n + 0.5)], faces: [...a.faces, ...b.faces.map((face) => face.map((i) => i + count))], uvs: [...a.uvs, ...b.uvs] }
    const out = done(both, 'remesh', { edge: 0.05 })
    sound(out)
    expect(volume(out)).toBeCloseTo(2 - 0.125, 2)
    const lidless = { ...a, faces: a.faces.slice(1), uvs: a.uvs.slice(1) }
    expect(volume(done(lidless, 'remesh', { edge: 0.05 }))).toBeCloseTo(1, 2)
    const walled = done(make('plane', { size: [1, 1] }), 'remesh', { edge: 0.03, wall: 0.1 })
    sound(walled)
    expect(volume(walled)).toBeGreaterThan(0.09)
    expect(volume(walled)).toBeLessThan(0.115)
    expect(() => done(make('plane', { size: [1, 1] }), 'remesh', { edge: 0.05 })).toThrow('wall')
  })

  it('keeps what faces and points say, by the nearest place', () => {
    const of = make('box', { size: [1, 1, 1] })
    const top = facesOf(of, { facing: 'up' })
    const said = { ...of, looks: of.faces.map((_, f) => (top.includes(f) ? 'red' : null)), tags: of.faces.map((_, f) => (top.includes(f) ? ['lid'] : null)), marks: { high: Array.from({ length: of.points.length / 3 }, (_, i) => (of.points[i * 3 + 1] > 0 ? 1 : 0)) }, colours: of.points.map((n) => n + 0.5) }
    for (const [kind, fields] of [['remesh', { edge: 0.05 }], ['finer', { edge: 0.2 }], ['fewer', { part: 0.9 }], ['quads', {}]]) {
      const out = done(said, kind, fields)
      const lid = facesOf(out, { material: 'red' })
      expect(lid.length, kind).toBeGreaterThan(0)
      expect(facesOf(out, { tag: 'lid' }), kind).toEqual(lid)
      for (const f of lid) for (const i of out.faces[f]) expect(out.points[i * 3 + 1]).toBeGreaterThan(0.4)
      out.points.forEach((n, i) => {
        expect(out.colours[i]).toBeCloseTo(n + 0.5, 1)
        if (i % 3 === 1) expect(out.marks.high[(i - 1) / 3]).toBeCloseTo(n + 0.5, 1)
      })
    }
  })

  it('with fewer faces keeps what it holds, its sharp edges and its open rims', () => {
    const of = stroked(ball(0.015), onBall('draw'), onBall('crease'))
    const out = done(of, 'fewer', { part: 0.1 })
    sound(out)
    expect(out.faces.length).toBeLessThan(of.faces.length * 0.22)
    expect(volume(out) / volume(of)).toBeCloseTo(1, 2)
    const box = done(make('box', { size: [1, 1, 1] }), 'finer', { edge: 0.05 })
    const few = done(box, 'fewer', { to: 40 })
    expect(volume(few)).toBeCloseTo(1, 4)
    const sheet = done(done(make('plane', { size: [1, 1] }), 'finer', { edge: 0.05 }), 'fewer', { to: 30 })
    expect(boxOf(sheet.points)).toEqual({ min: [-0.5, 0, -0.5], max: [0.5, 0, 0.5] })
  })

  it('with finer ones keeps its form to the last, and only where it is told', () => {
    const of = make('box', { size: [1, 1, 1] })
    const out = done(of, 'finer', { edge: 0.1 })
    sound(out)
    expect(volume(out)).toBeCloseTo(1, 9)
    for (const face of out.faces) face.forEach((a, i) => expect(Math.hypot(...pointOf(out.points, a).map((n, k) => n - pointOf(out.points, face[(i + 1) % face.length])[k]))).toBeLessThanOrEqual(0.1 + 1e-9))
    const some = done(of, 'finer', { edge: 0.1, select: { facing: 'up' } })
    sound(some)
    expect(facesOf(some, { facing: 'up' }).length).toBeGreaterThan(90)
    expect(facesOf(some, { facing: 'down' })).toHaveLength(1)
  })

  it('has pairs of triangles become faces with four corners', () => {
    const of = done(make('torus', { radius: 0.3, tube: 0.1 }), 'finer', { edge: 1 })
    const cut = { ...of, faces: of.faces.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]), uvs: null }
    const out = done(cut, 'quads')
    sound(out)
    expect(out.faces.length).toBeLessThan(cut.faces.length * 0.56)
    expect(volume(out)).toBeCloseTo(volume(of), 3)
  })

  it('joins softly what has modifiers, and says so of what is not closed', async () => {
    const join = (more) => one({ name: 'Both', join: 'union', blend: 0.08, children: [{ name: 'Body', shape: 'box', size: [0.4, 0.4, 0.4], modifiers: [{ kind: 'sculpt', strokes: [{ brush: 'draw', at: [0, 0.2, 0], radius: 0.1, detail: 0.02 }] }] }, { name: 'Arm', shape: 'capsule', radius: 0.08, height: 0.5, position: [0.25, 0, 0], rotation: [0, 0, 90] }], ...more })
    const { made } = await join({})
    expect(made.error).toBeUndefined()
    const { faults, rims } = healthOf(bodyIn(made))
    expect([faults.filter((one) => !one.startsWith('a face with no area')), rims]).toEqual([[], 0])
    expect(volume(bodyIn(made))).toBeGreaterThan(0.064)
    const { made: open } = await join({ children: [{ name: 'Sheet', shape: 'plane' }, { name: 'Ball', shape: 'sphere' }] })
    expect(open.error).toContain('Sheet is not closed')
  })
})

describe('changes of a whole body', () => {
  const height = (of) => boxOf(of.points).max[1] - boxOf(of.points).min[1]

  it('stretch it and keep what it holds, lean it, and make it round or square', () => {
    const of = ball(0.05)
    const long = done(of, 'stretch', { by: 1.8 })
    expect(height(long) / height(of)).toBeCloseTo(1.8, 6)
    expect(volume(long) / volume(of)).toBeCloseTo(1, 2)
    const box = make('box', { size: [0.4, 1, 0.4] })
    const leant = done(box, 'shear', { angle: 20 })
    expect(volume(leant)).toBeCloseTo(volume(box), 6)
    expect(boxOf(leant.points).max[0] - 0.2).toBeCloseTo(Math.tan((20 * Math.PI) / 180), 6)
    const round = done(done(make('box', { size: [1, 1, 1] }), 'finer', { edge: 0.1 }), 'cast', { to: 'ball', part: 1, radius: 0.5 })
    for (let i = 0; i < round.points.length; i += 3) expect(Math.hypot(...round.points.slice(i, i + 3))).toBeCloseTo(0.5, 9)
    sound(round)
  })

  it('bend, twist, taper and roughen a part of it, and all of it as before', () => {
    const of = make('box', { size: [0.2, 1, 0.2] })
    const low = (out) => out.points.filter((_, i) => i % 3 === 1 && out.points[i] < -0.25 + 1e-9).length
    for (const [kind, fields] of [['bend', { angle: 60, from: 0.5 }], ['twist', { angle: 90, from: 0.5 }], ['taper', { to: 0.3, from: 0.5 }]]) {
      const out = done(of, kind, fields)
      sound(out)
      expect(low(out), kind).toBe(4)
      for (let i = 0; i < out.points.length; i += 3) if (out.points[i + 1] < -1e-9) expect(Math.abs(out.points[i])).toBeCloseTo(0.1, 9)
    }
    const rough = done(done(of, 'finer', { edge: 0.05 }), 'noise', { amount: 0.02, size: 0.1, select: { box: [[-1, 0, -1], [1, 1, 1]] } })
    for (let i = 0; i < rough.points.length; i += 3) if (rough.points[i + 1] < -0.02) expect(Math.max(Math.abs(rough.points[i]), Math.abs(rough.points[i + 2]))).toBeLessThanOrEqual(0.1 + 1e-9)
  })

  it('go by a few moves of a cage', () => {
    const of = done(make('box', { size: [1, 1, 1] }), 'finer', { edge: 0.1 })
    const out = done(of, 'lattice', { moves: [{ part: 'top', by: [0, 0.3, 0] }] })
    sound(out)
    expect(boxOf(out.points).max[1]).toBeCloseTo(0.8, 6)
    expect(boxOf(out.points).min[1]).toBeCloseTo(-0.5, 9)
    expect(() => done(of, 'lattice', { moves: [{ part: 'attic', by: [0, 1, 0] }] })).toThrow('attic')
  })

  it('follow a path, as thick at each place as they are told', () => {
    const of = make('cylinder', { radius: 0.05, height: 1 })
    const out = done(of, 'follow', { path: [[0, 0, 0], [1, 0, 0], [1, 1, 0]], sizes: [{ at: 0, size: 1 }, { at: 1, size: 0.5 }] })
    sound(out)
    const near = (place, r) => out.points.flatMap((_, i) => (i % 3 ? [] : [Math.hypot(...place.map((n, k) => n - out.points[i + k]))])).filter((far) => far < r * 1.05 && far > r * 0.95).length
    expect(near([0, 0, 0], 0.05)).toBeGreaterThan(8)
    expect(near([1, 1, 0], 0.025)).toBeGreaterThan(8)
  })

  it('lay it on another body, as near as they are told', () => {
    const under = make('sphere', { radius: 0.4 })
    const out = done(make('plane', { size: [0.5, 0.3] }), 'wrap', { onto: 'Ball', way: 'down', detail: 0.03, offset: 0.01 }, beside('Ball', under, matrixOf([0, -0.5, 0], [0, 0, 0, 1], [1, 1, 1])))
    for (let i = 0; i < out.points.length; i += 3) expect(Math.abs(Math.hypot(out.points[i], out.points[i + 1] + 0.5, out.points[i + 2]) - 0.41)).toBeLessThan(0.005)
    expect(() => done(make('plane'), 'wrap', { onto: 'Nobody' })).toThrow('Nobody')
  })

  it('press patterns in, and smooth them out again without making it thinner', () => {
    const of = ball(0.02)
    const rough = done(of, 'displace', { pattern: 'cells', size: 0.08, height: 0.01 })
    sound(rough)
    const smooth = done(rough, 'smooth', { size: 0.08 })
    const wild = (one) => {
      const far = one.points.flatMap((_, i) => (i % 3 ? [] : [Math.hypot(...one.points.slice(i, i + 3))]))
      const mean = far.reduce((a, b) => a + b, 0) / far.length
      return Math.sqrt(far.reduce((sum, n) => sum + (n - mean) ** 2, 0) / far.length)
    }
    expect(wild(rough)).toBeGreaterThan(0.001)
    expect(wild(smooth)).toBeLessThan(wild(rough) * 0.35)
    expect(volume(smooth) / volume(rough)).toBeCloseTo(1, 3)
  })

  it('let a cloth fall over a table: not through it, no longer than it was, and the same each time', () => {
    const table = make('cylinder', { radius: 0.4, height: 0.7 })
    const cloth = make('plane', { size: [1.2, 1.2] })
    const over = { ...cloth, points: cloth.points.map((n, i) => (i % 3 === 1 ? 0.4 : n)) }
    const [a, b] = [0, 1].map(() => done(over, 'drape', { over: ['Table'], detail: 0.06, time: 2 }, beside('Table', table)))
    expect(bytes(a)).toBe(bytes(b))
    const mesh = meshOf(table)
    const tree = new Tree(mesh.positions, mesh.index)
    let [least, low] = [Infinity, Infinity]
    for (let i = 0; i < a.points.length; i += 3) {
      const [x, y, z] = a.points.slice(i, i + 3)
      const inside = Math.hypot(x, z) < 0.4 && y < 0.35 && y > -0.35
      tree.nearest(x, y, z)
      least = Math.min(least, inside ? -tree.far : tree.far)
      low = Math.min(low, y)
    }
    expect(least).toBeGreaterThan(-0.002)
    expect(low).toBeLessThan(0.2) // its corners hang down
    expect(low).toBeGreaterThan(-0.2)
  })

  it('lay a cloth around the thin rim of a table that is a group in the scene, and again when that is moved', async () => {
    const lain = async (x) => {
      const scene = sceneOf([
        { name: 'Table', position: [x, 0, 0], children: [{ name: 'Top', shape: 'cylinder', radius: 0.4, height: 0.04, position: [0, 0.72, 0] }, { name: 'Leg', shape: 'cylinder', radius: 0.04, height: 0.7, position: [0, 0.35, 0] }] },
        { name: 'Cloth', shape: 'plane', size: [1, 1], position: [0, 0.8, 0], modifiers: [{ kind: 'drape', over: ['Table'], detail: 0.04 }] },
      ])
      const made = (await built(scene)).of(scene.objects[1], scene)
      expect(made.error).toBeUndefined()
      return bodyIn(made).points
    }
    const [there, moved] = [await lain(0), await lain(0.1)]
    expect(moved).not.toEqual(there)
    // Beside the table it hangs outside of the rim, and not under the top.
    let hangs = 0
    for (let i = 0; i < there.length; i += 3) {
      const [far, y] = [Math.hypot(there[i], there[i + 2]), there[i + 1] + 0.8]
      if (y > 0.735 || y < 0.7) continue
      hangs++
      expect(far).toBeGreaterThan(0.395)
    }
    expect(hangs).toBeGreaterThan(20)
  })

  it('hang a cloth where it is pinned', () => {
    const of = make('plane', { size: [1, 1] })
    const pin = { box: [[-1, -1, -0.51], [1, 1, -0.49]] }
    const out = done(of, 'drape', { pin, detail: 0.1, time: 2 })
    const box = boxOf(out.points)
    expect(box.max[1]).toBeCloseTo(0, 6)
    expect(box.min[1]).toBeLessThan(-0.7)
    expect(box.min[1]).toBeGreaterThan(-1.05)
  })

  it('lets the wind lift every corner of a cloth alike', () => {
    const sheet = subdivide(make('plane', { size: [1, 1] }))
    const points = drape(sheet, { solids: null, pins: null, down: [0, -1, 0], gap: 0.004, stiff: 0.2, time: 1 / 60, wind: [0, 5, 0] })
    const up = Array.from({ length: points.length / 3 }, (_, i) => points[i * 3 + 1])
    expect(Math.min(...up)).toBeGreaterThan(0)
    expect(Math.max(...up) - Math.min(...up)).toBeLessThan(0.02 * Math.max(...up))
  })

  it('only move points where a form is made', () => {
    const of = done(make('box', { size: [0.4, 1, 0.4] }), 'finer', { edge: 0.1 })
    const others = beside('Ball', make('sphere', { radius: 0.5 }))
    const said = { bend: {}, twist: {}, taper: {}, noise: { size: 0.05 }, lattice: { moves: [{ part: 'top', size: 1.4 }] }, follow: { path: [[0, 0, 0], [0.3, 0.5, 0], [0, 1, 0]] }, wrap: { onto: 'Ball' }, cast: {}, stretch: {}, shear: {}, displace: {}, smooth: { size: 0.1 }, drape: { pin: { facing: 'up' }, time: 0.2 } }
    for (const [kind, fields] of Object.entries(said)) {
      const out = done(of, kind, fields, { ...others, form: true })
      expect(out.faces, kind).toEqual(of.faces)
      expect(out.points, kind).not.toEqual(of.points)
    }
  })
})

describe('the tool sculpt', () => {
  const model = (objects) => `${JSON.stringify({ forge_model: 1, objects }, null, 2)}\n`
  function desk(...objects) {
    const lab = project({ 'models/it/scene.json': model(objects) })
    serve(lab)
    const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: starterOf, shown: async () => false })
    const sculpt = async (input) => {
      const said = await tools.sculpt({ model: 'it', look: false, ...input }, { ...lab.bridge, by: 'Claude Code' })
      return typeof said === 'string' ? said : JSON.stringify(said)
    }
    const objectOf = () => readScene(lab.text('models/it/scene.json')).scene.objects[0]
    const body = async () => {
      const { made } = await one(objectOf())
      expect(made.error).toBeUndefined()
      return bodyIn(made)
    }
    return { ...lab, sculpt, body, objectOf }
  }
  afterEach(() => vi.unstubAllGlobals())
  const BALL = { name: 'Ball', shape: 'sphere', radius: 0.5, modifiers: [{ kind: 'remesh', edge: 0.04 }] }

  const HEAD = [
    // its large forms
    { brush: 'grab', at: [0, 0.17, -0.1], by: [0, 0.002, -0.014], radius: 0.085 },
    { brush: 'flatten', at: [0.09, 0.135, 0.03], radius: 0.055, strength: 0.55, mirror: ['x'] },
    { brush: 'grab', at: [0, 0.012, 0.0656], by: [0, -0.006, 0.014], radius: 0.04 },
    { brush: 'draw', path: [[0.07, 0.085, 0.0442], [0.056, 0.04, 0.048], [0.02, 0.012, 0.0718]], radius: 0.022, strength: 0.4, mirror: ['x'] },
    { brush: 'draw', at: [0.042, 0.095, 0.0784], radius: 0.03, strength: 0.35, mirror: ['x'] },
    { brush: 'draw', path: [[0.05, 0.17, 0.0665], [0.066, 0.135, 0.0607]], radius: 0.02, strength: -0.3, mirror: ['x'] },
    // the sockets of its eyes, its brows
    { brush: 'draw', at: [0.031, 0.12, 0.083], radius: 0.026, height: -0.013, detail: 0.003, mirror: ['x'] },
    { brush: 'draw', path: [[0.01, 0.14, 0.0865], [0.03, 0.146, 0.0813], [0.054, 0.137, 0.0688]], radius: [0.012, 0.013, 0.012], height: 0.0045, detail: 0.003, mirror: ['x'] },
    // its nose, with its wings and nostrils, and the folds beside it
    { brush: 'draw', path: [[0, 0.134, 0.0877], [0, 0.115, 0.0893], [0, 0.095, 0.0913]], radius: [0.012, 0.013, 0.016], height: 0.009, detail: 0.0025 },
    { brush: 'draw', path: [[0, 0.104, 0.0995], [0, 0.09, 0.0986]], radius: [0.012, 0.017], height: 0.013, detail: 0.002 },
    { brush: 'draw', at: [0.0125, 0.0855, 0.0914], radius: 0.011, height: 0.0055, mirror: ['x'], detail: 0.0015 },
    { brush: 'draw', at: [0.0068, 0.0844, 0.1], radius: 0.0052, height: -0.006, mirror: ['x'], detail: 0.0009 },
    { brush: 'smooth', path: [[0, 0.13, 0.0968], [0, 0.1, 0.1127]], radius: 0.012, strength: 0.6 },
    { brush: 'crease', path: [[0.021, 0.09, 0.0893], [0.027, 0.076, 0.0871], [0.033, 0.06, 0.0823]], radius: 0.009, height: 0.0016, mirror: ['x'], detail: 0.002 },
    // its mouth and chin
    { brush: 'draw', at: [0, 0.055, 0.0905], radius: 0.034, height: 0.005, detail: 0.002 },
    { brush: 'draw', path: [[-0.021, 0.0565, 0.0891], [-0.007, 0.0625, 0.0953], [0, 0.061, 0.0961], [0.007, 0.0625, 0.0953], [0.021, 0.0565, 0.0891]], radius: [0.005, 0.0075, 0.0075, 0.0075, 0.005], height: 0.0035, detail: 0.0014 },
    { brush: 'draw', path: [[-0.017, 0.051, 0.09], [0, 0.0475, 0.0935], [0.017, 0.051, 0.09]], radius: [0.006, 0.009, 0.006], height: 0.0045, detail: 0.0014 },
    { brush: 'crease', path: [[-0.024, 0.0545, 0.0877], [-0.01, 0.0555, 0.0947], [0, 0.0545, 0.0962], [0.01, 0.0555, 0.0946], [0.024, 0.0545, 0.0876]], radius: 0.006, height: 0.003, detail: 0.001 },
    { brush: 'draw', at: [0.0245, 0.0545, 0.0857], radius: 0.006, height: -0.002, mirror: ['x'], detail: 0.0014 },
    { brush: 'draw', path: [[0, 0.076, 0.0948], [0, 0.0685, 0.0956]], radius: 0.0055, height: -0.0015, detail: 0.0013 },
    { brush: 'draw', path: [[-0.012, 0.037, 0.0866], [0, 0.035, 0.0888], [0.012, 0.037, 0.0866]], radius: 0.012, height: -0.003 },
    { brush: 'draw', at: [0, 0.018, 0.0861], radius: 0.02, height: 0.004 },
    // its eyes, with their lids
    { brush: 'draw', at: [0.031, 0.12, 0.07], radius: 0.021, height: 0.0105, mirror: ['x'], detail: 0.0014 },
    { brush: 'draw', path: [[0.0165, 0.1185, 0.0806], [0.023, 0.1265, 0.0797], [0.032, 0.129, 0.0793], [0.041, 0.1255, 0.0771], [0.0475, 0.1175, 0.0734]], radius: 0.0042, height: 0.0024, mirror: ['x'], detail: 0.001 },
    { brush: 'draw', path: [[0.0175, 0.1165, 0.0818], [0.024, 0.1125, 0.0798], [0.033, 0.1115, 0.0798], [0.042, 0.1135, 0.077], [0.0475, 0.1175, 0.0759]], radius: 0.0038, height: 0.0018, mirror: ['x'], detail: 0.001 },
    { brush: 'crease', path: [[0.018, 0.126, 0.0807], [0.025, 0.1325, 0.0792], [0.033, 0.1345, 0.0778], [0.043, 0.131, 0.0751]], radius: 0.0045, height: 0.0012, mirror: ['x'], detail: 0.0011 },
    { brush: 'draw', at: [0.031, 0.1205, 0.0802], radius: 0.0045, height: -0.0011, mirror: ['x'], detail: 0.0009, falloff: 'flat' },
    // its ears
    { brush: 'grab', at: [0.0925, 0.112, -0.012], by: [0.013, 0.003, -0.011], radius: 0.027, falloff: 'flat', mirror: ['x'], detail: 0.002 },
    { brush: 'draw', at: [0.1026, 0.112, -0.016], radius: 0.0165, height: -0.007, mirror: ['x'], detail: 0.0015 },
    { brush: 'draw', path: [[0.0989, 0.116, -0.001], [0.102, 0.127, -0.006], [0.1059, 0.132, -0.018], [0.1047, 0.126, -0.031], [0.0998, 0.112, -0.034], [0.0931, 0.1, -0.027]], radius: [0.005, 0.006, 0.0065, 0.0065, 0.006, 0.0055], height: 0.004, mirror: ['x'], detail: 0.0013 },
    { brush: 'draw', at: [0.096, 0.108, -0.013], radius: 0.0065, height: -0.006, mirror: ['x'], detail: 0.0012 },
    { brush: 'draw', at: [0.0865, 0.094, -0.015], radius: 0.0085, height: 0.004, mirror: ['x'], detail: 0.0015 },
    // its neck
    { brush: 'draw', at: [0.0972, 0.108, -0.002], radius: 0.0055, height: 0.003, mirror: ['x'], detail: 0.0013 },
    { brush: 'draw', path: [[0.0547, 0.03, -0.03], [0.034, -0.02, 0.015], [0.014, -0.055, 0.0186]], radius: 0.014, strength: 0.5, mirror: ['x'] },
    // evened out, and with pores
    { brush: 'draw', path: [[0, -0.008, 0.0461], [0, -0.035, 0.0246]], radius: 0.013, strength: 0.35 },
    { brush: 'smooth', path: [[0.056, 0.11, 0.0682], [0.062, 0.075, 0.0576]], radius: 0.02, strength: 0.7, mirror: ['x'] },
    { brush: 'smooth', path: [[0, 0.165, 0.0832], [0.045, 0.16, 0.0715]], radius: 0.02, strength: 0.8, mirror: ['x'] },
    { brush: 'smooth', at: [0, 0.142, 0.0899], radius: 0.012, strength: 0.6 },
    { brush: 'smooth', path: [[0.018, 0.012, 0.0779], [0.05, 0.03, 0.0548]], radius: 0.02, strength: 0.6, mirror: ['x'] },
    { brush: 'pattern', path: [[0.04, 0.09, 0.0831], [0.052, 0.07, 0.0685]], radius: 0.018, height: 0.00025, pattern: 'pores', size: 0.0022, detail: 0.0011, mirror: ['x'] },
  ] // prettier-ignore

  it('says of a fold that is deeper than half its radius that it comes out ragged', async () => {
    const { sculpt } = desk({ name: 'Ball', shape: 'icosphere', radius: 0.1, steps: 5 })
    const fold = (height, radius = 0.02) => sculpt({ object: 'Ball', strokes: [{ brush: 'crease', path: [[-0.03, 0, 0.095], [0.03, 0, 0.095]], radius, height }] })
    expect(await fold(0.006)).not.toContain('ragged')
    // It is the second of them, and the first of that call.
    expect(await fold(0.013)).toContain('Stroke 2 (number 1 of these), crease, is deeper than half its radius: a fold that steep comes out ragged')
    expect(await fold(0.006, [0.011, 0.02])).not.toContain('ragged') // where it is thin it is not so deep
  })

  it('has a stroke run out in height too where it gets thinner, but a plate, which is as high all along', () => {
    const sheet = slab()
    const ends = (stroke) => {
      const { points } = stroked(sheet, { path: [[-0.3, 0.1, 0], [0.3, 0.1, 0]], height: 0.03, ...stroke })
      const near = (x) => Array.from({ length: points.length / 3 }, (_, i) => i).filter((i) => Math.abs(points[i * 3] - x) < 0.01)
      return [-0.3, 0.3].map((x) => Math.max(...near(x).map((i) => points[i * 3 + 1])) - 0.1)
    }
    const [thin, wide] = ends({ brush: 'draw', radius: [0.05, 0.1] })
    expect(wide).toBeCloseTo(0.03, 2)
    expect(thin / wide).toBeCloseTo(0.5, 1)
    for (const stroke of [{ brush: 'draw', radius: 0.08 }, { brush: 'layer', radius: [0.05, 0.1] }]) for (const high of ends(stroke)) expect(high, stroke.brush).toBeCloseTo(0.03, 3)
  })

  it('makes a head of three balls with forty strokes: closed, the same on both sides, with a nose, ears and sockets', async () => {
    const skull = { name: 'Head', join: 'union', blend: 0.05, children: [{ name: 'Skull', shape: 'sphere', radius: 0.094, position: [0, 0.142, -0.008] }, { name: 'Jaw', shape: 'sphere', radius: 0.06, position: [0, 0.062, 0.03] }, { name: 'Neck', shape: 'capsule', radius: 0.048, height: 0.19, position: [0, 0, -0.02], rotation: [8, 0, 0] }] }
    const { sculpt, body, objectOf } = desk(skull)
    const said = await sculpt({ object: 'Head', remesh: 0.0045, strokes: HEAD.slice(0, 14) })
    expect(said).toContain('It has an even mesh first')
    await sculpt({ object: 'Head', strokes: HEAD.slice(14, 27) })
    expect(await sculpt({ object: 'Head', strokes: HEAD.slice(27) })).toContain('Head has 40 strokes in its last change')
    // All of it stays one change that can be read.
    expect(objectOf().modifiers.map(({ kind }) => kind)).toEqual(['remesh', 'sculpt'])
    const of = await body()
    sound(of)
    expect(of.faces.length).toBeLessThan(70_000)
    const mesh = meshOf(of)
    const tree = new Tree(mesh.positions, mesh.index)
    const front = (x, y) => (tree.ray(x, y, 1, 0, 0, -1), 1 - tree.far)
    const right = (y, z) => (tree.ray(1, y, z, -1, 0, 0), 1 - tree.far)
    expect(front(0, 0.09)).toBeGreaterThan(front(0.03, 0.09) + 0.015) // the nose stands out
    expect(front(0.031, 0.142)).toBeGreaterThan(front(0.014, 0.12) - 0.02) // the brow over the socket
    expect(front(0, 0.0475)).toBeGreaterThan(front(0, 0.036) + 0.003) // the lip over the chin
    expect(right(0.112, -0.03)).toBeGreaterThan(right(0.16, -0.03) + 0.004) // the ears
    for (const [x, y] of [[0.031, 0.12], [0.0125, 0.0855], [0.02, 0.055]]) expect(Math.abs(front(x, y) - front(-x, y))).toBeLessThan(0.0008)
  }, 60_000)

  it('makes a rock and a cushion', async () => {
    const rock = desk({ name: 'Rock', shape: 'sphere', radius: 0.5, scale: [1.25, 0.8, 1], position: [0, 0.36, 0] })
    await rock.sculpt({ object: 'Rock', remesh: 0.03, strokes: [
      { brush: 'grab', at: [0.5, 0.55, 0.1], by: [0.1, 0.12, 0], radius: 0.35 },
      ...[[0.25, 0.45, 0.5], [-0.35, 0.45, 0.42], [0, 0.76, 0], [0, -0.04, 0]].map((at) => ({ brush: 'flatten', at, radius: 0.3 })),
      { brush: 'crease', path: [[-0.15, 0.72, 0.2], [-0.05, 0.5, 0.48], [0.05, 0.25, 0.5]], radius: 0.05, detail: 0.015 },
      { brush: 'pattern', at: [0, 0.36, 0], radius: 1.2, pattern: 'rough', size: 0.35, height: 0.035, through: true, detail: 0.025 },
    ] }) // prettier-ignore
    const stone = await rock.body()
    sound(stone)
    expect(volume(stone) / ((4 / 3) * Math.PI * 0.125)).toBeGreaterThan(0.9)
    expect(volume(stone) / ((4 / 3) * Math.PI * 0.125)).toBeLessThan(1.1)
    const cushion = desk({ name: 'Cushion', shape: 'box', size: [0.5, 0.12, 0.5], bevel: 0.03 })
    const said = await cushion.sculpt({ object: 'Cushion', remesh: 0.012, mirror: ['x', 'z'], strokes: [
      { brush: 'inflate', at: [0, 0.06, 0], radius: 0.3, height: 0.045 },
      { brush: 'inflate', at: [0, -0.06, 0], radius: 0.3, height: 0.03 },
      { brush: 'grab', at: [0.24, 0, 0.24], by: [0.035, 0, 0.035], radius: 0.12 },
      { brush: 'draw', at: [0.25, 0, 0], radius: 0.17, height: -0.025 },
      { brush: 'draw', at: [0, 0, 0.25], radius: 0.17, height: -0.025 },
      { brush: 'draw', at: [0, 0.105, 0], radius: 0.09, height: -0.035, falloff: 'cone' },
    ] }) // prettier-ignore
    expect(said).toMatch(/it holds [\d.]+ % more/)
    const soft = await cushion.body()
    sound(soft)
    for (const axis of [0, 2]) expect(lone(soft, axis)).toBe(0)
  }, 60_000)

  it('has strokes of one call after the other be one change, whose last ones can be taken back or done anew', async () => {
    const { sculpt, objectOf, body } = desk(BALL)
    const up = { brush: 'draw', at: [0, 0.5, 0], radius: 0.2 }
    expect(await sculpt({ object: 'Ball', strokes: [up] })).toMatch(/draw moved the surface by 0\.06 m at most, from \[0, 0\.\d+, 0\]/)
    await sculpt({ object: 'Ball', strokes: [{ ...up, at: [0.5, 0, 0] }, { ...up, at: [-0.5, 0, 0] }] })
    expect(objectOf().modifiers).toHaveLength(2)
    expect(objectOf().modifiers[1].strokes).toHaveLength(3)
    expect(await sculpt({ object: 'Ball', back: 2, strokes: [{ ...up, at: [0, 0, 0.5] }] })).toContain('The last 2 strokes are taken back.')
    expect(objectOf().modifiers[1].strokes.map(({ at }) => at)).toEqual([[0, 0.5, 0], [0, 0, 0.5]])
    await sculpt({ object: 'Ball', back: 2 })
    expect(objectOf().modifiers).toEqual(BALL.modifiers.map((change) => expect.objectContaining(change)))
    expect(volume(await body())).toBeCloseTo((4 / 3) * Math.PI * 0.125, 1)
    await expect(sculpt({ object: 'Ball', back: 1 })).rejects.toThrow('no stroke')
  })

  it('takes places as they are in the scene, and as the body has them', async () => {
    const turned = { ...BALL, position: [2, 1, 0], rotation: [0, 0, 90], scale: 2 }
    const [scene, body] = [desk(turned), desk(turned)]
    // Up in the scene is the body's own +x, and one metre there is half of one of the body.
    await scene.sculpt({ object: 'Ball', strokes: [{ brush: 'draw', at: [2, 2, 0], radius: 0.4 }] })
    await body.sculpt({ object: 'Ball', places: 'body', strokes: [{ brush: 'draw', at: [0.5, 0, 0], radius: 0.2 }] })
    expect(scene.objectOf().modifiers[1].strokes[0].radius).toBeCloseTo(0.2, 9)
    scene.objectOf().modifiers[1].strokes[0].at.forEach((n, k) => expect(n).toBeCloseTo([0.5, 0, 0][k], 6))
    expect(boxOf((await body.body()).points).max[0]).toBeCloseTo(0.56, 2)
  })

  it('does nothing when a stroke misses or the mesh is too coarse, and says what would do', async () => {
    const { sculpt, objectOf } = desk({ name: 'Block', shape: 'box', size: [1, 1, 1], position: [0, 0.5, 0] })
    const press = { brush: 'draw', at: [0, 1, 0], radius: 0.2 }
    await expect(sculpt({ object: 'Block', strokes: [press] })).rejects.toThrow(/Nothing was done: the mesh of Block is too coarse for stroke 1, draw: its edges there are 1 m long, for a radius of 0\.2 m, and it needs them at about 0\.05 m\. Say remesh true: that first gives it an even mesh, of about 2400 faces/)
    await expect(sculpt({ object: 'Block', strokes: [{ ...press, detail: 0.03 }, { ...press, at: [0, 1.5, 0], detail: 0.03 }] })).rejects.toThrow(/Nothing was done. Stroke 2, draw: it touches nothing: \[0, 1\.5, 0\] is 0\.44\d* m from the surface, which is nearest at \[-?[\d.]+, 1\.06, -?[\d.]+\]/)
    expect(objectOf().modifiers).toBeUndefined()
    // What a stroke has made finer is fine enough for the next.
    await sculpt({ object: 'Block', strokes: [{ ...press, detail: 0.03 }, { ...press, radius: 0.1, strength: -1 }] })
    expect(objectOf().modifiers).toHaveLength(1)
    await sculpt({ object: 'Block', back: 2, remesh: true, strokes: [press] })
    expect(objectOf().modifiers.map(({ kind }) => kind)).toEqual(['remesh', 'sculpt'])
  })

  it('changes and drops strokes of its last change by their numbers, and says what those do now', async () => {
    const { sculpt, objectOf, body } = desk({ ...BALL, position: [1, 0, 0] })
    const strokes = [[0, 0, 0.5], [0, 0.5, 0], [0.5, 0, 0]].map(([x, y, z], i) => ({ brush: 'draw', at: [x + 1, y, z], radius: 0.2, height: 0.05 + i / 100 }))
    await sculpt({ object: 'Ball', strokes })
    expect(await sculpt({ object: 'Ball', change: [{ at: 2, set: { height: -0.1, at: [1, 0.52, 0] } }] })).toMatch(/^2\. draw moved the surface by 0\.1 m at most.*\nBall has 3 strokes/m)
    const now = () => objectOf().modifiers[1].strokes
    expect(now().map(({ height }) => height)).toEqual([0.05, -0.1, 0.07])
    expect(now()[1].at).toEqual([0, 0.52, 0])
    // It is the same body as if it had been said so at once.
    const again = desk({ ...BALL, position: [1, 0, 0] })
    await again.sculpt({ object: 'Ball', strokes: [strokes[0], { ...strokes[1], height: -0.1, at: [1, 0.52, 0] }, strokes[2]] })
    expect((await body()).points).toEqual((await again.body()).points)
    expect(await sculpt({ object: 'Ball', drop: [1], change: [{ at: 3, set: { height: null } }], strokes: [{ brush: 'smooth', at: [1, 0, 0.5], radius: 0.2 }] })).toMatch(/Stroke 1 is gone.*\n2\. draw.*\n3\. smooth/)
    expect(now().map(({ brush, height }) => [brush, height])).toEqual([['draw', -0.1], ['draw', undefined], ['smooth', undefined]])
    await expect(sculpt({ object: 'Ball', change: [{ at: 4, set: { height: 1 } }] })).rejects.toThrow('There is no stroke 4 to change: the last change of Ball has 3 strokes')
    await expect(sculpt({ object: 'Ball', change: [{ at: 1, set: { depth: 1 } }] })).rejects.toThrow('Stroke 1: it takes brush, at')
  })

  it('makes a mesh finer under a stroke that it is a little too coarse for, and takes a place near the surface to it', async () => {
    const { sculpt, objectOf } = desk(BALL)
    const said = await sculpt({ object: 'Ball', strokes: [{ brush: 'draw', at: [0, 0, 0.5], radius: 0.09 }, { brush: 'draw', at: [0, 0.5, 0], radius: 0.09, detail: 0 }, { brush: 'draw', at: [0.65, 0, 0], radius: 0.1 }] })
    expect(said).toMatch(/The mesh was a little coarse for strokes 1, 3, so it is made finer there: detail 0\.018, 0\.02 m\./)
    expect(said).toMatch(/\[0\.65, 0, 0\] of stroke 3, draw, is 0\.15\d* m off the surface, further than its radius: it is taken to the nearest place, \[0\.5, 0, 0\]/)
    expect(objectOf().modifiers[1].strokes.map(({ detail }) => detail)).toEqual([0.018, 0, 0.02])
    expect(objectOf().modifiers[1].strokes[2].at[0]).toBeCloseTo(0.5, 2)
    // Of a path that leaves the body it says so.
    expect(await sculpt({ object: 'Ball', strokes: [{ brush: 'draw', path: [[0, -0.5, 0], [0.2, -0.45, 0], [2, 0, 0]], radius: 0.15 }] })).toContain('does nothing at 1 place of its path, which is too far off the surface: [2, 0, 0]')
  })

  it('sculpts a form of the body, and leaves the body as it is', async () => {
    const { sculpt, objectOf, body } = desk({ ...BALL, forms: { dent: { value: 0 } } })
    const before = await body()
    expect(await sculpt({ object: 'Ball', form: 'smile', strokes: [{ brush: 'draw', at: [0, 0, 0.5], radius: 0.2 }] })).toContain('The form smile has 1 stroke')
    expect(objectOf().forms.smile.modifiers[0].strokes).toHaveLength(1)
    expect(objectOf().modifiers).toHaveLength(1)
    expect((await body()).points).toEqual(before.points)
    await expect(sculpt({ object: 'Ball', form: 'smile', strokes: [{ brush: 'draw', at: [0, 0, 0.5], radius: 0.2, detail: 0.01 }] })).rejects.toThrow('A form only moves')
  })

  it('says of a stroke whose mirror finds nothing that it was done on its own side alone', async () => {
    const aside = { ...BALL, modifiers: [...BALL.modifiers, { kind: 'bend', angle: 150, along: 'x', to: 'y' }] } // its right half lies over the left one
    const { sculpt } = desk(aside)
    const draw = (x, z, more) => ({ brush: 'draw', at: [x, 0, z], radius: 0.1, mirror: ['x'], ...more })
    expect(await sculpt({ object: 'Ball', strokes: [draw(-0.46, 0.19)] })).toContain('Stroke 1, draw, finds nothing of Ball in its mirror, and was done without that')
    expect(await sculpt({ object: 'Ball', strokes: [draw(-0.46, 0.19, { mirror: ['x', 'z'] })] })).toContain('Stroke 2 (number 1 of these), draw, finds nothing of Ball on 2 sides of its mirror')
    expect(await sculpt({ object: 'Ball', strokes: [draw(-0.05, 0.5)] })).not.toContain('finds nothing')
  })

  it('says what it cannot sculpt', async () => {
    const { sculpt } = desk({ name: 'Set', children: [{ name: 'Ball', shape: 'sphere' }] })
    await expect(sculpt({ object: 'Set', strokes: [{ brush: 'draw', at: [0, 0, 0], radius: 1 }] })).rejects.toThrow('Set is a group, which has no surface of its own. Name one of the bodies in it: Ball')
    await expect(sculpt({ object: 'Ball' })).rejects.toThrow('Say strokes')
    await expect(sculpt({ object: 'Ball', strokes: [{ brush: 'shovel', at: [0, 0, 0], radius: 1 }] })).rejects.toThrow('Stroke 1')
  })
})
