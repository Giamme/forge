// map.js: the map as one uses it: it draws the scene where the view stands, says what is under the pointer, and goes
// where it is told. It holds no knowledge of the project: what is lit, picked or marked the studio says.
import { nowIn } from '../map/crowds.js'
import { fileOf } from '../map/things.js'
import { stage } from '../~kit/stage.js'
import { between, cameraOf, DEEPEST, LOWEST, standsFor } from './camera.js'
import { readColours } from './colours.js'
import { dots } from './dots.js'
import { fly } from './fly.js'
import { Lights } from './lights.js'
import { Painter, shows } from './paint.js'
import { ordered, Solid } from './solid.js'

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const CLICK = 4 // a press that moves less is a click
const NEAR = 460 // how wide a file's card is, in pixels, when one is so near that it shows what is in it
const LARGEST = 4.2 // and how large the units of a function's card get
const alike = (a, b) => a.x === b.x && a.y === b.y && a.zoom === b.zoom
// overOf is what a part is in, by its name alone.
const overOf = (id) => (fileOf(id) !== id ? fileOf(id) : id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '')

export class MapView {
  // on: {look() -> how the map is painted now, pick(part, {add}), road(roads), hover(under, event, news), leave(),
  //      open(part), near(file), menu(under, event), moved()}
  constructor(el, on = {}) {
    this.el = el
    this.on = on
    this.canvas = el.appendChild(document.createElement('canvas'))
    this.canvas.setAttribute('aria-hidden', 'true')
    this.painter = new Painter(this.canvas)
    this.solid = new Solid(this.canvas, this.painter.ctx)
    this.lights = new Lights(el)
    this.camera = cameraOf() // from where one looks: from above, until the map stands up
    this.colours = readColours()
    this.scene = null
    this.look = {}
    this.hover = null
    this.last = null // where the pointer was last
    this.fingers = new Set()
    this.free = { top: 0, right: 0, bottom: 0, left: 0, foot: 0 } // how much of each edge something else lies over; foot is that at the left of the lower one
    this.whole = null // the part that was fitted into the view, or several, until somebody moves it
    this.aim = null // where the view was last sent to: (camera) => {x, y, zoom}, as the map may turn meanwhile
    this.goal = null // and where that is with the camera there is; null once somebody turned the map around what they see
    this.hands = 0 // how often somebody moved the view themselves
    this.sent = null // what the view was last sent to: the parts it shows whole, else the view itself
    // First what is not the stage's: two fingers on a trackpad move the map, and nobody falls into a file.
    el.addEventListener('wheel', (event) => this.wheel(event), { capture: true, passive: false })
    this.stage = stage(el, document.createElement('div'), { least: 0.02, most: 1e8, wheel: 'zoom', changed: () => this.moved() })
    el.addEventListener('pointerdown', (event) => this.down(event))
    el.addEventListener('pointermove', (event) => this.over(event))
    el.addEventListener('pointerleave', () => {
      this.last = null
      this.leave()
    })
    for (const name of ['pointerup', 'pointercancel']) window.addEventListener(name, (event) => this.fingers.delete(event.pointerId))
    el.addEventListener('dblclick', (event) => this.twice(event))
    // Whoever goes by keys has left the pointer lying somewhere: what the map brings under it means nothing.
    el.addEventListener('keydown', () => {
      this.last = null
      this.leave()
    }, { capture: true })
    // The right button also moves a map that stands up: some systems ask for the menu when it goes down, others when it
    // comes up. Where it stood still in between, the menu is what was meant.
    el.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      if (event.button !== 2 || this.camera.flat) return this.on.menu?.(this.under(event), event)
      if (!this.asks) return undefined
      if (!this.fingers.size) return this.on.menu?.(this.under(event), event)
      window.addEventListener('pointerup', (up) => this.asks && this.on.menu?.(this.under(up), up), { once: true })
      return undefined
    })
    new ResizeObserver(() => this.fits()).observe(el)
  }

  get size() {
    return { width: this.el.clientWidth, height: this.el.clientHeight }
  }
  // clear is the part of the view that nothing lies over, and middle the place in the middle of it.
  get clear() {
    const { width, height } = this.size
    const { top, right, bottom, left } = this.free
    return { x: left, y: top, width: Math.max(80, width - left - right), height: Math.max(80, height - top - bottom) }
  }
  get middle() {
    const { x, y, width, height } = this.clear
    return [x + width / 2, y + height / 2]
  }
  // shape is how much wider than high that part is, in steps: the whole project is laid out for it.
  get shape() {
    const { width, height } = this.clear
    return Math.round(Math.min(2.2, Math.max(0.7, width / height)) * 5) / 5
  }

  // ---- drawing

  // show takes another scene. What is in the middle stays there, or a part that is named (by), and the parts go from
  // their old places to the new.
  show(scene, { smooth = true, by = null, time = 360 } = {}) {
    const old = this.scene
    // Two stops of one life have their parts in the same places.
    const at = old && !(scene.like && scene.like === old.like) ? (this.stood ?? this.anchor(by)) : null
    this.stood = null
    this.scene = scene
    // What was fitted into the view may be gone, also while it flies there.
    if (this.whole !== null && ![].concat(this.whole).some((id) => scene.atlas.standing(id).length)) this.whole = null
    this.look = this.on.look?.() ?? {} // what was said of the old one's parts holds no more
    this.morph = null
    if (at) this.hold(at)
    if (old && smooth && !still() && !document.hidden) {
      const start = performance.now()
      const morph = (this.morph = { from: old, t: 0 })
      const step = (now) => {
        if (this.morph !== morph) return
        const t = Math.min(1, Math.max(0, (now - start) / time))
        morph.t = 1 - (1 - t) ** 3
        if (t >= 1) this.morph = null
        else requestAnimationFrame(step)
        this.draw()
      }
      requestAnimationFrame(step)
    }
    this.draw()
    if (by !== null) this.rest(400)
  }

  theme() {
    this.colours = readColours()
    this.draw()
  }

  // draw paints at the next frame, once for all who ask until then.
  draw() {
    if (this.asked) return
    this.asked = requestAnimationFrame(() => {
      this.asked = 0
      this.now()
    })
  }
  now() {
    const { size } = this
    if (!this.scene || !size.width) return
    this.canvas.style.width = `${size.width}px`
    this.canvas.style.height = `${size.height}px`
    this.look = this.on.look?.() ?? {}
    const { flow } = this.look
    const t = flow && this.began ? Math.min(1, (performance.now() - this.began) / 900) : 1
    const painter = (this.drawn = this.camera.flat ? this.painter : this.solid)
    const scale = dots()
    painter.draw({ scene: this.scene, at: this.stage.at, camera: this.camera, size, scale, colours: this.colours, free: this.free, lies: flow ? (this.on.lies?.() ?? []) : [], look: { hover: this.hover?.part ?? null, calm: still(), ...this.look, flow: flow && { ...flow, t }, morph: this.morph } })
    if (t < 1 || painter.fading) this.draw()
    if (t >= 1) this.began = 0
    const { lit } = this.look
    this.lights.follow(painter.trails, lit && !still() ? [...lit.whole, lit.uses.size, lit.used.size].join(' ') : '', { size, scale })
  }
  // play sends a dot along the step of a flow that was just gone to.
  play() {
    this.began = still() ? 0 : performance.now()
  }

  moved() {
    this.draw()
    this.on.moved?.()
  }

  // ---- where the view stands

  // anchor is the smallest open folder that holds the middle of the view, or another part, and where it is on the
  // screen; hold puts the view so that it is there again. high: a card may get another shape, then its middle counts.
  anchor(by = null) {
    const id = by !== null && this.scene.atlas.get(by) ? by : this.folderAt(...this.middle)
    const box = this.box(id)
    return { id, x: box.x, y: box.y, width: box.width, high: box.height, whole: this.whole }
  }
  // keep notes that before files are opened or closed, for the scene that comes then: this one has them as they were.
  keep(by = null) {
    this.stood = this.scene ? this.anchor(by) : null
  }
  hold({ id: wanted, x, y, width, high = 0, whole = null }) {
    const { atlas } = this.scene
    const id = nowIn(atlas, wanted) ?? ''
    if (whole !== null && [].concat(whole).some((one) => atlas.get(one))) return this.fit(whole, { smooth: false })
    // A folder that is gone: the nearest over it that is there.
    let at = id
    while (at !== '' && !atlas.get(at)) at = overOf(at)
    if (at !== id || !(width > 0)) return this.fit(at, { smooth: false })
    const box = this.scene.at(at)
    const zoom = width / box.width
    const [sx, sy] = this.camera.put(box.x, box.y, this.camera.flat ? 0 : this.scene.groundOf(at))
    const lower = high ? (box.height * zoom - high) / 2 : 0
    this.stage.set({ zoom, x: x - sx * zoom, y: y - sy * zoom - (this.camera.flat ? lower : lower * this.camera.matrix[3]) })
    return undefined
  }

  // ---- the camera

  // standing says whether the map stands up, or is on its way there.
  get standing() {
    return !this.camera.flat || !!this.tilting?.to.tilt
  }
  // rise has the map stand up, or lie flat again. What fills the view goes on filling it on the way.
  rise(up = true, how) {
    this.spin(false)
    this.turn(up ? standsFor(this.shape) : { yaw: 0, tilt: 0 }, how)
  }
  // stand has it do so from the start.
  stand(from) {
    this.face(Number.isFinite(from?.yaw) && from.tilt >= LOWEST && from.tilt <= DEEPEST ? from : standsFor(this.shape))
  }
  // turn takes the camera somewhere: {yaw, tilt}. What the view was sent to goes on being what it shows, else what is in
  // its middle stays there.
  turn(to, { smooth = true, time = 720 } = {}) {
    cancelAnimationFrame(this.tilting?.asked)
    this.tilting = null
    if (!smooth || still() || document.hidden || !this.scene) return this.face(to)
    const from = { yaw: this.camera.yaw, tilt: this.camera.tilt }
    const start = performance.now()
    const tilting = (this.tilting = { to, asked: 0 })
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / time))
      const ease = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
      if (t >= 1) this.tilting = null
      this.face(t < 1 ? between(from, to, ease) : to)
      if (t < 1) tilting.asked = requestAnimationFrame(step)
    }
    tilting.asked = requestAnimationFrame(step)
    return undefined
  }
  // spread has the layers go apart, or come together on one floor.
  spread(to) {
    const { scene } = this
    const from = scene.apart
    const set = (apart) => {
      const seen = this.looked
      const low = scene.groundOf(seen.id)
      scene.apart = apart
      if (this.whole === null && !this.flying) this.centre({ ...seen, z: seen.z + scene.groundOf(seen.id) - low })
      this.fits()
    }
    cancelAnimationFrame(this.spreading)
    if (this.camera.flat || still() || document.hidden) return set(to)
    const start = performance.now()
    const step = (now) => {
      if (scene !== this.scene) return
      const t = Math.min(1, Math.max(0, (now - start) / 420))
      set(from + (to - from) * (1 - (1 - t) ** 3))
      if (t < 1) this.spreading = requestAnimationFrame(step)
    }
    this.spreading = requestAnimationFrame(step)
    return undefined
  }
  // nudge turns it a little further from where it goes to: {yaw, tilt}.
  nudge({ yaw = 0, tilt = 0 }) {
    const at = this.tilting?.to ?? this.camera
    this.spin(false)
    this.whole = this.goal = null
    this.turn({ yaw: at.yaw + yaw, tilt: Math.min(DEEPEST, Math.max(LOWEST, at.tilt + tilt)) }, { time: 260 })
  }
  face(to) {
    const { left, whole } = this
    const seen = left && whole === null && !this.flying ? this.looked : null
    this.camera = cameraOf(to)
    // On a flight that sees to it where the view stands.
    if (!this.scene || this.flying) return this.draw()
    const view = seen ? null : whole !== null ? this.viewOf([].concat(whole)) : this.aim(this.camera)
    if (!view) return this.centre(seen ?? this.looked)
    this.stage.set(view)
    if (!left) this.goal = { ...this.stage.at }
    return undefined
  }
  // looked is the place one sees in the middle of the view: {id, x, y, z}, on the sheet and how high over it. id is the
  // part whose roof is there, or the open folder whose floor. The map is turned around that: around the sheet far below,
  // what one looks at would swing out of the view.
  get looked() {
    const { scene, turned, stage } = this
    if (!scene) return { id: '', x: 0, y: 0, z: 0 }
    if (turned?.scene === scene && alike(turned.at, stage.at)) return turned.place
    const [px, py] = this.middle
    const folder = this.folderAt(px, py)
    const id = this.childAt(folder, px, py) ?? folder
    const z = id === folder ? scene.floorOf(id) : this.reach(id)[1]
    const [x, y] = this.take(px, py, z)
    return { id, x, y, z }
  }
  // centred is the view that has such a place in its middle; centre goes there, and knows the place until the view moves:
  // turned by many small steps it does not wander off.
  centred({ x, y, z = 0 }, zoom = this.stage.at.zoom, camera = this.camera) {
    const [px, py] = this.middle
    const [sx, sy] = camera.put(x, y, z)
    return { zoom, x: px - sx * zoom, y: py - sy * zoom }
  }
  centre(place) {
    this.stage.set(this.centred(place))
    this.turned = { scene: this.scene, at: { ...this.stage.at }, place }
  }
  // heightAt is how high what stands at a place of the sheet is.
  heightAt(x, y) {
    const { atlas } = this.scene
    for (let id = ''; ; ) {
      const next = atlas.get(id).parts.find((one) => {
        const box = this.scene.at(one)
        return x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height
      })
      if (next === undefined) return this.scene.floorOf(id)
      if (!this.isOpen(next)) return this.reach(next)[1]
      id = next
    }
  }
  // ends is how the map will be seen once it has come to where it is on its way: {camera, at}.
  get ends() {
    if (!this.tilting && !this.flying) return { camera: this.camera, at: this.stage.at }
    const camera = this.tilting ? cameraOf(this.tilting.to) : this.camera
    const aimed = this.whole !== null ? this.viewOf([].concat(this.whole), camera) : this.left ? null : this.aim(camera)
    return { camera, at: aimed ?? this.centred(this.looked, this.stage.at.zoom, camera) }
  }
  // put is where a place of the sheet is in the view, z over it; take is the place at that height one sees there.
  put(x, y, z = 0) {
    const { at } = this.stage
    const [px, py] = this.camera.put(x, y, z)
    return [at.x + px * at.zoom, at.y + py * at.zoom]
  }
  take(px, py, z = 0) {
    const { at } = this.stage
    return this.camera.take((px - at.x) / at.zoom, (py - at.y) / at.zoom, z)
  }

  // box is where a part is in the view: its corner, and how large it is there as one looks from above.
  box(id) {
    const { zoom } = this.stage.at
    const box = this.scene.at(id)
    const [x, y] = this.put(box.x, box.y, this.camera.flat ? 0 : this.scene.groundOf(id))
    return { x, y, width: box.width * zoom, height: box.height * zoom }
  }
  // frame is all of the view that a part takes up, with its height; that of the whole project with its ground.
  frame(id, { camera, at } = { camera: this.camera, at: this.stage.at }) {
    const box = camera.flat ? this.scene.at(id) : id === '' ? this.scene.bounds([''], camera) : camera.around(this.scene.at(id), ...this.reach(id))
    return { x: at.x + box.x * at.zoom, y: at.y + box.y * at.zoom, width: box.width * at.zoom, height: box.height * at.zoom }
  }
  // reach is from where to where a block goes up, on the sheet.
  reach(id) {
    const low = this.scene.groundOf(id)
    const { scale } = this.scene.at(id)
    return [low, low + this.scene.riseOf(id, this.look.heights, this.isOpen(id), scale * this.stage.at.zoom) * scale]
  }

  // folderAt is the smallest open folder around a place of the view that shows it whole or fills it.
  folderAt(px, py) {
    let id = ''
    for (;;) {
      const next = this.childAt(id, px, py)
      if (!next || !this.isOpen(next)) return id
      id = next
    }
  }
  // here is the folder one is in: the smallest that takes up most of the view.
  get here() {
    const { x, y, width, height } = this.clear
    let id = ''
    for (;;) {
      const next = this.childAt(id, x + width / 2, y + height / 2)
      if (!next || !this.isOpen(next)) return id
      const box = this.frame(next)
      const across = Math.min(x + width, box.x + box.width) - Math.max(x, box.x)
      const down = Math.min(y + height, box.y + box.height) - Math.max(y, box.y)
      if (Math.max(0, across) * Math.max(0, down) < width * height * 0.36) return id
      id = next
    }
  }

  // openFolders are the folders whose inside can be seen now.
  openFolders() {
    const { width, height } = this.size
    const { atlas } = this.scene
    const out = []
    const look = (id) => {
      out.push(id)
      for (const child of atlas.get(id).parts) {
        const part = atlas.get(child)
        if (part.kind !== 'folder' || !part.parts.length || part.outside) continue
        const box = this.frame(child)
        if (box.x < width && box.y < height && box.x + box.width > 0 && box.y + box.height > 0 && this.isOpen(child)) look(child)
      }
    }
    look('')
    return out
  }

  // isOpen says whether a folder or a file shows what is in it, now or at another zoom.
  isOpen(id, { zoom } = this.stage.at, camera = this.camera) {
    const { atlas } = this.scene
    if (!atlas.opens(id)) return false
    const box = this.scene.at(id)
    return shows(this.scene, atlas.get(id), { width: box.width * zoom, height: box.height * zoom }, box.scale * zoom, camera.near, this.look.near)
  }

  // childAt is the part of a folder that lies under a place of the view: of blocks the one in front.
  childAt(id, px, py) {
    const { atlas } = this.scene
    const { x, y, zoom } = this.stage.at
    if (!this.camera.flat) {
      const [sx, sy] = [(px - x) / zoom, (py - y) / zoom]
      return ordered(atlas.get(id).parts, this.scene.inside(id), this.camera).findLast((child) => this.isShown(child) && this.camera.meets(this.scene.at(child), ...this.reach(child), sx, sy)) ?? null
    }
    const inner = this.scene.innerAt(id)
    const [ix, iy] = [(px - x - inner.x * zoom) / (inner.scale * zoom), (py - y - inner.y * zoom) / (inner.scale * zoom)]
    const { boxes } = this.scene.inside(id)
    for (const child of atlas.get(id).parts) {
      const box = boxes.get(child)
      if (ix >= box.x && iy >= box.y && ix <= box.x + box.width && iy <= box.y + box.height && this.isShown(child)) return child
    }
    return null
  }
  isShown(id) {
    const { mode, show } = this.look
    if (mode !== 'changes') return true
    const { was } = this.scene.atlas.get(id)
    return !(was === 'new' && show === 'before') && !(was === 'gone' && show === 'after')
  }

  // at is what lies under a place of the view: {part, roads}: a part, or the roads between the parts of an open folder.
  at(px, py) {
    if (!this.scene) return { part: null, roads: [] }
    const id = this.folderAt(px, py)
    const child = this.childAt(id, px, py)
    if (child) return { part: child, roads: [], over: id }
    const inner = this.scene.innerAt(id)
    const unit = inner.scale * this.stage.at.zoom
    // The roads lie on the folder's floor.
    const [sx, sy] = this.take(px, py, this.camera.flat ? 0 : this.scene.floorOf(id))
    const roads = this.scene.roadsAt(id, (sx - inner.x) / inner.scale, (sy - inner.y) / inner.scale, 6 / unit).filter(({ road }) => !this.drawn || this.drawn.draws(this.scene.inside(id), road))
    // Those that run together here are one: all of them are as near as the nearest.
    const together = roads.filter(({ near }) => near <= roads[0].near + 0.5 / unit).map(({ road }) => road)
    return { part: roads.length || id === '' ? null : id, roads: together, over: id }
  }
  under(event) {
    const box = this.el.getBoundingClientRect()
    return this.at(event.clientX - box.left, event.clientY - box.top)
  }

  // ---- going somewhere

  // fit shows a part so that it fills the view: a folder with what is in it, a file as a card one can read; or several
  // together. It stays so when the view gets another size.
  fit(id = '', options) {
    const ids = [].concat(id).filter((one) => this.scene?.atlas.standing(one).length)
    if (!ids.length) return
    this.go((camera) => this.viewOf(ids, camera), options)
    this.whole = this.sent = id
  }
  fits({ smooth = false } = {}) {
    if (this.whole !== null && !this.flying) this.fit(this.whole, { smooth })
    this.draw()
  }

  // place is where one looks from, for going back there later; left says whether somebody has moved the map by hand
  // since it last went somewhere by itself.
  get place() {
    return { at: { ...this.stage.at }, camera: this.camera, seen: this.looked, whole: this.whole }
  }
  get left() {
    return !this.flying && !(this.goal && alike(this.stage.at, this.goal))
  }
  back({ at, camera, seen, whole }, options) {
    if (whole !== null && [].concat(whole).every((one) => this.scene.atlas.get(one))) this.fit(whole, options)
    else this.go((now) => (now === camera ? at : this.centred(seen, at.zoom, now)), options)
  }
  // viewOf is the view that shows these parts together; null where none of them is there any more.
  viewOf(ids, camera = this.camera) {
    return ids.some((id) => this.scene.atlas.standing(id).length) ? this.scene.view(ids, this.clear, camera) : null
  }

  // go flies to a view, in a time that fits how far it is, or in the one that is given. aim answers the view for a camera:
  // the map may turn on the way, and the view get another size.
  go(aim, { smooth = true, time } = {}) {
    this.halt()
    this.whole = null
    let last = aim(this.camera)
    if (!last) return
    const { camera, looked } = this
    const first = { ...this.stage.at }
    Object.assign(this, { aim, sent: last })
    const arrive = () => {
      this.stage.set(last)
      this.goal = { ...this.stage.at }
    }
    const { long } = fly(first, last, this.size)
    if (!smooth || still() || document.hidden || !this.size.width || !(long > 1e-4)) return arrive()
    const start = performance.now()
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / (time ?? Math.min(600, 200 + long * 130))))
      const ease = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
      last = aim(this.camera) ?? last
      this.flying = t < 1 ? requestAnimationFrame(step) : 0
      if (t >= 1) return arrive()
      this.stage.set(fly(this.camera === camera ? first : this.centred(looked, first.zoom), last, this.size).at(ease))
    }
    this.flying = requestAnimationFrame(step)
  }
  // halt stops a flight; hand: somebody moves the view themselves.
  halt({ hand = false } = {}) {
    if (this.flying || hand) this.whole = null
    if (hand) this.hands++
    cancelAnimationFrame(this.flying)
    this.flying = 0
  }

  // reveal makes sure that some parts can be seen and read, and moves no further than it must.
  reveal(ids, options) {
    const own = ids.flatMap((id) => this.scene.atlas.standing(id))
    if (!own.length) return
    const { x, y, width, height } = this.clear
    const { ends } = this
    const { camera } = ends
    const seen = own.every((id) => {
      const box = this.frame(id, ends)
      const { over } = this.scene.atlas.get(id)
      const open = id === '' || over === '' || this.isOpen(over, ends.at, camera)
      const inside = box.x > x - 4 && box.y > y - 4 && box.x + box.width < x + width + 4 && box.y + box.height < y + height + 4
      return open && inside && this.scene.at(id).width * ends.at.zoom > (this.scene.atlas.opens(id) ? 90 : 70)
    })
    if (seen) return
    // A part is shown among its neighbours: the folder it is in, or the one where several meet.
    const folder = this.meetingOf(own)
    const one = own.length === 1 && own[0] !== '' ? this.scene.atlas.get(own[0]).over : folder
    const { zoom } = this.viewOf([one], camera)
    const { atlas } = this.scene
    const small = own.some((id) => this.scene.at(id).width * zoom < (atlas.opens(id) ? 90 : 60))
    // From where all of the folder is seen the files in it may still be closed.
    const near = this.viewOf(own, camera)
    const shut = own.some((id) => atlas.get(id).kind === 'thing' && !this.isOpen(atlas.get(id).over, { zoom }, camera) && this.isOpen(atlas.get(id).over, near, camera))
    if (small || shut) this.go((now) => this.viewOf(own, now), options)
    else this.fit(one, options)
  }
  // span shows parts that lie far from each other, each by the smallest card that can be seen from there.
  span(ids, options) {
    const { atlas } = this.scene
    const own = ids.flatMap((id) => atlas.standing(id))
    if (!own.length) return
    const { camera } = this.ends
    let some = own
    let view = this.viewOf(own, camera)
    for (let turn = 0; turn < 4; turn++) {
      const shown = [...new Set(own.map((id) => atlas.chain(id).slice(1).find((over) => over !== id && !this.isOpen(over, view, camera)) ?? id))]
      const next = this.viewOf(shown, camera)
      if (next.zoom > view.zoom * 0.99) break
      ;[some, view] = [shown, next]
    }
    this.go((now) => this.viewOf(some, now), options)
  }
  // arrive goes along a step from one part to another: to both, where the second can be read then; else to the second
  // among what stands around it, and to a function in a long file as near as it takes.
  arrive(from, to, options) {
    const { atlas } = this.scene
    const [there] = atlas.standing(to)
    if (there === undefined) return undefined
    const { scale, width } = this.scene.at(there)
    const { camera } = this.ends
    // To both, else to the second and what is beside it, else to the second alone, by how near that is.
    const first = (fits) => [from === null ? [there] : [...atlas.standing(from), there], [atlas.get(there).over || there]].find((ids) => fits(this.viewOf(ids, camera).zoom)) ?? [there]
    if (atlas.get(there).kind !== 'thing') {
      const ids = first((zoom) => width * zoom >= 120)
      return this.go((now) => this.viewOf(ids, now), options)
    }
    // Its code is large enough to be read, and no larger, so that one sees what is beside it.
    const [least, most] = [1.75 / scale, 2.4 / scale]
    const ids = first((zoom) => zoom >= least && zoom <= most)
    return this.go((now) => {
      const view = this.viewOf(ids, now)
      if (!view || view.zoom <= most) return view
      const [mx, my] = this.middle
      const share = most / view.zoom
      return { zoom: most, x: mx - (mx - view.x) * share, y: my - (my - view.y) * share }
    }, options)
  }
  // meetingOf is the smallest folder that holds all of some parts.
  meetingOf(ids) {
    const { atlas } = this.scene
    const chains = ids.map((id) => atlas.chain(id))
    let i = 0
    while (i + 1 < Math.min(...chains.map((chain) => chain.length)) && chains.every((chain) => chain[i + 1] === chains[0][i + 1])) i++
    const at = chains[0][i]
    return atlas.opens(at) || atlas.get(at).kind === 'folder' ? at : (atlas.get(at).over ?? '')
  }

  zoomIn() {
    this.nearer(1.4)
  }
  zoomOut() {
    this.nearer(1 / 1.4)
  }
  // nearer zooms around the middle of what one sees.
  nearer(by) {
    const [px, py] = this.middle
    if (this.atEnd(px, py, by > 1)) return
    this.halt({ hand: true })
    const { x, y, zoom } = this.stage.at
    this.stage.set({ zoom: zoom * by, x: px - (px - x) * by, y: py - (py - y) * by }, { smooth: true })
    if (by > 1) this.dive([px, py])
  }
  // dive is what one does who comes nearer by hand: a file whose card fills much of the view is told of, for what is in
  // it to be shown.
  dive(at) {
    clearTimeout(this.diving)
    this.diving = setTimeout(() => {
      if (!this.scene || this.flying) return
      const id = this.childAt(this.folderAt(...at), ...at)
      const { atlas } = this.scene
      if (id && atlas.get(id).kind === 'file' && !atlas.opens(id) && this.box(id).width > Math.min(NEAR, this.size.width * 0.42)) this.on.near?.(id)
    }, 90)
  }

  // ---- the pointer

  // rest looks again at what is under a pointer that stood still while the map moved under it.
  rest(ms = 140) {
    clearTimeout(this.resting)
    this.resting = setTimeout(() => this.last && this.scene && !this.flying && this.over(this.last), ms)
  }

  wheel(event) {
    this.halt({ hand: true })
    this.rest()
    const { x, y } = this.stage.at
    // A trackpad says its way in the old field with another measure than a wheel does.
    const pad = event.deltaMode === 0 && (event.wheelDeltaY ? event.wheelDeltaY === -3 * event.deltaY : event.deltaX !== 0)
    if (pad && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      event.stopImmediatePropagation()
      this.stage.set({ x: x - event.deltaX, y: y - event.deltaY })
      return
    }
    const box = this.el.getBoundingClientRect()
    const [px, py] = [event.clientX - box.left, event.clientY - box.top]
    if (event.deltaY < 0 && !event.shiftKey) this.dive([px, py])
    if (this.scene && !event.shiftKey && this.atEnd(px, py, event.deltaY < 0)) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
  }
  // atEnd: there is nothing more to see that way: a file already fills the view, the code of a function is as large as in
  // a title, or the whole project is small in the view.
  atEnd(px, py, nearer) {
    const { width, height } = this.size
    if (!nearer) {
      const whole = this.frame('')
      return whole.width < width * 0.4 && whole.height < height * 0.4
    }
    const id = this.childAt(this.folderAt(px, py), px, py)
    const { atlas } = this.scene
    if (id && atlas.get(id).kind === 'thing' && !atlas.opens(id)) return this.scene.at(id).scale * this.stage.at.zoom > LARGEST
    const box = this.box(id ?? this.folderAt(px, py))
    return box.width > width * (id && !atlas.opens(id) && atlas.get(id).kind !== 'folder' ? 0.9 : 9)
  }

  // down begins what the pointer does: a press picks, and a pull moves the map, or turns it where it stands up: there
  // the right button moves it. With a second finger the map is the stage's, which zooms and moves it with both: what the
  // first one had begun is over.
  down(event) {
    this.halt()
    this.pulled?.()
    this.fingers.add(event.pointerId)
    if (this.fingers.size > 1) {
      this.hands++
      this.whole = null
      return
    }
    this.asks = event.button === 2 ? { x: event.clientX, y: event.clientY } : null
    if ((event.button !== 0 && event.button !== 2) || this.stage.panning) return
    this.el.focus({ preventScroll: true })
    const from = { ...this.stage.at, yaw: this.camera.yaw, tilt: this.camera.tilt }
    const turns = !this.camera.flat && event.button === 0 && !event.shiftKey
    const under = this.under(event)
    let moved = false
    const move = (e) => {
      if (e.pointerId !== event.pointerId) return
      const [dx, dy] = [e.clientX - event.clientX, e.clientY - event.clientY]
      if (!moved && Math.hypot(dx, dy) < CLICK) return
      if (!moved) {
        moved = true
        if (!turns) this.hands++
        this.asks = null
        this.whole = this.goal = null
        this.spin(false)
        cancelAnimationFrame(this.tilting?.asked)
        this.tilting = null
        this.el.setPointerCapture(event.pointerId)
        this.el.setAttribute('data-panning', turns ? 'turn' : 'move')
        this.leave()
      }
      // From the end of the sheet that is nearer it goes with the hand, as a thing one turns on a table.
      if (turns) this.face({ yaw: from.yaw - dx * 0.0052, tilt: Math.min(DEEPEST, Math.max(LOWEST, from.tilt - dy * 0.0045)) })
      else this.stage.set({ x: from.x + dx, y: from.y + dy })
    }
    const over = (this.pulled = () => {
      this.pulled = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      this.el.removeAttribute('data-panning')
    })
    const end = (e) => {
      if (e.pointerId !== event.pointerId) return
      over()
      if (moved || e.type !== 'pointerup' || event.button !== 0) return
      if (under.roads.length) this.on.road?.(under.roads, e)
      else this.on.pick?.(under.part, { add: e.shiftKey || e.ctrlKey || e.metaKey, event: e })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  // spin has the map turn by itself, slowly, until somebody takes it in hand.
  spin(on = !this.spinning) {
    cancelAnimationFrame(this.spinning)
    this.spinning = 0
    if (!on || this.camera.flat || still()) return
    let last = performance.now()
    const step = (now) => {
      const { yaw, tilt } = this.camera
      this.whole = this.goal = null
      if (!document.hidden && !this.tilting) this.face({ yaw: yaw + Math.min(60, now - last) * 0.00016, tilt })
      last = now
      this.spinning = requestAnimationFrame(step)
    }
    this.spinning = requestAnimationFrame(step)
  }

  over(event) {
    if (this.el.hasAttribute('data-panning') || event.pointerType === 'touch') return
    this.last = event
    const under = this.under(event)
    const same = this.hover && this.hover.part === under.part && this.hover.roads.length === under.roads.length && this.hover.roads.every((road, i) => road === under.roads[i])
    if (!same) {
      this.hover = under
      this.el.toggleAttribute('data-over', !!under.part || !!under.roads.length)
    }
    this.on.hover?.(under, event, !same)
    if (!same) this.draw()
  }
  leave() {
    if (!this.hover) return
    this.hover = null
    this.el.removeAttribute('data-over')
    this.on.leave?.()
    this.draw()
  }

  twice(event) {
    const { part, roads } = this.under(event)
    if (roads.length || part === null) return
    this.on.open?.(part, event)
  }

  // wayOf is which way on the sheet leads most nearly in one of the four directions of the window.
  wayOf(seen) {
    if (this.camera.flat) return seen
    const [dx, dy] = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[seen]
    const [x, y] = this.camera.take(dx, dy)
    return Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up'
  }

  // firstIn is the part of a folder that stands first: the one at the top left.
  firstIn(id) {
    const { atlas } = this.scene
    const { boxes } = this.scene.inside(id)
    const shown = atlas.get(id).parts.filter((child) => this.isShown(child))
    return shown.sort((a, b) => boxes.get(a).row - boxes.get(b).row || boxes.get(a).x - boxes.get(b).x)[0] ?? null
  }

  // beside is the neighbour of a part in a direction, among those of its folder. On a map that is turned it is that in
  // which one sees them.
  beside(id, seen) {
    const way = this.wayOf(seen)
    const { atlas } = this.scene
    const over = atlas.get(id)?.over ?? null
    if (over === null) return null
    const { boxes } = this.scene.inside(over)
    const from = boxes.get(id)
    const middle = (box) => [box.x + box.width / 2, box.y + box.height / 2]
    const [x, y] = middle(from)
    let best = null
    for (const other of atlas.get(over).parts) {
      if (other === id || !this.isShown(other)) continue
      const box = boxes.get(other)
      const [ox, oy] = middle(box)
      const [dx, dy] = [ox - x, oy - y]
      const [along, across] = { left: [-dx, dy], right: [dx, dy], up: [-dy, dx], down: [dy, dx] }[way]
      const row = box.row === from.row
      if (way === 'left' || way === 'right' ? !row || along <= 0 : row || along <= 0) continue
      const far = along + Math.abs(across) * (way === 'left' || way === 'right' ? 1 : 0.6)
      if (!best || far < best.far) best = { id: other, far }
    }
    return best?.id ?? null
  }
}
