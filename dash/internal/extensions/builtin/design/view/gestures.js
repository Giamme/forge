// gestures.js: what a drag on the canvas does: it moves, resizes, draws, links and picks. While one goes on,
// the board shows a draft made from where it started (studio.show); the drag's end writes it, as one step.
import { sizing } from '../~kit/cursor.js'
import { inside as holds, middle, snap, spread, touch, union } from '../~kit/snap.js'
import { drop as ground, flowOf, hold, isFree, lift, resize as sizeTo, shift } from '../doc/box.js'
import { inHtml, leads } from '../doc/addresses.js'
import { isShared, SIDE } from '../doc/board.js'
import { pack, unpack } from '../doc/carry.js'
import { addFrame, addressOf, copyFrame, copyOf, insertHtml, isLocked, removeAll } from '../doc/edit.js'
import { leaned, turned } from '../doc/lean.js'
import { isInCopy } from '../doc/home.js'
import { isBare } from '../doc/laying.js'
import { linkTo } from '../doc/linking.js'
import { moveIn } from '../doc/looks.js'
import { elements, inside, isText, takes } from '../doc/markup.js'
import { LEAST, moveSection, setSection } from '../doc/leaves.js'
import { setStyle } from '../doc/style.js'
import { AREA, copies, put as putSection } from './areas.js'
import { drawnAround } from './boxes.js'
import { sizer } from './framing.js'
import { rulesOf } from './rulers.js'
import { holderOf, isFilledIn, slotAt, slotBox } from './slots.js'
import { spotIn } from './spot.js'
import { stand } from './stand.js'
import { tops } from './studio.js'

const REACH = 6 // px from which a thing snaps to another
const LIFT = '#d9d9d9' // the grey of a new box

const rectOf = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) })
const ALONG = [['x', 'width'], ['y', 'height']]

// whole puts what a pull changes on whole pixels. The rest stays as it is, however crooked: a heading that is made less
// wide is still as high as its lines.
function whole(to, from) {
  const box = {}
  for (const [at, size] of ALONG) {
    const [moves, grows] = [at, size].map((name) => Math.abs(to[name] - from[name]) > 0.01)
    box[at] = moves ? Math.round(to[at]) : from[at]
    box[size] = grows ? Math.round(to[size]) : from[size]
  }
  return box
}
const count = (n, one, more) => (n === 1 ? one : `${n} ${more}`)

// line keeps a drag on the axis it goes along the most.
const line = (by, shift) => (!shift ? by : Math.abs(by.x) > Math.abs(by.y) ? { ...by, y: 0 } : { ...by, x: 0 })

// aligned finds where a box that moved by so much lines up with others.
function aligned(canvas, box, others, free) {
  if (free) return { x: Math.round(box.x) - box.x, y: Math.round(box.y) - box.y, lines: [], gaps: [] }
  const reach = REACH / canvas.stage.at.zoom
  const got = snap(box, others, reach)
  const even = spread({ ...box, x: box.x + got.x, y: box.y + got.y }, others, reach)
  const on = (axis) => got.lines.some((l) => l.axis === axis)
  const by = { x: on('x') ? got.x : even.x, y: on('y') ? got.y : even.y }
  // Where nothing holds it, it stands on a whole pixel.
  for (const axis of ['x', 'y']) if (!by[axis] && !on(axis)) by[axis] = Math.round(box[axis]) - box[axis]
  return { ...by, lines: got.lines, gaps: even.gaps.filter((g) => !on(g.axis)) }
}

// ---- frames

const others = (canvas, ids) => canvas.studio.placed.filter((f) => !ids.includes(f.id))

// copied leaves copies of what is picked so far from it, and answers them as they are to be picked.
const copied = (studio, draft, to) => (studio.sections.length ? copies(studio, draft, to) : studio.standing.map((f) => ({ frame: copyFrame(draft, f.id, { x: f.x + to.x, y: f.y + to.y }) })))

