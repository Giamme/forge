// light.js: the light version of a high-poly body: a body that takes its form from another one, with as few faces as a game
// wants and a place on a picture for each of them, so that the bumps of the other can be baked onto it. It takes the form
// as the other has it by itself, wherever the two stand: whoever moves the light one away from its sculpt moves it.
import { CREASE, areaVector, closed, cut, some, together, unpack } from '../body.js'
import { layFlat } from '../charts.js'
import { fewer } from '../fewer.js'
import { joinLow, topOf } from '../groups.js'
import { LARGEST } from '../limits.js'
import { remeshed } from '../remesh.js'
import { say } from '../told.js'
import { Tree } from '../tree.js'
import { aimed, boxSize, determinant, dot, sub } from '../vec.js'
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
      loose: { kind: 'length', of: null, about: 'parts of the other that hang on nothing and are no longer than this stay out of its form, and are only in its bumps: bolts, rivets, stitches. As long as one of its faces when left out; 0 has all of them in it' },
    },
    make: lighter,
  },
}

const kept = new Map() // what was asked for, as a text -> { body, told }

function lighter(_, { over, triangles, how, loose }, { others = {} } = {}) {
  const parts = others[`${over} by itself`]
  if (!parts?.length) throw new Error(`over: ${over} has no body whose form it could take`)
  const asked = JSON.stringify([parts.map((one) => [one.key, one.matrix]), triangles, loose])
  const known = kept.get(`${how} ${asked}`)
  if (known) {
    say(known.told)
    return known.body
  }
  const whole = oneOf(parts)
  const { body: sculpt, out: left } = withoutLoose(whole, loose ?? edgeFor(whole, triangles))
  const few = trianglesIn(sculpt) <= triangles
  const got = few ? { how: how ?? 'fewer', body: sculpt, mean: 0, most: 0, at: null } : best(sculpt, triangles, how)
  const laid = laidFlat(got.body, got.how === 'soft' ? edgeFor(sculpt, triangles) : 0)
  const out = { body: laid.body, told: { how: got.how, off: got.mean, most: got.most, at: got.at, islands: laid.pieces, of: trianglesIn(whole), loose: left } }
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

// withoutLoose is a body without those of its pieces that are no longer than `most`: { body, out }, how many are out. The
// largest one stays, whatever that is. Faces that share a point are one piece.
function withoutLoose(body, most) {
  if (!(most > 0)) return { body, out: 0 }
  const { points, faces } = body
  const up = Int32Array.from({ length: points.length / 3 }, (_, i) => i)
  for (const face of faces) for (let k = 1; k < face.length; k++) joinLow(up, face[0], face[k])
  const boxes = new Map() // the first point of a piece -> its box
  for (const face of faces) {
    const piece = topOf(up, face[0])
    if (!boxes.has(piece)) boxes.set(piece, { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] })
    const { min, max } = boxes.get(piece)
    for (const i of face) for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], points[i * 3 + k])
      max[k] = Math.max(max[k], points[i * 3 + k])
    }
  }
  const long = new Map([...boxes].map(([piece, box]) => [piece, Math.hypot(...boxSize(box))]))
  const largest = Math.max(...long.values())
  const small = new Set([...long].filter(([, n]) => n <= most && n < largest).map(([piece]) => piece))
  return { body: small.size ? some(body, (f) => !small.has(topOf(up, faces[f][0]))) : body, out: small.size }
}

// edgeFor is how long the edges are about, of a body like this one with so many even triangles.
const edgeFor = ({ points, faces }, triangles) => Math.sqrt((faces.reduce((sum, face) => sum + Math.hypot(...areaVector(points, face)) / 2, 0) / triangles) * (4 / Math.sqrt(3)))

