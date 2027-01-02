// large.js: the large form of a surface: what is left of it when all that is smaller than some size is smoothed out. A brush
// with `keep` works on that and has the rest ride on top (riding.js), and a stamp lies on it, not on the pores beneath.
//
//   const large = largeOf(state, 0.02)        { at, looks }: where each point of a Surface lies on it, and where it looks there,
//                                             three numbers a point
//   largeOf(state, 0.02, list)                the same for some points alone, that hang together: at and looks are told in the
//                                             order of the list
//
// It comes from the body alone, and from nothing that somebody has kept: so a hand and the file find the same one.
//
// A surface that cools for a while loses what is small (`faired` in brush.js), but a fine mesh needs hundreds of rounds for a
// wide size. Here points that lie together become one, and those again, until a few of them lie within the size; what is
// smooth there is spread over all of them on the way back, which needs a handful of rounds, however fine the mesh is.
//
// A leg that is thinner than the size is not a detail of anything, nor is the rim of a plate: smoothed like that they would be a needle and
// a blade, and what rides on those is torn when they turn. So where hardly anything of the surface is left, or where it looks to all sides
// about one place, the form is that of half the size, or of half of that: what a brush keeps is never much wider than the part that it is on.
import { between2 } from './vec.js'

const WIDE = 0.12 // of the size: with edges as long as that nothing more is put together,
const FIRST = .45 // but once it is, where they are no longer than that to begin with
const CLOSE = 0.25 // of WIDE: those that lie that near to one another go together before all others. Else the points of a strip that is
// much narrower than it is long would be told apart by where they lie along it, and not by the side that they are on
const SOME = 1e-3 // of all points: fewer than that are left to go with the others
const LEAST = WIDE / 2 // of the size: two that are nearer than that count as if they were so far apart, and the heat of none has no end
const FEW = 48 // points that are too few to put together
const HOT = 2 / WIDE ** 2 // the heat of a point with edges as long as WIDE. Where one is hotter, those that lie so near are put together
// however far apart the rest are: or a handful of tiny faces takes the whole body through hundreds of rounds
const SPREAD = 8 // rounds that spread what is smooth over the points that it was found for
const MOST = 16 // levels
const FLAT = 1e-3 // of how far those beside a point lie from it: less than that across the line that they lie in is nothing
const LITTLE = 0.1 // of what it would count is the least that one beside a point does
const HALVES = 5 // times that the size is halved for what is thin
const [GONE, THERE] = [0.2, 0.45] // of its area is left where a form is none of a part any more, and where it is one
const [THIN, THICK] = [0.5, 0.7] // of that looks one way where a part is too thin for a form of this size, as at the rim of a plate, and where
// it is not, as at the edge of a box
const BIT = 0.02 // of a part that goes by another size is as good as nothing
const TRACE = 1e-3 // of it is not worth to be looked at
const WITHIN = 2.5 // sizes about a place from which something of it is still felt there
const NEARLY = 0.6 // of all points is a part that is not worth to be taken alone
const ABOUT = 6 // rounds in which the area is told about a place, on the last level

export function largeOf(state, size, list = null) {
  const { at, levels } = smoothed(state, size, list)
  return { at, looks: list ? looksOf(state, at, list) : thicker(state, size, at, levels) }
}

// thicker has the form of what is thinner than the size be that of a finer one, bit by bit, and says where it looks.
function thicker(state, size, at, levels) {
  let { left, looks } = aboutOf(state, at, levels) // left is how much of a point goes by the finer sizes
  for (let n = 1; n <= HALVES && left; n++) {
    // What is thin is mostly a small part, and the finer form is found for that alone, with what lies about it.
    const list = partOf(state, left, (size / 2 ** n) * WITHIN)
    const finer = smoothed(state, size / 2 ** n, list)
    const about = aboutOf(state, finer.at, finer.levels, list)
    const more = about.left && new Float64Array(state.count)
    for (let l = 0; l < (list?.length ?? state.count); l++) {
      const i = list ? list[l] : l
      if (more) more[i] = about.left[l] * left[i]
      for (let k = 0; k < 3; k++) {
        at[i * 3 + k] += (finer.at[l * 3 + k] - at[i * 3 + k]) * left[i]
        looks[i * 3 + k] += (about.looks[l * 3 + k] - looks[i * 3 + k]) * left[i]
      }
    }
    left = more?.some((one) => one > BIT) ? more : null
  }
  for (let o = 0; o < looks.length; o += 3) {
    const long = Math.hypot(looks[o], looks[o + 1], looks[o + 2])
    for (let k = o; k < o + 3; k++) looks[k] = long > 1e-9 ? looks[k] / long : state.normals[k]
  }
  return looks
}

