// outline.js: an outline to draw on: the profile that a lathe turns, seen from the side with its middle at the left, or
// the edge of a flat form, or a curve from 0 to 1. A point is dragged; a press on a line makes one there; Delete takes the picked one away.
import { html, nothing, svg } from '../~kit/html.js'
import { clamp, distance, round } from '../geo/vec.js'

const [WIDE, HIGH, EDGE] = [232, 190, 14] // px

export class Outline {
  // draw has the pane drawn again.
  constructor(draw) {
    this.draw = draw
    this.at = null // the number of the picked point
    this.drag = null
  }

  // view is the drawing. points are [x, y] with y going up; turned says that they turn about the middle; set(points,
  // live) changes them; of says whose they are. A curve goes from 0 to 1 both ways, and never back.
  view({ points, turned = false, closed = false, curve = false, label = 'Its outline', disabled, set: put, of }) {
    const set = curve ? (next, now) => put(ordered(next, this.at), now) : put
    if (this.of !== of) Object.assign(this, { of, at: null, drag: null, frame: null })
    // The frame stands still while a point is dragged.
    const frame = this.drag ? this.frame : (this.frame = curve ? CURVE : frameOf(points, turned))
    const to = ([x, y]) => [round((x - frame.left) * frame.k + EDGE, 2), round(HIGH - EDGE - (y - frame.foot) * frame.k, 2)]
    const from = (event) => {
      const box = event.currentTarget.closest('svg').getBoundingClientRect()
      const [x, y] = [((event.clientX - box.left) * WIDE) / box.width, ((event.clientY - box.top) * HIGH) / box.height]
      return [round((x - EDGE) / frame.k + frame.left, 5), round((HIGH - EDGE - y) / frame.k + frame.foot, 5)]
    }
    const spots = points.map(to)
    const path = `M${spots.map((p) => p.join(' ')).join('L')}${closed ? 'Z' : ''}`
    const [middle] = to([0, 0])
    const other = turned ? `M${points.map(([x, y]) => to([-x, y]).join(' ')).join('L')}` : null
    const press = (event) => {
      if (disabled || event.button) return
      const place = from(event)
      const i = nearest(points, place, closed)
      const next = points.toSpliced(i + 1, 0, place)
      this.at = i + 1
      this.hold(event, next, set, turned)
    }
    return html`<svg class="outline" viewBox="0 0 ${WIDE} ${HIGH}" role="group" aria-label=${label} @pointermove=${(event) => this.drag && this.go(from(event))} @pointerup=${() => this.end()} @pointercancel=${() => this.end(true)}>
      ${turned ? svg`<path class="axis" d="M${middle} 4V${HIGH - 4}"/><path class="other" d=${other}/>` : nothing}
      ${curve ? svg`<path class="axis" d=${`M${to([0, 0]).join(' ')}L${to([1, 1]).join(' ')}M${to([0, 0]).join(' ')}H${to([1, 0])[0]}V${to([0, 1])[1]}H${to([0, 0])[0]}Z`}/>` : nothing}
      <path class="shape" d=${path} ?data-closed=${closed} />
      ${disabled ? nothing : svg`<path class="hit" d=${path} @pointerdown=${press}/>`}
      ${spots.map(
        ([x, y], i) => svg`<circle class="point" tabindex=${disabled ? -1 : 0} role="button" aria-label=${`Point ${i + 1}: ${points[i].join(', ')}`} aria-pressed=${this.at === i} cx=${x} cy=${y} r="4.5"
          @pointerdown=${(event) => !disabled && !event.button && ((this.at = i), this.hold(event, points, set, turned))}
          @focus=${() => this.at !== i && ((this.at = i), this.draw())}
          @keydown=${(event) => !disabled && this.key(event, points, set, { frame, turned, closed })}/>`,
      )}
    </svg>`
  }

  hold(event, points, set, turned) {
    event.preventDefault()
    event.currentTarget.closest('svg').setPointerCapture(event.pointerId)
    this.drag = { points, set, turned, moved: false }
    this.draw()
  }

  go(place) {
    const { drag, at } = this
    if (drag.turned) place[0] = Math.max(place[0], 0)
    drag.points = drag.points.with(at, place)
    drag.moved = true
    drag.set(drag.points, true)
  }

  end(lost = false) {
    const { drag } = this
    this.drag = null
    if (drag?.moved && !lost) drag.set(drag.points, false)
    else this.draw()
  }

  key(event, points, set, { frame, turned, closed }) {
    const { at } = this
    const step = (event.shiftKey ? 10 : 1) / frame.k
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key]
    if (by) set(points.with(at, [round(turned ? Math.max(points[at][0] + by[0], 0) : points[at][0] + by[0], 5), round(points[at][1] + by[1], 5)]), false)
    else if (event.key === 'Delete' || event.key === 'Backspace') {
      if (points.length <= (closed ? 3 : 2)) return
      this.at = Math.max(0, at - 1)
      set(points.toSpliced(at, 1), false)
    } else return
    event.preventDefault()
    event.stopPropagation()
  }
}

const SQUARE = HIGH - 2 * EDGE
const CURVE = { k: SQUARE, left: -(WIDE - 2 * EDGE - SQUARE) / 2 / SQUARE, foot: 0 }

// ordered has the places of a curve stay within it, and the one that is moved between its neighbours.
const ordered = (points, at) => points.map(([x, y], i) => (i === at ? [round(clamp(x, points[i - 1]?.[0] ?? 0, points[i + 1]?.[0] ?? 1), 4), round(clamp(y, 0, 1), 4)] : [x, y]))

// frameOf is what part of the plane shows: all points, with a round number of pixels for a metre.
function frameOf(points, turned) {
  const [xs, ys] = [0, 1].map((i) => points.map((p) => p[i]))
  const right = Math.max(...xs)
  const left = turned ? -right : Math.min(...xs)
  const [foot, top] = [Math.min(...ys), Math.max(...ys)]
  const k = Math.min((WIDE - 2 * EDGE) / (right - left || 1), (HIGH - 2 * EDGE) / (top - foot || 1))
  return { k, left: (left + right) / 2 - (WIDE / 2 - EDGE) / k, foot: (foot + top) / 2 - (HIGH / 2 - EDGE) / k }
}

// nearest is the number of the point after which a line passes nearest to a place.
function nearest(points, place, closed) {
  let best = { i: 0, far: Infinity }
  for (let i = 0; i < points.length - (closed ? 0 : 1); i++) {
    const [a, b] = [points[i], points[(i + 1) % points.length]]
    const long = distance(a, b) ** 2
    const t = long ? clamp(((place[0] - a[0]) * (b[0] - a[0]) + (place[1] - a[1]) * (b[1] - a[1])) / long, 0, 1) : 0
    const far = distance(place, a.map((n, k) => n + (b[k] - n) * t))
    if (far < best.far) best = { i, far }
  }
  return best.i
}
