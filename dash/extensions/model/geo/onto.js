// onto.js: places on the surface of a body for what is set there, a bolt or a lamp: each where the surface is, turned with it. They are
// some that somebody names, or follow a pattern on one of its sides: its corners, a row, all round its edges, a ring, a grid.
import { RAD, add, areaWithin, boxOf, clamp, cross, dot, length, mul, sub, unit } from './vec.js'

// The sides of a thing as one stands before each: the way that it looks, and what is up there.
export const FACING = {
  front: { way: [0, 0, 1], up: [0, 1, 0] },
  back: { way: [0, 0, -1], up: [0, 1, 0] },
  left: { way: [-1, 0, 0], up: [0, 1, 0] },
  right: { way: [1, 0, 0], up: [0, 1, 0] },
  top: { way: [0, 1, 0], up: [0, 0, -1] },
  bottom: { way: [0, -1, 0], up: [0, 0, 1] },
}

export const PATTERNS = {
  corners: 'one in each of its corners',
  edges: 'all along its edges, one in each corner too',
  row: 'side by side',
  column: 'one above the other',
  ring: 'in a circle',
  grid: 'in rows and columns',
}

// What `onto` of an object says, and the tool attach: how it is set on the surface of another.
export const ONTO = {
  object: { kind: 'object', needed: true, about: 'what it is set on: an object, or a group with all in it' },
  side: { kind: 'text', most: 60, of: null, about: 'on which side of that, or on several, such as "left right": front (when left out), back, left, right, top, bottom' },
  faces: { kind: 'select', of: null, about: 'on these faces of it instead, chosen as mesh chooses them, such as { "tag": "panel" } or { "near": [0, 0.3, 0.2] }: the pattern follows their outline' },
  at: { kind: 'spots', of: null, about: 'where: [right, up] from the middle of that side, or [x, y, z] in the scene, and the surface next to it is what it stands on; on a person also a name, such as "left lobe of the ear". A list for several' },
  pattern: { kind: 'choice', from: Object.keys(PATTERNS), of: null, about: `instead of at: ${Object.entries(PATTERNS).map(([name, about]) => `${name} (${about})`).join(', ')}` },
  inset: { kind: 'length', of: null, about: 'how far a pattern stays from the edges of that side. Left out: so far that what stands there does not reach over them, and 0 for what belongs to a corner or an edge' },
  count: { kind: 'counts', of: null, about: 'how many a pattern has: in a row or a ring, along each edge, or [across, up]' },
  spacing: { kind: 'length', some: true, of: null, about: 'instead of count: about how far from one to the next' },
  radius: { kind: 'length', some: true, of: null, about: 'of a ring' },
  align: { kind: 'text', most: 60, of: null, about: 'where a row, a column or a ring lies on that side, such as "top"; for corners and edges, which of them, such as "top bottom"' },
  outward: { kind: 'flag', of: null, about: 'true turns each so that its top looks out of the middle of that side: for what belongs to a corner or an edge' },
  turn: { kind: 'turn', single: true, of: null, about: 'turned as it stands there, by degrees: a number about the way that it looks, or [x, y, z]' },
  gap: { kind: 'offset', of: 0, about: 'how far it stands off the surface; less than 0 sinks it in' },
  foot: { kind: 'choice', from: ['back', 'bottom'], of: null, about: 'which side of it lies on the surface. Left out: the back of a ready part and of what is flat, the bottom of what stands, such as a cylinder' },
}

const SHARP = 25 // degrees that an outline turns where it has a corner

// seatOn is how something stands on a surface: a matrix that puts its front where the surface looks, its top as near to `up` as that goes.
export function seatOn(at, looks, up = [0, 1, 0]) {
  const z = unit(looks)
  const flat = (way) => sub(way, mul(z, dot(way, z)))
  const first = flat(up)
  // On what lies flat the top goes to the back, as one sees it from the front.
  const y = unit(length(first) > 0.05 ? first : flat([0, 0, z[1] >= 0 ? -1 : 1]))
  return [...cross(y, z), 0, ...y, 0, ...z, 0, ...at, 1]
}

