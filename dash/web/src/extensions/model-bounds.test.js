// @vitest-environment node
// Where a body of an unusual kind once made something run away, take for ever or lose what it had: a stroke on two sides that are
// not the same, parts that only touch, tiny faces beside large ones, more pictures than are kept, and a hundred thousand loose leaves.
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { filled } from '../../../extensions/model/doc/fields.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { finish, pack } from '../../../extensions/model/geo/body.js'
import { begin, dab, start, stroke } from '../../../extensions/model/geo/brush.js'
import { Bench } from '../../../extensions/model/geo/bench.js'
import { Builder } from '../../../extensions/model/geo/build.js'
import { CHANGES, step } from '../../../extensions/model/geo/change.js'
import { largeOf } from '../../../extensions/model/geo/large.js'
import { Heights, fitted, reliefOf } from '../../../extensions/model/geo/picture.js'
import { mostOf } from '../../../extensions/model/geo/pieces.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { Tree } from '../../../extensions/model/geo/tree.js'
import { Live } from '../../../extensions/model/view/live.js'
import { letter, picture, pngOf } from './model-picture-kit.js'

vi.setConfig({ testTimeout: 60_000 }) // a machine may be slow or busy

const make = (kind, fields = {}) => shaped(kind, filled(SHAPES[kind].fields, fields))
const then = (of, ...list) => list.reduce((body, [kind, fields]) => step(body, { kind, ...filled(CHANGES[kind].fields, fields) }), of)
const facesAfter = (of, ...list) => {
  const state = begin(of)
  for (const said of list) stroke(state, said, { most: 300_000 })
  return state.whole
}

describe('a mirrored stroke', () => {
  it('ends on a body whose two sides are not the same, and makes as many faces as one that is not mirrored makes on each', () => {
    const ball = then(make('sphere'), ['remesh', { faces: 5000 }])
    const bump = { brush: 'draw', at: [0.0696, -0.4533, 0.2167], radius: 0.108 }
    const horn = { brush: 'snake', path: [[0.1292, -0.4566, 0.1589], [0.1809, -0.6391, 0.2225], [0.2325, -0.7215, 0.286]], radius: [0.1, 0.06, 0.04] }
    const over = { ...horn, path: horn.path.map(([x, y, z]) => [-x, y, z]) }
    expect(facesAfter(ball, bump, { ...horn, mirror: ['x'] })).toBeLessThan(facesAfter(ball, bump, horn, over) * 1.2)
  })

  it('makes of two parts that only touch what it makes of one body of that form', () => {
    const box = then(make('box'), ['remesh', { faces: 600 }])
    const by = (n) => box.points.map((one, i) => one + (i % 3 ? 0 : n))
    const wide = mostOf(box.points, (n) => n)
    const two = { ...box, points: [...by(-wide), ...by(wide)], faces: [...box.faces, ...box.faces.map((face) => face.map((i) => i + box.points.length / 3))], uvs: null, looks: null, tags: null }
    const one = then(make('box', { size: [2, 1, 1] }), ['remesh', { faces: 1000 }])
    const horn = { brush: 'snake', radius: 0.26, detail: 0.0315, mirror: ['x', 'y', 'z'], path: [[0.19, -0.5295, 0.5], [0.2467, -0.6884, 0.85], [0.2657, -0.7413, 1.1]] }
    expect(facesAfter(two, horn)).toBeLessThan(facesAfter(one, horn) * 1.5)
  })

  it('is drawn as it is also where a point only went along as the pair of another', async () => {
    const state = begin(make('box'))
    const live = new Live(state, { mesh: finish(state.of) })
    live.follow({ points: live.soften(), faces: null })
    // Near an edge of a plain box, whose two halves are cut into other faces.
    const own = start(state, { brush: 'stamp', file: 'letter.png', radius: 0.192, height: 0.02, mirror: ['x'] }, { pictures: { 'letter.png': await picture(letter) } })
    live.follow(dab(own, [0.1373, -0.4871, 0.5]))
    live.done(own)
    const known = new Set(own.list)
    expect(own.stirred.filter((i) => !known.has(i)).length).toBeGreaterThan(0)
    let off = 0
    for (let c = 0; c < live.at.length; c++) if (live.at[c] >= 0) for (let k = 0; k < 3; k++) off = Math.max(off, Math.abs(live.lists.position[live.at[c] * 3 + k] - state.points[state.corners[c] * 3 + k]))
    expect(off).toBeLessThan(1e-6)
  })
})

