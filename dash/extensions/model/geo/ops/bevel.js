// bevel.js: takes the sharpness off edges and points. Each edge becomes a strip, flat or round, as wide as it is told on both of
// its faces. What happens at a point goes by how many of its edges are cut: one alone ends there, two run on into one
// another, and where three or more meet a piece as of a ball is set in, with rows that go on from those of the strips. No
// face that was there bends, and a closed body stays closed.
import { pointOf } from '../body.js'
import { BARE, Draft, NEW, below, fail, fansOf, outOf, plain, someEdges, somePoints, unrolled, uvAt } from '../draft.js'
import { netOf, other } from '../net.js'
import { say } from '../told.js'
import { RAD, add, clamp, cross, distance, dot, length, mul, sub, unit } from '../vec.js'

const BLUNT = 0.76 * Math.PI // the widest corner of a face whose other side a strip ends on
const HARD = 3e-6 // how much two faces may turn that count as one flat one

export const bevel = {
  label: 'Bevel',
  about: 'cuts edges off, flat or round, or corners: what makes a thing look made. The strips are "new"',
  fields: {
    select: { kind: 'select', of: null, needed: true, about: 'which edges, such as { "sharp": 30 } for all of a box, or { "tag": "new", "outline": true }' },
    width: { kind: 'length', of: 0.02, some: true, about: 'how far from the edge it begins on both faces, in metres' },
    steps: { kind: 'count', of: 1, min: 1, max: 16, about: 'rows of faces across it: 1 is one flat cut, 3 is round' },
    round: { kind: 'part', of: 1, about: 'with steps: 1 is truly round, 0 flat' },
    what: { kind: 'choice', of: 'edges', from: ['edges', 'points'], about: 'points cuts the chosen corners off, and leaves the edges' },
  },
  make: (of, { select, width, steps, round, what }) => {
    const net = netOf(of)
    if (what === 'points') {
      const chosen = somePoints(of, select)
      return cutOff(of, { width, steps, round, points: new Set([...chosen.keys()].filter((i) => chosen[i] > 0.5 && net.around(i).length)) })
    }
    const chosen = someEdges(of, select)
    const cut = chosen.filter((e) => net.edges[e].faces.length === 2)
    if (!cut.length) fail(`the ${chosen.length === 1 ? 'edge that it meets is' : `${chosen.length} edges that it meets are`} open, with a face on one side only: solidify gives a sheet a thickness first`)
    say({ edges: cut.length })
    return cutOff(of, { width, steps, round, edges: new Set(cut) })
  },
}

// A place where the outline of what is cut away turns: { u, id }. u is how far it is from the point for every metre of width.
function cutOff(of, { width, steps, round, edges = new Set(), points = new Set() }) {
  const net = netOf(of)
  const draft = new Draft(of)
  const swaps = new Map() // face -> what stands at its corners now, by their place: { ids, first, last }
  const swap = (f, i, ids, first, last = first) => {
    if (!swaps.has(f)) swaps.set(f, new Map())
    swaps.get(f).set(of.faces[f].indexOf(i), { ids, first, last })
  }
  const ends = new Map() // edge -> { point: the row across its end there, from the face after it to the face before it }
  const fills = [] // faces to close the corners with, once all points are known
  const how = { of, net, draft, width, steps, round, swap, ends, fills }
  const touched = new Set(points)
  for (const e of edges) touched.add(net.edges[e].a).add(net.edges[e].b)
  for (const i of [...touched].sort((a, b) => a - b)) {
    for (const fan of fansOf(of, i)) {
      if (points.has(i)) cornerOff(how, i, fan)
      else if (fan.edges.some((e) => edges.has(e))) edgesOff(how, i, fan, edges)
    }
  }
  roomFor(of, net, swaps, width)

  of.faces.forEach((face, f) => {
    const own = swaps.get(f)
    if (!own) return draft.keep(f)
    const ids = []
    const uv = []
    face.forEach((i, at) => {
      for (const id of own.get(at)?.ids ?? [i]) {
        ids.push(id)
        uv.push(...(id === i ? [of.uvs?.[f][at * 2] ?? 0, of.uvs?.[f][at * 2 + 1] ?? 0] : uvAt(of, f, at, draft.at(id))))
      }
    })
    draft.face(ids, uv, f)
  })
  for (const e of [...ends.keys()].sort((a, b) => a - b)) strip(of, net, draft, e, ends.get(e))
  for (const [ids, f, corner] of fills) {
    draft.face(ids, ids.flatMap((id) => uvAt(of, f, corner, draft.at(id))), f, NEW | BARE)
  }
  return draft.done()
}

