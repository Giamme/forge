// rounded.js: a body of few faces as the round one that its normals describe. A ball of 24 sides is drawn round, and is flat
// between its corners all the same: how far it is from round there is less than a face of a mesh of some thousand. In one of
// a million it is several of them, and whoever lays that mesh needs a surface that hangs together: this one does, over all
// edges, also over a sharp one, where each side would go its own way by its own normals.
import { Links } from './links.js'

const SHARE = 0.5 // of what both ends of an edge say together: then an edge between two places of a circle is on that circle
const MOST = 1_500_000 // triangles that it may get
const STEEP = 0.7 // of its length an edge may go up or down, by what a normal says: beyond that the normal is not about it
const nextOf = (h) => (h % 3 === 2 ? h - 2 : h + 1)

// bentTo says how much further than half its way an edge bends at its middle, as one of its ends has it: it leaves that along the
// surface there, or where two surfaces meet, along both. n and m are where the normals of the two sides begin in looks.
function bentTo(points, i, j, looks, n, m, out) {
  const [x, y, z] = [points[j] - points[i], points[j + 1] - points[i + 1], points[j + 2] - points[i + 2]]
  const long = Math.sqrt(x * x + y * y + z * z)
  let [a, b, c] = [looks[n], looks[n + 1], looks[n + 2]]
  if (a * looks[m] + b * looks[m + 1] + c * looks[m + 2] > 1 - 1e-6) {
    const up = x * a + y * b + z * c
    if (Math.abs(up) > long * STEEP) return
    out[0] -= up * a
    out[1] -= up * b
    out[2] -= up * c
    return
  }
  ;[a, b, c] = [b * looks[m + 2] - c * looks[m + 1], c * looks[m] - a * looks[m + 2], a * looks[m + 1] - b * looks[m]]
  const size = Math.sqrt(a * a + b * b + c * c)
  if (size < 1e-3) return
  const on = (x * a + y * b + z * c) / size
  if (Math.abs(on) < long * STEEP) return
  out[0] += (a / size) * on - x
  out[1] += (b / size) * on - y
  out[2] += (c / size) * on - z
}

// edgesOf are the edges between the triangles of a solid: { links, edgeOf, sides, faces }: edgeOf is that from each corner to the next one of
// its triangle; sides are the corners from which its two triangles have it, and faces how many do, where three stands for more.
function edgesOf({ points, index }) {
  const links = new Links(points.length / 3, index.length / 2 + 8)
  const edgeOf = new Int32Array(index.length)
  for (let h = 0; h < index.length; h++) edgeOf[h] = links.of(index[h], index[nextOf(h)])
  const sides = new Int32Array(links.many * 2).fill(-1)
  const faces = new Uint8Array(links.many)
  for (let h = 0; h < index.length; h++) {
    const e = edgeOf[h]
    if (faces[e] < 2) sides[e * 2 + faces[e]] = h
    if (faces[e] < 3) faces[e]++
  }
  return { links, edgeOf, sides, faces }
}

// bendsOf says how far each edge bends: a place on it is s * (1 - s) times that from where the flat one is. top is how far the
// middle of the one that bends most is off. A rim stays straight, and so does an edge of more than two faces: what lies there
// holds on to it.
function bendsOf({ points, index, looks, corners }, { links, sides, faces }) {
  const bends = new Float64Array(links.many * 3)
  const bend = [0, 0, 0]
  let top = 0
  for (let e = 0; e < links.many; e++) {
    if (faces[e] !== 2) continue
    const [h, g] = [sides[e * 2], sides[e * 2 + 1]]
    const [a, b] = [index[h], index[nextOf(h)]]
    const isTurned = index[g] === a // the other face goes along it the same way
    const [p, q] = isTurned ? [g, nextOf(g)] : [nextOf(g), g]
    bend.fill(0)
    bentTo(points, a * 3, b * 3, looks, corners[h] * 3, corners[p] * 3, bend)
    bentTo(points, b * 3, a * 3, looks, corners[nextOf(h)] * 3, corners[q] * 3, bend)
    for (let k = 0; k < 3; k++) bends[e * 3 + k] = bend[k] * SHARE
    top = Math.max(top, Math.hypot(...bend) * SHARE * 0.25)
  }
  return { bends, top }
}

// rounded takes a solid as remesh.js has it: { points, index, looks, corners, of }, and gives a body of triangles that is nowhere
// further than `least` from the round one, or null where the solid is that itself.
export function rounded(solid, least) {
  const { points, index, of } = solid
  const edges = edgesOf(solid)
  const { bends, top } = bendsOf(solid, edges)
  const parts = Math.min(Math.ceil(Math.sqrt(top / least)), Math.floor(Math.sqrt((MOST * 3) / index.length)))
  if (parts < 2) return null
  const { links, edgeOf } = edges
  const out = Array.from(points)
  for (let e = 0; e < links.many; e++) {
    const [a, b] = [links.ends[e * 2] * 3, links.ends[e * 2 + 1] * 3]
    for (let m = 1; m < parts; m++) {
      const s = m / parts
      for (let k = 0; k < 3; k++) out.push(points[a + k] * (1 - s) + points[b + k] * s + s * (1 - s) * bends[e * 3 + k])
    }
  }
  // onEdge is the point of an edge so many parts from the corner at which a triangle has it.
  const onEdge = (h, m) => points.length / 3 + edgeOf[h] * (parts - 1) + (index[h] === links.ends[edgeOf[h] * 2] ? m : parts - m) - 1
  // within is a new point of a triangle, so many parts from its first corner toward its second and its third.
  const within = (h, i, j) => {
    const [a, b, c] = [index[h] * 3, index[h + 1] * 3, index[h + 2] * 3]
    const [v, w] = [i / parts, j / parts]
    const u = 1 - v - w
    for (let k = 0; k < 3; k++) out.push(points[a + k] * u + points[b + k] * v + points[c + k] * w + u * v * bends[edgeOf[h] * 3 + k] + v * w * bends[edgeOf[h + 1] * 3 + k] + w * u * bends[edgeOf[h + 2] * 3 + k])
    return out.length / 3 - 1
  }
  const at = (h, i, j) => {
    if (i === parts) return index[h + 1]
    if (j === parts) return index[h + 2]
    if (j === 0) return i === 0 ? index[h] : onEdge(h, i)
    if (i === 0) return onEdge(h + 2, parts - j)
    return i + j === parts ? onEdge(h + 1, j) : within(h, i, j)
  }
  const made = []
  for (let h = 0; h < index.length; h += 3) {
    let row = Array.from({ length: parts + 1 }, (_, i) => at(h, i, 0))
    for (let j = 1; j <= parts; j++) {
      const next = Array.from({ length: parts + 1 - j }, (_, i) => at(h, i, j))
      next.forEach((p, i) => {
        made.push([row[i], row[i + 1], p])
        if (i + 1 < next.length) made.push([row[i + 1], next[i + 1], p])
      })
      row = next
    }
  }
  return { points: out, faces: made, uvs: null, crease: of.crease }
}
