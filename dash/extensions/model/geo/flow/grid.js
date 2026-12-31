// grid.js: lays a grid of squares over a surface, whose lines go the ways of its crosses (field.js), so that they close: each
// corner of a triangle gets two numbers, its place in the grid. The surface is cut open for it, along as few edges as can be,
// and over such an edge the grid goes on turned by quarters and moved by whole numbers, so that nobody sees the cut in the mesh
// that is read off it. Poles lie where two lines cross, and a line that somebody drew is one of the grid: those numbers are
// whole ones. Which, is found by rounding one after the other, each time the one that is surest, and then looking whether
// one more or one less would do better (Bommer, Zimmer, Kobbelt: "Mixed-Integer Quadrangulation", 2009).
import { Sums } from './solve.js'
import { back, faceOf, next } from './triangles.js'

const EVEN = 0.4 // how much it counts that faces are as large as is wanted, against that they lie along the crosses
const NEVER = 1e-7
const FIRMER = 6 // times that it is made firmer at most where it folds
const SQUEEZED = 0.2 // of the room that a triangle should have in the grid: with less it is as good as folded
const TUBE = 5.5 // squares: a limb that is no further round than that is seen to
const THIN = 0.85 // radians by which a face bends round where a limb may be so thin
const ROUND = 4 // squares that go round a limb at least
const PAIRS = 16 // others that a whole number is tried together with
const CLOSE = 1.6 // squares: lines and poles that are nearer to one another are seen to

