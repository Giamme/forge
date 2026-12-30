// model-health.js: whether a body is sound, for the tests of what makes and changes one: every edge with a face on each side,
// all of them wound the same way, no face without an area, no two points in one place.
import { areaVector, cut, pointOf } from '../../../extensions/model/geo/body.js'
import { netOf } from '../../../extensions/model/geo/net.js'
import { boxOf, cross, dot, length, sub } from '../../../extensions/model/geo/vec.js'

// healthOf gives what is wrong with a body, a word for each, and its numbers: { faults, volume, area, … }.
export function healthOf(of, { doubles = true } = {}) {
  const net = netOf(of)
  const count = of.points.length / 3
  const box = boxOf(of.points)
  const size = Math.max(...box.max.map((n, k) => n - box.min[k]), 1e-9)
  const faults = []
  const many = {}
  const fault = (word) => (many[word] = (many[word] ?? 0) + 1)
  if (of.points.some((n) => !Number.isFinite(n))) fault('a place that is no number')
  const ways = new Set()
  of.faces.forEach((face, f) => {
    if (face.length < 3 || new Set(face).size !== face.length) fault('a face with a corner twice')
    if (face.some((i) => !(i >= 0 && i < count))) fault('a corner that is not there')
    if (length(areaVector(of.points, face)) < size * size * 1e-13) fault('a face with no area')
    if (of.uvs && of.uvs[f].length !== face.length * 2) fault('a face with too few places of pictures')
    if (of.uvs && of.uvs[f].some((n) => !Number.isFinite(n))) fault('a place of a picture that is no number')
    face.forEach((a, i) => {
      const key = a * count + face[(i + 1) % face.length]
      if (ways.has(key)) fault('two faces that go the same way along an edge')
      ways.add(key)
    })
  })
  const same = new Set()
  for (const face of of.faces) {
    const key = face.slice().sort((a, b) => a - b).join()
    if (same.has(key)) fault('a face twice')
    same.add(key)
  }
  const rims = net.edges.filter(({ faces }) => faces.length === 1).length
  const crowded = net.edges.filter(({ faces }) => faces.length > 2).length
  if (crowded) many['an edge of three faces'] = crowded
  const used = new Set(of.faces.flat())
  if (used.size !== count) many['a point of no face'] = count - used.size
  if (doubles) {
    const places = new Set()
    for (let i = 0; i < count; i++) {
      const key = pointOf(of.points, i).map((n) => Math.round((n / size) * 1e7)).join()
      if (places.has(key)) fault('two points in one place')
      places.add(key)
    }
  }
  for (const key of ['looks', 'tags']) if (of[key] && of[key].length !== of.faces.length) fault(`${key} that are not one a face`)
  if (of.colours && of.colours.length !== count * 3) fault('colours that are not three a point')
  for (const list of Object.values(of.marks ?? {})) if (list.length !== count) fault('a mark that is not one a point')
  for (let i = 0; i < (of.held?.length ?? 0); i += 3) if (net.edge(of.held[i], of.held[i + 1]) === undefined) fault('a held edge that is none')
  for (const [word, n] of Object.entries(many)) faults.push(`${word} (${n})`)
  let volume = 0
  let area = 0
  for (const face of cut(of).faces) {
    const [a, b, c] = face.map((i) => pointOf(of.points, i))
    volume += dot(a, cross(b, c)) / 6
    area += length(cross(sub(b, a), sub(c, a))) / 2
  }
  // Points, edges and faces of a closed body tell how many holes go through it.
  return { faults, rims, volume, area, box, faces: of.faces.length, points: count, edges: net.edges.length, turns: count - net.edges.length + of.faces.length, sides: of.faces.reduce((out, { length: n }) => ((out[n] = (out[n] ?? 0) + 1), out), {}) }
}
