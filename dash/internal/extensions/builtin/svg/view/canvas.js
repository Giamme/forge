// canvas.js: the open drawing as a surface: the drawing itself (scene.js) on its ground, and over it what a person sees of
// what they do (over.js). One surface over it all takes every press and says what is under it.
import { inside } from '../~kit/snap.js'
import { stage } from '../~kit/stage.js'
import { boxOfAll } from '../doc/edit.js'
import { free, isLocked } from '../doc/lock.js'
import { boxOf, drawnKids, insideOf, isGroup, isShape, kindOf, viewOf } from '../doc/measure.js'
import { apply, invert } from '../geo/matrix.js'
import { draw, freehand, marquee, move } from './gestures.js'
import { Over } from './over.js'
import { Pen } from './pen.js'
import { Points } from './points.js'
import { Ramp } from './ramp.js'
import { Scene } from './scene.js'
import { editWords, placeWords } from './text.js'

const FAR = 3 // px a press moves before it is a drag
const EDGE = 28 // px from the edge of the view where a drag pans it
const NEAR = 5 // px beside a line where a press still is on it
const RING = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)])
const MANY = 1500 // shapes that a press looks inside of
const PICKS = ['select', 'scale'] // the tools that pick and move

const make = (name) => Object.assign(document.createElement('div'), { className: name })

