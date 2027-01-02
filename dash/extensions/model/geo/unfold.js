// unfold.js: lays a piece of a body flat in one, however round it is, with no triangle turned over: first within a circle, where every net of
// triangles lies well (Tutte, "How to Draw a Graph", 1963; with the weights of Floater, "Mean Value Coordinates", 2003), then from there to
// where it is stretched least, never so far that a triangle turns over (Rabinovich and others, "Scalable Locally Injective Mappings", 2017).
import { crosses, sidesOf } from './flatten.js'

const ROUNDS = 40 // at the most, from the circle on
const DONE = 0.002 // of the stretch: what one round has to gain
const INNER = 40 // steps to solve one round
const FAR = 6 // times: so much may hardly any of it be stretched or squeezed in the end
const LITTLE = 0.01 // of its skin: how much is hardly any
const AIR = 0.02 // of all weight: what stands around a piece and in its holes, which keeps its rims from crossing one another
const RINGS = [1.12, 1.4, 2] // times as wide as the circle: what stands around it

const AGAIN = 4 // rounds from where another body like it lies

// unfolded gives a piece its uv and says whether that went well. from is where its points lie to begin with, two numbers each, where that is known
// of a body like it: then it goes on from there.
export function unfolded(piece, from = null) {
  const { ids, list, count, rims } = piece
  const sides = sidesOf(piece)
  const many = list.length
  // What is as good as a line has no angles to keep.
  const solid = Uint8Array.from({ length: many }, (_, i) => (sides[i * 3] * sides[i * 3 + 2] > 1e-16 ? 1 : 0))
  const whole = list.reduce((sum, _, i) => sum + (sides[i * 3] * sides[i * 3 + 2]) / 2, 0)
  if (from) {
    const uv = eased({ ids, many, sides, solid, whole, air: [], rounds: AGAIN }, Float64Array.from(from))
    if (!uv || crosses(rims, uv)) return false
    piece.uv = uv
    return true
  }
  const loops = loopsOf(rims)
  if (!loops?.length) return false
  let uv = null
  for (const plainly of [false, true]) {
    // What is deep and narrow lies well at least where all points weigh the same.
    const start = circled(piece, sides, solid, loops, whole, plainly)
    uv = eased({ ids, many, sides, solid, whole, air: start.air }, start.uv)
    if (uv) break
  }
  if (!uv || crosses(rims, uv)) return false
  piece.uv = uv.slice(0, count * 2)
  return true
}

// loopsOf are the rims of a piece as rows of points, the longest first by its number of points, or null where one meets itself.
function loopsOf(rims) {
  const next = new Map()
  for (let i = 0; i < rims.length; i += 2) {
    if (next.has(rims[i])) return null
    next.set(rims[i], rims[i + 1])
  }
  const out = []
  while (next.size) {
    const [first] = next.keys()
    const loop = []
    for (let at = first; next.has(at); ) {
      loop.push(at)
      const to = next.get(at)
      next.delete(at)
      at = to
    }
    out.push(loop)
  }
  return out
}

