// ways.js: the ways to work in the view. Beside the one for whole objects there are three for the one body that is picked:
// its mesh, a brush that shapes it, and paint. Each is a hand of its own (meshing.js, sculpting.js, painting.js) that gets
// the pointer where that is on the body; all else in the view goes on as before.
import { nothing } from '../~kit/html.js'
import { sculptOf } from '../doc/pair.js'
import { find, kindOf } from '../doc/scene.js'
import { shows } from './beneath.js'
import { fitting } from './eye.js'
import { Held } from './held.js'
import { Meshing, USUAL as MESH } from './meshing.js'
import { USUAL as PAINT } from './paint-tools.js'
import { Painting } from './painting.js'
import { Sculpting, USUAL as BRUSH } from './sculpting.js'
import { Shots } from './shots.js'
import { Texturing } from './texturing.js'
import './way-signs.js'

export const WAYS = {
  objects: { title: 'Objects', icon: 'box', keys: 'Escape', about: 'Work on whole objects' },
  mesh: { title: 'Mesh', icon: 'shape-mesh', keys: 'Tab', about: 'Work on its points, edges and faces' },
  sculpt: { title: 'Sculpt', icon: 'way-sculpt', keys: 'C', about: 'Shape it with brushes' },
  paint: { title: 'Texture', icon: 'paintbrush', keys: 'P', about: 'Paint on it and layer what it is made of' },
}
const RESTS = 90 // ms
const HANDS = { mesh: Meshing, sculpt: Sculpting, paint: Painting }
const USUAL = { mesh: MESH, sculpt: BRUSH, paint: PAINT }

export class Ways {
  constructor(studio) {
    this.studio = studio
    studio.texturing = new Texturing(studio) // which layer of a texture is picked
    studio.shots = new Shots(studio) // and the small pictures of all of them
    this.way = 'objects'
    this.held = null // the body that is worked on (held.js)
    this.hand = null // and what works on it
    this.keys = { shift: false, ctrl: false, alt: false } // what is held down
    this.penned = false // whether a pen was here: then fingers only turn the view
    this.told = null // what the last press could not do, in words
    this.front = null // the object that lies in front of the body where the pointer is
    this.chosen = null // the faces that were picked in Mesh last, for paint: { name, key, choice, many }
    for (const type of ['keydown', 'keyup']) window.addEventListener(type, (event) => this.modified(event), true)
    window.addEventListener('blur', () => this.modified({}))
    // Whatever is done elsewhere in the page is done to a body that has all of the last stroke. Escape takes that back.
    const isOver = (target) => target instanceof Node && this.stage?.el.contains(target)
    for (const type of ['pointerdown', 'keydown', 'drop', 'paste']) window.addEventListener(type, ({ target, key }) => key === 'Escape' || isOver(target) || this.hurry(), true)
  }

  get stage() {
    return this.studio.stage
  }

  get on() {
    return this.way !== 'objects'
  }

  get busy() {
    return Boolean(this.hand?.stroke || this.hand?.ending)
  }

  // hurry has a stroke whose brush is up be done at once, where the last of its prints are just being pressed in.
  hurry() {
    this.hand?.hurry?.()
  }

  // waits says whether a hand is over a body whose texture is just being made ready to paint on.
  get waits() {
    const { now = null } = this.hand?.pads ?? {}
    return Boolean(now && !now.pad)
  }

  // set is how a person has the tools of each way; the page keeps it.
  get set() {
    const { studio } = this
    if (this.whole !== studio.hold) {
      this.whole = studio.hold = Object.fromEntries(Object.entries(USUAL).map(([way, usual]) => [way, { ...usual, ...studio.hold?.[way] }]))
    }
    return this.whole
  }

  // reach is how far the brush in the hand reaches, in the scene's metres, where a pixel of the view is so long: as far as somebody typed,
  // however near they look, or else as many pixels as it was drawn.
  reach(pixel) {
    const { wide, size } = this.set[this.way]
    return wide ?? size * pixel
  }

