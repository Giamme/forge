// field.js: which way the edges of a light mesh go: a cross on each triangle of a surface, whose four arms are the ways of the
// edges there. On a line it lies along the line, where the surface bends more one way than the other it lies along the bend,
// and elsewhere it turns as little as can be from one triangle to the next. Where that cannot be without a turn of a
// quarter there is a pole: a point round which three or five faces lie in the end (Knöppel, Crane, Pinkall, Schröder: "Globally
// Optimal Direction Fields", 2013; the crosses as Jakob, Tarini, Panozzo and Sorkine-Hornung have them, "Instant Field-Aligned
// Meshes", 2015).
import { Sums } from './solve.js'
import { back, faceOf, next } from './triangles.js'

const FORM = 0.08 // how much it counts that a cross lies along the bend of the surface
const WORLD = 2e-4 // and along the axes of the body, where nothing else says anything
const FIRM = 1e3 // and along a line
const ROUNDS = 6 // times that it is evened out: each takes poles away that cancel one another
const SOFT = 1.6 // faces wide: how far it is evened out in the first of them

// framesOf gives each triangle two ways of its own, x and y, where it looks, and how large it is; and angle[e], where an edge
// goes as an angle from x.
export function framesOf(on) {
  const { faces, points: p, corners } = on
  const [x, y, looks] = [new Float64Array(faces * 3), new Float64Array(faces * 3), new Float64Array(faces * 3)]
  const area = new Float64Array(faces)
  const middle = new Float64Array(faces * 3)
  const angle = new Float64Array(faces * 3)
  const n = [0, 0, 0]
  for (let f = 0; f < faces; f++) {
    const size = on.area(f, n) || 1e-300
    area[f] = size / 2
    const [a, b] = [corners[f * 3] * 3, corners[f * 3 + 1] * 3]
    const far = Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]) || 1e-300
    for (let k = 0; k < 3; k++) {
      looks[f * 3 + k] = n[k] / size
      x[f * 3 + k] = (p[b + k] - p[a + k]) / far
      middle[f * 3 + k] = (p[corners[f * 3] * 3 + k] + p[corners[f * 3 + 1] * 3 + k] + p[corners[f * 3 + 2] * 3 + k]) / 3
    }
    const o = f * 3
    y[o] = looks[o + 1] * x[o + 2] - looks[o + 2] * x[o + 1]
    y[o + 1] = looks[o + 2] * x[o] - looks[o] * x[o + 2]
    y[o + 2] = looks[o] * x[o + 1] - looks[o + 1] * x[o]
    for (let e = o; e < o + 3; e++) {
      const [c, d] = [corners[e] * 3, corners[next(e)] * 3]
      const [vx, vy, vz] = [p[d] - p[c], p[d + 1] - p[c + 1], p[d + 2] - p[c + 2]]
      angle[e] = Math.atan2(vx * y[o] + vy * y[o + 1] + vz * y[o + 2], vx * x[o] + vy * x[o + 1] + vz * x[o + 2])
    }
  }
  return { x, y, looks, area, middle, angle }
}

// cotOf is the cotangent of the corner across from an edge.
export function cotOf(on, e) {
  const { points: p, corners } = on
  const [a, b, c] = [corners[e] * 3, corners[next(e)] * 3, corners[back(e)] * 3]
  const [ux, uy, uz] = [p[a] - p[c], p[a + 1] - p[c + 1], p[a + 2] - p[c + 2]]
  const [vx, vy, vz] = [p[b] - p[c], p[b + 1] - p[c + 1], p[b + 2] - p[c + 2]]
  return (ux * vx + uy * vy + uz * vz) / Math.max(Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx), 1e-30)
}

