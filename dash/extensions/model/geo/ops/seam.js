// seam.js: what joins one part of a surface with another: a tunnel or a handle between two holes or two sides, and faces over
// what is open.
import { areaVector, pointOf } from '../body.js'
import { gridded, spanOf } from '../cap.js'
import { BARE, Draft, NEW, aboutLines, fail, lookOf, middleOf, partsOf, someEdges, someFaces, square, unrolled, wholeRims } from '../draft.js'
import { netOf } from '../net.js'
import { say } from '../told.js'
import { add, boxOf, cross, distance, dot, length, mix, mul, spin, sub, turnAbout, turnBack, turnBetween, unit } from '../vec.js'

// ---- from one to another -------------------------------------------------------------------------------------

export const bridge = {
  label: 'Bridge',
  about: 'joins two open rims, or two groups of faces which it takes away, by a tunnel or a handle: a hole through a body when they lie on two sides of it, a handle when they look the same way and it bows, one limb with another. What is between them is "new"',
  fields: {
    from: { kind: 'select', of: null, needed: true, about: 'the faces at one end, all in one piece; or an open rim, by a place near it: { "rim": [0, 1, 0] }' },
    to: { kind: 'select', of: null, needed: true, about: 'the faces at the other end, or the other rim: as many edges round it give the best mesh' },
    steps: { kind: 'count', of: null, min: 1, max: 128, about: 'rows of faces between them; when left out 1, and 12 where it bows' },
    bow: { kind: 'factor', of: 0, min: 0, max: 5, about: 'how far it goes out before it turns to the other end: 0 is straight, 1 is as round as half a circle, for the handle of a mug' },
    twist: { kind: 'angle', of: 0, min: -3600, max: 3600, about: 'turns it on its way: by whole edges, as near to this as they allow' },
    size: { kind: 'factor', of: 1, min: 0.01, max: 100, about: 'how thick it is in the middle, against its ends' },
  },
  make: (of, change) => {
    const net = netOf(of)
    const [one, two] = [endOf(of, net, change.from, 'from'), endOf(of, net, change.to, 'to')]
    say({ from: one.line.length, to: two.line.length })
    const own = new Set(one.line)
    if (two.line.some((i) => own.has(i))) fail('from and to touch one another: leave a row of faces between them')
    const draft = new Draft(of)
    const gone = new Set([...one.gone, ...two.gone])
    of.faces.forEach((_, f) => gone.has(f) || draft.keep(f))
    const first = draft.faces.length
    between(draft, one, two, change)
    const size = Math.max(...one.line.map((i) => distance(draft.at(i), draft.at(two.line[0]))))
    if (draft.faces.slice(first).some((face) => length(areaVector(draft.points, face)) < size * size * 1e-9)) fail('part of it would lie flat in the surface, with no room in it: say bow, or take ends that do not lie in one line')
    return draft.done()
  },
}

// endOf is one end of a bridge: { line, gone, look, sides }: its points in the order in which a new face goes along them, the
// faces that go, where a lid on it would look, and for each of its edges the face and the side that it was of.
function endOf(of, net, choice, name) {
  let line
  let gone = []
  let look
  if (aboutLines(choice)) {
    const edges = someEdges(of, choice)
    const rims = wholeRims(of, edges.filter((e) => net.edges[e].faces.length === 1))
    if (!rims.length) fail(`${name} meets edges that have faces on both sides: choose the faces themselves, which it takes away, or an open rim`)
    if (rims.length > 1) fail(`${name} meets ${rims.length} rims: choose one of them, by a place near it: { "rim": [x, y, z] }`)
    line = rims[0].points
    look = unit(lookOf(line.map((i) => pointOf(of.points, i))), [0, 1, 0])
  } else {
    gone = someFaces(of, choice)
    const parts = partsOf(of, gone)
    if (parts.length > 1) fail(`${name} meets ${parts.length} groups of faces that do not hang together: choose one of them`)
    line = outlineOf(of, gone, name)
    look = unit(gone.map((f) => areaVector(of.points, of.faces[f])).reduce(add, [0, 0, 0]), [0, 1, 0])
  }
  const lost = new Set(gone)
  const sides = line.map((a, i) => {
    const b = line[(i + 1) % line.length]
    const f = net.edges[net.edge(a, b)].faces.find((one) => !gone.length || lost.has(one))
    const at = of.faces[f].indexOf(a)
    // A face that goes has the edge as the new one will, one that stays the other way round.
    const same = of.faces[f][(at + 1) % of.faces[f].length] === b
    return { f, side: same ? at : of.faces[f].indexOf(b), same }
  })
  return { line, gone, look, sides }
}

