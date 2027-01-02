// What a light body wears of its sculpt (paint/wearing.js): that what stands out of it comes through whole and with smooth
// outlines, and that a wall behind it does not. In numbers, on bodies of which it is known what has to come out.
import { describe, expect, it } from 'vitest'
import { find } from '../../../extensions/model/doc/scene.js'
import { bodyAlone } from '../../../extensions/model/geo/build.js'
import { cross, inverse, length, moved, sub } from '../../../extensions/model/geo/vec.js'
import { Ground } from '../../../extensions/model/paint/ground.js'
import { Tree } from '../../../extensions/model/paint/tree.js'
import { worn } from '../../../extensions/model/paint/wearing.js'
import { built, sceneOf } from './model-kit.js'

const GREY = [0.2, 0.2, 0.2]
const RED = [1, 0, 0]
const PLATE = { name: 'Plate', shape: 'box', size: [0.4, 0.02, 0.4], modifiers: [{ kind: 'unwrap' }] }
const look = (color) => ({ color, roughness: 0.5, metalness: 0, glow: [0, 0, 0], opacity: 1 })

// baked has `light` wear some bodies, those called Red… in red and all others in grey: { red, half, missed, unseen }: red is how
// many square metres of the body came out red, a spot that is half so by half. apart names some of the others. With over what lies that
// high up is red, and its is how large that is.
async function baked(body, others, { size = 512, reach = null, apart = [], over = null } = {}) {
  const light = { ...body, name: 'Light' }
  const scene = sceneOf([{ name: 'High', children: others }, light])
  const builder = await built(scene)
  const made = builder.of(find(scene, light.name).object, scene)
  const sources = bodyAlone(scene, builder, find(scene, 'High').object).filter((one) => one.made).map(({ object, matrix, made: { mesh, open } }) => {
    const back = inverse(matrix)
    const { positions, normals, uvs, index, runs, from } = mesh
    const [points, ways] = [new Float32Array(positions.length), new Float32Array(positions.length)]
    for (let i = 0; i < positions.length; i += 3) {
      points.set(moved(matrix, Array.from(positions.subarray(i, i + 3))), i)
      for (let k = 0; k < 3; k++) ways[i + k] = back[k * 4] * normals[i] + back[k * 4 + 1] * normals[i + 1] + back[k * 4 + 2] * normals[i + 2]
    }
    return { name: object.name, positions: points, normals: ways, uvs, index, from, open, runs, looks: runs.map(() => look(object.name.startsWith('Red') ? RED : GREY)) }
  })
  let its = 0
  if (over !== null) for (const one of sources) {
    const [high, low] = [[], []]
    for (let i = 0; i < one.index.length; i += 3) {
      const three = Array.from(one.index.subarray(i, i + 3))
      const [a, b, c] = three.map((n) => Array.from(one.positions.subarray(n * 3, n * 3 + 3)))
      const isHigh = [a, b, c].every(([, y]) => y > over)
      if (isHigh) its += length(cross(sub(b, a), sub(c, a))) / 2
      ;(isHigh ? high : low).push(...three)
    }
    Object.assign(one, { index: Uint32Array.from([...high, ...low]), runs: [{ start: 0, count: high.length }, { start: high.length, count: low.length }], looks: [look(RED), look(GREY)] })
  } // prettier-ignore
  const boxes = apart.map((name) => [Math.min, Math.max].flatMap((of) => [0, 1, 2].map((k) => of(...sources.find((one) => one.name === name).positions.filter((_, i) => i % 3 === k)))))
  const { maps, missed, unseen, fresh } = worn({ mesh: made.mesh, shift: made.shift, size, sources, reach, occlusion: 0, apart: boxes })
  if (fresh) throw new Error('its places will not do')
  // How much of a red spot is red goes by light, and only those spots count that the body covers.
  const spots = new Ground({ mesh: made.mesh, shift: made.shift, wanted: made.mesh.runs.map(() => true) }).spots(size)
  const lit = (n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
  const part = Array.from(spots.cell, (c, n) => (maps.colour && !spots.isBeyond(n) ? (lit(maps.colour[c * 4] / 255) - lit(0.2)) / (1 - lit(0.2)) : 0))
  const spot = spots.px ** 2
  return { missed, unseen, its, red: part.reduce((sum, n) => sum + n, 0) * spot, half: part.filter((n) => n > 0.1 && n < 0.9).length }
}
const bolt = (more = {}) => ({ name: 'Red bolt', shape: 'cylinder', radius: 0.02, height: 0.02, sides: 6, position: [0.05, 0.018, 0.03], ...more })
const HEXAGON = (3 * Math.sqrt(3)) / 2 * 0.02 ** 2

describe('a ray', () => {
  it('goes through all that is in its way, and none of it is left out or comes before what is nearer', () => {
    // Very many small triangles that lie anywhere, and a few large ones among them, as on a machine.
    let seed = 5
    const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const points = Float64Array.from({ length: 3000 * 9 }, () => 0)
    for (let t = 0; t < 3000; t++) {
      const [middle, wide] = [[chance(), chance(), chance()], t % 100 ? 0.2 : 1.5]
      for (let n = 0; n < 9; n++) points[t * 9 + n] = middle[n % 3] + (chance() - 0.5) * wide
    }
    const tree = new Tree(points, Uint32Array.from({ length: 9000 }, (_, i) => i))
    let many = 0
    for (let n = 0; n < 40; n++) {
      const from = [chance(), chance(), -1]
      const to = [chance() - 0.5, chance() - 0.5, 1]
      const way = to.map((k) => k / Math.hypot(...to))
      const met = Array.from({ length: tree.through(...from, ...way, 1.8) }, (_, i) => tree.met[i]).map(({ far, t }) => [t, far])
      // The same found one by one: a ray after each, that starts where the last one ended.
      const each = []
      for (let at = 0; ; ) {
        const far = tree.ray(...from.map((k, i) => k + way[i] * at), ...way, 1.8 - at)
        if (!(far < Infinity)) break
        at += far
        each.push([tree.hit, at])
        at += 1e-9
      }
      many += met.length
      expect(met.map(([t]) => t)).toEqual(each.map(([t]) => t))
      for (const [i, [, far]] of met.entries()) expect(far).toBeCloseTo(each[i][1], 6)
    }
    expect(many).toBeGreaterThan(100)
  })

  it('that goes right between two triangles meets both, and nothing slips through there', () => {
    const tree = new Tree(Float64Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), Uint32Array.from([0, 1, 2, 0, 2, 3]))
    for (let k = 1; k < 30; k++) expect([tree.through(k / 30, k / 30, 1, 0, 0, -1, 2), tree.met[0].t, tree.met[1].t]).toEqual([2, 0, 1])
    expect([tree.through(0.3, 0.7, 1, 0, 0, -1, 2), tree.through(0.3, 0.7, 1, 0, 0, -1, 0.9), tree.through(1.3, 0.7, 1, 0, 0, -1, 2)]).toEqual([1, 0, 0])
  })
})

