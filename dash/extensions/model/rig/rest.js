// rest.js: a skeleton: where its bones are, at rest and in a pose, and how a body that goes along with them sees them.
// A bone that bends something is there once: where one stands does not ask for copies.
import { filled } from '../doc/fields.js'
import { kindOf } from '../doc/scene.js'
import { copiesOf, localOf } from '../geo/build.js'
import { SAME, inverse, moved, product, rounded } from '../geo/vec.js'
import { SKIN } from './fields.js'

const known = new WeakMap() // a scene -> where each of its objects lies

// placesIn says of every object of a scene what it lies in: a map from its name to { object, up }.
export function placesIn(scene) {
  if (known.has(scene)) return known.get(scene)
  const out = new Map()
  const go = (list, up) => {
    for (const object of list) {
      out.set(object.name, { object, up })
      if (object.children) go(object.children, object.name)
    }
  }
  go(scene.objects, null)
  known.set(scene, out)
  return out
}

// Stand is where the objects of a scene stand in a pose, as matrices in the scene.
export class Stand {
  constructor(scene, pose = null) {
    this.places = placesIn(scene)
    this.pose = pose
    this.all = new Map()
  }

  // of is where an object stands, or null where there is none of that name.
  of(name) {
    if (name === null) return SAME
    let at = this.all.get(name)
    if (at) return at
    const place = this.places.get(name)
    if (!place) return null
    at = product(this.of(place.up), localOf(place.object, this.pose))
    this.all.set(name, at)
    return at
  }

  // over is where the group stands that an object lies in.
  over = (name) => this.of(this.places.get(name).up)
}

const rests = new WeakMap() // a scene -> its Stand at rest

export function restOf(scene) {
  if (!rests.has(scene)) rests.set(scene, new Stand(scene))
  return rests.get(scene)
}

// under lists the bones that some names stand for, each once: itself, and all bones that hang on it.
export function under(scene, names) {
  const places = placesIn(scene)
  const out = new Set()
  const go = (object) => {
    if (kindOf(object) === 'bone') out.add(object.name)
    if (!object.join) object.children?.forEach(go)
  }
  for (const name of names) {
    const place = places.get(name)
    if (!place) throw new Error(`there is no bone called ${name}`)
    const before = out.size
    go(place.object)
    if (out.size === before && !out.has(name)) throw new Error(`${name} is no bone and has none in it: a bone is a group with "bone": [x, y, z], the way to its tip`)
  }
  return [...out]
}

// bonesOf are the names of the bones that hold a body, in the order in which its weights know them.
export function bonesOf(object, scene) {
  const { bones, without, from } = object.skin
  const all = from === 'file' ? bones : under(scene, bones)
  const less = new Set(without ? under(scene, without) : [])
  const out = from === 'file' ? all : all.filter((name) => !less.has(name))
  if (!out.length) throw new Error('its skin has no bone left')
  const places = placesIn(scene)
  const own = above(places, object.name)
  for (const name of new Set(out)) {
    const at = places.get(name)
    if (!at) throw new Error(`there is no bone called ${name}`)
    // What stands in several places at once cannot say where the body goes.
    for (let one = at; one && !own.has(one.object.name); one = places.get(one.up)) {
      if (one.object.name === object.name) throw new Error(`${name} lies in the body that it is to bend`)
      if (one.object.mirror || one.object.repeat) throw new Error(`${one.object.name} is there more than once, and a bone that bends a body is there once: the tool rig makes its copies objects of their own, and so does the page`)
    }
  }
  return out
}

function above(places, name) {
  const out = new Set()
  for (let up = places.get(name)?.up; up; up = places.get(up).up) out.add(up)
  return out
}

// copyIn are the places of a body's own copies in the scene, the first of them itself.
export function copyIn(object, stand) {
  const [over, own] = [stand.over(object.name), localOf(object, stand.pose)]
  return copiesOf(object).map(({ pre, post }) => product(product(product(over, pre), own), post))
}

// skinOf is what make.js needs to know of an object's bones, told in the object's own place: { copies: [[{ name, from, to
// }], …], …its fields }, the bones as each copy of the body sees them, or null where it has no skin.
export function skinOf(object, scene) {
  if (!object.skin || !placesIn(scene).has(object.name)) return null
  const names = bonesOf(object, scene)
  const fields = filled(SKIN, object.skin)
  if (fields.from === 'file') return { from: 'file', bones: names }
  const has = new Set(names)
  for (const { bone } of [...(fields.strength ?? []), ...(fields.rigid ?? []), ...(fields.adjust ?? [])]) if (!has.has(bone)) throw new Error(`${bone} is none of the bones of its skin`)
  const stand = restOf(scene)
  const { places } = stand
  const copies = copyIn(object, stand).map((matrix) => {
    const back = inverse(matrix)
    if (!back) throw new Error('it is flat, so no bone can bend it')
    return names.map((name) => {
      const at = product(back, stand.of(name))
      return { name, from: rounded(at.slice(12, 15), 6), to: rounded(moved(at, places.get(name).object.bone ?? [0, 0, 0]), 6) }
    })
  })
  const { bones: _, without: __, from: ___, ...rest } = fields
  return { ...rest, copies }
}
