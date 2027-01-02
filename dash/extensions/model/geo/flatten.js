// flatten.js: lays a piece of a body flat with its angles kept as far as that goes, as Lévy and others showed ("Least
// Squares Conformal Maps", 2002), and where that has some of it much larger than the rest, stiffened as Liu and others
// did ("A Local/Global Approach to Mesh Parameterization", 2008). A piece is one of charts.js; what comes of it is its
// uv, two numbers a point, as large as it is on the body.
const EVEN = 1.3 // how much larger a part of a piece may be than another before it is stiffened
const NEAR = 1e-4 // of what was wrong at the beginning: what is less wrong is right

// sidesOf are the triangles of a piece laid down each by itself: x of the second corner, x and y of the third.
export function sidesOf({ shell, list }) {
  const { points, tris } = shell
  const out = new Float64Array(list.length * 3)
  list.forEach((t, i) => {
    const [a, b, c] = [tris[t * 3] * 3, tris[t * 3 + 1] * 3, tris[t * 3 + 2] * 3]
    const [ux, uy, uz] = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2]]
    const [vx, vy, vz] = [points[c] - points[a], points[c + 1] - points[a + 1], points[c + 2] - points[a + 2]]
    const long = Math.sqrt(ux * ux + uy * uy + uz * uz)
    if (!(long > 0)) return
    const x = (ux * vx + uy * vy + uz * vz) / long
    out[i * 3] = long
    out[i * 3 + 1] = x
    out[i * 3 + 2] = Math.sqrt(Math.max(0, vx * vx + vy * vy + vz * vz - x * x))
  })
  return out
}

// flat lays a piece down that looks one way: seen from there first, then with its angles mended. start is where its points
// lie to begin with instead. It answers whether it lies well: no triangle turned over, and none on another. With force it
// lies in any case.
export function flat(piece, normal, force = false, start = null) {
  const sides = sidesOf(piece)
  const seen = start ?? seenFrom(piece, normal)
  piece.uv = conformal(piece, sides, seen)
  stiffened(piece, sides)
  if (lies(piece, sides)) return true
  if (start) return false
  piece.uv = scaled(piece, sides, seen)
  return lies(piece, sides) || force
}

// rolledOut lays any piece with a rim down: triangle by triangle first.
export function rolledOut(piece) {
  if (!piece.rims.length) return false
  const sides = sidesOf(piece)
  piece.uv = conformal(piece, sides, unrolled(piece, sides))
  stiffened(piece, sides)
  return lies(piece, sides)
}

// seenFrom are the points of a piece as one sees them from where it looks, with up as far up as that goes.
function seenFrom({ shell, from, count }, [x, y, z]) {
  const flatly = Math.hypot(x, z)
  const right = flatly > 0.05 ? [z / flatly, 0, -x / flatly] : [1, 0, 0]
  const up = [y * right[2] - z * right[1], z * right[0] - x * right[2], x * right[1] - y * right[0]]
  const long = Math.hypot(...up) || 1
  const uv = new Float64Array(count * 2)
  for (let i = 0; i < count; i++) {
    const p = from[i] * 3
    const at = [shell.points[p], shell.points[p + 1], shell.points[p + 2]]
    uv[i * 2] = at[0] * right[0] + at[1] * right[1] + at[2] * right[2]
    uv[i * 2 + 1] = (at[0] * up[0] + at[1] * up[1] + at[2] * up[2]) / long
  }
  return uv
}

