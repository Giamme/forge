// frame.js: draws a frame of a board on the canvas. The page's HTML becomes elements of a shadow root, with
// its own stylesheets, so that many frames share one document: they are looked at, measured and changed
// without a window each. Nothing of a page runs here: Play shows it in a window of its own (play.js).
import { rgba } from '../~kit/controls.js'
import { LOADS } from '../doc/addresses.js'
import { sayersOf, withImports } from '../doc/cascade.js'
import * as css from '../doc/css.js'
import { within } from '../doc/edit.js'
import { nameIn, rootOf } from '../doc/home.js'
import { styleText } from '../doc/links.js'
import { decode, elements, find, value, walk } from '../doc/markup.js'
import { wearing } from '../doc/modes.js'
import { windowOf } from '../doc/reach.js'
import { tokensOf } from '../doc/tokens.js'
import { Sprites } from './sprites.js'

const SVG = 'http://www.w3.org/2000/svg'
const HTML = 'http://www.w3.org/1999/xhtml'
// These stand in the page for the sake of selectors that count (p:first-child), with nothing in them.
const EMPTY = new Set(['script', 'style', 'link', 'meta', 'base', 'template', 'noscript', 'title', 'head'])
// These show only their box.
const BOXES = new Set(['iframe', 'object', 'embed', 'portal', 'fencedframe'])
const BOX_ATTRS = /^(class|id|style|width|height|title|hidden|data-.*)$/
const LEFT_OUT = /^(on.*|autofocus|autoplay|contenteditable|srcdoc|nonce|ping|is|slot|tabindex|controls|loading)$/
const FOCUS = new Set(['a', 'button', 'input', 'select', 'textarea', 'summary', 'area', 'audio', 'video'])
const NONE = { attrs: [] }

// What a page says itself wins over the browser's own words for it, wherever it stands: those are in the first layer of all,
// where what is important is stronger than anything else that is.
//
// The frame's box is its window: nothing comes in from the page around it but its size, what is fixed stands
// in it, and what moves is shown where it ends. Every element can be pointed at, one the page lets clicks
// through as well. A page that names no colours has those of the browser, for the scheme that it says, and
// keeps them in high contrast.
const BASE = `
@layer design-first;
.design-view {
  all: initial;
  forced-color-adjust: none;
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
  overflow: hidden;
  background-color: Canvas;
  forced-color-adjust: none;
}
.design-ground > div {
  all: initial;
  forced-color-adjust: none;
  position: absolute;
  inset: 0 0 auto;
  box-sizing: border-box;
}
/* While a thing is carried, it shows beside its frame as well. So does a component on its own page: its frame is about as
   large as it is, and its shadow lies around it. */
:host(:is([data-open], [data-part])) .design-view {
  overflow: visible;
  contain: size layout style;
}
@media (forced-colors: active) {
  .design-ground { background-color: light-dark(#ffffff, #121212) }
}
@layer design-first {
  html { display: flow-root; color: CanvasText }
  @media (forced-colors: active) {
    html { color: light-dark(#000000, #ffffff) }
  }
  /* What is chosen of the words shows on any page, a light or a dark one, and in the colour that the words have. */
  ::selection { background: color-mix(in srgb, var(--pick, Highlight) 38%, transparent); color: currentcolor }
}
`
const STILL = `
@layer design-first {
  *, *::before, *::after {
    animation-duration: 0s !important;
    animation-delay: 0s !important;
    transition: none !important;
    scroll-behavior: auto !important;
    pointer-events: auto !important;
  }
  [data-design~="through"] { overflow: visible !important }
  [data-design~="ground"] { background: none !important }
  [data-design~="hugs"] { width: max-content !important; min-width: 100% !important }
}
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

// frameOf is the frame that shows a page: of several, the one of that width, or the first.
export function frameOf(board, file, width) {
  const there = board.frames.filter((frame) => frame.file === file)
  return there.find((frame) => frame.width === width) ?? there[0] ?? null
}

// leadsTo is the frame that an address on a frame leads to. Null for an address that leads off the board, or to
// the page it is on.
export function leadsTo(board, { file, width }, address) {
  const path = within(file, address)
  return path === null || path === file ? null : frameOf(board, path, width)
}

// addressIn makes an address in a file one that loads from the canvas. The part of it that is meant, sprite.svg#cart, stays.
const addressIn = (board, from) => (address) => {
  const path = within(from, address)
  return path === null ? address : `${board.address(path)}${/#.*$/s.exec(address.trim())?.[0] ?? ''}`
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
// has its path, a <style> its node in the page, one in a drawing too, and one that a sheet imports stands before that one,
// via. around is a selector of the element that a <style> stands in, for a scope that names none. uses takes what was read of
// the board, a file that is not there as well.
export function sheetsOf(board, page, file, uses = []) {
  const list = []
  const read = (path) => {
    const sheet = board.sheet(path)
    uses.push([path, sheet?.text ?? null])
    return sheet
  }
  for (const node of walk(page.root)) {
    if (node.type !== 'element' || (node.svg && node.tag !== 'style')) continue
    if (node.tag === 'style') {
      const text = styleText(page, node)
      list.push(...withImports({ path: null, node, from: file, text, items: rulesIn(text), media: value(node, 'media') ?? '', ...(/@scope\b/i.test(text) && { around: spotOf(page, node.parent) }) }, read, within))
    } else if (node.tag === 'link' && /\bstylesheet\b/i.test(value(node, 'rel') ?? '') && !/\balternate\b/i.test(value(node, 'rel'))) {
      const path = within(file, value(node, 'href') ?? '')
      const sheet = path && read(path)
      if (sheet) list.push(...withImports({ path, node: null, from: path, ...sheet, media: value(node, 'media') ?? '' }, read, within))
    }
  }
  return list
}
// spotOf is a selector of an element by its place on the page.
function spotOf(page, node) {
  if (node === page.body || node.type !== 'element' || /^(html|head)$/.test(node.tag)) return node.tag === 'head' ? 'head' : 'body'
  return `${spotOf(page, node.parent)} > :nth-child(${elements(node.parent).indexOf(node) + 1})`
}

// as are the attributes of a component seen as one of its variants.
function as(attrs, { attributes, words }) {
  const names = words.length ? [{ name: 'class', source: 'class', value: [attrs.find(({ name }) => name === 'class')?.value, ...words].filter(Boolean).join(' ') }] : []
  const said = [...Object.entries(attributes).map(([name, to]) => ({ name, source: name, value: to })), ...names]
  return [...attrs.filter(({ name }) => !said.some((one) => one.name === name)), ...said]
}

// Fonts belong to the document, whatever tree uses them: each view gives its own, once each.
const fonts = new Map() // view -> [text]
let fontSheet = null
let fontText = ''
function useFonts(view, list) {
  if (list.length) fonts.set(view, list)
  else fonts.delete(view)
  const text = [...new Set([...fonts.values()].flat())].join('\n')
  // Said again, a font would be loaded again.
  if (text === fontText) return
  fontText = text
  if (!fontSheet) {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, (fontSheet = new CSSStyleSheet())]
    document.fonts?.addEventListener('loadingdone', () => [...fonts.keys()].forEach((one) => one.arrived()))
  }
  fontSheet.replaceSync(text)
}

