// points.js: the points of the shape that is picked, and their handles: what the points tool shows and takes hold of. A
// shape stays what it is until a point of it moves another way than it can say; then it becomes a path.
import { nothing, svg } from '../~kit/html.js'
import { asPath, remove } from '../doc/edit.js'
import { insideOf, isShape, kindOf, pathOf } from '../doc/measure.js'
import { decimalsOf } from '../doc/decimals.js'
import { cubic } from '../geo/fit.js'
import { apply, invert } from '../geo/matrix.js'
import { number } from '../geo/number.js'
import { join, near, runs, split, write } from '../geo/path.js'
import { along, lined, placesOf, spotAt, straight } from './snaps.js'

const REACH = 7 // px around a point where it is taken hold of
const SIDE = 6 // px beside a side where it is

const same = (a, b) => !!a && !!b && a.run === b.run && a.at === b.at && a.handle === b.handle
const idOf = ({ run, at }) => `${run}.${at}`
const spot = (id) => {
  const [run, at] = id.split('.').map(Number)
  return { run, at }
}

// smoothAt says that the way goes through a point without a turn.
export function smoothAt(point) {
  if (!point.in || !point.out) return false
  const [a, b] = [[point.x - point.in[0], point.y - point.in[1]], [point.out[0] - point.x, point.out[1] - point.y]]
  const long = Math.hypot(...a) * Math.hypot(...b)
  return long > 0 && (a[0] * b[0] + a[1] * b[1]) / long > 0.9998
}

const moved = (h, dx, dy) => h && [h[0] + dx, h[1] + dy]
const shifted = (p, dx, dy) => ({ ...p, x: p.x + dx, y: p.y + dy, in: moved(p.in, dx, dy), out: moved(p.out, dx, dy) })

// rounded gives a point handles that take the way through it smoothly, along its two neighbours.
export function rounded(point, before, after) {
  const [a, b] = [before ?? point, after ?? point]
  const [dx, dy] = [b.x - a.x, b.y - a.y]
  const long = Math.hypot(dx, dy) || 1
  const reach = (other) => Math.hypot(other.x - point.x, other.y - point.y) / 3
  return {
    ...point,
    in: before ? [point.x - (dx / long) * reach(before), point.y - (dy / long) * reach(before)] : null,
    out: after ? [point.x + (dx / long) * reach(after), point.y + (dy / long) * reach(after)] : null,
  }
}

// neighbours are the points before and after one of a run; null past an open end.
export function neighbours({ closed, points }, at) {
  const n = points.length
  return [at > 0 ? points[at - 1] : closed ? points[n - 1] : null, at < n - 1 ? points[at + 1] : closed ? points[0] : null]
}

// without is a path less some of its points. What stood on either side is joined: with the handles it had, or as the way
// went, where it went smoothly through the points that go.
export function without(all, ids) {
  return all
    .map((run, r) => {
      const goes = (at) => ids.has(`${r}.${at}`)
      const n = run.points.length
      const stay = run.points.map((_, at) => at).filter((at) => !goes(at))
      const points = stay.map((at) => ({ ...run.points[at] }))
      if (points.length > 1)
        stay.forEach((at, i) => {
          const gap = (stay[(i + 1) % stay.length] - at + n) % n
          if (gap < 2 || (!run.closed && i === stay.length - 1)) return
          const way = Array.from({ length: gap + 1 }, (_, k) => run.points[(at + k) % n])
          const ends = way.slice(1, -1).every(smoothAt) && asOne(way)
          if (ends) [points[i].out, points[(i + 1) % points.length].in] = ends
        })
      return { ...run, points }
    })
    .filter((run) => run.points.length > 1)
    .map((run) => (run.closed && run.points.length < 3 && !run.points.some((p) => p.in || p.out) ? { ...run, closed: false } : run))
}

// asOne is the way through some points as one curve: its two handles.
const PLACES = 8 // of each side that the curve is fitted to
function asOne(way) {
  const places = [[way[0].x, way[0].y]]
  for (const [i, b] of way.slice(1).entries()) {
    const a = way[i]
    const side = [[a.x, a.y], a.out ?? [a.x, a.y], b.in ?? [b.x, b.y], [b.x, b.y]]
    for (let k = 1; k <= PLACES; k++) places.push(k < PLACES ? split(...side, k / PLACES)[0][2] : side[3])
  }
  const towards = (from, to) => {
    const long = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1
    return [(to[0] - from[0]) / long, (to[1] - from[1]) / long]
  }
  const [first, last] = [places[0], places.at(-1)]
  return cubic(places, towards(first, way[0].out ?? places[1]), towards(last, way.at(-1).in ?? places.at(-2)))?.c.slice(1, 3)
}

