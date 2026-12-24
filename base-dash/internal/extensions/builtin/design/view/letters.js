// letters.js: what is chosen of the words of an element on the canvas, said by its letters as doc/faces.js counts them, and
// where those letters stand. The words are drawn in a shadow root, where each browser has its own way to say what is chosen.
import { lettersIn } from '../doc/faces.js'

const isSpace = (letter) => /[ \t\r\n\f]/.test(letter)
// holderOf is the element that a place in the words is in.
export const holderOf = (node) => (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)

// rangeIn is what is chosen in a shadow root. Chrome says it of the root; WebKit, of the document, for a root it is told.
export function rangeIn(root) {
  if (root.getSelection) {
    const own = root.getSelection()
    return own.rangeCount ? own.getRangeAt(0) : null
  }
  const all = window.getSelection()
  try {
    return all.getComposedRanges({ shadowRoots: [root] })[0] ?? null
  } catch {
    return all.getComposedRanges?.(root)[0] ?? null
  }
}

// placeIn is which letters of an element's words are chosen, {from, to}: both the same for a caret. Null for none.
export function placeIn(el) {
  const range = rangeIn(el.getRootNode())
  if (!range || !el.contains(range.startContainer) || !el.contains(range.endContainer)) return null
  const upTo = (node, offset) => {
    const before = document.createRange()
    before.setStart(el, 0)
    before.setEnd(node, offset)
    return lettersIn(before.toString())
  }
  const link = range.collapsed ? holderOf(range.startContainer).closest('a') : null
  return {
    from: upTo(range.startContainer, range.startOffset),
    to: upTo(range.endContainer, range.endOffset),
    link: link && link !== el && el.contains(link) ? { from: upTo(link, 0), to: upTo(link, link.childNodes.length) } : null,
  }
}

// partIn is what a face would be for: what is chosen, or all of the link that only the caret stands in. Null for none.
export function partIn(el) {
  const { from, to, link } = placeIn(el) ?? {}
  return link ?? (to > from ? { from, to } : null)
}

// rangeOf is a part of an element's words as a range of the page that is drawn; a caret goes after the letter before it.
export function rangeOf(el, { from, to }) {
  const range = document.createRange()
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const first = from === to ? Math.max(from - 1, 0) : from
  let n = 0
  while (texts.nextNode()) {
    const { currentNode: text } = texts
    for (let i = 0; i < text.data.length; i++) {
      if (isSpace(text.data[i])) continue
      if (n++ === first) range.setStart(text, i)
      if (n !== Math.max(to, 1)) continue
      range.setEnd(text, i + 1)
      if (from === to) range.collapse(to === 0)
      return range
    }
  }
  return null
}
