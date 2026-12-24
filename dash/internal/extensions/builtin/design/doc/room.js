// room.js: what gives way on a page that has too little room, as fitting.js says it, does so here.
import { alike } from './alike.js'
import { flowOf, hold } from './box.js'
import { between, CLOSE, edgesOf, hugged, isNumber, isSpan, LEAST, SMALL, TEXT, within } from './fitting.js'
import { copyIn } from './home.js'
import { isText, texts, walk } from './markup.js'
import {
  besideIn, edgesIn, hasGround, holdsField, inFlow, inIt, isAcross, isField, isPart, isPlace, isRow, leastOf, longest, num, parentOf, partsOf, PICTURE, pxOf, roomIn, saysOf, sizeIn,
  widthOf, windowIn, wordsIn,
} from './measure.js'
import { rulesOf, said, setStyle, unsaid } from './style.js'
import { stepsOf, tokensOf } from './tokens.js'

const MOST = 32 // px between things that stood side by side: more was the room between two columns
const CELL = 200 // px: words of a table that are no wider stay in one line
const INSET = 24 // px that stay beside what stands on a ground of its own at most

// say has an element say something: in the draft, or to view.says, which has it said where it belongs (view/giving.js).
const say = (draft, view, key, values, rules) => (view.says ? view.says(key, values) : setStyle(draft, view, key, values, null, rules))

// waySaid says what makeRoom does.
const WAYS = {
  wrap: 'Let them go on in the next line',
  closer: 'Let them stand closer',
  hug: 'Let them take no more than they need',
  scroll: 'Let it scroll',
  fill: 'Let it take the room there is',
  stack: 'Put them one under another',
  break: 'Let its words go on in the next line',
  type: 'Make its type smaller',
}
export const waySaid = ({ how, n }) => WAYS[how] ?? `Put them in ${n} columns`

// makeRoom has a row, a grid, or a box give way, as roomFor and narrowed say.
export function makeRoom(draft, view, { key, how, n }, wide = null) {
  if (how === 'wrap') goOn(draft, view, key, wide)
  else if (how === 'closer') say(draft, view, key, { gap: `${n}px`, ...(widthOf(view, key) !== null && { width: unsaid(hold(view, key), 'width', 'auto') }) }, hold(view, key).rules)
  else if (how === 'hug') {
    const { columns, kids } = hugged(view, key, wide)
    if (columns) say(draft, view, key, { 'grid-template-columns': columns })
    for (const kid of kids) say(draft, view, kid, { width: unsaid(hold(view, kid), 'width', 'auto') })
  } else if (how === 'scroll') scroll(draft, view, key, wide)
  else if (how === 'fill') fill(draft, view, key, wide)
  else if (how === 'edges') say(draft, view, key, edgesOf(view, key) ?? {})
  else if (how === 'inset') say(draft, view, key, { 'padding-right': `${n}px` })
  else if (how === 'type') say(draft, view, key, smaller(draft.board, view, key, n))
  else if (how === 'larger') say(draft, view, key, { 'font-size': `${n}px` })
  else if (how === 'text') say(draft, view, key, { 'column-count': n > 1 ? String(n) : 'auto' })
  else if (how === 'flow') {
    // It stands where it is in the page's own order, a little below what is before it.
    const isApart = num(view.style(parentOf(view, key)).rowGap) > 0
    const width = !hasGround(view, key) && widthOf(view, key) !== null && { width: unsaid(hold(view, key), 'width', 'auto') }
    say(draft, view, key, { position: 'relative', inset: 'auto', ...width, ...(!isApart && { 'margin-top': `${LEAST}px` }) })
  } else if (how === 'whole') say(draft, view, key, { 'white-space': 'nowrap' })
  else if (how === 'break') say(draft, view, key, view.style(key).whiteSpace === 'nowrap' ? { 'white-space': 'normal' } : { 'overflow-wrap': 'anywhere' })
  else if (how === 'grow') {
    // What stands beside it, and is as high, goes along.
    const row = parentOf(view, key)
    const all = row && isAcross(view, row) ? inFlow(view, row).map((kid) => kid.key) : [key]
    for (const one of all) if (saysOf(view, one, 'height').unit === 'px') say(draft, view, one, { height: unsaid(hold(view, one), 'height', 'auto') })
  } else stack(draft, view, key, n, wide)
}

