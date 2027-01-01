// coats.js: the textures of a scene: those that layers make on a body (brush.js), the paint on one object, and pictures
// that have to be put together first. As a Builder has the mesh of an object at hand, Coats has the same mesh with its
// texture: whatever draws or writes a scene asks for that.
import { filled } from '../doc/fields.js'
import { MAPS, MATERIAL } from '../doc/looks.js'
import { saidIn } from '../doc/refs.js'
import { kindOf } from '../doc/scene.js'
import { Bench, dropped } from '../geo/bench.js'
import { bodyIn, placed } from '../geo/build.js'
import { pack } from '../geo/body.js'
import { determinant, inverse, moved } from '../geo/vec.js'
import { looksOf } from '../out/glb.js'
import { Brush } from './brush.js'
import { linked, needsOf, stacked } from './fields.js'
import { rowsIn } from './laying.js'
import { Live } from './live.js'
import { pngOf, readPicture } from './png.js'
import { masked, pathOf, rowsOf } from './stack.js'
import { Tree } from './tree.js'

const ROOM = 384 * 1024 * 1024 // bytes that textures take at the most which no object at hand has
const QUICK = 256 // pixels of the small one that shows first, and of the smallest there are
const FIRST = 1024 // pixels of the largest body's, where nobody says it
const HANDS = Math.max(2, Math.min(6, (globalThis.navigator?.hardwareConcurrency ?? 4) - 1)) // threads that paint at the same time
const SMALLS = 400 // small pictures of layers that are kept
const FULL = 24 // textures of that size, from which on each has a smaller one
const MANY = 100_000 // triangles of a body from which on its texture takes longer to make than most that is done to it

// Hand is one thread. A small texture, which shows until the whole one is there, goes before whole ones that have not begun:
// else a body looks as it did before for as long as those of others take. All else stays in the order in which it was asked for.
const isWhole = ({ order: { coats, square, peek, pad, size } }) => Boolean(coats || square) && !peek && !pad && size > QUICK
const isSmall = ({ order: { coats, peek, pad, size } }) => Boolean(coats) && !peek && !pad && size <= QUICK
const isLarge = (mesh) => mesh.index.length / 3 >= MANY
class Hand extends Bench {
  pads = new Set() // what somebody paints on there by hand
  large = null // the key of the large body whose ground it has, which takes much room

  ask(name, order, late) {
    const { key, mesh, pad, does } = order.order
    if (does === 'close') this.pads.delete(pad)
    else if (pad) this.pads.add(pad)
    if (mesh && isLarge(mesh)) this.large = key
    const work = super.ask(name, order, late)
    const all = [...this.orders]
    const next = all.findIndex(([, one], i) => i > 0 && isWhole(one.order))
    if (next > 0 && isSmall(order)) this.orders = new Map(all.toSpliced(-1).toSpliced(next, 0, all.at(-1)))
    return work
  }

  // leave gives up what is painted on a body that no object has any more, and lets go of its ground: with the thread, where nothing else
  // is done in it, as that gives the room back at once.
  leave(key) {
    const isOn = ({ order: { order } }) => order.key === key && !order.pad
    this.drop(isOn)
    const [[id, first] = []] = this.orders
    if (this.pads.size || (first && !isOn(first))) this.worker?.postMessage({ leave: key })
    else if (first) this.end(id, dropped())
    else if (this.large === key) this.end()
    if (this.large === key) this.large = null
  }

  end(id, why) {
    this.pads.clear()
    super.end(id, why)
  }
}

// Hands has textures made beside the page, several at once. start gives a worker that runs worker.js.
export class Hands {
  constructor(start) {
    this.held = new Map() // the key of a large body -> how many have it
    this.benches = Array.from({ length: Math.min(HANDS, Math.max(1, (globalThis.navigator?.hardwareConcurrency ?? 4) - 2)) }, () => new Hand(start))
  }

  // make has an order done. Of several of one name only the last counts. Those on one body go to the same thread, which has
  // its ground at hand; also what somebody paints on it by hand, which begins sooner by that.
  make = (name, order) => this.handOf(order.key).ask(name, { order }, 'its texture takes too long: give it a smaller size, or fewer layers')

  // hold is told the key of a large body that somebody has, and leave that they have it no more. Once nobody has it, what is still to be
  // painted on it is given up.
  hold = (key) => void this.held.set(key, (this.held.get(key) ?? 0) + 1)
  leave = (key) => {
    const left = (this.held.get(key) ?? 1) - 1
    if (left) return void this.held.set(key, left)
    this.held.delete(key)
    this.handOf(key).leave(key)
  }

  handOf(key) {
    let sum = 0
    for (const c of key) sum = (sum * 31 + c.charCodeAt(0)) >>> 0
    return this.benches[sum % this.benches.length]
  }

  dispose() {
    for (const bench of this.benches) bench.dispose()
  }
}

// Sheet is a picture of a texture: four bytes a spot, row by row from below. It has a name that no other has, and once it is
// packed the bytes of a file. textures are those that three.js has of it (view/pictures.js).
let last = 0
export class Sheet {
  constructor(what, size, data) {
    Object.assign(this, { name: `${what} ${++last}`, what, size, data, mime: 'image/png', bytes: null, textures: new Map() })
  }

  dispose() {
    for (const one of this.textures.values()) one.dispose()
    this.textures.clear()
  }

  toJSON() {
    return this.name
  }

  async pack() {
    this.bytes ??= await pngOf(this.data, this.size)
    return this
  }

  // patch has a part of it be another: at is [x, y, w, h] in spots from below. A texture on the graphics card takes only
  // that part anew.
  patch([x, y, w, h], part) {
    const { size, data, textures } = this
    const rows = Array.from({ length: h }, (_, i) => ((y + i) * size + x) * 4)
    rows.forEach((to, i) => data.set(part.subarray(i * w * 4, (i + 1) * w * 4), to))
    for (const texture of textures.values()) {
      if (texture.userData.sent) for (const to of rows) texture.addUpdateRange(to, w * 4)
      texture.needsUpdate = true
    }
    this.bytes = null
  }
}

export class Coats {
  // builder has the meshes, and from now on knows where their textures are; bytesOf(path) gives a file's bytes;
  // make(name, order) has brush.js make a texture, which is what hands (Hands) do; changed() is called when one arrives. With
  // quick a small one shows until a large one is there.
  constructor(builder, { bytesOf, hands = null, make = hands?.make, changed = () => {}, quick = false }) {
    this.builder = builder
    builder.coats = this
    this.bytesOf = bytesOf
    this.make = make ?? (async (_, order) => (this.brush ??= new Brush()).make(order))
    this.hands = hands
    this.large = new Map() // an object's name -> the key of its body, where that is a large one
    this.held = new Set() // the keys of those that the hands know of
    this.late = false // whether one of them, which no object has any more, is still waited for
    this.asked = new Map() // the key of a body -> how many wait for something that is painted on it
    this.changed = changed
    this.quick = quick
    this.known = new Map() // what is painted, as a text -> what came of it: { maps, mesh, was, runs } or { wrong }
    this.waiting = new Map() // the same -> a promise of it
    this.worn = new WeakMap() // a mesh of the builder -> what an object has of it, by what is painted
    this.plans = new WeakMap() // an object -> what of it gets a texture
    this.last = new Map() // an object's name -> what it had last, which shows until the next is there: { base, found, made }
    this.read = new Map() // a picture that a texture is made of -> a promise of it
    this.wrongs = new Map() // an object's name -> why its texture is not there
    this.lost = new Map() // an object's name -> the layers that masks were painted on for it, and that are gone
    this.sizes = new WeakMap() // a scene -> how large the textures of its objects are
    this.smalls = new Map() // a layer and what it lies on, as a text -> a promise of a small picture of it
    this.quiet = Promise.resolve() // the last small picture that was asked for (quietly)
    this.pads = new Map() // an object's name -> what somebody paints on it with just now (live.js)
    this.opening = new Map() // the same of those that are not ready yet
  }