// outlineOf is the one outline round some faces that hang together, in the order in which they have it.
export function outlineOf(of, faces, name = 'select') {
  const net = netOf(of)
  const own = new Set(faces)
  const next = new Map()
  for (const f of faces) of.faces[f].forEach((a, i) => {
    if (net.edges[net.sides(f)[i]].faces.filter((g) => own.has(g)).length > 1) return
    if (next.has(a)) fail(`the faces of ${name} touch one another in one point only: choose a patch in one piece`)
    next.set(a, of.faces[f][(i + 1) % of.faces[f].length])
  })
  if (!next.size) fail(`${name} is all of a closed body: choose some of its faces`)
  const [first] = next.keys()
  const line = [first]
  for (let i = next.get(first); i !== first; i = next.get(i)) line.push(i)
  if (line.length !== next.size) fail(`the faces of ${name} go round a hole, so they have more than one outline: choose a patch without one`)
  return line
}

function between(draft, one, two, { steps, bow, twist, size }) {
  const { of } = draft
  const at = (i) => draft.at(i)
  // The other end is gone along the other way round, as both ends look away from what is between them.
  const [a, b] = [one.line, two.line.slice().reverse()]
  const [line, own] = [new Set(a), new Set([...a, ...b])]
  const [ca, cb] = [middleOf(draft.points, a), middleOf(draft.points, b)]
  const way = sub(cb, ca)
  const far = length(way)
  // It leaves by where the ends look, or into the body where they look away from one another.
  const sign = dot(way, one.look) - dot(way, two.look) >= -far * 0.02 ? 1 : -1
  const [leaves, comes] = [mul(one.look, sign), mul(two.look, -sign)]
  if (!bow && dot(one.look, two.look) > 0.7 && Math.abs(dot(way, one.look)) < far * 0.1) fail('both ends look the same way, side by side, so that a straight tunnel would lie flat in the surface: say bow, 1 is a round handle')
  let axis = cross(leaves, far > 1e-9 && length(cross(leaves, unit(way))) > 1e-4 ? way : square(leaves)[0])
  axis = unit(axis)
  const over = dot(leaves, comes) < -0.9999 ? turnAbout(axis, 180) : turnBetween(leaves, comes)
  const here = a.map((i) => sub(at(i), ca))
  const there = b.map((i) => spin(turnBack(over), sub(at(i), cb)))
  const n = a.length
  const m = b.length
  // The corners that lie nearest to one another, laid upon each other and made as large as one another, belong together.
  const wide = (list) => list.reduce((sum, p) => sum + length(p), 0) / list.length || 1
  const k = wide(here) / wide(there)
  const place = there.map((p) => mul(p, k))
  const shares = sharesOf(here)
  const other = sharesOf(there)
  let [shift, least] = [0, Infinity]
  for (let by = 0; by < m; by++) {
    let sum = 0
    for (let i = 0; i < n && sum < least; i++) {
      const p = n === m ? place[(i + by) % m] : along(place, other, other[by] + shares[i])
      sum += distance(here[i], p) ** 2
    }
    if (sum < least * (1 - 1e-9)) [shift, least] = [by, sum]
  }
  const more = Math.round((twist / 360) * m)
  shift = (((shift - more) % m) + m) % m
  const turn = (more / m) * 360
  const goal = here.map((_, i) => (n === m ? there[(i + shift) % m] : along(there, other, other[shift] + shares[i])))
  const rows = steps ?? (bow ? 12 : 1)
  const net = netOf(of)
  if (rows === 1 && a.some((i) => net.at(i).some((e) => own.has(net.edges[e].a) && own.has(net.edges[e].b) && line.has(net.edges[e].a) !== line.has(net.edges[e].b)))) fail('a side of the body lies between the two ends already, and the new faces would have the same edges: choose ends further in, or say bow, or steps 2')
  const framed = bow > 0 || dot(leaves, comes) > 0.5
  const reach = bow * far * (2 / 3)
  const [p1, p2] = [add(ca, mul(leaves, reach)), sub(cb, mul(comes, reach))]
  const grid = [a]
  for (let r = 1; r < rows; r++) {
    const t = r / rows
    const s = 1 - t
    const centre = bow ? ca.map((c, i) => c * s * s * s + p1[i] * 3 * s * s * t + p2[i] * 3 * s * t * t + cb[i] * t * t * t) : mix(ca, cb, t)
    const heading = bow ? unit(ca.map((_, i) => (p1[i] - ca[i]) * s * s + (p2[i] - p1[i]) * 2 * s * t + (cb[i] - p2[i]) * t * t), leaves) : null
    const lean = bow ? turnBetween(leaves, heading) : turnBetween(leaves, unit(mix(leaves, comes, t), leaves))
    const much = 1 + (size - 1) * 4 * t * s
    grid.push(here.map((p, i) => {
      const lies = [a[i], s, b[(i + shift) % m], t]
      if (!framed) return draft.point(add(centre, mul(sub(mix(at(a[i]), add(cb, spin(over, goal[i])), t), centre), much)), lies)
      const q = mix(p, turn ? spin(turnAbout(leaves, -turn), goal[i]) : goal[i], t)
      return draft.point(add(centre, mul(spin(lean, turn ? spin(turnAbout(leaves, turn * t), q) : q), much)), lies)
    }))
  }
  const flat = one.sides.map(({ f, side, same }) => {
    const go = unrolled(of, f, side)
    return same ? go : (end, d) => go(1 - end, d)
  })
  const gone = new Array(n).fill(0)
  for (let r = 1; r < grid.length; r++) {
    const [low, high] = [grid[r - 1], grid[r]]
    const by = low.map((id, i) => distance(at(id), at(high[i])))
    low.forEach((id, i) => {
      const j = (i + 1) % n
      draft.face([id, low[j], high[j], high[i]], [...flat[i](0, gone[i]), ...flat[i](1, gone[j]), ...flat[i](1, gone[j] + by[j]), ...flat[i](0, gone[i] + by[i])], one.sides[i].f, NEW | BARE)
    })
    by.forEach((d, i) => (gone[i] += d))
  }
  // The last row goes to the points of the other end, one by one where they are as many, and else as they come round.
  const low = grid.at(-1)
  let [i, j] = [0, 0]
  const end = (q) => b[(q + shift) % m]
  while (i < n || j < m) {
    const [x, y] = [i < n ? (n === m ? i + 1 : (shares[i + 1] ?? 1)) : Infinity, j < m ? (n === m ? j + 1 : turned(other, shift, j + 1)) : Infinity]
    const both = i < n && j < m && Math.abs(x - y) < (n === m ? 0.5 : 0.35 / Math.max(n, m))
    const go = flat[Math.min(i, n - 1)]
    const d = distance(at(low[i % n]), at(end(j)))
    const deep = gone[Math.min(i, n - 1)]
    if (both) {
      draft.face([low[i % n], low[(i + 1) % n], end(j + 1), end(j)], [...go(0, deep), ...go(1, deep), ...go(1, deep + d), ...go(0, deep + d)], one.sides[i % n].f, NEW | BARE)
      i++
      j++
    } else if (x < y) {
      draft.face([low[i % n], low[(i + 1) % n], end(j)], [...go(0, deep), ...go(1, deep), ...go(0, deep + d)], one.sides[i % n].f, NEW | BARE)
      i++
    } else {
      draft.face([low[i % n], end(j + 1), end(j)], [...go(0, deep), ...go(1, deep + d), ...go(0, deep + d)], one.sides[i % n].f, NEW | BARE)
      j++
    }
  }
}

