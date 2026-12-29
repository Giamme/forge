// lines.js: the edge of a part as a person would have drawn it: straight lines, arcs and curves, with as few points as
// it takes, sharp where it is sharp. First the edge is cut into lines and arcs, wherever that costs least: each piece has
// its price, and so has each point that is off. Then pieces that run into each other become one curve where that is
// cheaper; and corners go where the two sides meet, not where the picture's soft edge has rounded them.
import { cubic } from '../geo/fit.js'

const GAP = 0.8 // what is nearer than this to an end of a piece may be the other's
const STEP = 0.7 // two pieces side by side that are further apart than this do not run into each other
const TAU = Math.PI * 2
const { hypot, abs, min, max, sqrt, PI } = Math

const unit = (x, y) => {
  const n = hypot(x, y) || 1
  return [x / n, y / n]
}
const angle = (a, b) => abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]))

// ---- cutting

// lineOf is a contour as a line of points from one on: how far along each is, how much it counts, and how much the edge
// turns there. One that is open has an end.
function lineOf({ points, count, hidden, open = false, bow = 2.5 }, start, unseen) {
  const n = open ? points.length - 1 : points.length
  const P = Array.from({ length: n + 1 }, (_, i) => points[open ? i : (start + i) % n])
  const [S, W, bend] = [new Float64Array(n + 1), new Float64Array(n + 1), new Float64Array(n + 1)]
  for (let i = 1; i <= n; i++) S[i] = S[i - 1] + hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])
  for (let i = 0; i <= n; i++) {
    const k = open ? i : (start + i) % n
    W[i] = ((S[min(n, i + 1)] - S[max(0, i - 1)]) / 2) * count[k] * (hidden?.[k] ? unseen : 1) + 1e-6
  }
  for (let i = 0; i <= n; i++) {
    const [p, q, r] = [reach(P, n, i, -bow, open), P[i], reach(P, n, i, bow, open)]
    bend[i] = open && (!i || i === n) ? PI : angle([q[0] - p[0], q[1] - p[1]], [r[0] - q[0], r[1] - q[1]])
  }
  return { P, S, W, bend, n, start, open }
}

// reach is the point that is about so far along a line from another; a closed one goes round.
function reach(P, n, i, far, open) {
  const step = far < 0 ? -1 : 1
  let k = i
  for (let gone = 0, many = 0; gone < abs(far) && many < n / 3; many++) {
    if (open && (k + step < 0 || k + step > n)) break
    const next = k + step < 0 ? n - 1 : k + step > n ? 1 : k + step
    gone += hypot(P[next][0] - P[k][0], P[next][1] - P[k][1])
    k = next
  }
  return P[k]
}

// Sums are what a line and a circle need to know of some points: s, x, y, xx, xy, yy, z, xz, yz, zz, how many.
const SUMS = 11
function add(to, x, y, w) {
  const z = x * x + y * y
  to[0] += w
  to[1] += w * x
  to[2] += w * y
  to[3] += w * x * x
  to[4] += w * x * y
  to[5] += w * y * y
  to[6] += w * z
  to[7] += w * x * z
  to[8] += w * y * z
  to[9] += w * z * z
  to[10]++
}

// misfit is how far off points are from the line and from the circle nearest to them, squared and summed. long and chord
// are how long the piece is along its edge and from end to end: a line is as long either way, and an arc by as much
// longer as its circle says. least says that there is no shorter piece: an edge may turn back within it, and has to go on.
const off = { line: 0, arc: 0 }
function misfit(m, long, chord, least) {
  const slack = long * 0.12 + 1
  off.line = long - chord > slack && !least ? Infinity : 0
  off.arc = off.line
  if (m[10] < 3) return
  const s = m[0]
  const [cxx, cxy, cyy] = [m[3] - (m[1] * m[1]) / s, m[4] - (m[1] * m[2]) / s, m[5] - (m[2] * m[2]) / s]
  off.line += max(0, (cxx + cyy - sqrt((cxx - cyy) * (cxx - cyy) + 4 * cxy * cxy)) / 2)
  off.arc = off.line
  const flat = cxx * cyy - cxy * cxy
  if (m[10] < 4 || flat < 1e-9) return
  const [cxz, cyz, czz] = [m[7] - (m[1] * m[6]) / s, m[8] - (m[2] * m[6]) / s, m[9] - (m[6] * m[6]) / s]
  const [A, B] = [(cxz * cyy - cyz * cxy) / flat, (cyz * cxx - cxz * cxy) / flat]
  const r2 = (m[6] - A * m[1] - B * m[2]) / s + (A * A + B * B) / 4
  if (r2 <= 1) return
  const r = sqrt(r2)
  if (abs(2 * r * Math.sin(min(PI, long / (2 * r))) - chord) < slack) off.arc = max(0, czz - A * cxz - B * cyz) / (4 * r2)
}

