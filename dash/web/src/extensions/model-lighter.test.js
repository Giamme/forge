// The form of a light version (geo/ops/light.js): that it keeps to its number of triangles and lies near to the sculpt, what
// becomes of small parts, and how what is long and thin is laid on its picture. In numbers.
import { describe, expect, it } from 'vitest'
import { find } from '../../../extensions/model/doc/scene.js'
import { closed, cut } from '../../../extensions/model/geo/body.js'
import { bodyIn } from '../../../extensions/model/geo/build.js'
import { fullOf } from '../../../extensions/model/geo/charts.js'
import { nested, packed } from '../../../extensions/model/geo/packing.js'
import { inSight, piecesOf, seenOf } from '../../../extensions/model/geo/pieces.js'
import { crossedAlong } from '../../../extensions/model/geo/strips.js'
import { cross, length } from '../../../extensions/model/geo/vec.js'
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

  it('has each part of a machine cut by itself: many plain parts are not one rough body, whose sides go along with its foot', async () => {
    const frame = { name: 'Frame', shape: 'extrude', path: [[0.44, -0.2], [0.44, 0.2], [0.38, 0.26], [-0.38, 0.26], [-0.44, 0.2], [-0.44, -0.2], [-0.38, -0.26], [0.38, -0.26]], depth: 0.046, bevel: 0.005, rotation: [-90, 0, 0] }
    const bolts = { name: 'Bolts', shape: 'cylinder', radius: 0.03, height: 0.03, sides: 6, position: [-0.36, 0.2, -0.2], repeat: [{ count: 9, offset: [0.09, 0, 0] }, { count: 5, offset: [0, 0, 0.1] }] }
    const { made } = await lightOf({ name: 'Machine', children: [frame, bolts] }, { triangles: 1500, how: 'parts' })
    // How many dots a piece of the surface has, for its size: the same everywhere, but for what is crushed.
    const { positions, uvs, index } = made.mesh
    const dense = []
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i], index[i + 1], index[i + 2]]
      const [u, v] = [b, c].map((n) => [0, 1, 2].map((k) => positions[n * 3 + k] - positions[a * 3 + k]))
      const [p, q] = [b, c].map((n) => [0, 1].map((k) => uvs[n * 2 + k] - uvs[a * 2 + k]))
      dense.push([Math.abs(p[0] * q[1] - p[1] * q[0]) / length(cross(u, v)), length(cross(u, v))])
    }
    dense.sort((a, b) => a[0] - b[0])
    const whole = dense.reduce((sum, [, size]) => sum + size, 0)
    let half = 0
    const [middle] = dense.find(([, size]) => (half += size) >= whole / 2)
    expect(dense.reduce((sum, [one, size]) => sum + (one < middle * 0.6 ? size : 0), 0) / whole).toBeLessThan(0.01)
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
      const { told, count, made } = await lightOf({ name: 'Case high', children: [SHELL, bolts(2, 2)] }, { triangles, how: 'fewer' })
      expect(count).toBeLessThanOrEqual(triangles)
      expect(told).toMatchObject({ how: 'fewer', loose: 4 })
      expect(told.off).toBeLessThan(off) // the soft way, which was taken here, lies 9 to 27 mm off
      made.box.max.forEach((n, k) => expect(Math.abs(n - [0.2, 0.15, 0.15][k])).toBeLessThan(0.004))
    }
  })

  it('leave bolts their six sides, or leave them out as a whole', async () => {
    const group = (...more) => ({ name: 'Case high', children: [SHELL, ...more] })
    for (const triangles of [110, 300]) {
      const { body, told } = await lightOf(group(bolts(2, 2)), { triangles, loose: 0, how: 'fewer' })
      expect(told.loose).toBe(0)
      const [, ...small] = piecesOf(body).sort((a, b) => b.long - a.long)
      // A head, its six sides and nothing below, where it stands on the case: 12 points, 16 triangles.
      expect(small.map(({ faces }) => [faces.length, new Set(faces.flatMap((f) => body.faces[f])).size])).toEqual(Array.from({ length: 4 }, () => [16, 12]))
      for (const { box } of small) expect(box.max[2]).toBeCloseTo(0.165, 5)
    }
    // Forty of them want 640 triangles and more: with so few all go into the bumps, and with more all are form.
    const few = await lightOf(group(bolts(8, 5)), { triangles: 600, how: 'fewer' })
    expect([few.told.loose, few.told.apart.length, piecesOf(few.body).length, few.made.box.max[2]]).toEqual([40, 40, 1, expect.closeTo(0.15, 3)])
    const many = await lightOf(group(bolts(8, 5)), { triangles: 1200, loose: 0, how: 'fewer' })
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

describe('a sculpt with folds', () => {
  it('is cut where its own picture is cut, and not at each fold', async () => {
    const cloth = { name: 'Cloth high', shape: 'plane', size: [0.4, 0.4], modifiers: [{ kind: 'subdivide', times: 1 }, { kind: 'displace', pattern: 'ridged', height: 0.1, size: 0.08 }] }
    const { told, count, lies, full } = await lightOf(cloth, { triangles: 900, how: 'fewer' })
    expect(told.islands).toBe(1) // by where its faces look they would be more than 200
    expect(count).toBeLessThanOrEqual(900)
    expect(lies).toBe(true)
    expect(full).toBeGreaterThan(0.6)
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

describe('a light version of what is made of parts', () => {
  const CASE = { name: 'Case high', children: [
    { name: 'Tub', shape: 'box', size: [0.8, 0.4, 0.5], position: [0, 0.2, 0], bevel: 0.03, bevelSteps: 6 },
    { name: 'Edges', shape: 'box', size: [0.84, 0.03, 0.54], position: [0, 0.385, 0], bevel: 0.0004, modifiers: [{ kind: 'bevel', select: { sharp: 20 }, width: 0.006, steps: 4 }] },
    { name: 'Latch', shape: 'part', part: 'toggle latch', size: [0.05, 0.09, 0.02], position: [-0.2, 0.33, 0.25], mirror: ['x'] },
    { name: 'Screws', shape: 'part', part: 'cap screw', position: [-0.35, 0.05, 0.25], repeat: { count: 8, offset: [0.1, 0, 0] } },
  ] } // prettier-ignore

  it('is built anew out of them, each with few faces, as fine as its number of triangles lets it be', async () => {
    const [many, few] = await Promise.all([4000, 1500].map((triangles) => lightOf(CASE, { triangles })))
    for (const [one, most] of [[many, 4000], [few, 1500]]) {
      expect(one.told.how).toBe('parts')
      expect([one.count <= most, one.lies]).toEqual([true, true])
      // The corners of the case are straight edges, and not what was left of six steps.
      expect(one.told.off).toBeLessThan(0.002)
      expect(one.full).toBeGreaterThan(0.55)
    }
    expect(many.count).toBeGreaterThan(few.count)
    expect(many.told.of).toBeGreaterThan(20_000)
  })

  it('has what a hand did to one of them, or a change that goes by numbers, come from the sculpt', async () => {
    const dented = { ...CASE.children[0], modifiers: [{ kind: 'finer', edge: 0.03 }, { kind: 'sculpt', strokes: [{ brush: 'grab', at: [0.4, 0, 0], by: [-0.05, 0, 0], radius: 0.15 }] }] }
    const numbered = { name: 'Numbered', shape: 'box', size: [0.1, 0.1, 0.1], position: [0, 0.6, 0], bevel: 0.01, bevelSteps: 3, modifiers: [{ kind: 'extrude', select: { faces: [0] }, by: 0.05 }] }
    const { told, made, count } = await lightOf({ ...CASE, children: [dented, ...CASE.children.slice(1), numbered] }, { triangles: 4000, how: 'parts' })
    expect([told.how, count <= 4000]).toEqual(['parts', true])
    expect(told.off).toBeLessThan(0.002)
    expect(made.box.max[1]).toBeGreaterThan(0.64)
  })

  it('has small parts of it lie larger on the picture, up to twice as large, as one looks at them from nearer', async () => {
    const box = (name, wide, x) => ({ name, shape: 'box', size: [wide, 0.02, wide], position: [x, 0.41, 0] })
    const { made } = await lightOf({ name: 'Case high', children: [{ ...CASE.children[0], bevel: 0 }, box('Knob', 0.03, -0.2), box('Panel', 0.12, 0), box('Plate', 0.3, 0.23)] }, { triangles: 600, loose: 0.001 })
    const { positions: p, uvs, index } = made.mesh
    const on = { tub: [0, 0], knob: [0, 0], panel: [0, 0], plate: [0, 0] } // its skin, and how much of the square that has
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => index[t + k])
      const side = (of, k, from, to) => of[to * k] - of[from * k]
      const places = [a, b, c].map((i) => Array.from(p.subarray(i * 3, i * 3 + 3)).map((n, k) => n + (made.shift?.[k] ?? 0)))
      const [x, y] = [0, 1].map((k) => (places[0][k] + places[1][k] + places[2][k]) / 3)
      const its = on[y < 0.4001 ? 'tub' : x < -0.15 ? 'knob' : x < 0.07 ? 'panel' : 'plate']
      its[0] += length(cross(places[1].map((n, k) => n - places[0][k]), places[2].map((n, k) => n - places[0][k])))
      its[1] += Math.abs(side(uvs, 2, a, b) * (uvs[c * 2 + 1] - uvs[a * 2 + 1]) - side(uvs, 2, a, c) * (uvs[b * 2 + 1] - uvs[a * 2 + 1]))
    }
    const wide = ([skin, square]) => Math.sqrt(square / skin)
    const times = (name) => wide(on[name]) / wide(on.tub)
    expect(times('knob')).toBeCloseTo(2, 1)
    expect(times('panel')).toBeCloseTo(Math.sqrt((0.3 * 0.8) / 0.12), 1)
    expect(times('plate')).toBeCloseTo(1, 1)
  })

  it('says so where nothing of it can be', async () => {
    const stone = { name: 'Stone', shape: 'icosphere', radius: 0.5, steps: 3, modifiers: [{ kind: 'noise', amount: 0.05 }] }
    await expect(lightOf(stone, { triangles: 300, how: 'parts' })).rejects.toThrow('nothing of it can be built anew')
    expect((await lightOf(stone, { triangles: 300 })).told.how).not.toBe('parts')
  })

  it('leaves out what nobody sees from outside, unless that is asked for', async () => {
    const room = { name: 'Room', shape: 'box', size: [4, 3, 4], modifiers: [{ kind: 'boolean', with: 'Air' }] }
    const scene = { ...room, children: undefined }
    const air = { name: 'Air', shape: 'box', size: [3.6, 2.6, 3.6], hidden: true }
    const of = async (more) => {
      const whole = sceneOf([scene, air, { name: 'Light', shape: 'mesh', modifiers: [{ kind: 'lighter', over: 'Room', triangles: 100, ...more }] }])
      const made = (await built(whole)).of(find(whole, 'Light').object, whole)
      expect(made.error).toBeUndefined()
      return [made.mesh.index.length / 3, bodyIn(made).told.find((one) => one.how).within ?? 0]
    }
    expect(await of({})).toEqual([12, 12])
    expect(await of({ inside: true })).toEqual([24, 0])
  })
})

describe('what nobody sees', () => {
  const box = (w, h, d, [x, y, z] = [0, 0, 0]) => {
    const points = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].flatMap(([a, b, c]) => [x + (a * w) / 2, y + (b * h) / 2, z + (c * d) / 2])
    return { points, faces: [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]] }
  } // prettier-ignore
  const both = (...all) => ({ points: all.flatMap((one) => one.points), faces: all.flatMap((one, n) => one.faces.map((face) => face.map((i) => i + n * 8))), uvs: null })

  it('is never a large face that others cover only here and there', () => {
    // Guards at the four corners of a plate reach over every place of it that one might look at first.
    const plate = box(1, 0.02, 1)
    const guards = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => box(0.45, 0.1, 0.45, [x * 0.3, 0, z * 0.3]))
    const middle = box(0.1, 0.1, 0.1)
    expect(seenOf(both(plate, ...guards, middle)).faces.length).toBe(36)
    // A lid that covers all of it does hide its top.
    expect(seenOf(both(plate, box(1.1, 0.1, 1.1, [0, 0.055, 0]))).faces.length).toBe(11)
  })

  it('is what no way from outside leads to, and never a face of a body that is only uneven', () => {
    const inner = { points: box(0.5, 0.5, 0.5).points, faces: box(0.5, 0.5, 0.5).faces.map((face) => face.toReversed()) }
    const hollow = both(box(1, 1, 1), inner)
    expect(inSight(hollow).faces.length).toBe(6)
    // With its lid off one looks in, also at the corners.
    const open = { ...hollow, faces: hollow.faces.filter((_, f) => f !== 3 && f !== 9) }
    expect(inSight(open).faces.length).toBe(10)
    // Four corners of a side that do not lie in one plane: the side is looked from where it is, and not from beneath it.
    const bent = box(1, 1, 1)
    bent.points[7 * 3 + 2] += 0.4
    bent.points[5 * 3 + 2] += 0.4
    expect(inSight({ ...bent, uvs: null }).faces.length).toBe(6)
  })
})

describe('the pieces of a picture', () => {
  const frame = (w, t) => {
    const [a, b] = [w / 2, w / 2 - t]
    const points = [[-a, -a], [a, -a], [a, a], [-a, a], [-b, -b], [b, -b], [b, b], [-b, b]]
    return { uv: points.flat(), rims: [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4] }
  }
  const sheet = (w, h) => ({ uv: [0, 0, w, 0, w, h, 0, h], rims: [0, 1, 1, 2, 2, 3, 3, 0] })
  const sideOf = (places, size) => size / (Math.max(...places.filter((_, i) => !(i % 2))) - Math.min(...places.filter((_, i) => !(i % 2))))

  it('lie within a frame too, and none over another', () => {
    const pieces = [frame(1, 0.08), ...Array.from({ length: 30 }, () => sheet(0.14, 0.14))]
    const [plain, close] = [packed(pieces, 0.004), nested(pieces, 0.004)]
    expect(sideOf(close[0], 1)).toBeLessThan(sideOf(plain[0], 1) * 0.93)
    const boxes = close.slice(1).map((uv) => [0, 1].map((k) => uv.filter((_, i) => i % 2 === k)).map((own) => [Math.min(...own), Math.max(...own)]))
    for (const [i, [x, y]] of boxes.entries()) for (const [p, q] of boxes.slice(i + 1)) expect(x[1] <= p[0] || p[1] <= x[0] || y[1] <= q[0] || q[1] <= y[0]).toBe(true)
    for (const one of close.flatMap((uv) => [...uv])) expect(one >= 0 && one <= 1).toBe(true)
  })
}) // prettier-ignore
