// ramp.js: the gradient tool. Where the colours of what is picked go lies over it as a line with its stops beside it: a
// drag draws it anew, its ends and its stops can be pulled, and a press on the line is one more stop.
import { nothing, svg } from '../~kit/html.js'
import { begin, gradientOf, lineOf, setLine, setStops, stopAt, stopsOf } from '../doc/gradient.js'
import { boxOf, isShape, kindOf } from '../doc/measure.js'
import { stylesOf } from '../doc/style.js'
import { css, leaves, Paint } from './paint.js'
import { along, placesOf, spotAt } from './snaps.js'

const REACH = 11 // px around an end or a stop where a press takes it
const SIDE = 7 // px beside the line where a press is on it
const BESIDE = 22 // px from the line to its stops
const TITLE = 'Change a gradient'

const place = ([x, y]) => ({ x, y })
const shareOf = (v) => Math.min(1, Math.max(0, v))

export class Ramp {
  constructor(canvas) {
    this.canvas = canvas
    this.studio = canvas.studio
    this.paint = new Paint({ studio: this.studio })
    this.name = 'fill' // which of a shape's paints it is at first: its fill, or its line
    this.kind = 'linear' // of a new one
    this.way = null // {key, angle}: where a hand has put the edge of a round one
    this.over = null
  }

  // here is the gradient that lies over what is picked: {node, shape, name, round, stops, from, to, side}.
  here(drawing = this.studio.doc?.shown) {
    if (!drawing) return null
    const { picked, ground } = this.studio
    const styles = stylesOf(drawing, ground)
    const shapes = leaves(picked.map((key) => drawing.get(key)).filter(Boolean)).filter((node) => isShape(node) || kindOf(node) === 'text')
    for (const name of this.name === 'stroke' ? ['stroke', 'fill'] : ['fill', 'stroke']) {
      for (const shape of shapes) {
        const node = gradientOf(drawing, styles.get(shape, name))
        const line = node && lineOf(drawing, node, shape, { angle: this.way?.key === node.key ? this.way.angle : 0 })
        if (line) return { node, shape, name, round: kindOf(node) === 'radialGradient', stops: stopsOf(drawing, node), ...line }
      }
    }
    return null
  }

  // on is where its parts are on the canvas: its ends, and for each stop its place on the line and that of its chip.
  on({ from, to, stops }) {
    const spot = ([x, y]) => {
      const at = this.canvas.stage.view(x, y)
      return [at.x, at.y]
    }
    const [a, b] = [spot(from), spot(to)]
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const [ux, uy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long]
    // Its chips are above it, or at its right when it goes straight down.
    const by = ux > 1e-6 || (Math.abs(ux) <= 1e-6 && uy < 0) ? 1 : -1
    return {
      a,
      b,
      long,
      way: [ux, uy],
      chips: stops.map((stop) => {
        const [x, y] = [a[0] + ux * long * stop.at, a[1] + uy * long * stop.at]
        return { stop, x, y, cx: x + uy * BESIDE * by, cy: y - ux * BESIDE * by }
      }),
    }
  }

  // at says what of it is under the pointer: a stop, an end or a place of the line.
  at(event, here = this.here()) {
    if (!here) return null
    const box = this.canvas.el.getBoundingClientRect()
    const [x, y] = [event.clientX - box.left, event.clientY - box.top]
    const { a, b, way, long, chips } = this.on(here)
    const found = [
      ...chips.map(({ cx, cy }, stop) => ({ stop, away: Math.hypot(cx - x, cy - y) })),
      { end: 'from', away: Math.hypot(a[0] - x, a[1] - y) },
      { end: 'to', away: Math.hypot(b[0] - x, b[1] - y) },
    ].filter((one) => one.away <= REACH)
    if (found.length) return found.reduce((least, one) => (one.away < least.away ? one : least))
    const [dx, dy] = [x - a[0], y - a[1]]
    const t = (dx * way[0] + dy * way[1]) / long
    return t >= 0 && t <= 1 && Math.abs(dx * way[1] - dy * way[0]) <= SIDE ? { t } : null
  }

  // follow has the pointer say what it is on; false when the tool is not at work.
  follow(event) {
    const { studio, canvas } = this
    if (studio.tool !== 'gradient') return false
    const found = this.at(event)
    const over = found ? null : canvas.item(event, { deep: true })
    canvas.el.dataset.on = found?.stop !== undefined ? 'stop' : found?.end ? 'end' : found ? 'line' : ''
    if (JSON.stringify([found?.stop, found?.end]) !== JSON.stringify([this.over?.stop, this.over?.end]) || studio.over !== over) {
      this.over = found
      studio.over = studio.picked.includes(over) ? null : over
      studio.draw('canvas')
    }
    return true
  }