// cut finds the cheapest pieces of a line: [{from, to, round, sharp}]. sharp says of a piece that a corner is where it
// begins: near that its points do not count, for a soft edge is round there.
function cut({ P, S, W, bend, n, open }, { sigma, price, stride: least = 1 }) {
  const stride = max(least, Math.round(n / 600))
  const nodes = []
  for (let i = 0; i < n; i += stride) nodes.push(i)
  nodes.push(n)
  const many = nodes.length
  const per = 1 / (sigma * sigma)
  const most = open ? Infinity : S[n] * 0.8
  // What a corner costs besides: little where the edge turns at once, and more where it is hardly more than a bend.
  const extra = (i) => (bend[i] < 0.3 ? Infinity : price * (0.3 + 1.6 * max(0, 1.2 - bend[i])))
  // For each node, first as a place where the edge goes on evenly, then as a corner.
  const cost = [new Float64Array(many).fill(Infinity), new Float64Array(many).fill(Infinity)]
  const back = [new Int32Array(many), new Int32Array(many)]
  cost[0][0] = 0
  const corner = bend[0] > 0.6 ? 1 : 0
  if (corner) [cost[0][0], cost[1][0]] = [Infinity, 0]
  const [all, late, head, both] = [new Float64Array(SUMS), new Float64Array(SUMS), new Float64Array(SUMS), new Float64Array(SUMS)]
  for (let a = 0; a < many - 1; a++) {
    const from = nodes[a]
    const [ox, oy] = P[from]
    all.fill(0)
    late.fill(0)
    head.fill(0)
    // Where the edge goes on evenly both pieces run through its point.
    let k = from
    for (; k <= n && S[k] < S[from] + GAP; k++) add(head, P[k][0] - ox, P[k][1] - oy, W[k])
    let l = k
    for (let b = a + 1; b < many; b++) {
      const to = nodes[b]
      const long = S[to] - S[from]
      if (long > most) break
      const chord = hypot(P[to][0] - ox, P[to][1] - oy)
      for (; k <= to; k++) add(all, P[k][0] - ox, P[k][1] - oy, W[k])
      let cheapest = Infinity
      for (let end = 0; end < 2; end++) {
        const last = to === n ? corner : end
        if (last !== end || (end && bend[to] < 0.3)) continue
        if (end) for (; l < to && S[l] <= S[to] - GAP; l++) add(late, P[l][0] - ox, P[l][1] - oy, W[l])
        const some = end ? late : all
        for (let start = 0; start < 2; start++) {
          if (cost[start][a] === Infinity) continue
          if (start) misfit(some, long, chord, b === a + 1)
          else {
            for (let i = 0; i < SUMS; i++) both[i] = some[i] + head[i]
            misfit(both, long, chord, b === a + 1)
          }
          const [line, arc] = [price + off.line * per, price * 1.4 + off.arc * per]
          cheapest = min(cheapest, line, arc)
          const now = cost[start][a] + min(line, arc) + (end ? extra(to) : 0)
          if (now < cost[end][b]) [cost[end][b], back[end][b]] = [now, a * 4 + start * 2 + (arc < line ? 1 : 0)]
        }
      }
      // Two pieces would be cheaper by now.
      if (cheapest > price * 4.5 && long > 3) break
    }
  }
  const out = []
  for (let [b, end] = [many - 1, corner]; b > 0; ) {
    const how = back[end][b]
    const [a, start] = [how >> 2, (how >> 1) & 1]
    out.unshift({ from: nodes[a], to: nodes[b], round: (how & 1) === 1, sharp: start === 1, ends: end === 1 })
    ;[b, end] = [a, start]
  }
  return out
}

// ---- fitting one piece

const straight = (x, y, dx, dy) => ({ round: false, x, y, dx, dy })

// range is the points that say how a piece runs: not those a corner has rounded.
function range({ S }, { from, to, sharp, ends }) {
  const gap = min(GAP, (S[to] - S[from]) / 4)
  let [a, b] = [from, to]
  if (sharp) while (a < to && S[a] < S[from] + gap) a++
  if (ends) while (b > from && S[b] > S[to] - gap) b--
  return a < b ? [a, b] : [from, to]
}

