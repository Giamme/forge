// middle.js: the strokes of a line drawing: the way a pen went and how wide it was, in place of the two edges of every
// line. The ink is thinned to its middle; where middles meet, those that go on straight are one stroke and the others end
// on it; then each is drawn with as few lines, arcs and curves as it takes.
import { outline, strokeOf } from './lines.js'
import { rectOf, roundOf } from './shape.js'

const { hypot, abs, min, max, sqrt, floor, ceil, round, PI } = Math
const ROOM = 2 // pixels of nothing around the ink
const FINE = 5 // how many pixels half a stroke is at least, once the picture is enlarged
const UNSURE = 1e-5 // what a point counts where the ink's middle is not the line's

const unit = (x, y) => {
  const n = hypot(x, y) || 1
  return [x / n, y / n]
}
const median = (all) => (all.length ? [...all].sort((a, b) => a - b)[all.length >> 1] : 0)

// strokes answers {strokes: [{kind, wide, …}], solid, wide, cap, join}: the strokes of a picture's ink, how wide each is
// and how wide most are, how their ends and corners are; and a point in each part of the ink that is no line.
export function strokes(ink, { sigma, corner, price = 16 }) {
  const rough = bones(closed(fine(ink, 1), 2))
  const half = median(rough.ridge.map((p) => rough.far[p]))
  if (!half) return { strokes: [], solid: [], wide: 1, cap: 'round', join: 'round' }
  let k = min(4, ceil(FINE / half))
  while (k > 1 && ink.width * ink.height * k * k > 5e6) k--
  const map = bones(closed(fine(ink, k), max(2, 0.15 * half * k * half * k)))
  const paths = joined(chains(thinned(map), map), map, half * k)
  return drawn(paths, map, { sigma, corner, price })
}

// ---- the ink's middle

// fine is how much ink there is, in pixels k times as small, with a little room around.
function fine({ width, height, data }, k) {
  const [w, h] = [width * k + 2 * ROOM, height * k + 2 * ROOM]
  const f = new Float32Array(w * h)
  const at = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : data[(y * width + x) * 4 + 3] / 255)
  for (let y = ROOM; y < h - ROOM; y++) {
    const v = (y - ROOM + 0.5) / k - 0.5
    const [y0, fy] = [floor(v), v - floor(v)]
    for (let x = ROOM; x < w - ROOM; x++) {
      const u = (x - ROOM + 0.5) / k - 0.5
      const [x0, fx] = [floor(u), u - floor(u)]
      f[y * w + x] = k === 1 ? at(x - ROOM, y - ROOM) : (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
    }
  }
  return { f, w, h, k }
}

// closed fills the holes of a few pixels that soft edges leave where two lines run into each other.
function closed(map, most) {
  const { f, w, h } = map
  const seen = new Uint8Array(w * h)
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || f[start] >= 0.5) continue
    const hole = [start]
    seen[start] = 1
    for (const p of hole) {
      for (const q of [p % w ? p - 1 : -1, p % w < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q < 0 || q >= w * h || seen[q] || f[q] >= 0.5) continue
        seen[q] = 1
        hole.push(q)
      }
    }
    if (hole.length <= most) for (const p of hole) f[p] = 0.5
  }
  return map
}