// put writes runs into a shape: as its points or its two ends where it is one of straight sides and they say it all,
// else as a path.
export function put(draft, key, all) {
  const node = draft.get(key)
  const kind = kindOf(node)
  const digits = decimalsOf(draft.drawing).inside(node)
  const n = (v) => number(v, digits)
  const [run] = all
  const plain = all.length === 1 && run.points.every((p) => !p.in && !p.out)
  if (kind === 'line' && plain && run.points.length === 2 && !run.closed) {
    const [a, b] = run.points
    draft.do((change, drawing) => change.sets(drawing.get(key), { x1: n(a.x), y1: n(a.y), x2: n(b.x), y2: n(b.y) }))
    return
  }
  if ((kind === 'polygon' || kind === 'polyline') && plain && run.closed === (kind === 'polygon')) {
    draft.do((change, drawing) => change.set(drawing.get(key), 'points', run.points.map((p) => `${n(p.x)},${n(p.y)}`).join(' ')))
    return
  }
  asPath(draft, key)
  draft.do((change, drawing) => change.set(drawing.get(key), 'd', write(join(all), digits)))
}

export class Points {
  constructor(canvas) {
    this.canvas = canvas
    this.studio = canvas.studio
    this.on = new Set() // the points that are picked: run.at
    this.over = null // {run, at, handle} or {run, side, t, x, y}: what the pointer is on
  }

  // shape is the one whose points show: {key, node, runs, m}, in the drawing as it is or as it shows.
  shape(drawing = this.studio.doc?.shown) {
    const { studio } = this
    const node = studio.picked.length === 1 ? drawing?.get(studio.picked[0]) : null
    if (!node || !isShape(node)) return null
    if (this.known?.node !== node) this.known = { key: node.key, node, runs: runs(pathOf(drawing, node)), m: insideOf(drawing, node) }
    if (this.key !== node.key) {
      this.key = node.key
      this.on = new Set()
    }
    return this.known
  }

  get picked() {
    const shape = this.shape(this.studio.doc?.drawing)
    return shape ? [...this.on].map(spot).filter(({ run, at }) => shape.runs[run]?.points[at]) : []
  }

  // places are the picked points in the drawing's own coordinates. While a hand pulls it, a point that comes to lie on the
  // one beside it is one with that.
  places() {
    const shape = this.shape(this.studio.doc?.shown)
    if (!shape) return []
    const shown = this.picked.map(({ run, at }) => shape.runs[run]?.points[at]).filter(Boolean)
    return shown.map((point) => {
      const [x, y] = apply(shape.m, [point.x, point.y])
      return { x, y }
    })
  }

  // screen is a place in the shape as one of the canvas.
  screen({ m }, [x, y]) {
    const [px, py] = apply(m, [x, y])
    const { x: sx, y: sy } = this.canvas.stage.view(px, py)
    return [sx, sy]
  }

  // shownHandles says whether a point's handles show: those of the picked ones and of the ones beside them.
  shownHandles(run, r, at) {
    if (this.on.has(`${r}.${at}`)) return true
    const n = run.points.length
    const by = (i) => this.on.has(`${r}.${run.closed ? (i + n) % n : i}`)
    return by(at - 1) || by(at + 1)
  }

  // at says what is under the pointer: a handle, a point, or a side of the shape.
  at(event) {
    const shape = this.shape()
    if (!shape) return null
    const box = this.canvas.el.getBoundingClientRect()
    const [x, y] = [event.clientX - box.left, event.clientY - box.top]
    let best = null
    const look = (place, found, less = 0) => {
      const [px, py] = this.screen(shape, place)
      const away = Math.hypot(px - x, py - y) - less
      if (away <= REACH && (!best || away < best.away)) best = { ...found, away }
    }
    shape.runs.forEach((run, r) =>
      run.points.forEach((point, at) => {
        look([point.x, point.y], { run: r, at }, 1)
        if (!this.shownHandles(run, r, at)) return
        if (point.in) look(point.in, { run: r, at, handle: 'in' })
        if (point.out) look(point.out, { run: r, at, handle: 'out' })
      }),
    )
    if (best) return best
    const back = invert(shape.m)
    if (!back) return null
    const world = this.canvas.stage.world(event)
    const p = apply(back, [world.x, world.y])
    for (const [r, run] of shape.runs.entries()) {
      const found = near(join([run], { plain: true }), p)
      if (!found) continue
      const [px, py] = this.screen(shape, found.point)
      const away = Math.hypot(px - x, py - y)
      if (away <= SIDE && (!best || away < best.away)) best = { run: r, side: Math.min(found.at, run.closed ? run.points.length : run.points.length - 1) - 1, t: found.t, x: found.point[0], y: found.point[1], away }
    }
    return best
  }