// circled has the longest rim of a piece lie on a circle, and each other point in the middle of those around it. Every other hole is closed for that
// by a point in its middle. plainly has them all weigh the same.
function circled({ shell, ids, from, count, list }, sides, solid, loops, whole, plainly) {
  const at = (i, k) => shell.points[from[i] * 3 + k]
  const far = (i, j) => Math.hypot(at(i, 0) - at(j, 0), at(i, 1) - at(j, 1), at(i, 2) - at(j, 2))
  const longs = loops.map((loop) => loop.reduce((sum, i, n) => sum + far(i, loop[(n + 1) % loop.length]), 0))
  const outer = longs.indexOf(Math.max(...longs))
  const total = count + loops.length - 1
  const beside = Array.from({ length: total }, () => new Map())
  const add = (i, j, n) => beside[i].set(j, (beside[i].get(j) ?? 0) + n)
  for (let t = 0; t < list.length; t++) {
    const own = [ids[t * 3], ids[t * 3 + 1], ids[t * 3 + 2]]
    const [x1, x2, y2] = [sides[t * 3], sides[t * 3 + 1], sides[t * 3 + 2]]
    const p = [[0, 0], [x1, 0], [x2, y2]]
    for (let k = 0; k < 3; k++) {
      const [a, b] = [(k + 1) % 3, (k + 2) % 3]
      const [u, v] = [[p[a][0] - p[k][0], p[a][1] - p[k][1]], [p[b][0] - p[k][0], p[b][1] - p[k][1]]]
      const [lu, lv] = [Math.hypot(...u), Math.hypot(...v)]
      if (plainly) {
        add(own[k], own[a], 1)
        add(own[k], own[b], 1)
        continue
      }
      // Half the angle at this corner, as its tangent.
      const half = solid[t] ? Math.abs(u[0] * v[1] - u[1] * v[0]) / (lu * lv + u[0] * v[0] + u[1] * v[1] || 1e-12) : 0.5
      const by = Math.min(Math.max(half, 0.05), 20)
      const mean = (lu + lv) / 2
      add(own[k], own[a], by * Math.min(mean / Math.max(lu, 1e-9), 10))
      add(own[k], own[b], by * Math.min(mean / Math.max(lv, 1e-9), 10))
    }
  }
  loops.forEach((loop, n) => {
    if (n === outer) return
    const middle = count + n - (n > outer ? 1 : 0)
    for (const i of loop) {
      add(i, middle, 1)
      add(middle, i, 1)
    }
  })
  const uv = new Float64Array(total * 2)
  const isFixed = new Uint8Array(total)
  const radius = Math.sqrt(whole / Math.PI)
  let gone = 0
  loops[outer].forEach((i, n) => {
    const turn = (gone / longs[outer]) * Math.PI * 2
    uv[i * 2] = Math.cos(turn) * radius
    uv[i * 2 + 1] = Math.sin(turn) * radius
    isFixed[i] = 1
    gone += far(i, loops[outer][(n + 1) % loops[outer].length])
  })
  const rows = beside.map((own) => {
    const sum = [...own.values()].reduce((a, b) => a + b, 0)
    return [Int32Array.from(own.keys()), Float64Array.from(own.values(), (n) => n / sum)]
  })
  // Each goes to the middle of its own ones, a little further than there, until none moves.
  for (let round = 0; round < 4000; round++) {
    let most = 0
    for (let i = 0; i < total; i++) {
      if (isFixed[i]) continue
      const [to, by] = rows[i]
      let [x, y] = [0, 0]
      for (let n = 0; n < to.length; n++) {
        x += uv[to[n] * 2] * by[n]
        y += uv[to[n] * 2 + 1] * by[n]
      }
      const over = round > 20 ? 1.85 : 1
      const [dx, dy] = [(x - uv[i * 2]) * over, (y - uv[i * 2 + 1]) * over]
      uv[i * 2] += dx
      uv[i * 2 + 1] += dy
      most = Math.max(most, Math.abs(dx), Math.abs(dy))
    }
    if (most < radius * 1e-9) break
  }
  // The air: the holes, as they were closed, and rings around all of it.
  const air = []
  loops.forEach((loop, n) => {
    if (n !== outer) loop.forEach((i, k) => air.push(loop[(k + 1) % loop.length], i, count + n - (n > outer ? 1 : 0)))
  })
  const places = Array.from(uv)
  let ring = loops[outer]
  for (const wide of RINGS) {
    const next = ring.map((_, k) => total + (places.length / 2 - total) + k)
    loops[outer].forEach((i) => places.push(uv[i * 2] * wide, uv[i * 2 + 1] * wide))
    ring.forEach((i, k) => {
      const [j, a, b] = [ring[(k + 1) % ring.length], next[k], next[(k + 1) % ring.length]]
      air.push(j, i, a, j, a, b)
    })
    ring = next
  }
  return { uv: Float64Array.from(places), air }
}

// mended turns the edges between triangles of the air over where the two beside them are better so.
function mended(air, uv) {
  const beside = new Map()
  const key = (a, b) => a * 1e6 + b
  for (let t = 0; t < air.length; t += 3) for (let k = 0; k < 3; k++) beside.set(key(air[t + k], air[t + ((k + 1) % 3)]), t)
  const at = (i) => [uv[i * 2], uv[i * 2 + 1]]
  const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const wide = (c, a, b) => Math.atan2(Math.abs(turn(c, a, b)), (a[0] - c[0]) * (b[0] - c[0]) + (a[1] - c[1]) * (b[1] - c[1]))
  for (let t = 0; t < air.length; t += 3) for (let k = 0; k < 3; k++) {
    const [a, b, c] = [air[t + k], air[t + ((k + 1) % 3)], air[t + ((k + 2) % 3)]]
    const other = beside.get(key(b, a))
    if (other === undefined) continue
    const d = [0, 1, 2].map((n) => air[other + n]).find((i) => i !== a && i !== b)
    const [pa, pb, pc, pd] = [a, b, c, d].map(at)
    if (d === c || wide(pc, pa, pb) + wide(pd, pa, pb) < Math.PI + 1e-6 || beside.has(key(c, d)) || beside.has(key(d, c))) continue
    if (!(turn(pc, pa, pd) > 0 && turn(pd, pb, pc) > 0)) continue
    for (const [x, y] of [[a, b], [b, a]]) beside.delete(key(x, y))
    air.splice(t, 3, c, a, d)
    air.splice(other, 3, d, b, c)
    for (const from of [t, other]) for (let n = 0; n < 3; n++) beside.set(key(air[from + n], air[from + ((n + 1) % 3)]), from)
    break
  }
}