// bones is how far each pixel of ink is from where there is none, and which pixels are a line's middle: what lies nearest
// to them lies on two sides.
function bones({ f, w, h, k }) {
  const n = w * h
  const [far, nearX, nearY] = [new Float32Array(n), new Int32Array(n), new Int32Array(n)]
  const up = new Int32Array(n)
  for (let x = 0; x < w; x++) {
    let last = -1e6
    for (let y = 0; y < h; y++) {
      if (f[y * w + x] < 0.5) last = y
      up[y * w + x] = last
    }
    last = 1e6
    for (let y = h - 1; y >= 0; y--) {
      const p = y * w + x
      if (f[p] < 0.5) last = y
      if (last - y < y - up[p]) up[p] = last
    }
  }
  // Along each row, the lowest of the parabolas over its columns.
  const [col, edge] = [new Int32Array(w), new Float64Array(w + 1)]
  for (let y = 0; y < h; y++) {
    const g = (x) => (y - up[y * w + x]) ** 2
    let many = 0
    for (let x = 0; x < w; x++) {
      if (abs(y - up[y * w + x]) > 1e5) continue
      let s = -Infinity
      while (many) {
        const c = col[many - 1]
        s = (x * x + g(x) - c * c - g(c)) / (2 * (x - c))
        if (s > edge[many - 1]) break
        many--
        s = -Infinity
      }
      col[many] = x
      edge[many++] = s
    }
    for (let x = 0, c = 0; x < w; x++) {
      while (c + 1 < many && edge[c + 1] < x) c++
      const p = y * w + x
      nearX[p] = col[c]
      nearY[p] = up[y * w + col[c]]
      far[p] = f[p] < 0.5 ? 0 : sqrt((x - nearX[p]) ** 2 + (y - nearY[p]) ** 2) - 0.5
    }
  }
  const [middle, ridge] = [new Uint8Array(n), []]
  for (let p = w; p < n - w; p++) {
    if (!far[p]) continue
    const [x, y] = [p % w, floor(p / w)]
    const [ax, ay] = [nearX[p] - x, nearY[p] - y]
    for (const q of [p + 1, p + w]) {
      if (!far[q]) continue
      const [bx, by] = [nearX[q] - (q % w), nearY[q] - floor(q / w)]
      if (ax * bx + ay * by > -0.5 * hypot(ax, ay) * hypot(bx, by)) continue
      // One of the two, always the same one of equals, so that a middle between two rows of pixels is one row.
      const own = far[p] >= far[q] ? p : q
      middle[own] = 1
      ridge.push(own)
    }
  }
  return { f, w, h, k, far, middle, ridge }
}

// SIMPLE says for each way the eight pixels around one can be whether that one may go: nothing falls apart, no hole opens.
const SIMPLE = Uint8Array.from({ length: 256 }, (_, set) => {
  const on = (i) => (set >> (i & 7)) & 1
  if (on(0) && on(2) && on(4) && on(6)) return 0
  let parts = 0
  // From up on, clockwise; two sides hang together across the corner between them.
  for (let i = 0; i < 8; i++) if (on(i) && !on(i + 1) && !(i % 2 === 0 && on(i + 2))) parts++
  return parts === 1 ? 1 : 0
})
const COUNT = Uint8Array.from({ length: 256 }, (_, set) => set.toString(2).replaceAll('0', '').length)

// thinned takes pixels away from the ink's edges inwards, until only its middle is left and what holds that together, one
// pixel wide.
function thinned({ w, h, far, middle }) {
  const n = w * h
  const on = new Uint8Array(n)
  for (let p = 0; p < n; p++) on[p] = far[p] > 0 ? 1 : 0
  const ring = [-w, -w + 1, 1, w + 1, w, w - 1, -1, -w - 1]
  const around = (p) => {
    let set = 0
    for (let i = 0; i < 8; i++) set |= on[p + ring[i]] << i
    return set
  }
  const most = far.reduce((a, b) => max(a, b), 0)
  const turn = (p) => floor(far[p] * 4)
  const go = (keep) => {
    const turns = Array.from({ length: ceil(most * 4) + 2 }, () => [])
    for (let p = 0; p < n; p++) if (on[p]) turns[turn(p)].push(p)
    for (const [now, todo] of turns.entries()) {
      // The outermost first, evenly from all sides.
      todo.sort((a, b) => far[a] - far[b])
      for (let i = 0; i < todo.length; i++) {
        const p = todo[i]
        if (!on[p] || keep(p) || !SIMPLE[around(p)]) continue
        on[p] = 0
        for (const step of ring) if (on[p + step] && turn(p + step) <= now) todo.push(p + step)
      }
    }
  }
  go((p) => middle[p] === 1)
  go((p) => COUNT[around(p)] < 2)
  return on
}

