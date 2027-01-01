// grid.js: lays a grid of squares over a surface, whose lines go the ways of its crosses (field.js), so that they close: each
// corner of a triangle gets two numbers, its place in the grid. The surface is cut open for it, along as few edges as can be,
// and over such an edge the grid goes on turned by quarters and moved by whole numbers, so that nobody sees the cut in the mesh
// that is read off it. Poles lie where two lines cross, and a line that somebody drew is one of the grid: those numbers are
// whole ones. Which, is found by rounding one after the other, each time the one that is surest, and then looking whether
// one more or one less would do better (Bommer, Zimmer, Kobbelt: "Mixed-Integer Quadrangulation", 2009).
import { crowdedOn, runsOn, tubesOn } from './crowded.js'
import { Sums } from './solve.js'
import { Relations, less, plus, turnedSums } from './sums.js'
import { back, faceOf, next } from './triangles.js'
import { Rounding } from './whole.js'

const EVEN = 0.4 // how much it counts that faces are as large as is wanted, against that they lie along the crosses
const NEVER = 1e-7
const FIRMER = 6 // times that it is made firmer at most where it folds
const [MANY, TANGLED] = [200, 500] // whole numbers: with more than the first it is tried less often, and with more than the second it would take minutes
const WORSE = 1.5 // times as many triangles that are squeezed: then it is made no firmer
const SQUEEZED = 0.2 // of the room that a triangle should have in the grid: with less it is as good as folded
const CLOSE = 1.6 // squares: lines and poles that are nearer to one another are seen to
const RUN = 2.5 // squares: a piece of a line between two corners that is no longer than that is seen to

// gridOn lays the grid: on.on, on.turn and on.shift (triangles.js) say it afterwards. finer(f) is how many times as fine it is
// wanted at a triangle, `count` about how many squares there are in the end, and ways where the lines go (waysOf). tubes(f) is how
// much the surface bends at a triangle, with which it sees to it that thin limbs stay round, and isKnot(i) whether lines have a
// corner at a point, or end there. Where more whole numbers have to go together than can be found in good time, refuse(many) says
// what is the matter; it gives { isSlow, isHeld }: whether they are so many that trying it in another way takes long, and whether
// there was a limb to hold.
export function gridOn(on, { frames, turn, steps, poles, finer, count, ways, isKnot, refuse, tubes = null }) {
  const open = opened(on, frames, turn, steps, poles)
  const all = relationsOf(on, ways, open, poles)
  let area = 0
  for (let f = 0; f < on.faces; f++) area += frames.area[f] * finer(f) ** 2
  // As large as it is wanted it comes out a little larger or smaller, which is made good.
  let edge = Math.sqrt(area / count)
  const wide = (f) => edge / finer(f)
  if (all.whole.size > TANGLED) {
    const { many } = numbersOf(on, all)
    if (many > TANGLED) throw new Error(refuse(many))
  }
  const held = tubes ? tubesOn(on, frames, open, all, wide, tubes) : []
  const crowded = [
    ...runsOn(on, frames, open, all, (i) => poles[i] !== 0 || isKnot(i), wide, RUN),
    ...crowdedOn(on, frames, open, all, poles, (f) => wide(f) * CLOSE),
    ...held,
  ]
  // Where the grid would fold over itself, as where many of its lines have to go through between two limbs, it counts for more
  // that it does not: until it lies there as it should. Where that makes it worse, it is left as it was at its best.
  const firm = new Float64Array(on.faces).fill(1)
  let work = null
  let [least, since] = [Infinity, 0]
  for (let round = 0; round <= FIRMER; round++) {
    const own = assembled(on, frames, open, all, finer, crowded, firm)
    const squeezed = own.squeezed(own.loose(edge), edge)
    if (squeezed.length < least) [work, least, since] = [own, squeezed.length, 0]
    else if (squeezed.length > least * WORSE || ++since > 2) break
    if (!firmer(on, squeezed, firm)) break
  }
  let best = null
  const isSlow = work.numbers.many > MANY
  for (let round = 0; round < (isSlow ? 2 : 5); round++) {
    const made = work.solved(edge)
    const off = Math.abs(Math.log(Math.max(made.squares, 1) / count))
    if (!best || off < best.off - 1e-9) best = { ...made, edge, off }
    if (off < 0.05) break
    edge *= Math.sqrt(Math.max(made.squares, count / 4) / count)
  }
  work.write(best)
  return { isSlow, isHeld: held.length > 0 }
}