// moveFrames moves the frames that are picked, and the sections with the frames in them.
export function moveFrames(canvas, event, { click }) {
  const { studio } = canvas
  if (studio.readOnly) return canvas.drag(event, { click })
  const { standing: frames, sections } = studio
  const loose = studio.frames.filter((frame) => !sections.length || frames.indexOf(frame) >= frames.length - studio.frames.length)
  const start = union([...sections, ...frames])
  const near = [...others(canvas, frames.map((f) => f.id)), ...studio.areas.filter((one) => !sections.includes(one))]
  const [one] = sections.length ? sections : frames
  const called = count(sections.length || frames.length, sections.length ? `the section ${one.title}` : one.title || one.id, sections.length ? 'sections' : 'frames')
  let last = null
  return canvas.drag(event, {
    click,
    move: ({ x, y, shift: straight, alt, free }) => {
      const by = line({ x, y }, straight)
      const got = aligned(canvas, { ...start, x: start.x + by.x, y: start.y + by.y }, alt ? [...studio.placed, ...studio.areas] : near, free)
      const to = { x: Math.round(by.x + got.x), y: Math.round(by.y + got.y) }
      last = studio.board.draft()
      last.made = alt ? copied(studio, last, to) : []
      if (!alt) {
        for (const { id } of sections) moveSection(last, id, to)
        for (const f of loose) last.set(f.id, { x: f.x + to.x, y: f.y + to.y })
      }
      studio.show(last)
      const into = sections.length ? null : canvas.areaAt(middle({ ...start, x: start.x + to.x, y: start.y + to.y }))
      studio.gesture = { lines: got.lines, gaps: got.gaps, into }
    },
    drop: () => {
      const { made } = last
      studio.commit(last, `${made.length ? 'Copy' : 'Move'} ${called}`, { picks: made.length ? made : null })
    },
  })
}

// resizeSection sizes the ground of a section. What is in it by then is in it.
export function resizeSection(canvas, event, section, side) {
  const { studio } = canvas
  const near = [...studio.placed, ...studio.areas.filter((one) => one !== section)]
  let last = null
  canvas.drag(event, {
    cursor: `${side}-resize`,
    move: (by) => {
      const { box, lines } = snapped(canvas, section, side, by, { ...by, least: LEAST }, near)
      last = studio.board.draft()
      setSection(last, section.id, box)
      studio.show(last)
      studio.gesture = { lines }
    },
    drop: () => studio.commit(last, `Resize the section ${section.title}`),
    click: () => {},
  })
}

// sized is the box a drag of one of its sides makes: from its middle with Alt, in its proportions with Shift,
// and no smaller than least.
function sized(from, side, by, { shift: even, alt, least = 1 }) {
  const e = side.includes('e') ? 1 : side.includes('w') ? -1 : 0
  const s = side.includes('s') ? 1 : side.includes('n') ? -1 : 0
  const twice = alt ? 2 : 1
  let width = Math.max(least, from.width + by.x * e * twice)
  let height = Math.max(least, from.height + by.y * s * twice)
  if (even && from.width && from.height) {
    const ratio = from.width / from.height
    if (!s || (e && width / height > ratio)) height = width / ratio
    else width = height * ratio
  }
  return keeping(from, side, { width, height }, alt)
}

// keeping is a box of another size that stays where from is, at the sides that are not dragged, or about its middle.
function keeping(from, side, { width, height }, alt) {
  const x = alt ? from.x + (from.width - width) / 2 : side.includes('w') ? from.x + from.width - width : from.x
  const y = alt ? from.y + (from.height - height) / 2 : side.includes('n') ? from.y + from.height - height : from.y
  return { x, y, width, height }
}

// leaning is the box of one that is turned: a drag goes its ways, by whole pixels of its size, and it lines up with nothing.
function leaning(from, side, by, mods) {
  const to = sized(from, side, turned(by, -from.turn), mods)
  const size = (name) => (Math.abs(to[name] - from[name]) > 0.01 ? Math.round(to[name]) : from[name])
  return { box: leaned(from, keeping(from, side, { width: size('width'), height: size('height') }, mods.alt)), lines: [] }
}

// snapped has the sides that are dragged line up with others.
function snapped(canvas, from, side, by, mods, near) {
  const raw = sized(from, side, by, mods)
  if (mods.free || mods.shift) return { box: whole(raw, from), lines: [] }
  const parts = { x: side.includes('e') ? [1] : side.includes('w') ? [0] : [], y: side.includes('s') ? [1] : side.includes('n') ? [0] : [] }
  const got = snap(raw, near, REACH / canvas.stage.at.zoom, parts)
  const box = whole(sized(from, side, { x: by.x + got.x, y: by.y + got.y }, mods), from)
  return { box, lines: got.lines }
}

// share is the box that one of several gets when the box around them all becomes another: the same part of that. gaps are
// the pixels of it that stay between them, so that only the things grow; even has both ways grow alike. One that lies on its
// side is as wide as the others are high.
function share(box, from, to, { gaps = { x: 0, y: 0 }, even = null } = {}) {
  const by = Object.fromEntries(ALONG.map(([at, size]) => [at, from[size] > gaps[at] ? Math.max(0, to[size] - gaps[at]) / (from[size] - gaps[at]) : 1]))
  if (even) by.x = by.y = by[even]
  const lies = Math.abs(box.turn ?? 0) > 45
  const grows = lies ? { x: by.y, y: by.x } : by
  return whole(
    Object.fromEntries(
      ALONG.flatMap(([at, size]) => {
        const long = Math.max(1, box[size] * grows[at])
        return [[at, to[at] + (box[at] + box[size] / 2 - from[at]) * by[at] - long / 2], [size, long]]
      }),
    ),
    box,
  )
}

