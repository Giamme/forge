// flesh.js: bodies that bend, as three.js draws them. The card bends them by the same matrices by which rig/bend.js does it
// for all that measure, so what is seen is what is told. Whoever points at one meets it where it is bent.
import { bodyIn, linesFor } from '../geo/build.js'
import { clamp, cross, length, mix, mul, sub, unit } from '../geo/vec.js'
import { bent, holdOf, pointsAs, spanOf } from '../rig/bend.js'
import { BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, Skeleton, SkinnedMesh, Vector3 } from '../vendor/three.js'
import { meets } from './met.js'

// held gives a geometry what a copy of a body holds on to, and what its forms do to it.
export function held(form, made, copy) {
  if (made.skin) {
    const { joints, weights } = holdOf(made, copy)
    form.setAttribute('skinIndex', new BufferAttribute(joints, 4))
    form.setAttribute('skinWeight', new BufferAttribute(weights, 4))
  }
  if (made.forms) {
    const all = Object.entries(made.forms)
    const of = (what) => all.map(([name, one]) => Object.assign(new BufferAttribute(one[what], 3), { name }))
    form.morphAttributes.position = of('positions')
    form.morphAttributes.normal = of('normals')
    form.morphTargetsRelative = true
  }
  return form
}

// Flesh is a mesh that may bend: bend(warp) gives it the form that rig/bend.js says.
export function flesh(form, made, copy, materials) {
  if (!made.skin && !made.forms) return Object.assign(new Mesh(form, materials), { raycast: meets })
  const mesh = made.skin ? new SkinnedMesh(form, materials) : new Mesh(form, materials)
  if (made.skin) {
    // The matrices take a corner to where it is in the body's own place: there is nothing else for three.js to take off.
    mesh.bindMode = 'detached'
    const bones = made.skin.bones.map(() => ({ matrixWorld: new Matrix4() }))
    mesh.bind(new Skeleton(bones, bones.map(() => new Matrix4())), new Matrix4())
  }
  mesh.frustumCulled = false // its box is that of how it was made
  mesh.raycast = (ray, hits) => meet(mesh, ray, hits)
  mesh.flesh = { made, copy, warp: null }
  return mesh
}

export function bend(mesh, warp) {
  const { flesh: own, skeleton, morphTargetInfluences: much } = mesh
  if (!own || (own.warp === null && warp === null)) return
  own.warp = warp
  skeleton?.bones.forEach(({ matrixWorld }, i) => (warp?.matrices ? matrixWorld.fromArray(warp.matrices[i]) : matrixWorld.identity()))
  if (much) {
    const now = new Map(warp?.forms)
    Object.keys(own.made.forms).forEach((name, i) => (much[i] = now.get(name) ?? 0))
  }
}

// wornBy is what a mesh shows, as it is bent; boxBy a box around that, in its own place, which may be a little wider.
export const wornBy = ({ flesh: own }) => (own.warp ? bent(own.made, own.warp, own.copy) : own.made)
export function boxBy(mesh) {
  const { flesh: own, geometry } = mesh
  if (own?.warp) return spanOf(own.made, own.warp, own.copy)
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  return { min: geometry.boundingBox.min.toArray(), max: geometry.boundingBox.max.toArray() }
}

// placesOn are the points of a body where a mesh of it has them now, in the mesh's own place. made is what the builder has
// of it, whose points they are.
export function placesOn(mesh, made) {
  const shift = made.shift ?? [0, 0, 0]
  const { points } = bodyIn(made)
  // What is drawn may be the same body in its texture, with other corners.
  const now = mesh.flesh?.warp ? pointsAs(made.mesh === mesh.flesh.made.mesh ? wornBy(mesh) : bent(made, mesh.flesh.warp, mesh.flesh.copy), bodyIn(made)) : points
  return Float64Array.from(now, (n, i) => n + shift[i % 3])
}

export function drop(mesh) {
  mesh?.skeleton?.dispose()
}

// meet is where a ray meets a body as it is bent.
const proxies = new WeakMap()
function meet(mesh, ray, hits) {
  const { made, warp } = mesh.flesh
  if (warp) {
    const { min, max } = boxBy(mesh)
    const local = ray.ray.clone().applyMatrix4(new Matrix4().copy(mesh.matrixWorld).invert())
    if (!local.intersectsBox({ min: new Vector3(...min), max: new Vector3(...max) })) return
  }
  const worn = wornBy(mesh)
  if (!proxies.has(worn)) {
    const form = new BufferGeometry().setAttribute('position', new BufferAttribute(worn.mesh.positions, 3)).setIndex(new BufferAttribute(made.mesh.index, 1))
    for (const { start, count, materialIndex } of mesh.geometry.groups) form.addGroup(start, count, materialIndex)
    proxies.set(worn, form)
  }
  const proxy = new Mesh(proxies.get(worn), mesh.material)
  proxy.matrixWorld.copy(mesh.matrixWorld)
  const own = []
  proxy.raycast(ray, own)
  for (const one of own) hits.push(Object.assign(one, { object: mesh }))
}