function lineThrough(line, piece) {
  const { P, W } = line
  const [a, b] = range(line, piece)
  let [s, sx, sy, sxx, sxy, syy] = [0, 0, 0, 0, 0, 0]
  const [ox, oy] = P[a]
  for (let k = a; k <= b; k++) {
    const [x, y, w] = [P[k][0] - ox, P[k][1] - oy, W[k]]
    s += w
    sx += w * x
    sy += w * y
    sxx += w * x * x
    sxy += w * x * y
    syy += w * y * y
  }
  const [mx, my] = [sx / s, sy / s]
  const turn = Math.atan2(2 * (sxy - s * mx * my), sxx - s * mx * mx - (syy - s * my * my)) / 2
  let [dx, dy] = [Math.cos(turn), Math.sin(turn)]
  if (dx * (P[b][0] - P[a][0]) + dy * (P[b][1] - P[a][1]) < 0) [dx, dy] = [-dx, -dy]
  return straight(ox + mx, oy + my, dx, dy)
}

function arcThrough(line, piece) {
  const { P, W } = line
  const [a, b] = range(line, piece)
  // First the circle that is right on its square, then a few steps to the one that is right.
  let [s, sx, sy, sxx, sxy, syy, sz, sxz, syz] = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  const [ox, oy] = P[a]
  for (let k = a; k <= b; k++) {
    const [x, y, w] = [P[k][0] - ox, P[k][1] - oy, W[k]]
    const z = x * x + y * y
    s += w
    sx += w * x
    sy += w * y
    sxx += w * x * x
    sxy += w * x * y
    syy += w * y * y
    sz += w * z
    sxz += w * x * z
    syz += w * y * z
  }
  const [cxx, cxy, cyy] = [sxx - (sx * sx) / s, sxy - (sx * sy) / s, syy - (sy * sy) / s]
  const flat = cxx * cyy - cxy * cxy
  if (!(flat > 1e-9)) return null
  const [cxz, cyz] = [sxz - (sx * sz) / s, syz - (sy * sz) / s]
  let [cx, cy] = [(cxz * cyy - cyz * cxy) / flat / 2, (cyz * cxx - cxz * cxy) / flat / 2]
  let r = sqrt(max(1e-6, (sz - 2 * cx * sx - 2 * cy * sy) / s + cx * cx + cy * cy))
  for (let step = 0; step < 6; step++) {
    let [m, ux, uy, uxx, uxy, uyy, e, ex, ey] = [0, 0, 0, 0, 0, 0, 0, 0, 0]
    for (let k = a; k <= b; k++) {
      const [x, y, w] = [P[k][0] - ox - cx, P[k][1] - oy - cy, W[k]]
      const d = hypot(x, y) || 1e-9
      const [u, v, off] = [x / d, y / d, d - r]
      m += w
      ux += w * u
      uy += w * v
      uxx += w * u * u
      uxy += w * u * v
      uyy += w * v * v
      e += w * off
      ex += w * off * u
      ey += w * off * v
    }
    const [a11, a12, a22] = [uxx - (ux * ux) / m, uxy - (ux * uy) / m, uyy - (uy * uy) / m]
    const [b1, b2] = [ex - (e * ux) / m, ey - (e * uy) / m]
    const det = a11 * a22 - a12 * a12
    if (!(abs(det) > 1e-12)) break
    const [gx, gy] = [(b1 * a22 - b2 * a12) / det, (b2 * a11 - b1 * a12) / det]
    if (hypot(gx, gy) > r) break
    cx += gx
    cy += gy
    r += (e - gx * ux - gy * uy) / m
    if (hypot(gx, gy) < 1e-4) break
  }
  let turn = 0
  for (let k = a; k < b; k++) turn += (P[k][0] - ox - cx) * (P[k + 1][1] - oy - cy) - (P[k][1] - oy - cy) * (P[k + 1][0] - ox - cx)
  return { round: true, x: ox + cx, y: oy + cy, r, turn: turn >= 0 ? 1 : -1 }
}

// between is every point from one on, to another; a line that is closed goes on from its end with its start.
function between(from, to, n) {
  if (from < to) return Array.from({ length: to - from }, (_, k) => from + k)
  if (from === to) return []
  return [...Array.from({ length: n - from }, (_, k) => from + k), ...Array.from({ length: to }, (_, k) => k)]
}