export function resizeFrames(canvas, event, frames, side) {
  const { studio } = canvas
  const start = union(frames)
  const near = others(canvas, frames.map((f) => f.id))
  const sizers = frames.map((frame) => sizer(studio, frame))
  let last = null
  canvas.drag(event, {
    cursor: `${side}-resize`,
    move: (by) => {
      const { box, lines } = snapped(canvas, start, side, by, { ...by, least: SIDE.least }, near)
      last = studio.board.draft()
      frames.forEach((frame, i) => sizers[i](last, share(frame, start, box)))
      studio.show(last)
      studio.gesture = { lines }
    },
    drop: () => studio.commit(last, `Resize ${count(frames.length, frames[0].title || frames[0].id, 'frames')}`),
    click: (at) => canvas.through(at),
  })
}

// ---- elements

// near are the boxes an element lines up with: its neighbours, what they stand in, the frame and its guides.
function near(canvas, { frame, view, page, node }, keys) {
  const around = node.parent
  const boxes = elements(around)
    .filter((n) => !keys.includes(n.key))
    .map((n) => view.box(n.key))
  boxes.push(view.box(around.key), { x: 0, y: 0, width: frame.width, height: frame.height })
  for (const child of page.body === around ? [] : elements(page.body)) if (!inside(node, child)) boxes.push(view.box(child.key))
  return [...boxes.filter((box) => box && box.width && box.height).map((box) => ({ ...box, x: box.x + frame.x, y: box.y + frame.y })), ...rulesOf(canvas.studio, frame)]
}

// apart is how much of a box no thing in it covers, along an axis.
function apart(boxes, around, [at, size]) {
  let end = around[at]
  let gaps = 0
  for (const box of [...boxes].sort((a, b) => a[at] - b[at])) {
    gaps += Math.max(0, box[at] - end)
    end = Math.max(end, box[at] + box[size])
  }
  return gaps
}

// resize sizes elements of a page by the box around them. What stands free keeps its part of that box; where things stand
// in the flow is for the page to say, and there the gaps between them stay.
export function resize(canvas, event, items, side) {
  const { studio } = canvas
  const [{ frame }] = items
  const held = items.map(studio.hold).filter(({ box }) => box)
  if (!held.length) return
  const onBoard = (box) => ({ ...box, x: box.x + frame.x, y: box.y + frame.y })
  const boxes = held.map(({ box }) => onBoard(box))
  const start = held.length === 1 ? boxes[0] : union(held.map(({ view, key }) => onBoard(view.box(key))))
  const beside = near(canvas, items[0], items.map((item) => item.key))
  const goes = start.turn ? leaning : (...by) => snapped(canvas, ...by, beside)
  const gaps = held.some(({ free }) => free) ? undefined : Object.fromEntries(ALONG.map((axis) => [axis[0], apart(boxes, start, axis)]))
  // A picture keeps its proportions by its corners.
  const pictures = side.length === 2 && items.every(({ node }) => /^(img|video|canvas)$/.test(node.tag))
  let last = null
  canvas.drag(event, {
    cursor: sizing(side, start.turn),
    move: (by) => {
      const shift = pictures ? !by.shift : by.shift
      const { box, lines } = goes(start, side, by, { ...by, shift })
      last = studio.board.draft()
      held.forEach((one, i) => {
        const to = held.length > 1 ? share(boxes[i], start, box, { gaps, even: shift && (/[ew]/.test(side) ? 'x' : 'y') }) : box
        sizeTo(last, one, { ...to, x: to.x - frame.x, y: to.y - frame.y }, studio.entry(one.rules))
      })
      studio.show(last)
      studio.gesture = { lines }
    },
    drop: () => studio.commit(last, `Resize ${count(items.length, studio.called(items[0]), 'things')}`),
    click: (at) => canvas.through(at),
  })
}

export function move(canvas, event, { click }) {
  const { studio } = canvas
  const items = tops(studio.items.filter(({ node }) => !isLocked(node)))
  // What is hidden has no place: it goes along with what stands free, and stays in the flow.
  const seen = items.filter(({ view, key }) => view.box(key))
  if (studio.readOnly || !seen.length || !items[0].node.parent) return canvas.drag(event, { click })
  return items.every(({ view, key }) => isFree(view, key)) ? moveFree(canvas, event, items, click) : moveAlong(canvas, event, seen, click)
}

