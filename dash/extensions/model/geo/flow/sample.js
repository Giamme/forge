// sample.js: a coarse surface of even triangles for a dense one, which hangs together as that does, so that two sides of a
// thin wall never grow together. First the short edges of the dense one are drawn together, each time to that of its two
// ends that lies better in the planes that met there, so that edges and tips stay. Then, with the lines in it, long edges
// are cut, short ones drawn together and the triangles made even, and nothing on a line leaves it.
import { RAD } from '../vec.js'
import { back, faceOf, next } from './triangles.js'

const LOST = 0.12 // of the length of an edge: how far the surface may move where edges are drawn together
const LONG = 4 / 3 // of the length that is wanted: an edge longer than that is cut
const SHORT = 0.68 // and one shorter than that is drawn together
const TURNS = 40 // degrees by which a line turns where it has a corner
const HOLDS = 0.35 // how much of its look a triangle keeps at least while edges are drawn together

// coarser draws the edges of a surface together until they are about as long as `edge`. It works on the surface itself. holds are
// points that stay, as where two rims meet.
export function coarser(on, edge, holds = new Set()) {
  const { sums, sizes } = planesOf(on)
  const most = (edge * LOST) ** 2
  let mean = 0
  for (let e = 0; e < on.faces * 3; e += 7) mean += on.long(e)
  mean /= Math.ceil((on.faces * 3) / 7)
  let limit = Math.min(edge, Math.max(mean * 1.6, edge / 64))
  for (let pass = 0; pass < 24; pass++) {
    const gone = drawn(on, sums, sizes, limit, most, holds)
    if (limit < edge) limit = Math.min(edge, limit * 1.7)
    else if (gone < on.faces * 0.01) break
  }
  return on
}

// planesOf gives for each point the sum of the planes round it, as ten numbers (Garland and Heckbert), and their area.
function planesOf(on) {
  const sums = new Float64Array(on.count * 10)
  const sizes = new Float64Array(on.count)
  const n = [0, 0, 0]
  const { points: p, corners } = on
  const add = (i, much) => {
    const d = -(n[0] * p[i * 3] + n[1] * p[i * 3 + 1] + n[2] * p[i * 3 + 2])
    const o = i * 10
    sums[o] += n[0] * n[0] * much
    sums[o + 1] += n[0] * n[1] * much
    sums[o + 2] += n[0] * n[2] * much
    sums[o + 3] += n[0] * d * much
    sums[o + 4] += n[1] * n[1] * much
    sums[o + 5] += n[1] * n[2] * much
    sums[o + 6] += n[1] * d * much
    sums[o + 7] += n[2] * n[2] * much
    sums[o + 8] += n[2] * d * much
    sums[o + 9] += d * d * much
    sizes[i] += much
  }
  for (let f = 0; f < on.faces; f++) {
    const size = on.area(f, n)
    if (!(size > 0)) continue
    for (let k = 0; k < 3; k++) n[k] /= size
    for (let k = 0; k < 3; k++) add(corners[f * 3 + k], size / 6)
  }
  // A rim counts as a wall that stands on it.
  for (let e = 0; e < on.faces * 3; e++) {
    if (on.across[e] >= 0) continue
    const [a, b] = [corners[e] * 3, corners[next(e)] * 3]
    on.area(faceOf(e), n)
    const [x, y, z] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
    const wall = [y * n[2] - z * n[1], z * n[0] - x * n[2], x * n[1] - y * n[0]]
    const size = Math.hypot(...wall)
    if (!(size > 0)) continue
    for (let k = 0; k < 3; k++) n[k] = wall[k] / size
    const much = (x * x + y * y + z * z) / 2
    add(corners[e], much)
    add(corners[next(e)], much)
  }
  return { sums, sizes }
}

// off is how far a place is from the planes of a point in the mean, squared.
function off(q, sizes, i, p, j) {
  const o = i * 10
  const [x, y, z] = [p[j * 3], p[j * 3 + 1], p[j * 3 + 2]]
  const sum = q[o] * x * x + 2 * q[o + 1] * x * y + 2 * q[o + 2] * x * z + 2 * q[o + 3] * x + q[o + 4] * y * y + 2 * q[o + 5] * y * z + 2 * q[o + 6] * y + q[o + 7] * z * z + 2 * q[o + 8] * z + q[o + 9]
  return Math.max(0, sum) / (sizes[i] || 1)
}

