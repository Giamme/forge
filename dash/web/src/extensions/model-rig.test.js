// @vitest-environment node
// Bones: which of them each point of a body holds on to, where they are found in a body, what they do by themselves, how
// they walk, and that a file with them comes back as it went out. All of it by numbers.
import validator from 'gltf-validator'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { ACTS, keysOf } from '../../../extensions/model/anim/acts.js'
import { copied, delayed, mirrored, posed, repeated, reversed } from '../../../extensions/model/anim/poses.js'
import { faced, performed } from '../../../extensions/model/anim/ready.js'
import { valueAt } from '../../../extensions/model/anim/clip.js'
import { poseOf } from '../../../extensions/model/anim/pose.js'
import { find } from '../../../extensions/model/doc/scene.js'
import { Builder, placed } from '../../../extensions/model/geo/build.js'
import { distance, moved, partsOf, anglesOf } from '../../../extensions/model/geo/vec.js'
import { modelFrom } from '../../../extensions/model/in/apart.js'
import { Shelf } from '../../../extensions/model/in/files.js'
import { glbOf } from '../../../extensions/model/out/glb.js'
import { Stand } from '../../../extensions/model/rig/rest.js'
import { fingersIn } from '../../../extensions/model/rig/fit.js'
import { begun, solidsOf } from '../../../extensions/model/rig/setup.js'
import { built, sceneOf } from './model-kit.js'
import { JOINTS, cornersOf, dog, person, rigged } from './model-rig-kit.js'

// Whole bodies are made here, which takes seconds where the machine is slow or busy.
vi.setConfig({ testTimeout: 60_000 })

const MM = 0.001
const at = (scene, name, clip = null, time = 0) => new Stand(scene, poseOf(scene, clip, time)).of(name)
const place = (...what) => at(...what).slice(12, 15)
const madeOf = (scene, builder, name) => builder.of(find(scene, name).object, scene)
// clipOf is what a figure does as a clip.
const clipOf = (figure, kind, how = {}) => {
  const act = ACTS[kind].make(figure, how)
  return { act, clip: { length: Math.round(act.length * 1000) / 1000, tracks: keysOf(figure, act), ...(act.play === 'once' ? { play: 'once' } : {}) } }
}

let man
let hound
beforeAll(async () => {
  man = await rigged('humanoid', [person()])
  hound = await rigged('quadruped', [dog()])
}, 60_000)

// holds are the corners of a body with the bones that they hold on to: [{ p, of: { bone: weight } }].
function holds({ scene, builder }, name = 'Body') {
  const { mesh, skin } = madeOf(scene, builder, name)
  return Array.from({ length: mesh.positions.length / 3 }, (_, i) => {
    const of = {}
    for (let k = i * 4; k < i * 4 + 4; k++) if (skin.weights[k] > 0) of[skin.bones[skin.joints[k]]] = (of[skin.bones[skin.joints[k]]] ?? 0) + skin.weights[k]
    return { p: [...mesh.positions.slice(i * 3, i * 3 + 3)], of }
  })
}
const much = (of, words) => Object.entries(of).reduce((sum, [bone, n]) => sum + (words.test(bone) ? n : 0), 0)

