// marking.js: the words that somebody marks to say something about them: with the mouse, or from word to word with the keys.
// Both are the marked words of the browser itself, so that the rest of the page need not know which of them it was.
import { eachWord, wholeAt, wordsAt } from '../read/again.js'
import { Region, regionsIn } from './region.js'

// spotIn is what is marked under root, as a comment has it: {file, requirement, words, before, after}, or null. Words go as a
// whole. Over several requirements it is the first; and where words that the change takes away stand between others, those others.
export function spotIn(root) {
  const marked = getSelection()
  if (!root || !marked?.rangeCount || marked.isCollapsed) return null
  const range = marked.getRangeAt(0)
  for (const el of regionsIn(root)) {
    if (!range.intersectsNode(el)) continue
    for (const all of [false, true]) {
      const region = new Region(el, { all })
      const part = wholeAt(region.text, region.spotOf(range.startContainer, range.startOffset), region.spotOf(range.endContainer, range.endOffset))
      if (part) return { file: region.file, requirement: region.requirement, ...wordsAt(region.text, part.from, part.to) }
    }
  }
  return null
}

const ARROWS = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }
const LINE = 4 // px between which two words still stand on one line

// Walk marks words with the keys. It begins at a requirement, with its name; then an arrow goes to the next word, or to the
// line under it, and with Shift the words before stay marked.
export class Walk {
  constructor(root) {
    this.root = root
    this.at = null // {el, from, to}: the words by their number in a region, from where it began to where it is now
  }

  // begin marks the name of a requirement, or the first word of a paper.
  begin(el) {
    const region = new Region(el)
    const words = eachWord(region.text)
    const name = el.querySelector('header h3')
    const last = name ? words.findLastIndex(({ to }) => to <= region.spotOf(name, name.childNodes.length)) : 0
    this.mark(region, words, 0, Math.max(0, last))
  }

  // go is a key. It says whether the key was one of these.
  go({ key, shiftKey: more }) {
    const way = ARROWS[key]
    if (!way || !this.at) return false
    const { el, from, to } = this.at
    if (!el.isConnected) return false
    const region = new Region(el)
    const words = eachWord(region.text)
    const [by, lines] = way
    const [first, last] = [Math.min(from, to), Math.max(from, to)]
    const start = more ? to : by + lines > 0 ? last : first
    const next = lines ? this.onLine(region, words, start, lines) : start + by
    if (next !== null && words[next]) this.mark(region, words, more ? from : next, next)
    else if (!more) this.leave(el, by + lines)
    return true
  }

  // leave goes on into the next region, or the one before.
  leave(el, by) {
    const all = regionsIn(this.root)
    for (let i = all.indexOf(el) + by; all[i]; i += by) {
      const region = new Region(all[i])
      const words = eachWord(region.text)
      const n = by > 0 ? 0 : words.length - 1
      if (words.length) return this.mark(region, words, n, n)
    }
  }

  // onLine is the word nearest to one on the next line, or on the one before: null where there is none.
  onLine(region, words, n, by) {
    const boxes = words.map((word) => region.rangeOf(word).getClientRects()[0] ?? null)
    const own = boxes[n]
    const isOn = (box) => box && (by > 0 ? box.top > own.top + LINE && box.top >= own.bottom - LINE : box.top < own.top - LINE && box.bottom <= own.top + LINE)
    const over = boxes.filter(isOn)
    if (!over.length) return null
    const line = by > 0 ? Math.min(...over.map(({ top }) => top)) : Math.max(...over.map(({ top }) => top))
    const far = (box) => (isOn(box) && Math.abs(box.top - line) <= LINE ? Math.abs(box.left - own.left) : Infinity)
    return boxes.reduce((near, box, i) => (far(box) < far(boxes[near]) ? i : near), boxes.indexOf(over[0]))
  }

  mark(region, words, from, to) {
    this.at = { el: region.el, from, to }
    const range = region.rangeOf({ from: words[Math.min(from, to)].from, to: words[Math.max(from, to)].to })
    const ends = [range.startContainer, range.startOffset, range.endContainer, range.endOffset]
    getSelection().setBaseAndExtent(...(to < from ? [...ends.slice(2), ...ends.slice(0, 2)] : ends))
    const end = region.rangeOf(words[to]).getBoundingClientRect?.()
    const box = this.root.getBoundingClientRect()
    if (end && end.bottom > box.bottom - 60) this.root.scrollTop += end.bottom - box.bottom + 120
    if (end && end.top < box.top + 20) this.root.scrollTop -= box.top - end.top + 80
  }
}

// under is the place for something of a width right under some words, inside of root, which scrolls: {left, top}. boxes are
// those of the words, one for each line; the last line counts.
export function under(root, boxes, { width, height, end = false }) {
  const line = [...boxes].findLast((box) => box.width > 0)
  if (!line) return null
  const box = root.getBoundingClientRect()
  const left = (end ? line.right - width / 2 : Math.min(...[...boxes].filter((one) => one.width > 0).map((one) => one.left))) - box.left
  const isLow = line.bottom + height + 12 > box.bottom && [...boxes][0].top - height - 12 > box.top
  const top = isLow ? [...boxes][0].top - height - 7 : line.bottom + 7
  return { left: Math.max(8, Math.min(root.clientWidth - width - 8, left)), top: top - box.top + root.scrollTop }
}
