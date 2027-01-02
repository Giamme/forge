// select.js: which faces, edges or points of a body something is about, said in words that stay true when the body
// under them changes: where they look, where they lie, what they are called. A choice is an object, and what it says
// holds all at once: { "facing": "up", "box": [[-1, 0.5, -1], [1, 2, 1]] } are the faces that look up and lie in the box.
import { pointOf } from './body.js'
import { farFrom, loopOf, netOf, ringOf } from './net.js'
import { RAD, boxOf, distance, dot, unit } from './vec.js'

export const WAYS = { right: [1, 0, 0], left: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0], front: [0, 0, 1], back: [0, 0, -1], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] }

// NEW is the tag of the faces that the last change that made any has made; while it works it tags them FRESH (change.js).
// Where it made two sorts of them, as an extrude does, the end is new and the walls that go there have the tag AROUND.
export const NEW = 'new'
export const FRESH = 'new!'
export const AROUND = 'around'
export const AFRESH = 'around!'
export const fresh = (of, faces, beside = []) => {
  const tags = of.tags?.slice() ?? of.faces.map(() => null)
  // Faces with the same tags share one list: a million of their own would take more room than the faces.
  const add = (list, tag) => {
    const known = new Map()
    for (const f of list) {
      const was = tags[f] ?? null
      if (!known.has(was)) known.set(was, [...(was ?? []), tag])
      tags[f] = known.get(was)
    }
  }
  add(faces, FRESH)
  add(beside, AFRESH)
  return { ...of, tags }
}

const fail = (what) => {
  throw new Error(what)
}
const isNumber = (n) => typeof n === 'number' && Number.isFinite(n)
const triple = (value, what) => (Array.isArray(value) && value.length >= 3 && value.slice(0, 3).every(isNumber) ? value.slice(0, 3) : fail(what))
const number = (min, max, what) => (value) => (isNumber(value) && value >= min && value <= max ? value : fail(what))
const flag = (value) => (value === true ? true : fail('true'))
const names = (value) => {
  const list = [value].flat()
  if (!list.length || list.some((one) => typeof one !== 'string' || !one.trim())) fail('a name, or a list of names')
  return list.length === 1 ? list[0].trim() : list.map((one) => one.trim())
}
const numbers = (value) => (Array.isArray(value) && value.length && value.every((n) => Number.isInteger(n) && n >= 0) ? value : fail('a list of whole numbers, such as [0, 4, 7]'))
const place = (value) => triple(value, 'a place [x, y, z]')

// way is a direction: a word, or [x, y, z].
export function way(value) {
  const what = `${Object.keys(WAYS).join(', ')}, or a direction [x, y, z]`
  if (typeof value === 'string') return WAYS[value.trim().toLowerCase()] ? value.trim().toLowerCase() : fail(what)
  const out = triple(value, what)
  return Math.hypot(...out) > 1e-9 ? out : fail(what)
}
export const wayOf = (said) => unit(typeof said === 'string' ? WAYS[said] : said)