// ---- what two pieces make of the place where they meet

const onto = (shape, p) => {
  if (!shape.round) {
    const t = (p[0] - shape.x) * shape.dx + (p[1] - shape.y) * shape.dy
    return [shape.x + t * shape.dx, shape.y + t * shape.dy]
  }
  const [u, v] = unit(p[0] - shape.x, p[1] - shape.y)
  return [shape.x + u * shape.r, shape.y + v * shape.r]
}

const wayAt = (shape, p) => {
  if (!shape.round) return [shape.dx, shape.dy]
  const [u, v] = unit(p[0] - shape.x, p[1] - shape.y)
  return [-v * shape.turn, u * shape.turn]
}

// meet is where two shapes cross, nearest to a point; null when they do not.
function meet(a, b, near) {
  if (!a.round && !b.round) {
    const d = a.dx * b.dy - a.dy * b.dx
    if (abs(d) < 0.02) return null
    const t = ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / d
    return [a.x + t * a.dx, a.y + t * a.dy]
  }
  let x, y, dx, dy, c
  if (a.round && b.round) {
    const d = hypot(b.x - a.x, b.y - a.y)
    if (d < 1e-6 || d > a.r + b.r || d < abs(a.r - b.r)) return null
    const [u, v] = [(b.x - a.x) / d, (b.y - a.y) / d]
    const t = (d * d + a.r * a.r - b.r * b.r) / (2 * d)
    ;[x, y, dx, dy, c] = [a.x + u * t, a.y + v * t, -v, u, sqrt(max(0, a.r * a.r - t * t))]
  } else {
    const [line, arc] = a.round ? [b, a] : [a, b]
    ;[x, y] = onto(line, [arc.x, arc.y])
    const far = hypot(x - arc.x, y - arc.y)
    if (far > arc.r) return null
    ;[dx, dy, c] = [line.dx, line.dy, sqrt(arc.r * arc.r - far * far)]
  }
  const [one, two] = [[x + dx * c, y + dy * c], [x - dx * c, y - dy * c]]
  return hypot(one[0] - near[0], one[1] - near[1]) < hypot(two[0] - near[0], two[1] - near[1]) ? one : two
}

const apartAt = (a, b, at) => {
  const [p, q] = [onto(a, at), onto(b, at)]
  return hypot(p[0] - q[0], p[1] - q[1])
}

// touch is where two shapes run into each other without a corner.
function touch(a, b, near) {
  if (a.round && b.round) {
    // On the line through both middles; one lies in the other when they turn the same way.
    const [large, little] = a.r > b.r ? [a, b] : [b, a]
    const [u, v] = unit(little.x - large.x, little.y - large.y)
    const k = a.turn === b.turn ? 1 : -1
    const [p, q] = [[large.x + u * large.r, large.y + v * large.r], [little.x + k * u * little.r, little.y + k * v * little.r]]
    if (hypot(p[0] - q[0], p[1] - q[1]) < 0.4) return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
    const [s, t] = [onto(a, near), onto(b, near)]
    return [(s[0] + t[0]) / 2, (s[1] + t[1]) / 2]
  }
  const [line, arc] = a.round ? [b, a] : [a, b]
  return onto(line, [arc.x, arc.y])
}

// tipOf is where the sides of a corner cross, and how far the edge stays away from that point.
function tipOf(line, a, b) {
  const { P, S, n } = line
  const at = meet(a.shape, b.shape, P[b.from])
  if (!at) return null
  let off = Infinity
  const see = (i) => {
    const [p, q] = [P[i], P[i + 1]]
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]]
    const t = min(1, max(0, ((at[0] - p[0]) * dx + (at[1] - p[1]) * dy) / (dx * dx + dy * dy || 1)))
    off = min(off, hypot(p[0] + t * dx - at[0], p[1] + t * dy - at[1]))
  }
  const [back, on] = [max(4, (S[a.to] - S[a.from]) * 0.7), max(4, (S[b.to] - S[b.from]) * 0.7)]
  for (let i = a.to - 1; i >= 0 && S[a.to] - S[i] < back; i--) see(i)
  for (let i = b.from; i < n && S[i] - S[b.from] < on; i++) see(i)
  return { at, off }
}

