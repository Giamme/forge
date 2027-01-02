// charts.js: a body parted into pieces that can be laid flat, and laid flat: what an unwrap needs (ops/unwrap.js), and a
// texture that has no places of its own on its body (paint/ground.js). A piece holds faces that look about the same way and
// ends at sharp edges; where two pieces come of something rolled up, as the side of a cylinder does, they are laid down as
// one. It works on triangles in flat arrays, and the same body is always laid down in the same way.
import { flat, rolledOut, stretchIn } from './flatten.js'
import { joinLow, topOf } from './groups.js'
import { nested, packed, upright } from './packing.js'
import { unfolded } from './unfold.js'
import { RAD } from './vec.js'

const SHARP = 50 // degrees that two faces turn by at an edge where a piece ends
const MANY = 120 // pieces from which on a body is taken for a rough one, whose bumps do not count
const LITTLE = 0.004 // of all of it: a piece that is smaller goes along with its neighbour
const TIGHT = 1.06 // how much a piece of two may be stretched, in the mean, for them to be one
const DEVELOPS = 0.004 // how far the ways that faces look may be from one plane where something is rolled up
const SMALL = 0.3 // of how long all of it is: bodies that are shorter get more dots than large ones
const CLOSER = 2 // times as many dots to a metre, at the most
export const EMPTY = 0.2 // of the square: what covers less of it is long and thin, and may be laid in strips
const STRIPS = [1.25, 1, 0.75, 0.55] // how long a strip may be that is tried, against the side of a square that would hold all
const GAINS = 1.15 // times as much of the square has to be covered for a piece to be cut for it
const COARSE = 0.35 // of a strip: where its triangles are longer than that, they have to be cut themselves
const FEW = 24 // sides at one point that are held against one another as they are
const PIECES = 2 ** 21 // more than a body may have triangles: a triangle and a piece as one number
const nextOf = (h) => (h % 3 === 2 ? h - 2 : h + 1)

// Shell is the triangles of a body with what lies beside each: tris holds three points a triangle, and group says which
// face each is of, since those of one face are never parted. A side is told by the corner that it begins at.
export class Shell {
  constructor(points, tris, group = null) {
    const count = tris.length / 3
    Object.assign(this, { points, tris, group, count })
    this.normals = new Float64Array(count * 3)
    this.areas = new Float64Array(count)
    this.whole = 0
    for (let t = 0; t < count; t++) {
      const [a, b, c] = [tris[t * 3] * 3, tris[t * 3 + 1] * 3, tris[t * 3 + 2] * 3]
      const [ux, uy, uz] = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2]]
      const [vx, vy, vz] = [points[c] - points[a], points[c + 1] - points[a + 1], points[c + 2] - points[a + 2]]
      const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
      const long = Math.sqrt(x * x + y * y + z * z)
      this.areas[t] = long / 2
      this.whole += long / 2
      if (long > 0) this.normals.set([x / long, y / long, z / long], t * 3)
    }
    this.looks = this.normals // where each looks as far as the pieces go: see smoothed
    this.twins = twinsOf(points.length / 3, tris)
    this.cut = new Uint8Array(count * 3) // 1 where a piece ends
    this.hard = new Uint8Array(count * 3) // 1 where it has to
    this.place = new Int32Array(count).fill(-1) // where a triangle is in the list at hand
  }

  dot = (t, x, y, z) => this.looks[t * 3] * x + this.looks[t * 3 + 1] * y + this.looks[t * 3 + 2] * z

  // smoothed has each triangle look where those around it do: the ground under the bumps of a rough body.
  smoothed(rounds) {
    const { count, twins, normals, areas } = this
    let from = normals.map((n, i) => n * areas[Math.floor(i / 3)])
    for (let round = 0; round < rounds; round++) {
      const to = from.slice()
      for (let h = 0; h < twins.length; h++) if (twins[h] >= 0) for (let k = 0; k < 3; k++) to[Math.floor(h / 3) * 3 + k] += from[Math.floor(twins[h] / 3) * 3 + k]
      from = to.map((n) => n / 4)
    }
    for (let t = 0; t < count; t++) {
      const long = Math.hypot(from[t * 3], from[t * 3 + 1], from[t * 3 + 2]) || 1
      for (let k = 0; k < 3; k++) from[t * 3 + k] /= long
    }
    this.looks = from
  }

  // harden has pieces end where faces turn by more than so many degrees, and at the edges between pairs of points.
  harden(degrees, seams = null) {
    const least = Math.cos(degrees * RAD)
    const { twins, normals, tris, hard } = this
    const count = this.points.length / 3
    for (let h = 0; h < twins.length; h++) {
      const g = twins[h]
      if (g < 0) hard[h] = 1
      else if (seams?.has(Math.min(tris[h], tris[g]) * count + Math.max(tris[h], tris[g]))) hard[h] = 1
      else if (degrees < 180) {
        const [a, b] = [Math.floor(h / 3) * 3, Math.floor(g / 3) * 3]
        if (normals[a] * normals[b] + normals[a + 1] * normals[b + 1] + normals[a + 2] * normals[b + 2] < least && !this.within(h)) hard[h] = 1
      }
    }
  }

  // within says whether a side lies inside a face of more corners.
  within = (h) => this.group !== null && this.twins[h] >= 0 && this.group[Math.floor(h / 3)] === this.group[Math.floor(this.twins[h] / 3)]
}

