// flow.js: a light mesh of four-cornered faces for a dense body, whose edges run along lines that somebody draws, and along the
// body's own form where nobody does: what a game artist does by hand when a sculpt is done.
//
// The way there: a coarse surface of even triangles that hangs together as the dense one does (flow/sample.js), with the lines
// in it (flow/lines.js); on each triangle a cross that says which way the edges go (flow/field.js, after "Instant Field-Aligned
// Meshes", 2015, and "Globally Optimal Direction Fields", 2013); a grid of squares that follows the crosses and closes, with
// each line on a line of the grid and each pole where two cross (flow/grid.js, after "Mixed-Integer Quadrangulation", 2009); the
// mesh is read off it (flow/read.js) and laid on the dense body (flow/settle.js). A grid that closes as a whole, and is not
// found place by place as the first of these has it, gives long loops and few points without four edges, which is what a
// light mesh is for.
//
// What is the same on both sides of a middle is made on one side only, and the other is that one in a mirror.
import { CREASE, cut, some } from './body.js'
import { finenessOf } from './flow/fine.js'
import { bendsOf, carriesOf, crossesOn, framesOf, openCorners, partPoles, polesOf, stepsOf, waysOf } from './flow/field.js'
import { gridOn } from './flow/grid.js'
import { Ground, drawn, longOf } from './flow/lines.js'
import { mended, withoutChords, withoutTwos } from './flow/mend.js'
import { readOff } from './flow/read.js'
import { calmed, coarser, even, parted as opened, pinned } from './flow/sample.js'
import { Curves, settle } from './flow/settle.js'
import { Triangles, faceOf, next } from './flow/triangles.js'
import { topOf } from './groups.js'
import { remeshed, taken } from './remesh.js'
import { say } from './told.js'
import { Tree } from './tree.js'
import { RAD, distance, dot, sub, unit } from './vec.js'

const GRAIN = 0.5 // of the edge of a face: how long the edges of the coarse surface are
// The numbers of lines: a rim of the body itself, a sharp edge, the middle that x, y or z parts, and from there on the drawn ones.
const [RIM, SHARP, MIDDLE, DRAWN] = [1, 2, 3, 6]
const EDGED = 10 // degrees more than its crease that an edge turns at least which nobody asked for
const LONG = 3 // faces: a sharp edge that is shorter is none
const TURNS = 40 // degrees by which one turns where it has a corner
const CALM = 10 // times that the surface is evened out for that
const TWICE = 0.5 // of a face: a line that runs so near to another one all along is that one again
const WORKED = 9000 // faces that are worked out one by one
const SMOOTH = 80 // degrees: what turns by less is smooth on a light body of a sculpt
const MENDED = 120_000 // faces that the skin has at most that is laid round a body which is none
const AXES = ['x', 'y', 'z']

// denseOf is a body as triangles: { points, index, of, tree }. of is what says of its triangles and points what they are of.
export function denseOf(body) {
  const three = cut(body)
  const isOne = (face) => face[0] !== face[1] && face[1] !== face[2] && face[0] !== face[2]
  const of = three.faces.every(isOne) ? three : some(three, (f) => isOne(three.faces[f]))
  if (!of.faces.length) throw new Error('it has no faces')
  const index = new Uint32Array(of.faces.length * 3)
  of.faces.forEach((face, f) => index.set(face, f * 3))
  return denseFrom({ points: Float64Array.from(of.points), index, of })
}

export const denseFrom = ({ points, index, of }) => ({ points, index, of, tree: new Tree(points, index) })

// flowed gives a dense body (denseOf) its light mesh, as a body.
export function flowed(dense, how) {
  const { mesh, dense: own, drawings } = meshOver(dense, how)
  const edgesOf = (which) => mesh.lines.filter((one) => one[2] === which).length
  // What became of each line: how many edges run along it, over all rings of one.
  const lines = how.lines?.map((one, n) => (one.sharp ? edgesOf(SHARP) : drawings.filter((each) => each.n === n).reduce((sum, { which }) => sum + edgesOf(which), 0)))
  say({ flow: { faces: mesh.faces.length, ...(lines?.length ? { lines } : {}) } })
  return finished(mesh, own)
}

