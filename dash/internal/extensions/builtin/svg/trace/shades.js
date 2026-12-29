// shades.js: the parts of a picture whose colour changes evenly, along a line or around a point: each is one gradient,
// not the many bands it would fall into.
import { colorOf } from './colors.js'
import { EDGE, eye } from './picture.js'

const { hypot, abs, min, max, sqrt, round, floor, PI } = Math
const BINS = 48
const SAMPLES = 3000
const NEAR = 0.012 // how far off its gradient a part may be, where white is 1 from black
const PLAIN = 0.022 // what differs by less than this in itself is one colour

// shades finds them: {shades, of}: each {rgba (its mean), mix, look, weight, at(x, y), line, or point and round, stops:
// [{at, rgba}]}, and of each pixel which it is part of; -1 for none.
export function shades(picture) {
  const { width, height, n, mix, solid } = picture
  const of = new Int16Array(n).fill(-1)
  const own = new Uint8Array(n) // what has a colour of its own
  const found = []
  const all = Int32Array.from({ length: n }, (_, p) => p).filter((p) => solid[p] !== EDGE && mix[p * 4 + 3] > 0.02)
  const steep = min(0.06, max(0.018, 4.5 / max(width, height)))
  const todo = even(all, steep, picture).map((part) => ({ part, tries: 0 })).sort((a, b) => b.part.length - a.part.length)
  for (const { part, tries } of todo) {
    const some = sample(part, picture)
    const wide = spread(some)
    const plain = wide < PLAIN
    // The same as one that was found already, only elsewhere? Letters often share one, and what a line goes around has the
    // colours of the ground, where they may hardly change: a colour of its own would say no more of it.
    const known = found.findIndex((shade, i) => {
      const more = shared(shade, some, plain ? max(NEAR, wide) : NEAR)
      if (more) found[i] = { ...more, weight: shade.weight + part.length }
      return more
    })
    if (known >= 0) {
      for (const p of part) of[p] = known
      continue
    }
    if (plain) {
      for (const p of part) own[p] = 1
      continue
    }
    const shade = found.length < 60 ? fit(some) : null
    if (shade) {
      for (const p of part) of[p] = found.length
      found.push({ ...shade, some, weight: part.length })
    } else if (tries < 4) {
      // Two that run into each other, perhaps: apart where the way it changes does, or where it changes a little faster.
      const less = tries ? even(Int32Array.from(part), steep / 2 ** tries, picture) : turns(part, picture)
      todo.push(...less.map((part) => ({ part, tries: tries + 1 })))
    }
  }
  // What was left out at their edges but has their colours, such as where two of them meet: a few pixels, for a plain
  // colour may well be one that a gradient has somewhere.
  const next = []
  const far = new Uint8Array(n)
  for (let p = 0; p < n; p++) if (of[p] >= 0) next.push(p)
  for (const p of next) {
    if (far[p] > 8) break
    const x = p % width
    for (const q of [x ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p >= width ? p - width : -1, p < n - width ? p + width : -1]) {
      if (q < 0 || of[q] >= 0 || mix[q * 4 + 3] < 0.02) continue
      const color = found[of[p]].at((q % width) + 0.5, floor(q / width) + 0.5)
      if (abs(color[0] - mix[q * 4]) + abs(color[1] - mix[q * 4 + 1]) + abs(color[2] - mix[q * 4 + 2]) + abs(color[3] - mix[q * 4 + 3]) > 0.03) continue
      of[q] = of[p]
      far[q] = far[p] + 1
      next.push(q)
    }
  }
  // So is what is left of a picture's grain, or lies in a place too small to be looked at above, where it is no further off
  // than the rest is.
  const [boxes, most] = [found.map(() => [width, height, 0, 0]), found.map(({ off }) => max(NEAR, off * 3) ** 2)]
  for (let p = 0; p < n; p++) {
    if (of[p] < 0) continue
    const [box, x, y] = [boxes[of[p]], p % width, floor(p / width)]
    boxes[of[p]] = [min(box[0], x), min(box[1], y), max(box[2], x), max(box[3], y)]
  }
  for (let p = 0; p < n; p++) {
    if (of[p] >= 0 || own[p] || solid[p] === EDGE || mix[p * 4 + 3] < 0.02) continue
    const [x, y] = [p % width, floor(p / width)]
    of[p] = found.findIndex(({ at }, i) => {
      const [x0, y0, x1, y1] = boxes[i]
      if (x < x0 || y < y0 || x > x1 || y > y1) return false
      const color = at(x + 0.5, y + 0.5)
      return (color[0] - mix[p * 4]) ** 2 + (color[1] - mix[p * 4 + 1]) ** 2 + (color[2] - mix[p * 4 + 2]) ** 2 + (color[3] - mix[p * 4 + 3]) ** 2 <= most[i]
    })
  }
  return { shades: found.map(({ some, ...shade }) => ({ ...shade, ...colorOf({ rgba: mean(some), weight: shade.weight }) })), of }
}

