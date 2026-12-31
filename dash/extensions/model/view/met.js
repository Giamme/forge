// met.js: what a ray meets of a body of very many triangles. three.js looks at each of them, which takes longer than a
// picture may from some hundred thousand on: a view that asks as often as a pointer moves would stand still. Here each few
// hundred triangles that follow one another have a box round them, and only those are looked at whose box the ray goes
// through. It is three.js that looks, so all that comes of it is as it would be without.
//
//   mesh.raycast = meets        for a mesh that neither bones nor forms move
import { Box3, Matrix4, Mesh, Ray, Vector3 } from '../vendor/three.js'

export const MANY = 60_000 // triangles from which on it is worth it
const EACH = 256 * 3 // corners of the triangles in one box

const known = new WeakMap() // geometry -> its boxes, and of which numbers they are

// boxesOf are the boxes of a geometry, six numbers each, made anew when somebody has written into it.
function boxesOf(geometry) {
  const { index, attributes } = geometry
  const { position } = attributes
  const had = known.get(geometry)
  if (had && had.index === index && had.position === position && had.version === index.version + position.version) return had.boxes
  const [at, places] = [index.array, position.array]
  const boxes = new Float32Array(Math.ceil(index.count / EACH) * 6)
  for (let from = 0, o = 0; from < index.count; from += EACH, o += 6) {
    let [ax, ay, az, bx, by, bz] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    for (let i = from, end = Math.min(from + EACH, index.count); i < end; i++) {
      const p = at[i] * 3
      const x = places[p]
      const y = places[p + 1]
      const z = places[p + 2]
      if (x < ax) ax = x
      if (x > bx) bx = x
      if (y < ay) ay = y
      if (y > by) by = y
      if (z < az) az = z
      if (z > bz) bz = z
    }
    boxes[o] = ax
    boxes[o + 1] = ay
    boxes[o + 2] = az
    boxes[o + 3] = bx
    boxes[o + 4] = by
    boxes[o + 5] = bz
  }
  known.set(geometry, { index, position, version: index.version + position.version, boxes })
  return boxes
}

const back = new Matrix4()
const ray = new Ray()
const box = new Box3()
const place = new Vector3()

export function meets(raycaster, found) {
  const { geometry } = this
  const { drawRange, index } = geometry
  if (index.count < MANY * 3) return Mesh.prototype.raycast.call(this, raycaster, found)
  const boxes = boxesOf(geometry)
  ray.copy(raycaster.ray).applyMatrix4(back.copy(this.matrixWorld).invert())
  const last = Math.min(index.count, drawRange.start + drawRange.count)
  // A hair wider than they are, so that a triangle that lies in the wall of its box is not missed.
  const size = geometry.boundingBox ?? (geometry.computeBoundingBox(), geometry.boundingBox)
  const hair = Math.max(...size.min.toArray().map(Math.abs), ...size.max.toArray().map(Math.abs)) * 1e-5
  let from = -1
  try {
    for (let o = 0, start = 0; o <= boxes.length; o += 6, start += EACH) {
      const isMet = o < boxes.length && ray.intersectBox(box.set(box.min.fromArray(boxes, o).subScalar(hair), box.max.fromArray(boxes, o + 3).addScalar(hair)), place) !== null
      if (isMet && from < 0) from = start
      if (isMet || from < 0) continue
      // Those that follow one another are looked at together.
      const first = Math.max(drawRange.start, from)
      geometry.drawRange = { start: first, count: Math.max(0, Math.min(last, start) - first) }
      Mesh.prototype.raycast.call(this, raycaster, found)
      from = -1
    }
  } finally {
    geometry.drawRange = drawRange
  }
  return undefined
}