// partOf has the points that something is left of, and all that lie so far about them, along the surface: null where that is nearly all.
function partOf(state, left, far) {
  const { count, corners, head, next, ground } = state
  const off = new Float64Array(count).fill(Infinity)
  const line = []
  for (let i = 0; i < count; i++) if (left[i] > TRACE) line.push(i), (off[i] = 0)
  const go = (i, j) => {
    const long = off[i] + Math.sqrt(between2(ground, i, j))
    if (long >= Math.min(far, off[j])) return
    off[j] = long
    line.push(j)
  }
  for (let n = 0; n < line.length; n++) {
    for (let c = head[line[n]]; c >= 0; c = next[c]) {
      go(line[n], corners[state.after(c)])
      go(line[n], corners[state.before(c)])
    }
  }
  const list = []
  for (let i = 0; i < count; i++) if (off[i] < Infinity) list.push(i)
  return list.length > count * NEARLY ? null : list
}

// aboutOf says two things of a form, or of those of its points in list. looks is where it looks at each point: told by all that lies about that, or a fold in it would have
// what rides there stand on its head. left is how much of each point is on a part that the form has lost, or that is too thin for it,
// 0 to 1: null where that is nothing anywhere.
function aboutOf(state, at, levels, list = null) {
  const { faces, first, sides, corners, ground } = state
  const count = list?.length ?? state.count
  const slot = list ? slots(state) : null
  if (list) for (let l = 0; l < count; l++) slot[list[l]] = l
  // Its area as it was and as it is now, and the three ways that it looks, as far as it is large, on each level.
  let all = [0, 0, 0, 0, 0].map(() => new Float64Array(count))
  const [old, own, x1, y1, z1] = all
  const add = (i, was, now) => {
    old[i] += was
    own[i] += now
    x1[i] += WAY[0]
    y1[i] += WAY[1]
    z1[i] += WAY[2]
  }
  for (let f = 0; f < faces; f++) {
    const o = first[f]
    for (let n = 1; n < sides[f] - 1; n++) {
      let [a, b, c] = [corners[o], corners[o + n], corners[o + n + 1]]
      if (list && (slot[a] < 0 || slot[b] < 0 || slot[c] < 0)) continue
      const was = areaOf(ground, a, b, c)
      if (list) [a, b, c] = [slot[a], slot[b], slot[c]]
      const now = areaOf(at, a, b, c)
      add(a, was, now)
      add(b, was, now)
      add(c, was, now)
    }
  }
  if (list) for (let l = 0; l < count; l++) slot[list[l]] = -1
  const ways = []
  for (const { owner, count: many } of levels) {
    if (owner) all = all.map((list) => summed(list, owner, many))
    const way = new Float64Array(many * 3)
    for (let i = 0; i < many; i++) for (let k = 0; k < 3; k++) way[i * 3 + k] = all[1][i] > 0 ? all[2 + k][i] / all[1][i] : 0
    ways.push(way)
  }
  let looks = ways.at(-1)
  for (let l = levels.length - 2; l >= 0; l--) looks = spread({ ...levels[l], at: ways[l] }, looks, levels[l + 1].owner)
  const last = levels.at(-1)
  for (let round = 0; round < ABOUT; round++) all = all.map((list) => shared(last, list))
  const [was, now, x, y, z] = all
  let left = was.map((n, i) => 1 - between(GONE, THERE, n > 0 ? now[i] / n : 1) * between(THIN, THICK, now[i] > 0 ? Math.hypot(x[i], y[i], z[i]) / now[i] : 1))
  if (!left.some((n) => n > BIT)) return { looks, left: null }
  // Back to the points, and evened out on the way: what goes by another size beside what does not has to go over into it.
  for (let l = levels.length - 1; l >= 0; l--) {
    for (let round = 0; round < SPREAD / 2; round++) left = evened(levels[l], left)
    if (l) left = Float64Array.from(levels[l].owner, (o) => left[o])
  }
  return { looks, left }
}

