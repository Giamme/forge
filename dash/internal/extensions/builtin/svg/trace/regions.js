// regions.js: a picture cut into its parts: each pixel's colour of the palette (and at a soft edge, the two it lies
// between and how much of each), the parts that hang together, and which part lies on which.
import { EDGE, FLAT } from './picture.js'
import { lookAt } from './shades.js'

const SAME = 255 // no other colour in a pixel

// label gives each pixel its colour: {label, other, part}: the colour that has most of it, the one that has the rest,
// and how much the first has, 0.5 to 1. of says which gradient a pixel is of, when some are; first is where in the
// colours the gradients begin.
export function label({ width, height, n, mix, look, solid, data, soft }, colors, of = null, first = colors.length) {
  const [label, other, part] = [new Uint8Array(n), new Uint8Array(n).fill(SAME), new Float32Array(n).fill(1)]
  const whole = new Uint32Array(data.buffer, data.byteOffset, n)
  const seen = [0, 0, 0, 0]
  const nearest = (p) => {
    let [best, most] = [0, Infinity]
    for (let c = 0; c < colors.length; c++) {
      const v = c < first ? colors[c].look : lookAt(colors[c], (p % width) + 0.5, Math.floor(p / width) + 0.5, seen)
      const i = p * 4
      const d = (look[i] - v[0]) ** 2 + (look[i + 1] - v[1]) ** 2 + (look[i + 2] - v[2]) ** 2 + (look[i + 3] - v[3]) ** 2
      if (d < most) [best, most] = [c, d]
    }
    return best
  }
  for (let p = 0; p < n; p++) label[p] = of && of[p] >= 0 ? first + of[p] : p && whole[p] === whole[p - 1] && label[p - 1] < first ? label[p - 1] : nearest(p)
  if (!soft) return { label, other, part }
  const now = label.slice()
  const near = new Uint8Array(9)
  // Around the picture there is nothing: what touches its border may end within a pixel there.
  const nothing = colors.findIndex((color) => color.rgba[3] < 6)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      if (solid[p] === FLAT || (of && of[p] >= 0)) continue
      // The colours around it, from pixels that are no edge themselves.
      let many = 0
      const take = (reach) => {
        for (let dy = -reach; dy <= reach; dy++) {
          for (let dx = -reach; dx <= reach; dx++) {
            const [u, v] = [x + dx, y + dy]
            if (u < 0 || v < 0 || u >= width || v >= height || (Math.abs(dx) < reach && Math.abs(dy) < reach)) continue
            const q = v * width + u
            if (solid[q] === EDGE) continue
            let k = 0
            while (k < many && near[k] !== label[q]) k++
            if (k === many && many < 6) near[many++] = label[q]
          }
        }
      }
      take(1)
      if (many < 2) take(2)
      if (many < 2 && solid[p] === EDGE) take(3)
      if (nothing >= 0 && (x === 0 || y === 0 || x === width - 1 || y === height - 1) && !near.subarray(0, many).includes(nothing)) near[many++] = nothing
      if (solid[p] !== EDGE && !near.subarray(0, many).includes(label[p])) near[many++] = label[p]
      if (many < 2) {
        if (many) now[p] = near[0]
        continue
      }
      let [best, most, second, share] = [Infinity, 0, 0, 1]
      const c = p * 4
      const mixes = Array.from({ length: many }, (_, k) => (near[k] < first ? colors[near[k]].mix : colors[near[k]].at(x + 0.5, y + 0.5)))
      for (let a = 0; a < many; a++) {
        for (let b = a + 1; b < many; b++) {
          const [A, B] = [mixes[a], mixes[b]]
          let [d2, along, off] = [0, 0, 0]
          for (let k = 0; k < 4; k++) {
            const [d, e] = [A[k] - B[k], mix[c + k] - B[k]]
            d2 += d * d
            along += d * e
            off += e * e
          }
          const t = Math.min(1, Math.max(0, along / (d2 || 1)))
          const left = off - 2 * t * along + t * t * d2
          if (left < best - 1e-7) [best, most, second, share] = [left, near[a], near[b], t]
        }
      }
      if (share < 0.5) [most, second, share] = [second, most, 1 - share]
      now[p] = most
      if (share < 0.985) [other[p], part[p]] = [second, share]
    }
  }
  return { label: now, other, part }
}

