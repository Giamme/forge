// build.js: from a scene to what is drawn, measured and written: the mesh of each object, once for all that are
// alike, and where each of them and each of its copies stands.
import { SHAPES, shaped } from './shapes.js'
import { CHANGES, namedBy, upTo } from './change.js'
import { closed, edges, finish, pack, unpack, weld } from './body.js'
import { Maker, isHeavy, readied, shiftOf } from './make.js'
import { LEVELS, TOO_MANY, anewOf, sizeIn } from './anew.js'
import { linear } from '../doc/looks.js'
import { saidIn } from '../doc/refs.js'
import { FILE, JOIN, REPEAT, countsIn, find, kindOf } from '../doc/scene.js'
import { filled } from '../doc/fields.js'
import { Bends, pointsAs } from '../rig/bend.js'
import { brought, fleshIn } from '../rig/bring.js'
import { skinOf } from '../rig/rest.js'
import { solved } from '../rig/solve.js'
import { NOTHING, SAME, STILL, add, boxAfter, boxCentre, boxJoin, boxOf, boxSize, isNothing, lookAt, matrixOf, moved, mul, product, round, turnOf, inverse } from './vec.js'

// ---- where things stand --------------------------------------------------------------------------------------

// localOf is an object's own matrix, at rest or as a pose has it.
export function localOf(object, pose) {
  const now = pose?.[object.name]
  return matrixOf(now?.position ?? object.position ?? [0, 0, 0], turnOf(now?.rotation ?? object.rotation ?? [0, 0, 0]), now?.scale ?? object.scale ?? [1, 1, 1])
}

const AXES = ['x', 'y', 'z']

// copiesOf are the copies of an object, itself first: each { pre, post }, matrices that go before its own and after it.
export function copiesOf(object) {
  let out = [{ pre: SAME, post: SAME }]
  for (const one of object.repeat ? [object.repeat].flat() : []) {
    const { count, offset, turn, grow, around, angle, places } = filled(REPEAT, one)
    if (places) {
      const seats = places.map((seat) => matrixOf(seat.slice(0, 3), turnOf([...seat.slice(3), 0, 0, 0].slice(0, 3)), [1, 1, 1]))
      out = seats.flatMap((seat) => out.map((copy) => ({ pre: copy.pre, post: product(seat, copy.post) })))
      continue
    }
    const whole = Math.abs(Math.abs(angle) - 360) < 1e-6 || Math.abs(angle) > 360
    const next = []
    for (let i = 0; i < count; i++) {
      const about = around ? AXES.map((axis) => (axis === around ? (angle * i) / (whole ? count : Math.max(count - 1, 1)) : 0)) : [0, 0, 0]
      const pre = matrixOf(mul(offset, i), turnOf(about), [1, 1, 1])
      const post = matrixOf([0, 0, 0], turnOf(mul(turn, i)), [grow ** i, grow ** i, grow ** i])
      for (const copy of out) next.push({ pre: product(pre, copy.pre), post: product(copy.post, post) })
    }
    out = next.sort((a, b) => (a.pre === SAME ? -1 : b.pre === SAME ? 1 : 0))
  }
  for (const axis of object.mirror ? [object.mirror].flat() : []) {
    const flip = matrixOf([0, 0, 0], [0, 0, 0, 1], AXES.map((one) => (one === axis ? -1 : 1))) // prettier-ignore
    out = [...out, ...out.map((copy) => ({ pre: product(flip, copy.pre), post: copy.post }))]
  }
  return out
}

// ---- meshes --------------------------------------------------------------------------------------------------

const KEPT = 400 // meshes kept for what comes back: an undo, a second object of the same form
const ROOM = 128 * 1024 * 1024 // bytes that they take at the most,
const WIDE = 360 * 1024 * 1024 // and while a large one is among them: one of a million faces takes a third of it
const LARGE = 100_000 // faces of such a one, of which what was made of its mesh goes when the object has another one
const MORE = 1.25 // times as many before it looks again what can go

export const shapeKey = (object) => JSON.stringify([object.shape, filled(SHAPES[object.shape].fields, object), object.modifiers ?? 0, object.origin ?? 0])

const sum = (list) => list.reduce((all, one) => all + (one?.byteLength ?? 0), 0)
const bytesOf = ({ mesh, packed, forms, skin }) => sum(skin ? [skin, ...(skin.more ?? [])].flatMap((one) => [one.joints, one.weights]) : []) + sum(['positions', 'normals', 'uvs', 'colours', 'index', 'from', 'faces'].map((key) => mesh[key])) + sum(packed ? [packed.points, packed.corners, packed.uvs] : []) + sum(Object.values(forms ?? {}).flatMap((one) => [one.positions, one.normals]))

