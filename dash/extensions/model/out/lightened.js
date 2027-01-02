// lightened.js: the light version of a high-poly body made in one go: its form (doc/pair.js, geo/ops/light.js), and onto it
// what the high one looks like (onto.js). The tool light does it, and the page by its dialog.
import { TEXTURES } from '../doc/library.js'
import { goesAlong, saidHow, sculptedIn, seenAs, withLight } from '../doc/pair.js'
import { change } from '../doc/edit.js'
import { find } from '../doc/scene.js'
import { bodyAlone, bodyIn } from '../geo/build.js'
import { determinant } from '../geo/vec.js'
import { bakedFrom, wornOf } from './onto.js'

const LARGE = 8000 // triangles from which on its pictures are 2048 wide
export const DARK = 0.6 // how dark its hollows are when nobody says it

// toldOf is what the change `lighter` says of the body that it made, or undefined where another change made it.
export const toldOf = (made) => bodyIn(made).told?.find(({ kind, how }) => kind === 'lighter' && how)

// goings are the forms that a sculpt has, and how far its light body goes in each against the sculpt itself, at the most and in metres of
// the sculpt: [{ name, far, of, is }], is being whether the light body has it.
function goings({ builder }, scene, name, high) {
  const { object } = find(scene, name)
  const { forms = {} } = builder.of(object, scene)
  const parts = bodyAlone(scene, builder, find(scene, high).object).map(({ made, matrix }) => ({ forms: made?.bent?.forms ?? made?.forms, size: Math.cbrt(Math.abs(determinant(matrix))) }))
  return Object.keys(sculptedIn(scene, high)).map((form) => ({ name: form, is: Boolean(object.forms?.[form]), far: farthest(forms[form]), of: Math.max(0, ...parts.map((one) => farthest(one.forms?.[form]) * one.size)) }))
}

function farthest(form) {
  let most = 0
  const { positions = [] } = form ?? {}
  for (let i = 0; i < positions.length; i += 3) most = Math.max(most, positions[i] ** 2 + positions[i + 1] ** 2 + positions[i + 2] ** 2)
  return Math.sqrt(most)
}

// looseSay tells of the parts of a sculpt that are not in the form of its light body, by what the change `lighter` told of it, in as many
// sentences. got is what bakedFrom gave, null where nothing was baked; size how much larger the body is in the scene than by itself.
export function looseSay({ loose, apart = [] }, got, size) {
  if (!loose) return []
  const long = Math.max(...apart.map((box) => Math.hypot(...[0, 1, 2].map((k) => box[3 + k] - box[k])))) * size * 1000
  const lost = got?.unseen?.length ?? 0
  const [parts, is, them] = loose === 1 ? ['1 loose part', 'is', 'it'] : [`${loose} loose parts`, 'are', 'them']
  const pictured = !got ? `: bake puts ${them} into its bumps` : lost === loose ? ', nor in its pictures' : lost ? `, and all but ${lost} are whole in its pictures` : `, but whole in its pictures`
  return [`${parts} up to ${Number(long.toPrecision(3))} mm long ${is} not in its form${pictured}. loose says from which length on parts are form: 0 has all of ${them} in it.`]
}

const FITS = 2 // times that a light body along lines is asked for fewer faces, each time for a little less than would do
const NEARLY = 0.98

// fitted is a scene in which a light body that the change `flow` makes has no more triangles than it may have: that comes out at about
// as many faces as it is asked for, so where it has more it is asked for fewer, unless its thin parts need them.
async function fitted({ builder }, scene, name, { triangles }) {
  let now = scene
  for (let round = 0; triangles; round++) {
    await builder.ready(now)
    const { object } = find(now, name)
    const at = object.modifiers?.findIndex(({ kind }) => kind === 'flow') ?? -1
    const made = builder.of(object, now)
    if (at < 0 || made.error || round === FITS) break
    const has = made.mesh.index.length / 3
    if (has <= triangles || bodyIn(made).told?.find(({ kind }) => kind === 'flow')?.flow?.asked) break
    const faces = Math.floor((object.modifiers[at].faces * triangles * NEARLY) / has)
    now = change(now, name, { modifiers: object.modifiers.with(at, { ...object.modifiers[at], faces }) })
  }
  return now
}

