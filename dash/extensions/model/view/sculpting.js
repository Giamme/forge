// sculpting.js: a brush in a hand. Under the pointer a ring lies on the surface; a press sets the brush down there, and what
// it does shows at once, in the drawn mesh itself (held.js). When it comes up the stroke is one more in the last `sculpt`
// change of the object, as one step: a readable one, of a few places, which gives the same body to the last bit.
import { html, nothing, svg } from '../~kit/html.js'
import { change } from '../doc/edit.js'
import { BRUSHES, HOLDS, KEEPERS, close, dab, deepOf, goOn, grainAt, mostKept, start } from '../geo/brush.js'
import { LARGEST } from '../geo/limits.js'
import { blankSay, reliefOf } from '../geo/picture.js'
import { formOf } from '../geo/riding.js'
import { leanOf, thrown } from '../geo/stamp.js'
import { RAD, add, aimed, clamp, cross, distance, dot, moved, mul, sub, tangent } from '../geo/vec.js'
import { ACROSS, FACE, RIM, TOP, calmed, drapedOver, dyed } from './draped.js'
import { onPlane } from './gesture.js'
import { idle } from './soon.js'

// LEVELS are what a brush works on, from all of a body to its skin: with one before the last what is finer than that rides on top.
// each is how long that is, as a part of the body.
export const LEVELS = [
  { title: 'Large forms', part: 1 / 9 },
  { title: 'Middle forms', part: 1 / 18 },
  { title: 'Small forms', part: 1 / 36 },
  { title: 'Folds', part: 1 / 72 },
  { title: 'Fine detail', part: 0 },
]
const ALL = LEVELS.length - 1

// size is how many pixels of the view a brush reaches, and wide how many metres where somebody has said that. file is the picture that is stamped, tile one that is laid again and again in the place of a pattern. along says that a drag prints
// one after the other, and does not turn and size one print; bare that only the form shows, without what rides on it.
export const USUAL = { brush: 'draw', size: 64, wide: null, strength: 1, falloff: null, mirror: [], less: false, detail: null, pattern: 'pores', grain: null, file: null, tile: null, turned: 0, along: false, spacing: null, scatter: 0, vary: 0, follow: true, ground: null, round: false, level: ALL, bare: false }
export const MASK = 'mask' // the mark that keeps brushes off, and the brush that paints it
const APART = 0.3 // of its radius: how far the places of a stroke that are written down lie from one another
const ENOUGH = 4 // edges that a brush wants within its radius,
const LEAST = 1.6 // and with how many it does hardly anything
const MOST = LARGEST / 2 // faces of a mesh that is made finer for a brush
const AWAY = 9 // px that a print is dragged before that turns and sizes it
const FULL = `The body has nearly the ${LARGEST.toLocaleString('en')} faces that one may have, and there is no room for more. A larger Detail, in More about the brush, takes fewer of them`
const WORK = 11 // ms of a picture that brushing may take before it is drawn,
const MUCH = 400 // and the most where the picture itself takes longer: without a graphics card prints would wait for pictures alone
const LATE = 700 // ms after which a brush that is up, and not done, says what it is at

// lackSay tells of a print on a mesh that is too coarse for its picture (lackOf in geo/picture.js), on a body of so many faces.
const lackSay = ({ shows, needs, faces }, has) => `Only about ${Math.round(shows * 100)} % of what goes up and down in the picture shows, as the mesh is too coarse for it. ${has + faces < LARGEST ? `A Detail of ${Number(needs.toPrecision(2))} m, in More about the brush, shows all of it` : 'All of it takes more faces than one may have: make the print larger, or take a picture with less in it'}`

// LABELS are what the brushes are called.
export const LABELS = { draw: 'Draw', clay: 'Clay', inflate: 'Inflate', layer: 'Layer', crease: 'Crease', pinch: 'Pinch', smooth: 'Smooth', flatten: 'Flatten', scrape: 'Scrape', fill: 'Fill', pattern: 'Pattern', stamp: 'Stamp', grab: 'Grab', snake: 'Pull out', twist: 'Twist', grow: 'Grow', mask: 'Mask' }

// short gives a number so many digits after the point as something of that size needs: a place on a stroke is told to a
// fiftieth of its radius.
export const digitsFor = (size) => clamp(Math.ceil(-Math.log10(Math.max(size, 1e-9) / 50)), 0, 5)
export const shortly = (list, digits) => list.map((n) => Math.round(n * 10 ** digits) / 10 ** digits || 0)
// tidied is a length to three digits.
export const tidied = (n) => Number(n.toPrecision(3))

// grown has strokes go on the last change where that has some, and be one of their own where it has not.
export function grown(modifiers = [], strokes) {
  const last = modifiers.at(-1)
  if (last?.kind === 'sculpt') return [...modifiers.slice(0, -1), { ...last, strokes: [...last.strokes, ...strokes] }]
  return [...modifiers, { kind: 'sculpt', strokes }]
}

