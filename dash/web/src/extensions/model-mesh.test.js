// What the mesh tools of Model stand on: faces and points that keep what they say through every cut, choices that find
// them again, bodies that are made beside the page, and names that go along.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { change, rename, renameLook, usersOf } from '../../../extensions/model/doc/edit.js'
import { write } from '../../../extensions/model/doc/format.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { closed, cut, finish, pack, refine, slice, some, subdivide, together, unpack } from '../../../extensions/model/geo/body.js'
import { CHANGES, step } from '../../../extensions/model/geo/change.js'
import { Maker, isHeavy } from '../../../extensions/model/geo/make.js'
import { loopOf, netOf, ringOf } from '../../../extensions/model/geo/net.js'
import { edgesOf, facesOf, fresh, pointsOf, readChoice } from '../../../extensions/model/geo/select.js'
import { shaped } from '../../../extensions/model/geo/shapes.js'
import { filled } from '../../../extensions/model/doc/fields.js'
import { SHAPES } from '../../../extensions/model/geo/shapes.js'
import { Space } from '../../../extensions/model/ai/place.js'
import { frameOf, intoBody } from '../../../extensions/model/ai/within.js'
import { one, project, sceneOf, serve, worker } from './model-kit.js'

afterEach(() => vi.unstubAllGlobals())

const make = (kind, fields = {}) => shaped(kind, filled(SHAPES[kind].fields, fields))
const box = () => make('box', { size: [2, 2, 2] })
const top = (of) => facesOf(of, { facing: 'up', within: 10 })
const said = (kind, fields) => ({ kind, ...filled(CHANGES[kind].fields, fields) })

describe('what faces and points say', () => {
  const dressed = () => {
    const of = box()
    const [up] = top(of)
    return { ...of, looks: of.faces.map((_, f) => (f === up ? 'red' : null)), tags: of.faces.map((_, f) => (f === up ? ['lid'] : null)), marks: { high: Array.from({ length: of.points.length / 3 }, (_, i) => (of.points[i * 3 + 1] > 0 ? 1 : 0)) } }
  }
  const area = (of, faces) => finish(some(of, (f) => faces.includes(f))).index.length

  it.each([
    ['cut in triangles', cut],
    ['sliced', (of) => slice(of, 0, [-0.5, 0.5])],
    ['made finer', (of) => refine(of, 0.5)],
    ['subdivided', subdivide],
    ['packed and unpacked', (of) => unpack(structuredClone(pack(of)))],
  ])('goes along when it is %s', (_, work) => {
    const out = work(dressed())
    expect(closed(out)).toBe(true)
    expect(out.looks).toHaveLength(out.faces.length)
    expect(out.tags).toHaveLength(out.faces.length)
    expect(out.marks.high).toHaveLength(out.points.length / 3)
    const lid = facesOf(out, { tag: 'lid' })
    expect(lid.length).toBeGreaterThan(0)
    expect(lid).toEqual(facesOf(out, { material: 'red' }))
    for (const f of lid) for (const i of out.faces[f]) expect(out.points[i * 3 + 1]).toBeGreaterThan(0.4)
    expect(area(out, lid)).toBeGreaterThan(0)
  })

  it('has a point between two others hold as much of a mark as lies between theirs', () => {
    const out = slice(dressed(), 1, [0.5])
    const at = out.marks.high.map((n, i) => [out.points[i * 3 + 1], n]).filter(([y]) => Math.abs(y - 0.5) < 1e-9)
    expect(at).toHaveLength(4)
    for (const [, n] of at) expect(n).toBeCloseTo(0.75)
  })

  it('makes a run of triangles of each material, and says which point each corner came from', () => {
    const of = dressed()
    const mesh = finish(of)
    expect(mesh.runs.map((run) => [run.material, run.count])).toEqual(expect.arrayContaining([['red', 6], [null, 30]]))
    expect(mesh.runs.reduce((sum, run) => sum + run.count, 0)).toBe(mesh.index.length)
    mesh.from.forEach((p, i) => expect(Array.from(mesh.positions.slice(i * 3, i * 3 + 3))).toEqual(of.points.slice(p * 3, p * 3 + 3)))
  })

  it('stays with two bodies that become one', () => {
    const out = together([dressed(), box()])
    expect(out.looks.filter((one) => one === 'red')).toHaveLength(1)
    expect(out.looks).toHaveLength(12)
    expect(out.marks.high).toHaveLength(16)
  })
})