// bendsOf tells how a surface bends at each triangle: { most, least, way }: how much along the way in which it bends most and
// across it, 1 / radius each, and that way as an angle. What a line parts does not count as a bend. It is taken over about
// `rounds` triangles, so that a pore says nothing.
export function bendsOf(on, frames, rounds = 3) {
  const { faces, corners, points: p } = on
  const { x, y, looks, area } = frames
  const normals = normalsOf(on, frames)
  let now = new Float64Array(faces * 6) // xx xy xz yy yz zz
  for (let f = 0; f < faces; f++) {
    // Along each of its edges the normal turns by as much as the surface bends: three numbers out of six of them.
    const m = [0, 0, 0, 0, 0, 0]
    const r = [0, 0, 0]
    const o = f * 3
    for (let e = o; e < o + 3; e++) {
      const n = next(e)
      let [u, v, a, b] = [0, 0, 0, 0]
      for (let k = 0; k < 3; k++) {
        const along = p[corners[n] * 3 + k] - p[corners[e] * 3 + k]
        const turn = normals[n * 3 + k] - normals[e * 3 + k]
        u += along * x[o + k]
        v += along * y[o + k]
        a += turn * x[o + k]
        b += turn * y[o + k]
      }
      m[0] += u * u
      m[1] += u * v
      m[3] += u * u + v * v
      m[5] += v * v
      r[0] += u * a
      r[1] += v * a + u * b
      r[2] += v * b
    }
    m[4] = m[1]
    const bend = three(m, r)
    let l = 0
    for (let i = 0; i < 3; i++) {
      for (let j = i; j < 3; j++) {
        const [xi, xj, yi, yj] = [x[o + i], x[o + j], y[o + i], y[o + j]]
        now[f * 6 + l++] = bend[0] * xi * xj + bend[1] * (xi * yj + yi * xj) + bend[2] * yi * yj
      }
    }
  }
  for (let round = 0; round < rounds; round++) {
    const to = new Float64Array(faces * 6)
    for (let f = 0; f < faces; f++) {
      let all = 0
      const take = (g, much) => {
        all += much
        for (let k = 0; k < 6; k++) to[f * 6 + k] += now[g * 6 + k] * much
      }
      take(f, area[f])
      for (let e = f * 3; e < f * 3 + 3; e++) if (on.across[e] >= 0 && !on.line[e]) take(faceOf(on.across[e]), area[faceOf(on.across[e])])
      for (let k = 0; k < 6; k++) to[f * 6 + k] /= all
    }
    now = to
  }
  const [most, least, way] = [new Float64Array(faces), new Float64Array(faces), new Float64Array(faces)]
  for (let f = 0; f < faces; f++) {
    const t = now.subarray(f * 6, f * 6 + 6)
    const [a, b, c] = [apply(t, x, x, f * 3), apply(t, x, y, f * 3), apply(t, y, y, f * 3)]
    const [half, off] = [(a + c) / 2, Math.hypot((a - c) / 2, b)]
    const [one, two] = [half + off, half - off]
    const turn = Math.atan2(b, (a - c) / 2) / 2
    const first = Math.abs(one) >= Math.abs(two)
    most[f] = first ? one : two
    least[f] = first ? two : one
    way[f] = first ? turn : turn + Math.PI / 2
  }
  return { most, least, way, looks }
}

function apply(t, a, b, o) {
  const [x, y, z] = [t[0] * b[o] + t[1] * b[o + 1] + t[2] * b[o + 2], t[1] * b[o] + t[3] * b[o + 1] + t[4] * b[o + 2], t[2] * b[o] + t[4] * b[o + 1] + t[5] * b[o + 2]]
  return a[o] * x + a[o + 1] * y + a[o + 2] * z
}

// three solves three equations that are the same on both sides of the middle: m is 00 01 02 11 12 22.
function three([a, b, c, d, e, f], [r, s, t]) {
  const [x, y, z] = [d * f - e * e, c * e - b * f, b * e - c * d]
  const det = a * x + b * y + c * z
  const size = a + d + f
  if (!(Math.abs(det) > size * size * size * 1e-12)) return [0, 0, 0]
  return [(x * r + y * s + z * t) / det, (y * r + (a * f - c * c) * s + (b * c - a * e) * t) / det, (z * r + (b * c - a * e) * s + (a * d - b * b) * t) / det]
}

