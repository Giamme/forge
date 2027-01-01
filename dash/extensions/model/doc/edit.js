// edit.js: changing a scene. Every function takes a scene and gives a new one, in which all that was not touched is
// the same object as before; so what is drawn anew is only what changed. What cannot be done throws an Error that
// says why.
import { inverse, moved, mul, product, round, rounded, seatOf } from '../geo/vec.js'
import { copiesOf, localOf, placeOf } from '../geo/build.js'
import { namedBy } from '../geo/change.js'
import { PARTS, sizeOf } from '../geo/parts.js'
import { sectionOf } from '../geo/sweep.js'
import { SHAPES } from '../geo/shapes.js'
import { relinked } from '../paint/fields.js'
import { followed } from '../paint/smart.js'
import { rowsOf } from '../paint/stack.js'
import { alike, colour, colourNames, filled, hasNo, readAll } from './fields.js'
import { MATERIAL, READY, readyFor } from './looks.js'
import { PLAN, changedPlan, namedPlan } from './plan.js'
import { named, saidIn } from './refs.js'
import { MOST, MOVES, PLACE, TRACKS, WORLD, cleanName, fieldsOf, find, freshName, holds, kindOf, knownFields, namesOf, namesWhere, readClip, readKeys, readLook, readObject, trackOf, tracksIn, walk, whatIs } from './scene.js'

export class Cannot extends Error {}

export const need = (scene, name) => {
  const found = find(scene, name)
  if (found) return found
  throw new Cannot(`there is no object called ${name}${near(name, [...namesOf(scene)])}`)
}