describe('the skin of a person', () => {
  it('has every point held by four bones at most, all of it, and the same each time', async () => {
    const { skin } = madeOf(man.scene, man.builder, 'Body')
    expect(skin.weights).toHaveLength(skin.joints.length)
    for (let i = 0; i < skin.weights.length; i += 4) expect(skin.weights[i] + skin.weights[i + 1] + skin.weights[i + 2] + skin.weights[i + 3]).toBeCloseTo(1, 5)
    const again = await rigged('humanoid', [person()])
    expect(madeOf(again.scene, again.builder, 'Body').skin).toEqual(skin)
  })

  it('does not reach over a gap: no leg takes the other, no arm the ribs, no hand the hip', () => {
    for (const { p, of } of holds(man)) {
      const [x, y] = p
      if (y < 0.8) {
        // Right under the crotch a few hundredths go over, so that no crease comes there.
        if (y < 0.72 || Math.abs(x) > 0.03) expect(much(of, x > 0 ? /^Right/ : /^Left/)).toBeLessThan(y < 0.72 ? 1e-9 : 0.1)
        expect(much(of, /arm|hand|Spine|Chest/)).toBe(0)
      }
      if (x > 0.3) expect(much(of, /^Right|leg|foot|toes|Spine|Neck/)).toBeLessThan(1e-3)
      if (Math.abs(x) < 0.1 && y > 1 && y < 1.3) expect(much(of, /lower arm|hand/)).toBe(0)
    }
  })

  it('gives each limb to its own bone, and shares it at the joint', () => {
    const about = (q, far) => holds(man).filter(({ p }) => distance(p, q) < far)
    const middle = (a, b) => a.map((n, k) => (n + b[k]) / 2)
    const mean = (list, words) => list.reduce((sum, { of }) => sum + much(of, words), 0) / list.length
    expect(mean(about(middle(JOINTS.elbow, JOINTS.wrist), 0.07), /^Left lower arm$/)).toBeGreaterThan(0.8)
    expect(mean(about(middle(JOINTS.hip, JOINTS.knee), 0.1), /^Left upper leg$/)).toBeGreaterThan(0.9)
    expect(mean(about([0, 1.7, 0], 0.1), /^Head$/)).toBeGreaterThan(0.9)
    const elbow = about(JOINTS.elbow, 0.05)
    expect(mean(elbow, /^Left upper arm$/)).toBeGreaterThan(0.15)
    expect(mean(elbow, /^Left lower arm$/)).toBeGreaterThan(0.15)
  })

  it('takes corrections: a rigid part, more or less for a place, bones that are left out', async () => {
    const said = async (skin) => {
      const scene = structuredClone(man.scene)
      Object.assign(find(scene, 'Body').object, { skin: { bones: ['Hips'], ...skin } })
      return holds({ scene, builder: await built(scene) })
    }
    const top = { near: [0, 1.66, 0], radius: 0.1 }
    const inside = ({ p }) => distance(p, top.near) < 0.08
    for (const { of } of (await said({ rigid: [{ select: top, bone: 'Chest' }] })).filter(inside)) expect(of).toEqual({ Chest: 1 })
    for (const { of } of (await said({ adjust: [{ select: top, bone: 'Neck', how: 'replace', value: 0.4 }] })).filter(inside)) expect(of.Neck).toBeCloseTo(0.4, 5)
    for (const { of } of await said({ without: ['Left toes', 'Right toes'] })) expect(much(of, /toes/)).toBe(0)
    const [plain, strong] = [await said({}), await said({ strength: [{ bone: 'Left hand', by: 3 }] })].map((all) => all.reduce((sum, { of }) => sum + much(of, /^Left hand$/), 0))
    expect(strong).toBeGreaterThan(plain * 1.1)
  })
})

// volume is how much lies in a body as it is bent.
function volume(scene, builder, clip, time) {
  return placed(scene, builder, poseOf(scene, clip, time)).reduce((sum, { made, matrix }) => {
    const { index = [], positions } = made?.mesh ?? {}
    const p = (i) => moved(matrix, [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]])
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [p(index[i]), p(index[i + 1]), p(index[i + 2])]
      sum += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
    }
    return sum
  }, 0)
}

it('an elbow that is bent by 90 degrees keeps nine tenths of what is in the arm', async () => {
  const bones = [{ name: 'Upper', bone: [0, -0.3, 0], position: [0, 0.6, 0], children: [{ name: 'Lower', bone: [0, -0.3, 0], position: [0, -0.3, 0] }] }]
  const scene = sceneOf([...bones, { name: 'Arm', shape: 'tube', points: Array.from({ length: 25 }, (_, i) => [0, 0.6 - i * 0.025, 0]), radius: 0.05, sides: 20, skin: { bones: ['Upper'] } }])
  const builder = await built(scene)
  const bend = { length: 1, tracks: { Lower: { rotation: [[0, [0, 0, 0]], [1, [-90, 0, 0]]] } } }
  const [straight, bent] = [0, 1].map((time) => volume(scene, builder, { ...bend, play: 'once' }, time))
  expect(bent / straight).toBeGreaterThan(0.9)
  expect(bent / straight).toBeLessThan(1.05)
})

