// shift.js: what moves the points of a body and leaves its faces as they hang together: moved, turned and sized, laid level,
// made round, evened out, slid along the surface.
import { areaVector, pointOf } from '../body.js'
import { aboutLines, fail, lookOf, middleOf, outOf, partsOf, someEdges, somePoints, square } from '../draft.js'
import { denseIn, groundOf, onto } from '../lay.js'
import { netOf, other } from '../net.js'
import { facesOf, missed, wayOf } from '../select.js'
import { say } from '../told.js'
import { STILL, add, between, distance, dot, length, mix, mul, spin, sub, times, turnOf, unit } from '../vec.js'

const isNear = (list, value) => list.every((n) => Math.abs(n - value) < 1e-9)

// moved is a body with some points elsewhere: to(i) gives the new place of one.
function withPoints(of, ids, to) {
  const points = Array.from(of.points)
  for (const i of ids) [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]] = to(i)
  return { ...of, points }
}
const ON = { kind: 'object', of: null, own: true, about: 'has what it moves stay on the surface of this object, as that is by itself: a light mesh on its sculpt, wherever the two stand' }

// surfaceIn is a function that lays a point on the surface of the object `on`, or null where none is said. A point whose place
// would be on the other side of a thin wall stays where it was.
function surfaceIn(of, ids, on, { others = {} } = {}) {
  if (!on) return null
  const net = netOf(of)
  const ground = groundOf(denseIn(others[`${on} by itself`], on))
  const isThere = (p) => {
    try {
      return void ground.meant(p)
    } catch (error) {
      throw new Error(`what it moves does not lie on ${on}, as the two are by themselves. Give this one the position, rotation and scale of ${on}, as a light mesh has them of its sculpt: ${error.message}`, { cause: error })
    }
  }
  for (const i of ids) isThere(pointOf(of.points, i))
  return (i, to, was) => onto(ground, to, unit(looksAt(net, i).reduce(add, [0, 0, 0]), [0, 0, 0])) ?? was
}

const meant = (own) => [...own.keys()].filter((i) => own[i] > 0)
const looksAt = (net, i) => net.around(i).map((f) => net.looks[f])

// islandsOf sorts points into those that hang together by edges.
function islandsOf(of, ids) {
  const net = netOf(of)
  const left = new Set(ids)
  const out = []
  for (const first of ids) {
    if (!left.delete(first)) continue
    const part = [first]
    for (const i of part) for (const e of net.at(i)) if (left.delete(other(net.edges[e], i))) part.push(other(net.edges[e], i))
    out.push(part)
  }
  return out
}

export const move = {
  label: 'Move',
  about: 'moves, turns and sizes faces, edges or points, all with one centre. With soft in the choice what lies around goes along, less and less',
  fields: {
    select: { kind: 'select', of: null, needed: true, about: 'what moves; soft in it has the points beyond go along, such as { "near": [0, 1, 0], "radius": 0.1, "soft": 0.3 }' },
    by: { kind: 'point', of: [0, 0, 0], about: 'how far, [x, y, z] in metres' },
    turn: { kind: 'turn', of: [0, 0, 0], about: 'how it is turned about x, y and z, in degrees' },
    size: { kind: 'scale', of: [1, 1, 1], about: 'how large it becomes, one number or one for each axis' },
    out: { kind: 'offset', of: 0, about: 'how far each point goes along its own normal, in metres: above 0 swells it, below 0 draws it in' },
    about: { kind: 'point', place: true, of: null, about: 'the place that it is turned and sized about; when left out the middle of what is chosen' },
    each: { kind: 'flag', of: false, about: 'turns and sizes each patch that hangs together about its own middle' },
    on: ON,
  },
  make: (of, { select, by, turn, size, out, about, each, on }, context) => {
    if (on && out) fail('on has the points stay on a surface, and out takes them off it: say one of them')
    if (!on && isNear(by, 0) && isNear(turn, 0) && isNear(size, 1) && !out) fail('say by, turn, size or out: as it is nothing moves')
    if (each && about) fail('each has every patch turn about its own middle: leave out about')
    const net = netOf(of)
    const own = somePoints(of, select)
    const ids = meant(own)
    const lie = surfaceIn(of, ids, on, context)
    const spun = isNear(turn, 0) ? null : turnOf(turn)
    const middle = (list) => {
      const full = list.filter((i) => own[i] > 0.999)
      return middleOf(of.points, full.length ? full : list)
    }
    const centres = new Map()
    if (each) for (const part of islandsOf(of, ids)) {
      const centre = middle(part)
      for (const i of part) centres.set(i, centre)
    }
    const one = about ?? (each ? null : middle(ids))
    return withPoints(of, ids, (i) => {
      const p = pointOf(of.points, i)
      const much = own[i]
      const centre = one ?? centres.get(i)
      let v = times(sub(p, centre), size.map((n) => 1 + (n - 1) * much))
      if (spun) v = spin(much > 0.999999 ? spun : between(STILL, spun, much), v)
      const to = add(add(centre, v), mul(by, much))
      return lie ? lie(i, to, p) : out ? add(to, mul(outOf(looksAt(net, i)), out * much)) : to
    })
  },
}