  // of is what an object is made of with its texture: a made as the builder has them, whose `worn` says for each run of its
  // mesh what that is made of (looksOf). Without any texture it is what the builder has. over is the material that the
  // object has of its group.
  of(object, made, over, scene) {
    if (!made?.mesh.index.length) return made
    const { name } = object
    const live = this.pads.get(name)
    const worn = live?.wears(object, made, over, scene)
    if (worn) {
      this.wear(name, { base: made.key, found: live.found, made: worn, live })
      return worn
    }
    const last = this.last.get(name)
    if (made.waiting) return last?.base === made.key ? { ...last.made, waiting: true } : made
    this.has(name, made)
    const plan = this.plan(object, made, over, scene)
    if (!plan) {
      this.wear(name, null)
      return made
    }
    const found = this.look(plan.key)
    if (found?.wrong) {
      this.wrongs.set(name, found.wrong)
      return this.bare(plan, made, null)
    }
    if (found) {
      this.wrongs.delete(name)
      const dressed = this.dressed(plan.key, plan, made, found)
      this.wear(name, { base: made.key, found, made: dressed })
      return dressed
    }
    // Between one pad and the next the texture of the first is as good, and the next brings the same.
    if (this.opening.has(name) && last?.live && last.base === made.key) return last.made
    // What was painted by hand stays in all its fineness until the whole texture is there.
    const quick = this.quick && plan.size > QUICK && !(last?.live && last.base === made.key)
    this.want(object, plan, made, quick)
    const small = quick ? this.look(plan.small) : null
    if (small && !small.wrong) return this.dressed(plan.small, plan, made, small)
    return last?.base === made.key ? last.made : this.bare(plan, made, last?.found)
  }

  // has notes which body an object has now. What is painted on a large one that it had before is for nobody then.
  has(name, { key, mesh }) {
    const was = this.large.get(name)
    const now = isLarge(mesh) ? key : undefined
    if (was === now && !this.late) return
    if (now) this.large.set(name, now)
    else this.large.delete(name)
    if (now && !this.held.has(now)) {
      this.held.add(now)
      this.hands?.hold(now)
    }
    this.lets()
  }

  // lets goes of the large bodies that no object has any more, but for those that somebody waits for or paints on.
  lets() {
    const has = new Set(this.large.values())
    const painted = [...this.pads.values(), ...this.opening.values()].filter(({ closed }) => !closed).map(({ made }) => made?.key)
    this.late = false
    for (const key of this.held) {
      if (has.has(key)) continue
      if (this.asked.has(key) || painted.includes(key)) {
        this.late = true
        continue
      }
      this.held.delete(key)
      this.hands?.leave(key)
    }
  }

  // asking has some work on a body done that somebody waits for, whatever the objects have meanwhile.
  async asking(key, work) {
    this.asked.set(key, (this.asked.get(key) ?? 0) + 1)
    try {
      return await work
    } finally {
      const left = this.asked.get(key) - 1
      if (left) this.asked.set(key, left)
      else this.asked.delete(key)
    }
  }

  // wear keeps what an object shows, for the time in which the next is made.
  wear(name, next) {
    const old = this.last.get(name)?.live
    if (next) this.last.set(name, next)
    else this.last.delete(name)
    if (old?.closed && next?.live !== old) old.free()
  }

  // pad opens what somebody paints on an object with, by hand: see live.js. It takes the place of the one before.
  async pad(scene, name, target) {
    const live = new Live(this, name, target)
    this.opening.set(name, live)
    try {
      await this.builder.ready?.(scene)
      const body = bodiesOf(scene, this.builder).find(({ object }) => object.name === name)
      if (!body?.made?.mesh.index.length) throw new Error(`${name} has no body to paint on`)
      await live.open(scene, body)
      this.pads.get(name)?.close()
      this.pads.set(name, live)
    } finally {
      if (this.opening.get(name) === live) this.opening.delete(name)
      this.changed(name)
    }
    return live
  }

  look(key) {
    const found = this.known.get(key)
    if (found) {
      this.known.delete(key)
      this.known.set(key, found)
    }
    return found
  }

  // ---- what there is to do

  // plan says what of an object gets a texture, or null: { key, small, size, runs }, with one of these for each run:
  //   { own: true, coat }        layers and paint on the body itself
  //   { square, coat }           a texture that goes on into itself, so many metres wide
  //   { joined: true, coat }     pictures of the project that have to be put together
  //   {}                         nothing
  plan(object, made, over, scene) {
    const old = this.plans.get(object)
    const same = old && old.mesh === made.mesh && old.over === over && old.materials === scene.materials
    const runs = same ? old.runs : this.runsOf(object, made, over, scene)
    let plan = null
    if (runs) {
      const own = runs.filter((run) => run.own)
      const size = own.length ? (object.paint?.size ?? this.sizeOf(object, scene)) : 0
      if (same && old.plan.size === size) return old.plan
      const key = [made.key, ...runs.map((run) => (run.own ? `o ${run.told}` : run.square ? `s ${run.square} ${run.size} ${run.told}` : run.joined ? `j ${run.told}` : ''))].join('|')
      plan = { key: `${key} ${size}`, small: `${key} ${QUICK}`, size, runs }
    }
    this.plans.set(object, { mesh: made.mesh, over, materials: scene.materials, runs, plan })
    return plan
  }

  runsOf(object, made, over, scene) {
    const paint = object.paint?.layers ?? []
    const runs = looksOf(scene, object, made, over).map(({ name, look }) => {
      const l = filled(MATERIAL, look)
      const masks = this.masksOn(object, name === over)
      const own = lentTo(made, this.layersOf(object, look, masks)).map((layer) => (l.scale === 1 ? layer : { times: l.scale, ...layer }))
      if (paint.length || (own.length && (!l.tile || masks.length))) {
        const { layers, order } = stacked(own, paint)
        return { name, look, own: true, order, coat: coatOf(look, l, layers) }
      }
      if (own.length) return { name, look, square: l.tile, size: l.size ?? 1024, coat: coatOf(look, l, own) }
      return !look.three && isParted(look) ? { name, look, joined: true, coat: coatOf(look, l, []) } : { name, look }
    })
    if (!runs.some(({ coat }) => coat)) return null
    // Colours at the corners go into the texture: where one run has one of the body's own, all have.
    if (made.mesh.colours && runs.some(({ own }) => own)) runs.forEach(({ name, look, coat }, r) => (runs[r] = { name, look, own: true, coat: { ...(coat ?? coatOf(look, filled(MATERIAL, look), [])), colours: true } }))
    for (const run of runs) if (run.coat) run.told = JSON.stringify(run.coat)
    return runs
  }

  // masksOn are those that were painted by hand on the layers of an object's own material, for this object alone, and layersOf
  // the layers of a material with them.
  masksOn = (object, own) => (own && object.paint?.masks) || []
  layersOf(object, look, masks) {
    if (!masks.length) return look.layers ?? []
    const { layers, lost } = masked(look.layers ?? [], masks)
    if (lost.length) this.lost.set(object.name, lost)
    else this.lost.delete(object.name)
    return layers
  }

