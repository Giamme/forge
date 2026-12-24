// gestures.js: what a drag on the canvas does: it moves, sizes, turns, draws and picks. While one goes on, the drawing
// that shows is a draft made from where it started; letting go writes it, as one step.
import { sizing, turning } from '../~kit/cursor.js'
import { inside, touch } from '../~kit/snap.js'
import { boxOfAll, duplicate, move as moveBy, reshape, resize as resizeTo, topmost, turn as turnBy } from '../doc/edit.js'
import { folderOf } from '../doc/library.js'
import { free } from '../doc/lock.js'
import { boxOf, drawnKids, insideOf, isGroup, isShape, pathOf, viewOf } from '../doc/measure.js'
import { draw as put } from '../doc/shape.js'
import { smooth, thin } from '../geo/fit.js'
import { apply, invert, parts } from '../geo/matrix.js'
import { plain } from '../geo/number.js'
import { flat, transform } from '../geo/path.js'
import { frameOf, leanOf, sized } from './frame.js'
import { along, lined, placesOf, spotAt, stepOf } from './snaps.js'

const DRAWS = { rect: 'a rectangle', ellipse: 'an ellipse', polygon: 'a polygon', star: 'a star', line: 'a line' }

// brushOf is what the paint of a new shape goes by that begins under the pointer: what was painted or picked last, what
// lies there, and how the lines of the drawings beside this one are.
export const brushOf = (canvas, event) => {
  const { studio } = canvas
  const { x, y } = canvas.stage.world(event)
  return { last: studio.brush, on: canvas.hits(event), at: [x, y], like: studio.library?.usual(folderOf(studio.doc.path)) }
}

const between = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) })

// move takes what is picked along; with Alt a copy of it.
export function move(canvas, event, { click }) {
  const { studio } = canvas
  if (studio.readOnly) return canvas.drag(event, { click })
  const { doc } = studio
  const nodes = free(topmost(studio.nodes))
  const keys = nodes.map((node) => node.key)
  const start = boxOfAll(doc.drawing, nodes)
  if (!start) return canvas.drag(event, { click })
  const places = placesOf(canvas, keys)
  let last = null
  return canvas.drag(event, {
    click,
    move: ({ x, y, shift, alt, free }) => {
      const still = !shift ? null : Math.abs(x) > Math.abs(y) ? 'y' : 'x'
      const by = { x: still === 'x' ? 0 : x, y: still === 'y' ? 0 : y }
      const got = lined(canvas, { ...start, x: start.x + by.x, y: start.y + by.y }, alt ? [...places, start] : places, { free, from: start })
      for (const axis of ['x', 'y']) by[axis] = axis === still ? 0 : by[axis] + got[axis]
      const draft = doc.draft()
      const made = alt ? duplicate(draft, keys) : keys
      if (by.x || by.y) moveBy(draft, made, by.x, by.y)
      last = { draft, made, alt }
      doc.show(draft.drawing)
      studio.gesture = { kind: 'move', keys: made, lines: got.lines.filter((line) => line.axis !== still), gaps: got.gaps }
    },
    drop: () => {
      studio.commit(last.draft, `${last.alt ? 'Copy' : 'Move'} ${studio.called(keys)}`, { pick: last.made })
      if (last.alt) studio.twin = { of: keys, made: last.made }
    },
  })
}

// size drags a side or a corner of the frame around what is picked: from its middle with Alt, in its proportions with
// Shift, or without it where the scale tool is used, which has the strokes go along.
export function size(canvas, event, side) {
  const { studio } = canvas
  const { doc } = studio
  const keys = topmost(studio.nodes).map((node) => node.key)
  const frame = frameOf(doc.drawing, topmost(studio.nodes))
  const back = invert([...frame.m.slice(0, 4), 0, 0])
  const places = frame.turned ? [] : placesOf(canvas, keys)
  const whole = studio.tool === 'scale'
  const part = (from, to) => (side.includes(to) ? [1] : side.includes(from) ? [0] : [])
  const parts = { x: part('w', 'e'), y: part('n', 's') }
  let last = null
  canvas.drag(event, {
    cursor: sizing(side, leanOf(frame)),
    move: ({ x, y, shift, alt, free }) => {
      const [dx, dy] = back ? apply(back, [x, y]) : [x, y]
      const how = { alt, even: whole ? !shift : shift, least: stepOf(canvas.stage.at.zoom) }
      let to = sized(frame.box, side, { x: dx, y: dy }, how)
      let lines = []
      if (!frame.turned) {
        const got = lined(canvas, to, places, { free: free || how.even, parts })
        to = sized(frame.box, side, { x: dx + got.x, y: dy + got.y }, how)
        lines = got.lines
      }
      last = doc.draft()
      if (frame.turned) reshape(last, keys[0], frame.box, to)
      else resizeTo(last, keys, frame.box, to, { whole })
      doc.show(last.drawing)
      studio.gesture = { kind: 'size', keys, lines }
    },
    drop: () => studio.commit(last, `Resize ${studio.called(keys)}`),
    click: (at) => canvas.through(at),
  })
}

