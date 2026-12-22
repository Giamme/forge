// frame.js: draws a frame of a board on the canvas. The page's HTML becomes elements of a shadow root, with
// its own stylesheets, so that many frames share one document: they are looked at, measured and changed
// without a window each. Nothing of a page runs here: Play shows it in a window of its own (play.js).
import * as css from '../doc/css.js'
import { decode, elements, find, value, walk } from '../doc/markup.js'

const SVG = 'http://www.w3.org/2000/svg'
const HTML = 'http://www.w3.org/1999/xhtml'
// These stand in the page for the sake of selectors that count (p:first-child), with nothing in them.
const EMPTY = new Set(['script', 'style', 'link', 'meta', 'base', 'template', 'noscript', 'title', 'head'])
// These show only their box.
const BOXES = new Set(['iframe', 'object', 'embed', 'portal', 'fencedframe'])
const BOX_ATTRS = /^(class|id|style|width|height|title|hidden|data-.*)$/
const LEFT_OUT = /^(on.*|autofocus|autoplay|contenteditable|srcdoc|nonce|ping|is|slot|tabindex|controls)$/
const FOCUS = new Set(['a', 'button', 'input', 'select', 'textarea', 'summary', 'area', 'audio', 'video'])
const NONE = { attrs: [] }
const LOADS = { src: /^(img|input|source|video|audio|track|image)$/, poster: /^video$/, href: /^(image|use|feimage)$/, 'xlink:href': /^(image|use|feimage)$/ }

// The frame's box is its window: nothing comes in from the page around it but its size, what is fixed stands
// in it, and what moves is shown where it ends. Every element can be pointed at, one the page lets clicks
// through as well.
const BASE = `
.design-view {
  all: initial;
  direction: ltr;
  display: block;
  position: relative;
  overflow: hidden;
  contain: strict;
}
.design-ground {
  all: initial;
  position: absolute;
  inset: 0;
  z-index: -2147483648;
  background-color: Canvas;
}
html { display: flow-root }
`
const STILL = `
*, *::before, *::after {
  animation-duration: 0s !important;
  animation-delay: 0s !important;
  transition: none !important;
  scroll-behavior: auto !important;
  pointer-events: auto !important;
}
[data-design~="through"] { overflow: visible !important }
[data-design~="held"] { visibility: hidden !important }
`

const made = new Map() // css -> CSSStyleSheet
function sheetOf(text) {
  let sheet = made.get(text)?.deref()
  if (!sheet) {
    sheet = new CSSStyleSheet()
    sheet.replaceSync(text)
    made.set(text, new WeakRef(sheet))
    if (made.size > 400) for (const [key, ref] of made) if (!ref.deref()) made.delete(key)
  }
  return sheet
}