// roomFor says so when a side of a face would have no length left.
function roomFor(of, net, swaps, width) {
  let most = Infinity
  const still = [0, 0, 0]
  for (const [f, own] of swaps) {
    const face = of.faces[f]
    face.forEach((i, at) => {
      const next = (at + 1) % face.length
      const [a, b] = [own.get(at)?.last ?? still, own.get(next)?.first ?? still]
      if (a === still && b === still) return
      const way = sub(pointOf(of.points, face[next]), pointOf(of.points, i))
      const long = length(way)
      const less = -dot(sub(b, a), way) / (long || 1)
      if (less > 1e-12) most = Math.min(most, long / less)
    })
  }
  if (width > most * 0.9999) fail(`width ${plain(width)} is more than there is room for: at most ${below(most * 0.999)} fits beside the shortest edge there. Choose fewer edges, or merge short ones first. On a fine mesh, smooth with the same choice, as outline or with grow, rounds them as well`)
}

// strip puts in the faces along an edge, between the rows across its two ends.
function strip(of, net, draft, e, rows) {
  const { a, b, faces } = net.edges[e]
  // The face that has the edge from a to b lies after it at a, and before it at b.
  const left = faces.find((f) => goes(of.faces[f], a, b))
  const [one, two] = [rows.get(a).line, rows.get(b).line.slice().reverse()]
  // Where a point stays on the end of a strip, it lies between two of the row: after which of them, counted from the left.
  const [atA, atB] = [rows.get(a).between, rows.get(b).between === null ? null : one.length - 2 - rows.get(b).between]
  const flat = unrolled(of, left, of.faces[left].indexOf(a))
  const place = pointOf(of.points, a)
  const along = unit(sub(pointOf(of.points, b), place))
  const side = unit(cross(net.looks[left], along))
  const wide = of.uvs && distance([...flat(0, 0), 0], [...flat(1, 0), 0]) / (distance(pointOf(of.points, b), place) || 1)
  const pictures = (id, far) => {
    if (!of.uvs) return [0, 0]
    const by = sub(draft.at(id), place)
    const [from, to] = [flat(0, far), flat(1, far)]
    const t = wide ? dot(by, along) / (distance(pointOf(of.points, b), place) || 1) : 0
    return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
  }
  let far = [one, two].map((row) => -dot(sub(draft.at(row[0]), place), side))
  for (let k = 0; k < one.length - 1; k++) {
    const next = [one, two].map((row, i) => far[i] + distance(draft.at(row[k]), draft.at(row[k + 1])))
    const corners = [[one[k + 1], next[0]], [two[k + 1], next[1]], ...(atB === k ? [[b, (next[1] + far[1]) / 2]] : []), [two[k], far[1]], [one[k], far[0]], ...(atA === k ? [[a, (next[0] + far[0]) / 2]] : [])]
    draft.face(corners.map(([id]) => id), corners.flatMap(([id, d]) => pictures(id, d)), left, NEW | BARE)
    far = next
  }
}

const goes = (face, a, b) => face[(face.indexOf(a) + 1) % face.length] === b

// ---- at a point ----------------------------------------------------------------------------------------------