// gridOn lays the grid: on.on, on.turn and on.shift (triangles.js) say it afterwards. finer(f) is how many times as fine it is
// wanted at a triangle, `count` about how many squares there are in the end, and ways where the lines go (waysOf). tubes(f) is how much the surface bends
// at a triangle, with which it sees to it that thin limbs stay round. It gives { squares, edge }.
export function gridOn(on, { frames, turn, steps, poles, finer, count, ways, tubes = null }) {
  const open = opened(on, frames, turn, steps, poles)
  const all = relationsOf(on, ways, open, poles)
  let area = 0
  for (let f = 0; f < on.faces; f++) area += frames.area[f] * finer(f) ** 2
  // As large as it is wanted it comes out a little larger or smaller, which is made good.
  let edge = Math.sqrt(area / count)
  const wide = (f) => edge / finer(f)
  const crowded = [...crowdedOn(on, frames, open, all, poles, (f) => wide(f) * CLOSE), ...(tubes ? tubesOn(on, frames, open, all, wide, tubes) : [])]
  // Where the grid would fold over itself, as where many of its lines have to go through between two limbs, it counts for more
  // that it does not: until it lies there as it should.
  const firm = new Float64Array(on.faces).fill(1)
  let work = assembled(on, frames, open, all, finer, crowded, firm)
  for (let round = 0; round < FIRMER && firmer(on, work.squeezed(work.loose(edge), edge), firm); round++) work = assembled(on, frames, open, all, finer, crowded, firm)
  let best = null
  for (let round = 0; round < 5; round++) {
    const made = work.solved(edge)
    const off = Math.abs(Math.log(Math.max(made.squares, 1) / count))
    if (!best || off < best.off - 1e-9) best = { ...made, edge, off }
    if (off < 0.05) break
    edge *= Math.sqrt(Math.max(made.squares, count / 4) / count)
  }
  work.write(best)
  return best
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

// A sum is a Map: the number of an unknown -> how many times it is in it.
const plus = (a, b, k = 1) => {
  const out = new Map(a)
  for (const [v, n] of b) {
    const sum = (out.get(v) ?? 0) + n * k
    if (sum) out.set(v, sum)
    else out.delete(v)
  }
  return out
}
const less = (a) => new Map([...a].map(([v, n]) => [v, -n]))
const turnedSums = (t, [x, y]) => (t === 0 ? [x, y] : t === 1 ? [less(y), x] : t === 2 ? [less(x), less(y)] : [y, less(x)])

// Relations are unknowns of which some follow from others: `follows` has the sum that each of those is.
class Relations {
  constructor(isFree) {
    this.follows = new Map()
    this.isFree = isFree // whether an unknown may be any number, or only a whole one
    this.more = -1
  }

  plain(sum) {
    if (![...sum.keys()].some((v) => this.follows.has(v))) return sum
    let out = new Map()
    for (const [v, n] of sum) {
      if (!this.follows.has(v)) out = plus(out, [[v, n]])
      else {
        const own = this.plain(this.follows.get(v))
        this.follows.set(v, own)
        out = plus(out, own, n)
      }
    }
    return out
  }

  // relate has a sum be nothing.
  relate(sum) {
    let rest = this.plain(sum)
    for (;;) {
      if (!rest.size) return
      const all = [...rest]
      const single = all.filter(([, n]) => Math.abs(n) === 1)
      if (single.length) {
        const [v, n] = single.find(([one]) => this.isFree(one)) ?? single.reduce((a, b) => (b[0] > a[0] ? b : a))
        rest.delete(v)
        this.follows.set(v, n > 0 ? less(rest) : rest)
        return
      }
      // No unknown is in it once: with another one for the one that is in it least often it becomes one in the end.
      const [v, n] = all.reduce((a, b) => (Math.abs(b[1]) < Math.abs(a[1]) ? b : a))
      if (all.every(([, m]) => m % n === 0)) rest = new Map(all.map(([u, m]) => [u, m / n]))
      else {
        const other = this.more--
        const own = new Map([[other, 1]])
        for (const [u, m] of all) if (u !== v && Math.round(m / n)) own.set(u, -Math.round(m / n))
        this.follows.set(v, own)
        rest = this.plain(rest)
      }
    }
  }
}

// relationsOf finds what the numbers at the corners are made of: { sumOf(e, k), shiftOf(e), whole }. The first two unknowns of
// each point are its own place, and after those of all points come two for each cut, by which the grid is moved over it.
function relationsOf(on, ways, { cut, ends, turn, over }, poles) {
  const { corners, across, faces, count } = on
  // The edges of a cut from one place where cuts meet or end to the next move the grid alike.
  const which = new Int32Array(faces * 3).fill(-1) // the cut of an edge as it is gone along, and -2 - n of the other side
  let cuts = 0
  const isKnot = (i) => ends[i] !== 2 || poles[i] || on.isRim(i)
  const follow = (from) => {
    for (let e = from; which[e] === -1; ) {
      which[e] = cuts
      which[across[e]] = -2 - cuts
      const i = corners[next(e)]
      if (isKnot(i)) break
      let to = -1
      for (let k = 0, many = on.spokes(i); k < many; k++) if (cut[on.round[k]] && on.round[k] !== across[e]) to = on.round[k]
      e = to
    }
    cuts++
  }
  for (let e = 0; e < faces * 3; e++) if (cut[e] && which[e] === -1 && isKnot(corners[e])) follow(e)
  for (let e = 0; e < faces * 3; e++) if (cut[e] && which[e] === -1) follow(e)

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
    // Gone round once, it is where it was. The first and the last triangle may be of one part that no cut parts.
    if (!cut[back(spokes[many - 1])]) {
      // The last ones have numbers of their own by now, though they hang together with the first.
      const last = sums[own]
      if (own) {
        relations.relate(plus(last[0], [[i * 2, 1]], -1))
        relations.relate(plus(last[1], [[i * 2 + 1, 1]], -1))
      }
    } else {
      relations.relate(plus(now[0], [[i * 2, 1]], -1))
      relations.relate(plus(now[1], [[i * 2 + 1, 1]], -1))
    }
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

// ---- what must not fall together -----------------------------------------------------------------------------

// crowdedOn finds lines that run closely beside one another, as the two edges of a thin wall do, and poles that lie close to
// others: rounded they could come to lie on one line of the grid, or in one place, and what is between them would be gone. It
// gives sums that have to be 1 at least: { sum, sign, least }. reach(f) is how near is close.
function crowdedOn(on, { angle }, { turn, over }, { sumOf, relations, isAny }, poles, reach) {
  const { corners, count, points: p } = on
  // From all of them outwards over the points: which of them is nearest, how far, and over which edge one came.
  const from = new Int32Array(count).fill(-1)
  const far = new Float64Array(count).fill(Infinity)
  const came = new Int32Array(count).fill(-1)
  const lined = new Uint8Array(count)
  for (let e = 0; e < on.faces * 3; e++) if (on.line[e]) lined[corners[e]] = lined[corners[next(e)]] = 1
  const queue = []
  for (let i = 0; i < count; i++) {
    if (on.at[i] < 0 || !(lined[i] || poles[i])) continue
    from[i] = i
    far[i] = 0
    queue.push(i)
  }
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k]
    for (const [a, b] of stepsAt(on, i)) {
      const j = corners[b]
      const to = far[i] + on.far(i, j)
      if (to >= far[j] - 1e-12 || to > reach(faceOf(a))) continue
      far[j] = to
      from[j] = from[i]
      came[j] = a * 2 + (b === next(a) ? 0 : 1)
      queue.push(j)
    }
  }
  const known = new Map()
  const out = []
  for (let e = 0; e < on.faces * 3; e++) {
    const [x, y] = [corners[e], corners[next(e)]]
    if (on.across[e] > e || from[x] < 0 || from[y] < 0 || from[x] === from[y]) continue
    if (far[x] + far[y] + on.far(x, y) > reach(faceOf(e))) continue
    const [a, b] = [from[x], from[y]]
    if (poles[a] * poles[b] < 0 || lined[a] !== lined[b]) continue
    // The way from the one to the other, over x and y.
    const way = [...wayBack(on, came, x), [e, next(e)], ...wayBack(on, came, y).map(([c, d]) => [d, c]).reverse()]
    const { sum } = alongWay(on, over, sumOf, way)
    const plain = sum.map((one) => relations.plain(one))
    const isWhole = plain.map((one) => ![...one.keys()].some(isAny))
    if (!isWhole[0] && !isWhole[1]) continue
    // Where the other one lies, along the arms of the cross here.
    const f = faceOf(way[0][0])
    const [u, v] = armsOf(on, f, angle, turn).map((arm) => arm[0] * (p[b * 3] - p[a * 3]) + arm[1] * (p[b * 3 + 1] - p[a * 3 + 1]) + arm[2] * (p[b * 3 + 2] - p[a * 3 + 2]))
    const off = [u, v]
    let k = Math.abs(u) >= Math.abs(v) ? 0 : 1
    if (!isWhole[k] || !plain[k].size) {
      if (isWhole[0] && isWhole[1] && plain[1 - k].size) k = 1 - k
      else continue
    }
    if (Math.abs(off[k]) < Math.hypot(u, v) * 0.5) continue
    const sign = Math.sign(off[k])
    const key = [...plain[k]].sort((s, t) => s[0] - t[0]).map(([one, n]) => `${one}:${n * sign}`).join() // prettier-ignore
    const other = key.replace(/:(-?)/g, (_, minus) => (minus ? ':' : ':-'))
    if (known.has(key) || known.has(other)) continue
    known.set(key, true)
    out.push({ sum: plain[k], sign, least: 1, far: far[x] + far[y] + on.far(x, y) })
  }
  return out.sort((a, b) => a.far - b.far)
}