  // sizeOf is how large the texture of a body is. What its material says, or 1,024, is for the largest body that has it: each
  // smaller one gets as many dots to a metre and no more, as a bolt with the texture of a whole door would only keep everybody
  // waiting. So no body has more than twice as many dots to a metre as the widest of the scene would have of the same size: else a
  // material that only small things have would give each of them the picture of a door, and a change of who wears it paint all of them anew.
  // Its own paint may say more. Where there are very many bodies that nobody said a size for, all but the largest have half of it.
  sizeOf(object, scene) {
    const known = this.sizes.get(scene)
    if (known) return known.get(object.name) ?? FIRST
    const wide = new Map() // a body -> how many metres its texture is wide
    const most = new Map([[null, 0]]) // a material that says a size -> those of the largest body that has it, and of all bodies
    const has = new Map() // a body -> its materials that say one
    let waits = false
    for (const { object: one, matrix, made, material } of placed(scene, this.builder)) {
      const names = [material, ...(one.modifiers ? saidIn(one, 'material') : [])].filter((name) => scene.materials[name]?.layers)
      if (!made || !(one.paint || names.length)) continue
      waits ||= Boolean(made.waiting)
      const own = Math.max(wide.get(one.name) ?? 0, spanOf(made.mesh) * Math.cbrt(Math.abs(determinant(matrix))))
      const said = names.filter((name) => scene.materials[name].size)
      wide.set(one.name, own)
      has.set(one.name, said)
      for (const name of [null, ...said]) most.set(name, Math.max(most.get(name) ?? 0, own))
    }
    const part = (name, own, size) => (own ? Math.min(size, Math.max(QUICK, 2 ** Math.ceil(Math.log2((size * own) / Math.max(most.get(name), most.get(null) / 2)) - 0.3))) : QUICK)
    const sizes = new Map([...wide].map(([name, own]) => [name, has.get(name).length ? Math.max(...has.get(name).map((look) => part(look, own, scene.materials[look].size))) : part(null, own, FIRST)]))
    const free = [...sizes].filter(([name]) => !has.get(name).length)
    if (free.reduce((sum, [, size]) => sum + (size / FIRST) ** 2, 0) > FULL) for (const [name, size] of free) if (wide.get(name) <= most.get(null) * 0.9) sizes.set(name, Math.max(QUICK, size / 2))
    if (!waits) this.sizes.set(scene, sizes)
    return sizes.get(object.name) ?? FIRST
  }

  // dots is about how many dots the texture of a body has to a metre of it, or null where it has none. What is laid out on the
  // square anew fills a good half of it.
  dots(object, made, over, scene) {
    const { runs, size } = this.plan(object, made, over, scene) ?? {}
    const square = runs?.find((run) => run.square)
    if (!runs?.some(({ own }) => own)) return square ? square.size / square.square : null
    return size / (spanOf(made.mesh) || 1)
  }

  // want has a texture made that is not there yet, and before it a small one where that is quicker.
  want(object, plan, made, quick) {
    if (this.waiting.has(plan.key)) return
    if (quick && !this.known.has(plan.small) && !this.waiting.has(plan.small)) this.start(`${object.name} soon`, plan.small, { ...plan, size: QUICK }, made)
    this.start(object.name, plan.key, plan, made)
  }

  start(name, key, plan, made) {
    this.begun(key, name, this.paint(name, plan, made))
  }

  // begun keeps what comes of some work.
  begun(key, name, work) {
    const promise = work
      .catch((error) => (error?.name === 'AbortError' ? null : { wrong: error.message }))
      .then((done) => {
        if (this.waiting.get(key) !== promise) return // a picture changed meanwhile
        this.waiting.delete(key)
        if (done) this.keep(key, done)
        this.changed(name)
      })
    this.waiting.set(key, promise)
  }

  async paint(name, { size, runs }, made) {
    const { mesh, shift = [0, 0, 0] } = made
    const out = { runs: [] }
    const works = runs.map(async (run, r) => {
      if (run.square || run.joined) out.runs[r] = await this.squareOf(run, made, r)
    })
    if (runs.some((run) => run.own || run.square)) works.push(this.onBody(name, { size, runs, mesh, shift, made }).then((done) => Object.assign(out, done)))
    await Promise.all(works)
    return out
  }

  // onBody has the texture of one body made, and the places that it needs.
  async onBody(name, of) {
    const { mesh, was, maps } = await this.make(name, await this.orderFor(of))
    return { mesh, was, maps: maps && sheetsOf(maps) }
  }

  // orderFor is what brush.js is told for the texture of a body.
  async orderFor({ size, runs, mesh, shift = [0, 0, 0], made }) {
    const own = runs.filter((run) => run.own)
    return {
      key: made.key,
      mesh: { ...Object.fromEntries(['positions', 'normals', 'uvs', 'index', 'from', 'faces', 'colours'].filter((key) => mesh[key]).map((key) => [key, mesh[key]])), runs: mesh.runs.map(({ start, count }) => ({ start, count })) },
      shift,
      body: needsOf(own.flatMap(({ coat }) => coat.layers)).body ? packedOf(made) : null,
      coats: runs.map((run) => (run.own ? run.coat : null)),
      tiles: runs.map((run) => run.square ?? 0),
      size,
      pictures: await this.pictures(own),
    }
  }

  sheetsOf = (maps) => sheetsOf(maps)

  // squareOf has a texture made that lies on no body, once for all that have the same.
  async squareOf(run, made, r) {
    const { repeat, offset: _, turn: __, ...under } = run.coat.under
    const pictures = await this.pictures([run])
    const metres = run.square ?? metresOf(made.mesh, r) / Math.max(1e-3, Math.abs(repeat[0]))
    const large = Math.max(QUICK, ...Object.values(pictures).map(({ width, height }) => Math.max(width, height)))
    const size = run.size ?? Math.min(2048, 2 ** Math.ceil(Math.log2(large)))
    const key = `square ${metres} ${size} ${run.told}`
    if (!this.look(key)) {
      if (!this.waiting.has(key)) {
        const work = this.make(key, { key, square: metres, coat: { ...run.coat, under }, size, pictures }).then(({ maps }) => this.keep(key, { maps: sheetsOf(maps), runs: [] })).finally(() => this.waiting.delete(key))
        this.waiting.set(key, work)
      }
      await this.waiting.get(key)
    }
    return this.known.get(key).maps
  }

  // pictures reads those that some coats name.
  async pictures(runs) {
    const wanted = new Map()
    for (const { coat } of runs) {
      for (const file of needsOf(coat.layers).files) wanted.set(file, file)
      for (const [slot, map] of Object.entries(coat.under.maps ?? {})) wanted.set(map, coat.under.whole?.[slot] ?? map)
    }
    const out = {}
    await Promise.all([...wanted].map(async ([name, from]) => {
      out[name] = await this.picture(name, from)
    }))
    return out
  }

  // widest is how many dots wide the largest picture is that a body wears once all over, as after a bake, 0 where it has none.
  async widest(object, made, over, scene) {
    const coats = looksOf(scene, object, made, over).map(({ look }) => coatOf(look, filled(MATERIAL, look), [])).filter(({ under }) => under.maps && under.repeat.every((n) => n === 1))
    const read = await this.pictures(coats.map((coat) => ({ coat })))
    return Object.values(read).reduce((most, { width, height }) => Math.max(most, width, height), 0)
  }

  picture(name, from) {
    if (!this.read.has(name)) {
      const reading = Promise.resolve(typeof from === 'string' ? this.bytesOf(from).then((bytes) => ({ bytes })) : from).then((file) => readPicture(file)).catch((error) => {
        this.read.delete(name)
        throw new Error(`${name} ${error.kind === 'unavailable' ? 'is not there' : 'cannot be read as a picture'}`, { cause: error })
      })
      this.read.set(name, reading)
    }
    return this.read.get(name)
  }

  // ---- to look at one thing alone