// drawn draws edges shorter than a limit together where the surface stays, and says how many.
function drawn(on, sums, sizes, limit, most, holds) {
  const { corners, across, points } = on
  const short = (limit * 0.8) ** 2
  let gone = 0
  for (let e = 0; e < on.faces * 3; e++) {
    if (corners[e] < 0 || across[e] > e) continue
    const [a, b] = [corners[e], corners[next(e)]]
    const far = (points[a * 3] - points[b * 3]) ** 2 + (points[a * 3 + 1] - points[b * 3 + 1]) ** 2 + (points[a * 3 + 2] - points[b * 3 + 2]) ** 2
    if (far > short) continue
    const [ab, ba] = [off(sums, sizes, a, points, b), off(sums, sizes, b, points, a)]
    if (Math.min(ab, ba) > most || !on.canDraw(e)) continue
    // The one whose planes the other lies in goes. One at a rim stays before one within.
    const [ra, rb] = [on.isRim(a), on.isRim(b)]
    const first = ab <= ba
    for (const goes of first ? [a, b] : [b, a]) {
      const stays = goes === a ? b : a
      if (((goes === a ? ra : rb) && !(goes === a ? rb : ra)) || holds.has(goes)) continue
      if ((goes === a ? ab : ba) > most || !lies(on, goes, stays, limit * 1.7)) continue
      for (let k = 0; k < 10; k++) sums[stays * 10 + k] += sums[goes * 10 + k]
      sizes[stays] += sizes[goes]
      on.draw(e, goes === b)
      gone++
      break
    }
  }
  return gone
}

const WAS = [0, 0, 0]

// lies says whether the triangles round a point stay as they lie when it goes to another one, and no edge gets longer than `most`.
export function lies(on, i, to, most = Infinity) {
  const { points: p, corners } = on
  const [x, y, z] = [p[to * 3], p[to * 3 + 1], p[to * 3 + 2]]
  for (let k = 0, many = on.spokes(i); k < many; k++) {
    const e = on.round[k]
    const [b, c] = [corners[next(e)], corners[back(e)]]
    if (b === to || c === to) continue
    const [ux, uy, uz] = [p[b * 3] - x, p[b * 3 + 1] - y, p[b * 3 + 2] - z]
    const [vx, vy, vz] = [p[c * 3] - x, p[c * 3 + 1] - y, p[c * 3 + 2] - z]
    const [uu, vv] = [ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz]
    if (uu > most * most || vv > most * most) return false
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const size = Math.sqrt(nx * nx + ny * ny + nz * nz)
    if (size < 0.05 * Math.max(uu, vv) && size < 0.05 * ((ux - vx) ** 2 + (uy - vy) ** 2 + (uz - vz) ** 2)) return false
    const was = on.area(faceOf(e), WAS)
    if (WAS[0] * nx + WAS[1] * ny + WAS[2] * nz < HOLDS * size * was) return false
  }
  return true
}

// ---- even triangles, with lines that stay --------------------------------------------------------------------

// pinned gives for each point how many of the edges at it are on a line, and 9 where such a line has a corner, ends or meets
// another. One of the lines from the number `drawn` on is smooth, whatever its edges are like.
export function pinned(on, drawn = Infinity) {
  const out = new Uint8Array(on.count)
  const cos = Math.cos(TURNS * RAD)
  const ends = []
  for (let i = 0; i < on.count; i++) {
    if (on.at[i] < 0) continue
    ends.length = 0
    let which = 0
    let mixed = false
    const take = (e, j) => {
      const line = on.line[e]
      if (!line) return
      mixed ||= which > 0 && which !== line
      which = line
      ends.push(j)
    }
    const many = on.spokes(i)
    for (let k = 0; k < many; k++) take(on.round[k], on.corners[next(on.round[k])])
    if (on.isRim(i)) take(back(on.round[many - 1]), on.corners[back(on.round[many - 1])])
    out[i] = ends.length
    if (ends.length && (ends.length !== 2 || mixed || (which < drawn && bent(on.points, ends[0], i, ends[1], cos)))) out[i] = 9
  }
  return out
}

function bent(p, a, i, b, cos) {
  const [ux, uy, uz] = [p[i * 3] - p[a * 3], p[i * 3 + 1] - p[a * 3 + 1], p[i * 3 + 2] - p[a * 3 + 2]]
  const [vx, vy, vz] = [p[b * 3] - p[i * 3], p[b * 3 + 1] - p[i * 3 + 1], p[b * 3 + 2] - p[i * 3 + 2]]
  return ux * vx + uy * vy + uz * vz < cos * Math.sqrt((ux * ux + uy * uy + uz * uz) * (vx * vx + vy * vy + vz * vz))
}