// unrolled lays one triangle against the other over the edge that they share, from the first one on.
function unrolled({ shell, list, ids, count }, sides) {
  const places = new Map(list.map((t, i) => [t, i]))
  const uv = new Float64Array(count * 2)
  const there = new Uint8Array(count)
  const seen = new Uint8Array(list.length)
  for (let first = 0; first < list.length; first++) {
    if (seen[first]) continue
    seen[first] = 1
    const own = [ids[first * 3], ids[first * 3 + 1], ids[first * 3 + 2]]
    if (!own.some((p) => there[p])) {
      uv.set([sides[first * 3], 0], own[1] * 2)
      uv.set([sides[first * 3 + 1], sides[first * 3 + 2]], own[2] * 2)
      for (const p of own) there[p] = 1
    }
    const queue = [first]
    for (const i of queue) {
      for (let k = 0; k < 3; k++) {
        const h = list[i] * 3 + k
        const j = shell.cut[h] || shell.twins[h] < 0 ? undefined : places.get(Math.floor(shell.twins[h] / 3))
        if (j === undefined || seen[j]) continue
        seen[j] = 1
        queue.push(j)
        // The corner across from the shared edge, by where it is to that edge in its own triangle.
        const m = shell.twins[h] % 3
        const [a, b, c] = [ids[j * 3 + m], ids[j * 3 + ((m + 1) % 3)], ids[j * 3 + ((m + 2) % 3)]]
        if (there[c]) continue
        const own2 = [[0, 0], [sides[j * 3], 0], [sides[j * 3 + 1], sides[j * 3 + 2]]]
        const [pa, pb, pc] = [own2[m], own2[(m + 1) % 3], own2[(m + 2) % 3]]
        const [ex, ey, fx, fy] = [pb[0] - pa[0], pb[1] - pa[1], pc[0] - pa[0], pc[1] - pa[1]]
        const long = ex * ex + ey * ey || 1
        const [s, t] = [(fx * ex + fy * ey) / long, (ex * fy - ey * fx) / long]
        const [ux, uy] = [uv[b * 2] - uv[a * 2], uv[b * 2 + 1] - uv[a * 2 + 1]]
        uv[c * 2] = uv[a * 2] + ux * s - uy * t
        uv[c * 2 + 1] = uv[a * 2 + 1] + uy * s + ux * t
        there[c] = 1
      }
    }
  }
  return uv
}

// conformal finds the places of the points for which the angles are kept best, two points far apart staying where they
// are: by conjugate gradients, from where they are at first.
function conformal(piece, sides, start) {
  const { ids, list, count } = piece
  const m = list.length
  if (count < 4) return scaled(piece, sides, start)
  // For each corner of a triangle its part in what is wrong with it: a complex number.
  const w = new Float64Array(m * 6)
  const weights = new Float64Array(count)
  for (let i = 0; i < m; i++) {
    const [x1, x2, y2] = [sides[i * 3], sides[i * 3 + 1], sides[i * 3 + 2]]
    const twice = x1 * y2
    if (!(twice > 1e-30)) continue
    const k = 1 / Math.sqrt(twice)
    w[i * 6] = (x2 - x1) * k
    w[i * 6 + 1] = y2 * k
    w[i * 6 + 2] = -x2 * k
    w[i * 6 + 3] = -y2 * k
    w[i * 6 + 4] = x1 * k
    for (let j = 0; j < 3; j++) weights[ids[i * 3 + j]] += w[i * 6 + j * 2] ** 2 + w[i * 6 + j * 2 + 1] ** 2
  }
  const z = scaled(piece, sides, start)
  const pins = farthest(z)
  const free = new Float64Array(count)
  for (let i = 0; i < count; i++) free[i] = weights[i] > 0 && !pins.includes(i) ? 1 / weights[i] : 0
  const wrong = (from, to) => {
    for (let i = 0; i < m; i++) {
      let re = 0
      let im = 0
      for (let j = i * 3; j < i * 3 + 3; j++) {
        const p = ids[j] * 2
        const a = w[j * 2]
        const b = w[j * 2 + 1]
        re += a * from[p] - b * from[p + 1]
        im += a * from[p + 1] + b * from[p]
      }
      to[i * 2] = re
      to[i * 2 + 1] = im
    }
  }
  const back = (from, to) => {
    to.fill(0)
    for (let i = 0; i < m; i++) {
      const re = from[i * 2]
      const im = from[i * 2 + 1]
      for (let j = i * 3; j < i * 3 + 3; j++) {
        const p = ids[j] * 2
        const a = w[j * 2]
        const b = w[j * 2 + 1]
        to[p] += a * re + b * im
        to[p + 1] += a * im - b * re
      }
    }
  }
  const r = new Float64Array(m * 2)
  const s = new Float64Array(count * 2)
  const p = new Float64Array(count * 2)
  const q = new Float64Array(m * 2)
  wrong(z, r)
  for (let i = 0; i < r.length; i++) r[i] = -r[i]
  back(r, s)
  let gamma = 0
  for (let i = 0; i < s.length; i++) {
    p[i] = s[i] * free[i >> 1]
    gamma += s[i] * p[i]
  }
  const enough = gamma * NEAR * NEAR
  const most = Math.min(count * 2, Math.max(100, Math.round(4_000_000 / m)), 1200)
  for (let round = 0; round < most && gamma > enough && gamma > 1e-28; round++) {
    wrong(p, q)
    let sum = 0
    for (let i = 0; i < q.length; i++) sum += q[i] * q[i]
    if (!(sum > 0)) break
    const step = gamma / sum
    for (let i = 0; i < z.length; i++) z[i] += step * p[i]
    for (let i = 0; i < r.length; i++) r[i] -= step * q[i]
    back(r, s)
    let next = 0
    for (let i = 0; i < s.length; i++) next += s[i] * s[i] * free[i >> 1]
    const more = next / gamma
    for (let i = 0; i < p.length; i++) p[i] = s[i] * free[i >> 1] + more * p[i]
    gamma = next
  }
  return scaled(piece, sides, z)
}