// joined says of four pixels whose corners meet crosswise which two hang together: the pair that has more of its colour.
const joined = (part, a, b, c, d) => part[a] + part[d] > part[b] + part[c]

// regions finds the parts: region says which part each pixel is of; a part is {label, area, x0, y0, x1, y1, first, near:
// Map(part -> how long a border they share)}. Parts smaller than least are given to a neighbour.
export function regions({ width, height, n }, colors, { label, other, part }, least) {
  let region = new Int32Array(n).fill(-1)
  const parts = []
  const todo = new Int32Array(n)
  for (let start = 0; start < n; start++) {
    if (region[start] >= 0) continue
    const [id, own] = [parts.length, label[start]]
    const one = { label: own, area: 0, x0: width, y0: height, x1: 0, y1: 0, first: start, near: new Map() }
    parts.push(one)
    let many = 0
    todo[many++] = start
    region[start] = id
    while (many) {
      const p = todo[--many]
      const x = p % width
      const y = (p - x) / width
      one.area++
      if (x < one.x0) one.x0 = x
      if (x > one.x1) one.x1 = x
      if (y < one.y0) one.y0 = y
      if (y > one.y1) one.y1 = y
      const [w, e, u, d] = [x > 0, x < width - 1, y > 0, y < height - 1]
      const go = (q) => {
        if (region[q] < 0 && label[q] === own) {
          region[q] = id
          todo[many++] = q
        }
      }
      if (w) go(p - 1)
      if (e) go(p + 1)
      if (u) go(p - width)
      if (d) go(p + width)
      // Across a corner: where the two others are of one colour, the stronger pair hangs together.
      const across = (q, r, s) => {
        if (region[q] < 0 && label[q] === own && label[r] !== own && label[s] !== own && (label[r] !== label[s] || joined(part, p, r, s, q))) go(q)
      }
      if (w && u) across(p - width - 1, p - 1, p - width)
      if (e && u) across(p - width + 1, p + 1, p - width)
      if (w && d) across(p + width - 1, p - 1, p + width)
      if (e && d) across(p + width + 1, p + 1, p + width)
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      for (const q of [x < width - 1 ? p + 1 : -1, y < height - 1 ? p + width : -1]) {
        if (q < 0 || region[p] === region[q]) continue
        const [a, b] = [region[p], region[q]]
        parts[a].near.set(b, (parts[a].near.get(b) ?? 0) + 1)
        parts[b].near.set(a, (parts[b].near.get(a) ?? 0) + 1)
      }
    }
  }
  const into = merge(parts, colors, least)
  const moved = new Uint8Array(parts.length)
  const now = new Int32Array(parts.length).fill(-1)
  const kept = []
  for (let r = 0; r < parts.length; r++) {
    const to = into(r)
    moved[r] = parts[r].label === parts[to].label ? 0 : 1
    if (now[to] < 0) {
      now[to] = kept.length
      kept.push(parts[to])
    }
    now[r] = now[to]
  }
  for (const one of kept) one.near = new Map([...one.near].map(([r, long]) => [now[into(r)], long]))
  for (let p = 0; p < n; p++) {
    const r = region[p]
    if (moved[r]) [part[p], other[p]] = [1, SAME]
    region[p] = now[r]
  }
  return { region, parts: kept, beside: besides({ width, height, n }, region, kept, other, part) }
}

