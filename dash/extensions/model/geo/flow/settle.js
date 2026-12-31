// settle.js: lays the points of a light mesh on the dense surface that it is of, evenly: each goes between those beside it,
// over the surface. One on a line goes along that line only, and where lines meet or have a corner it stays.
import { distance, dot, RAD, sub, unit } from '../vec.js'

const ROUNDS = 6
const PART = 0.5 // of the way that a point goes at a time
const TURNS = 40 // degrees by which a line turns where it has a corner
const BENT = 50 // degrees by which a drawn line turns within a face and a half, where it is to have a point of the mesh

// Curves are the lines as they lie on the dense surface: for each number of a line the pieces that it is of, six numbers each.
export class Curves {
  constructor() {
    this.pieces = new Map()
    this.lines = new Map() // those that somebody drew, whole
  }

  add(which, a, b) {
    if (!this.pieces.has(which)) this.pieces.set(which, [])
    this.pieces.get(which).push(a[0], a[1], a[2], b[0], b[1], b[2])
  }

  line(which, { points, closed }) {
    if (!this.lines.has(which)) this.lines.set(which, [])
    this.lines.get(which).push({ points, closed })
    points.forEach((p, i) => (i || closed) && this.add(which, points[(i + points.length - 1) % points.length], p))
  }

  // bends are the places where a drawn line turns most, for faces that are so long: without a point there its corner would be cut off.
  bends(which, long) {
    return (this.lines.get(which) ?? []).flatMap(({ points, closed }) => {
      const count = points.length
      const far = [0]
      for (let i = 1; i <= count; i++) far.push(far[i - 1] + distance(points[i - 1], points[i % count]))
      const all = closed ? far[count] : far[count - 1]
      // The place so far along it, and how far two of them are apart on it.
      const placeAt = (t) => {
        const own = closed ? ((t % all) + all) % all : t
        let i = 1
        while (i < count - (closed ? 0 : 1) && far[i] < own) i++
        const part = (own - far[i - 1]) / (far[i] - far[i - 1] || 1)
        return points[i - 1].map((n, k) => n + (points[i % count][k] - n) * part)
      }
      const apart = (i, j) => (closed ? Math.min(Math.abs(far[i] - far[j]), all - Math.abs(far[i] - far[j])) : Math.abs(far[i] - far[j]))
      const wide = long * 0.75
      const found = []
      for (let i = 0; i < count; i++) {
        if (!closed && (far[i] < wide || all - far[i] < wide)) continue
        const turn = Math.acos(Math.max(-1, Math.min(1, dot(unit(sub(points[i], placeAt(far[i] - wide))), unit(sub(placeAt(far[i] + wide), points[i]))))))
        if (turn > BENT * RAD) found.push([turn, i])
      }
      const out = []
      for (const [, i] of found.sort(([s, i], [t, j]) => t - s || i - j)) if (out.every((j) => apart(i, j) > long)) out.push(i)
      return out.map((i) => points[i])
    })
  }

  // near is the place of a line that is nearest to another, or null where there is no such line.
  near(which, [x, y, z]) {
    const list = this.pieces.get(which)
    if (!list) return null
    let least = Infinity
    const out = [0, 0, 0]
    for (let i = 0; i < list.length; i += 6) {
      const [ux, uy, uz] = [list[i + 3] - list[i], list[i + 4] - list[i + 1], list[i + 5] - list[i + 2]]
      const long = ux * ux + uy * uy + uz * uz
      const t = long > 0 ? Math.min(1, Math.max(0, ((x - list[i]) * ux + (y - list[i + 1]) * uy + (z - list[i + 2]) * uz) / long)) : 0
      const [px, py, pz] = [list[i] + ux * t, list[i + 1] + uy * t, list[i + 2] + uz * t]
      const far = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2
      if (far >= least) continue
      least = far
      out[0] = px
      out[1] = py
      out[2] = pz
    }
    return out
  }
}