// meshOver is that mesh with what it was made by: { mesh: { points, faces, lines }, dense, drawings }. mesh.lines are its edges
// that lie on a line, [a, b, which], and drawings the lines that were said, as they lie on the dense body, n being the number of what said one. how is { faces or edge, mirror: axes, dense: [{ at, radius, times }], lines:
// [{ path, closed } | { ring, way } | { round, radius, rings } | { sharp }] }.
export function meshOver(given, { faces = null, edge: said = null, mirror = [], dense: finer = [], lines = [] }) {
  let dense = given
  let raw = new Triangles(dense.points, dense.index)
  if (raw.broken) {
    // Of a body whose faces do not hang together as those of one do, a skin that lies round all of it.
    say({ mended: true })
    dense = denseOf(remeshed(listed(dense), { faces: Math.min(MENDED, Math.max((faces ?? 0) * 12, 20_000)) }))
    raw = new Triangles(dense.points, dense.index)
  }
  const axes = mirror.map((name) => AXES.indexOf(name))
  for (const axis of axes) raw = half(raw, axis)
  const all = areaOf(raw)
  const wished = Math.max(6, faces ? faces / 2 ** axes.length : all / (said * said))
  // Of very many faces a quarter is worked out, or a sixteenth, and each of those is cut in four then.
  const times4 = Math.max(0, Math.ceil(Math.log(wished / WORKED) / Math.log(4)))
  const count = wished / 4 ** times4
  const ground = new Ground(raw, axes.length ? new Tree(raw.points.subarray(0, raw.count * 3), Uint32Array.from(raw.corners)) : dense.tree, axes)
  const curves = new Curves()
  let edge = Math.sqrt(all / count)
  const drawings = drawnBy(ground, lines, axes, edge)
  for (const { which, line } of drawings) curves.line(which, line)
  for (let e = 0; e < raw.faces * 3; e++) if (raw.across[e] < 0) curves.add(rimAt(raw, e, axes), placeOf(raw, raw.corners[e]), placeOf(raw, raw.corners[next(e)]))

  const asked = lines.filter((one) => one.sharp !== undefined && one.sharp !== null).map((one) => one.sharp)
  const angle = asked.length ? Math.min(...asked) : (dense.of.crease ?? CREASE) + EDGED
  const edges = sharpOf(raw, angle)

  let on = coarser(raw, edge * GRAIN, cornersOf(raw, axes)).settled().out
  for (let e = 0; e < on.faces * 3; e++) if (on.across[e] < 0) on.line[e] = rimAt(on, e, axes)
  sharpened(on, angle, edge, edges, curves, asked.length > 0)
  for (const { which, line } of drawings) drawn(on, line, which, edge * GRAIN, (p) => curves.near(which, p))

  // How fine it becomes where, and with that how long an edge is at all; then triangles that are as fine as that.
  const wanted = { count, finer, drawings }
  const before = finenessOf(on, framesOf(on), wanted)
  const longAt = asBefore(on, before.fine.map((n) => (before.edge * GRAIN) / Math.exp(n)))
  even(on, longAt, (i, x, y, z, far) => {
    const near = ground.near(placeOf(on, i), far)
    if (near.looks[0] * x + near.looks[1] * y + near.looks[2] * z > 0) for (let k = 0; k < 3; k++) on.points[i * 3 + k] = near.at[k]
  }, { drawn: DRAWN, onto: (which, p) => curves.near(which, p) }) // prettier-ignore
  on = opened(on).settled().out

  // Which way the edges go is found on the surface without its small bumps.
  const real = on.points
  on.points = calmed(on, CALM, DRAWN)
  const frames = framesOf(on)
  const { fine, edge: own } = finenessOf(on, frames, wanted)
  edge = own
  const times = (f) => Math.exp((fine[on.corners[f * 3]] + fine[on.corners[f * 3 + 1]] + fine[on.corners[f * 3 + 2]]) / 3)
  const carries = carriesOf(on, frames, fine)
  const ways = waysOf(on, frames, pinned(on, DRAWN))
  const bends = bendsOf(on, frames)
  const turn = crossesOn(on, frames, bends, carries, (f) => edge / times(f), ways)
  const steps = stepsOf(on, turn, carries)
  const poles = polesOf(on, turn, carries, steps, frames, fine)
  partPoles(on, steps, poles)
  openCorners(on, { turn, ways, steps, poles, size: (f) => edge / times(f) })
  // A form that is too fine for so few faces asks for more than goes together: then it is tried without some of it as well.
  let best = null
  for (const tubes of [(f) => bends.most[f], null]) {
    const own = on.settled().out
    gridOn(own, { frames, turn, steps, poles, finer: times, count, ways, tubes })
    own.points = real
    const read = readOff(own)
    const threes = read.faces.filter((face) => face.length === 3).length
    const off = Math.abs(Math.log(read.faces.length / count))
    const much = threes + off * count * 0.2
    if (!best || much < best.much) best = { mesh: mended(read), much }
    if (!threes && off < 0.12) break
  }
  let { mesh } = best
  for (const axis of axes) mesh = withoutChords(mesh, MIDDLE + axis)
  settle(mesh, { ground, curves, rough: [SHARP] })
  for (let k = 0; k < times4; k++) settle((mesh = quartered(mesh)), { ground, curves, rough: [SHARP], rounds: 2 })
  return { mesh: axes.length ? withoutTwos(whole(mesh, axes), AXES.map((_, axis) => MIDDLE + axis)) : mesh, dense, drawings }
}