// saidBy is a stroke as it begins, of what is set: only what is not as usual. less turns it the other way round.
// keep is the size of what rides on the form that is worked on.
export function saidBy(own, brush, radius, { less = false, masked = false, keep = null } = {}) {
  const about = BRUSHES[brush]
  const out = { brush, radius: tidied(radius) }
  let strength = brush === own.brush ? own.strength : 1
  // What has no other way round has a brush that does the opposite.
  if (less && about.least === 0) out.brush = { fill: 'scrape', scrape: 'fill' }[brush] ?? brush
  else if (less) strength = -strength
  if (strength !== 1 && !about.holds && !about.moves) out.strength = strength
  if (about.falloff && own.falloff && own.falloff !== about.falloff) out.falloff = own.falloff
  if (own.mirror.length) out.mirror = [...own.mirror]
  if (keep && KEEPERS.includes(out.brush)) out.keep = keep
  else if (own.detail !== null && brush !== 'smooth') out.detail = own.detail
  Object.assign(out, brush === 'pattern' ? laidOf(own) : brush === 'stamp' ? printOf(own) : {})
  if (masked) out.mask = { not: { mark: MASK } }
  return out
}

// laidOf is what a pattern is of, and printOf what a stamp prints and how, of what is set.
function laidOf({ pattern, tile, turned, ground, grain }) {
  const what = tile ? { file: tile, ...(turned ? { turn: turned } : {}), ...(ground === null ? {} : { ground }) } : pattern === 'pores' ? {} : { pattern }
  return grain ? { ...what, size: grain } : what
}

function printOf({ file, turned, ground, round, along, spacing, scatter, vary, follow }) {
  const one = { file, ...(turned ? { turn: turned } : {}), ...(round ? { falloff: 'flat' } : {}), ...(ground === null ? {} : { ground }) }
  return along ? { ...one, ...(spacing === null ? {} : { spacing }), ...(scatter ? { scatter } : {}), ...(vary ? { vary } : {}), ...(follow ? {} : { follow }) } : one
}

export class Sculpting {
  constructor(ways) {
    this.ways = ways
    this.studio = ways.studio
    this.stroke = null
    this.late = null // a stroke whose brush is up, while the last of its prints are pressed in: `ending` waits for that
    this.ending = null
    this.isAtIt = false // while it is just being worked on, and written down
    this.queue = [] // where the pointer has been since the last picture
    this.rested = null // when it was done with its share of the last picture, where there is more to do
    this.since = null // since when there is, and what was said of that
    this.at = null // where the ring lies
    this.coarse = null // why a brush does nothing here: { edge, faces }
    this.ready = null // of what surface the form is at hand that the next stroke works on
    if (!this.studio.images) this.studio.findImages().then(() => this.studio.draw('panes'), () => {})
    this.changed()
  }

  get own() {
    return this.ways.set.sculpt
  }

  get stage() {
    return this.studio.stage
  }

  get held() {
    return this.ways.held
  }

  get masked() {
    return this.held?.state?.layers.has(`mark ${MASK}`) ?? false
  }

  // brush is what is in the hand now: Shift smooths for as long as it is held.
  get brush() {
    return this.ways.keys.shift && this.own.brush !== MASK ? 'smooth' : this.own.brush
  }

  // less says whether it does the opposite now.
  get less() {
    return this.own.less !== (this.ways.keys.ctrl || this.ways.keys.alt)
  }

  // radius is how wide the brush is on the body, in its own place: it stays as large on the screen, unless somebody has said it in metres.
  radius(hit) {
    return tidied(this.ways.reach(this.stage.pixel(hit.place)) / hit.copy.size)
  }

  // ---- the picture that is pressed in

  // file is the one that the brush in the hand works with, or null.
  get file() {
    const { brush, own } = this
    return brush === 'stamp' ? own.file : brush === 'pattern' ? own.tile : null
  }

  // picture is that as heights: null while it is read, or where it cannot be.
  get picture() {
    const found = this.file && this.studio.heights.of(this.file)
    return found && !found.wrong ? found : null
  }

  // land has a picture that somebody let go of over the body be the one that is stamped.
  land(_at, file) {
    this.ways.change({ brush: 'stamp', file })
    this.ways.says('Press where it shall be, and drag to turn and size it')
  }

  // lacks says what keeps the brush from working because of its picture, or null.
  get lacks() {
    const { brush, file, own, studio } = this
    if (brush === 'stamp' && !file) return 'Choose a picture to stamp first'
    if (!file) return null
    const found = studio.heights.of(file)
    if (!found) return 'The picture is being read: one moment'
    return found.wrong ?? (reliefOf(found, { ground: own.ground, again: brush === 'pattern' }).isBlank ? blankSay(file) : null)
  }

  // ---- what it works on

  // keep is the size of all that rides on top, in the body's own place, or null where the brush works on all of it.
  get keep() {
    const { level } = this.own
    const { state } = this.held ?? {}
    if (level >= ALL || !state) return null
    return Number(Math.max(Math.min(this.held.long * LEVELS[level].part, mostKept(state) * 0.95), state.edge * 2).toPrecision(2))
  }

