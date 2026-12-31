// bend.js: a body as its bones and its forms have it in a pose. Whoever measures, checks, points at or prints it asks here;
// the view gives the same matrices to the graphics card, and a .glb says them to other programs, so all see one body.
// A body goes where its bones go and nowhere else, as the format of a .glb has it: where it stands itself only says where
// it was when it was bound to them.
import { NOTHING, SAME, boxJoin, boxOf, inverse, isNothing, product } from '../geo/vec.js'
import { Stand, copyIn, placesIn, restOf } from './rest.js'

const KEPT = 6 // poses of one body that are kept
const NEAR = 1e-7

// bindsOf is the way from each copy of a body into the place of each of its bones, at rest.
const binds = new WeakMap() // a skin -> for a scene, those
export function bindsOf(scene, object, made) {
  const { skin } = made
  if (skin.binds) return [skin.binds]
  const known = binds.get(skin)
  if (known?.scene === scene) return known.all
  const rest = restOf(scene)
  const back = skin.bones.map((name) => (rest.places.has(name) ? inverse(rest.of(name)) : null))
  const all = copyIn(object, rest).map((matrix) => back.map((one) => one && product(one, matrix)))
  binds.set(skin, { scene, all })
  return all
}

const isSame = (m) => m.every((n, i) => Math.abs(n - (i % 5 ? 0 : 1)) < NEAR)

// Bends is how all bodies of a scene are bent in a pose, which is as solve.js leaves it.
export class Bends {
  constructor(scene, pose = null) {
    this.scene = scene
    this.pose = pose
    this.stand = pose ? new Stand(scene, pose) : restOf(scene)
  }

  // of is how a copy of a body is bent: { matrices, forms }, matrices one for each of its bones, or null where none moves
  // it, and forms [[name, much]] those of which there is some. It is null for a body that is as it was made.
  of(object, made, copy = 0) {
    if (!made?.skin && !made?.forms) return null
    const forms = Object.keys(made.forms ?? {}).flatMap((name) => {
      const much = this.pose?.[object.name]?.[`form ${name}`] ?? object.forms?.[name]?.value ?? 0
      return Math.abs(much) > 1e-6 ? [[name, much]] : []
    })
    const matrices = made.skin ? this.matrices(object, made, copy) : null
    return matrices || forms.length ? { matrices, forms } : null
  }

  matrices(object, made, copy) {
    if (!placesIn(this.scene).has(object.name)) return null
    const now = inverse(copyIn(object, this.stand)[copy] ?? [])
    if (!now) return null
    const all = bindsOf(this.scene, object, made)
    const bind = all[copy] ?? all[0]
    const out = made.skin.bones.map((name, i) => {
      const at = bind[i] && this.stand.of(name)
      return at ? product(product(now, at), bind[i]) : SAME
    })
    return out.every(isSame) ? null : out
  }

  // worn is a body with its mesh as it is bent.
  worn(object, made, copy = 0) {
    const warp = this.of(object, made, copy)
    return warp ? bent(made, warp, copy) : made
  }
}

// holdOf is what the corners of a copy of a body hold on to: { joints, weights }.
export const holdOf = ({ skin }, copy = 0) => skin.more?.[copy - 1] ?? skin

const kept = new WeakMap()

// bent is what was made with its mesh in the form that a warp gives it.
export function bent(made, warp, copy = 0) {
  const key = `${copy}|${warp.forms.join()}|${warp.matrices?.map((m) => m.map((n) => Math.round(n * 1e7)).join()).join() ?? ''}`
  const known = kept.get(made) ?? kept.set(made, new Map()).get(made)
  let out = known.get(key)
  if (!out) {
    const { body: _, lines: __, form: ___, packed: ____, ...rest } = made
    const mesh = { ...made.mesh, ...warped(made, warp, copy) }
    out = { ...rest, mesh, box: boxOf(mesh.positions), key: `${made.key}|${known.size}|${key.length}${key.slice(-60)}`, bent: made }
    if (known.size >= KEPT) known.delete(known.keys().next().value)
  } else known.delete(key)
  known.set(key, out)
  return out
}

// warped is where the corners of a mesh are, and how their normals stand.
export function warped(made, { matrices, forms }, copy = 0) {
  let { positions, normals } = made.mesh
  if (forms.length) {
    positions = Float32Array.from(positions)
    normals = Float32Array.from(normals)
    for (const [name, much] of forms) {
      const form = made.forms[name]
      for (let i = 0; i < positions.length; i++) {
        positions[i] += form.positions[i] * much
        normals[i] += form.normals[i] * much
      }
    }
    even(normals)
  }
  if (!matrices) return { positions, normals }
  const flat = new Float64Array(matrices.length * 16)
  matrices.forEach((m, b) => flat.set(m, b * 16))
  const { joints, weights } = holdOf(made, copy)
  const [to, looks] = [new Float32Array(positions.length), new Float32Array(positions.length)]
  const m = new Float64Array(12)
  for (let i = 0, k = 0; i < positions.length; i += 3, k += 4) {
    m.fill(0)
    for (let j = 0; j < 4; j++) {
      const much = weights[k + j]
      if (!much) continue
      const b = joints[k + j] * 16
      for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) m[c * 3 + r] += flat[b + c * 4 + r] * much
    }
    const [x, y, z] = [positions[i], positions[i + 1], positions[i + 2]]
    const [u, v, w] = [normals[i], normals[i + 1], normals[i + 2]]
    for (let r = 0; r < 3; r++) {
      to[i + r] = m[r] * x + m[3 + r] * y + m[6 + r] * z + m[9 + r]
      looks[i + r] = m[r] * u + m[3 + r] * v + m[6 + r] * w
    }
  }
  even(looks)
  return { positions: to, normals: looks }
}