// even finds what hangs together without an edge: groups of those pixels that differ from the next by less than steep.
function even(pixels, steep, { width, n, mix }) {
  const least = max(24, n * 0.0015)
  const most = steep * steep
  const near = (p, q) => (mix[p * 4] - mix[q * 4]) ** 2 + (mix[p * 4 + 1] - mix[q * 4 + 1]) ** 2 + (mix[p * 4 + 2] - mix[q * 4 + 2]) ** 2 + (mix[p * 4 + 3] - mix[q * 4 + 3]) ** 2 < most
  const seen = new Uint8Array(n).fill(1)
  for (const p of pixels) seen[p] = 0
  const out = []
  for (const start of pixels) {
    if (seen[start]) continue
    seen[start] = 1
    const part = [start]
    for (const p of part) {
      const x = p % width
      for (const q of [x ? p - 1 : -1, x < width - 1 ? p + 1 : -1, p >= width ? p - width : -1, p < n - width ? p + width : -1]) {
        if (q < 0 || seen[q] || !near(p, q)) continue
        seen[q] = 1
        part.push(q)
      }
    }
    if (part.length >= least) out.push(part)
  }
  return out
}

// turns cuts a part where the way its colour changes does, though the colour itself has no edge there: where a plain
// colour begins to fade, or one gradient runs into another.
function turns(part, picture) {
  const { width, height, n, mix } = picture
  const own = new Uint8Array(n)
  for (const p of part) own[p] = 1
  const step = max(1, floor(sqrt(part.length) / 200))
  const reach = 3 * step
  const [w, h] = [Math.ceil(width / step), Math.ceil(height / step)]
  const cells = new Float32Array(w * h * 8)
  const has = new Uint8Array(w * h)
  // The slope of each colour around some of its pixels: that of the plane that fits best.
  for (let cy = 0; cy < h; cy++) {
    for (let cx = 0; cx < w; cx++) {
      const [x, y] = [cx * step, cy * step]
      if (!own[y * width + x]) continue
      let [many, u, v, uu, uv, vv] = [0, 0, 0, 0, 0, 0]
      const [s, su, sv] = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]
      for (let dy = -reach; dy <= reach; dy += step) {
        for (let dx = -reach; dx <= reach; dx += step) {
          const [px, py] = [x + dx, y + dy]
          if (px < 0 || py < 0 || px >= width || py >= height || !own[py * width + px]) continue
          many++
          u += dx
          v += dy
          uu += dx * dx
          uv += dx * dy
          vv += dy * dy
          for (let k = 0; k < 4; k++) {
            const c = mix[(py * width + px) * 4 + k]
            s[k] += c
            su[k] += dx * c
            sv[k] += dy * c
          }
        }
      }
      if (many < 12) continue
      const [a, b, c] = [uu - (u * u) / many, uv - (u * v) / many, vv - (v * v) / many]
      const d = a * c - b * b
      if (d < 1e-3 * a * c) continue
      const at = cy * w + cx
      has[at] = 1
      for (let k = 0; k < 4; k++) {
        const [p, q] = [su[k] - (u * s[k]) / many, sv[k] - (v * s[k]) / many]
        cells[at * 8 + k * 2] = (p * c - q * b) / d
        cells[at * 8 + k * 2 + 1] = (q * a - p * b) / d
      }
    }
  }
  const size = (p) => hypot(...cells.subarray(p * 8, p * 8 + 8))
  const bend = (p, q) => {
    if (!has[p] || !has[q]) return false
    let off = 0
    for (let k = 0; k < 8; k++) off += (cells[p * 8 + k] - cells[q * 8 + k]) ** 2
    return sqrt(off) > max(0.0012, 0.4 * max(size(p), size(q)))
  }
  const whole = (at, cx, cy) => has[at] && !(cx > 1 && cx < w - 2 && bend(at - 2, at + 2)) && !(cy > 1 && cy < h - 2 && bend(at - 2 * w, at + 2 * w))
  const group = new Int32Array(w * h).fill(-1)
  for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) if (whole(cy * w + cx, cx, cy)) group[cy * w + cx] = -2
  let many = 0
  for (let start = 0; start < w * h; start++) {
    if (group[start] !== -2) continue
    group[start] = many
    const todo = [start]
    for (const p of todo) {
      const x = p % w
      for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
        if (q < 0 || q >= w * h || group[q] !== -2) continue
        group[q] = many
        todo.push(q)
      }
    }
    many++
  }
  const out = Array.from({ length: many }, () => [])
  for (const p of part) {
    const id = group[floor(floor(p / width) / step) * w + floor((p % width) / step)]
    if (id >= 0) out[id].push(p)
  }
  return out.filter((one) => one.length >= max(24, n * 0.0015))
}

