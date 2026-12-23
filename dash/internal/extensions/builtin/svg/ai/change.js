// change.js: what an AI says is to become of a drawing's elements, done on a Draft: how they look, what they say, what is
// put in or taken out, where they lie, and what is made of several. It calls them by selectors, which its bench (desk.js)
// finds.
import { setTitle } from '../doc/check.js'
import { isPaint, paint, PAINTS } from '../doc/colors.js'
import { add, align, asPath, boxOfAll, breakUp, combine, detach, duplicate, flip, group, middleOf, move, moveInto, remove, reorder, resize, spread, turn, ungroup } from '../doc/edit.js'
import { isLock, loose, unlock } from '../doc/lock.js'
import { isGroup, isShape, kindOf, viewOf } from '../doc/measure.js'
import { rename } from '../doc/names.js'
import { dress, isProperty } from '../doc/style.js'
import { escaped, isElement } from '../doc/xml.js'

const WORDY = /^(text|tspan|textPath|title|desc|style)$/
const HOLDING = /^(svg|g|a|switch|defs|symbol|clipPath|mask|pattern|marker|linearGradient|radialGradient|filter|text)$/
const FOR_ANY = /^\s*<(animate\w*|set|title|desc)\b/ // what also a shape can hold
const kidsOf = (node) => node.kids.filter(isElement)
// What says where a shape is and how large, on each kind of element: on another it does nothing.
const NUMBERS = { rect: 'x y width height rx ry', circle: 'cx cy r', ellipse: 'cx cy rx ry', line: 'x1 y1 x2 y2', path: 'd', polygon: 'points', polyline: 'points', g: '' }
const ANY = new Set(Object.values(NUMBERS).join(' ').split(' ').filter(Boolean))

// change makes one of the changes that an AI lists, {element, set, words, name, svg, add, where, remove}, and answers the
// keys of what it touched. Without an element it is of the drawing itself.
export function change(bench, draft, { element, set, words, name, svg, add: markup, where = 'inside', remove: gone }) {
  const { drawing } = draft
  const { root } = drawing
  const keys = element === undefined ? [root.key] : bench.keys(drawing, element)
  const only = () => (element === undefined ? root.key : bench.key(drawing, element))
  if (![set, words, name, svg, markup].some((said) => said !== undefined) && !gone) throw new Error('Say what to change: set, words, name, svg, add or remove.')
  // Beside what is locked something may go.
  if (markup === undefined || set || words !== undefined || name !== undefined || !/^(before|after)$/.test(where)) bench.mind(drawing, keys, { whole: gone || svg !== undefined })
  if ((gone || svg !== undefined) && keys.includes(root.key)) throw new Error(`Say which element ${gone ? 'to remove' : 'svg takes the place of'}. The whole drawing is written anew by draw with replace, and deleted by remove.`)
  if (gone) {
    remove(draft, keys)
    return []
  }
  if (svg !== undefined) {
    const node = draft.get(only())
    const [into, index] = [node.parent.key, kidsOf(node.parent).indexOf(node)]
    remove(draft, [node.key])
    return add(draft, loose(svg), { into, index })
  }
  const touched = markup === undefined ? keys : put(draft, only(), where, loose(markup))
  if (set) draft.do((change) => draft.nodes(keys).forEach((node) => Object.entries(set).forEach(([one, value]) => give(change, node, one, value))))
  if (words !== undefined) for (const key of keys) say(draft, key, words)
  if (set?.id) rename(draft, only(), String(set.id))
  if (name !== undefined) rename(draft, only(), name)
  return touched
}

// paintIn is what somebody says as a colour, once it is one: a word that is none leaves a drawing black.
export function paintIn(said) {
  if (isPaint(said)) return said
  throw new Error(`“${said}” is no colour. Say one as CSS does, such as #1f7a5c, seagreen, currentColor or var(--accent).`)
}