// stepsAt are the edges at a point: from it to the one across, as a corner here and a corner there in one triangle.
function stepsAt(on, i) {
  const many = on.spokes(i)
  const out = []
  for (let k = 0; k < many; k++) out.push([on.round[k], next(on.round[k])])
  if (on.isRim(i)) out.push([on.round[many - 1], back(on.round[many - 1])])
  return out
}

// wayBack are the steps from where a search began to a point: came[j] says over which edge it came to j.
function wayBack(on, came, i) {
  const out = []
  for (let j = i; came[j] >= 0; j = on.corners[out[0][0]]) {
    const a = came[j] >> 1
    out.unshift([a, came[j] & 1 ? back(a) : next(a)])
  }
  return out
}

// alongWay is how far it is in the grid from the beginning of some steps to their end, told in the triangle of the first of them:
// two sums, and by how many quarters one has turned.
function alongWay(on, over, sumOf, way) {
  // The turns from the triangle of one corner at a point to that of another one there.
  const quarters = (a, b) => {
    const i = on.corners[a]
    const many = on.spokes(i)
    const [first, last] = [on.round.indexOf(a), on.round.indexOf(b)]
    let sum = 0
    if (on.isRim(i) && last < first) for (let k = last; k < first; k++) sum += over[back(on.round[k])]
    else for (let k = first; k % many !== last; k++) sum -= over[back(on.round[k % many])]
    return sum
  }
  let sum = [new Map(), new Map()]
  let turns = 0
  way.forEach(([c, d], k) => {
    if (k) turns += quarters(way[k - 1][1], c)
    const by = turnedSums(-turns & 3, [0, 1].map((n) => plus(sumOf(d, n), sumOf(c, n), -1)))
    sum = sum.map((one, n) => plus(one, by[n]))
  })
  if (way.length && on.corners[way[0][0]] === on.corners[way.at(-1)[1]]) turns += quarters(way.at(-1)[1], way[0][0])
  return { sum, turns }
}