// between goes from 0 at low to 1 at high, softly.
function between(low, high, n) {
  const t = Math.min(1, Math.max(0, (n - low) / (high - low)))
  return t * t * (3 - 2 * t)
}

// areaOf is how large a triangle is, twice, and WAY is as long as that and looks where it does.
const WAY = new Float64Array(3)
function areaOf(at, a, b, c) {
  const [i, j, k] = [a * 3, b * 3, c * 3]
  const [ux, uy, uz] = [at[j] - at[i], at[j + 1] - at[i + 1], at[j + 2] - at[i + 2]]
  const [vx, vy, vz] = [at[k] - at[i], at[k + 1] - at[i + 1], at[k + 2] - at[i + 2]]
  WAY[0] = uy * vz - uz * vy
  WAY[1] = uz * vx - ux * vz
  WAY[2] = ux * vy - uy * vx
  return Math.hypot(WAY[0], WAY[1], WAY[2])
}

function summed(list, owner, many) {
  const out = new Float64Array(many)
  for (let i = 0; i < owner.length; i++) out[owner[i]] += list[i]
  return out
}

// shared has each point of a level give half of what it has to those beside it, and evened has it be half what they are in the mean.
function shared({ count, start, near, weight }, list) {
  const out = new Float64Array(count)
  for (let i = 0; i < count; i++) {
    let all = 0
    for (let e = start[i]; e < start[i + 1]; e++) all += weight[e]
    out[i] += all ? list[i] / 2 : list[i]
    for (let e = start[i]; e < start[i + 1]; e++) out[near[e]] += ((weight[e]) / all) * (list[i] / 2)
  }
  return out
}

function evened({ count, start, near, weight }, list) {
  const out = new Float64Array(count)
  for (let i = 0; i < count; i++) {
    let [sum, all] = [0, 0]
    for (let e = start[i]; e < start[i + 1]; e++) {
      const w = weight[e]
      sum += list[near[e]] * w
      all += w
    }
    out[i] = all ? (list[i] + sum / all) / 2 : list[i]
  }
  return out
}

function smoothed(state, size, list = null) {
  const levels = [finest(state, size, list)]
  while (levels.length < MOST) {
    const next = coarser(levels.at(-1), size)
    if (!next) break
    levels.push(next)
  }
  for (const level of levels) {
    steadied(level)
    warmed(level, size)
  }
  const last = levels.at(-1)
  // What a second cooling takes away again is what the first one shrank: that is given back.
  const once = cooled(last, last.at)
  const twice = cooled(last, once)
  let at = once.map((n, i) => n * 2 - twice[i])
  for (let l = levels.length - 2; l >= 0; l--) at = spread(levels[l], at, levels[l + 1].owner)
  return { at, levels }
}

// ---- levels: { count, at, ways, mass, start, near, weight, heat, owner }: near are the points beside each, weight how much each of them
// counts, ways where the surface looks there, as far as it is large, mass how many points became one (null: it is one), and owner is
// where in this level each point of the one before it went.
//
// What counts is how long the line is that two share, against how far apart they are, as it is for heat in a sheet, and then as much
// less on one side that a point is drawn to neither (`steadied`). So what is flat stays where it is, however much finer its mesh is on
// one side than on the other, and nothing slides over anything.