  // aspect is what an object is made of with one number of it for its colour, from dark to light: "height", which its layers
  // give it, or "edges" or "hollows", which its body has. Until that is there it is null. As of it is the same each time.
  aspect(object, made, over, scene, what) {
    if (!made?.mesh.index.length || made.waiting) return null
    const plan = this.aspectPlan(object, made, over, scene, what)
    const found = this.look(plan.key)
    if (found) return found.wrong ? null : this.dressed(plan.key, plan, made, found)
    if (!this.waiting.has(plan.key)) this.begun(plan.key, object.name, this.peek(`${object.name} ${what}`, { ...plan, mesh: made.mesh, shift: made.shift, made }, { what, placed: true }).then(({ mesh, was, size, data }) => ({
      mesh,
      was,
      maps: { ...PLAINLY, size, colour: new Sheet(what, size, data) },
    })))
    return null
  }

  aspectPlan(object, made, over, scene, what) {
    const layers = what === 'height' ? this.wholly(object, made, over, scene) : null
    const runs = layers ?? made.mesh.runs.map(() => ({ name: null, look: {}, own: true, coat: coatOf({}, filled(MATERIAL, {}), []) }))
    const { size } = this.plan(object, made, over, scene) ?? {}
    return { key: `${what} ${made.key} ${size || 1024} ${layers ? runs.map(({ told }) => told).join('|') : ''}`, size: size || 1024, runs }
  }

  // wholly are the runs of an object with all that lies on them on the body itself, also what would be a square.
  wholly(object, made, over, scene) {
    return looksOf(scene, object, made, over).map(({ name, look }) => {
      const l = filled(MATERIAL, look)
      const own = lentTo(made, this.layersOf(object, look, this.masksOn(object, name === over))).map((layer) => (l.scale === 1 ? layer : { times: l.scale, ...layer }))
      const { layers, order } = stacked(own, object.paint?.layers ?? [])
      const coat = coatOf(look, l, layers)
      return { name, look, own: true, before: own, order, coat, told: JSON.stringify(coat) }
    })
  }

  // peek has one thing of a body's texture made alone: { size, data, low, high }, see peeked in brush.js.
  peek = (name, of, peek) => this.asking(of.made.key, this.orderFor(of).then((order) => this.make(name, { ...order, peek })))

  // small is a small picture of one layer by itself, or with mask of where its masks let it be, light on dark: { size, data },
  // data being what ImageData takes. target is { path } for a layer of the paint on an object, and { look, path } for one of
  // a material as it is on this object. It lies there as on the flat picture. Asked again for the same it is at hand.
  async small(scene, name, { look = null, path, mask = false }, { size = 48 } = {}) {
    const { object, made, over } = bodiesOf(scene, this.builder).find((one) => one.object.name === name) ?? {}
    if (!made?.mesh.index.length) throw new Error(`${name} has no body to look at`)
    const runs = this.wholly(object, made, over, scene)
    const layers = (look ? scene.materials[look]?.layers : object.paint?.layers) ?? []
    const own = pathOf(layers, path)
    const row = rowsOf(layers, { up: true }).findIndex((one) => String(one.path) === String(own))
    const rows = runs.map(({ name: worn, before, order }) => (look && worn !== look ? null : inOrder(order, look ? row : rowsIn(before) + row)))
    // It is another one when it changes, or what lies beneath it, which its masks may go by.
    const under = runs.map(({ coat, before, order }, r) => rows[r] !== null && [coat.under, order ? coat.layers : coat.layers.slice(0, (look ? 0 : before.length) + own[0] + 1)])
    const key = JSON.stringify([made.key, size, mask, rows, under])
    if (!this.smalls.has(key)) {
      while (this.smalls.size > SMALLS) this.smalls.delete(this.smalls.keys().next().value)
      const work = this.quietly(() => this.peek(`small ${key}`, { size: QUICK, runs, mesh: made.mesh, shift: made.shift, made }, { what: 'layer', rows, mask })).then((done) => shrunk(done, size))
      this.smalls.set(key, work)
      work.catch(() => this.smalls.delete(key))
    }
    return this.smalls.get(key)
  }

  // partsAt says how much of each layer there is at a place on a body, in its own place, from the lowest up: [{ look, said, layer,
  // part }], look being the material whose layer it is, or null for the paint of the object. Of groups only what is in them.
  async partsAt(scene, name, place) {
    const { object, made, over } = bodiesOf(scene, this.builder).find((one) => one.object.name === name) ?? {}
    if (!made?.mesh.index.length) return []
    const runs = this.wholly(object, made, over, scene)
    const tree = new Tree(made.mesh.positions, made.mesh.index)
    const t = tree.nearest(...place.map((n, k) => n + (made.shift?.[k] ?? 0)))
    const parts = [1 - tree.hitU - tree.hitV, tree.hitU, tree.hitV]
    const run = made.mesh.runs.findIndex(({ start, count }) => t * 3 >= start && t * 3 < start + count)
    const { name: look, before } = runs[run]
    const own = [...rowsOf(before, { up: true }).map((row) => ({ ...row, look })), ...rowsOf(object.paint?.layers ?? [], { up: true }).map((row) => ({ ...row, look: null }))]
    const out = []
    // On many faces it is as large as the texture: what is reckoned of the body for that is at hand, and takes long for another size.
    const wide = (isLarge(made.mesh) && this.plan(object, made, over, scene)?.size) || QUICK
    for (const [row, { said, layer, look: of }] of own.entries()) {
      const { mesh, size, data } = await this.peek(`parts ${name}`, { size: wide, runs, mesh: made.mesh, shift: made.shift, made }, { what: 'layer', rows: runs.map(({ order }, r) => (r === run ? inOrder(order, row) : null)), placed: true })
      const [u, v] = [0, 1].map((k) => parts.reduce((sum, part, c) => sum + mesh.uvs[mesh.index[t * 3 + c] * 2 + k] * part, 0))
      const [x, y] = [u, v].map((n) => Math.min(size - 1, Math.max(0, Math.floor(n * size))))
      out.push({ look: of, said, layer, part: data[(y * size + x) * 4 + 3] / 255 })
    }
    const groupsOf = ({ look: of, said }) => out.filter((one) => one.look === of && one.layer.kind === 'group' && said.startsWith(`${one.said}.`))
    return out.filter(({ layer }) => layer.kind !== 'group').map((one) => ({ ...one, part: groupsOf(one).reduce((part, group) => part * group.part, one.part) }))
  }

  // seenAt is what a body looks like at a place on it, in its own place: { colour, roughness, metalness }, or null where it has
  // no texture of its own.
  seenAt(object, made, over, scene, place) {
    const worn = this.of(object, made, over, scene)
    if (!worn?.worn) return null
    const { positions, index, uvs, runs } = worn.mesh
    const tree = new Tree(positions, index)
    const t = tree.nearest(...place.map((n, k) => n + (worn.shift?.[k] ?? 0)))
    const { baked, ...look } = worn.worn[runs.findIndex(({ start, count }) => t * 3 >= start && t * 3 < start + count)]?.look ?? {}
    if (!baked) return null
    const parts = [1 - tree.hitU - tree.hitV, tree.hitU, tree.hitV]
    const of = (sheet) => {
      const [x, y] = [0, 1].map((k) => {
        const n = parts.reduce((sum, part, c) => sum + uvs[index[t * 3 + c] * 2 + k] * part, 0) * (look.repeat?.[k] ?? 1)
        return Math.floor((n - Math.floor(n)) * sheet.size)
      })
      return sheet.data.subarray((y * sheet.size + x) * 4, (y * sheet.size + x) * 4 + 4)
    }
    const [colour, rough] = [baked.colour && of(baked.colour), baked.rough && of(baked.rough)]
    return { colour: colour ? hexOf([...colour.subarray(0, 3)].map((n) => n / 255)) : look.color, roughness: rough ? rough[1] / 255 : look.roughness, metalness: rough ? rough[2] / 255 : look.metalness }
  }

