// pen.js: the pen: a click is a corner, a drag a smooth point with its handles. It goes on from an open end of the shape
// that is picked, closes on its first point, and ends with Enter, Esc or a click on its last point. What it draws is one
// step.
import { nothing, svg } from '../~kit/html.js'
import { insideOf, kindOf, pathOf } from '../doc/measure.js'
import { draw as start } from '../doc/shape.js'
import { invert } from '../geo/matrix.js'
import { join, runs, transform } from '../geo/path.js'
import { brushOf } from './gestures.js'
import { put } from './points.js'
import { along, placesOf, spotAt, straight } from './snaps.js'

const REACH = 8 // px around an end where a click takes it

export class Pen {
  constructor(canvas) {
    this.canvas = canvas
    this.studio = canvas.studio
    this.clear()
  }

  clear() {
    this.points = [] // of the line that is drawn, in the drawing's own coordinates
    this.from = null // {key, all, run, m}: the path it goes on, and which of its runs
    this.brush = null // what its paint goes by
    this.next = null // where a click would put the next point: {x, y, lines, end}
    this.places = null
  }

  get works() {
    return this.points.length > 0
  }

  // away is how far a place of the drawing is from the pointer, in px, and near says that it is under it.
  away({ x, y }, event) {
    const { stage, el } = this.canvas
    const box = el.getBoundingClientRect()
    const at = stage.view(x, y)
    return Math.hypot(at.x - event.clientX + box.left, at.y - event.clientY + box.top)
  }

  near = (one, event) => this.away(one, event) <= REACH

  // ends are the open ends of the shape that is picked, which the pen can go on from: {key, run, last, x, y}.
  ends() {
    const { doc, picked } = this.studio
    const node = picked.length === 1 && doc.drawing.get(picked[0])
    if (!node || !/^(path|polyline|line)$/.test(kindOf(node))) return []
    const all = runs(transform(pathOf(doc.drawing, node), insideOf(doc.drawing, node)))
    return all.flatMap((one, run) => (one.closed || !one.points.length ? [] : [{ key: node.key, all, run, last: false, ...place(one.points[0]) }, { key: node.key, all, run, last: true, ...place(one.points.at(-1)) }]))
  }

  // aim is where a press puts the next point.
  aim(event) {
    const { canvas, points } = this
    if (points.length > 1) {
      const [first, last] = [points[0], points.at(-1)].map((one) => ({ ...place(one), away: this.away(one, event) }))
      if (last.away <= REACH && last.away <= first.away) return { x: last.x, y: last.y, end: 'last', lines: [] }
      if (first.away <= REACH) return { x: first.x, y: first.y, end: 'close', lines: [] }
    }
    if (!points.length) {
      const end = this.ends().find((one) => this.near(one, event))
      if (end) return { x: end.x, y: end.y, end, lines: [] }
    }
    this.places ??= placesOf(canvas)
    const world = canvas.stage.world(event)
    const last = points.at(-1)
    const places = [...this.places, ...points.map((p) => ({ ...place(p), width: 0, height: 0 }))]
    const free = event.ctrlKey || event.metaKey
    return event.shiftKey && last ? along(canvas, last, world, places, { free }) : spotAt(canvas, world, places, { free })
  }

  // follow shows the next side under the pointer; false when the pen is not at work.
  follow(event) {
    const { studio } = this
    if (studio.tool !== 'pen') return false
    this.next = this.aim(event)
    studio.over = null
    studio.draw('canvas')
    return true
  }

  down(event) {
    const { points } = this
    const aim = this.aim(event)
    if (aim.end?.key) {
      const { key, all, run, last } = aim.end
      this.from = { key, all, run }
      const own = all[run].points.map((p) => ({ ...p }))
      this.points = last ? own : own.reverse().map((p) => ({ ...p, in: p.out, out: p.in }))
      this.points.at(-1).out = null
      return this.pull(event, this.points.length - 1)
    }
    if (aim.end === 'close') return this.pull(event, 0, { closes: true })
    if (aim.end === 'last') return this.pull(event, points.length - 1, { click: () => this.end() })
    // One point is no line yet: another one in its place takes it up again.
    if (points.length && this.near(points[0], event)) return this.pull(event, 0)
    this.brush ??= brushOf(this.canvas, event)
    points.push({ x: aim.x, y: aim.y, in: null, out: null })
    this.studio.pick([])
    return this.pull(event, points.length - 1)
  }

