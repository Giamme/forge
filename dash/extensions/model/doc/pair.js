// pair.js: high-poly bodies and their light versions: which of a scene are which, what of them a game gets, which of the two
// shows, and whether what was baked is still what the sculpt looks like. The page, the check and the AI's tools ask here.
import { localOf, placeOf } from '../geo/build.js'
import { CHANGES, namedBy } from '../geo/change.js'
import { short } from '../geo/make.js'
import { byNumbers } from '../geo/select.js'
import { inverse, product, round } from '../geo/vec.js'
import { Cannot, change, insert, need, ordered, update } from './edit.js'
import { named } from './refs.js'
import { formOf as formIn, find, freshName, holds, kindOf, namesOf, walk } from './scene.js'

// highsIn are the names of all that is high-poly in a scene: what says so, and what lies in it.
export function highsIn(scene) {
  const out = new Set()
  walk(scene, ({ name, high }, parent) => void ((high || out.has(parent?.name)) && out.add(name)))
  return out
}

// lightsIn are the light bodies of a scene: each { object, of }, of being the names of the high-poly ones that are there.
export function lightsIn(scene) {
  const out = []
  walk(scene, (object) => {
    const of = object.looksOf?.filter((name) => find(scene, name)) ?? []
    if (of.length) out.push({ object, of })
  })
  return out
}

// takenIn is which of some changes gives a body the form of another object, as `lighter` does, or -1; formOf is that object, or
// null, and aloneIn says whether its form is meant as it is by itself, wherever the two stand.
const takenIn = (modifiers = []) => modifiers.findIndex(({ kind, over }) => typeof over === 'string' && CHANGES[kind].group === 'remesh')
export const formOf = ({ modifiers }) => modifiers?.[takenIn(modifiers)]?.over ?? null
export const aloneIn = ({ modifiers }, name) => Boolean(modifiers?.flatMap(namedBy).some((one) => one.own && one.name === name))

// likes are the changes of a form with which a body goes along with another one (geo/ops/like.js).
const likes = ({ modifiers = [] }) => modifiers.filter(({ kind }) => kind === 'like')
// isBrought says of a form that what it does comes from a file or from another body, and not from what is said of it here.
export const isBrought = (form) => Boolean(form.from || likes(form).length)

// sculptOf is the name of the object that a light body lies over, or null: what has its form from another says it, then what
// is laid on one, then what looks like one.
export function sculptOf(scene, object) {
  if (!object) return null
  const laid = object.modifiers?.find(({ kind, over }) => kind === 'lay' && over)?.over
  return [formOf(object), laid, ...(object.looksOf ?? [])].find((name) => name && name !== object.name && find(scene, name)) ?? null
}

// numbered are the changes of a light body after the one that it has its form of which tell faces or points by their numbers, as
// '3 (delete)': these are others whenever its mesh is made anew, for another sculpt or another line.
export function numbered({ modifiers = [] }) {
  const form = formOf({ modifiers })
  const first = modifiers.findIndex(({ over }) => over && over === form)
  return first < 0 ? [] : modifiers.flatMap(({ kind, select }, i) => (i > first && byNumbers(select) ? [`${i + 1} (${kind})`] : []))
}

// leftWithout are the bodies that would have no form any more once some objects are gone, as they take it from those.
export function leftWithout(scene, names) {
  const gone = new Set()
  for (const name of names) walk({ objects: [find(scene, name).object] }, (one) => void gone.add(one.name))
  const out = []
  walk(scene, (object) => void (!gone.has(object.name) && [formOf(object), ...Object.values(object.forms ?? {}).flatMap(likes).map(({ over }) => over)].some((one) => gone.has(one)) && out.push(object.name)))
  return out
}

// pairsOf are the light bodies that some objects have to do with: they are such themselves, or are what one takes its looks
// of, or lie in that, or hold it. Of no names it is all of them.
export function pairsOf(scene, names) {
  const all = lightsIn(scene)
  if (!names?.length) return all
  const around = new Set() // the objects, what they lie in and what lies in them
  for (const name of names) {
    const found = find(scene, name)
    if (!found) continue
    for (const one of found.path) around.add(one.name)
    walk({ objects: [found.object] }, (one) => void around.add(one.name))
  }
  return all.filter(({ object, of }) => names.includes(object.name) || of.some((one) => around.has(one)))
}

// ---- making one

const LEAST = CHANGES.lighter.fields.triangles.of
const ENDS = /[\s_-]+(high[\s_-]?poly|high|hi|sculpt|hp)$/i

// lightName is what the light version of an object is called when nobody says it: as that without "high" at its end, or with
// "light" there.
export function lightName(scene, name) {
  const plain = name.replace(ENDS, '').trim()
  return plain && plain !== name && !find(scene, plain) ? plain : freshName(namesOf(scene), `${plain || name} light`)
}

