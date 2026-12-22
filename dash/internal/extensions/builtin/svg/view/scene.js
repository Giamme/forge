// scene.js: a drawing as live elements, kept in step with its text: what the canvas shows, and what says which element is
// under the pointer. Scripts and where links lead are left out of it, and what moves by itself when nobody wants to see
// that; it stands in a shadow root, so that its styles reach nothing else.
import { INK } from '../doc/colors.js'
import { folderOf } from '../doc/library.js'
import { kindOf, viewOf } from '../doc/measure.js'
import { attr, isElement } from '../doc/xml.js'
import { asked } from './picture.js'

const SVG = 'http://www.w3.org/2000/svg'
const NAMES = { xlink: 'http://www.w3.org/1999/xlink', xml: 'http://www.w3.org/XML/1998/namespace', xmlns: 'http://www.w3.org/2000/xmlns/' }
const OUT = /^(script|iframe|object|embed|link|meta|base|video|audio|canvas)$/i
const MOVES = /^(animate|animateTransform|animateMotion|animateColor|set|discard)$/
const WORDS = /^(text|tspan|textPath|title|desc)$/
const ROOT = 'data-root' // stands for :root, which is another element here
// It draws past its edges, and what the drawing says of the pointer does not count here.
const OWN = `:host { display: block; } svg[${ROOT}] { position: absolute; display: block; overflow: visible !important; } * { pointer-events: visiblePainted !important; }`
const STILL = '* { animation: none !important; transition: none !important; }'

export class Scene {
  constructor(host) {
    this.host = host
    this.shadow = host.attachShadow({ mode: 'open' })
    this.sheet = document.createElement('style')
    this.shadow.append(this.sheet)
    this.known = new Map() // key -> {el, said: the source it was made of, words: its runs of text}
    this.keys = new WeakMap() // element -> key
    this.drawing = null
    this.how = ''
  }

  // show has the elements be what a drawing says. path is where it is in the project, for the pictures it shows; moves
  // has it play its animations; hidden are keys that are left out.
  show(drawing, { scheme = 'light', path = '', moves = false, hidden = [] } = {}) {
    const how = `${scheme} ${path} ${moves} ${hidden}`
    if (drawing === this.drawing && how === this.how) return
    const same = how === this.how
    Object.assign(this, { drawing, how, scheme, moves, hidden: new Set(hidden), folder: folderOf(path) })
    if (!drawing?.root) {
      this.clear()
      return
    }
    this.sheet.textContent = `${OWN} ${moves ? '' : STILL}`
    if (!same) for (const one of this.known.values()) one.said = null
    let root = this.sync(drawing.root)
    // An element that stands where a skipped one did has another key now: all is looked at again.
    if ([...drawing.elements].some(([key, node]) => !this.known.has(key) && !this.leaves(node))) {
      for (const one of this.known.values()) one.said = null
      root = this.sync(drawing.root)
    }
    for (const [key, { el }] of this.known) {
      if (drawing.elements.has(key)) continue
      if (el.isConnected) el.remove()
      this.known.delete(key)
    }
    if (root.parentNode !== this.shadow) {
      this.shadow.querySelector(`svg[${ROOT}]`)?.remove()
      this.shadow.append(root)
    }
    const view = viewOf(drawing)
    root.setAttribute(ROOT, '')
    for (const [name, value] of [['left', view.x], ['top', view.y], ['width', view.width], ['height', view.height]]) root.style.setProperty(name, `${value}px`, 'important')
    if (attr(drawing.root, 'color') === undefined) root.style.color ||= INK[scheme]
  }

  clear() {
    this.known.clear()
    this.shadow.querySelector(`svg[${ROOT}]`)?.remove()
  }

  // leaves says that an element, or one it is in, is not shown.
  leaves(node) {
    for (let up = node; up?.kind === 'element'; up = up.parent) if (this.out(up)) return true
    return false
  }

  // An animation could give a link the address again that dress leaves out.
  still = (node) => MOVES.test(kindOf(node)) && (!this.moves || /href$/i.test(attr(node, 'attributeName') ?? ''))
  out = (node) => OUT.test(kindOf(node)) || this.still(node) || this.hidden.has(node.key) || (node.name.includes(':') && !node.name.startsWith('svg:'))

  sync(node, space = SVG) {
    const said = this.drawing.source(node)
    let one = this.known.get(node.key)
    const own = attr(node, 'xmlns') ?? space
    const name = kindOf(node)
    if (one && (one.el.localName !== name || one.el.namespaceURI !== own)) one = null
    if (!one) {
      one = { el: document.createElementNS(own, name), said: null, words: [] }
      this.known.set(node.key, one)
      this.keys.set(one.el, node.key)
    }
    if (one.said === said) return one.el
    one.said = said
    this.dress(one.el, node)
    if (name === 'style') {
      const css = node.kids.map((kid) => kid.text ?? '').join('')
      one.el.textContent = asked(css, this.scheme).replace(/@import\b[^;]*;/g, '').replace(/:root\b/g, `[${ROOT}]`)
      return one.el
    }
    // Blanks between elements say nothing, but among words.
    const kept = (kid) => (kid.kind === 'text' || kid.kind === 'cdata') && (WORDS.test(name) || own !== SVG || kid.text.trim() !== '')
    const kids = node.kids.filter((kid) => (isElement(kid) ? !this.out(kid) : kept(kid)))
    let n = 0
    const words = (text) => {
      const run = (one.words[n++] ??= document.createTextNode(''))
      if (run.data !== text) run.data = text
      return run
    }
    const next = kids.map((kid) => (isElement(kid) ? this.sync(kid, own) : words(kid.text)))
    const now = one.el.childNodes
    if (now.length !== next.length || next.some((el, i) => el !== now[i])) one.el.replaceChildren(...next)
    return one.el
  }

  dress(el, node) {
    const values = new Map()
    for (const { name, value } of node.attrs) {
      if (/^on|^xmlns(:|$)|^(tabindex|autofocus)$/i.test(name)) continue
      const link = /^(xlink:)?href$/.test(name)
      if (link && /^a$/i.test(kindOf(node))) continue
      values.set(name, link && kindOf(node) === 'image' ? this.address(value) : value)
    }
    for (const { name } of [...el.attributes]) if (!values.has(name)) el.removeAttribute(name)
    for (const [name, value] of values) {
      if (el.getAttribute(name) === value && name !== 'style') continue
      const space = NAMES[name.split(':')[0]]
      try {
        if (space && name.includes(':')) el.setAttributeNS(space, name, value)
        else el.setAttribute(name, value)
      } catch {
        // A name that no page can write is shown by nothing.
      }
    }
  }

  // address is where a picture beside the drawing is served.
  address(value) {
    if (/^(data:|blob:|#|\/|[a-z][\w+.-]*:)/i.test(value)) return value
    const parts = []
    for (const part of `${this.folder ? `${this.folder}/` : ''}${value.replace(/[?#].*$/, '').replace(/%20/g, ' ')}`.split('/')) {
      if (part === '..') parts.pop()
      else if (part && part !== '.') parts.push(part)
    }
    return `./~project/${parts.map(encodeURIComponent).join('/')}`
  }

  el = (key) => this.known.get(key)?.el ?? null

  // under are the keys of the elements under a point of the window, the one in front first.
  under(x, y) {
    return this.shadow.elementsFromPoint(x, y).map((el) => this.keys.get(el)).filter(Boolean)
  }
}