// said are the changes of an object, each with all its fields.
export const saidOf = (changes = []) => changes.map((one) => ({ kind: one.kind, ...filled(CHANGES[one.kind].fields, one) }))

// isWorked says whether something is done to a body that make.js does.
const isWorked = (object) => (object.shape && object.shape !== 'file' ? isHeavy(object) : Boolean(object.modifiers || object.forms || object.skin))

const isLarge = ({ packed, mesh }) => (packed ? packed.starts.length : mesh.index.length / 3) >= LARGE

// lighter lets go of the lists that were made of a large body for whoever asked for them, which is done again when somebody does.
function lighter(made) {
  if (made.packed && isLarge(made)) for (const key of ['body', 'edged', 'seams']) delete made[key]
}

const NONE = { mesh: { positions: new Float32Array(), normals: new Float32Array(), uvs: new Float32Array(), index: new Uint32Array(), runs: [] }, box: NOTHING, open: false }

// Builder makes the meshes of a scene. Shapes are made at once; joins by `join(tree, scene)`, a promise of a mesh, files
// by `load(path, part)`, a promise of a mesh with its materials, and what takes long by `make(name, order)`, a promise of
// what make.js says; pictures (Heights in picture.js) has those that changes name. Until those are there an object has the
// mesh it had before, or none; changed() is called when one arrives.
export class Builder {
  constructor({ join, load, make, pictures = null, changed = () => {} } = {}) {
    this.known = new Map() // key -> what was made; that which was asked for last is at the end
    this.last = new Map() // an object's name -> what it had last, which shows while the next is made
    this.wanted = new Map() // the same -> the key of the next
    this.waiting = new Map() // key -> a promise of it
    this.read = new Map() // the key of what is read from a file -> which file
    this.turns = new Map() // a file that changed -> how often
    this.bytes = 0 // that all that is known takes
    this.most = { many: KEPT, bytes: ROOM }
    this.join = join
    this.load = load
    this.make = make ?? (async (_, order) => (await readied(order), (this.maker ??= new Maker()).make(order)))
    this.pictures = pictures
    this.changed = changed
  }

  // keep has something at hand for whoever asks for it next. name is the object that has it now, if any.
  keep(name, key, made) {
    if (name !== null) {
      const was = this.last.get(name)
      if (was && was !== made) lighter(was)
      this.last.set(name, made)
    }
    if (!this.known.delete(key)) this.bytes += bytesOf(made)
    this.known.set(key, made)
    if (this.known.size > this.most.many || this.bytes > this.most.bytes) this.tidy()
    return made
  }

  // tidy lets go of the oldest while there are too many, or they take too much room. What an object has now stays: a model
  // may have more parts than are kept else.
  tidy() {
    const now = new Set(this.last.values())
    const room = [...this.known.values()].some(isLarge) ? WIDE : ROOM
    for (const [key, made] of this.known) {
      if (this.known.size <= KEPT && this.bytes <= room) break
      if (!now.has(made)) this.drop(key)
    }
    this.most = { many: Math.max(KEPT, this.known.size * MORE), bytes: Math.max(room, this.bytes * MORE) }
  }

  drop(key) {
    const made = this.known.get(key)
    if (this.known.delete(key)) this.bytes -= bytesOf(made)
  }

  // of is what an object is made of: { mesh, box, open, error, late, note, lacks, key, waiting }; error says why it has no body, or has one without
  // that change of it which could not be made and those after it; late
  // that it took too long, note what of a file is left out, and lacks which pictures that are pressed into it are not there:
  // [{ file, why }]. What make.js made has more to it: { packed, forms, skin }. A group, a bone, a light and a camera have none.
  of(object, scene, slot = object.name) {
    const kind = kindOf(object)
    if (['shape', 'join', 'file'].includes(kind) && isWorked(object)) return this.worked(object, scene, slot)
    if (kind === 'shape') return this.shape(object)
    if (kind === 'join') return this.later(object, () => treeOf(object, this, scene), async ({ looks, error, ...tree }) => ({ ...(await this.join(tree, scene)), ...(looks ? { looks } : {}), ...(error ? { error } : {}) }), slot)
    if (kind === 'file') return this.later(object, () => ({ file: object.file, ...(this.turns.has(object.file) ? { turn: this.turns.get(object.file) } : {}), part: object.part ?? null, alone: !!object.alone, size: object.size ?? 0, origin: object.origin ?? 0, flesh: object.flesh }), () => this.file(object), slot)
    return null
  }