// chains reads the thin lines: {nodes: [{x, y, r, ends}], chains: [{points, ends: [node, node]}]}; a node is where lines
// meet, and an end that is free has none.
function chains(on, { w, h, far }) {
  const ring = [-w, 1, w, -1, -w + 1, w + 1, w - 1, -w - 1]
  const near = (p) => ring.map((step) => p + step).filter((q) => on[q])
  const node = new Int32Array(w * h).fill(-1)
  const [nodes, chains] = [[], []]
  const all = []
  for (let p = 0; p < on.length; p++) if (on[p]) all.push(p)
  for (const start of all) {
    if (node[start] >= 0 || near(start).length < 3) continue
    const cluster = [start]
    node[start] = nodes.length
    for (const p of cluster) for (const q of near(p)) if (node[q] < 0 && near(q).length > 2) cluster.push(q) && (node[q] = nodes.length)
    const mean = (of) => cluster.reduce((sum, p) => sum + of(p), 0) / cluster.length
    nodes.push({ x: mean((p) => p % w), y: mean((p) => floor(p / w)), r: max(...cluster.map((p) => far[p])), pixels: cluster })
  }
  const seen = new Uint8Array(w * h)
  const follow = (from, p) => {
    const points = [p]
    seen[p] = 1
    for (;;) {
      const next = near(p).filter((q) => !seen[q] && node[q] < 0)
      if (!next.length) break
      p = next[0]
      seen[p] = 1
      points.push(p)
    }
    const at = near(p).filter((q) => node[q] >= 0).map((q) => node[q])
    return { points, ends: [from, at.find((id) => id !== from) ?? (points.length > 2 ? at[0] : undefined) ?? -1] }
  }
  for (const [id, { pixels }] of nodes.entries()) for (const p of pixels) for (const q of near(p)) if (node[q] < 0 && !seen[q]) chains.push(follow(id, q))
  for (const p of all) if (!seen[p] && node[p] < 0 && near(p).length < 2) chains.push(follow(-1, p))
  for (const p of all) {
    if (seen[p] || node[p] >= 0) continue
    chains.push({ ...follow(-1, p), closed: true })
  }
  return { nodes, chains }
}

// ---- lines out of chains

// joined makes whole lines of the chains. What only stands out of a line's end or corner goes; nodes that nearly touch
// are one; and at a node the two that go on most evenly become one line, on which the others end.
function joined({ nodes, chains }, map, half) {
  const { w, k, far } = map
  const xy = (p) => [p % w, floor(p / w)]
  const long = ({ points }) => points.reduce((sum, p, i) => (i ? sum + ([1, w].includes(abs(p - points[i - 1])) ? 1 : Math.SQRT2) : 0), 0)
  // Nodes that nearly touch.
  const to = nodes.map((_, i) => i)
  const into = (i) => (i < 0 || to[i] === i ? i : into(to[i]))
  let left = chains.filter((chain) => {
    const [a, b] = chain.ends
    if (a < 0 || b < 0 || a === b || long(chain) > max(nodes[a].r, nodes[b].r) * 1.1) return true
    to[into(a)] = into(b)
    return false
  })
  const crossings = nodes.map((_, i) => {
    const own = nodes.filter((_, j) => into(j) === i)
    if (!own.length) return null
    return { x: own.reduce((sum, one) => sum + one.x, 0) / own.length, y: own.reduce((sum, one) => sum + one.y, 0) / own.length, r: max(...own.map((one) => one.r)) }
  })
  left = left.map((chain) => ({ ...chain, ends: chain.ends.map(into) }))
  // What stands out of a node by less than a line would, or runs into a point: a corner's outer tip.
  left = left.filter((chain) => {
    const [a, b] = chain.ends
    if (a >= 0 && a === b) return long(chain) > crossings[a].r * 3
    if ((a < 0) === (b < 0)) return true
    const node = crossings[max(a, b)]
    const tip = a < 0 ? chain.points[0] : chain.points.at(-1)
    const [x, y] = xy(tip)
    const out = hypot(x - node.x, y - node.y)
    return !(out + far[tip] - node.r < 0.55 * half || (far[tip] < half * 0.5 && out < half * 4))
  })
  const measured = left.map((chain) => measure(chain, map))
  const typical = weighted(measured.map((chain) => [chain.width, chain.raw.length]))
  const lines = measured.map((chain) => fair(chain, typical, k))
  const place = ({ x, y, r }) => ({ x: (x - ROOM + 0.5) / k, y: (y - ROOM + 0.5) / k, r: r / k })
  return whole(lines, crossings.map((one) => one && place(one)), map)
}

