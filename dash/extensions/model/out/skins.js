// skins.js: what bends, for a .glb: bones as joints, whose a corner is and how much, forms as morph targets, and all that
// bones do by themselves as keys, since other programs know nothing of it.
import { baked, placeIn, poseAt, sampled } from '../anim/clip.js'
import { poseOf } from '../anim/pose.js'
import { alike } from '../doc/fields.js'
import { atRest, formOf, kindOf, walk } from '../doc/scene.js'
import { matrixOf, product, turnOf } from '../geo/vec.js'
import { Bends, bindsOf, holdOf } from '../rig/bend.js'
import { doesIn, solved } from '../rig/solve.js'

const [BYTE, SHORT] = [5121, 5123]
const FLIP = matrixOf([0, 0, 0], [0, 0, 0, 1], [-1, 1, 1])
const det = (m) => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5])

export class Skins {
  constructor(scene, builder) {
    Object.assign(this, { scene, builder })
    this.rest = solved(scene, null)
    this.bends = new Bends(scene, this.rest)
    this.bodies = [] // those that bend, which come last: their bones may stand anywhere in the scene
    this.bones = new Map() // a bone -> the nodes it is, each with the copies of what it lies in
    this.wears = new Map() // a body with forms -> the nodes that have its mesh
  }

  // at is an object as it stands at rest, with what its bones do by themselves.
  at = (object) => (this.rest?.[object.name] ? { ...object, ...this.rest[object.name] } : object)

  bone(object, node, path) {
    if (kindOf(object) === 'bone') this.bones.set(object.name, [...(this.bones.get(object.name) ?? []), { node, path }])
  }

  wear(object, node) {
    this.wears.set(object.name, [...(this.wears.get(object.name) ?? []), node])
  }

  // body keeps one that bends for later: { object, made, copy, path, matrix, material }.
  body(one) {
    this.bodies.push(one)
  }

  // jointsOf are the nodes of the bones of a body, or null where a file cannot say how it goes along with them: it is there
  // several times and its bones are not.
  jointsOf({ made, path }) {
    const own = new Map(path)
    const joints = made.skin.bones.map((name) => this.bones.get(name)?.find((one) => one.path.every(([over, copy]) => (own.has(over) ? own.get(over) === copy : copy === 0))))
    if (joints.some((one) => !one)) return null
    const shared = new Set(joints[0].path.map(([name]) => name))
    return path.some(([name, copy]) => copy && !shared.has(name)) ? null : joints.map(({ node }) => node)
  }

  // nodes makes a node of its own for each body that bends, as the format wants it: beside all others, standing nowhere.
  // mesh(object, made, material, hold) gives the number of a mesh. It gives the nodes that are new at the top.
  nodes({ pack, doc, mesh, roots }) {
    const out = []
    const known = new Map()
    for (const one of this.bodies) {
      const { object, made, copy, matrix, material } = one
      const name = copy ? `${object.name} (${copy + 1})` : object.name
      const joints = this.jointsOf(one)
      if (!joints) {
        out.push(doc.nodes.push({ name, matrix, mesh: mesh(object, this.bends.worn(object, made, copy), material) }) - 1)
        continue
      }
      const all = bindsOf(this.scene, object, made)
      const binds = all[copy] ?? all[0]
      // Whoever draws a skin does not ask how its node stands: what is mirrored has to be so in its mesh.
      const flip = det(binds[0]) < 0
      const places = Float32Array.from(binds.flatMap((bind) => (flip ? product(bind, FLIP) : bind).map((n, i) => (i % 4 === 3 ? Number(i === 15) : n))))
      const key = `${joints.join()}|${places.join()}`
      if (!known.has(key)) known.set(key, doc.skins.push({ name: `${name} skin`, inverseBindMatrices: pack.accessor(places, 'MAT4'), joints, ...rootOf(doc, joints, roots) }) - 1)
      const node = doc.nodes.push({ name, mesh: mesh(object, made, material, { copy, flip }), skin: known.get(key) }) - 1
      if (made.forms) this.wear(object, node)
      out.push(node)
    }
    return out
  }

  // moves are the movements of a clip that no key says: how bones stand that do something by themselves, and how much there
  // is of the forms of a body, all of them at once. [{ node, path, type, moments }]
  moves(clip, bent) {
    const out = []
    for (const [name, moments] of bent) for (const { node } of this.bones.get(name) ?? []) out.push({ node, path: 'rotation', type: 'VEC4', moments })
    for (const [name, nodes] of this.wears) {
      const tracks = Object.entries(clip.tracks[name] ?? {}).filter(([field]) => formOf(field))
      if (!tracks.length) continue
      const { object } = this.objectOf(name)
      const lines = Object.keys(object.forms).map((form) => {
        const keys = clip.tracks[name][`form ${form}`]
        return keys ? baked(clip, `form ${form}`, keys) : [{ time: 0, value: atRest(object, `form ${form}`) }]
      })
      const times = [...new Set(lines.flatMap((line) => line.map(({ time }) => time)))].sort((a, b) => a - b)
      const moments = times.map((time) => ({ time, value: lines.map((line) => between(line, time)) }))
      for (const node of nodes) out.push({ node, path: 'weights', type: 'SCALAR', moments })
    }
    return out
  }