// Where two pieces meet there is one point, {at, corner, way, line, price}: a corner, or a place where both run the same
// way (line says that a line decides which). A slight bend may be either: whichever fits better, so there are two of them.
// Or their corner is round or cut off, and a small piece goes between: {piece, ends}.
function link(line, a, b, { sigma, corner, price, joint }) {
  const { P, S, W, n } = line
  const node = P[b.from]
  const [one, two] = [wayAt(a.shape, node), wayAt(b.shape, node)]
  const turn = angle(one, two)
  const lines = !a.shape.round && !b.shape.round
  const tip = tipOf(line, a, b)
  const half = max(0.04, (PI - turn) / 2)
  // The sides of a corner cross ahead of it. Two that run back side by side may as well cross behind.
  const ahead = tip && (turn <= corner || ((tip.at[0] - node[0]) * one[0] + (tip.at[1] - node[1]) * one[1] > -1 && (tip.at[0] - node[0]) * two[0] + (tip.at[1] - node[1]) * two[1] < 1))
  // A soft edge rounds even a sharp corner a little, and a narrow one more; of a very narrow one little is sure.
  const sharp = ahead && tip.off <= 0.08 + sigma + (0.36 + sigma + 0.25 * min(1, half)) / Math.tan(half)
  const middle = () => {
    const [p, q] = [onto(a.shape, node), onto(b.shape, node)]
    return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
  }
  // The middle of a stroke cuts its corners; the stroke's outer edge says how round they are.
  const r = joint && tip && turn > corner * 0.6 ? joint(tip, one, two, half) : null
  if (r !== null) {
    const back = r / Math.tan(half)
    if (back < 0.2) return { all: [{ at: tip.at, corner: true, price: 0 }] }
    const [p, q] = [onto(a.shape, [tip.at[0] - one[0] * back, tip.at[1] - one[1] * back]), onto(b.shape, [tip.at[0] + two[0] * back, tip.at[1] + two[1] * back])]
    let [from, to] = [a.to, b.from]
    while (from > a.from + 1 && hypot(P[from][0] - tip.at[0], P[from][1] - tip.at[1]) < back) from--
    while (to < b.to - 1 && hypot(P[to][0] - tip.at[0], P[to][1] - tip.at[1]) < back) to++
    const side = one[0] * two[1] - one[1] * two[0] > 0 ? 1 : -1
    return { piece: { from, to, round: true, shape: { round: true, x: p[0] - one[1] * side * r, y: p[1] + one[0] * side * r, r, turn: side }, put: true }, ends: [p, q] }
  }
  if (turn <= corner) {
    const long = ({ from, to }) => S[to] - S[from]
    if (lines && sharp) return { all: [{ at: tip.at, corner: false, way: long(a) > long(b) ? one : two, line: true, price: 0 }] }
    if (!lines) {
      const room = max(1.5, min(long(a), long(b)) * 0.45)
      const at = touch(a.shape, b.shape, node)
      // One goes on beside the other, not from where it ends: a step.
      const [p, q] = [onto(a.shape, node), onto(b.shape, node)]
      if (hypot(p[0] - q[0], p[1] - q[1]) > STEP && apartAt(a.shape, b.shape, at) > STEP) return { piece: { from: b.from, to: b.from, round: false, shape: straight(...p, ...unit(q[0] - p[0], q[1] - p[1])), put: true }, ends: [p, q] }
      const place = hypot(at[0] - node[0], at[1] - node[1]) < room ? at : middle()
      const flat = !a.shape.round ? a.shape : !b.shape.round ? b.shape : null
      const [s, t] = [wayAt(a.shape, place), wayAt(b.shape, place)]
      const all = [{ at: place, corner: false, way: flat ? [flat.dx, flat.dy] : unit(s[0] + t[0], s[1] + t[1]), line: !!flat, price: 0 }]
      if (turn > 0.09) all.push({ at: tip && hypot(tip.at[0] - node[0], tip.at[1] - node[1]) < room && tip.off < 0.1 + sigma * 2 ? tip.at : middle(), corner: true, price: price * 0.6 })
      return { all }
    }
  } else if (sharp) return { all: [{ at: tip.at, corner: true, price: 0 }] }
  // As far back on either side as the edge keeps to what was found there. Of a stroke's middle not every point is sure.
  const unsure = (k) => joint && W[k] < 0.02
  const keeps = (shape, k) => {
    if (unsure(k)) return false
    const p = onto(shape, P[k])
    return hypot(p[0] - P[k][0], p[1] - P[k][1]) < max(0.12, sigma * 1.5)
  }
  let [from, to] = [a.to, b.from]
  while (from > a.from + 1 && S[a.to] - S[from] < 5 && !keeps(a.shape, from)) from--
  while (to < b.to - 1 && S[to] - S[b.from] < 5 && !keeps(b.shape, to)) to++
  const [p, q] = [onto(a.shape, P[from]), onto(b.shape, P[to])]
  const across = hypot(p[0] - q[0], p[1] - q[1])
  if (across < 0.15) return { all: [{ at: middle(), corner: true, price: 0 }] }
  // The point between that is furthest out says how round it is.
  let [far, top] = [-1, node]
  const [ux, uy] = [(q[0] - p[0]) / across, (q[1] - p[1]) / across]
  for (const k of between(from, to, n)) {
    if (unsure(k)) continue
    const d = abs((P[k][0] - p[0]) * uy - (P[k][1] - p[1]) * ux)
    if (d > far) [far, top] = [d, P[k]]
  }
  const arc = far > 0.12 ? through(p, top, q) : null
  const good = arc && arc.r < across * 2 + 0.5 && far < across * 0.75 + 0.6
  return { piece: { from, to, round: !!good, shape: good ? arc : straight(p[0], p[1], ux, uy), put: true }, ends: [p, q] }
}

