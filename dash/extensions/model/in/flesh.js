// flesh.js: what of a 3D file bends: the bones that hold its bodies and the forms these turn into. A body that comes in with
// its bones keeps what its file says of it; one that comes without them is as it stands in the file.
import { cleanName, freshName } from '../doc/scene.js'
import { length, mul, round, rounded, spin, turnBack } from '../geo/vec.js'
import { BufferAttribute, Matrix4, Vector3, Vector4 } from '../vendor/three.js'

// jointsOf are the bones that some meshes hold on to, one skeleton after the other: { nodes, first }, first being the number
// of the first one of each skeleton.
export function jointsOf(meshes) {
  const [nodes, first] = [[], new Map()]
  for (const { skeleton } of meshes) {
    if (!skeleton || first.has(skeleton)) continue
    first.set(skeleton, nodes.length)
    nodes.push(...skeleton.bones)
  }
  return { nodes, first }
}

// formsOf are the forms that some meshes have, by the names of the file: a map to how much there is of each at rest.
export function formsOf(meshes) {
  const out = new Map()
  for (const { morphTargetDictionary: names, morphTargetInfluences: much } of meshes) for (const [name, i] of Object.entries(names ?? {})) if (!out.has(name)) out.set(name, round(much[i] ?? 0, 4))
  return out
}

// formsAs are those as an object says them.
export function formsAs(meshes) {
  const used = new Set()
  const all = [...formsOf(meshes)].map(([from, value]) => {
    const name = freshName(used, cleanName(/^\d+$/.test(from) ? `form ${Number(from) + 1}` : from) || 'form')
    used.add(name)
    return [name, { ...(value ? { value: Math.max(-2, Math.min(2, value)) } : {}), from }]
  })
  return all.length ? Object.fromEntries(all) : null
}

// tipOf is where the tip of a bone is, in its own place. A file of ours says it; else it is where the next bone goes on, and
// at the end of a limb about where it would end.
export function tipOf(node, size) {
  const said = node.userData.bone
  if (Array.isArray(said) && said.length === 3 && said.every(Number.isFinite) && length(said) > 0) return rounded(said, 6)
  const at = (one) => one.position.toArray()
  const next = node.children.filter((one) => one.isBone && length(at(one)) > size * 1e-5)
  const many = (one) => 1 + one.children.reduce((sum, child) => sum + (child.isBone ? many(child) : 0), 0)
  if (next.length) return rounded(at(next.reduce((a, b) => (many(b) > many(a) ? b : a))), 6)
  // As the bone before it came here, half as far.
  const own = spin(turnBack(node.quaternion.toArray()), at(node)).map((n, k) => n / (node.scale.toArray()[k] || 1))
  return rounded(node.parent?.isBone && length(own) > size * 1e-5 ? mul(own, 0.5) : [0, size * 0.03, 0], 6)
}

// Those of a file that are bones all have a name.
export function boned(three) {
  three.traverse((node) => {
    if (node.isBone && !String(node.userData.name ?? node.name ?? '').trim()) node.userData.name = 'Bone'
  })
}

// placedAs is a mesh of a file as it goes into one of ours: { geometry, matrix }, matrix being its place there. back is the
// way from the file into the part that is made of it. With flesh.skin a body stays as its bones know it, and without it is
// bent as it stands in the file; with flesh.forms it is as it is without any of its forms.
export function placedAs(mesh, geometry, back, flesh) {
  const world = mesh.matrixWorld
  const to = (matrix) => (back ? new Matrix4().multiplyMatrices(back, matrix) : matrix)
  const much = mesh.morphTargetInfluences?.some((n) => n) && !flesh?.forms ? mesh.morphTargetInfluences : null
  const bends = mesh.isSkinnedMesh && mesh.skeleton
  if (!much && !bends) return { geometry, matrix: to(world) }
  if (bends && flesh?.skin) return { geometry: much ? formed(geometry, much) : geometry, matrix: to(skinned(mesh)) }
  const own = much ? formed(geometry, much) : geometry
  return bends ? { geometry: bent(own, mesh.skeleton), matrix: to(new Matrix4()) } : { geometry: own, matrix: to(world) }
}

// skinned is where a body stands whose bones are as they were when it was bound to them: by the first of them.
const bones = (skeleton) => skeleton.bones.map((bone, i) => new Matrix4().multiplyMatrices(bone.matrixWorld, skeleton.boneInverses[i]))
const skinned = ({ skeleton }) => bones(skeleton).find((one) => Math.abs(one.determinant()) > 1e-18) ?? new Matrix4()

const withNew = (geometry, position, normal) => {
  const out = geometry.clone()
  out.setAttribute('position', new BufferAttribute(position, 3))
  out.setAttribute('normal', new BufferAttribute(normal, 3))
  return out
}

// formed is a geometry with so much of each of its forms.
function formed(geometry, much) {
  const [position, normal] = ['position', 'normal'].map((name) => {
    const { count } = geometry.attributes[name]
    const at = geometry.attributes[name]
    const out = Float32Array.from({ length: count * 3 }, (_, i) => at.getComponent(Math.floor(i / 3), i % 3))
    geometry.morphAttributes[name]?.forEach((form, f) => {
      if (much[f]) for (let i = 0; i < out.length; i++) out[i] += much[f] * (form.getComponent(Math.floor(i / 3), i % 3) - (geometry.morphTargetsRelative ? 0 : at.getComponent(Math.floor(i / 3), i % 3)))
    })
    return out
  })
  return withNew(geometry, position, normal)
}