function finest(state, size, list) {
  const { corners, sides, owner, head, next, rim, ground: points } = state
  const count = list ? list.length : state.count
  const slot = list ? slots(state) : null
  if (list) for (let l = 0; l < count; l++) slot[list[l]] = l
  const start = new Int32Array(count + 1)
  let near = new Int32Array(count * 7)
  let weight = new Float32Array(count * 7)
  let many = 0
  const at = new Float64Array(count * 3)
  const ways = new Float64Array(count * 3)
  // share is how much of its face goes by a corner. WAY looks where that does.
  const share = (c) => (areaOf(points, corners[c], corners[state.after(c)], corners[state.before(c)]) * (sides[owner[c]] - 2)) / sides[owner[c]]
  for (let l = 0; l < count; l++) {
    const i = list ? list[l] : l
    for (let k = 0; k < 3; k++) at[l * 3 + k] = points[i * 3 + k]
    const take = (j, line) => {
      const m = list ? slot[j] : j
      if (m < 0) return
      if (many === near.length) [near, weight] = [longer(near, many * 2), longer(weight, many * 2)]
      const far = Math.sqrt(between2(points, i, j))
      weight[many] = far > 0 ? line / far / Math.max(far, size * LEAST) : 0
      near[many++] = m
    }
    for (let c = head[i]; c >= 0; c = next[c]) {
      const j = corners[state.after(c)]
      const own = share(c)
      for (let k = 0; k < 3; k++) ways[l * 3 + k] += WAY[k]
      if (!rim[i]) {
        const other = state.edgeAt(j, i)
        take(j, own + (other < 0 ? 0 : share(other)))
      } else {
        // The rim of an open body goes along itself.
        if (rim[j] && state.edgeAt(j, i) < 0) take(j, own)
        const b = corners[state.before(c)]
        if (rim[b] && state.edgeAt(i, b) < 0) take(b, own)
      }
    }
    start[l + 1] = many
  }
  if (list) for (let l = 0; l < count; l++) slot[list[l]] = -1
  return warmed({ count, at, ways, mass: null, start, near, weight }, size)
}

// slots are places for a number of each point, all -1 while nobody has any use for them.
export const slots = (state) => (state.slot = state.slot?.length >= state.gone.length ? state.slot : new Int32Array(state.gone.length).fill(-1))

const longer = (list, size) => {
  const out = new list.constructor(size)
  out.set(list)
  return out
}

// warmed says of each point how much heat goes through it: what is small against the size has much of it.
function warmed(level, size) {
  const { count, at, start, near, weight } = level
  const heat = (level.heat = new Float64Array(count))
  const [close, short] = [WIDE * CLOSE, LEAST].map((part) => (size * part) ** 2)
  let [sum, all] = [0, 0]
  level.close = 0
  for (let i = 0; i < count; i++) {
    let [long, much, least] = [0, 0, Infinity]
    for (let e = start[i]; e < start[i + 1]; e++) {
      const far = between2(at, i, near[e])
      long += Math.max(far, short) * weight[e]
      much += weight[e]
      least = Math.min(least, far)
    }
    if (least < close) level.close++
    if (!much) continue
    heat[i] = (size * size * 2 * much) / long
    sum += Math.sqrt(long / much)
    all++
  }
  level.edge = all ? sum / all : 0
  level.most = heat.reduce((most, one) => Math.max(most, one), 0)
  return level
}

// steadied has those beside a point count so that the middle of them lies right above it or below it, where the surface looks.
function steadied({ count, at, ways, start, near, weight }) {
  for (let i = 0; i < count; i++) {
    const o = i * 3
    const long = Math.hypot(ways[o], ways[o + 1], ways[o + 2])
    if (!(long > 0)) continue
    const [nx, ny, nz] = [ways[o] / long, ways[o + 1] / long, ways[o + 2] / long]
    let [mx, my, mz, xx, xy, xz, yy, yz, zz] = [0, 0, 0, 0, 0, 0, 0, 0, 0]
    for (let e = start[i]; e < start[i + 1]; e++) {
      const j = near[e] * 3
      let [x, y, z] = [at[j] - at[o], at[j + 1] - at[o + 1], at[j + 2] - at[o + 2]]
      const up = x * nx + y * ny + z * nz
      x -= up * nx
      y -= up * ny
      z -= up * nz
      const w = weight[e]
      mx += x * w
      my += y * w
      mz += z * w
      xx += x * x * w
      xy += x * y * w
      xz += x * z * w
      yy += y * y * w
      yz += y * z * w
      zz += z * z * w
    }
    // How much more each has to count by how far it lies to one side: where all lie in a line there is nothing to tell across it.
    const all = xx + yy + zz
    const [a, b, c] = [xx + all * (nx * nx + FLAT), xy + all * nx * ny, xz + all * nx * nz]
    const [d, f, g] = [yy + all * (ny * ny + FLAT), yz + all * ny * nz, zz + all * (nz * nz + FLAT)]
    const [p, q, r] = [d * g - f * f, c * f - b * g, b * f - c * d]
    const size = a * p + b * q + c * r
    if (!(size > 0)) continue
    const [sx, sy, sz] = [
      (p * mx + q * my + r * mz) / size,
      (q * mx + (a * g - c * c) * my + (b * c - a * f) * mz) / size,
      (r * mx + (b * c - a * f) * my + (a * d - b * b) * mz) / size,
    ]
    for (let e = start[i]; e < start[i + 1]; e++) {
      const j = near[e] * 3
      const off = (at[j] - at[o]) * sx + (at[j + 1] - at[o + 1]) * sy + (at[j + 2] - at[o + 2]) * sz
      weight[e] *= Math.min(1 / LITTLE, Math.max(LITTLE, 1 - off))
    }
  }
}

