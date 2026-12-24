// find.js: the search within a page, for the app's own window, which has none on any system; a browser has its own. The app
// goes through its panels with it (web/src/workbench/page-search.ts), and this kit through an extension's page when the app
// asks for that (page.find): a page has to do nothing for it.
//
// What is read is what shows, in open shadow roots too: not what is hidden or said only to a screen reader, and not what
// stands in a field, a terminal or another page's frame. A match may go over several elements of one line, as the coloured
// parts of a line of code are, and never from one block into the next. As in a browser, small and large letters are alike,
// letters with and without an accent, straight and curly quotes, and any run of blanks.

export const MOST_FOUND = 1000 // as many as are counted and lit
const LONGEST = 200 // characters of marked words that a search begins with
const REST = 250 // ms between two readings of a page that changes
const CHANGES = { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open'] } // that are looked at

const NEVER = '[data-unfound]' // what says so of itself, as the bar of the search does
const UNREAD = `script, style, template, svg, canvas, iframe, textarea, select, details:not([open]) > :not(summary), .sr-only, [aria-hidden="true"], [data-terminal], ${NEVER}`

// ---- what is alike

const SIGNS = { '‘': "'", '’': "'", '“': '"', '”': '"', '‑': '-', '–': '-', '−': '-' }
const ACCENTED = /^[\p{Script=Latin}\p{Script=Greek}]\p{M}+$/u
const letters = new Map()

function letter(char) {
  const known = letters.get(char)
  if (known !== undefined) return known
  const apart = char.normalize('NFD')
  const plain = SIGNS[char] ?? (ACCENTED.test(apart) ? apart[0] : char)
  const small = plain.toLowerCase()
  const folded = small.length === 1 ? small : plain
  letters.set(char, folded)
  return folded
}

// fold makes alike what a search takes for the same. What comes out has a character for each that went in, so that a place
// in the one is that place in the other.
export function fold(text) {
  if (!/[^ -~\s]/.test(text)) return text.toLowerCase()
  let folded = ''
  for (let i = 0; i < text.length; i++) folded += letter(text[i])
  return folded
}

// ---- what a page says

const NOTHING = { text: '', pieces: [], roots: [] }

// readPage reads what shows in some parts of the page, one after the other: {text, pieces, roots}. The text is folded, a line
// break stands between two blocks, and a run of blanks is one. A piece says which node its words are of: {at, node, from}, at
// where it begins in the text, from where in the node. roots are the shadow roots that were read.
export function readPage(parts) {
  const out = []
  const pieces = []
  const roots = []
  let at = 0
  let last = '\n' // the text's last character
  const put = (text) => {
    out.push(text)
    at += text.length
    last = text[text.length - 1]
  }
  const breakLine = () => {
    if (last !== '\n') put('\n')
  }
  const read = (node, lines) => {
    const text = fold(node.data)
    let from = 0
    for (const blank of [...text.matchAll(/\s+/g), null]) {
      const to = blank ? blank.index : text.length
      if (to > from) {
        pieces.push({ at, node, from })
        put(text.slice(from, to))
      }
      if (!blank) return
      if (lines && blank[0].includes('\n')) breakLine()
      else if (last !== '\n' && last !== ' ') {
        pieces.push({ at, node, from: to })
        put(' ')
      }
      from = to + blank[0].length
    }
  }
  const walk = (el) => {
    if (el.matches(UNREAD)) return
    const { display, visibility, whiteSpace } = getComputedStyle(el)
    if (display === 'none') return
    // What a slot shows stands elsewhere in the page: no range goes from the one into the other.
    const root = el.shadowRoot
    const slot = el.localName === 'slot' && el.getRootNode() !== document
    const block = root || slot || (display !== 'inline' && display !== 'contents')
    if (root) roots.push(root)
    if (block) breakLine()
    for (const child of slot ? el.assignedNodes({ flatten: true }) : (root ?? el).childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE) walk(child)
      else if (child.nodeType === Node.TEXT_NODE && visibility !== 'hidden') read(child, /^(pre|break)/.test(whiteSpace))
    }
    if (block || el.tagName === 'BR') breakLine()
  }
  for (const part of parts) {
    breakLine()
    walk(part)
  }
  return { text: out.join(''), pieces, roots }
}