// CHOICES are the words of a choice: { takes, about, read }.
export const CHOICES = {
  all: { takes: 'true', about: 'all of it', read: flag },
  facing: { takes: 'up | down | left | right | front | back, or [x, y, z]', about: 'faces that look that way', read: way },
  within: { takes: 'degrees; when left out 45, and 20 with side', about: 'with facing: how far they may look past it; with side: how far two faces of it may turn', read: number(0, 180, 'an angle from 0 to 180') },
  box: { takes: '[[x, y, z], [x, y, z]]', about: 'what lies in a box, by its least and its greatest corner', read: (value) => (Array.isArray(value) && value.length === 2 ? value.map((one) => triple(one, 'two corners')) : fail('two corners, [[x, y, z], [x, y, z]]')) },
  near: { takes: '[x, y, z]', about: 'the one nearest to a place; with radius, all that lie in a ball about it', read: place },
  radius: { takes: 'metres', about: 'with near: how large that ball is', read: number(0, 1e5, 'a length in metres') },
  loop: { takes: '[x, y, z]', about: 'the loop of edges that goes through the edge nearest to a place: one near the middle of an edge, as at a corner several are as near', read: place },
  ring: { takes: '[x, y, z]', about: 'the band of faces across the edge nearest to a place, such as the one between two cuts, or the edges that it crosses', read: place },
  part: { takes: '[x, y, z]', about: 'all that hangs together with the face nearest to a place', read: place },
  side: { takes: '[x, y, z]', about: 'the whole flat or gently curved side that the face nearest to a place is of, up to where it turns: one side of a box, all round a pipe', read: place },
  sharp: { takes: 'degrees', about: 'edges whose faces turn by at least that much', read: number(0, 180, 'an angle from 0 to 180') },
  rim: { takes: 'true, or [x, y, z]', about: 'open edges, with a face on one side only; with a place the whole of the rim that is nearest to it', read: (value) => (Array.isArray(value) ? place(value) : flag(value)) },
  outline: { takes: 'true', about: 'only the edges around the faces that the rest says, not those between them', read: flag },
  tag: { takes: 'a name, or a list', about: 'faces that were given that name; "new" are those that the change before made: the end of an extrude or an inset, the strips of a bevel; "around" are the walls that it made around them', read: names },
  mark: { takes: 'a name', about: 'points as strongly as a mark says', read: names },
  material: { takes: 'a name, or a list', about: 'faces of that material', read: names },
  faces: { takes: '[0, 4, …]', about: 'faces by their numbers', read: numbers },
  points: { takes: '[0, 4, …]', about: 'points by their numbers', read: numbers },
  every: { takes: 'a whole number', about: 'only each second, third … of them, in the order of their numbers, such as every other side of a cylinder', read: number(2, 1000, 'a whole number of 2 or more') },
  grow: { takes: 'a whole number', about: 'that many rows more round it, or fewer when it is below 0', read: number(-64, 64, 'a whole number from -64 to 64') },
  soft: { takes: 'metres', about: 'points beyond it go along, less and less up to that far', read: number(0, 1e5, 'a length in metres') },
  any: { takes: '[choice, …]', about: 'what one of several choices says', read: (value) => (Array.isArray(value) && value.length ? value.map(readChoice) : fail('a list of choices')) },
  not: { takes: 'choice', about: 'without what that choice says', read: (value) => readChoice(value) },
}

// readChoice reads a choice, or throws an Error that says what it takes. A name alone is a tag.
export function readChoice(value) {
  if (value === 'all') return { all: true }
  if (typeof value === 'string' && value.trim()) return { tag: value.trim() }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail('a choice, such as { "facing": "up" } or { "near": [0, 1, 0], "radius": 0.2 }')
  const out = {}
  for (const [key, one] of Object.entries(value)) {
    if (one === undefined || one === null || one === false) continue
    if (!CHOICES[key]) fail(`a choice of ${Object.keys(CHOICES).join(', ')}, and not ${key}`)
    try {
      out[key] = CHOICES[key].read(one)
    } catch (error) {
      fail(`a choice, whose ${key} is ${error.message}`)
    }
  }
  if (!Object.keys(out).length) fail('a choice that says something, such as { "facing": "up" }')
  if (out.radius !== undefined && !out.near) fail('a choice with near beside its radius')
  if (out.within !== undefined && !out.facing && !out.side) fail('a choice with facing or side beside its within')
  if (out.every !== undefined && !Number.isInteger(out.every)) fail('a choice, whose every is a whole number of 2 or more')
  return out
}

// byNumbers says whether a choice tells faces or points by their numbers: those are others once what comes before it changes.
export const byNumbers = (choice) => Boolean(choice && (choice.faces || choice.points || choice.any?.some(byNumbers) || byNumbers(choice.not)))

const nearest = (count, far) => {
  let [best, least] = [-1, Infinity]
  for (let i = 0; i < count; i++) {
    const d = far(i)
    if (d < least) [best, least] = [i, d]
  }
  return best
}
const inside = (box, p) => p.every((n, k) => n >= Math.min(box[0][k], box[1][k]) - 1e-9 && n <= Math.max(box[0][k], box[1][k]) + 1e-9)
const has = (said, list) => list?.some((one) => [said].flat().includes(one)) ?? false

// farOf is how far a place is from a face: by its triangles as they fan out from its first corner.
export function farOf({ points, faces }, f, p) {
  const face = faces[f]
  const at = face.map((i) => pointOf(points, i))
  let least = Infinity
  for (let i = 1; i < face.length - 1; i++) least = Math.min(least, farTriangle(p, at[0], at[i], at[i + 1]))
  return least
}

export function farTriangle(p, a, b, c) {
  return distance(p, onTriangle(p, a, b, c))
}