// near is what a wrong name may have meant.
export function near(name, names) {
  const plain = (text) => String(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const asked = plain(name)
  const like = names.filter((one) => plain(one) === asked || (asked.length > 2 && (plain(one).includes(asked) || asked.includes(plain(one)))))
  if (like.length) return `: do you mean ${like.slice(0, 5).join(', ')}?`
  return names.length ? `: there are ${names.slice(0, 30).join(', ')}${names.length > 30 ? ` and ${names.length - 30} more` : ''}` : ': the scene is empty'
}

// update gives the object of a name to change, which answers with the new one, or with null to take it out.
export function update(scene, name, change) {
  let done = false
  const go = (list) => {
    let out = list
    for (let i = 0; i < list.length && !done; i++) {
      let next = list[i]
      if (next.name === name) {
        next = change(next)
        done = true
      } else if (next.children) {
        const children = go(next.children)
        if (children !== next.children) next = { ...next, children }
      }
      if (next === list[i]) continue
      out = next ? list.with(i, next) : list.toSpliced(i, 1)
    }
    return out
  }
  const objects = go(scene.objects)
  if (!done) need(scene, name)
  return objects === scene.objects ? scene : { ...scene, objects }
}

// ordered has the fields of an object in the order in which they are written.
const ORDER = ['name', 'about', 'shape', 'light', 'camera', 'join', 'bone']
const AFTER = ['origin', 'modifiers', 'forms', 'skin', 'paint', 'position', 'rotation', 'scale', 'mirror', 'repeat', 'look', 'material', 'high', 'looksOf', 'budget', 'baked', 'hidden', 'locked']
export function ordered(object) {
  const own = Object.keys(fieldsOf(object))
  const out = {}
  for (const key of [...ORDER, ...own, ...AFTER, ...Object.keys(object).filter((one) => one !== 'children'), 'children']) if (object[key] !== undefined && !(key in out)) out[key] = object[key]
  return out
}

// change sets fields of an object: a value for each, or null for what it is when nothing is said. A material may be a
// name, a colour or a look: see made.
export function change(scene, name, fields) {
  const { object } = need(scene, name)
  const { material, name: to, children, ...rest } = fields
  if (children !== undefined) throw new Cannot(`${name}'s children are objects of their own: add, change or move those`)
  const merged = { ...object, ...rest }
  for (const [key, value] of Object.entries(rest)) if (value === null) delete merged[key]
  // Another shape has other fields: those it knows stay, and those only the old one knew go.
  if (rest.shape && rest.shape !== object.shape) for (const key of Object.keys(object)) if (!(key in rest) && !knownFields(merged).includes(key) && knownFields(object).includes(key)) delete merged[key]
  const wrong = []
  const read = readObject({ ...merged, material: undefined, children: undefined }, { used: new Set(), say: () => (field, message) => wrong.push(field in rest ? message : ''), strict: true })
  if (wrong.some(Boolean)) throw new Cannot(`${name}: ${wrong.filter(Boolean).join('; ')}`)
  // A change may ask for a material that the scene does not have yet, as an object may.
  const { scene: dressed, object: worn } = adopted(scene, read)
  let out = dressed
  const next = ordered({ ...worn, name, ...(object.material ? { material: object.material } : {}), ...(object.children ? { children: object.children } : {}) })
  if (!holds(next) && !object.children?.length) delete next.children
  if (!alike(next, object)) out = along(update(out, name, () => next), object, next)
  if (material !== undefined) out = paint(out, [name], material, { only: true })
  if (to !== undefined && to !== name) out = rename(out, name, to)
  return out
}

// adopted has the scene know all materials that lie within an object, by the names that the object says from then on.
export function adopted(scene, object) {
  let out = scene
  const next = named(object, (what, one) => {
    if (what !== 'material') return one
    const has = made(out, one, one)
    out = has.scene
    return has.name
  })
  return { scene: out, object: next }
}

// along takes the movement of an object with it when it is put elsewhere: its keys are as far from where it stands now
// as they were from where it stood.
function along(scene, was, now) {
  const { name } = was
  const at = (object, field) => object[field] ?? PLACE[field].of
  const moves = Object.keys(TRACKS).filter((field) => !alike(at(was, field), at(now, field)))
  if (!moves.some((field) => Object.values(scene.clips).some((clip) => clip.tracks[name]?.[field]))) return scene
  const by = {
    position: (value) => rounded(value.map((n, k) => n + at(now, 'position')[k] - at(was, 'position')[k]), 5),
    rotation: (value) => rounded(value.map((n, k) => n + at(now, 'rotation')[k] - at(was, 'rotation')[k]), 3),
    scale: (value) => rounded(value.map((n, k) => (n * at(now, 'scale')[k]) / at(was, 'scale')[k]), 5),
  }
  const clips = Object.entries(scene.clips).map(([key, clip]) => {
    const own = clip.tracks[name]
    if (!own || !moves.some((field) => own[field])) return [key, clip]
    const tracks = Object.fromEntries(Object.entries(own).map(([field, keys]) => [field, moves.includes(field) ? keys.map(([time, value, ...rest]) => [time, by[field](value), ...rest]) : keys]))
    return [key, { ...clip, tracks: { ...clip.tracks, [name]: tracks } }]
  })
  return { ...scene, clips: Object.fromEntries(clips) }
}

// resized is an object as large as it is times three factors, along its own sides. A shape takes them in its own numbers
// where it can, so that a round edge stays as round as it was; all else is scaled. It gives the fields that change.
export function resized(object, [x, y, z]) {
  const even = Math.abs(x - y) < 1e-6 && Math.abs(y - z) < 1e-6
  const round = Math.abs(x - z) < 1e-6
  const of = object.shape && object.shape !== 'file' && !object.modifiers ? filled(SHAPES[object.shape].fields, object) : null
  const own = {
    box: () => ({ size: [of.size[0] * x, of.size[1] * y, of.size[2] * z] }),
    plane: () => ({ size: [of.size[0] * x, of.size[1] * z] }),
    sphere: () => even && { radius: of.radius * x },
    icosphere: () => even && { radius: of.radius * x },
    capsule: () => round && { radius: of.radius * x, height: of.height * y },
    cylinder: () => round && { radius: of.radius * x, height: of.height * y, ...(of.top === null ? {} : { top: of.top * x }) },
    torus: () => even && { radius: of.radius * x, tube: of.tube * x },
    lathe: () => round && { profile: of.profile.map(([out, up]) => [out * x, up * y]) },
    text: () => Math.abs(x - y) < 1e-6 && { size: of.size * x, depth: of.depth * z, bevel: of.bevel * Math.min(x, z) },
    extrude: () => Array.isArray(of.path) && { path: of.path.map(([a, b]) => [a * x, b * y]), depth: of.depth * z },
    part: () => ({ size: rounded(sizeOf(PARTS[of.part], of.size).map((n, k) => n * [x, y, z][k]), 5) }),
    sweep: () => even && { points: of.points.map((p) => mul(p, x)), size: rounded(sectionOf(of).map((n) => n * x), 5), ...(of.wall === null ? {} : { wall: of.wall * x }), bend: of.bend * x, bevel: of.bevel * x },
    loft: () => even && { sections: of.sections.map((one) => ({ ...one, at: rounded(mul(one.at, x), 5), size: rounded([one.size].flat().map((n) => n * x), 5) })) },
    tube: () => even && { points: of.points.map((p) => mul(p, x)), radius: Array.isArray(of.radius) ? of.radius.map((r) => r * x) : of.radius * x },
  }[of && object.shape]?.()
  return own || { scale: (object.scale ?? [1, 1, 1]).map((n, k) => n * [x, y, z][k]) }
}

// ---- in, out and elsewhere -----------------------------------------------------------------------------------

// insert puts objects, already read, in a group or beside another: { into, at } or { before } or { after }.
export function insert(scene, objects, { into = null, at, before, after } = {}) {
  let count = objects.length
  walk(scene, () => void count++)
  if (count > MOST.objects) throw new Cannot(`a model has ${MOST.objects} objects at most`)
  if (before || after) {
    const { path } = need(scene, before ?? after)
    const parent = path[path.length - 1]
    const list = parent ? parent.children : scene.objects
    const place = list.findIndex((one) => one.name === (before ?? after)) + (after ? 1 : 0)
    return insert(scene, objects, { into: parent?.name ?? null, at: place })
  }
  const put = (list) => list.toSpliced(at ?? list.length, 0, ...objects)
  if (!into) return { ...scene, objects: put(scene.objects) }
  const { object } = need(scene, into)
  if (kindOf(object) === 'light' || kindOf(object) === 'camera') throw new Cannot(`${into} is ${whatIs(object)}: nothing can lie in it`)
  return update(scene, into, (one) => ordered({ ...one, children: put(one.children ?? []) }))
}

export function remove(scene, names) {
  let out = scene
  for (const name of names) {
    const { object } = need(scene, name)
    if (!find(out, name)) continue // it went with its group
    const gone = new Set()
    walk({ objects: [object] }, (one) => void gone.add(one.name))
    out = unpaired(forget(update(out, name, () => null), gone), gone)
  }
  return out
}

// unpaired has no light body say that it is the light version of an object that is gone. What was baked of it stays on it.
export function unpaired(scene, gone) {
  let out = scene
  walk(scene, ({ name, looksOf, baked }) => {
    if (!looksOf?.some((one) => gone.has(one))) return
    const left = looksOf.map((one, i) => [one, baked?.of?.[i]]).filter(([one]) => !gone.has(one))
    out = update(out, name, ({ looksOf: _, baked: __, ...rest }) => ordered({ ...rest, ...(left.length ? { looksOf: left.map(([one]) => one), ...(baked ? { baked: { ...baked, ...(baked.of ? { of: left.map(([, sign]) => sign) } : {}) } } : {}) } : {}) }))
  })
  return out
}

// forget takes what objects that are gone did out of the clips.
function forget(scene, gone) {
  const clips = Object.fromEntries(
    Object.entries(scene.clips).map(([name, clip]) => {
      if (!Object.keys(clip.tracks).some((one) => gone.has(one))) return [name, clip]
      return [name, { ...clip, tracks: Object.fromEntries(Object.entries(clip.tracks).filter(([one]) => !gone.has(one))) }]
    }),
  )
  return Object.keys(clips).some((name) => clips[name] !== scene.clips[name]) ? { ...scene, clips } : scene
}

export function rename(scene, name, wanted) {
  need(scene, name)
  const to = cleanName(wanted)
  if (!to) throw new Cannot('a name has at least one letter')
  if (to === name) return scene
  if (find(scene, to)) throw new Cannot(`there is another object called ${to}`)
  let out = update(scene, name, (one) => ({ ...one, name: to }))
  walk(scene, (one) => {
    const now = one.name === name ? to : one.name
    if (one.look === name) out = update(out, now, (o) => ({ ...o, look: to }))
    if (saidIn(one, 'object').has(name)) out = update(out, now, (o) => named(o, (what, other) => (what === 'object' && other === name ? to : other)))
  })
  out = withPlan(out, namedPlan(scene.plan, name, to))
  const clips = Object.entries(out.clips)
  if (!clips.some(([, clip]) => name in clip.tracks)) return out
  return { ...out, clips: Object.fromEntries(clips.map(([key, clip]) => [key, name in clip.tracks ? { ...clip, tracks: Object.fromEntries(Object.entries(clip.tracks).map(([one, tracks]) => [one === name ? to : one, tracks])) } : clip])) }
}

// outermost leaves out the names that lie in another of them, and has the rest in the order of the scene.
export function outermost(scene, names) {
  const all = new Set(names)
  const out = []
  walk(scene, (object) => {
    if (!all.has(object.name)) return true
    out.push(object.name)
    return false
  })
  return out
}

const isSame = (m) => m.every((n, i) => Math.abs(n - (i % 5 ? 0 : 1)) < 1e-9)

// seated is an object as it has to be in another group to stay where it is: `by` takes the old group's place to the
// new one's. Its movement goes along.
function seated(scene, object, by) {
  if (isSame(by)) return { object, scene }
  const place = (matrix) => seatOf(product(by, matrix))
  const next = ordered({ ...object, ...place(localOf(object)) })
  for (const key of Object.keys(PLACE)) if (alike(next[key], PLACE[key].of)) delete next[key]
  const turns = [0, 1, 2, 4, 5, 6, 8, 9, 10].some((i) => Math.abs(by[i] - (i % 5 ? 0 : 1)) > 1e-9)
  let out = scene
  for (const [clip, { tracks }] of Object.entries(scene.clips)) {
    const own = tracks[object.name]
    if (!own) continue
    const moves = Object.fromEntries(
      Object.entries(own).map(([field, keys]) => {
        if (field !== 'position' && !turns) return [field, keys]
        return [field, keys.map(([time, value, ...rest]) => [time, field === 'position' ? rounded(moved(by, value), 5) : place(localOf({ ...object, [field]: value }))[field], ...rest])]
      }),
    )
    out = { ...out, clips: { ...out.clips, [clip]: { ...out.clips[clip], tracks: { ...out.clips[clip].tracks, [object.name]: moves } } } }
  }
  return { object: next, scene: out }
}

// shift moves an object by a matrix of the scene, whatever group it lies in, and the way it moves with it.
export function shift(scene, name, by) {
  const { object, path } = need(scene, name)
  const at = placeOf(path)
  const back = inverse(at)
  if (!back) throw new Cannot(`${path[path.length - 1].name} has no size in one direction, so nothing in it can be moved`)
  const seat = seated(scene, object, product(product(back, by), at))
  return update(seat.scene, name, () => seat.object)
}

// madeOf are the names of the objects that one is made of, or that something in it is: what their changes name.
function madeOf(scene, name) {
  const out = new Set()
  walk({ objects: [find(scene, name).object] }, (one) => {
    for (const { name: other } of [...(one.modifiers ?? []), ...Object.values(one.forms ?? {}).flatMap(({ modifiers = [] }) => modifiers)].flatMap(namedBy)) out.add(other)
  })
  return out
}

// move takes objects to another group, or to another place in theirs, and leaves them where they stand in the scene.
export function move(scene, names, { into = null, at, before, after } = {}) {
  const list = outermost(scene, names)
  for (const name of names) need(scene, name)
  if (before || after) {
    const { path } = need(scene, before ?? after)
    into = path[path.length - 1]?.name ?? null
  }
  const target = into ? need(scene, into) : null
  for (const name of list) {
    if (into === name || target?.path.some((one) => one.name === name)) throw new Cannot(`${name} cannot lie in itself`)
    // Nor in what it is made of, which would be made of it then.
    const over = target && [...target.path, target.object].find((one) => madeOf(scene, name).has(one.name))
    if (over) throw new Cannot(`${name} is made of ${over.name}, so it cannot lie in it`)
  }
  const to = target ? product(placeOf(target.path), localOf(target.object)) : null
  const back = to ? inverse(to) : null
  if (to && !back) throw new Cannot(`${into} has no size in one direction, so nothing can be put in it`)
  let out = scene
  const going = []
  // A place in the list is counted with those that go still in it.
  let place = at
  if (place !== undefined) {
    const within = target ? (target.object.children ?? []) : scene.objects
    place -= within.slice(0, place).filter((one) => list.includes(one.name)).length
  }
  for (const name of list) {
    const { object, path } = need(scene, name)
    const from = placeOf(path)
    const by = path[path.length - 1]?.name === (into ?? undefined) || (!path.length && !into) ? null : back ? product(back, from) : from
    const seat = by ? seated(out, object, by) : { object, scene: out }
    out = update(seat.scene, name, () => null)
    going.push(seat.object)
  }
  // The one they go beside may be among those that go.
  if (before || after) {
    if (!list.includes(before ?? after)) return insert(out, going, { before, after })
    return insert(out, going, { into, at: 0 })
  }
  return insert(out, going, { into, at: place })
}

// ---- groups --------------------------------------------------------------------------------------------------

// group puts objects in a new group, where the last of them was. pivot is where its own middle is, in the scene.
export function group(scene, names, { name = 'Group', pivot = null, ...fields } = {}) {
  const list = outermost(scene, names)
  if (!list.length) throw new Cannot('there is nothing to group')
  for (const one of names) need(scene, one)
  const paths = list.map((one) => need(scene, one).path)
  // It lies in the innermost group that has them all.
  let shared = paths[0]
  for (const path of paths) shared = shared.filter((one, i) => path[i]?.name === one.name)
  const into = shared[shared.length - 1]?.name ?? null
  const within = into ? need(scene, into).object.children : scene.objects
  const last = list.findLast((one) => within.some((other) => other.name === one))
  const fresh = freshName(namesOf(scene), name)
  const at = last ? within.findIndex((one) => one.name === last) + 1 : within.length
  const back = inverse(placeOf(shared))
  const position = pivot && back ? rounded(moved(back, pivot), 5) : [0, 0, 0]
  const made = readObject({ ...fields, name: fresh, position, children: [] }, { used: new Set(), say: () => (_, message) => fail(message), strict: true })
  return { scene: move(insert(scene, [{ ...made, children: [] }], { into, at }), list, { into: fresh }), name: fresh }
}

const fail = (message) => {
  throw new Cannot(message)
}

// unite has a group be a join, or a join another one: fields are what is said of it. The material of a group is for what has none by
// itself, and that of a join for all of it, whatever its parts have: so where these have others, the group's goes to those without one,
// and the join leaves each part its own.
export function unite(scene, name, fields) {
  const { object } = need(scene, name)
  const { material } = object
  const isMixed = !object.join && fields.join === 'union' && !fields.material && material && ownLooks(object.children).some((one) => one !== material)
  return change(isMixed ? update(scene, name, ({ material: _, ...one }) => ordered({ ...one, children: lent(one.children, material) })) : scene, name, fields)
}

// ownLooks are the materials that some objects and what lies in them have by themselves, and lent are the objects with one for those
// without.
export const ownLooks = (objects) => [...new Set(objects.flatMap((one) => [one.material, ...ownLooks(one.children ?? [])]))].filter(Boolean)
const lent = (objects, material) =>
  objects.map((one) => {
    if (one.material || !isBodily(one)) return one
    return ownLooks(one.children ?? []).length ? { ...one, children: lent(one.children, material) } : ordered({ ...one, material })
  })

// ungroup takes a group away and leaves what was in it where it stands. What the group said of all of it each says by itself then, and
// what looked like the group looks like these.
export function ungroup(scene, name) {
  const { object, path } = need(scene, name)
  if (!object.children?.length) throw new Cannot(`${name} has nothing in it`)
  if (!holds(object)) throw new Cannot(`${name} is ${whatIs(object)}: only a group can be taken apart`)
  const names = object.children.map((one) => one.name)
  const { material, high, hidden } = object
  let out = scene
  for (const one of object.children) {
    const said = { ...(material && !one.material ? { material } : {}), ...(high && isBodily(one) ? { high } : {}), ...(hidden ? { hidden } : {}) }
    if (Object.keys(said).length) out = update(out, one.name, (o) => ordered({ ...o, ...said }))
  }
  const bodies = object.children.filter(isBodily).map((one) => one.name)
  walk(scene, ({ name: light, looksOf, baked }) => {
    if (!looksOf?.includes(name)) return
    const signs = new Map(looksOf.flatMap((one, i) => (one === name ? bodies : [one]).map((each) => [each, baked?.of?.[i]])))
    out = update(out, light, (one) => ordered({ ...one, looksOf: [...signs.keys()], ...(baked?.of ? { baked: { ...baked, of: [...signs.values()] } } : {}) }))
  })
  out = move(out, names, { into: path[path.length - 1]?.name ?? null, after: name })
  return { scene: remove(out, [name]), names }
}

// isBodily says whether an object is a body, or a group that has one in it.
const isBodily = (object) => ['shape', 'join', 'file'].includes(kindOf(object)) || Boolean(object.children?.some(isBodily))

// repivot moves the middle of a group, the place it turns about, and leaves what is in it where it stands. to is a
// place in the scene.
export function repivot(scene, name, to) {
  const { object, path } = need(scene, name)
  if (!object.children) throw new Cannot(`${name} is no group: its origin says what it turns about`)
  const back = inverse(product(placeOf(path), localOf(object)))
  if (!back) throw new Cannot(`${name} has no size in one direction`)
  const by = moved(back, to)
  const inParent = moved(localOf(object), by)
  let out = scene
  const children = object.children.map((child) => {
    const seat = seated(out, child, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -by[0], -by[1], -by[2], 1])
    out = seat.scene
    return seat.object
  })
  // Where the group goes, its keys go too.
  const own = object.position ?? [0, 0, 0]
  const off = inParent.map((n, k) => n - own[k])
  const clips = Object.fromEntries(
    Object.entries(out.clips).map(([key, clip]) => {
      const keys = clip.tracks[name]?.position
      return [key, keys ? { ...clip, tracks: { ...clip.tracks, [name]: { ...clip.tracks[name], position: keys.map(([time, value, ...rest]) => [time, rounded(value.map((n, k) => n + off[k]), 5), ...rest]) } } } : clip] // prettier-ignore
    }),
  )
  return update({ ...out, clips }, name, (one) => ordered({ ...one, position: rounded(inParent, 5), children }))
}