// sideOf is a side of some places as a board. axes are the ways that the body itself lies, so that one that stands askew has its own sides.
export function sideOf(points, side, axes) {
  const nearest = (to, but) => {
    const [best] = axes.filter((axis) => !but.includes(axis)).map((axis) => ({ axis, much: dot(axis, to) })).sort((a, b) => Math.abs(b.much) - Math.abs(a.much))
    return { axis: best.axis, way: mul(best.axis, best.much < 0 ? -1 : 1) }
  }
  const way = nearest(FACING[side].way, [])
  return boardOf(points, way.way, nearest(FACING[side].up, [way.axis]).way)
}

// boardOf is what of some places looks some way, as a board: its middle, what is right and up on it, where it looks, how wide, high and deep
// it is. outline is the line round it, each point [right, up] from the middle; without one it is the whole rectangle.
export function boardOf(points, way, upright = [0, 1, 0], faces = null) {
  const seat = seatOn([0, 0, 0], way, upright)
  const [right, up, out] = [seat.slice(0, 3), seat.slice(4, 7), seat.slice(8, 11)]
  const box = boxOf(points.flatMap((p) => [dot(p, right), dot(p, up), dot(p, out)]))
  const mid = [0, 1, 2].map((k) => (box.min[k] + box.max[k]) / 2)
  const board = { middle: add(mul(right, mid[0]), add(mul(up, mid[1]), mul(out, mid[2]))), right, up, way: out, wide: box.max[0] - box.min[0], high: box.max[1] - box.min[1], deep: box.max[2] - box.min[2] }
  if (faces) board.outline = outlineOf(points.map((p) => [dot(p, right) - mid[0], dot(p, up) - mid[1]]), faces)
  return board
}

// onBoard is a place as [right, up, out] from a board's middle, and offBoard such a one as a place.
export const onBoard = ({ middle, right, up, way }, p) => [right, up, way].map((axis) => dot(sub(p, middle), axis))
export const offBoard = ({ middle, right, up, way }, [u, v, w = 0]) => add(middle, add(mul(right, u), add(mul(up, v), mul(way, w))))

// outlineOf is the line round some faces that lie flat, the longest one where there are several, without the points that do not turn it.
function outlineOf(points, faces) {
  const next = new Map()
  const lines = new Set(faces.flatMap((face) => face.map((a, i) => `${a} ${face[(i + 1) % face.length]}`)))
  for (const line of lines) {
    const [a, b] = line.split(' ')
    if (!lines.has(`${b} ${a}`)) next.set(a, [...(next.get(a) ?? []), b])
  }
  let best = []
  while (next.size) {
    const [start] = next.keys()
    const loop = []
    for (let at = start; next.has(at); ) {
      loop.push(points[at])
      const to = next.get(at).pop()
      if (!next.get(at).length) next.delete(at)
      at = to
    }
    if (loop.length > 2 && Math.abs(areaWithin(loop)) > Math.abs(areaWithin(best))) best = loop
  }
  const turns = best.filter((p, i) => Math.abs(turnAt(best, i)) > 0.5)
  const line = turns.length > 2 ? turns : best
  return areaWithin(line) < 0 ? line.reverse() : line
}

// turnAt is how much a line that closes turns at one of its points, in degrees, to the left.
function turnAt(line, i) {
  const [a, b, c] = [line.at(i - 1), line[i], line[(i + 1) % line.length]]
  const [p, q] = [[b[0] - a[0], b[1] - a[1]], [c[0] - b[0], c[1] - b[1]]]
  return Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1]) / RAD
}

// within is a line that closes, moved inwards by so much.
function within(line, by) {
  if (!by) return line
  const normals = line.map((a, i) => {
    const b = line[(i + 1) % line.length]
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [-(b[1] - a[1]) / long, (b[0] - a[0]) / long]
  })
  return line.map((p, i) => {
    const [a, b] = [normals.at(i - 1), normals[i]]
    const k = by / Math.max(1 + a[0] * b[0] + a[1] * b[1], 0.2)
    return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k]
  })
}

const evenly = (from, to, n) => (n < 2 ? [(from + to) / 2] : Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1)))
const short = (n) => Number(n.toPrecision(3))

export const LYING = ['top', 'bottom', 'left', 'right', 'center', 'centre']