// onTriangle is the place of a triangle that is nearest to p. It is asked for every triangle of a body, so it has a
// difference of its own: with sub of vec.js a choice took up to a quarter longer once the check had run in the same page.
export function onTriangle(p, a, b, c) {
  const less = (x, y) => [x[0] - y[0], x[1] - y[1], x[2] - y[2]]
  const along = (x, way_, t) => [x[0] + way_[0] * t, x[1] + way_[1] * t, x[2] + way_[2] * t]
  const [ab, ac, ap] = [less(b, a), less(c, a), less(p, a)]
  const [d1, d2] = [dot(ab, ap), dot(ac, ap)]
  if (d1 <= 0 && d2 <= 0) return a
  const bp = less(p, b)
  const [d3, d4] = [dot(ab, bp), dot(ac, bp)]
  if (d3 >= 0 && d4 <= d3) return b
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return along(a, ab, d1 / (d1 - d3 || 1))
  const cp = less(p, c)
  const [d5, d6] = [dot(ab, cp), dot(ac, cp)]
  if (d6 >= 0 && d5 <= d6) return c
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return along(a, ac, d2 / (d2 - d6 || 1))
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return along(b, less(c, b), (d4 - d3) / (d4 - d3 + d5 - d6 || 1))
  const all = va + vb + vc || 1
  return along(along(a, ab, vb / all), ac, vc / all)
}

const nearFace = (of, p) => nearest(of.faces.length, (f) => farOf(of, f, p))
const nearEdge = (of, p) => {
  const { edges } = netOf(of)
  return nearest(edges.length, (e) => farFrom(of.points, edges[e], p))
}

function partOf(of, first) {
  const net = netOf(of)
  const out = new Set([first])
  const stack = [first]
  while (stack.length) for (const e of net.sides(stack.pop())) for (const f of net.edges[e].faces) if (!out.has(f)) (out.add(f), stack.push(f))
  return out
}

// sideOf are the faces that one comes to from a face without a turn of more than so many degrees between two of them.
function sideOf(of, first, most) {
  const net = netOf(of)
  const least = Math.cos(most * RAD) - 1e-9
  const out = new Set([first])
  const stack = [first]
  while (stack.length) {
    const f = stack.pop()
    for (const e of net.sides(f)) for (const n of net.edges[e].faces) if (!out.has(n) && dot(net.looks[f], net.looks[n]) >= least) (out.add(n), stack.push(n))
  }
  return out
}

const everyOne = (list, n) => (n ? list.filter((_, i) => i % n === 0) : list)

// facesOf gives the numbers of the faces that a choice means, in their order. Points and edges that it names mean the
// faces that have them all.
export function facesOf(of, choice) {
  const net = netOf(of)
  let keep = of.faces.map(() => true)
  const only = (test) => (keep = keep.map((so, f) => so && test(f)))
  const { facing, within, box, near, radius, loop, ring, part, side, sharp, rim, outline, tag, mark, material, faces, points, every, any, not, grow } = choice
  if (facing) {
    const [to, least] = [wayOf(facing), Math.cos((within ?? 45) * RAD) - 1e-9]
    only((f) => dot(net.looks[f], to) >= least)
  }
  if (box) only((f) => inside(box, net.middles[f]))
  if (near && radius !== undefined) only((f) => farOf(of, f, near) <= radius)
  if (tag) only((f) => has(tag, of.tags?.[f]))
  if (material) only((f) => [material].flat().includes(of.looks?.[f] ?? null))
  if (faces) {
    const those = new Set(faces)
    only((f) => those.has(f))
  }
  if (points || mark) {
    const own = pointsOf(of, { ...(points ? { points } : {}), ...(mark ? { mark } : {}) })
    only((f) => of.faces[f].every((i) => own[i] > 0.5))
  }
  if (loop || rim || sharp !== undefined) {
    const own = new Set(edgesOf(of, { ...(loop ? { loop } : {}), ...(rim ? { rim } : {}), ...(sharp !== undefined ? { sharp } : {}) }))
    only((f) => net.sides(f).some((e) => own.has(e)))
  }
  if (ring) {
    const band = new Set(ringOf(of, nearEdge(of, ring)).faces)
    only((f) => band.has(f))
  }
  if (part) {
    const whole = of.faces.length ? partOf(of, nearFace(of, part)) : new Set()
    only((f) => whole.has(f))
  }
  if (side) {
    const whole = of.faces.length ? sideOf(of, nearFace(of, side), within ?? 20) : new Set()
    only((f) => whole.has(f))
  }
  if (any) {
    const those = new Set(any.flatMap((one) => facesOf(of, one)))
    only((f) => those.has(f))
  }
  if (not) {
    const those = new Set(facesOf(of, not))
    only((f) => !those.has(f))
  }
  // The nearest is that of those which all else leaves.
  if (near && radius === undefined) {
    const best = nearest(of.faces.length, (f) => (keep[f] ? farOf(of, f, near) : Infinity))
    only((f) => f === best)
  }
  for (let i = 0; i < Math.abs(grow ?? 0); i++) {
    const was = keep
    const beside = (f, test) => of.faces[f].some((p) => net.around(p).some(test))
    keep = was.map((so, f) => (grow > 0 ? so || beside(f, (n) => was[n]) : so && !beside(f, (n) => !was[n])))
  }
  if (outline) {
    const was = keep
    only((f) => net.sides(f).some((e) => around(net, e, (n) => was[n])))
  }
  return everyOne(keep.flatMap((so, f) => (so ? [f] : [])), every)
}