// firmer has the triangles that are squeezed, and those round them, count for more, and says whether there were any to speak of.
function firmer(on, squeezed, firm) {
  if (squeezed.length <= on.faces * 2e-4) return false
  let list = squeezed
  const seen = new Set(list)
  for (let ring = 0; ring < 4; ring++) {
    for (const f of list) firm[f] = Math.min(1e3, firm[f] * (ring ? 1.6 : 2.5))
    const out = []
    for (const f of list) for (let e = f * 3; e < f * 3 + 3; e++) {
      const g = on.across[e] < 0 ? f : faceOf(on.across[e])
      if (!seen.has(g)) seen.add(g), out.push(g)
    }
    list = out
  }
  return true
}

// ---- cut open ------------------------------------------------------------------------------------------------

// opened cuts a surface so that it could be laid flat: { cut, turn, steps }, cut[e] is 1 for an edge that is cut, and the
// crosses are turned by quarters so that they go on over all other edges as they are.
function opened(on, { middle }, turn, steps, poles) {
  const { faces, across, corners } = on
  const quarter = new Int32Array(faces)
  const seen = new Uint8Array(faces)
  const cut = new Uint8Array(faces * 3).fill(1)
  // From one triangle to those beside it, the nearest first, so that the cuts are short.
  const far = new Float64Array(faces)
  for (let first = 0; first < faces; first++) {
    if (seen[first]) continue
    let ring = [first]
    seen[first] = 1
    while (ring.length) {
      const out = []
      for (const f of ring) {
        for (let e = f * 3; e < f * 3 + 3; e++) {
          const g = across[e] < 0 ? -1 : faceOf(across[e])
          if (g < 0 || seen[g]) continue
          seen[g] = 1
          quarter[g] = quarter[f] - steps[e]
          far[g] = far[f] + Math.hypot(middle[f * 3] - middle[g * 3], middle[f * 3 + 1] - middle[g * 3 + 1], middle[f * 3 + 2] - middle[g * 3 + 2])
          cut[e] = cut[across[e]] = 0
          out.push(g)
        }
      }
      ring = out.sort((f, g) => far[f] - far[g] || f - g)
    }
  }
  for (let e = 0; e < faces * 3; e++) if (across[e] < 0) cut[e] = 0
  // A cut that ends where there is no pole need not be.
  const ends = new Int32Array(on.count)
  for (let e = 0; e < faces * 3; e++) if (cut[e]) ends[corners[e]]++
  const list = []
  const isEnd = (i) => ends[i] === 1 && !poles[i] && !on.isRim(i)
  for (let i = 0; i < on.count; i++) if (on.at[i] >= 0 && isEnd(i)) list.push(i)
  while (list.length) {
    const i = list.pop()
    if (!isEnd(i)) continue
    for (let k = 0, many = on.spokes(i); k < many; k++) {
      const e = on.round[k]
      if (!cut[e]) continue
      cut[e] = cut[across[e]] = 0
      const j = corners[next(e)]
      ends[i]--
      ends[j]--
      if (isEnd(j)) list.push(j)
    }
  }
  const own = Float64Array.from(turn, (a, f) => a + (quarter[f] * Math.PI) / 2)
  const over = Int32Array.from(steps, (s, e) => (across[e] < 0 ? 0 : (s + quarter[faceOf(across[e])] - quarter[faceOf(e)]) & 3))
  return { cut, ends, turn: own, over }
}

// ---- what hangs on what --------------------------------------------------------------------------------------

// cutsOf numbers the cuts: from one place where cuts meet or end to the next the grid is moved alike. which[e] is the cut of an edge
// as it is gone along, and -2 - n of the other side of the n-th.
function cutsOf(on, { cut, ends }, poles) {
  const { corners, across, faces } = on
  const which = new Int32Array(faces * 3).fill(-1)
  let cuts = 0
  const isKnot = (i) => ends[i] !== 2 || poles[i] || on.isRim(i)
  const goesOn = (e, i) => {
    let to = -1
    for (let k = 0, many = on.spokes(i); k < many; k++) if (cut[on.round[k]] && on.round[k] !== across[e]) to = on.round[k]
    return to
  }
  const follow = (from) => {
    for (let e = from; which[e] === -1; ) {
      which[e] = cuts
      which[across[e]] = -2 - cuts
      const i = corners[next(e)]
      if (isKnot(i)) break
      e = goesOn(e, i)
    }
    cuts++
  }
  for (let e = 0; e < faces * 3; e++) if (cut[e] && which[e] === -1 && isKnot(corners[e])) follow(e)
  for (let e = 0; e < faces * 3; e++) if (cut[e] && which[e] === -1) follow(e)
  return which
}