  // bares says whether the view shows the form alone: only for a brush that works on it.
  get bares() {
    return this.own.bare && this.keep !== null && (KEEPERS.includes(this.own.brush) || this.own.brush === MASK)
  }

  // changed is told that the tools are set in another way, or that the body is another one.
  changed() {
    const { held, file, studio } = this
    // Read before the pointer comes to the body.
    if (file) studio.heights.of(file)
    if (this.stroke || !held?.state) return
    held.plainly(this.bares ? this.keep : null)
    this.prepare()
  }

  // settle is asked before the view shows the scene.
  settle() {
    if (this.shown === this.held.state) return
    this.shown = this.held.state
    this.changed()
  }

  // prepare finds the form that the next stroke works on while nobody waits for it.
  prepare() {
    const { held, keep } = this
    const { state } = held
    if (keep === null) return
    const axes = this.own.mirror.map((axis) => 'xyz'.indexOf(axis)).sort()
    const key = `${keep} ${axes} ${held.key} ${state.worked}`
    if (key === this.ready) return
    this.ready = key
    idle(() => this.ready === key && !this.stroke && held.state === state && formOf(state, keep, axes))
  }

  // ---- the pointer

  point(at) {
    if (this.stroke) return
    this.at = at && this.held?.touch ? this.held.meet(at.x, at.y) : null
  }

  // press sets the brush down, and answers whether there is something to set it on.
  press({ x, y, pressure = 1 }) {
    this.hurry()
    const { held, studio } = this
    const there = held.ready(true)
    const hit = held.meet(x, y)
    this.at = hit
    if (!hit) return false
    if (!there) {
      this.ways.says('It is being made anew: one moment')
      return true
    }
    const { brush, less, lacks, keep } = this
    const radius = this.radius(hit)
    this.coarse = null
    if (lacks) return this.ways.says(lacks), true
    if (brush === MASK) this.stroke = new Masking(this, hit, radius, less)
    else {
      const said = this.leaning(saidBy(this.own, brush, radius, { less, masked: this.masked, keep }), hit)
      const bad = this.tooCoarse(hit, radius, said)
      if (bad) return this.draw(), true
      this.stroke = brush === 'stamp' && !this.own.along ? new Printing(this, hit, radius, said) : new Stroke(this, hit, radius, said)
    }
    studio.doc.hand = true // what somebody else writes comes in when the brush is up
    try {
      this.stroke.begin(pressure)
    } catch (error) {
      this.release(true)
      studio.fail(error)
      return true
    }
    this.draw()
    return true
  }

  // leaning has prints along a drag that do not go with it stand upright as it is seen.
  leaning(said, hit) {
    if (said.brush !== 'stamp' || !this.own.along || this.own.follow) return said
    const { looks, copy } = this.calm(hit, said.radius)
    const turn = Math.round((this.own.turned + leanOf(looks, aimed(copy.back, [0, 1, 0]))) * 10) / 10
    return turn ? { ...said, turn } : said
  }

  move(x, y, pressure = 1) {
    if (!this.stroke) return // it was taken back while the button is still down
    this.queue.push({ x, y, pressure })
    this.stage.wake()
  }

  // work is asked before each picture: the brush goes where the pointer went since the last one, and what is left of the time is for
  // prints that wait to be pressed in.
  work(all = false) {
    const { stroke, queue } = this
    if (!stroke || !(queue.length || stroke.waits)) return
    const end = performance.now() + this.share()
    const isOver = () => performance.now() >= end
    try {
      while (queue.length && (all || !isOver())) stroke.go(queue.shift(), !queue.length)
      if (stroke.waits && !all) stroke.goOn(isOver)
      stroke.show()
      this.at = stroke.ring ?? this.at
    } catch (error) {
      this.release(true)
      this.studio.fail(error)
      return
    }
    this.goesOn(stroke)
    if (queue.length || stroke.waits) requestAnimationFrame(() => this.stage.wake())
  }

  // goesOn is told that a stroke has had its share of a picture. Where it has had some of those, and there is more to do, it says how far
  // it is: nobody would know whether anything still comes.
  goesOn(stroke) {
    const { ways, since: was } = this
    const now = performance.now()
    this.rested = stroke?.waits ? now : null
    this.since = this.rested && (was ?? { from: now, said: null })
    if (!this.since && was?.said && ways.told === was.said) ways.says(null) // all that the brush asked for so far is there
    if (!this.since || now - this.since.from < LATE) return
    const said = stroke.progress
    if (said !== this.since.said) ways.says((this.since.said = said))
  }

  // share is how long the work may take before the next picture: as long as the last one took, so that half of the time at the least is for
  // the prints that wait.
  share() {
    return this.rested === null ? WORK : clamp(performance.now() - this.rested, WORK, MUCH)
  }