// inkAt is how much ink there is at a point of the picture.
function inkAt({ f, w, h, k }, x, y) {
  const [u, v] = [x * k + ROOM - 0.5, y * k + ROOM - 0.5]
  const [x0, y0] = [floor(u), floor(v)]
  if (x0 < 0 || y0 < 0 || x0 > w - 2 || y0 > h - 2) return 0
  const [fx, fy, p] = [u - x0, v - y0, y0 * w + x0]
  return (f[p] * (1 - fx) + f[p + 1] * fx) * (1 - fy) + (f[p + w] * (1 - fx) + f[p + w + 1] * fx) * fy
}

// edge is how far it is from a point to where the ink ends that way, in pixels of the picture; most is as far as it looks.
function edge(map, x, y, dx, dy, most) {
  const step = 0.5 / map.k
  let last = inkAt(map, x, y)
  if (last < 0.5) return 0
  for (let far = step; far <= most; far += step) {
    const now = inkAt(map, x + dx * far, y + dy * far)
    if (now < 0.5) return max(0, far - (step * (0.5 - now)) / (last - now || 1))
    last = now
  }
  return most
}

// measure finds for each point of a chain the middle between the ink's two edges, finer than a pixel, and how wide the ink
// is there.
function measure({ points, ends, closed = false }, map) {
  const { w, k, far } = map
  const P = points.map((p) => [((p % w) - ROOM + 0.5) / k, (floor(p / w) - ROOM + 0.5) / k])
  const half = median(points.map((p) => far[p])) / k
  const n = P.length
  const reach = max(2, round(half * k * 0.7))
  const at = (i) => (closed ? P[(i + n) % n] : P[min(n - 1, max(0, i))])
  const out = P.map(([x, y], i) => {
    const [a, b] = [at(i - reach), at(i + reach)]
    const [dx, dy] = unit(b[0] - a[0], b[1] - a[1])
    if (!dx && !dy) return { at: [x, y], width: 0 }
    const most = half * 2.2 + 1.5
    const [s, t] = [edge(map, x, y, -dy, dx, most), edge(map, x, y, dy, -dx, most)]
    return { at: [x - (dy * (s - t)) / 2, y + (dx * (s - t)) / 2], width: s + t }
  })
  return { raw: P, middle: out.map((one) => one.at), widths: out.map((one) => one.width), width: median(out.map((one) => one.width)) || half * 2, ends, closed }
}

// fair says how much each point of a chain counts: hardly where the ink is wider than the line, for another begins there
// or it turns. A line is as wide as most are where some of it is; else as most of it is.
function fair({ raw, middle, widths, width: own, ends, closed }, typical, k) {
  const spread = median(widths.map((v) => abs(v - own)))
  const near = (width) => widths.map((v) => abs(v - width) < max(width * 0.04 + 0.12, abs(width - own) < width * 0.04 ? spread * 3 : 0))
  const as = near(typical)
  const many = as.filter(Boolean).length
  const same = many > 4 && many > raw.length * 0.2
  const short = ends.some((id) => id >= 0) && raw.length < own * k * 2.5
  const width = same || (short && own > typical * 1.12) ? typical : own
  const sure = same ? as : width === own ? near(own) : raw.map(() => false)
  return { points: raw.map((at, i) => (sure[i] ? middle[i] : at)), count: sure.map((one) => (one ? 1 : UNSURE)), width, ends, closed }
}

