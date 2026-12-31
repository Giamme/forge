// light.js: the light version of a high-poly body: a body that takes its form from another one, with as few faces as a game
// wants and a place on a picture for each of them, so that the bumps of the other can be baked onto it. It takes the form
// as the other has it by itself, wherever the two stand: whoever moves the light one away from its sculpt moves it.
import { CREASE, areaVector, closed, cut, together, unpack } from '../body.js'
import { layFlat } from '../charts.js'
import { fewer } from '../fewer.js'
import { LARGEST } from '../limits.js'
import { remeshed } from '../remesh.js'
import { say } from '../told.js'
import { Tree } from '../tree.js'
import { aimed, determinant } from '../vec.js'
import { DEFORM } from './deform.js'
import { trianglesOf } from './unwrap.js'

const LEAST = 5000 // triangles when nobody says how many: a prop that is seen from near
const FINE = 100_000 // faces of the even mesh out of which a soft form is taken: fine enough for walls that are thin
const DETAIL = 0.7 // of an edge of the light body: what is smaller than that goes from its form, and comes back as bumps
const SHALLOW = 0.25 // of such an edge: how far a place may go by that. What would go further is form, as a horn or a rim
const NEARER = 2 // times as near the plain way has to lie for it to be taken: the soft one lies better on a picture
const LOOKS = 20_000 // places of the sculpt that are asked how far the light body is from them
const KEPT = 4 // bodies that are kept: who tries several ways takes one of them then

export const LIGHTER = {
  lighter: {
    label: 'Light version',
    about: 'takes its form from another object, a high-poly one, with few faces, and gives each of them a place on a picture, for bake to put the bumps of the other on it. What the shape was before does not count: { "shape": "mesh", "modifiers": [{ "kind": "lighter", "over": "Helmet high", "triangles": 5000 }] }. The tool light makes all of that',
    group: 'remesh',
    heavy: true,
    fields: {
      over: { kind: 'object', of: null, needed: true, own: true, about: 'the object whose form it takes, or a group of them: as it is by itself, wherever the two stand. What is hidden in a group stays out' },
      triangles: { kind: 'count', of: LEAST, min: 20, max: LARGEST, about: 'how many triangles it has at most' },
      how: { kind: 'choice', of: null, from: ['fewer', 'soft', 'even'], about: 'fewer takes faces of the sculpt itself away and keeps each edge: machines, weapons, what is cut. soft leaves out of the form first what is finer than its faces can show: skin, stone, cloth, and all that is rough. even is a mesh of four-cornered faces of one size, for what bends or is edited; its outline is worse. When left out the first two are tried, and the one is taken that lies nearer' },
    },
    make: lighter,
  },
}

const kept = new Map() // what was asked for, as a text -> { body, told }

function lighter(_, { over, triangles, how }, { others = {} } = {}) {
  const parts = others[`${over} by itself`]
  if (!parts?.length) throw new Error(`over: ${over} has no body whose form it could take`)
  const asked = JSON.stringify([parts.map((one) => [one.key, one.matrix]), triangles])
  const known = kept.get(`${how} ${asked}`)
  if (known) {
    say(known.told)
    return known.body
  }
  const sculpt = oneOf(parts)
  const few = trianglesIn(sculpt) <= triangles
  const got = few ? { how: 'fewer', body: sculpt, ...apartFrom(sculpt, sculpt) } : best(sculpt, triangles, how)
  const laid = laidFlat(got.body, got.how === 'soft' ? edgeFor(sculpt, triangles) : 0)
  const out = { body: laid.body, told: { how: got.how, off: got.mean, most: got.most, at: got.at, islands: laid.pieces, of: trianglesIn(sculpt) } }
  for (const one of new Set([how, got.how])) {
    kept.delete(`${one} ${asked}`)
    kept.set(`${one} ${asked}`, out)
  }
  for (const key of kept.keys()) if (kept.size > KEPT) kept.delete(key)
  say(out.told)
  return out.body
}

const trianglesIn = ({ faces }) => faces.reduce((sum, face) => sum + face.length - 2, 0)

// oneOf is all parts of an object as one body, in the place of that object. What they are made of stays behind: it comes
// onto the light body as a picture.
function oneOf(parts) {
  const bodies = parts.map(({ packed, matrix }) => {
    const { points, faces, crease } = unpack(packed)
    const places = new Array(points.length)
    for (let i = 0; i < points.length; i += 3) aimed(matrix, [points[i], points[i + 1], points[i + 2]]).forEach((n, k) => (places[i + k] = n + matrix[12 + k]))
    return { points: places, faces: determinant(matrix) < 0 ? faces.map((face) => face.toReversed()) : faces, uvs: null, crease }
  })
  return bodies.length === 1 ? bodies[0] : { ...together(bodies), crease: Math.max(...bodies.map((one) => one.crease ?? CREASE)) }
}