// tubesOn finds where a limb is so thin that only a few squares go round it: there have to be four at least, or nothing would be
// left of it, and they have to close, so that its rings are rings and no spring. It gives sums as crowdedOn does.
function tubesOn(on, { angle, looks }, { turn, over }, { sumOf, relations, isAny }, wide, bends) {
  const { corners, count, points: p } = on
  const known = new Set()
  const out = []
  const far = new Float64Array(count).fill(Infinity)
  const came = new Int32Array(count).fill(-1)
  const near = new Uint8Array(count) // points close to one that was looked at already
  const first = new Int32Array(count) // the first point on the way to one
  const ahead = (i, j) => [0, 1, 2].map((k) => p[j * 3 + k] - p[i * 3 + k])
  for (let i = 0; i < count; i++) {
    if (on.at[i] < 0 || near[i]) continue
    const f = faceOf(on.at[i])
    if (Math.abs(bends(f)) * wide(f) < THIN) continue
    const reach = wide(f) * TUBE
    // Outwards from it, until two ways meet that went off to opposite sides: they go round a limb then.
    const list = [i]
    far[i] = 0
    for (let k = 0; k < list.length; k++) {
      const j = list[k]
      for (const [a, b] of stepsAt(on, j)) {
        const l = corners[b]
        const to = far[j] + on.far(j, l)
        if (to >= far[l] - 1e-12 || to > reach * 0.6) continue
        far[l] = to
        came[l] = a * 2 + (b === next(a) ? 0 : 1)
        first[l] = j === i ? l : first[j]
        list.push(l)
      }
    }
    let best = null
    const n = [0, 1, 2].map((k) => looks[f * 3 + k])
    for (const j of list) {
      if (far[j] < wide(f) * 0.4) near[j] = 1
      for (const [a, b] of stepsAt(on, j)) {
        const l = corners[b]
        const long = far[j] + far[l] + on.far(j, l)
        if (!(j < l && long < reach) || (best && long >= best.long) || came[l] === a * 2 + (b === next(a) ? 0 : 1)) continue
        // On the far side the surface looks the other way.
        const other = on.area(faceOf(a), AWAY)
        if (AWAY[0] * n[0] + AWAY[1] * n[1] + AWAY[2] * n[2] > -0.5 * other || j === i) continue
        const [u, v] = [ahead(i, first[j]), ahead(i, first[l])]
        if (u[0] * v[0] + u[1] * v[1] + u[2] * v[2] > -0.5 * Math.hypot(...u) * Math.hypot(...v)) continue
        best = { long, a, b, j, l }
      }
    }
    if (best) {
      const [one, two] = [wayBack(on, came, best.j), wayBack(on, came, best.l)]
      const way = [...one, [best.a, best.b], ...two.map(([c, d]) => [d, c]).reverse()]
      const { sum, turns } = alongWay(on, over, sumOf, way)
      const plain = sum.map((one) => relations.plain(one))
      if ((turns & 3) === 0 && !plain.some((one) => [...one.keys()].some(isAny))) {
        const u = ahead(i, first[best.j] || best.j)
        const [x, y] = armsOf(on, faceOf(way[0][0]), angle, turn).map((arm) => arm[0] * u[0] + arm[1] * u[1] + arm[2] * u[2])
        const k = Math.abs(x) >= Math.abs(y) ? 0 : 1
        const sign = Math.sign(k ? y : x)
        const key = [...plain[k]].sort((s, t) => s[0] - t[0]).map(([v, m]) => `${v}:${m * sign}`).join()
        if (plain[k].size && !known.has(key)) {
          known.add(key)
          out.push({ sum: plain[k], sign, least: ROUND, far: best.long })
          if (plain[1 - k].size) out.push({ sum: plain[1 - k], sign: 1, is: 0, far: best.long })
        }
      }
    }
    for (const j of list) {
      far[j] = Infinity
      came[j] = -1
    }
  }
  return out
}
const AWAY = [0, 0, 0]

