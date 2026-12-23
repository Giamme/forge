// insides.js: the handles inside the one thing that is picked, while the pointer is over it: a bar in the middle of its
// padding on each side and of each gap between what it holds, to pull it wider, and a dot by each corner, to round it. A
// pull goes by the board's tokens where one is near; a press that does not pull asks for the value.
import { html, nothing } from '../~kit/html.js'
import { flowOf } from '../doc/box.js'
import { isLocked } from '../doc/edit.js'
import { leanOf } from '../doc/lean.js'
import { said } from '../doc/style.js'
import { aliasOf, Fields, inUnit } from './fields.js'

const ROOM = { x: 72, y: 56 } // px of the screen that a thing is long along an axis for bars at both its ends
const THIN = 24 // and across it
const APART = 28 // px of the screen from one gap to the next, for bars in them
const CORNER = 72 // px of the screen that a thing is wide and high for dots by its corners
const OFF = 12 // px a dot is from the edges of its corner, at least
const REACH = 3 // px from which a pull goes to a token
const MANY = 60 // things in a row, of which each gap still has a bar

const SIZE = { x: 'width', y: 'height' }
const SIDES = {
  top: { axis: 'y', way: 1, across: 'bottom' },
  right: { axis: 'x', way: -1, across: 'left' },
  bottom: { axis: 'y', way: -1, across: 'top' },
  left: { axis: 'x', way: 1, across: 'right' },
}
const CORNERS = { 'top-left': [1, 1], 'top-right': [-1, 1], 'bottom-right': [-1, -1], 'bottom-left': [1, -1] }
const GAPS = { x: 'column-gap', y: 'row-gap' }
// What takes no padding, or shows none of it.
const BARE = /^(img|svg|video|canvas|iframe|hr|br|select|table|thead|tbody|tfoot|tr)$/

const camel = (name) => name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase())
const px = (style, name) => parseFloat(style[camel(name)]) || 0
const end = (box, axis) => box[axis] + box[SIZE[axis]]
const other = (axis) => (axis === 'x' ? 'y' : 'x')

// ---- what there is to pull

// gapsOf are the gaps between boxes that a row, a column or a grid holds: {axis, x, y, width, height}. gap is how far
// apart it has them along each axis, null for one it does not space: what stands at another distance does so for another
// reason. Between lines that lie across an axis there is one gap for the whole line.
export function gapsOf(boxes, gap, across = 'y') {
  const found = []
  for (const axis of ['x', 'y']) {
    if (gap[axis] === null) continue
    const cross = other(axis)
    for (const box of boxes) {
      const beside = boxes.filter((one) => one !== box && one[axis] >= end(box, axis) - 1 && one[cross] < end(box, cross) && end(one, cross) > box[cross])
      const next = beside.reduce((near, one) => (near && near[axis] <= one[axis] ? near : one), null)
      if (!next || Math.abs(next[axis] - end(box, axis) - gap[axis]) > 1) continue
      const [from, to] = [Math.max(box[cross], next[cross]), Math.min(end(box, cross), end(next, cross))]
      const line = axis === across && found.find((one) => one.axis === axis && Math.abs(one[axis] - end(box, axis)) < 1)
      if (line) {
        const [first, last] = [Math.min(line[cross], from), Math.max(end(line, cross), to)]
        Object.assign(line, { [cross]: first, [SIZE[cross]]: last - first })
      } else found.push({ axis, [axis]: end(box, axis), [SIZE[axis]]: Math.max(0, next[axis] - end(box, axis)), [cross]: from, [SIZE[cross]]: to - from })
    }
  }
  return found
}

const isClear = (color) => !color || /^(transparent|rgba\(.*, 0\))$/.test(color)
// isShape says that the corners of a thing can be seen: it has a ground or a line, or cuts off what it holds.
const isShape = (tag, style) =>
  /^(img|video|canvas|iframe)$/.test(tag) ||
  !isClear(style.backgroundColor) ||
  [style.backgroundImage, style.boxShadow].some((one) => one && one !== 'none') ||
  Object.keys(SIDES).some((side) => px(style, `border-${side}-width`) > 0) ||
  style.overflowX !== 'visible'

