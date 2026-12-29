// measure.js: how wide things on a page are, how wide they say that they are, how much room there is for them, and how wide what
// is in them is. All of it as the page is drawn, in px of the page.
import { areAlike } from './alike.js'
import { flowOf, hold, isFree } from './box.js'
import { elements, isText, value, walk } from './markup.js'
import { rulesOf, said } from './style.js'

export const WORDS = 100 // px in which a few words find room: a row of a list stays one while its words have as many
export const PICTURE = /^(img|svg|video|canvas|iframe|embed|object)$/
export const HOLDS = /^(img|svg|video|canvas|iframe|input|select|textarea)$/
const TICKS = /^(checkbox|radio|range|color|file|image|button|submit|reset|hidden)$/
// isField says that an element is one to write or choose in, which is as wide as one likes.
export const isField = (node) => /^(select|textarea)$/.test(node.tag) || (node.tag === 'input' && !TICKS.test(value(node, 'type') ?? ''))
export const holdsField = (node) => [...walk(node)].some((one) => one.type === 'element' && isField(one))

export const num = (length) => parseFloat(length) || 0
export const inFlow = (view, key) => elements(view.page.node(key)).filter((kid) => view.box(kid.key) && !isFree(view, kid.key))
export const parentOf = (view, key) => {
  const { parent } = view.page.node(key)
  return key !== view.page.body.key && parent?.type === 'element' && view.box(parent.key) ? parent.key : null
}

// saysOf is what an element says itself, whatever its row makes of that: {value, unit}, as a browser has it.
export const saysOf = (view, key, name) => view.el(key)?.computedStyleMap?.().get(name) ?? {}
// widthOf is how wide it says that it is, in px; null where it says nothing of the kind.
export function widthOf(view, key) {
  const { value, unit } = saysOf(view, key, 'width')
  return unit === 'px' ? value : null
}
// sizeIn is how wide it says that it is in a row, in px: there the row takes flex-basis for its width.
export function sizeIn(view, key) {
  const { value, unit } = saysOf(view, key, 'flex-basis')
  return unit === 'px' ? value : widthOf(view, key)
}
// leastOf is how wide it says that it is at least, in px; 0 where it says nothing of the kind.
export function leastOf(view, key) {
  const { value, unit } = saysOf(view, key, 'min-width')
  return unit === 'px' ? value : 0
}
// partsOf are the words with which it says that it takes a part of what it stands in, or of the window: [name].
const isWhole = (value) => /^(100%|100[sld]?vw|calc\(\s*100(%|vw)\s*[-+][^*/]*\))$/.test(value)
export const isPart = (value = '') => /\d(%|[sld]?v(w|i|min|max)\b)/.test(value) && !isWhole(value)
export function partsOf(view, key) {
  const rules = rulesOf(view, key)
  return ['width', 'flex-basis', 'max-width'].filter((name) => isPart(said(rules, name)?.value))
}

// roomIn is how wide a box is for what stands in it.
const EDGES = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
export const sum = (list) => list.reduce((all, n) => all + n, 0)
export const edgesIn = (view, key, names = EDGES) => sum(names.map((name) => num(view.style(key)[name])))
export const roomIn = (view, key) => view.box(key).width - edgesIn(view, key)
// windowIn is how wide it is at most in this window: what it holds may have made it wider.
export function windowIn(view, key) {
  let room = view.width
  for (let at = key; at; at = parentOf(view, at)) room -= edgesIn(view, at, at === view.page.body.key ? EDGES : [...EDGES, 'marginLeft', 'marginRight'])
  return Math.min(roomIn(view, key), Math.max(room, view.width / 4))
}

// ---- rows

export const tracksOf = (style) => style.gridTemplateColumns.split(' ').map(num)
export const isAcross = (view, key) => {
  const flow = flowOf(view, key)
  return (flow.kind === 'flex' && flow.along === 'x' && !flow.wrap) || (flow.kind === 'grid' && tracksOf(view.style(key)).length > 1)
}
export const isRow = (view, key) => inFlow(view, key).length > 1 && isAcross(view, key)
export const pastEnd = (view, key) => {
  const { x, width } = view.box(key)
  return inFlow(view, key).filter((kid) => view.box(kid.key).x + view.box(kid.key).width > x + width + 1)
}
export const goesPast = (view, key) => pastEnd(view, key).length > 0
// besideIn are those of several things that stand in one line with one of them, that among them.
export function besideIn(view, kids, { key }) {
  const { y, height } = view.box(key)
  return kids.filter(({ key: other }) => y < view.box(other).y + view.box(other).height - 1 && view.box(other).y < y + height - 1)
}
export const scrolls = (view, key) => /auto|scroll/.test(view.style(key).overflowX)
// isShelf says that a row, or what stands in a box, is to scroll sideways: its page says so of that way alone, or it has more in it
// than it shows on the wide page too.
export const isShelf = (view, key, wide = null) => scrolls(view, key) && (said(rulesOf(view, key), 'overflow-x')?.decl.name === 'overflow-x' || (!!wide?.box(key) && goesPast(wide, key)))

// ---- what is in them