// twinsOf gives for each side the one that runs back along it on the neighbour, or -1 where there is none, or more.
export function twinsOf(count, tris) {
  const start = new Uint32Array(count + 1)
  const low = (h) => Math.min(tris[h], tris[nextOf(h)])
  for (let h = 0; h < tris.length; h++) start[low(h) + 1]++
  for (let i = 0; i < count; i++) start[i + 1] += start[i]
  const at = start.slice(0, count)
  const lists = new Uint32Array(tris.length)
  for (let h = 0; h < tris.length; h++) lists[at[low(h)]++] = h
  const twins = new Int32Array(tris.length).fill(-1)
  const seen = new Map()
  const otherOf = (h, i) => (tris[h] === i ? tris[nextOf(h)] : tris[h])
  for (let i = 0; i < count; i++) {
    const from = start[i]
    const to = start[i + 1]
    // Of the few that nearly every point has each is held against the others: a list for each edge of a million faces is half a gigabyte.
    if (to - from <= FEW) {
      for (let k = from; k < to; k++) {
        const other = otherOf(lists[k], i)
        let [twin, many] = [-1, 0]
        for (let l = from; l < to; l++) if (l !== k && otherOf(lists[l], i) === other) [twin, many] = [lists[l], many + 1]
        if (many === 1 && tris[twin] !== tris[lists[k]]) twins[lists[k]] = twin
      }
      continue
    }
    seen.clear()
    for (let k = from; k < to; k++) {
      const h = lists[k]
      const other = otherOf(h, i)
      const known = seen.get(other)
      if (known === undefined) seen.set(other, [h])
      else known.push(h)
    }
    for (const sides of seen.values()) {
      if (sides.length !== 2 || tris[sides[0]] === tris[sides[1]]) continue
      twins[sides[0]] = sides[1]
      twins[sides[1]] = sides[0]
    }
  }
  return twins
}

// ---- which triangles are of one piece ------------------------------------------------------------------------

// Heap gives the least of what was put in it; of what is alike, the one that came first. The pieces of a sculpt put millions of sides into
// one, so nothing is made on the way but the three lists.
export class Heap {
  constructor() {
    this.costs = []
    this.values = []
    this.orders = []
    this.last = 0
  }

  put(cost, value) {
    const { costs, values, orders } = this
    const order = this.last++
    let i = costs.push(cost) - 1
    values.push(value)
    orders.push(order)
    while (i) {
      const up = (i - 1) >> 1
      if (!(cost < costs[up] || (cost === costs[up] && order < orders[up]))) break
      costs[i] = costs[up]
      values[i] = values[up]
      orders[i] = orders[up]
      i = up
    }
    costs[i] = cost
    values[i] = value
    orders[i] = order
  }

  take() {
    const { costs, values, orders } = this
    const out = values[0]
    const [cost, value, order] = [costs.pop(), values.pop(), orders.pop()]
    const many = costs.length
    if (!many) return out
    let i = 0
    for (;;) {
      let least = i * 2 + 1
      if (least >= many) break
      const other = least + 1
      if (other < many && (costs[other] < costs[least] || (costs[other] === costs[least] && orders[other] < orders[least]))) least = other
      if (!(costs[least] < cost || (costs[least] === cost && orders[least] < order))) break
      costs[i] = costs[least]
      values[i] = values[least]
      orders[i] = orders[least]
      i = least
    }
    costs[i] = cost
    values[i] = value
    orders[i] = order
    return out
  }

  get size() {
    return this.costs.length
  }
}