// row gives the points from one place to another over what was a corner at `to`: a part of a circle where the two are as far
// from it, and one of an ellipse else. half is half the angle by which the surface turns there.
function row({ draft, steps, round }, i, from, last, to, half) {
  const [p, q] = [draft.at(from), draft.at(last)]
  const out = [from]
  for (let k = 1; k < steps; k++) out.push(draft.point(between(p, q, to, half, k / steps, round), [i, 1]))
  return [...out, last]
}

// shareOf is where a part t of the angle lies in the terms of the curve, from 0 to 1.
function shareOf(half, t) {
  if (half < 1e-4) return t
  const [a, b] = [Math.sin(half * t), Math.sin(half * (1 - t))]
  return a / (a + b)
}

function between(p, q, to, half, t, round) {
  const s = shareOf(half, t)
  const [a, b, c] = [(1 - s) * (1 - s), 2 * Math.cos(half) * s * (1 - s), s * s]
  const all = a + b + c
  return p.map((n, k) => (n * (1 - s) + q[k] * s) * (1 - round) + ((n * a + to[k] * b + q[k] * c) / all) * round)
}

const halfTurn = (a, b) => Math.min(Math.acos(clamp(dot(a, b), -1, 1)) / 2, 80 * RAD)

// edgesOff cuts at a point the edges of a fan that are chosen.
function edgesOff(how, i, { edges: around, faces, closed }, chosen) {
  const { of, net, draft, width, swap, ends, fills } = how
  const here = pointOf(of.points, i)
  const n = around.length
  const at = (k) => ((k % n) + n) % n
  const ways = around.map((e) => unit(sub(pointOf(of.points, other(net.edges[e], i)), here)))
  const looks = faces.map((f) => net.looks[f])
  // The angle of each face there; one of more than half a circle is a dent of its outline.
  const angles = faces.map((_, k) => {
    const [a, b] = [ways[k], ways[at(k + 1)]]
    const angle = Math.atan2(dot(cross(a, b), looks[k]), dot(a, b))
    return angle <= 1e-9 ? angle + Math.PI * 2 : angle
  })
  const cut = around.flatMap((e, k) => (chosen.has(e) ? [k] : []))
  const point = (u) => draft.point(add(here, mul(u, width)), [i, 1])
  const place = (u) => ({ u, id: point(u) })
  const mine = (k, line, between = null) => {
    if (!ends.has(around[k])) ends.set(around[k], new Map())
    ends.get(around[k]).set(i, { line, between })
  }
  const bend = (k) => {
    if (dot(looks[k], looks[at(k - 1)]) < -0.9999) fail(`two faces lie back to back at [${here.map(plain).join(', ')}], so nothing can be cut off there: choose other edges`)
    return halfTurn(looks[k], looks[at(k - 1)])
  }

  // What stays between two edges that are cut turns about one new place.
  const meet = (a, b) => {
    const many = at(b - a) || n
    const inner = Array.from({ length: many }, (_, k) => at(a + k))
    const look = looks[inner[0]]
    const angle = inner.reduce((sum, k) => sum + angles[k], 0)
    if (many === 1 || (angle < Math.PI * 2 - 0.05 && inner.every((k) => dot(looks[k], look) > 1 - HARD))) {
      return add(cross(look, ways[a]), mul(ways[a], clamp(1 / Math.tan(angle / 2), -20, 20)))
    }
    // Not flat: it goes along the edge between them that is nearest to their middle.
    let [best, off, sum] = [1, Infinity, 0]
    let split = 0
    for (let k = 1; k < many; k++) {
      sum += angles[inner[k - 1]]
      if (Math.abs(angle - 2 * sum) < off - 1e-9) [best, off, split] = [k, Math.abs(angle - 2 * sum), sum]
    }
    const long = (turn) => 1 / Math.max(Math.sin(Math.min(turn, Math.PI / 2)), 0.2)
    return mul(ways[inner[best]], (long(split) + long(angle - split)) / 2)
  }

  if (closed && cut.length > 1) {
    const corners = cut.map((k, c) => place(meet(k, cut[(c + 1) % cut.length])))
    cut.forEach((k, c) => {
      const next = cut[(c + 1) % cut.length]
      for (let j = k; ; j = at(j + 1)) {
        swap(faces[j], i, [corners[c].id], corners[c].u)
        if (at(j + 1) === next) break
      }
    })
    if (cut.length === 2) {
      const line = row(how, i, corners[0].id, corners[1].id, here, (bend(cut[0]) + bend(cut[1])) / 2)
      mine(cut[0], line)
      mine(cut[1], line.slice().reverse())
      return
    }
    const sides = cut.map((k, c) => {
      const before = corners[(c + cut.length - 1) % cut.length]
      const to = add(here, mul(ways[k], (width * (dot(corners[c].u, ways[k]) + dot(before.u, ways[k]))) / 2))
      const half = bend(k)
      const line = row(how, i, corners[c].id, before.id, to, half)
      mine(k, line)
      return { ids: line.slice().reverse(), to, half } // from the corner before to its own
    })
    // Side c of the piece goes from corner c to the one after it.
    patch(how, i, corners.map((one) => one.id), corners.map((_, c) => sides[(c + 1) % cut.length]), steepOf(cut.map((k) => looks[k])), [faces[cut[0]], of.faces[faces[cut[0]]].indexOf(i)])
    return
  }

  // Where a strip ends, or the surface does: beside the first and the last one the outline goes along the edges there, or, where
  // there is none to go along, square to it within the face.
  const beside = (k, face, next, sign) => {
    if (angles[face] < BLUNT && !(n === 2 && closed)) return { ...place(mul(ways[next], 1 / Math.max(Math.sin(angles[face]), 0.05))), on: next }
    return { ...place(mul(cross(looks[face], ways[k]), sign)), on: null }
  }
  const [first, last] = [cut[0], cut.at(-1)]
  const after = beside(last, last, at(last + 1), 1)
  const before = beside(first, at(first - 1), at(first - 1), -1)
  const corners = [before, ...cut.slice(1).map((k, c) => place(meet(cut[c], k))), after] // from before the first to after the last
  // The point itself stays where a face beyond needs it.
  const beyond = []
  for (let j = at(last + 1); closed ? j !== at(first - 1) : j < faces.length; j = closed ? at(j + 1) : j + 1) beyond.push(j)
  if (!closed) for (let j = 0; j < first - 1; j++) beyond.push(j)
  const stays = after.on === null || before.on === null || (closed ? beyond.length !== 1 : beyond.length > 0) || cut.length > 1
  // On a flat surface the point lies on the end of the strip itself, and is one more corner of the face there.
  const flat = stays && cut.length === 1 && length(cross(after.u, before.u)) < 1e-6 * length(after.u) * length(before.u) && dot(after.u, before.u) < 0
  // What the faces beyond have from the point to where the strip ends on this side and on that one.
  let [ahead, behind] = [[after.id], [before.id]]
  const lines = cut.map((k, c) => {
    const line = row(how, i, corners[c + 1].id, corners[c].id, here, bend(k))
    if (!flat) mine(k, line)
    else {
      const same = line.findIndex((id) => distance(draft.at(id), here) < width * 1e-6)
      const m = same >= 0 ? same - 1 : line.findIndex((id, at_) => at_ < line.length - 1 && dot(sub(draft.at(id), here), sub(draft.at(line[at_ + 1]), here)) < 0)
      ;[ahead, behind] = [line.slice(0, m + 1).reverse(), line.slice(same >= 0 ? same + 1 : m + 1).reverse()]
      if (same >= 0) mine(k, line.with(same, i))
      else mine(k, line, m)
    }
    return line
  })
  const zero = [0, 0, 0]
  swap(faces[last], i, after.on === null ? [i, ...ahead] : [after.id], after.on === null ? zero : after.u, after.u)
  swap(faces[at(first - 1)], i, before.on === null ? [...behind, i] : [before.id], before.u, before.on === null ? zero : before.u)
  cut.slice(1).forEach((k, c) => {
    for (let j = cut[c]; j < k; j++) swap(faces[j], i, [corners[c + 1].id], corners[c + 1].u)
  })
  if (!stays) {
    if (beyond.length) swap(faces[beyond[0]], i, lines[0].slice().reverse(), before.u, after.u)
    return
  }
  for (const j of beyond) {
    const [out, into] = [after.on === j && after.on !== null, before.on === at(j + 1) && before.on !== null]
    if (out || into) swap(faces[j], i, [...(into ? behind : []), i, ...(out ? ahead : [])], into ? before.u : zero, out ? after.u : zero)
  }
  if (flat) return
  const [f, corner] = [faces[first], of.faces[faces[first]].indexOf(i)]
  for (const line of lines) for (let k = 0; k < line.length - 1; k++) fills.push([[line[k + 1], line[k], i], f, corner])
}