  // quietly has something done that nobody waits for: one after the other, and not while a hand is painting, which goes to the
  // same thread and would wait for all of them.
  quietly(work) {
    const turn = this.quiet.then(async () => {
      for (let pad; (pad = [...this.pads.values()].find(({ stroke }) => stroke)); ) await pad.rest
      return work()
    })
    this.quiet = turn.catch(() => {})
    return turn
  }

  // flat is one map of an object's texture as it lies on the square: { size, data, made }, data having four bytes for each
  // spot, row by row from below, and made being what the object is made of with it: its mesh has the places (flat.js). map
  // is one of SINGLES (view/world.js). Of what wears finished pictures, as after a bake, it is these: pixels is how wide the largest
  // of them is, and of the material that has them, where the body has several.
  async flat(scene, name, map = 'colour') {
    await this.ready(scene, map)
    const { object, made, over } = bodiesOf(scene, this.builder).find((one) => one.object.name === name) ?? {}
    if (!made?.mesh.index.length) throw new Error(`${name} has no body to look at`)
    if (isAspect(map)) {
      const worn = this.aspect(object, made, over, scene, map)
      if (!worn) throw new Error(this.known.get(this.aspectPlan(object, made, over, scene, map).key)?.wrong ?? `${name} has no ${map}`)
      const { size, data } = worn.worn[0].look.baked.colour
      return { size, data, made: worn }
    }
    const worn = this.of(object, made, over, scene)
    const plan = this.plan(object, made, over, scene)
    const { found } = this.last.get(name) ?? {}
    if (plan?.runs.some(({ own }) => own) && found?.maps) return { ...singleOf(found.maps, map), made: worn }
    if (this.wrongs.has(name)) throw new Error(this.wrongs.get(name))
    const own = await this.finished(object, made, over, scene)
    if (!own) throw new Error(`${name} has no texture of its own: ${plan ? 'its material makes one square that goes on into itself' : 'nothing on it has layers, and its material takes no pictures'}`)
    const { maps, look, pixels, of } = own
    return { ...asLaid(singleOf(maps, map), look), pixels, of, made }
  }

  // finished are the pictures of what a body is made of, as one set: { maps, look, pixels, of }, or null where it wears none. Of
  // several materials it is that of the most of the body.
  async finished(object, made, over, scene) {
    const { mesh } = made
    const all = looksOf(scene, object, made, over).map(({ name, look }, r) => ({ name, look, r, coat: coatOf(look, filled(MATERIAL, look), []) }))
    const [run] = all.filter(({ coat }) => coat.under.maps).sort((a, b) => areaOf(mesh, mesh.runs[b.r]) - areaOf(mesh, mesh.runs[a.r]))
    if (!run) return null
    if (!mesh.uvs?.some((n) => n)) throw new Error(`${object.name} wears a picture but has no places for it: the change unwrap gives it some`)
    const maps = await this.squareOf({ ...run, told: JSON.stringify(run.coat) }, made, run.r)
    const pixels = Math.max(...Object.values(await this.pictures([run])).map(({ width, whole = width }) => whole))
    return { maps, look: filled(MATERIAL, run.look), pixels, of: all.length > 1 ? run.name : null }
  }

  // ---- once and for all

  // bake makes one set of pictures out of all that an object is made of, on the places that its body brings: { maps, runs },
  // or { fresh, strips } where those will not do for it: strips says that it wants to be laid in strips.
  async bake(object, made, over, scene, { size, occlusion }) {
    const runs = looksOf(scene, object, made, over).map(({ name, look }) => {
      const l = filled(MATERIAL, look)
      const { layers } = stacked(lentTo(made, this.layersOf(object, look, this.masksOn(object, name === over))).map((layer) => ({ times: l.scale, ...layer })), object.paint?.layers ?? [])
      return { name, look, own: true, coat: { ...coatOf(look, l, layers), occlusion, colours: Boolean(made.mesh.colours) } }
    })
    const { bright, parts } = brightness(runs.map(({ look }) => look))
    runs.forEach(({ coat }, i) => {
      if (parts[i] === 1) return
      coat.under = { ...coat.under, glow: dimmed(coat.under.glow, parts[i]) }
      const dim = (layer) => ({ ...layer, ...(layer.glow ? { glow: hexOf(dimmed(threeOf(layer.glow), parts[i])) } : {}), ...(layer.layers ? { layers: layer.layers.map(dim) } : {}) })
      coat.layers = coat.layers.map(dim)
    })
    const { mesh, maps, strips } = await this.asking(made.key, this.onBody(object.name, { size, runs, mesh: made.mesh, shift: made.shift ?? [0, 0, 0], made }))
    return mesh ? { fresh: true, strips } : { maps, runs, bright }
  }

  // asItIs are the pictures of a body that wears finished ones, each once all over it and with nothing over them, as those that were baked
  // onto it: { maps, runs, bright } as of bake, or null for any other body. They come out as they went in, to the last bump.
  async asItIs(object, made, over, scene, size) {
    const runs = looksOf(scene, object, made, over).map(({ name, look }) => ({ name, look, own: true, coat: coatOf(look, filled(MATERIAL, look), []) }))
    const [{ name, look, coat }] = runs
    if (object.paint?.layers?.length || made.mesh.colours || look.layers?.length || !isOnce(coat.under) || !made.mesh.uvs?.some((n) => n) || runs.some((run) => run.name !== name)) return null
    return { maps: await this.squareOf({ look, coat, size, told: JSON.stringify(coat) }, made, 0), runs, bright: brightness([look]).bright }
  }

  // isShaded says of a body whether pictures have its hollows already, as after a bake: made dark by more than that they would be so twice.
  isShaded = (object, made, over, scene) => Boolean(object.baked) || looksOf(scene, object, made, over).every(({ look }) => (look.occlusionMap ?? look.maps?.shade) && isOnce(coatOf(look, filled(MATERIAL, look), []).under))

  // onto makes pictures for a body of what others look like that lie about it: { maps, missed, unseen }, or { fresh, strips } (see
  // wearing.js). parts are those, each { made, matrix }: as they are with their textures, and how they lie in the body's own
  // place. apart are the boxes of pieces of them that are not in the form of the body: unseen says which of those are in no picture.
  async onto(object, { mesh, shift = [0, 0, 0] }, parts, { size, occlusion, reach, apart }) {
    const glows = brightness(parts.flatMap(({ looks }) => looks.map(({ look }) => look)))
    let one = 0
    const dim = parts.map(({ looks }) => looks.map(() => glows.parts[one++]))
    const sources = await Promise.all(parts.map(async ({ made, matrix, looks }, n) => {
      const turned = inverse(matrix)
      const { positions, normals, uvs, index, runs, from } = made.mesh
      const [points, ways] = [placesBy(matrix, positions), new Float32Array(positions.length)]
      for (let i = 0; i < positions.length; i += 3) {
        // A normal goes by the other way round of how the body is stretched.
        for (let k = 0; k < 3; k++) ways[i + k] = turned[k * 4] * normals[i] + turned[k * 4 + 1] * normals[i + 1] + turned[k * 4 + 2] * normals[i + 2]
      }
      // The boxes of its pieces are those that they have while nothing bends it.
      const still = apart?.length && made.bent ? placesBy(matrix, made.bent.mesh.positions) : null
      return { positions: points, normals: ways, uvs, index, ...(still ? { still } : {}), ...(from && apart?.length ? { from } : {}), open: Boolean(made.open), runs: runs.map(({ start, count }) => ({ start, count })), looks: await Promise.all(looks.map(async ({ look }, i) => {
        const plain = await this.plainly(look)
        return dim[n][i] === 1 ? plain : { ...plain, glow: dimmed(plain.glow, dim[n][i]) }
      })) }
    }))
    const { fresh, strips, maps, missed, unseen } = await this.make(object.name, { key: `onto ${object.name}`, mesh: { positions: mesh.positions, normals: mesh.normals, uvs: mesh.uvs, index: mesh.index, ...(mesh.from ? { from: mesh.from } : {}), runs: mesh.runs.map(({ start, count }) => ({ start, count })) }, shift, size, occlusion, reach, apart, sources })
    return fresh ? { fresh, strips } : { maps: sheetsOf(maps), missed, unseen, bright: glows.bright }
  }