  // pull has a drag from a point make its handles: both, or with Alt only the one ahead. A click leaves it a corner.
  pull(event, at, { closes = false, click = () => (closes ? this.close() : this.show()) } = {}) {
    const { canvas, studio } = this
    const point = this.points[at]
    const had = point.in
    canvas.drag(event, {
      click,
      move: ({ to, shift, alt, free }) => {
        const end = shift ? straight(point, to) : spotAt(canvas, to, [{ x: point.x, y: point.y, width: 0, height: 0 }], { free })
        const mirror = [2 * point.x - end.x, 2 * point.y - end.y]
        if (closes) point.in = mirror
        else {
          point.out = [end.x, end.y]
          point.in = alt || at === 0 ? had : mirror
        }
        this.show(closes)
        studio.gesture = { kind: 'pen' }
      },
      drop: () => {
        if (closes) this.close()
        else this.show()
      },
      cancel: () => this.show(),
    })
  }

  // show has the drawing look as it will.
  show(closed = false) {
    const { studio } = this
    this.draft = this.make(closed)
    studio.doc.show(this.draft?.drawing ?? null)
    studio.draw()
  }

  make(closed) {
    const { from, points, studio } = this
    if (points.length < 2) return null
    const draft = studio.doc.draft()
    const line = { closed, points }
    if (from) {
      const m = insideOf(draft.drawing, draft.get(from.key))
      const back = runs(transform(join(from.all.map((one, run) => (run === from.run ? line : one))), invert(m) ?? m))
      put(draft, from.key, back)
      this.key = from.key
    } else this.key = start(draft, 'path', { commands: join([line]) }, this.brush)
    return draft
  }

  close() {
    this.end(true)
  }

  // back takes the last point away.
  back() {
    this.points.pop()
    if (this.points.length) this.points.at(-1).out = null
    if (!this.points.length) this.clear()
    this.next = null
    this.show()
  }

  // end writes what is drawn, and picks it.
  end(closed = false) {
    const { studio } = this
    const draft = this.make(closed)
    const { key } = this
    this.clear()
    studio.doc?.show(null)
    if (draft) studio.commit(draft, 'Draw a path', { pick: [key] })
    studio.draw()
  }

  // ---- what shows

  draw() {
    const { canvas, points, next, studio } = this
    if (studio.tool !== 'pen') return nothing
    const at = ([x, y]) => {
      const p = canvas.stage.view(x, y)
      return [p.x, p.y]
    }
    const last = points.at(-1)
    const quiet = !!studio.gesture
    const ghost = last && next && !quiet ? ['C', ...(last.out ?? [last.x, last.y]), ...(next.end === 'close' ? (points[0].in ?? [next.x, next.y]) : [next.x, next.y]), next.x, next.y] : null
    const { zoom, x, y } = canvas.stage.at
    const path = ghost && transform([['M', last.x, last.y], ghost], [zoom, 0, 0, zoom, x, y])
    const arms = last ? ['in', 'out'].filter((name) => last[name]).map((name) => [at([last.x, last.y]), at(last[name])]) : []
    return svg`
      ${path ? svg`<path class="ghost" d=${path.map((c) => c.join(' ')).join('')}></path>` : nothing}
      ${arms.map(([a, b]) => svg`<line class="arm" x1=${a[0]} y1=${a[1]} x2=${b[0]} y2=${b[1]}></line><circle class="hold" cx=${b[0]} cy=${b[1]} r="3.5"></circle>`)}
      ${(points.length ? points : this.ends()).map((p, i) => {
        const [px, py] = at([p.x, p.y])
        const over = !quiet && next?.end && next.x === p.x && next.y === p.y
        return svg`<circle class="dot-on" ?data-on=${points.length > 0 && i === points.length - 1} ?data-over=${over} cx=${px} cy=${py} r=${over ? 6 : 4}></circle>`
      })}
      ${next && !quiet && !next.end ? svg`<circle class="new" cx=${at([next.x, next.y])[0]} cy=${at([next.x, next.y])[1]} r="3"></circle>` : nothing}`
  }
}

const place = ({ x, y }) => ({ x, y })