describe('a skeleton that is found', () => {
  it('has the joints of a person within a few centimetres, the same on both sides', () => {
    expect(man.names).toHaveLength(21)
    for (const [bone, joint, off] of [['Left upper arm', 'shoulder', 0.06], ['Left lower arm', 'elbow', 0.05], ['Left hand', 'wrist', 0.05], ['Left upper leg', 'hip', 0.08], ['Left lower leg', 'knee', 0.05], ['Left foot', 'ankle', 0.05]]) expect(distance(place(man.scene, bone), JOINTS[joint]), bone).toBeLessThan(off)
    for (const bone of man.names.filter((name) => name.startsWith('Left'))) {
      const [x, y, z] = place(man.scene, bone)
      expect(distance(place(man.scene, bone.replace('Left', 'Right')), [-x, y, z]), bone).toBeLessThan(0.015)
    }
  })

  it('has four legs and a tail in a dog', () => {
    expect(hound.names).toEqual(expect.arrayContaining(['Left front upper leg', 'Right back foot', 'Tail 1', 'Tail 4', 'Head']))
    expect(distance(place(hound.scene, 'Left front foot'), [0.08, 0.05, 0.28])).toBeLessThan(0.05)
    expect(place(hound.scene, 'Head')[2]).toBeGreaterThan(0.38)
    expect(place(hound.scene, 'Tail 1')[2]).toBeLessThan(-0.35)
  })

  it('goes by what somebody says of a joint, for both sides unless they say otherwise', () => {
    const bare = { ...man.scene, objects: man.scene.objects.filter(({ skin }) => skin).map(({ skin: _, ...object }) => object) }
    const found = (more) => begun(bare, man.builder, { kind: 'humanoid', bodies: ['Body'], places: { 'Left lower arm': [0.34, 1.2, -0.01] }, ...more }).scene
    expect(place(found(), 'Left lower arm')).toEqual([0.34, 1.2, -0.01].map((n) => expect.closeTo(n, 4)))
    expect(place(found(), 'Right lower arm')).toEqual([-0.34, 1.2, -0.01].map((n) => expect.closeTo(n, 2)))
    expect(distance(place(found({ even: false }), 'Right lower arm'), place(man.scene, 'Right lower arm'))).toBeLessThan(MM)
  })

  it('finds a snake from its head to its tail, and says what a body has none of', async () => {
    const worm = sceneOf([{ name: 'Worm', shape: 'tube', points: [[0, 0.05, 0.6], [0.2, 0.05, 0.3], [-0.1, 0.05, 0], [0.1, 0.05, -0.6]], radius: [0.05, 0.05, 0.045, 0.01], round: true }])
    const { scene, names } = begun(worm, await built(worm), { kind: 'snake', bodies: ['Worm'], count: 9 })
    expect(names).toHaveLength(9)
    expect(place(scene, names[0])[2]).toBeGreaterThan(0.5)
    const ball = sceneOf([{ name: 'Ball', shape: 'sphere', radius: 0.5 }])
    const builder = await built(ball)
    expect(begun(ball, builder, { kind: 'quadruped', bodies: ['Ball'] }).notes.join()).toMatch(/feet were found.*a guess: say joints for/)
    expect(() => begun(ball, builder, { kind: 'chain', bodies: [] })).toThrow(/line/)
  })

  it('finds five fingers, with the thumb as the one that goes another way', async () => {
    const finger = (z, from, long) => ({ shape: 'tube', points: [[from - 0.03, 0, z * 0.8], [from + long, 0, z * 1.2]], radius: 0.0085, round: true })
    const hand = sceneOf([{ name: 'Hand', join: 'union', detail: 'high', children: [{ shape: 'box', size: [0.1, 0.028, 0.085], bevel: 0.012, position: [0.045, 0, 0] }, finger(0.034, 0.09, 0.07), finger(0.0115, 0.09, 0.08), finger(-0.0115, 0.09, 0.075), finger(-0.034, 0.09, 0.055), { shape: 'tube', points: [[0.02, 0, 0.02], [0.05, 0, 0.06], [0.08, 0, 0.078]], radius: 0.01, round: true }] }])
    const found = fingersIn(solidsOf(hand, await built(hand), ['Hand']), [0, 0, 0], [0.17, 0, 0])
    expect(found.map(([name]) => name)).toEqual(['thumb', 'index', 'middle', 'ring', 'little'])
    for (const [i, z] of [[1, 0.041], [2, 0.014], [3, -0.014], [4, -0.041]]) expect(found[i][1][3][2]).toBeCloseTo(z, 1)
    expect(found[0][1][3][2]).toBeGreaterThan(0.065)
  })
})

