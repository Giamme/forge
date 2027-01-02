// The tip of a thing: the words that stand beside it once the pointer rests there. A page writes them as `data-tip`, with
// the keys that do the same as `data-keys`, or as a plain `title`.
//
// A browser shows a title in letters and colours of its own, and also where every word of it can be read already. So a title
// is taken away while the pointer is over its thing, and shows as any other tip does, where it says more. The app's pages
// have this file too (web/src/lib/tips.ts): there is one kind of tip, whoever made the page.

// How long the pointer rests until a tip shows, so that passing by shows nothing. As somebody goes along a row of keys, the
// next one comes at once: so soon after the one before.
const RESTS = 400
const NEXT = 40
const SOON = 400

// The tip of a thing larger than this stands by the pointer: the middle of a row can be far from it.
const WIDE = 240
const HIGH = 64

// A press on one of these does something of its own, which what is around it says nothing about.
const PRESSED = 'a, button, input, select, textarea, summary, label, [tabindex], [role="option"]'
// But for a row that names the control in it and says what that is for: its tip is the control's too.
const ROW = '[data-tip-within]'
const MENU_IS_OPEN = '[aria-haspopup][aria-expanded="true"]' // and says it all

// watchTips calls show as the tip of something in a window is due, and hide as it goes, until what it returns is called.
//   of, text        the thing, and the words
//   keys, side      as the page wrote them, or undefined
//   box             what the tip stands beside, in the window
// own says of a thing that it shows its tip by itself.
export function watchTips(win, { show, hide, own = () => false }) {
  const doc = win.document
  const titles = new Map() // those taken away, by the thing they stood on
  const quiet = new Set() // the things whose tip was put away by a press: not again before the pointer has left them
  let path = [] // what the pointer is over, from the innermost out
  let tips = [] // what stands on that, in the same order
  let shown = null
  let timer = 0
  let gone = -Infinity // when the last one went
  let at = { x: 0, y: 0 } // where the pointer is
  let byKeys = false // whether the keyboard brought the one that is due or shown

  // ---- the titles

  // What has no name but its title keeps that name meanwhile.
  const take = (el) => {
    const title = el.getAttribute('title')
    if (!title || el.localName === 'iframe') return
    const lent = el.matches(PRESSED) && !el.textContent.trim() && !el.labels?.length && !el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby')
    titles.set(el, { title, lent })
    el.setAttribute('title', '')
    if (lent) el.setAttribute('aria-label', title)
  }
  const forget = (el) => {
    const { title, lent } = titles.get(el) ?? {}
    titles.delete(el)
    if (lent && el.getAttribute('aria-label') === title) el.removeAttribute('aria-label')
    return title
  }
  const giveBack = (el) => {
    const title = forget(el)
    if (el.getAttribute('title') === '') el.setAttribute('title', title)
  }

  // The page goes on writing its titles meanwhile: what it wrote last counts.
  const changes = new win.MutationObserver((records) => {
    const here = records.filter(({ target }) => path.includes(target))
    for (const { target, attributeName } of here) if (attributeName === 'title') forget(target)
    if (here.length) look()
  })
  changes.observe(doc, { subtree: true, attributeFilter: ['title', 'data-tip', 'data-keys'] })
  // What a tip stands beside can go without a word, as a list is told anew.
  const goes = new win.MutationObserver(() => shown && !shown.of.isConnected && away())

  // ---- which one

  const tipOf = (el) => {
    if (el.localName === 'iframe') return null // its title is a name, for who hears the page
    const { tip, keys, tipSide: side } = el.dataset ?? {}
    const text = tip ?? titles.get(el)?.title ?? el.getAttribute('title')
    return text === null ? null : { of: el, text, keys, side }
  }
  // A field in its label is one thing with it: a key that opens a file is a label with an unseen field over it.
  const isKey = (el) => el.matches(PRESSED) && !path.some(({ control }) => control === el) && !el.closest(ROW)
  const tipsOn = () => {
    const found = []
    for (const el of path) {
      if (own(el) || el.matches(MENU_IS_OPEN)) break
      const tip = tipOf(el)
      if (tip?.text) found.push(tip)
      if (tip?.text === '' || isKey(el)) break // an empty one keeps those around it away
    }
    return found
  }
  // What a tip says more than can be read there already: a line in full or not at all, and the keys only with their words.
  const more = (tip) => {
    if (!tip.of.isConnected) return null
    if (tip.keys) return isRead(tip.of, `${tip.text}\n${tip.keys}`) ? null : tip
    const text = tip.text.split('\n').filter((line) => !isRead(tip.of, line)).join('\n')
    return text && { ...tip, text }
  }
  const said = () => { // the innermost that has something left
    for (const [i, tip] of tips.entries()) {
      const left = more(tip)
      if (left && !isNamed(left, tips[i + 1])) return left
    }
    return null
  }
  // The name of a control, where its row has it written beside it and has more to say.
  const isNamed = ({ text, keys }, row) => !keys && !!row?.text && row.of.matches(ROW) && isRead(row.of, text)

  // ---- showing it

  const away = () => {
    win.clearTimeout(timer)
    timer = 0
    if (!shown) return
    shown = null
    gone = win.performance.now()
    goes.disconnect()
    hide()
  }
  const say = (tip) => {
    const { left, top, width, height } = tip.of.getBoundingClientRect()
    const aside = tip.side === 'left' || tip.side === 'right' // at that end of it, however far that is
    const [byX, byY] = [!byKeys && !aside && width > WIDE, !byKeys && height > HIGH]
    if (!shown) goes.observe(doc, { subtree: true, childList: true })
    shown = tip
    show({ ...tip, box: new win.DOMRect(byX ? at.x : left, byY ? at.y - 8 : top, byX ? 0 : width, byY ? 28 : height) })
  }
  const rests = (due) => {
    timer = 0
    const tip = due()
    if (tip && !quiet.has(tip.of)) say(tip)
  }

  // look sees what the pointer is over now.
  function look(event) {
    for (const el of [...titles.keys()]) if (!path.includes(el)) giveBack(el)
    path.forEach(take)
    changes.takeRecords() // those were its own
    tips = tipsOn()
    for (const el of quiet) if (!path.includes(el)) quiet.delete(el)
    const now = shown && said()
    if (now && now.of === shown.of) return void (now.text !== shown.text && say(now))
    away()
    byKeys = false
    const next = win.performance.now() - gone < SOON
    if (tips.length && !event?.buttons) timer = win.setTimeout(rests, next && tips[0].of.offsetWidth <= WIDE ? NEXT : RESTS, said)
  }

  // ---- what is heard

  const moves = (event) => {
    at = { x: event.clientX, y: event.clientY }
  }
  const over = (event) => {
    if (event.pointerType === 'touch') return
    path = event.composedPath().filter((node) => node.nodeType === 1)
    moves(event)
    look(event)
  }
  const leaves = (event) => {
    if (event.relatedTarget) return
    path = []
    look()
  }
  const putAway = () => {
    for (const { of } of tips) quiet.add(of)
    away()
  }
  const scrolls = ({ target }) => shown && target.contains?.(shown.of) && away()
  // Who goes by the keyboard has the tip of what the focus rests on. A plain title is one there only for a key without words:
  // going down a list, each row would lay its own over the next one.
  const focused = ({ target }) => {
    if (!target.matches?.(':focus-visible') || own(target)) return
    const el = target.closest('[data-tip]') ?? (wordsOn(target).trim() ? null : target)
    const row = target.closest(ROW)
    const named = el && row && row !== el ? tipOf(row) : null
    const first = el && tipOf(el)
    const tip = first && named && isNamed(first, named) ? named : first
    if (!tip?.text) return
    away()
    byKeys = true
    timer = win.setTimeout(rests, RESTS, () => more(tip))
  }
  const blurred = () => byKeys && away()

  const heard = [
    [doc, 'pointerover', over],
    [doc, 'pointermove', moves],
    [doc, 'pointerout', leaves],
    [doc, 'focusin', focused],
    [doc, 'focusout', blurred],
    [win, 'pointerdown', putAway],
    [win, 'keydown', putAway],
    [win, 'dragstart', putAway],
    [win, 'wheel', away],
    [win, 'scroll', scrolls],
    [win, 'blur', away],
  ]
  for (const [on, name, hears] of heard) on.addEventListener(name, hears, { capture: true, passive: true })
  return () => {
    for (const [on, name, hears] of heard) on.removeEventListener(name, hears, { capture: true })
    path = []
    look()
    changes.disconnect()
  }
}

