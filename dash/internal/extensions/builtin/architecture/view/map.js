// map.js: the map as one uses it: it draws the scene where the view stands, says what is under the pointer, and goes
// where it is told. It holds no knowledge of the project: what is lit, picked or marked the studio says.
import { stage } from '../~kit/stage.js'
import { readColours } from './colours.js'
import { fly } from './fly.js'
import { opens, Painter } from './paint.js'

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const CLICK = 4 // a press that moves less is a click

export class MapView {
  // on: {look() -> how the map is painted now, pick(part, {add}), road(roads), hover(under, event, news), leave(),
  //      open(part), menu(under, event), moved()}
  constructor(el, on = {}) {
    this.el = el
    this.on = on
    this.canvas = el.appendChild(document.createElement('canvas'))
    this.canvas.setAttribute('aria-hidden', 'true')
    this.painter = new Painter(this.canvas)
    this.colours = readColours()
    this.scene = null
    this.look = {}
    this.hover = null
    this.fingers = new Set()
    this.free = { top: 0, right: 0, bottom: 0, left: 0 } // how much of each edge something else lies over
    this.whole = null // the part that was fitted into the view, until somebody moves it
    // First what is not the stage's: two fingers on a trackpad move the map, and nobody falls into a file.
    el.addEventListener('wheel', (event) => this.wheel(event), { capture: true, passive: false })
    this.stage = stage(el, document.createElement('div'), { least: 0.02, most: 1e8, wheel: 'zoom', changed: () => this.moved() })
    el.addEventListener('pointerdown', (event) => this.down(event))
    el.addEventListener('pointermove', (event) => this.over(event))
    el.addEventListener('pointerleave', () => this.leave())
    el.addEventListener('pointercancel', (event) => this.fingers.delete(event.pointerId))
    el.addEventListener('dblclick', (event) => this.twice(event))
    el.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      this.on.menu?.(this.under(event), event)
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

  // show takes another scene. What is in the middle stays there, and the parts go from their old places to the new.
  show(scene, { smooth = true } = {}) {
    const old = this.scene
    const at = old ? this.anchor() : null
    this.scene = scene
    this.morph = null
    if (at) this.hold(at)
    if (old && smooth && !still() && !document.hidden) {
      const start = performance.now()
      const morph = (this.morph = { from: old, t: 0 })
      const step = (now) => {
        if (this.morph !== morph) return
        const t = Math.min(1, Math.max(0, (now - start) / 360))
        morph.t = 1 - (1 - t) ** 3
        if (t >= 1) this.morph = null
        else requestAnimationFrame(step)
        this.draw()
      }
      requestAnimationFrame(step)
    }
    this.draw()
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
    this.painter.draw({ scene: this.scene, at: this.stage.at, size, scale: window.devicePixelRatio || 1, colours: this.colours, look: { hover: this.hover?.part ?? null, ...this.look, calm: still(), flow: flow && { ...flow, t }, morph: this.morph } })
    if (t < 1 || this.painter.fading) this.draw()
    if (t >= 1) this.began = 0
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

  // anchor is the smallest open folder that holds the middle of the view, and where it is on the screen; hold puts the
  // view so that it is there again.
  anchor() {
    const id = this.folderAt(...this.middle)
    const box = this.box(id)
    return { id, x: box.x, y: box.y, width: box.width, whole: this.whole }
  }
  hold({ id, x, y, width, whole = null }) {
    const { atlas } = this.scene
    if (whole !== null && atlas.get(whole)) return this.fit(whole, { smooth: false })
    // A folder that is gone: the nearest over it that is there.
    let at = id
    while (at !== '' && !atlas.get(at)) at = at.includes('/') ? at.slice(0, at.lastIndexOf('/')) : ''
    if (at !== id || !(width > 0)) return this.fit(at, { smooth: false })
    const box = this.scene.at(at)
    const zoom = width / box.width
    this.stage.set({ zoom, x: x - box.x * zoom, y: y - box.y * zoom })
    return undefined
  }

  // box is where a part is on the screen.
  box(id) {
    const { x, y, zoom } = this.stage.at
    const box = this.scene.at(id)
    return { x: x + box.x * zoom, y: y + box.y * zoom, width: box.width * zoom, height: box.height * zoom }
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
      const box = this.box(next)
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
        const box = this.box(child)
        if (box.x < width && box.y < height && box.x + box.width > 0 && box.y + box.height > 0 && this.isOpen(child)) look(child)
      }
    }
    look('')
    return out
  }