// settle moves the points of a mesh { points, faces, lines }. ground.near(p) is the nearest place of the dense surface; a point on
// one of the lines `rough`, which are only about where they should be, is laid on that too.
export function settle({ points, faces, lines }, { ground, curves, rough = [], rounds = ROUNDS }) {
  const count = points.length / 3
  const beside = Array.from({ length: count }, () => new Set())
  const on = Array.from({ length: count }, () => [])
  const edges = new Map()
  const keyOf = (a, b) => (a < b ? a * count + b : b * count + a)
  for (const face of faces) face.forEach((a, i) => {
    const b = face[(i + 1) % face.length]
    beside[a].add(b)
    beside[b].add(a)
    edges.set(keyOf(a, b), (edges.get(keyOf(a, b)) ?? 0) + 1)
  })
  for (const [a, b, which] of lines) {
    on[a].push([b, which])
    on[b].push([a, which])
  }
  const at = (i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]]
  const put = (i, p) => {
    for (let k = 0; k < 3; k++) points[i * 3 + k] = p[k]
  }
  const cos = Math.cos(TURNS * RAD)
  const bent = (a, i, b) => {
    const [u, v] = [at(i).map((n, k) => n - at(a)[k]), at(b).map((n, k) => n - at(i)[k])]
    return u[0] * v[0] + u[1] * v[1] + u[2] * v[2] < cos * Math.hypot(...u) * Math.hypot(...v)
  }
  // Which line a point goes along: 0 for one that goes freely, -1 for one that stays. Where a drawn line has its corners is
  // known from the line.
  const which = on.map((list, i) => (!list.length ? 0 : list.length !== 2 || list[0][1] !== list[1][1] || (!curves.lines.has(list[0][1]) && bent(list[0][0], i, list[1][0])) ? -1 : list[0][1]))
  // Each is laid on what it belongs to first: one where lines meet to the first of them.
  const lay = (i, p) => {
    const line = which[i] > 0 ? which[i] : (on[i][0]?.[1] ?? 0)
    const to = (line && curves.near(line, p)) || p
    return rough.includes(line) ? ground.near(to).at : to
  }
  for (let i = 0; i < count; i++) put(i, which[i] ? lay(i, at(i)) : ground.near(at(i)).at)
  // Where a drawn line bends the nearest point on it goes, and stays.
  for (const line of new Set(which.filter((one) => one > 0))) {
    const own = lines.filter((one) => one[2] === line)
    const long = own.reduce((sum, [a, b]) => sum + distance(at(a), at(b)), 0) / own.length
    for (const place of curves.bends(line, long)) {
      let [best, least] = [-1, long]
      which.forEach((one, i) => {
        const far = one === line ? distance(at(i), place) : Infinity
        if (far < least) [best, least] = [i, far]
      })
      if (best < 0) continue
      put(best, place)
      which[best] = -1
    }
  }
  const rims = new Set()
  for (const [key, many] of edges) if (many === 1) rims.add(key % count).add(Math.floor(key / count))
  for (let round = 0; round < rounds; round++) {
    const looks = looksOf(points, faces, count)
    const next = points.slice()
    for (let i = 0; i < count; i++) {
      if (which[i] < 0 || (!which[i] && rims.has(i))) continue
      const near = which[i] ? on[i].map(([j]) => j) : [...beside[i]]
      if (!near.length) continue
      const here = at(i)
      const by = [0, 0, 0]
      for (const j of near) for (let k = 0; k < 3; k++) by[k] += ((points[j * 3 + k] - here[k]) * PART) / near.length
      const n = looks.subarray(i * 3, i * 3 + 3)
      const up = by[0] * n[0] + by[1] * n[1] + by[2] * n[2]
      const to = here.map((v, k) => v + by[k] - up * n[k])
      const place = which[i] ? lay(i, to) : onSide(ground, to, n)
      if (place) for (let k = 0; k < 3; k++) next[i * 3 + k] = place[k]
    }
    for (let k = 0; k < next.length; k++) points[k] = next[k]
  }
  return points
}

// onSide is the place of the surface nearest to another, or null where it is that of the other side of a thin wall.
function onSide(ground, p, n) {
  const near = ground.near(p)
  return near.looks[0] * n[0] + near.looks[1] * n[1] + near.looks[2] * n[2] > 0 ? near.at : null
}

function looksOf(p, faces, count) {
  const out = new Float64Array(count * 3)
  for (const face of faces) {
    let [x, y, z] = [0, 0, 0]
    for (let i = 0; i < face.length; i++) {
      const [a, b] = [face[i] * 3, face[(i + 1) % face.length] * 3]
      x += (p[a + 1] - p[b + 1]) * (p[a + 2] + p[b + 2])
      y += (p[a + 2] - p[b + 2]) * (p[a] + p[b])
      z += (p[a] - p[b]) * (p[a + 1] + p[b + 1])
    }
    for (const i of face) {
      out[i * 3] += x
      out[i * 3 + 1] += y
      out[i * 3 + 2] += z
    }
  }
  for (let i = 0; i < count; i++) {
    const size = Math.hypot(out[i * 3], out[i * 3 + 1], out[i * 3 + 2]) || 1
    for (let k = 0; k < 3; k++) out[i * 3 + k] /= size
  }
  return out
}
