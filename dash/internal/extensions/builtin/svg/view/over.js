// over.js: what lies over the open drawing: what of it nobody will see, the grid and the keylines, the outlines of what is
// under the pointer and of what is picked with the handles to take hold of it, the lines a drag lines up with, and where
// an AI just worked. All of it is in the pixels of the screen, so that it stays as thin at any size.
import { sizing, turning } from '../~kit/cursor.js'
import { html, keyed, nothing, render, repeat, svg } from '../~kit/html.js'
import { distances, union } from '../~kit/snap.js'
import { topmost } from '../doc/edit.js'
import { isLocked } from '../doc/lock.js'
import { boxOf, drawnKids, insideOf, isGroup, isShape, kindOf, pathOf, viewOf } from '../doc/measure.js'
import { attr } from '../doc/xml.js'
import { apply, mul } from '../geo/matrix.js'
import { number, plain } from '../geo/number.js'
import { write } from '../geo/path.js'
import { frameOf, leanOf, SIDES, spotOf } from './frame.js'
import { size, turn } from './gestures.js'
import { keylinesOf } from './snaps.js'

const PARTS = 400 // shapes of a group that get an outline each
const LEAST = 8 // px that a unit is wide from which the grid shows
const AWAY = 6 // px that the handles of a small shape stand away from it

const outlines = new WeakMap()
// outlineOf is the path of a shape as it stands in its file.
function outlineOf(drawing, node) {
  if (!outlines.has(node)) outlines.set(node, kindOf(node) === 'path' ? (attr(node, 'd') ?? '') : write(pathOf(drawing, node), 4))
  return outlines.get(node)
}

// apart moves two sides of a frame away from each other, so far that their handles leave what lies between them free.
function apart(at, one, other) {
  const [[ax, ay], [bx, by]] = [at[one[1]], at[other[1]]]
  const far = Math.hypot(bx - ax, by - ay) || 1
  const [dx, dy] = [((bx - ax) / far) * AWAY, ((by - ay) / far) * AWAY]
  for (const side of one) at[side] = [at[side][0] - dx, at[side][1] - dy]
  for (const side of other) at[side] = [at[side][0] + dx, at[side][1] + dy]
}

export class Over {
  constructor(canvas, el) {
    this.canvas = canvas
    this.studio = canvas.studio
    this.el = el
  }

  // spot is a place of the drawing on the canvas.
  spot(x, y) {
    const at = this.canvas.stage.view(x, y)
    return [at.x, at.y]
  }

  draw() {
    const { studio, canvas } = this
    const { doc, gesture, editing, tool } = studio
    canvas.el.dataset.tool = tool
    canvas.el.toggleAttribute('data-editing', !!editing)
    if (!doc) {
      render(nothing, this.el)
      return
    }
    const { shown } = doc
    const view = viewOf(shown)
    const keys = gesture?.keys ?? studio.picked
    const nodes = topmost(keys.map((key) => shown.get(key)).filter(Boolean))
    const quiet = !!editing || gesture?.quiet
    const points = tool === 'points' && nodes.length === 1 && isShape(nodes[0])
    const frame = quiet || points || tool === 'gradient' || !nodes.length ? null : frameOf(shown, nodes)
    render(
      html`<svg class="lines">
          ${this.outside(view)}
          ${studio.isGrid ? this.grid(view) : nothing}
          ${studio.keylines ? this.keylines(view) : nothing}
          ${gesture || editing || !studio.over || studio.picked.includes(studio.over) ? nothing : this.outline(shown, [shown.get(studio.over)], 'hover')}
          ${repeat(studio.marks, (mark) => mark.id, (mark) => this.outline(shown, mark.keys.map((key) => shown.get(key)), 'theirs'))}
          ${quiet ? nothing : this.outline(shown, nodes, 'picked', frame)}
          ${frame ? this.handles(frame, nodes) : nothing}
          ${points ? canvas.points.draw() : nothing}
          ${canvas.pen.draw()}
          ${canvas.ramp.draw()}
          ${gesture ? this.guides(gesture) : canvas.alt ? this.distances(shown, nodes) : nothing}
        </svg>
        ${frame && gesture?.kind !== 'pick' ? this.size(frame, gesture) : nothing}
        ${repeat(studio.marks, (mark) => mark.id, (mark) => this.mark(shown, mark))}`,
      this.el,
    )
  }

