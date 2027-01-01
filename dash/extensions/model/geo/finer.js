// finer.js: cuts faces in smaller ones of the same form, and triangles together to faces of four corners.
import { CREASE, carry, pointOf } from './body.js'
import { fit, kindsOf } from './fit.js'
import { topOf } from './groups.js'
import { netOf } from './net.js'
import { fresh } from './select.js'
import { Surface } from './surface.js'
import { RAD, cross, distance, distance2, dot, length, sub, unit } from './vec.js'

// finer cuts some faces until none of their edges is longer than `edge`. One of four corners becomes rows of such, as many
// each way as it needs; its neighbours get the new points in their edges. A body of triangles stays one.
export function finer(of, edge, chosen, most) {
  const own = new Set(chosen)
  const many = chosen.reduce((sum, f) => sum + (of.faces[f].length > 3 ? 1 : 0), 0)
  return many * 3 < chosen.length ? inTriangles(of, edge, own, most) : inRows(of, edge, own, most)
}

// edgeOf is how long the edges of a body are in the mean.
export function edgeOf({ points, faces }) {
  let [sum, many] = [0, 0]
  for (const face of faces) for (let i = 0; i < face.length; i++, many++) sum += length(sub(pointOf(points, face[i]), pointOf(points, face[(i + 1) % face.length])))
  return many ? sum / many : 0
}

const short = (n) => Number(n.toPrecision(2))
// An error that says it was crowded may be met by one who can do with the faces that there are.
const tooMany = (n, most, edge, of) => Object.assign(new Error(`edges of ${short(edge)} m make ${n > most * 10 ? 'far ' : ''}more than ${most} faces of it, and they are ${short(edgeOf(of))} m long now: take longer ones`), { crowded: true })

function inTriangles(of, edge, own, most) {
  const on = new Surface(of)
  const kept = (c) => c >= 0 && own.has(on.from[on.owner[c]])
  const seeds = [...new Set([...own].flatMap((f) => of.faces[f]))]
  const { full } = fit(on, seeds, (a, b) => (kept(on.edgeAt(a, b)) || kept(on.edgeAt(b, a)) ? edge / LONG : 0), { least: edge / LONG, most, skins: [], place: () => {} })
  if (full) throw tooMany(0, most, edge, of)
  on.settle()
  const made = Array.from(on.made.keys()).filter((f) => on.made[f])
  return on.cut ? fresh(on.body(), made) : of
}
const LONG = 4 / 3 // fit.js cuts what is longer than that against what is wanted