// armsOf are the two arms of the cross of a triangle.
function armsOf(on, f, angle, turn) {
  const { points: p, corners } = on
  const n = [0, 0, 0]
  const size = on.area(f, n) || 1
  const [a, b] = [corners[f * 3] * 3, corners[f * 3 + 1] * 3]
  const long = on.long(f * 3) || 1
  const x = [0, 1, 2].map((k) => (p[b + k] - p[a + k]) / long)
  const y = [(n[1] * x[2] - n[2] * x[1]) / size, (n[2] * x[0] - n[0] * x[2]) / size, (n[0] * x[1] - n[1] * x[0]) / size]
  const way = turn[f] - angle[f * 3]
  const [c, s] = [Math.cos(way), Math.sin(way)]
  return [x.map((_, k) => x[k] * c + y[k] * s), x.map((_, k) => -x[k] * s + y[k] * c)]
}

// ---- the sums ------------------------------------------------------------------------------------------------

function assembled(on, { angle, area }, { cut, turn, over }, { sumOf, shiftOf, sector, relations, isAny }, finer, crowded, firm) {
  const { faces, corners, points } = on
  // Unknowns that may be any number come first, then the whole ones.
  const place = new Map()
  const free = []
  const wholes = []
  const known = new Map() // the sum of a corner's number as pairs of an unknown and how often
  const pairsOf = (e, k) => {
    const key = sector[e] ? -(sector[e] * 2 + k) : corners[e] * 2 + k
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
  for (let e = 0; e < faces * 3; e++) for (let k = 0; k < 2; k++) pairsOf(e, k)
  const many = wholes.length
  const sums = new Sums(free.length, faces * 14)
  const mixed = Array.from({ length: many }, () => []) // of each whole one: the others it is in a sum with
  const own = new Float64Array(many * many)
  const right = new Float64Array(free.length)
  const rightWhole = new Float64Array(many)
  const put = (a, m, b, n, much) => {
    if (a >= 0 && b >= 0) {
      if (a === b) sums.add(a, a, m * n * much)
      else sums.add(a, b, (m * n * much) / 2)
    } else if (a >= 0) mixed[-b - 1].push(a, (m * n * much) / 2)
    else if (b >= 0) mixed[-a - 1].push(b, (m * n * much) / 2)
    else own[(-a - 1) * many + (-b - 1)] += m * n * much
  }
  const slope = new Float64Array(6)
  for (let f = 0; f < faces; f++) {
    // How each corner's number changes over the triangle: along the arms of its cross.
    const long = [0, 1, 2].map((k) => on.long(f * 3 + k))
    const [c, s] = [Math.cos(turn[f]), Math.sin(turn[f])]
    for (let k = 0; k < 3; k++) {
      const e = f * 3 + ((k + 1) % 3)
      const [x, y] = [Math.cos(angle[e]) * long[(k + 1) % 3], Math.sin(angle[e]) * long[(k + 1) % 3]]
      const [gx, gy] = [-y / (2 * area[f]), x / (2 * area[f])]
      slope[k * 2] = gx * c + gy * s
      slope[k * 2 + 1] = -gx * s + gy * c
    }
    const fine = finer(f)
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < 3; i++) {
        const a = pairsOf(f * 3 + i, k)
        const much = firm[f] * area[f] * EVEN * fine * slope[i * 2 + k]
        for (let p = 0; p < a.length; p += 2) {
          if (a[p] >= 0) right[a[p]] += much * a[p + 1]
          else rightWhole[-a[p] - 1] += much * a[p + 1]
        }
        for (let j = 0; j < 3; j++) {
          const b = pairsOf(f * 3 + j, k)
          const sum = firm[f] * area[f] * (EVEN * slope[i * 2 + k] * slope[j * 2 + k] + slope[i * 2 + 1 - k] * slope[j * 2 + 1 - k])
          for (let p = 0; p < a.length; p += 2) for (let q = 0; q < b.length; q += 2) put(a[p], a[p + 1], b[q], b[q + 1], sum)
        }
      }
    }
  }
  for (let i = 0; i < free.length; i++) sums.add(i, i, NEVER)
  const places = new Float64Array(free.length * 3)
  free.forEach((v, i) => {
    for (let k = 0; k < 3; k++) places[i * 3 + k] = points[(v >> 1) * 3 + k]
  })
  const solver = sums.solver(places)
  const alone = solver.solve(right)
  // What is left of all of it when only the whole ones are looked at.
  const halves = mixed.map((entries) => solver.half(entries))
  const dense = new Float64Array(free.length)
  const left = new Float64Array(many * many)
  const wants = Float64Array.from(rightWhole)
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
  const valueOf = (pairs, { any, round }) => {
    let sum = 0
    for (let p = 0; p < pairs.length; p += 2) sum += pairs[p + 1] * (pairs[p] >= 0 ? any[pairs[p]] : round[-pairs[p] - 1])
    return sum
  }
  // Sums that have to be so much at least, or just that, as pairs of a whole one and how often.
  const apart = crowded.filter(({ sum }) => [...sum.keys()].every((v) => place.get(v) < 0)).map(({ sum, sign, least, is }) => ({ pairs: [...sum].map(([v, n]) => [-place.get(v) - 1, n * sign]), least, is }))
  const rounding = new Rounding(left, many, apart)
  // roomOf is how much room a triangle has in a grid, in squares: less than nothing where it lies the other way round.
  const roomOf = (f, made) => {
    const [a, b, c] = [0, 1, 2].map((i) => [0, 1].map((k) => valueOf(pairsOf(f * 3 + i, k), made)))
    return ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2
  }
  const laid = (round, edge) => {
    const less = new Float64Array(free.length)
    for (let i = 0; i < many; i++) for (let k = 0; k < mixed[i].length; k += 2) less[mixed[i][k]] += mixed[i][k + 1] * round[i]
    const by = solver.solve(less)
    return { any: alone.map((n, i) => n / edge - by[i]), round }
  }
  return {
    // loose is the grid as it lies when nothing has to be a whole number.
    loose: (edge) => laid(rounding.loose(wants.map((n) => n / edge)), edge),
    // squeezed are the triangles that have next to no room in a grid.
    squeezed: (made, edge) => Array.from({ length: faces }, (_, f) => f).filter((f) => roomOf(f, made) < (SQUEEZED * area[f] * finer(f) ** 2) / edge ** 2),
    // solved finds the grid whose squares are so wide.
    solved(edge) {
      const out = laid(rounding.of(wants.map((n) => n / edge)), edge)
      let squares = 0
      for (let f = 0; f < faces; f++) squares += roomOf(f, out)
      return { ...out, squares }
    },
    write(made) {
      on.on = new Float64Array(on.corners.length * 2)
      on.turn = new Int32Array(on.corners.length)
      on.shift = new Int32Array(on.corners.length * 2)
      for (let e = 0; e < faces * 3; e++) {
        for (let k = 0; k < 2; k++) on.on[e * 2 + k] = valueOf(pairsOf(e, k), made)
        if (!cut[e]) continue
        on.turn[e] = -over[e] & 3
        shiftOf(e).forEach((sum, k) => {
          let value = 0
          for (const [v, n] of relations.plain(sum)) value += n * (place.has(v) ? (place.get(v) >= 0 ? made.any[place.get(v)] : made.round[-place.get(v) - 1]) : 0)
          on.shift[e * 2 + k] = Math.round(value)
        })
      }
    },
  }
}