  // worked is an object to whose body more is done than a page has the time for, or whose body is no shape. First comes
  // what it is without that, then an order for all of it.
  worked(object, scene, slot) {
    const { modifiers, forms, skin: _, origin, ...plainly } = object
    const wait = () => ({ ...(this.last.get(slot) ?? NONE), waiting: true })
    let base
    let more = {}
    let open = false
    if (kindOf(object) === 'shape') {
      const fields = filled(SHAPES[object.shape].fields, object)
      if (SHAPES[object.shape].inside && fields.of) {
        const whose = this.whose(object, scene)
        if (whose.waiting) return wait()
        if (whose.error) return { ...NONE, key: `wrong ${object.name}`, error: whose.error }
        Object.assign(fields, whose)
      }
      base = { key: JSON.stringify([object.shape, fields]), shape: object.shape, fields }
    } else {
      const made = this.of({ ...plainly, flesh: fleshIn(object) }, scene, `${slot}\n`)
      if (made.waiting) return wait()
      if (made.error && !made.mesh.index.length) return this.keep(slot, made.key, made)
      base = { key: made.key, mesh: sent(made.mesh), flesh: made.flesh }
      more = { looks: made.looks, parts: made.parts, note: made.note, ...(made.error ? { error: made.error } : {}) }
      open = made.open
    }
    const changes = saidOf(modifiers)
    const others = {}
    const pictures = {}
    // Where it stands is told by the scene: what is made of it alone comes without its place (bodyAlone), and its cutters are where they were.
    const place = find(scene, object.anew ?? object.name)
    let skin
    try {
      skin = skinOf(object, scene)
      const own = place ? inverse(product(placeOf(place.path), localOf(place.object))) : SAME
      const all = [changes, ...Object.values(forms ?? {}).map((one) => saidOf(one.modifiers))].flat()
      for (const { name, own: alone, key } of namedIn(all)) {
        const found = find(scene, name)
        if (!found) throw new Error(`${object.name}: there is no object called ${name}`)
        if (place?.path.some((one) => one.name === name)) throw new Error(`${object.name} is made of ${name} and lies in it: move it out of there`)
        if (name === object.name || found.path.some((one) => one.name === object.name) || this.making?.has(name)) throw new Error(`${object.name}: ${name} is made of it, so it cannot be made by ${name}`)
        this.making = new Set([...(this.making ?? []), object.name])
        try {
          const parts = (alone ? bodyAlone(scene, this, found.object) : placed({ ...scene, objects: [found.object] }, this, null, () => true, scene)).filter(({ made }) => made)
          if (parts.some(({ made }) => made.waiting)) return wait()
          const wrong = parts.find(({ made }) => made.error && !made.mesh.index.length)
          if (wrong) throw new Error(wrong.made.error)
          const at = product(own ?? SAME, placeOf(found.path))
          const goes = all.filter((change) => change.kind === 'like' && change.over === name).map(({ form }) => form)
          others[key] = parts.map(({ made, matrix, material }) => (alone ? itself(made, matrix, goes) : { key: `${made.key}|${material ?? ''}`, mesh: sent(made.mesh), matrix: product(at, matrix), material }))
          const lighter = alone ? all.filter((change) => change.kind === 'lighter' && change.over === name && [null, 'parts'].includes(change.how)) : []
          if (lighter.length) {
            const anew = this.anew(scene, found.object, parts, Math.max(...lighter.map(({ triangles }) => triangles)))
            if (!anew) return wait()
            anew.forEach((level, i) => (others[`${name} anew ${i}`] = level))
          }
        } finally {
          this.making.delete(object.name)
        }
      }
      const lacks = []
      for (const file of saidIn(object, 'picture')) {
        const found = this.picture(file, object.name)
        if (!found) return wait()
        // Without a picture that is gone the body is what all else makes of it.
        pictures[file] = found.wrong ? { key: `gone ${found.wrong}`, wrong: found.wrong } : found
        if (found.wrong) lacks.push({ file, why: found.wrong })
      }
      if (lacks.length) more = { ...more, lacks }
    } catch (error) {
      return { ...NONE, key: `wrong ${object.name}`, error: error.message }
    }
    // What only has what its file has for it stays as it came, corner for corner.
    if (base.flesh && !changes.length && (!skin || skin.from) && Object.values(forms ?? {}).every((one) => one.from && !one.modifiers?.length)) {
      const key = JSON.stringify([base.key, origin ?? 0, skin?.bones ?? 0, forms ? Object.entries(forms).map(([name, { from }]) => [name, from]) : 0])
      const known = this.known.get(key)
      if (known) return this.keep(slot, key, known)
      try {
        const own = settled(base.mesh, origin)
        return this.keep(slot, key, { ...own, ...brought(base.flesh, { bones: skin?.bones, forms }, own.shift), ...more, open, key })
      } catch (error) {
        return this.keep(slot, key, { ...NONE, key, error: `${object.name}: ${error.message}` })
      }
    }
    const order = { ...base, brought: base.flesh && Object.fromEntries(Object.entries(forms ?? {}).filter(([, one]) => one.from).map(([name, { from }]) => [name, from])), origin, changes, others, pictures, skin, forms: forms && Object.fromEntries(Object.entries(forms).map(([name, one]) => [name, saidOf(one.modifiers)])) }
    const key = JSON.stringify([base.key, origin ?? 0, changes, order.forms ?? 0, order.brought ?? 0, skin, Object.entries(others).map(([name, parts]) => [name, parts.map((one) => [one.key, one.matrix.map((n) => Math.round(n * 1e6) / 1e6)])]), Object.entries(pictures).map(([file, one]) => [file, one.key])])
    return this.later(object, () => ({ key }), async () => {
      const { why, ...made } = await this.make(object.name, await this.whole(order))
      return { ...made, ...(why ? { error: `${object.name}: ${why}` } : {}), ...more }
    }, slot)
  }