// parted gives the triangles of `list` numbers of pieces: within each, all look no further than `cone` degrees from the
// way that the piece looks.
export function parted(shell, list, cone) {
  const { looks: normals, areas, twins, hard, group, tris, points } = shell
  const least = Math.cos(cone * RAD)
  const of = new Int32Array(shell.count).fill(-2)
  for (const t of list) of[t] = -1
  const middle = (t, k) => (points[tris[t * 3] * 3 + k] + points[tris[t * 3 + 1] * 3 + k] + points[tris[t * 3 + 2] * 3 + k]) / 3
  const wide = Math.sqrt(list.reduce((sum, t) => sum + areas[t], 0)) || 1
  let pieces = [] // { sum: [x, y, z], seed, at }

  const grow = (heap) => {
    while (heap.size) {
      const both = heap.take()
      const piece = both % PIECES
      const t = (both - piece) / PIECES
      if (of[t] !== -1) continue
      const { sum } = pieces[piece]
      const long = Math.hypot(sum[0], sum[1], sum[2]) || 1
      if (areas[t] > 0 && shell.dot(t, sum[0], sum[1], sum[2]) / long < least) continue
      // All of its face goes along.
      let [from, to] = [t, t]
      if (group) {
        while (from > 0 && group[from - 1] === group[t]) from--
        while (to < shell.count - 1 && group[to + 1] === group[t]) to++
      }
      for (let one = from; one <= to; one++) {
        if (of[one] !== -1) continue
        of[one] = piece
        for (let k = 0; k < 3; k++) sum[k] += normals[one * 3 + k] * areas[one]
      }
      for (let one = from; one <= to; one++) if (of[one] === piece) reach(heap, one, piece)
    }
  }
  const reach = (heap, t, piece) => {
    const { sum, at } = pieces[piece]
    const long = Math.hypot(sum[0], sum[1], sum[2]) || 1
    for (let h = t * 3; h < t * 3 + 3; h++) {
      if (hard[h]) continue
      const other = Math.floor(twins[h] / 3)
      if (of[other] !== -1) continue
      const far = Math.hypot(middle(other, 0) - at[0], middle(other, 1) - at[1], middle(other, 2) - at[2])
      heap.put(1 - shell.dot(other, sum[0], sum[1], sum[2]) / long + (0.05 * far) / wide, other * PIECES + piece)
    }
  }
  const begin = (heap, seed) => {
    const piece = pieces.push({ sum: Array.from(normals.subarray(seed * 3, seed * 3 + 3)), seed, at: [0, 1, 2].map((k) => middle(seed, k)) }) - 1
    heap.put(-1, seed * PIECES + piece)
    return piece
  }
  const large = Array.from(list).sort((a, b) => areas[b] - areas[a] || a - b)
  const rest = () => {
    for (const seed of large) {
      if (of[seed] !== -1) continue
      const heap = new Heap()
      begin(heap, seed)
      grow(heap)
      if (of[seed] === -1) of[seed] = pieces.length - 1 // one of no size looks nowhere
    }
  }
  rest()
  // Then all begin anew at their middles, at the same time, so that they are round and none is a leftover.
  for (let round = 0; round < 2; round++) {
    const best = pieces.map(() => ({ worth: -Infinity, seed: -1 }))
    const centres = pieces.map(() => [0, 0, 0, 0])
    for (const t of list) {
      const centre = centres[of[t]]
      for (let k = 0; k < 3; k++) centre[k] += middle(t, k) * areas[t]
      centre[3] += areas[t]
    }
    for (const t of list) {
      const { sum } = pieces[of[t]]
      const centre = centres[of[t]]
      const far = Math.hypot(...[0, 1, 2].map((k) => middle(t, k) - centre[k] / (centre[3] || 1)))
      const worth = shell.dot(t, ...sum) / (Math.hypot(...sum) || 1) - far / wide
      if (areas[t] > 0 && worth > best[of[t]].worth) best[of[t]] = { worth, seed: t }
    }
    for (const t of list) of[t] = -1
    pieces = []
    const heap = new Heap()
    for (const { seed } of best) if (seed >= 0) begin(heap, seed)
    grow(heap)
    rest()
  }
  return absorbed(shell, list, of, pieces, cone)
}

// absorbed has pieces that are hardly anything go along with the neighbour that they share the most with.
function absorbed(shell, list, of, pieces, cone) {
  const { areas, twins, hard, tris, points } = shell
  const whole = list.reduce((sum, t) => sum + areas[t], 0)
  const size = pieces.map(() => 0)
  for (const t of list) size[of[t]] += areas[t]
  const to = pieces.map((_, i) => i)
  const wide = Math.cos(Math.min(cone * 1.25, 80) * RAD)
  const shared = pieces.map(() => new Map())
  for (const t of list) {
    for (let h = t * 3; h < t * 3 + 3; h++) {
      const g = twins[h]
      if (g < 0 || hard[h]) continue
      const other = of[Math.floor(g / 3)]
      if (other < 0 || other === of[t]) continue
      const [a, b] = [tris[h] * 3, tris[nextOf(h)] * 3]
      const long = Math.hypot(points[a] - points[b], points[a + 1] - points[b + 1], points[a + 2] - points[b + 2])
      shared[of[t]].set(other, (shared[of[t]].get(other) ?? 0) + long)
    }
  }
  const order = pieces.map((_, i) => i).sort((a, b) => size[a] - size[b] || a - b)
  for (const i of order) {
    if (size[i] > whole * LITTLE) break
    const [best] = [...shared[i]].map(([j, long]) => [topOf(to, j), long]).filter(([j]) => j !== topOf(to, i)).sort((a, b) => b[1] - a[1] || a[0] - b[0])
    if (!best) continue
    const [a, b] = [pieces[topOf(to, i)], pieces[best[0]]]
    const sum = a.sum.map((n, k) => n + b.sum[k])
    const long = Math.hypot(...a.sum) * Math.hypot(...b.sum) || 1
    if ((a.sum[0] * b.sum[0] + a.sum[1] * b.sum[1] + a.sum[2] * b.sum[2]) / long < wide) continue
    pieces[best[0]].sum = sum
    to[topOf(to, i)] = best[0]
  }
  const lists = new Map()
  for (const t of list) {
    const piece = topOf(to, of[t])
    if (!lists.has(piece)) lists.set(piece, [])
    lists.get(piece).push(t)
  }
  return [...lists.values()].flatMap((one) => connected(shell, one))
}