describe('a choice', () => {
  const grid = () => slice(slice(box(), 0, [-0.5, 0, 0.5]), 2, [-0.5, 0, 0.5])

  it('finds faces by where they look, where they lie and what they are called', () => {
    const of = grid()
    expect(facesOf(of, { facing: 'up' })).toHaveLength(16)
    expect(facesOf(of, { facing: 'up', box: [[0, 0, 0], [2, 2, 2]] })).toHaveLength(4)
    expect(facesOf(of, { near: [0.2, 1.1, 0.2] })).toHaveLength(1)
    expect(facesOf(of, { facing: 'up', near: [0, 1, 0], radius: 0.1 })).toHaveLength(4)
    expect(facesOf(of, { facing: 'up', not: { near: [0, 1, 0], radius: 0.1 } })).toHaveLength(12)
    expect(facesOf(of, { facing: 'up', near: [0.2, 1, 0.2], grow: 1 })).toHaveLength(9)
    expect(facesOf(of, { any: [{ facing: 'up' }, { facing: 'down' }] })).toHaveLength(32)
    expect(facesOf(of, { part: [0, 1, 0] })).toHaveLength(of.faces.length)
  })

  it('finds loops, rings, edges and rims', () => {
    const of = grid()
    const net = netOf(of)
    expect(edgesOf(of, { sharp: 30 })).toHaveLength(4 * 8 + 4)
    expect(edgesOf(of, { rim: true })).toHaveLength(0)
    expect(edgesOf(some(of, (f) => net.looks[f][1] < 0.5), { rim: true })).toHaveLength(16)
    const [e] = edgesOf(of, { near: [0, 1, 0.25] })
    expect(loopOf(of, e).every((n) => net.edges[n].faces.length === 2)).toBe(true)
    expect(ringOf(of, e).faces).toHaveLength(10) // four above and below, and one at each side
    expect(facesOf(of, { ring: [0, 1, 0.25] })).toHaveLength(10)
  })

  it('fades out softly over the surface', () => {
    const of = refine(box(), 0.2)
    const by = pointsOf(of, { near: [0, 1, 0], radius: 0.3, soft: 0.6 })
    const at = (low, high) => Array.from(by).filter((_, i) => { const far = Math.hypot(of.points[i * 3], of.points[i * 3 + 1] - 1, of.points[i * 3 + 2]); return far >= low && far < high })
    expect(Math.min(...at(0, 0.3))).toBe(1)
    expect(Math.max(...at(1.1, 9))).toBe(0)
    expect(at(0.4, 0.8).some((n) => n > 0 && n < 1)).toBe(true)
  })

  it('says what it takes when it is told something else', () => {
    expect(readChoice('horn')).toEqual({ tag: 'horn' })
    expect(readChoice('all')).toEqual({ all: true })
    expect(() => readChoice({ facing: 'sideways' })).toThrow(/facing is up|facing is right/)
    expect(() => readChoice({ looks: 'up' })).toThrow(/and not looks/)
    expect(() => readChoice({ radius: 1 })).toThrow(/near beside its radius/)
    expect(() => readChoice({})).toThrow(/says something/)
  })

  it('calls new what the last change made, and nothing older', () => {
    CHANGES.testing = { fields: {}, make: (of, { f }) => fresh(of, [f]) }
    try {
      const once = step(box(), { kind: 'testing', f: 0 })
      expect(facesOf(once, 'new' && { tag: 'new' })).toEqual([0])
      const named = step(once, said('tag', { select: { tag: 'new' }, name: 'horn' }))
      const twice = step(named, { kind: 'testing', f: 3 })
      expect(facesOf(twice, { tag: 'new' })).toEqual([3])
      expect(facesOf(twice, { tag: 'horn' })).toEqual([0])
    } finally {
      delete CHANGES.testing
    }
  })
})