// fit makes the words of a tip as wide as their longest line: once they go on in a second one, a browser leaves their box as
// wide as it may be, with nothing at its end. The lines stay as they are: "pretty" ones would be broken anew in WebKit.
export function fit(words) {
  const lines = words.ownerDocument.createRange()
  lines.selectNodeContents(words)
  const wide = words.getBoundingClientRect().width
  const longest = lines.getBoundingClientRect?.().width ?? wide
  if (longest < wide - 1) Object.assign(words.style, { width: `${Math.ceil((words.offsetWidth * longest) / wide) + 1}px`, textWrap: 'wrap' })
}

// ---- what can be read already

const bare = (words) => words.replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase()

// isRead tells that a thing has the words of its tip on it already, each line of it in full: a card with its name under the
// picture, a name that has room.
export function isRead(el, text) {
  const words = wordsOn(el)
  return text.split('\n').every((line) => (bare(line) ? bare(words).includes(bare(line)) : words.includes(line.trim())))
}

// wordsOn are the words to be seen on a thing. A part that is cut short counts for one sign, as what is missing says nothing.
function wordsOn(el) {
  if (isCut(el)) return '…'
  let words = ''
  for (const node of el.childNodes) {
    if (node.nodeType === 3) words += node.data
    else if (node.nodeType === 1 && isSeen(node)) words += wordsOn(node)
  }
  return words
}

function isCut(el) {
  const wide = el.scrollWidth > el.clientWidth
  const high = el.scrollHeight > el.clientHeight + 2 // the tails of its last line
  if (!el.clientWidth || (!wide && !high)) return false
  const { overflowX, webkitLineClamp: lines } = el.ownerDocument.defaultView.getComputedStyle(el)
  return (wide && overflowX !== 'visible') || (high && !!lines && lines !== 'none')
}

// What is only there for a screen reader is one dot large.
const isSeen = (el) => !(el.clientWidth === 1 && el.clientHeight === 1) && (el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true)