// smaller is the type of a text for a phone, {name: value}: closer to that of what one reads, or most, with which it breaks as on
// the wide page, where that is about as large; a size of the board's own where there is one. A number and a long word have room in
// one line with it. Lines that say in px how high they are get lower with it.
function smaller(board, view, key, most = Infinity) {
  const size = num(view.style(key).fontSize)
  const near = TEXT + (size - TEXT) * 0.45
  const breaks = most > near * 0.85 && most < near * 1.15
  const fits = isNumber(texts(view.page.text, view.page.node(key))) ? most : (size * windowIn(view, key)) / longest(view, key)
  const to = Math.min(breaks ? Math.floor(most) : Math.round(near / 2) * 2, Math.floor(fits))
  const step = stepsOf({ tokens: tokensOf(board) }, 'size').filter(({ n }) => n < size && n >= to * 0.9 && n <= (breaks ? to : to * 1.1)).sort((a, b) => Math.abs(a.n - to) - Math.abs(b.n - to))[0]
  const line = saysOf(view, key, 'line-height')
  return { 'font-size': step ? `var(${step.name})` : `${to}px`, ...(line.unit === 'px' && { 'line-height': `${Math.round((line.value * (step?.n ?? to)) / size)}px` }) }
}

// fill has an element take the room there is and no more. A picture keeps its shape, and what stood in the middle of a page
// that has no edges of its own gets some.
function fill(draft, view, key, wide = null) {
  const held = hold(view, key)
  if (PICTURE.test(held.tag)) {
    const shape = saysOf(view, key, 'height').unit === 'px' && { height: 'auto', 'aspect-ratio': `${Math.round(widthOf(view, key) ?? held.box.width)} / ${Math.round(held.box.height)}` }
    return say(draft, view, key, { 'max-width': '100%', ...shape })
  }
  const at = parentOf(view, key)
  // What nobody says in a rule stands on the tag, as <table width="960">.
  const says = {
    width: said(held.rules, 'width') || widthOf(view, key) === null ? unsaid(held, 'width', 'auto') : 'auto',
    ...(leastOf(view, key) > (at ? roomIn(view, at) : view.width) + 1 && { 'min-width': '0' }),
    ...Object.fromEntries(['margin-left', 'margin-right'].filter((side) => isPart(said(held.rules, side)?.value)).map((side) => [side, '0'])),
  }
  if (!at) return say(draft, view, key, says)
  const flow = flowOf(view, at)
  const isAmid = ['left', 'right'].every((side) => saysOf(view, key, `margin-${side}`).value === 'auto') || (flow.kind === 'flex' && flow.along === 'y' && view.style(at).alignItems === 'center')
  if (isAmid && roomIn(view, at) >= view.width - 1 && isBare(view, key, wide)) return say(draft, view, key, { width: `calc(100% - ${LEAST * 2}px)` })
  say(draft, view, key, { ...says, ...(flow.kind === 'flex' && { 'align-self': 'stretch' }), ...(flow.kind === 'grid' && { 'justify-self': 'stretch' }) })
}

// isBare says that a box had room at its sides on the wide page, and that something in it stands at the edge of it: words, a picture,
// or what has a ground of its own.
function isBare(view, key, wide) {
  if (wide?.box(key) && wide.box(key).x < CLOSE) return false
  const { text } = view.page
  const hasWords = ({ children }) => children.some((child) => child.type === 'text' && /\S/.test(text.slice(child.start, child.end)))
  const edgeOf = (node) => {
    const x = view.box(node.key).x - view.box(key).x
    return hasGround(view, node.key) || PICTURE.test(node.tag) ? x : hasWords(node) ? x + edgesIn(view, node.key, ['paddingLeft', 'borderLeftWidth']) : Infinity
  }
  return Math.min(...[...walk(view.page.node(key))].filter((node) => node.type === 'element' && view.box(node.key)).map(edgeOf)) < CLOSE
}

// fitIn has what says that it is wider than most take the room in a box: than all of that, where nothing else is said. A picture
// does so only where it is wider than the room.
export function fitIn(draft, view, key, most = roomIn(view, key), room = most) {
  for (const { key: kid, tag } of inFlow(view, key)) {
    const width = widthOf(view, kid)
    if (PICTURE.test(tag) ? width > room + 1 : width > most + 1) {
      if (PICTURE.test(tag)) fill(draft, view, kid)
      else say(draft, view, kid, { width: unsaid(hold(view, kid), 'width', 'auto'), 'align-self': 'stretch' })
    }
  }
}

