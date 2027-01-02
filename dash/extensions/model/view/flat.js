// flat.js: the texture of the body that is painted, laid flat beside it: the pictures that it wears, one map at a time,
// with the outlines of the pieces that it was cut into. It speaks as the stage does, so that the same hand (hands.js)
// turns the pointer into strokes on both; here a drag beside the paint slides the picture, for there is nothing to turn.
import { html, nothing, render, svg } from '../~kit/html.js'
import { clamp } from '../geo/vec.js'
import { flatOf } from '../paint/flat.js'
import { Hands } from './hands.js'
import { idle } from './soon.js'

const [LEAST, MOST] = [48, 32_768] // px that the whole texture is wide
const EDGE = 16 // px that stay free about it when it is all in view
const SQUARES = 8 // px of the chequer that shows where a texture lets something through

// SHEETS says of each map of a texture (SINGLES in world.js) in which picture it is, and in which of its bytes: height, edges
// and hollows are in none, and have one of their own made to be looked at.
export const SHEETS = { colour: ['colour'], roughness: ['rough', 1], metalness: ['rough', 2], occlusion: ['rough', 0], normal: ['normal'], glow: ['glow'], alpha: ['colour', 3] }

// partOf writes a part of a sheet, whose rows go from below, as a picture whose rows go from above. byte is the one of the
// four that shows alone as a grey, or null for all.
export function partOf({ data, size }, [x, y, wide, high], byte = null) {
  const out = new Uint8ClampedArray(wide * high * 4)
  for (let row = 0; row < high; row++) {
    let from = ((y + high - 1 - row) * size + x) * 4
    if (byte === null) {
      out.set(data.subarray(from, from + wide * 4), row * wide * 4)
      continue
    }
    for (let to = row * wide * 4, end = to + wide * 4; to < end; to += 4, from += 4) {
      out[to] = out[to + 1] = out[to + 2] = data[from + byte]
      out[to + 3] = 255
    }
  }
  return out
}