const placeOf = (on, i) => [on.points[i * 3], on.points[i * 3 + 1], on.points[i * 3 + 2]]
const listed = ({ of, points, index }) => ({ ...of, points: Array.from(points), faces: Array.from({ length: index.length / 3 }, (_, t) => Array.from(index.subarray(t * 3, t * 3 + 3))), uvs: null })

function areaOf(on) {
  let sum = 0
  const n = [0, 0, 0]
  for (let f = 0; f < on.faces; f++) sum += on.area(f, n) / 2
  return sum
}

// ---- one half of what has two ----------------------------------------------------------------------------------

// half is what of a surface lies where an axis goes to from 0: it is cut there, and what lies beyond is gone.
function half(on, axis) {
  const at = (i) => on.points[i * 3 + axis]
  let far = 0
  for (let i = 0; i < on.count; i++) far = Math.max(far, Math.abs(at(i)))
  const near = far * 1e-6
  for (let i = 0; i < on.count; i++) if (Math.abs(at(i)) <= near) on.points[i * 3 + axis] = 0
  for (let e = 0; e < on.faces * 3; e++) {
    const [a, b] = [at(on.corners[e]), at(on.corners[next(e)])]
    if (a * b < 0) on.points[on.split(e, a / (a - b)) * 3 + axis] = 0
  }
  const index = []
  let gone = 0
  for (let f = 0; f < on.faces; f++) {
    const own = [on.corners[f * 3], on.corners[f * 3 + 1], on.corners[f * 3 + 2]]
    if (own.some((i) => at(i) > 0)) index.push(...own)
    else gone++
  }
  const name = AXES[axis]
  if (!index.length || !gone) throw new Error(`mirror: all of it lies on one side of ${name} 0, so there is no middle that ${name} parts in two`)
  const out = new Triangles(on.points.subarray(0, on.count * 3), index)
  // What was cut away left its points: only those that a triangle has go on.
  return out.settled().out
}

// rimAt is the line that an edge at a rim is on: the middle that it lies in, or a rim of the body itself.
function rimAt(on, e, axes) {
  const [a, b] = [on.corners[e] * 3, on.corners[next(e)] * 3]
  const axis = axes.find((k) => on.points[a + k] === 0 && on.points[b + k] === 0)
  return axis === undefined ? RIM : MIDDLE + axis
}

// cornersOf are the points where two middles meet, or one and the rim of the body itself.
function cornersOf(on, axes) {
  const out = new Set()
  if (!axes.length) return out
  const rims = new Map()
  for (let e = 0; e < on.faces * 3; e++) {
    if (on.across[e] >= 0) continue
    const which = rimAt(on, e, axes)
    for (const i of [on.corners[e], on.corners[next(e)]]) if ((rims.get(i) ?? which) !== which) out.add(i)
      else rims.set(i, which)
  }
  return out
}

// whole puts the other halves beside a mesh. The points in the middle are those of both.
function whole({ points, faces, lines }, axes) {
  for (const axis of axes) {
    const count = points.length / 3
    const other = Int32Array.from({ length: count }, () => -1)
    for (const [a, b, which] of lines) if (which === MIDDLE + axis) for (const i of [a, b]) {
      other[i] = i
      points[i * 3 + axis] = 0
    }
    for (let i = 0; i < count; i++) {
      if (other[i] === i) continue
      other[i] = points.length / 3
      for (let k = 0; k < 3; k++) points.push(k === axis ? -points[i * 3 + k] : points[i * 3 + k])
    }
    faces = [...faces, ...faces.map((face) => face.map((i) => other[i]).reverse())]
    lines = [...lines.filter(([, , which]) => which !== MIDDLE + axis), ...lines.map(([a, b, which]) => [other[b], other[a], which])]
  }
  return { points, faces, lines }
}