// ---- what bones do by themselves

const arm = (hand = {}, more = {}) => [
  { name: 'Upper', bone: [0, -0.3, 0], position: [0, 1, 0], ...more, children: [{ name: 'Lower', bone: [0, -0.25, 0], position: [0, -0.3, 0], children: [{ name: 'Hand', bone: [0, -0.1, 0], position: [0, -0.25, 0], ...hand }] }] },
  { name: 'Goal', position: [0.2, 0.8, 0.25] },
] // prettier-ignore
const chain = (many, last, first = {}) => {
  let of = []
  for (let i = many; i > 0; i--) of = [{ name: `B${i}`, bone: [0, 0, -0.2], position: [0, 0, i === 1 ? 0 : -0.2], ...(i === many ? last : {}), ...(i === 1 ? first : {}), children: of }]
  return of
}

describe('a bone that reaches', () => {
  it('comes there within a millimetre, with two bones or with six', () => {
    expect(distance(place(sceneOf(arm({ reach: { to: 'Goal' } })), 'Hand'), [0.2, 0.8, 0.25])).toBeLessThan(1e-6)
    const tip = sceneOf(arm({ reach: { to: 'Goal', tip: true, bones: 3 } }))
    expect(distance(moved(at(tip, 'Hand'), [0, -0.1, 0]), [0.2, 0.8, 0.25])).toBeLessThan(MM)
    const long = sceneOf([...chain(6, { reach: { to: [0.4, 0.5, 0.2], tip: true, bones: 6 } })])
    expect(distance(moved(at(long, 'B6'), [0, 0, -0.2]), [0.4, 0.5, 0.2])).toBeLessThan(MM)
  })

  it('stretches out straight to what is too far, and bends to where its pole is', () => {
    const far = sceneOf(arm({ reach: { to: [2, 1, 0] } }))
    expect(place(far, 'Hand')).toEqual([0.55, 1, 0].map((n) => expect.closeTo(n, 4)))
    for (const side of [1, -1]) expect(Math.sign(place(sceneOf(arm({ reach: { to: [0, 0.6, 0.05], pole: [side, 0.8, 0] } })), 'Lower')[0])).toBe(side)
  })

  it('follows what moves without a jump, and as much as a clip says', () => {
    const scene = sceneOf(arm({ reach: { to: 'Goal' } }))
    const clip = { length: 2, tracks: { Goal: { position: [[0, [0.4, 1, 0.1]], [1, [-0.4, 0.9, 0.1]], [2, [0.4, 1, 0.1]]] }, Hand: { reach: [[0, 1], [1.5, 1], [2, 1]] } } }
    let last = null
    for (let i = 0; i < 200; i++) {
      expect(distance(place(scene, 'Hand', clip, i / 100), place(scene, 'Goal', clip, i / 100))).toBeLessThan(MM)
      const elbow = place(scene, 'Lower', clip, i / 100)
      if (last) expect(distance(elbow, last)).toBeLessThan(0.03)
      last = elbow
    }
    const none = { length: 1, tracks: { Hand: { reach: [[0, 0]] } } }
    expect(place(scene, 'Hand', none)).toEqual([0, 0.45, 0].map((n) => expect.closeTo(n, 6)))
  })

  it('stays within limits; looks at things; and follows another by a part', () => {
    const turn = (scene, name, clip) => anglesOf(partsOf(at(scene, name, clip)).turn)
    const stiff = sceneOf([{ name: 'A', bone: [0, 1, 0], limits: { low: [-10, 0, 0], high: [40, 0, 0] } }])
    expect(turn(stiff, 'A', { length: 1, tracks: { A: { rotation: [[0, [170, 30, 0]]] } } })).toEqual([40, 0, 0].map((n) => expect.closeTo(n, 3)))
    const eye = sceneOf([{ name: 'Eye', bone: [0, 0, 0.1], aim: { at: [1, 0, 1] } }])
    expect(turn(eye, 'Eye')[1]).toBeCloseTo(45, 4)
    const twist = sceneOf([{ name: 'A', bone: [0, 1, 0] }, { name: 'B', bone: [0, 1, 0], copy: { of: 'A', part: 0.5, axis: 'along' } }])
    expect(turn(twist, 'B', { length: 1, tracks: { A: { rotation: [[0, [0, 80, 0]]] } } })[1]).toBeCloseTo(40, 3)
  })
})