// cornerOff cuts a point off: across all of its edges.
function cornerOff(how, i, { edges: around, faces, closed }) {
  const { of, net, draft, width, swap, fills } = how
  const here = pointOf(of.points, i)
  const n = around.length
  const ways = around.map((e) => unit(sub(pointOf(of.points, other(net.edges[e], i)), here)))
  if (ways.some((one, k) => ways.some((two, l) => l > k && dot(one, two) > 1 - 1e-9))) fail(`two edges lie on one another at [${here.map(plain).join(', ')}], so that corner cannot be cut off: choose other points`)
  const ids = ways.map((way) => draft.point(add(here, mul(way, width)), [i, 1]))
  const turns = faces.map((_, k) => (Math.PI - Math.acos(clamp(dot(ways[k], ways[(k + 1) % n]), -1, 1))) / 2)
  const lines = []
  faces.forEach((f, k) => {
    const next = (k + 1) % n
    // Two faces alone share the line between them.
    const line = closed && n === 2 && k === 1 ? lines[0].slice().reverse() : row(how, i, ids[k], ids[next], here, turns[k])
    lines.push(line)
    swap(f, i, line.slice().reverse(), ways[next], ways[k])
  })
  const corner = [faces[0], of.faces[faces[0]].indexOf(i)]
  if (closed && n > 2) patch(how, i, ids, lines.map((line, k) => ({ ids: line, to: here, half: turns[k] })), null, corner)
  else if (!closed && n > 2) fills.push([[...lines.flatMap((line) => line.slice(0, -1)), ids.at(-1)], ...corner])
}