// eased moves the points of a piece to where its triangles are stretched and squeezed least.
function eased({ ids: own, many: real, sides, solid: isSolid, whole, air, rounds = ROUNDS }, uv) {
  const many = real + air.length / 3
  const ids = new Int32Array(many * 3)
  ids.set(own)
  const solid = new Uint8Array(many).fill(1)
  solid.set(isSolid)
  // How much each corner has to do with the way a triangle is stretched: [d/dx, d/dy] of it, laid down by itself.
  const grads = new Float64Array(many * 6)
  const areas = new Float64Array(many)
  const lay = (t, x1, x2, y2, weight) => {
    const two = x1 * y2
    grads.set([-y2 / two, (x2 - x1) / two, y2 / two, -x2 / two, 0, x1 / two], t * 6)
    areas[t] = weight ?? two / 2 / whole
  }
  for (let t = 0; t < real; t++) if (solid[t]) lay(t, sides[t * 3], sides[t * 3 + 1], sides[t * 3 + 2])
  // A triangle of the air would be one of three like sides, as large as it is.
  const aired = () => {
    mended(air, uv)
    ids.set(air, real * 3)
    for (let t = real; t < many; t++) {
      const [i, j, k] = [ids[t * 3] * 2, ids[t * 3 + 1] * 2, ids[t * 3 + 2] * 2]
      const two = (uv[j] - uv[i]) * (uv[k + 1] - uv[i + 1]) - (uv[j + 1] - uv[i + 1]) * (uv[k] - uv[i])
      const side = Math.sqrt((two * 2) / Math.sqrt(3))
      lay(t, side, side / 2, (side * Math.sqrt(3)) / 2, AIR / (many - real))
    }
  }
  const inTwo = (of, t) => {
    let [a, b, c, d] = [0, 0, 0, 0]
    for (let k = 0; k < 3; k++) {
      const i = ids[t * 3 + k] * 2
      const [gx, gy] = [grads[t * 6 + k * 2], grads[t * 6 + k * 2 + 1]]
      a += of[i] * gx
      b += of[i] * gy
      c += of[i + 1] * gx
      d += of[i + 1] * gy
    }
    return [a, b, c, d]
  }
  const stretch = (of, end = many) => {
    let sum = 0
    for (let t = 0; t < end; t++) {
      if (!solid[t]) continue
      const [a, b, c, d] = inTwo(of, t)
      const turn = a * d - b * c
      if (!(turn > 0)) return Infinity
      sum += areas[t] * (a * a + b * b + c * c + d * d) * (1 + 1 / (turn * turn))
    }
    return sum
  }
  if (stretch(uv, real) === Infinity) return null
  const weights = new Float64Array(many * 3) // of each triangle, [xx, xy, yy]
  const size = uv.length
  let was = stretch(uv, real)
  for (let round = 0; round < rounds; round++) {
    aired()
    const now = stretch(uv)
    if (now === Infinity) break
    const right = new Float64Array(size)
    const middle = new Float64Array(size) // of the rows, by which the steps are measured
    for (let t = 0; t < many; t++) {
      if (!solid[t]) continue
      const [a, b, c, d] = inTwo(uv, t)
      // The two ways in which it is stretched most and least, and by how much.
      const [e, f, g, h] = [(a + d) / 2, (a - d) / 2, (c + b) / 2, (c - b) / 2]
      const [q, r] = [Math.hypot(e, h), Math.hypot(f, g)]
      const [one, two] = [q + r, Math.max(q - r, 1e-9)]
      const [p, s] = [Math.atan2(g, f), Math.atan2(h, e)]
      const turn = (s + p) / 2
      const [cu, su] = [Math.cos(turn), Math.sin(turn)]
      const by = (n) => (Math.abs(n - 1) < 1e-6 ? 4 : (n - 1 / (n * n * n)) / (n - 1)) * areas[t]
      const [w1, w2] = [by(one), by(two)]
      const [xx, xy, yy] = [cu * cu * w1 + su * su * w2, cu * su * (w1 - w2), su * su * w1 + cu * cu * w2]
      weights.set([xx, xy, yy], t * 3)
      // The turn that it has without its stretch.
      const [cr, sr] = [Math.cos(s), Math.sin(s)]
      const [ta, tb, tc, td] = [xx * cr + xy * sr, -xx * sr + xy * cr, xy * cr + yy * sr, -xy * sr + yy * cr]
      for (let k = 0; k < 3; k++) {
        const i = ids[t * 3 + k] * 2
        const [gx, gy] = [grads[t * 6 + k * 2], grads[t * 6 + k * 2 + 1]]
        right[i] += ta * gx + tb * gy
        right[i + 1] += tc * gx + td * gy
        const long = gx * gx + gy * gy
        middle[i] += xx * long
        middle[i + 1] += yy * long
      }
    }
    // In plain numbers, without a list for each triangle: this is where the time goes.
    const times = (of) => {
      const out = new Float64Array(size)
      for (let t = 0, n = 0, m = 0, w = 0; t < many; t++, n += 3, m += 6, w += 3) {
        if (!solid[t]) continue
        const i = ids[n] * 2
        const j = ids[n + 1] * 2
        const k = ids[n + 2] * 2
        const ix = grads[m]
        const iy = grads[m + 1]
        const jx = grads[m + 2]
        const jy = grads[m + 3]
        const kx = grads[m + 4]
        const ky = grads[m + 5]
        const a = of[i] * ix + of[j] * jx + of[k] * kx
        const b = of[i] * iy + of[j] * jy + of[k] * ky
        const c = of[i + 1] * ix + of[j + 1] * jx + of[k + 1] * kx
        const d = of[i + 1] * iy + of[j + 1] * jy + of[k + 1] * ky
        const xx = weights[w]
        const xy = weights[w + 1]
        const yy = weights[w + 2]
        const ta = xx * a + xy * c
        const tb = xx * b + xy * d
        const tc = xy * a + yy * c
        const td = xy * b + yy * d
        out[i] += ta * ix + tb * iy
        out[i + 1] += tc * ix + td * iy
        out[j] += ta * jx + tb * jy
        out[j + 1] += tc * jx + td * jy
        out[k] += ta * kx + tb * ky
        out[k + 1] += tc * kx + td * ky
      }
      return out
    }
    const to = solved(times, right, middle, uv)
    // As far that way as no triangle turns over, and no further than it gets better.
    const way = to.map((n, i) => n - uv[i])
    let part = Math.min(1, 0.8 * upTo({ ids, many, solid }, uv, way))
    let next
    let then = Infinity
    for (let n = 0; n < 12; n++, part /= 2) {
      next = uv.map((one, i) => one + way[i] * part)
      then = stretch(next)
      if (then < now) break
    }
    if (!(then < now)) break
    uv = next
    const is = stretch(uv, real)
    if (round > 4 && (was - is) / was < DONE) break
    was = is
  }
  let far = 0
  for (let t = 0; t < real; t++) {
    const [a, b, c, d] = inTwo(uv, t)
    const turn = a * d - b * c
    if (solid[t] && (a * a + b * b + c * c + d * d) * Math.max(1, 1 / (turn * turn)) > FAR * FAR) far += areas[t]
  }
  return far > LITTLE ? null : uv
}