export const level = {
  label: 'Level',
  about: 'lays points on one plane: a flat top, a straight cut, a foot that stands',
  fields: {
    select: { kind: 'select', of: null, needed: true, about: 'which faces, edges or points' },
    way: { kind: 'way', of: null, about: 'which way the plane looks, up for a level one; when left out as they lie on the whole' },
    at: { kind: 'point', place: true, of: null, about: 'a place that the plane goes through; when left out their middle' },
    part: { kind: 'part', of: 1, about: 'how far they go there: 0.5 is half of the way' },
  },
  make: (of, { select, way, at, part }) => {
    const own = somePoints(of, select)
    const ids = meant(own)
    if (!way && ids.length < 3) fail('fewer than three points are chosen, so they have no plane of their own: say way')
    const middle = at ?? middleOf(of.points, ids)
    const look = way ? wayOf(way) : planeOf(of, select, ids)
    return withPoints(of, ids, (i) => {
      const p = pointOf(of.points, i)
      return sub(p, mul(look, dot(sub(p, middle), look) * own[i] * part))
    })
  },
}

// planeOf is where the plane looks that some points lie nearest to: that of the faces they were chosen by, if there are any.
function planeOf(of, choice, ids) {
  const own = new Set(ids)
  const faces = aboutLines(choice) ? [] : of.faces.filter((face) => face.every((i) => own.has(i)))
  const sum = faces.reduce((all, face) => add(all, areaVector(of.points, face)), [0, 0, 0])
  if (length(sum) > 1e-12) return unit(sum)
  // The way in which they are spread least: taken out of the two in which they are spread most.
  const middle = middleOf(of.points, ids)
  const spread = [0, 0, 0].map(() => [0, 0, 0])
  for (const i of ids) {
    const v = sub(pointOf(of.points, i), middle)
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) spread[r][c] += v[r] * v[c]
  }
  const all = spread[0][0] + spread[1][1] + spread[2][2] || 1
  let look = [0.36, 0.8, 0.48]
  for (let k = 0; k < 200; k++) look = unit([0, 1, 2].map((r) => look[r] * all - dot(spread[r], look)), look)
  return look
}

export const circle = {
  label: 'Make round',
  about: 'makes the outline of faces, or loops of edges, a circle: the ground for a limb, a neck, a spout or a hole',
  fields: {
    select: { kind: 'select', of: null, needed: true, about: 'faces, whose outline becomes round, or a loop of edges, such as { "loop": [0, 1, 0.5] }; each patch by itself' },
    radius: { kind: 'length', of: null, about: 'its radius in metres; when left out as far out as they are on the whole' },
    even: { kind: 'flag', of: true, about: 'spreads the points evenly round it' },
    flat: { kind: 'flag', of: true, about: 'lays it on a plane' },
    part: { kind: 'part', of: 1, about: 'how far they go there: 0.5 is half of the way' },
  },
  make: (of, { select, radius, even, flat, part }) => {
    const net = netOf(of)
    const faces = aboutLines(select) ? [] : facesOf(of, select)
    if (radius === 0) fail('radius has to be above 0: merge makes them one point')
    const goes = new Map()
    const loops = []
    const inner = []
    if (faces.length) {
      for (const group of partsOf(of, faces)) {
        const own = new Set(group)
        const line = group.flatMap((f) => net.sides(f).filter((e) => net.edges[e].faces.filter((g) => own.has(g)).length === 1))
        const found = loopsIn(net, line)
        loops.push(...found)
        const rim = new Set(found.flat())
        inner.push({ rim: [...rim], ids: [...new Set(group.flatMap((f) => of.faces[f]))].filter((i) => !rim.has(i)) })
      }
    } else loops.push(...loopsIn(net, someEdges(of, select)))
    if (!loops.length) throw missed(of, select, 'edges')
    say({ loops: loops.length, ...(faces.length ? { faces: faces.length } : {}) })
    for (const loop of loops) {
      const places = loop.map((i) => pointOf(of.points, i))
      const n = loop.length
      const middle = middleOf(of.points, loop)
      const look = unit(lookOf(places), [0, 1, 0])
      const [x, y] = square(look)
      const polar = places.map((p) => {
        const v = sub(p, middle)
        return { up: dot(v, look), far: Math.hypot(dot(v, x), dot(v, y)), turn: Math.atan2(dot(v, y), dot(v, x)) }
      })
      const wide = radius ?? polar.reduce((sum, { far }) => sum + far, 0) / n
      // Evenly spread they are turned so that they go as little as they can.
      let [sin, cos] = [0, 0]
      polar.forEach(({ turn }, k) => {
        const off = turn - (Math.PI * 2 * k) / n
        sin += Math.sin(off)
        cos += Math.cos(off)
      })
      const first = Math.atan2(sin, cos)
      loop.forEach((i, k) => {
        const turn = even ? first + (Math.PI * 2 * k) / n : polar[k].turn
        const to = add(add(middle, add(mul(x, Math.cos(turn) * wide), mul(y, Math.sin(turn) * wide))), mul(look, flat ? 0 : polar[k].up))
        goes.set(i, mix(places[k], to, part))
      })
    }
    // What lies within goes along with the outline: the nearer a point of that is, the more.
    for (const { rim, ids } of inner) {
      for (const i of ids) {
        const p = pointOf(of.points, i)
        let [by, all] = [[0, 0, 0], 0]
        for (const j of rim) {
          const was = pointOf(of.points, j)
          const near = 1 / Math.max(distance(p, was), 1e-9) ** 2
          by = add(by, mul(sub(goes.get(j), was), near))
          all += near
        }
        goes.set(i, add(p, mul(by, 1 / all)))
      }
    }
    return withPoints(of, [...goes.keys()], (i) => goes.get(i))
  },
}