// scroll has a row of tabs scroll sideways, lines of code, or a table: the box that holds nothing but the table, else the table itself. Its words
// stay in one line where they are short.
function scroll(draft, view, key, wide) {
  const node = view.page.node(key)
  if (view.style(key).whiteSpace === 'pre') return say(draft, view, key, { 'overflow-x': 'auto' })
  if (node.tag !== 'table') {
    const breaks = inFlow(view, key).some((kid) => view.style(kid.key).whiteSpace !== 'nowrap')
    return say(draft, view, key, { 'overflow-x': 'auto', 'scrollbar-width': 'none', ...(breaks && { 'white-space': 'nowrap' }) })
  }
  const at = parentOf(view, key)
  const box = at && at !== view.page.body.key && inFlow(view, at).length === 1 ? at : key
  const cells = [...walk(node)].filter(({ tag, key: cell }) => /^t[dh]$/.test(tag) && view.box(cell))
  const isShort = cells.every((cell) => wordsIn(wide?.box(cell.key) ? wide : view, cell.key) <= CELL)
  say(draft, view, box, { 'overflow-x': 'auto', ...(box === key && { display: 'block' }) })
  if (isShort) say(draft, view, key, { 'white-space': 'nowrap' })
}

const isAuto = (view, key, side) => saysOf(view, key, `margin-${side}`).value === 'auto'
// grown is what has a box that says how high it is, or a header does by that, grow with what is in it: {} where it says nothing.
function grown(view, key, wide) {
  if (saysOf(view, key, 'height').unit !== 'px') return {}
  return { height: unsaid(hold(view, key), 'height', 'auto'), ...insetsOf(view, key, wide).high }
}

// goOn has a row go on in the next line. What it pushed to the far end begins one of its own, below what stood alone before it.
function goOn(draft, view, key, wide) {
  const lays = flowOf(view, key).kind === 'grid' ? { 'grid-template-columns': '1fr auto' } : { 'flex-wrap': 'wrap' }
  say(draft, view, key, { ...lays, ...(num(view.style(key).rowGap) < CLOSE && { 'row-gap': `${CLOSE}px` }), ...grown(view, key, wide) }, hold(view, key).rules)
  const kids = inFlow(view, key).map((kid) => kid.key)
  const [one, next] = kids
  const below = between(view, key, wide)
  if (below.length) return endsFirst(draft, view, key, below, wide)
  if (!isAuto(view, next, 'left') && !isAuto(view, one, 'right')) return
  say(draft, view, one, { width: '100%', ...(isAuto(view, one, 'right') && { 'margin-right': '0' }) })
  if (isAuto(view, next, 'left')) say(draft, view, next, { 'margin-left': '0' })
}

// endsFirst has the ends of a row stand in one line, and what is between them below, as between has it.
function endsFirst(draft, view, key, below, wide) {
  const kids = inFlow(view, key).map((kid) => kid.key)
  const isGrid = flowOf(view, key).kind === 'grid'
  const grows = (kid) => num(view.style(kid).flexGrow) > 0
  const isAlone = (kid) => grows(kid) || holdsField(view.page.node(kid))
  const auto = (kid, side) => isAuto(view, kid, side) && { [`margin-${side}`]: '0' }
  for (const kid of below) say(draft, view, kid, { order: '1', ...(isGrid ? { 'grid-column': '1 / -1' } : isAlone(kid) && { 'flex-basis': '100%' }), ...auto(kid, 'left'), ...auto(kid, 'right') })
  if (isGrid) return
  // What pushed the last thing to the far end is not beside it any more.
  const end = (from) => from.box(key).x + from.box(key).width - edgesIn(from, key, ['paddingRight', 'borderRightWidth']) - from.box(kids.at(-1)).x - from.box(kids.at(-1)).width
  const isPushed = wide?.box(key) && wide.box(kids.at(-1)) ? end(wide) < 2 : below.some((kid) => grows(kid) || isAuto(view, kid, 'left') || isAuto(view, kid, 'right'))
  if (isPushed && !isAuto(view, kids[0], 'right') && !grows(kids[0]) && !/^space-/.test(view.style(key).justifyContent)) say(draft, view, kids.at(-1), { 'margin-left': 'auto' })
}