// moveFree drags what stands where it is put.
function moveFree(canvas, event, items, click) {
  const { studio } = canvas
  const [{ frame, file, view }] = items
  const keys = items.map((item) => item.key)
  const held = items.map(studio.hold)
  const start = union(items.map((item) => canvas.boxOf({ frame: frame.id, key: item.key })))
  // A copy lines up with what it is a copy of, too.
  const [boxes, all] = [near(canvas, items[0], keys), near(canvas, items[0], [])]
  const names = count(items.length, studio.called(items[0]), 'things')
  let last = null
  return canvas.drag(event, {
    click,
    move: ({ x, y, to, shift: straight, alt, free, event: now }) => {
      const by = line({ x, y }, straight)
      const got = aligned(canvas, { ...start, x: start.x + by.x, y: start.y + by.y }, alt ? all : boxes, free)
      const far = { x: Math.round(by.x + got.x), y: Math.round(by.y + got.y) }
      last = studio.board.draft()
      last.done = null
      // Over another frame, it goes there.
      const other = canvas.frameAt(to)
      if (other && other.id !== frame.id && other.file !== file) {
        last.done = { copies: alt, frame: other, boxes: held.map(({ box }) => box && { x: box.x + frame.x + far.x - other.x, y: box.y + frame.y + far.y - other.y }) }
        studio.gesture = { into: other, box: { ...start, x: start.x + far.x, y: start.y + far.y }, carries: true }
        studio.show(null)
        return
      }
      const mine = alt ? copyOf(last, file, keys) : keys
      held.forEach((h, i) => shift(last, { ...h, key: mine[i] }, far, alt ? 'element' : studio.entry(h.rules)))
      last.made = alt ? mine : null
      studio.show(last)
      const home = free ? null : homeAt(canvas, now, items, alt ? [...keys, ...mine] : keys)
      last.home = home && { ...home, far, copies: alt }
      studio.gesture = { lines: got.lines, gaps: got.gaps, into: home?.box }
    },
    drop: () => {
      if (last.done) return carry(canvas, items, last.done, names, last.done.copies)
      if (last.home) return enter(canvas, items, held, last.home, names)
      if (last.made) studio.twin = { file, keys, made: last.made }
      studio.commit(last, `${last.made ? 'Copy' : 'Move'} ${names}`, { picks: last.made?.map((key) => ({ frame: frame.id, key })) })
      return view
    },
  })
}

// homeAt is the box that free things go into when they are let go at the pointer, as into a frame of Figma, {key, node, box}: the
// innermost one there, when nothing stands in its flow and it is another than they stand in. A copy of a component is none, but its
// slots are, whatever is in them: there the things go into the flow, at index.
function homeAt(canvas, event, items, moved) {
  const { frame, view, keys } = canvas.at(event)
  if (frame?.id !== items[0].frame.id || !view.page) return null
  const { page } = view
  const mine = moved.map((key) => page.node(key)).filter(Boolean)
  const fills = placeAt(canvas, event, { page, nodes: mine })
  if (fills?.fills) return { key: fills.parent, node: page.node(fills.parent), index: fills.index, box: fills.into, fills: true }
  const node = keys.map((key) => page.node(key)).find((one) => one && one.tag !== 'html' && takes(page.text, one) && !mine.some((other) => inside(one, other))) ?? page.body
  const [own, all] = [view.box(node.key), union(items.map((item) => view.box(item.key)))]
  // What is larger than the box lies over it.
  if (node !== page.body && !(own && all && all.width <= own.width + 1 && all.height <= own.height + 1)) return null
  if (!isBare(view, node) || items.every((item) => item.node.parent.key === node.key) || [node, ...items.map((item) => item.node.parent)].some(isInCopy)) return null
  const box = own ?? { x: 0, y: 0, width: frame.width, height: frame.height }
  return { key: node.key, node, box: { ...box, x: box.x + frame.x, y: box.y + frame.y } }
}

// enter puts free things, or copies of them, into a box of their page, and they stand where they were let go.
function enter({ studio }, items, held, { key, node, index = Infinity, fills = false, far, copies }, names) {
  const [{ frame, file, page }] = items
  const keys = items.map((item) => item.key)
  const draft = studio.board.draft()
  const made = copies ? copyOf(draft, file, keys) : keys
  moveIn(draft, items[0], keys, key, index, { made })
  const to = node === page.body || node.tag === 'body' ? `out of ${studio.called({ page, node: items[0].node.parent })}` : `into ${studio.called({ page, node })}`
  const now = held.map((one, i) => ({ ...one, key: made[i] }))
  const title = `${copies ? 'Copy' : 'Move'} ${names} ${to}`
  if (fills) {
    for (const one of now) ground(draft, one)
    return studio.commit(draft, title, { picks: made.map((one) => ({ frame: frame.id, key: one })) })
  }
  return stand(studio, draft, frame, made, held.map(({ box }) => box && { x: box.x + far.x, y: box.y + far.y }), title, now)
}