// A sample is some pixels of a part, evenly: [x, y, red, green, blue, opacity, their change across, their change down].
function sample(part, { width, height, mix }) {
  const step = max(1, part.length / SAMPLES)
  const own = new Set(part)
  const far = max(1, round(sqrt(part.length) / 24))
  const out = []
  for (let i = 0; i < part.length; i += step) {
    const p = part[floor(i)]
    const [x, y] = [p % width, floor(p / width)]
    const one = [x + 0.5, y + 0.5, mix[p * 4], mix[p * 4 + 1], mix[p * 4 + 2], mix[p * 4 + 3], 0, 0, 0]
    // Over a few pixels: from one to the next a colour of eight bits hardly changes.
    const [l, r, u, d] = [p - far, p + far, p - far * width, p + far * width]
    if (x >= far && x < width - far && y >= far && y < height - far && own.has(l) && own.has(r) && own.has(u) && own.has(d)) {
      let [xx, xy, yy] = [0, 0, 0]
      for (let k = 0; k < 4; k++) {
        const [gx, gy] = [mix[r * 4 + k] - mix[l * 4 + k], mix[d * 4 + k] - mix[u * 4 + k]]
        xx += gx * gx
        xy += gx * gy
        yy += gy * gy
      }
      one.splice(6, 3, xx, xy, yy)
    }
    out.push(one)
  }
  return out
}

function spread(some) {
  let all = 0
  for (let k = 2; k < 6; k++) {
    const middle = some.reduce((sum, one) => sum + one[k], 0) / some.length
    all += some.reduce((sum, one) => sum + (one[k] - middle) ** 2, 0) / some.length
  }
  return sqrt(all)
}

const mean = (some) => {
  const [r, g, b, a] = [2, 3, 4, 5].map((k) => some.reduce((sum, one) => sum + one[k], 0) / some.length)
  return [r / a, g / a, b / a, a].map((v) => round(min(1, v) * 255))
}

// shared is a gradient that some more pixels are of, or null when they are not: they may be off by most. With them it is
// found anew, as the middle of a light can lie in what a line goes around; it stays as it was where that says it better.
function shared(shade, some, most) {
  if (!same(some, shade, most * 2)) return null
  const both = [...shade.some, ...some].filter((_, i, all) => all.length < 2 * SAMPLES || i % 2 === 0)
  const anew = fit(both)
  if (anew && anew.off <= max(NEAR, shade.off * 1.1) && same(some, anew, most)) return { ...anew, some: both }
  return same(some, shade, most) ? { ...shade, some: both } : null
}

// same says whether pixels have the colours of a gradient where they are, all in all no further off than most.
function same(some, shade, most) {
  let left = some.length * most ** 2
  return some.every((one) => {
    const color = shade.at(one[0], one[1])
    left -= (one[2] - color[0]) ** 2 + (one[3] - color[1]) ** 2 + (one[4] - color[2]) ** 2 + (one[5] - color[3]) ** 2
    return left > 0
  })
}