// normalsOf is where the surface looks at each corner of a triangle, three numbers: at a line that of its own side.
export function normalsOf(on, { looks }) {
  const out = new Float64Array(on.faces * 9)
  for (let i = 0; i < on.count; i++) {
    const many = on.spokes(i)
    if (!many) continue
    const { round } = on
    // Begun behind a line, where there is one.
    let from = 0
    for (let k = 0; k < many; k++) if (on.line[round[k]]) (from = k), (k = many)
    for (let k = 0; k < many; ) {
      const sum = [0, 0, 0]
      const own = []
      do {
        const e = round[(from + k++) % many]
        const f = faceOf(e) * 3
        const wide = Math.acos(Math.max(-1, Math.min(1, cosAt(on, e))))
        for (let c = 0; c < 3; c++) sum[c] += looks[f + c] * wide
        own.push(e)
      } while (k < many && !on.line[round[(from + k) % many]])
      const size = Math.hypot(...sum) || 1
      for (const e of own) for (let c = 0; c < 3; c++) out[e * 3 + c] = sum[c] / size
    }
  }
  return out
}

export function cosAt(on, e) {
  const { points: p, corners } = on
  const [a, b, c] = [corners[e] * 3, corners[next(e)] * 3, corners[back(e)] * 3]
  const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
  const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
  return (ux * vx + uy * vy + uz * vz) / (Math.sqrt((ux * ux + uy * uy + uz * uz) * (vx * vx + vy * vy + vz * vz)) || 1)
}

const AHEAD = 3 // edges of a line on either side by which its way is told

// waysOf is where a line goes at each edge of it, as an angle in the triangle of that edge: as it goes on the whole, over some edges
// before and after it, up to its next corner. pins is what sample.js says of the points.
export function waysOf(on, { x, y }, pins) {
  const { corners, points: p } = on
  const out = new Float64Array(on.faces * 3)
  // The point that a line goes on to from i, which it came to from `from`.
  const goesOn = (from, i) => {
    if (pins[i] !== 2) return -1
    const many = on.spokes(i)
    for (let k = 0; k < many; k++) if (on.line[on.round[k]] && corners[next(on.round[k])] !== from) return corners[next(on.round[k])]
    const last = back(on.round[many - 1])
    return on.isRim(i) && on.line[last] && corners[last] !== from ? corners[last] : -1
  }
  for (let e = 0; e < on.faces * 3; e++) {
    if (!on.line[e]) continue
    let [a, b] = [corners[e], corners[next(e)]]
    let [beforeA, beforeB] = [b, a]
    for (let k = 0; k < AHEAD; k++) {
      const [c, d] = [goesOn(beforeA, a), goesOn(beforeB, b)]
      // As far on the one side as on the other, so that it is the way in the middle, where the line is.
      if (c < 0 || d < 0 || c === d || c === b) break
      ;[beforeA, a, beforeB, b] = [a, c, b, d]
    }
    const o = (e / 3) | 0
    let [u, v] = [0, 0]
    for (let k = 0; k < 3; k++) {
      const far = p[b * 3 + k] - p[a * 3 + k]
      u += far * x[o * 3 + k]
      v += far * y[o * 3 + k]
    }
    out[e] = Math.atan2(v, u)
  }
  return out
}

const wrap = (a) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2))

// carriesOf is by how much an angle grows from a triangle to the one beside it, for each edge. fine(i) is the logarithm of how
// much finer the mesh is at a point: where that changes the ways of the edges draw together, and so they turn.
export function carriesOf(on, { angle }, fine) {
  const out = new Float64Array(on.faces * 3)
  for (let e = 0; e < on.faces * 3; e++) {
    const other = on.across[e]
    if (other < e) continue
    const wide = Math.min(3, Math.max(0, (cotOf(on, e) + cotOf(on, other)) / 2))
    out[e] = wrap(angle[other] + Math.PI - angle[e] + (fine[on.corners[next(e)]] - fine[on.corners[e]]) * wide)
    out[other] = -out[e]
  }
  return out
}

