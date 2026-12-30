import { describe, expect, it } from 'vitest'
import { cutFace, left } from '../../../extensions/model/geo/section.js'
import { Reach, aboutMeant, bendAt, massOf, meant, placeAt, standing, surfaceOf, wallsOf, wayIn } from '../../../extensions/model/geo/surface.js'
import { placed } from '../../../extensions/model/geo/build.js'
import { built, one, sceneOf } from './model-kit.js'

it('tmp', async () => {
  const { made } = await one({ name: 'T', shape: 'lathe', profile: [[0, 0], [0.5, 0], [0.5, 1]], wall: 0.1, sides: 64 })
  const s = surfaceOf(made)
  for (const way of [[1, 0, 0], [0, 1, 0], [0.3, 0.5, 0.2]]) {
    const f = cutFace(s.body.points, s.corners, { at: [0, 0.5, 0], way })
    console.log(f.loops.length, f.loops.map((l) => [l.closed, l.points.length]), f.area)
  }
  console.log(wallsOf(made), massOf(made.mesh))
  for (const shape of [{ shape: 'sphere', radius: 0.3 }, { shape: 'cylinder', radius: 0.2, height: 1 }, { shape: 'torus', radius: 1, tube: 0.2 }, { shape: 'box' }]) {
    const scene = sceneOf([{ name: 'A', ...shape, position: [1, 0, 0], rotation: [0, 0, 20] }])
    const builder = await built(scene)
    const parts = placed(scene, builder)
    const r = new Reach(parts)
    const hit = r.meet([5, 0.05, 0.01], [-1, 0, 0])
    console.log(shape.shape, hit?.at, hit?.face, hit && placeAt(surfaceOf(hit.part.made), hit), wayIn(hit.part, [1, 0, 0]))
    console.log(standing(parts, massOf(parts[0].made.mesh, parts[0].matrix).middle))
  }
})