// relationsOf finds what the numbers at the corners are made of: { sumOf(e, k), shiftOf(e), whole }. The first two unknowns of
// each point are its own place, and after those of all points come two for each cut, by which the grid is moved over it.
function relationsOf(on, ways, { cut, ends, turn, over }, poles) {
  const { corners, across, faces, count } = on
  const which = cutsOf(on, { cut, ends }, poles)
  const relations = new Relations((v) => v >= 0 && v < count * 2)
  // go carries a place over an edge into the triangle beyond it.
  const go = (e, [x, y]) => {
    const t = -over[e] & 3
    const [u, v] = turnedSums(t, [x, y])
    if (!cut[e]) return [u, v]
    const own = which[e] >= 0 ? which[e] : -2 - which[e]
    const by = [new Map([[count * 2 + own * 2, 1]]), new Map([[count * 2 + own * 2 + 1, 1]])]
    // From the other side: what was moved after it was turned goes back first.
    const [p, q] = which[e] >= 0 ? by : turnedSums(t, by).map(less)
    return [plus(u, p), plus(v, q)]
  }
  const sector = new Int32Array(faces * 3) // 0 for a corner whose numbers are those of its point, else its place in `sums`
  const sums = [null]
  const whole = new Set()
  for (let i = 0; i < count; i++) {
    if (on.at[i] < 0) continue
    if (poles[i]) whole.add(i * 2).add(i * 2 + 1)
    const many = on.spokes(i)
    if (!ends[i]) continue
    const spokes = Array.from(on.round.subarray(0, many))
    let now = [new Map([[i * 2, 1]]), new Map([[i * 2 + 1, 1]])]
    let own = 0
    spokes.forEach((e, k) => {
      sector[e] = own
      const over = back(e)
      if (across[over] < 0 || !cut[over]) return
      now = go(over, now)
      if (k < many - 1) own = sums.push(now) - 1
    })
    if (on.isRim(i)) continue
    // Gone round once, it is where it was. The first and the last triangle may be of one part that no cut parts: the last ones have
    // numbers of their own by now, though they hang together with the first.
    const last = cut[back(spokes[many - 1])] ? now : own ? sums[own] : null
    if (last) for (const k of [0, 1]) relations.relate(plus(last[k], [[i * 2 + k, 1]], -1))
  }
  const sumOf = (e, k) => (sector[e] ? sums[sector[e]][k] : new Map([[corners[e] * 2 + k, 1]]))
  // A line goes along one line of the grid.
  const lines = []
  for (let e = 0; e < faces * 3; e++) {
    if (!on.line[e]) continue
    const along = Math.round((ways[e] - turn[faceOf(e)]) / (Math.PI / 2)) & 1
    const k = 1 - along
    relations.relate(plus(sumOf(e, k), sumOf(next(e), k), -1))
    lines.push(sumOf(e, k), sumOf(next(e), k))
  }
  for (const sum of lines) for (const v of relations.plain(sum).keys()) if (v >= 0 && v < count * 2) whole.add(v)
  for (const v of [...whole]) for (const u of relations.plain(new Map([[v, 1]])).keys()) if (u >= 0 && u < count * 2) whole.add(u)
  const shiftOf = (e) => {
    const own = which[e] >= 0 ? which[e] : -2 - which[e]
    const by = [new Map([[count * 2 + own * 2, 1]]), new Map([[count * 2 + own * 2 + 1, 1]])]
    return which[e] >= 0 ? by : turnedSums(-over[e] & 3, by).map(less)
  }
  return { sumOf, shiftOf, sector, whole, relations, isAny: (v) => v >= 0 && v < count * 2 && !whole.has(v) }
}

// ---- the sums ------------------------------------------------------------------------------------------------

// numbersOf sorts the unknowns: free are those that may be any number, wholes the others, and place says where one is among them: from
// 0 on for the first, from -1 downwards for the second. pairsOf(e, k) is the number of a corner, as pairs of an unknown's place
// and how often it is in it.
function numbersOf(on, { sumOf, sector, relations, isAny }) {
  const place = new Map()
  const free = []
  const wholes = []
  const known = new Map()
  const pairsOf = (e, k) => {
    const key = sector[e] ? -(sector[e] * 2 + k) : on.corners[e] * 2 + k
    let pairs = known.get(key)
    if (pairs) return pairs
    pairs = []
    for (const [v, n] of relations.plain(sumOf(e, k))) {
      if (!place.has(v)) place.set(v, isAny(v) ? free.push(v) - 1 : -wholes.push(v))
      pairs.push(place.get(v), n)
    }
    known.set(key, pairs)
    return pairs
  }
  for (let e = 0; e < on.faces * 3; e++) for (let k = 0; k < 2; k++) pairsOf(e, k)
  return { place, free, many: wholes.length, pairsOf }
}