// ---- whole numbers -------------------------------------------------------------------------------------------

// Rounding finds whole numbers z for which z · S z / 2 - w · z is about as small as can be, and each of the sums `apart` is 1 at
// least, or as much as it says, as far as that goes. What it learns for one w it goes on with for the next, which is much the same.
class Rounding {
  constructor(s, many, apart) {
    Object.assign(this, { s, many, apart })
    this.inverse = many ? inverted(s, many) : null
    this.held = new Set(apart.filter((one) => one.is !== undefined)) // sums that are held at what they have to be: those that would fall together otherwise, too
    this.ways = [true, false] // of rounding, the surest first or the cheapest: the better one is gone on with
  }

  // loose are the numbers for which it is as small as can be, whole or not.
  loose(w) {
    const { many, inverse } = this
    return Float64Array.from({ length: many }, (_, i) => {
      let sum = 0
      for (let j = 0; j < many; j++) sum += inverse[i * many + j] * w[j]
      return sum
    })
  }

  cost(z, w) {
    const { s, many } = this
    let sum = 0
    for (let i = 0; i < many; i++) {
      let row = 0
      for (let j = 0; j < many; j++) row += s[i * many + j] * z[j]
      sum += z[i] * (row / 2 - w[i])
    }
    return sum
  }

  of(w) {
    const { s, many, apart, held, inverse } = this
    if (!many) return new Float64Array(0)
    const isLess = (one, other) => !other || one.wrong.length < other.wrong.length || (one.wrong.length === other.wrong.length && one.much < other.much - 1e-9)
    let best = null
    for (let round = 0; round < 12; round++) {
      let own = null
      for (const surest of this.ways) {
        const z = better(s, w, many, inTurn(inverse, w, many, surest, lastOf(held)), apart)
        const one = { z, surest, much: this.cost(z, w), wrong: apart.filter((sum) => offOf(sum, z) < -0.5) }
        if (isLess(one, own)) own = one
      }
      this.ways = [own.surest]
      if (isLess(own, best)) best = own
      const more = own.wrong.filter((sum) => !held.has(sum))
      if (!more.length) break
      // The nearest ones first: with those apart others often are as well.
      for (const sum of more.slice(0, Math.max(1, Math.ceil(more.length / 2)))) held.add(sum)
    }
    return best.z
  }
}

