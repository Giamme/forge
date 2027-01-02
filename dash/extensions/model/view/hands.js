// hands.js: the pointer over the view. On empty ground, and on what is not picked, a drag turns the eye; on what is
// picked it moves it, and on a handle it does what the handle is for. A click picks, a double click goes into a group.
// The right button, the middle one or Shift slides the view, the wheel comes nearer to what is under the pointer; two
// fingers do both. After G, R or S what is picked follows the pointer with no button held.
import { onMac } from '../~kit/controls.js'
import { find } from '../doc/scene.js'
import { clamp } from '../geo/vec.js'
import { Gesture } from './gesture.js'

const SLACK = 4 // px a press may wander and still be a click

export class Hands {
  constructor(stage, studio, mac = onMac) {
    this.stage = stage
    this.studio = studio
    this.mac = mac
    this.down = new Map() // the pointers that are held down, by their ids
    this.drag = null // what a held pointer is doing: 'turn', 'pan', 'gesture', 'box'
    this.at = null // where the pointer was last, over the view
    this.pad = true // whether it was a touchpad that scrolled last
    this.scrolled = -Infinity // when that was
    this.boxing = false // whether the next drag picks with a box
    const { el } = stage
    el.addEventListener('pointerdown', (event) => this.press(event))
    el.addEventListener('pointermove', (event) => this.move(event))
    el.addEventListener('pointerup', (event) => this.release(event))
    el.addEventListener('pointercancel', (event) => this.release(event, true))
    el.addEventListener('pointerleave', () => this.point(null))
    el.addEventListener('dblclick', (event) => this.enter(event))
    el.addEventListener('wheel', (event) => this.wheel(event), { passive: false })
    // The pointer's menu opens when its button comes up and nothing was turned with it, and this one with the menu key.
    el.addEventListener('contextmenu', (event) => {
      event.preventDefault()
      if (event.button !== 2 && !event.ctrlKey) this.onmenu?.(null)
    })
  }

  // place is where an event is in the view.
  place(event) {
    const { left, top } = this.stage.el.getBoundingClientRect()
    return { x: event.clientX - left, y: event.clientY - top }
  }

  // ways are the ways to work that a press may be for; over the flat texture they know that it was there (flat.js).
  get ways() {
    return this.studio.ways
  }

  get free() {
    return this.studio.place === 'edit' && !!this.studio.doc && !this.stage.problem
  }

  press(event) {
    if (!this.free || event.target.closest('button')) return
    const { studio, stage } = this
    const at = this.place(event)
    // On a Mac a press with Ctrl is one with the right button, and Cmd does there what Ctrl does elsewhere.
    const button = this.mac && event.ctrlKey && event.button === 0 ? 2 : event.button
    // A thing that follows the pointer is put down by a click, or taken back by the other button.
    if (studio.gesture?.loose) {
      event.preventDefault()
      if (button === 0) studio.gesture.end()
      else studio.gesture.cancel()
      this.swallow = true
      return
    }
    this.swallow = false
    stage.focus()
    stage.el.setPointerCapture(event.pointerId)
    this.down.set(event.pointerId, at)
    if (this.down.size === 2) {
      // The second finger: what the first one began was no drag.
      if (this.drag === 'gesture') studio.gesture?.cancel()
      else if (this.drag === 'way') this.ways.release(true)
      this.drag = 'pinch'
      this.pinch = this.fingers()
      return
    }
    const handle = event.target.closest('[data-handle]')?.dataset.handle
    // Where the hand of another way to work takes the press, a finger or a button is its own until it comes up (ways.js).
    if (this.ways?.press(at, event, button)) {
      this.drag = 'way'
      this.begun = null
      return
    }
    this.begun = { ...at, button, shift: event.shiftKey, alt: event.altKey, deep: event.metaKey || (event.ctrlKey && !this.mac), handle, wandered: false }
    this.drag = null
    if (handle && button === 0 && !studio.readOnly) {
      const [kind, ...axes] = handle.split('-')
      const how = { axes: axes.length ? axes.map(Number) : null, copy: event.altKey && kind === 'move' }
      studio.gesture = this.ways?.on ? this.ways.gesture(kind, at, how) : new Gesture(stage, studio, kind, at, how)
      this.drag = 'gesture'
    }
  }

  move(event) {
    if (!this.free) return
    const { studio, stage, begun } = this
    const at = this.place(event)
    this.at = at
    if (studio.gesture?.loose) return void studio.gesture.to(at.x, at.y, { free: event.ctrlKey || event.metaKey })
    const last = this.down.get(event.pointerId)
    if (!last) return void this.point(event.pointerType === 'mouse' ? at : null)
    this.down.set(event.pointerId, at)
    if (this.drag === 'pinch') return void this.pinched()
    if (this.drag === 'way') return void this.ways.move(at, event, (one) => this.place(one))
    if (this.drag === 'gesture') return void studio.gesture?.to(at.x, at.y, { free: event.ctrlKey || event.metaKey })
    if (!begun || this.swallow) return
    if (!begun.wandered) {
      if (Math.hypot(at.x - begun.x, at.y - begun.y) < SLACK) return
      begun.wandered = true
      this.drag = this.what(begun)
      stage.el.dataset.drag = this.drag
      if (this.drag === 'gesture') return void studio.gesture.to(at.x, at.y, { free: event.ctrlKey || event.metaKey })
    }
    if (this.drag === 'box') {
      this.box = { from: begun, to: at }
      stage.over.draw()
    } else stage[this.drag]?.(at.x - last.x, at.y - last.y)
  }