// Gathered is what all triangles want of the numbers together: sums of the free ones, own of the whole ones, and mixed of each
// whole one with free ones; right and rightWhole are what stands on the other side.
class Gathered {
  constructor(size, many, room) {
    this.many = many
    this.sums = new Sums(size, room)
    this.mixed = Array.from({ length: many }, () => [])
    this.own = new Float64Array(many * many)
    this.right = new Float64Array(size)
    this.rightWhole = new Float64Array(many)
  }

  put(a, m, b, n, much) {
    const { sums, mixed, own, many } = this
    if (a >= 0 && b >= 0) {
      if (a === b) sums.add(a, a, m * n * much)
      else sums.add(a, b, (m * n * much) / 2)
    } else if (a >= 0) mixed[-b - 1].push(a, (m * n * much) / 2)
    else if (b >= 0) mixed[-a - 1].push(b, (m * n * much) / 2)
    else own[(-a - 1) * many + (-b - 1)] += m * n * much
  }

  want(a, much) {
    for (let p = 0; p < a.length; p += 2) {
      if (a[p] >= 0) this.right[a[p]] += much * a[p + 1]
      else this.rightWhole[-a[p] - 1] += much * a[p + 1]
    }
  }

  both(a, b, much) {
    for (let p = 0; p < a.length; p += 2) for (let q = 0; q < b.length; q += 2) this.put(a[p], a[p + 1], b[q], b[q + 1], much)
  }

  // leftOver is what is left of all of it when only the whole ones are looked at, alone being the free ones when those are nothing:
  // { left, wants }.
  leftOver(solver, alone) {
    const { mixed, own, many } = this
    const halves = mixed.map((entries) => solver.half(entries))
    const dense = new Float64Array(this.right.length)
    const left = new Float64Array(many * many)
    const wants = Float64Array.from(this.rightWhole)
    for (let i = 0; i < many; i++) {
      const { at, much } = halves[i]
      for (let k = 0; k < at.length; k++) dense[at[k]] = much[k]
      for (let j = i; j < many; j++) {
        let sum = 0
        const other = halves[j]
        for (let k = 0; k < other.at.length; k++) sum += dense[other.at[k]] * other.much[k]
        left[i * many + j] = left[j * many + i] = (own[i * many + j] + own[j * many + i]) / 2 - sum
      }
      for (let k = 0; k < at.length; k++) dense[at[k]] = 0
      for (let k = 0; k < mixed[i].length; k += 2) wants[i] -= mixed[i][k + 1] * alone[mixed[i][k]]
    }
    return { left, wants }
  }
}

// slopesOf says how each corner's number changes over a triangle, along the arms of its cross: two numbers for each.
function slopesOf(on, { angle, area }, turn, f, slope) {
  const long = [0, 1, 2].map((k) => on.long(f * 3 + k))
  const [c, s] = [Math.cos(turn[f]), Math.sin(turn[f])]
  for (let k = 0; k < 3; k++) {
    const e = f * 3 + ((k + 1) % 3)
    const [x, y] = [Math.cos(angle[e]) * long[(k + 1) % 3], Math.sin(angle[e]) * long[(k + 1) % 3]]
    const [gx, gy] = [-y / (2 * area[f]), x / (2 * area[f])]
    slope[k * 2] = gx * c + gy * s
    slope[k * 2 + 1] = -gx * s + gy * c
  }
}

function gathered(on, frames, turn, { free, many, pairsOf }, finer, firm) {
  const { faces } = on
  const { area } = frames
  const out = new Gathered(free.length, many, faces * 14)
  const slope = new Float64Array(6)
  for (let f = 0; f < faces; f++) {
    slopesOf(on, frames, turn, f, slope)
    const fine = finer(f)
    for (let k = 0; k < 2; k++) for (let i = 0; i < 3; i++) {
      const a = pairsOf(f * 3 + i, k)
      out.want(a, firm[f] * area[f] * EVEN * fine * slope[i * 2 + k])
      for (let j = 0; j < 3; j++) {
        out.both(a, pairsOf(f * 3 + j, k), firm[f] * area[f] * (EVEN * slope[i * 2 + k] * slope[j * 2 + k] + slope[i * 2 + 1 - k] * slope[j * 2 + 1 - k]))
      }
    }
  }
  for (let i = 0; i < free.length; i++) out.sums.add(i, i, NEVER)
  return out
}