function inRows(of, edge, own, most) {
  const { points, faces } = of
  const net = netOf(of)
  const long = net.edges.map(({ a, b }) => distance(pointOf(points, a), pointOf(points, b)))
  // Edges across from one another in a face of four are cut alike, and so all along a row of them.
  const up = long.map((_, e) => e)
  const root = (e) => topOf(up, e)
  const tips = new Map() // of a triangle: which corner its rows run to
  for (const f of own) {
    const sides = net.sides(f)
    if (sides.length === 4) {
      up[root(sides[2])] = root(sides[0])
      up[root(sides[3])] = root(sides[1])
    } else if (sides.length === 3) {
      const base = sides.reduce((best, e, i) => (long[e] < long[sides[best]] * 0.999 ? i : best), 0)
      tips.set(f, base)
      up[root(sides[(base + 1) % 3])] = root(sides[(base + 2) % 3])
    }
  }
  const parts = new Map()
  for (const f of own) for (const e of net.sides(f)) parts.set(root(e), Math.max(parts.get(root(e)) ?? 1, Math.ceil(long[e] / edge - 1e-6)))
  const spokes = new Map()
  let total = 0
  for (const f of own) {
    const sides = net.sides(f)
    const n = (i) => parts.get(root(sides[i]))
    if (sides.length === 3) total += n(tips.get(f)) * n((tips.get(f) + 1) % 3)
    else if (sides.length === 4) total += n(0) * n(1)
    else {
      const middle = net.middles[f]
      spokes.set(f, sides.every((e) => parts.get(root(e)) === 1) && sides.length < 7 ? 0 : Math.max(1, ...faces[f].map((i) => Math.ceil(distance(middle, pointOf(points, i)) / edge - 1e-6))))
      total += sides.reduce((sum, _, i) => sum + n(i), 0) * spokes.get(f)
    }
  }
  if (total + faces.length - own.size > most) throw tooMany(total, most, edge, of)
  const out = points.slice()
  const count = points.length / 3
  const lies = []
  const add = (between) => {
    for (let k = 0; k < 3; k++) {
      let sum = 0
      for (let i = 0; i < between.length; i += 2) sum += points[between[i] * 3 + k] * between[i + 1]
      out.push(sum)
    }
    return count + lies.push(between) - 1
  }
  // along are the points of an edge from its end i on, both ends with them.
  const known = new Map()
  const along = (e, i) => {
    const { a, b, faces: beside } = net.edges[e]
    if (!known.has(e)) {
      const n = beside.some((f) => own.has(f)) ? parts.get(root(e)) : 1
      known.set(e, [a, ...Array.from({ length: n - 1 }, (_, m) => add([a, 1 - (m + 1) / n, b, (m + 1) / n])), b])
    }
    return i === a ? known.get(e) : known.get(e).slice().reverse()
  }
  const next = []
  const uvs = of.uvs && []
  const faceOf = []
  const made = []
  const push = (f, face, uv, isNew) => {
    if (isNew) made.push(next.length)
    next.push(face)
    uvs?.push(uv.flat())
    faceOf.push(f)
  }
  // grid fills a face with rows between two lines of as many points; right and left are the lines at their ends, first and
  // last with them. The first line may be one point.
  const grid = (f, low, high, left, right, weigh, uvAt) => {
    const [n, m] = [high.length - 1, left.length - 1]
    const row = (r) => (r === 0 ? low : r === m ? high : [left[r], ...Array.from({ length: n - 1 }, (_, c) => add(weigh((c + 1) / n, r / m))), right[r]])
    let was = row(0)
    for (let r = 1; r <= m; r++) {
      const now = row(r)
      for (let c = 0; c < n; c++) {
        const tip = was.length === 1
        const at = [[c, r - 1], [c + 1, r - 1], [c + 1, r], [c, r]].map(([x, y]) => uvAt?.(x / n, y / m))
        if (tip) push(f, [was[0], now[c + 1], now[c]], [uvAt?.((c + 0.5) / n, 0), at[2], at[3]], true)
        else push(f, [was[c], was[c + 1], now[c + 1], now[c]], at, true)
      }
      was = now
    }
  }
  const uvOf = (f, i) => of.uvs[f].slice(i * 2, i * 2 + 2)
  faces.forEach((face, f) => {
    const sides = net.sides(f)
    const n = face.length
    if (!own.has(f) || (spokes.has(f) && !spokes.get(f))) {
      const lines = sides.map((e, i) => along(e, face[i]).slice(0, -1))
      const all = lines.flat()
      if (all.length === n) return push(f, face, of.uvs ? [of.uvs[f]] : null, false)
      const uv = of.uvs && lines.flatMap((line, i) => line.map((_, m) => [0, 1].map((k) => uvOf(f, i)[k] + ((uvOf(f, (i + 1) % n)[k] - uvOf(f, i)[k]) * m) / line.length)))
      return push(f, all, uv, false)
    }
    if (n === 4) {
      const [a, b, c, d] = face
      const back = (line) => line.slice().reverse()
      if (sides.every((e) => parts.get(root(e)) === 1)) return push(f, face, of.uvs ? [of.uvs[f]] : null, false)
      const weigh = (x, y) => [a, (1 - x) * (1 - y), b, x * (1 - y), c, x * y, d, (1 - x) * y]
      const uv = of.uvs && ((x, y) => [0, 1].map((k) => uvOf(f, 0)[k] * (1 - x) * (1 - y) + uvOf(f, 1)[k] * x * (1 - y) + uvOf(f, 2)[k] * x * y + uvOf(f, 3)[k] * (1 - x) * y))
      return grid(f, along(sides[0], a), back(along(sides[2], c)), back(along(sides[3], d)), along(sides[1], b), weigh, uv)
    }
    if (n === 3) {
      // Rows from the tip down to the side across from it.
      const base = tips.get(f)
      const [i, j, t] = [base, (base + 1) % 3, (base + 2) % 3]
      if (sides.every((e) => parts.get(root(e)) === 1)) return push(f, face, of.uvs ? [of.uvs[f]] : null, false)
      const weigh = (x, y) => [face[t], 1 - y, face[i], (1 - x) * y, face[j], x * y]
      const uv = of.uvs && ((x, y) => [0, 1].map((k) => uvOf(f, t)[k] * (1 - y) + uvOf(f, i)[k] * (1 - x) * y + uvOf(f, j)[k] * x * y))
      return fan(grid, f, face[t], along(sides[base], face[i]), along(sides[t], face[t]), along(sides[j], face[j]).slice().reverse(), weigh, uv)
    }
    const m = spokes.get(f)
    const middle = add(face.flatMap((i) => [i, 1 / n]))
    const heart = lies.at(-1)
    const lines = face.map((i) => [middle, ...Array.from({ length: m - 1 }, (_, r) => add([...heart.flatMap((v, k) => (k % 2 ? v * (1 - (r + 1) / m) : v)), i, (r + 1) / m])), i])
    const uvMiddle = of.uvs && [0, 1].map((k) => face.reduce((sum, _, i) => sum + uvOf(f, i)[k], 0) / n)
    face.forEach((_, i) => {
      const j = (i + 1) % n
      const weigh = (x, y) => [...heart.flatMap((v, k) => (k % 2 ? v * (1 - y) : v)), face[i], (1 - x) * y, face[j], x * y]
      const uv = of.uvs && ((x, y) => [0, 1].map((k) => uvMiddle[k] * (1 - y) + uvOf(f, i)[k] * (1 - x) * y + uvOf(f, j)[k] * x * y))
      fan(grid, f, middle, along(sides[i], face[i]), lines[i], lines[j], weigh, uv)
    })
  })
  const body = carry(of, { points: out, faces: next, uvs }, faceOf, (n) => lies[n])
  return made.length ? fresh(body, made) : of
}

