// join.js: solid bodies made one: joined, cut from one another, what they share, or the skin around them. Manifold
// does it for hard edges, and field.js for those that run softly into one another. It takes a tree of nodes, each with
// a name and a matrix that puts it in its parent's place:
//   a leaf   { name, matrix, mesh, material, shape: { kind, fields }, changed }
//   a join   { name, matrix, join: union | subtract | intersect | hull, blend, detail, children }
// and gives a mesh whose runs are of the materials of the leaves they came from.
import { fieldOf, slopeOf } from './field.js'
import { boxSize, isNothing } from './vec.js'

const NUMBERS = 8 // of a corner: its place, its normal, its uv

export const JOINS = {
  union: { label: 'Join', about: 'makes one body of them' },
  subtract: { label: 'Cut', about: 'takes the others away from the first' },
  intersect: { label: 'Overlap', about: 'leaves what all of them share' },
  hull: { label: 'Wrap', about: 'makes the tightest skin around them all' },
}

// joined makes a node one mesh. `kit` is Manifold's module, ready. colourOf(material) gives a material's colour as
// three linear numbers: soft joins of several materials run from one colour into the other.
export function joined(kit, node, colourOf = () => [1, 1, 1]) {
  if (node.join !== 'hull' && node.blend > 0) return blended(kit, node, colourOf)
  const owned = []
  const own = (one) => {
    owned.push(one)
    return one
  }
  try {
    const materials = new Map()
    const body = solidOf(kit, node, own, materials, colourOf)
    if (body.isEmpty()) return empty()
    return meshOf(body.getMesh(), materials, node)
  } finally {
    for (const one of owned) one.delete()
  }
}

const empty = () => ({ positions: new Float32Array(), normals: new Float32Array(), uvs: new Float32Array(), index: new Uint32Array(), runs: [] })

// solidOf is a node as a Manifold, in the place of its parent when it has a matrix.
function solidOf(kit, node, own, materials, colourOf, top = true) {
  let body
  if (!node.join) body = own(solid(kit, node.mesh, node, materials))
  else if (!top && node.join !== 'hull' && node.blend > 0) body = own(solid(kit, blended(kit, { ...node, matrix: null }, colourOf), node, materials))
  else {
    const parts = node.children.map((child) => solidOf(kit, child, own, materials, colourOf, false))
    if (!parts.length) throw new Error(`${node.name} has nothing in it to join`)
    if (node.join === 'hull') {
      const skin = own(kit.Manifold.hull(parts))
      const id = kit.Manifold.reserveIDs(1)
      materials.set(id, node.material ?? firstMaterial(node))
      body = own(own(skin.asOriginal(id)).calculateNormals(35))
    } else if (parts.length === 1) body = parts[0]
    else body = own(kit.Manifold[{ union: 'union', subtract: 'difference', intersect: 'intersection' }[node.join]](parts))
  }
  return node.matrix && !top ? own(body.transform(node.matrix)) : body
}

const firstMaterial = (node) => (node.children ? node.children.map(firstMaterial).find((one) => one !== undefined && one !== null) ?? null : node.material)

function solid(kit, mesh, node, materials) {
  if (!mesh.index.length) throw new Error(`${node.name} is empty`)
  const count = mesh.positions.length / 3
  const corners = new Float32Array(count * NUMBERS)
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      corners[i * NUMBERS + k] = mesh.positions[i * 3 + k]
      corners[i * NUMBERS + 3 + k] = mesh.normals[i * 3 + k]
    }
    corners[i * NUMBERS + 6] = mesh.uvs[i * 2]
    corners[i * NUMBERS + 7] = mesh.uvs[i * 2 + 1]
  }
  const runs = mesh.runs.length ? mesh.runs : [{ start: 0, count: mesh.index.length, material: node.material }]
  const first = kit.Manifold.reserveIDs(runs.length)
  runs.forEach((run, i) => materials.set(first + i, run.material ?? node.material ?? null))
  // Corners that stand at one place with other normals are one point of the body: merge says which.
  const whole = new kit.Mesh({
    numProp: NUMBERS,
    vertProperties: corners,
    triVerts: mesh.index,
    runIndex: Uint32Array.from([...runs.map((run) => run.start), mesh.index.length]),
    runOriginalID: Uint32Array.from(runs.map((_, i) => first + i)),
    runFlags: Uint8Array.from(runs.map(() => 2)), // the three numbers after the place are a normal
  }).merge()
  try {
    return new kit.Manifold(whole)
  } catch {
    throw new Error(`${node.name} is not closed, so it has no inside to join: give it a thickness, or a face where it is open`)
  }
}

