// frozen.js: an object with all that is done to it as one file, which it stands for from then on.
import { ordered, ungroup, update } from '../doc/edit.js'
import { slugOf } from '../doc/library.js'
import { bakedState, isBrought, leftWithout, lightsIn, notedOn } from '../doc/pair.js'
import { saidIn } from '../doc/refs.js'
import { find } from '../doc/scene.js'
import { bodyIn } from '../geo/build.js'
import { CHANGES } from '../geo/change.js'
import { keyOf } from '../geo/picture.js'
import { STILL, matrixOf, round } from '../geo/vec.js'
import { PAINT } from '../paint/fields.js'
import { SKIN } from '../rig/fields.js'
import { dressedAs, frozenOf } from '../out/glb.js'
import { intoBody } from './within.js'

const STAYS = ['about', 'position', 'rotation', 'scale', 'mirror', 'repeat', 'look', 'material', 'high', 'looksOf', 'budget', 'baked', 'hidden', 'locked'] // what a frozen object still says

// frozenIn is a scene in which an object stands for a file with its body: { scene, file, path, was, faces, marks, tags,
// triangles }, file being [path, bytes], was the object as it was, faces those of its body, and marks and tags the names that its faces and points keep. builder has
// to be ready; the file goes into folder, under a name for which taken(path) is not true.
export function frozenIn({ builder }, scene, name, { folder, taken }) {
  const { object } = find(scene, name)
  const made = builder.of(object, scene)
  if (!made?.mesh.index.length) throw new Error(made?.error ?? `${name} has no body to freeze`)
  const { shape, modifiers, forms, skin, paint, children } = object
  if (shape === 'file' && !modifiers) throw new Error(`${name} is a file already, with nothing done to it: there is nothing to freeze`)
  const lost = namesWithin(children)
  const held = holding(scene, name, lost)
  if (held) throw new Error(`${held} needs ${lost.join(', ')}, which ${lost.length === 1 ? 'is' : 'are'} gone once ${name} is one file: change that first`)
  const slug = slugOf(name) || 'object'
  let path = `${folder}/${slug}.glb`
  for (let i = 2; taken(path); i++) path = `${folder}/${slug}-${i}.glb`
  const { bytes, dressed } = frozenOf(scene, name, made)
  // In the file the body stands where its origin put it: places on it go along.
  const by = made.shift ?? [0, 0, 0]
  const frame = { matrix: matrixOf(by, STILL, [1, 1, 1]), size: 1, upright: true, toBody: (p) => p.map((n, k) => round(n + by[k], 6)), wayToBody: (v) => v }
  const goes = (fields, value) => (by.some((n) => n) ? intoBody(fields, value, frame) : value)
  const next = update(scene, name, () => ordered({
    name,
    shape: 'file',
    file: path,
    ...(dressed.length ? { modifiers: dressed.map((material) => ({ kind: 'dress', select: { tag: dressedAs(material) }, material })) } : {}),
    ...Object.fromEntries(STAYS.filter((key) => object[key] !== undefined).map((key) => [key, object[key]])),
    ...(forms ? { forms: Object.fromEntries(Object.entries(forms).map(([form, one]) => [form, isBrought(one) ? { ...(one.value === undefined ? {} : { value: one.value }), from: form } : { ...one, modifiers: one.modifiers?.map((change) => goes(CHANGES[change.kind].fields, change)) }])) } : {}),
    ...(skin ? { skin: skin.from ? skin : { ...skin, ...Object.fromEntries(['rigid', 'adjust'].filter((key) => skin[key]).map((key) => [key, skin[key].map((one) => goes(SKIN[key].item, one))])) } } : {}),
    ...(paint ? { paint: goes(PAINT, paint) } : {}),
  }))
  // It looks as it did: what was baked of it, or onto it, is as good as before.
  const signed = `${path} ${keyOf(bytes)}`
  const same = lightsIn(scene).filter(({ object: one, of }) => one.baked && (one.name === name || of.includes(name)) && !bakedState(scene, { object: one, of }))
  const { faces, marks, tags } = bodyIn(made)
  return {
    scene: same.reduce((out, { object: one }) => notedOn(out, one.name, one.looksOf, { ...one.baked, files: [...(one.baked.files ?? []), signed] }), next),
    file: [path, bytes],
    path,
    was: object,
    faces,
    marks: Object.keys(marks ?? {}),
    tags: [...new Set((tags ?? []).flat().filter(Boolean))],
    triangles: made.mesh.index.length / 3,
  }
}

// keptIn is a scene in which some bodies stand for files with the form that they have now, before that goes which they have it from:
// { scene, files }.
export function keptIn(on, scene, names, { folder, taken }) {
  const files = []
  const next = names.reduce((out, name) => {
    const got = frozenIn(on, out, name, { folder, taken: (path) => taken(path) || files.some(([one]) => one === path) })
    files.push(got.file)
    return got.scene
  }, scene)
  return { scene: next, files }
}

// ungrouped is a scene in which a group is taken apart: { scene, names, files, kept }, names being what was in it. The light version of
// a high-poly group is kept: as a file, which looks like the parts of the group from then on.
export function ungrouped(on, scene, name, where) {
  const kept = leftWithout(scene, [name], { alone: true })
  const { scene: still, files } = keptIn(on, scene, kept, where)
  const same = lightsIn(still).filter((one) => one.of.includes(name) && !bakedState(still, one)).map((one) => one.object.name)
  const { scene: apart, names } = ungroup(still, name)
  return { scene: same.reduce((out, one) => (({ looksOf, baked }) => notedOn(out, one, looksOf, baked))(find(out, one).object), apart), names, files, kept }
}

const namesWithin = (list = []) => list.flatMap((one) => [one.name, ...namesWithin(one.children)])

// holding is what of a scene names one of some objects that lie in another: an object's name, or a clip's.
function holding(scene, name, lost) {
  if (!lost.length) return null
  const own = new Set(lost)
  const look = (list) => {
    for (const one of list) {
      if (one.name === name) continue
      if ([...saidIn(one, 'object'), one.look].some((each) => own.has(each))) return one.name
      const found = one.children && look(one.children)
      if (found) return found
    }
    return null
  }
  return look(scene.objects) ?? Object.entries(scene.clips).find(([, { tracks }]) => Object.keys(tracks).some((one) => own.has(one)))?.[0] ?? null
}
