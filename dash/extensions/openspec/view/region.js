// region.js: a part of the page that shows words of a file of the change, such as a requirement, a paper or some tasks:
// what it says as one text, and where each word of that stands on the page.

// What stands in such a part and is none of its words: what the page itself says there.
const BESIDE = 'button, fd-badge, fd-icon, .aloud, .pinned, .fault, .was, .fd-caption, [data-aside]'
const GONE = 'del, .went, [data-how="gone"]' // what the change takes away
const INLINE = /^(?:A|B|CODE|DEL|EM|I|INS|KBD|MARK|S|SPAN|STRONG|SUB|SUP)$/

const lineOf = (node) => {
  let el = node.parentElement
  while (INLINE.test(el.tagName)) el = el.parentElement
  return el
}

export class Region {
  // all has it with the words too that the change takes away.
  constructor(el, { all = false } = {}) {
    Object.assign(this, { el, text: '', parts: [] }) // parts are the texts on the page with where each begins: {node, at}
    const without = all ? BESIDE : `${BESIDE}, ${GONE}`
    const takes = (node) => (node.nodeType === Node.TEXT_NODE ? (node.data ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) : node.matches(without) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP)
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, takes)
    let line = null
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const own = lineOf(node)
      if (line && own !== line && !/\s$/.test(this.text)) this.text += '\n'
      line = own
      this.parts.push({ node, at: this.text.length })
      this.text += node.data
    }
  }

  get file() {
    return this.el.dataset.said
  }
  get requirement() {
    return this.el.dataset.requirement ?? ''
  }

  // spotOf is where a point of the page is in the text. One beside its words is where the next of them begins.
  spotOf(node, offset) {
    const own = this.parts.find((part) => part.node === node)
    if (own) return own.at + offset
    const point = document.createRange()
    point.setStart(node, offset)
    return this.parts.find((part) => point.comparePoint(part.node, 0) >= 0)?.at ?? this.text.length
  }

  // pointAt is the place of the page for one in the text: {node, offset}. Between two parts it is the end of the one before
  // for an end, and else the beginning of the next. null where it has no words.
  pointAt(spot, { end = false } = {}) {
    const { parts } = this
    if (!parts.length) return null
    const part = (end ? parts.findLast(({ at }) => at < spot) : parts.find(({ at, node }) => spot < at + node.data.length)) ?? parts.at(end ? 0 : -1)
    return { node: part.node, offset: Math.max(0, Math.min(part.node.data.length, spot - part.at)) }
  }

  rangeOf({ from, to }) {
    const range = document.createRange()
    const [start, end] = [this.pointAt(from), this.pointAt(to, { end: true })]
    range.setStart(start.node, start.offset)
    range.setEnd(end.node, end.offset)
    return range
  }
}

export const regionsIn = (root) => [...root.querySelectorAll('[data-said]')]