// inOldWords is a style as a browser says it, with the names of an alignment that every browser knows: newer ones of
// Chrome say flow-start of what a page calls flex-start, and what is read here is written into pages.
const NEW = globalThis.CSS?.supports?.('align-items', 'flow-start')
const old = (value) => (typeof value === 'string' && value.includes('flow-') ? value.replace(/\bflow-(start|end)\b/, 'flex-$1') : value)
export const inOldWords = (style, isNew = NEW) =>
  isNew ? new Proxy(style, { get: (of, name) => (typeof of[name] === 'function' ? (...said) => old(of[name](...said)) : old(of[name])) }) : style

// said is how a frame is looked at, in one word.
const said = ({ width, height, scheme = 'light', modes = {}, guise = null }, port) => `${width} ${height} ${port.width} ${port.height} ${scheme} ${JSON.stringify([modes, guise])}`

const sizeOf = (el) => `${el.offsetWidth} ${el.offsetHeight}`

// Which container an element stands in, and whether it is as a rule asks for, only the browser knows: a sheet of our own asks
// the same of every element, and has it wear the answer. No element hands such a word down.
const ANSWER = '--design-held-'
let answers = 0
function probeOf(queries) {
  for (; answers < queries.length; answers++) {
    try {
      CSS.registerProperty({ name: `${ANSWER}${answers}`, syntax: '*', inherits: false })
    } catch {
      break // a browser without them, or a page that has them already
    }
  }
  return queries.map((query, i) => `@container ${query} { *, *::before, *::after { ${ANSWER}${i}: 1 } }`).join('\n')
}
const containersIn = (sheets) => [...new Set(sheets.flatMap(({ items }) => sayersOf(items).flatMap(({ around }) => around.filter(({ name }) => name === 'container').map(({ prelude }) => prelude))))]
// Words of a page that go by its window without being CSS: which picture it takes.
const BY_WINDOW = /<source\b[^>]*\smedia\s*=|\ssizes\s*=/i