// meshOf is Manifold's mesh in our own form, with runs of one material side by side.
function meshOf(out, materials, node) {
  const count = out.vertProperties.length / out.numProp
  const positions = new Float32Array(count * 3)
  const normals = new Float32Array(count * 3)
  const uvs = new Float32Array(count * 2)
  for (let i = 0; i < count; i++) {
    const at = i * out.numProp
    for (let k = 0; k < 3; k++) {
      positions[i * 3 + k] = out.vertProperties[at + k]
      normals[i * 3 + k] = out.numProp > 5 ? out.vertProperties[at + 3 + k] : 0
    }
    if (out.numProp >= NUMBERS) {
      uvs[i * 2] = out.vertProperties[at + 6]
      uvs[i * 2 + 1] = out.vertProperties[at + 7]
    }
  }
  const of = new Map()
  for (let run = 0; run < out.runOriginalID.length; run++) {
    const material = node.material ?? materials.get(out.runOriginalID[run]) ?? null
    const part = out.triVerts.subarray(out.runIndex[run], out.runIndex[run + 1])
    of.set(material, [...(of.get(material) ?? []), part])
  }
  const index = new Uint32Array(out.triVerts.length)
  const runs = []
  let start = 0
  for (const [material, parts] of of) {
    const from = start
    for (const part of parts) {
      index.set(part, start)
      start += part.length
    }
    if (start > from) runs.push({ start: from, count: start - from, material })
  }
  return { positions, normals, uvs, index, runs }
}

// ---- soft joins ----------------------------------------------------------------------------------------------

const MOST = 700_000 // places where the distance is asked

function blended(kit, node, colourOf) {
  const rough = fieldOf({ ...node, matrix: null })
  if (isNothing(rough.box)) return empty()
  const size = boxSize(rough.box)
  const large = Math.max(...size)
  const fine = { low: 40, normal: 72, high: 120 }[node.detail] ?? 72 * (Number(node.detail) || 1)
  // As fine as its thinnest part asks for, and no finer than can be worked out in a moment.
  const wanted = Math.min(large / fine, Math.max(rough.thin / 3.2, large / (fine * 2.5)))
  const edge = Math.max(wanted, Math.cbrt((size[0] * size[1] * size[2] * 2) / MOST))
  const pad = edge * 1.5
  const field = fieldOf({ ...node, matrix: null }, edge * 0.9, edge * 2)
  const at = field.at
  let body = kit.Manifold.levelSet((p) => -at(p[0], p[1], p[2]), { min: field.box.min.map((n) => n - pad), max: field.box.max.map((n) => n + pad) }, edge, 0, edge * 0.02)
  try {
    const less = body.simplify(edge * 0.05)
    body.delete()
    body = less
    if (body.isEmpty()) return empty()
    const mesh = body.getMesh()
    const count = mesh.vertProperties.length / mesh.numProp
    const positions = new Float32Array(count * 3)
    const normals = new Float32Array(count * 3)
    const uvs = new Float32Array(count * 2)
    for (let i = 0; i < count; i++) {
      const p = [0, 1, 2].map((k) => mesh.vertProperties[i * mesh.numProp + k])
      const n = slopeOf(at, p, edge * 0.05)
      // The surface is where the distance is nothing: a step back along the normal puts each corner on it.
      const off = at(p[0], p[1], p[2])
      if (Math.abs(off) < edge) for (let k = 0; k < 3; k++) p[k] -= n[k] * off
      for (let k = 0; k < 3; k++) {
        positions[i * 3 + k] = p[k]
        normals[i * 3 + k] = n[k]
      }
      uvs[i * 2] = (p[0] - field.box.min[0]) / (size[0] || 1)
      uvs[i * 2 + 1] = (p[1] - field.box.min[1]) / (size[1] || 1)
    }
    const index = Uint32Array.from(mesh.triVerts)
    const kinds = new Set(field.leaves.map((leaf) => leaf.node.material ?? null))
    const material = node.material ?? firstMaterial(node) ?? null
    const out = { positions, normals, uvs, index, runs: [{ start: 0, count: index.length, material }] }
    if (node.material || kinds.size < 2) return out
    // Each corner has the colours of the parts near it, the nearer the more.
    const colours = new Float32Array(count * 3)
    const known = field.leaves.map((leaf) => colourOf(leaf.node.material ?? null))
    const wide = Math.max(node.blend * 0.22, edge * 0.5)
    for (let i = 0; i < count; i++) {
      const far = field.leaves.map((leaf) => leaf.at(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]))
      const near = Math.min(...far)
      let sum = 0
      far.forEach((d, l) => {
        const share = Math.exp(-(d - near) / wide)
        sum += share
        for (let k = 0; k < 3; k++) colours[i * 3 + k] += known[l][k] * share
      })
      for (let k = 0; k < 3; k++) colours[i * 3 + k] /= sum
    }
    return { ...out, colours }
  } finally {
    body.delete()
  }
}