// along says how good a way of counting is on which every pixel's colour is to depend: off is how much the colours differ
// from those with nearly the same count, and bins the colour at each.
function along(some, count) {
  let [from, to] = [Infinity, -Infinity]
  const at = new Float64Array(some.length)
  for (const [i, one] of some.entries()) {
    const t = (at[i] = count(one[0], one[1]))
    if (t < from) from = t
    if (t > to) to = t
  }
  const wide = (to - from) / BINS || 1
  const bins = Array.from({ length: BINS }, () => [0, 0, 0, 0, 0, 0])
  for (const [i, one] of some.entries()) {
    const bin = bins[min(BINS - 1, floor((at[i] - from) / wide))]
    bin[0]++
    bin[1] += at[i]
    for (let k = 0; k < 4; k++) bin[k + 2] += one[k + 2]
  }
  const line = bins.filter((bin) => bin[0] > 0).map((bin) => [bin[1] / bin[0], ...bin.slice(2).map((v) => v / bin[0])])
  if (line.length < 3) return { off: Infinity }
  let off = 0
  const now = [0, 0, 0, 0]
  for (const [i, one] of some.entries()) {
    between(line, at[i], now)
    for (let k = 0; k < 4; k++) off += (one[k + 2] - now[k]) ** 2
  }
  return { off: sqrt(off / some.length), line, from, to }
}

// between is the colour at a place on a line of them; past its ends it goes on as it did.
function between(line, t, out) {
  let [low, high] = [0, line.length - 1]
  while (high - low > 1) {
    const middle = (low + high) >> 1
    if (line[middle][0] <= t) low = middle
    else high = middle
  }
  const [a, b] = [line[low], line[high]]
  const s = b[0] - a[0] ? (t - a[0]) / (b[0] - a[0]) : 0
  for (let k = 0; k < 4; k++) out[k] = min(1, max(0, a[k + 1] + (b[k + 1] - a[k + 1]) * s))
  return out
}

// fit is the gradient that some pixels are of; null when no line and no point explains their colours.
function fit(some) {
  const line = fitLine(some)
  const point = line.off < 0.004 ? null : fitPoint(some)
  const best = point && point.off < line.off * 0.8 ? point : line
  if (best.off > max(0.011, spread(some) * 0.16)) return null
  const stops = stopsOf(best)
  const own = (t) => {
    const color = between(stops.map(({ at, rgba }) => [best.from + at * (best.to - best.from), ...rgba.slice(0, 3).map((v) => (v / 255) * (rgba[3] / 255)), rgba[3] / 255]), t, [0, 0, 0, 0])
    return color
  }
  if (best === line) {
    const { dx, dy, from, to } = line
    // Across the middle of what it fills, so that its ends lie where one would put them.
    const [mx, my] = [0, 1].map((k) => some.reduce((sum, one) => sum + one[k], 0) / some.length)
    const aside = my * dx - mx * dy
    const end = (t) => [t * dx - aside * dy, t * dy + aside * dx]
    return { line: [...end(from), ...end(to)], stops, at: (x, y) => own(x * dx + y * dy), off: line.off }
  }
  const { x: cx, y: cy, to, turn, flat } = point
  const far = away(point)
  return { point: [cx, cy, to], round: flat < 0.98 ? { turn: (turn * 180) / PI, flat } : null, stops: stops.map(({ at, rgba }) => ({ at: (point.from + at * (to - point.from)) / to, rgba })), at: (x, y) => own(far(x, y)), off: point.off }
}

// away is how far points are from a gradient's middle; flat is how much less far one goes across turn than along it.
function away({ x, y, turn, flat }) {
  if (flat === 1) return (px, py) => hypot(px - x, py - y)
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  return (px, py) => hypot((px - x) * cos + (py - y) * sin, ((py - y) * cos - (px - x) * sin) / flat)
}

function fitLine(some) {
  let [xx, xy, yy] = [0, 0, 0]
  for (const one of some) {
    xx += one[6]
    xy += one[7]
    yy += one[8]
  }
  const go = (turn) => {
    const [dx, dy] = [Math.cos(turn), Math.sin(turn)]
    return { ...along(some, (x, y) => x * dx + y * dy), turn, dx, dy }
  }
  let best = go(Math.atan2(2 * xy, xx - yy) / 2)
  // Level, upright and 45 degrees are what most are meant to be.
  for (const turn of [0, PI / 4, PI / 2, (PI * 3) / 4]) {
    const one = go(turn)
    if (one.off < best.off * 1.03) best = one
  }
  for (let step = 0.12; step > 0.002; step /= 2) {
    for (const turn of [best.turn - step, best.turn + step]) {
      const one = go(turn)
      if (one.off < best.off * 0.97) best = one
    }
  }
  // From dark to light or left to right, whichever: always so that it runs right, or down.
  return best.dx < -1e-9 || (abs(best.dx) < 1e-9 && best.dy < 0) ? go(best.turn + PI) : best
}

