// model-paint-kit.js: what the tests of Model's textures share: a body out of a few words, that body painted with some layers,
// and what a map says at a place of it.
import { filled } from '../../../extensions/model/doc/fields.js'
import { finish, pack } from '../../../extensions/model/geo/body.js'
import { CHANGES, step } from '../../../extensions/model/geo/change.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { Brush } from '../../../extensions/model/paint/brush.js'
import { linked, readPaint, stacked } from '../../../extensions/model/paint/fields.js'

// bodyOf is a shape with some changes: [kind, fields] each.
export const change = (of, kind, fields = {}) => step(of, { kind, ...filled(CHANGES[kind].fields, fields) })
export const bodyOf = (kind, fields = {}, ...changes) => changes.reduce((of, one) => change(of, ...one), shaped(kind, filled(SHAPES[kind].fields, fields)))

export const UNDER = { color: [0.8, 0.8, 0.8], roughness: 0.6, metalness: 0, glow: [0, 0, 0], opacity: 1 }
// painted has a body painted with some layers, and with paint of its own over those: { maps, uvs, index, at }, with the places
// on the square and in the body.
export function painted(of, layers, { size = 256, under = {}, occlusion = 0, brush = new Brush(), pictures = {}, paint = [] } = {}) {
  const mesh = finish(of)
  const coat = { under: { ...UNDER, ...under }, layers: linked(stacked(readPaint(layers)?.layers ?? [], readPaint(paint)?.layers ?? []).layers), occlusion }
  const { maps, mesh: laid = mesh } = brush.make({ pictures, key: 'it', mesh, shift: [0, 0, 0], body: pack(of), coats: mesh.runs.map(() => coat), size })
  return { maps, mesh: laid ?? mesh }
}

// seenAt reads a map at a place of a body: of the triangle that is nearest to it, and looks that way.
export function seenAt({ maps, mesh }, key, p, look = null) {
  const { positions, normals, uvs, index } = mesh
  let best = [Infinity]
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index[t + k])
    if (look && normals[a * 3] * look[0] + normals[a * 3 + 1] * look[1] + normals[a * 3 + 2] * look[2] < 0.9) continue
    const [e, f, g] = [[0, 1, 2].map((k) => positions[b * 3 + k] - positions[a * 3 + k]), [0, 1, 2].map((k) => positions[c * 3 + k] - positions[a * 3 + k]), p.map((n, k) => n - positions[a * 3 + k])]
    const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2]
    const [ee, ef, ff, eg, fg] = [dot(e, e), dot(e, f), dot(f, f), dot(e, g), dot(f, g)]
    const det = ee * ff - ef * ef
    if (!(det > 1e-20)) continue
    const [u, v] = [(ff * eg - ef * fg) / det, (ee * fg - ef * eg) / det]
    const [q, r] = [Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v))]
    const far = Math.hypot(...p.map((_, k) => g[k] - e[k] * q - f[k] * r)) + Math.max(0, q + r - 1)
    if (far < best[0]) best = [far, [0, 1].map((k) => uvs[a * 2 + k] * (1 - q - r) + uvs[b * 2 + k] * q + uvs[c * 2 + k] * r)]
  }
  if (!maps[key]) return maps.plain[key]
  const [x, y] = best[1].map((n) => Math.min(maps.size - 1, Math.floor(n * maps.size)))
  return [0, 1, 2, 3].map((k) => maps[key][(y * maps.size + x) * 4 + k] / 255)
}