// offOf is how far a sum is above what it has to be: less than nothing where it falls short, or is not just that.
function offOf({ pairs, least, is }, z) {
  let sum = 0
  for (const [i, n] of pairs) sum += z[i] * n
  return is === undefined ? sum - least : -Math.abs(sum - is)
}

// lastOf gives of some sums that are held those that go together, and of each a number that is in it just once: that one is
// left for the end, when it follows from the others and is a whole one because they are.
function lastOf(held) {
  const own = []
  const last = new Map() // such a number -> what it is, as a Map of the others; '' is a number by itself
  for (const sum of held) {
    let rest = new Map([['', -(sum.is ?? sum.least)]].filter(([, n]) => n))
    for (const [i, n] of sum.pairs) rest = plus(rest, last.get(i) ?? [[i, 1]], n)
    const [found] = [...rest].filter(([i, n]) => i !== '' && Math.abs(n) === 1).sort(([i], [j]) => i - j)
    if (!found) continue
    const [i, n] = found
    rest.delete(i)
    const is = n > 0 ? less(rest) : rest
    for (const [j, other] of last) if (other.has(i)) last.set(j, plus(new Map([...other].filter(([k]) => k !== i)), is, other.get(i)))
    last.set(i, is)
    own.push(sum)
  }
  return { held: own, last: new Set(last.keys()) }
}

// inTurn rounds one number after the other: the one that is nearest to a whole one, or that costs least. The others follow it.
// The sums that are held are so from the beginning, and the numbers `last` come at the end (lastOf).
function inTurn(inverse, w, many, surest, { held, last }) {
  const p = inverse.slice()
  const z = new Float64Array(many)
  for (let i = 0; i < many; i++) for (let j = 0; j < many; j++) z[i] += p[i * many + j] * w[j]
  const row = new Float64Array(many)
  // hold has a sum of the numbers be one that is said, and the others go where it is best then.
  const hold = (sum, value) => {
    row.fill(0)
    for (const [k, n] of sum) for (let j = 0; j < many; j++) row[j] += p[k * many + j] * n
    let own = 0
    let now = 0
    for (const [k, n] of sum) {
      own += row[k] * n
      now += z[k] * n
    }
    // One that follows from those that are held already cannot be moved any more.
    if (!(own > 1e-9 * Math.abs(inverse[sum[0][0] * (many + 1)]))) return
    const by = (value - now) / own
    for (let i = 0; i < many; i++) z[i] += row[i] * by
    for (let i = 0; i < many; i++) {
      const share = row[i] / own
      if (share) for (let j = 0; j < many; j++) p[i * many + j] -= share * row[j]
    }
  }
  for (const { pairs, least, is } of held) hold(pairs, is ?? least)
  const left = new Set([...z.keys()].filter((i) => !last.has(i)))
  const end = [...last]
  while (left.size || end.length) {
    if (!left.size) left.add(end.pop())
    let [k, least] = [-1, Infinity]
    for (const i of left) {
      const off = Math.abs(z[i] - Math.round(z[i]))
      const much = surest ? off : (off * off) / Math.max(p[i * many + i], 1e-12)
      if (much < least) [k, least] = [i, much]
    }
    left.delete(k)
    const value = Math.round(z[k])
    hold([[k, 1]], value)
    z[k] = value
  }
  return z.map(Math.round)
}