// assembled is all of that made ready to be solved, for one width of the squares or another.
function assembled(on, frames, open, all, finer, crowded, firm) {
  const numbers = numbersOf(on, all)
  const { free, many, place } = numbers
  const sums = gathered(on, frames, open.turn, numbers, finer, firm)
  const places = new Float64Array(free.length * 3)
  free.forEach((v, i) => {
    for (let k = 0; k < 3; k++) places[i * 3 + k] = on.points[(v >> 1) * 3 + k]
  })
  const solver = sums.sums.solver(places)
  const alone = solver.solve(sums.right)
  const { left, wants } = sums.leftOver(solver, alone)
  // Sums that have to be so much at least, or just that, as pairs of a whole one and how often.
  const apart = crowded.filter(({ sum }) => [...sum.keys()].every((v) => place.get(v) < 0)).map(({ sum, sign, least, is }) => ({ pairs: [...sum].map(([v, n]) => [-place.get(v) - 1, n * sign]), least, is }))
  return new Work({ on, area: frames.area, open, all, finer, numbers, mixed: sums.mixed, solver, alone, wants, rounding: new Rounding(left, many, apart) })
}

// Work gives the grid for any width of its squares, once all is made ready: { any, round }, the free numbers and the whole ones.
class Work {
  constructor(parts) {
    Object.assign(this, parts)
  }

  valueOf(pairs, { any, round }) {
    let sum = 0
    for (let p = 0; p < pairs.length; p += 2) sum += pairs[p + 1] * (pairs[p] >= 0 ? any[pairs[p]] : round[-pairs[p] - 1])
    return sum
  }

  // roomOf is how much room a triangle has in a grid, in squares: less than nothing where it lies the other way round.
  roomOf(f, made) {
    const [a, b, c] = [0, 1, 2].map((i) => [0, 1].map((k) => this.valueOf(this.numbers.pairsOf(f * 3 + i, k), made)))
    return ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2
  }

  laid(round, edge) {
    const { mixed, alone, solver } = this
    const less = new Float64Array(alone.length)
    for (let i = 0; i < mixed.length; i++) for (let k = 0; k < mixed[i].length; k += 2) less[mixed[i][k]] += mixed[i][k + 1] * round[i]
    const by = solver.solve(less)
    return { any: alone.map((n, i) => n / edge - by[i]), round }
  }

  // loose is the grid as it lies when nothing has to be a whole number.
  loose(edge) {
    return this.laid(this.rounding.loose(this.wants.map((n) => n / edge)), edge)
  }

  // squeezed are the triangles that have next to no room in a grid.
  squeezed(made, edge) {
    return Array.from({ length: this.on.faces }, (_, f) => f).filter((f) => this.roomOf(f, made) < (SQUEEZED * this.area[f] * this.finer(f) ** 2) / edge ** 2)
  }

  // solved finds the grid whose squares are so wide.
  solved(edge) {
    const out = this.laid(this.rounding.of(this.wants.map((n) => n / edge)), edge)
    let squares = 0
    for (let f = 0; f < this.on.faces; f++) squares += this.roomOf(f, out)
    return { ...out, squares }
  }

  write(made) {
    const { on, open } = this
    on.on = new Float64Array(on.corners.length * 2)
    on.turn = new Int32Array(on.corners.length)
    on.shift = new Int32Array(on.corners.length * 2)
    for (let e = 0; e < on.faces * 3; e++) {
      for (let k = 0; k < 2; k++) on.on[e * 2 + k] = this.valueOf(this.numbers.pairsOf(e, k), made)
      if (!open.cut[e]) continue
      on.turn[e] = -open.over[e] & 3
      this.all.shiftOf(e).forEach((sum, k) => (on.shift[e * 2 + k] = this.shiftBy(sum, made)))
    }
  }

  shiftBy(sum, made) {
    const { place } = this.numbers
    const pairs = [...this.all.relations.plain(sum)].filter(([v]) => place.has(v)).flatMap(([v, n]) => [place.get(v), n])
    return Math.round(this.valueOf(pairs, made))
  }
}