  down(event) {
    const { canvas, studio } = this
    const here = this.here(studio.doc.drawing)
    const found = this.at(event, here)
    if (found?.stop !== undefined) return this.slide(event, here, found.stop)
    if (found?.end) return this.pull(event, here, found.end)
    const key = canvas.item(event, { deep: true })
    // What is under the pointer is meant when nothing is picked.
    if (!studio.picked.length && key) studio.pick([key])
    return this.fresh(event, here, { click: () => (found ? this.add(here, found.t) : studio.pick(key ? [key] : [])) })
  }

  // places are what an end lines up with: the drawing's edges, the other shapes, and the shape itself first.
  places = (shape) => [boxOf(this.studio.doc.drawing, shape), ...placesOf(this.canvas)].filter(Boolean)

  // hold shows what a hand does to it, and writes it when that lets go.
  hold(title) {
    const { studio } = this
    let last = null
    return {
      show: (work, gesture) => {
        last = studio.doc.draft()
        work(last)
        studio.doc.show(last.drawing)
        studio.gesture = { kind: 'gradient', keys: studio.picked, ...gesture }
      },
      drop: () => last && studio.commit(last, title),
    }
  }

  // pull moves an end. The middle of a round one takes its edge along.
  pull(event, here, end) {
    const { node, shape, from, to } = here
    const held = this.hold(TITLE)
    const places = this.places(shape)
    const other = end === 'from' && !here.round ? to : from
    this.canvas.drag(event, {
      cursor: 'move',
      move: ({ to: at, shift, free }) => {
        const spot = shift ? along(this.canvas, place(other), at, places, { free }) : spotAt(this.canvas, at, places, { free })
        const next = [spot.x, spot.y]
        const line = end === 'to' ? { from, to: next } : { from: next, to: here.round ? [to[0] + next[0] - from[0], to[1] + next[1] - from[1]] : to }
        held.show((draft) => this.line(draft, node.key, shape.key, line), { lines: spot.lines })
      },
      drop: held.drop,
    })
  }

  // line writes where a gradient goes; the edge of a round one stays where the hand has it.
  line(draft, key, shape, line) {
    this.way = { key, angle: setLine(draft, key, shape, line) }
  }

  // slide moves a stop along the line.
  slide(event, here, at) {
    const { studio, canvas } = this
    const { node, stops } = here
    const held = this.hold(TITLE)
    studio.stop = at
    studio.draw()
    canvas.drag(event, {
      cursor: 'grabbing',
      pans: false,
      move: ({ event: now, free }) => {
        const { a, way, long, chips } = this.on(here)
        // Its place goes along as the chip does, from where it was taken.
        const by = (now.clientX - event.clientX) * way[0] + (now.clientY - event.clientY) * way[1]
        const was = (chips[at].x - a[0]) * way[0] + (chips[at].y - a[1]) * way[1]
        const fine = free ? 1000 : 100
        const next = { ...stops[at], at: Math.round(shareOf((was + by) / long) * fine) / fine }
        const all = stops.map((one, i) => (i === at ? next : one))
        studio.stop = [...all].sort((p, q) => p.at - q.at).indexOf(next)
        held.show((draft) => setStops(draft, node.key, all), { say: `${Math.round(next.at * 1000) / 10} %` })
      },
      drop: held.drop,
      cancel: () => (studio.stop = at),
    })
  }

  // fresh draws it anew from a press to where it is let go: another way for the gradient there is, or a new one.
  fresh(event, here, { click }) {
    const { canvas, studio } = this
    const { drawing } = studio.doc
    const nodes = studio.nodes
    this.paint.start(drawing, nodes)
    const keys = here ? [] : this.paint.places(this.name)
    const shape = here?.shape ?? leaves(nodes).find((node) => isShape(node) || kindOf(node) === 'text')
    if (!shape || (!here && !keys.length)) return canvas.drag(event, { click })
    const held = this.hold(here ? TITLE : `${this.name === 'stroke' ? 'Line' : 'Fill'} of ${studio.called()}`)
    const places = this.places(shape)
    const first = spotAt(canvas, canvas.stage.world(event), places, { free: event.ctrlKey || event.metaKey })
    return canvas.drag(event, {
      click,
      cursor: 'crosshair',
      move: ({ to, shift, free }) => {
        const spot = shift ? along(canvas, first, to, places, { free }) : spotAt(canvas, to, places, { free })
        held.show((draft) => {
          const key = here?.node.key ?? begin(draft, keys, this.name, this.kind)
          this.line(draft, key, shape.key, { from: [first.x, first.y], to: [spot.x, spot.y] })
        }, { lines: spot.lines })
      },
      drop: held.drop,
    })
  }

