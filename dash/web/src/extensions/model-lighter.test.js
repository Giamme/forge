// The form of a light version (geo/ops/light.js): that it keeps to its number of triangles and lies near to the sculpt, what
// becomes of small parts, and how what is long and thin is laid on its picture. In numbers.
import { describe, expect, it } from 'vitest'
import { find } from '../../../extensions/model/doc/scene.js'
import { closed, cut } from '../../../extensions/model/geo/body.js'
import { bodyIn } from '../../../extensions/model/geo/build.js'
import { fullOf } from '../../../extensions/model/geo/charts.js'
import { piecesOf, seenOf } from '../../../extensions/model/geo/pieces.js'
import { crossedAlong } from '../../../extensions/model/geo/strips.js'
import { isGood } from '../../../extensions/model/paint/ground.js'
import { built, sceneOf } from './model-kit.js'

const BLADE = { name: 'Blade high', shape: 'box', size: [0.05, 0.8, 0.008], bevel: 0.002 }
const STAFF = { name: 'Staff high', shape: 'cylinder', radius: 0.015, height: 1.6, bevel: 0.004 }
const SHELL = { name: 'Shell', shape: 'box', size: [0.4, 0.3, 0.3], bevel: 0.01 }
// Bolts with six sides that stand 15 mm out of the front.
const bolts = (across, up) => ({ name: 'Bolts', shape: 'cylinder', radius: 0.018, top: 0.013, height: 0.02, sides: 6, position: [-0.15, -0.1, 0.155], rotation: [90, 0, 0], repeat: [{ count: across, offset: [0.3 / (across - 1), 0, 0] }, { count: up, offset: [0, 0.2 / (up - 1), 0] }] })

async function lightOf(high, more) {
  const scene = sceneOf([high, { name: 'Light', shape: 'mesh', modifiers: [{ kind: 'lighter', over: high.name, ...more }] }])
  const made = (await built(scene)).of(find(scene, 'Light').object, scene)
  if (made.error) throw new Error(made.error)
  const body = bodyIn(made)
  const { positions, uvs, index } = made.mesh
  const places = Float64Array.from({ length: index.length * 2 }, (_, i) => uvs[index[i >> 1] * 2 + (i & 1)])
  return { made, body, told: body.told.find((one) => one.how), count: index.length / 3, full: fullOf(places), lies: isGood(positions, index, places, Array.from({ length: index.length / 3 }, (_, t) => t)) }
}

describe('what is long and thin', () => {
  it('has its pieces cut across and laid side by side, with no more triangles and as near to the sculpt', async () => {
    for (const [high, triangles, off] of [[BLADE, 200, 0.0002], [STAFF, 300, 0.0003]]) {
      const { body, told, count, full, lies } = await lightOf(high, { triangles })
      expect([count <= triangles, closed(body), lies]).toEqual([true, true, true])
      expect(full).toBeGreaterThan(0.6) // uncut it is 0.14 and 0.06
      expect(told.off).toBeLessThan(off)
      expect(told.islands).toBeLessThan(10)
    }
  })

  it('is cut along edges that go from one side to the other, and has the form that it had', () => {
    // A strip of two triangles, a metre long, with two cuts across it.
    const strip = { points: [0, 0, 0, 1, 0, 0, 1, 0.1, 0, 0, 0.1, 0], faces: [[0, 1, 2], [0, 2, 3]] }
    const lines = [0.25, 0.75].map((x) => [[0, 1, x], [0, 2, x], [2, 3, 1 - x]])
    const { points, faces, looks } = crossedAlong(strip, lines)
    expect([points.length / 3, faces.length, new Set(looks).size]).toEqual([10, 10, 3])
    expect(piecesOf({ points, faces })[0].box).toEqual({ min: [0, 0, 0], max: [1, 0.1, 0] })
    for (const face of faces) {
      const [least, most] = [Math.min, Math.max].map((of) => of(...face.map((i) => points[i * 3])))
      expect([[0, 0.25], [0.25, 0.75], [0.75, 1]].some(([a, b]) => least >= a - 1e-9 && most <= b + 1e-9)).toBe(true)
    }
  })

  it('is laid in strips by unwrap too, along the loops that it has', async () => {
    const at = [-0.2, 0, 0.2].map((y) => ({ kind: 'loopcut', near: [0.025, y, 0.004], here: true }))
    const full = async (unwrap) => {
      const scene = sceneOf([{ name: 'Lath', shape: 'box', size: [0.05, 0.8, 0.008], modifiers: [...at, { kind: 'unwrap', ...unwrap }] }])
      const { mesh, error } = (await built(scene)).of(scene.objects[0], scene)
      expect(error).toBeUndefined()
      return fullOf(Float64Array.from({ length: mesh.index.length * 2 }, (_, i) => mesh.uvs[mesh.index[i >> 1] * 2 + (i & 1)]))
    }
    expect(await full({})).toBeLessThan(0.2)
    expect(await full({ strips: true })).toBeGreaterThan(0.4)
  })
})