// spotsOf are the places of a pattern on a board: each { at: [right, up], turn }, turn being how far round what stands there goes for its top
// to look out of the middle. inset is how far they stay from its edges; count how many there are, along each edge, or [across, up];
// spacing how far about one is from the next, where no count is said; align where a row, a column or a ring lies, or along which edges.
export function spotsOf(board, { pattern, inset = 0, count, spacing, radius, align = '' }) {
  const [a, b] = [board.wide / 2 - inset, board.high / 2 - inset]
  if (a < -1e-9 || b < -1e-9) throw new Error(`an inset of ${inset} leaves nothing of a side that is ${short(board.wide)} by ${short(board.high)} m`)
  const words = align.toLowerCase().split(/[\s,]+/).filter(Boolean)
  const strange = words.filter((word) => !LYING.includes(word))
  if (strange.length) throw new Error(`align takes ${LYING.slice(0, 5).join(', ')} here, not ${strange.join(' ')}`)
  const has = (word) => words.includes(word)
  const [u, v] = [has('left') ? -1 : has('right') ? 1 : 0, has('bottom') ? -1 : has('top') ? 1 : 0]
  const [across, up] = [count].flat()
  // many is how many go on a length: as many as are said, or as fit it.
  const many = (long, said, least = 1) => Math.max(said ?? (spacing ? Math.max(1, Math.round(long / spacing)) + 1 : 3), least)
  const still = (at) => ({ at, turn: 0 })
  if (pattern === 'row') return evenly(-a, a, many(2 * a, across)).map((x) => still([x, v * b]))
  if (pattern === 'column') return evenly(b, -b, many(2 * b, across)).map((y) => still([u * a, y]))
  if (pattern === 'grid') return evenly(b, -b, many(2 * b, up ?? (spacing ? undefined : across))).flatMap((y) => evenly(-a, a, many(2 * a, across)).map((x) => still([x, y])))
  if (pattern === 'ring') {
    const r = radius ?? Math.min(a, b)
    const n = across ?? (spacing ? Math.max(3, Math.round((2 * Math.PI * r) / spacing)) : 6)
    const middle = [u * Math.max(a - r, 0), v * Math.max(b - r, 0)]
    return Array.from({ length: n }, (_, i) => ({ at: [middle[0] + Math.sin((i / n) * 360 * RAD) * r, middle[1] + Math.cos((i / n) * 360 * RAD) * r], turn: (-i / n) * 360 }))
  }
  if (board.outline?.length > 2) return alongOutline(board.outline, { pattern, inset, across, spacing })
  const corners = [[a, b], [-a, b], [-a, -b], [a, -b]].map((at, i) => ({ at, turn: i * 90 })) // prettier-ignore
  if (pattern === 'corners') return corners.filter(({ at }) => (!u || Math.sign(at[0]) === u) && (!v || Math.sign(at[1]) === v))
  // Along its edges: the corners once, each with the edge that goes before it.
  const edges = [['top', corners[0], corners[1], across], ['left', corners[1], corners[2], up ?? (spacing ? undefined : across)], ['bottom', corners[2], corners[3], across], ['right', corners[3], corners[0], up ?? (spacing ? undefined : across)]] // prettier-ignore
  const out = []
  for (const [name, from, to, said] of edges) {
    if (words.length && !has(name)) continue
    const n = many(Math.hypot(to.at[0] - from.at[0], to.at[1] - from.at[1]), said)
    for (const t of n < 2 ? [0.5] : evenly(0, 1, n)) {
      const at = [from.at[0] + (to.at[0] - from.at[0]) * t, from.at[1] + (to.at[1] - from.at[1]) * t]
      if (!out.some((one) => Math.hypot(one.at[0] - at[0], one.at[1] - at[1]) < 1e-6)) out.push({ at, turn: from.turn })
    }
  }
  return out
}