export class Canvas {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.world = make('world')
    this.paper = make('paper')
    this.host = make('scene')
    this.host.setAttribute('aria-hidden', 'true')
    this.world.append(this.host)
    this.surface = make('surface')
    this.layer = make('over')
    el.replaceChildren(this.paper, this.world, this.surface, this.layer)
    this.scene = new Scene(this.host)
    const about = () => studio.doc && boxOfAll(studio.doc.shown, studio.nodes)
    this.stage = stage(el, this.world, { least: 0.02, most: 640, padding: 72, heavy: true, about, changed: (_, atOnce) => (atOnce ? studio.now() : studio.draw('canvas')) })
    this.points = new Points(this)
    this.pen = new Pen(this)
    this.ramp = new Ramp(this)
    this.over = new Over(this, this.layer)
    this.alt = false // whether how far things are apart shows
    this.surface.addEventListener('pointerdown', (event) => this.down(event))
    this.surface.addEventListener('pointermove', (event) => this.hover(event))
    this.surface.addEventListener('pointerleave', () => this.look(null))
    el.addEventListener('dblclick', (event) => this.twice(event))
    el.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      this.onmenu?.(event)
    })
    new ResizeObserver(() => studio.draw('canvas')).observe(el)
  }

  // ---- the drawing

  draw() {
    const { studio } = this
    const { doc } = studio
    if (studio.place !== 'edit' || !doc) {
      this.path = null
      this.scene.show(null)
      return
    }
    const { shown, path } = doc
    if (this.path !== path) {
      this.path = path
      this.page = null
      this.fit({ smooth: false })
    }
    const view = viewOf(shown)
    this.keepWhole()
    // The ground is laid in the pixels of the screen: a box of 24 px that is enlarged is no longer exact.
    const { zoom } = this.stage.at
    const { x, y } = this.stage.view(view.x, view.y)
    this.paper.style.cssText = `left: ${x}px; top: ${y}px; width: ${view.width * zoom}px; height: ${view.height * zoom}px`
    this.el.dataset.ground = studio.under.now
    this.el.toggleAttribute('data-checker', studio.checker)
    this.scene.show(shown, { scheme: studio.under.now, path, moves: studio.moves, hidden: studio.editing ? [studio.editing.key] : [] })
    studio.editing?.lay()
    this.over.draw()
  }

  // keepWhole has a page that was whole in the view stay so once it has another size.
  keepWhole() {
    const { x, y, width, height } = viewOf(this.studio.doc.drawing)
    const page = [x, y, width, height].join()
    const { fitted } = this.stage.place
    const was = this.page
    this.page = page
    if (was && was !== page && fitted && [fitted.x, fitted.y, fitted.width, fitted.height].join() === was) this.fit()
  }

  // fit shows the drawing whole, or what is picked.
  fit({ smooth = true, picked = false } = {}) {
    const { studio } = this
    const { doc } = studio
    if (!doc) return
    const all = viewOf(doc.shown)
    const box = picked ? boxOfAll(doc.shown, studio.nodes) : null
    const least = Math.max(all.width, all.height) / 40
    const to = box ? { x: box.x - Math.max(0, least - box.width) / 2, y: box.y - Math.max(0, least - box.height) / 2, width: Math.max(box.width, least), height: Math.max(box.height, least) } : all
    this.stage.fit(to, { smooth, ...this.room() })
  }

  // room is how a drawing stands in the view when it is whole in it: as large as it can, with some of the ground around it.
  room() {
    return { most: Infinity, pad: Math.min(72, this.el.clientWidth / 8, this.el.clientHeight / 8) }
  }

  // back is where the person was on the drawing when they left the page, or all of it when nothing of it shows there now.
  back(place) {
    this.stage.back(place, { ...this.room(), all: viewOf(this.studio.doc.shown) })
  }

  // show brings elements into view, no further than it must.
  show(keys) {
    const { shown } = this.studio.doc
    const box = boxOfAll(shown, keys.map((key) => shown.get(key)).filter(Boolean))
    if (box) this.stage.show(box, { near: true })
  }

  // unit is how much of the drawing one pixel of the screen is.
  get unit() {
    return 1 / this.stage.at.zoom
  }

  // ---- what is under the pointer

  // hits are the keys of what is under a point of the window, the one in front first: also a few pixels beside a line, and
  // inside a shape with no fill when nothing else is there. loose leaves out what is locked.
  hits({ clientX: x, clientY: y }, { loose = false } = {}) {
    const { drawing } = this.studio.doc
    const root = drawing.root.key
    const counts = (key) => key !== root && drawing.get(key) && !(loose && isLocked(drawing.get(key)))
    const under = (px, py) => this.scene.under(px, py).filter(counts)
    let keys = under(x, y)
    for (const [cos, sin] of RING) {
      if (keys.length) break
      keys = under(x + cos * NEAR, y + sin * NEAR)
    }
    return keys.length ? keys : this.around(this.stage.world({ clientX: x, clientY: y })).filter(counts)
  }

  // around are the shapes that go around a place, the smallest first.
  around({ x, y }) {
    const { drawing } = this.studio.doc
    const shapes = [...drawing.elements.values()].filter(isShape)
    if (shapes.length > MANY) return []
    const found = []
    for (const node of shapes) {
      const el = this.scene.el(node.key)
      const box = el?.isConnected && boxOf(drawing, node)
      if (!box || !inside(box, { x, y })) continue
      const back = invert(insideOf(drawing, node))
      const [px, py] = back ? apply(back, [x, y]) : []
      if (back && el.isPointInFill?.(new DOMPoint(px, py))) found.push({ key: node.key, size: box.width * box.height })
    }
    return found.sort((a, b) => a.size - b.size).map((one) => one.key)
  }

  // item is what a press picks: the whole group that holds what is under the pointer, or in a group where something is
  // picked already, that part of it; deep, the element itself. What is locked it goes past.
  item(event, { deep = false } = {}) {
    const { studio } = this
    const { drawing } = studio.doc
    const node = drawing.get(this.hits(event, { loose: true })[0])
    if (!node) return null
    const chain = []
    for (let up = node; up && up !== drawing.root; up = up.parent) chain.unshift(up)
    // Words are picked whole, and what stands in no group that is seen as one goes by itself.
    const text = chain.findIndex((one) => kindOf(one) === 'text')
    if (text >= 0) chain.length = text + 1
    if (deep) return chain.at(-1).key
    const open = studio.nodes[0]?.parent
    const from = open ? chain.indexOf(open) + 1 : 0
    return (chain.slice(from).find((one) => !isWrapper(one)) ?? chain.at(-1)).key
  }

  hover(event) {
    const { studio } = this
    if (event.buttons || studio.gesture || studio.editing) return
    this.pointer = event
    this.looking ||= requestAnimationFrame(() => {
      this.looking = 0
      if (!this.pointer || studio.gesture || !studio.doc) return
      if (this.pen.follow(this.pointer) || this.points.follow(this.pointer) || this.ramp.follow(this.pointer)) return
      this.look(PICKS.includes(studio.tool) ? this.item(this.pointer, { deep: this.pointer.ctrlKey || this.pointer.metaKey }) : null)
    })
  }

  // look says which element the pointer is on.
  look(key) {
    if (!key) this.pointer = null
    this.studio.look(key)
  }

  // ---- presses

  down(event) {
    const { studio } = this
    if (!studio.doc) return undefined
    studio.editing?.end?.(true)
    this.el.focus({ preventScroll: true })
    if (event.button === 2) {
      const key = this.item(event)
      if (!studio.picked.includes(key)) studio.pick(key ? [key] : [])
      return undefined
    }
    if (event.button !== 0) return undefined
    const { tool } = studio
    if (tool === 'hand') return this.stage.drag(event)
    if (studio.readOnly && !PICKS.includes(tool)) return undefined
    if (tool === 'pen') return this.pen.down(event)
    if (tool === 'points') return this.points.down(event)
    if (tool === 'gradient') return this.ramp.down(event)
    if (tool === 'pencil') return freehand(this, event)
    if (tool === 'text') return placeWords(this, event)
    if (!PICKS.includes(tool)) return draw(this, event, tool)

    const key = this.item(event, { deep: event.ctrlKey || event.metaKey })
    const held = key && studio.picked.some((one) => this.within(key, one))
    if (event.shiftKey) {
      // A press adds to what is picked or takes from it. A drag on what is picked keeps to one side, and any other adds
      // what it goes over.
      const click = () => key && studio.pick(studio.picked.includes(key) ? studio.picked.filter((one) => one !== key) : [...studio.picked, key])
      return held ? move(this, event, { click }) : marquee(this, event, { had: studio.picked, click })
    }
    if (key && !held) studio.pick([key])
    // Between the lines of what is picked it is held too.
    const box = !key && boxOfAll(studio.doc.drawing, free(studio.nodes))
    if (!key && !(box && inside(box, this.stage.world(event)))) return marquee(this, event, { click: () => studio.pick([]) })
    return move(this, event, { click: () => studio.pick(key ? [key] : []) })
  }

  // through is a press on a handle of what is picked that did not pull it: it means what lies there.
  through(event) {
    const { studio } = this
    const key = this.item(event, { deep: event.ctrlKey || event.metaKey })
    if (!key || studio.picked.some((one) => this.within(key, one))) return undefined
    return studio.pick(event.shiftKey ? [...studio.picked, key] : [key])
  }

  within(key, other) {
    for (let up = this.studio.doc.drawing.get(key); up; up = up.parent) if (up.key === other) return true
    return false
  }

  // twice is a double click: it goes into a group, to a shape's points, to the words of a text.
  twice(event) {
    const { studio } = this
    if (!studio.doc || studio.tool === 'pen' || (event.target !== this.el && event.target !== this.surface)) return undefined
    if (studio.tool === 'points') return this.points.twice(event)
    if (!PICKS.includes(studio.tool)) return undefined
    const [node] = studio.nodes
    if (!node) return undefined
    if (isGroup(node)) {
      const key = this.item(event, { deep: true })
      const chain = []
      for (let up = studio.doc.drawing.get(key); up && up !== node; up = up.parent) chain.unshift(up)
      return chain.length && studio.pick([(chain.find((one) => !isWrapper(one)) ?? chain.at(-1)).key])
    }
    if (studio.readOnly) return undefined
    if (kindOf(node) === 'text') return editWords(this, node.key, { at: this.hits(event)[0] })
    if (isShape(node)) return studio.use('points')
    return undefined
  }

  // drag follows the pointer from a press: move is called once a picture with where it is in the drawing, drop when it is
  // let go, click when it never moved, cancel on Escape. At the edge of the view it pans it.
  drag(event, { move: go, drop, click, cancel, cursor = '', key: other, pans: atEdge = true }) {
    event.preventDefault()
    const { studio } = this
    const { doc } = studio
    if (doc) doc.hand = true
    const start = this.stage.world(event)
    const keys = { shift: event.shiftKey, alt: event.altKey, free: event.ctrlKey || event.metaKey }
    const listening = new AbortController()
    const { signal } = listening
    let last = event
    let far = false
    let frame = 0
    const step = () => {
      frame = 0
      const pans = atEdge && this.reach(last)
      const to = this.stage.world(last)
      go?.({ x: to.x - start.x, y: to.y - start.y, start, to, event: last, ...keys })
      studio.now()
      if (pans) frame = requestAnimationFrame(step)
    }
    const soon = () => (frame ||= requestAnimationFrame(step))
    const end = () => {
      listening.abort()
      cancelAnimationFrame(frame)
      this.el.style.cursor = ''
      if (doc) doc.hand = false
      studio.gesture = null
      studio.draw()
    }
    const stop = () => {
      end()
      cancel?.()
      studio.doc?.show(null)
    }
    const mods = (e) => Object.assign(keys, { shift: e.shiftKey, alt: e.altKey, free: e.ctrlKey || e.metaKey })
    this.el.setPointerCapture(event.pointerId)
    if (cursor) this.el.style.cursor = cursor
    this.el.addEventListener('pointermove', (e) => {
      last = e
      mods(e)
      if (!far && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < FAR) return
      if (!far) {
        far = true
        studio.over = null
      }
      soon()
    }, { signal })
    this.el.addEventListener('pointerup', (e) => {
      if (e.pointerId !== event.pointerId) return undefined
      if (!far) {
        end()
        return studio.attempt(() => click?.(e))
      }
      last = e
      // The frame it still waits for would go on after the end.
      const waits = frame
      cancelAnimationFrame(frame)
      try {
        if (waits) step()
      } finally {
        end()
      }
      return studio.attempt(() => drop?.())
    }, { signal })
    this.el.addEventListener('pointercancel', stop, { signal })
    window.addEventListener('keydown', (e) => {
      mods(e)
      if (e.key === 'Escape') stop()
      else if (far) {
        other?.(e)
        soon()
      }
      e.preventDefault()
      e.stopPropagation()
    }, { signal, capture: true })
    window.addEventListener('keyup', (e) => {
      mods(e)
      if (far) soon()
    }, { signal, capture: true })
  }

  // reach pans the view while a drag is at its edge, and says whether it did.
  reach({ clientX, clientY }) {
    const box = this.el.getBoundingClientRect()
    const by = (at, from, to) => (at < from + EDGE ? Math.min(EDGE, from + EDGE - at) : at > to - EDGE ? -Math.min(EDGE, at - to + EDGE) : 0) / 2
    const [x, y] = [by(clientX, box.left, box.right), by(clientY, box.top, box.bottom)]
    if (!x && !y) return false
    const { at } = this.stage
    this.stage.set({ x: at.x + x, y: at.y + y })
    return true
  }
}

// isWrapper says that a group holds all that is drawn beside it: a file's own <g> around everything, which nobody means
// when they press something in it.
export const isWrapper = (node) => isGroup(node) && kindOf(node) !== 'a' && drawnKids(node.parent).length === 1 && drawnKids(node).length > 0