  // outside dims what of the drawing lies past its edges, where nobody will see it.
  outside({ x, y, width, height }) {
    const { clientWidth: w, clientHeight: h } = this.canvas.el
    const [a, b] = this.spot(x, y)
    const { zoom } = this.canvas.stage.at
    return svg`<path class="outside" fill-rule="evenodd" d=${`M0 0H${w}V${h}H0ZM${a} ${b}v${height * zoom}h${width * zoom}V${b}Z`}></path><rect class="edge" x=${a - 0.5} y=${b - 0.5} width=${width * zoom + 1} height=${height * zoom + 1}></rect>`
  }

  // grid is a line for each unit of the drawing, once they are far enough apart to be seen.
  grid({ x, y, width, height }) {
    const { zoom } = this.canvas.stage.at
    const seen = this.canvas.stage.seen()
    if (zoom < LEAST) return nothing
    const [left, right] = [Math.max(x, Math.floor(seen.x)), Math.min(x + width, Math.ceil(seen.x + seen.width))]
    const [top, bottom] = [Math.max(y, Math.floor(seen.y)), Math.min(y + height, Math.ceil(seen.y + seen.height))]
    const [x0, y0] = this.spot(left, top)
    const [x1, y1] = this.spot(right, bottom)
    let [fine, half] = ['', '']
    for (let i = Math.ceil(left); i <= right; i++) {
      const line = `M${this.spot(i, 0)[0].toFixed(1)} ${y0.toFixed(1)}V${y1.toFixed(1)}`
      if (Math.abs(i - x - width / 2) < 1e-9) half += line
      else if (i > x && i < x + width) fine += line
    }
    for (let i = Math.ceil(top); i <= bottom; i++) {
      const line = `M${x0.toFixed(1)} ${this.spot(0, i)[1].toFixed(1)}H${x1.toFixed(1)}`
      if (Math.abs(i - y - height / 2) < 1e-9) half += line
      else if (i > y && i < y + height) fine += line
    }
    return svg`<path class="grid" style=${`opacity: ${Math.min(1, (zoom - LEAST) / 12 + 0.3)}`} d=${fine}></path><path class="grid" data-half d=${half}></path>`
  }

  keylines(view) {
    const lines = keylinesOf(view)
    if (!lines) return nothing
    const { zoom } = this.canvas.stage.at
    const { circle } = lines
    const [cx, cy] = this.spot(circle.x + circle.width / 2, circle.y + circle.height / 2)
    return svg`<g class="keyline"><circle cx=${cx} cy=${cy} r=${(circle.width / 2) * zoom}></circle>${lines.boxes.map((box) => {
      const [x, y] = this.spot(box.x, box.y)
      return svg`<rect x=${x} y=${y} width=${box.width * zoom} height=${box.height * zoom} rx=${zoom}></rect>`
    })}</g>`
  }

  // outline goes along the shapes of some elements, and around a frame. What lies under it keeps it apart from a drawing of
  // the same colour. Around one shape the frame says enough: its own edge would cover a thin one, and the colour that
  // somebody is just choosing for it.
  outline(drawing, nodes, kind, frame = null) {
    const alone = frame && nodes.length === 1 && isShape(nodes[0])
    const ways = alone ? [] : nodes.filter(Boolean).flatMap((node) => this.ways(drawing, node))
    if (frame) ways.push({ d: this.corners(frame) })
    const lines = (name) => ways.map(({ d, m }) => svg`<path class=${name} data-kind=${kind} transform=${m ? `matrix(${m.map((v) => number(v, 5)).join(' ')})` : nothing} d=${d}></path>`)
    return svg`${lines('under')}${lines('outline')}`
  }

