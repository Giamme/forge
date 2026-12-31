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

// rounded takes a solid as remesh.js has it: { points, index, looks, corners, of }, and gives a body of triangles that is nowhere
// further than `least` from the round one, or null where the solid is that itself.
export function rounded({ points, index, looks, corners, of }, least) {
  const many = index.length / 3
  const links = new Links(points.length / 3, many * 1.5 + 8)
  const edgeOf = new Int32Array(index.length) // the edge from each corner to the next one of its triangle
  for (let h = 0; h < index.length; h++) edgeOf[h] = links.of(index[h], index[nextOf(h)])
  const sides = new Int32Array(links.many * 2).fill(-1) // the corners from which its two triangles have it
  const faces = new Uint8Array(links.many)
  for (let h = 0; h < index.length; h++) {
    const e = edgeOf[h]
    if (faces[e] < 2) sides[e * 2 + faces[e]] = h
    if (faces[e] < 3) faces[e]++
  }
  // How far each edge bends: a place on it is s * (1 - s) times that from where the flat one is. A rim stays straight, and so
  // does an edge of more than two faces: what lies there holds on to it.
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
  const parts = Math.min(Math.ceil(Math.sqrt(top / least)), Math.floor(Math.sqrt(MOST / many)))
  if (parts < 2) return null
  const out = Array.from(points)
  const onEdges = points.length / 3
  for (let e = 0; e < links.many; e++) {
    const [a, b] = [links.ends[e * 2] * 3, links.ends[e * 2 + 1] * 3]
    for (let m = 1; m < parts; m++) {
      const s = m / parts
      for (let k = 0; k < 3; k++) out.push(points[a + k] * (1 - s) + points[b + k] * s + s * (1 - s) * bends[e * 3 + k])
    }
  }
  // onEdge is the point of an edge so many parts from the corner at which a triangle has it.
  const onEdge = (h, m) => onEdges + edgeOf[h] * (parts - 1) + (index[h] === links.ends[edgeOf[h] * 2] ? m : parts - m) - 1
  const made = []
  const rows = Array.from({ length: parts + 1 }, () => new Int32Array(parts + 1))
  for (let t = 0; t < many; t++) {
    const h = t * 3
    const [a, b, c] = [index[h] * 3, index[h + 1] * 3, index[h + 2] * 3]
    for (let j = 0; j <= parts; j++) {
      for (let i = 0; i + j <= parts; i++) {
        if (j === 0) rows[0][i] = i === 0 ? index[h] : i === parts ? index[h + 1] : onEdge(h, i)
        else if (j === parts) rows[j][0] = index[h + 2]
        else if (i + j === parts) rows[j][i] = onEdge(h + 1, j)
        else if (i === 0) rows[j][0] = onEdge(h + 2, parts - j)
        else {
          const [v, w] = [i / parts, j / parts]
          const u = 1 - v - w
          rows[j][i] = out.length / 3
          for (let k = 0; k < 3; k++) out.push(points[a + k] * u + points[b + k] * v + points[c + k] * w + u * v * bends[edgeOf[h] * 3 + k] + v * w * bends[edgeOf[h + 1] * 3 + k] + w * u * bends[edgeOf[h + 2] * 3 + k])
        }
      }
    }
    for (let j = 0; j < parts; j++) {
      for (let i = 0; i + j < parts; i++) {
        made.push([rows[j][i], rows[j][i + 1], rows[j + 1][i]])
        if (i + j + 1 < parts) made.push([rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]])
      }
    }
  }
  return { points: out, faces: made, uvs: null, crease: of.crease }
}
