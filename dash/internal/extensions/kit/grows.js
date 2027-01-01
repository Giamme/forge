// A box for words is as high as its words: it grows while somebody writes, from its rows up to its max-height, and scrolls
// from there on. CSS has a word for that (field-sizing), which the WebKit of macOS 15 does not know: in Forge's own window a
// box stayed one line high there, however much was written in it. A later one cuts a placeholder of two lines after the
// first. So the box is measured, everywhere alike.
const NO_ROOM = 24 // px: a box's own padding, which is all that a closed pane leaves of it
const ROUNDED = 2 // px: what a box can lack only because a browser says a height in whole pixels

// grow gives a box the height of its words. One in a tab behind another, or in a closed pane, has no width to measure at: it
// keeps the height of its rows until it is shown. While it is measured it has no scroll bar, which would take room from the
// words, and the room under it makes up for what it is lower: a list that is scrolled to its end would jump. The app's own
// boxes have this too (web/src/lib/grows.ts).
export function grow(box) {
  const { style } = box
  Object.assign(style, { marginBottom: `${box.offsetHeight}px`, overflowY: 'hidden', height: 'auto' })
  if (box.clientWidth > NO_ROOM) style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`
  // Only a box at its max-height scrolls. One that is a part of a pixel too low would have a bar for that alone, where bars
  // always show: on Windows, and on a Mac with a mouse.
  const scrolls = box.scrollHeight - box.clientHeight > ROUNDED
  Object.assign(style, { marginBottom: '', overflowY: scrolls ? '' : 'hidden' })
}

const WORDS = 'textarea.fd-words'
const value = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')

// growBoxes does it for every <textarea class="fd-words"> that comes into the page: when somebody writes in it, when the page
// puts words in it, and when it is shown or gets another width. One that somebody pulled to a height of its own stays so, and
// scrolls as any other box does.
export function growBoxes() {
  const given = new WeakMap() // the height that a box has from here
  const widths = new WeakMap()
  const pulled = (box) => box.style.height !== given.get(box)
  const fit = (box) => {
    if (pulled(box)) {
      box.style.overflowY = '' // it can be lower than its words now
      return
    }
    grow(box)
    given.set(box, box.style.height)
  }
  // In the next frame: a box that changes its size while it tells of it is an error to the browser, and the page would say so.
  const sizes = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (target.clientWidth === widths.get(target) && !pulled(target)) continue
      widths.set(target, target.clientWidth)
      requestAnimationFrame(() => fit(target))
    }
  })

  // The page itself tells of another width before it is drawn with it. A box measured a frame later cut its words for a
  // moment, and what stands below it jumped.
  addEventListener('resize', () => {
    for (const box of document.querySelectorAll(WORDS)) {
      if (!given.has(box) || box.clientWidth === widths.get(box)) continue
      widths.set(box, box.clientWidth)
      fit(box)
    }
  })

  const take = (box) => {
    if (given.has(box)) return
    given.set(box, box.style.height)
    widths.set(box, box.clientWidth)
    fit(box)
    sizes.observe(box)
    box.addEventListener('input', () => fit(box))
    // Nothing tells that a page put words into a box, so the box does.
    Object.defineProperty(box, 'value', {
      ...value,
      set(words) {
        value.set.call(box, words)
        fit(box)
      },
    })
  }
  const find = (under) => under.querySelectorAll?.(WORDS).forEach(take)
  new MutationObserver((changes) => {
    for (const { addedNodes } of changes) {
      for (const node of addedNodes) {
        if (node.matches?.(WORDS)) take(node)
        else find(node)
      }
    }
  }).observe(document, { childList: true, subtree: true })
  find(document)
}