// crossesOn gives each triangle its cross, as the angle of one of the arms: { turn }. size(f) is how long an edge of the light
// mesh is there, and ways[e] where a line goes at an edge of it (waysOf).
export function crossesOn(on, frames, bends, carries, size, ways) {
  const { faces, across, line } = on
  const { x, y, looks, area, middle } = frames
  // A cross is a number of the plane, turned four times as far: so its four arms are the same one.
  const wanted = new Float64Array(faces * 2)
  const firm = new Float64Array(faces)
  for (let f = 0; f < faces; f++) {
    const put = (a, much) => {
      wanted[f * 2] += Math.cos(a * 4) * much
      wanted[f * 2 + 1] += Math.sin(a * 4) * much
      firm[f] += much
    }
    const wide = size(f)
    const grain = area[f] / (wide * wide)
    const bent = Math.abs(bends.most[f] - bends.least[f]) * wide
    put(bends.way[f], FORM * grain * Math.min(1, bent * bent * 4))
    put(worldAt(x, y, looks, f * 3), WORLD * grain)
    for (let e = f * 3; e < f * 3 + 3; e++) if (line[e]) put(ways[e], FIRM)
  }
  const links = new Float64Array(faces * 3)
  for (let e = 0; e < faces * 3; e++) {
    if (across[e] < e) continue
    const g = faceOf(across[e])
    links[e] = Math.min(20, (3 * on.long(e) ** 2) / (area[faceOf(e)] + area[g]) / 4)
  }
  // least gives the crosses for which it is least how far they are from those beside them, from what is wanted, and, held as
  // much as hold(f) says, from what they were.
  const least = (hold) => {
    const sums = new Sums(faces * 2, faces * 14)
    for (let f = 0; f < faces; f++) for (let k = 0; k < 2; k++) sums.add(f * 2 + k, f * 2 + k, firm[f] + hold(f) + 1e-9)
    for (let e = 0; e < faces * 3; e++) {
      if (!(links[e] > 0)) continue
      const [f, g] = [faceOf(e), faceOf(across[e])]
      const [c, s] = [Math.cos(carries[e] * 4) * links[e], Math.sin(carries[e] * 4) * links[e]]
      for (let k = 0; k < 2; k++) {
        sums.add(f * 2 + k, f * 2 + k, links[e])
        sums.add(g * 2 + k, g * 2 + k, links[e])
      }
      // That of g is the one of f, turned.
      sums.add(g * 2, f * 2, -c)
      sums.add(g * 2, f * 2 + 1, s)
      sums.add(g * 2 + 1, f * 2, -s)
      sums.add(g * 2 + 1, f * 2 + 1, -c)
    }
    return sums
  }
  let now = unit(least(() => 0).solver(middle, 2).solve(wanted))
  for (const wide of [SOFT, SOFT / 2]) {
    const hold = (f) => area[f] / (size(f) * wide) ** 2
    const go = least(hold).nearer()
    for (let round = 0; round < ROUNDS / 2; round++) now = unit(go(wanted.map((n, i) => n + now[i] * hold(i >> 1)), now))
  }
  return Float64Array.from({ length: faces }, (_, f) => Math.atan2(now[f * 2 + 1], now[f * 2]) / 4)
}

function unit(list) {
  for (let i = 0; i < list.length; i += 2) {
    const size = Math.hypot(list[i], list[i + 1])
    if (size > 1e-30) {
      list[i] /= size
      list[i + 1] /= size
    } else list[i] = 1
  }
  return list
}

// worldAt is the angle of that axis of the body which lies most in a triangle.
function worldAt(x, y, looks, o) {
  let k = 0
  for (const j of [1, 2]) if (Math.abs(looks[o + j]) < Math.abs(looks[o + k]) - 1e-9) k = j
  return Math.atan2(y[o + k], x[o + k])
}

// stepsOf says for each edge by how many quarter turns the cross beyond it is another one than its own, carried over.
export function stepsOf(on, turn, carries) {
  const out = new Int32Array(on.faces * 3)
  for (let e = 0; e < on.faces * 3; e++) {
    const other = on.across[e]
    if (other < e) continue
    out[e] = Math.round((turn[faceOf(other)] - turn[faceOf(e)] - carries[e]) / (Math.PI / 2))
    out[other] = -out[e]
  }
  return out
}

// partPoles has no point be a pole of more than a quarter where it can be helped: with two quarters missing only two faces would
// meet there, and with four none. The others go to points beside it. It changes steps and poles.
export function partPoles(on, steps, poles) {
  for (let i = 0; i < on.count; i++) {
    if (!(poles[i] > 1)) continue
    const many = on.spokes(i)
    const free = []
    for (let k = 0; k < many; k++) {
      const e = on.round[k]
      const j = on.corners[next(e)]
      if (!on.line[e] && !poles[j] && !on.isRim(j)) free.push(e)
    }
    const goes = Math.min(poles[i] - 1, free.length)
    for (let k = 0; k < goes; k++) {
      // Spread evenly round it.
      const e = free[Math.floor((k * free.length) / goes)]
      steps[on.across[e]]++
      steps[e]--
      poles[i]--
      poles[on.corners[next(e)]]++
    }
  }
}

