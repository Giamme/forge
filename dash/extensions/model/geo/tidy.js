// tidy.js: takes faces out of a body that have no area, and leaves it closed where it was. Such a face is a line: a cut that
// goes through the end of an edge, or through three points in a row, leaves one now and then. Its longest edge has a face on
// the other side, and that face gets the corners which lie on the edge, so that all round it stays as it was.
import { areaVector, pointOf, some } from './body.js'
import { Links } from './links.js'
import { netOf } from './net.js'
import { boxOf, boxSize, distance, dot, length, sub } from './vec.js'

// Then there is what cannot be mended, where a surface lies on itself: brokenIn says so, and change.js does not let it pass.
const FLAT = 2e-13 // of the square of its size: what has less of an area has none
const TURNS = 6 // times that it is gone over: one line may lie beside another

// tidied is a body without faces that have no area. three has a triangle that gets a corner more be two triangles, for a body
// that is to be of triangles. A line whose neighbour has its points already stays: there is no plain way to be rid of it.
export function tidied(of, { three = false } = {}) {
  let out = of
  for (let turn = 0; turn < TURNS; turn++) {
    const next = once(out, three)
    if (next === out) break
    out = next
  }
  return withoutPockets(out)
}

// withoutPockets takes out two faces that have the same corners and look opposite ways: a pocket with nothing in it. What lay
// beside the one then lies beside what lay beside the other.
function withoutPockets(of) {
  const known = new Map() // its least corner and the two beside it, sorted -> faces
  const gone = new Set()
  of.faces.forEach((face, f) => {
    const k = face.indexOf(Math.min(...face))
    const key = `${face.length} ${face[k]} ${[face[(k + 1) % face.length], face[(k + face.length - 1) % face.length]].sort((a, b) => a - b)}`
    const other = known.get(key)
    if (other === undefined) return known.set(key, f)
    const back = of.faces[other]
    const from = back.indexOf(face[0])
    if (gone.has(other) || from < 0 || !face.every((i, n) => back[(from - n + face.length * 2) % face.length] === i)) return
    gone.add(f).add(other)
  })
  return gone.size && gone.size < of.faces.length ? some(of, (f) => !gone.has(f)) : of
}

function once(of, three) {
  const { points } = of
  const least = Math.max(...boxSize(boxOf(points))) ** 2 * FLAT
  const lines = of.faces.flatMap((face, f) => (length(areaVector(points, face)) < least ? [f] : []))
  if (!lines.length) return of
  const net = netOf(of)
  const at = (i) => pointOf(points, i)
  const touched = new Set() // faces that are other than they were, of which the net does not know
  const gone = new Set()
  const faces = of.faces.slice()
  const uvs = of.uvs?.slice()
  const more = [] // faces that a triangle became besides itself: { face, uvs, f }
  const held = new Map() // an edge that is gone -> those in its place
  for (const f of lines) {
    if (touched.has(f)) continue
    const face = faces[f]
    const many = face.length
    let [side, long] = [-1, 0]
    for (let k = 0; k < many; k++) {
      const far = distance(at(face[k]), at(face[(k + 1) % many]))
      if (far > long) [side, long] = [k, far]
    }
    if (side < 0) continue
    const [a, b] = [face[side], face[(side + 1) % many]]
    // The way from b round to a, without both: the other face has the edge from b to a.
    const way = Array.from({ length: many - 2 }, (_, k) => face[(side + 2 + k) % many])
    const { faces: beside } = net.edges[net.sides(f)[side]]
    const other = beside.length === 2 ? beside.find((one) => one !== f) : undefined
    if (other === undefined || touched.has(other)) continue
    const its = faces[other]
    const from = its.findIndex((i, k) => i === b && its[(k + 1) % its.length] === a)
    if (from < 0 || way.some((i) => its.includes(i))) continue
    const next = [...its.slice(0, from + 1), ...way, ...its.slice(from + 1)]
    let places = null
    if (uvs) {
      const to = (from + 1) % its.length
      const [p, d] = [at(b), sub(at(a), at(b))]
      const on = way.flatMap((i) => {
        const t = Math.min(1, Math.max(0, dot(sub(at(i), p), d) / (long * long)))
        return [0, 1].map((k) => uvs[other][from * 2 + k] + (uvs[other][to * 2 + k] - uvs[other][from * 2 + k]) * t)
      })
      places = [...uvs[other].slice(0, from * 2 + 2), ...on, ...uvs[other].slice(from * 2 + 2)]
    }
    if (three && its.length === 3 && way.length === 1) {
      // Two triangles from the corner across: b, m, c and m, a, c.
      const [m, c] = [from + 1, (from + 3) % 4]
      const cut = (corners) => ({ face: corners.map((k) => next[k]), uvs: places && corners.flatMap((k) => places.slice(k * 2, k * 2 + 2)) })
      const [one, two] = [cut([from, m, c]), cut([m, (from + 2) % 4, c])]
      faces[other] = one.face
      if (uvs) uvs[other] = one.uvs
      more.push({ ...two, f: other })
    } else {
      faces[other] = next
      if (uvs) uvs[other] = places
    }
    held.set(a < b ? `${a} ${b}` : `${b} ${a}`, [b, ...way, a])
    gone.add(f)
    for (const one of [f, other]) touched.add(one)
    // What lies beside those two has edges that are others now.
    for (const e of [...net.sides(f), ...net.sides(other)]) for (const one of net.edges[e].faces) touched.add(one)
  }
  if (!gone.size) return of
  const stays = faces.flatMap((_, f) => (gone.has(f) ? [] : [f]))
  const list = (own, extra = (f) => own[f]) => own && [...stays.map((f) => own[f]), ...more.map(({ f }) => extra(f))]
  const out = { ...of, faces: [...stays.map((f) => faces[f]), ...more.map(({ face }) => face)], uvs: uvs ? [...stays.map((f) => uvs[f]), ...more.map((one) => one.uvs)] : of.uvs }
  for (const key of ['looks', 'tags']) if (of[key]) out[key] = list(of[key])
  if (of.held) {
    out.held = []
    for (let i = 0; i < of.held.length; i += 3) {
      const [a, b, part] = of.held.slice(i, i + 3)
      const chain = held.get(a < b ? `${a} ${b}` : `${b} ${a}`)
      if (!chain) out.held.push(a, b, part)
      else for (let k = 0; k < chain.length - 1; k++) out.held.push(chain[k], chain[k + 1], part)
    }
  }
  return out
}

// brokenIn says what is wrong with how the faces of a body hang together: a word, or null. rims counts as well where they
// are not to be there.
export function brokenIn({ points, faces }, { rims = false } = {}) {
  const links = new Links(points.length / 3, faces.length * 2)
  const ways = new Uint8Array(faces.reduce((sum, face) => sum + face.length, 0)) // of each edge: 1 when a face goes up along it, and 2 for down
  for (const face of faces) {
    for (let k = 0; k < face.length; k++) {
      const [a, b] = [face[k], face[k + 1 === face.length ? 0 : k + 1]]
      if (a === b || face.indexOf(a) !== k) return 'a face that meets itself'
      const e = links.of(a, b)
      const way = a < b ? 1 : 2
      if (ways[e] & way) return 'two faces in one place'
      ways[e] |= way
    }
  }
  if (rims) for (let e = 0; e < links.many; e++) if (ways[e] !== 3) return 'a hole'
  return null
}