describe('the large form of a body', () => {
  // How far the edges of a box of 1 m go in, as a part of the size of what is smoothed out.
  const roundness = (of, size) => {
    const state = begin(of)
    const { at } = largeOf(state, size)
    const low = [0, 1].map((k) => mostOf(Array.from({ length: state.count }, (_, i) => -state.ground[i * 3 + k]), (n) => n + 10) - 10)
    const ins = []
    for (let i = 0; i < state.count; i++) {
      const [x, y] = [0, 1].map((k) => state.ground[i * 3 + k] + low[k])
      if (x < 0.999 || y < 0.999 || Math.abs(state.ground[i * 3 + 2]) > 0.3) continue
      ins.push((1 - at[i * 3] - low[0] + (1 - at[i * 3 + 1] - low[1])) / Math.SQRT2 / size)
    }
    return ins.reduce((sum, n) => sum + n, 0) / ins.length
  }

  it('is the same where a few of its faces are tiny, and takes no longer to find', () => {
    const even = roundness(then(make('box'), ['finer', { edge: 0.01 }]), 0.04)
    const uneven = then(make('box', { bevel: 0.0001, bevelSteps: 3 }), ['finer', { edge: 0.02 }])
    const from = performance.now()
    expect(roundness(uneven, 0.04)).toBeGreaterThan(even * 0.6)
    const once = performance.now() - from
    // It once took a thousand rounds over all of its points, for the sake of the few in its corners: 300 times as long.
    expect(once).toBeLessThan(3000)
  })
})

describe('pictures that a body is made with', () => {
  it('may be more than are kept: the body is made once, with all of them', async () => {
    const names = ['one', 'two', 'three', 'four', 'five'].map((name) => `textures/${name}.png`)
    const read = []
    const heights = new Heights(async (path) => (read.push(path), pngOf(64, 64, letter)), () => {}, 64 * 64 * 4 * 2.5)
    const strokes = names.map((file, n) => ({ brush: 'stamp', file, at: [Math.sin(n), 0, Math.cos(n)].map((one) => one * 0.5), radius: 0.08, height: 0.02 }))
    const { scene } = readScene(JSON.stringify({ forge_model: 1, objects: [{ name: 'Ball', shape: 'sphere', radius: 0.5, modifiers: [{ kind: 'remesh', edge: 0.03 }, { kind: 'sculpt', strokes }] }] }))
    const builder = new Builder({ pictures: heights })
    await builder.ready(scene)
    const { mesh, error, notes } = builder.of(scene.objects[0], scene)
    expect([error, notes ?? []]).toEqual([undefined, []])
    expect(mesh.positions.length).toBeGreaterThan(1000)
    expect(heights.known.size).toBeLessThan(names.length)
    const many = read.length
    // Asked again it is there, and nothing is read for it.
    await builder.ready(scene)
    expect(read).toHaveLength(many)
  })

  it('are kept by the bytes that they have, with what was reckoned of them, and those that are needed now all stay', () => {
    const one = (n) => [`${n}`, { key: `${n}`, width: 16, height: 16, data: new Float32Array(256) }]
    const all = new Map([1, 2, 3, 4].map(one))
    fitted(all, 1024 * 4, new Set())
    expect([...all.keys()]).toEqual(['1', '2', '3', '4'])
    reliefOf(all.get('4'), { ground: 0 })
    fitted(all, 1024 * 4, new Set(['1']))
    expect([...all.keys()]).toEqual(['1', '4'])
    fitted(all, 0, new Set(['4']))
    expect([...all.keys()]).toEqual(['4'])
  })
})