  isOpen(id) {
    const part = this.scene.atlas.get(id)
    if (part.kind !== 'folder' || !part.parts.length) return false
    const box = this.box(id)
    return opens(box.width, box.height)
  }

  childAt(id, px, py) {
    const { atlas } = this.scene
    const { x, y, zoom } = this.stage.at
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
    const { x, y, zoom } = this.stage.at
    const inner = this.scene.innerAt(id)
    const unit = inner.scale * zoom
    const roads = this.scene.roadsAt(id, (px - x - inner.x * zoom) / unit, (py - y - inner.y * zoom) / unit, 6 / unit).filter(({ road }) => this.isRoadShown(road))
    // Those that run together here are one: all of them are as near as the nearest.
    const together = roads.filter(({ near }) => near <= roads[0].near + 0.5 / unit).map(({ road }) => road)
    return { part: roads.length || id === '' ? null : id, roads: together, over: id }
  }
  isRoadShown(road) {
    const { mode, show, only } = this.look
    if (mode !== 'changes') return true
    if (only && road.was !== 'new' && road.was !== 'gone') return false
    return !(road.was === 'new' && show === 'before') && !(road.was === 'gone' && show === 'after')
  }
  under(event) {
    const box = this.el.getBoundingClientRect()
    return this.at(event.clientX - box.left, event.clientY - box.top)
  }

  // ---- going somewhere

  // fit shows a part so that it fills the view: a folder with what is in it, a file as a card one can read. It stays
  // so when the view gets another size.
  fit(id = '', options) {
    if (!this.scene?.atlas.standing(id).length) return
    this.go(this.viewOf([id]), options)
    this.whole = id
  }
  fits({ smooth = false } = {}) {
    if (this.whole !== null && !this.flying) this.fit(this.whole, { smooth })
    this.draw()
  }

  // viewOf is the view that shows these parts together.
  viewOf(some) {
    const ids = some.flatMap((id) => this.scene.atlas.standing(id))
    const boxes = ids.map((id) => this.scene.at(id))
    const x = Math.min(...boxes.map((box) => box.x))
    const y = Math.min(...boxes.map((box) => box.y))
    const width = Math.max(...boxes.map((box) => box.x + box.width)) - x
    const height = Math.max(...boxes.map((box) => box.y + box.height)) - y
    const { clear } = this
    const [w, h] = [clear.width, clear.height]
    const small = ids.every((id) => this.scene.atlas.get(id).kind !== 'folder')
    const pad = Math.min(28, w * 0.04)
    // One card alone does not fill the view: it is as large as one reads it.
    const most = small ? (ids.length === 1 ? 420 / width : 190 / Math.max(...boxes.map((box) => box.width))) : Infinity
    // A small project is not blown up.
    const own = ids.includes('') ? 1.25 : Infinity
    const zoom = Math.min((w - pad * 2) / width, (h - pad * 2) / height, most, own)
    return { zoom, x: clear.x + w / 2 - (x + width / 2) * zoom, y: clear.y + h / 2 - (y + height / 2) * zoom }
  }

