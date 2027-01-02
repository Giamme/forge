// onto.js: the looks of high-poly bodies, their bumps, colours and hollows, as pictures for a light one that stands for
// them: what the tools bake and light do, and the page by its keys.
import { looksOf } from './glb.js'
import { bakedOn, dressOf, dressedIn, isBaked, isWornBeside } from './textures.js'
import { TEXTURES } from '../doc/library.js'
import { aloneIn, filesFor, hiding, notedOn, standingAs } from '../doc/pair.js'
import { MATERIAL } from '../doc/looks.js'
import { countsIn, find } from '../doc/scene.js'
import { bodyAlone, bodyIn, placeOf, placed } from '../geo/build.js'
import { STILL, determinant, inverse, matrixOf, product } from '../geo/vec.js'
import { Bends } from '../rig/bend.js'
import { solved } from '../rig/solve.js'

const listed = (names) => names.join(', ')

// wornOf is the material that an object has already for what is baked onto it, on itself or on its faces: one whose pictures
// lie in the folder of the model, and that no other object wears. Another one of the scene is left alone.
export function wornOf(scene, { name, material, modifiers, baked }, folder) {
  if (!baked) return undefined
  return [dressOf(modifiers), material].find((one) => isBaked(scene, one, `${folder}/${TEXTURES}`) && !isWornBeside(scene, one, name))
}

// bakedFrom has a body of a scene wear what others look like: { scene, material, files, missed, across, unwrapped, several },
// where files are [path, bytes] for `folder`, and the scene names them. from are the others, hidden or not. reach is how far
// from the body they are looked for, in metres of the scene, or null for as far as they are; material the name of the new
// one. ready(scene) has all of it seen before, and signed(paths) is that of the library. The body notes down of what it was made.
// It also gives { stands, lacks } of standingAs (doc/pair.js): in which forms both stood for it.
export async function bakedFrom({ builder, coats, ready, signed }, scene, name, from, { size, occlusion = 0, reach = null, material, folder }) {
  if (from.includes(name)) throw new Error(`${name} cannot be baked from itself: leave out from`)
  // Only what shows has a texture: what is hidden shows for as long as this takes.
  const dark = [...new Set([name, ...from].flatMap((one) => (({ object, path }) => [...path, object])(find(scene, one)).filter(({ hidden }) => hidden).map((each) => each.name)))]
  const got = await bakedOn(coats, builder, hiding(scene, dark, false), name, { size, occlusion, ready, make: (body, next, how) => onto({ builder, coats }, next, body, from, { ...how, reach }) })
  const { missed } = got
  if (missed > 0.9) throw new Error(`${listed(from)} ${from.length === 1 ? 'does' : 'do'} not lie over ${name}: both have to stand in the same place, or reach has to be larger`)
  const worn = await dressedIn(got, { material, folder, occlusion })
  const next = hiding(worn.scene, dark, true)
  return { ...got, scene: notedOn(next, name, from, { size: got.across, occlusion, reach, files: await signed(filesFor(next, name, from)) }), material: worn.material, files: worn.files }
}

// What a material is beside its pictures, and a light body takes from what was baked onto it: light that goes into it, varnish, the soft
// light on cloth, and how much of it mirrors. Not that one sees through it: a light body has one material, and that is not of glass.
const SHINES = ['scattering', 'scatterColor', 'sheen', 'sheenRoughness', 'sheenColor', 'clearcoat', 'clearcoatRoughness', 'specularIntensity', 'specularColor']
const MOST = 0.6 // of all faces by their size that have to shine alike

// shineOf is that of some bodies: as most of them do, or nothing where they are of many kinds.
function shineOf(parts) {
  const kinds = new Map()
  let all = 0
  for (const { made: { mesh: { positions: p, index, runs } }, matrix, looks } of parts) {
    const scale = Math.cbrt(Math.abs(determinant(matrix))) ** 2
    runs.forEach(({ start, count }, r) => {
      let wide = 0
      for (let i = start; i < start + count; i += 3) {
        const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3]
        const [ux, uy, uz, vx, vy, vz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2], p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
        wide += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
      }
      const shines = Object.fromEntries(SHINES.flatMap((key) => ((looks[r]?.look?.[key] ?? MATERIAL[key].of) === MATERIAL[key].of ? [] : [[key, looks[r].look[key]]])))
      const key = JSON.stringify(shines)
      const kind = kinds.get(key) ?? { shines, wide: 0 }
      kinds.set(key, Object.assign(kind, { wide: kind.wide + wide * scale }))
      all += wide * scale
    })
  }
  return [...kinds.values()].find(({ wide }) => wide >= all * MOST)?.shines ?? {}
}

// apartIn are the boxes of the parts of its sculpt that a light body does not have in its form (geo/ops/light.js).
export const apartIn = (made) => bodyIn(made).told?.find(({ apart }) => apart)?.apart ?? []

// onto makes the pictures: of what stands in the same place in the scene, or, of a sculpt that the body has its form from, of
// that as it is by itself, so that the light one may stand elsewhere by now. With a form that both have they stand alike, as the
// others do: where the mouth of a sculpt is open that of its light body is too, whatever somebody left that in.
async function onto({ builder, coats }, scene, { object, made }, from, how) {
  const light = find(scene, object.name)
  const bends = new Bends(scene, solved(scene, null))
  const { object: as, stands, lacks } = standingAs(scene, object, from)
  const world = placed({ ...scene, objects: [object] }, builder, null, () => true, scene)[0].matrix
  const shift = matrixOf(made.shift ?? [0, 0, 0], STILL, [1, 1, 1])
  const own = product(product(placeOf(light.path), world), shift)
  const [back, alone] = [inverse(own), inverse(shift)]
  if (!back) throw new Error(`${object.name} is flat: it has no place of its own`)
  const parts = from.flatMap((name) => {
    const { object: one, path } = find(scene, name)
    const over = [...path].reverse().find(({ material }) => material)?.material
    const isAlone = aloneIn(object, name)
    const list = isAlone ? bodyAlone(scene, builder, one) : placed({ ...scene, objects: [one] }, builder, null, countsIn(one), scene)
    const to = isAlone ? alone : product(back, placeOf(path))
    return list.flatMap(({ object: each, matrix, made: its, material, copy }) => {
      if (!its?.mesh.index.length) return []
      // A texture is made on a body at rest, and bends with it: of one that is bent already there is none, but for the mean of its colours.
      const rest = coats.of(each, its.bent ?? its, material ?? over, scene)
      const worn = its.bent ? bends.worn(each, rest, copy) : rest
      return [{ made: worn, matrix: product(to, matrix), looks: looksOf(scene, each, worn, material ?? over) }]
    })
  })
  if (!parts.length) throw new Error(`${listed(from)} ${from.length === 1 ? 'has' : 'have'} no body to bake from`)
  return { ...(await coats.onto(object, bends.worn(as, made), parts, { ...how, apart: apartIn(made), reach: how.reach === null ? null : how.reach / Math.cbrt(Math.abs(determinant(own))) })), stands, lacks, shines: shineOf(parts) }
}