// moveAlong drags what stands in the flow of its page: a line says between which two it goes. Ctrl or Cmd
// takes it out of the flow.
function moveAlong(canvas, event, items, click) {
  const { studio } = canvas
  const [{ frame, file, view, page }] = items
  const nodes = items.map((item) => item.node)
  const keys = items.map((item) => item.key)
  const host = canvas.hostOf(frame.id)
  const names = count(items.length, studio.called(items[0]), 'things')
  let anims = []
  let spot = null
  let by = null
  const letGo = () => {
    anims.forEach((anim) => anim.cancel())
    anims = []
    host.removeAttribute('data-open')
    canvas.drawOver()
  }
  return canvas.drag(event, {
    click,
    cancel: letGo,
    begin: () => {
      host.setAttribute('data-open', '')
      anims = keys.map((key) => view.el(key).animate([{ translate: '0 0', opacity: 0.75 }, { translate: '0 0', opacity: 0.75 }], { duration: 1, fill: 'both' }))
    },
    move: ({ x, y, alt, free, event: now }) => {
      by = { x, y, alt, free }
      const at = `${x}px ${y}px`
      for (const anim of anims) anim.effect.setKeyframes([{ translate: at, opacity: 0.75 }, { translate: at, opacity: 0.75 }])
      spot = free ? null : placeAt(canvas, now, { page, nodes })
      studio.gesture = { carries: true, into: spot?.into, line: spot?.line }
    },
    drop: () => {
      letGo()
      const out = () => {
        const draft = studio.board.draft()
        const mine = by.alt ? copyOf(draft, file, keys) : keys
        const held = items.map((item, i) => ({ ...studio.hold(item), key: mine[i] }))
        for (const one of held) lift(draft, one)
        return stand(studio, draft, frame, mine, held.map(({ box }) => ({ x: box.x + by.x, y: box.y + by.y })), `Lift ${names} out of the flow`, held)
      }
      if (by.free) return by.alt ? studio.throughout(out) : out()
      if (!spot) return undefined
      if (spot.file !== file) return carry(canvas, items, spot, names, by.alt)
      if (!by.alt) return studio.act(`Move ${names}`, (draft) => moveIn(draft, items[0], keys, spot.parent, spot.index), { pick: () => keys.map((key) => ({ frame: spot.frame.id, key })) })
      const packed = pack(view, keys)
      return studio.act(`Copy ${names}`, (draft) => unpack(draft, file, spot.parent, spot.index, packed), { pick: (made) => made.map((key) => ({ frame: spot.frame.id, key })) })
    },
  })
}

// carry takes elements, or copies of them, to a page of another file: into its flow or, with boxes, to a place of it.
export const carry = (canvas, ...what) => comes(canvas, what[1].frame, () => takeOver(canvas, ...what))
function takeOver(canvas, items, { frame, parent, index, boxes }, names, copies = false) {
  const { studio } = canvas
  const title = `${copies ? 'Copy' : 'Move'} ${names} to ${frame.title || frame.id}`
  const [{ view, file }] = items
  const keys = items.map((item) => item.key)
  const packed = pack(view, keys)
  const draft = studio.board.draft()
  const page = draft.page(frame.file)
  const made = unpack(draft, frame.file, parent ?? page.body.key, index ?? Infinity, packed)
  if (!copies) removeAll(draft, file, keys)
  if (boxes) return stand(studio, draft, frame, made, boxes, title)
  return studio.commit(draft, title, { picks: made.map((key) => ({ frame: frame.id, key })) })
}

// placeAt is where in a page's flow a thing goes that is let go at the pointer: {frame, file, view, parent,
// index, flow, kids, fills, into, line}, with fills for a slot of a copy, where all goes in the flow. moved are the nodes that are
// being moved, of page.
export function placeAt(canvas, event, { page: from = null, nodes: moved = [] } = {}) {
  const hit = canvas.at(event)
  const { frame, view, p } = hit
  if (!frame || !view.page) return null
  const { page } = view
  const local = { x: p.x - frame.x, y: p.y - frame.y }
  const isMoved = (node) => page === from && moved.some((m) => inside(node, m))
  const key = hit.keys.find((k) => {
    const node = page.node(k)
    return node && !isMoved(node) && !isLocked(node) && takes(page.text, node)
  })
  const node = boxAt(canvas, view, (key && page.node(key)) || page.body, local)
  const slot = holderOf(node) && slotAt(view, holderOf(node), local)?.node
  return placeIn(canvas, frame, view, slot && !isMoved(slot) ? slot : node, local, isMoved)
}

// boxAt is the box that takes a thing at a point of it: near its edge, along the way its neighbours go, the place is beside it. A
// copy with slots is one box.
function boxAt(canvas, view, node, local) {
  const { page } = view
  if (node === page.root || node.tag === 'html') return page.body
  while (node !== page.body && node.parent && node.parent !== page.root && !isFilledIn(node)) {
    node = holderOf(node) ?? node
    const { along } = flowOf(view, node.parent.key)
    const box = view.box(node.key)
    const size = along === 'x' ? 'width' : 'height'
    const edge = Math.min(7 / canvas.stage.at.zoom, box[size] / 4)
    const at = local[along] - box[along]
    if (at > edge && at < box[size] - edge) break
    node = node.parent
  }
  return node
}

