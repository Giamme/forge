// pull.js: what pulls faces and open edges out of a body, or into it: extrude and inset. Both leave the outline of the chosen
// faces where it is, make as many rows of walls from there as they are told, and put the faces themselves at the end.
import { MIRROR, acrossOf, alike, axesOf } from '../across.js'
import { areaVector, pointOf } from '../body.js'
import { crossesItself } from '../cap.js'
import { AROUND, BARE, Draft, NEW, aboutLines, below, fail, middleOf, outOf, partsOf, plain, rimsOf, someEdges, someFaces, unrolled, uvAt } from '../draft.js'
import { outFrom, placeSay } from '../lay.js'
import { netOf } from '../net.js'
import { through } from '../path.js'
import { edgesOf, wayOf } from '../select.js'
import { say } from '../told.js'
import { ON, groundIn } from './shift.js'
import { RAD, add, cross, distance, dot, halfway, length, mul, spin, sub, turnAbout, turnBetween, turned, unit } from '../vec.js'

// ---- the rows of walls ---------------------------------------------------------------------------------------

// cornersOf sorts the corners of some faces: { of, around }. of[n][i] is the bundle that the i-th corner of the n-th face
// belongs to: all corners at a point whose faces hang together there. A bundle is { point, faces, sides, inner }: sides are
// the edges of the outline that meet there, as [face, side], and one that is inner has none and is the only one at its point.
export function cornersOf(of, faces) {
  const net = netOf(of)
  const place = new Map(faces.map((f, n) => [f, n]))
  const own = (e) => net.edges[e].faces.filter((f) => place.has(f))
  const around = []
  const bundles = []
  const corners = faces.map((f) => new Array(of.faces[f].length))
  faces.forEach((f, n) => {
    of.faces[f].forEach((point, i) => {
      if (corners[n][i]) return
      const bundle = { point, faces: [], sides: [] }
      bundles.push(bundle)
      const stack = [f]
      while (stack.length) {
        const g = stack.pop()
        const at = of.faces[g].indexOf(point)
        const m = place.get(g)
        if (corners[m][at]) continue
        corners[m][at] = bundle
        bundle.faces.push(g)
        const sides = net.sides(g)
        const wide = sides.length
        for (const side of [at, (at + wide - 1) % wide]) {
          const next = own(sides[side])
          if (next.length === 1) bundle.sides.push([g, side])
          else for (const h of next) if (h !== g) stack.push(h)
        }
      }
      bundle.inner = !bundle.sides.length && bundle.faces.length === net.around(point).length
    })
  })
  faces.forEach((f) => net.sides(f).forEach((e, side) => own(e).length === 1 && around.push([f, side])))
  return { corners, bundles, around, place }
}