// solved finds what times makes `right` of, from where it is now, by conjugate gradients.
function solved(times, right, own, start) {
  const x = Float64Array.from(start)
  const r = times(x).map((n, i) => right[i] - n)
  const z = r.map((n, i) => n / (own[i] || 1))
  let p = z.slice()
  let sum = r.reduce((s, n, i) => s + n * z[i], 0)
  const end = sum * 1e-8
  for (let n = 0; n < INNER && sum > end; n++) {
    const q = times(p)
    let long = 0
    for (let i = 0; i < p.length; i++) long += p[i] * q[i]
    const by = sum / long
    if (!Number.isFinite(by)) break
    let next = 0
    for (let i = 0; i < x.length; i++) {
      x[i] += by * p[i]
      r[i] -= by * q[i]
      z[i] = r[i] / (own[i] || 1)
      next += r[i] * z[i]
    }
    const more = next / sum
    for (let i = 0; i < x.length; i++) p[i] = z[i] + more * p[i]
    sum = next
  }
  return x
}

// upTo is how far all points can go their way until the first triangle is a line.
function upTo({ ids, many, solid }, uv, way) {
  let most = Infinity
  for (let t = 0; t < many; t++) {
    if (!solid[t]) continue
    const [i, j, k] = [ids[t * 3] * 2, ids[t * 3 + 1] * 2, ids[t * 3 + 2] * 2]
    const [ax, ay, bx, by] = [uv[j] - uv[i], uv[j + 1] - uv[i + 1], uv[k] - uv[i], uv[k + 1] - uv[i + 1]]
    const [cx, cy, dx, dy] = [way[j] - way[i], way[j + 1] - way[i + 1], way[k] - way[i], way[k + 1] - way[i + 1]]
    const [a, b, c] = [cx * dy - cy * dx, ax * dy - ay * dx + cx * by - cy * bx, ax * by - ay * bx]
    let root = Infinity
    if (Math.abs(a) < 1e-20) root = b < 0 ? -c / b : Infinity
    else {
      const d = b * b - 4 * a * c
      if (d >= 0) for (const one of [(-b - Math.sqrt(d)) / (2 * a), (-b + Math.sqrt(d)) / (2 * a)]) if (one > 0) root = Math.min(root, one)
    }
    most = Math.min(most, root)
  }
  return most
}
