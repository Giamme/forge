// wrap.js: a new box around elements that stand side by side on a page, for none of them to move by it: how it
// stands where they stood, and how it lays them out. A drawn frame (view/frame.js) says how that is now.
import { flowOf, holderOf, isFree, isTag } from './box.js'
import { ownOf } from './lean.js'
import { rulesOf, said } from './style.js'

const SIDES = { x: { size: 'width', near: 'left', far: 'right', gap: 'column-gap' }, y: { size: 'height', near: 'top', far: 'bottom', gap: 'row-gap' } }
const ACROSS = { x: 'y', y: 'x' }

export const px = (n) => `${Math.round(n * 100) / 100}px`
const sum = (list) => list.reduce((a, b) => a + b, 0)
const near = (a, b, by) => Math.abs(a - b) <= by
// num reads a length of what a browser says of a style, by its name in a stylesheet.
const num = (style, name) => parseFloat(style[name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase())]) || 0
// other is a value that says something; null for one that holds without a word.
const other = (value) => (/^(normal|stretch|legacy|auto|none)?$/.test(value ?? '') ? null : value)
const words = (style) => Object.fromEntries(Object.entries(style).filter(([, to]) => to))

// These hold words, and no box of a page: one in them is a span.
const WORDS = /^(p|h[1-6]|b|strong|em|i|small|span|button|label|summary|legend|dt|pre|q|cite|code|time|mark)$/
export const tagIn = (parent) => (WORDS.test(parent.tag) ? 'span' : 'div')
// What some things are made of stands in them and in nothing else.
const PARTS = [
  [/^(tr|td|th|thead|tbody|tfoot|caption|colgroup|col)$/, 'Rows and cells stand in a table only: pick the table'],
  [/^(option|optgroup)$/, 'Choices stand in their field only: pick the field'],
  [/^legend$/, 'The name of a group of fields stands on its edge only: pick the group'],
  [/^summary$/, 'What opens a box stands in it only: pick the box'],
]
// heldIn says why an element cannot leave what it is a part of, null for one that is no such part.
export const heldIn = (node) => PARTS.find(([tags]) => tags.test(node.tag))?.[1] ?? null

// ---- boxes in a line

// gapsOf are the distances between boxes along an axis, from the first of them on.
function gapsOf(boxes, axis) {
  const line = boxes.toSorted((a, b) => a[axis] - b[axis])
  return line.slice(1).map((box, i) => box[axis] - line[i][axis] - line[i][SIDES[axis].size])
}

// strung says how boxes stand in a line: along which axis, how far apart, and which part of them is level across
// it, as align-items has it: null when a box that lays them out has them so by itself, and loose when none is. axis
// has them stand along that one; along is for one box alone.
export function strung(boxes, { axis: given = null, along = null, loose = 'center' } = {}) {
  const reach = (axis) => Math.max(...boxes.map((box) => box[axis] + box[SIDES[axis].size])) - Math.min(...boxes.map((box) => box[axis]))
  const [x, y] = ['x', 'y'].map((axis) => gapsOf(boxes, axis).every((gap) => gap > -1))
  const axis = given ?? (boxes.length === 1 && along ? along : x === y ? (reach('x') >= reach('y') ? 'x' : 'y') : x ? 'x' : 'y')
  const to = ACROSS[axis]
  const at = (box, part) => box[to] + box[SIDES[to].size] * part
  const off = (part) => Math.max(...boxes.map((box) => Math.abs(at(box, part) - at(boxes[0], part))))
  const [start, middle, end] = [off(0), off(0.5), off(1)]
  // Which part of them is level the most, the middle before the others.
  const least = Math.min(start, middle, end)
  const align = start <= 1 && end <= 1 ? null : least > 1 ? loose : least === middle ? 'center' : least === start ? 'flex-start' : 'flex-end'
  const gaps = gapsOf(boxes, axis)
  return { axis, gap: Math.max(0, Math.round(sum(gaps) / (gaps.length || 1))), align }
}