// pulled pulls some faces, all that hang together, to another place. rows says where each bundle of corners goes: a list of
// places, one after the other, the last where the faces end. tip says that they all end in one point; pictures(f, i, p) is
// the place of a picture that a corner of a face has there, when it is another than it was.
function pulled(draft, faces, { corners, bundles, around }, { rows, tip = false, pictures = null }) {
  const { of } = draft
  const net = netOf(of)
  const numbers = new Map()
  let end = null
  // A sheet that is pulled whole has nothing under it: what it was becomes its other side, and it is a closed body.
  const loose = around.every(([f, side]) => net.edges[net.sides(f)[side]].faces.length === 1)
  const moves = (one) => one.inner && !loose
  if (tip && new Set(bundles.map(({ point }) => point)).size < bundles.length) fail('their outline touches itself in a point, so it cannot end in one tip: say each, or a small size above 0')
  for (const bundle of bundles) {
    const places = rows(bundle)
    if (moves(bundle)) {
      if (!tip) draft.put(bundle.point, places.at(-1))
      continue
    }
    const lies = [bundle.point, 1]
    numbers.set(bundle, places.map((p, k) => (tip && k === places.length - 1 ? (end ??= draft.point(p, lies)) : draft.point(p, lies))))
  }
  if (!tip) faces.forEach((f, n) => draft.face(corners[n].map((one) => (moves(one) ? one.point : numbers.get(one).at(-1))), pictures ? corners[n].flatMap((one, i) => pictures(f, i, draft.at(moves(one) ? one.point : numbers.get(one).at(-1)))) : of.uvs?.[f], f, NEW))
  const placeOf = new Map(faces.map((f, n) => [f, n]))
  const walls = []
  for (const [f, side] of around) {
    const n = placeOf.get(f)
    const wide = of.faces[f].length
    const [one, two] = [corners[n][side], corners[n][(side + 1) % wide]]
    const [a, b] = [numbers.get(one), numbers.get(two)]
    const flat = pictures ? null : unrolled(of, f, side)
    let [la, lb] = [one.point, two.point]
    let far = 0
    a.forEach((na, k) => {
      const nb = b[k]
      const by = (distance(draft.at(la), draft.at(na)) + distance(draft.at(lb), draft.at(nb))) / 2
      const uv = pictures ? [[side, la], [(side + 1) % wide, lb], [(side + 1) % wide, nb], [side, na]].map(([i, p]) => pictures(f, i, draft.at(p))) : [flat(0, far), flat(1, far), flat(1, far + by), flat(0, far + by)]
      const ids = [la, lb, nb, na]
      if (na === nb) walls.push([ids.slice(0, 3), [...uv[0], ...uv[1], ...halfway(uv[2], uv[3])], f])
      else walls.push([ids, uv.flat(), f])
      far += by
      ;[la, lb] = [na, nb]
    })
  }
  const under = loose ? faces.map((f) => [of.faces[f].slice().reverse(), of.uvs && pairs(of.uvs[f]).reverse().flat(), f]) : []
  for (const [ids, uv, f] of walls) {
    const [one, two] = [distance(draft.at(ids[0]), draft.at(ids[1])), distance(draft.at(ids[1]), draft.at(ids[2]))]
    if (length(areaVector(draft.points, ids)) < one * two * 1e-7) fail('a side of its outline runs the very way that it goes, so that the wall there would have no width: choose faces that look one way, or say swell or another along')
    draft.face(ids, uv, f, AROUND | BARE)
  }
  for (const [ids, uv, f] of under) draft.face(ids, uv, f)
  if (loose) rightSideOut(draft, faces.length * (tip ? 1 : 2) + walls.length)
  if (of.held && !tip) {
    const top = (one) => (moves(one) ? one.point : numbers.get(one).at(-1))
    holdAlong(draft, faces, corners, top)
  }
}

const pairs = (uv) => Array.from({ length: uv.length / 2 }, (_, i) => [uv[i * 2], uv[i * 2 + 1]])

// holdAlong has edges that were held between some faces, or around them, be held where those are now.
function holdAlong(draft, faces, corners, top) {
  const { of } = draft
  const count = of.points.length / 3
  const known = new Map()
  for (let i = 0; i < of.held.length; i += 3) known.set(Math.min(of.held[i], of.held[i + 1]) * count + Math.max(of.held[i], of.held[i + 1]), of.held[i + 2])
  faces.forEach((f, n) => of.faces[f].forEach((a, i) => {
    const next = (i + 1) % of.faces[f].length
    const b = of.faces[f][next]
    const much = known.get(Math.min(a, b) * count + Math.max(a, b))
    if (much) draft.hold(top(corners[n][i]), top(corners[n][next]), much)
  }))
}

// rightSideOut turns the last faces of a draft, which are a closed body, when they look inwards.
function rightSideOut(draft, many) {
  const first = draft.faces.length - many
  let sum = 0
  const from = draft.at(draft.faces[first][0])
  for (let f = first; f < draft.faces.length; f++) sum += dot(areaVector(draft.points, draft.faces[f]), sub(middleOf(draft.points, draft.faces[f]), from))
  if (sum >= 0) return
  for (let f = first; f < draft.faces.length; f++) {
    draft.faces[f] = draft.faces[f].slice().reverse()
    if (draft.uvs) draft.uvs[f] = pairs(draft.uvs[f]).reverse().flat()
  }
}

// ---- extrude -------------------------------------------------------------------------------------------------

const far = { kind: 'offset', of: null, about: 'how far, in metres: above 0 outwards, below 0 into the body' }