describe('a body that takes too long', () => {
  const MINUTES = 60_000
  const box = (edge) => ({ name: 'Box', shape: 'box', modifiers: [{ kind: 'remesh', edge }] })
  const sceneFor = (object) => readScene(JSON.stringify({ forge_model: 1, objects: [object] })).scene

  it('is given up before the time of a tool is over, whichever tool asks for it, and says which body it is', async () => {
    vi.useFakeTimers()
    try {
      const builder = new Builder({ make: (name, order) => new Bench(() => ({ postMessage() {}, terminate() {} })).make(name, order) })
      const scene = sceneFor(box(0.1))
      builder.ready(scene)
      // The guide and the list of models open none.
      const { models: _, guide: _g, ...tools } = JSON.parse(readFileSync(new URL('../../../extensions/model/forge-extension.json', import.meta.url), 'utf8')).tools
      const shortest = Math.min(...Object.values(tools).map(({ timeout = 120 }) => timeout))
      await vi.advanceTimersByTimeAsync((shortest - 30) * 1000)
      expect(builder.of(scene.objects[0], scene).error).toBe('Box: what is done to it takes too long: have it work on fewer faces')
    } finally {
      vi.useRealTimers()
    }
  })

  it('is tried once more when somebody asks for it again, unless an object has it', async () => {
    vi.useFakeTimers()
    try {
      let isBusy = true
      const ball = finish(make('sphere'))
      const make_ = vi.fn((name, order) => new Bench(() => ({ postMessage() {}, terminate() {} })).make(name, order))
      const builder = new Builder({ make: (name, order) => (isBusy && order.changes[0].edge < 0.05 ? make_(name, order) : Promise.resolve({ mesh: ball, packed: pack(make('sphere')), box: { min: [0, 0, 0], max: [1, 1, 1] } })) })
      const [was, next] = [sceneFor(box(0.1)), sceneFor(box(0.01))]
      const has = async (scene) => {
        const ready = builder.ready(scene)
        await vi.advanceTimersByTimeAsync(5 * MINUTES)
        await ready
        return builder.of(scene.objects[0], scene).error ?? 'there'
      }
      expect(await has(was)).toBe('there')
      expect(await has(next)).toContain('takes too long')
      // The object has it: each picture of it would take minutes else.
      builder.again()
      expect(await has(next)).toContain('takes too long')
      expect(make_).toHaveBeenCalledTimes(1)
      // It was only tried: the computer was busy.
      expect(await has(was)).toBe('there')
      builder.again()
      isBusy = false
      expect(await has(next)).toBe('there')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('very many', () => {
  it('triangles all lie in the tree that finds what is near, and too many for it are an error', () => {
    // A sheet of 2 by 1,050,625 squares: more triangles than have room in it beside places of ten bits each way.
    const [across, along] = [2, 1_050_625]
    const points = new Float32Array((across + 1) * (along + 1) * 3)
    const index = new Uint32Array(across * along * 6)
    for (let j = 0, i = 0; j <= along; j++) for (let k = 0; k <= across; k++, i += 3) points.set([k, 0, j / 1000], i)
    for (let j = 0, n = 0; j < along; j++) for (let k = 0; k < across; k++, n += 6) {
      const i = j * (across + 1) + k
      index.set([i, i + across + 1, i + 1, i + 1, i + across + 1, i + across + 2], n)
    }
    const tree = new Tree(points, index)
    const seen = new Uint8Array(index.length / 3)
    for (const t of tree.order) seen[t] = 1
    expect(seen.length).toBeGreaterThan(2 ** 22)
    expect(seen.includes(0)).toBe(false)
    expect(() => new Tree(points, { length: 2 ** 27 })).toThrow('too many')
  })

  it('loose leaves of one face each stay leaves in a light version: as many of them as there is room for', () => {
    const many = 20_000
    let seed = 7
    const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const points = []
    for (let n = 0; n < many; n++) {
      const [x, y, z] = [chance(), chance(), chance()]
      for (const [a, b, c] of [[0, 0, 0], [0.01, 0, 0.002], [0.004, 0.012, 0]]) points.push(x + a * (1 + chance()), y + b, z + c)
    }
    const leaves = { points, faces: Array.from({ length: many }, (_, n) => [n * 3, n * 3 + 1, n * 3 + 2]), uvs: null }
    const others = { 'tree by itself': [{ key: 'leaves', packed: pack(leaves), matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }] }
    const { faces } = CHANGES.lighter.make(null, { kind: 'lighter', over: 'tree', triangles: 5000, how: null }, { others })
    expect(faces.length).toBeGreaterThan(4500)
    expect(faces.length).toBeLessThanOrEqual(5000)
  })

  it('pieces are measured without asking for all of them at once', () => {
    const pieces = Array.from({ length: 200_000 }, (_, n) => ({ long: n % 1000 }))
    expect(mostOf(pieces, ({ long }) => long)).toBe(999)
    expect(mostOf([], ({ long }) => long)).toBe(0)
  })
})