// renamed gives objects names that a scene does not have, and says which name became which.
export function renamed(scene, objects) {
  const used = namesOf(scene)
  const names = new Map()
  const go = (object) => {
    const name = freshName(used, object.name)
    used.add(name)
    names.set(object.name, name)
    return { ...object, name, ...(object.children ? { children: object.children.map(go) } : {}) }
  }
  const out = objects.map(go)
  const other = (what, one) => (what === 'object' ? (names.get(one) ?? one) : one)
  const looks = (object) => ({ ...named(object, other), ...(typeof object.look === 'string' && names.has(object.look) ? { look: names.get(object.look) } : {}), ...(object.children ? { children: object.children.map(looks) } : {}) })
  return { objects: out.map(looks), names }
}

// duplicate puts a copy of each object beside it, with the way it moves: { scene, names } of the new ones. Where one names
// another that is copied too, as a light body does its sculpt, its copy names the other's.
export function duplicate(scene, names) {
  const list = outermost(scene, names)
  const made = renamed(scene, list.map((name) => need(scene, name).object))
  const next = made.objects.reduce((out, object, i) => insert(out, [object], { after: list[i] }), scene)
  const clips = Object.fromEntries(
    Object.entries(next.clips).map(([key, clip]) => {
      const more = [...made.names].filter(([from]) => clip.tracks[from]).map(([from, to]) => [to, clip.tracks[from]])
      return [key, more.length ? { ...clip, tracks: { ...clip.tracks, ...Object.fromEntries(more) } } : clip]
    }),
  )
  return { scene: { ...next, clips }, names: made.objects.map(({ name }) => name) }
}