// heading is the line that the end of a chain runs along, away from there: {x, y, dx, dy}; over is how much of it says so.
// Of an arc it is the line that touches it nearest to a point.
function heading({ points, count, width }, side, over, to = null) {
  const n = points.length
  const some = []
  let gone = 0
  for (let i = 0; i < n && (some.length < 4 || gone < over); i++) {
    const at = side ? n - 1 - i : i
    if (i && some.length) gone += hypot(points[at][0] - points[side ? at + 1 : at - 1][0], points[at][1] - points[side ? at + 1 : at - 1][1])
    if (count[at] > 0.5) some.push(points[at])
  }
  // When none of it is sure, the half away from the end says most.
  const own = some.length > 2 ? some : (side ? [...points].reverse() : points).slice(to ? n >> 1 : 0)
  if (own !== some || own.length < 6) return { ...lineOf(own), near: own[0], points: own }
  // As much of it as is a line, or an arc where that goes on for clearly longer.
  const slack = width * 0.02 + 0.06
  let [line, arc, straight, round] = [lineOf(own.slice(0, 5)), null, 5, 0]
  for (let many = 6; many <= own.length; many = many === own.length ? many + 1 : min(own.length, ceil(many * 1.25))) {
    const part = own.slice(0, many)
    const next = lineOf(part)
    if (straight === many || next.off > slack) break
    ;[line, straight] = [next, many]
  }
  for (let many = max(8, straight + 1); many <= own.length; many = many === own.length ? many + 1 : min(own.length, ceil(many * 1.25))) {
    const next = circle({ points: own.slice(0, many), width }, slack)
    if (!next || next.r < width * 0.5) break
    ;[arc, round] = [next, many]
  }
  if (!arc || round < straight * 1.4) return { ...line, near: own[0], points: own }
  const [px, py] = to ?? own[0]
  const [u, v] = unit(px - arc.cx, py - arc.cy)
  const way = -v * line.dx + u * line.dy < 0 ? -1 : 1
  const at = [arc.cx + u * arc.r, arc.cy + v * arc.r]
  return { x: at[0], y: at[1], dx: -v * way, dy: u * way, near: at, points: own }
}

// lineOf is the line through points, from the first on: {x, y, dx, dy}, and how far off they are at most.
function lineOf(points) {
  const [x, y] = [0, 1].map((c) => points.reduce((sum, p) => sum + p[c], 0) / points.length)
  let [xx, xy, yy] = [0, 0, 0]
  for (const p of points) {
    xx += (p[0] - x) ** 2
    xy += (p[0] - x) * (p[1] - y)
    yy += (p[1] - y) ** 2
  }
  const turn = Math.atan2(2 * xy, xx - yy) / 2
  let [dx, dy] = [Math.cos(turn), Math.sin(turn)]
  if (dx * (points.at(-1)[0] - points[0][0]) + dy * (points.at(-1)[1] - points[0][1]) < 0) [dx, dy] = [-dx, -dy]
  return { x, y, dx, dy, off: max(...points.map((p) => abs((p[0] - x) * dy - (p[1] - y) * dx))) }
}

// circle is the one that the sure points of a line lie on: {cx, cy, r, sweep}, how much of it they go along; null when
// they lie on none.
function circle({ points, count, width }, slack = 0.08 * width + 0.15) {
  const some = count ? points.filter((_, i) => count[i] > 0.5) : points
  if (some.length < 8) return null
  const [mx, my] = [0, 1].map((c) => some.reduce((sum, p) => sum + p[c], 0) / some.length)
  let [xx, xy, yy, xz, yz, zz] = [0, 0, 0, 0, 0, 0]
  for (const p of some) {
    const [x, y] = [p[0] - mx, p[1] - my]
    const z = x * x + y * y
    xx += x * x
    xy += x * y
    yy += y * y
    xz += x * z
    yz += y * z
    zz += z
  }
  const d = 2 * (xx * yy - xy * xy)
  if (!(d > 1e-6)) return null
  const [x, y] = [(xz * yy - yz * xy) / d, (yz * xx - xz * xy) / d]
  const r = sqrt(x * x + y * y + zz / some.length)
  const [cx, cy] = [mx + x, my + y]
  if (some.some((p) => abs(hypot(p[0] - cx, p[1] - cy) - r) > slack)) return null
  let sweep = 0
  for (let i = 1; i < some.length; i++) sweep += Math.atan2((some[i - 1][0] - cx) * (some[i][1] - cy) - (some[i - 1][1] - cy) * (some[i][0] - cx), (some[i - 1][0] - cx) * (some[i][0] - cx) + (some[i - 1][1] - cy) * (some[i][1] - cy))
  return { cx, cy, r, sweep: abs(sweep) }
}