  // change sets some of the tool of the way that is on.
  change(fields) {
    const set = this.set[this.way]
    const isOther = 'less' in set && 'brush' in fields && fields.brush !== set.brush // and begins as it is: the one before was reversed
    Object.assign(set, 'size' in fields ? { wide: null } : {}, isOther ? { less: false } : {}, fields)
    this.told = null
    this.hand?.changed?.()
    this.studio.draw('panes')
    this.stage.over.draw()
  }

  // ---- which way

  // why says what keeps a body from being worked on in a way that is not for whole objects, or null.
  why(names = this.studio.picked, way = null) {
    const { studio } = this
    if (studio.readOnly) return 'Nothing can be changed here'
    if (names.length !== 1) return names.length ? 'Pick one body alone' : 'Pick a body first'
    const found = find(studio.scene, names[0])
    if (!found) return 'Pick a body first'
    const { object, path } = found
    if (!['shape', 'join', 'file'].includes(kindOf(object))) return `${object.name} has no body of its own: pick a shape, a join or a file`
    if (path.some((one) => one.join)) return `${object.name} is a part of ${path.find((one) => one.join).name}: pick that`
    if ([object, ...path].some((one) => one.locked)) return `${object.name} is locked`
    // A light mesh is worked on over its sculpt also while only that shows.
    const isBeneath = way === 'mesh' && !path.some((one) => one.hidden) && shows(studio.scene, sculptOf(studio.scene, object))
    if ([object, ...path].some((one) => one.hidden) && !isBeneath) return `${object.name} is hidden`
    return null
  }

  // go changes the way; form is the name of a form of the body that is worked on in place of the body itself.
  go(way, { form = null } = {}) {
    const { studio, stage } = this
    if (way !== 'objects') {
      const why = this.why(undefined, way)
      if (why) throw new Error(why)
    }
    const [name] = studio.picked
    if (way === this.way && (way === 'objects' || (this.held?.name === name && this.held.form === form))) return
    this.put()
    studio.gesture?.cancel()
    this.way = way
    if (way !== 'objects') {
      if (studio.clip) studio.showClip(null) // it is worked on at rest
      if (this.held?.name !== name || this.held.form !== form) {
        this.held?.dispose()
        this.held = new Held(studio, name, form)
      }
      this.hand = new HANDS[way](this)
      this.held.veil(way === 'sculpt')
      if (way !== 'sculpt') this.held.plainly(null) // only a brush works on the form alone
      studio.over = null
    } else {
      this.held?.dispose()
      this.held = null
      delete stage.el.dataset.on
    }
    stage.update()
    studio.draw()
  }

  // put lays down what is in the hand.
  put() {
    this.hand?.cancel?.()
    this.hand?.leave?.()
    this.hand = null
    this.told = null
    this.front = null
  }

  // look is asked before the page is drawn: another body that is picked meanwhile is the one to work on from then on. Where
  // there is none left it is objects again.
  look() {
    if (!this.on || this.busy) return
    const { studio } = this
    if (!studio.doc || studio.place !== 'edit' || this.why(undefined, this.way)) return this.leave()
    const { name, form, object } = this.held
    if (name !== studio.picked[0]) return this.go(this.way)
    // Where the form is gone that somebody worked into, what comes next would land in the body itself.
    if (form !== null && !object.forms?.[form]) this.leave()
  }

  leave() {
    this.put()
    this.way = 'objects'
    this.held?.dispose()
    this.held = null
    if (this.stage) {
      delete this.stage.el.dataset.on
      this.stage.update()
    }
  }

  // ---- with the view

  // before is told that the view is about to show another scene, after that it does, and work that a picture comes.
  before(world) {
    if (!this.held?.object) return void (world.holds = null)
    this.hand?.settle?.()
    this.held.before(world)
  }

  after(world) {
    if (!this.held?.object) return
    this.held.after(world)
    this.hand?.drawn?.((world.nodes.get(this.held.name) ?? []).flatMap(({ mesh }) => (mesh ? [mesh] : [])))
  }

  work() {
    this.hand?.work?.()
    this.follow()
  }

