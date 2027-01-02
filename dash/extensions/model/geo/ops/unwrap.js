// unwrap.js: lays a body flat, so that pictures and paint have a place on it: two numbers from 0 to 1 at each corner of a
// face, its place on the square of a picture. What the faces and points say of themselves stays as it is.
import { cut, pointOf } from '../body.js'
import { EMPTY, layDown, layFlat } from '../charts.js'
import { netOf } from '../net.js'
import { edgesOf, facesOf, wayOf } from '../select.js'
import { RAD, cross, dot, unit } from '../vec.js'

const AXES = ['x', 'y', 'z']
const HOW = {
  smart: 'in pieces that look about one way and end at sharp edges, with little stretch',
  box: 'from the six sides, as a box is wrapped',
  cylinder: 'once round an axis, as a label on a tin',
  ball: 'as a map of the world',
  plane: 'as it is seen from one side, what lies behind with it',
  keep: 'the pieces it has already, only packed anew',
}

export const UNWRAP = {
  unwrap: {
    label: 'Lay flat',
    about: 'gives each face a place on the square of a picture. Only pictures of the project need it (map, normalMap, …): layers and paint find their places by themselves',
    group: 'unwrap',
    heavy: true,
    fields: {
      how: { kind: 'choice', of: 'smart', from: Object.keys(HOW), about: Object.entries(HOW).map(([name, text]) => `${name} ${text}`).join('; ') },
      select: { kind: 'select', of: null, about: 'only these faces, the others keep their places; all when left out' },
      seams: { kind: 'select', of: null, about: 'with smart: the edges along which it is cut open, in the place of those it would find, such as { "sharp": 60 } or { "loop": [0, 1, 0] }' },
      angle: { kind: 'angle', of: 60, min: 10, max: 85, about: 'with smart: how far the faces of one piece look away from its middle: less makes more pieces with less stretch' },
      size: { kind: 'length', of: 0, about: 'how many metres of the body one picture covers, which goes on beyond that again and again; 0 has all of the body in one picture' },
      strips: { kind: 'flag', of: false, about: 'with smart: a long thin body, a blade or a pole, has its pieces cut across and laid side by side where they would leave most of the square empty. The cuts follow edges of the body: a few loops round it (loopcut) give them their place' },
      margin: { kind: 'part', of: 0.006, about: 'how far apart the pieces stand, as a part of the square' },
      from: { kind: 'way', of: 'front', about: 'with plane: the side that it is seen from' },
      along: { kind: 'choice', of: 'y', from: AXES, about: 'with cylinder and ball: the axis it goes round' },
      turn: { kind: 'angle', of: 0, min: -360, max: 360, about: 'turns the picture on it' },
    },
    make: unwrap,
  },
}

function unwrap(of, change) {
  const { how, select, seams, size, margin, angle, turn, strips } = change
  const faces = select ? facesOf(of, select) : of.faces.map((_, f) => f)
  if (!faces.length) throw new Error('select means no face of this body')
  const sheet = trianglesOf(of, faces)
  let lines = null
  if (seams) {
    const found = edgesOf(of, seams)
    if (!found.length) throw new Error('seams means no edge of this body')
    const { edges } = netOf(of)
    lines = new Set(found.map((e) => edges[e].a * (of.points.length / 3) + edges[e].b))
  }
  const { points } = of
  let places
  if (how === 'smart' && !size) places = layFlat(points, sheet.tris, { group: sheet.group, cone: angle, seams: lines, margin, strips: strips ? EMPTY : 0 }).uvs
  else if (how === 'keep') {
    if (!of.uvs) throw new Error('it has no places to keep')
    const own = sheet.corners.flatMap(([f, k]) => [of.uvs[f][k * 2], of.uvs[f][k * 2 + 1]])
    places = size ? own : layDown(points, sheet.tris, evened(points, sheet.tris, own), { group: sheet.group, margin }).uvs
  } else {
    const seen = { smart: boxed, box: boxed, cylinder: round, ball: round, plane: planed }[how](of, faces, change)
    const own = sheet.corners.flatMap(([f, k]) => seen.at.get(f).slice(k * 2, k * 2 + 2))
    if (size) places = own.map((n) => n / size)
    else if (seen.sides) places = layDown(points, sheet.tris, own, { group: sheet.group, margin, apart: (a, b) => seen.sides.get(sheet.group[a]) !== seen.sides.get(sheet.group[b]) }).uvs
    else places = filled(own)
  }
  if (turn) places = turnedAbout(places, turn, size ? 0 : 0.5)
  const uvs = of.uvs ? of.uvs.slice() : of.faces.map((face) => face.map(() => [0, 0]).flat())
  for (const f of faces) uvs[f] = of.faces[f].map(() => [0, 0]).flat()
  sheet.corners.forEach(([f, k], i) => {
    uvs[f][k * 2] = places[i * 2]
    uvs[f][k * 2 + 1] = places[i * 2 + 1]
  })
  return { ...of, uvs }
}