// separate makes the copies of an object objects of their own, in a group: { scene, name }.
export function separate(scene, name) {
  const { object } = need(scene, name)
  if (!object.repeat && !object.mirror) throw new Cannot(`${name} has no copies`)
  const own = localOf(object)
  const { repeat: _, mirror: __, ...plain } = object
  let out = scene
  const made = copiesOf(object).map(({ pre, post }, i) => {
    const fresh = i ? renamed(out, [plain]).objects[0] : plain
    if (i) out = insert(out, [fresh], { after: name })
    const next = ordered({ ...fresh, ...seatOf(product(product(pre, own), post)) })
    for (const key of Object.keys(PLACE)) if (alike(next[key], PLACE[key].of)) delete next[key]
    return next
  })
  for (const one of made.slice(1)) out = update(out, one.name, () => null)
  const names = new Set(made.map((one) => one.name))
  const fresh = freshName(new Set([...namesOf(out), ...names]), `${name}s`)
  return { scene: update(out, name, () => ({ name: fresh, children: made })), name: fresh }
}

// ---- materials -----------------------------------------------------------------------------------------------

// made is the material that is meant by a name in the scene, the name of a ready one, a colour, or a look with its
// fields: { scene, name }, with the material in the scene.
export function made(scene, value, wanted) {
  if (value === null) return { scene, name: null }
  if (typeof value === 'string') {
    const name = cleanName(value)
    const same = lookNamed(scene, name)
    if (same) return { scene, name: same }
    const ready = readyFor(name)
    if (ready) return { scene: scene.materials[ready.name] ? scene : withLook(scene, ready.name, ready.look), name: ready.name }
    let color
    try {
      color = colour(name)
    } catch {
      const cannot = new Cannot(`there is no material called ${name}: the scene has ${Object.keys(scene.materials).join(', ') || 'none'}; ready ones are ${Object.keys(READY).join(', ')}; a colour such as #d9a83a or ${colourNames.slice(1, 5).join(', ')} makes one too`)
      throw Object.assign(cannot, { lacks: name })
    }
    const known = Object.keys(scene.materials).find((one) => alike(scene.materials[one], { color }))
    if (known) return { scene, name: known }
    const label = colourNames.includes(name.toLowerCase()) ? name.toLowerCase() : color
    return { scene: withLook(scene, label, { color }), name: label }
  }
  if (typeof value !== 'object' || Array.isArray(value)) throw new Cannot('a material is a name, a colour, or a look such as { "color": "#d9a83a", "metalness": 1, "roughness": 0.3 }')
  const { name, base, ...look } = value
  const from = base ? (scene.materials[lookNamed(scene, base)] ?? readyFor(base)?.look ?? fail(`there is no material called ${base} to begin from${near(base, [...new Set([...Object.keys(scene.materials), ...Object.keys(READY)])])}`)) : {}
  const strange = Object.keys(look).filter((key) => !(key in MATERIAL))
  if (strange.length) throw new Cannot(hasNo('a material', strange, Object.keys(MATERIAL)))
  const read = { ...from, ...readLook(look, (_, message) => fail(message)) }
  const label = cleanName(name ?? '') || freshName(new Set(Object.keys(scene.materials)), wanted ? `${wanted} material` : 'Material')
  return { scene: withLook(scene, label, read), name: label }
}