// through is the circle through three points.
function through(p, q, r) {
  const [ax, ay, bx, by] = [q[0] - p[0], q[1] - p[1], r[0] - p[0], r[1] - p[1]]
  const d = 2 * (ax * by - ay * bx)
  if (abs(d) < 1e-6) return null
  const [a2, b2] = [ax * ax + ay * ay, bx * bx + by * by]
  const [x, y] = [(by * a2 - ay * b2) / d, (ax * b2 - bx * a2) / d]
  return { round: true, x: p[0] + x, y: p[1] + y, r: hypot(x, y), turn: d > 0 ? 1 : -1 }
}

// ---- the whole edge

// snap puts a line that is as good as level, upright or at 45 degrees exactly so.
function snap(shape, long, off) {
  const near = Math.round(Math.atan2(shape.dy, shape.dx) / (PI / 4))
  const turn = near * (PI / 4)
  if (abs(shape.dx * Math.sin(turn) - shape.dy * Math.cos(turn)) * long > off) return shape
  const even = near % 2 === 0 ? Math.round : (v) => v
  return { ...shape, dx: even(Math.cos(turn)), dy: even(Math.sin(turn)) }
}

function sharpest({ points, count }) {
  const n = points.length
  let [most, where] = [-1, 0]
  const reach = max(2, min(5, Math.floor(n / 6)))
  for (let i = 0; i < n; i++) {
    const [p, q, r] = [points[(i - reach + n) % n], points[i], points[(i + reach) % n]]
    const turn = angle([q[0] - p[0], q[1] - p[1]], [r[0] - q[0], r[1] - q[1]])
    if (turn * min(1, count[i] * 50) > most) [most, where] = [turn * min(1, count[i] * 50), i]
  }
  return where
}

// outline makes a contour a closed line of pieces: {from: [x, y], pieces: [{to: [x, y], round: {r, large, sweep} | null,
// c: [p1, p2] | null}]}. options are sigma (how far off its points are), price (of one more piece) and corner (from which
// angle on it is one).
export function outline(contour, options) {
  // Beneath another part an edge need not be exact, only stay there.
  const unseen = min(1, (options.sigma / 0.5) ** 2)
  let line = lineOf(contour, sharpest(contour), unseen)
  let pieces = shaped(line, cut(line, options), options)
  if (pieces.length > 1) {
    // Once more, from a place that is sure to be an end: the sharpest corner, or the end of the longest line.
    const turn = (i) => angle(wayAt(pieces.at(i - 1).shape, line.P[pieces[i].from]), wayAt(pieces[i].shape, line.P[pieces[i].from]))
    const worth = (i) => (turn(i) > options.corner ? 1e5 + turn(i) : pieces[i].shape.round ? 0 : line.S[pieces[i].to] - line.S[pieces[i].from])
    let best = 0
    for (let i = 1; i < pieces.length; i++) if (worth(i) > worth(best)) best = i
    if (best || worth(0) < 1e5) {
      line = lineOf(contour, (line.start + pieces[best].from) % line.n, unseen)
      pieces = shaped(line, cut(line, options), options)
    }
  }
  return pieces.length === 1 ? whole(line, pieces[0]) : drawn(line, pieces, options)
}