function even(normals) {
  for (let i = 0; i < normals.length; i += 3) {
    const size = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1
    for (let k = 0; k < 3; k++) normals[i + k] /= size
  }
}

// ---- a box around it, without looking at every corner

// cornersFor says for each point of a body at which corner of its mesh it is, or -1: a mesh of ours says of its corners which
// points they are, and one from a file is asked by where they lie.
const corners = new WeakMap() // a mesh -> that
function cornersFor({ points }, { mesh, shift = [0, 0, 0] }) {
  if (corners.has(mesh)) return corners.get(mesh)
  const count = points.length / 3
  const out = new Int32Array(count).fill(-1)
  const { from, positions } = mesh
  if (from?.length === positions.length / 3) {
    for (let i = from.length - 1; i >= 0; i--) out[from[i]] = i
  } else {
    const box = boxOf(positions)
    const step = Math.max(...[0, 1, 2].map((k) => box.max[k] - box.min[k]), 1e-6) * 2e-6
    const key = (x, y, z) => `${Math.round(x / step)},${Math.round(y / step)},${Math.round(z / step)}`
    const at = new Map()
    for (let i = positions.length / 3 - 1; i >= 0; i--) at.set(key(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]), i)
    for (let p = 0; p < count; p++) out[p] = at.get(key(points[p * 3] + shift[0], points[p * 3 + 1] + shift[1], points[p * 3 + 2] + shift[2])) ?? -1
  }
  corners.set(mesh, out)
  return out
}

// pointsAs are the points of a body as it is bent, in the place where its changes work. body is the one at rest.
export function pointsAs(made, body) {
  const { mesh, shift = [0, 0, 0], bent: rest } = made
  const out = Float64Array.from(body.points)
  if (!rest) return out
  cornersFor(body, rest).forEach((corner, p) => {
    if (corner >= 0) for (let k = 0; k < 3; k++) out[p * 3 + k] = mesh.positions[corner * 3 + k] - shift[k]
  })
  return out
}

const spans = new WeakMap()

// spansOf are the boxes of what each bone holds, one for a body without bones: [{ box, forms: { name: box } }], where the
// box of a form is how far that takes its corners.
function spansOf(made, copy) {
  const hold = made.skin ? holdOf(made, copy) : null
  const key = hold ?? made
  if (spans.has(key)) return spans.get(key)
  const { positions } = made.mesh
  const names = Object.keys(made.forms ?? {})
  const all = Array.from({ length: made.skin?.bones.length ?? 1 }, () => ({ box: open(), forms: Object.fromEntries(names.map((name) => [name, open()])) }))
  const take = (one, i) => {
    widen(one.box, positions, i)
    for (const name of names) widen(one.forms[name], made.forms[name].positions, i)
  }
  for (let i = 0; i < positions.length / 3; i++) {
    if (!hold) take(all[0], i)
    else for (let j = 0; j < 4; j++) if (hold.weights[i * 4 + j] > 0) take(all[hold.joints[i * 4 + j]], i)
  }
  spans.set(key, all)
  return all
}
const open = () => ({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] })
function widen({ min, max }, list, i) {
  for (let k = 0; k < 3; k++) {
    const n = list[i * 3 + k]
    if (n < min[k]) min[k] = n
    if (n > max[k]) max[k] = n
  }
}

// spanOf is a box that a bent body does not leave, in its own place. It may be a little wider than the body is.
export function spanOf(made, warp, copy = 0) {
  if (!warp) return made.box
  let out = NOTHING
  spansOf(made, copy).forEach(({ box, forms }, b) => {
    if (isNothing(box)) return
    const [min, max] = [box.min.slice(), box.max.slice()]
    for (const [name, much] of warp.forms) {
      for (let k = 0; k < 3; k++) {
        const ends = [forms[name].min[k] * much, forms[name].max[k] * much]
        min[k] += Math.min(...ends, 0)
        max[k] += Math.max(...ends, 0)
      }
    }
    const m = warp.matrices?.[b]
    if (!m) return void (out = boxJoin(out, { min, max }))
    const [low, high] = [m.slice(12, 15), m.slice(12, 15)]
    for (let c = 0; c < 3; c++) {
      for (let r = 0; r < 3; r++) {
        const [a, z] = [m[c * 4 + r] * min[c], m[c * 4 + r] * max[c]]
        low[r] += Math.min(a, z)
        high[r] += Math.max(a, z)
      }
    }
    out = boxJoin(out, { min: low, max: high })
  })
  return out
}