// even makes the triangles of a surface as even as they get, with edges about as long as long(i) says at each point. put(i, x, y, z, far)
// lays a point that looks that way, and has gone so far, on what the surface is of again, and onto(which, p) is the place of a drawn line nearest to
// another; those have the numbers from `drawn` on.
export function even(on, long, put, { onto, drawn, rounds = 4 }) {
  for (let round = 0; round < rounds; round++) {
    cutLong(on, long)
    drawShort(on, long, drawn)
    for (let k = 0; k < 3 && flipped(on); k++);
    relaxed(on, put, onto, drawn)
  }
  for (let k = 0; k < 3 && flipped(on); k++);
  return on
}

// parted cuts each triangle that has two edges on lines, so that the corner between them has a point of its own to go to.
export function parted(on) {
  for (let e = 0; e < on.faces * 3; e++) {
    if (on.corners[e] < 0 || !on.line[e] || !on.line[back(e)] || on.line[next(e)]) continue
    on.split(next(e))
  }
  return on
}

const wanted = (on, long, e) => Math.min(long(on.corners[e]), long(on.corners[next(e)]))

function cutLong(on, long) {
  for (let pass = 0; pass < 12; pass++) {
    const list = []
    for (let e = 0; e < on.faces * 3; e++) {
      if (on.corners[e] < 0 || on.across[e] > e) continue
      const far = on.long(e)
      if (far > wanted(on, long, e) * LONG) list.push([far, e])
    }
    if (!list.length) return
    list.sort((a, b) => b[0] - a[0] || a[1] - b[1])
    // An edge that was cut since is looked at again in the next pass.
    for (const [far, e] of list) if (Math.abs(on.long(e) - far) <= far * 1e-12) on.split(e)
    for (let k = 0; k < 2 && flipped(on); k++);
  }
}

function drawShort(on, long, drawn) {
  for (let pass = 0; pass < 6; pass++) {
    const list = []
    const holds = pinned(on, drawn)
    for (let e = 0; e < on.faces * 3; e++) {
      if (on.corners[e] < 0 || on.across[e] > e) continue
      const far = on.long(e) / wanted(on, long, e)
      if (far < SHORT) list.push([far, e])
    }
    if (!list.length) return
    list.sort((a, b) => a[0] - b[0] || a[1] - b[1])
    let gone = 0
    const touched = new Set()
    for (const [, e] of list) {
      const [a, b] = [on.corners[e], on.corners[next(e)]]
      if (a < 0 || touched.has(a) || touched.has(b) || !(on.long(e) < wanted(on, long, e) * SHORT)) continue
      const goes = [a, b].find((i) => {
        const j = i === a ? b : a
        return holds[i] < 9 && (!holds[i] || on.line[e]) && holds[i] <= holds[j]
      })
      if (goes === undefined || !on.canDraw(e)) continue
      const stays = goes === a ? b : a
      if (!lies(on, goes, stays, wanted(on, long, e) * 1.6)) continue
      on.draw(e, goes === b)
      touched.add(stays)
      gone++
    }
    if (!gone) return
  }
}

// flipped turns the edges whose two triangles are more even the other way round, and says whether there were any.
export function flipped(on) {
  const [one, two, three, four] = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]
  const { points: p } = on
  let many = 0
  const normal = (a, b, c, out) => {
    const [ux, uy, uz] = [p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]]
    const [vx, vy, vz] = [p[c * 3] - p[a * 3], p[c * 3 + 1] - p[a * 3 + 1], p[c * 3 + 2] - p[a * 3 + 2]]
    out[0] = uy * vz - uz * vy
    out[1] = uz * vx - ux * vz
    out[2] = ux * vy - uy * vx
    return Math.sqrt(out[0] * out[0] + out[1] * out[1] + out[2] * out[2])
  }
  for (let e = 0; e < on.faces * 3; e++) {
    const other = on.across[e]
    if (on.corners[e] < 0 || other < e || on.line[e]) continue
    const [a, b, c, d] = [on.corners[e], on.corners[next(e)], on.corners[back(e)], on.corners[back(other)]]
    const wide = cot(p, a, c, b) + cot(p, b, d, a)
    if (wide > -1e-4) continue
    const [s1, s2] = [normal(a, b, c, one), normal(b, a, d, two)]
    const [s3, s4] = [normal(c, d, b, three), normal(d, c, a, four)]
    // Not over an edge of the form, and not so that a triangle turns over.
    const along = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
    if (along(one, two) < 0.7 * s1 * s2 || along(three, four) < 0.7 * s3 * s4 || along(one, three) < 0.3 * s1 * s3 || along(two, four) < 0.3 * s2 * s4) continue
    if (!on.canFlip(e)) continue
    on.flip(e)
    many++
  }
  return many > 0
}