// around says whether an edge lies between a face that is meant and one that is not, or none.
const around = (net, e, meant) => net.edges[e].faces.filter(meant).length === 1

// OF_FACES are the words that only faces know: an edge is meant by them when a face beside it is.
const OF_FACES = ['facing', 'within', 'tag', 'material', 'faces', 'part', 'side']
const picked = (choice, keys) => Object.fromEntries(Object.entries(choice).filter(([key]) => keys.includes(key)))

// edgesOf gives the numbers of the edges (net.js) that a choice means.
export function edgesOf(of, choice) {
  const net = netOf(of)
  let keep = net.edges.map(() => true)
  const only = (test) => (keep = keep.map((so, e) => so && test(e)))
  const { box, near, radius, loop, ring, sharp, rim, outline, mark, points, every, any, not, grow } = choice
  if (outline) {
    const { outline: _, every: __, ...rest } = choice
    const own = new Set(facesOf(of, Object.keys(rest).length ? rest : { all: true }))
    return everyOne(net.edges.flatMap((_edge, e) => (around(net, e, (f) => own.has(f)) ? [e] : [])), every)
  }
  const faces = picked(choice, OF_FACES)
  if (Object.keys(faces).length) {
    const own = new Set(facesOf(of, faces))
    only((e) => net.edges[e].faces.some((f) => own.has(f)))
  }
  if (sharp !== undefined) {
    const most = Math.cos(sharp * RAD) + 1e-9
    only((e) => net.edges[e].faces.length === 2 && dot(net.looks[net.edges[e].faces[0]], net.looks[net.edges[e].faces[1]]) <= most)
  }
  if (rim) only((e) => net.edges[e].faces.length === 1)
  if (Array.isArray(rim)) {
    const own = rimAt(of, rim)
    only((e) => own.has(e))
  }
  if (box) only((e) => inside(box, pointOf(of.points, net.edges[e].a)) && inside(box, pointOf(of.points, net.edges[e].b)))
  if (near && radius !== undefined) only((e) => farFrom(of.points, net.edges[e], near) <= radius)
  if (points || mark) {
    const own = pointsOf(of, { ...(points ? { points } : {}), ...(mark ? { mark } : {}) })
    only((e) => own[net.edges[e].a] > 0.5 && own[net.edges[e].b] > 0.5)
  }
  if (loop && net.edges.length) {
    const own = new Set(loopOf(of, nearEdge(of, loop)))
    only((e) => own.has(e))
  }
  if (ring && net.edges.length) {
    const own = new Set(ringOf(of, nearEdge(of, ring)).edges)
    only((e) => own.has(e))
  }
  if (any) {
    const those = new Set(any.flatMap((one) => edgesOf(of, one)))
    only((e) => those.has(e))
  }
  if (not) {
    const those = new Set(edgesOf(of, not))
    only((e) => !those.has(e))
  }
  if (near && radius === undefined) {
    const best = nearest(net.edges.length, (e) => (keep[e] ? farFrom(of.points, net.edges[e], near) : Infinity))
    only((e) => e === best)
  }
  for (let i = 0; i < Math.abs(grow ?? 0); i++) {
    const was = keep
    const beside = ({ a, b }, test) => [...net.at(a), ...net.at(b)].some(test)
    keep = was.map((so, e) => (grow > 0 ? so || beside(net.edges[e], (n) => was[n]) : so && !beside(net.edges[e], (n) => !was[n])))
  }
  return everyOne(keep.flatMap((so, e) => (so ? [e] : [])), every)
}