// turn turns what is picked about its middle, by a corner: by whole degrees, or with Shift to every fifteenth.
export function turn(canvas, event, corner) {
  const { studio } = canvas
  const { doc } = studio
  const keys = topmost(studio.nodes).map((node) => node.key)
  const frame = frameOf(doc.drawing, topmost(studio.nodes))
  const middle = apply(frame.m, [frame.box.x + frame.box.width / 2, frame.box.y + frame.box.height / 2])
  const angle = ({ x, y }) => (Math.atan2(y - middle[1], x - middle[0]) * 180) / Math.PI
  const from = angle(canvas.stage.world(event))
  const had = frame.turned ? parts(frame.m).rotate : 0
  const leans = leanOf(frame)
  let last = null
  canvas.drag(event, {
    cursor: turning(corner, leans),
    pans: false,
    move: ({ to, shift, free }) => {
      const step = shift ? 15 : free ? 0.1 : 1
      const whole = Math.round((had + angle(to) - from) / step) * step
      last = doc.draft()
      turnBy(last, keys, whole - had, middle)
      canvas.el.style.cursor = turning(corner, leans + whole - had)
      doc.show(last.drawing)
      studio.gesture = { kind: 'turn', keys, say: `${plain(((whole + 540) % 360) - 180, 1)}°` }
    },
    drop: () => studio.commit(last, `Turn ${studio.called(keys)}`),
    click: (at) => canvas.through(at),
  })
}

// draw makes a new shape from one corner to the other: from its middle with Alt, square with Shift. The arrows change
// how many corners a polygon has, and how deep a star is cut. A click makes one of a usual size.
export function draw(canvas, event, kind) {
  const { studio } = canvas
  const { doc } = studio
  const places = placesOf(canvas)
  const first = spotAt(canvas, canvas.stage.world(event), places, { free: event.ctrlKey || event.metaKey })
  const brush = brushOf(canvas, event)
  let last = null
  const make = (said) => {
    const draft = doc.draft()
    const key = put(draft, kind, { ...studio.ring, ...said }, brush)
    last = { draft, key }
    doc.show(draft.drawing)
  }
  const done = () => {
    studio.tool = 'select'
    if (last) studio.commit(last.draft, `Draw ${DRAWS[kind]}`, { pick: [last.key] })
  }
  canvas.drag(event, {
    cursor: 'crosshair',
    key: ({ key }) => {
      const { ring } = studio
      if (key === 'ArrowUp') ring.many = Math.min(60, ring.many + 1)
      if (key === 'ArrowDown') ring.many = Math.max(3, ring.many - 1)
      if (key === 'ArrowRight') ring.inner = Math.min(0.95, ring.inner + 0.05)
      if (key === 'ArrowLeft') ring.inner = Math.max(0.05, ring.inner - 0.05)
    },
    move: ({ to, shift, alt, free }) => {
      const spot = kind === 'line' && shift ? along(canvas, first, to, places, { free }) : spotAt(canvas, to, places, { free })
      let end = spot
      if (kind === 'line') {
        make({ from: alt ? { x: 2 * first.x - end.x, y: 2 * first.y - end.y } : first, to: end })
      } else {
        if (shift) {
          const long = Math.max(Math.abs(spot.x - first.x), Math.abs(spot.y - first.y))
          end = { x: first.x + long * Math.sign(spot.x - first.x || 1), y: first.y + long * Math.sign(spot.y - first.y || 1) }
        }
        const box = between(alt ? { x: 2 * first.x - end.x, y: 2 * first.y - end.y } : first, end)
        if (box.width && box.height) make({ box })
      }
      studio.gesture = { kind: 'draw', keys: last ? [last.key] : [], lines: shift && kind !== 'line' ? [] : spot.lines }
    },
    click: () => {
      const { width, height } = viewOf(doc.drawing)
      const step = stepOf(canvas.stage.at.zoom)
      const long = Math.max(step, Math.round(Math.min(width, height) / 3 / step) * step)
      if (kind === 'line') make({ from: { x: first.x - long / 2, y: first.y }, to: { x: first.x + long / 2, y: first.y } })
      else make({ box: { x: first.x - long / 2, y: first.y - long / 2, width: long, height: long } })
      done()
    },
    drop: done,
  })
}

