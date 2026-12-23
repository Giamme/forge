// stage.js: the view of the open model: it draws the world as the eye sees it, once something is another, and leaves it
// alone when all is still. A hand on it turns the eye, picks and moves things (hands.js); what lies over it (over.js)
// is drawn with it.
import { hex, rgba } from '../~kit/controls.js'
import { placeIn } from '../anim/clip.js'
import { filled } from '../doc/fields.js'
import { CAMERA } from '../doc/scene.js'
import { RAD, SAME, anglesOf, clamp, inverse, partsOf, product, rounded, spin } from '../geo/vec.js'
import { Vector3 } from '../vendor/three.js'
import { Eye, START, VIEWS, fitting, nearestView, round, turned, way } from './eye.js'
import { Hands } from './hands.js'
import { Over } from './over.js'
import { Painter, SAMPLES } from './painter.js'
import { Pictures } from './pictures.js'
import { World } from './world.js'

const FLIGHT = 420 // ms a flight of the eye takes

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
    this.dirty = true
    this.done = 0 // pictures in the mean that shows
    this.kept = new Map() // how each model was looked at last
    this.width = this.height = 0
    try {
      this.painter = new Painter(this.canvas)
    } catch (error) {
      // There is no WebGL: the page says so, and all but the picture works on.
      this.problem = error.message
    }
    this.pictures = new Pictures((path) => studio.library.bytes(path), () => this.update())
    this.world = new World(studio.builder, { patch: this.painter?.patch, picture: (map) => this.pictures.texture(map) })
    this.over = new Over(this, studio)
    this.hands = new Hands(this, studio)
    this.dress()
    new ResizeObserver(() => this.fitTo()).observe(el)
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

  // dress takes the colours of the theme.
  dress() {
    if (!this.painter) return
    const style = getComputedStyle(this.el)
    const token = (name, or) => {
      const parts = rgba(style.getPropertyValue(name).trim() || or)
      return parts ? hex([parts[0], parts[1], parts[2], 1]).slice(0, 7) : or
    }
    const back = token('--fd-stage-bg', '#0e1210')
    const light = parseInt(back.slice(3, 5), 16) > 128
    Object.assign(this.painter.colours, {
      back,
      grid: token('--fd-muted', '#6f7b74'),
      picked: token('--fd-route', '#8ab4f8'),
      pointed: token('--fd-route', '#8ab4f8'),
      floor: light ? '#dfe2df' : '#7d8581',
      pool: light ? '#ffffff' : '#c9d4ce',
      light: light ? 0.55 : 0.09,
    })
    this.update()
  }

  // ---- which model

  begin(doc) {
    this.through = null
    this.flight = null
    this.fresh = true
    this.pictures?.forget()
    const kept = this.kept.get(doc.folder)
    if (kept) {
      this.eye.state = kept
      this.fresh = false
    } else this.eye.state = START
    this.update()
  }

  end() {
    const { doc } = this.studio
    if (doc) this.kept.set(doc.folder, this.eye.state)
  }

  // changed is told what is another: 'picked', 'pose', or 'eye'.
  changed(what) {
    if (what !== 'picked' && what !== 'eye') this.moved = true
    this.wake()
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
    this.wake()
  }

  get ratio() {
    return this.painter.soft ? 1 : clamp(devicePixelRatio, 1, this.width * this.height > 1_600_000 ? 1.5 : 2)
  }

  // ---- the pictures

  wake() {
    this.dirty = true
    this.frame ||= requestAnimationFrame((now) => this.tick(now))
  }

  get shows() {
    const { studio } = this
    return studio.place === 'edit' && !!studio.doc && !this.lost && this.width > 0 && this.height > 0
  }

  tick(now) {
    this.frame = 0
    if (!this.shows) return
    const { studio, painter } = this
    if (this.flight) this.fly(now)
    if (studio.playing) {
      if (studio.tick(now)) this.moved = this.dirty = true
      this.ontime?.()
    }
    if (this.dirty) {
      this.dirty = false
      this.draw()
      this.done = 0
      this.calm = now
    } else if (!painter) {
      return
    } else if (now - this.calm > (painter.soft ? 350 : 90)) {
      // All is still: the light and the edges get finer from picture to picture.
      const most = painter.soft ? 12 : SAMPLES
      this.done = painter.settle(this.world, this.eye, this.options(), painter.soft ? 1 : 10, most)
      if (this.done >= most) return
    }
    this.frame ||= requestAnimationFrame((next) => this.tick(next))
  }

  options() {
    const { studio } = this
    return { grid: studio.grid, picked: studio.gesture?.quiet ? [] : studio.picked, pointed: studio.over && !studio.picked.includes(studio.over) ? [studio.over] : studio.marks }
  }

  // bring has the world be the scene that shows, in the pose that shows.
  bring() {
    const { studio, world } = this
    const { scene, mode } = studio
    if (this.scene !== scene || world.mode !== mode) {
      world.show(scene, { mode })
      this.scene = scene
      this.moved = true
    }
    world.pose(studio.pose)
    world.ghost(studio.picked) // the parts of joins, which are no bodies of their own in the picture
  }

  draw() {
    const { painter, world, eye } = this
    painter?.size(this.width, this.height, this.ratio)
    this.bring()
    if (this.fresh && world.count().objects) {
      // A model that is opened for the first time fills the view, once all of it is there.
      this.fresh = this.studio.builder.waiting.size > 0
      this.eye.state = this.fitted(null, { ...START })
    }
    this.look()
    if (painter) painter.show(world, eye, this.options(), this.moved)
    else this.camera()
    this.moved = false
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
    if (!matrix) {
      this.through = null
      return
    }
    this.eye.state = seenBy(matrix, filled(CAMERA, world.objectOf(through)), this.eye.state.far)
  }

  fitted(names, state = this.eye.state, margin) {
    const points = this.world.pointsOf(names)
    if (!points.length && names) {
      const places = names.map((name) => this.world.middleOf(name)).filter(Boolean)
      if (places.length) return { ...state, target: places[0], far: Math.max(state.far, 0.5) }
    }
    return fitting(state, points, this.shape, margin)
  }

  // go flies to another view: { turn, lift } of a named one, or a whole state.
  go(to, { fast = false } = {}) {
    this.through = null
    this.fresh = false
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

  fit(names = null) {
    this.go(this.fitted(names, this.flight?.to ?? this.eye.state, names ? 0.3 : 0.16))
  }

  flat(on = !this.eye.state.flat) {
    this.go({ flat: on }, { fast: true })
  }

  // lookThrough has the view be what a camera sees; null goes back to the eye's own.
  lookThrough(name) {
    this.flight = null
    if (!name) {
      const { state } = this.eye
      this.through = null
      this.eye.state = { ...state, fov: START.fov }
    } else this.through = name
    this.changed('eye')
    this.studio.draw()
  }

  // turn, pan and zoom are what a hand does to the eye.
  taken() {
    if (this.through) this.lookThrough(null)
    this.flight = null
    this.fresh = false
  }

  turn(dx, dy) {
    this.taken()
    this.eye.state = turned(this.eye.state, -dx * 0.36, dy * 0.36)
    this.changed('eye')
    this.tell()
  }

  pan(dx, dy) {
    this.taken()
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
    const { target, turn, lift, far, fov, flat } = this.flight?.to ?? this.eye.state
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

  // sees says whether something of these objects is in the view.
  sees(names) {
    return names.some((name) => {
      const middle = this.world.middleOf(name)
      const spot = middle && this.spot(middle)
      return !!spot && spot[0] > 0 && spot[1] > 0 && spot[0] < this.width && spot[1] < this.height
    })
  }

  // step is what things are moved by when they snap: a tenth of the grid's finest square.
  get step() {
    return 10 ** Math.floor(Math.log10(Math.max(this.eye.state.far, 1e-4) / 7)) / 10
  }

  // middle is a good place for something new: where the view looks, on the ground, or on what is there.
  middle() {
    const { target } = this.eye.state
    return [target[0], 0, target[2]].map((n) => Math.round(n / (this.step * 10)) * this.step * 10)
  }

  // picture is what the view shows as a canvas, for the chat and for files.
  async picture({ width = 960, height = Math.round(width / this.shape), ...options } = {}) {
    await this.studio.builder.ready(this.studio.scene)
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

// seenBy is the view of a camera that stands somewhere in the scene, as a state of the eye. far is how far away the
// point is that it turns about.
function seenBy(matrix, { fov }, far) {
  const { position, turn } = partsOf(matrix)
  const to = spin(turn, [0, 0, -1])
  return { target: position.map((n, k) => n + to[k] * far), far, fov, flat: false, turn: round(Math.atan2(-to[0], -to[2]) / RAD), lift: Math.asin(clamp(-to[1], -1, 1)) / RAD }
}