  // whose says of what lies in a person, such as its eyes, which person that is, and where it stands from here: { person, at }.
  whose(object, scene) {
    const { inside } = SHAPES[object.shape]
    const found = find(scene, object.of)
    if (!found) return { error: `${object.name}: there is no object called ${object.of}` }
    if (found.object.shape !== inside) return { error: `${object.name}: ${object.of} is no ${inside}: ${object.shape} lie in an object whose shape is ${inside}` }
    const made = this.of(found.object, scene)
    if (made.waiting) return { waiting: true }
    const place = find(scene, object.anew ?? object.name)
    const own = place ? inverse(product(placeOf(place.path), localOf(place.object))) : SAME
    const at = product(product(own, product(placeOf(found.path), localOf(found.object))), matrixOf(made.shift ?? [0, 0, 0], STILL, [1, 1, 1]))
    return { person: filled(SHAPES[inside].fields, found.object), at: at.map((n) => round(n, 7)) }
  }

  // anew is what an object is made of once it is built anew with few faces (anew.js), for each level the bodies as a change gets them that
  // names it by itself; whole says of those that are in it as they are, and on which of parts one lies on by its places on a picture. There are none where nothing of it can be built anew, and null
  // while some are still being made. parts are those of the finished one, and triangles how many the light version may have: the plainest level
  // is built first, and none that is finer than one which has far too many.
  anew(scene, object, parts, triangles) {
    const box = boxAround(parts)
    if (isNothing(box)) return []
    const long = Math.max(...boxSize(box))
    const sizeOf = (one) => sizeIn(this.of(one, scene))
    const out = []
    for (let level = LEVELS.length - 1; level >= 0; level--) {
      const asIs = new Set()
      for (let round = 0; ; round++) {
        const own = bodyAlone(scene, this, anewOf(object, { level, sizeOf, long, asIs })).filter(({ made }) => made)
        if (own.some(({ made }) => made.waiting)) return null
        // What cannot be made with fewer faces, as a cut that goes by an edge which is not there, is in it as it is.
        const wrong = own.filter(({ object: one, made }) => made.error && one.anew)
        if (wrong.length && round < 3) {
          for (const { object: one } of wrong) asIs.add(one.anew)
          continue
        }
        if (!own.some(({ object: one }) => one.anew)) return []
        out.unshift(own.filter(({ made }) => made.mesh.index.length).map((one) => ({ ...packedIn(one), whole: !one.object.anew, ...(one.object.lies ? { on: parts.findIndex(({ object: its }) => its.name === one.object.anew) } : {}) })))
        if (own.reduce((sum, { object: one, made }) => sum + (one.anew ? made.mesh.index.length / 3 : 0), 0) > triangles * TOO_MANY) level = 0
        break
      }
    }
    return out
  }

  // whole has the dots of its pictures in an order, also of those that were let go since. The next one is read when the one before is there:
  // together they may be more than is kept.
  async whole(order) {
    const pictures = { ...order.pictures }
    for (const [file, one] of Object.entries(pictures)) if (!one.wrong && !one.data) pictures[file] = await this.pictures.bring(file)
    return { ...order, pictures }
  }