// within gives the path in the board that an address in one of its files leads to; null when it leads out.
export function within(from, address) {
  const plain = address.trim()
  if (!plain || /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(plain)) return null
  const parts = from.split('/').slice(0, -1)
  for (const part of plain.replace(/[?#].*$/, '').split('/')) {
    if (part === '..') {
      if (!parts.length) return null
      parts.pop()
    } else if (part && part !== '.') parts.push(part)
  }
  try {
    return decodeURIComponent(parts.join('/'))
  } catch {
    return null
  }
}

// addressIn makes an address in a file one that loads from the canvas.
const addressIn = (board, from) => (address) => {
  const path = within(from, address)
  return path === null ? address : board.address(path)
}

const read = new Map() // the text of a <style> -> its rules
function rulesIn(text) {
  let items = read.get(text)
  if (!items) {
    if (read.size > 200) read.clear()
    read.set(text, (items = css.parse(text).items))
  }
  return items
}

// sheetsOf lists a page's stylesheets in the order they weigh: {path, node, text, items, media}. A linked one
// has its path, a <style> its node in the page. uses takes what was read of the board, a file that is not
// there as well.
export function sheetsOf(board, page, file, uses = []) {
  const list = []
  for (const node of walk(page.root)) {
    if (node.type !== 'element' || node.svg) continue
    if (node.tag === 'style') {
      const text = page.text.slice(node.open, node.close)
      list.push({ path: null, node, from: file, text, items: rulesIn(text), media: value(node, 'media') ?? '' })
    } else if (node.tag === 'link' && /\bstylesheet\b/i.test(value(node, 'rel') ?? '') && !/\balternate\b/i.test(value(node, 'rel'))) {
      const path = within(file, value(node, 'href') ?? '')
      const sheet = path && board.sheet(path)
      if (path) uses.push([path, sheet?.text ?? null])
      if (sheet) list.push({ path, node: null, from: path, ...sheet, media: value(node, 'media') ?? '' })
    }
  }
  return list
}

// Fonts belong to the document, whatever tree uses them: each view gives its own, once each.
const fonts = new Map() // view -> [text]
let fontSheet = null
function useFonts(view, list) {
  if ((fonts.get(view) ?? []).join() === list.join()) return
  if (list.length) fonts.set(view, list)
  else fonts.delete(view)
  if (!fontSheet) document.adoptedStyleSheets = [...document.adoptedStyleSheets, (fontSheet = new CSSStyleSheet())]
  fontSheet.replaceSync([...new Set([...fonts.values()].flat())].join('\n'))
}

export class FrameView {
  // host is the element the frame is drawn in.
  constructor(host) {
    this.host = host
    this.root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
    this.view = document.createElement('div')
    this.view.className = 'design-view'
    this.ground = document.createElement('div')
    this.ground.className = 'design-ground'
    this.root.replaceChildren(this.view)
    this.els = new Map() // key -> element
    this.keys = new WeakMap() // element -> key
    this.said = new WeakMap() // element -> its attributes, as they were set
    this.states = new Map() // key -> 'hover' and the like
    this.rem = 16
    this.page = null
  }

  // draw shows a page of a board: file is its path, env its {width, height, scheme}.
  draw(board, file, env) {
    const page = board.page(file)
    const { width, height, scheme = 'light' } = env
    if (this.width !== width || this.height !== height || this.scheme !== scheme || this.sized !== this.rem) {
      Object.assign(this, { width, height, scheme, sized: this.rem })
      const [vw, vh] = [width / 100, height / 100]
      Object.assign(this.view.style, { width: `${width}px`, height: `${height}px` })
      for (const [name, size] of Object.entries({ vw, vh, vmin: Math.min(vw, vh), vmax: Math.max(vw, vh), rem: this.rem })) this.view.style.setProperty(`--design-${name}`, `${size}px`)
    }
    this.missing = !page
    if (!page) {
      this.page = this.drawn = null
      this.view.replaceChildren()
      this.root.adoptedStyleSheets = [sheetOf(BASE)]
      return
    }
    // Nothing it was drawn from says anything else now.
    const size = `${width} ${height} ${scheme}`
    const { drawn } = this
    if (drawn && page === this.page && board === this.board && this.stamp === board.assets && drawn.size === size && drawn.uses.every(([path, text]) => board.text(path) === text)) return
    this.uses = []
    const env2 = { width, height, scheme }
    this.sheets = sheetsOf(board, page, file, this.uses)
    const loaded = []
    const texts = this.sheets
      .filter((sheet) => css.media(sheet.media, env2))
      .map((sheet) => {
        const { css: text, fonts: own } = this.scoped(board, sheet, env2)
        loaded.push(...own)
        return text
      })
    const schemes = value(find(page.root, (n) => n.tag === 'meta' && value(n, 'name') === 'color-scheme') ?? NONE, 'content')
    if (schemes) texts.unshift(`html { ${css.scopedDecl({ name: 'color-scheme', value: schemes }, env2)} }`)
    const adopted = [BASE, ...texts, STILL].map(sheetOf)
    const now = this.root.adoptedStyleSheets
    if (adopted.length !== now.length || adopted.some((sheet, i) => sheet !== now[i])) this.root.adoptedStyleSheets = adopted
    useFonts(this, loaded)
    if (page !== this.page || board !== this.board || this.stamp !== board.assets) this.build(board, page, file, env2)
    Object.assign(this, { board, file, page, stamp: board.assets, drawn: { size, uses: this.uses } })
    this.settle()
  }

  scoped(board, sheet, env) {
    const url = addressIn(board, sheet.from)
    const answers = css.queries(sheet).map((query) => (css.media(query, env) ? 1 : 0))
    const imports = sheet.items.some((item) => item.name === 'import')
    const key = `${sheet.from}|${answers.join('')}|${env.scheme}`
    // One text means the same to every frame that gives the same answers.
    const kept = !imports && !/url\(/i.test(sheet.text) && scopedTexts.get(sheet.text)
    if (kept?.has(key)) return kept.get(key)
    const imported = (from) => (address) => {
      const path = within(from, address)
      const text = path && board.text(path)
      if (path) this.uses.push([path, text])
      return text ? { text, url: addressIn(board, path), sheet: imported(path) } : null
    }
    const out = css.scoped(sheet.text, env, { url, sheet: imported(sheet.from) })
    if (!imports) {
      if (scopedTexts.size > 300) scopedTexts.clear()
      if (!scopedTexts.has(sheet.text)) scopedTexts.set(sheet.text, new Map())
      scopedTexts.get(sheet.text).set(key, out)
    }
    return out
  }

  // ---- the elements

  build(board, page, file, env) {
    const tools = { page, env, url: addressIn(board, file), seen: new Set() }
    const html = whole(page)
    const [head, body] = html.children
    this.html = this.element(html, tools)
    this.html.classList.add('design-root')
    this.body = this.element(body, tools)
    place(this.html, [this.element(head, tools), this.body])
    this.fill(this.body, body, tools)
    place(this.view, [this.html, this.ground])
    for (const key of this.els.keys()) if (!tools.seen.has(key)) this.els.delete(key)
  }

  element(node, tools) {
    const { key, tag } = node
    const ns = node.svg ? SVG : HTML
    let el = this.els.get(key)
    if (!el || el.localName !== tag || el.namespaceURI !== ns) {
      try {
        el = document.createElementNS(ns, tag)
      } catch {
        el = document.createElementNS(ns, 'span') // a tag no element can have
      }
      this.els.set(key, el)
      this.keys.set(el, key)
    }
    tools.seen.add(key)
    this.dress(el, node, tools)
    return el
  }

  // dress gives an element the attributes its tag has in the file, but for what would run, move or take the
  // keys, and with addresses that load from here.
  dress(el, { key, attrs }, { env, url }) {
    const tag = el.localName
    const list = []
    for (const a of attrs) {
      if (LEFT_OUT.test(a.name) || EMPTY.has(tag) || (BOXES.has(tag) && !BOX_ATTRS.test(a.name))) continue
      let to = a.value
      if (a.name === 'style') to = css.inline(a.value).items.filter((item) => item.kind === 'decl').map((decl) => css.scopedDecl(decl, env, url)).join(' ')
      else if (LOADS[a.name]?.test(tag.toLowerCase())) to = url(a.value)
      else if (a.name === 'srcset') to = a.value.replace(/(^|,\s+)([^\s,]+)/g, (_, before, address) => before + url(address))
      list.push([a.source, to])
    }
    if (FOCUS.has(tag) || attrs.some((a) => a.name === 'tabindex')) list.push(['tabindex', '-1'])
    const states = this.states.get(key)
    if (states) list.push(['data-design', states])
    const said = JSON.stringify(list)
    if (this.said.get(el) === said) return
    this.said.set(el, said)
    const names = new Set(list.map(([name]) => name))
    for (const a of [...el.attributes]) if (!names.has(a.name)) el.removeAttribute(a.name)
    for (const [name, to] of list) {
      try {
        if (el.getAttribute(name) !== to) el.setAttribute(name, to)
      } catch {
        // a name no attribute can have
      }
    }
    if (tag === 'input') el.checked = el.hasAttribute('checked')
  }

  // fill gives an element what its tag holds in the file.
  fill(el, node, tools) {
    const { page } = tools
    const texts = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE)
    const nodes = []
    for (const child of EMPTY.has(node.tag) || BOXES.has(node.tag) ? [] : childrenOf(node)) {
      if (child.type === 'element') {
        const kid = this.element(child, tools)
        this.fill(kid, child, tools)
        nodes.push(kid)
      } else if (child.type === 'text') {
        let text = decode(page.text.slice(child.start, child.end))
        // The line these start on is not part of what they say.
        if (!nodes.length && /^(pre|textarea|listing)$/.test(node.tag)) text = text.replace(/^\r?\n/, '')
        const said = texts.shift() ?? document.createTextNode('')
        if (said.data !== text) said.data = text
        nodes.push(said)
      }
    }
    place(el, nodes)
  }

  // settle does what a window does for its page: the body's ground fills it, the body's overflow is its own,
  // and rem counts from the page's type size.
  settle() {
    const html = getComputedStyle(this.html)
    const body = getComputedStyle(this.body)
    const rem = parseFloat(html.fontSize)
    if (rem && Math.abs(rem - this.rem) > 0.01) {
      this.rem = rem
      this.view.style.setProperty('--design-rem', `${rem}px`)
    }
    const plain = (style) => style.backgroundImage === 'none' && /^(transparent|rgba\(.*, 0\))$/.test(style.backgroundColor)
    const from = plain(html) ? body : html
    this.ground.style.background = plain(from) ? '' : from.background
    this.ground.style.colorScheme = /\bdark\b/.test(html.colorScheme) ? 'dark' : 'light'
    if (html.overflow === 'visible' && body.overflow !== 'visible') this.pretend(this.keys.get(this.body), 'through')
  }

  // ---- where things are

  el(key) {
    return this.els.get(key) ?? null
  }

  // keyOf is the key of the element of the page that holds el.
  keyOf(el) {
    for (let at = el; at && at !== this.view; at = at.parentElement) {
      const key = this.keys.get(at)
      if (key && this.page?.node(key)) return key
    }
    return null
  }

  // box is where an element is in the frame, in the frame's own pixels; null when it is not shown.
  box(key) {
    const el = this.els.get(key)
    if (!el?.isConnected) return null
    return this.measure(el.getBoundingClientRect(), getComputedStyle(el).display === 'contents' ? around(el) : null)
  }

  measure(rect, instead) {
    const r = instead ?? rect
    if (!r.width && !r.height && !r.x && !r.y) return null
    const outer = this.view.getBoundingClientRect()
    const scale = outer.width / this.width || 1
    return { x: (r.x - outer.x) / scale, y: (r.y - outer.y) / scale, width: r.width / scale, height: r.height / scale }
  }

  style(key) {
    const el = this.els.get(key)
    return el ? getComputedStyle(el) : null
  }

  // under lists the keys of the elements under a point of the window, the one in front first.
  under(x, y) {
    const keys = []
    for (const el of this.root.elementsFromPoint(x, y)) {
      if (!this.keys.has(el)) continue
      const key = this.keyOf(el)
      if (key && !keys.includes(key)) keys.push(key)
    }
    return keys
  }

  // pretend shows an element as it is under the pointer, or in another state; null for as it is.
  pretend(key, state) {
    if ((this.states.get(key) ?? null) === (state ?? null)) return
    if (state) this.states.set(key, state)
    else this.states.delete(key)
    const el = this.els.get(key)
    if (el && state) el.setAttribute('data-design', state)
    else el?.removeAttribute('data-design')
    if (el) this.said.delete(el)
  }

  // forget has an element drawn again as its file has it, after somebody else changed it in the page.
  forget(key) {
    const el = this.els.get(key)
    if (el) this.said.delete(el)
    this.page = this.drawn = null
  }

  stop() {
    useFonts(this, [])
  }
}

const scopedTexts = new Map() // text -> Map(key -> {css, fonts})

// whole is a page as a browser has it: html with a head and a body, written in the file or not.
function whole(page) {
  const made = (tag, more) => ({ type: 'element', key: tag, tag, attrs: [], children: [], ...more })
  const top = page.root.children
  const html = elements(page.root).find((n) => n.tag === 'html') ?? made('html', { children: top })
  const kids = elements(html)
  const head = kids.find((n) => n.tag === 'head') ?? made('head')
  const isHead = (n) => n === head || n.type === 'doctype' || (n.type === 'element' && /^(title|meta|link|base)$/.test(n.tag))
  // What a file without a body tag holds is its body's: the page's own key stands for it.
  const body = kids.find((n) => n.tag === 'body') ?? made('body', { key: page.root.key, children: html.children.filter((n) => !isHead(n)) })
  return { ...html, children: [head, body] }
}

// childrenOf is what a node holds, with the tbody that a table's rows stand in, written or not.
function childrenOf(node) {
  if (node.tag !== 'table') return node.children
  const list = []
  let rows = null
  for (const child of node.children) {
    if (child.tag === 'tr') {
      if (!rows) list.push((rows = { type: 'element', key: `${child.key} rows`, tag: 'tbody', attrs: [], children: [] }))
      rows.children.push(child)
    } else {
      if (child.type === 'element') rows = null
      list.push(child)
    }
  }
  return list
}

// place gives an element these children, moving and leaving what is there already.
function place(el, nodes) {
  let at = el.firstChild
  for (const node of nodes) {
    if (node === at) at = at.nextSibling
    else el.insertBefore(node, at)
  }
  while (at) {
    const next = at.nextSibling
    at.remove()
    at = next
  }
}

// around is the box around what an element holds, for one that has no box of its own.
function around(el) {
  const range = document.createRange()
  range.selectNodeContents(el)
  return range.getBoundingClientRect()
}
