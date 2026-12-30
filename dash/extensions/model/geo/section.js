// section.js: a body cut open by a plane, to look into it: what is left of its mesh, and the faces that the cut would have.
// A plane is { at, way }: what lies on the side that `way` points to goes.
import earcut from '../vendor/earcut.js'
import { add, cross, distance, dot, mul, sub, unit } from './vec.js'

const sideOf = ({ at, way }, p) => dot(sub(p, at), way)

// left gives what a plane leaves of a mesh: { lists, index, runs }. lists are arrays of numbers for each corner, [{ list,
// wide }], the places first; corners that the cut makes lie between two others.
export function left({ lists, index, runs = null }, plane) {
  const [{ list: places }] = lists
  const count = places.length / 3
  const far = new Float64Array(count)
  for (let i = 0; i < count; i++) far[i] = sideOf(plane, [places[i * 3], places[i * 3 + 1], places[i * 3 + 2]])
  const more = lists.map(() => [])
  const known = new Map()
  let next = count
  const between = (a, b) => {
    const key = a < b ? a * count + b : b * count + a
    if (known.has(key)) return known.get(key)
    const t = far[a] / (far[a] - far[b])
    lists.forEach(({ list, wide }, i) => {
      for (let k = 0; k < wide; k++) more[i].push(list[a * wide + k] + (list[b * wide + k] - list[a * wide + k]) * t)
    })
    known.set(key, next)
    return next++
  }
  const out = []
  const parts = []
  for (const run of runs ?? [{ start: 0, count: index.length }]) {
    const from = out.length
    for (let i = run.start; i < run.start + run.count; i += 3) {
      const face = [index[i], index[i + 1], index[i + 2]]
      const gone = face.map((n) => far[n] >= 0)
      if (gone.every(Boolean)) continue
      if (!gone.some(Boolean)) {
        out.push(...face)
        continue
      }
      const rest = face.flatMap((a, k) => {
        const b = face[(k + 1) % 3]
        const own = gone[k] ? [] : [a]
        return gone[k] === gone[(k + 1) % 3] ? own : [...own, between(a, b)]
      })
      for (let k = 1; k < rest.length - 1; k++) out.push(rest[0], rest[k], rest[k + 1])
    }
    parts.push({ ...run, start: from, count: out.length - from })
  }
  // Only the corners that are still there go on.
  const at = new Int32Array(next).fill(-1)
  const kept = []
  const small = Uint32Array.from(out, (n) => (at[n] < 0 ? (at[n] = kept.push(n) - 1) : at[n]))
  const rest = lists.map(({ list, wide }, i) => {
    const own = new Float32Array(kept.length * wide)
    kept.forEach((n, k) => {
      for (let j = 0; j < wide; j++) own[k * wide + j] = n < count ? list[n * wide + j] : more[i][(n - count) * wide + j]
    })
    return { list: own, wide }
  })
  return { lists: rest, index: small, runs: parts }
}

// cutFace is where a plane goes through a body: { loops, triangles, area }: the lines round it, and the face that fills
// them, three places a triangle, looking the way of the plane. corners are the body's triangles and points its places. A body
// that is not closed has lines that do not close, and those are not filled.
export function cutFace(points, corners, plane) {
  const count = points.length / 3
  const far = new Float64Array(count)
  const place = (i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]]
  for (let i = 0; i < count; i++) far[i] = sideOf(plane, place(i))
  const at = new Map()
  const crossing = (a, b) => {
    const key = a < b ? a * count + b : b * count + a
    if (!at.has(key)) at.set(key, add(place(a), mul(sub(place(b), place(a)), far[a] / (far[a] - far[b]))))
    return key
  }
  // Each triangle that the plane goes through has one line of it, from where its edge comes in to where it goes out.
  const after = new Map()
  for (const face of corners) {
    let [from, to] = [null, null]
    for (let k = 0; k < 3; k++) {
      const [a, b] = [face[k], face[(k + 1) % 3]]
      if (far[a] < 0 === far[b] < 0) continue
      if (far[a] < 0) to = crossing(a, b)
      else from = crossing(a, b)
    }
    if (from === null) continue
    if (after.has(from)) after.get(from).push(to)
    else after.set(from, [to])
  }
  // A line that does not close is followed from its beginning.
  const ends = new Set([...after.values()].flat())
  const starts = [...after].sort(([a], [b]) => ends.has(a) - ends.has(b))
  const loops = []
  for (const [start, list] of starts) {
    while (list.length) {
      const loop = [start]
      let key = list.pop()
      while (key !== start && after.get(key)?.length) {
        loop.push(key)
        key = after.get(key).pop()
      }
      loops.push({ closed: key === start, points: (key === start ? loop : [...loop, key]).map((one) => at.get(one)) })
    }
  }
  return { loops, ...filled(loops.filter(({ closed, points: own }) => closed && own.length > 2), plane) }
}

// filled fills loops, with the holes in them left open. Seen against the way of the plane an outer one goes round counter-
// clockwise, and a hole the other way.
function filled(loops, { way }) {
  const up = unit(way)
  const x = unit(cross(Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], up))
  const y = cross(up, x)
  const flat = loops.map(({ points }) => {
    const list = points.filter((p, i) => distance(p, points[(i + 1) % points.length]) > 0)
    const own = list.map((p) => [dot(p, x), dot(p, y)])
    return { list, own, size: own.reduce((sum, [u, v], i) => sum + u * own[(i + 1) % own.length][1] - own[(i + 1) % own.length][0] * v, 0) / 2 }
  }).filter(({ own, size }) => own.length > 2 && size) // prettier-ignore
  const outer = flat.filter(({ size }) => size > 0).map((one) => ({ ...one, holes: [] }))
  for (const hole of flat.filter(({ size }) => size < 0)) {
    const about = outer.filter((one) => one.size > -hole.size && holds(one.own, hole.own[0])).sort((a, b) => a.size - b.size)[0]
    if (about) about.holes.push(hole)
    else outer.push({ ...hole, holes: [] }) // a body that is inside out
  }
  const triangles = []
  let area = 0
  for (const { list, own, holes } of outer) {
    const all = [...list, ...holes.flatMap((one) => one.list)]
    const numbers = [own, ...holes.map((one) => one.own)].flat()
    const starts = holes.map((_, i) => own.length + holes.slice(0, i).reduce((sum, one) => sum + one.own.length, 0))
    const three = earcut(numbers.flat(), starts)
    for (let i = 0; i < three.length; i += 3) {
      const [a, b, c] = [three[i], three[i + 1], three[i + 2]]
      const size = ((numbers[b][0] - numbers[a][0]) * (numbers[c][1] - numbers[a][1]) - (numbers[b][1] - numbers[a][1]) * (numbers[c][0] - numbers[a][0])) / 2
      area += Math.abs(size)
      triangles.push(all[a], ...(size < 0 ? [all[c], all[b]] : [all[b], all[c]]))
    }
  }
  return { triangles, area }
}

function holds(loop, [x, y]) {
  let inside = false
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [[a, b], [c, d]] = [loop[i], loop[j]]
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) inside = !inside
  }
  return inside
}