describe('a body that is made beside the page', () => {
  const heavy = (work) => async () => {
    CHANGES.lift = { label: 'Lift', group: 'mesh', heavy: true, fields: { by: { kind: 'offset', of: 0 }, over: { kind: 'object', of: null } }, make: (of, { by, over }, { others }) => ((CHANGES.lift.done += 1), { ...of, points: of.points.map((n, i) => (i % 3 === 1 ? n + by + (over ? others[over][0].matrix[13] : 0) : n)) }), done: 0 }
    try {
      await work()
    } finally {
      delete CHANGES.lift
    }
  }

  it('does only what is new of a long list of changes', heavy(() => {
    const maker = new Maker()
    const order = (many) => ({ key: 'box', shape: 'box', fields: filled(SHAPES.box.fields, {}), changes: Array.from({ length: many }, () => ({ kind: 'lift', by: 0.1, over: null })) })
    expect(maker.make(order(5)).box.max[1]).toBeCloseTo(1)
    expect(CHANGES.lift.done).toBe(5)
    expect(maker.make(order(6)).box.max[1]).toBeCloseTo(1.1)
    expect(CHANGES.lift.done).toBe(6)
    maker.make(order(5))
    expect(CHANGES.lift.done).toBe(6)
  }))

  it('stands where it stood, however its foot is changed', heavy(async () => {
    expect(isHeavy({ modifiers: [{ kind: 'lift' }] })).toBe(true)
    const { made } = await one({ name: 'A', shape: 'box', origin: 'bottom', modifiers: [{ kind: 'lift', by: -0.25 }] })
    expect(made.error).toBeUndefined()
    expect(made.box.min[1]).toBeCloseTo(-0.25)
    expect(made.shift[1]).toBeCloseTo(0.5)
  }))

  it('can be a join, and knows where another body is', heavy(async () => {
    const { made } = await one(
      { name: 'Both', join: 'union', modifiers: [{ kind: 'lift', by: 0, over: 'Far' }], children: [{ name: 'A', shape: 'box' }, { name: 'B', shape: 'box', position: [0.5, 0, 0] }] },
    ).catch((error) => ({ made: { error: error.message } }))
    expect(made.error).toMatch(/no object called Far/)
    const { builder, scene } = await one({ name: 'All', children: [{ name: 'Far', shape: 'box', position: [0, 3, 0] }, { name: 'Both', join: 'union', position: [0, 1, 0], modifiers: [{ kind: 'lift', by: 0, over: 'Far' }], children: [{ name: 'A', shape: 'box' }, { name: 'B', shape: 'box', position: [0.5, 0, 0] }] }] })
    const both = builder.of(scene.objects[0].children[1], scene)
    expect(both.error).toBeUndefined()
    expect(both.box.max[1]).toBeCloseTo(0.5 + 2)
  }))

  it('says that two bodies cannot be made by one another', heavy(async () => {
    const { builder, scene } = await one({ name: 'All', children: [{ name: 'A', shape: 'box', modifiers: [{ kind: 'lift', over: 'B' }] }, { name: 'B', shape: 'box', modifiers: [{ kind: 'lift', over: 'A' }] }] })
    expect(builder.of(scene.objects[0].children[0], scene).error).toMatch(/made of it|no object|cannot/)
  }))
})

describe('a form', () => {
  it('is how far each corner goes, with the same corners', async () => {
    const { made } = await one({ name: 'A', shape: 'box', bevel: 0.1, forms: { thin: { modifiers: [{ kind: 'taper', to: 0.2 }] } } })
    expect(made.error).toBeUndefined()
    const { positions } = made.forms.thin
    expect(positions).toHaveLength(made.mesh.positions.length)
    made.mesh.positions.forEach((n, i) => i % 3 === 0 && made.mesh.positions[i + 1] > 0.45 && expect(Math.abs(n + positions[i])).toBeLessThan(0.16))
  })

  it('may not make another mesh', async () => {
    const { made } = await one({ name: 'A', shape: 'box', forms: { soft: { modifiers: [{ kind: 'subdivide' }] } } })
    expect(made.error).toMatch(/a form only moves its points/)
  })

  it('moves in a clip by a number', () => {
    const scene = sceneOf([{ name: 'A', shape: 'box', forms: { thin: { value: 0.5, modifiers: [{ kind: 'taper' }] } } }], { clips: { breathe: { length: 1, tracks: { A: { 'form thin': [[0, 0], [1, 1, 'linear']] } } } } })
    expect(scene.clips.breathe.tracks.A['form thin']).toEqual([[0, 0], [1, 1, 'linear']])
    expect(readScene(write(scene)).scene).toEqual(scene)
  })
})

describe('names within an object', () => {
  const scene = () => sceneOf([{ name: 'A', shape: 'box', modifiers: [{ kind: 'dress', select: { facing: 'up' }, material: 'gold' }] }, { name: 'B', shape: 'box' }])

  it('go along when a material gets another name, and bring a ready one in', () => {
    expect(Object.keys(scene().materials)).toEqual(['gold'])
    expect(usersOf(scene(), 'gold')).toEqual(['A'])
    expect(renameLook(scene(), 'gold', 'Shiny').objects[0].modifiers[0].material).toBe('Shiny')
    expect(Object.keys(change(scene(), 'B', { modifiers: [{ kind: 'dress', select: 'all', material: 'brass' }] }).materials)).toEqual(['gold', 'brass'])
  })

  it('go along when an object gets another one', () => {
    CHANGES.onto = { label: 'Onto', group: 'mesh', heavy: true, fields: { over: { kind: 'object', of: null } }, make: (of) => of }
    try {
      const next = rename(sceneOf([{ name: 'A', shape: 'box', modifiers: [{ kind: 'onto', over: 'B' }] }, { name: 'B', shape: 'box' }]), 'B', 'Ground')
      expect(next.objects[0].modifiers[0].over).toBe('Ground')
    } finally {
      delete CHANGES.onto
    }
  })

  it('are told when a change does not know a field', () => {
    expect(() => change(scene(), 'B', { modifiers: [{ kind: 'twist', degrees: 20 }] })).toThrow(/no degrees for twist: it has angle, along/)
    expect(() => change(scene(), 'B', { modifiers: [{ kind: 'tag', name: 'x' }] })).toThrow(/select for tag/)
  })
})