// connected gives those of a list that hang together, each by itself: not over sides that end a piece.
export function connected(shell, list, ends = shell.hard) {
  const { twins } = shell
  const own = new Set(list)
  const out = []
  for (const first of list) {
    if (!own.has(first)) continue
    own.delete(first)
    const part = [first]
    for (let i = 0; i < part.length; i++) {
      for (let h = part[i] * 3; h < part[i] * 3 + 3; h++) {
        const other = twins[h] < 0 || ends[h] ? -1 : Math.floor(twins[h] / 3)
        if (own.delete(other)) part.push(other)
      }
    }
    out.push(part.sort((a, b) => a - b))
  }
  return out
}

// ---- laid flat -----------------------------------------------------------------------------------------------

// Piece is some triangles that are laid flat together: ids says for each corner which of its points it is, where a point
// on a cut is there once on each side of it.
export class Piece {
  constructor(shell, list) {
    Object.assign(this, { shell, list })
    const { twins, cut, place } = shell
    list.forEach((t, i) => (place[t] = i))
    const up = new Int32Array(list.length * 3)
    for (let i = 0; i < up.length; i++) up[i] = i
    const local = (h) => place[Math.floor(h / 3)] * 3 + (h % 3)
    list.forEach((t) => {
      for (let h = t * 3; h < t * 3 + 3; h++) {
        const g = twins[h]
        if (g < h || cut[h]) continue
        joinLow(up, local(h), local(nextOf(g)))
        joinLow(up, local(nextOf(h)), local(g))
      }
    })
    this.ids = new Int32Array(up.length)
    this.from = []
    for (let i = 0; i < up.length; i++) {
      const top = topOf(up, i)
      this.ids[i] = top === i ? this.from.push(shell.tris[list[Math.floor(i / 3)] * 3 + (i % 3)]) - 1 : this.ids[top]
    }
    list.forEach((t) => (place[t] = -1))
    this.count = this.from.length
    this.uv = null
    this.ends = null // its rims, where the cuts of the shell are others by now
  }

  // rims are the sides at which it ends, two of its points each.
  get rims() {
    if (this.ends) return this.ends
    const { twins, cut } = this.shell
    const out = []
    this.list.forEach((t, i) => {
      for (let k = 0; k < 3; k++) if (twins[t * 3 + k] < 0 || cut[t * 3 + k]) out.push(this.ids[i * 3 + k], this.ids[i * 3 + ((k + 1) % 3)])
    })
    return out
  }

  // at is the number that the point at a corner of the body has in it, or undefined where that is not of it.
  at(h) {
    this.places ??= new Map(this.list.map((t, i) => [t, i]))
    const i = this.places.get(Math.floor(h / 3))
    return i === undefined ? undefined : this.ids[i * 3 + (h % 3)]
  }

  get normal() {
    const { normals, areas } = this.shell
    const sum = [0, 0, 0]
    for (const t of this.list) for (let k = 0; k < 3; k++) sum[k] += normals[t * 3 + k] * areas[t]
    const long = Math.hypot(...sum)
    return long > 1e-9 * this.shell.whole ? sum.map((n) => n / long) : null
  }
}

// mark has pieces end where one of them meets another.
function mark(shell, lists) {
  const of = new Int32Array(shell.count).fill(-1)
  lists.forEach((list, i) => list.forEach((t) => (of[t] = i)))
  for (let h = 0; h < shell.twins.length; h++) shell.cut[h] = shell.hard[h] || of[Math.floor(h / 3)] !== of[Math.floor(shell.twins[h] / 3)] ? 1 : 0
}

// laid gives some triangles as pieces with a place for each of their points. One that cannot be laid down in one piece is
// parted in smaller ones.
function laid(shell, list, cone, deep = 0) {
  const piece = new Piece(shell, list)
  const from = deep ? null : shell.starts?.(piece)
  if (from && unfolded(piece, from)) return [piece]
  const [cut, first] = [shell.cut, piece.normal]
  // Most of it looks one way, if not each bump of it.
  const { areas, normals } = shell
  const [away, whole] = list.reduce((sum, t) => [sum[0] + (first && normals[t * 3] * first[0] + normals[t * 3 + 1] * first[1] + normals[t * 3 + 2] * first[2] > 0.05 ? 0 : areas[t]), sum[1] + areas[t]], [0, 0])
  const looks = away <= whole * 0.1
  if (looks ? flat(piece, first ?? [0, 0, 1]) : rolledOut(piece)) return [piece]
  if (shell.wholly && unfolded(piece)) return [piece]
  if (list.length === 1 || deep > 24) return [flat(piece, first ?? [0, 0, 1], true) && piece]
  // By where they look, more narrowly each time; what looks one way alone and still lies on itself is halved.
  const parts = cone > 12 && deep < 6 ? parted(shell, list, cone * (looks ? 0.6 : 1)) : halves(shell, list)
  const lists = parts.length > 1 ? parts : halves(shell, list)
  const of = new Map(lists.flatMap((one, i) => one.map((t) => [t, i])))
  for (const t of list) for (let h = t * 3; h < t * 3 + 3; h++) if (!cut[h] && of.get(Math.floor(shell.twins[h] / 3)) !== of.get(t)) cut[h] = 1
  return lists.flatMap((one) => laid(shell, one, cone * 0.75, deep + 1))
}

