// opened.js: a world as it is shown for one picture: cut open by a plane, with its cut faces filled, and with what a choice
// means lit up. Each gives back what undoes it. What bends with bones or has turned into another form is taken as it stands.
import { bodyIn } from '../geo/build.js'
import { netOf } from '../geo/net.js'
import { cutFace, left } from '../geo/section.js'
import { surfaceOf } from '../geo/surface.js'
import { distance, inverse, moved } from '../geo/vec.js'
import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, Vector3 } from '../vendor/three.js'
import { edgesOf, freed, linesOf, litOf, seamsOf } from './shown.js'

// Colours of cut faces, so that two bodies that touch are told apart. None is that of a usual material.
const CUT = ['#f0703a', '#f2a93b', '#e4577d', '#b678dd', '#4fa3e0', '#5bb98c']

const DOTS = 300 // points that are chosen softly and still get a dot each

const bodiesOf = (world) => {
  const out = []
  world.root.traverseVisible((one) => void (one.isMesh && !one.userData.over && one.geometry.userData.mesh && out.push(one)))
  return out
}
const madeOf = (world, { userData: { name } }) => world.builder.of(world.objectOf(name), world.scene)
const isBent = (mesh) => mesh.isSkinnedMesh || Boolean(mesh.morphTargetInfluences?.some((n) => n))

// placesOn are the points of a body where a mesh of it has them now, in the mesh's own place.
function placesOn(mesh, made) {
  const { points } = bodyIn(made)
  const shift = made.shift ?? [0, 0, 0]
  const out = Float64Array.from(points, (n, i) => n + shift[i % 3])
  const { from } = made.mesh
  if (!from || !isBent(mesh)) return out
  const at = new Vector3()
  for (let i = 0; i < from.length; i++) out.set(mesh.getVertexPosition(i, at).toArray(), from[i] * 3)
  return out
}

// followed has the lines over what bends lie where that is now.
export function followed(world) {
  for (const mesh of bodiesOf(world)) {
    if (!isBent(mesh)) continue
    const made = madeOf(world, mesh)
    for (const lines of mesh.children.filter((one) => one.userData.over?.groups)) {
      const next = linesOf((world.mode === 'uv' ? seamsOf : edgesOf)(made, placesOn(mesh, made)), lines.userData.over)
      world.drawn.delete(lines)
      freed(lines)
      world.drawn.add(next)
      mesh.add(next)
    }
  }
}

// litUp shows what a choice means of an object, on each of its copies: { faces, edges, points, as } as surface.js has it.
export function litUp(world, name, { faces, edges, points, as }, colour) {
  const made = world.builder.of(world.objectOf(name), world.scene)
  const { corners, faceOf } = surfaceOf(made)
  const net = netOf(bodyIn(made))
  const own = new Set(faces)
  const soft = points.some((n) => n > 0 && n < 1)
  const added = []
  for (const mesh of world.meshesOf([name]).filter((one) => one.userData.name === name)) {
    const places = placesOn(mesh, made)
    const at = (i) => [places[i * 3], places[i * 3 + 1], places[i * 3 + 2]]
    const groups = []
    if (soft || as === 'faces') {
      const shown = corners.filter((face, t) => (soft ? face.some((i) => points[i] > 0) : own.has(faceOf[t])))
      if (shown.length) added.push([mesh, litOf(shown.flatMap((face) => face.flatMap(at)), shown.flatMap((face) => (soft ? face.map((i) => points[i]) : [1, 1, 1])), colour)])
      // Their rim, so that a few faces among many small ones are seen from afar.
      if (!soft) groups.push({ list: net.edges.filter((edge) => edge.faces.filter((f) => own.has(f)).length === 1).flatMap(({ a, b }) => [...at(a), ...at(b)]), colour, wide: 3 })
    }
    if (as === 'edges') groups.push({ list: edges.flatMap((e) => [...at(net.edges[e].a), ...at(net.edges[e].b)]), colour, wide: 5 })
    // Of points that go along softly the surface shows how strongly; many dots would hide it.
    const dots = Array.from(points, (n, i) => (n > 0 ? i : -1)).filter((i) => i >= 0)
    if (as === 'points' && (!soft || dots.length <= DOTS)) for (const [low, high] of [[0, 0.34], [0.34, 0.67], [0.67, 1]]) groups.push({ list: dots.filter((i) => points[i] > low && points[i] <= high).flatMap((i) => [...at(i), ...at(i)]), colour, alpha: high, wide: 3 + high * 5 })
    if (groups.some(({ list }) => list.length)) added.push([mesh, linesOf(groups)])
  }
  for (const [mesh, one] of added) mesh.add(one)
  return () => added.forEach(([, one]) => freed(one))
}