// merge gives each part that is too small to mean something to the neighbour it shares most with, the smallest first,
// and answers where a part went.
function merge(parts, colors, least) {
  const to = Int32Array.from(parts, (_, r) => r)
  const into = (r) => {
    while (to[r] !== r) r = to[r] = to[to[r]]
    return r
  }
  const far = (a, b) => {
    const [v, w] = [colors[parts[a].label].look, colors[parts[b].label].look]
    return Math.hypot(v[0] - w[0], v[1] - w[1], v[2] - w[2], v[3] - w[3])
  }
  const join = (from, r) => {
    const [a, b] = [parts[from], parts[r]]
    to[from] = r
    b.area += a.area
    b.x0 = Math.min(a.x0, b.x0)
    b.y0 = Math.min(a.y0, b.y0)
    b.x1 = Math.max(a.x1, b.x1)
    b.y1 = Math.max(a.y1, b.y1)
    b.first = Math.min(a.first, b.first)
    for (const [t, long] of a.near) {
      parts[t].near.delete(from)
      if (t === r) continue
      b.near.set(t, (b.near.get(t) ?? 0) + long)
      parts[t].near.set(r, (parts[t].near.get(r) ?? 0) + long)
    }
    b.near.delete(from)
    a.near = new Map()
  }
  // How much a part counts: its size, and less where it is hardly another colour than what is around it.
  const weight = (r) => {
    let [most, best] = [0, -1]
    for (const [t, long] of parts[r].near) if (long / (far(r, t) + 0.05) > most) [most, best] = [long / (far(r, t) + 0.05), t]
    return [best < 0 ? Infinity : parts[r].area * Math.min(1, far(r, best) / 0.2), best]
  }
  const small = parts.map((_, r) => r).filter((r) => parts[r].area < least * 5).sort((a, b) => parts[a].area - parts[b].area)
  for (const r of small) {
    if (into(r) !== r) continue
    const [counts, best] = weight(r)
    if (best < 0 || counts >= least) continue
    join(r, best)
    // What it kept apart may be one part now.
    for (const t of [...parts[best].near.keys()]) if (parts[t].label === parts[best].label && into(t) === t) join(t, best)
  }
  return into
}

// besides is the part that has the rest of a pixel at a soft edge; -1 for none.
function besides({ width, height, n }, region, parts, other, part) {
  const beside = new Int32Array(n).fill(-1)
  for (let p = 0; p < n; p++) {
    if (other[p] === SAME) continue
    const x = p % width
    const y = (p - x) / width
    let [best, most] = [-1, 9]
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const [u, v] = [x + dx, y + dy]
        if (u < 0 || v < 0 || u >= width || v >= height) continue
        const r = region[v * width + u]
        const far = dx * dx + dy * dy
        if (r !== region[p] && parts[r].label === other[p] && far < most) [best, most] = [r, far]
      }
    }
    if (best < 0 && x > 0 && y > 0 && x < width - 1 && y < height - 1) part[p] = 1
    beside[p] = best
  }
  return beside
}

// filled is how much room a part takes with its holes: the area inside its outer border.
function filled({ width, height }, region, id, first) {
  const has = (x, y) => x >= 0 && y >= 0 && x < width && y < height && region[y * width + x] === id
  const [sx, sy] = [first % width, Math.floor(first / width)]
  let [x, y, dx, dy, area] = [sx, sy, 1, 0, 0]
  // Along the edges of its pixels, with the part on the right; at a corner where two of its pixels meet, on to the other.
  do {
    area += x * dy - y * dx
    x += dx
    y += dy
    const [rx, ry] = [x + (dx - dy - 1) / 2, y + (dy + dx - 1) / 2]
    const [lx, ly] = [x + (dx + dy - 1) / 2, y + (dy - dx - 1) / 2]
    if (has(lx, ly)) [dx, dy] = [dy, -dx]
    else if (!has(rx, ry)) [dx, dy] = [-dy, dx]
  } while (x !== sx || y !== sy || dx !== 1 || dy !== 0)
  return Math.abs(area) / 2
}

// order puts the parts as they lie on each other, the lowest first: what is around another comes before it.
export function order(picture, region, parts) {
  for (const [id, one] of parts.entries()) one.filled = filled(picture, region, id, one.first)
  return parts.map((_, id) => id).sort((a, b) => parts[b].filled - parts[a].filled || parts[b].area - parts[a].area || a - b)
}

// inside finds the parts that a part encloses: those from which no way leads around it.
export function inside(parts, id) {
  const own = parts[id]
  const within = (r) => parts[r].x0 > own.x0 && parts[r].y0 > own.y0 && parts[r].x1 < own.x1 && parts[r].y1 < own.y1
  const [sure, seen] = [new Set(), new Set([id])]
  for (const start of own.near.keys()) {
    if (seen.has(start)) continue
    const [group, todo] = [new Set([start]), [start]]
    let closed = within(start)
    seen.add(start)
    while (todo.length && closed) {
      for (const t of parts[todo.pop()].near.keys()) {
        if (t === id || group.has(t)) continue
        if (!within(t)) {
          closed = false
          break
        }
        group.add(t)
        seen.add(t)
        todo.push(t)
      }
    }
    if (closed) for (const r of group) sure.add(r)
  }
  return sure
}
