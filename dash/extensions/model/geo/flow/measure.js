// measure.js: how good a light mesh is over the dense body that it lies on: what a game artist looks for first.
import { cut, pointOf } from '../body.js'
import { netOf } from '../net.js'
import { Tree } from '../tree.js'

const ASKED = 100_000 // triangles of the dense body that are asked how far they are off

// measured gives { faces, quads, odd, mean, most, at, own }: how many faces it has and how many of them have four corners; the points
// that have not four edges (three on a rim), each { at, edges, rim }, and how far the dense body lies from it: in the mean of
// its surface, at most, and where that is. own is how far at most on the side that was made, where mirror (some of 0, 1, 2) made
// the other. dense is as denseOf or denseIn (lay.js) gives it, in the place of the body.
export function measured(of, dense, mirror = []) {
  const net = netOf(of)
  const odd = []
  for (let i = 0; i < of.points.length / 3; i++) {
    const own = net.at(i)
    if (!own.length) continue
    const rim = own.some((e) => net.edges[e].faces.length === 1)
    // The corner of a sheet has two, and that is right.
    if (rim ? own.length > 3 : own.length !== 4) odd.push({ at: pointOf(of.points, i), edges: own.length, rim })
  }
  return { faces: of.faces.length, quads: of.faces.filter((face) => face.length === 4).length, odd, ...awayFrom(of, dense, mirror) }
}

function awayFrom(of, { points: p, index }, mirror) {
  const tree = new Tree(Float64Array.from(of.points), Uint32Array.from(cut(of).faces.flat()))
  const many = index.length / 3
  const step = Math.max(1, Math.ceil(many / ASKED))
  let [sum, all, most, own, worst] = [0, 0, 0, 0, null]
  for (let t = 0; t < many; t += step) {
    const [a, b, c] = [index[t * 3] * 3, index[t * 3 + 1] * 3, index[t * 3 + 2] * 3]
    const [ux, uy, uz, vx, vy, vz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2], p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
    const at = [0, 1, 2].map((k) => (p[a + k] + p[b + k] + p[c + k]) / 3)
    tree.nearest(...at)
    sum += tree.far * area
    all += area
    if (tree.far > most) [most, worst] = [tree.far, at]
    if (tree.far > own && mirror.every((k) => at[k] >= 0)) own = tree.far
  }
  return { mean: all ? sum / all : 0, most, at: worst, own }
}