  // bent are the bones that stand otherwise in a clip than its keys say.
  bent(clip) {
    if (!doesIn(this.scene)) return new Map()
    const known = new Map()
    const at = (seconds) => {
      if (!known.has(seconds)) known.set(seconds, poseOf(this.scene, clip, seconds) ?? {})
      return known.get(seconds)
    }
    const out = new Map()
    const whole = clip.length * (clip.play === 'swing' ? 2 : 1)
    const looks = Array.from({ length: 40 }, (_, i) => (whole * (i + 0.37)) / 40)
    for (const name of this.bones.keys()) {
      const { object } = this.objectOf(name)
      const rotation = (pose) => pose?.[name]?.rotation ?? object.rotation ?? [0, 0, 0]
      if (looks.every((time) => alike(rotation(at(time)), rotation(poseAt(clip, placeIn(clip, time)))))) continue
      const moments = sampled(clip, (seconds) => turnOf(rotation(at(seconds))))
      const rest = turnOf(this.at(object).rotation ?? [0, 0, 0])
      if (moments.length > 1 || Math.abs(moments[0].value.reduce((sum, n, k) => sum + n * rest[k], 0)) < 1 - 1e-9) out.set(name, moments)
    }
    return out
  }

  objectOf(name) {
    if (!this.objects) {
      this.objects = new Map()
      walk(this.scene, (object) => void this.objects.set(object.name, { object }))
    }
    return this.objects.get(name)
  }
}

// between is what a line through moments says at a time.
function between(line, time) {
  const i = line.findIndex((one) => one.time >= time)
  const value = (one) => [one.value].flat()[0]
  if (i <= 0) return value(line.at(i))
  const [a, b] = [line[i - 1], line[i]]
  return value(a) + ((value(b) - value(a)) * (time - a.time)) / (b.time - a.time)
}

// rootOf is the node that all joints hang on. Where there is none, all that holds them is put in a group.
function rootOf(doc, joints, roots) {
  const up = new Map(doc.nodes.flatMap(({ children = [] }, i) => children.map((child) => [child, i])))
  const lineOf = (node) => {
    const line = [node]
    while (up.has(line[0])) line.unshift(up.get(line[0]))
    return line
  }
  const lines = joints.map(lineOf)
  if (lines.some(([top]) => top !== lines[0][0])) {
    const tops = [...new Set(lines.map(([top]) => top))]
    const skeleton = doc.nodes.push({ name: 'Skeleton', children: tops }) - 1
    roots.splice(0, roots.length, ...roots.filter((one) => !tops.includes(one)), skeleton)
    return { skeleton }
  }
  let i = 0
  while (lines.every((line) => line[i + 1] !== undefined && line[i + 1] === lines[0][i + 1])) i++
  return { skeleton: lines[0][i] }
}

// ---- meshes

// flipped is a body in a mirror, for one that is mirrored where it stands.
const flips = new WeakMap()
export function flipped(made) {
  if (!flips.has(made)) {
    const turn = (list) => list.map((n, i) => (i % 3 ? n : -n))
    const { mesh, forms } = made
    flips.set(made, {
      ...made,
      key: `${made.key}|flipped`,
      mesh: { ...mesh, positions: turn(mesh.positions), normals: turn(mesh.normals), index: mesh.index.map((_, i) => mesh.index[i % 3 === 1 ? i + 1 : i % 3 === 2 ? i - 1 : i]) },
      ...(forms ? { forms: Object.fromEntries(Object.entries(forms).map(([name, one]) => [name, { positions: turn(one.positions), normals: turn(one.normals) }])) } : {}),
    })
  }
  return flips.get(made)
}

// holding are the attributes of a mesh that say which bones its corners go with.
export function holding(made, copy, pack) {
  const { joints, weights } = holdOf(made, copy)
  const small = made.skin.bones.length <= 256
  const [on, much] = [new (small ? Uint8Array : Uint16Array)(joints.length), new Float32Array(weights.length)]
  for (let i = 0; i < weights.length; i += 4) {
    let [sum, most] = [0, 0]
    for (let j = 0; j < 4; j++) {
      sum += weights[i + j]
      if (weights[i + j] > weights[i + most]) most = j
    }
    let rest = 1
    for (let j = 0; j < 4; j++) {
      if (!(weights[i + j] > 0)) continue
      on[i + j] = joints[i + j]
      if (j !== most) rest -= much[i + j] = weights[i + j] / sum
    }
    much[i + most] = rest // so that they are one to the last digit
  }
  return { JOINTS_0: pack.accessor(on, 'VEC4', { target: 34962, componentType: small ? BYTE : SHORT }), WEIGHTS_0: pack.accessor(much, 'VEC4', { target: 34962 }) }
}

// formsOf are the forms of a mesh: { targets, weights, names }, or null.
export function formsOf(object, made, pack) {
  if (!made.forms) return null
  const names = Object.keys(made.forms)
  return {
    names,
    weights: names.map((name) => atRest(object, `form ${name}`)),
    targets: names.map((name) => ({ POSITION: pack.accessor(made.forms[name].positions, 'VEC3', { target: 34962, bounds: true }), NORMAL: pack.accessor(made.forms[name].normals, 'VEC3', { target: 34962 }) })),
  }
}