describe('few triangles', () => {
  it('take the bevels of a case before its form: it is never dented, and never has more than it was asked for', async () => {
    for (const [triangles, off] of [[40, 0.0008], [60, 0.0006], [100, 0.0005], [200, 0.0004]]) {
      const { told, count, made } = await lightOf({ name: 'Case high', children: [SHELL, bolts(2, 2)] }, { triangles })
      expect(count).toBeLessThanOrEqual(triangles)
      expect(told).toMatchObject({ how: 'fewer', loose: 4 })
      expect(told.off).toBeLessThan(off) // the soft way, which was taken here, lies 9 to 27 mm off
      made.box.max.forEach((n, k) => expect(Math.abs(n - [0.2, 0.15, 0.15][k])).toBeLessThan(0.004))
    }
  })

  it('leave bolts their six sides, or leave them out as a whole', async () => {
    const group = (...more) => ({ name: 'Case high', children: [SHELL, ...more] })
    for (const triangles of [110, 300]) {
      const { body, told } = await lightOf(group(bolts(2, 2)), { triangles, loose: 0 })
      expect(told.loose).toBe(0)
      const [, ...small] = piecesOf(body).sort((a, b) => b.long - a.long)
      // A head, its six sides and nothing below, where it stands on the case: 12 points, 16 triangles.
      expect(small.map(({ faces }) => [faces.length, new Set(faces.flatMap((f) => body.faces[f])).size])).toEqual(Array.from({ length: 4 }, () => [16, 12]))
      for (const { box } of small) expect(box.max[2]).toBeCloseTo(0.165, 5)
    }
    // Forty of them want 640 triangles and more: with so few all go into the bumps, and with more all are form.
    const few = await lightOf(group(bolts(8, 5)), { triangles: 600 })
    expect([few.told.loose, few.told.apart.length, piecesOf(few.body).length, few.made.box.max[2]]).toEqual([40, 40, 1, expect.closeTo(0.15, 3)])
    const many = await lightOf(group(bolts(8, 5)), { triangles: 1200, loose: 0 })
    expect([many.told.loose, many.count <= 1200, piecesOf(many.body).length]).toEqual([0, true, 41])
  })

  it('are met by the even way too', async () => {
    const ball = { name: 'Ball high', shape: 'icosphere', radius: 0.5, detail: 4, modifiers: [{ kind: 'noise', amount: 0.08, size: 0.5 }] }
    for (const [triangles, least] of [[60, 40], [100, 40], [300, 255]]) {
      const { count, body } = await lightOf(ball, { triangles, how: 'even' })
      expect(count).toBeLessThanOrEqual(triangles)
      expect(count).toBeGreaterThan(least)
      expect(body.faces.filter((face) => face.length === 4).length / body.faces.length).toBeGreaterThan(0.7)
    }
  })
})