  // picture is what is known of one of the project, for a change of an object that names it: null while it is read, and { wrong } where
  // it cannot be.
  picture(file, name) {
    if (!this.pictures) throw new Error(`${file} cannot be read here`)
    const found = this.pictures.told(file)
    const key = `picture ${file}`
    if (!found && !this.waiting.has(key)) {
      this.waiting.set(key, this.pictures.bring(file).then(() => {
        this.waiting.delete(key)
        this.changed(name)
      }))
    }
    return found
  }

  shape(object) {
    const key = shapeKey(object)
    const known = this.known.get(key)
    if (known) return this.keep(object.name, key, known)
    try {
      const { body, why } = upTo(shaped(object.shape, filled(SHAPES[object.shape].fields, object)), saidOf(object.modifiers))
      return this.keep(object.name, key, { ...settled(finish(body), object.origin), body, open: !closed(body), key, ...(why ? { error: `${object.name}: ${why}` } : {}) })
    } catch (error) {
      return this.keep(object.name, key, { ...NONE, key, error: `${object.name}: ${error.message}` })
    }
  }

  // later has something made that takes a while, or has it at hand. slot is what it is kept under: the object's name.
  later(object, describe, work, slot = object.name) {
    let what
    try {
      what = describe()
    } catch (error) {
      if (error === WAITS) return { ...(this.last.get(slot) ?? NONE), waiting: true }
      return { ...NONE, key: `wrong ${object.name}`, error: error.message }
    }
    const key = typeof what.key === 'string' ? what.key : JSON.stringify(what)
    if (what.file) this.read.set(key, what.file)
    const known = this.known.get(key)
    if (known) return this.keep(slot, key, known)
    this.wanted.set(slot, key)
    if (!this.waiting.has(key)) {
      const promise = Promise.resolve()
        .then(() => work(what))
        .then(
          // What make.js made stands where it has to; a mesh alone does not yet.
          (made) => (made.mesh ? { ...made, key } : { ...settled(made, object.origin), open: made.open ?? false, looks: made.looks, parts: made.parts, note: made.note, ...(made.flesh ? { flesh: made.flesh } : {}), key }),
          (error) => (error?.name === 'AbortError' ? null : { ...NONE, key, error: error.message.startsWith(object.name) ? error.message : `${object.name}: ${error.message}`, ...(error.late ? { late: true } : {}) }),
        )
        .then((made) => {
          if (this.waiting.get(key) !== promise) return // a file changed meanwhile, and it is read anew
          this.waiting.delete(key)
          if (made) this.keep(this.wanted.get(slot) === key ? slot : null, key, made)
          this.changed(object.name)
        })
      this.waiting.set(key, promise)
    }
    return { ...(this.last.get(slot) ?? NONE), waiting: true }
  }

  async file(object) {
    if (!this.load) throw new Error('files cannot be read here')
    if (!object.file) throw new Error('it names no file')
    const mesh = await this.load(object.file, object.part ?? null, !!object.alone, object.flesh)
    const { size } = filled(FILE, object)
    if (!size) return mesh
    const box = boxOf(mesh.positions)
    const k = size / (Math.max(...boxSize(box)) || 1)
    return { ...mesh, positions: mesh.positions.map((n) => n * k), ...(mesh.flesh ? { flesh: sized(mesh.flesh, k) } : {}) }
  }

  // forget lets go of what was read from files, or could not be, and of what is just being read. files are those that changed, and
  // what is made out of one of them is made anew from then on as well: it goes by another key. Without files it is all of them.
  forget(files = null) {
    for (const file of files ?? []) this.turns.set(file, (this.turns.get(file) ?? 0) + 1)
    for (const [key, file] of [...this.read]) {
      if (files && !files.includes(file)) continue
      this.drop(key)
      this.waiting.delete(key)
      this.read.delete(key)
    }
  }

  // begin is for another model: what the one before had need not stay, and an object of the same name is another one.
  begin() {
    this.last.clear()
    this.wanted.clear()
    this.forget()
  }

  // again lets go of bodies that took too long, but for those that an object has now: whoever asks for such a one once more has it tried once
  // more, since the computer may only have been busy.
  again() {
    const now = new Set(this.last.values())
    for (const [key, made] of this.known) if (made.late && !now.has(made)) this.drop(key)
  }

  // ready waits until nothing is being made for a scene, also what is made of what was made.
  async ready(scene) {
    // What a shape is made from is needed here too, for where its places are.
    await Promise.all([...allOf(scene)].map((object) => readied(object)).filter(Boolean))
    for (let i = 0; i < 40; i++) {
      for (const object of allOf(scene)) this.of(object, scene)
      if (!this.waiting.size) return
      await Promise.all(this.waiting.values())
    }
  }
}