// farthest are two points that are about as far apart as any.
function farthest(uv) {
  const from = (a) => {
    let [best, most] = [a, -1]
    for (let i = 0; i < uv.length / 2; i++) {
      const d = (uv[i * 2] - uv[a * 2]) ** 2 + (uv[i * 2 + 1] - uv[a * 2 + 1]) ** 2
      if (d > most) [best, most] = [i, d]
    }
    return best
  }
  const one = from(0)
  return [one, from(one)]
}

// scaled has a piece take as much room as it has on the body.
function scaled({ ids, list }, sides, uv) {
  let [flatly, own] = [0, 0]
  for (let i = 0; i < list.length; i++) {
    own += sides[i * 3] * sides[i * 3 + 2]
    flatly += Math.abs(turnOf(ids, uv, i))
  }
  const k = flatly > 1e-30 && own > 0 ? Math.sqrt(own / flatly) : 1
  return uv.map((n) => n * k)
}

const turnOf = (ids, uv, i) => {
  const [a, b, c] = [ids[i * 3] * 2, ids[i * 3 + 1] * 2, ids[i * 3 + 2] * 2]
  return (uv[b] - uv[a]) * (uv[c + 1] - uv[a + 1]) - (uv[b + 1] - uv[a + 1]) * (uv[c] - uv[a])
}

// widths are how much a triangle is stretched the way it is most, and the way it is least.
function widths(ids, sides, uv, i) {
  const [x1, x2, y2] = [sides[i * 3], sides[i * 3 + 1], sides[i * 3 + 2]]
  const [a, b, c] = [ids[i * 3] * 2, ids[i * 3 + 1] * 2, ids[i * 3 + 2] * 2]
  const [m, n] = [(uv[b] - uv[a]) / x1, (uv[b + 1] - uv[a + 1]) / x1]
  const [p, q] = [(uv[c] - uv[a] - m * x2) / y2, (uv[c + 1] - uv[a + 1] - n * x2) / y2]
  const [e, f, g, h] = [(m + q) / 2, (m - q) / 2, (n + p) / 2, (n - p) / 2]
  const [one, two] = [Math.hypot(e, h), Math.hypot(f, g)]
  return [one + two, Math.abs(one - two)]
}