  // ways go along a shape, along every shape of a group, and around what is none.
  ways(drawing, node) {
    const { zoom, x, y } = this.canvas.stage.at
    const shapes = []
    const go = (one) => {
      if (shapes.length > PARTS) return
      if (isGroup(one)) drawnKids(one).forEach(go)
      else shapes.push(one)
    }
    go(node)
    if (shapes.length > PARTS) return this.around(drawing, node)
    return shapes.flatMap((one) => (isShape(one) ? [{ d: outlineOf(drawing, one), m: mul([zoom, 0, 0, zoom, x, y], insideOf(drawing, one)) }] : this.around(drawing, one)))
  }

  around(drawing, node) {
    const frame = frameOf(drawing, [node])
    return frame ? [{ d: this.corners(frame) }] : []
  }

  corners = (frame) => `M${['nw', 'ne', 'se', 'sw'].map((side) => this.spot(...spotOf(frame, side)).map((v) => v.toFixed(2)).join(' ')).join('L')}Z`

  // handles take hold of the frame around what is picked.
  handles(frame, nodes) {
    const { gesture, tool, readOnly } = this.studio
    if (gesture || readOnly || (tool !== 'select' && tool !== 'scale') || nodes.some(isLocked)) return nothing
    const [one] = nodes
    if (nodes.length === 1 && kindOf(one) === 'line') return this.ends()
    const { zoom } = this.canvas.stage.at
    const long = Math.hypot(frame.m[0], frame.m[1]) * zoom
    const small = { x: frame.box.width * long < 26, y: frame.box.height * long < 26 }
    const flat = { x: !(frame.box.width > 0), y: !(frame.box.height > 0) }
    const at = Object.fromEntries(SIDES.map((side) => [side, this.spot(...spotOf(frame, side))]))
    // A shape a few pixels high or wide has them around it, so that a press on the shape means the shape.
    if (small.y && !flat.y) apart(at, ['nw', 'n', 'ne'], ['sw', 's', 'se'])
    if (small.x && !flat.x) apart(at, ['nw', 'w', 'sw'], ['ne', 'e', 'se'])
    const angle = leanOf(frame)
    const press = (side) => (event) => this.press(event, () => size(this.canvas, event, side))
    const twist = (side) => (event) => this.press(event, () => turn(this.canvas, event, side))
    const [cx, cy] = [(at.nw[0] + at.se[0]) / 2, (at.nw[1] + at.se[1]) / 2]
    // Just outside a corner it is turned.
    const out = ([x, y]) => {
      const far = Math.hypot(x - cx, y - cy) || 1
      return [x + ((x - cx) / far) * 13, y + ((y - cy) / far) * 13]
    }
    return svg`
      ${flat.x || flat.y ? nothing : ['nw', 'ne', 'se', 'sw'].map((side) => svg`<circle class="twist" style=${`cursor: ${turning(side, angle)}`} cx=${out(at[side])[0]} cy=${out(at[side])[1]} r="11" @pointerdown=${twist(side)}></circle>`)}
      ${[['n', 'nw', 'ne'], ['e', 'ne', 'se'], ['s', 'se', 'sw'], ['w', 'sw', 'nw']]
        .filter(([side]) => !(/[ns]/.test(side) ? small.x || flat.y : small.y || flat.x))
        .map(([side, a, b]) => svg`<line class="side" style=${`cursor: ${sizing(side, angle)}`} x1=${at[a][0]} y1=${at[a][1]} x2=${at[b][0]} y2=${at[b][1]} @pointerdown=${press(side)}></line>`)}
      ${(flat.x ? ['n', 's'] : flat.y ? ['e', 'w'] : ['nw', 'ne', 'se', 'sw']).map((side) => svg`<rect class="corner" data-side=${side} style=${`cursor: ${sizing(side, angle)}`} x="-4" y="-4" width="8" height="8" rx="1.5" transform=${`translate(${at[side][0].toFixed(2)} ${at[side][1].toFixed(2)}) rotate(${angle.toFixed(2)})`} @pointerdown=${press(side)}></rect>`)}`
  }

  // ends are the two of a line, which move one by one.
  ends() {
    const shape = this.canvas.points.shape()
    if (!shape) return nothing
    return [0, 1].map((at) => {
      const point = shape.runs[0]?.points[at]
      if (!point) return nothing
      const [x, y] = this.spot(...apply(shape.m, [point.x, point.y]))
      const press = (event) =>
        this.press(event, () => {
          this.canvas.points.on = new Set([`0.${at}`])
          this.canvas.points.drag(event, { run: 0, at })
        })
      return svg`<circle class="corner" cx=${x} cy=${y} r="5" @pointerdown=${press}></circle>`
    })
  }