// rowOf is the style of a box that lays out what is strung so.
export const rowOf = ({ axis, gap, align }, display = 'flex') => words({ display, 'flex-direction': axis === 'y' && 'column', gap: gap > 0 && px(gap), 'align-items': align })

// ---- a box in a flow

// around says what a new box around elements of a flow says for them to stand where they do: {tag, style, kids}.
// style is the box's own, {name: value}; kids are what the elements say otherwise from then on, key -> {name: value}.
// row has the box lay them out in a line, by which a grid it was in lets go of them; apart says that others stand
// between them, which the box does not take in.
export function around(view, keys, { row = false, apart = false } = {}) {
  const things = keys.map((key) => ({ key, style: view.style(key), rules: rulesOf(view, key), box: ownOf(view, key) }))
  const { parent } = view.page.node(keys[0])
  const holder = holderOf(view, keys[0])
  const flow = flowOf(view, holder)
  const inline = flow.kind === 'block' && things.every(({ style }) => /^inline/.test(style.display))
  const beside = (node) => (node.type === 'text' ? /\S/.test(view.page.text.slice(node.start, node.end)) : node.type === 'element' && !keys.includes(node.key) && !!view.box(node.key) && !isFree(view, node.key))
  const own = { style: view.style(holder), rules: holder ? rulesOf(view, holder) : [] }
  const of = { things, own, flow, inline, whole: !parent.children.some(beside), row, apart }
  const { stands = {}, lays = {}, kids = new Map() } = (flow.kind === 'flex' ? inFlex : flow.kind === 'grid' ? inGrid : inWords)(of)
  return { tag: inline ? 'span' : tagIn(parent), style: words({ ...stands, ...lays }), kids }
}

const isAuto = ({ rules }, side) => said(rules, `margin-${side}`)?.value === 'auto'

// gapWords says a gap in the words of the box it comes from, such as a token, where it comes to the same.
function gapWords({ style, rules }, axis, gap) {
  const name = SIDES[axis].gap
  if (gap < 0.5) return null
  return (near(num(style, name), gap, 0.6) && said(rules, name)?.value) || px(gap)
}

// inWords is a box among blocks and words, which only has them stand together, or in a line of its own: what was
// between them is its gap then, and what was around them is around the box.
function inWords({ things, flow, inline, whole, row }) {
  if (!row) return {}
  const line = strung(things.map(({ box }) => box), { along: flow.along, loose: inline ? 'baseline' : 'center' })
  const sides = [`margin-${SIDES[line.axis].near}`, `margin-${SIDES[line.axis].far}`]
  const far = (thing, side) => num(thing.style, side) > 0 && !isAuto(thing, side.slice(7)) && px(num(thing.style, side))
  const among = inline && !whole
  const [level, ...others] = new Set(things.map(({ style }) => style.verticalAlign))
  const says = (thing) => ({
    ...(sides.some((side) => num(thing.style, side)) && Object.fromEntries(sides.map((side) => [side, '0']))),
    ...(among && isTag(thing) && { 'line-height': 'normal' }),
  })
  return {
    stands: { [sides[0]]: far(things[0], sides[0]), [sides[1]]: far(things.at(-1), sides[1]), 'vertical-align': among && !others.length && level !== 'baseline' && level },
    lays: rowOf(line, among ? 'inline-flex' : 'flex'),
    kids: new Map(things.map((thing) => [thing.key, says(thing)]).filter(([, values]) => Object.keys(values).length)),
  }
}

// asked is the room an element asks for in a row before the row is shared out, with its margins; NaN for as much as
// what it holds.
function asked(thing, axis) {
  const { style, box } = thing
  const { size, near: from, far: to } = SIDES[axis]
  const both = (length) => length(from) + length(to)
  const margins = both((side) => (isAuto(thing, side) ? 0 : num(style, `margin-${side}`)))
  const edge = both((side) => num(style, `padding-${side}`) + num(style, `border-${side}-width`))
  if (/^(0%|[\d.]+px)$/.test(style.flexBasis)) return margins + (style.boxSizing === 'border-box' ? Math.max(num(style, 'flex-basis'), edge) : num(style, 'flex-basis') + edge)
  return num(style, 'flex-grow') ? NaN : margins + box[size]
}

