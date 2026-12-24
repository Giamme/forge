// words.js: editing the words of an element where they stand on the canvas. While it goes on, the element
// takes the pointer and the keys itself; what it says then goes into its page as a change of those words. Over some
// of them that are chosen stands a bar (chosen.js), for a colour or a link on those alone.
import { chord } from '../~kit/controls.js'
import { removeAll, setHtml } from '../doc/edit.js'
import { isBare, wordsAt } from '../doc/faces.js'
import { escapeAttr, isText, outer, wordsOf } from '../doc/markup.js'
import { retext, squeeze, typed } from '../doc/text.js'
import { partIn, rangeOf } from './letters.js'
import { editable } from './studio.js'

const KEPT = /^(b|i|u|em|strong|s|sub|sup|code|mark|small)$/
const CHORDS = new Set('acvxyzbiu'.split('').concat('backspace', 'delete', 'home', 'end', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'))

const textsOf = ({ children }) => children.filter((kid) => kid.type === 'text')

// isAt says that a press is on a text, or between its lines.
function isAt(text, { clientX: x, clientY: y }) {
  const range = document.createRange()
  range.selectNodeContents(text)
  return [...range.getClientRects()].some((r) => x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 6 && y <= r.bottom + 6)
}

// isRow says that an element puts what is in it in a row, or in a grid. What stands beside a word in bold there is a thing
// of its own, without the space between them: such words go into an element together (doc/faces.js).
export const isRow = (el) => /flex|grid/.test(getComputedStyle(el).display)

// looseOf is which text of an element is to be written when it holds other things too: the one that has the chosen words,
// or that the press is on, or the one there is, such as beside the icon of a button. -1 is none.
function looseOf({ page, node, ...item }, texts, { at, chosen }) {
  const all = textsOf(node)
  const own = wordsOf(page.text, node)
  const has = chosen && wordsAt(page, node, chosen, true)?.text
  return all.indexOf(has ?? (at && own.find((kid) => isAt(texts[all.indexOf(kid)], at))) ?? (editable({ page, node, ...item }) ? own[0] : null))
}

// apart has the words of such a text stand in an element of their own while they are written.
function apart(text) {
  const [, before, words, after] = /^( ?)([^]*?)( ?)$/.exec(text.data)
  const el = document.createElement('design-words')
  text.replaceWith(before, el, after)
  el.append(words)
  return el
}

// editWords starts it. at is the event of the press that asks for it, to put the caret there; all picks all
// the words instead, and chosen a part of them, {from, to} by their letters. stay is how many steps the board had when a
// person went into the words, {from}, and how many of those since were taken back, {undone}: that is done without leaving.
export function editWords(canvas, item, at = null, { all = !at, chosen = null, stay = null } = {}) {
  const { studio } = canvas
  if (studio.readOnly || studio.editing) return
  const { frame, key, view, page, node, file } = item
  const host = canvas.hostOf(frame.id)
  const texts = [...view.el(key).childNodes].filter((n) => n.nodeType === Node.TEXT_NODE)
  const isWhole = isText(page.text, node)
  const loose = isWhole && !(isBare(node) && isRow(view.el(key))) ? null : looseOf(item, texts, { at, chosen })
  if (loose === -1) return
  for (const [i, kid] of textsOf(node).entries()) texts[i].data = squeeze(page.text.slice(kid.start, kid.end), edges(node, kid)).said
  const el = loose === null ? view.el(key) : apart(texts[loose])
  const before = say(el, { view, page })
  const listening = new AbortController()
  const { signal } = listening
  host.removeAttribute('aria-hidden')
  el.contentEditable = 'true'
  el.style.setProperty('white-space', 'pre-wrap', 'important')
  el.style.setProperty('outline', 'none', 'important')
  el.style.setProperty('cursor', 'text', 'important')
  for (const name of ['-webkit-user-select', 'user-select']) el.style.setProperty(name, 'text', 'important')

  const since = stay ?? { from: studio.board.steps.at, undone: 0 }
  // canStep says that a step back, or again, is one of these words, and that nothing was typed since.
  const canStep = (back) => (back ? studio.board.steps.at > since.from : since.undone > 0) && say(el, { view, page }) === before

  // end stops it. keep writes the words down, and takes an element away that says nothing any more. An AI may have
  // changed the page meanwhile: they go where they stand now, in the place of other words it wrote there.
  const end = (keep) => {
    if (signal.aborted) return
    listening.abort()
    studio.editing = null
    canvas.el.removeAttribute('data-editing') // the next press is the canvas's again, however late it is drawn
    view.written = null
    host.setAttribute('aria-hidden', 'true')
    window.getSelection().removeAllRanges()
    const after = say(el, { view, page })
    const html = whole(el, { view, page })
    const edits = keep && after !== before ? (loose === null ? changes(el, { view, page, node }) : html) : null
    view.forget(key)
    if (edits === null) return studio.draw()
    const empty = !after.replace(/&nbsp;|\s/g, '')
    studio.attempt(() =>
      studio.act(empty ? (isWhole ? 'Delete an empty text' : 'Delete words') : `Write "${clip(el.textContent)}"`, (draft) => {
        const now = draft.page(file)
        const there = now?.node(key)
        if (!there) return
        const by = there.open - node.open
        if (empty && isWhole) removeAll(draft, file, [key])
        else if (loose !== null) draft.edit(file, reword(now.text, textsOf(there)[loose], el, html))
        else if (Array.isArray(edits) && now.text.slice(there.open, there.close) === page.text.slice(node.open, node.close)) draft.edit(file, edits.map((edit) => ({ ...edit, start: edit.start + by, end: edit.end + by })))
        else setHtml(draft, file, key, html)
      }),
    )
  }

  el.addEventListener('keydown', (event) => {
    const held = event.ctrlKey || event.metaKey
    const keys = chord(event)
    if (event.key === 'Escape' || (event.key === 'Enter' && held)) {
      event.preventDefault()
      end(true)
      canvas.el.focus({ preventScroll: true })
    } else if (event.key === 'Enter') {
      event.preventDefault()
      document.execCommand('insertLineBreak')
    } else if (event.key === 'Tab') {
      event.preventDefault()
      canvas.chosen?.enter()
    } else if (keys === 'Ctrl K' && partIn(view.el(key))) {
      event.preventDefault()
      canvas.chosen?.ask()
    } else if (keys === 'Ctrl U' && canvas.chosen) {
      event.preventDefault()
      canvas.chosen.face('underline')
    } else if (keys === 'Ctrl Shift X' && canvas.chosen) {
      event.preventDefault()
      canvas.chosen.face('strikeThrough')
    } else if (/^Ctrl (Z|Y|Shift Z)$/.test(keys) && canStep(keys === 'Ctrl Z')) {
      event.preventDefault()
      if (!event.repeat) studio.attempt(() => canvas.chosen.step(keys === 'Ctrl Z'))
    } else if (event.key === ' ' && !held && !event.isComposing && el.closest('button, summary')) {
      // To a browser it presses the button, and no space is written.
      event.preventDefault()
      document.execCommand('insertText', false, ' ')
    } else if ((held || event.altKey) && !CHORDS.has(event.key.toLowerCase())) {
      return // it is not for the words: the page or the app takes it
    }
    event.stopPropagation()
  }, { signal })
  el.addEventListener('keyup', (event) => event.stopPropagation(), { signal })
  el.addEventListener('paste', (event) => {
    event.preventDefault()
    event.stopPropagation()
    document.execCommand('insertText', false, event.clipboardData.getData('text/plain').replace(/\r/g, ''))
  }, { signal })
  for (const name of ['copy', 'cut']) el.addEventListener(name, (event) => event.stopPropagation(), { signal })
  el.addEventListener('input', () => studio.draw('canvas'), { signal })
  // A link in the words leads nowhere while they are written.
  host.shadowRoot.addEventListener('click', (event) => event.preventDefault(), { signal, capture: true })
  document.addEventListener('selectionchange', () => studio.draw('canvas'), { signal })
  window.addEventListener('pointerdown', (event) => {
    if (event.composedPath().includes(el) || event.target.closest?.('[data-wording]')) return
    end(true)
    // The press that ends it does what it does elsewhere.
    if (event.composedPath().includes(canvas.world)) canvas.down(event)
  }, { signal, capture: true })
  window.addEventListener('blur', () => end(true), { signal })

  studio.editing = { frame: frame.id, key, el, stay: since, end }
  view.written = key
  studio.now()
  el.focus({ preventScroll: true })
  const selection = window.getSelection()
  const part = chosen && rangeOf(view.el(key), chosen)
  if (part) return selection.setBaseAndExtent(part.startContainer, part.startOffset, part.endContainer, part.endOffset)
  const caret = !all && at && caretAt(el, at, host.shadowRoot)
  if (caret && el.contains(caret.offsetNode)) selection.setBaseAndExtent(caret.offsetNode, caret.offset, caret.offsetNode, caret.offset)
  else selection.selectAllChildren(el)
}

// caretAt is the place between two letters where a press was: {offsetNode, offset}. The WebKit of macOS 15 cannot say that of
// words in a shadow root. There it is the nearest side of the nearest letter, in the nearest line.
function caretAt(el, { clientX: x, clientY: y }, shadowRoot) {
  if (document.caretPositionFromPoint) return document.caretPositionFromPoint(x, y, { shadowRoots: [shadowRoot] })
  let caret = null
  let least = Infinity
  const letter = document.createRange()
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const { currentNode: offsetNode } = texts
    for (let at = 0; at < offsetNode.length; at++) {
      letter.setStart(offsetNode, at)
      letter.setEnd(offsetNode, at + 1)
      const { left, right, top, bottom } = letter.getBoundingClientRect()
      const far = Math.max(top - y, y - bottom, 0) * 1e4 + Math.max(left - x, x - right, 0)
      if (far >= least) continue
      least = far
      caret = { offsetNode, offset: x > (left + right) / 2 ? at + 1 : at }
    }
  }
  return caret
}

const clip = (text) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > 32 ? `${line.slice(0, 31)}…` : line
}