  // follow has the pointer say what it is on; false when the points tool is not at work.
  follow(event) {
    const { studio } = this
    if (studio.tool !== 'points') return false
    const found = this.at(event)
    const over = found ? null : this.canvas.item(event, { deep: true })
    if (!same(found, this.over) || found?.side !== undefined || this.over?.side !== undefined || studio.over !== over) {
      this.over = found
      studio.over = over === studio.picked[0] ? null : over
      studio.draw('canvas')
    }
    return true
  }

  pick(ids) {
    this.on = new Set(ids)
    this.studio.draw()
  }

  down(event) {
    const { canvas, studio } = this
    const found = this.at(event)
    if (!found) {
      const key = canvas.item(event, { deep: true })
      return this.marquee(event, key !== studio.picked[0] && isShape(studio.doc.drawing.get(key) ?? { name: '' }) ? key : null)
    }
    if (studio.readOnly) return undefined
    if (found.side !== undefined) return this.bend(event, found)
    const id = idOf(found)
    if (found.handle) return this.pull(event, found)
    if (event.shiftKey) {
      const had = this.on.has(id)
      if (!had) this.pick([...this.on, id])
      return this.drag(event, found, { click: () => had && this.pick([...this.on].filter((one) => one !== id)) })
    }
    if (!this.on.has(id)) this.pick([id])
    return this.drag(event, found, { click: () => this.pick([id]) })
  }

  // act shows a draft in which the shape has other runs, and answers what lets it go.
  hold(title) {
    const { studio } = this
    const { doc } = studio
    const { key, runs: from } = this.shape(doc.drawing)
    let last = null
    return {
      from,
      show: (all, gesture) => {
        last = doc.draft()
        put(last, key, all)
        doc.show(last.drawing)
        studio.gesture = { kind: 'points', keys: [key], ...gesture }
      },
      drop: () => last && studio.commit(last, title),
    }
  }

  // drag moves the picked points, with their handles.
  drag(event, { run, at }, { click } = {}) {
    const { canvas } = this
    const { key, m } = this.shape(this.studio.doc.drawing)
    const held = this.hold(this.on.size > 1 ? `Move ${this.on.size} points` : 'Move a point')
    const back = invert([...m.slice(0, 4), 0, 0])
    const start = held.from[run].points[at]
    const [sx, sy] = apply(m, [start.x, start.y])
    const places = [...placesOf(canvas, [key]), ...this.others(held.from, m)]
    canvas.drag(event, {
      click,
      move: ({ x, y, shift, free }) => {
        const to = { x: sx + x, y: sy + y }
        const end = shift ? along(canvas, { x: sx, y: sy }, to, places, { free }) : spotAt(canvas, to, places, { free })
        const [dx, dy] = back ? apply(back, [end.x - sx, end.y - sy]) : [0, 0]
        held.show(held.from.map((one, r) => ({ ...one, points: one.points.map((p, i) => (this.on.has(`${r}.${i}`) ? shifted(p, dx, dy) : p)) })), { lines: end.lines })
      },
      drop: held.drop,
    })
  }

  // others are the places of the points that stay, for the ones that move to line up with.
  others = (all, m) => all.flatMap((run, r) => run.points.filter((_, at) => !this.on.has(`${r}.${at}`)).map((p) => apply(m, [p.x, p.y]))).slice(0, 200).map(([x, y]) => ({ x, y, width: 0, height: 0 }))