  // add puts a stop on the line, of the colour that is there.
  add({ node, stops }, t) {
    const next = stopAt(stops, Math.round(t * 100) / 100)
    const all = [...stops, next]
    this.studio.stop = [...all].sort((a, b) => a.at - b.at).indexOf(next)
    this.write(node, all)
  }

  write(node, stops) {
    const draft = this.studio.doc.draft()
    setStops(draft, node.key, stops)
    this.studio.commit(draft, TITLE)
  }

  // press is what a key does while it lies there: it takes the picked stop away, or moves it. It answers whether it did.
  press(event, step) {
    const here = this.here(this.studio.doc?.drawing)
    if (!here) return false
    const { node, stops } = here
    const at = Math.min(this.studio.stop, stops.length - 1)
    if (/^(Delete|Backspace)$/.test(event.key)) {
      if (stops.length > 1) this.write(node, stops.filter((_, i) => i !== at))
      return true
    }
    if (event.key === 'Tab') {
      this.studio.stop = (at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length
      this.studio.draw()
      return true
    }
    if (!step) return false
    const next = { ...stops[at], at: Math.round(shareOf(stops[at].at + step * (event.shiftKey ? 0.1 : 0.01)) * 100) / 100 }
    const all = stops.map((one, i) => (i === at ? next : one))
    this.studio.stop = [...all].sort((a, b) => a.at - b.at).indexOf(next)
    this.write(node, all)
    return true
  }

  // ---- what shows

  draw() {
    const { studio, over } = this
    const here = studio.tool === 'gradient' && this.here()
    if (!here) return nothing
    const { a, b, chips } = this.on(here)
    const at = Math.min(studio.stop, chips.length - 1)
    const quiet = !!studio.gesture
    const line = (name) => svg`<line class=${name} x1=${a[0]} y1=${a[1]} x2=${b[0]} y2=${b[1]}></line>`
    const say = studio.gesture?.kind === 'gradient' && studio.gesture.say
    return svg`<g class="ramp-line">
      ${here.round ? svg`<path class="under" d=${this.edge(here)}></path><path class="edge-of" d=${this.edge(here)}></path>` : nothing}
      ${line('under')}${line('way')}
      ${chips.map(({ x, y, cx, cy }) => svg`<line class="arm" x1=${x} y1=${y} x2=${cx} y2=${cy}></line><circle class="tick" cx=${x} cy=${y} r="2.5"></circle>`)}
      ${[['from', a], ['to', b]].map(([end, [x, y]]) => svg`<circle class="dot-on" data-end=${end} ?data-over=${!quiet && over?.end === end} cx=${x} cy=${y} r=${!quiet && over?.end === end ? 7 : 5.5}></circle>`)}
      ${chips.map(({ stop, cx, cy }, i) => svg`<g class="chip" ?data-on=${i === at} ?data-over=${!quiet && over?.stop === i} transform=${`translate(${cx.toFixed(2)} ${cy.toFixed(2)})`}><rect x="-9" y="-9" width="18" height="18" rx="5"></rect><path class="see-through" d="M-5.5 5.5V-5.5H5.5Z"></path><rect class="its" x="-6" y="-6" width="12" height="12" rx="2.5" style=${`fill: ${css(stop)}`}></rect></g>`)}
      ${say ? svg`<g class="measure"><rect x=${chips[at].cx - 22} y=${chips[at].cy - 32} width="44" height="16" rx="3"></rect><text x=${chips[at].cx} y=${chips[at].cy - 20}>${say}</text></g>` : nothing}
    </g>`
  }

  // edge goes around a round one, which is longer than wide where its shape's box is.
  edge({ from, to, side }) {
    const { stage } = this.canvas
    const around = Array.from({ length: 72 }, (_, i) => {
      const [cos, sin] = [Math.cos((i * Math.PI) / 36), Math.sin((i * Math.PI) / 36)]
      const at = stage.view(from[0] + (to[0] - from[0]) * cos + (side[0] - from[0]) * sin, from[1] + (to[1] - from[1]) * cos + (side[1] - from[1]) * sin)
      return `${at.x.toFixed(1)} ${at.y.toFixed(1)}`
    })
    return `M${around.join('L')}Z`
  }
}
