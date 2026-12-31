// strips.js: cuts the triangles of a body in two along lines across it, where its long pieces are to be parted for a picture
// (layFlat in charts.js). The form stays as it is: new points lie on the edges that are there.
import { cut } from './body.js'
import { joinLow, topOf } from './groups.js'

const NEAR = 0.02 // of an edge: a cut that comes so near to a point on it goes through that
const keyOf = (a, b) => (a < b ? `${a} ${b}` : `${b} ${a}`)

// crossedAlong is a body of triangles that has edges along some lines: lines are those of layFlat, a list for each cut of [low
// point, high point, how far from the first]. looks are 0, 1, … for the faces between the cuts, so that whoever takes faces away
// after that (fewer.js) keeps the cuts.
export function crossedAlong({ points: were, faces, crease }, lines) {
  const points = Array.from(were)
  const on = new Map() // an edge -> the points on it, from its lower end: [how far, point]
  const along = lines.map((line) => new Set(line.map(([a, b, part]) => {
    const key = keyOf(a, b)
    const there = on.get(key) ?? [[0, a], [1, b]]
    const near = there.find(([at]) => Math.abs(at - part) < NEAR)
    if (near) return near[1]
    const point = points.length / 3
    for (let k = 0; k < 3; k++) points.push(points[a * 3 + k] + (points[b * 3 + k] - points[a * 3 + k]) * part)
    on.set(key, there.toSpliced(there.findIndex(([at]) => at > part), 0, [part, point]))
    return point
  })))
  // First each face gets its new points, then it is parted from one of them to the other, for each cut: what is left has no more
  // edges than it needs.
  let parts = faces.map((face) => face.flatMap((p, k) => {
    const q = face[(k + 1) % face.length]
    const own = (on.get(keyOf(p, q)) ?? []).slice(1, -1).map(([, point]) => point)
    return [p, ...(p < q ? own : own.reverse())]
  }))
  for (const line of along) parts = parts.flatMap((face) => partedAt(face, line))
  const out = cut({ points, faces: parts, uvs: null, crease })
  const ends = new Set(out.faces.flatMap((face) => face.flatMap((p, k) => {
    const q = face[(k + 1) % 3]
    return along.some((line) => line.has(p) && line.has(q)) ? [keyOf(p, q)] : []
  })))
  return { ...out, looks: between(out.faces, ends) }
}

// partedAt is a face in two where a line goes in at one of its corners and out at another that is not beside it.
function partedAt(face, line) {
  const own = face.flatMap((p, k) => (line.has(p) ? [k] : []))
  if (own.length !== 2 || own[1] - own[0] === 1 || own[1] - own[0] === face.length - 1) return [face]
  return [face.slice(own[0], own[1] + 1), [...face.slice(own[1]), ...face.slice(0, own[0] + 1)]]
}

// between numbers the faces that hang together without going over one of some edges.
function between(faces, ends) {
  const up = Int32Array.from(faces, (_, f) => f)
  const first = new Map() // an edge -> a face at it
  faces.forEach((face, f) => face.forEach((p, k) => {
    const key = keyOf(p, face[(k + 1) % 3])
    if (ends.has(key)) return
    if (first.has(key)) joinLow(up, first.get(key), f)
    else first.set(key, f)
  }))
  return faces.map((_, f) => String(topOf(up, f)))
}