function placeIn(canvas, frame, view, node, local, isMoved = () => false) {
  const { page } = view
  const kids = elements(node).filter((kid) => !isMoved(kid) && view.style(kid.key)?.display !== 'none' && !isFree(view, kid.key) && view.box(kid.key))
  const fills = isFilledIn(node)
  const box = (fills && slotBox(view, node)) || (view.box(node.key) ?? { x: 0, y: 0, width: frame.width, height: frame.height })
  const flow = flowOf(view, node.key)
  const spot = spotIn(box, kids.map((kid) => view.box(kid.key)), flow.along, flow.back, local)
  const all = elements(node)
  const index = !kids.length ? all.length : spot.index < kids.length ? all.indexOf(kids[spot.index]) : all.indexOf(kids.at(-1)) + 1
  const on = (b) => b && { ...b, x: b.x + frame.x, y: b.y + frame.y }
  return { frame, file: frame.file, view, page, parent: node.key, index, flow, kids: kids.length, fills, into: on(box), line: on(spot.line), local }
}

// ---- picking by a drag

// marquee picks what a drag goes over: frames beside them, elements inside one. had are those picked before,
// which stay.
export function marquee(canvas, event, item, { had = [], click }) {
  const { studio } = canvas
  const frame = item && studio.board.frame(item.frame)
  canvas.drag(event, {
    click,
    move: ({ start, to }) => {
      const box = rectOf(start, to)
      const found = frame ? elementsIn(canvas, frame, box) : studio.placed.filter((f) => touch(f, box)).map((f) => ({ frame: f.id, key: null }))
      const now = [...had.filter((p) => !!p.key === !!frame && !found.some((f) => f.frame === p.frame && f.key === p.key)), ...found]
      studio.pick(now)
      studio.gesture = { box: { ...box, kind: 'pick' }, carries: true }
    },
  })
}

// elementsIn are the elements of a frame that a box on the board goes over, but for those that are locked. What
// holds the whole box is the ground it is drawn on: there, those inside it count.
function elementsIn(canvas, frame, box) {
  const view = canvas.viewOf(frame.id)
  if (!view.page) return []
  const local = { ...box, x: box.x - frame.x, y: box.y - frame.y }
  const found = []
  const look = (node) => {
    for (const kid of elements(node).filter((one) => !isLocked(one))) {
      const b = view.box(kid.key)
      if (!b || holds(b, { x: local.x, y: local.y }) && holds(b, { x: local.x + local.width, y: local.y + local.height })) {
        if (kid.tag !== 'svg' && !isText(view.page.text, kid)) look(kid)
      } else if (b.width && b.height && touch(b, local)) found.push({ frame: frame.id, key: kid.key })
    }
  }
  look(view.page.body)
  return found
}

// ---- drawing something new

const NEW = {
  box: { title: 'box', html: (size) => `<div style="${size}background: ${LIFT}"></div>`, width: 100, height: 100 },
  ellipse: { title: 'ellipse', html: (size) => `<div style="${size}border-radius: 50%; background: ${LIFT}"></div>`, width: 100, height: 100 },
  text: { title: 'text', html: (size) => `<p style="${size}margin: 0">Text</p>` },
}
export const FRAME = { width: 390, height: 844 }

export function draw(canvas, event, tool) {
  const { studio } = canvas
  const hit = canvas.at(event)
  const stands = /^(frame|section)$/.test(tool) // beside the pages, not on one
  const near = stands ? [...studio.placed, ...studio.areas] : hit.frame ? [hit.frame, ...rulesOf(studio, hit.frame)] : []
  const loose = tool === 'box' ? looseAt(canvas, hit) : []
  let box = null
  const at = { x: Math.round(hit.p.x), y: Math.round(hit.p.y) }
  if (!stands && !hit.frame) {
    studio.bridge.ui.toast({ title: 'Draw it in a frame', description: 'A new frame comes with F.' })
    return undefined
  }
  const end = (size) => {
    studio.tool = 'move'
    if (tool === 'section') return putSection(studio, size)
    return tool === 'frame' ? newFrame(studio, size) : newElement(canvas, hit, tool, size)
  }
  return canvas.drag(event, {
    cursor: 'crosshair',
    move: (by) => {
      const got = snapped(canvas, { ...at, width: 0, height: 0 }, `${by.y < 0 ? 'n' : 's'}${by.x < 0 ? 'w' : 'e'}`, by, { ...by, shift: false }, near)
      box = got.box
      if (by.shift) box = { ...box, width: Math.max(box.width, box.height), height: Math.max(box.width, box.height) }
      const n = loose.filter((one) => within(box, one.box)).length
      studio.gesture = { box, lines: got.lines, words: `${box.width} × ${box.height}${n ? ` around ${count(n, 'one thing', 'things')}` : ''}`, carries: true }
    },
    drop: () => {
      const keys = loose.filter((one) => within(box, one.box)).map(({ key }) => key)
      if (!keys.length) return end(box)
      studio.tool = 'move'
      return around(canvas, hit, keys, box)
    },
    click: () => studio.attempt(() => end(stands ? { ...at, ...(tool === 'frame' ? FRAME : AREA) } : { ...at, width: null, height: null })),
  })
}