// fan is a grid whose first line is a point. Its rows go from there outward, so that they are laid the other way round.
const fan = (grid, f, tip, base, left, right, weigh, uv) => grid(f, [tip], base.slice().reverse(), right, left, (x, y) => weigh(1 - x, y), uv && ((x, y) => uv(1 - x, y)))

// ---- quads ---------------------------------------------------------------------------------------------------

// quads puts pairs of triangles together where that makes an even face of four corners; the squarest first. Across a sharp
// edge, a border of materials or tags and a seam of the uvs they stay apart.
export function quads(of, turn = 30) {
  const net = netOf(of)
  const kind = of.looks || of.tags ? kindsOf(of) : null
  const least = Math.cos(Math.min(turn, of.crease || CREASE) * RAD)
  const corner = (f, i) => of.faces[f].indexOf(i)
  const uvOf = (f, n) => of.uvs[f].slice(n * 2, n * 2 + 2)
  const same = (f, g, i) => distance2(uvOf(f, corner(f, i)), uvOf(g, corner(g, i))) < 1e-6
  const held = new Set() // edges that stay sharp (body.js) stay edges
  for (let i = 0; i < (of.held?.length ?? 0); i += 3) held.add(net.edge(of.held[i], of.held[i + 1]))
  const pairs = []
  net.edges.forEach(({ a, b, faces }, e) => {
    if (faces.length !== 2 || held.has(e)) return
    const [f, g] = faces
    if (of.faces[f].length !== 3 || of.faces[g].length !== 3 || (kind && kind[f] !== kind[g]) || dot(net.looks[f], net.looks[g]) < least) return
    if (of.uvs && !(same(f, g, a) && same(f, g, b))) return
    const face = together(of.faces[f], of.faces[g])
    if (!face) return
    const at = face.points.map((i) => pointOf(of.points, i))
    const up = unit(at.reduce((sum, p, i) => cross(p, at[(i + 1) % 4]).map((n, k) => n + sum[k]), [0, 0, 0]))
    let much = 0
    for (let i = 0; i < 4; i++) {
      const [u, v] = [unit(sub(at[(i + 3) % 4], at[i])), unit(sub(at[(i + 1) % 4], at[i]))]
      const cos = dot(u, v)
      if (dot(cross(v, u), up) <= 0.17 || Math.abs(cos) > 0.9) return
      much += cos * cos
    }
    pairs.push({ e, f, g, face, much: Number((much + (1 - dot(net.looks[f], net.looks[g])) * 2).toPrecision(6)) })
  })
  pairs.sort((x, y) => x.much - y.much || x.e - y.e)
  const gone = new Map() // a face -> what it becomes with another, or null for one that went into it
  for (const { f, g, face } of pairs) if (!gone.has(f) && !gone.has(g)) (gone.set(f, { ...face, g }), gone.set(g, null))
  const [faces, uvs, faceOf] = [[], of.uvs && [], []]
  of.faces.forEach((own, f) => {
    if (gone.get(f) === null) return
    const face = gone.get(f)
    faces.push(face ? face.points : own)
    uvs?.push(face ? face.points.flatMap((i, n) => uvOf(face.from[n] ? face.g : f, face.corners[n])) : of.uvs[f])
    faceOf.push(f)
  })
  return carry(of, { points: of.points, faces, uvs }, faceOf)
}

// together is the face that two triangles make: its points, which of the two each comes from, and which corner it is there.
function together(one, two) {
  const i = one.findIndex((p) => !two.includes(p))
  const j = two.findIndex((p) => !one.includes(p))
  if (i < 0 || j < 0) return null
  const [a, b] = [(i + 1) % 3, (i + 2) % 3]
  return { points: [one[i], one[a], two[j], one[b]], from: [0, 0, 1, 0], corners: [i, a, j, b] }
}
