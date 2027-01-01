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
import { Ground, drawn, longOf, spread } from './flow/lines.js'
import { mended, withoutChords, withoutTwos } from './flow/mend.js'
import { readOff } from './flow/read.js'
import { calmed, coarser, even, parted as opened, pinned } from './flow/sample.js'
import { Curves, settle } from './flow/settle.js'
import { Triangles, faceOf, next } from './flow/triangles.js'
import { topOf } from './groups.js'
import { remeshed, taken } from './remesh.js'
import { say } from './told.js'
import { Tree } from './tree.js'
import { RAD, add, distance, dot, mul, sub, unit } from './vec.js'

const GRAIN = 0.5 // of the edge of a face: how long the edges of the coarse surface are
// The numbers of lines: a rim of the body itself, a sharp edge, the middle that x, y or z parts, and from there on the drawn ones.
const [RIM, SHARP, MIDDLE, DRAWN] = [1, 2, 3, 6]
const EDGED = 10 // degrees more than its crease that an edge turns at least which nobody asked for
const LONG = 3 // faces: a sharp edge that is shorter is none
const EVENED = 4 // times that the coarse surface is made even at most: until but few of its points have edges that are off by so much
const FEW = 0.01
const MUCH = 0.6
// The ways in which a grid is tried after the first one, until no face of it is wrong: whether limbs are held round, and with how many
// times as many faces. Whether all its whole numbers go together is chance, and a few faces more or less mend most of what does
// not: but of a body with thin limbs only more do, since with fewer these are crumpled.
const TRIES = { limbs: [[false, 1], [true, 1.1], [true, 1.05], [true, 1.2]], plain: [[true, 0.94], [true, 1.06], [true, 0.88], [true, 1.12]] } // prettier-ignore
const AGAIN = { limbs: [1.25, 1.56, 1.95], plain: [0.93, 1.25, 1.56] } // times as many with which all of it is tried where none of these comes out well
const [SMALL, WHOLE] = [2000, 4000] // faces: with more of them all of it is tried once, or only once more, and in two ways
const NEAR = 0.1 // of the number of faces: so far beside it is no fault
const FAULTY = 0.001 // of its faces may be wrong, and
const BARE = 0.003 // of it be without one, before all of it is tried again
const MOST = 8 // times as many faces as were asked for that thin limbs may take
const HOLED = 12 // faces that each hole takes at least that goes through a body
const TOLD = 1.2 // times as many faces as were asked for: then it is told
const BESIDE = 0.35 // of the length of an edge: a piece of a line from which the nearest edge is further has none along it,
const PIECE = 0.6 // where it is longer than so much of one
const WRONG = 3 // faces of three corners that one is as bad as which looks inwards, or is missing
const [STRETCHED, HANGS] = [2.1, 0.15] // an edge that is so many times as long as is wanted, and so much of its length off the body, goes through the air
const GONE = 0.55 // of the length of its edges there: a place of the body that is further from the mesh than that has no face
const AIR = 0.4 // of the length of its edges: a face whose middle is further outside of the body than that lies over nothing
const FLAT = 1e-3 // of the square of that: a face with less area than half of it has none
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

// flowed gives a dense body (denseOf) its light mesh, as a body. What it says of itself (told.js): { faces, asked, wrong, lines, gaps,
// small }: how many faces it has; how many were asked for, where it has many more; the places where one is wrong in spite of all; how many
// edges run along each line, over all rings of one; the lines along which there are none for a way, { n, part, at }, part being how much of
// it and at a place there; and which of the places with smaller faces are smaller than a face, and so change nothing.
export function flowed(dense, how) {
  const { mesh, dense: own, drawings, wrong, asked, small } = meshOver(dense, how)
  const edgesOf = (which) => mesh.lines.filter((one) => one[2] === which).length
  const ofLine = (n) => drawings.filter((one) => one.n === n)
  const lines = how.lines?.map((one, n) => (one.sharp ? edgesOf(SHARP) : ofLine(n).reduce((sum, { which }) => sum + edgesOf(which), 0)))
  const gaps = lines?.flatMap((many, n) => (many ? gapsAlong(mesh, ofLine(n).map(({ line }) => line)).map((gap) => ({ n, ...gap })) : []))
  const faces = mesh.faces.length
  const told = { faces, asked: faces > asked * TOLD && Math.round(asked), wrong, lines, gaps, small }
  say({ flow: Object.fromEntries(Object.entries(told).filter(([, it]) => (Array.isArray(it) ? it.length : it))) })
  return finished(mesh, own)
}