// halves parts triangles that hang together in two such lots, from two of them that are far apart.
function halves(shell, list) {
  const own = new Set(list)
  const far = (first) => {
    const queue = [first]
    const seen = new Set(queue)
    for (const t of queue) for (let h = t * 3; h < t * 3 + 3; h++) {
      const other = shell.cut[h] ? -1 : Math.floor(shell.twins[h] / 3)
      if (own.has(other) && !seen.has(other)) (seen.add(other), queue.push(other))
    }
    return queue
  }
  const a = far(list[0]).at(-1)
  const b = far(a).at(-1)
  const of = new Map([[a, 0], [b, 1]])
  const queue = a === b ? [a] : [a, b]
  for (const t of queue) for (let h = t * 3; h < t * 3 + 3; h++) {
    const other = shell.cut[h] ? -1 : Math.floor(shell.twins[h] / 3)
    if (own.has(other) && !of.has(other)) (of.set(other, of.get(t)), queue.push(other))
  }
  const [one, two, rest] = [[], [], []]
  for (const t of list) (of.get(t) === 0 ? one : of.get(t) === 1 ? two : rest).push(t)
  if (shell.group) {
    // The triangles of a face stay together, where that leaves two lots.
    const first = new Map()
    for (const t of [...one, ...two]) if (!first.has(shell.group[t])) first.set(shell.group[t], of.get(t))
    const [left, right] = [0, 1].map((side) => [...one, ...two].filter((t) => first.get(shell.group[t]) === side).sort((x, y) => x - y))
    if (left.length && right.length) return [left, right, ...(rest.length ? [rest] : [])]
  }
  return [one, two, rest].filter((lot) => lot.length)
}

// joined lays pieces down as one where they come of something rolled up. It takes the pairs that share the most first,
// and stops after so many triangles were tried.
function joined(shell, pieces) {
  let left = Math.max(60_000, shell.count * 3)
  const { twins, hard, cut, normals, areas, tris, points } = shell
  const refused = new Set()
  if (pieces.length > 400) return pieces
  const sums = new Map(pieces.map((piece) => [piece, momentsOf(piece)]))
  function momentsOf({ list }) {
    const m = new Float64Array(10)
    for (const t of list) {
      const [x, y, z, a] = [normals[t * 3], normals[t * 3 + 1], normals[t * 3 + 2], areas[t]]
      for (const [i, n] of [a, x * a, y * a, z * a, x * x * a, y * y * a, z * z * a, x * y * a, x * z * a, y * z * a].entries()) m[i] += n
    }
    return m
  }
  for (;;) {
    const of = new Int32Array(shell.count).fill(-1)
    pieces.forEach((piece, i) => piece.list.forEach((t) => (of[t] = i)))
    const pairs = new Map()
    for (let h = 0; h < twins.length; h++) {
      const g = twins[h]
      if (g < h || hard[h] || !cut[h]) continue
      const [i, j] = [of[Math.floor(h / 3)], of[Math.floor(g / 3)]]
      if (i < 0 || j < 0 || i === j) continue
      const key = Math.min(i, j) * pieces.length + Math.max(i, j)
      if (!pairs.has(key)) pairs.set(key, { i: Math.min(i, j), j: Math.max(i, j), sides: [], long: 0 })
      const pair = pairs.get(key)
      const [a, b] = [tris[h] * 3, tris[nextOf(h)] * 3]
      pair.sides.push(h)
      pair.long += Math.hypot(points[a] - points[b], points[a + 1] - points[b + 1], points[a + 2] - points[b + 2])
    }
    const order = [...pairs.values()].sort((a, b) => b.long - a.long || a.i - b.i || a.j - b.j)
    let done = false
    for (const { i, j, sides } of order) {
      const [one, two] = [pieces[i], pieces[j]]
      const size = one.list.length + two.list.length
      const key = `${one.list[0]} ${one.list.length} ${two.list[0]} ${two.list.length}`
      if (refused.has(key) || size > left || !develops(sums.get(one), sums.get(two))) continue
      left -= size
      const both = sewn(shell, one, two, along(shell, sides))
      if (!both) {
        refused.add(key)
        continue
      }
      sums.set(both, momentsOf(both))
      pieces = [...pieces.filter((piece) => piece !== one && piece !== two), both]
      done = true
      break
    }
    if (!done) return pieces
  }
}

// develops says whether the ways that the faces of two pieces look lie in one plane, as those of a cylinder or a cone do.
function develops(a, b) {
  const m = a.map((n, i) => n + b[i])
  const w = m[0] || 1
  const [x, y, z] = [m[1] / w, m[2] / w, m[3] / w]
  const [xx, yy, zz, xy, xz, yz] = [m[4] / w - x * x, m[5] / w - y * y, m[6] / w - z * z, m[7] / w - x * y, m[8] / w - x * z, m[9] / w - y * z]
  const sum = xx + yy + zz
  if (sum < 1e-9) return true
  // The least of its three widths is 0 where the determinant is: about that against the other two.
  const minors = xx * yy - xy * xy + xx * zz - xz * xz + yy * zz - yz * yz
  const det = xx * (yy * zz - yz * yz) - xy * (xy * zz - yz * xz) + xz * (xy * yz - yy * xz)
  return minors < 1e-9 * sum * sum || det / minors < DEVELOPS * sum
}