  // release has the brush come up: what it did is in the model then, or a moment later where prints still wait. If it is lost it is
  // taken back, also in that moment.
  release(lost = false) {
    const stroke = this.stroke ?? this.late
    if (!stroke) return
    if (!lost) this.work(true)
    if (!lost && this.stroke !== stroke) return // it went wrong on its last way, or is ending already
    this.stroke = null
    this.queue = []
    this.late = stroke
    if (lost) {
      stroke.undo()
      this.ended()
    } else if (!this.end(WORK)) {
      this.ending = new Promise((done) => (this.told = done))
      this.later()
    }
    this.draw()
  }

  // end goes on with a stroke whose brush is up, and answers whether it is in the model now.
  end(ms) {
    const { late: stroke, studio } = this
    const until = performance.now() + ms
    let isDone = true
    this.isAtIt = true
    try {
      isDone = stroke.end(() => performance.now() >= until)
    } catch (error) {
      stroke.undo()
      studio.fail(error)
    } finally {
      this.isAtIt = false
    }
    if (isDone) this.ended()
    return isDone
  }

  ended() {
    const { told, late, since, ways } = this
    // What was printed is to be seen without the next one over it, until the pointer moves.
    if (late.said?.brush === 'stamp') this.at = null
    if (since?.said && ways.told === since.said) ways.told = null
    Object.assign(this, { late: null, ending: null, told: null, rested: null, since: null })
    this.studio.doc.hand = Boolean(this.stroke)
    this.prepare()
    this.draw()
    told?.()
  }

  // later goes on with it from picture to picture. It goes by the clock: a page that nobody sees gets no pictures.
  later() {
    const { late } = this
    setTimeout(() => {
      if (this.late !== late || this.end(this.share())) return
      this.goesOn(late)
      this.stage.wake()
      this.later()
    })
  }

  // hurry has all of it be done at once, for what comes next.
  hurry() {
    while (this.late && !this.isAtIt) this.end(Infinity)
  }

  cancel() {
    this.hurry()
    this.release(true)
  }

  draw() {
    this.stage.wake()
    this.studio.draw('panes')
  }

  // ---- how fine the mesh is

  // tooCoarse says so where a brush finds hardly a point under it, and keeps what mesh would do.
  tooCoarse(hit, radius, said) {
    if (said.detail || (BRUSHES[said.brush].finer && said.detail !== 0)) return false
    if (radius / (grainAt(this.held.state, hit.at) || 1e-9) >= LEAST) return false
    this.coarse = this.finer(radius)
    return true
  }

  // finer is a mesh that a brush of this width can work on: { edge, faces, kind }, told in the body's own place.
  finer(radius) {
    const { state, raw } = this.held
    const edge = tidied(Math.max(radius / ENOUGH, Math.sqrt(state.area / MOST)))
    const faces = state.area / (edge * edge)
    const round = 10 ** Math.floor(Math.log10(faces) - 1)
    return { edge, faces: Math.round(faces / round) * round, kind: raw?.open ? 'finer' : 'remesh' }
  }

  // refine gives the body a mesh that is fine enough for the brush: it says of what kind and why where that is asked for.
  refine() {
    const { held, studio } = this
    const { edge, kind } = this.coarse ?? this.finer(this.ways.reach(this.stage.pixel(this.ways.middle())) / (held.copies()[0]?.size ?? 1))
    const { modifiers = [] } = held.object
    // One that is the last still can be made finer itself.
    const before = modifiers.at(-1)?.kind === kind ? modifiers.slice(0, -1) : modifiers
    this.coarse = null
    studio.edit(`Finer mesh for ${held.name}`, (scene) => change(scene, held.name, { modifiers: [...before, { kind, edge }] }))
  }

  // ---- what is written

  // write puts a stroke at the end of what is done to the body, or to the form that is worked on.
  write(title, strokes) {
    const { held, studio } = this
    const { name, form } = held
    if (!held.object) throw new Error(`${name} is not there any more, and what the brush did last went with it`)
    studio.edit(title, (scene) => {
      const { forms, modifiers } = held.object
      return change(scene, name, form === null ? { modifiers: grown(modifiers, strokes) } : { forms: { ...forms, [form]: { ...forms[form], modifiers: grown(forms[form].modifiers, strokes) } } })
    })
  }

  // ---- over the view

  over() {
    const { at, held, own } = this
    if (!at || !held?.touch) return nothing
    const { brush, less } = this
    const radius = this.stroke?.radius ?? this.radius(at)
    const tone = brush === 'smooth' ? 'even' : less ? 'less' : 'more'
    if (brush === 'stamp' && this.file) return this.sheet(at, this.stroke)
    const line = (spots) => (spots.length > 2 ? `M${spots.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z` : '')
    const own_ = line(held.ring(at, radius))
    const inner = line(held.ring(at, radius * clamp(own.strength / 2, 0.08, 1), 32))
    const spot = this.stage.spot(moved(at.copy.matrix, at.at))
    return svg`${this.others(at, radius).map((spots) => svg`<path class="ring far" d=${line(spots)}/>`)}<path class="ring halo" d=${own_}/><path class="ring ${tone}" d=${own_}/><path class="ring in ${tone}" d=${inner}/>${spot ? svg`<circle class="ring-dot ${tone}" cx=${spot[0]} cy=${spot[1]} r="1.75"/>` : nothing}`
  }