const within = (outer, inner) => holds(outer, inner) && holds(outer, { x: inner.x + inner.width, y: inner.y + inner.height })

// looseAt are the free things that stand in the box in which a new one is drawn, {key, box}, box on the board: the new one takes
// in those that it is pulled around.
function looseAt(canvas, hit) {
  const spot = hit.view?.page && placeAt(canvas, { clientX: 0, clientY: 0, ...eventAt(canvas, hit.p) })
  if (!spot || spot.flow.kind !== 'block') return []
  const { view, page, frame } = spot
  return elements(page.node(spot.parent))
    .filter((node) => isFree(view, node.key) && !isLocked(node) && view.box(node.key))
    .map(({ key }) => ({ key, box: { ...view.box(key), x: view.box(key).x + frame.x, y: view.box(key).y + frame.y } }))
}
const around = (canvas, { frame, view }, keys, box) =>
  comes(canvas, frame, () => drawnAround(canvas.studio, { frame, view }, keys, { ...box, x: box.x - frame.x, y: box.y - frame.y }, { background: LIFT }, `Draw a box around ${count(keys.length, canvas.studio.called({ page: view.page, node: view.page.node(keys[0]) }), 'things')}`))

// newFrame puts an empty frame on the board.
export function newFrame(studio, { x, y, width, height, title }) {
  const name = title ?? `Frame ${studio.board.frames.length + 1}`
  return studio.act(`New frame ${name}`, (draft) => addFrame(draft, { title: name, x, y, width, height }), { pick: (id) => [{ frame: id }] })
}

function newElement(canvas, hit, tool, box) {
  const { studio } = canvas
  const kind = NEW[tool]
  const width = box.width ?? kind.width
  const height = box.height ?? kind.height
  const size = `${width ? `width: ${width}px; ` : ''}${height && tool !== 'text' ? `height: ${height}px; ` : ''}`
  put(canvas, hit, { html: kind.html(size) }, { x: box.x, y: box.y }, `Draw a ${kind.title}`)
  if (tool === 'text' && studio.one) canvas.words(studio.one, null, { all: true })
}

// What is new on a page is a thing {title, html, fill, dress, fits, unpack}: fill is its HTML in an empty box
// it is let go in, dress(draft, file) sees to what the page needs for it, fits(file) says that it can stand
// there, and unpack writes one that is more than its HTML. That says its addresses as a page of the board does.
const onPage = (html, file) => (isShared(file) ? inHtml(html, leads('frames/any.html', file)) : html)
export const write = (draft, file, parent, index, thing) => {
  thing.dress?.(draft, file)
  return thing.unpack ? thing.unpack(draft, file, parent, index) : insertHtml(draft, file, parent, index, onPage(thing.html, file))
}

// comes has something new come to a frame: what is new is on its page at every size, and what is said of it first holds there,
// too, until another thing is picked.
function comes({ studio }, frame, work) {
  const done = studio.throughout(work)
  if (studio.reachOf(frame.id)) studio.setWide(frame.id, true)
  return done
}

// put adds a thing at a place of the board: in the flow of a container that lays out what it holds, and just
// where it is put in any other.
export const put = (canvas, hit, ...what) => comes(canvas, hit.frame, () => putDown(canvas, hit, ...what))
function putDown(canvas, hit, thing, at, title) {
  const { studio } = canvas
  const { frame } = hit
  const spot = placeAt(canvas, { clientX: 0, clientY: 0, ...eventAt(canvas, hit.p) })
  if (!spot) return undefined
  const draft = studio.board.draft()
  const isLoose = spot.flow.kind === 'block' && !spot.fills
  const made = write(draft, frame.file, spot.parent, isLoose ? Infinity : spot.index, thing)
  if (!isLoose) return studio.commit(draft, title, { picks: made.map((key) => ({ frame: frame.id, key })) })
  studio.show(draft)
  const drawn = canvas.viewOf(frame.id)
  // What had a size where it was copied keeps it.
  const held = made.flatMap((key, i) => (thing.sizes?.[i] ? [{ ...hold(drawn, key), box: thing.sizes[i] }] : []))
  for (const key of made) setStyle(draft, drawn, key, { position: 'absolute', left: '0', top: '0' }, 'element')
  return stand(studio, draft, frame, made, made.map(() => ({ x: at.x - frame.x, y: at.y - frame.y })), title, held)
}