// lookNamed is the material of a scene that a name means, also with other capitals, or undefined.
const lookNamed = ({ materials }, name) => (Object.hasOwn(materials, name) ? name : Object.keys(materials).find((one) => one.toLowerCase() === String(name).trim().toLowerCase()))

export const withLook = (scene, name, look) => ({ ...scene, materials: { ...scene.materials, [name]: look } })

// paint gives objects a material (see made), and a group all that lies in it: its parts have none of their own then. Of
// a join it is all of it anyway, and its parts keep theirs. With only it is just the field of the objects themselves.
export function paint(scene, names, value, { only = false } = {}) {
  const { scene: next, name } = made(scene, value, names[0])
  const bare = (object) => {
    const { material: _, children, ...rest } = object
    return ordered(children ? { ...rest, children: children.map(bare) } : rest)
  }
  let out = next
  for (const one of names) {
    out = update(out, one, (object) => {
      const { material, ...rest } = object
      const children = only || !name || object.join ? object.children : object.children?.map(bare)
      if ((material ?? null) === name && alike(children, object.children)) return object
      return ordered({ ...rest, ...(name ? { material: name } : {}), ...(children ? { children } : {}) })
    })
  }
  return out
}

// relook changes fields of a material: a value for each, null for what it is when nothing is said.
export function relook(scene, name, fields) {
  const look = scene.materials[name]
  if (!look) throw new Cannot(`there is no material called ${name}${near(name, Object.keys(scene.materials))}`)
  const strange = Object.keys(fields).filter((key) => !(key in MATERIAL))
  if (strange.length) throw new Cannot(hasNo('a material', strange, Object.keys(MATERIAL)))
  const next = { ...look, ...fields }
  for (const [key, value] of Object.entries(fields)) if (value === null) delete next[key]
  const read = readLook(next, (_, message) => fail(`${name}: ${message}`))
  return alike(read, look) ? scene : withLook(scene, name, read)
}