// sized is what bends a body that was made so much larger.
const sized = ({ skin, forms }, k) => ({
  ...(skin ? { skin: { ...skin, binds: skin.binds.map((one) => product(one, matrixOf([0, 0, 0], [0, 0, 0, 1], [1 / k, 1 / k, 1 / k]))) } } : {}),
  ...(forms ? { forms: Object.fromEntries(Object.entries(forms).map(([name, one]) => [name, { ...one, positions: one.positions.map((n) => n * k) }])) } : {}),
})

function* allOf(scene) {
  const stack = scene.objects.slice().reverse()
  while (stack.length) {
    const object = stack.pop()
    yield object
    if (object.children && !object.join) stack.push(...object.children.slice().reverse())
  }
}

// settled moves a mesh so that its origin is where the object says, and has its box.
export function settled(mesh, origin) {
  const box = boxOf(mesh.positions)
  if (!origin || isNothing(box)) return { mesh, box, shift: [0, 0, 0] }
  const by = shiftOf(box, origin)
  const positions = mesh.positions.slice()
  for (let i = 0; i < positions.length; i++) positions[i] += by[i % 3]
  return { mesh: { ...mesh, positions }, box: { min: add(box.min, by), max: add(box.max, by) }, shift: by }
}

// bodyIn is the body that a mesh was made of, with the faces it had before they were cut in three-cornered ones: a hand and
// an AI work on those. It stands where it was made: shift brings it to where the mesh is. That of a body that is bent has
// the same faces, with their points where they are now.
export const bodyIn = (made) => (made.body ??= made.bent ? { ...bodyIn(made.bent), points: pointsAs(made, bodyIn(made.bent)) } : made.packed ? unpack(made.packed) : weld({ ...made.mesh, positions: made.shift?.some((n) => n) ? made.mesh.positions.map((n, i) => n - made.shift[i % 3]) : made.mesh.positions }))

// linesOf are the lines where an object's surface has edges, for the line view and the outline.
export function linesFor(made) {
  if (!made.lines) {
    const lines = edges(bodyIn(made), 30)
    made.lines = made.shift?.some((n) => n) ? lines.map((n, i) => n + made.shift[i % 3]) : lines
  }
  return made.lines
}

// namedIn are the objects that changes name, each once (namedBy in change.js).
const namedIn = (changes) => [...new Map(changes.flatMap(namedBy).filter(({ name }) => name).map((one) => [one.key, one])).values()]

// bodyAlone lists the bodies of an object as placed does, but as it is by itself: at rest in its own place, there once, and with what
// counts for its form (countsIn in doc/scene.js).
export function bodyAlone(scene, builder, { position: _, rotation: __, scale: ___, mirror: ____, repeat: _____, look: ______, hidden: _______, ...object }) {
  return placed({ ...scene, objects: [object] }, builder, null, countsIn(object), scene)
}

// packedIn is one of those as a change gets it that names an object by itself: { key, packed, matrix }, without what its forms do to
// it at rest, as those are its own.
export function packedIn({ made: worn, matrix }) {
  const made = worn.bent ?? worn
  return { key: made.key, packed: made.packed ?? pack(bodyIn(made)), matrix: product(matrix, matrixOf(made.shift ?? [0, 0, 0], STILL, [1, 1, 1])) }
}

// itself is the same for a body with which another one goes along: goes are the names of the forms with which it does.
function itself(worn, matrix, goes) {
  const { shift = [0, 0, 0], forms = {}, mesh } = worn.bent ?? worn
  const rest = goes.length ? { positions: mesh.positions, index: mesh.index, shift, names: Object.keys(forms), forms: Object.fromEntries(goes.filter((name) => forms[name]).map((name) => [name, forms[name].positions])) } : undefined
  return { ...packedIn({ made: worn, matrix }), ...(rest ? { rest } : {}) }
}

// sent is a mesh as another thread takes it: without the materials and all else that a file brought with it, but with what
// its faces and points say (weld).
const sent = ({ positions, normals, uvs, index, runs, colours, marks, tags, quads, crease }) => ({ positions, normals, uvs, index, runs, ...Object.fromEntries(Object.entries({ colours, marks, tags, quads, crease }).filter(([, one]) => one !== undefined && one !== null)) })

const WAITS = new Error('a part of it is not there yet')

// ---- joins ---------------------------------------------------------------------------------------------------