  press(event, work) {
    if (event.button !== 0 || this.canvas.stage.panning) return
    event.stopPropagation()
    this.canvas.el.focus({ preventScroll: true })
    work()
  }

  guides({ lines = [], gaps = [], rubber }) {
    const span = (axis, at, from, to) => {
      const [a, b] = axis === 'x' ? [this.spot(at, from), this.spot(at, to)] : [this.spot(from, at), this.spot(to, at)]
      return { x1: a[0], y1: a[1], x2: b[0], y2: b[1] }
    }
    return svg`
      ${lines.map((line) => {
        const { x1, y1, x2, y2 } = span(line.axis, line.at, line.from, line.to)
        return svg`<line class="guide" x1=${x1} y1=${y1} x2=${x2} y2=${y2}></line>`
      })}
      ${gaps.map((gap) => this.measure(gap))}
      ${rubber ? this.rubber(rubber) : nothing}`
  }

  rubber({ x, y, width, height }) {
    const { zoom } = this.canvas.stage.at
    const [left, top] = this.spot(x, y)
    return svg`<rect class="rubber" x=${left} y=${top} width=${width * zoom} height=${height * zoom}></rect>`
  }

  // measure is a way between two things, with how long it is.
  measure({ axis, from, to, at }) {
    const [a, b] = axis === 'x' ? [this.spot(from, at), this.spot(to, at)] : [this.spot(at, from), this.spot(at, to)]
    const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const said = plain(to - from, 2)
    const wide = said.length * 6.6 + 8
    return svg`<g class="measure"><line x1=${a[0]} y1=${a[1]} x2=${b[0]} y2=${b[1]}></line><rect x=${mx - wide / 2} y=${my - 8} width=${wide} height="16" rx="3"></rect><text x=${mx} y=${my + 4}>${said}</text></g>`
  }

  // distances shows, with Alt, how far what is picked is from what is under the pointer, or from the drawing's edges.
  distances(drawing, nodes) {
    const own = union(nodes.map((node) => boxOf(drawing, node)))
    if (!own) return nothing
    const { over, picked } = this.studio
    const at = over && !picked.includes(over) ? boxOf(drawing, drawing.get(over)) : null
    const other = at ?? viewOf(drawing)
    const [x, y] = this.spot(other.x, other.y)
    const { zoom } = this.canvas.stage.at
    // The box that is measured to: a group's shows nowhere else.
    return svg`${at ? svg`<rect class="to" x=${x} y=${y} width=${at.width * zoom} height=${at.height * zoom}></rect>` : nothing}${distances(own, other, 1 / zoom).map((one) => this.measure(one))}`
  }

  // size says how large what is picked is, or how far it is turned.
  size(frame, gesture) {
    const spots = ['nw', 'ne', 'se', 'sw'].map((side) => this.spot(...spotOf(frame, side)))
    const low = Math.max(...spots.map(([, y]) => y))
    const middle = (Math.min(...spots.map(([x]) => x)) + Math.max(...spots.map(([x]) => x))) / 2
    const k = Math.hypot(frame.m[0], frame.m[1])
    const said = gesture?.say ?? `${plain(frame.box.width * k, 2)} × ${plain(frame.box.height * Math.hypot(frame.m[2], frame.m[3]), 2)}`
    return html`<div class="size" style=${`transform: translate(${middle}px, ${low + 9}px)`}><span>${said}</span></div>`
  }

  // mark names who just changed what it lies over.
  mark(drawing, mark) {
    const box = union(mark.keys.map((key) => drawing.get(key)).filter(Boolean).map((node) => boxOf(drawing, node)))
    if (!box) return nothing
    const [x, y] = this.spot(box.x, box.y)
    return keyed(mark.id, html`<b class="by-mark" style=${`transform: translate(${x}px, ${y - 24}px)`}>${mark.by}</b>`)
  }
}