export const extrude = {
  label: 'Extrude',
  about: 'pulls faces out of the body, or pushes them into it, with walls behind them: a limb, a horn, a chimney, a recess. Its end is "new", its walls are "around". Open edges are pulled into new faces',
  fields: {
    select: { kind: 'select', of: null, needed: true, about: 'which faces; or which open edges, such as { "rim": true }' },
    by: far,
    what: { kind: 'choice', of: null, from: ['faces', 'edges'], about: 'which of the two is chosen; when left out edges where the choice has a word that is about them, as rim, loop or outline, and else faces' },
    along: { kind: 'way', of: null, about: 'which way; when left out each part goes where its faces look, and an edge where its surface goes on' },
    each: { kind: 'flag', of: false, about: 'pulls every face by itself, in place of all that hang together as one' },
    swell: { kind: 'flag', of: false, about: 'has each point go along its own normal, so that a curved part or a band round a body grows evenly' },
    steps: { kind: 'count', of: null, min: 1, max: 128, about: 'rows of walls; when left out 1, and more where it bends' },
    size: { kind: 'factor', of: 1, min: 0, max: 100, about: 'how large its end is against its beginning; 0 makes a tip' },
    twist: { kind: 'angle', of: 0, min: -3600, max: 3600, about: 'how far its end is turned about the way it goes' },
    bend: { kind: 'angle', of: 0, min: -720, max: 720, about: 'how far it bends on its way, as a horn or a finger does' },
    to: { kind: 'way', of: null, about: 'which way it bends; when left out up, or to the front where it goes up or down' },
    through: { kind: 'points', of: null, least: 1, about: 'places that it goes through one after the other, in place of by: an arm, a tail, a handle' },
    on: { ...ON, about: 'with open edges: has the new faces go on over the surface of this object, as that is by itself: the next row of a light mesh on its sculpt. Each point goes its own way there, unless along says one for all' },
    mirror: { ...MIRROR, about: `with on: ${MIRROR.about}` },
  },
  make: (of, change, context) => {
    const { select, each, what, on } = change
    if (change.by === null && !change.through) fail('say by, how far it goes, or through, places on its way')
    if (!change.by && !change.through && change.size === 1) fail('by 0 pulls nothing out')
    if (change.swell && (change.size !== 1 || change.twist || change.bend || change.through || change.along)) fail('swell has each point go its own way: size, twist, bend, along and through do not go with it')
    // A ring is the band of faces as well: without an open edge that is what is meant.
    const isLines = what ? what === 'edges' : aboutLines(select) && !(select.ring && !edgesOf(of, select).some((e) => netOf(of).edges[e].faces.length === 1))
    if (on) overable(change, isLines)
    if (isLines) return pulledEdges(of, change, context)
    const chosen = someFaces(of, select)
    const net = netOf(of)
    const parts = each ? chosen.map((f) => [f]) : partsOf(of, chosen)
    say({ parts: parts.length })
    const draft = new Draft(of)
    const own = new Set(chosen)
    of.faces.forEach((_, f) => own.has(f) || draft.keep(f))
    for (const faces of parts) {
      const bundle = cornersOf(of, faces)
      if (!bundle.around.length) fail(`all of a closed body is chosen, so there is no edge to pull it from: choose some of its faces, or make it larger with move and out`)
      const go = change.swell ? null : stations(change, () => mainWay(faces.map((f) => areaVector(of.points, of.faces[f]))), middleOf(of.points, [...new Set(bundle.around.map(([f, side]) => of.faces[f][side]))]))
      const steps = change.steps ?? 1
      const rows = ({ point, faces: near }) => {
        const p = pointOf(of.points, point)
        if (go) return go.map((to) => to(p))
        const out = mul(outOf(near.map((f) => net.looks[f])), change.by)
        return Array.from({ length: steps }, (_, k) => add(p, mul(out, (k + 1) / steps)))
      }
      pulled(draft, faces, bundle, { rows, tip: change.size === 0 })
    }
    return draft.done()
  },
}

// mainWay is the way that some directions, each as long as it counts, go together, or null where they go all ways.
function mainWay(ways) {
  const sum = ways.reduce(add, [0, 0, 0])
  const all = ways.reduce((n, way) => n + length(way), 0)
  return length(sum) > all * 0.05 ? unit(sum) : null
}