export class FrameView {
  // host is the element the frame is drawn in.
  constructor(host) {
    this.host = host
    this.root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
    this.view = document.createElement('div')
    this.view.className = 'design-view'
    this.ground = document.createElement('div')
    this.ground.className = 'design-ground'
    this.paint = this.ground.appendChild(document.createElement('div'))
    this.sprites = null // the parts of other drawings that this page takes (sprites.js)
    this.kept = null // what the element said whose background is the ground's
    this.root.replaceChildren(this.view)
    this.els = new Map() // key -> element
    this.keys = new WeakMap() // element -> key
    this.said = new WeakMap() // element -> its attributes, as they were set
    this.marks = new Map() // key -> the words STILL and the rules for a state look for
    this.held = new Map() // key -> what it stands in that is in its state with it, [key, state] (pretend)
    this.off = new Map() // key -> the classes that it does without for a look
    this.asked = [] // what the rules of the page ask of containers, as they say it (meets)
    this.written = null // the key of the element whose words somebody writes here (words.js): it stays as they have it
    this.rem = 16
    this.page = null
    this.reaches = null // answers how far a change on this frame goes (doc/reach.js), set where frames are changed by hand
    this.onTheWay = new WeakMap() // a picture that is not there yet -> the size it has until then
    this.isClear = false // whether it has let go of its elements (clear)
    this.isHeld = false // whether somebody is at it for a while, bit by bit: it keeps them until then
    this.came = 0 // how often something came that the page was drawn without, and moved what is around it
    this.moves = null // is told of that, set by who draws something over the page
    this.later = null // while the page is drawn in bits (drawing): what of it is still to be made
    const comes = ({ target }) => this.onTheWay.has(target) && this.onTheWay.get(target) !== sizeOf(target) && this.arrived()
    for (const name of ['load', 'error']) this.root.addEventListener(name, comes, true) // these do not go up by themselves
  }

  get reach() {
    return this.reaches?.() ?? null
  }

  // draw shows a page of a board: file is its path, env its {width, height, scheme, modes, guise}, modes those of the tokens that
  // it shows (doc/modes.js), guise the variant that a component's page is seen as (doc/variants.js). port is the window that it
  // is seen in, {width, height}: that of its frame where env says none. copy says of a page that is no component's own that it
  // holds a copy of one and nothing else, which is as wide there as it wants to be.
  draw(board, file, env) {
    const page = board.page(file)
    const { width, height, scheme = 'light', modes = {}, guise = null } = env
    const { port = windowOf(board, file, env) } = env
    const sizes = `${width} ${height} ${port.width} ${port.height}`
    if (this.sizes !== sizes || this.scheme !== scheme || this.sized !== this.rem) {
      Object.assign(this, { width, height, port, scheme, sizes, sized: this.rem })
      const [vw, vh] = [port.width / 100, port.height / 100]
      Object.assign(this.view.style, { width: `${width}px`, height: `${height}px` })
      for (const [name, size] of Object.entries({ vw, vh, vmin: Math.min(vw, vh), vmax: Math.max(vw, vh), rem: this.rem })) this.view.style.setProperty(`--design-${name}`, `${size}px`)
    }
    this.modes = modes
    this.missing = !page
    this.isComponent = !!env.copy || !!nameIn(file)
    this.host.toggleAttribute('data-part', !!nameIn(file))
    if (!page) {
      this.page = this.drawn = null
      this.view.replaceChildren()
      this.root.adoptedStyleSheets = [sheetOf(BASE)]
      return undefined
    }
    if (!this.isClear && this.isAs(board, file, { ...env, port })) return undefined
    const { isClear } = this
    this.isClear = false
    const size = said(env, port)
    this.uses = []
    const env2 = { ...port, scheme, modes, rem: this.rem }
    this.sheets = sheetsOf(board, page, file, this.uses)
    this.asked = containersIn(this.sheets)
    const loaded = []
    const texts = this.sheets
      .filter((sheet) => !sheet.via && css.media(sheet.media, env2))
      .map((sheet) => {
        const { css: text, fonts: own } = this.scoped(board, sheet, env2)
        loaded.push(...own)
        return text
      })
    const schemes = value(find(page.root, (n) => n.tag === 'meta' && value(n, 'name') === 'color-scheme') ?? NONE, 'content')
    if (schemes) texts.unshift(`html { ${css.scopedDecl({ name: 'color-scheme', value: schemes }, env2)} }`)
    Object.assign(this, { texts, loaded }) // what it is dressed in, for a copy of it that stands elsewhere (leaflet.js)
    const probe = probeOf(this.asked.map((query) => css.asPixels(query, env2)))
    const adopted = [BASE, ...texts, STILL, ...(probe ? [probe] : [])].map(sheetOf)
    const now = this.root.adoptedStyleSheets
    if (adopted.length !== now.length || adopted.some((sheet, i) => sheet !== now[i])) this.root.adoptedStyleSheets = adopted
    useFonts(this, loaded)
    // What a script of the product has the page's root wear, for the dark or a mode: none runs here.
    const words = wearing(tokensOf(board), { scheme, modes })
    const worn = JSON.stringify(words)
    const isResized = this.drawn?.size !== size && BY_WINDOW.test(page.text)
    if (page !== this.page || board !== this.board || this.stamp !== board.assets || worn !== this.worn || guise !== this.guise || isClear || isResized) this.build(board, page, file, { ...env2, guise }, words)
    Object.assign(this, { board, file, page, worn, guise, stamp: board.assets, drawn: { size, uses: this.uses } })
    this.settle()
    // What a page asks of its containers in rem counts from the size of its type, which shows only now.
    if (this.rem !== env2.rem && this.asked.some((query) => /rem\b/i.test(query)) && !env.again) {
      this.drawn = null
      return this.draw(board, file, { ...env, again: true })
    }
    for (const image of this.view.querySelectorAll('img')) if (!image.complete || !image.naturalWidth) this.onTheWay.set(image, sizeOf(image))
    return undefined
  }