// gapsAlong says where no edge of a mesh runs along some lines: [{ part, at }], how much of all of them that is and the middle of the
// longest such piece, or nothing where there is none.
function gapsAlong({ points, lines }, drawings) {
  const edges = new Tree(Float64Array.from(points), Uint32Array.from(lines.flatMap(([a, b]) => [a, b, b])))
  const longs = lines.map(([a, b]) => distance(...[a, b].map((i) => [0, 1, 2].map((k) => points[i * 3 + k]))))
  const mean = longs.reduce((sum, n) => sum + n, 0) / longs.length
  let [all, gone, most, at] = [0, 0, 0, null]
  for (const line of drawings) {
    const long = longOf(line)
    const many = Math.max(8, Math.ceil((long / mean) * 6))
    const isOff = (p) => edges.nearest(...p) && edges.far > longs[edges.found] * BESIDE
    let run = []
    const over = () => {
      const wide = (run.length * long) / many
      if (run.length && (edges.nearest(...run[run.length >> 1]), wide > longs[edges.found] * PIECE)) {
        gone += wide
        if (wide > most) [most, at] = [wide, run[run.length >> 1]]
      }
      run = []
    }
    for (const p of spread(line.points, line.closed, many, long)) isOff(p) ? run.push(p) : over()
    over()
    all += long
  }
  return at ? [{ part: gone / all, at }] : []
}

// meshOver is that mesh with what it was made by: { mesh: { points, faces, lines }, dense, drawings, asked, wrong }. mesh.lines are
// its edges that lie on a line, [a, b, which], and drawings the lines that were said, as they lie on the dense body, n being the
// number of what said one. asked is how many faces were wanted, wrong the places of those that look the wrong way in spite of
// all, and small the numbers of those of `dense` that no point of it lies in. how is { faces or edge, mirror: axes, dense: [{ at,
// radius, times }], lines: [{ path, closed } | { ring, way } | { round, radius, rings } | { sharp }] }.
export function meshOver(given, { faces = null, edge: said = null, mirror = [], dense: finer = [], lines = [] }) {
  let dense = given
  let raw = new Triangles(dense.points, dense.index)
  if (raw.broken) {
    // Of a body whose faces do not hang together as those of one do, a skin that lies round all of it.
    try {
      dense = denseOf(remeshed(listed(dense), { faces: Math.min(MENDED, Math.max((faces ?? 0) * 12, 20_000)) }))
    } catch (error) {
      throw new Error(`${brokenSay(raw)}. And no skin can be laid round all of it: ${error.message}`, { cause: error })
    }
    say({ mended: true })
    raw = new Triangles(dense.points, dense.index)
  }
  const axes = mirror.map((name) => AXES.indexOf(name))
  for (const axis of axes) raw = half(raw, axis, faces ? areaOf(raw) / faces : said * said)
  const all = areaOf(raw)
  const wished = Math.max(6, faces ? faces / 2 ** axes.length : all / (said * said))
  // Of very many faces a quarter is worked out, or a sixteenth, and each of those is cut in four then.
  const times4 = Math.max(0, Math.ceil(Math.log(wished / WORKED) / Math.log(4)))
  const count = wished / 4 ** times4
  const holes = holesOf(raw)
  if (holes * HOLED > wished) throw new Error(`${holes.toLocaleString('en')} holes go through ${axes.length ? 'one half of it' : 'it'}, and faces have to go round each of them: of ${Math.round(wished * 2 ** axes.length).toLocaleString('en')} there are not enough. A thin wall that was remeshed with too few faces is full of such holes: remesh it with more, or make it thicker first`)
  const ground = new Ground(raw, axes.length ? new Tree(raw.points.subarray(0, raw.count * 3), Uint32Array.from(raw.corners)) : dense.tree, axes)
  const drawings = drawnBy(ground, lines, axes, Math.sqrt(all / count))
  const places = finer.map((one, n) => {
    const at = here(one.at, axes)
    try {
      ground.meant(at)
    } catch (error) {
      throw new Error(`dense ${n + 1}: ${error.message}`, { cause: error })
    }
    return { ...one, at }
  })
  // With too few faces for what there is to a form it comes out crumpled: then it gets more of them.
  const laid = (many) => laidOver(raw.settled().out, { all, count: many, dense, ground, axes, drawings, lines, finer: places })
  let best = laid(count)
  const { count: least, hasLimbs } = best
  for (const times of hasLimbs ? AGAIN.limbs.slice(0, count > SMALL ? 0 : 3) : AGAIN.plain.slice(0, count > SMALL ? 1 : 3)) {
    if (isWell(best) || best.isSlow) break
    const own = laid(least * times)
    if (isBetter(own, best)) best = own
  }
  let { mesh } = best
  const { curves, wrong, small } = best
  for (let k = 0; k < times4; k++) settle((mesh = quartered(mesh)), { ground, curves, rough: [SHARP], rounds: 2 })
  return { mesh: axes.length ? withoutTwos(whole(mesh, axes), AXES.map((_, axis) => MIDDLE + axis)) : mesh, dense, drawings, wrong, small, asked: wished * 2 ** axes.length }
}

