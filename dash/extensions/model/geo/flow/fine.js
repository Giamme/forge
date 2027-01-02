// fine.js: how large the faces of a light mesh are in each place. All alike where nothing speaks against it; smaller where the
// form is, so that a finger and an ear keep theirs, where a limb is so thin that they would not go round it, where a ring needs
// enough of them to be round, and where somebody says so.
import { topOf } from '../groups.js'
import { Around, linedOf } from './crowded.js'
import { bendsOf } from './field.js'
import { longOf } from './lines.js'
import { back, faceOf, next } from './triangles.js'

const SMALLEST = 2.8 // times as fine as elsewhere that it becomes for the form's sake
const ROUND = 0.95 // radians by which a face may bend round
const STEEP = 0.2 // how much finer or coarser it gets, as a logarithm, over the width of a face
const BENDS = 0.5 // radians by which a face bends round at least where a limb is looked for
const WIDEST = 6 // faces: a limb that is further round than that is none
const CLOSE = 0.7 // faces: round one place it is as far as round another so close to it
const LEAST = 24 // faces that a piece by itself has
const RING = 8 // and that go round a ring
const LIMB = 4.6 // and round a limb: four, and what the ways over the edges of a surface are longer than round it
const SPARE = 1.15 // times the faces that all limbs take together: what is left is for all else

// finenessOf gives { fine, edge, count, thinnest, thinness }: how long an edge of the mesh is where it is as everywhere, so that there are about
// `count` faces, or as many as its limbs need where those are more, and for each point the logarithm of how much finer it is there.
// thinnest is a point where a limb is as thin as anywhere, or -1. finer and drawings are what is said of it (flow.js), and thinAt(x, y, z)
// how thin limbs are at a place, as girthsOf says it, where that is known already.
export function finenessOf(on, frames, { count, finer, drawings, thinAt = null }) {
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
  const thinness = thinAt ? Float64Array.from({ length: on.count }, (_, i) => (on.at[i] < 0 ? 0 : thinAt(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]))) : girthsOf(on, frames, most, edge)
  const girth = thinness.map((n) => 1 / n)
  let limbs = 0
  for (let i = 0; i < on.count; i++) limbs += (area[i] / 3) * (LIMB / girth[i]) ** 2
  count = Math.max(count, limbs * SPARE)
  let fine
  for (let round = 0; round < 8; round++) {
    fine = new Float64Array(on.count)
    for (let i = 0; i < on.count; i++) fine[i] = Math.log(Math.max(said[i], Math.min(SMALLEST, (edge * bend[i]) / ROUND), (LIMB * edge) / girth[i], Math.sqrt((LEAST * edge * edge) / pieces[topOf(up, i)]), 1))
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
  const thinnest = girth.reduce((best, long, i) => (long < (best < 0 ? Infinity : girth[best]) ? i : best), -1)
  return { fine, edge, count, thinnest, thinness }
}

// girthsOf are for the points of a surface one part of how far it is round the limb that they are on, where that is so thin that hardly
// six faces would go round it, and 0 elsewhere.
function girthsOf(on, { looks }, bends, edge) {
  const out = new Float64Array(on.count)
  const near = new Uint8Array(on.count) // points close to one that was looked at already
  const search = new Around(on, looks)
  const reach = edge * WIDEST
  const lined = linedOf(on)
  for (let i = 0; i < on.count; i++) {
    if (on.at[i] < 0 || near[i]) continue
    const f = faceOf(on.at[i])
    if (!lined[i] && Math.abs(bends[f]) * edge < BENDS) continue
    // Round a thin one it is not far: that is looked for first.
    for (const part of [0.2, 0.5, 1]) {
      const list = search.outwards(i, reach * part * 0.6)
      const met = search.met(i, f, list, reach * part)
      for (const j of list) {
        if (search.far[j] >= edge * CLOSE) continue
        near[j] = 1
        if (met) out[j] = Math.max(out[j], 1 / met.long)
      }
      search.clear(list)
      if (met) break
    }
  }
  return out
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