// edges says where a text of an element is at the start or the end of a line.
function edges({ children }, kid) {
  const i = children.indexOf(kid)
  const breaks = (other) => !other || other.tag === 'br'
  return { first: breaks(children[i - 1]), last: breaks(children[i + 1]) }
}

// say is what the element says now, as HTML: what its page already had in it with the tags it has there, and
// of what the browser put in, the marks a text may have.
function say(el, { view, page }) {
  let html = ''
  for (const child of el.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) html += typed(child.data)
    else if (child.nodeType === Node.ELEMENT_NODE) {
      const known = page.node(view.keys.get(child) ?? '')
      const tag = child.localName
      const inner = say(child, { view, page })
      if (known) html += known.alone ? outer(page.text, known) : `${page.text.slice(known.start, known.open)}${inner}${page.text.slice(known.close, known.end)}`
      else if (tag === 'br') html += '<br />'
      else if (tag === 'strike') html += `<s>${inner}</s>`
      else if (KEPT.test(tag)) html += `<${tag}>${inner}</${tag}>`
      else if (tag === 'span' && face(child)) html += `<span style="${escapeAttr(face(child))}">${inner}</span>`
      else html += /^(div|p|li)$/.test(tag) && html ? `<br />${inner}` : inner
    }
  }
  return html
}