// brokenSay is what keeps the faces of a body from hanging together as those of one skin do.
function brokenSay({ points, where: { a, b, faces } }) {
  const at = JSON.stringify([0, 1, 2].map((k) => Number(((points[a * 3 + k] + points[b * 3 + k]) / 2).toPrecision(3))))
  return faces > 2 ? `${faces} faces share the edge at ${at}, where one skin has two at most: split sets some of them loose there` : `two faces beside each other at ${at} look different ways: outward turns those that look the wrong one`
}

// Well is a mesh with hardly a face that is wrong, or a place of the body that has none near it.
const isWell = ({ wrong, lost, count }) => wrong.length <= count * FAULTY && lost < 1 + count * BARE

// The better one of two is that with fewer faces that are wrong, or missing.
const isBetter = (one, other) => {
  const [a, b] = [one, other].map(({ wrong, lost }) => Math.round(wrong.length + lost))
  return a < b || (a === b && one.much < other.much)
}

// laidOver lays a mesh of about so many faces over a surface, or over the half of it that is made: { mesh, curves, count, wrong, lost,
// much, small, isSlow, hasLimbs }, count being how many it was to have in the end, isSlow whether trying it again takes long, and
// hasLimbs whether some of it is so thin that only a few faces go round it.
function laidOver(raw, { all, count: asked, dense, ground, axes, drawings, lines, finer }) {
  let count = asked
  let edge = Math.sqrt(all / count)
  const curves = new Curves()
  for (const { which, line } of drawings) curves.line(which, line)
  for (let e = 0; e < raw.faces * 3; e++) if (raw.across[e] < 0) curves.add(rimAt(raw, e, axes), placeOf(raw, raw.corners[e]), placeOf(raw, raw.corners[next(e)]))

  const sharp = lines.filter((one) => one.sharp !== undefined && one.sharp !== null).map((one) => one.sharp)
  const angle = sharp.length ? Math.min(...sharp) : (dense.of.crease ?? CREASE) + EDGED
  const edges = sharpOf(raw, angle)

  let on = coarser(raw, edge * GRAIN, cornersOf(raw, axes)).settled().out
  for (let e = 0; e < on.faces * 3; e++) if (on.across[e] < 0) on.line[e] = rimAt(on, e, axes)
  sharpened(on, angle, edge, edges, curves, sharp.length > 0)
  for (const { which, line } of drawings) drawn(on, line, which, edge * GRAIN, (p) => curves.near(which, p))

  // How fine it becomes where, and with that how long an edge is at all; then triangles that are as fine as that. How thin a limb
  // is shows well only once they are so: then it is done again.
  const wanted = { count, finer, drawings }
  const longsOf = ({ fine, edge: own }) => fine.map((n) => (own * GRAIN) / Math.exp(n))
  const first = finenessOf(on, framesOf(on), wanted)
  if (first.count > asked * MOST) throw new Error(`parts of it are so thin, as at ${JSON.stringify(placeOf(on, first.thinnest).map((n) => Number(n.toPrecision(3))))}, that it takes about ${rounded(first.count * 2 ** axes.length)} faces for four to go round each of them: ${rounded(asked * 2 ** axes.length)} are not enough. Say more faces, or make the thin parts bodies of their own and leave them out of it`)
  let longs = longsOf(first)
  let thinAt = null
  for (let round = 0; round < EVENED; round++) {
    const longAt = spreadOn(on, longs)
    const known = Array.from(longs)
    even(on, (i) => (known[i] ??= longAt(...placeOf(on, i))), (i, x, y, z, far) => {
      const near = ground.near(placeOf(on, i), far)
      if (near.looks[0] * x + near.looks[1] * y + near.looks[2] * z > 0) for (let k = 0; k < 3; k++) on.points[i * 3 + k] = near.at[k]
    }, { drawn: DRAWN, onto: (which, p) => curves.near(which, p), rounds: round ? 2 : 4 }) // prettier-ignore
    on = on.settled().out
    const were = Float64Array.from({ length: on.count }, (_, i) => longAt(...placeOf(on, i)))
    const next = finenessOf(on, framesOf(on), { ...wanted, thinAt })
    longs = longsOf(next)
    // Now that its faces are as small as a limb needs them, it is known well enough where one is.
    thinAt ??= spreadOn(on, next.thinness)
    if (longs.filter((long, i) => long < were[i] * MUCH || long > were[i] / MUCH).length <= on.count * FEW) break
  }
  on = opened(on).settled().out

  // Which way the edges go is found on the surface without its small bumps.
  const real = on.points
  const small = finer.flatMap(({ at, radius }, n) => (Array.from({ length: on.count }, (_, i) => distance(placeOf(on, i), at)).some((far) => far <= radius) ? [] : [n]))
  on.points = calmed(on, CALM, DRAWN)
  const frames = framesOf(on)
  const { fine, edge: own, count: most } = finenessOf(on, frames, { ...wanted, thinAt })
  ;[edge, count] = [own, most]
  const times = (f) => Math.exp((fine[on.corners[f * 3]] + fine[on.corners[f * 3 + 1]] + fine[on.corners[f * 3 + 2]]) / 3)
  const carries = carriesOf(on, frames, fine)
  const pins = pinned(on, DRAWN)
  const ways = waysOf(on, frames, pins)
  const bends = bendsOf(on, frames)
  const turn = crossesOn(on, frames, bends, carries, (f) => edge / times(f), ways)
  const steps = stepsOf(on, turn, carries)
  const poles = polesOf(on, turn, carries, steps, frames, fine)
  partPoles(on, steps, poles)
  openCorners(on, { turn, ways, steps, poles, size: (f) => edge / times(f) })
  // How long an edge is meant to be at a place of the body.
  const near = new Tree(Float64Array.from(real), Uint32Array.from(on.corners))
  const wide = (p) => near.nearest(...p) && edge / times(near.found)
  // The grid is tried in a few ways, until one lies on the body as it should, and else the best one is taken.
  const refuse = (many) => axes.length
    ? `there is too much at the middle that mirror parts it in, ${many} corners and ends of lines: it is rough there, or a part of it lies in the middle itself. Smooth it there, or leave mirror out`
    : `there is too much to its form for one mesh, ${many} corners, tips and holes that have to go together: take it apart, or remesh it with fewer faces first, so that small bumps and holes go` // prettier-ignore
  let best = null
  let hasLimbs = false
  const tries = [[true, 1]]
  for (let n = 0; n < tries.length; n++) {
    const [round, more] = tries[n]
    const own = on.settled().out
    const { isSlow, isHeld } = gridOn(own, { frames, turn, steps, poles, finer: times, count: count * more, ways, isKnot: (i) => pins[i] === 9, refuse, tubes: round ? (f) => bends.most[f] : null })
    own.points = real
    const read = readOff(own)
    const threes = read.faces.filter((face) => face.length === 3).length
    const off = Math.abs(Math.log(read.faces.length / count))
    let mesh = mended(read)
    for (const axis of axes) mesh = withoutChords(mesh, MIDDLE + axis)
    settle(mesh, { ground, curves, rough: [SHARP] })
    const wrong = [...foldedIn(mesh, ground), ...websIn(mesh, ground, wide)]
    const lost = lostBy(mesh, real, longs, count)
    const much = threes + (wrong.length + lost) * WRONG + Math.max(0, off - NEAR) * count * 0.2 + off
    if (!n) {
      hasLimbs = isHeld
      tries.push(...TRIES[hasLimbs ? 'limbs' : 'plain'].slice(0, count > WHOLE ? 1 : 4))
    }
    const one = { mesh, curves, count, wrong, lost, much, small, isSlow, hasLimbs }
    if (!best || (isWell(one) === isWell(best) ? much < best.much : isWell(one))) best = one
    if (isSlow || (!wrong.length && lost < 1 && (n > 1 || (!threes && off < NEAR)))) break
  }
  return best
}