// ring says whether a circle is drawn all the way: there is ink all along it, and hardly any within.
function ring({ cx, cy, r }, width, map) {
  let within = 0
  const hole = r - width / 2 - max(0.6, width * 0.1)
  for (let i = 0; i < 60; i++) {
    const [x, y] = [Math.cos((i * PI) / 30), Math.sin((i * PI) / 30)]
    if (inkAt(map, cx + x * r, cy + y * r) < 0.5) return false
    if (hole > 0 && inkAt(map, cx + x * hole, cy + y * hole) > 0.5) within++
  }
  return within < 20
}

// whole puts the chains together at their nodes: {points, count, width, closed, ends: [free, free]} for each line.
function whole(all, nodes, map) {
  // A circle that others touch or cross is one by itself.
  const circles = []
  let chains = all
  for (const chain of all) {
    const own = chain.closed || !chains.includes(chain) ? null : circle(chain)
    if (!own || own.sweep < 1 || !ring(own, chain.width, map)) continue
    circles.push({ ...own, width: chain.width })
    const on = ({ points }) => points.filter(([x, y]) => abs(hypot(x - own.cx, y - own.cy) - own.r) < chain.width * 0.35).length > points.length * 0.85
    chains = chains.filter((other) => {
      if (other !== chain && !on(other)) return true
      for (const id of other.ends) if (id >= 0) nodes[id].circle = own
      return false
    })
  }
  const other = new Map() // of an end (chain * 2 + side), the one it goes on with
  const goal = new Map() // of an end that goes on with none, where on another line it stops
  for (const [id, node] of nodes.entries()) {
    if (!node) continue
    const ends = chains.flatMap((chain, i) => [0, 1].filter((side) => !chain.closed && chain.ends[side] === id).map((side) => ({ key: i * 2 + side, width: chain.width, ...heading(chain, side, chain.width * 1.6, [node.x, node.y]) })))
    const pairs = []
    for (const [i, a] of ends.entries()) {
      for (const b of ends.slice(i + 1)) {
        const turn = PI - Math.acos(max(-1, min(1, a.dx * b.dx + a.dy * b.dy)))
        // How far beside each other they run where the node is.
        const aside = abs((b.x - a.x) * (a.dy - b.dy) - (b.y - a.y) * (a.dx - b.dx)) / 2 / node.r
        if (ends.length > 2 && (turn > 0.6 || aside > 0.6 || max(a.width, b.width) > min(a.width, b.width) * 1.7)) continue
        pairs.push({ a, b, turn, worth: turn + aside * 0.4 })
      }
    }
    let through = null
    for (const { a, b, turn } of pairs.sort((p, q) => p.worth - q.worth)) {
      if (other.has(a.key) || other.has(b.key)) continue
      other.set(a.key, b.key)
      other.set(b.key, a.key)
      // One that turns there does so where they all meet.
      if (turn < 0.25) through ??= [a, b]
    }
    const loose = ends.filter((end) => !other.has(end.key))
    if (!loose.length) continue
    const at = through || node.circle ? null : crossing(ends, node)
    for (const end of loose) goal.set(end.key, at ?? (node.circle ? onCircle(end, node) : onLine(end, through, node)))
  }
  const [seen, lines] = [new Set(), []]
  const walk = (key) => {
    const line = { points: [], count: [], widths: [], closed: false, goals: [goal.get(key), undefined] }
    const first = key
    for (;;) {
      const [i, side] = [key >> 1, key & 1]
      const { points, count, width } = chains[i]
      seen.add(i)
      line.points.push(...(side ? [...points].reverse() : points))
      line.count.push(...(side ? [...count].reverse() : count))
      line.widths.push(...count.map((c) => (c > 0.5 ? width : 0)).filter(Boolean), width)
      const next = other.get(key ^ 1)
      if (next === undefined) {
        line.goals[1] = goal.get(key ^ 1)
        break
      }
      if (next === first) {
        line.closed = true
        break
      }
      key = next
    }
    lines.push({ ...line, width: median(line.widths) })
  }
  for (const [i, chain] of chains.entries()) {
    if (chain.closed) lines.push({ points: chain.points, count: chain.count, width: chain.width, closed: true, goals: [] })
    else for (const side of [0, 1]) if (!seen.has(i) && !other.has(i * 2 + side)) walk(i * 2 + side)
  }
  for (const [i, chain] of chains.entries()) if (!chain.closed && !seen.has(i)) walk(i * 2)
  return { lines, circles }
}

