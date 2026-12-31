// live.js: painting by hand on an object while its texture is looked at. coats.pad(scene, name, target) opens one, target
// being where the strokes go (hand.js); from then on the object shows its texture, and each dab is on it at once. The work is
// done beside the page (pad.js), which tells what parts of the texture are others.
//
//   const pad = await coats.pad(scene, 'Hull', { path: [2] })       about as long as its whole texture takes
//   pad.begin({ radius: 0.04, soft: 0.3 })                          a stroke without its places
//   await pad.lay([[0, 0.5, 0.1], …])                               some more places on the body, in its own place; then draw
//   const { stroke, write } = await pad.end()                       the stroke as it is written down
//   doc.say(write(doc.scene))                                       the scene with it, to be written as one step
//
// pad.patched, where somebody sets it, is told each part of the square that is another now, once its pictures have it:
// [x, y, w, h] in spots from below. pad.found.maps are those pictures (Sheet in coats.js).
//
// The object goes on showing the pad's texture for as long as the scene is what was painted, also when strokes are taken
// back or changed. When something else is, coats.of has the texture made anew, and `sees` is false: open another one then.
import { filled, readStrictly } from '../doc/fields.js'
import { find } from '../doc/scene.js'
import { readPaint } from './fields.js'
import { fullAs, isStroked, strokesAt, withStrokes } from './hand.js'
import { STROKE, thinned } from './strokes.js'

const MOST = 2048 // pixels
let last = 0

export class Live {
  constructor(coats, name, target) {
    // A new layer is as the file will have it, so that it is known for the same afterwards.
    const { fresh } = target
    if (fresh) target = { ...target, fresh: readPaint([isStroked(fresh.kind) ? { strokes: [], ...fresh } : fresh]).layers[0] }
    Object.assign(this, { coats, name, target, id: `pad ${++last}`, stroke: null, sees: true, rests: false, closed: false })
    this.told = 0
    this.known = new WeakMap() // an object -> what it says at the target: { materials, said }
  }

  async open(scene, body) {
    const { coats, name, target } = this
    const { object, made, over } = body
    const { scene: marked } = withStrokes(scene, name, target, strokesAt(scene, name, target).strokes, { live: true })
    const own = find(marked, name).object
    const runs = coats.runsOf(own, made, over, marked)
    if (!runs?.some((run) => run.told?.includes('"live":true'))) throw new Error(`nothing on ${name} is made of ${target.look ?? 'that'}`)
    const { size } = coats.plan(own, made, over, marked)
    Object.assign(this, { made, over, runs, size: Math.min(size, MOST), blank: blankOf(runs) })
    this.at = this.saidIn(object, scene)
    if (!this.at) throw new Error(`${name} is not as it was`)
    const glows = runs.some(({ coat }) => coat && (coat.under.glow.some((n) => n > 0) || coat.under.maps?.glow || glowing(coat.layers)))
    const order = await coats.orderFor({ size: this.size, runs, mesh: made.mesh, shift: made.shift, made })
    const squares = await Promise.all(runs.map((run, r) => (run.square || run.joined ? coats.squareOf(run, made, r) : null)))
    const { mesh, was, maps } = await coats.make(this.id, { ...order, pad: this.id, glows })
    this.found = { mesh, was, maps: coats.sheetsOf(maps), runs: squares }
    this.worn = coats.dressed(this.id, { runs }, made, this.found)
    return this
  }

  // saidIn is what an object of a scene says at the target, as { text, strokes, full, own }, or null where it is not the one
  // that was opened, but for its strokes.
  saidIn(object, scene) {
    const old = this.known.get(object)
    if (old?.materials === scene.materials) return old.said
    const { coats, made, over, name } = this
    let said = null
    const { fresh, ...there } = this.target
    // A new layer is there from the moment on that it is written down.
    for (const target of fresh ? [there, this.target] : [there]) {
      try {
        const own = strokesAt(scene, name, target)
        const { scene: marked } = withStrokes(scene, name, target, own.strokes, { live: true })
        if (blankOf(coats.runsOf(find(marked, name).object, made, over, marked)) !== this.blank) continue
        said = { ...this.said(own.strokes, fullAs(own), own), target }
        break
      } catch {
        // There is no such layer in it.
      }
    }
    this.known.set(object, { materials: scene.materials, said })
    return said
  }

  said = (strokes, full, own) => ({ text: JSON.stringify([strokes.map((one) => filled(STROKE, one)), full]), strokes, full, own })

  // wears is asked by coats.of: what the object is made of with the texture of this pad, or null.
  wears(object, made, over, scene) {
    if (this.closed || this.rests) return null
    const said = made.key === this.made.key && over === this.over ? this.saidIn(object, scene) : null
    this.sees = Boolean(said) && !this.lost
    if (!this.sees) return null
    if (said.text === this.at.text) this.before = null
    else if (said.text !== this.before) this.follow(said)
    return this.worn
  }