// freehand draws the line that the hand goes, as few smooth curves; one that comes back to where it began is closed.
export function freehand(canvas, event) {
  const { studio } = canvas
  const { doc } = studio
  const { zoom } = canvas.stage.at
  const first = canvas.stage.world(event)
  const points = [[first.x, first.y]]
  const brush = brushOf(canvas, event)
  let last = null
  // Between two pictures the pen goes on: each of its places counts.
  const all = (e) => {
    for (const one of e.getCoalescedEvents?.() ?? [e]) {
      const { x, y } = canvas.stage.world(one)
      if (Math.hypot(x - points.at(-1)[0], y - points.at(-1)[1]) * zoom >= 1.5) points.push([x, y])
    }
  }
  const listening = new AbortController()
  canvas.el.addEventListener('pointermove', all, { signal: listening.signal })
  const make = (closed) => {
    const line = thin(closed ? [...points, points[0]] : points, 0.4 / zoom)
    if (line.length < 2) return
    const commands = [['M', ...line[0]], ...smooth(line, 2.4 / zoom).map((c) => ['C', ...c.flat()]), ...(closed ? [['Z']] : [])]
    const draft = doc.draft()
    last = { draft, key: put(draft, 'path', { commands }, brush) }
    doc.show(draft.drawing)
  }
  canvas.drag(event, {
    cursor: 'crosshair',
    pans: false,
    move: () => {
      make(false)
      studio.gesture = { kind: 'draw', keys: last ? [last.key] : [], quiet: true }
    },
    cancel: () => listening.abort(),
    click: () => listening.abort(),
    drop: () => {
      listening.abort()
      const end = points.at(-1)
      if (points.length > 8 && Math.hypot(end[0] - first.x, end[1] - first.y) * zoom < 12) make(true)
      if (last) studio.commit(last.draft, 'Draw a line by hand', { pick: [last.key] })
    },
  })
}

// marquee picks what a rectangle meets: all of the drawing's parts, or those beside what is picked in a group.
export function marquee(canvas, event, { had = [], click } = {}) {
  const { studio } = canvas
  const { drawing } = studio.doc
  const beside = studio.nodes[0]?.parent ?? null
  const start = canvas.stage.world(event)
  let within = beside
  if (!within || !drawing.get(within.key)) within = drawing.root
  for (let kids = drawnKids(within); kids.length === 1 && isGroup(kids[0]); kids = drawnKids(within)) within = kids[0]
  const items = free(drawnKids(within))
  const met = (node, box) => {
    const own = boxOf(drawing, node)
    if (!own || !touch(grownBy(own, 1e-6), box)) return false
    if (inside(box, { x: own.x, y: own.y }) && inside(box, { x: own.x + own.width, y: own.y + own.height })) return true
    if (isGroup(node)) return drawnKids(node).some((kid) => met(kid, box))
    return isShape(node) ? crosses(flat(transform(pathOf(drawing, node), insideOf(drawing, node)), 1 / canvas.stage.at.zoom), box) : true
  }
  canvas.drag(event, {
    click,
    move: ({ to }) => {
      const box = between(start, to)
      const keys = items.filter((node) => met(node, box)).map((node) => node.key)
      const next = [...new Set([...had, ...keys])]
      if (next.length !== studio.picked.length || next.some((key, i) => key !== studio.picked[i])) studio.pick(next)
      studio.gesture = { kind: 'pick', rubber: box }
    },
    drop: () => {},
  })
}
const grownBy = (b, by) => ({ x: b.x - by, y: b.y - by, width: b.width + 2 * by, height: b.height + 2 * by })

// crosses says that a line of points comes into a box.
export function crosses(lines, box) {
  const [x0, y0, x1, y1] = [box.x, box.y, box.x + box.width, box.y + box.height]
  return lines.some((line) => line.some(([x, y], i) => {
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1) return true
    if (!i) return false
    const [px, py] = line[i - 1]
    let [from, to] = [0, 1]
    for (const [d, low, high] of [[x - px, x0 - px, x1 - px], [y - py, y0 - py, y1 - py]]) {
      if (!d) {
        if (low > 0 || high < 0) return false
        continue
      }
      const [a, b] = d > 0 ? [low / d, high / d] : [high / d, low / d]
      from = Math.max(from, a)
      to = Math.min(to, b)
    }
    return from <= to
  }))
}