// better goes on as long as one more or one less of a number, or of two of them, does better, and nothing falls together by it.
function better(s, w, many, z, apart) {
  const slope = Float64Array.from({ length: many }, (_, i) => {
    let sum = -w[i]
    for (let j = 0; j < many; j++) sum += s[i * many + j] * z[j]
    return sum
  })
  // How far each of the sums is from falling together, and which of them a number is in.
  const sumsWith = Array.from({ length: many }, () => [])
  const room = apart.map((sum) => offOf(sum, z))
  apart.forEach(({ pairs }, k) => pairs.forEach(([i, n]) => sumsWith[i].push([k, n])))
  const isBad = (k, by) => (apart[k].is === undefined ? by < 0 && room[k] + by < 0 : by !== 0 && room[k] === 0)
  const fits = (i, a, j, b) => {
    for (const [k, n] of sumsWith[i]) {
      let by = n * a
      if (j >= 0) for (const [l, m] of sumsWith[j]) if (l === k) by += m * b
      if (isBad(k, by)) return false
    }
    if (j >= 0) for (const [k, n] of sumsWith[j]) {
      let by = n * b
      for (const [l, m] of sumsWith[i]) if (l === k) by += m * a
      if (isBad(k, by)) return false
    }
    return true
  }
  // Of two at once only those are tried that have much to do with one another.
  const pairs = Array.from({ length: many }, (_, i) => {
    const share = (j) => Math.abs(s[i * many + j]) / Math.sqrt(Math.max(s[i * many + i] * s[j * many + j], 1e-30))
    return Array.from({ length: many }, (__, j) => j).filter((j) => j !== i).sort((j, k) => share(k) - share(j) || j - k).slice(0, PAIRS)
  })
  const move = (i, by) => {
    z[i] += by
    for (let j = 0; j < many; j++) slope[j] += s[i * many + j] * by
    for (const [k] of sumsWith[i]) room[k] = offOf(apart[k], z)
  }
  for (let round = 0; round < many * 4; round++) {
    let best = [-1e-7, -1, 0, -1, 0]
    for (let i = 0; i < many; i++) {
      for (const a of [1, -1]) {
        const one = a * slope[i] + s[i * many + i] / 2
        if (one < best[0] && fits(i, a, -1, 0)) best = [one, i, a, -1, 0]
        for (const j of pairs[i]) {
          const by = slope[j] + a * s[i * many + j] > 0 ? -1 : 1
          const both = one - Math.abs(slope[j] + a * s[i * many + j]) + s[j * many + j] / 2
          if (both < best[0] && fits(i, a, j, by)) best = [both, i, a, j, by]
        }
      }
    }
    if (best[1] < 0) break
    move(best[1], best[2])
    if (best[3] >= 0) move(best[3], best[4])
  }
  return z
}

// inverted is the inverse of a matrix that is the same on both sides of its middle. Where some of its unknowns may all move
// together it has none: a little that holds them where they are gives it one.
function inverted(s, many) {
  let mean = 0
  for (let i = 0; i < many; i++) mean += s[i * many + i] / many
  const hold = Math.max(mean, 1e-12) * 1e-6
  const l = new Float64Array(many * many)
  for (let j = 0; j < many; j++) {
    for (let i = j; i < many; i++) {
      let sum = s[i * many + j] + (i === j ? hold : 0)
      for (let k = 0; k < j; k++) sum -= l[i * many + k] * l[j * many + k]
      l[i * many + j] = i === j ? Math.sqrt(Math.max(sum, hold)) : sum / l[j * many + j]
    }
  }
  const out = new Float64Array(many * many)
  const x = new Float64Array(many)
  for (let c = 0; c < many; c++) {
    for (let i = 0; i < many; i++) {
      let sum = i === c ? 1 : 0
      for (let k = 0; k < i; k++) sum -= l[i * many + k] * x[k]
      x[i] = sum / l[i * many + i]
    }
    for (let i = many - 1; i >= 0; i--) {
      let sum = x[i]
      for (let k = i + 1; k < many; k++) sum -= l[k * many + i] * x[k]
      x[i] = sum / l[i * many + i]
      out[i * many + c] = x[i]
    }
  }
  return out
}
