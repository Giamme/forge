// fine.js: how large the faces of a light mesh are in each place. All alike where nothing speaks against it; smaller where the
// form is, so that a finger and an ear keep theirs, where a ring needs enough of them to be round, and where somebody says so.
import { topOf } from '../groups.js'
import { bendsOf } from './field.js'
import { longOf } from './lines.js'
import { back, next } from './triangles.js'

const SMALLEST = 2.8 // times as fine as elsewhere that it becomes for the form's sake
const ROUND = 0.95 // radians by which a face may bend round
const STEEP = 0.2 // how much finer or coarser it gets, as a logarithm, over the width of a face
const LEAST = 24 // faces that a piece by itself has
const RING = 8 // and that go round a ring

// finenessOf gives { fine, edge }: how long an edge of the mesh is where it is as everywhere, so that there are about `count`
// faces, and for each point the logarithm of how much finer it is there. finer and drawings are what is said of it (flow.js).
export function finenessOf(on, frames, { count, finer, drawings }) {
  const { corners, faces, points: p } = on
  const { most } = bendsOf(on, frames, 2)
  const bend = new Float64Array(on.count)
  const area = new Float64Array(on.count)
  for (let f = 0; f < faces; f++) {
    for (let e = f * 3; e < f * 3 + 3; e++) {
      bend[corners[e]] += Math.abs(most[f]) * frames.area[f]
      area[corners[e]] += frames.area[f]
    }
  }
  for (let i = 0; i < on.count; i++) bend[i] /= area[i] || 1
  const up = Int32Array.from({ length: on.count }, (_, i) => i)
  for (let e = 0; e < faces * 3; e++) up[topOf(up, corners[e])] = topOf(up, corners[next(e)])
  const pieces = new Float64Array(on.count)
  for (let i = 0; i < on.count; i++) pieces[topOf(up, i)] += area[i] / 3
  const far = (i, q) => Math.hypot(p[i * 3] - q[0], p[i * 3 + 1] - q[1], p[i * 3 + 2] - q[2])
  // How many times as fine it is at a point at least, whatever its form: what is said, and what a piece or a ring needs.
  const said = new Float64Array(on.count).fill(1)
  for (const { at, radius, times } of finer) for (let i = 0; i < on.count; i++) if (far(i, at) <= radius) said[i] = Math.max(said[i], times)
  const rings = drawings.flatMap(({ line, about }) => (line.closed || about ? [{ line, about, long: line.closed ? longOf(line) : Math.PI * 2 * about.radius }] : []))
  const near = rings.map(({ line, about, long }) => {
    const wide = long / Math.PI / 2
    const some = line.points.filter((_, i) => i % Math.max(1, Math.floor(line.points.length / 24)) === 0)
    return Int32Array.from({ length: on.count }, (_, i) => i).filter((i) => (about ? far(i, about.at) <= wide * 1.05 : some.some((q) => far(i, q) < wide * 0.6)))
  })
  const links = []
  for (let e = 0; e < faces * 3; e++) if (on.across[e] < e) links.push(e)
  const total = area.reduce((sum, n) => sum + n / 3, 0)
  let edge = Math.sqrt(total / count)
  let fine
  for (let round = 0; round < 8; round++) {
    fine = new Float64Array(on.count)
    for (let i = 0; i < on.count; i++) fine[i] = Math.log(Math.max(said[i], Math.min(SMALLEST, (edge * bend[i]) / ROUND), Math.sqrt((LEAST * edge * edge) / pieces[topOf(up, i)]), 1))
    near.forEach((list, k) => {
      for (const i of list) fine[i] = Math.max(fine[i], Math.log((RING * edge) / rings[k].long))
    })
    slowed(on, links, fine, edge)
    let sum = 0
    for (let i = 0; i < on.count; i++) sum += (area[i] / 3) * Math.exp(fine[i] * 2)
    const now = Math.sqrt(sum / count)
    if (Math.abs(now / edge - 1) < 1e-3) break
    edge = now
  }
  return { fine, edge }
}

// slowed has the fineness change slowly from point to point: what is coarse beside something fine becomes finer.
function slowed(on, links, fine, edge) {
  const { corners } = on
  const long = links.map((e) => on.long(e))
  for (let round = 0; round < 60; round++) {
    let most = 0
    for (let k = 0; k < links.length; k++) {
      const [a, b] = [corners[links[k]], corners[next(links[k])]]
      const [low, high] = fine[a] < fine[b] ? [a, b] : [b, a]
      const least = fine[high] - (STEEP * long[k] * Math.exp(fine[high])) / edge
      if (fine[low] >= least) continue
      most = Math.max(most, least - fine[low])
      fine[low] = least
    }
    if (most < 1e-3) break
  }
  for (let round = 0; round < 4; round++) {
    const was = fine.slice()
    for (let i = 0; i < on.count; i++) {
      const many = on.spokes(i)
      let sum = 0
      for (let k = 0; k < many; k++) sum += was[corners[next(on.round[k])]]
      if (on.isRim(i)) sum += was[corners[back(on.round[many - 1])]]
      fine[i] = (was[i] + sum / (many + (on.isRim(i) ? 1 : 0))) / 2
    }
  }
}