// withLight is a scene in which a high-poly object has a light version: { scene, name, isNew }. One of that name that is its
// light version already is changed where something is said, and is what it was else. want is { name, triangles, how, loose, flow },
// any of them: how many triangles it has at most, the way it is made and which parts stay out of its form (geo/ops/light.js), or
// the fields of the change `flow`, which makes it then.
export function withLight(scene, high, want = {}) {
  const { object, path } = need(scene, high)
  if (!holds(object) && !['shape', 'file'].includes(kindOf(object))) throw new Cannot(`${high} is a ${kindOf(object)}: light takes a body, or a group of them`)
  if (object.looksOf && !object.high) throw new Cannot(`${high} is a light version itself, of ${object.looksOf.join(', ')}: name that one`)
  if (want.flow && !CHANGES.flow) throw new Cannot('there is no change flow here: leave it out')
  const own = lightsIn(scene).filter(({ of }) => of.includes(high)).map((one) => one.object.name)
  if (want.name === undefined && own.length > 1) throw new Cannot(`${high} has ${own.length} light versions, ${own.join(', ')}: say which one, by name, or another name for a new one`)
  const name = want.name ?? own[0] ?? lightName(scene, high)
  const there = find(scene, name)?.object
  const marked = highsIn(scene).has(high) ? scene : update(scene, high, (one) => ordered({ ...one, high: true }))
  if (there) return { scene: change(marked, name, anew(there, high, want)), name, isNew: false }
  const placed = insert(marked, [ordered({ name, shape: 'mesh' })], { after: high })
  return { scene: along(change(placed, name, begun(object, path, want)), high, name), name, isNew: true }
}

const ALONG = ['position', 'rotation', 'scale', 'mirror', 'repeat', 'skin'] // what a light version has as its sculpt has it

// begun is what a new light version of an object says.
function begun(object, path, want) {
  const { name: high } = object
  const [material] = wornIn(object, path)
  return {
    modifiers: [formOver(high, want)],
    looksOf: [high],
    ...(want.triangles ? { budget: want.triangles } : {}),
    ...(material ? { material } : {}),
    ...Object.fromEntries(ALONG.filter((key) => object[key] !== undefined).map((key) => [key, object[key]])),
  }
}

// anew is what one that is there says otherwise.
function anew({ name, modifiers, looksOf = [], budget = null }, high, want) {
  const { triangles, how, flow, loose } = want
  if (!looksOf.includes(high) && formOf({ modifiers }) !== high) throw new Cannot(`${name} is another object, and no light version of ${high}: say another name`)
  const at = takenIn(modifiers)
  if (at < 0 && (triangles || how || flow || loose !== undefined)) throw new Cannot(`${name} has its form by itself, and not from ${high}: change it there with mesh, or say another name for a new one`)
  return {
    ...(at < 0 ? {} : { modifiers: modifiers.with(at, formOver(high, want, modifiers[at])) }),
    looksOf: [...new Set([...looksOf, high])],
    budget: triangles ?? budget,
  }
}

// formOver is the change that gives a light body the form of a high one. was is the one that did it so far: lines that
// somebody drew stay unless another way is asked for, and so does the way that came out best.
function formOver(high, { triangles, how, flow, loose }, was = null) {
  const faces = triangles ? { faces: Math.round(triangles / 2) } : {}
  if (flow) return { ...(was?.kind === 'flow' ? was : { kind: 'flow', over: high }), ...faces, ...flow }
  if (was && was.kind !== 'lighter' && !how && loose === undefined) return { ...was, ...faces }
  const kept = was?.kind === 'lighter' ? was : { kind: 'lighter', over: high, ...(was?.faces ? { triangles: was.faces * 2 } : { triangles: LEAST }) }
  if (!triangles && !how && loose === undefined) return kept
  const { how: _, ...rest } = kept // for another number another way may be the better one
  return { ...rest, ...(triangles ? { triangles } : {}), ...(how ? { how } : {}), ...(loose === undefined ? {} : { loose }) }
}

// sculptedIn are the forms of an object and of what is seen in it: { its name: { value, owners } }, owners being who has one of that name.
export function sculptedIn(scene, high) {
  const out = {}
  const { object } = find(scene, high)
  walk({ objects: [object] }, (one) => {
    if (one.hidden && one !== object) return false
    for (const [name, { value }] of Object.entries(one.forms ?? {})) (out[name] ??= { value, owners: [] }).owners.push(one.name)
    return true
  })
  return out
}