  // sheet is the rim of a print as it would lie there, with a mark at its upper side, and that of each on another side.
  sheet(hit, stroke) {
    const how = [stroke?.radius ?? this.radius(hit), stroke?.turn ?? this.own.turned]
    const rimOf = (spots) => {
      const rim = RIM.map((n) => spots[n]).filter(Boolean)
      return rim.length < 3 ? null : `M${rim.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`
    }
    const spots = this.seen(hit.copy, this.cloth(hit, ...how), false)
    const line = rimOf(spots)
    if (!line) return nothing
    const others = this.mirroredCloths(hit, ...how).map((cloth) => rimOf(this.seen(hit.copy, cloth))).filter(Boolean)
    const tone = this.less ? 'less' : 'more'
    const top = spots[TOP]
    return svg`${others.map((one) => svg`<path class="ring far" d=${one}/>`)}<path class="ring halo" d=${line}/><path class="ring ${tone}" d=${line}/>${top ? svg`<circle class="ring-dot ${tone}" cx=${top[0]} cy=${top[1]} r="3"/>` : nothing}`
  }

  // calm is a place of the body with where all of it looks that lies under a print there.
  calm(hit, radius) {
    return { ...hit, looks: calmed(this.near, hit.at, hit.looks, radius) }
  }

  near = (place, most) => this.held.touch.near(place, most)

  // cloth is the picture of a print as it lies on the body (draped.js). The last one is kept: the pointer does not move for each picture.
  cloth(hit, radius, turn) {
    const { picture, held } = this
    const key = [hit.at, hit.looks, radius, turn, picture?.width, picture?.height, held.key].join()
    if (this.lies?.key !== key) {
      const flat = this.calm(hit, radius)
      const way = { ...flat, ...laidAt(flat, turn) }
      this.lies = { key, way, cloth: this.laid(way, radius), others: null }
    }
    return this.lies.cloth
  }

  // mirroredCloths are those of the same print on the sides that the brush is mirrored to, left for right, as it comes out there.
  mirroredCloths(hit, radius, turn) {
    if (!this.own.mirror.length) return []
    this.cloth(hit, radius, turn)
    const { lies } = this
    const sides = this.own.mirror.join()
    if (lies.others?.sides !== sides) {
      const list = this.signs().flatMap((sign) => {
        const over = (way) => way.map((n, k) => n * sign[k])
        const near = this.near(over(lies.way.at), radius)
        if (!near) return []
        const { at, looks } = this.calm(near, radius)
        return [this.laid({ at, looks, right: tangent(over(lies.way.right), looks), up: tangent(over(lies.way.up), looks) }, radius)]
      })
      lies.others = { sides, list }
    }
    return lies.others.list
  }

  // signs are the sides that the brush is mirrored to, each as what a place is multiplied by to be there.
  signs() {
    return this.own.mirror.reduce((all, axis) => [...all, ...all.map((one) => one.map((n, k) => ('xyz'[k] === axis ? -n : n)))], [[1, 1, 1]]).slice(1)
  }

  laid({ at, looks, right, up }, radius) {
    return drapedOver(this.near, { at, looks, right, up, half: halfOf(this.picture).map((n) => n * radius) })
  }

  // seen is where the places of a cloth are in the view; null for those behind the eye, and for those that look away from it where only
  // what is to be seen is asked for.
  seen(copy, { at, looks }, fromFront = true) {
    const { stage } = this
    return Array.from({ length: at.length / 3 }, (_, n) => {
      const spot = stage.spot(moved(copy.matrix, at.subarray(n * 3, n * 3 + 3)))
      return spot && (!fromFront || dot(aimed(copy.matrix, looks.subarray(n * 3, n * 3 + 3)), stage.ray(spot[0], spot[1]).to) < 0) ? spot : null
    })
  }

  // behind says of each place of a cloth whether another object lies in front of it there. Every fourth place is looked at, which has to be
  // there for each move of a hand.
  behind(copy, { at }) {
    const many = Math.ceil(ACROSS / 2)
    const places = Array.from({ length: many * many }, (_, i) => {
      const n = (Math.floor(i / many) * ACROSS + (i % many)) * 2 * 3
      return moved(copy.matrix, at.subarray(n, n + 3))
    })
    const found = this.stage.covers(this.held.name, places)
    return Array.from({ length: ACROSS * ACROSS }, (_, n) => found[Math.floor(n / ACROSS / 2) * many + Math.floor((n % ACROSS) / 2)] !== null)
  }