// relayered gives a material other layers (paint/stack.js), and has go along what speaks of them by their names: its
// parameters, and the masks that were painted on them for one object alone. names says which are called otherwise now, as
// { "Rust": "Rust 2" }; what belongs to a layer that is gone goes with it.
export function relayered(scene, name, layers, names = {}) {
  const { layers: _, ...look } = scene.materials[name] ?? fail(`there is no material called ${name}${near(name, Object.keys(scene.materials))}`)
  const next = followed(layers.length ? { ...look, layers } : look, names, MATERIAL)
  const there = new Set(rowsOf(layers).map(({ layer }) => layer.name))
  const own = (list, over) => {
    const out = list.map((object) => {
      const material = object.material ?? over
      const children = object.children && own(object.children, object.join ? null : material)
      let done = children && children !== object.children ? { ...object, children } : object
      if (material !== name || !object.paint) return done
      // The paint on one object may go by where a layer of its material is, when none of its own is called so.
      const mine = new Set(rowsOf(object.paint.layers ?? []).map(({ layer }) => layer.name))
      const after = object.paint.layers && relinked(object.paint.layers, Object.fromEntries(Object.entries(names).filter(([was]) => !mine.has(was))))
      if (after !== object.paint.layers) done = { ...done, paint: { ...object.paint, layers: after } }
      if (!object.paint.masks) return done
      const masks = object.paint.masks.map((one) => (Object.hasOwn(names, one.layer) ? { ...one, layer: names[one.layer] } : one)).filter(({ layer }) => there.has(layer))
      if (alike(masks, object.paint.masks)) return done
      const { masks: __, ...paint } = done.paint
      const { paint: ___, ...rest } = done
      done = masks.length || paint.layers ? ordered({ ...rest, paint: { ...paint, ...(masks.length ? { masks } : {}) } }) : rest
      return done
    })
    return out.some((object, i) => object !== list[i]) ? out : list
  }
  return withLook({ ...scene, objects: own(scene.objects, null) }, name, next)
}