// takes is how much of a row a thing takes that has all of its room, with its margins: what it says, or as much as on the wide
// page. One that fills its place there, as in a grid or where it grows, takes what is in it. isLeast asks for no more than it
// has to have.
export function takes(view, key, wide, isLeast = false) {
  const flow = flowOf(view, parentOf(view, key))
  const isItself = !isLeast && flow.kind === 'flex' && flow.along === 'x' && num(view.style(key).flexGrow) === 0
  const width = widthOf(view, key) ?? (isItself ? (wide?.box(key) ?? view.box(key)).width : inIt(view, key, wide, isLeast))
  return width + edgesIn(view, key, ['marginLeft', 'marginRight'])
}
// inIt is how wide what is in a thing is, with the edges around it: its words, its columns, or the widest thing in it.
export function inIt(view, key, wide, isLeast = false) {
  const [node, style, from] = [view.page.node(key), view.style(key), wide?.box(key) ? wide : view]
  const edges = edgesIn(view, key)
  if (isText(view.page.text, node)) {
    const words = wordsIn(from, key)
    // Words go on in the next line, but where they may not.
    return (isLeast && !/nowrap|pre$/.test(style.whiteSpace) ? Math.min(words, WORDS) : words) + edges
  }
  const kids = inFlow(view, key).map((kid) => takes(view, kid.key, wide, isLeast))
  if (!kids.length) return !isLeast ? from.box(key).width : HOLDS.test(node.tag) && saysOf(view, key, 'width').unit !== 'percent' ? view.box(key).width : edges
  const says = saidIn(view, key)
  const n = !isRow(view, key) ? 1 : flowOf(view, key).kind === 'grid' ? tracksOf(style).length : kids.length
  const columns = Array.from({ length: n }, (_, i) => Math.max(pxOf(says[i]) ?? 0, ...kids.filter((_, at) => at % n === i)))
  return sum(columns) + num(style.columnGap) * (n - 1) + edges
}
// saidIn are the columns of a grid as its page says them, one by one, [] for none; pxOf is how wide one is that says so.
export const saidIn = (view, key) => (flowOf(view, key).kind === 'grid' ? (said(hold(view, key).rules, 'grid-template-columns')?.value ?? '').split(/\s+(?![^(]*\))/).filter(Boolean) : [])
export const pxOf = (column = '') => (/^[\d.]+px$/.test(column) ? num(column) : null)
// wordsIn is how wide the words of a text are, by its longest line, and widthsOf how wide each of its lines is.
export const wordsIn = (view, key) => Math.max(0, ...widthsOf(view, key))
export function widthsOf(view, key) {
  const scale = scaleOf(view, key)
  return linesOf(view, key).map(({ left, right }) => (right - left) / scale)
}
const scaleOf = (view, key) => view.el(key).getBoundingClientRect().width / view.box(key).width || 1
// longest is how wide the longest word of a text is.
export function longest(view, key) {
  const range = document.createRange()
  const scale = scaleOf(view, key)
  const letters = document.createTreeWalker(view.el(key), NodeFilter.SHOW_TEXT)
  let most = 1
  while (letters.nextNode()) {
    for (const { index, 0: word } of letters.currentNode.data.matchAll(/\S+/g)) {
      range.setStart(letters.currentNode, index)
      range.setEnd(letters.currentNode, index + word.length)
      most = Math.max(most, ...[...range.getClientRects()].map(({ width }) => width / scale))
    }
  }
  return most
}

// areTabs says that what stands in a row are tabs: words that do not break, over one line below them all.
export function areTabs(view, key) {
  const { borderTopWidth, borderBottomWidth } = view.style(key)
  const stays = ({ key: kid }) => isText(view.page.text, view.page.node(kid)) && view.style(kid).whiteSpace === 'nowrap'
  return value(view.page.node(key), 'role') === 'tablist' || (num(borderBottomWidth) > 0 && num(borderTopWidth) === 0 && inFlow(view, key).every(stays))
}
// areTiles says that things are built alike, each of a few lines, as numbers with a word below them are.
export const areTiles = (view, kids) => kids.every((kid) => elements(kid).length > 1 && !isRow(view, kid.key)) && areAlike(kids)

// isShown says that an element is a picture or a place for one, or holds nothing but that, as a link around it does.
export function isShown(view, node) {
  if (PICTURE.test(node.tag) || isPlace(view, node)) return true
  const [one, ...more] = node.children.filter((child) => child.type === 'element' || /\S/.test(view.page.text.slice(child.start, child.end)))
  return one?.type === 'element' && !more.length && isShown(view, one)
}
// isPlace says that an element is nothing but a ground, where a picture is to be.
export const isPlace = (view, node) => !!view.box(node.key) && view.box(node.key).height > 80 && hasGround(view, node.key) && !node.children.some((child) => child.type === 'element' || /\S/.test(view.page.text.slice(child.start, child.end)))
export const hasGround = (view, key) => {
  const style = view.style(key)
  return num(style.borderLeftWidth) > 0 || !/^(transparent|rgba\(0, 0, 0, 0\)|)$/.test(style.backgroundColor ?? '') || !/^(none|)$/.test(style.backgroundImage ?? '')
}

// linesOf are the lines that the words of an element go on over, each as {top, bottom, left, right}. What stands in one line may be
// of several sizes.
export function linesOf(view, key) {
  const range = document.createRange()
  range.selectNodeContents(view.el(key))
  const lines = []
  for (const { top, bottom, left, right } of [...range.getClientRects()].filter(({ width }) => width > 0).sort((a, b) => b.height - a.height)) {
    const middle = (top + bottom) / 2
    const line = lines.find((one) => middle > one.top && middle < one.bottom)
    if (line) Object.assign(line, { left: Math.min(line.left, left), right: Math.max(line.right, right) })
    else lines.push({ top, bottom, left, right })
  }
  return lines
}