// stretchIn is how well a piece lies: { mean, large, small }: how much its triangles are stretched or pressed together in
// the mean, 1 being not at all, and how large they are against what they were where they are largest and smallest, but
// for the hundredth that is worst.
export function stretchIn(piece, sides = sidesOf(piece)) {
  const { ids, list, uv } = piece
  let [sum, whole] = [0, 0]
  const sizes = []
  for (let i = 0; i < list.length; i++) {
    const area = sides[i * 3] * sides[i * 3 + 2]
    if (!(area > 1e-24)) continue
    const [most, least] = widths(ids, sides, uv, i)
    sum += Math.min(100, Math.max(most, 1 / Math.max(least, 1e-9))) * area
    whole += area
    sizes.push([Math.sqrt(most * least), area])
  }
  if (!whole) return { mean: 1, large: 1, small: 1 }
  sizes.sort((a, b) => a[0] - b[0])
  const at = (part) => {
    let left = whole * part
    for (const [size, area] of sizes) if ((left -= area) <= 0) return size
    return sizes.at(-1)[0]
  }
  return { mean: sum / whole, small: at(0.01), large: at(0.99) }
}

// stiffened has each triangle keep its form and its size as far as its neighbours let it, where a part of a piece came
// out much larger than another.
function stiffened(piece, sides) {
  const { ids, list, count, uv } = piece
  const { large, small } = stretchIn(piece, sides)
  if (large < small * EVEN || count < 4) return
  const m = list.length
  // How much the edge across from each corner holds: the cotangent of its angle, never less than a little.
  const hold = new Float64Array(m * 3)
  const weights = new Float64Array(count)
  for (let i = 0; i < m; i++) {
    const [x1, x2, y2] = [sides[i * 3], sides[i * 3 + 1], sides[i * 3 + 2]]
    const twice = x1 * y2
    if (!(twice > 1e-30)) continue
    const cot = [(x1 * x2) / twice, (x1 * x1 - x1 * x2) / twice, (x2 * x2 - x1 * x2 + y2 * y2) / twice]
    for (let k = 0; k < 3; k++) {
      hold[i * 3 + k] = Math.min(50, Math.max(0.02, cot[k])) / 2
      weights[ids[i * 3 + ((k + 1) % 3)]] += hold[i * 3 + k]
      weights[ids[i * 3 + ((k + 2) % 3)]] += hold[i * 3 + k]
    }
  }
  const best = uv.slice()
  const [b, r, p, q] = Array.from({ length: 4 }, () => new Float64Array(count * 2))
  const over = (from, to) => {
    to.fill(0)
    for (let i = 0; i < m * 3; i += 3) {
      const a = ids[i] * 2
      const b = ids[i + 1] * 2
      const c = ids[i + 2] * 2
      const ha = hold[i]
      const hb = hold[i + 1]
      const hc = hold[i + 2]
      for (let k = 0; k < 2; k++) {
        const one = (from[b + k] - from[c + k]) * ha
        const two = (from[c + k] - from[a + k]) * hb
        const three = (from[a + k] - from[b + k]) * hc
        to[a + k] += three - two
        to[b + k] += one - three
        to[c + k] += two - one
      }
    }
  }
  const rounds = Math.min(8, Math.max(2, Math.round(60_000 / m)))
  const own = new Float64Array(6) // where the corners of a triangle are in its own place: the first at 0, the second to the right of it
  for (let round = 0; round < rounds; round++) {
    b.fill(0)
    for (let i = 0; i < m; i++) {
      own[2] = sides[i * 3]
      own[4] = sides[i * 3 + 1]
      own[5] = sides[i * 3 + 2]
      // The turn that brings the triangle nearest to where it lies now.
      let c = 0
      let s = 0
      for (let k = 0; k < 3; k++) {
        const one = (k + 1) % 3
        const two = (k + 2) % 3
        const ex = own[one * 2] - own[two * 2]
        const ey = own[one * 2 + 1] - own[two * 2 + 1]
        const fx = uv[ids[i * 3 + one] * 2] - uv[ids[i * 3 + two] * 2]
        const fy = uv[ids[i * 3 + one] * 2 + 1] - uv[ids[i * 3 + two] * 2 + 1]
        c += (ex * fx + ey * fy) * hold[i * 3 + k]
        s += (ex * fy - ey * fx) * hold[i * 3 + k]
      }
      const long = Math.hypot(c, s) || 1
      c /= long
      s /= long
      for (let k = 0; k < 3; k++) {
        const one = (k + 1) % 3
        const two = (k + 2) % 3
        const h = hold[i * 3 + k]
        const ex = own[one * 2] - own[two * 2]
        const ey = own[one * 2 + 1] - own[two * 2 + 1]
        const x = (ex * c - ey * s) * h
        const y = (ex * s + ey * c) * h
        const to = ids[i * 3 + one] * 2
        const from = ids[i * 3 + two] * 2
        b[to] += x
        b[to + 1] += y
        b[from] -= x
        b[from + 1] -= y
      }
    }
    over(uv, q)
    let gamma = 0
    for (let i = 0; i < r.length; i++) {
      r[i] = b[i] - q[i]
      p[i] = weights[i >> 1] > 0 ? r[i] / weights[i >> 1] : 0
      gamma += r[i] * p[i]
    }
    const enough = gamma * 1e-5
    for (let step = 0; step < 24 && gamma > enough && gamma > 1e-28; step++) {
      over(p, q)
      let sum = 0
      for (let i = 0; i < p.length; i++) sum += p[i] * q[i]
      if (!(sum > 0)) break
      const by = gamma / sum
      let next = 0
      for (let i = 0; i < p.length; i++) {
        uv[i] += by * p[i]
        r[i] -= by * q[i]
        if (weights[i >> 1] > 0) next += (r[i] * r[i]) / weights[i >> 1]
      }
      for (let i = 0; i < p.length; i++) p[i] = (weights[i >> 1] > 0 ? r[i] / weights[i >> 1] : 0) + (next / gamma) * p[i]
      gamma = next
    }
  }
  if (!lies(piece, sides)) piece.uv = best
}