// crossing is the point nearest to all lines that end at a node.
function crossing(ends, node) {
  let [a, b, c, u, v] = [0, 0, 0, 0, 0]
  for (const { x, y, dx, dy } of ends) {
    const off = -dy * x + dx * y
    a += dy * dy
    b -= dx * dy
    c += dx * dx
    u -= dy * off
    v += dx * off
  }
  const d = a * c - b * b
  if (abs(d) > 0.05) {
    const at = [(u * c - b * v) / d, (a * v - b * u) / d]
    if (hypot(at[0] - node.x, at[1] - node.y) < node.r * 1.2) return at
  }
  return [node.x, node.y]
}

// onCircle is where a line that ends at a circle meets it: where it touches it, or crosses it nearest to the node.
function onCircle(end, node) {
  const { cx, cy, r } = node.circle
  const t = (cx - end.x) * end.dx + (cy - end.y) * end.dy
  const [x, y] = [end.x + end.dx * t, end.y + end.dy * t]
  const far = hypot(x - cx, y - cy)
  if (far > r * 0.9) return [x, y]
  const half = sqrt(r * r - far * far)
  const [p, q] = [[x + end.dx * half, y + end.dy * half], [x - end.dx * half, y - end.dy * half]]
  return hypot(p[0] - node.x, p[1] - node.y) < hypot(q[0] - node.x, q[1] - node.y) ? p : q
}

// onLine is where a line that ends at a node meets the one that goes on there.
function onLine(end, [a, b], node) {
  // The one that goes on, near the node, as a curve over the way from one side to the other.
  const [ux, uy] = unit(b.dx - a.dx, b.dy - a.dy)
  const some = [...a.points, ...b.points].map(([x, y]) => [(x - node.x) * ux + (y - node.y) * uy, (y - node.y) * ux - (x - node.x) * uy])
  const m = Array.from({ length: 3 }, () => new Float64Array(4))
  for (const [u, v] of some) {
    const row = [1, u, u * u]
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) m[i][j] += row[i] * row[j]
      m[i][3] += row[i] * v
    }
  }
  for (let i = 0; i < 3; i++) m[i][i] += 1e-9
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      if (i === j) continue
      const by = m[j][i] / m[i][i]
      for (let c = i; c < 4; c++) m[j][c] -= by * m[i][c]
    }
  }
  const curve = (u) => m[0][3] / m[0][0] + (u * m[1][3]) / m[1][1] + (u * u * m[2][3]) / m[2][2]
  const over = (t) => {
    const [x, y] = [end.x - end.dx * t - node.x, end.y - end.dy * t - node.y]
    return y * ux - x * uy - curve(x * ux + y * uy)
  }
  const start = (end.x - node.x) * end.dx + (end.y - node.y) * end.dy
  let best = null
  const step = node.r / 8
  for (let t = start - node.r * 2.5; t < start + node.r * 2.5; t += step) {
    if (over(t) * over(t + step) > 0) continue
    let [from, to] = [t, t + step]
    for (let i = 0; i < 20; i++) {
      const middle = (from + to) / 2
      if (over(from) * over(middle) <= 0) to = middle
      else from = middle
    }
    if (best === null || abs(from - start) < abs(best - start)) best = from
  }
  if (best === null) return [node.x, node.y]
  return [end.x - end.dx * best, end.y - end.dy * best]
}

// ---- drawing them