// strokeOf makes a line that is open a few pieces, as outline does with an edge; its ends stay where they are.
export function strokeOf(way, options) {
  const line = lineOf({ ...way, open: true }, 0, 1)
  return drawn(line, shaped(line, cut(line, options), options), options)
}

const shaped = (line, pieces, { sigma }) =>
  pieces.map((piece) => {
    const arc = piece.round ? arcThrough(line, piece) : null
    if (arc && arc.r > 1 && arc.r < 1e4) return { ...piece, shape: arc }
    return { ...piece, round: false, shape: snap(lineThrough(line, piece), line.S[piece.to] - line.S[piece.from], max(0.1, sigma * 2)) }
  })

function drawn(line, cuts, options) {
  const { P, W, n, open } = line
  // The pieces and, before each, what the end may be where it begins.
  const [pieces, ends] = [[], []]
  const fixed = (at) => [{ at, corner: true, price: 0 }]
  const links = cuts.map((piece, i) => (open && !i ? { all: fixed(P[0]) } : link(line, cuts.at(i - 1), piece, options)))
  for (const [i, { piece, ends: both, all }] of links.entries()) {
    const [before, after] = [cuts.at(i - 1), cuts[i]]
    if (!piece) {
      ends.push(all)
      pieces.push(after)
      continue
    }
    for (const [at, a, b] of [[both[0], before, piece], [both[1], piece, after]]) {
      const [one, two] = [wayAt(a.shape, at), wayAt(b.shape, at)]
      ends.push([{ at, corner: angle(one, two) > 0.6 || !piece.round, way: a === piece ? two : one, price: 0 }])
    }
    pieces.push(piece, after)
  }
  // What a small piece has taken is no longer its neighbours'.
  const many = pieces.length
  for (const [i, { put, from, to }] of pieces.entries()) {
    if (!put) continue
    pieces[(i + many - 1) % many] = { ...pieces[(i + many - 1) % many], to: from }
    pieces[(i + 1) % many] = { ...pieces[(i + 1) % many], from: to }
  }
  for (const [i, piece] of pieces.entries()) pieces[i] = { ...piece, span: between(piece.from, piece.to, n) }
  // From one corner on, or from any end when there is none.
  const sure = (end) => end.length === 1 && end[0].corner
  const first = open ? 0 : max(0, ends.findIndex(sure))
  ends[first] = ends[first].slice(0, 1)
  if (open) ends.push(fixed(P[n]))
  const at = (i) => (open ? i : (first + i) % many)
  const out = { from: ends[first][0].at, pieces: [] }
  for (let i = 0; i < many; ) {
    // As far as the pieces run into each other, they may be one curve.
    let j = i + 1
    while (j < many && !sure(ends[at(j)])) j++
    const range = (from, to, all) => Array.from({ length: to - from }, (_, k) => all[at(from + k)])
    out.pieces.push(...run(range(i, j, pieces), range(i, j + 1, ends), { P, W }, options))
    i = j
  }
  return out
}

// run draws pieces that run into each other: each as it is, or a few as one curve, whatever is cheapest.
function run(pieces, ends, line, { sigma, price }) {
  const many = pieces.length
  const per = 1 / (sigma * sigma)
  // For each end, and each way it may be: what it costs to get there, and how.
  const best = ends.map((all) => all.map(() => ({ cost: Infinity })))
  for (const start of best[0]) start.cost = 0
  const offer = (i, u, j, v, cost, { to, round = null, c = null }) => {
    const all = best[i][u].cost + cost + ends[j][v].price
    if (all < best[j][v].cost) best[j][v] = { cost: all, from: best[i][u], piece: { to, round, c } }
  }
  for (let i = 0; i < many; i++) {
    for (const [u, from] of ends[i].entries()) {
      for (const [v, to] of ends[i + 1].entries()) {
        const own = simple(pieces[i], from, to, line, per, sigma)
        offer(i, u, i + 1, v, price * (pieces[i].shape.round ? 1.4 : 1) + own.cost, own)
      }
      for (let j = pieces[i].shape.round ? i + 1 : i + 2; j <= many && j - i < 14; j++) {
        let good = j < i + 4
        for (const [v, to] of ends[j].entries()) {
          const curve = bent(pieces.slice(i, j), from, to, line)
          if (!curve || curve.most > max(0.35, sigma * 5)) continue
          good = true
          offer(i, u, j, v, price * 1.7 + curve.all * per, { to: curve.c[3], c: [curve.c[1], curve.c[2]] })
        }
        if (!good) break
      }
    }
  }
  const out = []
  for (let end = best[many].reduce((a, b) => (b.cost < a.cost ? b : a)); end.piece; end = end.from) out.unshift(end.piece)
  return out
}