// give sets one thing of an element: a property, wherever that is said now, or an attribute. null takes it away.
function give(change, node, name, value) {
  if (name === 'id') return // rename has all that names it follow
  if (isLock(name)) throw new Error('Only the user locks and unlocks an element.')
  const to = value === null ? null : String(value)
  const own = NUMBERS[kindOf(node)]
  if (to !== null && own !== undefined && ANY.has(name) && !own.split(' ').includes(name)) {
    throw new Error(`${name} does nothing on <${node.name}>${own ? `, whose own ${own.includes(' ') ? 'are' : 'is'} ${own.replace(/ /g, ', ')}` : ''}. arrange moves, sizes and turns it.`)
  }
  if (to !== null && PAINTS.includes(name)) paint(change, node, name, paintIn(to))
  else if (isProperty(name)) dress(change, node, name, to)
  else change.set(node, name, to)
}

function say(draft, key, words) {
  const node = draft.get(key)
  if (node === draft.drawing.root) setTitle(draft, words)
  else if (WORDY.test(kindOf(node))) draft.do((change) => change.words(node, escaped(words)))
  else throw new Error(`<${node.name}> says no words: a text, a tspan, a title, a desc and a style do.`)
}

// put adds elements inside one, at its end (over the others there) or at its start, or beside it.
function put(draft, key, where, markup) {
  const node = draft.get(key)
  const beside = where === 'before' || where === 'after'
  if (beside && !node.parent?.key) throw new Error('Nothing goes beside the drawing itself: where "inside" or "first".')
  if (!beside && !HOLDING.test(kindOf(node)) && !FOR_ANY.test(markup)) throw new Error(`Nothing goes into <${node.name}>: where "before" (under it) or "after" (over it).`)
  const into = beside ? node.parent : node
  const index = beside ? kidsOf(into).indexOf(node) + (where === 'after' ? 1 : 0) : where === 'first' ? 0 : Infinity
  const made = add(draft, markup, { into: into.key, index })
  if (!made.length) throw new Error('There is no element in what is to be added.')
  return made
}

// ---- where they lie

const ACROSS = /^(left|center|right)$/

// arrange does all that is said of where elements lie, in the order that the tool's description says, and answers their
// keys.
export function arrange(bench, draft, { elements, copy, group: grouped, ungroup: apart, into, to, move: by, scale, rotate, about, flip: over, align: sides = [], with: beside, spread: room, order, keep_lines: lines = false }) {
  let keys = [...new Set(elements.flatMap((selector) => bench.keys(draft.drawing, selector)))]
  if (keys.includes(draft.drawing.root.key)) throw new Error('Say what in the drawing: resize is for its page.')
  const nodes = () => draft.nodes(keys)
  const box = () => {
    const found = boxOfAll(draft.drawing, nodes())
    if (!found) throw new Error('Nothing of it is drawn, so it lies nowhere.')
    return found
  }
  if (copy) {
    keys = copies(draft, keys, copy)
    unlock(draft, keys)
  } else bench.mind(draft.drawing, keys, { whole: true })
  if (grouped) {
    keys = [group(draft, keys)]
    if (typeof grouped === 'string') rename(draft, keys[0], grouped)
  }
  if (apart) {
    const [was, are] = [draft.drawing.text, (test) => keys.filter((key) => test(draft.get(key)))]
    const copies = are((node) => kindOf(node) === 'use')
    keys = [...ungroup(draft, are(isGroup)), ...detach(draft, copies)]
    if (draft.drawing.text === was) throw new Error('There is nothing to ungroup: none of them is a group or a copy (<use>), or it is a group that has to stay, as it is animated or what it holds would look otherwise without it.')
  }
  if (into) {
    const home = bench.key(draft.drawing, into)
    bench.mind(draft.drawing, [home])
    moveInto(draft, keys, home)
  }
  if (to) resize(draft, keys, box(), placed(box(), to))
  if (by) move(draft, keys, ...by)
  if (scale) resize(draft, keys, box(), grownTo(box(), scale, about), { whole: true, strokes: !lines })
  if (rotate) turn(draft, keys, rotate, about ?? null)
  if (over) flip(draft, keys, over)
  if (sides.length) {
    const alone = beside === 'drawing' || nodes().length === 1
    for (const side of [sides].flat()) (alone ? alignAll : align)(draft, keys, side)
  }
  if (room) {
    if (nodes().length < 3) throw new Error('spread is for three elements or more.')
    spread(draft, keys, room)
  }
  if (order) reorder(draft, keys, order)
  return keys
}