// rimAt are the edges of the open rim that is nearest to a place, all that hang together there.
function rimAt(of, p) {
  const net = netOf(of)
  const open = (e) => net.edges[e].faces.length === 1
  const first = nearest(net.edges.length, (e) => (open(e) ? farFrom(of.points, net.edges[e], p) : Infinity))
  const out = new Set(first < 0 ? [] : [first])
  for (const e of out) for (const i of [net.edges[e].a, net.edges[e].b]) for (const n of net.at(i)) if (open(n)) out.add(n)
  return out
}

const OF_EDGES = ['loop', 'ring', 'sharp', 'rim']

// pointsOf gives a number from 0 to 1 for each point: how strongly a choice means it. Only soft and mark give others
// than 0 and 1.
export function pointsOf(of, choice) {
  const count = of.points.length / 3
  const out = new Float64Array(count).fill(1)
  const net = netOf(of)
  const only = (test) => {
    for (let i = 0; i < count; i++) if (out[i] > 0) out[i] *= Number(test(i))
  }
  const { box, near, radius, mark, points, every, outline, any, not, grow, soft } = choice
  if (outline) {
    const { soft: _, ...rest } = choice
    out.fill(0)
    for (const e of edgesOf(of, rest)) out[net.edges[e].a] = out[net.edges[e].b] = 1
    return soft > 0 ? softened(of, out, soft) : out
  }
  const faces = picked(choice, OF_FACES)
  if (Object.keys(faces).length) {
    const own = new Set(facesOf(of, faces).flatMap((f) => of.faces[f]))
    only((i) => own.has(i))
  }
  const lines = picked(choice, OF_EDGES)
  if (Object.keys(lines).length) {
    const own = new Set(edgesOf(of, lines).flatMap((e) => [net.edges[e].a, net.edges[e].b]))
    only((i) => own.has(i))
  }
  if (box) only((i) => inside(box, pointOf(of.points, i)))
  if (near && radius !== undefined) only((i) => distance(pointOf(of.points, i), near) <= radius)
  if (points) {
    const own = new Set(points)
    only((i) => own.has(i))
  }
  if (mark) only((i) => Math.max(...[mark].flat().map((name) => of.marks?.[name]?.[i] ?? 0)))
  if (any) {
    const those = any.map((one) => pointsOf(of, one))
    only((i) => Math.max(...those.map((one) => one[i])))
  }
  if (not) {
    const those = pointsOf(of, not)
    only((i) => 1 - those[i])
  }
  if (near && radius === undefined) {
    const best = nearest(count, (i) => (out[i] > 0 ? distance(pointOf(of.points, i), near) : Infinity))
    only((i) => i === best)
  }
  for (let n = 0; n < Math.abs(grow ?? 0); n++) {
    const was = out.slice()
    for (let i = 0; i < count; i++) for (const e of net.at(i)) out[i] = Math[grow > 0 ? 'max' : 'min'](out[i], was[net.edges[e].a === i ? net.edges[e].b : net.edges[e].a])
  }
  if (every) {
    const own = new Set(everyOne(Array.from(out.keys()).filter((i) => out[i] > 0), every))
    only((i) => own.has(i))
  }
  return soft > 0 ? softened(of, out, soft) : out
}

// softened has the points beyond a choice go along, less and less with their way to it over the surface.
function softened(of, own, soft) {
  const net = netOf(of)
  // A mark that fades already has points that are meant by little: there the strongest within reach counts, not the nearest.
  if (own.some((n) => n > 0 && n < 1)) return strongest(of, own, soft)
  const far = Float64Array.from(own, (n) => (n > 0 ? 0 : Infinity))
  const by = Float64Array.from(own)
  // The nearest first, as Dijkstra did, in buckets of a part of the way.
  const wide = soft / 64
  const rows = Array.from({ length: 66 }, () => [])
  far.forEach((d, i) => d === 0 && rows[0].push(i))
  for (let row = 0; row < rows.length; row++) {
    for (let n = 0; n < rows[row].length; n++) {
      const i = rows[row][n]
      if (Math.floor(far[i] / wide) < row) continue
      for (const e of net.at(i)) {
        const j = net.edges[e].a === i ? net.edges[e].b : net.edges[e].a
        const d = far[i] + distance(pointOf(of.points, i), pointOf(of.points, j))
        if (d >= far[j] || d >= soft) continue
        far[j] = d
        by[j] = by[i]
        rows[Math.floor(d / wide)].push(j)
      }
    }
  }
  return Float64Array.from(far, (d, i) => (d >= soft ? 0 : by[i] * fade(d / soft)))
}