// partsOf is what can be pulled in what is picked: {item, box, pads: [{side, axis, now, box}], gaps: {both, list},
// corners: [{corner, now}], most}; null when nothing can. Its boxes are on the board.
export function partsOf(canvas) {
  const { studio } = canvas
  const [item] = studio.styled
  if (!item || studio.picked.length !== 1 || studio.readOnly || studio.editing || studio.tool !== 'move' || isLocked(item.node)) return null
  const { view, key, node, page, frame } = item
  const style = view.style(key)
  const box = canvas.boxOf({ frame: frame.id, key })
  // The bars stand upright, and so does what they are for.
  if (!style || !box || style.display === 'inline' || leanOf(view, key) || [style.rotate, style.scale, style.transform].some((one) => one && one !== 'none')) return null
  const [top, right, bottom, left] = Object.keys(SIDES).map((side) => px(style, `border-${side}-width`))
  const inner = { x: box.x + left, y: box.y + top, width: box.width - left - right, height: box.height - top - bottom }
  const pad = Object.fromEntries(Object.keys(SIDES).map((side) => [side, px(style, `padding-${side}`)]))
  const flow = flowOf(view, key)
  const isPadded = !BARE.test(node.tag) && (flow.kind !== 'block' || Object.values(pad).some((n) => n > 0))
  const pads = !isPadded
    ? []
    : Object.entries(SIDES).map(([side, { axis, way }]) => {
        const at = way > 0 ? inner[axis] : end(inner, axis) - pad[side]
        // The ones at the left and the right stand between the other two.
        const long = axis === 'y' ? { x: inner.x, width: inner.width } : { y: inner.y + pad.top, height: Math.max(0, inner.height - pad.top - pad.bottom) }
        return { side, axis, now: pad[side], box: { ...long, [axis]: at, [SIZE[axis]]: pad[side] } }
      })

  const both = flow.kind === 'grid' || flow.wrap
  const gap = Object.fromEntries(['x', 'y'].map((axis) => [axis, both || flow.along === axis ? px(style, GAPS[axis]) : null]))
  const held = flow.kind === 'block' ? [] : view.laid(key).slice(0, MANY).map((one) => ({ ...one, x: one.x + frame.x, y: one.y + frame.y }))
  const list = gapsOf(held, gap, flow.kind === 'flex' && flow.along === 'y' ? 'x' : 'y')

  const most = Math.min(box.width, box.height) / 2
  const corners =
    node === page.body || !isShape(node.tag, style)
      ? []
      : Object.keys(CORNERS).map((corner) => {
          const name = `border-${corner}-radius`
          const now = style[camel(name)] ?? '0px'
          return { corner, now: Math.min(most, /%/.test(now) ? (parseFloat(now) / 50) * most : px(style, name)) }
        })
  return { item, box, pads, gaps: { both, now: gap, list }, corners, most }
}

// ---- how they show

// isOver says that the pointer is over the one thing that is picked.
export function isOver(canvas) {
  const { studio, pointed } = canvas
  const box = pointed && studio.board && studio.picked.length === 1 ? canvas.boxOf(studio.picked[0]) : null
  if (!box) return false
  const { x, y, width, height } = canvas.screen(box)
  return pointed.x >= x && pointed.y >= y && pointed.x <= x + width && pointed.y <= y + height
}

const place = ({ x, y, width, height }) => `transform: translate(${x}px, ${y}px); width: ${width}px; height: ${height}px`

// middle is the middle of what is seen of a stretch of the canvas; null when that is nothing.
function middle(from, long, seen) {
  const [a, b] = [Math.max(from, 0), Math.min(from + long, seen)]
  return b > a ? (a + b) / 2 : null
}

// isClose says that the bars of a row of gaps would stand on one another.
function isClose(list, axis, zoom) {
  const places = [...new Set(list.map((one) => Math.round(one[axis])))].sort((a, b) => a - b)
  return places.some((at, i) => i > 0 && (at - places[i - 1]) * zoom < APART)
}

