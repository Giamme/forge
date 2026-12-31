// sprites.js: what a page takes out of a drawing beside it, <use href="../assets/icons.svg#cart">. The canvas may load no such
// thing by itself, for it is shut in, so the drawing is read here once and the part of it that is meant is put among the
// elements of the frame, out of sight and by a name that no page has. Only shapes come along: no scripts, no handlers, no
// address that leads anywhere else.
const SVG = 'http://www.w3.org/2000/svg'
const SHAPES = /^(symbol|svg|g|path|rect|circle|ellipse|line|polyline|polygon|text|tspan|defs|use|title|desc|(linear|radial)Gradient|stop|clipPath|mask|pattern|marker|filter|fe[A-Z]\w*)$/
const MOST = 60 // drawings kept
const POINTS = /url\(\s*["']?#([^"')\s]+)["']?\s*\)/g

const plain = (id) => {
  try {
    return decodeURIComponent(id)
  } catch {
    return id
  }
}

const drawings = new Map() // address -> a document, or while it is on its way who waits for it
let sheets = 0
const names = new Map() // address -> a short name for it

// drawingAt is the document at an address: null while it is on its way, and then is told once it is there. One that is no
// drawing stays null.
function drawingAt(address, then) {
  const has = drawings.get(address)
  if (Array.isArray(has)) has.push(then)
  else if (has === undefined) {
    if (drawings.size > MOST) for (const [key, one] of drawings) if (!Array.isArray(one)) drawings.delete(key)
    const waits = [then]
    drawings.set(address, waits)
    const read = async () => {
      const answer = await fetch(address)
      const doc = answer.ok ? new DOMParser().parseFromString(await answer.text(), 'image/svg+xml') : null
      return doc?.documentElement.localName === 'svg' ? doc : false
    }
    read().catch(() => false).then((doc) => {
      drawings.set(address, doc)
      for (const tell of doc ? waits : []) tell()
    })
  }
  return has && !Array.isArray(has) ? has : null
}

// Sprites are those of one frame: el holds them.
export class Sprites {
  constructor() {
    this.el = document.createElementNS(SVG, 'svg')
    this.el.setAttribute('aria-hidden', 'true')
    this.el.setAttribute('style', 'all: initial; position: absolute; width: 0; height: 0; overflow: hidden')
    this.taken = new Set()
  }

  // idFor is the name on this frame of a part of a drawing, #design-1-cart for icons.svg#cart: null until it is there, which
  // then is told of.
  idFor(address, then) {
    const [file, id] = address.split('#')
    const doc = id ? drawingAt(file, then) : null
    if (!doc) return null
    if (!names.has(file)) names.set(file, `design-${++sheets}-`)
    return this.take(doc, plain(id), names.get(file)) ? `#${names.get(file)}${plain(id)}` : null
  }

  // take puts a part of a drawing among the elements, with all that it points at.
  take(doc, id, lead) {
    const own = `${lead}${id}`
    if (this.taken.has(own)) return true
    const from = [...doc.querySelectorAll('[id]')].find((one) => one.id === id)
    if (!from) return false
    this.taken.add(own)
    const more = new Set()
    const copy = (node) => {
      if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.data)
      if (node.nodeType !== Node.ELEMENT_NODE || node.namespaceURI !== SVG || !SHAPES.test(node.localName)) return null
      const el = document.createElementNS(SVG, node.localName)
      for (const { name, value } of node.attributes) {
        if (/^on/i.test(name) || /^xmlns/.test(name)) continue
        if (/(^|:)href$/.test(name)) {
          if (!value.startsWith('#')) continue
          more.add(value.slice(1))
          el.setAttribute('href', `#${lead}${value.slice(1)}`)
        } else if (name === 'id') el.id = `${lead}${value}`
        else if (!/url\(\s*["']?(?!["']?#)/i.test(value)) el.setAttribute(name, value.replace(POINTS, (_, to) => (more.add(to), `url(#${lead}${to})`)))
      }
      el.append(...[...node.childNodes].map(copy).filter(Boolean))
      return el
    }
    this.el.append(copy(from) ?? '')
    for (const to of more) this.take(doc, to, lead)
    return true
  }
}