function drawn({ lines, circles }, map, { sigma, corner, price }) {
  const length = (points) => points.reduce((sum, p, i) => (i ? sum + hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0), 0)
  const some = lines.map((line) => ({ ...line, long: length(line.points) }))
  // How wide a line is here: what most of the way is.
  const all = some.filter((line) => line.long > line.width * 1.5)
  const typical = weighted((all.length ? all : some).map((line) => [line.width, line.long + 0.01]))
  const [caps, joins, solid] = [{ round: 0, butt: 0 }, { round: 0, miter: 0 }, []]
  const out = circles.map(({ cx, cy, r, width }) => ({ kind: 'circle', cx, cy, r, wide: abs(width - typical) < max(typical * 0.22, 0.5) ? typical : width }))
  for (const line of some) {
    const near = abs(line.width - typical) < max(typical * 0.22, 0.5)
    const wide = near ? typical : line.width
    const lone = !line.closed && !line.goals.some(Boolean)
    if (lone && !near && line.width > typical && line.long < line.width * 1.6) {
      solid.push(line.points[line.points.length >> 1])
      continue
    }
    const joint = (tip, one, two, half) => {
      const [ox, oy] = unit(one[0] - two[0], one[1] - two[1])
      const [r, k] = [wide / 2, 1 / Math.sin(half) - 1]
      const h = edge(map, ...tip.at, ox, oy, r * (1 + k) + 1)
      if (half < 1.2) joins[h > r * (1 + k * 0.45) ? 'miter' : 'round'] += 1
      return r - h < 0.1 * r + 0.12 ? 0 : (r - h) / k
    }
    const options = { sigma, corner, price, joint }
    const bow = max(2.5, wide / 2)
    const all = circle(line)
    if (all && (line.closed || (all.sweep > 5 && ring(all, wide, map)))) {
      out.push({ kind: 'circle', cx: all.cx, cy: all.cy, r: all.r, wide })
      continue
    }
    if (line.closed) {
      const round = roundOf({ ...line, hidden: [] }, { sigma: sigma * 1.4 })
      if (round) out.push({ ...round, wide })
      else {
        const edge = outline({ ...line, bow }, options)
        const rect = edge && rectOf(edge)
        if (rect) out.push({ ...rect, wide })
        else if (edge) out.push({ kind: 'path', closed: true, ...edge, wide })
        else solid.push(line.points[0])
      }
      continue
    }
    const way = ended(line, map, caps)
    if (!way) out.push({ kind: 'dot', x: line.points[0][0], y: line.points[0][1], wide })
    else out.push({ kind: 'path', ...strokeOf({ ...way, bow }, options), wide })
  }
  return { strokes: out, solid, wide: typical, cap: caps.butt > caps.round ? 'butt' : 'round', join: joins.miter > joins.round ? 'miter' : 'round' }
}

function weighted(all) {
  const half = all.reduce((sum, [, weight]) => sum + weight, 0) / 2
  let seen = 0
  for (const [value, weight] of all.sort((a, b) => a[0] - b[0])) if ((seen += weight) >= half) return value
  return 0
}

// ended puts the ends of a line where the pen was: half a width before the ink ends when that is round, at its very end
// when it is cut off, and on the line that it meets. Null for a dot.
function ended({ points, count, width: own, goals, long }, map, caps) {
  const way = { points: [...points], count: [...count] }
  const r = own / 2
  if (long < own * 0.3 && !goals.some(Boolean)) return null
  for (const side of [1, 0]) {
    const { points, count } = way
    const goal = goals[side]
    const head = heading({ points, count, width: own }, side, goal ? own * 1.6 : own * 0.8)
    let at = goal
    if (!at) {
      // On from the end to where the ink ends.
      const [px, py] = head.near
      const h = edge(map, px, py, -head.dx, -head.dy, r * 3 + 2)
      // A round end has no corners.
      const flank = (by) => inkAt(map, px - head.dx * (h - 0.18 * r) - head.dy * by, py - head.dy * (h - 0.18 * r) + head.dx * by)
      const flat = flank(r * 0.82) + flank(-r * 0.82) > 1
      caps[flat ? 'butt' : 'round']++
      const on = flat ? h : h - r
      at = [px - head.dx * on, py - head.dy * on]
    }
    // What is beyond the end goes, and what is close to it hardly counts.
    const beyond = ([x, y]) => (x - at[0]) * head.dx + (y - at[1]) * head.dy < 0 && hypot(x - at[0], y - at[1]) < own * 1.5
    while (points.length > 1 && beyond(side ? points.at(-1) : points[0])) side ? (points.pop(), count.pop()) : (points.shift(), count.shift())
    for (const [i, p] of points.entries()) if (hypot(p[0] - at[0], p[1] - at[1]) < (goal ? r * 0.9 : 0)) count[i] = UNSURE
    if (side) points.push(at) && count.push(UNSURE)
    else points.unshift(at) && count.unshift(UNSURE)
  }
  return way
}
