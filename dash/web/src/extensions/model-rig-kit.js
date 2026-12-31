// model-rig-kit.js: a person and a dog of soft joined limbs, with bones that were found in them, for the tests of bones.
import { figureIn } from '../../../extensions/model/anim/figure.js'
import { poseOf } from '../../../extensions/model/anim/pose.js'
import { placed } from '../../../extensions/model/geo/build.js'
import { moved } from '../../../extensions/model/geo/vec.js'
import { begun, bodiesOf, held as holding } from '../../../extensions/model/rig/setup.js'
import { built, sceneOf } from './model-kit.js'

export const tube = (name, points, radius) => ({ name, shape: 'tube', points, radius, round: true, sides: 12 })
const join = (children) => ({ name: 'Body', join: 'union', blend: 0.03, detail: 'low', children })
export const sides = (make) => [['L', 1], ['R', -1]].flatMap(([side, m]) => make(side, ([x, y, z]) => [x * m, y, z]))

export const JOINTS = { shoulder: [0.185, 1.42, 0], elbow: [0.36, 1.19, 0], wrist: [0.51, 0.98, 0.02], hip: [0.105, 0.95, 0], knee: [0.105, 0.5, 0.01], ankle: [0.105, 0.08, -0.01] }
// person is one of 1.77 m, its arms 37 degrees from its sides.
export const person = (more = {}) => ({
  ...join([
    { name: 'Belly', shape: 'capsule', radius: 0.14, height: 0.62, position: [0, 1.18, 0], scale: [1.1, 1, 0.75] },
    { name: 'Hip', shape: 'sphere', radius: 0.15, position: [0, 0.96, 0], scale: [1.1, 0.8, 0.85] },
    { name: 'Nape', shape: 'capsule', radius: 0.055, height: 0.2, position: [0, 1.52, 0] },
    { name: 'Skull', shape: 'sphere', radius: 0.11, position: [0, 1.66, 0.015], scale: [0.9, 1.1, 1] },
    ...sides((side, at) => [
      tube(`${side} arm`, [at([0.12, 1.43, 0]), at(JOINTS.shoulder), at(JOINTS.elbow), at(JOINTS.wrist), at([0.6, 0.84, 0.03])], [0.055, 0.052, 0.042, 0.034, 0.028]),
      tube(`${side} leg`, [at(JOINTS.hip), at(JOINTS.knee), at(JOINTS.ankle)], [0.085, 0.058, 0.042]),
      { name: `${side} shoe`, shape: 'box', size: [0.09, 0.07, 0.25], bevel: 0.03, position: at([0.105, 0.036, 0.05]) },
    ]),
  ]),
  ...more,
})
export const dog = () =>
  join([
    tube('Trunk', [[0, 0.5, -0.32], [0, 0.49, 0], [0, 0.52, 0.28]], [0.11, 0.115, 0.13]),
    tube('Throat', [[0, 0.55, 0.3], [0, 0.72, 0.42]], [0.085, 0.07]),
    { name: 'Skull', shape: 'sphere', radius: 0.09, position: [0, 0.76, 0.46] },
    tube('Snout', [[0, 0.75, 0.5], [0, 0.73, 0.64]], [0.055, 0.035]),
    tube('Rump', [[0, 0.54, -0.4], [0, 0.6, -0.55], [0, 0.72, -0.66]], [0.035, 0.028, 0.012]),
    ...sides((side, at) => [
      tube(`${side} fore`, [at([0.075, 0.45, 0.27]), at([0.08, 0.24, 0.25]), at([0.08, 0.05, 0.28])], [0.06, 0.035, 0.028]),
      { name: `${side} fore paw`, shape: 'sphere', radius: 0.042, scale: [0.9, 0.7, 1.3], position: at([0.08, 0.029, 0.3]) },
      tube(`${side} hind`, [at([0.075, 0.46, -0.3]), at([0.085, 0.27, -0.24]), at([0.085, 0.14, -0.36]), at([0.085, 0.05, -0.33])], [0.075, 0.045, 0.026, 0.026]),
      { name: `${side} hind paw`, shape: 'sphere', radius: 0.042, scale: [0.9, 0.7, 1.3], position: at([0.085, 0.029, -0.31]) },
    ]),
  ])

// rigged is a scene of objects in which a skeleton was found, and the bodies hold on to it: { scene, builder, figure, root,
// names }.
export async function rigged(kind, objects, more = {}) {
  const bare = sceneOf(objects)
  const builder = await built(bare)
  const bodies = bodiesOf(bare)
  const { scene: boned, root, names, notes } = begun(bare, builder, { kind, bodies, ...more })
  await builder.ready(boned)
  const { scene, bends, held } = await holding(boned, builder, (next) => builder.ready(next), { bodies, root })
  await builder.ready(scene)
  return { scene, builder, root, names, notes, bends, held, figure: figureIn(scene, root, placed(scene, builder)) }
}

// cornersOf are the corners of all bodies of a scene at a moment of a clip, in the scene, the bodies by their names.
export const cornersOf = (scene, builder, clip = null, time = 0) =>
  placed(scene, builder, poseOf(scene, clip, time)).toSorted((a, b) => (a.object.name < b.object.name ? -1 : 1)).flatMap(({ made, matrix }) => {
    const { positions = [] } = made?.mesh ?? {}
    return Array.from({ length: positions.length / 3 }, (_, i) => moved(matrix, [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]))
  })