  // clothes are the pictures of the print at the pointer and of all that wait to be pressed in, faintly, as they lie on the body.
  clothes() {
    const { at, held, own, picture } = this
    if (this.brush !== 'stamp' || !picture || !held?.touch) return nothing
    const face = faceOf(picture, own.ground)
    const { copy, waiting = [] } = this.stroke ?? this.late ?? {}
    const all = waiting.map((print) => ({ copy, cloth: this.waits(print) }))
    // Along a drag the next one does not come where the pointer is, but where there is room for it.
    if (at && !(this.stroke && own.along)) {
      const how = [at, this.stroke?.radius ?? this.radius(at), this.stroke?.turn ?? own.turned]
      all.push({ copy: at.copy, cloth: this.cloth(...how), isHere: true }, ...this.mirroredCloths(...how).map((cloth) => ({ copy: at.copy, cloth, isFaint: true })))
    }
    const { width, height } = this.stage
    const sheets = all.map(({ copy, cloth, isFaint, isHere }) => ({ spots: this.seen(copy, cloth), face: isFaint ? faintOf(face) : face, ...(isHere && { behind: this.behind(copy, cloth), faint: faintOf(faintOf(face)) }) }))
    const seen = sheets.length ? dyed(sheets, { width, height }) : null
    if (!seen) return nothing
    this.canvas ??= Object.assign(document.createElement('canvas'), { className: 'stamp-face' })
    const { x, y, data } = seen
    Object.assign(this.canvas, { width: seen.width, height: seen.height })
    Object.assign(this.canvas.style, { left: `${x}px`, top: `${y}px` })
    const paper = this.canvas.getContext('2d')
    if (!paper) return nothing
    paper.putImageData(new ImageData(data, seen.width, seen.height), 0, 0)
    return html`${this.canvas}`
  }

  // waits is how a print lies that waits to be pressed in.
  waits(print) {
    this.wait ??= new WeakMap()
    if (!this.wait.has(print)) {
      const { place, up, across, turn, own, aside } = print
      let hit = this.near(place, Infinity)
      if (aside) hit = this.near(thrown(hit.at, hit.looks, across, aside), Infinity)
      const { at, looks } = this.calm(hit, own)
      this.wait.set(print, this.laid({ at, looks, ...turned(looks, up, turn) }, own))
    }
    return this.wait.get(print)
  }

  // others are the rings on the sides that the brush is mirrored to.
  others(at, radius) {
    const { held } = this
    return this.signs().flatMap((sign) => {
      const near = held.touch.near(at.at.map((n, k) => n * sign[k]), radius)
      return near ? [held.ring({ ...near, copy: at.copy }, radius, 32)] : []
    })
  }
}

// laidAt is how a print lies at a place of a body: what is right and what is up on it there, told in the body's own place. It stands as
// somebody sees it in the scene, turned by so many degrees from there.
const laidAt = ({ looks, copy }, turn) => turned(looks, [0, 1, 0], turn + leanOf(looks, aimed(copy.back, [0, 1, 0])))

// turned is that for one whose upper side goes as far up as `way`, turned by so many degrees, as geo/stamp.js lays it.
function turned(looks, way, turn) {
  const north = tangent(way, looks)
  const east = cross(north, looks)
  const [cos, sin] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]
  return { right: add(mul(east, cos), mul(north, sin)), up: sub(mul(north, cos), mul(east, sin)) }
}

// halfOf is how wide and high a picture is, as parts of the radius of its print.
function halfOf(picture) {
  const { width = 1, height = 1 } = picture ?? {}
  const long = Math.max(width, height)
  return [width / long, height / long]
}

const FAINT = 0.55 // of how strongly a print shows that is being laid: one on another side, which comes of itself
const faints = new WeakMap() // what shows a picture -> the same, fainter
function faintOf(face) {
  if (!faints.has(face)) faints.set(face, face.map((n, i) => (i % 4 === 3 ? n * FAINT : n)))
  return faints.get(face)
}

const faces = new WeakMap() // a picture -> what shows it, by its ground

// faceOf shows what of a picture goes out, light, and in, dark, with its ground clear: FACE times FACE dots.
export function faceOf(picture, ground = null) {
  if (!faces.has(picture)) faces.set(picture, new Map())
  const all = faces.get(picture)
  if (!all.has(ground)) {
    const relief = reliefOf(picture, { ground })
    const dots = new Uint8ClampedArray(FACE * FACE * 4)
    for (let y = 0; y < FACE; y++) {
      for (let x = 0; x < FACE; x++) {
        const n = relief.at((x + 0.5) / FACE, 1 - (y + 0.5) / FACE, 1 / FACE)
        dots.set([n > 0 ? 255 : 20, n > 0 ? 255 : 24, n > 0 ? 255 : 28, Math.min(1, Math.abs(n)) * 215], (y * FACE + x) * 4)
      }
    }
    all.set(ground, dots)
  }
  return all.get(ground)
}

// Printing is one print that is being put down: a press puts it where the pointer is, a drag from there turns it, with its upper side
// to the pointer, and makes it as large as that is far. It is pressed in once the hand goes up.
class Printing {
  constructor(sculpting, hit, radius, said) {
    Object.assign(this, { sculpting, hit: sculpting.calm(hit, radius), radius, said, turn: sculpting.own.turned, ring: hit })
    this.from = sculpting.stage.spot(hit.place)
  }

  begin() {}
  show() {}

