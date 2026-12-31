// relax.js: evens the points of a body out between those beside them. A body that keeps its form while that is done, on its own
// surface or on another one, keeps its open rims as well: their points spread along them, and are not drawn together.
import { MIRROR, acrossOf, alike, axesOf } from '../across.js'
import { areaVector, pointOf } from '../body.js'
import { middleOf, rimsOf, somePoints } from '../draft.js'
import { netOf, other } from '../net.js'
import { through } from '../path.js'
import { add, distance, dot, mix, mul, sub, unit } from '../vec.js'
import { ON, meant, surfaceIn } from './shift.js'

const CORNER = 0.42 // the cosine of the turn from which a rim has a corner, which stays: of a band of six faces it turns by less
const FINE = 8 // pieces between two points of a rim, as the curve through them goes

export const relax = {
  label: 'Relax',
  about: 'evens points out between those beside them: takes dents and crowding away after moving things about. What is not chosen stays, and holds the rest',
  fields: {
    select: { kind: 'select', of: null, needed: true, about: 'which faces, edges or points; without keep or on all of a body draws it together a little' },
    times: { kind: 'count', of: 5, min: 1, max: 200, about: 'how often: the more, the smoother' },
    part: { kind: 'part', of: 0.5, about: 'how far each goes at a time' },
    keep: { kind: 'flag', of: false, about: 'has them slide over the surface only, so that the form stays and just the faces get even. Open rims stay too: their points spread along them, and their corners stay' },
    on: { ...ON, about: `${ON.about}. Open rims stay as with keep` },
    mirror: MIRROR,
  },
  make: (of, { select, times: often, part, keep, on, mirror }, context) => {
    const net = netOf(of)
    const own = somePoints(of, select)
    const sides = axesOf(mirror).map((axis) => ({ axis, across: acrossOf(of, axis) }))
    // What is chosen on one side is meant on the other one as well.
    for (const { across } of sides) across.forEach((j, i) => j >= 0 && (own[i] = own[j] = Math.max(own[i], own[j])))
    const ids = meant(own)
    const lie = surfaceIn(of, ids, on, context)
    const points = Array.from(of.points)
    const at = (i) => pointOf(points, i)
    const put = (i, p) => ([points[i * 3], points[i * 3 + 1], points[i * 3 + 2]] = p)
    const rims = on || keep ? new Rims(of, own, sides) : null
    // Without a surface that is kept a point on an open rim goes to the middle of those beside it on the rim.
    const beside = ids.map((i) => {
      if (rims?.has(i)) return []
      const open = net.at(i).filter((e) => net.edges[e].faces.length === 1)
      return (open.length ? open : net.at(i)).map((e) => other(net.edges[e], i))
    })
    for (let k = 0; k < often; k++) {
      const next = ids.map((i, n) => {
        const p = at(i)
        const along = rims?.has(i)
        if (!along && !beside[n].length) return p
        let by = along ? sub(rims.next(i, part * own[i]), p) : mul(sub(middleOf(points, beside[n]), p), part * own[i])
        if (keep && !along) {
          const look = unit(net.around(i).reduce((sum, f) => add(sum, areaVector(points, of.faces[f])), [0, 0, 0]), [0, 0, 0])
          by = sub(by, mul(look, dot(by, look)))
        }
        return lie ? lie(i, add(p, by), p) : add(p, by)
      })
      rims?.settle()
      ids.forEach((i, n) => put(i, next[n]))
      for (const { axis, across } of sides) alike(across, axis, at, put)
    }
    return { ...of, points }
  },
}

// Rims are the open rims of a body as curves that their points go along. Corners stay, and so do the ends of one that is not
// closed, points where two rims meet, and those in the middle between two sides that are the same.
class Rims {
  constructor(of, own, sides) {
    this.known = new Map() // a point -> { rim, n }: which it is of its rim
    const all = rimsOf(of)
    const times = new Map()
    for (const { points } of all) for (const i of points) times.set(i, (times.get(i) ?? 0) + 1)
    this.rims = all.map(({ points, closed }) => {
      const places = points.map((i) => pointOf(of.points, i))
      const curve = through(places, { closed, parts: FINE })
      const line = closed ? [...curve, curve[0]] : curve
      const far = [0]
      for (let k = 1; k < line.length; k++) far.push(far[k - 1] + distance(line[k], line[k - 1]))
      const many = points.length
      const each = line.length > many + 1 ? FINE : 1
      const stays = points.map((i, n) => {
        if ((!closed && (n === 0 || n === many - 1)) || times.get(i) > 1 || !(own[i] > 0)) return true
        if (sides.some(({ across }) => across[i] === i)) return true
        const [before, after] = [places[(n + many - 1) % many], places[(n + 1) % many]]
        return netOf(of).at(i).length < 3 || dot(unit(sub(places[n], before), [0, 0, 0]), unit(sub(after, places[n]), [0, 0, 0])) < CORNER
      })
      const rim = { closed, line, far, long: far.at(-1), stays, now: points.map((_, n) => far[n * each]) }
      points.forEach((i, n) => this.known.set(i, { rim, n }))
      return rim
    })
  }

  has = (i) => this.known.has(i)

  // next is where a point goes that much of the way to the middle between those beside it on its rim.
  next(i, part) {
    const { rim, n } = this.known.get(i)
    const { now, long, closed, stays } = rim
    const many = now.length
    rim.after ??= now.slice()
    if (!stays[n]) {
      const before = n ? now[n - 1] : now[many - 1] - long
      const after = n < many - 1 ? now[n + 1] : now[0] + long
      rim.after[n] = now[n] + ((before + after) / 2 - now[n]) * part
    }
    return placeAt(rim, closed ? ((rim.after[n] % long) + long) % long : rim.after[n])
  }

  settle() {
    for (const rim of this.rims) if (rim.after) Object.assign(rim, { now: rim.after, after: null })
  }
}

// placeAt is the place of a curve so far along it.
function placeAt({ line, far }, want) {
  let [low, high] = [0, far.length - 1]
  while (high - low > 1) {
    const half = (low + high) >> 1
    if (far[half] <= want) low = half
    else high = half
  }
  const long = far[high] - far[low]
  return mix(line[low], line[high], long > 0 ? (want - far[low]) / long : 0)
}