// treeOf is a join as join.js takes it, with the mesh of each part. Its key says all that makes a difference. A part may be a
// shape, a file, or a join to which something is done after: what counts is that it is closed (join.js says so when it is
// not). looks are the materials that files bring, by names that nothing else in the join has.
function treeOf(object, builder, scene) {
  const key = []
  const looks = {}
  let error
  const go = (one, over, body) => {
    const kind = kindOf(one)
    if (kind === 'light' || kind === 'camera') throw new Error(`${one.name} is ${kind === 'light' ? 'a light' : 'a camera'}: it cannot be joined, so it goes outside ${object.name}`)
    const material = one.material ?? over
    const own = localOf(one)
    const places = one === object ? [SAME] : copiesOf(one).map(({ pre, post }) => product(product(pre, own), post))
    let made
    if (kind === 'shape' || kind === 'file' || (kind === 'join' && one !== object && isWorked(one))) {
      const built = builder.of(one, scene)
      if (built.waiting) throw WAITS
      if (built.error && !built.mesh.index.length) throw new Error(built.error)
      error ??= built.error // it is joined as far as it came
      const mesh = built.looks ? wornBy(one, built, looks, scene) : sent(built.mesh)
      const kept = { name: one.name, mesh, material, shape: { kind: one.shape ?? 'join', fields: SHAPES[one.shape] ? filled(SHAPES[one.shape].fields, one) : {} }, changed: Boolean(one.modifiers) }
      key.push(built.key, material ?? '')
      made = built.shift.some((n) => n) ? [{ ...kept, shift: built.shift }] : [kept]
    } else {
      const { join = 'union', blend, detail } = filled(JOIN, one)
      const parts = (one.children ?? []).filter((child) => !child.hidden)
      key.push(join ?? 'union', blend, detail, one.origin ?? '', one.material ?? '', '(')
      // What is cut away lends its own material to the cut only when it says one.
      let main = null
      const children = parts.flatMap((child, i) => {
        const cutter = join === 'subtract' && i > 0
        const list = go(child, cutter ? (body ?? main ?? material) : material, cutter ? (body ?? main ?? material) : body)
        if (i === 0) main = child.material ?? material ?? null
        return list
      })
      key.push(')')
      if (!children.length) throw new Error(`${one.name} has nothing in it to join`)
      made = [{ name: one.name, join: join ?? 'union', blend, detail, material: one.material ?? null, children }]
    }
    key.push(...places.flat().map((n) => Math.round(n * 1e6) / 1e6))
    // One that is there more than once is so many parts, side by side; a part with its origin moved has its form there.
    return places.flatMap((matrix) => made.map((part) => ({ ...part, matrix: part.shift ? product(matrix, matrixOf(part.shift, [0, 0, 0, 1], [1, 1, 1])) : matrix, mesh: part.shift ? unshifted(part) : part.mesh })))
  }
  const [tree] = go(object, object.material ?? null, null)
  const colours = materialsIn(tree)
  return { ...(Object.keys(looks).length ? { looks } : {}), key: key.join('|') + JSON.stringify(object.blend ? colours.map((name) => scene?.materials[name]?.color ?? 0) : 0) + JSON.stringify(object.origin ?? 0), ...(error ? { error } : {}), ...tree, matrix: null }
}

// wornBy is the mesh of a part whose file brought materials: each run says one by a name of its own in the join, or none where
// the part has a material of the scene.
function wornBy(object, { mesh, looks: own }, looks, scene) {
  const names = new Map()
  const nameOf = (name) => {
    if (!own[name]) return name
    if (object.material) return null
    if (!names.has(name)) {
      let wanted = name
      for (let i = 1; (looks[wanted] && looks[wanted] !== own[name]) || scene.materials[wanted]; i++) wanted = i > 1 ? `${object.name} ${name} ${i}` : `${object.name} ${name}`
      looks[wanted] = own[name]
      names.set(name, wanted)
    }
    return names.get(name)
  }
  return { ...sent(mesh), runs: mesh.runs.map((run) => ({ ...run, material: nameOf(run.material) })) }
}

// The distances of a soft join are about a shape's own middle: its mesh goes back there, and its matrix brings it.
const back = new WeakMap() // places -> where they go back to
function unshifted({ mesh, shift }) {
  const { positions } = mesh
  if (!back.has(positions)) back.set(positions, positions.map((n, i) => n - shift[i % 3]))
  return { ...mesh, positions: back.get(positions) }
}

export const materialsIn = (node) => [...new Set(node.children ? node.children.flatMap(materialsIn) : [node.material])].filter(Boolean)

export const colourIn = (scene) => (name) => linear(scene?.materials[name]?.color ?? '#c9ccd0')