// findIn is every place in a page's text that has the words, up to most of them: {at, length}.
export function findIn({ text }, words, most = MOST_FOUND) {
  const looked = fold(words).replace(/\s+/g, ' ')
  if (!looked.trim()) return []
  const found = []
  for (let at = text.indexOf(looked); at >= 0 && found.length < most; at = text.indexOf(looked, at + looked.length)) {
    found.push({ at, length: looked.length })
  }
  return found
}

// rangeOf is a place in a page's text as the browser takes it, to draw it or to go to it.
export function rangeOf({ pieces }, { at, length }) {
  const range = document.createRange()
  const [start, end] = [pieceAt(pieces, at), pieceAt(pieces, at + length - 1)]
  range.setStart(start.node, start.from + at - start.at)
  range.setEnd(end.node, end.from + at + length - end.at)
  return range
}

function pieceAt(pieces, at) {
  let [low, high] = [0, pieces.length - 1]
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (pieces[middle].at <= at) low = middle
    else high = middle - 1
  }
  return pieces[low]
}

// markedWords are the words that the person marked in the page, when they stand on one line, and where they begin:
// {words, node, offset}, else null.
export function markedWords() {
  const marked = document.getSelection()
  const words = marked?.toString().trim()
  if (!words || words.length > LONGEST || words.includes('\n')) return null
  const { startContainer: node, startOffset: offset } = marked.getRangeAt(0)
  return node.nodeType === Node.TEXT_NODE ? { words, node, offset } : null
}

// ---- where it stands

const ABOVE = 56 // px that stay free over the words, where a box may hold the name of what scrolls by
const BESIDE = 24 // and on the other sides

const inside = (at, room) => at[0] >= room[0] && at[1] <= room[1]
const above = (node) => node.assignedSlot ?? node.parentElement ?? node.getRootNode().host ?? null

// scrolls says on which sides what an element holds can be moved by hand.
function scrolls(box) {
  const { overflowX, overflowY } = getComputedStyle(box)
  const whole = box === document.scrollingElement // the page itself scrolls unless it says that it does not
  const can = (overflow) => (whole ? !/^(hidden|clip)$/.test(overflow) : /^(auto|scroll)$/.test(overflow))
  return [can(overflowX) && box.scrollWidth > box.clientWidth, can(overflowY) && box.scrollHeight > box.clientHeight]
}

// bringTo scrolls to a place in the page's words, and only where it is out of sight. It moves the boxes that scroll, and no
// other: the browser's own way to it (scrollIntoView) moves what is only cut off, too, as the frame around the app's docks
// is, and the page would stay askew.
export function bringTo(range) {
  for (let box = above(range.startContainer); box; box = above(box)) {
    const [across, down] = scrolls(box)
    if (!across && !down) continue
    const whole = box === document.scrollingElement
    const room = whole ? new DOMRect(0, 0, window.innerWidth, window.innerHeight) : box.getBoundingClientRect()
    // What is measured is on the screen, what is scrolled in the page's own pixels.
    const zoom = (!whole && room.height / box.offsetHeight) || 1
    if (down) {
      const at = range.getBoundingClientRect()
      if (!inside([at.top, at.bottom], [room.top + ABOVE, room.bottom - BESIDE])) box.scrollTop += (at.top + at.bottom - room.top - room.bottom) / 2 / zoom
    }
    if (across) {
      const at = range.getBoundingClientRect()
      if (inside([at.left, at.right], [room.left + BESIDE, room.right - BESIDE])) continue
      // Back at the line's beginning where the words fit from there: one reads a line from its start.
      const from = at.right - room.left + box.scrollLeft * zoom
      box.scrollLeft = from <= room.width - BESIDE ? 0 : box.scrollLeft + (at.left + at.right - room.left - room.right) / 2 / zoom
    }
  }
}