function inFlex({ things, own, flow: { along: axis, back }, whole, row, apart }) {
  const { size, near: from, far: to, gap: between } = SIDES[axis]
  const line = back ? things.toReversed() : things
  const [first, last] = [line[0], line.at(-1)]
  const gaps = line.slice(1).map((thing, i) => thing.box[axis] - num(thing.style, `margin-${from}`) - line[i].box[axis] - line[i].box[size] - num(line[i].style, `margin-${to}`))
  const lines = own.style.flexWrap !== 'nowrap' && gaps.some((gap) => gap < -1)
  const gap = apart || lines || !gaps.length ? num(own.style, between) : sum(gaps) / gaps.length
  // Some stand where the row or a margin pushes them: the box takes the same room and does the same.
  const pushed = line.some((thing, i) => (i > 0 && isAuto(thing, from)) || (i < line.length - 1 && isAuto(thing, to)))
  const spread = line.length > 1 && whole && (lines || /^space/.test(own.style.justifyContent))

  // It asks for the room they asked for, and grows and shrinks as they did.
  const grow = sum(things.map(({ style }) => num(style, 'flex-grow')))
  const shrink = things.every(({ style }) => style.flexShrink === '0') ? 0 : 1
  const basis = sum(things.map((thing) => asked(thing, axis))) + gap * (things.length - 1)
  const shares = grow > 0 || things.some(({ style }) => /px$/.test(style.flexBasis))
  const flex = pushed || spread ? '1 1 auto' : lines ? '1 1 100%' : shares ? `${grow} ${shrink} ${Number.isNaN(basis) ? 'auto' : px(basis)}` : !shrink && 'none'
  const stands = {
    flex: flex && flex.replace(/^([\d.]+) 1 0px$/, '$1'),
    [`min-${size}`]: things.every(({ style }) => (axis === 'x' ? style.minWidth : style.minHeight) === '0px') && '0',
    'align-self': things.length === 1 ? other(first.style.alignSelf) : things.some(({ style }) => other(style.alignSelf)) && 'stretch',
    [`margin-${from}`]: isAuto(first, from) && 'auto',
    [`margin-${to}`]: isAuto(last, to) && 'auto',
  }
  if (things.length === 1) {
    for (const side of [SIDES[ACROSS[axis]].near, SIDES[ACROSS[axis]].far]) if (isAuto(first, side)) stands[`margin-${side}`] = 'auto'
    return alone(first, stands, row && axis)
  }
  const { flexDirection, flexWrap, alignItems, justifyContent } = own.style
  const lays = {
    display: 'flex',
    'flex-direction': flexDirection !== 'row' && flexDirection,
    'flex-wrap': lines && flexWrap,
    gap: (lines && said(own.rules, 'gap')?.value) || gapWords(own, axis, gap),
    'align-items': other(alignItems),
    'justify-content': spread && !/^(flex-)?start$/.test(justifyContent) && other(justifyContent),
  }
  return { stands, lays }
}

// alone has a box take the place of the one element in it, which fills the box; row, the axis of a line it lays it
// out in.
function alone({ key, rules }, stands, row = null) {
  const lays = row ? rowOf({ axis: row, gap: 0, align: null }) : { display: 'grid' }
  // A share of the room is the box's from now on.
  const share = said(rules, 'width')?.value
  if (!/%$/.test(share ?? '')) return { stands, lays }
  return { stands: { ...stands, width: share }, lays, kids: new Map(share === '100%' ? [] : [[key, { width: '100%' }]]) }
}