// ---- the piece in a corner -----------------------------------------------------------------------------------

// steepOf is the angle between the middle way of some faces and each of them: that of a box's corner where they lie so that
// none can be told.
const BOX = Math.acos(1 / Math.sqrt(3))
function steepOf(looks) {
  const long = length(outOf(looks))
  const angle = long > 1 ? Math.acos(1 / long) : 0
  return angle > 20 * RAD && angle < 75 * RAD ? angle : BOX
}

// patch fills a corner with sides, each { ids, to, half } from one corner to the next. A corner of n sides is n fields of a
// chessboard about its middle, or about a middle face where the rows are odd. steep makes it a piece of the ball that
// touches all faces there; without it the corner stays as flat as its sides have it.
function patch({ draft, fills, steps, round }, i, corners, sides, steep, [f, corner]) {
  const n = corners.length
  const half = steps >> 1
  const even = steps % 2 === 0
  const places = corners.map((id) => draft.at(id))
  const grid = gridOf(n, steps, steep)
  const known = new Map()
  const idOf = (c, j, k) => {
    if (k === 0) return sides[c].ids[j]
    if (j === 0) return sides[(c + n - 1) % n].ids[steps - k]
    // On the line between two fields a point is of the next one, and the middle is of the first.
    if (even && j === half) return k === half ? inner(0, half, half) : inner((c + 1) % n, k, half)
    return inner(c, j, k)
  }
  const inner = (c, j, k) => {
    const key = (c * 64 + j) * 64 + k
    if (!known.has(key)) known.set(key, draft.point(on(c, j, k), [i, 1]))
    return known.get(key)
  }
  const on = (c, j, k) => {
    const { shares, bump } = grid[j][k]
    const here = pointOf(draft.of.points, i)
    const flat = [0, 0, 0]
    const sum = [0, 0, 0]
    let all = 0
    const put = (p, much) => {
      all += much
      for (let a = 0; a < 3; a++) sum[a] += p[a] * much
    }
    for (let m = 0; m < n; m++) {
      const s = shares[(m - c + n) % n]
      const next = shares[(m + 1 - c + n) % n]
      for (let a = 0; a < 3; a++) flat[a] += places[m][a] * s
      put(places[m], s * s)
      put(sides[m].to, 2 * Math.cos(sides[m].half) * s * next)
    }
    put(here, bump)
    return flat.map((m, a) => m * (1 - round) + (sum[a] / all) * round)
  }
  const face = (...ids) => fills.push([ids, f, corner])
  for (let c = 0; c < n; c++) {
    for (let j = 0; j < half; j++) for (let k = 0; k < half; k++) face(idOf(c, j, k), idOf(c, j + 1, k), idOf(c, j + 1, k + 1), idOf(c, j, k + 1))
    const next = (c + 1) % n
    if (!even) for (let k = 0; k < half; k++) face(idOf(c, half, k), idOf(next, k, half), idOf(next, k + 1, half), idOf(c, half, k + 1))
  }
  if (!even) face(...corners.map((_, c) => idOf(c, half, half)))
}

