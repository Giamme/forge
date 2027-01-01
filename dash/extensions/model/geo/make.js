// make.js: a body with all that is done to it, made in a thread of its own (worker.js) where that takes long. It keeps
// what came of the last steps: one more stroke of a brush begins where the last one ended, and does not do all of them
// again.
import { CHANGES, namedBy, step } from './change.js'
import { body as bodyFrom, closed, finish, pack, weld } from './body.js'
import { SHAPES, shaped } from './shapes.js'
import { boxCentre, boxOf, boxSize, isNothing, add, matrixOf, mul, product, sub, times, STILL } from './vec.js'
import { SIDES } from './sides.js'
import { saidIn } from '../doc/refs.js'
import { fitted } from './picture.js'
import { Carried } from '../rig/bring.js'
import { weighed } from '../rig/weigh.js'

const MANY = 24 // bodies that are kept
const LAST = 3 // steps of one object whose bodies are
const LONG = 700 // ms that a step takes whose body is kept too, wherever it comes: what is done after it is soon done again
const ROOM = 240_000_000 // bytes that they have at the most, all together: a browser ends a page that takes too much
const PICTURES = 256 * 1024 * 1024 // bytes that the pictures have which are kept, with the reliefs of each

// isHeavy says whether an object's body is made beside the page.
export const isHeavy = (object) => Boolean(SHAPES[object.shape]?.heavy || object.forms || object.skin || object.modifiers?.some(({ kind }) => CHANGES[kind].heavy))

// readied is there once what the shape of an order is made from has been read, or null where that takes nothing.
export const readied = ({ shape }) => SHAPES[shape]?.needs?.() ?? null

// shiftOf is how far a body goes so that the point of its box that its origin names is where it stands.
export function shiftOf(box, origin) {
  if (!origin || isNothing(box)) return [0, 0, 0]
  const side = typeof origin === 'string' ? SIDES[origin] : origin
  return mul(add(boxCentre(box), times(side, mul(boxSize(box), 0.5))), -1)
}

// apart is a list of changes with those of many steps as so many changes.
const apart = (changes) => changes.flatMap((change) => CHANGES[change.kind].steps?.(change) ?? [change])

export class Maker {
  constructor() {
    this.kept = new Map() // what was done, as a text -> the body that came of it
    this.dear = new Set() // those of them that took long
    this.seen = new Map() // the key of a picture -> it
  }

  // make takes an order, and gives { mesh, box, shift, open, packed, forms, skin }:
  //   key       the base, as a text: another base has another one
  //   shape, fields, or mesh    what it is
  //   origin    see shiftOf. It goes by the body as it is before the first heavy change, so that a dent in its foot does
  //             not have it stand elsewhere.
  //   changes   each with all its fields
  //   forms     { name: changes }: what moves its points to another form
  //   others    { name: [{ mesh, matrix }] }: the bodies that changes name, in the object's place
  //   pictures  { file: picture } as picture.js reads them: those that changes name
  //   skin      see rig/rest.js
  //   flesh, brought    what a file has to bend it, and which of its forms are the forms of these names (rig/bring.js)
  // Where a change cannot be made it has { why } too, and is what it was before that one.
  // kit is Manifold's module, for changes that cut one body with another: context.kit.
  make(order, kit = null) {
    const { key, origin, changes, forms, skin } = order
    const list = apart(changes)
    const first = list.findIndex(({ kind }) => CHANGES[kind].heavy)
    const keys = [short(key)]
    for (const change of list) keys.push(short(`${keys.at(-1)}${JSON.stringify(change)}${this.otherKey(order, change)}`))
    // Where it stands is told by the body before the first heavy change.
    const upTo = first < 0 ? list.length : first
    const begun = this.until(order, list, keys, upTo)
    const early = begun.body
    let { why } = begun
    const shift = shiftOf(boxOf(early.points), origin)
    let at = list.length
    while (at > upTo && !this.kept.has(keys[at])) at--
    let body = why || at === upTo ? early : this.keep(keys[at], this.kept.get(keys[at]))
    const context = { kit, others: this.others(order, shift), pictures: this.pictures(order) }
    for (let i = at; i < list.length && !why; i++) {
      const from = performance.now()
      try {
        body = step(body, list[i], context)
      } catch (error) {
        // It is as it was before that change then, so that one sees what there is. What holds on to its points needs all of it.
        if (forms || skin || order.flesh) throw error
        why = error.message
        break
      }
      const isDear = performance.now() - from > LONG
      if (isDear) this.dear.add(keys[i + 1])
      if (isDear || i >= list.length - LAST) this.keep(keys[i + 1], body)
    }
    const mesh = finish(body)
    const out = { mesh, shift, open: !closed(body), packed: pack(body), ...(why ? { why } : {}) }
    if (forms) out.forms = Object.fromEntries(Object.entries(forms).map(([name, how]) => [name, this.form(body, mesh, name, apart(how), context)]))
    if (order.flesh) {
      const carried = new Carried(order.mesh, order.flesh, this.until(order, list, keys, 0).body, body, mesh)
      if (skin?.from) out.skin = carried.skin(skin.bones, shift)
      for (const [name, from] of Object.entries(order.brought)) out.forms[name] = carried.form(from, forms[name].length ? out.forms[name] : null)
    }
    if (skin && !skin.from) out.skin = this.skin(body, mesh, skin, shift)
    if (shift.some((n) => n)) mesh.positions = mesh.positions.map((n, i) => n + shift[i % 3])
    out.box = boxOf(mesh.positions)
    return out
  }