// cutOpen takes away what lies on one side of a plane, { at, way } in the scene, and fills the cut.
export function cutOpen(world, plane) {
  const undo = []
  let n = 0
  for (const mesh of bodiesOf(world)) {
    const matrix = mesh.matrixWorld.elements
    const back = inverse(matrix)
    if (!back) continue
    const [x, y, z] = plane.way
    const way = [0, 4, 8].map((i) => matrix[i] * x + matrix[i + 1] * y + matrix[i + 2] * z)
    const long = Math.hypot(...way)
    const own = { at: moved(back, plane.at), way: way.map((k) => k / long) }
    const made = madeOf(world, mesh)
    const parts = [new Mesh(cutForm(mesh, own), mesh.material)]
    Object.assign(parts[0], { castShadow: mesh.castShadow, receiveShadow: true, userData: { ...mesh.userData } })
    const places = placesOn(mesh, made)
    const { loops, triangles } = cutFace(places, surfaceOf(made).corners, own)
    if (triangles.length) {
      const colour = CUT[n % CUT.length]
      const form = new BufferGeometry().setAttribute('position', new BufferAttribute(Float32Array.from(triangles.flat()), 3))
      form.setAttribute('normal', new BufferAttribute(Float32Array.from(triangles.flatMap(() => own.way)), 3))
      form.setIndex(new BufferAttribute(Uint32Array.from(triangles, (_, i) => i), 1))
      form.userData.mesh = true
      // Where two bodies run into one another both cuts lie in the same place: the later one is seen.
      parts.push(Object.assign(new Mesh(form, new MeshBasicMaterial({ color: colour, side: 2, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -8 * n })), { castShadow: true, userData: { name: mesh.userData.name } }))
      n++
    }
    const lines = loops.flatMap(({ points, closed }) => points.flatMap((p, i) => (i || closed ? [...points.at(i - 1), ...p] : [])))
    if (lines.length) parts.push(linesOf([{ list: lines, colour: triangles.length ? '#10161c' : '#e0162b', wide: triangles.length ? 2 : 3.5 }]))
    for (const over of mesh.children) {
      if (over.isLineSegments) parts.push(linesOf([{ list: shorter(over.geometry.attributes.position.array, own), colour: '#1b1f1d', alpha: 0.85, wide: 1.4 }]))
      if (!over.userData.over) continue
      const { groups, ...how } = over.userData.over
      if (!groups) parts.push(Object.assign(new Mesh(cutForm(over, own), over.material.clone()), { renderOrder: over.renderOrder, frustumCulled: false, raycast: () => {}, userData: { over: {} } }))
      else parts.push(linesOf(groups.map((one) => ({ ...one, list: shorter(one.list, own) })), how))
    }
    const { parent } = mesh
    parent.remove(mesh)
    const holder = parts[0]
    parent.add(holder)
    for (const part of parts.slice(1)) holder.add(part)
    undo.push(() => {
      parts.slice(1).forEach(freed)
      holder.geometry.dispose()
      parent.remove(holder)
      parent.add(mesh)
    })
  }
  world.root.updateMatrixWorld(true)
  return () => undo.forEach((one) => one())
}

// cutForm is what a plane leaves of a mesh's geometry, as it stands.
function cutForm(mesh, plane) {
  const { attributes, index, groups, userData } = mesh.geometry
  const bent = isBent(mesh)
  const names = ['position', ...Object.keys(attributes).filter((name) => !['position', 'skinIndex', 'skinWeight'].includes(name) && !(bent && name === 'normal'))]
  const lists = names.map((name) => ({ wide: attributes[name].itemSize, list: attributes[name].array }))
  if (bent) {
    const at = new Vector3()
    lists[0].list = Float32Array.from(attributes.position.array)
    for (let i = 0; i < attributes.position.count; i++) lists[0].list.set(mesh.getVertexPosition(i, at).toArray(), i * 3)
  }
  const rest = left({ lists, index: index.array, runs: groups.length ? groups : null }, plane)
  const form = new BufferGeometry()
  names.forEach((name, i) => form.setAttribute(name, new BufferAttribute(rest.lists[i].list, lists[i].wide)))
  form.setIndex(new BufferAttribute(rest.index, 1))
  if (groups.length) for (const { start, count, materialIndex } of rest.runs) form.addGroup(start, count, materialIndex)
  if (bent) form.computeVertexNormals()
  form.userData.mesh = userData.mesh
  return form
}

// shorter is what a plane leaves of lines, six numbers each.
function shorter(list, { at, way }) {
  const out = []
  const side = (p) => (p[0] - at[0]) * way[0] + (p[1] - at[1]) * way[1] + (p[2] - at[2]) * way[2]
  for (let i = 0; i < list.length; i += 6) {
    const [a, b] = [Array.from(list.slice(i, i + 3)), Array.from(list.slice(i + 3, i + 6))]
    const [d, e] = [side(a), side(b)]
    if (d >= 0 && e >= 0) continue
    const cut = () => a.map((n, k) => n + ((b[k] - n) * d) / (d - e))
    out.push(...(d >= 0 ? cut() : a), ...(e >= 0 && distance(a, b) > 0 ? cut() : b))
  }
  return out
}