// edgeFor is how long the edges are about, of a body like this one with so many even triangles.
const edgeFor = ({ points, faces }, triangles) => Math.sqrt((faces.reduce((sum, face) => sum + Math.hypot(...areaVector(points, face)) / 2, 0) / triangles) * (4 / Math.sqrt(3)))

// best is the light body, made in the way that is asked for, or in the one that lies nearer to the sculpt.
function best(sculpt, triangles, how) {
  const ways = {
    fewer: () => fewer(sculpt, triangles),
    soft: () => fewer(softened(sculpt, triangles), triangles),
    even: () => remeshed(sculpt, { faces: Math.round(triangles / 2) }),
  }
  const made = (way) => {
    const body = ways[way]()
    return { how: way, body, ...apartFrom(sculpt, body) }
  }
  if (how) return made(how)
  const plain = made('fewer')
  let soft
  try {
    soft = made('soft')
  } catch {
    return plain // what is thinner than the mesh that it is taken from has no such form
  }
  // One that could not be made as light as it was asked for is none.
  const heavy = ({ body }) => trianglesIn(body) > triangles * 1.05
  if (heavy(plain) !== heavy(soft)) return heavy(plain) ? soft : plain
  return soft.mean <= plain.mean * NEARER ? soft : plain
}

// softened is the form of a sculpt without what is finer than so many triangles can show. Out of an even mesh of its own
// it is taken: brushes and cuts leave slivers, and smoothing those tears them. An open body has no inside to be meshed
// anew by, so it is taken as it is.
function softened(sculpt, triangles) {
  const wide = edgeFor(sculpt, triangles)
  const faces = Math.min(Math.round(LARGEST * 0.6), Math.max(triangles * 6, Math.min(FINE, sculpt.faces.length)))
  const even = closed(sculpt) ? remeshed(sculpt, { faces, sharp: false }) : sculpt
  const smooth = DEFORM.smooth.make(even, { size: wide * DETAIL, part: 1, select: null })
  const points = Array.from(even.points)
  for (let i = 0; i < points.length; i += 3) {
    const by = [0, 1, 2].map((k) => smooth.points[i + k] - points[i + k])
    const over = Math.min(1, Math.max(0, Math.hypot(...by) / (wide * SHALLOW) - 1))
    const much = 1 - over * over * (3 - 2 * over)
    for (let k = 0; k < 3; k++) points[i + k] += by[k] * much
  }
  return { points, faces: even.faces, uvs: null, crease: 180 }
}

// apartFrom is how far a light body lies from a sculpt, in the mean and where it is furthest: { mean, most, at }.
function apartFrom(sculpt, light) {
  const { points } = sculpt
  const count = points.length / 3
  if (sculpt === light) return { mean: 0, most: 0, at: null }
  const { points: places, faces } = cut(light)
  const tree = new Tree(places, Uint32Array.from(faces.flat()))
  const step = Math.max(1, Math.floor(count / LOOKS))
  let [sum, many, most, at] = [0, 0, 0, 0]
  for (let i = 0; i < count; i += step, many++) {
    tree.nearest(points[i * 3], points[i * 3 + 1], points[i * 3 + 2])
    sum += tree.far
    if (tree.far > most) [most, at] = [tree.far, i]
  }
  return { mean: sum / many, most, at: [points[at * 3], points[at * 3 + 1], points[at * 3 + 2]] }
}

// laidFlat gives each face its place on the square: { body, pieces }. A body of soft forms is cut where it is so by and
// large, `wide` being about how long its edges are: each bump would make a piece else.
function laidFlat(body, wide) {
  const { tris, corners } = trianglesOf(body, body.faces.map((_, f) => f))
  const flat = (points) => layFlat(points, tris)
  let laid = flat(body.points)
  if (wide) {
    const calm = flat(DEFORM.smooth.make(body, { size: wide, part: 1, select: null }).points)
    if (calm.pieces < laid.pieces) laid = calm
  }
  const uvs = body.faces.map((face) => new Array(face.length * 2).fill(0))
  corners.forEach(([f, k], i) => {
    uvs[f][k * 2] = laid.uvs[i * 2]
    uvs[f][k * 2 + 1] = laid.uvs[i * 2 + 1]
  })
  return { body: { ...body, uvs }, pieces: laid.pieces }
}