// best is the light body, made in the way that is asked for, or in the one that lies nearer to the sculpt.
function best(sculpt, triangles, how) {
  if (how === 'even') return made(remeshed(sculpt, { faces: Math.round(triangles / 2) }))
  const plain = how !== 'soft' && fewer(sculpt, triangles)
  if (how === 'fewer') return made(plain)
  let even
  let soft
  try {
    // Out of a mesh that is much finer some bodies do not come down to so few faces: then out of a coarser one.
    for (const times of [Infinity, 24, 6]) {
      const next = evenOf(sculpt, triangles, times)
      if (next === null) continue
      even = next
      soft = fewer(softened(even, edgeFor(sculpt, triangles)), triangles)
      if (!heavy(soft)) break
    }
  } catch (error) {
    if (how) throw error
    return made(plain, 'fewer') // what is thinner than the mesh that it is taken from has no such form
  }
  const asked = outside(sculpt, even)
  const light = made(soft, 'soft', asked)
  if (how) return light
  const near = made(plain, 'fewer', asked)
  // One that could not be made as light as it was asked for is none.
  if (heavy(near.body) !== heavy(light.body)) return heavy(near.body) ? light : near
  return light.mean <= near.mean * NEARER ? light : near

  function heavy(body) {
    return trianglesIn(body) > triangles * 1.02
  }
  function made(body, way = how, points = placesOf(sculpt)) {
    return { how: way, body, ...apartFrom(sculpt, body, points) }
  }
}

// evenOf is an even mesh of a sculpt, which a soft form is taken out of: brushes and cuts leave slivers, and smoothing those
// tears them. An open body has no inside to be meshed anew by, so it is taken as it is. It is as fine as the sculpt, but has so
// many times the triangles of the light body at most; null says that this is no coarser than without that.
function evenOf(sculpt, triangles, times) {
  const fine = Math.min(Math.round(LARGEST * 0.6), Math.max(triangles * 6, Math.min(FINE, sculpt.faces.length)))
  const faces = Math.min(fine, Math.round(triangles * times))
  if (times < Infinity && (faces === fine || !closed(sculpt))) return null
  return closed(sculpt) ? remeshed(sculpt, { faces, sharp: false }) : sculpt
}

// softened is the form of an even mesh without what is finer than edges so long can show.
function softened(even, wide) {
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

const treeOf = (body) => {
  const { points, faces } = cut(body)
  const index = Uint32Array.from(faces.flat())
  return { tree: new Tree(points, index), points, index }
}

// placesOf are some of the points of a sculpt, evenly taken, by their numbers.
function placesOf({ points }) {
  const count = points.length / 3
  const step = Math.max(1, Math.floor(count / LOOKS))
  return Array.from({ length: Math.ceil(count / step) }, (_, i) => i * step)
}

// outside are those of them that somebody sees: where bodies run into one another, as an eye in its socket, there are points
// inside, which no light body needs to come near. even is the skin of all of it.
function outside(sculpt, even) {
  if (even === sculpt) return placesOf(sculpt)
  const { tree, points, index } = treeOf(even)
  const deep = edgeFor(even, trianglesIn(even)) * 1.5
  return placesOf(sculpt).filter((i) => {
    const p = [0, 1, 2].map((k) => sculpt.points[i * 3 + k])
    tree.nearest(...p)
    if (tree.far <= deep) return true
    const face = [0, 1, 2].map((k) => index[tree.found * 3 + k])
    return dot(sub(p, tree.at), areaVector(points, face)) > 0
  })
}

// apartFrom is how far a light body lies from those points of a sculpt, in the mean and where it is furthest: { mean, most,
// at }.
function apartFrom(sculpt, light, asked) {
  const { tree } = treeOf(light)
  let [sum, most, at] = [0, 0, asked[0]]
  for (const i of asked) {
    tree.nearest(sculpt.points[i * 3], sculpt.points[i * 3 + 1], sculpt.points[i * 3 + 2])
    sum += tree.far
    if (tree.far > most) [most, at] = [tree.far, i]
  }
  return { mean: sum / asked.length, most, at: [0, 1, 2].map((k) => sculpt.points[at * 3 + k]) }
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