it('a tail on a spring lags behind, is the same however one comes to a moment, and closes its loop', () => {
  const scene = sceneOf([{ name: 'Body', children: chain(4, {}, { spring: { speed: 2, calm: 0.3 } }) }])
  const clip = { length: 1, tracks: { Body: { rotation: [[0, [0, 0, 0]], [0.5, [0, 40, 0]], [1, [0, 0, 0]]] } } }
  const tip = (time) => place(scene, 'B4', clip, time)
  const there = tip(0.25)
  for (const time of [0.9, 0.1, 0.5]) tip(time)
  expect(tip(0.25)).toEqual(there)
  expect(tip(3.25)).toEqual(there.map((n) => expect.closeTo(n, 9)))
  expect(distance(tip(0), tip(1 - 1e-7))).toBeLessThan(MM / 10)
  const plain = { ...scene, objects: [{ name: 'Body', children: chain(4, {}) }] }
  expect(distance(place(plain, 'B4', clip, 0.25), there)).toBeGreaterThan(0.02)
})

// ---- how they move

describe('a figure that goes', () => {
  // slides is how far a planted foot goes over a ground that goes by as fast as is said.
  const slides = ({ scene, figure }, { act, clip }) =>
    Math.max(
      ...act.plants.map(({ bone, tip, from, to }) => {
        const spots = Array.from({ length: 9 }, (_, i) => {
          const time = from + ((to - from) * i) / 8
          const stand = at(scene, bone, clip, time)
          const [x, y, z] = tip ? moved(stand, figure.places.get(bone).object.bone) : stand.slice(12, 15)
          return [x, y, z + act.speed * time]
        })
        return Math.max(...spots.map((one) => distance(one, spots[0])))
      }),
    )
  const lowest = ({ scene, builder }, clip) => Math.min(...Array.from({ length: 8 }, (_, i) => Math.min(...cornersOf(scene, builder, clip, (clip.length * i) / 8).map(([, y]) => y))))

  it.each([['walk', 4, 1, 1.4], ['run', 4, 2.4, 3.6]])('%s: its feet stand still on the ground and never go under it, and the loop closes', (kind, off, slow, fast) => {
    const { act, clip } = clipOf(man.figure, kind)
    expect(act.speed).toBeGreaterThan(slow)
    expect(act.speed).toBeLessThan(fast)
    expect(slides(man, { act, clip })).toBeLessThan(off * MM)
    expect(lowest(man, clip)).toBeGreaterThan(-6 * MM)
    for (const bone of man.names) expect(distance(place(man.scene, bone, clip, 0), place(man.scene, bone, clip, clip.length - 1e-7)), bone).toBeLessThan(MM / 10)
  })

  it('goes as fast as it is told, and on four legs too', () => {
    const { act, clip } = clipOf(man.figure, 'walk', { speed: 0.8 })
    expect(act.speed).toBeCloseTo(0.8, 5)
    expect(slides(man, { act, clip })).toBeLessThan(4 * MM)
    for (const kind of ['walk', 'trot']) {
      const made = clipOf(hound.figure, kind)
      expect(slides(hound, made), kind).toBeLessThan(12 * MM) // a paw rolls over its round tip
      expect(lowest(hound, made.clip), kind).toBeGreaterThan(-8 * MM)
    }
  })

  it('goes on over the ground when it travels, and its feet stand still there', () => {
    const { tracks, length, play } = performed(man.figure, 'walk', { travel: true, count: 3 })
    const clip = { tracks, length, play }
    const { act } = clipOf(man.figure, 'walk')
    expect(place(man.scene, 'Hips', clip, length)[2] - place(man.scene, 'Hips', clip, 0)[2]).toBeCloseTo(act.speed * act.length * 3, 2)
    const { bone, from, to } = act.plants[0]
    for (const round of [0, 1]) expect(distance(place(man.scene, bone, clip, from + round * act.length + 1e-3), place(man.scene, bone, clip, to + round * act.length - 1e-3))).toBeLessThan(6 * MM)
  })

  it('stands, jumps, sits and strikes with its feet where they were; some of its bones do as they are told alone', () => {
    for (const kind of ['idle', 'sit', 'attack']) {
      const { clip } = clipOf(man.figure, kind)
      for (const part of [0.3, 0.6, 0.95]) for (const foot of ['Left foot', 'Right foot']) expect(distance(place(man.scene, foot, clip, clip.length * part), place(man.scene, foot)), `${kind} ${foot}`).toBeLessThan(5 * MM)
    }
    const { clip } = clipOf(man.figure, 'jump')
    expect(Math.max(...Array.from({ length: 20 }, (_, i) => place(man.scene, 'Left foot', clip, (clip.length * i) / 20)[1]))).toBeGreaterThan(0.25)
    expect(Object.keys(performed(man.figure, 'wave', { bones: ['right arm'] }).tracks).every((name) => /^Right (shoulder|upper arm|lower arm|hand)$/.test(name))).toBe(true)
    expect(() => performed(man.figure, 'idle', { speed: 2 })).toThrow(/takes no speed/)
    expect(() => performed(man.figure, 'walk', { amount: 20 })).toThrow(/1 is as usual/)
    expect(() => performed(man.figure, 'walk', { bones: ['wings'] })).toThrow(/upper body/)
  })
})