const HALF = 0.5 // of how far a sculpt goes in a form: where its light body goes no further, the form is finer than its faces

// formsSay tells which forms of a sculpt a light body goes along with, and which it could not take, in as many sentences.
export function formsSay(name, high, forms) {
  const mm = (n) => `${Number((n * 1000).toPrecision(3))} mm`
  const [has, left] = [true, false].map((is) => forms.filter((one) => one.is === is))
  const weak = has.filter(({ far, of }) => far < of * HALF)
  return [
    ...(has.length ? [`${name} has ${has.length === 1 ? 'the form' : 'the forms'} of ${high} too: ${has.map(({ name: form, far, of }) => `${form}, which moves it ${mm(far)} at most (${high}: ${mm(of)})`).join('; ')}. A clip that moves ${has.length === 1 ? 'it' : 'one of them'} moves both.`] : []),
    ...(weak.length ? [`Of ${weak.map((one) => one.name).join(', ')} hardly anything is left on it: more triangles would show more.`] : []),
    ...(left.length ? [`Left out ${left.length === 1 ? 'is the form' : 'are the forms'} ${left.map(({ name: form, far, of }) => `${form} (${mm(far)} of ${mm(of)})`).join(', ')}: what ${left.length === 1 ? 'it moves' : 'they move'} is finer than the faces of ${name}. More triangles would take ${left.length === 1 ? 'it' : 'them'} in.`] : []),
  ]
}

// lightened is a scene in which a high-poly object has its light version, baked and in its place, with the sculpt hidden:
// { scene, name, isNew, files, got, forms }. got is what bakedFrom gave, null where nothing was baked, and forms what formsSay tells
// of. want is { triangles, name, how, flow, bake, size, occlusion, reach }, any of them; on is { builder, coats, ready, signed } as bakedFrom
// takes it, and folder that of the model.
export async function lightened(on, scene, high, want, folder) {
  const { bake = true, size, occlusion, reach } = want
  const { scene: begun, name, isNew } = withLight(scene, high, want)
  const paired = await fitted(on, begun, name, want)
  let { scene: going, forms: fresh } = goesAlong(paired, name, high)
  await on.builder.ready(going)
  const made = on.builder.of(find(going, name).object, going)
  if (made.error) throw new Error(made.error)
  let forms = goings(on, going, name, high)
  // What is finer than its faces is no form of a light body.
  const fine = forms.filter((one) => fresh.includes(one.name) && one.far < one.of * HALF).map((one) => one.name)
  if (fine.length) {
    going = goesAlong(paired, name, high, fine).scene
    forms = forms.map((one) => (fine.includes(one.name) ? { ...one, is: false } : one))
    await on.builder.ready(going)
  }
  const next = saidHow(going, name, toldOf(made)?.how)
  const { object } = find(next, name)
  const show = (one) => seenAs(one, [{ object, of: object.looksOf }], 'light')
  if (!bake) return { scene: show(next), name, isNew, files: [], got: null, forms }
  const { baked } = object
  const got = await bakedFrom(on, next, name, object.looksOf, {
    size: size ?? baked?.size ?? (made.mesh.index.length / 3 > LARGE ? 2048 : 1024),
    occlusion: occlusion ?? (baked ? baked.occlusion : DARK),
    reach: reach ?? baked?.reach ?? null,
    material: wornOf(next, object, folder) ?? `${name} baked`,
    folder: `${folder}/${TEXTURES}`,
  })
  return { scene: show(got.scene), name, isNew, files: got.files, got, forms }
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