// gridOf says for each point of the first field how much of each corner it has (shares), and how much of what was cut away,
// so that it lies on a ball in a corner whose faces are all alike (bump).
const grids = new Map()
function gridOf(n, steps, steep) {
  const key = `${n} ${steps} ${steep === null ? '' : Math.round(steep * 500)}`
  if (!grids.has(key)) {
    if (grids.size > 500) grids.clear()
    grids.set(key, gridMade(n, steps, steep))
  }
  return grids.get(key)
}

function gridMade(n, steps, steep) {
  const tau = Math.PI * 2
  const rim = Array.from({ length: n }, (_, c) => [Math.cos((tau * c) / n), Math.sin((tau * c) / n)])
  const looks = rim.map(([x, y]) => [x * Math.sin(steep ?? BOX), y * Math.sin(steep ?? BOX), Math.cos(steep ?? BOX)])
  const turn = dot(looks[0], looks[1])
  const weight = Math.sqrt((1 + turn) / 2)
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const half = steps >> 1
  const line = Array.from({ length: half + 1 }, (_, k) => 2 * shareOf(Math.acos(weight), k / steps))
  return line.map((u, j) => line.map((v, k) => {
    if (!j || !k) return null
    const [one, two] = [mid(rim[0], rim[1]), mid(rim[n - 1], rim[0])]
    const p = [0, 1].map((a) => (1 - u) * (1 - v) * rim[0][a] + u * (1 - v) * one[a] + (1 - u) * v * two[a])
    const raw = rim.map((at, c) => {
      const [before, after] = [rim[(c + n - 1) % n], rim[(c + 1) % n]]
      return area(before, at, after) / (area(p, before, at) * area(p, at, after))
    })
    const all = raw.reduce((sum, s) => sum + s, 0)
    const shares = raw.map((s) => s / all)
    if (steep === null) return { shares, bump: 0 }
    let q = [0, 0, 0]
    let d = 0
    shares.forEach((s, c) => {
      const next = (c + 1) % n
      q = add(q, add(mul(looks[c], s * s), mul(add(looks[c], looks[next]), (2 * weight * s * shares[next]) / (1 + turn))))
      d += s * s + 2 * weight * s * shares[next]
    })
    // The place of the corner that was cut away is at [0, 0, top], and the ball has a radius of one.
    const top = 1 / Math.cos(steep)
    const [a, b, c] = [top * top - 1, 2 * (q[2] * top - d), dot(q, q) - d * d]
    return { shares, bump: Math.max(0, (-b + Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a)) }
  }))
}