// coarser puts points that lie together in one: null where that is not worth it any more.
function coarser(level, size) {
  const { count, at, ways, mass, edge, most, close } = level
  if (count < FEW) return null
  let found = close > count * SOME ? together(level, size * WIDE * CLOSE) : null
  if (!found || found.many === count) {
    const isFine = edge <= size * (mass ? WIDE : FIRST)
    if (!isFine && most <= HOT) return null
    found = together(level, isFine ? Math.max(size * WIDE, edge) : size * WIDE)
    if (found.many === count || (most <= HOT && found.many > count * 0.75)) return null
  }
  const { owner, many } = found
  const next = { count: many, at: new Float64Array(many * 3), ways: new Float64Array(many * 3), mass: new Float64Array(many), owner }
  for (let i = 0; i < count; i++) {
    const [o, m] = [owner[i], mass ? mass[i] : 1]
    next.mass[o] += m
    for (let k = 0; k < 3; k++) {
      next.at[o * 3 + k] += at[i * 3 + k] * m
      next.ways[o * 3 + k] += ways[i * 3 + k]
    }
  }
  for (let o = 0; o < many; o++) for (let k = 0; k < 3; k++) next.at[o * 3 + k] /= next.mass[o]
  return warmed(Object.assign(next, linked(level, owner, next, size * LEAST)), size)
}

// together says which points become one: owner is the number of that for each of them, and many how many there are then.
function together({ count, at, start, near }, wide) {
  const owner = new Int32Array(count).fill(-1)
  const most = wide ** 2 * 1.4 // points that are further apart stay apart
  const isNear = (i, j) => between2(at, i, j) < most
  let many = 0
  // First those of which nobody beside them is taken, each with all that lie beside it.
  for (let i = 0; i < count; i++) {
    if (owner[i] >= 0) continue
    let free = true
    for (let e = start[i]; e < start[i + 1] && free; e++) free = owner[near[e]] < 0
    if (!free) continue
    owner[i] = many
    for (let e = start[i]; e < start[i + 1]; e++) if (isNear(i, near[e])) owner[near[e]] = many
    many++
  }
  // Then each that is left goes to the nearest that is taken by then, or stays alone.
  const first = owner.slice()
  for (let i = 0; i < count; i++) {
    if (first[i] >= 0) continue
    let [best, far] = [-1, most]
    for (let e = start[i]; e < start[i + 1]; e++) {
      const j = near[e]
      if (first[j] < 0) continue
      const off = (at[i * 3] - at[j * 3]) ** 2 + (at[i * 3 + 1] - at[j * 3 + 1]) ** 2 + (at[i * 3 + 2] - at[j * 3 + 2]) ** 2
      if (off < far) [best, far] = [j, off]
    }
    owner[i] = best >= 0 ? first[best] : many++
  }
  return { owner, many }
}

// linked says which of them lie beside one another: those that have points which do. The line that they share is as long as those
// of all such points together.
function linked({ count, at, start, near, weight }, owner, { count: many, at: to }, least) {
  const next = { start: new Int32Array(many + 1), near: new Int32Array(near.length), weight: new Float32Array(near.length) }
  const [from, order] = [new Int32Array(many + 1), new Int32Array(count)]
  for (let i = 0; i < count; i++) from[owner[i] + 1]++
  for (let o = 0; o < many; o++) from[o + 1] += from[o]
  const place = from.slice()
  for (let i = 0; i < count; i++) order[place[owner[i]]++] = i
  const seen = new Int32Array(many).fill(-1)
  let used = 0
  for (let o = 0; o < many; o++) {
    const begin = used
    for (let n = from[o]; n < from[o + 1]; n++) {
      const i = order[n]
      for (let e = start[i]; e < start[i + 1]; e++) {
        const p = owner[near[e]]
        if (p === o) continue
        if (seen[p] < begin) {
          seen[p] = used
          next.near[used++] = p
        }
        next.weight[seen[p]] += weight[e] * Math.max(least, Math.sqrt(between2(at, i, near[e])))
      }
    }
    for (let e = begin; e < used; e++) next.weight[e] /= Math.max(least, Math.sqrt(between2(to, o, next.near[e])))
    next.start[o + 1] = used
  }
  return next
}