  // plainly is a material in numbers from 0 to 1, with its pictures read: what brush.js needs to look at one.
  async plainly(look) {
    const coat = coatOf(look, filled(MATERIAL, look), [])
    const { maps = {}, whole: _, repeat, offset, turn, ...rest } = coat.under
    const laid = { repeat, offset, turn }
    if (look.baked) {
      const { repeat: by = [1, 1], offset: off = [0, 0], turn: round = 0 } = look
      return { ...rest, maps: Object.fromEntries(Object.entries(look.baked).map(([slot, { size, data }]) => [slot, { width: size, height: size, data, up: true, laid: { repeat: by, offset: off, turn: round } }])) }
    }
    const read = await this.pictures([{ coat }])
    return { ...rest, maps: Object.fromEntries(Object.entries(maps).map(([slot, name]) => [slot, { ...read[name], laid }])) }
  }

  // ---- what came of it

  // coversOf says how much of an object each layer of its paint is on, and each of its materials' own: { paint, materials },
  // with those in groups, in the order of rowsOf(layers, { up: true }) (stack.js).
  coversOf(object) {
    const { runs, mesh } = this.plans.get(object) ?? {}
    const { found } = this.last.get(object.name) ?? {}
    const materials = {}
    const paint = { covers: [], area: 0 }
    runs?.forEach((run, r) => {
      const laid = run.own ? found?.maps?.covers?.[r] : found?.runs?.[r]?.covers?.[0]
      if (!laid) return
      const covers = run.order ? run.order.map((row) => laid[row]) : laid
      const many = rowsIn(run.look.layers ?? [])
      const area = areaOf(mesh, mesh.runs[r])
      const add = (to, more) => {
        more.forEach((n, i) => (to.covers[i] = (to.covers[i] ?? 0) + n * area))
        to.area += area
      }
      if (many) add((materials[run.name] ??= { covers: [], area: 0 }), covers.slice(0, many))
      if (covers.length > many) add(paint, covers.slice(many))
    })
    const share = ({ covers, area }) => covers.map((n) => (area ? n / area : 0))
    return { paint: paint.covers.length ? share(paint) : null, materials: Object.fromEntries(Object.entries(materials).map(([name, one]) => [name, share(one)])) }
  }

  keep(key, done) {
    this.known.set(key, done)
    let all = [...this.known.values()].reduce((sum, one) => sum + bytesOf(one), 0)
    const held = new Set([done, ...[...this.last.values()].map(({ found }) => found)])
    const used = new Set([...held].flatMap((one) => one.runs ?? []))
    for (const [old, one] of [...this.known]) {
      if (all <= ROOM) break
      if (held.has(one) || (one.maps && used.has(one.maps))) continue
      all -= bytesOf(one)
      this.drop(old)
    }
  }

  drop(key) {
    for (const sheet of sheetsIn(this.known.get(key) ?? {})) sheet.dispose()
    this.known.delete(key)
  }

  // wornBy keeps what an object has of a mesh: the same each time it is asked for. runs say what else its materials are
  // besides their texture, which several may share.
  wornBy(made, texture, runs, found, make) {
    const key = `${texture} ${(runs.wears ??= wearsOf(runs))}`
    const all = this.worn.get(made.mesh) ?? this.worn.set(made.mesh, new Map()).get(made.mesh)
    const known = all.get(key)
    if (known && known.found === found) return known.made
    if (all.size > 64) all.clear()
    const own = make()
    all.set(key, { found, made: own })
    return own
  }

  // dressed is a made with its texture.
  dressed(key, { runs }, made, found) {
    return this.wornBy(made, key, runs, found, () => {
      const { was } = found
      const worn = runs.map((run, r) => {
        const maps = run.own ? found.maps : run.coat ? found.runs[r] : null
        return maps ? { name: run.name, look: textured(run, maps) } : { name: run.name, look: run.look }
      })
      const mesh = found.mesh ? { ...made.mesh, ...found.mesh, runs: made.mesh.runs } : { ...made.mesh }
      if (runs.some(({ own }) => own)) delete mesh.colours // they are in the texture
      const remapped = (one, wides) => ({ ...one, ...Object.fromEntries(Object.entries(wides).filter(([field]) => one[field]).map(([field, wide]) => [field, those(one[field], was, wide)])) })
      return {
        ...made,
        mesh,
        worn,
        key: `${made.key}|${key}`,
        ...(was && made.forms ? { forms: Object.fromEntries(Object.entries(made.forms).map(([name, one]) => [name, remapped(one, { positions: 3, normals: 3 })])) } : {}),
        // Its other copies hold on to other bones.
        ...(was && made.skin ? { skin: { ...remapped(made.skin, { joints: 4, weights: 4 }), ...(made.skin.more ? { more: made.skin.more.map((one) => remapped(one, { joints: 4, weights: 4 })) } : {}) } } : {}),
      }
    })
  }

  // bare is a made while its texture is not there: in the colour that is the mean of the one before, as far as somebody
  // knows that.
  bare(plan, made, before) {
    return this.wornBy(made, `bare ${plan.key}`, plan.runs, before, () => ({
      ...made,
      worn: plan.runs.map(({ name, look, coat, own }, r) => {
        if (!coat || look.three) return { name, look }
        const { layers: _, ...plainly } = look
        return { name, look: { ...plainly, color: (own ? before?.maps : before?.runs?.[r])?.mean ?? meanOf(coat) } }
      }),
    }))
  }

  // isSlow says whether an object has a texture on its own body that is still to be made, on so many faces that nobody waits for it
  // who only wants to see its form.
  isSlow(object, made, over, scene) {
    if (!made?.mesh || made.mesh.index.length / 3 < MANY) return false
    const plan = this.plan(object, made, over, scene)
    return Boolean(plan?.runs.some(({ own }) => own)) && !this.known.has(plan.key)
  }

  // ready waits until every texture of a scene is there, in its full size; with map one of SINGLES (view/world.js), what
  // that needs. With slow false those that take long are left for later. The builder has to be ready.
  async ready(scene, map = null, { slow = true } = {}) {
    for (let i = 0; i < 20; i++) {
      const works = []
      for (const { object, made, over } of bodiesOf(scene, this.builder)) {
        if (isAspect(map)) {
          if (!made?.mesh.index.length) continue
          const { key } = this.aspectPlan(object, made, over, scene, map)
          if (!this.aspect(object, made, over, scene, map) && this.waiting.has(key)) works.push(this.asking(made.key, this.waiting.get(key)))
          continue
        }
        if (!slow && this.isSlow(object, made, over, scene)) continue
        this.of(object, made, over, scene)
        const plan = made?.mesh.index.length ? this.plan(object, made, over, scene) : null
        const work = plan && !this.known.has(plan.key) && this.waiting.get(plan.key)
        if (work) works.push(this.asking(made.key, work))
      }
      if (!works.length) return
      await Promise.all(works)
    }
  }