// handed is what a box hands to the one element in it when it goes: how it stood among its neighbours, where the
// element does not say so itself. Each is a list of rules (style.js).
export function handed(box, own) {
  const values = {}
  for (const name of ['flex', 'align-self', 'justify-self', 'grid-column', 'grid-row', 'width', 'margin-left', 'margin-right', 'margin-top', 'margin-bottom']) {
    const to = said(box, name)?.value
    if (!to || (/^margin/.test(name) && to !== 'auto') || (name === 'width' && !/%$/.test(to))) continue
    const now = said(own, name)?.value
    if (now && other(now) && !(name === 'width' && now === '100%')) continue
    // What a rule of its own says holds again without the word over it.
    values[name] = said(own.filter((entry) => !entry.inline), name)?.value === to ? null : to
  }
  return values
}

// placed is where a cell says it stands, as grid-column or grid-row has it; null when it stands where the next one
// does.
const placed = (start, end) => (other(end) ? `${start || 'auto'} / ${end}` : other(start))
// spans is how many columns a cell takes.
function spans({ gridColumnStart: start = '', gridColumnEnd: end = '' }) {
  const said = /^span (\d+)$/.exec(start) ?? /^span (\d+)$/.exec(end)
  return said ? Number(said[1]) : Math.max(1, Number(end) - Number(start) || 1)
}

function inGrid({ things, own, row }) {
  const [first] = things
  const one = things.length === 1
  const isSet = (style) => /^\d/.test(style.gridColumnStart ?? '')
  const kids = new Map()
  for (const { key, style } of things) {
    // Its place is the box's, or counted in the box.
    const column = (one ? placed(style.gridColumnStart, style.gridColumnEnd) : isSet(style)) && (!one && spans(style) > 1 ? `span ${spans(style)}` : 'auto')
    const values = words({ 'grid-column': column, 'grid-row': placed(style.gridRowStart, style.gridRowEnd) && 'auto' })
    if (Object.keys(values).length) kids.set(key, values)
  }
  if (one) {
    const { style } = first
    const said = alone(first, { 'grid-column': placed(style.gridColumnStart, style.gridColumnEnd), 'grid-row': placed(style.gridRowStart, style.gridRowEnd), 'align-self': other(style.alignSelf), 'justify-self': other(style.justifySelf) }, row && 'x')
    for (const [key, values] of said.kids ?? []) kids.set(key, { ...kids.get(key), ...values })
    return { ...said, kids }
  }
  // Each stays in the column it stood in: the box takes the columns, and the rows, of the grid it is in.
  const rows = 1 + things.slice(1).filter(({ box }, i) => box.x <= things[i].box.x).length
  const columns = own.style.gridTemplateColumns.split(' ').filter((track) => /^[\d.]+px$/.test(track)).length
  const taken = `span ${sum(things.map(({ style }) => spans(style)))}`
  const across = rows === 1 ? (isSet(first.style) ? `${first.style.gridColumnStart} / ${taken}` : taken) : columns > 1 && '1 / -1'
  const ruled = other(said(own.rules, 'grid-template-rows')?.value)
  const stands = {
    'grid-column': across,
    'grid-row': rows === 1 ? placed(first.style.gridRowStart, first.style.gridRowEnd) : ruled && `span ${rows}`,
    'align-self': rows === 1 && things.some(({ style }) => other(style.alignSelf)) && 'stretch',
  }
  if (row && (rows === 1 || columns < 2)) return { stands, lays: rowOf(strung(things.map(({ box }) => box))), kids }
  const lays = {
    display: 'grid',
    'grid-template-columns': across && 'subgrid',
    'grid-template-rows': rows > 1 && ruled && 'subgrid',
    'row-gap': rows > 1 && !ruled && gapWords(own, 'y', num(own.style, 'row-gap')),
    'align-items': other(own.style.alignItems),
    'justify-items': other(own.style.justifyItems),
  }
  return { stands, lays, kids }
}