// along gives those of some sides that follow one another, as far as the longest such row goes.
function along(shell, sides) {
  const { tris, points } = shell
  const at = new Map()
  sides.forEach((h) => [tris[h], tris[nextOf(h)]].forEach((p) => at.set(p, [...(at.get(p) ?? []), h])))
  const left = new Set(sides)
  let best = { long: -1, row: [] }
  for (const first of sides) {
    if (!left.delete(first)) continue
    const row = [first]
    for (const h of row) for (const p of [tris[h], tris[nextOf(h)]]) for (const other of at.get(p)) if (left.delete(other)) row.push(other)
    const long = row.reduce((sum, h) => {
      const [a, b] = [tris[h] * 3, tris[nextOf(h)] * 3]
      return sum + Math.hypot(points[a] - points[b], points[a + 1] - points[b + 1], points[a + 2] - points[b + 2])
    }, 0)
    if (long > best.long) best = { long, row }
  }
  return best.row
}

// sewn lays two pieces down as one that hangs together along a row of sides, or gives null and leaves them as they were.
function sewn(shell, one, two, row) {
  const { cut, twins } = shell
  for (const h of row) cut[h] = cut[twins[h]] = 0
  const both = new Piece(shell, [...one.list, ...two.list].sort((a, b) => a - b))
  // To begin with the second lies against the first, where they meet.
  const start = new Float64Array(both.count * 2)
  const put = (piece, move) => {
    piece.list.forEach((t, i) => {
      for (let k = 0; k < 3; k++) {
        const [from, to] = [piece.ids[i * 3 + k] * 2, both.at(t * 3 + k) * 2]
        const [x, y] = move(piece.uv[from], piece.uv[from + 1])
        start[to] = x
        start[to + 1] = y
      }
    })
  }
  const pairs = row.flatMap((h) => {
    const g = twins[h]
    const [a, b] = one.at(h) === undefined ? [g, h] : [h, g]
    return [[one.at(a), two.at(nextOf(b))], [one.at(nextOf(a)), two.at(b)]]
  })
  put(two, laidTo(pairs.map(([a, b]) => [two.uv[b * 2], two.uv[b * 2 + 1], one.uv[a * 2], one.uv[a * 2 + 1]])))
  put(one, (x, y) => [x, y])
  if (flat(both, null, false, start) && stretchIn(both).mean < TIGHT) return both
  for (const h of row) cut[h] = cut[twins[h]] = 1
  return null
}

// laidTo is the move in the plane, a turn and a way, that brings some places nearest to others: [x, y, to x, to y] each.
function laidTo(pairs) {
  const mean = [0, 1, 2, 3].map((k) => pairs.reduce((sum, one) => sum + one[k], 0) / pairs.length)
  let [c, s] = [0, 0]
  for (const [x, y, u, v] of pairs) {
    const [dx, dy, du, dv] = [x - mean[0], y - mean[1], u - mean[2], v - mean[3]]
    c += dx * du + dy * dv
    s += dx * dv - dy * du
  }
  const long = Math.hypot(c, s) || 1
  c /= long
  s /= long
  return (x, y) => [mean[2] + (x - mean[0]) * c - (y - mean[1]) * s, mean[3] + (x - mean[0]) * s + (y - mean[1]) * c]
}

// ---- all of it -----------------------------------------------------------------------------------------------

// layFlat lays triangles down on one square, from 0 to 1, no two over one another and all of one size against the body: two
// numbers for each corner. Pieces are those that look about one way, no further than `cone` degrees from it, or, where
// seams names the edges to cut along (a Set of low point * count + high point), those that these leave. margin is how
// far they stand apart, as a part of the square. With strips a body that would cover less than that part of it
// has its long pieces cut across and laid side by side. Such a cut follows the edges that are there; crossed are those
// that it would rather cut in two, for each cut: [low point, high point, how far from the first] each (see strips.js). closer()
// gives places at which small pieces lie in the gaps of large ones as well. wholly has a piece between seams stay one that is too round to lie
// flat with its angles kept, such as a face: it is stretched where it has to be (unfold.js). starts gives where
// the points of such a piece lie to begin with, or null. several says that bodies which do not hang together are looked at each by itself, and
// that small ones of them lie larger than they are against the others (nearer).
export function layFlat(points, tris, { group = null, cone = 60, seams = null, margin = 0.006, strips = 0, wholly = false, starts = null, several = false } = {}) {
  const shell = new Shell(points, tris, group)
  Object.assign(shell, { wholly, starts })
  const all = Array.from({ length: shell.count }, (_, t) => t)
  shell.harden(seams ? 180 : SHARP, seams)
  let lists = seams ? connected(shell, all) : parted(shell, all, cone)
  if (!seams && lists.length > MANY) lists = (several ? apart(shell, lists) : [lists]).flatMap((own) => (own.length > MANY ? roughly(shell, own, cone) : own))
  mark(shell, lists)
  let pieces = lists.flatMap((list) => laid(shell, list, cone))
  if (!seams) pieces = joined(shell, pieces)
  if (several) nearer(shell, pieces)
  const uvs = together(pieces, shell.count, margin)
  let out = { uvs, pieces: pieces.length, full: fullOf(uvs), cut: false, crossed: [] }
  let parts = pieces
  if (out.full < strips) ({ parts = pieces, ...out } = inStrips(shell, pieces, margin, out))
  // closer has small pieces in the gaps of large ones, which takes a while.
  return { ...out, closer: () => together(parts, shell.count, margin, nested) }
}

