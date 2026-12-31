// @vitest-environment node
// Animals that are more than a trunk with a snout: with horns and spikes, with a long neck, with a head as large as the rest.
// Of each is known where its skull is, so all that is found and held can be set against that: the bone of the head lies in the
// head, nothing of the head goes with a leg, its eyes stay in their sockets while it walks, and its skin does not tear.
import { beforeAll, describe, expect, it } from 'vitest'
import { tried } from '../../../extensions/model/anim/acts.js'
import { poseOf } from '../../../extensions/model/anim/pose.js'
import { performed } from '../../../extensions/model/anim/ready.js'
import { find } from '../../../extensions/model/doc/scene.js'
import { placed } from '../../../extensions/model/geo/build.js'
import { Skin } from '../../../extensions/model/geo/near.js'
import { SAME, add, boxCentre, boxOf, clamp, distance, dot, mix, moved, mul, sub } from '../../../extensions/model/geo/vec.js'
import { restOf } from '../../../extensions/model/rig/rest.js'
import { rigged } from './model-rig-kit.js'

const tube = (name, points, radius) => ({ name, shape: 'tube', points, radius, round: true, sides: 12 })
const ball = (name, position, radius, more = {}) => ({ name, shape: 'sphere', radius, position, ...more })
const both = (make) => [['L', 1], ['R', -1]].flatMap(([side, m]) => make(side, ([x, y, z]) => [x * m, y, z]))
const legs = (x, top, front, hind, r) =>
  both((s, at) => [
    tube(`${s} fore`, [at([x, top, front]), at([x * 1.05, top * 0.5, front - 0.02]), at([x * 1.05, 0.05, front + 0.01])], [r * 1.5, r * 0.9, r * 0.75]),
    ball(`${s} fore paw`, at([x * 1.05, 0.03, front + 0.03]), r, { scale: [0.95, 0.75, 1.3] }),
    tube(`${s} hind`, [at([x, top, hind]), at([x * 1.1, top * 0.58, hind + 0.05]), at([x * 1.1, top * 0.3, hind - 0.05]), at([x * 1.1, 0.05, hind - 0.02])], [r * 1.8, r * 1.2, r * 0.7, r * 0.7]),
    ball(`${s} hind paw`, at([x * 1.1, 0.03, hind]), r, { scale: [0.95, 0.75, 1.3] }),
  ])
const spikes = (list) => list.map(([y, z], i) => tube(`Spike ${i}`, [[0, y, z], [0, y + 0.13, z - 0.02]], [0.022, 0.006]))

// Each has the parts of its head, those of its neck and its trunk, and its eyes, [x, y, z, radius].
const BEASTS = {
  'with horns and spikes': {
    head: [
      ball('Skull', [0, 0.8, 0.5], 0.085),
      tube('Snout', [[0, 0.79, 0.54], [0, 0.72, 0.68]], [0.055, 0.036]),
      ...both((s, at) => [tube(`${s} horn`, [at([0.035, 0.86, 0.49]), at([0.06, 1, 0.44]), at([0.09, 1.08, 0.3]), at([0.11, 1.05, 0.14])], [0.03, 0.026, 0.02, 0.014]), tube(`${s} ear`, [at([0.07, 0.82, 0.46]), at([0.19, 0.8, 0.42])], [0.022, 0.014])]),
    ],
    trunk: [tube('Trunk', [[0, 0.52, -0.34], [0, 0.5, 0], [0, 0.54, 0.28]], [0.12, 0.13, 0.13]), tube('Throat', [[0, 0.56, 0.3], [0, 0.76, 0.46]], [0.09, 0.06])],
    more: [...spikes([[0.6, 0.1], [0.6, 0], [0.6, -0.1], [0.61, -0.2]]), ...legs(0.08, 0.46, 0.27, -0.31, 0.04)],
    eye: [0.066, 0.825, 0.545, 0.022],
  },
  'with a long neck': {
    head: [ball('Skull', [0, 1.75, 0.72], 0.075), tube('Snout', [[0, 1.74, 0.75], [0, 1.66, 0.94]], [0.055, 0.036]), ...both((s, at) => [tube(`${s} horn`, [at([0.03, 1.8, 0.7]), at([0.035, 1.92, 0.68])], [0.02, 0.018])])],
    trunk: [tube('Trunk', [[0, 0.95, -0.36], [0, 0.97, 0], [0, 1.05, 0.28]], [0.15, 0.16, 0.16]), tube('Throat', [[0, 1.08, 0.3], [0, 1.4, 0.5], [0, 1.72, 0.68]], [0.12, 0.075, 0.055])],
    more: legs(0.1, 0.9, 0.27, -0.32, 0.045),
    eye: [0.06, 1.775, 0.755, 0.018],
  },
  'with a large head on short legs': {
    head: [ball('Skull', [0, 0.5, 0.36], 0.17), ball('Snout', [0, 0.45, 0.52], 0.07, { scale: [1, 0.8, 1] }), ...both((s, at) => [ball(`${s} ear`, at([0.15, 0.6, 0.32]), 0.09, { scale: [0.4, 1, 0.7] })])],
    trunk: [tube('Trunk', [[0, 0.24, -0.24], [0, 0.23, 0], [0, 0.25, 0.18]], [0.11, 0.12, 0.12]), tube('Throat', [[0, 0.28, 0.2], [0, 0.42, 0.31]], [0.09, 0.09])],
    more: legs(0.085, 0.18, 0.16, -0.2, 0.045),
    eye: [0.075, 0.53, 0.5, 0.035],
  },
}