// insides draws them. While one is pulled, or its value is asked for, it shows what that is for, and nothing else.
export function insides(canvas) {
  const { studio, el } = canvas
  const { gesture } = studio
  const held = gesture ? gesture.inside : canvas.asked
  if (!held && (gesture || !canvas.within)) return nothing
  const parts = partsOf(canvas)
  if (!parts) return nothing
  const spot = canvas.screen(parts.box)
  const { pads, gaps, corners } = parts
  const [wide, high] = [el.clientWidth, el.clientHeight]

  // A bar stands in the middle of its strip. In a thin one it keeps clear of the edge, which changes the size.
  const strip = (box, { axis, out = 0, on, words, press }) => {
    const at = canvas.screen(box)
    const deep = at[SIZE[axis]]
    const along = other(axis)
    const mid = middle(at[along], at[SIZE[along]], along === 'x' ? wide : high)
    const from = out && deep < 14 ? Math.max(deep / 2, 7) : deep / 2
    const bar = { [axis]: out < 0 ? deep - from : from, [along]: mid - at[along] }
    return html`<div class="inlay" data-axis=${axis} ?data-on=${on} style=${place(at)}>
      ${mid === null || held ? nothing : html`<i style="left: ${bar.x}px; top: ${bar.y}px; --deep: ${Math.min(16, Math.max(9, deep))}px" data-tip=${words} @pointerdown=${press}></i>`}
    </div>`
  }
  const { zoom } = canvas.stage.at
  const isThin = Math.min(spot.width, spot.height) < THIN
  const room = { x: !isThin && spot.width >= ROOM.x, y: !isThin && spot.height >= ROOM.y }
  const shown = pads.filter(({ side, axis }) => (held ? held.sides?.includes(side) : room[axis]))
  const dots = held ? corners.filter(({ corner }) => held.corners?.includes(corner)) : Math.min(spot.width, spot.height) < CORNER ? [] : corners
  return html`
    ${shown.map(({ side, axis, now, box }) => strip(box, { axis, out: SIDES[side].way, on: !!held, words: `Padding, ${side}: ${round(now)}`, press: (event) => pullPad(canvas, event, parts, side) }))}
    ${['x', 'y'].map((axis) => {
      const list = gaps.list.filter((one) => one.axis === axis)
      return list.length && (held ? held.gaps?.includes(axis) : !isThin && !isClose(list, axis, zoom)) ? html`<div class="gaps">${list.map((one) => strip(one, { axis, on: !!held, words: `Between them: ${round(gaps.now[axis])}`, press: (event) => pullGap(canvas, event, parts, axis) }))}</div>` : nothing
    })}
    ${dots.map(({ corner, now }) => {
      const [x, y] = CORNERS[corner]
      const off = Math.max(OFF, now * zoom)
      const at = { x: x > 0 ? spot.x + off : spot.x + spot.width - off, y: y > 0 ? spot.y + off : spot.y + spot.height - off }
      return html`<i class="dot" data-way=${x === y ? 'down' : 'up'} style="transform: translate(${at.x}px, ${at.y}px)" data-tip=${`Corner: ${round(now)}`} @pointerdown=${(event) => pullCorner(canvas, event, parts, corner)}></i>`
    })}
  `
}

const round = (n) => Math.round(n * 10) / 10

// ---- pulling

// stepsOf are the board's tokens of a kind that are plain lengths, in pixels: {name, n}.
export const stepsOf = ({ tokens }, kind) =>
  tokens.list.flatMap((token) => {
    const [, n, unit] = (token.kind === kind && /^([\d.]+)(px|rem)?$/.exec(token.shows)) || []
    return n === undefined ? [] : [{ name: token.name, n: Number(n) * (unit === 'rem' ? 16 : 1) }]
  })

// valueAt is what a pull to so many pixels comes to: {n, token}: a token where one is within reach, the one it is
// already before another; else whole pixels. As far as it goes, a corner takes the token that is rounder than any.
export function valueAt(steps, to, { reach, now = null, most = Infinity, free = false }) {
  const n = Math.round(Math.min(most, Math.max(0, to)))
  if (free) return { n, token: null }
  if (to >= most) {
    const full = steps.find((step) => step.n > most)
    if (full) return { n: full.n, token: full.name, full: true }
  }
  const far = ({ n: step, name }) => Math.abs(step - to) - (name === now ? 0.01 : 0)
  const near = steps.filter((step) => step.n <= most && (Math.abs(step.n - to) <= reach || step.n === n)).sort((a, b) => far(a) - far(b))[0]
  return near ? { n: near.n, token: near.name } : { n, token: null }
}