// trianglesOf are some faces cut in triangles: { tris, group, corners }: the face of each triangle, and for each of its
// corners the face and the corner of that which it is.
export function trianglesOf(of, faces) {
  const own = cut({ points: of.points, faces: faces.map((f) => of.faces[f]), uvs: faces.map((f) => of.faces[f].flatMap((_, k) => [f, k])) })
  const corners = own.uvs.flatMap((uv) => [[uv[0], uv[1]], [uv[2], uv[3]], [uv[4], uv[5]]])
  return { tris: Uint32Array.from(own.faces.flat()), group: Int32Array.from(own.uvs, (uv) => uv[0]), corners }
}

// ---- as seen from outside: each gives { at: Map(face -> its places, in metres), sides }

const upOf = (looks) => {
  const flat = Math.hypot(looks[0], looks[2])
  const right = flat > 1e-6 ? [looks[2] / flat, 0, -looks[0] / flat] : [1, 0, 0]
  return [right, cross(looks, right)]
}

function boxed(of, faces) {
  const { looks } = netOf(of)
  const at = new Map()
  const sides = new Map()
  for (const f of faces) {
    const own = looks[f]
    const axis = [0, 1, 2].reduce((best, k) => (Math.abs(own[k]) > Math.abs(own[best]) + 1e-6 ? k : best), 0)
    const way = [0, 0, 0]
    way[axis] = own[axis] < 0 ? -1 : 1
    const [right, up] = upOf(way)
    sides.set(f, axis * 2 + (own[axis] < 0 ? 1 : 0))
    at.set(f, of.faces[f].flatMap((i) => [dot(pointOf(of.points, i), right), dot(pointOf(of.points, i), up)]))
  }
  return { at, sides }
}

function planed(of, faces, { from }) {
  const [right, up] = upOf(unit(wayOf(from)))
  return { at: new Map(faces.map((f) => [f, of.faces[f].flatMap((i) => [dot(pointOf(of.points, i), right), dot(pointOf(of.points, i), up)])])) }
}