// sharesOf says for each point of a closed line how much of its length lies before it.
function sharesOf(places) {
  const out = [0]
  places.forEach((p, i) => out.push(out[i] + distance(p, places[(i + 1) % places.length])))
  const all = out.pop() || 1
  return out.map((n) => n / all)
}
const turned = (shares, shift, j) => (j === shares.length ? 1 : (shares[(shift + j) % shares.length] - shares[shift] + 1) % 1)

// along is the place on a closed line after a share of its length.
function along(places, shares, share) {
  const s = ((share % 1) + 1) % 1
  let i = shares.length - 1
  while (i > 0 && shares[i] > s) i--
  const next = i + 1 < shares.length ? shares[i + 1] : 1
  return mix(places[i], places[(i + 1) % places.length], (s - shares[i]) / (next - shares[i] || 1))
}

// ---- over what is open ---------------------------------------------------------------------------------------

export const fill = {
  label: 'Fill',
  about: 'closes open rims with faces, which are "new"',
  fields: {
    select: { kind: 'select', of: null, about: 'which rims, by any of their edges, or a place near one: { "rim": [0, 1, 0] }; when left out all that are open' },
    how: { kind: 'choice', of: 'face', from: ['face', 'fan', 'grid'], about: 'face is one face with as many corners as the rim has, fan has a point in the middle, grid is rows of four-cornered faces, for what is to be bent, brushed or subdivided' },
    out: { kind: 'offset', of: 0, about: 'with fan and grid: how far its middle stands out, in metres' },
  },
  make: (of, { select, how, out }) => {
    const net = netOf(of)
    const choice = select ?? { rim: true }
    const edges = net.edges.some(({ faces }) => faces.length === 1) ? someEdges(of, choice) : fail('it is closed: it has no open rim to fill')
    const rims = wholeRims(of, edges.filter((e) => net.edges[e].faces.length === 1))
    if (!rims.length) fail(`the ${edges.length} edges that it meets are not on an open rim: choose with { "rim": true }`)
    if (out && how === 'face') fail('one face lies flat: with out say how fan or grid')
    say({ rims: rims.length })
    const draft = new Draft(of)
    of.faces.forEach((_, f) => draft.keep(f))
    for (const { points: line } of rims) {
      const [f] = net.edges[net.edge(line[0], line[1])].faces
      const places = line.map((i) => draft.at(i))
      const look = unit(lookOf(places), net.looks[f])
      const [x, y] = square(look)
      const [low, wide] = spanOf(places.map((p) => [dot(p, x), dot(p, y)]))
      const put = (corners) => draft.face(corners, corners.flatMap((i) => [(dot(draft.at(i), x) - low[0]) / wide, (dot(draft.at(i), y) - low[1]) / wide]), f, NEW | BARE)
      if (how === 'face' || line.length === 3) put(line)
      else if (how === 'fan') {
        const middle = draft.point(add(middleOf(draft.points, line), mul(look, out)), line.flatMap((i) => [i, 1 / line.length]))
        line.forEach((i, k) => put([i, line[(k + 1) % line.length], middle]))
      } else {
        if (line.length % 2) fail(`a grid needs an even number of edges round the rim, and this one has ${line.length}: take fan or face, or cut one more with loopcut`)
        for (const corners of gridded(draft, line, look, out)) {
          const twice = corners.some((i, k) => (net.edge(i, corners[(k + 1) % 4]) !== undefined && net.edges[net.edge(i, corners[(k + 1) % 4])].faces.length > 1))
          if (twice) fail('a grid over that rim would have edges that are there already, on the other side: take fan')
          put(corners)
        }
      }
    }
    const box = boxOf(of.points)
    const size = Math.max(...box.max.map((n, k) => n - box.min[k]))
    const holds = draft.faces.reduce((sum, face) => sum + dot(areaVector(draft.points, face), sub(middleOf(draft.points, face), box.min)), 0) / 6
    if (Math.abs(holds) < size ** 3 * 1e-9) fail('it is a flat sheet, and the new faces would lie on its back: solidify gives it a thickness, extrude makes a body of it')
    return draft.done()
  },
}