  undo() {
    this.stroke?.undo()
  }

  get copy() {
    return this.hit.copy
  }

  get waiting() {
    return this.stroke?.waiting ?? []
  }

  get waits() {
    return Boolean(this.stroke?.waits)
  }

  get progress() {
    return this.stroke.progress
  }

  go({ x, y }) {
    const { sculpting, hit, from } = this
    if (!from || Math.hypot(x - from[0], y - from[1]) < AWAY) return
    const { stage, own } = sculpting
    // On the plane that the body has there; where that is seen from its side, on that of the view.
    const [, , back] = stage.axes()
    const flat = aimed(hit.copy.matrix, hit.looks)
    const long = Math.hypot(...flat) || 1
    const place = onPlane(stage.ray(x, y), hit.place, Math.abs(dot(flat, back)) / long > 0.25 ? mul(flat, 1 / long) : back)
    if (!place) return
    const { right, up } = laidAt(hit, 0)
    const off = sub(moved(hit.copy.back, place), hit.at)
    const [across, high] = [dot(off, right), dot(off, up)]
    this.turn = Math.round(Math.atan2(-across, high) / RAD)
    this.radius = tidied(Math.hypot(across, high))
    this.said = saidBy({ ...own, turned: this.turn }, 'stamp', this.radius, { less: sculpting.less, masked: sculpting.masked })
  }

  end(isOver) {
    const { sculpting, hit, radius, said, turn } = this
    if (!this.stroke) {
      const lean = leanOf(hit.looks, aimed(hit.copy.back, [0, 1, 0]))
      this.stroke = new Stroke(sculpting, hit, radius, { ...said, ...(turn + lean ? { turn: Math.round((turn + lean) * 10) / 10 } : {}) })
      this.stroke.begin(1)
    }
    return this.stroke.end(isOver)
  }
}

const radiusOf = ({ radius }) => Math.max(...[radius].flat())

// Stroke is a brush that is down.
class Stroke {
  constructor(sculpting, hit, radius, said) {
    Object.assign(this, { sculpting, hit, radius, said, done: [], last: null, by: [0, 0, 0] })
    this.held = sculpting.held
    this.stage = sculpting.stage
    this.digits = digitsFor(radius)
    this.kind = HOLDS.includes(said.brush) ? BRUSHES[said.brush].holds : said.brush === 'snake' ? 'air' : 'surface'
    this.ring = hit
    this.moves = this.kind === 'surface' || this.kind === 'air'
  }

  begin(pressure) {
    const { held, hit, said, kind } = this
    const { state } = held
    const { worked } = state
    const stroke = start(state, said, { form: held.form !== null, pictures: said.file ? { [said.file]: this.sculpting.picture } : null, later: true })
    held.touch.hold()
    // How thick the body is there, for a stroke that goes into it.
    this.thick = deepOf(said) > 0 ? (held.touch.meet(sub(hit.at, mul(hit.looks, radiusOf(said) * 1e-3)), mul(hit.looks, -1))?.far ?? Infinity) : Infinity
    held.begin(stroke, worked)
    this.stroke = stroke
    const at = shortly(hit.at, this.digits)
    const from = this.stage.spot(hit.place)
    this.from = { x: from?.[0] ?? 0, y: from?.[1] ?? 0 }
    if (this.moves) this.lay(at, pressure)
    else this.done.push(dab(stroke, { at, ...(kind === 'angle' ? { angle: 0 } : kind === 'strength' ? { strength: 0 } : {}) }))
    this.show()
  }

  lay(at, pressure) {
    // A pen that is pressed less has a narrower brush, which also goes less deep.
    const radius = pressure === 1 ? this.radius : tidied(this.radius * (0.35 + 0.65 * clamp(pressure, 0, 1)))
    this.last = at
    this.rest = null
    this.done.push(dab(this.stroke, { at, radius }))
  }

  // go takes the brush to a place of the view; last says that the pointer is there still.
  go({ x, y, pressure }) {
    const { held, hit, stage, kind } = this
    if (kind === 'surface') {
      const now = held.meet(x, y, hit.copy)
      if (!now) return
      this.ring = now
      const at = shortly(now.at, this.digits)
      if (distance(at, this.last) >= this.radius * APART) this.lay(at, pressure)
      else this.rest = { at, pressure }
      return
    }
    const [, , back] = stage.axes()
    if (kind === 'air' || kind === 'by') {
      const plane = onPlane(stage.ray(x, y), kind === 'air' ? moved(hit.copy.matrix, this.last) : hit.place, back)
      if (!plane) return
      const at = moved(hit.copy.back, plane)
      if (kind === 'air') {
        const to = shortly(at, this.digits)
        this.ring = { ...hit, at: to }
        if (distance(to, this.last) >= this.radius * APART) this.lay(to, pressure)
        return
      }
      this.by = shortly(sub(at, hit.at), this.digits + 1)
      this.ring = { ...hit, at: add(hit.at, this.by) }
      this.next = { by: this.by }
    } else if (kind === 'angle') this.next = { angle: clamp(Math.round((x - this.from.x) * 0.6), -720, 720) }
    else this.next = { strength: clamp(Math.round((x - this.from.x) * 1.5) / 100, -2.6, 4) }
  }