// face is how a <span> that the browser put in has its letters look: not bold, in a bold heading.
const face = ({ style }) => ['font-weight', 'font-style', 'text-decoration-line'].flatMap((name) => (style.getPropertyValue(name) ? [`${name}: ${style.getPropertyValue(name)}`] : [])).join('; ')

// changes are the edits of the page: only of the words that changed when the rest stands as it did, else all
// that the element holds, as HTML.
function changes(el, { view, page, node }) {
  const says = (kid) => squeeze(page.text.slice(kid.start, kid.end), edges(node, kid)).said
  const nodes = [...el.childNodes].filter((n) => n.nodeType === Node.ELEMENT_NODE || n.data)
  const kids = node.children.filter((kid) => (kid.type === 'text' ? says(kid) : kid.type === 'element'))
  const same = (kid, n) => (kid.type === 'text' ? n.nodeType === Node.TEXT_NODE : view.keys.get(n) === kid.key)
  if (nodes.length !== kids.length || !kids.every((kid, i) => same(kid, nodes[i]))) return whole(el, { view, page })
  const edits = []
  for (const [i, kid] of kids.entries()) {
    if (kid.type === 'text') {
      const edit = retext(page.text.slice(kid.start, kid.end), nodes[i].data.replace(i === kids.length - 1 ? /\n+$/ : /$^/, ''), edges(node, kid))
      if (edit) edits.push({ start: kid.start + edit.start, end: kid.start + edit.end, text: edit.text })
      continue
    }
    const was = page.text.slice(kid.open, kid.close)
    const now = say(nodes[i], { view, page })
    if (!kid.alone && now !== was) edits.push({ start: kid.open, end: kid.close, text: now })
  }
  return edits
}

// reword is the edit that has one text of an element say what el does, html being that as HTML. With faces among them the
// words get an element of their own.
function reword(source, kid, el, html) {
  if (!kid) return []
  const text = source.slice(kid.start, kid.end)
  const plain = [...el.childNodes].every((n) => n.nodeType === Node.TEXT_NODE)
  const { start, end, text: to } = plain
    ? (retext(text, el.textContent.trim(), { first: true, last: true }) ?? { start: 0, end: 0, text: '' })
    : { start: /^\s*/.exec(text)[0].length, end: text.trimEnd().length, text: el.childNodes.length > 1 ? `<span>${html}</span>` : html }
  return [{ start: kid.start + start, end: kid.start + end, text: to }]
}

// The browser keeps a break of its own at the end, for the line after it to be written in.
const whole = (el, at) => say(el, at).replace(/(<br \/>)+$/, '')