  // packed has all pictures of a scene ready to go into a file.
  async packed(scene) {
    for (const pad of this.pads.values()) pad.rests = true
    this.opening.clear()
    await this.ready(scene)
    const all = new Set()
    for (const { object, made, over } of bodiesOf(scene, this.builder)) {
      const { worn } = this.of(object, made, over, scene) ?? {}
      for (const { look } of worn ?? []) for (const one of Object.values(look.baked ?? {})) if (one instanceof Sheet) all.add(one)
    }
    // One after the other: each takes a while in which the page can do something else.
    for (const one of all) await one.pack()
  }

  // missing says of the objects of a scene why their texture is not there, once it was asked for: [{ name, why }], or what of
  // it is missing: part says so.
  missing(scene) {
    const there = new Set(bodiesOf(scene, this.builder).map(({ object }) => object.name))
    const lost = [...this.lost].map(([name, layers]) => [name, `a mask was painted on ${layers.join(' and ')}, and its material has no such layer any more`, true])
    return [...[...this.wrongs], ...lost].filter(([name]) => there.has(name)).map(([name, why, part]) => ({ name, why, ...(part ? { part } : {}) }))
  }

  // forget has what was made of some files made anew, now that they are others. It answers whether there was any.
  forget(paths) {
    let some = false
    for (const path of paths) some = this.read.delete(path) || some
    const has = (key) => paths.some((path) => key.includes(JSON.stringify(path)))
    for (const key of [...this.waiting.keys()].filter(has)) this.waiting.delete(key)
    for (const [key, one] of [...this.known]) {
      if (!has(key) && !one.wrong) continue
      this.drop(key)
      some = true
    }
    if (some) this.wrongs.clear()
    return some
  }

  // begin is for another model, clear for none. With same it may well be the one that there was.
  begin({ same = false } = {}) {
    for (const pad of this.pads.values()) pad.close()
    for (const name of [...this.last.keys()]) this.wear(name, null)
    this.wrongs.clear()
    this.lost.clear()
    if (same) return
    this.large.clear()
    this.lets()
  }

  clear() {
    this.begin()
    for (const key of [...this.known.keys()]) this.drop(key)
    this.waiting.clear()
    this.read.clear()
  }
}

// ---- parts of the above ----------------------------------------------------------------------------------------

// placesBy are places, three numbers each, where a matrix brings them.
function placesBy(matrix, positions) {
  const out = new Float32Array(positions.length)
  for (let i = 0; i < positions.length; i += 3) out.set(moved(matrix, [positions[i], positions[i + 1], positions[i + 2]]), i)
  return out
}

// bodiesOf are the objects of a scene that have a mesh, each once: { object, made, over }.
export function bodiesOf(scene, builder) {
  const out = []
  const go = (list, over) => {
    for (const object of list) {
      if (object.hidden) continue
      if (['shape', 'join', 'file'].includes(kindOf(object))) out.push({ object, made: builder.of(object, scene), over: object.material ?? over })
      if (object.children && !object.join) go(object.children, object.material ?? over)
    }
  }
  go(scene.objects, null)
  return out
}

// wearsOf is what some materials are but for their layers, as a text. What a file brought is told by its name.
const wearsOf = (runs) => JSON.stringify(runs.map(({ name, look }) => [name, look]), (key, value) => (key === 'layers' || key === 'parameters' ? undefined : value?.isMaterial ? value.uuid : value?.bytes ? value.name : value))

// isAspect says whether a map is none that a texture has, and has to be made to be looked at.
export const isAspect = (map) => map === 'height' || map === 'edges' || map === 'hollows'
const PLAINLY = { normal: null, rough: null, glow: null, plain: { rough: [1, 1, 0, 1], glow: [0, 0, 0, 1] } }

// singleOf is one map out of those of a texture, as a picture: { size, data }.
const IN = { roughness: ['rough', 1], metalness: ['rough', 2], occlusion: ['rough', 0], alpha: ['colour', 3] }
function singleOf(maps, map) {
  const { size, plain } = maps
  const [key, channel] = IN[map] ?? [map]
  const from = maps[key]?.data
  if (from && channel === undefined) return { size, data: from }
  const data = new Uint8Array(size * size * 4).fill(255)
  const flat = key === 'normal' ? [0.5, 0.5, 1] : plain[key]
  for (let i = 0; i < data.length; i += 4) for (let k = 0; k < 3; k++) data[i + k] = from ? from[i + channel] : flat[channel ?? k] * 255
  return { size, data }
}

// asLaid is a picture that lies on a body more than once, moved or turned, as it is there on the square.
function asLaid({ size, data }, { repeat, offset, turn }) {
  if (!turn && repeat.every((n) => n === 1) && !offset.some((n) => n)) return { size, data }
  const out = new Uint8Array(size * size * 4)
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)]
  const spot = (n) => Math.min(size - 1, Math.floor((n - Math.floor(n)) * size))
  for (let i = 0; i < size * size; i++) {
    const [x, y] = [(((i % size) + 0.5) / size) * repeat[0], ((Math.floor(i / size) + 0.5) / size) * repeat[1]]
    const from = (spot(y * cos - x * sin + offset[1]) * size + spot(x * cos + y * sin + offset[0])) * 4
    out.set(data.subarray(from, from + 4), i * 4)
  }
  return { size, data: out }
}

// shrunk is a picture made smaller, with its first row on top. Clear spots do not count for the colour.
function shrunk({ size: from, data }, size) {
  const out = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [x0, x1, y0, y1] = [x, x + 1, y, y + 1].map((n) => Math.floor((n * from) / size))
      const sum = [0, 0, 0, 0]
      for (let j = y0; j < y1; j++) {
        for (let i = x0; i < x1; i++) {
          const at = ((from - 1 - j) * from + i) * 4
          const a = data[at + 3]
          for (let k = 0; k < 3; k++) sum[k] += data[at + k] * a
          sum[3] += a
        }
      }
      const to = (y * size + x) * 4
      for (let k = 0; k < 3; k++) out[to + k] = sum[3] ? sum[k] / sum[3] : 0
      out[to + 3] = sum[3] / ((x1 - x0) * (y1 - y0))
    }
  }
  return { size, data: out }
}

const threeOf = (colour) => [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255)
const hexOf = (three) => `#${three.map((n) => Math.round(Math.min(1, Math.max(0, n)) * 255).toString(16).padStart(2, '0')).join('')}`

// isParted says whether the pictures of a material have to be put together before a graphics card or a .glb takes them: how
// solid it is goes with its colour, bumps come out of heights, and what is rough and what is metal are one picture.
const isParted = (look) => Boolean(look.opacityMap || look.heightMap || ((look.roughnessMap || look.metalnessMap) && look.roughnessMap !== look.metalnessMap))

// inOrder is which row of all that lies on a run one is, of its material's own rows and then those of the paint (stacked).
const inOrder = (order, row) => (order ? order[row] : row)

// lentTo are the layers of a material as they lie on one body. A mask by a name of faces means the bodies that have such faces: on one
// that has none the layer is nowhere, where paint of the body's own would be told of it.
function lentTo(made, layers) {
  if (!layers.length || !JSON.stringify(layers).includes('"by":"tag"')) return layers
  const has = new Set((bodyIn(made).tags ?? []).flat())
  const go = (one) => {
    if (Array.isArray(one)) return one.map(go)
    if (!one || typeof one !== 'object') return one
    const next = Object.fromEntries(Object.entries(one).map(([key, value]) => [key, key === 'mask' || key === 'masks' || key === 'layers' ? go(value) : value]))
    return one.by === 'tag' && !has.has(one.name) ? { ...next, lent: true } : next
  }
  return go(layers)
}