  // show puts what was done since the last picture in the mesh that is drawn.
  show() {
    if (this.next) this.done.push(dab(this.stroke, this.next))
    this.told = this.next ?? this.told
    this.next = null
    this.held.dabbed(this.done)
    this.done = []
  }

  // waiting are the prints that are not pressed in yet (geo/stamp.js), and goOn goes on with them.
  get waiting() {
    return this.stroke?.waiting ?? []
  }

  get waits() {
    return this.waiting.length > 0
  }

  // progress says how far it is with its prints.
  get progress() {
    const { count } = this.stroke.stamp
    return count > 1 ? `${count - this.waiting.length} of ${count} prints are pressed in. Escape takes them back` : 'The print is being pressed in. Escape takes it back'
  }

  get copy() {
    return this.hit.copy
  }

  goOn(isOver) {
    this.done.push(goOn(this.stroke, isOver))
  }

  undo() {
    if (this.stroke) this.held.undo()
  }

  // end writes the stroke down, and answers whether it did: isOver() may be true before all of its prints are pressed in.
  end(isOver) {
    const { held, sculpting, rest, stroke } = this
    // It goes up where the pointer did, not a little before.
    if (this.kind === 'surface' && rest && distance(rest.at, this.last) > this.radius * 0.14) this.lay(rest.at, rest.pressure)
    this.done.push(close(stroke, isOver))
    this.show()
    if (this.waits) return false
    const still = !this.moves && !Object.values(this.told ?? {}).some((one) => [one].flat().some((n) => n))
    if (!stroke.list.length || still) {
      held.undo()
      if (this.moves) sculpting.ways.says(stroke.full ? FULL : `Nothing was done there${stroke.said.mask ? ': all of it lies under the mask' : ''}`)
      return true
    }
    const { stroke: record, full, lacks, alone } = held.end()
    if (full) sculpting.ways.says(FULL)
    else if (alone) sculpting.ways.says(`Only here: there is nothing of ${held.name} ${record.mirror.length > 1 ? `on ${alone} of the other sides` : 'on the other side'}, where the mirror has it. That stands at its pivot`)
    else if (lacks) sculpting.ways.says(lackSay(lacks, held.state.whole))
    else if (deepOf(record) >= this.thick) sculpting.ways.says(`It goes deeper than the wall, which is ${Number((this.thick * this.copy.size).toPrecision(2))} m thick there, and comes out on the other side`)
    sculpting.write(`${LABELS[record.brush]} on ${held.name}`, [record])
    held.kept()
    return true
  }
}

// Masking is the brush that paints where the others shall not go. It becomes a change of its own: what lies within some
// distance of the places that it went over.
class Masking {
  constructor(sculpting, hit, radius, less) {
    Object.assign(this, { sculpting, hit, radius, less, places: [], ring: hit })
    this.held = sculpting.held
    this.digits = digitsFor(radius)
  }

  begin(pressure) {
    this.held.masks()
    this.lay(this.hit.at, pressure)
    this.show()
  }

  lay(at, pressure) {
    const place = shortly(at, this.digits)
    this.places.push(place)
    this.held.masks(place, this.radius * (0.4 + 0.6 * clamp(pressure, 0, 1)), this.less)
  }

  go({ x, y, pressure }) {
    const now = this.held.meet(x, y, this.hit.copy)
    if (!now) return
    this.ring = now
    if (distance(now.at, this.places.at(-1)) >= this.radius * APART) this.lay(now.at, pressure)
  }

  show() {
    this.held.flush()
  }

  undo() {
    this.held.unmask()
  }

  end() {
    const { held, less, places, radius } = this
    const soft = tidied(radius * 0.4)
    const near = places.map((one) => ({ near: one, radius: tidied(radius * 0.6) }))
    const select = { ...(near.length === 1 ? near[0] : { any: near }), soft }
    this.sculpting.studio.edit(`${less ? 'Less mask' : 'Mask'} on ${held.name}`, (scene) => change(scene, held.name, { modifiers: masked(held.object.modifiers, select, less) }))
    held.awaits()
    return true
  }
}

// masked adds what a mask brush went over to the changes of an object. Several times after one another are one change.
export function masked(modifiers = [], select, less) {
  const last = modifiers.at(-1)
  const how = less ? 'less' : undefined
  const { soft, ...own } = select
  const list = own.any ?? [own]
  if (last?.kind === 'mark' && (last.name ?? MASK) === MASK && last.how === how && last.value === undefined && last.select?.soft === soft && (last.select.any || last.select.near)) {
    const { soft: _, ...before } = last.select
    return [...modifiers.slice(0, -1), { ...last, select: { any: [...(before.any ?? [before]), ...list], soft } }]
  }
  return [...modifiers, { kind: 'mark', select, ...(how ? { how } : {}) }]
}