  // drawing does so in bits, for a view that nobody looks at: a long page takes too long to be made in one go. It yields wherever
  // it may be interrupted (soon.js). What is not drawn to its end is drawn from the start the next time.
  *drawing(board, file, env) {
    this.later = []
    let isDone = false
    try {
      this.draw(board, file, env)
      const [rest] = this.later
      this.later = null
      if (rest) {
        yield* this.filling(...rest)
        this.settle()
      }
      isDone = true
    } finally {
      this.later = null
      if (!isDone) this.page = this.drawn = null
    }
  }

  // isAs says that it was drawn as a page of the board is now: nothing it was drawn from says anything else.
  isAs(board, file, env) {
    const { drawn } = this
    return !!drawn && file === this.file && board.page(file) === this.page && board === this.board && this.stamp === board.assets && drawn.size === said(env, env.port ?? windowOf(board, file, env)) && drawn.uses.every(([path, text]) => board.text(path) === text)
  }

  // clear lets go of its elements and keeps what they were made from (isAs): draw makes them again.
  clear() {
    if (this.isHeld) return
    this.isClear = true
    this.html = this.body = null
    this.view.replaceChildren()
    this.els.clear()
    this.marks.clear()
  }

  // arrived is once a picture or a typeface has come late: whoever measured the page before does so again.
  arrived() {
    if (!this.drawn || this.isClear) return
    this.came += 1
    this.settle()
    this.moves?.()
  }