// loopsIn are the closed lines that some edges make, or an Error where they make none.
function loopsIn(net, edges) {
  const at = new Map()
  for (const e of edges) for (const i of [net.edges[e].a, net.edges[e].b]) at.set(i, [...(at.get(i) ?? []), e])
  if ([...at.values()].some((list) => list.length !== 2)) fail('the edges that it meets make no closed line: choose a loop, a rim, or a patch of faces')
  const left = new Set(edges)
  const out = []
  for (const first of edges) {
    if (!left.has(first)) continue
    const line = [net.edges[first].a]
    let e = first
    let i = net.edges[first].b
    left.delete(first)
    while (i !== line[0]) {
      line.push(i)
      e = at.get(i).find((one) => one !== e)
      left.delete(e)
      i = other(net.edges[e], i)
    }
    out.push(line)
  }
  return out
}

export const relax = {
  label: 'Relax',
  about: 'evens points out between those beside them: takes dents and crowding away after moving things about. What is not chosen stays, and holds the rest',
  fields: {
    select: { kind: 'select', of: null, needed: true, about: 'which faces, edges or points; all of a body draws it together a little' },
    times: { kind: 'count', of: 5, min: 1, max: 200, about: 'how often: the more, the smoother' },
    part: { kind: 'part', of: 0.5, about: 'how far each goes at a time' },
    keep: { kind: 'flag', of: false, about: 'has them slide over the surface only, so that the form stays and just the faces get even' },
    on: ON,
  },
  make: (of, { select, times: often, part, keep, on }, context) => {
    const net = netOf(of)
    const own = somePoints(of, select)
    const ids = meant(own)
    const lie = surfaceIn(of, ids, on, context)
    const points = Array.from(of.points)
    // A point on an open rim goes along the rim.
    const beside = ids.map((i) => {
      const rims = net.at(i).filter((e) => net.edges[e].faces.length === 1)
      return (rims.length ? rims : net.at(i)).map((e) => other(net.edges[e], i))
    })
    for (let k = 0; k < often; k++) {
      const next = ids.map((i, n) => {
        const p = pointOf(points, i)
        if (!beside[n].length) return p
        let by = mul(sub(middleOf(points, beside[n]), p), part * own[i])
        if (keep) {
          const look = unit(net.around(i).reduce((sum, f) => add(sum, areaVector(points, of.faces[f])), [0, 0, 0]), [0, 0, 0])
          by = sub(by, mul(look, dot(by, look)))
        }
        return lie ? lie(i, add(p, by), p) : add(p, by)
      })
      ids.forEach((i, n) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]] = next[n])
    }
    return { ...of, points }
  },
}

export const slide = {
  label: 'Slide',
  about: 'moves a loop of edges, or points, along the edges that lead away from it: a seam or a row goes elsewhere and the form stays',
  fields: {
    select: { kind: 'select', of: null, needed: true, about: 'which edges or points, such as { "loop": [0.5, 0, 0.5] }' },
    to: { kind: 'way', of: null, needed: true, about: 'which way' },
    part: { kind: 'factor', of: 0.5, min: 0.001, max: 0.98, about: 'how far along the edge that leads there: 0.5 is half of it' },
    on: ON,
  },
  make: (of, { select, to, part, on }, context) => {
    const net = netOf(of)
    const own = somePoints(of, select)
    const way = wayOf(to)
    const ids = meant(own)
    const lie = surfaceIn(of, ids, on, context)
    const goes = new Map()
    for (const i of ids) {
      const p = pointOf(of.points, i)
      let [best, least] = [null, 0.05]
      for (const e of net.at(i)) {
        const j = other(net.edges[e], i)
        if (own[j] > 0) continue
        const v = sub(pointOf(of.points, j), p)
        const along = dot(unit(v, [0, 0, 0]), way)
        if (along > least) [best, least] = [v, along]
      }
      if (!best) continue
      const place = add(p, mul(best, part * own[i]))
      goes.set(i, lie ? lie(i, place, p) : place)
    }
    if (!goes.size) fail(`no edge leads that way from the ${ids.length} points that it meets`)
    say({ points: goes.size })
    return withPoints(of, [...goes.keys()], (i) => goes.get(i))
  },
}