// stations are the places on the way of what is pulled: for each a function that takes a place of the outline there.
function stations({ by, along, steps, size, twist, bend, to, through: places }, main, middle) {
  const way = along ? wayOf(along) : main()
  if (!way) fail('its faces look all ways, so there is no one way out: say along, or swell to have each point go its own')
  const many = steps ?? (places ? places.length * 4 : bend ? Math.max(4, Math.ceil(Math.abs(bend) / 15)) : 1)
  const sized = (k) => 1 + (size - 1) * k
  const turn = (k) => (twist ? turnAbout(way, twist * k) : null)
  // stand puts a place of the outline to the middle, turned and as large as it is there.
  const stand = (k, centre, q) => {
    const own = turn(k)
    const all = q && own ? turned(q, own) : (q ?? own)
    const much = sized(k)
    return (p) => {
      const v = mul(sub(p, middle), much)
      return add(centre, all ? spin(all, v) : v)
    }
  }
  const ks = Array.from({ length: many }, (_, i) => (i + 1) / many)
  if (places) {
    const line = places.length > 1 || distance(places[0], middle) > 0 ? curve([middle, ...places], many) : fail('through has only the place where it begins')
    let q = null
    let last = way
    return line.map(({ at, to: ahead }, i) => {
      const step = turnBetween(last, ahead)
      q = q ? turned(step, q) : step
      last = ahead
      return stand((i + 1) / many, at, q)
    })
  }
  if (!bend) return ks.map((k) => stand(k, add(middle, mul(way, by * k)), null))
  const goes = by < 0 ? mul(way, -1) : way
  const said = to ? wayOf(to) : Math.abs(goes[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0]
  const lean = sub(said, mul(goes, dot(said, goes)))
  if (length(lean) < 1e-6) fail('it bends the way that it goes: say to, another way')
  const side = unit(lean)
  const axis = cross(goes, side)
  const radius = Math.abs(by) / (bend * RAD)
  return ks.map((k) => {
    const angle = bend * k * RAD
    return stand(k, add(middle, add(mul(goes, Math.sin(angle) * radius), mul(side, (1 - Math.cos(angle)) * radius))), turnAbout(axis, bend * k))
  })
}

// curve is a line through places, cut in so many pieces of about one length: { at, to } for the end of each, to is the way
// that it goes there.
function curve(places, many) {
  const clean = places.filter((p, i) => !i || distance(p, places[i - 1]) > 1e-9)
  const line = clean.length > 2 ? through(clean, { parts: 16, places: 3 }) : clean
  const long = [0]
  for (let i = 1; i < line.length; i++) long.push(long[i - 1] + distance(line[i], line[i - 1]))
  const whole = long.at(-1)
  return Array.from({ length: many }, (_, n) => {
    const want = (whole * (n + 1)) / many
    let i = 1
    while (i < line.length - 1 && long[i] < want) i++
    const t = (want - long[i - 1]) / (long[i] - long[i - 1] || 1)
    const [a, b] = [line[i - 1], line[i]]
    const next = n === many - 1 || i === line.length - 1 ? b : line[i + 1]
    // At a corner of the line it goes the way between the two pieces.
    const to = unit(add(unit(sub(b, a)), mul(unit(sub(next, b), sub(b, a)), next === b ? 0 : t)))
    return { at: add(a, mul(sub(b, a), t)), to }
  })
}

// overable says what does not go with new faces that go on over the surface of another object.
function overable({ by, size, twist, bend, through: places }, isLines) {
  if (!isLines) fail('on has a row of new faces go on over a surface from open edges, and faces are pulled off it: choose edges, or leave on out')
  if (size !== 1 || twist || bend || places) fail('on has the new faces go on over a surface: size, twist, bend and through do not go with it')
  if (!(by > 0)) fail('with on by is above 0: back there it would lie on the faces that are there')
}

// onBothSides are some edges, and those that the mirror has for them.
function onBothSides(net, some, sides) {
  const chosen = new Set(some)
  for (const { across } of sides) for (const e of [...chosen]) {
    const [a, b] = [across[net.edges[e].a], across[net.edges[e].b]]
    const other = a >= 0 && b >= 0 ? net.edge(a, b) : undefined
    if (other !== undefined) chosen.add(other)
  }
  return chosen
}

// evenedOut has new points on a surface be the same on both sides: what comes of a point in the middle lies there too, and what
// comes of two that are one another's is one another's. made has { i, k, point } of each, the k-th that comes of point i.
function evenedOut(draft, made, sides) {
  const first = new Map(made.map(({ i, k }, n) => [`${i} ${k}`, n]))
  for (const { axis, across } of sides) {
    const twin = made.map(({ i, k }, n) => (across[i] === i ? n : (first.get(`${across[i]} ${k}`) ?? -1)))
    alike(twin, axis, (n) => draft.at(made[n].point), (n, p) => draft.put(made[n].point, p))
  }
}

// unfolded says where one of the new faces, which begin with a number, looks into the surface that it is to lie on.
function unfolded(draft, from, ground) {
  for (let f = from; f < draft.faces.length; f++) {
    const middle = middleOf(draft.points, draft.faces[f])
    if (dot(areaVector(draft.points, draft.faces[f]), ground.near(middle).looks) <= 0) fail(`a new face folds over at ${placeSay(middle)}: go less far, or choose fewer edges`)
  }
}

// pulledEdges makes new faces from open edges on.
function pulledEdges(of, change, context) {
  const net = netOf(of)
  const sides = change.on ? axesOf(change.mirror).map((axis) => ({ axis, across: acrossOf(of, axis) })) : []
  const chosen = onBothSides(net, someEdges(of, change.select), sides)
  const open = [...chosen].filter((e) => net.edges[e].faces.length === 1)
  if (!open.length) fail(`the ${chosen.size} edges that it meets have faces on both sides: only open edges are pulled out. Choose faces, or cut it open first`)
  const lines = rimsOf(of, open)
  say({ edges: open.length, parts: lines.length })
  const draft = new Draft(of)
  of.faces.forEach((_, f) => draft.keep(f))
  const ground = groundIn(of, [...new Set(lines.flatMap(({ points }) => points))], change.on, context)
  const made = [] // the new points on a surface: { i, k, point }, the k-th that comes of point i
  for (const { points, closed } of lines) {
    const many = points.length
    const last = closed ? many : many - 1
    // Each edge with its face, and the way in which the surface goes on there.
    const edges = Array.from({ length: last }, (_, i) => {
      const [a, b] = [points[i], points[(i + 1) % many]]
      const [f] = net.edges[net.edge(a, b)].faces
      const side = of.faces[f].indexOf(b) // the face has it the other way round
      const goes = sub(pointOf(of.points, a), pointOf(of.points, b))
      return { f, side, long: length(goes), out: unit(cross(goes, net.looks[f]), [0, 0, 0]) }
    })
    const near = (i) => [edges[closed ? (i + many - 1) % many : i - 1], edges[i]].filter(Boolean)
    const go = change.swell || ground ? null : stations(change, () => mainWay(edges.map(({ out, long }) => mul(out, long))), middleOf(of.points, points))
    const steps = change.steps ?? 1
    const tip = change.size === 0
    let end = null
    const rows = points.map((p, i) => {
      const at = pointOf(of.points, p)
      const out = go ? null : ground && change.along ? mul(wayOf(change.along), change.by) : mul(outOf(near(i).map((one) => one.out)), change.by)
      if (ground) {
        const ids = Array.from({ length: steps }, (_, k) => draft.point(outFrom(ground, at, unit(out), (length(out) * (k + 1)) / steps), [p, 1]))
        ids.forEach((point, k) => made.push({ i: p, k, point }))
        return ids
      }
      const places = go ? go.map((to) => to(at)) : Array.from({ length: steps }, (_, k) => add(at, mul(out, (k + 1) / steps)))
      return places.map((place, k) => (tip && k === places.length - 1 ? (end ??= draft.point(place, [p, 1])) : draft.point(place, [p, 1])))
    })
    edges.forEach(({ f, side }, i) => {
      const j = (i + 1) % many
      const flat = unrolled(of, f, side)
      let [a, b] = [points[i], points[j]]
      let gone = 0
      rows[i].forEach((na, k) => {
        const nb = rows[j][k]
        const by = (distance(draft.at(a), draft.at(na)) + distance(draft.at(b), draft.at(nb))) / 2
        const uv = [flat(1, gone), flat(0, gone), flat(0, gone + by), flat(1, gone + by)]
        if (na === nb) draft.face([a, b, nb], [...uv[0], ...uv[1], ...halfway(uv[2], uv[3])], f, NEW | BARE)
        else draft.face([a, b, nb, na], uv.flat(), f, NEW | BARE)
        gone += by
        ;[a, b] = [na, nb]
      })
    })
  }
  evenedOut(draft, made, sides)
  if (ground) unfolded(draft, of.faces.length, ground)
  return draft.done()
}

// ---- inset ---------------------------------------------------------------------------------------------------

export const inset = {
  label: 'Inset',
  about: 'makes faces smaller within their own outline, with a frame around them: a panel, a window, the ground for a limb. What is inside is "new", the frame is "around"',
  fields: {
    select: { kind: 'select', of: null, needed: true, about: 'which faces' },
    by: { kind: 'length', of: 0.05, some: true, about: 'how wide the frame is, in metres' },
    depth: { kind: 'offset', of: 0, about: 'how far what is inside then goes out, or in when it is below 0' },
    each: { kind: 'flag', of: false, about: 'gives every face a frame of its own, in place of one around all that hang together' },
  },
  make: (of, { select, by, depth, each }) => {
    const chosen = someFaces(of, select)
    const net = netOf(of)
    const parts = each ? chosen.map((f) => [f]) : partsOf(of, chosen)
    say({ parts: parts.length })
    const draft = new Draft(of)
    const own = new Set(chosen)
    of.faces.forEach((_, f) => own.has(f) || draft.keep(f))
    let most = Infinity
    const ready = parts.map((faces) => {
      const bundle = cornersOf(of, faces)
      if (!bundle.around.length) fail('all of a closed body is chosen, so it has no outline to go in from: choose some of its faces, or say each')
      const goes = new Map() // a bundle -> the way that its corner goes for every metre
      for (const one of bundle.bundles) goes.set(one, outOf(one.sides.map(([f, side]) => inward(of, net, f, side))))
      faces.forEach((f, n) => (most = Math.min(most, roomIn(of, net, f, bundle.corners[n].map((one) => goes.get(one)), by))))
      return { faces, bundle, goes }
    })
    if (by > most * 0.9999) fail(`by ${plain(by)} is more than there is room for: at most ${below(most * 0.999)} fits. Where short edges of its outline leave no room, extrude with by 0 and size 0.9 draws the whole of it in towards its middle`)
    for (const { faces, bundle, goes } of ready) {
      const rows = (one) => {
        const p = add(pointOf(of.points, one.point), mul(goes.get(one), by))
        return [depth ? add(p, mul(outOf(one.faces.map((f) => net.looks[f])), depth)) : p]
      }
      pulled(draft, faces, bundle, { rows, pictures: (f, i, p) => uvAt(of, f, i, p) })
    }
    return draft.done()
  },
}

// inward is the way from a side of a face into it, square to the side.
function inward(of, net, f, side) {
  const face = of.faces[f]
  return unit(cross(net.looks[f], sub(pointOf(of.points, face[(side + 1) % face.length]), pointOf(of.points, face[side]))), [0, 0, 0])
}

// roomIn is how far the corners of a face can go, each its own way, before one of its sides has no length left; by is how
// far they are meant to: an outline with dents may cross itself before that.
export function roomIn(of, net, f, goes, by) {
  const places = of.faces[f].map((i) => pointOf(of.points, i))
  let most = Infinity
  places.forEach((p, i) => {
    const j = (i + 1) % places.length
    const way = sub(places[j], p)
    const long = length(way)
    const less = -dot(sub(goes[j], goes[i]), way) / (long || 1)
    if (less > 1e-12) most = Math.min(most, long / less)
  })
  if (places.length < 5 || by >= most || places.length > 600) return most
  const crosses = (much) => crossesItself(places.map((p, i) => add(p, mul(goes[i], much))), net.looks[f])
  if (!crosses(by)) return most
  let [low, high] = [0, by]
  for (let i = 0; i < 24; i++) {
    const half = (low + high) / 2
    if (crosses(half)) high = half
    else low = half
  }
  return low
}
