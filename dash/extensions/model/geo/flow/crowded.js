// crowded.js: finds what a grid (grid.js) could lose when its numbers are rounded: two lines or poles that lie close to one another,
// and limbs so thin that only a few squares go round them.
import { plus, turnedSums } from './sums.js'
import { back, faceOf, next } from './triangles.js'

const TUBE = 5.5 // squares: a limb that is no further round than that is seen to
const THIN = 0.85 // radians by which a face bends round where a limb may be so thin
const ROUND = 4 // squares that go round a limb at least

// crowdedOn finds lines that run closely beside one another, as the two edges of a thin wall do, and poles that lie close to
// others: rounded they could come to lie on one line of the grid, or in one place, and what is between them would be gone. It
// gives sums that have to be 1 at least: { sum, sign, least }. reach(f) is how near is close.
export function crowdedOn(on, { angle }, { turn, over }, { sumOf, relations, isAny }, poles, reach) {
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
    const key = keyOf(plain[k], sign)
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
export function tubesOn(on, frames, open, all, wide, bends) {
  const { count } = on
  const known = new Set()
  const out = []
  const search = new Around(on, frames.looks)
  const near = new Uint8Array(count) // points close to one that was looked at already
  for (let i = 0; i < count; i++) {
    if (on.at[i] < 0 || near[i]) continue
    const f = faceOf(on.at[i])
    if (Math.abs(bends(f)) * wide(f) < THIN) continue
    const list = search.outwards(i, wide(f) * TUBE * 0.6)
    for (const j of list) if (search.far[j] < wide(f) * 0.4) near[j] = 1
    const met = search.met(i, f, list, wide(f) * TUBE)
    if (met) out.push(...bandOf(on, frames, open, all, search, i, met, known))
    search.clear(list)
  }
  return out
}

// bandOf is what the way round a limb has to be in the grid: as many squares as it takes, and none to the side.
function bandOf(on, { angle }, { turn, over }, { sumOf, relations, isAny }, search, i, met, known) {
  const [one, two] = [wayBack(on, search.came, met.j), wayBack(on, search.came, met.l)]
  const way = [...one, [met.a, met.b], ...two.map(([c, d]) => [d, c]).reverse()]
  const { sum, turns } = alongWay(on, over, sumOf, way)
  const plain = sum.map((each) => relations.plain(each))
  if ((turns & 3) !== 0 || plain.some((each) => [...each.keys()].some(isAny))) return []
  const u = search.ahead(i, search.first[met.j] || met.j)
  const [x, y] = armsOf(on, faceOf(way[0][0]), angle, turn).map((arm) => arm[0] * u[0] + arm[1] * u[1] + arm[2] * u[2])
  const k = Math.abs(x) >= Math.abs(y) ? 0 : 1
  const sign = Math.sign(k ? y : x)
  const key = keyOf(plain[k], sign)
  if (!plain[k].size || known.has(key)) return []
  known.add(key)
  return [{ sum: plain[k], sign, least: ROUND, far: met.long }, ...(plain[1 - k].size ? [{ sum: plain[1 - k], sign: 1, is: 0, far: met.long }] : [])]
}

const keyOf = (sum, sign) => [...sum].sort((s, t) => s[0] - t[0]).map(([v, n]) => `${v}:${n * sign}`).join()

// Around goes from a point outwards over a surface, until two ways meet that went off to opposite sides: they go round a limb then.
class Around {
  constructor(on, looks) {
    Object.assign(this, { on, looks })
    this.far = new Float64Array(on.count).fill(Infinity)
    this.came = new Int32Array(on.count).fill(-1) // the edge over which one came to a point, twice, and one more for the other way
    this.first = new Int32Array(on.count) // the first point on the way to one
  }

  ahead(i, j) {
    const { points: p } = this.on
    return [0, 1, 2].map((k) => p[j * 3 + k] - p[i * 3 + k])
  }

  // outwards are the points that are no further than that.
  outwards(i, reach) {
    const { on, far, came, first } = this
    const list = [i]
    far[i] = 0
    for (const j of list) {
      for (const [a, b] of stepsAt(on, j)) {
        const l = on.corners[b]
        const to = far[j] + on.far(j, l)
        if (to >= far[l] - 1e-12 || to > reach) continue
        far[l] = to
        came[l] = a * 2 + (b === next(a) ? 0 : 1)
        first[l] = j === i ? l : first[j]
        list.push(l)
      }
    }
    return list
  }

  // met is the shortest way round, no longer than that: { long, a, b, j, l }, a and b being the corners of the edge from j to l where
  // the two ways meet.
  met(i, f, list, reach) {
    const { on, far, came } = this
    const n = [0, 1, 2].map((k) => this.looks[f * 3 + k])
    let best = null
    for (const j of list) {
      for (const [a, b] of stepsAt(on, j)) {
        const l = on.corners[b]
        const long = far[j] + far[l] + on.far(j, l)
        if (!(j < l && long < reach) || (best && long >= best.long) || came[l] === a * 2 + (b === next(a) ? 0 : 1)) continue
        if (j !== i && this.isBehind(n, a) && this.isApart(i, j, l)) best = { long, a, b, j, l }
      }
    }
    return best
  }

  // On the far side of a limb the surface looks the other way.
  isBehind(n, e) {
    const other = this.on.area(faceOf(e), AWAY)
    return AWAY[0] * n[0] + AWAY[1] * n[1] + AWAY[2] * n[2] <= -0.5 * other
  }

  isApart(i, j, l) {
    const [u, v] = [this.ahead(i, this.first[j]), this.ahead(i, this.first[l])]
    return u[0] * v[0] + u[1] * v[1] + u[2] * v[2] <= -0.5 * Math.hypot(...u) * Math.hypot(...v)
  }

  clear(list) {
    for (const j of list) {
      this.far[j] = Infinity
      this.came[j] = -1
    }
  }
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