// ---- all of a scene ------------------------------------------------------------------------------------------

// placed lists what a scene shows, copies and all, at rest or in a pose: { object, matrix, made, material, copy }. What
// bones and forms do to a body is in what was made of it.
// The parts of a join are not in it: they are in the join. seen(object) false leaves an object out with all in it. Where
// the scene is only a part of one, whole is that: a body may be made with another one, or bent by bones, that lie elsewhere
// in it.
export function placed(scene, builder, posed, seen = (object) => !object.hidden, whole = scene) {
  const out = []
  const pose = posed ?? solved(whole, null)
  const bends = new Bends(whole, pose)
  const go = (list, matrix, over) => {
    for (const object of list) {
      if (!seen(object)) continue
      const own = localOf(object, pose)
      copiesOf(object).forEach(({ pre, post }, copy) => {
        const at = product(product(product(matrix, pre), own), post)
        const material = object.material ?? over
        const made = builder.of(object, whole)
        out.push({ object, matrix: at, made: made && bends.worn(object, made, copy), material, copy })
        if (object.children && !object.join) go(object.children, at, material)
      })
    }
  }
  go(scene.objects, SAME, null)
  return aimed(scene, out)
}

// aimed turns what looks at something: a camera's front, a light's rays.
function aimed(scene, list) {
  if (!list.some(({ object }) => object.look && !object.bone)) return list
  return list.map((one) => {
    const { object, matrix } = one
    if (!object.look || object.bone) return one // a bone that looks has turned already
    const to = targetOf(object.look, list)
    if (!to) return one
    const from = [matrix[12], matrix[13], matrix[14]]
    const size = [0, 1, 2].map((k) => Math.hypot(matrix[k * 4], matrix[k * 4 + 1], matrix[k * 4 + 2]))
    return { ...one, matrix: matrixOf(from, turnToward(object, from, to), size) }
  })
}

// A camera looks along its -z and a light shines along its -y; all else turns its front, +z.
export function turnToward(object, from, to) {
  if (kindOf(object) !== 'light') return lookAt(from, to, !object.camera)
  const q = lookAt(from, to)
  const h = Math.SQRT1_2
  // From looking along -z to shining along -y: a quarter turn about x.
  return [q[0] * h + q[3] * h, q[1] * h + q[2] * h, q[2] * h - q[1] * h, q[3] * h - q[0] * h]
}

export function targetOf(look, list) {
  if (Array.isArray(look)) return look
  const box = boxAround(list.filter(({ object }) => object.name === look))
  if (!isNothing(box)) return boxCentre(box)
  const at = list.find(({ object }) => object.name === look)?.matrix
  return at ? [at[12], at[13], at[14]] : null
}

// boxAround is the box around some of what is placed, by the corners of their meshes.
export function boxAround(list) {
  let box = NOTHING
  for (const { matrix, made } of list) if (made && !isNothing(made.box)) box = boxJoin(box, tight(matrix, made))
  return box
}

// tight is the box of a mesh after a matrix: of its corners, not of its box, which grows when it is turned. How it reaches in the
// directions of one turn is kept, as the same is asked many times over while nothing but the place of it changes.
export function tight(matrix, { mesh, box }) {
  const upright = [1, 2, 4, 6, 8, 9].every((i) => Math.abs(matrix[i]) < 1e-9)
  if (upright) return boxAfter(matrix, box)
  const p = mesh.positions
  const turn = [0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => matrix[i]).join()
  let kept = TURNED.get(p)
  if (kept?.turn !== turn) {
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]
    for (let k = 0; k < 3; k++) {
      const [a, b, c] = [matrix[k], matrix[4 + k], matrix[8 + k]]
      for (let i = 0; i < p.length; i += 3) {
        const n = a * p[i] + b * p[i + 1] + c * p[i + 2]
        if (n < min[k]) min[k] = n
        if (n > max[k]) max[k] = n
      }
    }
    TURNED.set(p, (kept = { turn, min, max }))
  }
  const by = (list) => list.map((n, k) => n + matrix[12 + k])
  return { min: by(kept.min), max: by(kept.max) }
}
const TURNED = new WeakMap() // the places of a mesh -> how far they reach after the turn that was asked for last

// placeOf is the matrix of the group an object lies in, at rest or in a pose.
export const placeOf = (path, pose) => path.reduce((matrix, object) => product(matrix, localOf(object, pose)), SAME)

// into is a point of the scene in the place of a group.
export function into(matrix, point) {
  const back = inverse(matrix)
  return back ? moved(back, point) : point
}