// lies says whether no triangle of a piece is turned over, and its rim does not cross itself.
function lies(piece, sides) {
  const { ids, list, uv } = piece
  for (let i = 0; i < list.length; i++) {
    const own = sides[i * 3] * sides[i * 3 + 2]
    if (own > 1e-24 && !(turnOf(ids, uv, i) > own * 1e-4)) return false
  }
  return !crosses(piece.rims, uv)
}

// crosses says whether some lines cross one another, those apart that share an end.
export function crosses(rims, uv) {
  const count = rims.length / 2
  if (count < 4) return false
  let long = 0
  const low = [Infinity, Infinity]
  for (let i = 0; i < count; i++) {
    const [a, b] = [rims[i * 2] * 2, rims[i * 2 + 1] * 2]
    long += Math.hypot(uv[a] - uv[b], uv[a + 1] - uv[b + 1])
    low[0] = Math.min(low[0], uv[a], uv[b])
    low[1] = Math.min(low[1], uv[a + 1], uv[b + 1])
  }
  const cell = Math.max((long / count) * 1.5, 1e-12)
  const cells = new Map()
  const side = (ax, ay, bx, by, px, py) => (bx - ax) * (py - ay) - (by - ay) * (px - ax)
  for (let i = 0; i < count; i++) {
    const [a, b] = [rims[i * 2] * 2, rims[i * 2 + 1] * 2]
    const [ax, ay, bx, by] = [uv[a], uv[a + 1], uv[b], uv[b + 1]]
    const [x0, x1] = [Math.min(ax, bx), Math.max(ax, bx)].map((n) => Math.floor((n - low[0]) / cell))
    const [y0, y1] = [Math.min(ay, by), Math.max(ay, by)].map((n) => Math.floor((n - low[1]) / cell))
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const key = x * 1e6 + y
        const there = cells.get(key)
        if (!there) {
          cells.set(key, [i])
          continue
        }
        for (const j of there) {
          const [c, d] = [rims[j * 2] * 2, rims[j * 2 + 1] * 2]
          if (c === a || c === b || d === a || d === b) continue
          const [cx, cy, dx, dy] = [uv[c], uv[c + 1], uv[d], uv[d + 1]]
          const [s1, s2] = [side(ax, ay, bx, by, cx, cy), side(ax, ay, bx, by, dx, dy)]
          if (s1 * s2 >= 0) continue
          if (side(cx, cy, dx, dy, ax, ay) * side(cx, cy, dx, dy, bx, by) < 0) return true
        }
        there.push(i)
      }
    }
  }
  return false
}
