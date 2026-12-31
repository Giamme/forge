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
// A leg that is thinner than the size is not a detail of anything: smoothed like that it would be a needle, and what rides on a needle
// is torn when that turns. So where hardly anything of the surface is left, the form is that of half the size, or of half of that:
// what a brush keeps is never much wider than the part that it is on.
import { between2 } from './vec.js'

const WIDE = 0.17 // of the size: with edges as long as that nothing more is put together,
const FIRST = .45 // but once it is, where they are no longer than that to begin with
const FEW = 48 // points that are too few to put together
const HOT = 2 / WIDE ** 2 // the heat of a point with edges as long as WIDE. Where one is hotter, those that lie so near are put together
// however far apart the rest are: or a handful of tiny faces takes the whole body through hundreds of rounds
const SPREAD = 8 // rounds that spread what is smooth over the points that it was found for
const MOST = 16 // levels
const HALVES = 5 // times that the size is halved for what is thin
const [GONE, THERE] = [0.2, 0.45] // of its area is left where a form is none of a part any more, and where it is one
const BIT = 0.02 // of a part that goes by another size is as good as nothing
const ABOUT = 6 // rounds in which the area is told about a place, on the last level

export function largeOf(state, size, list = null) {
  const { at, levels } = smoothed(state, size, list)
  if (!list) thicker(state, size, at, levels)
  return { at, looks: looksOf(state, at, list) }
}

// thicker has the form of what is thinner than the size be that of a finer one, bit by bit.
function thicker(state, size, at, levels) {
  let left = leftOf(state, at, levels) // how much of a point goes by the finer sizes
  for (let n = 1; n <= HALVES && left; n++) {
    const finer = smoothed(state, size / 2 ** n)
    for (let i = 0; i < state.count; i++) for (let k = i * 3; k < i * 3 + 3; k++) at[k] += (finer.at[k] - at[k]) * left[i]
    const more = leftOf(state, finer.at, finer.levels)?.map((one, i) => one * left[i])
    left = more?.some((one) => one > BIT) ? more : null
  }
}

// leftOf says of each point how much of the part that it is on a form has lost, 0 to 1, or null where that is nothing anywhere.
function leftOf(state, at, levels) {
  const { count, faces, first, sides, corners, ground } = state
  let [was, now] = [new Float64Array(count), new Float64Array(count)]
  for (let f = 0; f < faces; f++) {
    const o = first[f]
    for (let n = 1; n < sides[f] - 1; n++) {
      const [a, b, c] = [corners[o], corners[o + n], corners[o + n + 1]]
      was[a] += areaOf(ground, a, b, c)
      now[a] += areaOf(at, a, b, c)
    }
  }
  for (const { owner, count: many } of levels.slice(1)) [was, now] = [was, now].map((list) => summed(list, owner, many))
  const last = levels.at(-1)
  for (let round = 0; round < ABOUT; round++) [was, now] = [was, now].map((list) => shared(last, list))
  let lost = was.map((n, i) => {
    const t = Math.min(1, Math.max(0, ((n > 0 ? now[i] / n : 1) - GONE) / (THERE - GONE)))
    return 1 - t * t * (3 - 2 * t)
  })
  if (!lost.some((n) => n > BIT)) return null
  // Back to the points, and evened out on the way: what goes by another size beside what does not has to go over into it.
  for (let l = levels.length - 1; l >= 0; l--) {
    for (let round = 0; round < SPREAD / 2; round++) lost = evened(levels[l], lost)
    if (l) lost = Float64Array.from(levels[l].owner, (o) => lost[o])
  }
  return lost
}

function areaOf(at, a, b, c) {
  const [i, j, k] = [a * 3, b * 3, c * 3]
  const [ux, uy, uz] = [at[j] - at[i], at[j + 1] - at[i + 1], at[j + 2] - at[i + 2]]
  const [vx, vy, vz] = [at[k] - at[i], at[k + 1] - at[i + 1], at[k + 2] - at[i + 2]]
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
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
    for (let e = start[i]; e < start[i + 1]; e++) all += weight ? weight[e] : 1
    out[i] += all ? list[i] / 2 : list[i]
    for (let e = start[i]; e < start[i + 1]; e++) out[near[e]] += ((weight ? weight[e] : 1) / all) * (list[i] / 2)
  }
  return out
}

