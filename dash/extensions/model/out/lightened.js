// lightened.js: the light version of a high-poly body made in one go: its form (doc/pair.js, geo/ops/light.js), and onto it
// what the high one looks like (onto.js). The tool light does it, and the page by its dialog.
import { TEXTURES } from '../doc/library.js'
import { saidHow, seenAs, withLight } from '../doc/pair.js'
import { find } from '../doc/scene.js'
import { bodyIn } from '../geo/build.js'
import { bakedFrom, wornOf } from './onto.js'

const LARGE = 8000 // triangles from which on its pictures are 2048 wide
export const DARK = 0.6 // how dark its hollows are when nobody says it

// toldOf is what the change `lighter` says of the body that it made, or undefined where another change made it.
export const toldOf = (made) => bodyIn(made).told?.find(({ kind, how }) => kind === 'lighter' && how)

// lightened is a scene in which a high-poly object has its light version, baked and in its place, with the sculpt hidden:
// { scene, name, isNew, files, got }. got is what bakedFrom gave, null where nothing was baked. want is { triangles, name,
// how, flow, bake, size, occlusion, reach }, any of them; on is { builder, coats, ready } as bakedFrom takes it, and folder
// that of the model.
export async function lightened(on, scene, high, want, folder) {
  const { bake = true, size, occlusion, reach } = want
  const { scene: paired, name, isNew } = withLight(scene, high, want)
  await on.builder.ready(paired)
  const made = on.builder.of(find(paired, name).object, paired)
  if (made.error) throw new Error(made.error)
  const next = saidHow(paired, name, toldOf(made)?.how)
  const { object } = find(next, name)
  const show = (one) => seenAs(one, [{ object, of: object.looksOf }], 'light')
  if (!bake) return { scene: show(next), name, isNew, files: [], got: null }
  const { baked } = object
  const got = await bakedFrom(on, next, name, object.looksOf, {
    size: size ?? baked?.size ?? (made.mesh.index.length / 3 > LARGE ? 2048 : 1024),
    occlusion: occlusion ?? (baked ? baked.occlusion : DARK),
    reach: reach ?? baked?.reach ?? null,
    material: wornOf(next, object, folder) ?? `${name} baked`,
    folder: `${folder}/${TEXTURES}`,
  })
  return { scene: show(got.scene), name, isNew, files: got.files, got }
}

// bakedAgain is a scene in which light bodies look like their sculpts do now, each in the way it was baked last: { scene,
// files }.
export async function bakedAgain(on, scene, names, folder) {
  const files = []
  let out = scene
  for (const name of names) {
    const { object } = find(out, name)
    const { size, occlusion, reach } = object.baked ?? { occlusion: DARK }
    const got = await bakedFrom(on, out, name, object.looksOf.filter((one) => find(out, one)), { size, occlusion, reach, material: wornOf(out, object, folder) ?? `${name} baked`, folder: `${folder}/${TEXTURES}` })
    out = got.scene
    files.push(...got.files)
  }
  return { scene: out, files }
}