function fitPoint(some) {
  // Its colours change towards the middle or away from it: where all those ways cross.
  let [a, b, c, u, v] = [0, 0, 0, 0, 0]
  for (const [x, y, , , , , xx, xy, yy] of some) {
    const all = xx + yy
    if (all < 1e-7) continue
    const turn = Math.atan2(2 * xy, xx - yy) / 2
    const [dx, dy] = [Math.cos(turn), Math.sin(turn)]
    const off = -dy * x + dx * y
    a += all * dy * dy
    b -= all * dx * dy
    c += all * dx * dx
    u -= all * dy * off
    v += all * dx * off
  }
  const d = a * c - b * b
  if (!(d > 1e-9 * (a + c) * (a + c))) return null
  const go = (at) => ({ ...along(some, away(at)), ...at })
  let best = go({ x: (u * c - b * v) / d, y: (a * v - b * u) / d, turn: 0, flat: 1 })
  const size = sqrt(some.reduce((sum, one) => sum + (one[0] - best.x) ** 2 + (one[1] - best.y) ** 2, 0) / some.length)
  // From there on in ever smaller steps, whichever makes it better.
  const search = (ways) => {
    for (let step = 1; step > 0.02; step /= 2) {
      for (let again = true, many = 0; again && many < 8; many++) {
        again = false
        for (const way of ways(step, best)) {
          const one = go({ x: best.x, y: best.y, turn: best.turn, flat: best.flat, ...way })
          if (one.off < best.off * 0.985) [best, again] = [one, true]
        }
      }
    }
  }
  const moves = (step, { x, y }) => [{ x: x + step * size * 0.1 }, { x: x - step * size * 0.1 }, { y: y + step * size * 0.1 }, { y: y - step * size * 0.1 }]
  search(moves)
  if (best.off > 0.005) {
    const round = best
    // Not a circle, then an ellipse, lying any way.
    const tries = [0, PI / 4, PI / 2, (PI * 3) / 4].map((turn) => go({ x: best.x, y: best.y, turn, flat: 0.75 }))
    best = tries.reduce((a, b) => (b.off < a.off ? b : a))
    search((step, now) => [...moves(step, now), { turn: now.turn + step * 0.4 }, { turn: now.turn - step * 0.4 }, { flat: min(1, now.flat * (1 + step * 0.4)) }, { flat: max(0.08, now.flat / (1 + step * 0.4)) }])
    if (best.off > round.off * 0.7) best = round
  }
  return best
}

// stopsOf is the fewest stops that say the same as the colours along the way.
function stopsOf({ line, from, to }) {
  const plain = line.map(([t, r, g, b, a]) => [t, ...(a > 0.01 ? [r / a, g / a, b / a] : [0, 0, 0]), a])
  const first = plain[0]
  const last = plain.at(-1)
  // To the very ends, on from the outermost bins.
  const on = (a, b, t) => [t, ...a.slice(1).map((v, k) => min(1, max(0, v + ((v - b[k + 1]) * (t - a[0])) / (a[0] - b[0] || 1))))]
  const inner = max(1, round(plain.length / 16))
  const all = [on(first, plain[inner], from), ...plain, on(last, plain.at(-1 - inner), to)]
  const keep = new Set([0, all.length - 1])
  const todo = [[0, all.length - 1]]
  while (todo.length) {
    const [i, j] = todo.pop()
    let [most, where] = [0.016, -1]
    for (let k = i + 1; k < j; k++) {
      const s = (all[k][0] - all[i][0]) / (all[j][0] - all[i][0] || 1)
      const off = hypot(...[1, 2, 3, 4].map((c) => all[k][c] - all[i][c] - (all[j][c] - all[i][c]) * s))
      if (off > most) [most, where] = [off, k]
    }
    if (where < 0 || keep.size > 7) continue
    keep.add(where)
    todo.push([i, where], [where, j])
  }
  return [...keep].sort((a, b) => a - b).map((i) => ({ at: (all[i][0] - from) / (to - from || 1), rgba: all[i].slice(1).map((v) => round(v * 255)) }))
}

// lookAt is a gradient's colour at a pixel as an eye sees it.
export function lookAt(shade, x, y, out, at) {
  const [r, g, b, a] = shade.at(x, y)
  return eye(...(a > 0.01 ? [r / a, g / a, b / a] : [0, 0, 0]).map((v) => round(min(1, v) * 255)), round(a * 255), out, at)
}