// round goes about an axis: a cylinder's height is as it is, a ball's its latitude. The seam is at the back. What of a
// cylinder looks along the axis is seen from there.
function round(of, faces, { how, along }) {
  const a = AXES.indexOf(along)
  const [u, v] = along === 'y' ? [0, 2] : along === 'x' ? [2, 1] : [0, 1]
  const { looks } = netOf(of)
  const own = [...new Set(faces.flatMap((f) => of.faces[f]))]
  const middle = [0, 1, 2].map((k) => {
    const list = own.map((i) => of.points[i * 3 + k])
    return (list.reduce((least, n) => Math.min(least, n), Infinity) + list.reduce((most, n) => Math.max(most, n), -Infinity)) / 2
  })
  const place = (i) => pointOf(of.points, i).map((n, k) => n - middle[k])
  const far = own.reduce((sum, i) => sum + Math.hypot(place(i)[u], place(i)[v]), 0) / own.length || 1
  const at = new Map()
  for (const f of faces) {
    const points = of.faces[f].map(place)
    if (how === 'cylinder' && Math.abs(looks[f][a]) > 0.9) {
      at.set(f, points.flatMap((p) => [p[u] + Math.PI * far, p[v] * (looks[f][a] < 0 ? 1 : -1)]))
      continue
    }
    const turns = points.map((p) => (Math.hypot(p[u], p[v]) < far * 1e-6 ? null : Math.atan2(p[u], p[v]) / (2 * Math.PI) + 0.5))
    const first = turns.find((n) => n !== null) ?? 0
    // A face on the seam goes on beyond it, and a corner on the axis is where the others are.
    const near = turns.map((n) => (n === null ? null : n - Math.round(n - first)))
    const known = near.filter((n) => n !== null)
    const mean = known.reduce((sum, n) => sum + n, 0) / (known.length || 1)
    at.set(f, points.flatMap((p, k) => [(near[k] ?? mean) * 2 * Math.PI * far, how === 'ball' ? Math.asin(Math.min(1, Math.max(-1, p[a] / (Math.hypot(...p) || 1)))) * far : p[a]]))
  }
  return { at }
}

// filled has places reach from 0 to 1 both ways: a picture fills what is seen from there.
function filled(places) {
  const box = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < places.length; i += 2) {
    box[0] = Math.min(box[0], places[i])
    box[1] = Math.min(box[1], places[i + 1])
    box[2] = Math.max(box[2], places[i])
    box[3] = Math.max(box[3], places[i + 1])
  }
  return places.map((n, i) => (n - box[i % 2]) / (box[2 + (i % 2)] - box[i % 2] || 1))
}

const turnedAbout = (places, degrees, middle) => {
  const [c, s] = [Math.cos(degrees * RAD), Math.sin(degrees * RAD)]
  const out = Array.from(places)
  for (let i = 0; i < out.length; i += 2) {
    const [x, y] = [places[i] - middle, places[i + 1] - middle]
    out[i] = middle + x * c - y * s
    out[i + 1] = middle + x * s + y * c
  }
  return out
}

// evened gives places the size that their triangles have on the body, piece by piece as they hang together.
function evened(points, tris, places) {
  const [a, b] = [new Map(), new Map()] // a place -> the piece that it is of
  const up = Array.from({ length: tris.length / 3 }, (_, t) => t)
  const root = (t) => (up[t] === t ? t : (up[t] = root(up[t])))
  for (let i = 0; i < tris.length; i++) {
    const key = `${tris[i]} ${Math.round(places[i * 2] * 1e6)} ${Math.round(places[i * 2 + 1] * 1e6)}`
    const t = Math.floor(i / 3)
    if (a.has(key)) up[root(t)] = root(a.get(key))
    else a.set(key, t)
  }
  for (let t = 0; t < up.length; t++) {
    const [p, q, r] = [0, 1, 2].map((k) => pointOf(points, tris[t * 3 + k]))
    const own = Math.hypot(...cross(q.map((n, k) => n - p[k]), r.map((n, k) => n - p[k])))
    const flat = Math.abs((places[t * 6 + 2] - places[t * 6]) * (places[t * 6 + 5] - places[t * 6 + 1]) - (places[t * 6 + 3] - places[t * 6 + 1]) * (places[t * 6 + 4] - places[t * 6]))
    const sum = b.get(root(t)) ?? b.set(root(t), [0, 0]).get(root(t))
    sum[0] += own
    sum[1] += flat
  }
  return places.map((n, i) => {
    const [own, flat] = b.get(root(Math.floor(i / 6)))
    return n * (flat > 0 ? Math.sqrt(own / flat) : 1)
  })
}