  // what a drag does, by where it began and with which button.
  what({ x, y, button, shift, alt, deep }) {
    const { studio, stage } = this
    if (this.boxing && button === 0) return 'box'
    if (this.ways?.on) return button === 0 || alt ? 'turn' : 'pan'
    if (button === 1 || button === 2 || shift) return 'pan'
    if (!studio.readOnly && studio.picked.length && studio.tool !== 'select') {
      const hit = stage.hit(x, y)
      if (hit && this.holds(hit.name)) {
        studio.gesture = new Gesture(stage, studio, 'move', { x, y }, { ground: true, at: hit.point, copy: alt })
        return 'gesture'
      }
    }
    return deep ? 'box' : 'turn'
  }

  // boxes has the next drag pick what lies in a box, or not after all.
  boxes(on = !this.boxing) {
    this.boxing = on
    this.stage.el.toggleAttribute('data-boxing', on)
  }

  // holds says whether an object is picked, by itself or in a group that is.
  holds(name) {
    const { studio } = this
    const found = find(studio.scene, name)
    return !!found && [found.object, ...found.path].some((one) => studio.picked.includes(one.name))
  }

  release(event, lost = false) {
    const { studio, stage, begun } = this
    this.down.delete(event.pointerId)
    const { drag } = this
    if (this.down.size) return
    this.drag = null
    this.begun = null
    delete stage.el.dataset.drag
    if (drag === 'way') return void this.ways.release(lost)
    if (drag === 'gesture') {
      if (lost) studio.gesture?.cancel()
      else if (studio.gesture?.scene) studio.gesture.end()
      else studio.gesture?.cancel()
    } else if (drag === 'box') this.boxed(lost)
    if (!begun || begun.wandered || drag || lost || this.swallow) return
    if (begun.button === 0) this.click(begun)
    else if (begun.button === 2) this.menu(begun, event)
  }

  fingers() {
    const [a, b] = [...this.down.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, far: Math.hypot(a.x - b.x, a.y - b.y) || 1 }
  }

  pinched() {
    const { stage, pinch } = this
    const now = this.fingers()
    stage.pan(now.x - pinch.x, now.y - pinch.y)
    stage.zoom(pinch.far / now.far, now.x, now.y)
    this.pinch = now
  }

  // ---- picking

  click({ x, y, shift, deep }) {
    const { studio, stage } = this
    if (this.boxing) this.boxes(false)
    const hit = stage.hit(x, y)
    // In another way to work a click beside the body goes on with the body that it is on.
    if (this.ways?.on) return this.ways.click(hit ? this.reach(hit.name) : null, shift)
    if (!hit) return shift ? undefined : studio.pick([])
    return studio.pick([deep ? hit.name : this.reach(hit.name)], { add: shift })
  }

  // reach is what a click on an object picks: the outermost group it lies in, or, once somebody is in a group, what
  // lies directly in that.
  reach(name) {
    const { studio } = this
    const { path } = find(studio.scene, name) ?? { path: [] }
    const line = [...path.map((one) => one.name), name]
    const inside = studio.picked.length ? (find(studio.scene, studio.picked[0])?.path.map((one) => one.name) ?? []) : []
    // As far as both have the same groups, the hand is in them already.
    let at = 0
    while (at < inside.length && at < line.length - 1 && inside[at] === line[at]) at++
    return line[at]
  }

  // enter goes one group deeper, to what was clicked twice.
  enter(event) {
    if (!this.free || event.target.closest('button, [data-handle]')) return
    const { studio, stage } = this
    if (this.ways?.on) return void this.ways.enter(this.place(event), event.shiftKey)
    const { x, y } = this.place(event)
    const hit = stage.hit(x, y)
    if (!hit) return
    const { path, object } = find(studio.scene, hit.name)
    const line = [...path.map((one) => one.name), hit.name]
    const at = line.findIndex((name) => studio.picked.includes(name))
    if (at >= 0 && at < line.length - 1) {
      studio.pick([line[at + 1]])
      return
    }
    if (!object.join) return
    const part = stage.world.hitPart(stage.eye.camera, (x / stage.width) * 2 - 1, 1 - (y / stage.height) * 2, hit.name)
    if (part) studio.pick([part.name])
  }

  boxed(lost) {
    const { studio, stage, box } = this
    this.box = null
    this.boxes(false)
    if (!box || lost) return stage.over.draw()
    const [left, right] = [box.from.x, box.to.x].sort((a, b) => a - b)
    const [top, foot] = [box.from.y, box.to.y].sort((a, b) => a - b)
    const names = new Set()
    for (const name of stage.world.nodes.keys()) {
      const middle = stage.world.middleOf(name)
      const spot = middle && stage.spot(middle)
      if (spot && spot[0] >= left && spot[0] <= right && spot[1] >= top && spot[1] <= foot && !stage.world.isLocked(name)) names.add(this.reach(name))
    }
    studio.pick([...names], { add: box.from.shift })
    return stage.over.draw()
  }