// offOf is how far a place is outside of a part.
const offOf = ({ shape, points, radius, position }, p) => {
  if (shape === 'sphere') return distance(p, position) - radius
  return Math.min(...points.slice(1).map((to, i) => {
    const way = sub(to, points[i])
    const t = clamp(dot(sub(p, points[i]), way) / dot(way, way), 0, 1)
    return distance(p, add(points[i], mul(way, t))) - (radius[i] + (radius[i + 1] - radius[i]) * t)
  })) // prettier-ignore
}
const nearest = (parts, p) => Math.min(...parts.map((part) => offOf(part, p)))
const cornersOf = ({ made, matrix }) => Array.from({ length: made.mesh.positions.length / 3 }, (_, i) => moved(matrix, [...made.mesh.positions.slice(i * 3, i * 3 + 3)]))

describe.each(Object.entries(BEASTS))('an animal %s', (_, { head, trunk, more, eye: [x, y, z, r] }) => {
  let got
  beforeAll(async () => {
    got = await rigged('quadruped', [{ name: 'Body', join: 'union', blend: 0.02, detail: 'low', children: [...trunk, ...head, ...more] }, ball('Eyes', [x, y, z], r, { mirror: 'x' })])
    const { figure, scene } = got
    const [walk, trial] = [performed(figure, 'walk', {}), tried(figure)]
    got.walk = walk.length
    got.scene = { ...scene, clips: { walk, trial } }
  }, 60_000)
  const at = (clip, time) => placed(got.scene, got.builder, poseOf(got.scene, clip, time))
  const body = (parts) => parts.find(({ object }) => object.name === 'Body')

  it('has the bone of its head in its head, from the nape to the muzzle', () => {
    const joint = restOf(got.scene).of('Head').slice(12, 15)
    const tip = add(joint, find(got.scene, 'Head').object.bone)
    const [skull] = head
    expect(offOf(skull, joint)).toBeLessThan(skull.radius * 0.35)
    expect(offOf(head[1], tip)).toBeLessThan(0.01)
    const { made, matrix } = body(at(null, 0))
    const skin = new Skin(made.mesh, matrix)
    for (const part of [0.05, 0.25, 0.5, 0.75, 0.95]) expect(skin.holds(mix(joint, tip, part)), `${part}`).toBe(true)
    // The neck goes on from the trunk to there.
    expect(offOf(trunk[1], restOf(got.scene).of('Neck').slice(12, 15))).toBeLessThan(0.01)
    expect(got.notes).toEqual([])
  })

  it('has its legs in its legs, and no tail where there is none', () => {
    const rest = restOf(got.scene)
    for (const [side, s] of [['Left', 'L'], ['Right', 'R']]) for (const [end, leg] of [['front', 'fore'], ['back', 'hind']]) {
      const part = more.find(({ name }) => name === `${s} ${leg}`)
      for (const joint of ['upper leg', 'lower leg', 'foot']) expect(offOf(part, rest.of(`${side} ${end} ${joint}`).slice(12, 15)), `${side} ${end} ${joint}`).toBeLessThan(0.02)
    } // prettier-ignore
    expect(got.names.filter((name) => name.startsWith('Tail'))).toEqual([])
  })

  it('has all of its head go with that bone, horns and ears too, and none of it with a leg', () => {
    const { made } = body(at(null, 0))
    const { joints, weights, bones } = made.skin
    let [many, least, leg] = [0, 1, 0]
    cornersOf({ made, matrix: SAME }).forEach((p, i) => {
      // What is the head's and clear of the neck, by half as much as the skull is thick: there it bends.
      if (nearest(head, p) > 0.012 || nearest(trunk, p) < head[0].radius / 2) return
      many++
      let own = 0
      for (let k = 0; k < 4; k++) {
        const name = bones[joints[i * 4 + k]]
        if (name === 'Head') own += weights[i * 4 + k]
        if (/leg|foot/.test(name)) leg = Math.max(leg, weights[i * 4 + k])
      }
      least = Math.min(least, own)
    })
    expect(many).toBeGreaterThan(200)
    expect(least).toBeGreaterThan(0.9)
    expect(leg).toBeLessThan(0.01)
  })

  it('keeps its eyes in their sockets while it walks', () => {
    expect(got.held).toEqual([['Eyes', 'Head']])
    const eyes = (parts) => parts.filter(({ object }) => object.name === 'Eyes').map((one) => boxCentre(boxOf(cornersOf(one).flat())))
    const still = at(null, 0)
    const skin = cornersOf(body(still))
    const about = eyes(still).map((eye) => skin.map((p, i) => [distance(p, eye), i]).sort((a, b) => a[0] - b[0]).slice(0, 40)) // prettier-ignore
    let most = 0
    for (let i = 0; i < 8; i++) {
      const now = at('walk', (got.walk * i) / 8)
      const [bent, eyesNow] = [cornersOf(body(now)), eyes(now)]
      about.forEach((near, n) => near.forEach(([far, corner]) => (most = Math.max(most, Math.abs(distance(bent[corner], eyesNow[n]) - far)))))
    }
    expect(most).toBeLessThan(r * 0.1)
  })

  it('does not tear in the pose that tries its bones', () => {
    const { made, matrix } = body(at(null, 0))
    const [was, now] = [cornersOf({ made, matrix }), cornersOf(body(at('trial', 0)))]
    const { index } = made.mesh
    const long = []
    for (let i = 0; i < index.length; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
      const rest = distance(was[index[i + a]], was[index[i + b]])
      // A splinter is hardly there: a tenth of a usual edge says nothing of the skin.
      if (rest > 0.0015) long.push(distance(now[index[i + a]], now[index[i + b]]) / rest)
    } // prettier-ignore
    long.sort((a, b) => a - b)
    expect(long.at(-1)).toBeLessThan(3.5)
    expect(long[Math.floor(long.length * 0.999)]).toBeLessThan(2.1)
  })
})

describe('what is set in a skin', () => {
  it('goes with the bone that holds the skin there, and of a pair each with its own', async () => {
    const { head, trunk, more } = BEASTS['with a large head on short legs']
    const { scene, held } = await rigged('quadruped', [
      { name: 'Body', join: 'union', blend: 0.02, detail: 'low', children: [...trunk, ...head, ...more] },
      ball('Bow', [0, 0.62, 0.23], 0.04), // at the back of the head, right over the neck
      { name: 'Boots', shape: 'box', size: [0.1, 0.05, 0.13], position: [0.089, 0.025, 0.19], mirror: 'x' },
    ])
    expect(Object.fromEntries(held)).toEqual({ Bow: 'Head', Boots: 'Left front foot', 'Boots 2': 'Right front foot' })
    expect(find(scene, 'Boots 2').object.mirror).toBeUndefined()
  }, 60_000)
})