  // pull moves a handle. The one across goes along where the point is smooth, but with Alt, which breaks the pair.
  pull(event, { run, at, handle }) {
    const { canvas } = this
    const { m } = this.shape(this.studio.doc.drawing)
    const held = this.hold('Bend a curve')
    const back = invert(m)
    const point = held.from[run].points[at]
    const other = handle === 'in' ? 'out' : 'in'
    const smooth = smoothAt(point)
    const even = smooth && Math.abs(Math.hypot(point.in[0] - point.x, point.in[1] - point.y) - Math.hypot(point.out[0] - point.x, point.out[1] - point.y)) < 1e-3
    const [px, py] = apply(m, [point.x, point.y])
    canvas.drag(event, {
      move: ({ to, shift, alt, free }) => {
        const end = shift ? straight({ x: px, y: py }, to) : spotAt(canvas, to, [{ x: px, y: py, width: 0, height: 0 }], { free })
        const h = apply(back, [end.x, end.y])
        const next = { ...point, [handle]: h }
        if (smooth && !alt) {
          const [dx, dy] = [point.x - h[0], point.y - h[1]]
          const long = Math.hypot(dx, dy) || 1
          const reach = even ? long : Math.hypot(point[other][0] - point.x, point[other][1] - point.y)
          next[other] = [point.x + (dx / long) * reach, point.y + (dy / long) * reach]
        }
        held.show(held.from.map((one, r) => (r === run ? { ...one, points: one.points.map((p, i) => (i === at ? next : p)) } : one)), { lines: [] })
      },
      drop: held.drop,
    })
  }

  // bend has a curved side go through the pointer, and moves a straight one with both its ends. With Ctrl or Cmd a
  // straight one bends too. A click puts a point there.
  bend(event, { run, side, t, x, y }) {
    const { canvas } = this
    const { key, m } = this.shape(this.studio.doc.drawing)
    const held = this.hold('Bend a side')
    const back = invert([...m.slice(0, 4), 0, 0])
    const { points } = held.from[run]
    const [from, to] = [side, (side + 1) % points.length]
    const [a, b] = [points[from], points[to]]
    const curved = !!a.out || !!b.in || event.ctrlKey || event.metaKey
    // How much each handle has a say in where the curve is at t.
    const [w1, w2] = [3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t]
    const both = w1 * w1 + w2 * w2 || 1
    const [[ax, ay], [bx, by]] = [a, b].map((p) => apply(m, [p.x, p.y]))
    const box = { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(ax - bx), height: Math.abs(ay - by) }
    const places = curved ? [] : placesOf(canvas, [key])
    canvas.drag(event, {
      click: () => this.add({ run, side, t }),
      move: ({ x: dx, y: dy, shift, free }) => {
        const far = shift ? straight({ x: 0, y: 0 }, { x: dx, y: dy }) : { x: dx, y: dy }
        const got = curved || shift ? { x: 0, y: 0, lines: [] } : lined(canvas, { ...box, x: box.x + far.x, y: box.y + far.y }, places, { free, from: box })
        const [ex, ey] = apply(back, [far.x + got.x, far.y + got.y])
        const third = (p, q) => [p.x + (q.x - p.x) / 3, p.y + (q.y - p.y) / 3]
        held.show(
          held.from.map((one, r) => {
            if (r !== run) return one
            return {
              ...one,
              points: one.points.map((p, i) => {
                let next = p
                if (curved) {
                  if (i === from) next = { ...next, out: moved(p.out ?? third(a, b), (ex * w1) / both, (ey * w1) / both) }
                  if (i === to) next = { ...next, in: moved(p.in ?? third(b, a), (ex * w2) / both, (ey * w2) / both) }
                } else if (i === from || i === to) next = shifted(p, ex, ey)
                return next
              }),
            }
          }),
          { lines: got.lines, at: [x + ex, y + ey] },
        )
      },
      drop: held.drop,
    })
  }

