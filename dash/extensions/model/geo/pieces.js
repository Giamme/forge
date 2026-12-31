// pieces.js: the pieces of a body, each of them faces that share points: how large each is, and which faces of them nobody
// can see, as they lie inside another one.
import { closed, cut, some } from './body.js'
import { joinLow, topOf } from './groups.js'
import { Skin } from './near.js'
import { SAME } from './vec.js'

const ROUND = 8 // times what a piece holds against its surface: about how thick it is, whatever its form
const OUT = 1e-4 // of how long the body is: how far before a face it is asked what is there
const SPLINTER = 0.01 // of the longest piece: less of one that is hidden else is not worth a face
const LOOKS = [[1 / 3, 1 / 3, 1 / 3], [0.9, 0.05, 0.05], [0.05, 0.9, 0.05], [0.05, 0.05, 0.9], [0.48, 0.48, 0.04], [0.04, 0.48, 0.48], [0.48, 0.04, 0.48]] // of a triangle

// piecesOf are the pieces of a body in the order of their first faces: each { faces, box, long, thick }: the numbers of its
// faces, the box around it, how long that is from corner to corner, and how thick the piece is.
export function piecesOf({ points, faces }) {
  const up = Int32Array.from({ length: points.length / 3 }, (_, i) => i)
  for (const face of faces) for (let k = 1; k < face.length; k++) joinLow(up, face[0], face[k])
  const out = new Map() // the first point of a piece -> the piece
  faces.forEach((face, f) => {
    const top = topOf(up, face[0])
    if (!out.has(top)) out.set(top, { faces: [], box: { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }, area: 0, holds: 0 })
    const piece = out.get(top)
    piece.faces.push(f)
    const { min, max } = piece.box
    for (const i of face) for (let k = 0; k < 3; k++) {
      if (points[i * 3 + k] < min[k]) min[k] = points[i * 3 + k]
      if (points[i * 3 + k] > max[k]) max[k] = points[i * 3 + k]
    }
    // Both are told from a point of the piece itself, so that where it stands makes no difference.
    const o = top * 3
    const at = (i, k) => points[i * 3 + k] - points[o + k]
    for (let n = 2; n < face.length; n++) {
      const [a, b, c] = [face[0], face[n - 1], face[n]]
      const [ux, uy, uz] = [at(b, 0) - at(a, 0), at(b, 1) - at(a, 1), at(b, 2) - at(a, 2)]
      const [vx, vy, vz] = [at(c, 0) - at(a, 0), at(c, 1) - at(a, 1), at(c, 2) - at(a, 2)]
      const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
      piece.area += Math.hypot(x, y, z) / 2
      piece.holds += (x * at(a, 0) + y * at(a, 1) + z * at(a, 2)) / 6
    }
  })
  return [...out.values()].map(({ faces: own, box, area, holds }) => {
    const long = Math.hypot(...box.max.map((n, k) => n - box.min[k]))
    // What is open, or flat, holds nothing: then it is as thick as it is long.
    const thick = (Math.abs(holds) / (area || 1)) * ROUND
    return { faces: own, box, long, thick: thick > long * 1e-3 ? Math.min(thick, long) : long }
  })
}

// without is a body without some of its pieces.
export function without(body, pieces) {
  if (!pieces.length) return body
  const gone = new Uint8Array(body.faces.length)
  for (const { faces } of pieces) for (const f of faces) gone[f] = 1
  return some(body, (f) => !gone[f])
}

// seenOf is a body without the faces that nobody can see: those that lie wholly inside another piece of it, or against one.
// A piece that is not closed hides nothing.
export function seenOf(body) {
  const pieces = piecesOf(body)
  if (pieces.length < 2) return body
  const { points, faces } = body
  const all = pieces.reduce(({ min, max }, { box }) => ({ min: min.map((n, k) => Math.min(n, box.min[k])), max: max.map((n, k) => Math.max(n, box.max[k])) }), pieces[0].box)
  const out = Math.hypot(...all.max.map((n, k) => n - all.min[k])) * OUT
  const hides = pieces.map((piece) => {
    const own = cut(some(body, inside(piece, faces.length)))
    return closed(own) ? new Skin({ positions: own.points, index: Uint32Array.from(own.faces.flat()) }, SAME) : null
  })
  const hidden = new Uint8Array(faces.length)
  pieces.forEach((piece, n) => {
    const around = pieces.flatMap(({ box }, m) => (m !== n && hides[m] && [0, 1, 2].every((k) => box.min[k] <= piece.box.max[k] && box.max[k] >= piece.box.min[k]) ? [m] : []))
    if (!around.length) return
    const isIn = (p) => around.some((m) => hides[m].holds(p))
    for (const f of piece.faces) hidden[f] = isHidden(points, faces[f], out, isIn) ? 1 : 0
  })
  if (!hidden.includes(1)) return body
  // Of a piece that lies in another nearly wholly a splinter may be left, which is nothing either.
  const left = some(body, (f) => !hidden[f])
  const least = Math.max(...pieces.map(({ long }) => long)) * SPLINTER
  return without(left, piecesOf(left).filter((one) => one.long < least && !pieces.some(({ box }) => box.min.every((n, k) => n === one.box.min[k]) && box.max.every((n, k) => n === one.box.max[k]))))
}

function inside({ faces }, count) {
  const own = new Uint8Array(count)
  for (const f of faces) own[f] = 1
  return (f) => own[f] === 1
}

function isHidden(points, face, out, isIn) {
  for (let n = 2; n < face.length; n++) {
    const [a, b, c] = [face[0], face[n - 1], face[n]].map((i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]])
    const [u, v] = [b.map((one, k) => one - a[k]), c.map((one, k) => one - a[k])]
    const look = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const long = Math.hypot(...look)
    if (!(long > 0)) continue
    if (!LOOKS.every(([p, q, r]) => isIn(a.map((one, k) => one * p + b[k] * q + c[k] * r + (look[k] / long) * out)))) return false
  }
  return true
}