export class Flat {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.problem = null
    this.width = this.height = 0
    this.tray = 0 // px that the tools of the way are high
    this.top = 0 // px of that which lie over this: none where it stands below the body
    this.at = null // how it lies: { x, y, k }, the place of its lower left corner and how wide it is, or null while all of it shows
    this.sheet = null // what is drawn, and as which map
    this.flat = null // which place of the body is where (paint/flat.js), once that is known
    this.mesh = null // the mesh that this is of, or will be
    this.path = null // the outlines of the pieces, to draw
    this.canvas = Object.assign(document.createElement('canvas'), { ariaHidden: 'true' })
    this.lines = document.createElement('div')
    this.lines.className = 'over'
    el.append(this.canvas, this.lines)
    this.picture = document.createElement('canvas') // the texture itself, dot for dot
    this.hands = new FlatHands(this, studio)
    new ResizeObserver(() => this.fitTo()).observe(el)
    el.addEventListener('keydown', (event) => this.key(event))
  }

  get ways() {
    return this.studio.ways
  }

  // on says whether it shows: only where somebody paints, and has not put it away.
  get on() {
    const { ways } = this
    return ways?.way === 'paint' && ways.set.paint.sides !== 'body' && this.studio.place === 'edit'
  }

  // ---- as a stage

  focus() {
    this.el.focus({ preventScroll: true })
  }

  hit() {
    return null
  }

  turn(dx, dy) {
    this.pan(dx, dy)
  }

  pan(dx, dy) {
    const { x, y, k } = this.lies
    this.at = this.kept({ x: x + dx, y: y + dy, k })
    this.wake()
  }

  // zoom makes it smaller by a factor, about a place that stays.
  zoom(factor, px = this.width / 2, py = this.top + (this.height - this.top) / 2) {
    const { x, y, k } = this.lies
    const next = clamp(k / factor, LEAST, MOST)
    this.at = this.kept({ x: px - ((px - x) / k) * next, y: py - ((py - y) / k) * next, k: next })
    this.wake()
  }

  fit() {
    this.at = null
    this.wake()
  }

  // ---- how it lies

  fitTo() {
    const { clientWidth: width, clientHeight: height, offsetTop } = this.el
    const top = offsetTop > this.el.parentElement.offsetTop ? 0 : this.tray
    if (width === this.width && height === this.height && top === this.top) return
    Object.assign(this, { width, height, top })
    this.wake()
  }

  get lies() {
    if (this.at) return this.at
    const { width, height, top } = this
    const k = Math.max(LEAST, Math.min(width, height - top) - EDGE * 2)
    return { x: (width - k) / 2, y: top + (height - top + k) / 2, k }
  }

  // kept leaves a part of it in view, wherever it is slid.
  kept({ x, y, k }) {
    const { width, height, top } = this
    return { x: clamp(x, 40 - k, width - 40), y: clamp(y, top + 40, height + k - 40), k }
  }

  // spot is where a place of the texture shows, and placeAt which one lies at a place of the view, both from 0 to 1.
  spot([u, v]) {
    const { x, y, k } = this.lies
    return [x + u * k, y - v * k]
  }

  placeAt(px, py) {
    const { x, y, k } = this.lies
    return [(px - x) / k, (y - py) / k]
  }

  // ---- what lies under the pointer

  // meet is the place of the body under a place of this view, as Held.meet tells one. Between two pieces it is the nearest
  // one that the brush reaches from there; null is where there is none.
  meet(px, py, reach = 0) {
    let found = this.flat?.at(...this.placeAt(px, py))
    for (let far = Math.min(3, reach); this.flat && !found && far > 0 && far <= reach; far += Math.max(2, reach / 8)) {
      for (let i = 0; i < 12 && !found; i++) found = this.flat.at(...this.placeAt(px + Math.cos((i / 6) * Math.PI) * far, py + Math.sin((i / 6) * Math.PI) * far))
    }
    const [copy] = found ? this.ways.held.copies() : []
    return copy ? { ...found, copy, flat: true } : null
  }

  // metre is how many metres of the body lie under one px here, at a place that meet found.
  metre({ triangle }) {
    const { index, positions, uvs } = this.flat.mesh
    const corners = [0, 1, 2].map((k) => index[triangle * 3 + k])
    const large = areaOf(corners.map((i) => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]))
    const flat = areaOf(corners.map((i) => [uvs[i * 2], uvs[i * 2 + 1], 0]))
    return Math.sqrt(large / Math.max(1e-12, flat)) / this.lies.k
  }

  // to is where a place of the body lies here, from 0 to 1, or null.
  to(place) {
    return this.flat?.to(place) ?? null
  }

  // lay finds out how a body lies here. It takes a moment for a large one, so it goes in steps while nothing else is to be
  // done; one that lies as the one before did, as after each stroke, has it at once, or as soon as that is found out.
  lay(made) {
    const { mesh } = made
    if (this.mesh === mesh) return
    const same = this.mesh && alikeIn(this.mesh.uvs, mesh.uvs) && alikeIn(this.mesh.positions, mesh.positions)
    this.mesh = mesh
    if (same) return
    this.flat = this.path = null
    const work = (this.work = {})
    let flat
    const steps = [
      () => (flat = flatOf(made)),
      () => (this.path = pathOf(flat.lines)),
      () => flat.at(0.5, 0.5),
      () => flat.to([0, 0, 0]),
      () => (this.flat = flat),
    ]
    const go = () => {
      if (this.work !== work || !steps.length) return
      steps.shift()()
      this.wake()
      idle(go)
    }
    idle(go)
  }

  // ---- drawing it

  wake() {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0
      if (this.on) this.draw()
    })
  }

  // look is asked when the page is drawn: it finds what there is to show now.
  look() {
    this.el.hidden = !this.on
    if (!this.on) return
    this.fitTo()
    this.take()
    this.wake()
  }

  // take reads the sheet of the map that shows, all of it or the parts that changed: [x, y, wide, high] in its own dots.
  take(part = null) {
    const { studio, picture } = this
    const { held } = this.ways
    const map = studio.map ?? 'colour'
    const found = held.sheet(map)
    if (!found) return // it is still made: what was there stays
    this.lay(found.made)
    const { data = null, size = 0, byte = null, plain = null } = found
    const whole = data !== this.sheet?.data || map !== this.sheet?.map
    if (whole || !part) this.sheet = { map, data, size, plain }
    if (!data) return
    if (picture.width !== size) picture.width = picture.height = size
    const box = whole || !part ? [0, 0, size, size] : part
    const [x, y, wide, high] = box
    if (!wide || !high) return
    picture.getContext('2d').putImageData(new ImageData(partOf(found, box, byte), wide, high), x, size - y - high)
  }

  // changed is told of a part of the texture that a stroke has just painted: [x, y, wide, high] in its own dots, from below.
  changed(part) {
    if (!this.on) return
    this.take(part)
    this.wake()
  }

  draw() {
    const { canvas, width, height, picture, sheet } = this
    if (!width || !height) return
    const ratio = clamp(devicePixelRatio * (this.studio.stage?.scale ?? 1), 1, 2)
    const [wide, high] = [Math.round(width * ratio), Math.round(height * ratio)]
    if (canvas.width !== wide || canvas.height !== high) Object.assign(canvas, { width: wide, height: high })
    const on = canvas.getContext('2d')
    const { x, y, k } = this.lies
    const colours = getComputedStyle(this.el)
    on.setTransform(ratio, 0, 0, ratio, 0, 0)
    on.clearRect(0, 0, width, height)
    on.save()
    on.beginPath()
    on.rect(x, y - k, k, k)
    on.clip()
    if (sheet?.data) {
      if (sheet.map === 'colour') this.chequer(on, colours)
      // Seen near, each dot of it is a square, as whoever paints fine things wants to see it.
      on.imageSmoothingEnabled = k * ratio < sheet.size * 3
      on.imageSmoothingQuality = 'high'
      on.drawImage(picture, x, y - k, k, k)
    } else {
      on.fillStyle = sheet?.plain ?? colours.getPropertyValue('--fd-module-2')
      on.fillRect(x, y - k, k, k)
    }
    on.restore()
    on.strokeStyle = colours.getPropertyValue('--fd-rule-2')
    on.strokeRect(x - 0.5, y - k - 0.5, k + 1, k + 1)
    if (this.path) this.pieces(on, colours, ratio)
    this.over()
  }

  chequer(on, colours) {
    const { width, height } = this
    on.fillStyle = colours.getPropertyValue('--fd-module')
    on.fillRect(0, 0, width, height)
    on.fillStyle = colours.getPropertyValue('--fd-module-2')
    for (let x = 0; x < width; x += SQUARES * 2) for (let y = 0; y < height; y += SQUARES) on.fillRect(x + ((y / SQUARES) % 2) * SQUARES, y, SQUARES, SQUARES)
  }

  // pieces are the outlines of what the body was cut into: a dark line with a light one beside it shows on every colour.
  pieces(on, colours, ratio) {
    const { x, y, k } = this.lies
    on.setTransform(k * ratio, 0, 0, -k * ratio, x * ratio, y * ratio)
    for (const [wide, tone] of [[2.5, 'rgb(0 0 0 / 0.35)'], [1, 'rgb(255 255 255 / 0.7)']]) {
      on.lineWidth = wide / k
      on.strokeStyle = tone
      on.stroke(this.path)
    }
    on.setTransform(ratio, 0, 0, ratio, 0, 0)
  }

  // over is what the hand draws over it: the ring of the brush.
  over() {
    const { hand } = this.ways
    render(html`<svg class="lines" aria-hidden="true">${hand?.overFlat?.(this) ?? nothing}</svg>`, this.lines)
  }

  // line is a way through places of the texture as an SVG path. Where it goes over a cut, it is broken off.
  line(places, { closed = false } = {}) {
    const spots = places.map((one) => one && this.spot(one))
    const far = this.lies.k * 0.2
    let out = ''
    const all = closed ? [...spots, spots[0]] : spots
    all.forEach((spot, i) => {
      const last = all[i - 1]
      if (spot) out += `${last && Math.hypot(spot[0] - last[0], spot[1] - last[1]) < far ? 'L' : 'M'}${spot[0].toFixed(1)} ${spot[1].toFixed(1)}`
    })
    return svg`<path class="ring halo" d=${out}/><path class="ring" d=${out}/>`
  }

  // ---- keys

  key(event) {
    if (event.target !== this.el || event.ctrlKey || event.metaKey || event.altKey) return
    const far = event.shiftKey ? 120 : 30
    const does = { ArrowLeft: () => this.pan(far, 0), ArrowRight: () => this.pan(-far, 0), ArrowUp: () => this.pan(0, far), ArrowDown: () => this.pan(0, -far), '+': () => this.zoom(1 / 1.25), '=': () => this.zoom(1 / 1.25), '-': () => this.zoom(1.25), Home: () => this.fit(), f: () => this.fit(), F: () => this.fit() }[event.key]
    if (!does) return
    event.preventDefault()
    event.stopPropagation()
    does()
  }
}

// FlatHands is the same hand, over the flat texture.
class FlatHands extends Hands {
  get ways() {
    const { studio, stage } = this
    const { ways } = studio
    return { on: true, press: (...of) => ways.press(...of, stage), move: (...of) => ways.move(...of), release: (lost) => ways.release(lost), point: (at) => ways.point(at, stage), click() {}, enter() {}, gesture: () => null }
  }

  get free() {
    return super.free && this.stage.on
  }
}

// alikeIn says whether two lists of numbers are the same.
function alikeIn(one, other) {
  if (one === other) return true
  if (one.length !== other.length) return false
  for (let i = 0; i < one.length; i++) if (one[i] !== other[i]) return false
  return true
}

function pathOf(lines) {
  const path = new Path2D()
  for (let i = 0; i < lines.length; i += 4) {
    path.moveTo(lines[i], lines[i + 1])
    path.lineTo(lines[i + 2], lines[i + 3])
  }
  return path
}

const areaOf = ([a, b, c]) => {
  const [p, q] = [b, c].map((one) => one.map((n, k) => n - a[k]))
  return Math.hypot(p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]) / 2
}