describe('places in the scene', () => {
  const at = async (object) => {
    const { scene, builder } = await one({ name: 'Group', position: [0, 1, 0], children: [{ name: 'A', shape: 'box', ...object }] })
    return frameOf(new Space(scene, builder), 'A')
  }

  it('are taken into a body and back, whatever it lies in and wherever its origin is', async () => {
    const frame = await at({ position: [2, 0, 0], rotation: [0, 90, 0], origin: 'bottom', scale: 2 })
    expect(frame.toScene([0, 0.5, 0])).toEqual([2, 3, 0]) // the middle of its top
    expect(frame.toBody([2, 3, 0])).toEqual([0, 0.5, 0])
    expect(frame.size).toBeCloseTo(2)
    const fields = { select: { kind: 'select' }, by: { kind: 'offset' }, about: { kind: 'point', place: true }, along: { kind: 'way' }, move: { kind: 'point' } }
    const said = intoBody(fields, { select: { near: [2, 3, 0], radius: 0.4 }, by: -0.2, about: [2, 1, 0], along: 'up', move: [0, 1, 0], other: 1 }, frame)
    expect(said).toMatchObject({ select: { near: [0, 0.5, 0], radius: 0.2 }, by: -0.1, about: [0, -0.5, 0], move: [0, 0.5, 0], other: 1 })
    expect(said.along[1]).toBeGreaterThan(0)
    expect(intoBody(fields, { select: { facing: 'right' } }, frame).select.facing[2]).toBeGreaterThan(0)
  })

  it('has a box only where the body stands straight', async () => {
    const choice = { box: [[1, 0, -1], [3, 4, 1]] }
    expect(intoBody({ select: { kind: 'select' } }, { select: choice }, await at({ rotation: [0, 180, 0] })).select.box).toEqual([[-3, -1, -1], [-1, 3, 1]])
    const turned = await at({ rotation: [0, 30, 0] })
    expect(() => intoBody({ select: { kind: 'select' } }, { select: choice }, turned)).toThrow(/this body is turned/)
  })
})

describe('a new change', () => {
  const lab = (object) => {
    const own = project({ 'models/it/scene.json': JSON.stringify(sceneOf([object])) })
    serve(own)
    const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: vi.fn(), shown: vi.fn() })
    return { ...own, call: (name, input) => tools[name]({ model: 'it', object: object.name, look: false, ...input }, { ...own.bridge, by: 'Claude Code' }) }
  }

  const SLAB = { name: 'Slab', shape: 'box', size: [1, 0.1, 1], modifiers: [{ kind: 'finer', edge: 0.06 }] }

  it('of a pattern makes only those faces fine that it lies on, and one in an old file all of them as before', async () => {
    const { call, scene } = lab(SLAB)
    await call('mesh', { ops: [{ kind: 'displace', pattern: 'soft', size: 0.06, height: 0.004, select: { near: [0.4, 0.05, 0.4], radius: 0.15 } }] })
    const now = scene('it').objects[0].modifiers[1]
    expect(now).toMatchObject({ within: true })
    const { within: _, ...old } = now
    const faces = async (change) => (await one({ ...SLAB, modifiers: [...SLAB.modifiers, change] })).made.mesh.index.length / 3
    expect(await faces(now)).toBeLessThan((await faces(old)) * 0.4)
  })

  it('that swells a body leaves its thin edges on it, and one in an old file goes as far as before', async () => {
    const blade = { name: 'Blade', shape: 'mesh', points: [[-0.1, 0, 0], [0.1, 0, 0], [0, 0.004, 0], [0, -0.004, 0], [-0.1, 0, 1], [0.1, 0, 1], [0, 0.004, 1], [0, -0.004, 1]], faces: [[0, 2, 1, 3], [4, 7, 5, 6], [0, 4, 6, 2], [2, 6, 5, 1], [1, 5, 7, 3], [3, 7, 4, 0]] }
    const { call, scene } = lab(blade)
    await call('mesh', { ops: [{ kind: 'move', select: 'all', out: 0.002 }] })
    const [change] = scene('it').objects[0].modifiers
    expect(change).toMatchObject({ limit: 2 })
    const wide = async ({ limit: _, ...rest }, more = {}) => (await one({ ...blade, modifiers: [{ ...rest, ...more }] })).made.box.max[0]
    expect(await wide(change, { limit: 2 })).toBeLessThan(0.1045)
    expect(await wide(change)).toBeGreaterThan(0.115)
  })
})