function strongest(of, own, soft) {
  const net = netOf(of)
  const out = Float64Array.from(own)
  const by = Float64Array.from(own)
  const far = new Float64Array(own.length)
  // The strongest first, in rows of a 64th.
  const rows = Array.from({ length: 65 }, () => [])
  const rowOf = (n) => Math.floor((1 - Math.min(1, n)) * 64)
  own.forEach((n, i) => n > 0 && rows[rowOf(n)].push(i))
  for (let row = 0; row < rows.length; row++) {
    for (let n = 0; n < rows[row].length; n++) {
      const i = rows[row][n]
      if (rowOf(out[i]) < row) continue
      for (const e of net.at(i)) {
        const j = net.edges[e].a === i ? net.edges[e].b : net.edges[e].a
        const d = far[i] + distance(pointOf(of.points, i), pointOf(of.points, j))
        const much = d >= soft ? 0 : by[i] * fade(d / soft)
        if (much <= out[j] + 1e-9) continue
        out[j] = much
        by[j] = by[i]
        far[j] = d
        rows[rowOf(much)].push(j)
      }
    }
  }
  return out
}

// fade goes from 1 at 0 to 0 at 1, softly at both ends.
export const fade = (t) => (t <= 0 ? 1 : t >= 1 ? 0 : 1 - t * t * (3 - 2 * t))

// ---- what there is to choose

const count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
const listed = (list, most = 12) => `${list.slice(0, most).join(', ')}${list.length > most ? ` and ${list.length - most} more` : ''}`

// offered says in words what a choice of faces, edges or points of a body can meet: for whoever chose nothing.
export function offered(of, what = 'faces') {
  const net = netOf(of)
  const out = []
  const box = boxOf(of.points)
  const [turning, rims] = [net.edges.filter(({ faces: [f, g] }) => g !== undefined && dot(net.looks[f], net.looks[g]) < Math.cos(30 * RAD)).length, net.edges.filter(({ faces }) => faces.length === 1).length]
  const sum = { faces: count(of.faces.length, 'face'), edges: count(net.edges.length, 'edge'), points: count(of.points.length / 3, 'point') }[what]
  out.push(`there ${sum.startsWith('1 ') ? 'is' : 'are'} ${sum}${of.points.length ? `, from [${box.min.map(short).join(', ')}] to [${box.max.map(short).join(', ')}] in the body's own place` : ''}`)
  if (what === 'faces') {
    const sides = ['up', 'down', 'front', 'back', 'right', 'left']
    const many = Object.fromEntries(sides.map((side) => [side, 0]))
    for (const look of net.looks) many[sides.reduce((best, side) => (dot(look, WAYS[side]) > dot(look, WAYS[best]) + 1e-9 ? side : best))]++
    out.push(sides.filter((side) => many[side]).map((side) => `${many[side]} ${{ up: 'look up', down: 'down', front: 'to the front', back: 'to the back', right: 'right', left: 'left' }[side]}`).join(', '))
  } else out.push(`${turning} of ${what === 'edges' ? 'them' : 'its edges'} turn by more than 30 degrees and ${rims} are open rims`)
  const names_ = new Map()
  for (const tags of of.tags ?? []) for (const tag of tags ?? []) names_.set(tag, (names_.get(tag) ?? 0) + 1)
  if (names_.size) out.push(`names on faces: ${listed([...names_].map(([name, n]) => `${name} (${n})`))}`)
  const looks = new Set((of.looks ?? []).filter(Boolean))
  if (looks.size) out.push(`materials: ${listed([...looks])}`)
  const marks = Object.keys(of.marks ?? {})
  if (marks.length) out.push(`marks: ${listed(marks)}`)
  return out.filter(Boolean).join('; ')
}
const short = (n) => String(Math.round(n * 1000) / 1000 || 0)

// missed is the Error of a choice that meets nothing.
export function missed(of, choice, what = 'faces') {
  const { near, radius } = choice
  const more = []
  if (near && radius !== undefined && of.faces.length) {
    const d = of.faces.reduce((least, _, f) => Math.min(least, farOf(of, f, near)), Infinity)
    if (d > radius) more.push(`the nearest face is ${short(d)} from that place`)
  }
  return new Error(`the choice ${JSON.stringify(choice)} meets none of its ${what}: ${[...more, offered(of, what)].join('; ')}`)
}