const rounded = (n) => Number(n.toPrecision(2)).toLocaleString('en')
const placeOf = (on, i) => [on.points[i * 3], on.points[i * 3 + 1], on.points[i * 3 + 2]]

// foldedIn are the middles of the faces of a mesh that look the other way than the body does there, hang in the air far from it, or have
// no area.
function foldedIn({ points, faces }, ground) {
  const at = (i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]]
  const out = []
  for (const face of faces) {
    const own = face.map(at)
    const look = [0, 0, 0]
    let long = 0
    own.forEach((a, n) => {
      const b = own[(n + 1) % own.length]
      long += distance(a, b) / own.length
      for (let k = 0; k < 3; k++) look[k] += (a[(k + 1) % 3] - b[(k + 1) % 3]) * (a[(k + 2) % 3] + b[(k + 2) % 3])
    })
    const middle = own.reduce((sum, p) => add(sum, p), [0, 0, 0]).map((n) => n / own.length)
    const near = ground.near(middle)
    // The middle of one that goes round a thin limb lies close to what is behind it: there its corners say how it looks as well.
    const isAgainst = dot(look, near.looks) < 0 && dot(look, own.reduce((sum, p) => add(sum, ground.near(p).looks), [0, 0, 0])) < 0
    const isOutside = dot(sub(middle, near.at), near.looks) > 0
    if (isAgainst || (isOutside && near.far > long * AIR) || Math.hypot(...look) < long * long * FLAT) out.push(middle)
  }
  return out
}