function cot(p, a, b, c) {
  const [ux, uy, uz] = [p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]]
  const [vx, vy, vz] = [p[c * 3] - p[b * 3], p[c * 3 + 1] - p[b * 3 + 1], p[c * 3 + 2] - p[b * 3 + 2]]
  return (ux * vx + uy * vy + uz * vz) / Math.max(Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx), 1e-30)
}

// relaxed moves the points between those beside them, over the surface, and lays them on what it is of. One on a drawn line goes
// along that; those on a rim or a sharp edge stay.
function relaxed(on, put, onto, drawn) {
  const holds = pinned(on, drawn)
  const { points: p, corners } = on
  const n = [0, 0, 0]
  for (let i = 0; i < on.count; i++) {
    if (on.at[i] >= 0 && holds[i] === 2) along(on, i, onto, drawn)
    if (on.at[i] < 0 || holds[i]) continue
    let [x, y, z, all, nx, ny, nz] = [0, 0, 0, 0, 0, 0, 0]
    for (let k = 0, many = on.spokes(i); k < many; k++) {
      const f = faceOf(on.round[k]) * 3
      const size = on.area(faceOf(on.round[k]), n)
      nx += n[0]
      ny += n[1]
      nz += n[2]
      for (let c = f; c < f + 3; c++) {
        x += (p[corners[c] * 3] * size) / 3
        y += (p[corners[c] * 3 + 1] * size) / 3
        z += (p[corners[c] * 3 + 2] * size) / 3
      }
      all += size
    }
    const wide = nx * nx + ny * ny + nz * nz
    if (!(all > 0 && wide > 0)) continue
    const by = [x / all - p[i * 3], y / all - p[i * 3 + 1], z / all - p[i * 3 + 2]]
    const up = (by[0] * nx + by[1] * ny + by[2] * nz) / wide
    p[i * 3] += by[0] - up * nx
    p[i * 3 + 1] += by[1] - up * ny
    p[i * 3 + 2] += by[2] - up * nz
    put(i, nx, ny, nz, Math.hypot(by[0], by[1], by[2]))
  }
}

function along(on, i, onto, drawn) {
  const { points: p } = on
  const ends = []
  let which = 0
  const many = on.spokes(i)
  for (let k = 0; k < many; k++) if (on.line[on.round[k]]) ends.push(on.corners[next(on.round[k])]), (which = on.line[on.round[k]])
  if (which < drawn || ends.length !== 2) return
  const at = onto(which, [0, 1, 2].map((k) => p[i * 3 + k] / 2 + (p[ends[0] * 3 + k] + p[ends[1] * 3 + k]) / 4))
  if (at) for (let k = 0; k < 3; k++) p[i * 3 + k] = at[k]
}

// calmed gives the places of the points of a surface without what is smaller than some of its edges: bumps that a light mesh
// cannot have say nothing of where its edges go. What lies on a line stays on it.
export function calmed(on, rounds, drawn) {
  const holds = pinned(on, drawn)
  let now = on.points.slice(0, on.count * 3)
  for (let round = 0; round < rounds; round++) {
    // Once in, once out: so that a limb does not get thinner by it.
    for (const by of [0.6, -0.62]) {
      const to = now.slice()
      for (let i = 0; i < on.count; i++) {
        if (holds[i] && holds[i] !== 2) continue
        const many = on.spokes(i)
        const last = back(on.round[many - 1])
        let [x, y, z, all] = [0, 0, 0, 0]
        const take = (j) => {
          x += now[j * 3]
          y += now[j * 3 + 1]
          z += now[j * 3 + 2]
          all++
        }
        for (let k = 0; k < many; k++) if (!holds[i] || on.line[on.round[k]]) take(on.corners[next(on.round[k])])
        if (on.isRim(i) && (!holds[i] || on.line[last])) take(on.corners[last])
        if (!all) continue
        to[i * 3] += (x / all - now[i * 3]) * by
        to[i * 3 + 1] += (y / all - now[i * 3 + 1]) * by
        to[i * 3 + 2] += (z / all - now[i * 3 + 2]) * by
      }
      now = to
    }
  }
  return now
}