// alongOutline are the corners of an outline, or places all along it, from corner to corner; one without corners has them evenly round it.
function alongOutline(outline, { pattern, inset, across, spacing }) {
  const line = within(outline, inset)
  const isCorner = line.map((_, i) => Math.abs(turnAt(outline, i)) > SHARP)
  const outward = (p, q) => Math.atan2(-(q[1] - p[1]), -(q[0] - p[0])) / RAD
  const corners = line.flatMap((_, i) => (isCorner[i] ? [i] : []))
  if (pattern === 'corners') return corners.map((i) => ({ at: line[i], turn: 90 * Math.round((Math.atan2(line[i][1], line[i][0]) / RAD - 45) / 90) }))
  const stretches = corners.length ? corners.map((i, k) => [i, corners[(k + 1) % corners.length]]) : [[0, 0]]
  return stretches.flatMap(([from, to]) => {
    const way = [line[from]]
    for (let i = (from + 1) % line.length; ; i = (i + 1) % line.length) {
      way.push(line[i])
      if (i === to) break
    }
    const long = way.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - way[i][0], p[1] - way[i][1]), 0)
    // The last one of a stretch is the first of the next.
    const gaps = Math.max(1, spacing ? Math.round(long / spacing) : corners.length ? (across ?? 3) - 1 : (across ?? 12))
    return Array.from({ length: gaps }, (_, i) => {
      let left = (long * i) / gaps
      for (let k = 1; k < way.length; k++) {
        const step = Math.hypot(way[k][0] - way[k - 1][0], way[k][1] - way[k - 1][1])
        if (left <= step || k === way.length - 1) {
          const t = step ? left / step : 0
          return { at: [way[k - 1][0] + (way[k][0] - way[k - 1][0]) * t, way[k - 1][1] + (way[k][1] - way[k - 1][1]) * t], turn: outward(way[k - 1], way[k]) }
        }
        left -= step
      }
      return { at: way[0], turn: 0 }
    })
  })
}

// settled is a spot for what is so wide and high there, { wide, high, off }. Where the surface under it is flat for the most part it stands
// as the spot does, and at a rounded edge as the flat face beside that does, of which it has most; on folds and bumps it takes the mean way that
// all of it under that looks, and comes up as far as that stands out.
export function settled(reach, spot, { wide, high, off = [0, 0] }) {
  if (!spot.at || !(wide > 0) || !(high > 0)) return spot
  const seat = seatOn(spot.at, spot.looks, spot.up)
  const [right, up, out] = [seat.slice(0, 3), seat.slice(4, 7), seat.slice(8, 11)]
  const far = Math.max(wide, high)
  const turn = (spot.turn ?? 0) * RAD
  const under = (steps) =>
    steps.flatMap((u) => steps.map((v) => {
      const [x, y] = [off[0] + u * wide * 0.42, off[1] + v * high * 0.42]
      const from = add(spot.at, add(mul(right, x * Math.cos(turn) - y * Math.sin(turn)), add(mul(up, x * Math.sin(turn) + y * Math.cos(turn)), mul(out, far))))
      const found = reach.meet(from, mul(out, -1))
      return found && Math.abs(found.far - far) < far * 0.5 && dot(found.looks, out) > 0.4 ? found : null
    })).filter(Boolean) // prettier-ignore
  const met = under([-1, 0, 1])
  const isAlike = (way) => ({ looks }) => dot(looks, way) > Math.cos(3 * RAD)
  const alike = met.filter(isAlike(out)).length
  if (met.length < 5 || alike * 2 > met.length) return spot
  // A flat face has many places in one plane, where what is bent has a line of them at the most.
  const close = under([-1, -0.5, 0, 0.5, 1])
  const own = close.filter(isAlike(out)).length
  const flat = close.map((one) => ({ one, many: close.filter((other) => isAlike(one.looks)(other) && Math.abs(dot(sub(other.at, one.at), one.looks)) < far * 0.01).length, near: dot(one.looks, out) }))
  const [best] = flat.sort((a, b) => b.many - a.many || b.near - a.near)
  if (best.many >= 8 && best.many >= own * 1.5) return { ...spot, looks: best.one.looks, at: add(spot.at, mul(best.one.looks, dot(sub(best.one.at, spot.at), best.one.looks))) }
  const looks = unit(met.reduce((sum, one) => add(sum, one.looks), [0, 0, 0]))
  const rise = met.reduce((sum, one) => sum + dot(sub(one.at, spot.at), looks), 0) / met.length
  return { ...spot, looks, at: add(spot.at, mul(looks, Math.max(0, rise))) }
}

// landed is where a spot of a board is on the surface: { at, looks }, or null where there is nothing. reach meets what is there (Reach); a
// surface that looks nearly as the board does is taken to look so.
export function landed(reach, board, at) {
  const found = reach.meet(offBoard(board, [...at, board.deep / 2 + Math.max(board.deep, board.wide, board.high) * 0.05 + 0.001]), mul(board.way, -1))
  return found && { at: found.at, looks: Math.acos(clamp(dot(found.looks, board.way), -1, 1)) < 4 * RAD ? board.way : found.looks }
}