// quartered cuts each face of a mesh in as many as it has corners, at the middles of its edges.
function quartered({ points, faces, lines }) {
  const count = points.length / 3
  const out = points.slice()
  const known = new Map()
  const middle = (list) => out.push(...[0, 1, 2].map((k) => list.reduce((sum, i) => sum + points[i * 3 + k], 0) / list.length)) / 3 - 1
  const between = (a, b) => {
    const key = Math.min(a, b) * count + Math.max(a, b)
    if (!known.has(key)) known.set(key, middle([a, b]))
    return known.get(key)
  }
  const more = faces.flatMap((face) => {
    const at = middle(face)
    const halves = face.map((a, k) => between(a, face[(k + 1) % face.length]))
    return face.map((a, k) => [a, halves[k], at, halves[(k + face.length - 1) % face.length]])
  })
  return { points: out, faces: more, lines: lines.flatMap(([a, b, which]) => [[a, between(a, b), which], [between(a, b), b, which]]) }
}

// ---- lines -----------------------------------------------------------------------------------------------------

// drawnBy lays what is said of lines on the dense surface: [{ which, n, line: { points, closed }, about }]. about is the place
// and the radius of a ring about something.
function drawnBy(ground, lines, axes, edge) {
  const out = []
  let which = DRAWN
  const here = (p) => p.map((n, k) => (axes.includes(k) ? Math.abs(n) : n))
  const put = (n, line, about = null) => {
    // A line on the other side of the middle, or drawn a second time, may be one that is there.
    const samples = line.points.filter((_, i) => i % Math.max(1, Math.floor(line.points.length / 40)) === 0)
    if (out.some((one) => samples.every((p) => one.line.points.some((q) => distance(p, q) < edge * TWICE)))) return
    out.push({ which: which++, n, line, about })
  }
  lines.forEach((one, n) => {
    try {
      for (const p of one.path ?? [one.ring ?? one.round].filter(Boolean)) ground.meant(here(p))
      if (one.path) for (const line of parted(one, axes)) put(n, ground.path(line.points, { closed: line.closed, step: edge / 5 }))
      else if (one.ring) put(n, ground.ring(here(one.ring), one.way ?? null))
      else if (one.round) for (let k = 1; k <= (one.rings ?? 2); k++) put(n, ground.round(here(one.round), (one.radius * k) / (one.rings ?? 2)), { at: here(one.round), radius: one.radius })
    } catch (error) {
      throw new Error(`line ${n + 1}: ${error.message}`, { cause: error })
    }
  })
  return out
}

// parted is a path in pieces that each lie on one side of a middle, all of them on the side that is made.
function parted({ path, closed = false }, axes) {
  let out = [{ points: path, closed }]
  for (const axis of axes) {
    out = out.flatMap((line) => {
      const signs = line.points.map((p) => Math.sign(p[axis]))
      if (!signs.includes(1) || !signs.includes(-1)) return [{ ...line, points: line.points.map((p) => p.map((n, k) => (k === axis ? Math.abs(n) : n))) }]
      const all = line.closed ? [...line.points, line.points[0]] : line.points
      const pieces = [[]]
      all.forEach((p, i) => {
        const before = all[i - 1]
        if (i && before[axis] * p[axis] < 0) {
          const t = before[axis] / (before[axis] - p[axis])
          const middle = p.map((n, k) => (k === axis ? 0 : before[k] + (n - before[k]) * t))
          pieces.at(-1).push(middle)
          pieces.push([middle])
        }
        pieces.at(-1).push(p)
      })
      // One that is closed begins within a piece, which its end goes on with.
      if (line.closed && pieces.length > 1) pieces[0].unshift(...pieces.pop().slice(0, -1))
      return pieces.filter((piece) => piece.length > 1).map((piece) => ({ closed: false, points: piece.map((p) => p.map((n, k) => (k === axis ? Math.abs(n) : n))) }))
    })
  }
  return out
}

// sharpOf are the edges of a surface that turn by more than an angle, from the one side.
function sharpOf(on, angle) {
  const cos = Math.cos(angle * RAD)
  const [n, m] = [[0, 0, 0], [0, 0, 0]]
  const out = []
  for (let e = 0; e < on.faces * 3; e++) {
    const other = on.across[e]
    if (other < e || on.line[e]) continue
    const [a, b] = [on.area(faceOf(e), n), on.area(faceOf(other), m)]
    if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < cos * a * b) out.push([placeOf(on, on.corners[e]), placeOf(on, on.corners[next(e)]), e])
  }
  return out
}