export function renameLook(scene, name, wanted) {
  const to = cleanName(wanted)
  if (!to) throw new Cannot('a name has at least one letter')
  if (to === name) return scene
  if (!scene.materials[name]) throw new Cannot(`there is no material called ${name}`)
  if (scene.materials[to]) throw new Cannot(`there is another material called ${to}`)
  const materials = Object.fromEntries(Object.entries(scene.materials).map(([key, look]) => [key === name ? to : key, look]))
  return { ...withPlan(swapLook(scene, name, to), namedPlan(scene.plan, name, to)), materials }
}

// swapLook has every object of one material take another, or none.
export function swapLook(scene, name, to) {
  const go = (list) => {
    let same = true
    const out = list.map((object) => {
      let next = object
      if (object.material === name) {
        const { material: _, ...rest } = object
        next = to ? { ...object, material: to } : rest
      }
      next = named(next, (what, one) => (what === 'material' && one === name ? to : one))
      const children = object.children && go(object.children)
      if (children && children !== object.children) next = { ...next, children }
      same &&= next === object
      return next
    })
    return same ? list : out
  }
  const objects = go(scene.objects)
  return objects === scene.objects ? scene : { ...scene, objects }
}

export function removeLook(scene, name) {
  if (!scene.materials[name]) throw new Cannot(`there is no material called ${name}`)
  const { [name]: _, ...materials } = scene.materials
  return { ...swapLook(scene, name, null), materials }
}

// usersOf are the names of the objects that say a material.
export const usersOf = (scene, name) => namesWhere(scene, (object) => saidIn(object, 'material').has(name))

// unused are the materials that no object says.
export const unused = (scene) => Object.keys(scene.materials).filter((name) => !usersOf(scene, name).length)

// worded gives the scene another title or other words about it; an empty one takes it away. Both stand at the head of
// the file.
export function worded({ forge_model, title, about, ...rest }, words) {
  const now = { title, about, ...words }
  const [name, note] = [now.title, now.about].map((one) => one?.trim())
  return { forge_model, ...(name ? { title: name.slice(0, 200) } : {}), ...(note ? { about: note.slice(0, 2000) } : {}), ...rest }
}

// withPlan gives the scene another plan, or none. It stands at the head of the file too.
function withPlan(scene, plan) {
  if (plan === scene.plan) return scene
  const { forge_model, title, about, plan: _, ...rest } = scene
  return { forge_model, ...(title ? { title } : {}), ...(about ? { about } : {}), ...(plan ? { plan } : {}), ...rest }
}