// pull follows the pointer from a press on a handle. from is what it stands at, along how far a pull goes inward, kind the
// tokens it goes by, names(keys) what it writes and inside(keys) what it shows, for the keys that are held.
function pull(canvas, event, { title, icon, kind, from, along, names, inside, most, cursor }) {
  if (event.button !== 0) return
  event.stopPropagation()
  canvas.pressed = { inside: true }
  canvas.el.focus({ preventScroll: true })
  const { studio } = canvas
  const items = studio.ready
  const [{ held }] = items
  const [first] = names({})
  const was = said(held.rules, first)?.value ?? null
  const steps = stepsOf(studio, kind)
  let last = null
  canvas.drag(event, {
    cursor,
    pans: false,
    move: (by) => {
      const got = valueAt(steps, from + along(by), { reach: REACH / canvas.stage.at.zoom, now: aliasOf(was), most, free: by.free })
      const to = got.token ? `var(${got.token})` : inUnit(got.n, was)
      last = studio.board.draft()
      studio.dress(last, Object.fromEntries(names(by).map((name) => [name, to])), items)
      studio.show(last)
      studio.gesture = { inside: inside(by), tag: { at: by.to, words: [got.full ? 'As round as it goes' : got.n, got.token?.slice(2)].filter((word) => word !== undefined).join(' · ') } }
    },
    drop: () => studio.commit(last, title),
    // The browser closes what floats when a press ends outside it: the field opens after that.
    click: (at) => setTimeout(() => ask(canvas, at, { title, icon, kind, names: names({}), inside: inside({}) })),
  })
}

// ask opens the value of a handle at the pointer, to type, or to pick one of the board's tokens.
function ask(canvas, { clientX: x, clientY: y }, { title, icon, kind, names, inside }) {
  const { studio } = canvas
  if (!studio.styled.length) return
  const fields = new Fields(studio)
  fields.start(studio.styled)
  canvas.asked = inside
  studio.draw('canvas')
  const popover = fields.choose({ x, y }, { kinds: [kind], title, names, bound: fields.look(names[0]).token, typed: { tip: title, icon, min: 0, from: (shown) => parseFloat(shown) || 0 } })
  popover.addEventListener('close', () => {
    canvas.asked = null
    studio.draw('canvas')
  }, { once: true })
}

// With Alt the side across goes along, with Alt and Shift all four.
function pullPad(canvas, event, { pads }, side) {
  const { axis, way, across } = SIDES[side]
  const sides = ({ alt, shift }) => (!alt ? [side] : shift ? Object.keys(SIDES) : [side, across])
  pull(canvas, event, {
    title: 'Set the padding',
    icon: `panel-${side}`,
    kind: 'space',
    from: pads.find((one) => one.side === side).now,
    along: (by) => by[axis] * way,
    names: (keys) => sides(keys).map((one) => `padding-${one}`),
    inside: (keys) => ({ sides: sides(keys) }),
    cursor: axis === 'x' ? 'ew-resize' : 'ns-resize',
  })
}

// A row or a column has one gap. A grid, and a row that goes on in the next line, have two: with Alt they are the same.
function pullGap(canvas, event, { gaps }, axis) {
  const names = ({ alt }) => (gaps.both && !alt ? [GAPS[axis]] : [GAPS.y, GAPS.x])
  pull(canvas, event, {
    title: 'Set the gap',
    icon: axis === 'x' ? 'align-horizontal-space-between' : 'align-vertical-space-between',
    kind: 'space',
    from: gaps.now[axis],
    along: (by) => by[axis],
    names,
    inside: ({ alt }) => ({ gaps: gaps.both && alt ? ['x', 'y'] : [axis] }),
    cursor: axis === 'x' ? 'ew-resize' : 'ns-resize',
  })
}

// All four corners go together; with Alt, the one alone.
function pullCorner(canvas, event, { corners, most }, corner) {
  const [x, y] = CORNERS[corner]
  const which = ({ alt }) => (alt ? [corner] : Object.keys(CORNERS))
  pull(canvas, event, {
    title: 'Round the corners',
    icon: 'square-round-corner',
    kind: 'radius',
    from: corners.find((one) => one.corner === corner).now,
    along: (by) => (by.x * x + by.y * y) / 2,
    names: (keys) => which(keys).map((one) => `border-${one}-radius`),
    inside: (keys) => ({ corners: which(keys) }),
    most,
    cursor: x === y ? 'nwse-resize' : 'nesw-resize',
  })
}