// cooled gives where the points of a level lie when what they are at has cooled for a while. Chebyshev's way: each round goes
// a little beyond where it would.
function cooled({ count, start, near, weight, heat, most }, own) {
  const reach = most / (1 + most)
  const rounds = Math.ceil(3 * Math.sqrt(most)) + 6
  let now = own.slice()
  let old = own.slice()
  let to = new Float64Array(own.length)
  let step = 1
  for (let round = 0; round < rounds; round++) {
    step = round === 0 ? 1 : round === 1 ? 1 / (1 - (reach * reach) / 2) : 1 / (1 - (reach * reach * step) / 4)
    for (let i = 0; i < count; i++) {
      const o = i * 3
      const all = meanOf(now, start, near, weight, i)
      const h = all ? heat[i] : 0
      for (let k = 0; k < 3; k++) to[o + k] = step * ((own[o + k] + MEAN[k] * h) / (1 + h) - old[o + k]) + old[o + k]
    }
    ;[old, now, to] = [now, to, old]
  }
  return now
}

// spread takes what is smooth from a level to the finer one before it. A point whose neighbours are as far away as the size is
// has nothing smaller about it, and stays where it is.
function spread({ count, at, start, near, weight, heat }, large, owner) {
  let now = new Float64Array(count * 3)
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) now[i * 3 + k] = large[owner[i] * 3 + k]
  let to = new Float64Array(count * 3)
  for (let round = 0; round < SPREAD; round++) {
    for (let i = 0; i < count; i++) {
      const o = i * 3
      const h = heat[i]
      const own = meanOf(now, start, near, weight, i) ? 1 / (1 + h + (h * h) / 4) : 1
      for (let k = 0; k < 3; k++) to[o + k] = now[o + k] * 0.25 + (at[o + k] * own + MEAN[k] * (1 - own)) * 0.75
    }
    ;[now, to] = [to, now]
  }
  return now
}

const MEAN = new Float64Array(3)
function meanOf(at, start, near, weight, i) {
  let [x, y, z, all] = [0, 0, 0, 0]
  for (let e = start[i], end = start[i + 1]; e < end; e++) {
    const j = near[e] * 3
    const w = weight[e]
    x += at[j] * w
    y += at[j + 1] * w
    z += at[j + 2] * w
    all += w
  }
  if (!all) return (MEAN.fill(0), 0)
  MEAN[0] = x / all
  MEAN[1] = y / all
  MEAN[2] = z / all
  return all
}

// looksOf is where the large form looks at each of its points.
function looksOf(state, at, list) {
  const looks = list ? new Float64Array(at.length) : state.normals.slice(0, at.length)
  if (!list) {
    for (let i = 0; i < state.count; i++) state.turnAt(i, at, looks)
    return looks
  }
  const slot = slots(state)
  list.forEach((i, l) => (slot[i] = l))
  const { corners, first, sides, owner, head, next, ground: points } = state
  const place = (i, k) => (slot[i] >= 0 ? at[slot[i] * 3 + k] : points[i * 3 + k])
  list.forEach((i, l) => {
    const sum = [0, 0, 0]
    for (let c = head[i]; c >= 0; c = next[c]) {
      const f = owner[c]
      const a = corners[first[f]]
      for (let n = 1; n < sides[f] - 1; n++) {
        const [b, d] = [corners[first[f] + n], corners[first[f] + n + 1]]
        const [ux, uy, uz] = [0, 1, 2].map((k) => place(b, k) - place(a, k))
        const [vx, vy, vz] = [0, 1, 2].map((k) => place(d, k) - place(a, k))
        sum[0] += uy * vz - uz * vy
        sum[1] += uz * vx - ux * vz
        sum[2] += ux * vy - uy * vx
      }
    }
    const size = Math.hypot(...sum)
    for (let k = 0; k < 3; k++) looks[l * 3 + k] = size > 0 ? sum[k] / size : state.normals[i * 3 + k]
  })
  for (const i of list) slot[i] = -1
  return looks
}