// A match has a ground of its own, so that it can be read on whatever it stands: on a page, on glass.
const LIT = `
::highlight(found) { background-color: color-mix(in srgb, var(--fd-term-yellow) 38%, var(--fd-module)); color: var(--fd-ink-strong) }
::highlight(found-here) { background-color: var(--fd-term-yellow); color: var(--fd-glass) }`
let lit = null // {rule, all, here}: the rule, and the two sets of places that it draws

// light draws the matches in the page and in the shadow roots that were read: in WebKit each has the rule for itself. The
// sets stay the same ones, for WebKit draws anew what comes into a set and goes from it, and leaves what was in a set that
// another takes the place of. A webview too old to draw them marks the one that one is at.
function light(all, here, roots) {
  if (typeof Highlight === 'undefined') {
    if (here) document.getSelection()?.setBaseAndExtent(here.startContainer, here.startOffset, here.endContainer, here.endOffset)
    return
  }
  if (!lit) {
    lit = { rule: new CSSStyleSheet(), all: new Highlight(), here: new Highlight() }
    lit.rule.replaceSync(LIT)
    lit.here.priority = 1
    CSS.highlights.set('found', lit.all)
    CSS.highlights.set('found-here', lit.here)
  }
  for (const root of [document, ...roots]) {
    if (!root.adoptedStyleSheets.includes(lit.rule)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, lit.rule]
  }
  lit.all.clear()
  lit.here.clear()
  for (const range of all) lit.all.add(range)
  if (here) lit.here.add(here)
}

// ---- the search

// Finder looks for words in the page around it and goes from one place that has them to the next. What the page changes
// meanwhile is read again, so that a run at work, or a list that loads, keeps its matches right: changed hears of that.
export class Finder {
  words = ''
  count = 0 // the places that have them; MOST_FOUND may be more
  at = -1 // which of them one is at, from 0; -1: at none
  spot = null // where that one stands on the screen
  #root
  #parts
  #changed
  #page = NOTHING
  #matches = []
  #place = null // where one is, {node, offset}: the page's text may be read anew
  #watch = null
  #stale = true // the page has changed since it was read, or was not read yet
  #due

  // root is what may change; parts are its elements that are read, in this order, the one in use first.
  constructor(root, parts = () => [root], changed = () => {}) {
    this.#root = root
    this.#parts = parts
    this.#changed = changed
  }

  // from says where one is: a search goes on from there.
  from({ node, offset }) {
    this.#place = { node, offset }
  }

  // look looks for words. One is at none of the places until one goes there.
  look(words) {
    this.words = words
    if (words.trim()) this.#fresh()
    this.#matches = findIn(this.#page, words)
    this.#lit(-1)
  }