describe('what stands out of a body', () => {
  it('comes through whole, however far out: a bolt has the size and the outline that it has', async () => {
    for (const height of [0.02, 0.06]) {
      const { red, half, unseen, missed } = await baked(PLATE, [PLATE, bolt({ height, position: [0.05, 0.01 + height / 2 - 0.002, 0.03] })])
      expect(red / HEXAGON).toBeGreaterThan(0.99)
      expect(red / HEXAGON).toBeLessThan(1.01)
      expect(half).toBeGreaterThan(20) // spots that its outline goes through, by a part each
      expect([unseen, missed]).toEqual([[], 0])
    }
  })

  it('also one bolt of few points on a plate of very many, and one that hardly touches it', async () => {
    const fine = { ...PLATE, modifiers: [{ kind: 'subdivide', levels: 6, smooth: false }] }
    expect((await baked(PLATE, [fine, bolt()])).red / HEXAGON).toBeCloseTo(1, 1)
    expect((await baked(PLATE, [PLATE, bolt({ position: [0.05, 0.0205, 0.03] })])).red / HEXAGON).toBeCloseTo(1, 1)
  })

  it('and the cap of a button: its foot stands right on the face, and no fold of it is seen there', async () => {
    const foot = { name: 'Foot', shape: 'cylinder', radius: 0.019, height: 0.001, sides: 6, position: [0.05, 0.0105, 0.03] }
    const cap = bolt({ radius: 0.019, height: 0.008, position: [0.05, 0.0155, 0.03] })
    expect((await baked(PLATE, [PLATE, foot, cap])).red / (HEXAGON * 0.95 ** 2)).toBeCloseTo(1, 2)
  })

  it('also where it hangs over the face with air below it, if the body has it not in its form', async () => {
    const foot = { name: 'Foot', shape: 'cylinder', radius: 0.008, height: 0.006, sides: 12, position: [0.05, 0.013, 0.03] }
    const cap = bolt({ height: 0.008, position: [0.05, 0.02, 0.03] })
    const { red, unseen } = await baked(PLATE, [PLATE, foot, cap], { apart: ['Foot', 'Red bolt'] })
    expect([red / HEXAGON > 0.99, red / HEXAGON < 1.01, unseen]).toEqual([true, true, [0]]) // the foot lies below the cap
    expect((await baked(PLATE, [PLATE, foot, cap])).red / HEXAGON).toBeLessThan(0.3)
  })

  it('but not a wall behind, nor what hovers over it, and no other part of the body', async () => {
    // A lid that hovers four centimetres over the plate, and a bolt beneath it.
    const lid = { name: 'Red lid', shape: 'box', size: [0.2, 0.01, 0.4], position: [0.1, 0.055, 0] }
    expect((await baked(PLATE, [PLATE, lid])).red).toBeLessThan(1e-6)
    expect((await baked(PLATE, [PLATE, lid, bolt()])).red / HEXAGON).toBeCloseTo(1, 1)
    // Two plates that lie on one another, both of them in the light body: the upper side of the lower one is not that of the upper.
    const two = { name: 'Two', join: 'union', modifiers: [{ kind: 'unwrap' }], children: [{ ...PLATE, modifiers: undefined, name: 'Low' }, { name: 'High one', shape: 'box', size: [0.2, 0.1, 0.4], position: [0.1, 0.0599, 0] }] }
    const { red } = await baked(two, [{ ...PLATE, modifiers: undefined }, { name: 'Red one', shape: 'box', size: [0.2, 0.1, 0.4], position: [0.1, 0.0599, 0] }])
    const its = 0.2 * 0.4 + 2 * 0.1 * 0.4 + 2 * 0.2 * 0.1
    expect(red / its).toBeGreaterThan(0.97)
    expect(red / its).toBeLessThan(1.03)
  })

  it('nor the other side of a fold of the same piece, however near it lies', async () => {
    // A sheet that is bent back over itself, with a millimetre of air within.
    const fold = { name: 'Fold', shape: 'extrude', path: 'M-0.2 -0.01H0.2V0.031H0V0.011H0.19V0.01H-0.2Z', depth: 0.4, bevel: 0 }
    const { red, its, missed } = await baked({ ...fold, modifiers: [{ kind: 'unwrap' }] }, [fold], { over: 0.0105 })
    expect(its).toBeGreaterThan(0.15)
    expect(red / its).toBeGreaterThan(0.98)
    expect(red / its).toBeLessThan(1.02)
    expect(missed).toBeLessThan(0.001)
  })

  it('by the reach that is said: the first that a ray meets from there', async () => {
    const all = [PLATE, bolt(), { name: 'Red lid', shape: 'box', size: [0.2, 0.01, 0.4], position: [0.1, 0.055, 0] }]
    expect((await baked(PLATE, all, { reach: 0.005 })).red).toBeLessThan(HEXAGON * 0.1)
    expect((await baked(PLATE, all, { reach: 0.03 })).red / HEXAGON).toBeCloseTo(1, 1)
    expect((await baked(PLATE, all, { reach: 0.1 })).red).toBeGreaterThan(0.07)
  })

  it('says which parts came onto no spot of the picture', async () => {
    const pin = { name: 'Red pin', shape: 'box', size: [0.01, 0.004, 0.01], position: [-0.1, 0, 0] } // inside of the plate
    expect((await baked(PLATE, [PLATE, bolt(), pin], { apart: ['Red bolt', 'Red pin'] })).unseen).toEqual([1])
  })
})