  // add puts a point on a side, which looks as it did.
  add({ run, side, t }) {
    const { studio } = this
    const held = this.hold('Add a point')
    const all = held.from.map((one) => ({ ...one, points: [...one.points] }))
    const { points } = all[run]
    const to = (side + 1) % points.length
    const [a, b] = [points[side], points[to]]
    let made = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, in: null, out: null }
    if (a.out || b.in) {
      const [one, two] = split([a.x, a.y], a.out ?? [a.x, a.y], b.in ?? [b.x, b.y], [b.x, b.y], t)
      points[side] = { ...a, out: one[0] }
      points[to] = { ...b, in: two[1] }
      made = { x: one[2][0], y: one[2][1], in: one[1], out: two[0] }
    }
    points.splice(side + 1, 0, made)
    held.show(all, {})
    studio.gesture = null
    held.drop()
    this.pick([`${run}.${side + 1}`])
  }

  // marquee picks the points in a rectangle. A click without one goes on to another shape, where there is one.
  marquee(event, other = null) {
    const { canvas } = this
    const shape = this.shape(this.studio.doc.drawing)
    const had = event.shiftKey ? [...this.on] : []
    canvas.drag(event, {
      click: () => {
        if (other) this.studio.pick([other])
        else if (this.on.size && shape) this.pick([])
        else if (!event.shiftKey) this.studio.use('select')
      },
      move: ({ start, to }) => {
        const box = { x: Math.min(start.x, to.x), y: Math.min(start.y, to.y), width: Math.abs(to.x - start.x), height: Math.abs(to.y - start.y) }
        const ids = []
        shape?.runs.forEach((run, r) =>
          run.points.forEach((p, at) => {
            const [x, y] = apply(shape.m, [p.x, p.y])
            if (x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height) ids.push(`${r}.${at}`)
          }),
        )
        this.on = new Set([...had, ...ids])
        this.studio.gesture = { kind: 'pick', rubber: box }
      },
      drop: () => this.studio.draw(),
    })
  }

  // twice makes a corner smooth, and a smooth point a corner.
  twice(event) {
    const found = this.at(event)
    if (!found) {
      const key = this.canvas.item(event, { deep: true })
      return key ? undefined : this.studio.use('select')
    }
    if (found.side !== undefined || found.handle || this.studio.readOnly) return undefined
    this.on = new Set([idOf(found)])
    return this.toggle()
  }

  // ---- what the keys and the pane do to the picked points

  // change writes other runs; the picked points stay picked unless it says others.
  change(title, work) {
    const { studio } = this
    const { key, runs: from } = this.shape(studio.doc.drawing)
    const all = from.map((run) => ({ ...run, points: run.points.map((p) => ({ ...p })) }))
    const { runs: next = all, on } = work(all) ?? {}
    const draft = studio.doc.draft()
    if (next.length) put(draft, key, next)
    else remove(draft, [key])
    if (on) this.on = new Set(on)
    studio.commit(draft, title, next.length ? {} : { pick: [] })
  }

  get smooth() {
    const { runs: all } = this.shape(this.studio.doc.drawing) ?? {}
    return this.picked.length > 0 && this.picked.every(({ run, at }) => smoothAt(all[run].points[at]))
  }

  toggle = () => (this.smooth ? this.corner() : this.round())

  round() {
    this.change('Make it smooth', (all) => {
      for (const { run, at } of this.picked) all[run].points[at] = rounded(all[run].points[at], ...neighbours(all[run], at))
    })
  }

  corner() {
    this.change('Make it a corner', (all) => {
      for (const { run, at } of this.picked) Object.assign(all[run].points[at], { in: null, out: null })
    })
  }

  remove() {
    if (!this.on.size) return
    this.change(this.on.size === 1 ? 'Delete a point' : `Delete ${this.on.size} points`, (all) => ({ runs: without(all, this.on), on: [] }))
  }

  nudge(dx, dy) {
    const { m } = this.shape(this.studio.doc.drawing)
    const back = invert([...m.slice(0, 4), 0, 0])
    const [x, y] = back ? apply(back, [dx, dy]) : [0, 0]
    this.change('Move a point', (all) => {
      for (const { run, at } of this.picked) {
        const p = all[run].points[at]
        all[run].points[at] = shifted(p, x, y)
      }
    })
  }

  // to puts the one picked point somewhere, in the drawing's own coordinates.
  to({ x, y }) {
    const { m } = this.shape(this.studio.doc.drawing)
    const [{ run, at }] = this.picked
    this.change('Move a point', (all) => {
      const p = all[run].points[at]
      const [ox, oy] = apply(m, [p.x, p.y])
      const [nx, ny] = apply(invert(m), [x ?? ox, y ?? oy])
      all[run].points[at] = shifted(p, nx - p.x, ny - p.y)
    })
  }

  all() {
    const shape = this.shape(this.studio.doc.drawing)
    if (shape) this.pick(shape.runs.flatMap((run, r) => run.points.map((_, at) => `${r}.${at}`)))
  }

  // next goes on to the point after the picked one, or before it.
  next(by) {
    const shape = this.shape(this.studio.doc.drawing)
    const ids = shape?.runs.flatMap((run, r) => run.points.map((_, at) => `${r}.${at}`)) ?? []
    if (!ids.length) return
    const now = ids.indexOf([...this.on].at(-1))
    this.pick([ids[now < 0 ? (by > 0 ? 0 : ids.length - 1) : (now + by + ids.length) % ids.length]])
  }

  // open cuts the path at the picked points; close joins its ends, those of the run a picked point is in.
  get open() {
    const { runs: all } = this.shape(this.studio.doc.drawing) ?? { runs: [] }
    const on = new Set(this.picked.map(({ run }) => run))
    return all.some((run, r) => !run.closed && (!on.size || on.has(r)))
  }

  close() {
    const on = new Set(this.picked.map(({ run }) => run))
    this.change('Close it', (all) => ({
      runs: all.map((run, r) => {
        if (run.closed || run.points.length < 2 || (on.size && !on.has(r))) return run
        const { points } = run
        const [first, last] = [points[0], points.at(-1)]
        // Two ends on one place are one point.
        if (points.length > 2 && Math.hypot(first.x - last.x, first.y - last.y) < 1e-6) return { closed: true, points: [{ ...first, in: last.in }, ...points.slice(1, -1)] }
        return { closed: true, points }
      }),
    }))
  }

  cut() {
    this.change('Cut it here', (all) => ({ on: [], runs: all.flatMap((run, r) => cutRun(run, run.points.map((_, at) => at).filter((at) => this.on.has(`${r}.${at}`)))) }))
  }

  // ---- what shows

  draw() {
    const { studio, canvas } = this
    const shape = this.shape()
    if (!shape) return nothing
    const still = !studio.gesture || studio.gesture.kind === 'points' || studio.gesture.kind === 'pick'
    const dots = []
    const arms = []
    shape.runs.forEach((run, r) =>
      run.points.forEach((point, at) => {
        const [x, y] = this.screen(shape, [point.x, point.y])
        const on = this.on.has(`${r}.${at}`)
        if (still && this.shownHandles(run, r, at)) {
          for (const handle of ['in', 'out']) {
            if (!point[handle]) continue
            const [hx, hy] = this.screen(shape, point[handle])
            const over = same(this.over, { run: r, at, handle })
            arms.push(svg`<line class="arm" x1=${x} y1=${y} x2=${hx} y2=${hy}></line><circle class="hold" ?data-over=${over} cx=${hx} cy=${hy} r=${over ? 4.5 : 3.5}></circle>`)
          }
        }
        const over = same(this.over, { run: r, at })
        const wide = over ? 5 : 4
        dots.push(
          smoothAt(point)
            ? svg`<circle class="dot-on" ?data-on=${on} ?data-over=${over} cx=${x} cy=${y} r=${wide}></circle>`
            : svg`<rect class="dot-on" ?data-on=${on} ?data-over=${over} x=${x - wide} y=${y - wide} width=${wide * 2} height=${wide * 2} rx="1"></rect>`,
        )
      }),
    )
    const added = still && this.over?.side !== undefined && !studio.gesture ? this.screen(shape, [this.over.x, this.over.y]) : null
    canvas.el.dataset.on = this.over ? (this.over.side !== undefined ? 'side' : 'point') : ''
    return svg`${arms}${dots}${added ? svg`<circle class="new" cx=${added[0]} cy=${added[1]} r="4"></circle>` : nothing}`
  }
}

// cutRun opens a run at some of its points, which are two ends each after.
export function cutRun(run, places) {
  if (!places.length) return [run]
  const { points } = run
  if (run.closed) {
    // It begins at the first cut, and ends there.
    const first = places[0]
    const round = [...points.slice(first), ...points.slice(0, first)]
    const line = [{ ...round[0], in: null }, ...round.slice(1), { ...round[0], out: null }]
    return cutRun({ closed: false, points: line }, places.slice(1).map((at) => at - first))
  }
  const out = []
  let from = 0
  for (const at of places.filter((one) => one > 0 && one < points.length - 1)) {
    out.push({ closed: false, points: [...points.slice(from, at), { ...points[at], out: null }].map((p, i) => (i || !from ? p : { ...p, in: null })) })
    from = at
  }
  out.push({ closed: false, points: points.slice(from).map((p, i) => (i || !from ? p : { ...p, in: null })) })
  return out
}