  scoped(board, sheet, env) {
    const url = addressIn(board, sheet.from)
    const answers = css.queries(sheet).map((query) => (css.media(query, env) ? 1 : 0))
    const imports = sheet.items.some((item) => item.name === 'import')
    // A condition of a container is told in pixels, and those hang on the window and on the type of the page.
    const sizes = /@container\b[^{]*\d(rem|[sld]?v[whmib])/i.test(sheet.text) ? `|${env.width} ${env.height} ${env.rem}` : ''
    const key = `${sheet.from}|${answers.join('')}|${env.scheme}${sizes}`
    // One text means the same to every frame that gives the same answers, but for the addresses in it.
    const keeps = !imports && !sheet.around && !/url\(/i.test(sheet.text)
    const kept = keeps ? scopedTexts.get(sheet.text) : null
    if (kept?.has(key)) return kept.get(key)
    const imported = (from) => (address) => {
      const path = within(from, address)
      const text = path && board.text(path)
      if (path) this.uses.push([path, text])
      return text ? { text, url: addressIn(board, path), sheet: imported(path) } : null
    }
    const out = css.scoped(sheet.text, env, { url, sheet: imported(sheet.from), around: sheet.around })
    if (keeps) {
      if (scopedTexts.size > 300) scopedTexts.clear()
      if (!scopedTexts.has(sheet.text)) scopedTexts.set(sheet.text, new Map())
      scopedTexts.get(sheet.text).set(key, out)
    }
    return out
  }

  // ---- the elements

  build(board, page, file, env, words) {
    const tools = { page, env, url: addressIn(board, file), seen: new Set(), guised: env.guise ? rootOf(page)?.key : null }
    this.tools = tools
    const html = whole(page)
    html.attrs = dressed(html.attrs, words)
    const [head, body] = html.children
    this.html = this.element(html, tools)
    this.html.classList.add('design-root')
    this.body = this.element(body, tools)
    place(this.html, [this.element(head, tools), this.body])
    this.fill(this.body, body, tools)
    place(this.view, [this.html, this.ground, ...(this.sprites ? [this.sprites.el] : [])])
    for (const key of this.els.keys()) if (!tools.seen.has(key)) this.els.delete(key)
  }

  element(node, tools) {
    const { key, tag } = node
    const ns = node.svg ? SVG : HTML
    let el = this.els.get(key)
    if (el && key === this.written) {
      tools.seen.add(key)
      return el
    }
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
  dress(el, { key, attrs: own }, { env, url, guised }) {
    const tag = el.localName
    const list = []
    const off = this.off.get(key)
    const seen = guised === key ? as(own, env.guise) : own
    const attrs = off ? seen.map((a) => (a.name === 'class' ? { ...a, value: a.value.split(/\s+/).filter((name) => !off.has(name)).join(' ') } : a)) : seen
    for (const a of attrs) {
      if (LEFT_OUT.test(a.name) || EMPTY.has(tag) || (BOXES.has(tag) && !BOX_ATTRS.test(a.name))) continue
      let to = a.value
      if (a.name === 'style') to = css.inline(a.value).items.filter((item) => item.kind === 'decl').map((decl) => css.scopedDecl(decl, env, url)).join(' ')
      else if (LOADS[a.name]?.test(tag.toLowerCase())) to = tag === 'use' ? this.takes(el, key, url(a.value)) : url(a.value)
      // Which picture is taken goes by the frame, which is the window of its page.
      else if (a.name === 'media' && tag === 'source') to = css.media(a.value, env) ? 'all' : 'not all'
      else if (a.name === 'sizes') to = sizesIn(a.value, env)
      else if (a.name === 'srcset') to = a.value.replace(/(^|,\s+)([^\s,]+)/g, (_, before, address) => before + url(address))
      list.push([a.source, to])
    }
    if (FOCUS.has(tag) || attrs.some((a) => a.name === 'tabindex')) list.push(['tabindex', '-1'])
    const marks = this.marks.get(key)
    if (marks) list.push(['data-design', marks])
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

  // takes is what a <use> points at on this frame, for an address in another drawing: nothing until that one is there.
  takes(el, key, address) {
    if (!address?.includes('#') || address.startsWith('#') || /^data:/i.test(address)) return address
    this.sprites ??= new Sprites()
    const come = () => {
      const node = this.els.get(key) === el && this.page?.node(key)
      if (!node) return
      this.said.delete(el)
      this.dress(el, node, this.tools)
      this.arrived()
    }
    return this.sprites.idFor(address, come) ?? ''
  }

  // fill gives an element what its tag holds in the file.
  fill(el, node, tools) {
    if (node.key === this.written) return
    if (this.later) return void this.later.push([el, node, tools])
    const texts = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE)
    const nodes = []
    for (const child of EMPTY.has(node.tag) || BOXES.has(node.tag) ? [] : childrenOf(node)) {
      if (child.type === 'element') {
        const kid = this.element(child, tools)
        this.fill(kid, child, tools)
        nodes.push(kid)
      } else if (child.type === 'text') {
        const text = wordsOf(tools.page, node, child, !nodes.length)
        const said = texts.shift() ?? document.createTextNode('')
        if (said.data !== text) said.data = text
        nodes.push(said)
      }
    }
    place(el, nodes)
  }

  // filling is that in bits, from nothing. A large element stands in its place before it is filled: so the browser, too, lays out
  // a bit of the page at a time.
  *filling(el, node, tools) {
    el.replaceChildren()
    for (const child of childrenOf(node)) {
      if (child.type === 'element') {
        const kid = this.element(child, tools)
        const isWhole = EMPTY.has(child.tag) || BOXES.has(child.tag) || isSmall(child)
        if (isWhole) this.fill(kid, child, tools)
        el.append(kid)
        if (!isWhole) yield* this.filling(kid, child, tools)
      } else if (child.type === 'text') el.append(wordsOf(tools.page, node, child, !el.hasChildNodes()))
      yield null
    }
  }

  // settle does what a window does for its page: the ground of html, or of the body, fills it, the body's
  // overflow is its own, and rem counts from the page's type size.
  settle() {
    const keys = { html: this.keys.get(this.html), body: this.keys.get(this.body) }
    for (const key of Object.values(keys)) this.mark(key, 'ground', false)
    this.kept = null
    // A component that stands in a line, as a button does, or hugs what it holds, is as wide as it wants to be: its frame
    // breaks none of its words.
    const own = this.isComponent && rootOf(this.page)
    const hugs = (el) => /^(fit|max)-content$/.test(el?.computedStyleMap?.().get('width')?.toString() ?? '')
    if (own) this.mark(keys.body, 'hugs', /^inline/.test(this.style(own.key)?.display ?? '') || hugs(this.els.get(own.key)))
    const html = getComputedStyle(this.html)
    const body = getComputedStyle(this.body)
    const rem = parseFloat(html.fontSize)
    if (rem && Math.abs(rem - this.rem) > 0.01) {
      this.rem = rem
      this.view.style.setProperty('--design-rem', `${rem}px`)
    }
    const plain = (style) => style.backgroundImage === 'none' && /^(transparent|rgba\(.*, 0\))$/.test(style.backgroundColor)
    const from = plain(html) ? 'body' : 'html'
    const { background, backgroundColor, backgroundImage, backgroundAttachment } = from === 'html' ? html : body
    const drawn = backgroundImage !== 'none'
    // A picture is laid out from the corner of html, and goes on past it.
    const room = (drawn && backgroundAttachment !== 'fixed' && this.box(keys.html)) || { x: 0, y: 0, width: this.width, height: this.height }
    const end = room.y + room.height
    Object.assign(this.paint.style, {
      height: `${Math.max(this.height, end)}px`,
      padding: `${Math.max(0, room.y)}px ${Math.max(0, this.width - room.x - room.width)}px ${Math.max(0, this.height - end)}px ${Math.max(0, room.x)}px`,
      background,
      backgroundAttachment: 'scroll',
      backgroundOrigin: 'content-box',
      backgroundClip: 'border-box',
    })
    this.ground.style.colorScheme = /\bdark\b/.test(html.colorScheme) ? 'dark' : 'light'
    // Nothing white under a plain ground: it would come through along the edges of a page that is drawn smaller.
    this.ground.style.backgroundColor = !drawn && /^rgb\(/.test(backgroundColor) ? backgroundColor : ''
    this.mark(keys.body, 'through', html.overflow === 'visible' && body.overflow !== 'visible')
    // What lets something through would be there twice, on the ground and on the element. And past the frame of a component,
    // which is no window, nothing of its page is to be seen but the component.
    if (!drawn && !nameIn(this.file) && /^rgb\(|^rgba\(.*, 0\)$/.test(backgroundColor)) return
    this.kept = { key: keys[from], 'background-color': backgroundColor, 'background-image': backgroundImage }
    this.mark(keys[from], 'ground', true)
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
    // The browser lays out in 64ths of a dot of the screen: what is that near to a whole pixel is one.
    const near = 1 / 60 / (window.devicePixelRatio || 1)
    const clean = (n) => (Math.abs(n - Math.round(n)) < near ? Math.round(n) : n)
    return { x: clean((r.x - outer.x) / scale), y: clean((r.y - outer.y) / scale), width: clean(r.width / scale), height: clean(r.height / scale) }
  }

  // laid are the boxes of what an element lays out in a row, a column or a grid: all in it that is in its flow, and the
  // words that stand there by themselves, as a button's beside its icon.
  laid(key) {
    const inFlow = (el) =>
      [...el.childNodes].flatMap((one) => {
        if (one.nodeType === Node.TEXT_NODE) return one.data.trim() ? [around(one)] : []
        const { display, position } = one.nodeType === Node.ELEMENT_NODE ? getComputedStyle(one) : { display: 'none' }
        if (display === 'contents') return inFlow(one)
        return display === 'none' || /^(absolute|fixed)$/.test(position) ? [] : [one.getBoundingClientRect()]
      })
    const el = this.els.get(key)
    return el ? inFlow(el).map((rect) => this.measure(rect)).filter(Boolean) : []
  }

  // lines are the boxes of the words that an element holds itself, one for each line of them. pieces are those of the element,
  // which is of several where it goes on in the next line.
  lines(key) {
    const own = [...(this.els.get(key)?.childNodes ?? [])].filter((one) => one.nodeType === Node.TEXT_NODE && one.data.trim())
    return own.flatMap((one) => linesOf(one).map((rect) => this.measure(rect))).filter((box) => box?.width > 0)
  }
  pieces(key) {
    return [...(this.els.get(key)?.getClientRects() ?? [])].map((rect) => this.measure(rect)).filter((box) => box?.width > 0)
  }

  // onScreen is where a point of the frame is in the window.
  onScreen({ x, y }) {
    const outer = this.view.getBoundingClientRect()
    const scale = outer.width / this.width || 1
    return [outer.x + x * scale, outer.y + y * scale]
  }

  // ink is all that shows of an element: its box, and what stands out of it in the frame, as tall letters, a
  // shadow or something it holds may.
  ink(key) {
    const own = this.box(key)
    const frame = { left: 0, top: 0, right: this.width, bottom: this.height }
    if (!own) return null
    const parts = reaches(this.els.get(key)).map((rect) => overlap(edges(this.measure(rect)), frame))
    const all = [edges(own), ...parts.filter(({ left, top, right, bottom }) => right > left && bottom > top)]
    const [x, y] = [Math.min(...all.map((one) => one.left)), Math.min(...all.map((one) => one.top))]
    return { x, y, width: Math.max(...all.map((one) => one.right)) - x, height: Math.max(...all.map((one) => one.bottom)) - y }
  }

  // style is what the browser says of the style of an element: of a view that is about a part of it, ::before, that one's.
  style(key) {
    const el = this.els.get(key)
    const part = this.part?.keys.includes(key) ? this.part.name : undefined
    return el ? inOldWords(getComputedStyle(el, part)) : null
  }

  // meets says whether the container that an element stands in, or a part of it, is as a condition of a rule asks for.
  meets(key, query, part = null) {
    const el = this.els.get(key)
    const i = this.asked.indexOf(query)
    return !!el && i >= 0 && getComputedStyle(el, part ?? undefined).getPropertyValue(`${ANSWER}${i}`).trim() === '1'
  }

  // drawnParts are the parts of an element that show without a tag of their own.
  drawnParts(key) {
    const el = this.els.get(key)
    return el ? ['::before', '::after'].filter((part) => !/^(none|normal|)$/.test(getComputedStyle(el, part).content)) : []
  }

  // comesTo is what a style of an element would come to if that said a value, a colour in numbers whatever its words are.
  comesTo(key, name, value) {
    const el = this.els.get(key)
    const had = el.getAttribute('style')
    el.style.setProperty(name, css.scopedDecl({ name, value }, { scheme: this.scheme }).slice(name.length + 2, -1), 'important')
    const is = inOldWords(getComputedStyle(el)).getPropertyValue(name)
    if (had === null) el.removeAttribute('style')
    else el.setAttribute('style', had)
    return /color$|^(fill|stroke)$/.test(name) ? (rgba(is)?.join() ?? is) : is
  }

  // hint is the style of the words that an empty field shows.
  hint = (key) => getComputedStyle(this.els.get(key), '::placeholder')

  // shows is what a style of an element comes to; the ground's as well, which is not painted where it is said.
  shows(key, name) {
    return (this.kept?.key === key && this.kept[name]) || this.style(key).getPropertyValue(name)
  }

  // find lists the keys of the elements a CSS selector finds, in the page's order.
  find(selector) {
    return this.html ? [...this.html.querySelectorAll(selector)].map((el) => this.keys.get(el)).filter((key) => key && this.page?.node(key)) : []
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

  // pretend shows an element as it is under the pointer, or in another state; null for as it is. The pointer is on all that it
  // stands in, too, and only there does a rule for a group around it hold.
  pretend(key, state) {
    for (const [at, one] of this.held.get(key) ?? []) this.mark(at, one, false)
    this.held.delete(key)
    for (const one of ['hover', 'focus', 'active']) this.mark(key, one, one === state)
    if (!/^(hover|active)$/.test(state)) return
    const around = []
    for (let up = this.els.get(key)?.parentElement; up && up !== this.view; up = up.parentElement) {
      const at = this.keys.get(up)
      if (!at || this.marks.get(at)?.split(' ').includes(state)) continue
      this.mark(at, state, true)
      around.push([at, state])
    }
    this.held.set(key, around)
  }

  // without shows an element without some of its classes, for a look: none for as it is.
  without(key, names = []) {
    if (names.length) this.off.set(key, new Set(names))
    else if (!this.off.delete(key)) return
    const [el, node] = [this.els.get(key), this.page?.node(key)]
    if (!el || !node) return
    this.dress(el, node, this.tools)
    if (el === this.html) el.classList.add('design-root')
    this.settle()
  }

  mark(key, word, on) {
    const words = new Set((this.marks.get(key) ?? '').split(' ').filter(Boolean))
    if (words.has(word) === on) return
    if (on) words.add(word)
    else words.delete(word)
    if (words.size) this.marks.set(key, [...words].join(' '))
    else this.marks.delete(key)
    const el = this.els.get(key)
    if (!el) return
    if (words.size) el.setAttribute('data-design', this.marks.get(key))
    else el.removeAttribute('data-design')
    this.said.delete(el)
  }

  // forget has an element drawn again as its file has it, after somebody else changed it in the page.
  forget(key) {
    const el = this.els.get(key)
    if (el) this.said.delete(el)
    this.page = this.drawn = null
  }

  // stop lets go of its fonts until it is drawn again.
  stop() {
    useFonts(this, [])
    this.drawn = null
  }
}

const scopedTexts = new Map() // text -> Map(key -> {css, fonts})

// dressed are the attributes of a page's root with those that it wears for the dark or a mode, words: classes come to its own, and
// another attribute takes the place of one that the page says.
function dressed(attrs, words) {
  const names = words.filter(({ name }) => name === 'class').map(({ value }) => value)
  const said = [...new Map(words.filter(({ name }) => name !== 'class').map((one) => [one.name, { ...one, source: one.name }])).values()]
  if (names.length) said.push({ name: 'class', source: 'class', value: [attrs.find(({ name }) => name === 'class')?.value, ...names].filter(Boolean).join(' ') })
  return said.length ? [...attrs.filter(({ name }) => !said.some((one) => one.name === name)), ...said] : attrs
}

// sizesIn is how wide a picture says that it is, in the frame: the first of its sizes whose condition holds there.
function sizesIn(text, env) {
  const one = css.split(text).find((part) => {
    const words = css.split(part, ' ')
    return words.length < 2 || css.media(words.slice(0, -1).join(' '), env)
  })
  return one ? css.asPixels(css.split(one, ' ').at(-1), env) : text
}

// isSmall says that an element and all that it holds are made in no time.
const isSmall = (node, most = 40) => {
  let n = 0
  for (const _ of walk(node)) if (++n > most) return false
  return true
}

// wordsOf are the words of a text as its page shows them; isFirst says that nothing stands before it in its element. The line that
// some elements start on is not part of what they say.
function wordsOf(page, { tag }, { start, end }, isFirst) {
  const words = decode(page.text.slice(start, end))
  return isFirst && /^(pre|textarea|listing)$/.test(tag) ? words.replace(/^\r?\n/, '') : words
}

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
  const stay = new Set(nodes)
  for (const node of [...el.childNodes]) if (!stay.has(node)) node.remove()
  let at = el.firstChild
  for (const node of nodes) {
    if (node === at) at = at.nextSibling
    else el.insertBefore(node, at)
  }
}

const edges = (box) => (box ? { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height } : { left: 0, top: 0, right: 0, bottom: 0 })
const overlap = (a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) })

// reaches lists the places on the window that an element paints: its box and its shadow, its lines of text, which
// may be higher than they are apart, and those of what it holds, where it does not cut them off.
function reaches(el) {
  const style = getComputedStyle(el)
  if (style.display === 'none') return []
  const seen = style.visibility === 'visible'
  const list = seen ? [el.getBoundingClientRect()] : []
  const [box] = list
  for (const [left, top, blur, spread] of box ? shadowsOf(style.boxShadow) : []) {
    const out = blur + spread
    list.push({ x: box.x + left - out, y: box.y + top - out, width: box.width + 2 * out, height: box.height + 2 * out })
  }
  if (style.overflowX !== 'visible' || style.overflowY !== 'visible') return list
  for (const child of el.childNodes) {
    if (child.nodeType === Node.ELEMENT_NODE) list.push(...reaches(child))
    if (child.nodeType === Node.TEXT_NODE && seen && child.data.trim()) list.push(...linesOf(child))
  }
  return list
}

// linesOf are the places of some words on the window, one for each line.
function linesOf(words) {
  const range = document.createRange()
  range.selectNodeContents(words)
  return [...range.getClientRects()]
}

// shadowsOf reads what a computed box-shadow says: a colour and four lengths, for each that falls outside.
const shadowsOf = (text) =>
  text === 'none' || !text
    ? []
    : text
        .split(/,(?![^(]*\))/)
        .filter((one) => !/\binset\b/.test(one))
        .map((one) => (one.match(/-?[\d.]+px/g) ?? []).map(parseFloat))
        .filter((lengths) => lengths.length === 4)

// around is the box around what an element holds, for one that has no box of its own, or around words.
function around(el) {
  const range = document.createRange()
  range.selectNodeContents(el)
  return range.getBoundingClientRect()
}