// placed is a box where to says it goes; what that leaves out stays, and one side alone takes the other along.
function placed(box, { x = box.x, y = box.y, width, height }) {
  const by = { x: width === undefined ? undefined : width / box.width, y: height === undefined ? undefined : height / box.height }
  const [sx, sy] = [by.x ?? by.y ?? 1, by.y ?? by.x ?? 1]
  return { x, y, width: box.width * sx, height: box.height * sy }
}

function grownTo(box, by, [x, y] = middleOf(box)) {
  return { x: x + (box.x - x) * by, y: y + (box.y - y) * by, width: box.width * by, height: box.height * by }
}

// alignAll brings elements to a side or the middle of the drawing's page, as one: how they lie to each other stays.
function alignAll(draft, keys, side) {
  const [page, box] = [viewOf(draft.drawing), boxOfAll(draft.drawing, draft.nodes(keys))]
  if (!box) return
  const [at, long] = ACROSS.test(side) ? ['x', 'width'] : ['y', 'height']
  const share = { left: 0, top: 0, center: 0.5, middle: 0.5, right: 1, bottom: 1 }[side]
  const by = page[at] - box[at] + (page[long] - box[long]) * share
  move(draft, keys, at === 'x' ? by : 0, at === 'x' ? 0 : by)
}

// copies puts copies of elements over them, one over the other, each a step further than the one before: moved, turned
// about a point (the middle of the drawing, unless one is said) and scaled. mirror makes one on the other side of that
// point. It answers the copies.
function copies(draft, keys, { times = 1, move: by = [0, 0], rotate = 0, scale = 1, about, mirror }) {
  const point = about ?? middleOf(viewOf(draft.drawing))
  const out = []
  let made = null
  for (let i = 1; i <= times; i++) {
    made = duplicate(draft, keys, by.map((one) => one * i), made)
    if (scale !== 1) {
      const box = boxOfAll(draft.drawing, draft.nodes(made))
      if (box) resize(draft, made, box, grownTo(box, scale ** i, about), { whole: true })
    }
    if (mirror) {
      const { x, y, width, height } = boxOfAll(draft.drawing, draft.nodes(made))
      flip(draft, made, mirror)
      move(draft, made, ...(mirror === 'x' ? [2 * (point[0] - x) - width, 0] : [0, 2 * (point[1] - y) - height]))
    }
    if (rotate) turn(draft, made, rotate * i, point)
    out.push(...made)
  }
  return out
}

// ---- what is made of several shapes

const WAYS = { join: 'union', cut: 'subtract', overlap: 'intersect', exclude: 'exclude' }

// shape makes one shape of several, or takes one apart, and answers the keys of what there is then.
export function shape(bench, draft, { elements, how }) {
  const keys = [...new Set(elements.flatMap((selector) => bench.keys(draft.drawing, selector)))]
  bench.mind(draft.drawing, keys, { whole: true })
  // To take apart, or to make paths of, a group is its shapes. In what is joined or cut it counts as one.
  const shapes = keys.flatMap((key) => within(draft.get(key))).filter((node, i, all) => all.indexOf(node) === i).map((node) => node.key)
  if (!shapes.length) throw new Error('There is no shape among them.')
  if (how === 'path') {
    for (const key of shapes) asPath(draft, key)
    return shapes
  }
  if (how === 'split') {
    for (const key of shapes) asPath(draft, key)
    const made = shapes.flatMap((key) => breakUp(draft, key))
    if (made.length === shapes.length) throw new Error('It is of one piece already.')
    return made
  }
  if (shapes.length < 2) throw new Error(`${how} takes two shapes or more.`)
  const key = combine(draft, keys, WAYS[how])
  return key ? [key] : []
}
const within = (node) => (isShape(node) ? [node] : isGroup(node) ? kidsOf(node).flatMap(within) : [])
