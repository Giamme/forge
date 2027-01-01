// marks.js: the comments at the words that they are on: a mark around the words, and its number after them. What draws the
// page knows nothing of them. They are put into what it has drawn, and go again before those words are anything else.
import { Letters, placeOf } from '../read/again.js'
import { Region, regionsIn } from './region.js'

const WITHOUT = '\u2060' // no line ends here

// Said is a region with what a comment is looked for in: its words, and those too that the change takes away.
class Said {
  constructor(el) {
    this.el = el
    this.now = new Region(el)
    this.all = new Region(el, { all: true })
    this.letters = new Map()
  }
  find(comment, all) {
    const { text } = all ? this.all : this.now
    if (!this.letters.has(text)) this.letters.set(text, new Letters(text))
    return placeOf(comment, this.letters.get(text))
  }
}

// placed is where a comment is in some regions: {said, all, from, to, how}. Its words by the letter count wherever they
// stand in its file, and what took their place only where they stood, in the same requirement. how is null, with no from and
// no to, where nothing is left but the requirement itself. null: it is in none of them.
function placed(comment, all) {
  const own = all.filter(({ now }) => now.file === comment.file)
  const isIn = ({ now, el }) => now.requirement === comment.requirement || (!!comment.requirement && el.dataset.was === comment.requirement)
  const first = own.filter(isIn)
  let near = null
  for (const some of comment.words ? [first, own.filter((one) => !isIn(one))] : []) {
    for (const gone of [false, true]) {
      for (const said of some) {
        const spot = said.find(comment, gone)
        if (spot?.how === 'same') return { said, all: gone, ...spot }
        if (spot && !gone && some === first && !('part' in said.el.dataset)) near ??= { said, all: gone, ...spot }
      }
    }
  }
  return near ?? (first.length && comment.requirement ? { said: first[0], all: false, how: null } : null)
}

export class Marks {
  constructor() {
    this.cuts = [] // {node, left, whole, added}: a text that was taken apart, with what it has now and had before, and what came after it
    this.was = ''
    this.found = new Map()
  }

  // show marks the words of some comments in what stands under root: {id, file, requirement, words, before, after, state,
  // title}. One without an id is being written, and has no number. It answers where each one is, by its id ('' for that
  // one): Map(id -> {el, how, marks, pin}). Nothing is touched where all of it stands there already.
  show(root, comments) {
    if (!comments.length && !this.cuts.length) return (this.found = new Map())
    const files = new Set(comments.map(({ file }) => file))
    const read = () => regionsIn(root).filter(({ dataset }) => files.has(dataset.said)).map((el) => new Said(el))
    const textOf = (all) => JSON.stringify([comments, all.map((said) => said.all.text)])
    if (this.stand && textOf(read()) === this.was) return this.found
    const marked = markedIn(root)
    this.clear()
    const all = read()
    const places = comments.map((comment) => [comment, placed(comment, all)]).filter(([, place]) => place)
    this.found = new Map(places.map(([{ id = '' }, { said, how }]) => [id, { el: said.el, how, marks: [], pin: null }]))
    // Of two that end at the same word the first comes first.
    for (const [comment, place] of places.toReversed()) Object.assign(this.found.get(comment.id ?? ''), this.put(comment, place))
    this.was = textOf(all)
    marked?.()
    return this.found
  }

  // stand says whether all of them are as they were put there. A text can be taken apart more than once.
  get stand() {
    const seen = new Set()
    return this.cuts.toReversed().every(({ node, left, added }) => {
      const isLast = !!node && !seen.has(node)
      seen.add(node)
      return added.every((one) => one.isConnected) && (!isLast || (node.isConnected && node.data === left))
    })
  }

  // clear has every text as the page drew it. Where that wrote a new one meanwhile, the new one stays.
  clear() {
    for (const { node, left, whole, added } of this.cuts.toReversed()) {
      if (node && node.data === left) node.data = whole
      for (const one of added) one.remove()
    }
    this.cuts = []
  }

  put(comment, { said: { el }, all, from, to, how }) {
    const pin = comment.id ? pinOf(comment) : null
    const marks = []
    if (how === null) {
      if (pin) {
        el.querySelector('h3').append(pin)
        this.cuts.push({ node: null, added: [pin] })
      }
      return { marks, pin }
    }
    const { parts } = new Region(el, { all })
    const isNone = from === to
    for (const { node, at } of isNone ? [parts.findLast((part) => part.at <= from)] : parts) {
      const whole = node.data
      const [start, end] = [Math.max(from - at, 0), Math.min(to - at, whole.length)]
      if (!isNone && !whole.slice(start, Math.max(start, end)).trim()) continue
      const added = []
      if (!isNone) {
        const mark = document.createElement('mark')
        mark.append(whole.slice(start, end))
        Object.assign(mark.dataset, { state: comment.state, ...(comment.id && { n: comment.id }), ...(comment.isAt && { at: '' }) })
        marks.push(mark)
        added.push(mark)
      }
      if (end < whole.length) added.push(document.createTextNode(whole.slice(end)))
      node.data = whole.slice(0, start)
      node.after(...added)
      this.cuts.push({ node, left: node.data, whole, added })
      if (isNone && pin) {
        node.after(pin)
        added.push(pin)
      }
    }
    if (marks.length && pin) {
      marks.at(-1).after(pin)
      this.cuts.at(-1).added.push(pin)
      // A full stop after it goes with it.
      const { nextSibling: next } = pin
      if (next?.nodeType === Node.TEXT_NODE && /^[^\s\p{L}\p{N}]/u.test(next.data)) pin.append(WITHOUT)
    }
    return { marks, pin }
  }
}

// pinOf is the number of a comment as it stands in the text: a key that shows the comment in the list.
function pinOf({ id, state, title, isAt }) {
  const pin = document.createElement('span')
  pin.className = 'pinned'
  const key = document.createElement('button')
  Object.assign(key, { type: 'button', className: 'pin', id: `pin-${id}`, textContent: id })
  Object.assign(key.dataset, { state, tip: title, ...(isAt && { at: '' }) })
  key.setAttribute('aria-label', `Comment ${id}: ${title}`)
  pin.append(WITHOUT, key)
  return pin
}

// markedIn is for words that the person marked under root: what it answers marks them again.
function markedIn(root) {
  const marked = getSelection()
  if (!marked?.rangeCount || marked.isCollapsed) return null
  const range = marked.getRangeAt(0)
  const ends = [[range.startContainer, range.startOffset], [range.endContainer, range.endOffset]].map(([node, offset]) => {
    const el = root.contains(node) && (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement).closest('[data-said]')
    return el && { el, spot: new Region(el, { all: true }).spotOf(node, offset) }
  })
  if (!ends.every(Boolean)) return null
  const isBack = marked.focusNode === range.startContainer && marked.focusOffset === range.startOffset
  return () => {
    const [from, to] = ends.map(({ el, spot }, i) => (el.isConnected ? new Region(el, { all: true }).pointAt(spot, { end: i === 1 }) : null))
    if (!from || !to) return
    const [first, last] = isBack ? [to, from] : [from, to]
    marked.setBaseAndExtent(first.node, first.offset, last.node, last.offset)
  }
}