  menu(begun, event) {
    const { studio, stage } = this
    if (this.ways?.on) return void this.onmenu?.({ x: event.clientX, y: event.clientY })
    const hit = stage.hit(begun.x, begun.y)
    if (hit && !this.holds(hit.name)) studio.pick([begun.deep ? hit.name : this.reach(hit.name)])
    else if (!hit) studio.pick([])
    this.onmenu?.({ x: event.clientX, y: event.clientY }, hit)
  }

  // point says what is under the pointer, once a picture.
  point(at) {
    this.pointed = at
    this.looks ||= requestAnimationFrame(() => {
      this.looks = 0
      const { studio, stage } = this
      if (!this.free || studio.playing || this.drag || studio.gesture) return
      if (this.ways?.on) return void this.ways.point(this.pointed)
      const hit = this.pointed && stage.hit(this.pointed.x, this.pointed.y)
      const name = hit ? this.reach(hit.name) : null
      stage.el.toggleAttribute('data-holds', !!hit && !studio.readOnly && studio.tool !== 'select' && this.holds(hit.name))
      if (name === studio.over) return
      studio.over = name
      stage.changed('picked')
      studio.draw('view')
    })
  }

  // ---- the wheel

  // wheel comes nearer with a mouse's wheel and with a pinch, and turns the eye with two fingers on a touchpad. With Shift
  // either slides the view.
  wheel(event) {
    if (!this.free) return
    event.preventDefault()
    const { stage } = this
    const { x, y } = this.place(event)
    const lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1
    const [dx, dy] = [event.deltaX * lines, event.deltaY * lines]
    // A pinch comes as a wheel with Ctrl, in steps far smaller than those of a real one.
    if (event.ctrlKey || event.metaKey) stage.zoom(Math.exp(lines === 1 && Math.abs(dy) < 50 ? dy * 0.01 : clamp(dy, -240, 240) * 0.0025), x, y)
    else if (event.shiftKey) stage.pan(-dx, -dy)
    else if (this.fingered(event)) stage.turn(-dx, -dy)
    else stage.zoom(Math.exp(Math.sign(dy) * clamp(Math.abs(dy), 40, 240) * 0.0016), x, y)
    if (this.ways?.on) this.point(this.pointed) // something else lies under it now
  }

  // fingered says whether fingers on a touchpad scroll, which no browser tells. They go both ways and begin in small steps;
  // a wheel goes up and down in large ones, or in lines. On a Mac the steps of a wheel are small too, but they are tenths
  // of a line as it counts them: 4.00024 px, as no finger does. What says nothing by itself belongs to the movement before.
  fingered({ deltaX, deltaY, deltaMode, timeStamp }) {
    const begins = timeStamp - this.scrolled > 300
    this.scrolled = timeStamp
    const step = Math.abs(deltaY)
    const off = Math.abs(step - Math.round(step))
    if (deltaMode || (!deltaX && off > 0 && off < 1e-3)) this.pad = false
    else if (deltaX || (begins && step < 20)) this.pad = true
    else if (begins && step >= 40) this.pad = false
    return this.pad
  }

  // ---- after a key

  // grab has what is picked follow the pointer until a click or Enter, or until Escape.
  grab(kind) {
    const { studio, stage } = this
    if (studio.readOnly || !studio.tops.length) return
    studio.gesture?.cancel()
    const at = this.at ?? { x: stage.width / 2, y: stage.height / 2 }
    const gesture = this.ways?.on ? this.ways.gesture(kind, at) : new Gesture(stage, studio, kind, at)
    if (!gesture) return
    if (!gesture.names.length) {
      const [name, ...more] = studio.tops
      studio.say(more.length ? 'All of these are locked or hidden' : `${name} is ${stage.world.isLocked(name) ? 'locked' : 'hidden'}`, 'A hand takes only what can be seen and is free', 'amber')
      return
    }
    gesture.loose = true
    studio.gesture = gesture
    studio.draw('view')
  }

  // key is a key while something follows the pointer or a handle is held; it answers whether it was for that.
  key(event) {
    const { gesture } = this.studio
    const { key } = event
    if (!gesture) return this.boxing && key === 'Escape' && (this.boxes(false), true)
    if (key === 'Escape') gesture.cancel()
    else if (key === 'Enter' || key === ' ') {
      if (gesture.scene) gesture.end()
      else gesture.cancel()
    } else if (/^[xyz]$/i.test(key) && !event.ctrlKey && !event.metaKey) gesture.hold('xyz'.indexOf(key.toLowerCase()))
    else if (/^[grs]$/i.test(key) && gesture.loose && !event.ctrlKey && !event.metaKey) this.grab({ g: 'move', r: 'turn', s: 'size' }[key.toLowerCase()])
    else gesture.type(key)
    return true
  }
}