// bodiesIn says of each triangle of which body it is, by a number: of those that hang together.
function bodiesIn(shell) {
  const body = new Int32Array(shell.count)
  connected(shell, Array.from(body, (_, t) => t), new Uint8Array(shell.hard.length)).forEach((list, n) => list.forEach((t) => (body[t] = n)))
  return body
}

// nearer has the pieces of a small body lie up to CLOSER times as large on the picture as they are: a knob, a lamp or a screw of a machine is
// looked at from nearer than its walls, and would be a few dots else. It costs the walls little, as such bodies are small.
function nearer(shell, pieces) {
  const body = bodiesIn(shell)
  const boxes = new Map() // a body -> its box
  const all = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  for (let t = 0; t < shell.count; t++) {
    const box = boxes.get(body[t]) ?? boxes.set(body[t], [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]).get(body[t])
    for (let h = t * 3; h < t * 3 + 3; h++) {
      for (let k = 0; k < 3; k++) {
        const n = shell.points[shell.tris[h] * 3 + k]
        for (const one of [box, all]) [one[k], one[k + 3]] = [Math.min(one[k], n), Math.max(one[k + 3], n)]
      }
    }
  }
  const long = (box) => Math.max(...[0, 1, 2].map((k) => box[k + 3] - box[k]))
  const whole = long(all)
  for (const piece of pieces) {
    const times = Math.min(CLOSER, Math.sqrt((SMALL * whole) / (long(boxes.get(body[piece.list[0]])) || whole)))
    if (times > 1) piece.uv = piece.uv.map((n) => n * times)
  }
}

// apart gives the pieces of each body by itself, where several that do not hang together are one: a machine of many plain parts is not rough.
function apart(shell, lists) {
  const body = bodiesIn(shell)
  const out = new Map()
  for (const list of lists) out.has(body[list[0]]) ? out.get(body[list[0]]).push(list) : out.set(body[list[0]], [list]) // prettier-ignore
  return [...out.values()]
}

// roughly gives the pieces of a rough body anew: its bumps are no edges.
function roughly(shell, lists, cone) {
  const { hard } = shell
  const all = lists.flat().sort((a, b) => a - b)
  shell.hard = new Uint8Array(hard.length)
  shell.harden(120)
  shell.smoothed(12)
  const fewer = parted(shell, all, Math.max(cone, 65))
  shell.looks = shell.normals
  const isLess = fewer.length < lists.length * 0.7
  if (isLess) for (const t of all) for (let h = t * 3; h < t * 3 + 3; h++) hard[h] = shell.hard[h]
  shell.hard = hard
  return isLess ? fewer : lists
}

// fullOf is how much of the square the places of some triangles cover, of all where list does not name them.
export function fullOf(uvs, list = null) {
  let sum = 0
  for (let n = 0, count = list ? list.length : uvs.length / 6; n < count; n++) {
    const i = (list ? list[n] : n) * 6
    sum += Math.abs((uvs[i + 2] - uvs[i]) * (uvs[i + 5] - uvs[i + 1]) - (uvs[i + 4] - uvs[i]) * (uvs[i + 3] - uvs[i + 1])) / 2
  }
  return sum
}

// inStrips lays pieces down that are cut across where they are long, in as many parts as have the square covered best. was
// is how they lie uncut, and stays where cutting gains little.
function inStrips(shell, pieces, margin, was) {
  const side = Math.sqrt(shell.whole) || 1
  const boxes = pieces.map((piece) => {
    const { uv, wide, high } = upright(piece)
    const first = wide >= high ? 0 : 1
    return { along: uv.filter((_, i) => i % 2 === first), long: Math.max(wide, high), wide: Math.min(wide, high) }
  })
  let best = was
  let finer = { could: was.full, crossed: [] }
  for (const part of STRIPS) {
    const counts = boxes.map(({ long }) => Math.ceil(long / (side * part) - 1e-6))
    if (counts.every((n) => n < 2)) continue
    const own = shell.cut.slice()
    const cut = pieces.map((piece, i) => (counts[i] > 1 ? acrossed(shell, piece, boxes[i], counts[i]) : { parts: [piece], crossed: [] }))
    shell.cut = own
    const parts = cut.flatMap((one) => one.parts)
    const uvs = together(parts, shell.count, margin)
    const full = fullOf(uvs)
    if (full > best.full * (best === was ? GAINS : 1.03)) best = { uvs, parts, pieces: parts.length, full, cut: true }
    const crossed = cut.flatMap((one) => one.crossed)
    const could = coverOf(boxes, counts) * side * side
    // The longest parts are tried first: more cuts have to be worth it, as each takes triangles.
    if (crossed.length && could > finer.could * 1.3) finer = { could, crossed }
  }
  return { ...best, crossed: finer.could > best.full * GAINS ? finer.crossed : [] }
}