  // go goes to a place that has them, and says whether there is one: the first one from where one is ('here'), the one
  // after it ('next') or before it ('before'), the 'first' or the 'last' of the page.
  go(to) {
    if (this.#watch && this.#fresh()) this.#again()
    const at = this.#which(to)
    const match = this.#matches[at]
    if (!match) return false
    const range = rangeOf(this.#page, match)
    this.#place = { node: range.startContainer, offset: range.startOffset }
    bringTo(range)
    this.#lit(at)
    return true
  }

  // leave is at none of them any more, for a search that goes on elsewhere.
  leave() {
    this.#place = null
    this.#lit(-1)
  }

  // close ends it. As in a browser, the words that one was at stay marked.
  close() {
    if (this.#watch && this.#fresh()) this.#again()
    const here = this.at < 0 ? null : rangeOf(this.#page, this.#matches[this.at])
    clearTimeout(this.#due)
    this.#due = undefined
    this.#watch?.disconnect()
    this.#watch = null
    this.#stale = true
    this.#page = NOTHING
    this.#matches = []
    this.#place = null
    this.#lit(-1)
    if (!here) return
    const marked = document.getSelection()
    marked?.removeAllRanges()
    marked?.addRange(here)
  }

  // fresh has the page as it is now, and says whether it was read anew for that. A place in a page that has changed since
  // may be past the end of its words.
  #fresh() {
    if (this.#watch) this.#hear(this.#watch.takeRecords())
    else this.#follow()
    if (!this.#stale) return false
    this.#stale = false
    this.#page = readPage(this.#parts())
    for (const root of this.#page.roots) this.#watch.observe(root, CHANGES)
    return true
  }

  // follow hears of what changes in the page.
  #follow() {
    this.#watch = new MutationObserver((records) => {
      this.#hear(records)
      if (this.#stale && this.#due === undefined) this.#rest(REST)
    })
    this.#watch.observe(this.#root, CHANGES)
  }

  #hear(records) {
    this.#stale ||= records.some(({ target }) => !(target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement)?.closest(NEVER))
  }

  // rest waits before the next reading: a large page that changes all the time is read less often.
  #rest(ms) {
    this.#due = setTimeout(() => {
      this.#due = undefined
      const began = performance.now()
      if (!this.#fresh()) return
      this.#again()
      this.#changed()
      this.#rest(Math.max(REST, 10 * (performance.now() - began)))
    }, ms)
  }

  // again finds the words in a page that was read anew. One stays at the place one was at, or, when that is gone, at none.
  #again() {
    const at = this.at < 0 ? -1 : this.#where()
    this.#matches = findIn(this.#page, this.words)
    this.#lit(at < 0 ? -1 : this.#matches.findIndex((match) => match.at === at))
  }

  // where is where in the text one is; -1 when that is nowhere.
  #where() {
    if (!this.#place) return -1
    const { node } = this.#place
    const offset = Math.min(this.#place.offset, node.length)
    const piece = this.#page.pieces.findLast((one) => one.node === node && one.from <= offset)
    return piece ? piece.at + offset - piece.from : -1
  }

  #which(to) {
    const all = this.#matches
    if (to === 'first') return 0
    if (to === 'last') return all.length - 1
    const from = this.#where()
    if (to === 'before') return from < 0 ? all.length - 1 : all.findLastIndex((match) => match.at < from)
    if (from < 0) return this.#inSight()
    if (to === 'next') return all.findIndex((match) => match.at > from)
    return Math.max(0, all.findIndex((match) => match.at >= from))
  }

  // inSight is the first match in the part in use that shows, or stands below what shows, and else the first there is.
  #inSight() {
    const [part] = this.#parts()
    if (!part) return 0
    const { top } = part.getBoundingClientRect()
    const at = this.#matches.slice(0, 200).findIndex((match) => {
      const range = rangeOf(this.#page, match)
      return part.contains(range.startContainer) && range.getBoundingClientRect().bottom > Math.max(0, top)
    })
    return Math.max(0, at)
  }

  #lit(at) {
    const all = this.#matches.map((match) => rangeOf(this.#page, match))
    light(all, all[at] ?? null, this.#page.roots)
    this.count = all.length
    this.at = all[at] ? at : -1
    this.spot = all[at]?.getBoundingClientRect() ?? null
  }
}

// ---- an extension's page, for the app that asks

let finder = null

const share = (value, all) => Math.min(1, Math.max(0, value / all))

// answerFind answers page.find: {words, to}, to as Finder.go has it, or none for one that is at none of them; {over} ends the
// search. It says {count, at, went}, and spot, where the one that one is at stands, as shares of the page's width and height.
export function answerFind({ words = '', to = '', over = false }) {
  if (over) {
    finder?.close()
    finder = null
    return {}
  }
  if (!finder) {
    finder = new Finder(document.body)
    const marked = markedWords()
    if (marked) finder.from(marked)
  }
  if (words !== finder.words) finder.look(words)
  if (to === 'none') finder.leave()
  const went = !!to && to !== 'none' && finder.go(to)
  const { count, at, spot } = finder
  const [width, height] = [window.innerWidth, window.innerHeight]
  return {
    count,
    at,
    went,
    spot: spot && { left: share(spot.left, width), right: share(spot.right, width), top: share(spot.top, height), bottom: share(spot.bottom, height) },
  }
}