  // follow has the pad show other strokes: some were taken back, or somebody changed one.
  follow(said) {
    this.at = said
    this.before = null
    this.stop()
    this.withPictures(said.strokes).then((pictures) => this.ask('set', { strokes: said.strokes, full: said.full, pictures })).then(() => this.coats.changed(this.name), () => this.coats.changed(this.name))
  }

  // ---- one stroke

  // stop is said where the stroke that was under way is so no more.
  stop() {
    this.stroke = null
    this.rested?.()
    this.rest = this.rested = null
  }

  // begin is a new stroke, as STROKE has them (strokes.js) without points.
  begin(stroke) {
    const { strokes, own } = this.at
    this.rests = false
    this.stroke = { ...readStrictly(STROKE, { ...stroke, points: [[0, 0, 0]] }), points: [] }
    this.rest ??= new Promise((done) => (this.rested = done)) // until the hand is off it
    this.open_ = []
    // The first stroke on a layer without any mask says whether that begins with all of it.
    this.full = strokes.length ? this.at.full : fullAs({ ...own, strokes: [this.stroke] })
    // The first dab waits for the picture of a tip, if it has one.
    this.laying = this.withPictures([this.stroke]).then((pictures) => this.ask('begin', { stroke: this.stroke, full: this.full, pictures })).finally(() => (this.laying = null))
    return this.laying
  }

  // withPictures reads those that some strokes print with, which the pad may not have yet.
  async withPictures(strokes) {
    const files = new Set(strokes.map(({ tip }) => tip?.file).filter(Boolean))
    return Object.fromEntries(await Promise.all([...files].map(async (file) => [file, await this.coats.picture(file, file)])))
  }

  // lay has it go on through more places. Those that come while others are on their way go together with the next: what it
  // promises is that all are on the texture.
  lay(points) {
    if (!this.stroke) return Promise.resolve()
    // As fine as the file has them, so that what shows now is what is there in the end.
    const fine = 10 ** Math.min(5, Math.max(2, Math.ceil(-Math.log10(this.stroke.radius / 200))))
    const own = points.map((p) => p.map((n) => Math.round(n * fine) / fine))
    this.stroke.points.push(...own)
    this.open_.push(...own)
    this.pouring ??= Promise.resolve(this.laying).then(() => this.pour()).finally(() => (this.pouring = null))
    return this.pouring
  }

  async pour() {
    while (this.open_.length) await this.ask('lay', { points: this.open_.splice(0) })
  }

  // end closes the stroke: { stroke, write }, stroke being what is written down of it, without the places that nobody would
  // miss, and write(scene) a scene with it. Without any place it is null.
  async end() {
    await this.laying
    await this.pouring
    const { stroke, name, full } = this
    this.stop()
    if (!stroke?.points.length) return null
    const { strokes, own, text } = this.at
    const points = thinned(stroke.points, stroke.radius * 0.03)
    const done = { ...stroke, points }
    await this.ask('end', { points })
    this.before = text
    this.at = this.said([...strokes, done], full, own)
    const write = (scene) => {
      const { target } = this.saidIn(find(scene, name).object, scene) ?? { target: this.target }
      return withStrokes(scene, name, target, [...strokesAt(scene, name, target).strokes, done], {}).scene
    }
    return { stroke: done, write }
  }

  // cancel takes the stroke back that is under way.
  async cancel() {
    await this.laying
    await this.pouring
    if (!this.stroke) return
    this.stop()
    await this.ask('cancel', {})
  }

  // close is for when nobody paints here any more. The object shows what the pad had until its texture is made as always.
  close() {
    if (this.closed) return
    const { coats, name, found, worn, made } = this
    this.closed = true
    this.stop()
    if (coats.pads.get(name) === this) coats.pads.delete(name)
    if (worn) coats.wear(name, { base: made.key, found, made: worn, live: this })
    coats.make(`${this.id} close`, { key: this.made.key, pad: this.id, does: 'close' }).catch(() => {})
    coats.changed(name)
  }

  // free lets go of its pictures, once something else shows.
  free() {
    for (const sheet of Object.values(this.found.maps)) sheet?.dispose?.()
  }

  async ask(does, more) {
    try {
      const { patches } = await this.coats.make(`${this.id} ${++this.told}`, { key: this.made.key, pad: this.id, does, ...more })
      for (const { at, maps } of patches) {
        for (const [key, part] of Object.entries(maps)) this.found.maps[key]?.patch(at, part)
        this.patched?.(at)
      }
    } catch (error) {
      this.lost = error.message
      throw error
    }
  }
}

const glowing = (layers) => layers.some((layer) => layer.glow || (layer.layers && glowing(layer.layers)))

// blankOf is what an object is painted with, but for the strokes that are live.
const blankOf = (runs) => JSON.stringify(runs?.map(({ coat, square, joined }) => [coat ?? null, square ?? 0, Boolean(joined)]), (_, value) => {
  if (!value?.live) return value
  const { strokes: __, full: ___, ...rest } = value
  return rest
})