  // until is the body after so many of its changes, { body }, or with { why } as far as it came.
  until(order, list, keys, upTo) {
    let at = upTo
    while (at > 0 && !this.kept.has(keys[at])) at--
    let body = this.kept.get(keys[at]) ?? this.base(order)
    for (let i = at; i < upTo; i++) {
      try {
        body = step(body, list[i])
      } catch (error) {
        if (order.forms || order.skin || order.flesh) throw error
        return { body, why: error.message }
      }
    }
    return { body: this.keep(keys[upTo], body), why: null }
  }

  base({ shape, fields, mesh, crease }) {
    if (shape) return shaped(shape, fields)
    if (!mesh.index.length) return bodyFrom()
    return weld(mesh, crease)
  }

  // form is how far each corner of a mesh goes for another form of its body, and how its normal turns with it.
  form(body, mesh, name, changes, context) {
    const other = changes.reduce((of, change) => step(of, change, { ...context, form: true }), body)
    if (other.points.length !== body.points.length || other.faces.length !== body.faces.length) throw new Error(`the form ${name} makes another mesh of it: a form only moves its points`)
    const there = finish({ ...body, points: other.points }, null, body)
    return { positions: there.positions.map((n, i) => n - mesh.positions[i]), normals: there.normals.map((n, i) => n - mesh.normals[i]), told: other.told }
  }

  // skin is what the corners of a mesh hold on to: the first copy of its body, and under `more` each other one, which
  // stands elsewhere and so holds on to other bones.
  skin(body, mesh, { copies, ...said }, shift) {
    const [first, ...more] = copies.map((bones) => holding(mesh, weighed(body, { ...said, bones: bones.map((bone) => ({ ...bone, from: sub(bone.from, shift), to: sub(bone.to, shift) })) })))
    return more.length ? { ...first, more } : first
  }

  others({ others = {} }, shift) {
    const back = matrixOf(mul(shift, -1), STILL, [1, 1, 1])
    return Object.fromEntries(Object.entries(others).map(([name, parts]) => [name, parts.map((one) => ({ ...one, matrix: product(back, one.matrix) }))]))
  }

  // pictures are those of an order. One that was in an order before is that very one again: what was reckoned of it stays at hand.
  pictures({ pictures = {} }) {
    const out = Object.fromEntries(Object.entries(pictures).map(([file, one]) => {
      const own = this.seen.get(one.key) ?? one
      this.seen.delete(one.key)
      this.seen.set(one.key, own)
      return [file, own]
    }))
    fitted(this.seen, PICTURES, new Set(Object.values(out).map(({ key }) => key)))
    return out
  }

  otherKey({ others = {}, pictures = {} }, change) {
    const seen = [...saidIn({ modifiers: [change] }, 'picture')].map((file) => pictures[file]?.key).join()
    return seen + namedBy(change).filter(({ key }) => others[key]).map((one) => others[one.key].map(({ key, matrix }) => key + matrix.map((n) => Math.round(n * 1e6) / 1e6).join()).join()).join()
  }

  // keep has a body at hand for the next order. Where there are too many, or they take too much room, the oldest goes, and one
  // that took long to make only when no other is left.
  keep(key, body) {
    this.kept.delete(key)
    this.kept.set(key, body)
    for (const goes of [(old) => !this.dear.has(old), () => true]) {
      for (const [old, one] of this.kept) {
        if (this.kept.size <= 1 || (this.kept.size <= MANY && roomOf(this.kept.values()) <= ROOM)) return body
        if (one === body || !goes(old)) continue
        this.kept.delete(old)
        this.dear.delete(old)
      }
    }
    return body
  }
}

// roomOf is how many bytes some bodies take, about. What a stroke leaves has the faces of the one before it, and only other
// points: such lists count once.
function roomOf(bodies) {
  const seen = new Set()
  let sum = 0
  const add = (list, each) => {
    if (!list || seen.has(list)) return
    seen.add(list)
    sum += list.length * each
  }
  for (const { points, faces, uvs, looks, tags, colours, marks } of bodies) {
    add(points, 8)
    add(faces, 56)
    add(uvs, 104)
    add(looks, 4)
    add(tags, 36)
    add(colours, 8)
    for (const values of Object.values(marks ?? {})) add(values, 8)
  }
  return sum
}

// short is a long text as a few letters that no other text has, as far as anybody will ever see.
export function short(text) {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return `${(b >>> 0).toString(36)}.${(a >>> 0).toString(36)}.${text.length}`
}

// holding is what each corner of a mesh holds on to, from what the points of its body do.
function holding({ from }, held) {
  const joints = new Uint16Array(from.length * 4)
  const weights = new Float32Array(from.length * 4)
  from.forEach((p, i) => {
    for (let k = 0; k < 4; k++) {
      joints[i * 4 + k] = held.joints[p * 4 + k]
      weights[i * 4 + k] = held.weights[p * 4 + k]
    }
  })
  return { bones: held.bones, joints, weights }
}

// buffersOf are the arrays of what was made, to hand them to another thread without a copy.
export function buffersOf({ mesh, packed, forms, skin }) {
  const all = [mesh.positions, mesh.normals, mesh.uvs, mesh.index, mesh.from, mesh.faces, mesh.colours, packed.points, packed.starts, packed.corners, packed.uvs, ...[skin, ...(skin?.more ?? [])].flatMap((one) => [one?.joints, one?.weights]), ...Object.values(forms ?? {}).flatMap((one) => [one.positions, one.normals])]
  return [...new Set(all.filter(Boolean).map((one) => one.buffer))]
}