// bent is the one curve that is nearest to a few pieces.
function bent(pieces, from, to, { P, W }) {
  const span = pieces.flatMap((piece) => piece.span)
  const way = (end, piece) => (end.corner ? wayAt(piece.shape, end.at) : end.way)
  const [t1, t2] = [way(from, pieces[0]), way(to, pieces.at(-1))]
  const step = max(1, Math.floor(span.length / 90))
  const [points, count] = [[from.at], [0]]
  const near = (p, q) => hypot(p[0] - q[0], p[1] - q[1]) < GAP
  for (let i = 0; i < span.length; i += step) {
    const p = P[span[i]]
    if ((i < 6 && near(p, from.at)) || (i > span.length - 7 && near(p, to.at))) continue
    points.push(p)
    count.push(W[span[i]] * step)
  }
  points.push(to.at)
  count.push(0)
  return points.length < 4 ? null : cubic(points, t1, [-t2[0], -t2[1]], count)
}

// simple is a piece as it is, between its two ends.
function simple({ shape, span, put }, from, to, { P, W }, per, sigma) {
  const [a, b] = [from.at, to.at]
  const [ux, uy] = unit(b[0] - a[0], b[1] - a[1])
  // What is off costs; near its ends an edge is rounded anyway.
  const priced = (far, round) => {
    let [cost, most] = [0, 0]
    if (!put) {
      for (const k of span) {
        const p = P[k]
        if (hypot(p[0] - a[0], p[1] - a[1]) < GAP || hypot(p[0] - b[0], p[1] - b[1]) < GAP) continue
        const off = far(p)
        cost += off * off * W[k] * per
        if (W[k] > 0.05) most = max(most, off)
      }
    }
    return { to: b, round, cost: most > max(0.5, sigma * 6) ? 1e6 + cost : cost }
  }
  if (!shape.round) return priced((p) => abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux), null)
  const chord = hypot(b[0] - a[0], b[1] - a[1])
  const around = (p) => Math.atan2(p[1] - shape.y, p[0] - shape.x)
  const short = (angle) => angle - TAU * Math.round(angle / TAU)
  // Of the two ways around the circle, the one that the edge itself goes: a short one that hardly bends says little of
  // the side it bends to.
  const went = span.reduce((sum, k, i) => (i ? sum + short(around(P[k]) - around(P[span[i - 1]])) : 0), 0)
  const way = short(around(b) - around(a) - went) + went
  const [sweep, turn] = [abs(way), way < 0 ? -1 : 1]
  // An arc is what its two ends and its size make of it. Where the ends are a little off the circle the middle stays put.
  const middle = around(a) + way / 2
  const real = through(a, [shape.x + Math.cos(middle) * shape.r, shape.y + Math.sin(middle) * shape.r], b)
  if (!real) return priced((p) => abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux), null)
  let { x, y, r } = real
  // Between two lines, the arc that touches both.
  const bend = from.line && to.line && sweep < 3 ? angle(from.way, to.way) : 0
  if (bend > 0.05 && bend < 3.1) {
    r = max(chord / 2, chord / 2 / Math.sin(bend / 2))
    const half = sqrt(max(0, r * r - (chord * chord) / 4)) * turn
    ;[x, y] = [(a[0] + b[0]) / 2 - uy * half, (a[1] + b[1]) / 2 + ux * half]
  }
  // More than half of the circle when its middle lies on the arc's side of the line between the ends.
  const large = ((x - a[0]) * uy - (y - a[1]) * ux) * turn > 0
  return priced((p) => abs(hypot(p[0] - x, p[1] - y) - r), { r, large: large ? 1 : 0, sweep: turn > 0 ? 1 : 0 })
}

// whole is an edge that is one piece all around: two arcs of a circle.
function whole({ P }, { shape }) {
  if (!shape.round) return null
  const at = onto(shape, P[0])
  const across = [2 * shape.x - at[0], 2 * shape.y - at[1]]
  const round = { r: shape.r, large: 0, sweep: shape.turn > 0 ? 1 : 0 }
  return { from: at, pieces: [{ to: across, round, c: null }, { to: at, round, c: null }] }
}