// bent is a geometry as its bones have it, in the place of the file.
function bent(geometry, skeleton) {
  const all = bones(skeleton).map((one) => one.elements)
  const { position, normal, skinIndex, skinWeight } = geometry.attributes
  const [to, looks] = [new Float32Array(position.count * 3), new Float32Array(position.count * 3)]
  const [p, n, joint, weight] = [new Vector3(), new Vector3(), new Vector4(), new Vector4()]
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i)
    n.fromBufferAttribute(normal, i)
    joint.fromBufferAttribute(skinIndex, i)
    weight.fromBufferAttribute(skinWeight, i)
    for (let j = 0; j < 4; j++) {
      const [w, m] = [weight.getComponent(j), all[joint.getComponent(j)]]
      if (!w || !m) continue
      for (let k = 0; k < 3; k++) {
        to[i * 3 + k] += w * (m[k] * p.x + m[4 + k] * p.y + m[8 + k] * p.z + m[12 + k])
        looks[i * 3 + k] += w * (m[k] * n.x + m[4 + k] * n.y + m[8 + k] * n.z)
      }
    }
  }
  return withNew(geometry, to, looks)
}

// fleshOf is what a mesh of ours that is made of `found` ([{ mesh, geometry, matrix }]) holds on to and turns into: { skin:
// { joints, weights, binds, names }, forms: { name: { positions, normals } } }, each only where it is asked for. binds are the
// ways from the mesh into the place of each bone.
export function fleshOf(found, count, flesh) {
  const out = {}
  const meshes = found.map(({ mesh }) => mesh)
  const v = new Vector4()
  if (flesh.skin && meshes.some(({ skeleton }) => skeleton)) {
    const { nodes, first } = jointsOf(meshes)
    const [joints, weights] = [new Uint16Array(count * 4), new Float32Array(count * 4)]
    const binds = []
    let base = 0
    for (const { mesh, geometry, matrix } of found) {
      const { position, skinIndex, skinWeight } = geometry.attributes
      const from = first.get(mesh.skeleton) ?? 0
      if (mesh.skeleton) {
        const back = matrix.clone().invert()
        mesh.skeleton.boneInverses.forEach((one, i) => (binds[from + i] ??= new Matrix4().multiplyMatrices(one, back).toArray()))
      }
      for (let i = 0; i < position.count; i++) {
        const to = (base + i) * 4
        if (!mesh.skeleton) {
          weights[to] = 1
          continue
        }
        v.fromBufferAttribute(skinWeight, i)
        const sum = v.x + v.y + v.z + v.w || 1
        for (let j = 0; j < 4; j++) {
          weights[to + j] = v.getComponent(j) / sum
          joints[to + j] = from + skinIndex.getComponent(i, j)
        }
      }
      base += position.count
    }
    out.skin = { joints, weights, binds, names: nodes.length }
  }
  if (flesh.forms) {
    out.forms = {}
    for (const name of formsOf(meshes).keys()) {
      const one = { positions: new Float32Array(count * 3), normals: new Float32Array(count * 3) }
      let base = 0
      for (const { mesh, geometry, matrix } of found) {
        const i = mesh.morphTargetDictionary?.[name]
        if (i !== undefined) goes(geometry, i, matrix, one, base * 3)
        base += geometry.attributes.position.count
      }
      out.forms[name] = one
    }
  }
  return out
}

// goes writes how far the corners of a geometry go for one of its forms, and how their normals turn with them.
function goes(geometry, i, matrix, { positions, normals }, base) {
  const { position, normal } = geometry.attributes
  const [to, looks] = [geometry.morphAttributes.position[i], geometry.morphAttributes.normal?.[i]]
  const relative = geometry.morphTargetsRelative
  const [p, q, n, m] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()]
  let turned = null
  if (!looks) {
    // It does not say how light falls on it then: that comes of where its corners go.
    const other = geometry.clone()
    other.setAttribute('position', new BufferAttribute(Float32Array.from({ length: position.count * 3 }, (_, k) => to.getComponent(Math.floor(k / 3), k % 3) + (relative ? position.getComponent(Math.floor(k / 3), k % 3) : 0)), 3))
    const still = geometry.clone()
    for (const one of [other, still]) one.computeVertexNormals()
    turned = [still.attributes.normal, other.attributes.normal]
  }
  for (let k = 0; k < position.count; k++) {
    p.fromBufferAttribute(position, k)
    q.fromBufferAttribute(to, k)
    if (relative) q.add(p)
    q.applyMatrix4(matrix).sub(p.applyMatrix4(matrix)).toArray(positions, base + k * 3)
    n.fromBufferAttribute(normal, k)
    if (looks) {
      m.fromBufferAttribute(looks, k)
      if (relative) m.add(n)
    } else m.fromBufferAttribute(turned[1], k).sub(p.fromBufferAttribute(turned[0], k)).add(n)
    m.transformDirection(matrix).sub(n.transformDirection(matrix)).toArray(normals, base + k * 3)
  }
}
