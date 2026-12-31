// drag.js: how far a grab takes what it holds. Each point goes as much of the way as the brush has of it: all in its middle, less and
// less toward its rim. On a way that is longer than the brush is wide the middle would run over what lies ahead of it, and the surface
// would fold. So from there on it goes in small steps, and the brush goes along: what lies ahead is pushed on, what is left behind
// stays, and nothing is ever run over, however far the hand goes.
import { dot } from './vec.js'

const CLOSE = 0.85 // of its length: how much a piece of the surface may be drawn together at one go; at 1 it is folded
const LEANS = 0.6 // how far what comes out of the surface may lean over what lies ahead, against how steeply it comes out
const STEP = 0.15 // of the radius: how far one step goes after that
const APART = 0.06 // of the radius: over what length it is told how much less the rim goes than the middle

// dragged gives where the points go that a grab holds: { ids, by, much }, which they are, how far each goes, three numbers, and how
// strongly it is held. sides are the places where it holds the body, across a mirror one more: { at, by, list, strong }, the points
// under it and how strongly it has each. was are the places of the points before, looks where the surface looks there, fall how a brush
// fades out, r its radius, mask how much each point may be moved, or null. axes are those that it is mirrored over: a brush that comes
// to the middle meets itself there, and goes on along it, as either side would be torn through the other. reach(side, from, to) are
// the points under it between two parts of its way.
export function dragged(sides, { was, looks, fall, r, mask, axes, reach }) {
  const share = Math.min(...sides.map((side) => shareOf(side, { was, looks, fall, r })))
  // placeOf is where a side is after so much of its way.
  const placeOf = ({ at, by }, part) => at.map((n, k) => (axes.includes(k) && n * (n + by[k] * part) < 0 ? 0 : n + by[k] * part))
  const ahead = share < 1 ? sides.map((side) => reach(side, placeOf(side, share), placeOf(side, 1))) : []
  const ids = [...new Set([...sides.map(({ list }) => list), ...ahead].flat())]
  const slot = new Map(ids.map((i, n) => [i, n]))
  const count = ids.length
  const by = new Float64Array(count * 3)
  const much = new Float64Array(count)
  // Where two sides have a point it is moved between them.
  const [sum, way] = [new Float64Array(count), new Float64Array(count * 3)]
  const has = (n, f, to) => {
    if (!(f > 0)) return
    sum[n] += f
    if (f > much[n]) much[n] = f
    for (let k = 0; k < 3; k++) way[n * 3 + k] += to[k] * f * f
  }
  const go = (part) => {
    for (let n = 0; n < count; n++) {
      if (!sum[n]) continue
      for (let k = n * 3; k < n * 3 + 3; k++) by[k] += (way[k] / sum[n]) * part
    }
    sum.fill(0)
    way.fill(0)
  }
  for (const side of sides) side.list.forEach((i, l) => has(slot.get(i), side.strong[l], side.by))
  go(share)
  const step = (STEP * r) / Math.sqrt(dot(sides[0].by, sides[0].by))
  for (let from = share; from < 1 - 1e-9; from += step) {
    const part = Math.min(step, 1 - from)
    for (const side of sides) {
      const [x, y, z] = placeOf(side, from + part / 2)
      const [a, b] = [placeOf(side, from), placeOf(side, from + part)]
      const goes = b.map((n, k) => (n - a[k]) / part)
      // All are asked, as one side may have pushed some under the other.
      for (let n = 0; n < count; n++) {
        const i = ids[n]
        const [dx, dy, dz] = [was[i * 3] + by[n * 3] - x, was[i * 3 + 1] + by[n * 3 + 1] - y, was[i * 3 + 2] + by[n * 3 + 2] - z]
        const far = Math.sqrt(dx * dx + dy * dy + dz * dz)
        if (far < r) has(n, fall(far / r) * (mask ? mask[i] : 1), goes)
      }
    }
    go(part)
  }
  return { ids, by, much }
}

// shareOf is how much of the way can be gone at one go. What draws the surface together is how much less far a point goes than the one
// behind it, along the surface. Where the way leads out of that, it leans over before it lies on itself.
function shareOf({ at, by, list }, { was, looks, fall, r }) {
  let most = 0
  for (const i of list) {
    const [x, y, z] = [was[i * 3] - at[0], was[i * 3 + 1] - at[1], was[i * 3 + 2] - at[2]]
    const far = Math.sqrt(x * x + y * y + z * z)
    if (far >= r || far < r * 1e-6) continue
    const [u, v, w] = [looks[i * 3], looks[i * 3 + 1], looks[i * 3 + 2]]
    const up = x * u + y * v + z * w
    const out = by[0] * u + by[1] * v + by[2] * w
    const along = by[0] * x + by[1] * y + by[2] * z - out * up // times far
    const flat = Math.sqrt(Math.max(0, far * far - up * up))
    const goes = along - LEANS * Math.abs(out) * flat
    if (goes <= 0) continue
    const less = (fall(far / r) - fall(Math.min(1, far / r + APART))) / (APART * r)
    most = Math.max(most, (less * goes) / far)
  }
  return most > CLOSE ? CLOSE / most : 1
}
