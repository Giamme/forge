// stage.js: the view of the open model: it draws the world as the eye sees it, once something is another, and leaves it
// alone when all is still. A hand on it turns the eye, picks and moves things (hands.js); what lies over it (over.js)
// is drawn with it.
import { placeIn } from '../anim/clip.js'
import { rootOf } from '../anim/figure.js'
import { EMPTY, find } from '../doc/scene.js'
import { Builder } from '../geo/build.js'
import { RAD, SAME, anglesOf, clamp, inverse, isNothing, partsOf, product, rounded } from '../geo/vec.js'
import { Vector3 } from '../vendor/three.js'
import { Eye, START, VIEWS, fitting, nearestView, seenBy, turned, way } from './eye.js'
import { Hands } from './hands.js'
import { Over } from './over.js'
import { Painter, SAMPLES } from './painter.js'
import { coloursOf } from './room.js'
import { idle } from './soon.js'
import { World } from './world.js'

const FLIGHT = 420 // ms a flight of the eye takes
const EDGE = 8 // px that something has to be off the view's edge to be in it
// For how many ms a picture may be drawn: above the first, what moves is drawn at half the size, and above the second what
// is still gets no finer.
const SLUGGISH = 70
const SLOW = 250

// boned are the skeletons that are shown, by their innermost bones, and the bones that are picked: those of a picked bone
// and of a picked body that bends.
function boned({ scene, picked }) {
  const own = picked.map((name) => find(scene, name)?.object).filter((one) => one && (one.bone || one.skin))
  return [own.length ? [...new Set(own.map(({ name }) => rootOf(scene, name)).filter(Boolean))] : null, own.filter(({ bone }) => bone).map(({ name }) => name)]
}

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export class Stage {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.canvas = document.createElement('canvas')
    el.prepend(this.canvas)
    this.eye = new Eye()
    this.through = null // the name of the camera that the view looks through
    this.flight = null
    this.frame = 0
    this.moved = true // something but the eye is another since the last picture
    this.dirty = true // the last picture is no longer right
    this.marked = false // it is, but for what is picked in it
    this.small = false // it is one of half the size
    this.cost = 0 // ms that the last picture took, which shows in the frames right after it: `after` is how many more
    this.after = 0
    this.done = 0 // pictures in the mean that shows
    this.rests = false // whether the painter has other work, and the view stands still
    this.kept = new Map() // how each model was looked at last: { state, holds }
    // What the view was fitted to, { names }, or all of the model without names: in a page of another shape it is fitted
    // again. It is null once somebody came nearer or went along.
    this.holds = null
    this.reshaped = false // the page has another shape since the last picture
    this.width = this.height = 0
    this.scale = 1 // how much smaller than its own px the app draws the page, where the browser does not say so
    try {
      this.painter = new Painter(this.canvas)
    } catch (error) {
      // There is no WebGL: the page says so, and all but the picture works on.
      this.problem = error.message
    }
    this.world = new World(studio.builder, { patch: this.painter?.patch, picture: (...of) => studio.pictures.texture(...of) })
    this.over = new Over(this, studio)
    this.hands = new Hands(this, studio)
    this.dress()
    new ResizeObserver(() => this.fitTo()).observe(el)
    this.dots()
    this.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault()
      cancelAnimationFrame(this.frame)
      this.frame = 0
      this.lost = true
    })
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false
      this.painter.taken = 0
      this.update()
    })
  }

  // warm has the card make ready what every picture needs, before the first model is opened.
  async warm() {
    const { painter, studio } = this
    if (!painter || painter.programs) return
    const world = new World(new Builder(), { patch: painter.patch, picture: () => null })
    const eye = new Eye()
    try {
      world.show({ ...EMPTY, objects: [{ name: 'It', shape: 'box' }] }, { mode: 'material' })
      for (const step of painter.warming(world, eye)) {
        await new Promise(idle)
        if (studio.place !== 'wall' || this.lost) return // what is opened has it all made now
        await step()
      }
    } finally {
      world.dispose()
    }
  }

  // dress takes the colours of the theme.
  dress() {
    if (!this.painter) return
    Object.assign(this.painter.colours, coloursOf(this.el))
    this.update()
  }

  // dots has the picture drawn anew when the window comes to a screen with others.
  dots() {
    matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => {
      this.wake()
      this.dots()
    }, { once: true })
  }

  // ---- which model

  begin(doc) {
    this.through = null
    this.flight = null
    this.slow = false // whether the model is too much to draw it whole while it moves
    this.late = 0 // how many pictures in a row were late, on a graphics card
    this.heavy = false // whether the model is too much to draw it ever finer
    this.first = true // whether the card has not been given all of it yet
    const kept = this.kept.get(doc.folder)
    this.eye.state = kept?.state ?? START
    this.holds = kept ? kept.holds : { names: null }
    // One that is opened for the first time fills the view, also while more of it comes: { names, from }, what of it, and
    // the view from where. It is null once all is there, or a hand is on the view.
    this.fresh = kept ? null : { names: null, from: START }
    this.update()
  }

  end() {
    const { doc } = this.studio
    if (doc) this.kept.set(doc.folder, { state: this.eye.state, holds: this.holds })
  }

  // changed is told what is another: 'pose', 'eye', or 'picked' for what is picked and pointed at.
  changed(what) {
    if (what === 'picked') {
      this.marked = true
      return this.next()
    }
    if (what !== 'eye') this.moved = true
    this.wake()
  }

  // subject is what the picture shows, but for the marks in it and from where it is seen.
  get subject() {
    const { scene, mode, map, grid, clip, time } = this.studio
    return [scene, mode, map, grid, clip, time]
  }

  // see is told that the studio has something new, and finds out whether that is something to draw.
  see() {
    if (this.subject.every((one, i) => one === this.drawn?.[i])) this.changed('picked')
    else this.wake()
  }

  // update is told that the scene is another, or how it is drawn.
  update() {
    this.scene = null
    this.moved = true
    this.wake()
  }

  fitTo() {
    const { clientWidth, clientHeight } = this.el
    if (clientWidth === this.width && clientHeight === this.height) return
    this.width = clientWidth
    this.height = clientHeight
    this.reshaped = true
    this.wake()
  }

  // ratio is how many dots the picture has for a px of the page: those of the screen, so that it is sharp. That is less than
  // one at the app's usual interface size on many a screen.
  get ratio() {
    return clamp(devicePixelRatio * this.scale, 0.5, this.painter.soft ? 1 : this.width * this.height > 1_600_000 ? 1.5 : 2)
  }

  // ---- the pictures

  wake() {
    this.dirty = true
    this.next()
  }

  next() {
    if (this.frame) return
    this.last = Infinity
    this.frame = requestAnimationFrame((now) => this.tick(now))
  }

  // rest has the view stand still while the painter has other work.
  rest(on) {
    this.rests = on
    if (!on) this.wake()
  }

  get shows() {
    const { studio } = this
    return studio.place === 'edit' && !!studio.doc && !this.lost && this.width > 0 && this.height > 0
  }

  tick(now) {
    const took = now - this.last
    this.last = now
    this.frame = 0
    if (!this.shows || this.rests) return
    const { studio, painter } = this
    if (this.flight) this.fly(now)
    if (studio.playing) {
      if (studio.tick(now)) this.moved = this.dirty = true
      this.ontime?.()
    }
    if (this.after) this.judge(took)
    if (this.dirty) {
      this.draw(this.slow)
      this.calm = now
    } else if (this.marked) {
      this.mark()
      this.calm = now
    } else if (!painter) {
      return
    } else if (now - this.calm > (painter.soft ? 350 : 90)) {
      // All is still: the light and the edges get finer from picture to picture. Where one takes long, a page that answers
      // is worth more.
      const most = painter.soft ? 12 : SAMPLES
      if (this.small) {
        this.draw()
        this.calm = now
      } else {
        if (this.done > 1 && Math.max(painter.soft ? took : 0, painter.pace.each) > SLOW) this.heavy = true
        if (this.heavy || this.done >= most) return
        this.done = painter.settle(this.world, this.eye, this.options(), 10, most)
        if (this.done >= most) return
      }
    }
    this.frame ||= requestAnimationFrame((next) => this.tick(next))
  }

  // judge finds out what the machine can do. Without a graphics card the first number too many says so, and three good ones
  // that it is quick enough. With one it is three too many in a row: once, the page may have been at something else.
  judge(took) {
    this.after--
    this.cost = Math.max(this.cost, took)
    if (this.small) return
    if (!this.painter.soft) {
      this.late = took > SLUGGISH ? this.late + 1 : 0
      this.slow = this.late > 2
      this.heavy = false // it finds out anew each time
      return
    }
    if (this.cost > SLUGGISH || !this.after) this.slow = this.cost > SLUGGISH
    if (this.cost > SLOW || !this.after) this.heavy = this.cost > SLOW
  }

  options() {
    const { studio } = this
    // What a hand is at work on needs no line around it: that would hide its edge.
    if (studio.ways?.on) return { grid: studio.grid, picked: [], pointed: [] }
    return { grid: studio.grid, picked: studio.picked, pointed: studio.over && !studio.picked.includes(studio.over) ? [studio.over] : studio.marks }
  }

  // bring has the world be the scene that shows, in the pose that shows.
  bring() {
    const { studio, world } = this
    const { ways } = studio
    ways?.work()
    const { scene, mode, map } = studio
    if (this.scene !== scene || world.mode !== mode || world.map !== map) {
      ways?.before(world)
      world.show(scene, { mode, map })
      this.scene = scene
      this.moved = true
    }
    ways?.after(world)
    world.pose(studio.pose)
    world.ghost(studio.picked) // the parts of joins, which are no bodies of their own in the picture
    world.skeleton(...boned(studio))
  }

  // draw makes the picture anew, at half the size if it is a small one.
  draw(small = false) {
    const { painter, world, eye } = this
    Object.assign(this, { dirty: false, marked: false, small, done: 0, cost: 0, drawn: this.subject })
    painter?.size(this.width, this.height, this.ratio)
    this.bring()
    if (this.fresh && world.count().objects) {
      this.eye.state = this.goal
      if (!this.studio.builder.waiting.size) {
        this.fresh = null
        this.tell()
      }
    } else if (this.reshaped && this.holds) this.again()
    this.reshaped = false
    this.look()
    // The first picture of a model takes longer than the next one will, and so does one that needs programs which are not
    // made yet.
    const { first } = this
    if (world.count().objects && !this.studio.builder.waiting.size) this.first = false
    const programs = painter?.programs
    if (painter) painter.show(world, eye, { ...this.options(), small }, this.moved)
    else this.camera()
    this.after = painter && !first && painter.programs === programs ? 3 : 0
    this.moved = false
    this.over.draw()
  }

  // mark draws what is picked and pointed at over the picture that is there, which stays as fine as it is.
  mark() {
    const { painter, world, studio } = this
    this.marked = false
    const bones = world.skeleton(...boned(studio))
    if (world.ghost(studio.picked) || bones || (painter && !painter.mark(world, this.options()))) return this.draw(this.slow)
    this.over.draw()
  }

  // ---- the eye

  get shape() {
    return this.width / this.height || 1
  }

  // look puts the eye where the camera is that it looks through.
  look() {
    const { through, world } = this
    if (!through) return
    const matrix = world.matrixOf(through)
    if (!matrix) return this.leave()
    this.eye.state = seenBy(matrix, world.lensOf(through), this.eye.state.far)
  }

  // leave has the eye be its own again, where it is, without what the lens of a camera made soft.
  leave() {
    if (!this.through) return
    const { blur: _, focus: _focus, ...state } = this.eye.state
    this.through = null
    this.eye.state = state
  }

  // goal is where the eye will be in a moment: where it flies to, or where all of a model that was just opened is seen.
  get goal() {
    const { fresh } = this
    if (fresh && this.world.count().objects) return this.fitted(fresh.names, { ...fresh.from })
    return this.flight?.to ?? this.eye.state
  }

  // stay has the view stay as the person has it, also when more comes that would fill it in another way.
  stay() {
    if (!this.fresh) return
    this.eye.state = this.goal
    this.fresh = null
    if (!this.world.count().objects) this.holds = null // the first thing in an empty model is not all there will be
  }

  fitted(names, state = this.eye.state, margin = names ? 0.3 : 0.16) {
    const points = this.world.pointsOf(names)
    if (!points.length && names) {
      const places = names.map((name) => this.world.middleOf(name)).filter(Boolean)
      return places.length ? { ...state, target: places[0], far: Math.max(state.far, 0.5) } : state
    }
    return fitting(state, points, this.shape, margin)
  }

  // again fits the view once more to what it holds, from where it is or will be in a moment.
  again() {
    const { names } = this.holds
    if (this.flight) this.flight.to = this.fitted(names, this.flight.to)
    else this.eye.state = this.fitted(names)
    this.tell()
  }

  // go flies to another view: { turn, lift } of a named one, or a whole state. holds is what that one was fitted to.
  go(to, { fast = false, holds = 'far' in to ? null : this.holds } = {}) {
    this.leave()
    if (this.fresh && !('far' in to)) {
      this.fresh.from = { ...this.fresh.from, ...to }
      return this.changed('eye')
    }
    this.fresh = null
    this.holds = holds
    const next = { ...this.eye.state, ...to }
    if (fast || still() || !this.shows) {
      this.eye.state = next
      this.flight = null
    } else this.flight = { from: this.eye.state, to: next, at: performance.now() }
    this.changed('eye')
    this.tell()
  }

  fly(now) {
    const { from, to, at } = this.flight
    const part = clamp((now - at) / FLIGHT, 0, 1)
    this.eye.state = part >= 1 ? to : way(from, to, 1 - (1 - part) ** 3)
    if (part >= 1) {
      this.flight = null
      this.tell()
    }
    this.dirty = true
  }

  view(name) {
    const { turn, lift } = VIEWS[name]
    // Straight at a side there is no perspective to judge by: the view is flat, as on a drawing.
    this.go({ turn: name === 'top' || name === 'bottom' ? 0 : turn, lift })
  }

  // fit has the view hold some objects, or all, from where it is or from a side, { turn, lift }. What is not there yet it
  // holds once that has come.
  fit(names = null, side = null) {
    this.bring()
    this.leave()
    const from = { ...(this.fresh?.from ?? this.flight?.to ?? this.eye.state), ...side }
    const holds = { names }
    if (!this.fresh && (!this.studio.builder.waiting.size || this.world.pointsOf(names).length)) return this.go(this.fitted(names, from), { holds })
    Object.assign(this, { flight: null, fresh: { names, from }, holds })
    this.changed('eye')
  }

  flat(on = !this.eye.state.flat) {
    this.go({ flat: on }, { fast: true })
  }

  // lookThrough has the view be what a camera sees; null goes back to the eye's own.
  lookThrough(name) {
    this.flight = null
    this.holds = null
    if (!name) {
      this.leave()
      this.eye.state = { ...this.eye.state, fov: START.fov }
    } else this.through = name
    this.changed('eye')
    this.studio.draw()
  }

  // turn, pan and zoom are what a hand does to the eye. Who only turns it still looks at the same.
  taken() {
    if (this.through) this.lookThrough(null)
    this.flight = null
    this.fresh = null
  }

  turn(dx, dy) {
    this.taken()
    this.eye.state = turned(this.eye.state, -dx * 0.36, dy * 0.36)
    this.changed('eye')
    this.tell()
  }

  pan(dx, dy) {
    this.taken()
    this.holds = null
    const { state } = this.eye
    const k = (2 * Math.tan((state.fov * RAD) / 2) * state.far) / this.height
    const [right, up] = this.axes()
    this.eye.state = { ...state, target: state.target.map((n, i) => n - right[i] * dx * k + up[i] * dy * k) }
    this.changed('eye')
    this.tell()
  }

  // zoom comes nearer to what is at a place of the view, by a factor.
  zoom(by, x = this.width / 2, y = this.height / 2) {
    this.taken()
    this.holds = null
    const { state } = this.eye
    const far = clamp(state.far * by, 0.004, 5000)
    const k = (2 * Math.tan((state.fov * RAD) / 2)) / this.height
    const [right, up] = this.axes()
    const [dx, dy] = [x - this.width / 2, this.height / 2 - y]
    this.eye.state = { ...state, far, target: state.target.map((n, i) => n + (right[i] * dx + up[i] * dy) * k * (state.far - far)) }
    this.changed('eye')
    this.tell()
  }

  // axes are the directions to the right, up, and towards the eye, in the scene.
  axes() {
    const m = this.eye.camera.matrixWorld.elements
    return [
      [m[0], m[1], m[2]],
      [m[4], m[5], m[6]],
      [m[8], m[9], m[10]],
    ]
  }

  // told is how the view stands, for the AI: it can look from there too.
  get told() {
    const { target, turn, lift, far, fov, flat } = this.goal
    const short = (n) => Math.round(n * 1000) / 1000
    return { target: target.map(short), turn: short(turn), lift: short(lift), far: short(far), fov, flat, name: nearestView({ turn, lift }), through: this.through }
  }

  tell() {
    this.studio.tellPicked()
  }

  // ---- places

  camera() {
    return this.eye.frame(this.shape, this.world.boxOf())
  }

  // spot is where a point of the scene is in the view: [x, y] in its pixels and how far away, or null behind the eye.
  spot(point, camera = this.eye.camera) {
    const v = (this.v ??= new Vector3()).fromArray(point).applyMatrix4(camera.matrixWorldInverse)
    const deep = -v.z
    if (!this.eye.state.flat && deep < camera.near) return null
    v.applyMatrix4(camera.projectionMatrix)
    return [((v.x + 1) / 2) * this.width, ((1 - v.y) / 2) * this.height, deep]
  }

  // size is how long one pixel is at a point of the scene.
  pixel(point) {
    const { state } = this.eye
    const deep = state.flat ? state.far : Math.max(this.spot(point)?.[2] ?? state.far, 1e-4)
    return (2 * Math.tan((state.fov * RAD) / 2) * deep) / this.height
  }

  // ray is the line of sight through a place of the view: { from, to } with a direction of length 1.
  ray(x, y, camera = this.eye.camera) {
    const near = new Vector3((x / this.width) * 2 - 1, 1 - (y / this.height) * 2, -1).unproject(camera)
    const far = new Vector3((x / this.width) * 2 - 1, 1 - (y / this.height) * 2, 1).unproject(camera)
    return { from: near.toArray(), to: far.sub(near).normalize().toArray() }
  }

  // standing is where a camera has to stand in its group to see what the view shows.
  standing(name) {
    const back = inverse(this.world.groupOf(name)) ?? SAME
    const { position, turn } = partsOf(product(back, this.eye.camera.matrixWorld.elements))
    return { position: rounded(position, 4), rotation: rounded(anglesOf(turn), 2) }
  }

  // hit is the object at a place of the view, or null: see World.hit.
  hit(x, y, how) {
    if (this.studio.place !== 'edit') return null
    return this.world.hit(this.eye.camera, (x / this.width) * 2 - 1, 1 - (y / this.height) * 2, how)
  }

  // covers says of places of the scene which other object than `name` lies in front of each in the view: see World.covers.
  covers(name, places) {
    return this.world.covers(this.eye.camera, name, places)
  }

  // sees says whether something of these objects is in the view.
  sees(names) {
    return names.some((name) => {
      const middle = this.world.middleOf(name)
      const spot = middle && this.spot(middle)
      return !!spot && spot[0] > 0 && spot[1] > 0 && spot[0] < this.width && spot[1] < this.height
    })
  }

  // meet has the view hold objects that came in: it draws back a little when they reach out of it, and goes to them when
  // that is not enough, or when they are too small to see.
  meet(names) {
    this.bring()
    const box = this.world.boxOf(names)
    if (isNothing(box) || !this.shows) return
    const state = this.goal
    const whole = this.fitted(names, state, 0.3)
    if (whole.far < state.far * 0.06) return this.go(whole, { holds: { names } })
    const { holds } = this
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => box.min.map((n, k) => ((i >> k) & 1 ? box.max[k] : n)))
    for (const wider of [1, 1.12, 1.25, 1.4, 1.6, 1.8, 2.1]) {
      const next = { ...state, far: state.far * wider }
      const camera = new Eye(next).frame(this.shape)
      const seen = corners.every((corner) => {
        const spot = this.spot(corner, camera)
        return spot && spot[0] > EDGE && spot[1] > EDGE && spot[0] < this.width - EDGE && spot[1] < this.height - EDGE
      })
      if (seen) return wider > 1 ? this.go(next, { holds }) : undefined
    }
    this.go({ ...whole, far: Math.max(whole.far, state.far) }, { holds })
  }

  // step is what things are moved by when they snap: a tenth of the grid's finest square.
  get step() {
    return 10 ** Math.floor(Math.log10(Math.max(this.goal.far, 1e-4) / 7)) / 10
  }

  // middle is a good place for something new: where the view looks, on the ground, or on what is there.
  middle() {
    const { target } = this.goal
    return [target[0], 0, target[2]].map((n) => Math.round(n / (this.step * 10)) * this.step * 10)
  }

  // focus has the keys go to the view.
  focus() {
    this.el.focus({ preventScroll: true })
  }

  // picture is what the view shows as a canvas, for the chat and for files.
  async picture({ width = 960, height = Math.round(width / this.shape), ...options } = {}) {
    const { builder, pictures, scene } = this.studio
    await Promise.all([builder.ready(scene), pictures.ready(scene)])
    await builder.coats?.ready(scene)
    this.scene = null
    this.bring()
    this.look()
    this.camera()
    const canvas = this.painter.picture(this.world, this.eye, { width, height, ...options })
    this.update()
    return canvas
  }

  get time() {
    const { studio } = this
    const clip = studio.scene?.clips[studio.clip]
    return clip ? placeIn(clip, studio.time) : 0
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.world?.dispose()
    this.painter?.dispose()
  }
}