// share has the things in a box that go on in the next line, and say which part of a line they take, take another one: all of it, or
// so much that n of them stand side by side.
function share(draft, view, key, n) {
  const gap = flowOf(view, key).kind === 'flex' ? num(view.style(key).columnGap) : 0
  for (const { key: kid } of inFlow(view, key)) {
    const parts = partsOf(view, kid)
    const names = n > 1 || parts.length || sizeIn(view, kid) === null ? parts : [widthOf(view, kid) === null ? 'flex-basis' : 'width']
    if (!names.length) continue
    const beside = edgesIn(view, kid, ['marginLeft', 'marginRight'])
    const less = n > 1 ? Math.ceil((gap * (n - 1)) / n + beside) : 0
    const part = `${Math.floor(1e5 / n) / 1e3}%`
    say(draft, view, kid, { ...Object.fromEntries(names.map((name) => [name, less > 0 ? `calc(${part} - ${less}px)` : part])), ...(n === 1 && beside > 0 && { 'margin-left': '0', 'margin-right': '0' }) })
  }
}
// freed is what a thing says no more once it does not stand in a row: which part of it it takes, and what the row took for its
// width, which would be its height in a column.
function freed(view, key, isColumn) {
  const parts = partsOf(view, key)
  const basis = said(rulesOf(view, key), 'flex-basis')?.value ?? 'auto'
  return {
    ...(isColumn && !/^(auto|content|0(px|%)?)$/.test(basis) && { 'flex-basis': 'auto' }),
    ...(parts.includes('width') && { width: PICTURE.test(view.page.node(key).tag) ? '100%' : 'auto' }),
    ...(parts.includes('max-width') && { 'max-width': 'none' }),
  }
}

// rowsOf is what a grid says of its rows in one column: those that held one thing each from the top on, as a bar over two columns,
// stay as they are, and the others are as high as what is in them, and not as what stood side by side.
function rowsOf(view, key, wide) {
  const says = (said(hold(view, key).rules, 'grid-template-rows')?.value ?? 'none').split(/\s+(?![^(]*\))/)
  if (/^(none|auto)$/.test(says.join(' '))) return {}
  const from = wide?.box(key) ? wide : view
  const kids = inFlow(view, key).filter((kid) => from.box(kid.key))
  const n = says.findIndex((one, i) => pxOf(one) === null || !kids[i] || besideIn(from, kids, kids[i]).length > 1)
  return n < 0 ? {} : { 'grid-template-rows': says.slice(0, n).join(' ') || 'none' }
}

// shaped has a ground where a picture is to be, and which was as high as its row, keep its shape: there is nothing in it.
function shaped(view, key, wide) {
  const from = wide?.box(key) ? wide : view
  const { width, height } = from.box(key)
  const isHigh = ['height', 'min-height'].some((name) => saysOf(view, key, name).unit === 'px' && saysOf(view, key, name).value > 0)
  return !isHigh && isPlace(from, view.page.node(key)) && { 'aspect-ratio': height > width * 1.25 ? '4 / 5' : `${Math.round(width)} / ${Math.round(height)}` }
}