const eventAt = (canvas, p) => {
  const box = canvas.el.getBoundingClientRect()
  const spot = canvas.stage.view(p.x, p.y)
  return { clientX: box.left + spot.x, clientY: box.top + spot.y }
}

// bring has a thing from a pane follow the pointer to a page. A line says where in the flow it goes; with Ctrl
// or Cmd, and in a box with nothing in its flow, it stands where it is let go. One that has to be fetched first (late)
// goes there by itself.
export function bring(canvas, event, thing, click) {
  const { studio } = canvas
  canvas.pressed = { tile: true }
  let spot = null
  let end = null
  let last = null
  canvas.drag(event, {
    click,
    pans: false,
    cursor: 'grabbing',
    move: ({ to, free, event: now }) => {
      last = now
      const found = canvas.covers(now) ? placeAt(canvas, now) : null
      spot = found && (thing.fits?.(found.file) ?? true) ? found : null
      end = { to, loose: !!spot && (free || (isOpen(spot) && !filled(spot, thing))) }
      const beside = canvas.covers(now) && !found
      end.alone = beside && !!thing.alone
      const words = found && !spot ? 'It cannot stand in itself' : end.alone ? 'A frame of its own' : beside ? 'Let it go on a frame' : thing.title
      studio.gesture = { carries: true, into: spot?.into, line: end.loose ? null : spot?.line, tag: { at: to, words, off: !spot && !end.alone } }
    },
    drop: () => {
      if (thing.late) return spot || end?.alone ? thing.late(last) : undefined
      if (spot) return letGo(canvas, spot, end, thing, `Add ${thing.title.toLowerCase()}`)
      return end?.alone ? thing.alone(end.to) : undefined
    },
  })
}

// isOpen says that nothing lays out what a box holds: a thing stands there where it is put. A slot does, as its component has it.
const isOpen = (spot) => spot.flow.kind === 'block' && !spot.kids && !spot.fills

// filled says that a thing takes the whole of the box it is let go in: a picture, in an empty one.
const filled = (spot, thing) => !!thing.fill && isOpen(spot) && spot.parent !== spot.page.body.key

// letGo puts a thing where one was let go: at a spot in the flow, filling an empty box, or loose, at the very
// place.
export function letGo(canvas, spot, { to, loose }, thing, title) {
  if (loose === undefined) loose = isOpen(spot) && !filled(spot, thing)
  if (!loose && filled(spot, thing)) return addAt(canvas.studio, spot, { ...thing, html: thing.fill }, title)
  if (loose) return put(canvas, { frame: spot.frame, p: to }, thing, { x: Math.round(to.x), y: Math.round(to.y) }, title)
  return addAt(canvas.studio, spot, thing, title)
}

// addAt adds a thing at a place in the flow of a page.
export const addAt = (studio, { frame, file, parent, index }, thing, title) =>
  comes({ studio }, frame, () => studio.act(title, (draft) => write(draft, file, parent, index, thing), { pick: (made) => made.map((key) => ({ frame: frame.id, key })) }))

// ---- links and notes

export function link(canvas, event, item) {
  if (event.button !== 0) return
  event.stopPropagation()
  canvas.pressed = { link: true }
  const { studio } = canvas
  const box = canvas.boxOf({ frame: item.frame.id, key: item.key })
  const from = { x: box.x + box.width, y: box.y + box.height / 2 }
  let over = null
  canvas.drag(event, {
    move: ({ to }) => {
      const frame = canvas.frameAt(to)
      over = frame && frame.file !== item.file ? frame : null
      studio.gesture = { from: { a: from, b: to }, into: over, carries: true }
    },
    drop: () => over && studio.act(`Link ${studio.called(item)} to ${over.title || over.id}`, (draft) => linkTo(draft, item.view, item.key, addressOf(item.file, over.file))),
  })
}

export function pinNote(canvas, event) {
  const { p, frame, view, keys } = canvas.at(event)
  canvas.drag(event, {
    click: () => {
      if (!frame) return canvas.studio.bridge.ui.toast({ title: 'Pin a note on a frame', description: 'Click a spot in one of the frames.' })
      canvas.studio.tool = 'move'
      const spot = { frame, x: Math.round(p.x - frame.x), y: Math.round(p.y - frame.y), item: canvas.item({ frame, view, keys }) }
      // The browser closes what floats when a press ends outside it: the note opens after that.
      return setTimeout(() => canvas.onpin?.(spot))
    },
  })
}