// goesAlong is a scene in which a light body has those forms of its sculpt that it has not yet, and moves in them as that does, also in
// all clips: { scene, forms }, forms being their names. without are those that it is not to have.
export function goesAlong(scene, name, high, without = []) {
  const own = find(scene, name).object.forms ?? {}
  const all = Object.entries(sculptedIn(scene, high)).filter(([form]) => !own[form] && !without.includes(form))
  if (!all.length) return { scene, forms: [] }
  const more = Object.fromEntries(all.map(([form, { value }]) => [form, { ...(value ? { value } : {}), modifiers: [{ kind: 'like', over: high, form }] }]))
  const clips = Object.fromEntries(Object.entries(scene.clips).map(([key, clip]) => {
    const tracks = all.flatMap(([form, { owners }]) => {
      const keys = owners.map((one) => clip.tracks[one]?.[`form ${form}`]).find(Boolean)
      return keys ? [[`form ${form}`, keys]] : []
    })
    return [key, tracks.length ? { ...clip, tracks: { ...clip.tracks, [name]: { ...clip.tracks[name], ...Object.fromEntries(tracks) } } } : clip]
  }))
  return { scene: change({ ...scene, clips }, name, { forms: { ...own, ...more } }), forms: all.map(([form]) => form) }
}

// saidHow writes down in which of its ways the change `lighter` made a body, so that it is not tried out each time anew.
export const saidHow = (scene, name, how) => update(scene, name, (one) => {
  const at = takenIn(one.modifiers)
  return how && one.modifiers[at]?.kind === 'lighter' && one.modifiers[at].how !== how ? { ...one, modifiers: one.modifiers.with(at, { ...one.modifiers[at], how }) } : one
})

// wornIn are the materials that an object and what lies in it wear, the one that it has itself or from its group first.
function wornIn(object, path) {
  const out = [object.material ?? [...path].reverse().find(({ material }) => material)?.material]
  walk({ objects: object.children ?? [] }, ({ material }) => void out.push(material))
  return out.filter(Boolean)
}

// along has the light version move as its sculpt does, but for its forms: those it may not have (goesAlong).
function along(scene, from, to) {
  const clips = Object.entries(scene.clips).map(([key, clip]) => {
    const tracks = Object.entries(clip.tracks[from] ?? {}).filter(([field]) => !formIn(field))
    return [key, tracks.length ? { ...clip, tracks: { ...clip.tracks, [to]: Object.fromEntries(tracks) } } : clip]
  })
  return clips.some(([key, clip]) => clip !== scene.clips[key]) ? { ...scene, clips: Object.fromEntries(clips) } : scene
}

// isOver says whether a body has more triangles than its budget. A mesh along lines comes out at about what it was asked for.
export const isOver = ({ budget }, triangles) => triangles > budget * 1.02

// ---- which of the two shows

const bare = ({ hidden: _, ...object }) => object

// hiding is a scene with some objects hidden, or shown; those that are so already stay the same objects.
export const hiding = (scene, names, hidden) => names.reduce((out, name) => (Boolean(find(out, name).object.hidden) === hidden ? out : update(out, name, (one) => (hidden ? ordered({ ...one, hidden: true }) : bare(one)))), scene)

export const SEEN = {
  light: { label: 'Light', about: 'only the light versions, as the game has them' },
  high: { label: 'High', about: 'only the high-poly bodies' },
  both: { label: 'Both', about: 'the high-poly bodies, with the edges of the light ones over them' },
}

// seenOf is which of some pairs shows: a key of SEEN, or null where they are not alike or nothing of them does.
export function seenOf(scene, pairs) {
  const ways = new Set(pairs.map(({ object, of }) => {
    const high = of.some((name) => !find(scene, name).object.hidden)
    return object.hidden ? (high ? 'high' : null) : high ? 'both' : 'light'
  }))
  return ways.size === 1 ? [...ways][0] : null
}

// seenAs is a scene in which this of some pairs shows.
export const seenAs = (scene, pairs, way) => hiding(hiding(scene, [...new Set(pairs.flatMap(({ of }) => of))], way === 'light'), pairs.map(({ object }) => object.name), way === 'high')

// ---- what a game gets

// forGame is a scene as it is written for a game: { scene, left, back }. High-poly bodies are hidden in it, whose names are in
// left, and a light one that is hidden while its sculpt shows is there, whose names are in back. With high they come
// along, hidden or not; instead has them take the place of their light versions, as a printer wants it.
export function forGame(scene, { high = false, instead = false } = {}) {
  const all = []
  walk(scene, ({ name, high: is }) => {
    if (is) all.push(name)
    return !is
  })
  if (!all.length) return { scene, left: [], back: [] }
  const pairs = lightsIn(scene)
  const back = pairs.filter(({ object, of }) => object.hidden && of.some((name) => !find(scene, name).object.hidden)).map(({ object }) => object.name)
  if (!high) return { scene: hiding(hiding(scene, all, true), back, false), left: all, back }
  const lights = pairs.map(({ object }) => object.name)
  return { scene: hiding(hiding(scene, all, false), instead ? lights : back, instead), left: [], back: instead ? [] : back }
}