// ---- its edges

// endsOf says at which corner of the mesh each end of its edges is.
const ends = new WeakMap()
function endsOf(made) {
  if (ends.has(made)) return ends.get(made)
  const { positions } = made.mesh
  const size = Math.max(length(sub(made.box.max, made.box.min)), 1e-9)
  const key = (list, i) => [0, 1, 2].map((k) => Math.round((list[i + k] / size) * 2e5)).join()
  const at = new Map()
  for (let i = 0; i < positions.length; i += 3) if (!at.has(key(positions, i))) at.set(key(positions, i), i)
  const lines = linesFor(made)
  const out = Int32Array.from({ length: lines.length / 3 }, (_, i) => at.get(key(lines, i * 3)) ?? -1)
  ends.set(made, out)
  return out
}

// linesBy are the edges of a body as it is bent.
export function linesBy(mesh) {
  const { made } = mesh.flesh
  const lines = Float32Array.from(linesFor(made))
  const { positions } = wornBy(mesh).mesh
  endsOf(made).forEach((from, i) => {
    if (from >= 0) for (let k = 0; k < 3; k++) lines[i * 3 + k] = positions[from + k]
  })
  return lines
}

// ---- what holds it

// hueOf is a colour for a bone by its number, each far from those beside it.
const hueOf = (i) => new Color().setHSL((i * 0.381966 + 0.02) % 1, 0.62, i % 2 ? 0.44 : 0.6)
const HEAT = [[0, '#3a4252'], [0.02, '#33559c'], [0.35, '#2f9c86'], [0.65, '#d7b13c'], [1, '#d8402e']].map(([at, colour]) => [at, new Color(colour).toArray()])
const heat = (n) => {
  const i = Math.max(1, HEAT.findIndex(([at]) => at >= n - 1e-6))
  const [[a, from], [b, to]] = [HEAT[i - 1], HEAT[i]]
  return mix(from, to, clamp((n - a) / (b - a), 0, 1))
}

// weightsOn are colours for the corners of a body: how much one bone holds of each, or, for `all`, whose they are.
export function weightsOn(made, copy, bone) {
  const { joints, weights } = holdOf(made, copy)
  const { bones } = made.skin
  const hues = bones.map((_, i) => hueOf(i).toArray())
  const out = new Float32Array((joints.length / 4) * 3)
  for (let i = 0; i < joints.length / 4; i++) {
    let much = 0
    const colour = [0, 0, 0]
    for (let j = 0; j < 4; j++) {
      const w = weights[i * 4 + j]
      const b = joints[i * 4 + j]
      if (bones[b] === bone) much += w
      for (let k = 0; k < 3; k++) colour[k] += hues[b][k] * w
    }
    out.set(bone === 'all' ? colour : heat(much), i * 3)
  }
  return out
}

// ---- bones

// SHADE is from where the faces of a bone are light: they are drawn flat, over all else.
const SHADE = unit([0.35, 0.8, 0.5])
const [THICK, WAIST] = [0.075, 0.14] // of the length of a bone

// bonesForm is one geometry of thin pointed bones: [{ from, to, colour }].
export function bonesForm(list) {
  const [places, colours] = [[], []]
  for (const { from, to, colour } of list) {
    const way = sub(to, from)
    const long = length(way)
    if (long < 1e-9) continue
    const z = unit(way)
    const x = unit(cross(z, Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]))
    const y = cross(z, x)
    const ring = [x, y, mul(x, -1), mul(y, -1)].map((side) => side.map((n, k) => from[k] + way[k] * WAIST + n * long * THICK))
    const paint = new Color(colour)
    for (let i = 0; i < 4; i++) {
      const [a, b] = [ring[i], ring[(i + 1) % 4]]
      for (const [p, q, r] of [[from, b, a], [to, a, b]]) {
        const looks = unit(cross(sub(q, p), sub(r, p)))
        const light = 0.45 + 0.55 * Math.max(0, looks[0] * SHADE[0] + looks[1] * SHADE[1] + looks[2] * SHADE[2])
        places.push(...p, ...q, ...r)
        for (let n = 0; n < 3; n++) colours.push(paint.r * light, paint.g * light, paint.b * light)
      }
    }
  }
  return new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(places), 3)).setAttribute('color', new BufferAttribute(new Float32Array(colours), 3))
}