  go(to, { smooth = true } = {}) {
    this.halt({ hand: true })
    if (!smooth || still() || document.hidden || !this.size.width) return this.stage.set(to)
    const way = fly(this.stage.at, to, this.size)
    if (!(way.long > 1e-4)) return this.stage.set(to)
    const time = Math.min(900, 240 + way.long * 170)
    const start = performance.now()
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / time))
      const ease = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
      // The view may have got another size on the way.
      this.stage.set(t < 1 ? way.at(ease) : this.whole === null ? to : this.viewOf([this.whole]))
      this.flying = t < 1 ? requestAnimationFrame(step) : 0
    }
    this.flying = requestAnimationFrame(step)
    return undefined
  }
  // halt stops a flight; hand: somebody moves the view themselves.
  halt({ hand = false } = {}) {
    if (this.flying || hand) this.whole = null
    cancelAnimationFrame(this.flying)
    this.flying = 0
  }

  // reveal makes sure that some parts can be seen and read, and moves no further than it must.
  reveal(ids, options) {
    const own = ids.flatMap((id) => this.scene.atlas.standing(id))
    if (!own.length) return
    const { x, y, width, height } = this.clear
    const seen = own.every((id) => {
      const box = this.box(id)
      const { over } = this.scene.atlas.get(id)
      const open = id === '' || over === '' || this.isOpen(over)
      const inside = box.x > x - 4 && box.y > y - 4 && box.x + box.width < x + width + 4 && box.y + box.height < y + height + 4
      return open && inside && box.width > (this.scene.atlas.get(id).kind === 'folder' ? 90 : 70)
    })
    if (seen) return
    // A part is shown among its neighbours: the folder it is in, or the one where several meet.
    const folder = this.meetingOf(own)
    const one = own.length === 1 && own[0] !== '' ? this.scene.atlas.get(own[0]).over : folder
    const { zoom } = this.viewOf([one])
    const small = own.some((id) => this.scene.at(id).width * zoom < (this.scene.atlas.get(id).kind === 'folder' ? 90 : 60))
    if (small) this.go(this.viewOf(own), options)
    else this.fit(one, options)
  }
  // meetingOf is the smallest folder that holds all of some parts.
  meetingOf(ids) {
    const { atlas } = this.scene
    const chains = ids.map((id) => atlas.chain(id))
    let i = 0
    while (i + 1 < Math.min(...chains.map((chain) => chain.length)) && chains.every((chain) => chain[i + 1] === chains[0][i + 1])) i++
    const at = chains[0][i]
    return atlas.get(at).kind === 'folder' ? at : (atlas.get(at).over ?? '')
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
  }

  // ---- the pointer

  wheel(event) {
    this.halt({ hand: true })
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
    if (this.scene && !event.shiftKey && this.atEnd(px, py, event.deltaY < 0)) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
  }
  // atEnd: there is nothing more to see that way: a file already fills the view, or the whole project is small in it.
  atEnd(px, py, nearer) {
    const { width, height } = this.size
    if (!nearer) {
      const whole = this.box('')
      return whole.width < width * 0.4 && whole.height < height * 0.4
    }
    const id = this.childAt(this.folderAt(px, py), px, py)
    const box = this.box(id ?? this.folderAt(px, py))
    return box.width > width * (id && this.scene.atlas.get(id).kind !== 'folder' ? 0.9 : 9)
  }

  down(event) {
    this.halt()
    this.fingers.add(event.pointerId)
    if (event.button !== 0 || this.stage.panning) return
    this.el.focus({ preventScroll: true })
    const from = this.stage.at
    const under = this.under(event)
    let moved = false
    const move = (e) => {
      if (e.pointerId !== event.pointerId) return
      const [dx, dy] = [e.clientX - event.clientX, e.clientY - event.clientY]
      if (!moved && Math.hypot(dx, dy) < CLICK) return
      if (this.fingers.size > 1) return end(e) // two fingers are the stage's
      if (!moved) {
        moved = true
        this.whole = null
        this.el.setPointerCapture(event.pointerId)
        this.el.toggleAttribute('data-panning', true)
        this.leave()
      }
      this.stage.set({ x: from.x + dx, y: from.y + dy })
      return undefined
    }
    const end = (e) => {
      if (e.pointerId !== event.pointerId) return
      this.fingers.delete(e.pointerId)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      this.el.removeAttribute('data-panning')
      if (moved || e.type !== 'pointerup') return
      if (under.roads.length) this.on.road?.(under.roads, e)
      else this.on.pick?.(under.part, { add: e.shiftKey || e.ctrlKey || e.metaKey, event: e })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  over(event) {
    if (this.el.hasAttribute('data-panning') || event.pointerType === 'touch') return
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

  // firstIn is the part of a folder that stands first: the one at the top left.
  firstIn(id) {
    const { atlas } = this.scene
    const { boxes } = this.scene.inside(id)
    const shown = atlas.get(id).parts.filter((child) => this.isShown(child))
    return shown.sort((a, b) => boxes.get(a).row - boxes.get(b).row || boxes.get(a).x - boxes.get(b).x)[0] ?? null
  }

  // beside is the neighbour of a part in a direction, among those of its folder.
  beside(id, way) {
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