describe('poses', () => {
  const still = (scene) => ({ ...scene, clips: { it: { length: 2, play: 'once', tracks: {} } } })
  it('are told from how a bone stands at rest, about the axes of the scene, whichever way it is turned', () => {
    const turned = sceneOf([{ name: 'Whole', rotation: [0, 90, 0], children: [{ name: 'Bone', bone: [0, -1, 0], rotation: [0, 0, 30] }] }])
    const scene = posed(still(turned), 'it', [[0, { Bone: { by: [-90, 0, 0] } }], [1, { Bone: null }]])
    const [was, is] = [null, scene.clips.it].map((clip) => moved(at(scene, 'Bone', clip), [0, -1, 0]))
    expect(is).toEqual([was[0], was[2], -was[1]].map((n) => expect.closeTo(n, 4)))
    expect(moved(at(scene, 'Bone', scene.clips.it, 1), [0, -1, 0])).toEqual(was.map((n) => expect.closeTo(n, 4)))
    expect(() => posed(still(turned), 'it', [[0, { Bone: { by: [1, 0, 0], rotation: [0, 0, 0] } }]])).toThrow(/not both/)
  })

  it('change over left and right, and half a walk makes the other', () => {
    const scene = { ...man.scene, clips: { walk: clipOf(man.figure, 'walk').clip } }
    const { length } = scene.clips.walk
    const other = mirrored(scene, 'walk')
    for (const time of [0.1, 0.4]) {
      for (const bone of ['Left hand', 'Left foot', 'Head']) {
        const [x, y, z] = place(scene, bone, 'walk', time)
        expect(distance(place(other, bone.replace('Left', 'Right'), 'walk', time), [-x, y, z])).toBeLessThan(0.015)
      }
    }
    const half = copied(still(scene), 'it', [{ from: 0, clip: 'it', to: 0 }].slice(1).concat([]))
    expect(half.clips.it.tracks).toEqual({})
    const made = copied({ ...scene, clips: { ...scene.clips, it: still(scene).clips.it } }, 'it', [{ from: 0, clip: 'walk', to: 0 }, { from: 0, clip: 'walk', to: 1, mirror: true }])
    for (const foot of ['Left foot', 'Right foot']) expect(distance(place(made, foot, 'it', 1), place(made, foot, 'walk', length / 2))).toBeLessThan(0.05)
  })

  it('has one that comes in later stand at rest until then', () => {
    const scene = posed(still(man.scene), 'it', [[0, { Head: { by: [10, 0, 0] } }], [1, { Head: { by: [0, 0, 0] } }], [2, { 'Left upper arm': { by: [0, 0, 80] } }]])
    expect(scene.clips.it.tracks['Left upper arm'].rotation).toEqual([[1, [0, 0, 0]], [2, [0, 0, 80]]])
  })

  it('come later round the end of a loop, or run backwards', () => {
    const keys = [[0, [0, 0, 0]], [0.25, [0, 30, 0]], [0.75, [0, -30, 0]], [1, [0, 0, 0]]]
    const scene = { ...man.scene, clips: { it: { length: 1, tracks: { Head: { rotation: keys }, Neck: { rotation: [[0, [0, 0, 0], 'linear'], [1, [0, 360, 0]]] } } } } }
    const later = delayed(scene, 'it', [{ objects: ['head'], by: 0.2 }]).clips.it.tracks
    for (const time of [0, 0.3, 0.45, 0.95]) expect(valueAt(later.Head.rotation, time, true)[1]).toBeCloseTo(valueAt(keys, (time + 0.8) % 1, true)[1], 0)
    expect(valueAt(later.Neck.rotation, 0.5)[1]).toBeCloseTo(108, 2)
    expect(later.Neck.rotation.at(-1)[1][1] - later.Neck.rotation[0][1][1]).toBeCloseTo(360, 4)
    const wild = { ...scene, clips: { it: { length: 1, play: 'once', tracks: { Head: { rotation: [[0, [0, 0, 0], 'bounce'], [0.5, [0, 40, 0], 'ease-in'], [1, [0, 0, 0]]] } } } } }
    const back = reversed(wild, 'it').clips.it.tracks.Head.rotation
    for (const time of [0, 0.2, 0.5, 0.75, 1]) expect(valueAt(back, time)[1]).toBeCloseTo(valueAt(wild.clips.it.tracks.Head.rotation, 1 - time)[1], 0)
    expect(repeated(scene, 'it', 3).clips.it.tracks.Neck.rotation.at(-1)).toEqual([3, [0, 1080, 0]])
  })

  it('has faces blink and talk by their forms, and says what is missing', () => {
    const face = sceneOf([{ name: 'Face', shape: 'sphere', forms: { eyesClosed: { modifiers: [] }, 'mouth open': { modifiers: [] } } }, { name: 'Stone', shape: 'box' }])
    const { tracks } = faced(face, 'Face', 'blink', { length: 4 })
    const { 'form eyesClosed': lids } = tracks.Face
    expect([lids[0][1], Math.max(...lids.map(([, much]) => much)), lids.at(-1)[1]]).toEqual([0, 1, 0])
    expect(Object.keys(faced(face, 'Face', 'talk', { length: 2 }).tracks.Face)).toEqual(['form mouth open'])
    expect(() => faced(face, 'Stone', 'blink', {})).toThrow(/no form to blink/)
  })
})