// websIn are the middles of the edges of a mesh that are far too long and go through the air, as across the opening in the back of a
// chair: what should be there between them is missing. wide(p) is how long one is meant to be at a place.
function websIn({ points, faces }, ground, wide) {
  const at = (i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]]
  const out = []
  for (const face of faces) {
    face.forEach((i, n) => {
      const j = face[(n + 1) % face.length]
      if (i > j) return
      const [a, b] = [at(i), at(j)]
      const middle = mul(add(a, b), 0.5)
      const long = distance(a, b)
      if (long < wide(middle) * STRETCHED) return
      const near = ground.near(middle)
      if (near.far > long * HANGS && dot(sub(middle, near.at), near.looks) > 0) out.push(middle)
    })
  }
  return out
}

// lostBy is about how many faces are missing of a mesh: from how many of some places on the body it is further away than a good part of
// a face there. longs are those of the edges at each of these places, by which the surface is GRAIN times as fine.
function lostBy({ points, faces }, places, longs, count) {
  const tree = new Tree(Float64Array.from(points), Uint32Array.from(faces.flatMap((face) => face.slice(2).flatMap((c, k) => [face[0], face[k + 1], c]))))
  const many = longs.length
  let [seen, lost] = [0, 0]
  for (let i = 0; i < many; i += Math.max(1, Math.floor(many / 4000))) {
    seen++
    if (tree.nearest(places[i * 3], places[i * 3 + 1], places[i * 3 + 2]) && tree.far > (longs[i] / GRAIN) * GONE) lost++
  }
  return (lost / seen) * count
}

const listed = ({ of, points, index }) => ({ ...of, points: Array.from(points), faces: Array.from({ length: index.length / 3 }, (_, t) => Array.from(index.subarray(t * 3, t * 3 + 3))), uvs: null })

// holesOf is how many holes go through a surface, as one goes through a ring.
function holesOf(on) {
  const up = Int32Array.from({ length: on.count }, (_, i) => i)
  const rim = Int32Array.from({ length: on.count }, (_, i) => i) // the points of each rim hang together
  let [points, edges, parts, rims] = [0, 0, 0, 0]
  const rimmed = new Uint8Array(on.count)
  for (let e = 0; e < on.faces * 3; e++) {
    const [a, b] = [on.corners[e], on.corners[next(e)]]
    up[topOf(up, a)] = topOf(up, b)
    if (on.across[e] < e) edges++
    if (on.across[e] >= 0) continue
    rimmed[a] = rimmed[b] = 1
    rim[topOf(rim, a)] = topOf(rim, b)
  }
  for (let i = 0; i < on.count; i++) {
    if (on.at[i] < 0) continue
    points++
    if (topOf(up, i) === i) parts++
    if (rimmed[i] && topOf(rim, i) === i) rims++
  }
  return Math.round((2 * parts - rims - (points - edges + on.faces)) / 2)
}