  // follow has the strip say how far the brush reaches once the eye has come nearer or gone away, and rests.
  follow() {
    if (this.way !== 'sculpt' && this.way !== 'paint') return
    const pixel = this.stage.pixel(this.middle())
    if (pixel === this.seen) return
    this.seen = pixel
    clearTimeout(this.rests)
    this.rests = setTimeout(() => this.on && this.studio.draw('panes'), RESTS)
  }

  // middle is a place of the body, for what is told where no pointer is.
  middle() {
    return this.stage.world.middleOf(this.held.name) ?? [0, 0, 0]
  }

  // fit has the view hold what is picked of the body.
  fit() {
    const { stage, hand, held } = this
    const spots = hand.places?.() ?? []
    if (!spots.length) return stage.fit([held.name])
    return stage.go(fitting(stage.goal, spots, stage.shape, 0.6), { holds: null })
  }

  says(text) {
    this.told = text
    this.studio.draw('panes')
  }

  // ---- the pointer

  modified({ shiftKey = false, ctrlKey = false, metaKey = false, altKey = false }) {
    const next = { shift: shiftKey, ctrl: ctrlKey || metaKey, alt: altKey }
    if (Object.keys(next).every((key) => next[key] === this.keys[key])) return
    this.keys = next
    if (this.on && !this.busy) this.stage.over.draw()
  }

  // press answers whether a press is for the hand of this way. Where it is not, the drag turns the view or slides it. flat
  // is the flat texture where the press was on that (flat.js).
  press(at, event, button, flat = null) {
    if (!this.on || button !== 0) return false
    if (event.pointerType === 'pen') this.penned = true
    if (event.pointerType === 'touch' && this.penned) return false
    this.modified(event)
    const had = this.told
    this.told = null
    const taken = this.hand.press({ ...at, pressure: pressed(event), flat }, event)
    if (had !== this.told) this.studio.draw('panes')
    if (taken && !flat) this.fronts()
    return taken
  }

  move(at, event, place) {
    this.modified(event)
    // Between two pictures a pen comes to many places.
    const all = event.getCoalescedEvents?.() ?? []
    for (const one of all.length ? all : [event]) this.hand.move(...Object.values(place(one)), pressed(one), one)
  }

  release(lost) {
    this.hand?.release(lost)
  }

  // drops lets go of what a hand has begun and not done yet, and says whether there was something.
  drops() {
    if (!this.hand?.begun) return false
    this.hand.drops()
    this.told = null
    this.studio.draw()
    return true
  }

  point(at, flat = null) {
    if (!this.hand) return
    this.hand.point(at, flat)
    this.fronts(Boolean(flat))
    ;(flat ?? this.stage).el.dataset.on = this.hand.at ? 'body' : 'ground'
    this.stage.over.draw()
    if (this.studio.flat?.on) this.studio.flat.over()
  }

  // fronts finds what lies in front of the body where a brush is. The brush goes through that, and whoever looks at it would think that
  // it is what gets the stroke.
  fronts(isFlat = false) {
    const { place } = (['sculpt', 'paint'].includes(this.way) && !isFlat && this.hand.at) || {}
    const front = place ? this.stage.covers(this.held.name, [place])[0] : null
    if (front === this.front) return
    this.front = front
    this.studio.draw('panes')
  }

  // click is one beside the body: on another one, which is worked on from then on, or on nothing.
  click(name, shift) {
    if (name && name !== this.held.name && !this.hand.owns?.(name)) this.studio.pick([name])
    else this.hand.click?.(shift)
  }

  enter(at, shift) {
    this.hand.twice?.(at, shift)
  }

  // handles are those of what is picked of the body, and gesture what a hand on them does.
  handles() {
    return this.hand?.handles?.() ?? null
  }

  gesture(kind, at, how) {
    return this.hand.handles?.() ? this.hand.gesture(kind, at, how) : null
  }

  // clothes are pictures that lie on the body beneath that.
  clothes() {
    return this.hand?.clothes?.() ?? nothing
  }

  // over is what the hand draws over the view.
  over() {
    return this.hand?.over?.() ?? nothing
  }
}

// pressed is how hard a pen is pressed, from 0 to 1: 1 for all that cannot say it.
const pressed = ({ pointerType, pressure }) => (pointerType === 'pen' && pressure > 0 ? pressure : 1)