describe('the names that a sculpt has for parts of itself', () => {
  it('are there on its light version too, at the same places, whatever became of its faces', async () => {
    const high = { ...SHELL, name: 'Shell high', modifiers: [
      { kind: 'subdivide', times: 2 },
      { kind: 'tag', select: { box: [[-1, 0.1, -1], [1, 1, 1]] }, name: 'lid' },
      { kind: 'mark', select: { box: [[-1, -1, -1], [0, 1, 1]] }, name: 'left' },
      { kind: 'extrude', select: { facing: 'down' }, by: 0.01 }, // what it makes is new, which is no name
    ] } // prettier-ignore
    for (const how of ['fewer', 'even']) {
      const { points, faces, tags, marks } = (await lightOf(high, { triangles: 300, how })).body
      const middle = (face, k) => face.reduce((sum, i) => sum + points[i * 3 + k], 0) / face.length
      expect([...new Set(tags.flat())], how).toEqual(expect.arrayContaining(['lid', null]))
      expect(tags.flat().filter((tag) => tag && tag !== 'lid')).toEqual([])
      faces.forEach((face, f) => {
        if (middle(face, 1) > 0.145) expect(tags[f]).toEqual(['lid'])
        if (middle(face, 1) < 0.02) expect(tags[f]).toBeNull()
      })
      for (let i = 0; i < points.length / 3; i++) if (Math.abs(points[i * 3]) > 0.15) expect(marks.left[i]).toBeCloseTo(points[i * 3] < 0 ? 1 : 0)
    }
  })
})

describe('faces that nobody can see', () => {
  it('are left out where a part lies in another, and their triangles go to the others', async () => {
    const two = { name: 'Two high', children: [{ name: 'Large', shape: 'sphere', radius: 0.2, detail: 'high' }, { name: 'Small', shape: 'sphere', radius: 0.12, detail: 'high', position: [0.2, 0, 0] }] }
    const { body, count } = await lightOf(two, { triangles: 600, how: 'fewer' })
    expect(count).toBeLessThanOrEqual(600)
    expect(count).toBeGreaterThan(560)
    // The middle of each triangle lies outside of the other ball, but for the ring where they meet.
    const middles = body.faces.map((face) => [0, 1, 2].map((k) => face.reduce((sum, i) => sum + body.points[i * 3 + k] / 3, 0)))
    const inside = middles.filter(([x, y, z]) => Math.hypot(x, y, z) < 0.17 || (Math.hypot(x, y, z) > 0.195 && Math.hypot(x - 0.2, y, z) < 0.09))
    expect(inside.length).toBeLessThan(count * 0.04)
  })

  it('stay where a part is open, or lies in nothing', () => {
    const box = (at, size) => cut({ points: [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [0, 1, 2].map((k) => at[k] + ((i >> k) & 1 ? size : -size))), faces: [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]] })
    const both = (a, b) => ({ points: [...a.points, ...b.points], faces: [...a.faces, ...b.faces.map((face) => face.map((i) => i + a.points.length / 3))] })
    const [large, small] = [box([0, 0, 0], 1), box([0, 0, 0], 0.4)]
    expect(closed(large)).toBe(true)
    expect(seenOf(both(large, small)).faces).toHaveLength(12)
    expect(seenOf(both(large, box([3, 0, 0], 0.4))).faces).toHaveLength(24)
    expect(seenOf(both({ ...large, faces: large.faces.slice(1) }, small)).faces).toHaveLength(23)
  })
})

describe('a light version of what another body cuts', () => {
  it('has the cut, wherever both of them stand', async () => {
    const block = { name: 'Block', shape: 'box', size: [0.4, 0.3, 0.3], bevel: 0.01, position: [0.7, 0.15, -0.2], rotation: [0, 30, 0], modifiers: [{ kind: 'boolean', with: 'Bite' }] }
    const bite = { name: 'Bite', shape: 'sphere', radius: 0.12, position: [0.7, 0.3, -0.2], hidden: true }
    const scene = sceneOf([block, bite, { name: 'Light', shape: 'mesh', modifiers: [{ kind: 'lighter', over: 'Block', triangles: 1500, how: 'fewer' }] }])
    const builder = await built(scene)
    const [whole, light] = ['Block', 'Light'].map((name) => builder.of(find(scene, name).object, scene))
    expect([whole.error, light.error]).toEqual([undefined, undefined])
    expect(bodyIn(light).told.find((one) => one.how).of).toBe(whole.mesh.index.length / 3)
  })
})