// openCorners sees to the corners where two lines meet at less than half a right angle, as at the point of a wedge: each needs a
// quarter of its own there, or no face would have room between them. It is taken from a pole further in, where the two are
// a face apart. size(f) is how long an edge of the light mesh is. It changes steps and poles.
export function openCorners(on, { turn, ways, steps, poles, size }) {
  const { corners, across, points: p } = on
  const from = (i, j) => [0, 1, 2].map((k) => p[j * 3 + k] - p[i * 3 + k])
  // go has a quarter go along an edge, from where it begins to where it ends.
  const go = (e) => {
    steps[e]--
    steps[across[e]]++
    poles[corners[e]]--
    poles[corners[next(e)]]++
  }
  const quarter = Math.PI / 2
  for (let i = 0; i < on.count; i++) {
    const many = on.spokes(i)
    const spokes = Array.from(on.round.subarray(0, many))
    const isRim = on.isRim(i)
    const starts = spokes.flatMap((e, k) => (on.line[e] ? [k] : []))
    if (starts.length + (isRim ? 1 : 0) < 2) continue
    for (const first of starts) {
      // From one line to the next, counter-clockwise.
      let [k, wide, sum] = [first, 0, 0]
      const between = []
      for (;;) {
        const e = spokes[k % many]
        wide += Math.acos(Math.max(-1, Math.min(1, cosAt(on, e))))
        if (on.line[back(e)]) break
        sum += steps[back(e)]
        k++
        if (k >= first + many) break
        between.push(spokes[k % many])
      }
      if (wide > quarter / 2 || !between.length) continue
      const [e, last] = [spokes[first], back(spokes[k % many])]
      const has = Math.round((ways[last] + Math.PI - turn[faceOf(last)]) / quarter) + sum - Math.round((ways[e] - turn[faceOf(e)]) / quarter)
      if ((((has % 4) + 4) & 3) !== 0) continue
      let to = between[between.length >> 1]
      if (on.isRim(corners[next(to)])) continue
      const way = from(i, corners[next(to)])
      go(to)
      for (let step = 0; step < 40; step++) {
        const j = corners[next(to)]
        const far = Math.hypot(...from(i, j))
        if (2 * far * Math.tan(wide / 2) > size(faceOf(to)) * 1.5) break
        let [best, much] = [-1, 0.5]
        for (let n = 0, all = on.spokes(j); n < all; n++) {
          const own = on.round[n]
          const l = corners[next(own)]
          const v = from(j, l)
          const along = (v[0] * way[0] + v[1] * way[1] + v[2] * way[2]) / (Math.hypot(...v) * Math.hypot(...way))
          if (along > much && !on.isRim(l) && !poles[l] && !on.line[own] && !isLined(on, l)) [best, much] = [own, along]
        }
        if (best < 0) break
        go((to = best))
      }
    }
  }
}

function isLined(on, i) {
  const many = on.spokes(i)
  for (let k = 0; k < many; k++) if (on.line[on.round[k]] || on.line[back(on.round[k])]) return true
  return false
}

// polesOf gives for each point within the surface how many quarters are missing round it: 1 where three faces meet, -1 where
// five do. fine is what carriesOf was told.
export function polesOf(on, turn, carries, steps, frames, fine) {
  const out = new Int8Array(on.count)
  for (let i = 0; i < on.count; i++) {
    if (on.at[i] < 0 || on.isRim(i)) continue
    let [gap, off, spread] = [Math.PI * 2, 0, 0]
    for (let k = 0, many = on.spokes(i); k < many; k++) {
      const e = on.round[k]
      gap -= Math.acos(Math.max(-1, Math.min(1, cosAt(on, e))))
      const over = back(e)
      off += turn[faceOf(on.across[over])] - turn[faceOf(over)] - carries[over] - (steps[over] * Math.PI) / 2
      const wide = Math.min(3, Math.max(0, (cotOf(on, over) + cotOf(on, on.across[over])) / 2))
      spread += (fine[on.corners[next(over)]] - fine[on.corners[over]]) * wide
    }
    out[i] = Math.round((gap + spread + off) / (Math.PI / 2))
  }
  return out
}