function areaOf(on) {
  let sum = 0
  const n = [0, 0, 0]
  for (let f = 0; f < on.faces; f++) sum += on.area(f, n) / 2
  return sum
}

// ---- one half of what has two ----------------------------------------------------------------------------------

// half is what of a surface lies where an axis goes to from 0: it is cut there, and what lies beyond is gone. Where it is rough at the
// middle, small pieces of it come over from the other side, and small holes are in it: what is smaller than `least` is not counted.
function half(on, axis, least) {
  const at = (i) => on.points[i * 3 + axis]
  let far = 0
  for (let i = 0; i < on.count; i++) far = Math.max(far, Math.abs(at(i)))
  const near = far * 1e-6
  for (let i = 0; i < on.count; i++) if (Math.abs(at(i)) <= near) on.points[i * 3 + axis] = 0
  for (const i of straysOf(on, at, least)) on.points[i * 3 + axis] = at(i) > 0 ? 0 : near * 2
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

// straysOf are the points of those parts on either side of a middle that are smaller than that: at(i) says how far a point is over it.
function straysOf(on, at, least) {
  const up = Int32Array.from({ length: on.count }, (_, i) => i)
  const side = Int8Array.from({ length: on.count }, (_, i) => Math.sign(at(i)))
  const size = new Float64Array(on.count)
  const n = [0, 0, 0]
  for (let e = 0; e < on.faces * 3; e++) {
    const [a, b] = [on.corners[e], on.corners[next(e)]]
    if (side[a] === side[b]) up[topOf(up, a)] = topOf(up, b)
    size[a] += on.area(faceOf(e), n) / 6
  }
  const all = new Float64Array(on.count)
  for (let i = 0; i < on.count; i++) all[topOf(up, i)] += size[i]
  return Array.from({ length: on.count }, (_, i) => i).filter((i) => side[i] && all[topOf(up, i)] < least)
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

// here is a place on the side that is made.
const here = (p, axes) => p.map((n, k) => (axes.includes(k) ? Math.abs(n) : n))

// drawnBy lays what is said of lines on the dense surface: [{ which, n, line: { points, closed }, about }]. about is the place
// and the radius of a ring about something.
function drawnBy(ground, lines, axes, edge) {
  const out = []
  let which = DRAWN
  const put = (n, line, about = null) => {
    // A line on the other side of the middle, or drawn a second time, may be one that is there.
    const samples = line.points.filter((_, i) => i % Math.max(1, Math.floor(line.points.length / 40)) === 0)
    if (out.some((one) => samples.every((p) => one.line.points.some((q) => distance(p, q) < edge * TWICE)))) return
    out.push({ which: which++, n, line, about })
  }
  lines.forEach((one, n) => {
    try {
      for (const p of one.path ?? [one.ring ?? one.round].filter(Boolean)) ground.meant(here(p, axes))
      if (one.path) for (const line of parted(one, axes)) put(n, ground.path(line.points, { closed: line.closed, step: edge / 5 }))
      else if (one.ring) put(n, ground.ring(here(one.ring, axes), one.way ?? null))
      else if (one.round) for (let k = 1; k <= (one.rings ?? 2); k++) put(n, ground.round(here(one.round, axes), (one.radius * k) / (one.rings ?? 2)), { at: here(one.round, axes), radius: one.radius })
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
      if (!signs.includes(1) || !signs.includes(-1)) return [{ ...line, points: line.points.map((p) => here(p, [axis])) }]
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
      return pieces.filter((piece) => piece.length > 1).map((piece) => ({ closed: false, points: piece.map((p) => here(p, [axis])) }))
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

// spreadOn has what is said of the points of a surface as it is now be known at every place there: one gives the place.
function spreadOn(on, values) {
  const tree = new Tree(on.points.slice(0, on.count * 3), Uint32Array.from(on.corners))
  const { index } = tree
  return (x, y, z) => {
    tree.nearest(x, y, z)
    return [0, 1, 2].reduce((sum, k) => sum + values[index[tree.found * 3 + k]] * tree.parts[k], 0)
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