// ---- whether what was baked still fits

// Fields that are no part of what an object looks like: its name, what is told of it, where it stands and whether it shows.
const BESIDE = ['name', 'about', 'locked', 'hidden', 'high', 'looksOf', 'budget', 'baked', 'position', 'rotation', 'scale', 'mirror', 'repeat', 'look', 'children']
const WORN = ['material', 'paint'] // and what is no part of its form
const PLACED = ['position', 'rotation', 'scale', 'mirror', 'repeat'] // but for what lies in another, whose form that is

// told is all that an object is made of, as a text: what the file says of it, with what its changes name, and with its
// materials unless only its form is meant. What a name is does not matter, so another one makes no other text. It goes by the
// words of the file and not by the mesh that comes of them: a later Model may make a hair of another mesh of the same words.
function told(scene, object, { form = false, over = null, seen = new Set() } = {}) {
  if (seen.has(object.name)) return '"itself"'
  const within = new Set([...seen, object.name])
  const more = []
  const plain = named({ ...object, looksOf: undefined }, (what, one) => {
    if (what === 'picture') return one // another picture is another form
    const other = what === 'object' ? find(scene, one) : null
    if (other) more.push(told(scene, other.object, { form: true, seen: within }), aloneIn(object, one) ? '' : JSON.stringify(PLACED.map((key) => other.object[key] ?? 0)))
    else if (!form) more.push(JSON.stringify(scene.materials[one] ?? one))
    return '-'
  })
  const material = object.material ?? over
  const own = Object.fromEntries(Object.entries(plain).filter(([key]) => !BESIDE.includes(key) && !(form && WORN.includes(key)) && key !== 'material'))
  const children = (object.children ?? []).filter((one) => !one.hidden).flatMap((one) => [JSON.stringify(PLACED.map((key) => one[key] ?? 0)), told(scene, one, { form, over: material, seen: within })])
  return [JSON.stringify(own), ...(form ? [] : [JSON.stringify(scene.materials[material] ?? material ?? 0)]), ...more, ...children].join('\n')
}

const signs = new WeakMap() // a scene -> { what is asked of it: its sign }
const once = (scene, key, work) => {
  const all = signs.get(scene) ?? signs.set(scene, new Map()).get(scene)
  if (!all.has(key)) all.set(key, work())
  return all.get(key)
}

const worldOf = ({ object, path }) => product(placeOf(path), localOf(object))

// signsOf are the signs of a light body and of those that it takes its looks from, as they are now: { form, of }.
export function signsOf(scene, name, from) {
  const light = find(scene, name)
  const form = once(scene, `form ${name}`, () => short(told(scene, light.object, { form: true })))
  const of = from.map((one) => once(scene, `looks ${name}\n${one}`, () => {
    const high = find(scene, one)
    if (!high) return ''
    const over = [...high.path].reverse().find(({ material }) => material)?.material ?? null
    // Where the two stand counts only where the light one does not have its form from there.
    const back = aloneIn(light.object, one) ? null : inverse(worldOf(light))
    return short(`${told(scene, high.object, { over })}${back ? product(back, worldOf(high)).map((n) => round(n, 4)).join() : ''}`)
  }))
  return { form, of }
}

// notedOn writes down on a light body how its pictures were made, and of what: how is { size, occlusion, reach }.
export function notedOn(scene, name, from, { size, occlusion, reach }) {
  const plain = Object.fromEntries(Object.entries({ size, occlusion, reach }).filter(([, value]) => value !== undefined && value !== null && value !== 0))
  return update(scene, name, ({ baked: _, ...one }) => ordered({ ...one, looksOf: from, baked: { ...plain, ...signsOf(scene, name, from) } }))
}

// bakedState is how a light body stands to its sculpts: null when all is as it was baked, or { none } when nothing was, or
// { changed, own }: the names of the sculpts that are others since, and whether the body itself is, by what was done to it.
export function bakedState(scene, { object, of }) {
  const { baked, name } = object
  if (!baked?.of) return { none: true }
  const now = signsOf(scene, name, of)
  const was = new Map(object.looksOf.map((one, i) => [one, baked.of[i]]))
  const changed = of.filter((one, i) => was.get(one) !== now.of[i])
  const own = !changed.length && baked.form !== undefined && baked.form !== now.form
  return changed.length || own ? { changed, own } : null
}