// coverOf is about how much of a square, for each square metre in them, pieces cover that are cut in so many parts each.
function coverOf(boxes, counts) {
  const room = Math.sqrt(boxes.reduce((sum, { long, wide }) => sum + long * wide, 0)) * 1.12 // some is lost between them
  return 1 / Math.max(room, ...boxes.map(({ long, wide }, i) => Math.max(long / counts[i], wide))) ** 2
}

// acrossed cuts a piece that has its places in so many parts of one length, along its edges: { parts, crossed }. Where its
// triangles are long against such a part, crossed has for each cut the edges that lie across it.
function acrossed(shell, piece, { along, long }, count) {
  const { list, ids, uv } = piece
  const { areas, tris, twins, cut, group } = shell
  const step = long / count
  const at = (i, k) => along[ids[i * 3 + k]]
  const row = new Map(list.map((t, i) => [t, i]))
  // A triangle goes where its middle is, and the triangles of one face go together.
  const middles = new Map()
  list.forEach((t, i) => {
    const key = group ? group[t] : t
    const sum = middles.get(key) ?? middles.set(key, [0, 0]).get(key)
    sum[0] += at(i, 0) + at(i, 1) + at(i, 2)
    sum[1] += 3
  })
  const of = Int32Array.from(list, (t) => {
    const [sum, all] = middles.get(group ? group[t] : t)
    return Math.min(count - 1, Math.max(0, Math.floor(sum / all / step)))
  })
  const lines = Array.from({ length: count - 1 }, () => new Map())
  let [coarse, whole] = [0, 0]
  list.forEach((t, i) => {
    const all = [at(i, 0), at(i, 1), at(i, 2)]
    whole += areas[t]
    if (Math.max(...all) - Math.min(...all) > step * COARSE) coarse += areas[t]
    for (let k = 0; k < 3; k++) {
      const h = t * 3 + k
      if (!cut[h] && of[row.get(Math.floor(twins[h] / 3))] !== of[i]) cut[h] = 1
      const [a, b, p, q] = [all[k], all[(k + 1) % 3], tris[h], tris[nextOf(h)]]
      for (let n = Math.max(1, Math.ceil(Math.min(a, b) / step)); n < count && n <= Math.max(a, b) / step; n++) {
        const part = (n * step - a) / (b - a || 1)
        lines[n - 1].set(Math.min(p, q) * shell.points.length + Math.max(p, q), p < q ? [p, q, part] : [q, p, 1 - part])
      }
    }
  })
  const lots = Array.from({ length: count }, () => [])
  list.forEach((t, i) => lots[of[i]].push(t))
  const parts = lots.flatMap((lot) => connected(shell, lot, cut)).map((lot) => {
    const part = new Piece(shell, lot)
    part.uv = new Float64Array(part.count * 2)
    lot.forEach((t, i) => {
      for (let k = 0; k < 6; k++) part.uv[part.ids[i * 3 + (k >> 1)] * 2 + (k & 1)] = uv[ids[row.get(t) * 3 + (k >> 1)] * 2 + (k & 1)]
    })
    part.ends = part.rims // the next try has other cuts
    return part
  })
  return { parts, crossed: coarse > whole * 0.3 ? lines.map((line) => [...line.values()]).filter((line) => line.length) : [] }
}

// layDown packs pieces that have their places already, two numbers for each corner of the triangles, in metres. A piece
// is what hangs together, in the body and in its places.
export function layDown(points, tris, places, { group = null, margin = 0.006, apart = () => false } = {}) {
  const shell = new Shell(points, tris, group)
  const size = Math.sqrt(shell.whole) || 1
  const off = (h, g) => Math.abs(places[h * 2] - places[g * 2]) + Math.abs(places[h * 2 + 1] - places[g * 2 + 1]) > size * 1e-7
  for (let h = 0; h < shell.twins.length; h++) {
    const g = shell.twins[h]
    if (g < 0 || apart(Math.floor(h / 3), Math.floor(g / 3)) || off(h, nextOf(g)) || off(nextOf(h), g)) shell.hard[h] = shell.cut[h] = 1
  }
  const pieces = connected(shell, Array.from({ length: shell.count }, (_, t) => t)).map((list) => {
    const piece = new Piece(shell, list)
    piece.uv = new Float64Array(piece.count * 2)
    list.forEach((t, i) => {
      for (let k = 0; k < 6; k++) piece.uv[piece.ids[i * 3 + (k >> 1)] * 2 + (k & 1)] = places[t * 6 + k]
    })
    return piece
  })
  return { uvs: together(pieces, shell.count, margin), pieces: pieces.length }
}

// together packs pieces into the square and gives the places of all corners.
function together(pieces, count, margin, pack = packed) {
  const out = new Float64Array(count * 6)
  const places = pack(pieces.map((piece) => ({ uv: piece.uv, rims: piece.rims })), margin)
  pieces.forEach(({ list, ids }, i) => {
    list.forEach((t, n) => {
      for (let k = 0; k < 3; k++) {
        out[t * 6 + k * 2] = places[i][ids[n * 3 + k] * 2]
        out[t * 6 + k * 2 + 1] = places[i][ids[n * 3 + k] * 2 + 1]
      }
    })
  })
  return out
}