// stack puts what stands side by side in a box one under another, or in n columns. The box is as high as that is then.
function stack(draft, view, key, n = 1, wide = null) {
  if (flowOf(view, key).kind !== 'grid' && flowOf(view, key).wrap) return share(draft, view, key, n)
  const { rules } = hold(view, key)
  const style = view.style(key)
  const room = windowIn(view, key)
  const isGrid = flowOf(view, key).kind === 'grid'
  const kids = inFlow(view, key).map((kid) => {
    const [left, right] = ['left', 'right'].map((side) => (isAuto(view, kid.key, side) ? 'auto' : num(view.style(kid.key)[`margin${side === 'left' ? 'Left' : 'Right'}`])))
    return { key: kid.key, left, right }
  })
  const columns = { 'grid-template-columns': n > 1 ? `repeat(${n}, 1fr)` : '1fr' }
  const areas = isGrid && !/^(none)?$/.test(style.gridTemplateAreas ?? '') && { 'grid-template-areas': 'none' }
  const high = isGrid && { ...rowsOf(view, key, wide), ...(saysOf(view, key, 'min-height').value > 0 && { 'align-content': 'start' }) }
  const lays = isGrid ? { ...columns, ...areas, ...high } : n > 1 ? { display: 'grid', ...columns } : { 'flex-direction': 'column', 'align-items': 'stretch' }
  const gap = num(style.columnGap)
  const between = kids.slice(1).map(({ left }, i) => [kids[i].right, left])
  const spread = /^space-/.test(style.justifyContent) || between.some((two) => two.includes('auto'))
  const apart = Math.min(MOST, Math.max(spread ? LEAST : 0, gap + Math.min(...between.map(([right, left]) => num(right) + num(left)))))
  say(draft, view, key, { ...lays, ...(Math.abs(apart - gap) >= 1 && { gap: `${Math.round(apart)}px` }), ...grown(view, key, wide), ...insetsOf(view, key, wide).sides }, rules)
  // Rows that take turns, as words and a picture do from one to the next, all begin with the same thing here.
  const others = alike(view.page, view.page.node(key)).map((row) => inFlow(view, row.key))
  const orderOf = (one) => view.style(one).order || '0'
  for (const [i, { key: kid, left, right }] of kids.entries()) {
    if (others.some((row) => row[i] && orderOf(row[i].key) !== orderOf(kid))) say(draft, view, kid, { order: '0' })
    if (!isGrid) say(draft, view, kid, freed(view, kid, n === 1))
    if (n === 1) say(draft, view, kid, shaped(view, kid, wide))
    // What kept them apart, or pushed them to the far end, has nothing to do any more, and neither has a place in columns that are gone.
    if (left || right) say(draft, view, kid, { 'margin-left': '0', 'margin-right': '0' })
    const own = view.style(kid)
    const isPlaced = isGrid && ['gridColumnStart', 'gridColumnEnd', 'gridRowStart', 'gridRowEnd'].some((name) => !/^(auto)?$/.test(own[name] ?? ''))
    if (isPlaced && !(n > 1 && isSpan(own, n))) say(draft, view, kid, { 'grid-area': 'auto' })
    // A button is as wide as it was, and not as wide as the page.
    else if (n === 1 && isKey(view, kid) && (isGrid ? inIt(view, kid, wide) : view.box(kid).width) <= room * SMALL) {
      say(draft, view, kid, isGrid ? { 'justify-self': 'start' } : { 'align-self': style.justifyContent === 'center' ? 'center' : 'flex-start' })
    }
  }
  // A field below its label is as wide as the page, where it had a good part of the room, and so are those like it in other lines.
  const inKids = n > 1 ? [] : kids.flatMap(({ key: kid }) => [...walk(view.page.node(kid))].filter((one) => one.key !== kid))
  for (const field of inKids.filter((one) => one.type === 'element' && isField(one) && widthOf(view, one.key) > room * SMALL)) {
    const isSame = ({ key: one }) => view.box(one) && widthOf(view, one) === widthOf(view, field.key) && !isRow(view, parentOf(view, one) ?? one)
    for (const one of [field, ...alike(view.page, field).filter(isSame)]) say(draft, view, one.key, { width: '100%', 'box-sizing': 'border-box' })
  }
  // What had a good part of the room, as a card, has all of it.
  const each = (room - apart * (n - 1)) / n
  fitIn(draft, view, key, n > 1 ? each : room * SMALL, room)
  // A column gets no narrower than what stands in it says to be.
  const isOurs = (one) => copyIn(view.page.node(one)) === copyIn(view.page.node(key))
  if (n > 1) for (const { key: kid } of kids) for (const one of within(view, view.page.node(kid), each - edgesIn(view, kid))) if (!isRow(view, one) && isOurs(one)) fill(draft, view, one)
}
const isKey = (view, key) => hasGround(view, key) && widthOf(view, key) === null && num(view.style(key).flexGrow) === 0 && isText(view.page.text, view.page.node(key))

// insetsOf is the room that a box is to have around what it holds one under another, where nothing but margins kept that away from
// its sides, or its height from above and below: {sides: {padding-left: …}, high: {padding-top: …}}. Sides are of a box that one
// sees.
function insetsOf(view, key, wide) {
  const from = wide?.box(key) ? wide : view
  const [box, style, kids] = [from.box(key), view.style(key), inFlow(view, key).map((kid) => from.box(kid.key)).filter(Boolean)]
  if (!kids.length) return {}
  const left = Math.min(...kids.map((kid) => kid.x)) - box.x
  const right = from === wide ? box.x + box.width - Math.max(...kids.map((kid) => kid.x + kid.width)) : left
  const [top, bottom] = [Math.min(...kids.map((kid) => kid.y)) - box.y, box.y + box.height - Math.max(...kids.map((kid) => kid.y + kid.height))]
  const [x, y] = [Math.min(left, right, INSET), Math.min(top, bottom, MOST)].map(Math.round)
  return {
    sides: hasGround(view, key) && x > num(style.paddingLeft) + 1 && { 'padding-left': `${x}px`, 'padding-right': `${x}px` },
    high: y > num(style.paddingTop) + 1 && { 'padding-top': `${y}px`, 'padding-bottom': `${y}px` },
  }
}