function evened({ count, start, near, weight }, list) {
  const out = new Float64Array(count)
  for (let i = 0; i < count; i++) {
    let [sum, all] = [0, 0]
    for (let e = start[i]; e < start[i + 1]; e++) {
      const w = weight ? weight[e] : 1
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
  const last = levels.at(-1)
  // What a second cooling takes away again is what the first one shrank: that is given back.
  const once = cooled(last, last.at)
  const twice = cooled(last, once)
  let at = once.map((n, i) => n * 2 - twice[i])
  for (let l = levels.length - 2; l >= 0; l--) at = spread(levels[l], at, levels[l + 1].owner)
  return { at, levels }
}

// ---- levels: { count, at, mass, start, near, weight, heat, owner }: near are the points beside each, weight how much each of them
// counts, or null where all count the same, and owner is where in this level each point of the one before it went.

function finest(state, size, list) {
  const { corners, head, next, rim, ground: points } = state
  const count = list ? list.length : state.count
  const slot = list ? slots(state) : null
  if (list) for (let l = 0; l < count; l++) slot[list[l]] = l
  const start = new Int32Array(count + 1)
  let near = new Int32Array(count * 7)
  let many = 0
  const at = new Float64Array(count * 3)
  for (let l = 0; l < count; l++) {
    const i = list ? list[l] : l
    for (let k = 0; k < 3; k++) at[l * 3 + k] = points[i * 3 + k]
    if (many + 256 > near.length) near = longer(near, near.length * 2)
    const take = (j) => {
      const m = list ? slot[j] : j
      if (m >= 0) near[many++] = m
    }
    for (let c = head[i]; c >= 0; c = next[c]) {
      const j = corners[state.after(c)]
      if (!rim[i]) take(j)
      else {
        // The rim of an open body goes along itself.
        if (rim[j] && state.edgeAt(j, i) < 0) take(j)
        const b = corners[state.before(c)]
        if (rim[b] && state.edgeAt(i, b) < 0) take(b)
      }
      if (many + 8 > near.length) near = longer(near, near.length * 2)
    }
    start[l + 1] = many
  }
  if (list) for (let l = 0; l < count; l++) slot[list[l]] = -1
  return warmed({ count, at, mass: null, start, near, weight: null }, size)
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
  let sum = 0
  let all = 0
  for (let i = 0; i < count; i++) {
    let [long, much] = [0, 0]
    for (let e = start[i]; e < start[i + 1]; e++) {
      const j = near[e] * 3
      const w = weight ? weight[e] : 1
      long += ((at[i * 3] - at[j]) ** 2 + (at[i * 3 + 1] - at[j + 1]) ** 2 + (at[i * 3 + 2] - at[j + 2]) ** 2) * w
      much += w
    }
    heat[i] = much ? (size * size * 2) / Math.max(long / much, size * size * 1e-9) : 0
    sum += Math.sqrt(much ? long / much : 0)
    all += much ? 1 : 0
  }
  level.edge = all ? sum / all : 0
  level.most = heat.reduce((most, one) => Math.max(most, one), 0)
  return level
}

// coarser puts points that lie together in one: null where that is not worth it any more.
function coarser(level, size) {
  const { count, at, mass, edge, most } = level
  const isFine = edge <= size * (mass ? WIDE : FIRST)
  if (count < FEW || (!isFine && most <= HOT)) return null
  const { owner, many } = together(level, isFine ? Math.max(size * WIDE, edge) : size * WIDE)
  if (many === count || (most <= HOT && many > count * 0.75)) return null
  const next = { count: many, at: new Float64Array(many * 3), mass: new Float64Array(many), owner }
  for (let i = 0; i < count; i++) {
    const [o, m] = [owner[i], mass ? mass[i] : 1]
    next.mass[o] += m
    for (let k = 0; k < 3; k++) next.at[o * 3 + k] += at[i * 3 + k] * m
  }
  for (let o = 0; o < many; o++) for (let k = 0; k < 3; k++) next.at[o * 3 + k] /= next.mass[o]
  return warmed(Object.assign(next, linked(level, owner, many)), size)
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

// linked says which of them lie beside one another: those that have points which do, as strongly as there are such.
function linked({ count, start, near, weight }, owner, many) {
  const next = { start: new Int32Array(many + 1), near: new Int32Array(near.length), weight: new Float64Array(near.length) }
  const [from, order] = [new Int32Array(many + 1), new Int32Array(count)]
  for (let i = 0; i < count; i++) from[owner[i] + 1]++
  for (let o = 0; o < many; o++) from[o + 1] += from[o]
  const to = from.slice()
  for (let i = 0; i < count; i++) order[to[owner[i]]++] = i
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
        next.weight[seen[p]] += weight ? weight[e] : 1
      }
    }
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
    const w = weight ? weight[e] : 1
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