// planned changes what the plan says (changedPlan in plan.js).
export function planned(scene, fields) {
  const strange = Object.keys(fields).filter((key) => !(key in PLAN))
  if (strange.length) throw new Cannot(hasNo('a plan', strange, Object.keys(PLAN)))
  const plan = changedPlan(scene.plan, fields, (_, message) => fail(message))
  return alike(plan ?? null, scene.plan ?? null) ? scene : withPlan(scene, plan)
}

export function changeWorld(scene, fields) {
  const strange = Object.keys(fields).filter((key) => !(key in WORLD))
  if (strange.length) throw new Cannot(hasNo('the world', strange, Object.keys(WORLD)))
  const next = { ...scene.world, ...fields }
  for (const [key, value] of Object.entries(fields)) if (value === null) delete next[key]
  const world = readAll(WORLD, next, (_, message) => fail(message))
  return alike(world, scene.world) ? scene : { ...scene, world }
}

// ---- clips ---------------------------------------------------------------------------------------------------

export const clipNamed = (scene, name) => scene.clips[name] ?? fail(`there is no clip called ${name}${near(name, Object.keys(scene.clips)).replace('the scene is empty', 'there is none')}`)

export const withClip = (scene, name, clip) => ({ ...scene, clips: { ...scene.clips, [name]: clip } })

export function addClip(scene, wanted, clip) {
  if (Object.keys(scene.clips).length >= MOST.clips) throw new Cannot(`a model has ${MOST.clips} clips at most`)
  const name = freshName(new Set(Object.keys(scene.clips)), wanted)
  return { scene: withClip(scene, name, readClip(clip, namesOf(scene), (_, message) => fail(message))), name }
}

export function renameClip(scene, name, wanted) {
  clipNamed(scene, name)
  const to = cleanName(wanted)
  if (!to) throw new Cannot('a name has at least one letter')
  if (to === name) return scene
  if (scene.clips[to]) throw new Cannot(`there is another clip called ${to}`)
  return { ...scene, clips: Object.fromEntries(Object.entries(scene.clips).map(([key, clip]) => [key === name ? to : key, clip])) }
}

export function removeClip(scene, name) {
  clipNamed(scene, name)
  const { [name]: _, ...clips } = scene.clips
  return { ...scene, clips }
}

// track sets the keys of one field of an object in a clip; none takes the track away. The clip grows to its last key.
export function track(scene, clip, object, field, keys) {
  const of = clipNamed(scene, clip)
  need(scene, object)
  if (!trackOf(field)) throw new Cannot(`only ${MOVES} can move, not ${field}`)
  let list
  try {
    list = readKeys(field, keys ?? [])
  } catch (error) {
    throw new Cannot(`${object}'s ${field}: ${error.message}`)
  }
  const { [field]: _, ...rest } = of.tracks[object] ?? {}
  const own = list.length ? Object.fromEntries(tracksIn({ ...rest, [field]: list }).map((key) => [key, key === field ? list : rest[key]])) : rest
  const { [object]: __, ...others } = of.tracks
  const tracks = Object.keys(own).length ? { ...of.tracks, [object]: own } : others
  const last = list.length ? list[list.length - 1][0] : 0
  return withClip(scene, clip, { ...of, length: Math.max(of.length, last), tracks })
}

// setKey puts one key: a value for a field at a time. An ease that is not said stays as it was.
export function setKey(scene, clip, object, field, time, value, ease) {
  const at = round(time, 3)
  const keys = clipNamed(scene, clip).tracks[object]?.[field] ?? []
  const was = keys.find(([t]) => Math.abs(t - at) < 0.0005)
  const next = ease ?? was?.[2]
  return track(scene, clip, object, field, [...keys.filter((key) => key !== was), next ? [at, value, next] : [at, value]])
}

// dropKeys takes away the keys that gone(key) says; moveKeys gives each key it is asked about another time.
export const dropKeys = (scene, clip, object, field, gone) => track(scene, clip, object, field, clipNamed(scene, clip).tracks[object]?.[field]?.filter((key) => !gone(key)) ?? [])

// setLength gives a clip another length; with `stretch` its keys are spread anew over it.
export function setLength(scene, name, length, stretch = false) {
  const clip = clipNamed(scene, name)
  if (!(length > 0) || length > 3600) throw new Cannot('a length is more than 0 seconds and at most an hour')
  const long = round(length, 3)
  const by = long / clip.length
  const keys = (list) => {
    if (stretch) return list.map(([time, ...rest]) => [round(time * by, 3), ...rest])
    return list.filter(([time]) => time <= long + 1e-9)
  }
  const tracks = Object.fromEntries(
    Object.entries(clip.tracks)
      .map(([object, fields]) => [object, Object.fromEntries(Object.entries(fields).map(([field, list]) => [field, keys(list)]).filter(([, list]) => list.length))])
      .filter(([, fields]) => Object.keys(fields).length),
  )
  return withClip(scene, name, { ...clip, length: long, tracks })
}