// sharpened has the sharp edges of a coarse surface be lines, where enough of them hang together. dense are those of the dense one:
// where some of them lie there, that is the line, and else the edges themselves are, as where the form is round and only
// a face is too wide for it. The bumps of a rock make a tangle of short ones: such are no lines, unless somebody asked for them.
function sharpened(on, angle, edge, dense, curves, isAsked) {
  const own = ridgesOf(on, sharpOf(on, angle).map(([, , e]) => e), edge, isAsked ? 1 : 2) // prettier-ignore
  if (!own.length) return
  for (const e of own) on.line[e] = on.line[on.across[e]] = SHARP
  const near = new Tree(on.points.slice(0, on.count * 3), Uint32Array.from(own.flatMap((e) => [on.corners[e], on.corners[next(e)], on.corners[next(e)]])))
  const isTrue = new Set()
  for (const [a, b] of dense) {
    if (![a, b].every((p) => near.nearest(...p, edge * GRAIN * 0.4))) continue
    curves.add(SHARP, a, b)
    isTrue.add(near.found)
  }
  own.forEach((e, k) => {
    const [a, b] = [placeOf(on, on.corners[e]), placeOf(on, on.corners[next(e)])]
    const there = isTrue.has(k) || (isTrue.size && distance(curves.near(SHARP, a.map((n, d) => (n + b[d]) / 2)), a.map((n, d) => (n + b[d]) / 2)) < edge * GRAIN * 0.4)
    if (!there) curves.add(SHARP, a, b)
  })
}

// ridgesOf are those of some edges that make lines: without the short ends that branch off, and only where they go on for `many` faces
// in the mean from one corner to the next.
function ridgesOf(on, edges, edge, many) {
  const cos = Math.cos(TURNS * RAD)
  const left = new Set(edges)
  const at = new Map() // a point -> the edges there
  for (const e of edges) for (const i of [on.corners[e], on.corners[next(e)]]) at.has(i) ? at.get(i).add(e) : at.set(i, new Set([e]))
  const other = (e, i) => (on.corners[e] === i ? on.corners[next(e)] : on.corners[e])
  const drop = (e) => {
    left.delete(e)
    for (const i of [on.corners[e], on.corners[next(e)]]) at.get(i).delete(e)
  }
  for (let round = 0; round < 4; round++) {
    let gone = 0
    for (const [first, list] of at) {
      if (list.size !== 1) continue
      const way = []
      let [i, long] = [first, 0]
      for (let e = [...list][0]; e !== undefined; ) {
        way.push(e)
        long += on.long(e)
        i = other(e, i)
        e = at.get(i).size === 2 ? [...at.get(i)].find((one) => one !== e) : undefined
      }
      if (long >= edge * LONG) continue
      way.forEach(drop)
      gone++
    }
    if (!gone) break
  }
  // What hangs together: how long it is, and how many corners it has.
  const up = Int32Array.from({ length: on.count }, (_, i) => i)
  for (const e of left) up[topOf(up, on.corners[e])] = topOf(up, on.corners[next(e)])
  const parts = new Map()
  const partOf = (i) => parts.get(topOf(up, i)) ?? parts.set(topOf(up, i), { long: 0, corners: 0 }).get(topOf(up, i))
  for (const e of left) partOf(on.corners[e]).long += on.long(e)
  for (const [i, list] of at) {
    if (!list.size) continue
    const [a, b] = [...list].map((e) => unit(sub(placeOf(on, other(e, i)), placeOf(on, i))))
    if (list.size !== 2 || -dot(a, b) < cos) partOf(i).corners++
  }
  return [...left].filter((e) => {
    const { long, corners } = partOf(on.corners[e])
    return long >= edge * LONG && long >= corners * edge * many
  })
}

// asBefore gives what is said of the points of a surface, also of those that come to it later: what was nearest there.
function asBefore(on, values) {
  const tree = new Tree(on.points.slice(0, on.count * 3), Uint32Array.from(on.corners))
  const { index } = tree
  const known = Array.from(values)
  return (i) => {
    if (known[i] === undefined) {
      tree.nearest(on.points[i * 3], on.points[i * 3 + 1], on.points[i * 3 + 2])
      known[i] = [0, 1, 2].reduce((sum, k) => sum + values[index[tree.found * 3 + k]] * tree.parts[k], 0)
    }
    return known[i]
  }
}

// ---- a body again ----------------------------------------------------------------------------------------------

// finished is the body that a mesh makes: with the materials, names, colours and masks that the dense one has there. Its sharp
// edges are held, so that they stay so.
function finished({ points, faces, lines }, { of, tree }) {
  const held = lines.filter(([, , which]) => which === SHARP).flatMap(([a, b]) => [a, b, 1])
  const out = taken({ points, faces, uvs: null, crease: of.crease === 0 ? 0 : Math.max(of.crease ?? CREASE, SMOOTH) }, of, tree)
  return held.length ? { ...out, held } : out
}

export { longOf }