// ---- files

describe('a .glb', () => {
  // trip is a scene written to a file and brought back: how far its corners are off at some times, in metres.
  async function trip(scene, builder) {
    const bytes = glbOf(scene, builder)
    const { issues } = await validator.validateBytes(new Uint8Array(bytes))
    expect(issues.messages.filter(({ severity }) => severity < 2)).toEqual([])
    const shelf = new Shelf(async () => bytes)
    const { scene: back, left } = await modelFrom(shelf, 'it.glb')
    expect(left ?? []).toEqual([])
    const again = new Builder({ load: (...of) => shelf.load(...of) })
    await again.ready(back)
    const [was, is] = [cornersOf(scene, builder), cornersOf(back, again)]
    expect(is).toHaveLength(was.length)
    // A model that is brought in stands on the ground: that is no fault of the file.
    const low = is[0].map((n, k) => n - was[0][k])
    const off = (clip, time) => {
      const [a, b] = [cornersOf(scene, builder, clip, time), cornersOf(back, again, clip, time)]
      return Math.max(...a.map((p, i) => distance(p, b[i].map((n, k) => n - low[k]))))
    }
    return { back, bytes, off }
  }

  it('has a person that walks, with springs and reaches worked out, and gives the same corners again', async () => {
    const scene = structuredClone(man.scene)
    scene.clips = { walk: clipOf(man.figure, 'walk').clip, reach: { length: 1, tracks: { Cup: { position: [[0, [0.5, 1, 0.2]], [0.5, [0.3, 1.4, 0.4]], [1, [0.5, 1, 0.2]]] } } } }
    scene.objects.push({ name: 'Cup', position: [0.5, 1, 0.2] })
    Object.assign(find(scene, 'Left hand').object, { reach: { to: 'Cup', weight: 0 } })
    scene.clips.reach.tracks['Left hand'] = { reach: [[0, 1]] }
    const { off, back, bytes } = await trip(scene, man.builder)
    expect(find(back, 'Left lower arm').object.bone).toBeDefined()
    expect(find(back, 'Body').object.skin.from).toBe('file')
    expect(off(null, 0)).toBeLessThan(MM / 100)
    for (const part of [0, 0.13, 0.37, 0.61, 0.93]) {
      expect(off('walk', scene.clips.walk.length * part)).toBeLessThan(1.5 * MM)
      expect(off('reach', part)).toBeLessThan(1.5 * MM)
    }
    const json = JSON.parse(new TextDecoder().decode(bytes.slice(20, 20 + new DataView(bytes.buffer ?? bytes).getUint32(12, true))))
    expect(json.skins[0].joints).toHaveLength(21)
    expect(json.meshes.flatMap(({ primitives }) => primitives).every(({ attributes }) => attributes.JOINTS_0 !== undefined && attributes.WEIGHTS_0 !== undefined)).toBe(true)
  })

  it('has forms by their names, at rest and as a clip moves them, also on a skin that is mirrored and sized', async () => {
    const forms = { wide: { value: 0.3, modifiers: [{ kind: 'taper', amount: 0.5 }] } }
    const scene = sceneOf([
      { name: 'Group', scale: [2, 2, 2], position: [0, 1, 0], rotation: [0, 30, 0], children: [{ name: 'Up', bone: [0, 0.5, 0], children: [{ name: 'On', bone: [0, 0.5, 0], position: [0, 0.5, 0] }] }, { name: 'Post', shape: 'tube', points: Array.from({ length: 11 }, (_, i) => [0, i / 10, 0]), radius: 0.1, forms, skin: { bones: ['Up'] } }] },
      { name: 'Face', shape: 'sphere', radius: 0.4, position: [2, 1, 0], scale: [-1, 1, 1], forms },
    ], { clips: { it: { length: 1, tracks: { On: { rotation: [[0, [0, 0, 0]], [0.5, [0, 0, 70]], [1, [0, 0, 0]]] }, Face: { 'form wide': [[0, 0.3], [0.5, 1], [1, 0.3]] }, Post: { 'form wide': [[0, 0], [1, 0]] } } } } }) // prettier-ignore
    const { off, bytes, back } = await trip(scene, await built(scene))
    const json = JSON.parse(new TextDecoder().decode(bytes.slice(20, 20 + new DataView(bytes.buffer ?? bytes).getUint32(12, true))))
    expect(json.meshes.map(({ extras }) => extras?.targetNames)).toEqual([['wide'], ['wide']])
    expect(find(back, 'Face').object.forms.wide).toMatchObject({ value: expect.closeTo(0.3, 5), from: 'wide' })
    for (const time of [0, 0.3, 0.5, 0.8]) expect(off('it', time)).toBeLessThan(1.5 * MM)
  })

  it('keeps the bones of a body that was changed after it came', async () => {
    const { back, bytes } = await trip(man.scene, man.builder)
    const scene = structuredClone(back)
    Object.assign(find(scene, 'Body').object, { modifiers: [{ kind: 'subdivide' }] })
    const shelf = new Shelf(async () => bytes)
    const builder = await built(scene, (...what) => shelf.load(...what))
    const bend = { length: 1, tracks: { 'Left lower arm': { rotation: [[0, [-90, 0, 0]]] } } }
    const [plain, finer] = [[back, new Builder({ load: (...of) => shelf.load(...of) })], [scene, builder]]
    await plain[1].ready(back)
    const box = ([of, by]) => cornersOf(of, by, bend, 0).filter(([x]) => x > 0.3).reduce((most, [, , z]) => Math.max(most, z), 0)
    expect(cornersOf(...finer).length).toBeGreaterThan(cornersOf(...plain).length * 2)
    expect(box(finer)).toBeGreaterThan(0.2)
    expect(Math.abs(box(finer) - box(plain))).toBeLessThan(0.02)
  })
})
