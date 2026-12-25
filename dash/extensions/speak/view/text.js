// text.js: a text that is written in place: what it says, where in it the hands are, and words that stand out in it.

// shown is a line's text as the page has it: where a file breaks a row there is a space, so that each letter stays where it
// is.
export const shown = (text) => text.replaceAll('\n', ' ')

// changed is what became of a text: the letters from..to gave way to others.
export function changed(was, now) {
  const least = Math.min(was.length, now.length)
  let from = 0
  while (from < least && was[from] === now[from]) from++
  let end = 0
  while (end < least - from && was.at(-1 - end) === now.at(-1 - end)) end++
  return { from, to: was.length - end, text: now.slice(from, now.length - end) }
}

// marked is what is marked in an element, {from, to}, both the same for a caret; null where it is somewhere else.
export function marked(el) {
  const selection = getSelection()
  const range = selection.rangeCount ? selection.getRangeAt(0) : null
  if (!range || !el.contains(range.startContainer) || !el.contains(range.endContainer)) return null
  const before = document.createRange()
  before.selectNodeContents(el)
  before.setEnd(range.startContainer, range.startOffset)
  const from = before.toString().length
  return { from, to: from + range.toString().length }
}

// rangeOf is a part of its text, for the page to mark or to measure.
export function rangeOf(el, from, to) {
  const range = document.createRange()
  range.selectNodeContents(el)
  range.collapse(false)
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let at = 0
  let begun = false
  while (texts.nextNode()) {
    const { currentNode: node } = texts
    const end = at + node.length
    if (!begun && from <= end) {
      range.setStart(node, from - at)
      begun = true
    }
    if (to <= end) {
      range.setEnd(node, to - at)
      break
    }
    at = end
  }
  return range
}

// wordOf is the part of a text that a word's mark stands for, without the signs around it.
export function wordOf(el, { at, end }) {
  const [, before, word] = el.textContent.slice(at, end).match(/^([^\p{L}\p{N}]*)([\s\S]*?)[^\p{L}\p{N}]*$/u)
  return word ? rangeOf(el, at + before.length, at + before.length + word.length) : rangeOf(el, at, end)
}

export function mark(el, from, to = from) {
  el.focus({ preventScroll: true })
  const selection = getSelection()
  selection.removeAllRanges()
  selection.addRange(rangeOf(el, from, to))
}

// put gives an element its text where it has another one, and leaves the hands where they were.
export function put(el, text) {
  // What a browser leaves in one that was emptied would take the place of its hint.
  if (el.textContent === text && (text || !el.firstChild)) return
  const at = el === document.activeElement ? marked(el) : null
  el.textContent = text
  if (at) mark(el, Math.min(at.from, text.length), Math.min(at.to, text.length))
}

// letterAt is the letter of a text at a point of the page, or null where it has none.
export function letterAt(el, { clientX, clientY }) {
  const { node, offset } = spotAt(clientX, clientY)
  if (!node || !el.contains(node)) return null
  const before = document.createRange()
  before.selectNodeContents(el)
  before.setEnd(node, offset)
  return before.toString().length
}

// spotAt is the place between two letters at a point: {node, offset}. The WebKit of macOS 15 knows it only by the older of
// the two names that browsers have for it.
function spotAt(x, y) {
  if (document.caretPositionFromPoint) {
    const spot = document.caretPositionFromPoint(x, y)
    return { node: spot?.offsetNode, offset: spot?.offset }
  }
  const range = document.caretRangeFromPoint(x, y)
  return { node: range?.startContainer, offset: range?.startOffset }
}

// rowsAt says whether the caret is in the first row of a text that has several, and in its last one, and how far along.
export function rowsAt(el) {
  const box = el.getBoundingClientRect()
  const range = getSelection().getRangeAt(0)
  const at = range.getClientRects()[0]
  // Before the first letter, and in an empty one, a caret has no place of its own.
  if (!at) return { first: true, last: !el.textContent, x: box.left }
  const high = parseFloat(getComputedStyle(el).lineHeight) || at.height
  return { first: at.top - box.top < high / 2, last: box.bottom - at.bottom < high / 2, x: at.left }
}

// markNear puts the caret in the first or the last row of a text, as near to a place as it goes.
export function markNear(el, x, last) {
  const box = el.getBoundingClientRect()
  const high = parseFloat(getComputedStyle(el).lineHeight)
  const clientX = Math.max(box.left + 1, Math.min(x, box.right - 1))
  const clientY = last ? box.bottom - high / 2 : box.top + high / 2
  return mark(el, letterAt(el, { clientX, clientY }) ?? (last ? el.textContent.length : 0))
}

// light has words stand out: those that are said now ("said"), or whose sound the voices guessed ("guessed").
const lights = new Map()
export function light(name, ranges) {
  if (!globalThis.Highlight || !globalThis.CSS?.highlights) return
  if (!lights.has(name)) {
    lights.set(name, new Highlight())
    CSS.highlights.set(name, lights.get(name))
  }
  const one = lights.get(name)
  one.clear()
  for (const range of ranges) one.add(range)
}