// coatOf is what brush.js is told of a material: { under, layers, occlusion }.
function coatOf(look, l, layers) {
  const maps = { colour: look.map, normal: look.normalMap ?? look.maps?.normal, rough: look.roughnessMap ?? look.maps?.rough, metal: look.metalnessMap ?? look.maps?.rough, shade: look.occlusionMap ?? look.maps?.shade, glow: look.emissiveMap ?? look.maps?.glow, height: look.heightMap, opacity: look.opacityMap }
  const own = Object.entries(maps).filter(([, map]) => map)
  // What a file brought is told by its name, and is itself beside it.
  const whole = Object.fromEntries(own.filter(([, map]) => typeof map === 'object'))
  const lit = look.emissive && look.emissive !== '#000000'
  return {
    under: {
      color: threeOf(maps.colour && !look.color ? '#ffffff' : l.color),
      roughness: maps.rough && look.roughness === undefined ? 1 : l.roughness,
      metalness: maps.metal && look.metalness === undefined ? 1 : l.metalness,
      glow: lit ? threeOf(l.emissive) : maps.glow ? [1, 1, 1] : [0, 0, 0],
      opacity: l.opacity,
      ...(own.length ? { maps: Object.fromEntries(own.map(([slot, map]) => [slot, typeof map === 'object' ? map.name : map])), repeat: l.repeat, offset: l.offset, turn: l.turn, normalScale: l.normalScale, heightScale: l.heightScale } : { repeat: [1, 1], offset: [0, 0], turn: 0 }),
      ...(Object.keys(whole).length ? { whole: quiet(whole) } : {}),
    },
    layers: linked(layers),
    occlusion: l.occlusion,
  }
}

// isOnce says of what coatOf has for a material whether it has pictures, and those lie once all over the body, as they are.
const isOnce = ({ maps, repeat, offset, turn }) => Boolean(maps) && repeat.every((n) => n === 1) && !offset.some((n) => n) && !turn

// brightness is how brightly the brightest of some materials glows, which one picture of all of them is lit with, and for each
// how much of that it has: { bright, parts }.
function brightness(looks) {
  const own = looks.map((look) => ((look.emissive && look.emissive !== '#000000') || look.emissiveMap || look.maps?.glow || look.baked?.glow || isGlowing(look.layers) ? (look.emissiveIntensity ?? 1) : 0))
  const bright = Math.max(...own) || 1
  return { bright, parts: own.map((n) => (n ? n / bright : 1)) }
}

const isGlowing = (layers) => Boolean(layers?.some((layer) => layer.glow || isGlowing(layer.layers)))

// dimmed is a colour as a part of its light.
const dimmed = (three, part) => three.map((n) => n * part ** (1 / 2.2))

// quiet keeps something out of a text that is made of what it lies in.
const quiet = (value) => Object.defineProperty(value, 'toJSON', { value: () => undefined })

// textured is a material as it is drawn and written with its texture: baked has the pictures, and what they say is 1 beside
// them.
export function textured({ look, coat, joined }, { plain, colour, normal, rough, glow, clear }) {
  const gone = new Set(['layers', 'from', 'parameters', 'tile', 'scale', 'size', 'occlusion', 'maps', 'three', 'heightScale', ...MAPS, ...(joined ? [] : ['repeat', 'offset', 'turn'])])
  if (coat.under.maps?.normal) gone.add('normalScale') // it is in the picture
  const out = Object.fromEntries(Object.entries(look).filter(([key]) => !gone.has(key)))
  const short = (n) => Number(n.toFixed(3))
  out.color = colour ? '#ffffff' : hexOf(plain.colour.slice(0, 3))
  out.opacity = colour ? 1 : short(plain.colour[3])
  out.roughness = rough ? 1 : short(plain.rough[1])
  out.metalness = rough ? 1 : short(plain.rough[2])
  if (glow || plain.glow.slice(0, 3).some((n) => n > 0.004)) out.emissive = glow ? '#ffffff' : hexOf(plain.glow.slice(0, 3))
  else delete out.emissive
  const shade = rough && (look.occlusion || coat.under.maps?.shade) ? rough : null
  out.baked = Object.fromEntries(Object.entries({ colour, normal, rough, shade, glow }).filter(([, one]) => one))
  if (clear && colour) out.clear = true
  return out
}

function sheetsOf(maps) {
  const out = { ...maps, mean: hexOf(maps.colour ? meanIn(maps.colour) : maps.plain.colour.slice(0, 3)) }
  for (const key of ['colour', 'normal', 'rough', 'glow']) if (maps[key]) out[key] = new Sheet(key, maps.size, maps[key])
  return out
}

function meanIn(data) {
  const sum = [0, 0, 0]
  const step = Math.max(4, Math.floor(data.length / 16_384) * 4)
  let count = 0
  for (let i = 0; i < data.length; i += step, count++) for (let k = 0; k < 3; k++) sum[k] += data[i + k]
  return sum.map((n) => n / count / 255)
}

// spanOf is how many metres the texture of a mesh is wide: what is laid out on the square anew fills a good half of it.
const wides = new WeakMap()
function spanOf(mesh) {
  if (!wides.has(mesh)) wides.set(mesh, Math.sqrt((mesh.runs ?? [{ start: 0, count: mesh.index.length }]).reduce((sum, run) => sum + areaOf(mesh, run), 0) / 0.55))
  return wides.get(mesh)
}

// areaOf is the area of a run of a mesh.
function areaOf({ positions, index }, { start, count }) {
  let sum = 0
  for (let i = start; i < start + count; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3]
    const [x, y, z] = [0, 1, 2].map((k) => positions[b + k] - positions[a + k])
    const [u, v, w] = [0, 1, 2].map((k) => positions[c + k] - positions[a + k])
    sum += Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) / 2
  }
  return sum
}

// meanOf guesses the colour of a coat that nobody has painted yet: that of its lowest layer that covers all.
const meanOf = ({ under, layers }) => {
  const covering = (list) => {
    for (const { color, mask, opacity = 1, hidden, layers: own } of list) {
      if (hidden || mask || opacity <= 0.6) continue
      const found = own ? covering(own) : color
      if (found) return found
    }
    return null
  }
  return covering(layers) ?? hexOf(under.color)
}

const bytesOf = (one) => sheetsIn(one).reduce((sum, { data }) => sum + data.byteLength, 0)
const sheetsIn = ({ maps, runs = [] }) => [maps, ...runs].filter(Boolean).flatMap((one) => Object.values(one)).filter((one) => one instanceof Sheet)

const those = (list, was, wide) => {
  const out = new list.constructor(was.length * wide)
  for (let i = 0; i < was.length; i++) for (let k = 0; k < wide; k++) out[i * wide + k] = list[was[i] * wide + k]
  return out
}

const packs = new WeakMap()
function packedOf(made) {
  if (made.packed) return made.packed
  if (!packs.has(made.mesh)) packs.set(made.mesh, pack(bodyIn(made)))
  return packs.get(made.mesh)
}

// metresOf is about how many metres of a body one picture covers that lies on it by its places.
function metresOf({ positions, uvs, index, runs }, r) {
  const { start, count } = runs[r]
  let [body, flat] = [0, 0]
  for (let i = start; i < start + count; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]]
    const e = [0, 1, 2].map((k) => positions[b * 3 + k] - positions[a * 3 + k])
    const f = [0, 1, 2].map((k) => positions[c * 3 + k] - positions[a * 3 + k])
    body += Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0])
    flat += Math.abs((uvs[b * 2] - uvs[a * 2]) * (uvs[c * 2 + 1] - uvs[a * 2 + 1]) - (uvs[b * 2 + 1] - uvs[a * 2 + 1]) * (uvs[c * 2] - uvs[a * 2]))
  }
  return flat > 0 ? Number(Math.sqrt(body / flat).toPrecision(2)) : 1
}
