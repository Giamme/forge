// compare.js: <svg-compare>, two looks at the same thing, to pan and to zoom: side by side, or over each other with one on
// each side of a line that a hand moves; either of them alone; the outlines of the second over the first; what is other
// between them; and one that is still growing over the first.
//   el.what = { name, before, after, marks, width, height }   before and after: the address of a picture, or {text} of a
//                                                              drawing; marks: that of a picture of what is other
//   el.mode = beside | wipe | before | after | lines | marks | grows    attributes: data-ground, data-checker
// Another name is another thing: it is shown whole.
import { stage } from '../~kit/stage.js'
import { Drawing } from '../doc/drawing.js'
import { addressOf, alone, dataOf } from './picture.js'

const LINES = { light: '#1c6fd4', dark: '#62adff' }
const PIXELS = 3 // times its size from which a picture shows its pixels as squares
const APART = 0.14 // of the longer side, between two that stand side by side
const FOOT = 48 // px at the lower end, where the bar with the ways to look lies

// outlined is a drawing as nothing but the edges of its shapes, as thin on the screen at any size.
function outlined(text, scheme) {
  const drawing = new Drawing(text)
  const { root, problem } = drawing
  if (!root || problem) return null
  const style = `<style>*{fill:none!important;stroke:${LINES[scheme]}!important;stroke-width:1.25px!important;stroke-dasharray:none!important;vector-effect:non-scaling-stroke!important;opacity:1!important;fill-opacity:1!important;stroke-opacity:1!important;filter:none!important;mask:none!important;clip-path:none!important;marker:none!important}image{display:none}</style>`
  const picture = alone(`${text.slice(0, root.head)}${style}${text.slice(root.head)}`, { scheme })
  return picture && dataOf(picture)
}

const make = (name, ...kids) => {
  const el = Object.assign(document.createElement('div'), { className: name })
  el.append(...kids)
  return el
}
const image = (className) => Object.assign(new Image(), { className, alt: '', draggable: false })
const words = (className, text) => Object.assign(document.createElement('span'), { className, textContent: text })

class SvgCompare extends HTMLElement {
  #what = null
  #mode = 'wipe'
  #shown = {} // what each picture was last given
  at = 0.5 // where the line stands, of the view's width

  static observedAttributes = ['data-ground']
  attributeChangedCallback() {
    if (this.paper) this.show()
  }

  disconnectedCallback() {
    this.stage.stop()
    this.paper = null
    this.#shown = {}
  }

  connectedCallback() {
    this.before = image('before')
    this.after = image('after')
    this.lines = image('edges')
    this.marks = image('marks')
    this.paper = make('paper', this.before, this.after, this.lines, this.marks, words('says', 'Before'), words('says after', 'After'))
    this.grip = make('grip')
    this.line = make('wipe', this.grip)
    Object.assign(this.line, { role: 'slider', tabIndex: 0, ariaLabel: 'How much of each shows', ariaValueMin: '0', ariaValueMax: '100' })
    const world = make('world')
    this.replaceChildren(this.paper, world, this.line)
    this.stage = stage(this, world, { least: 0.02, most: 200, padding: 56, changed: () => this.lay() })
    this.line.addEventListener('pointerdown', (event) => this.pull(event))
    this.line.addEventListener('keydown', (event) => this.press(event))
    this.addEventListener('pointerdown', (event) => event.button === 0 && !event.defaultPrevented && this.stage.drag(event))
    this.addEventListener('dblclick', () => this.fit())
    new ResizeObserver(() => (this.#mode === 'beside' && this.stage?.fitted ? this.fit({ smooth: false }) : this.lay())).observe(this)
    this.show()
    this.fit({ smooth: false })
  }

  get what() {
    return this.#what
  }

  set what(what) {
    const other = what?.name !== this.#what?.name
    this.#what = what
    if (!this.paper) return
    this.show()
    if (other && what) this.fit({ smooth: false })
  }

  get mode() {
    return this.#mode
  }

  set mode(mode) {
    const turned = (mode === 'beside') !== (this.#mode === 'beside')
    this.#mode = mode
    this.dataset.mode = mode
    if (!this.paper) return
    this.show()
    if (turned) this.fit({ smooth: false })
  }

  fit({ smooth = true } = {}) {
    if (!this.#what || !this.clientWidth) return
    const { width, height } = this.#what
    let box = { x: 0, y: 0, width, height }
    if (this.#mode === 'beside') {
      // They stand under each other where that leaves more room for both.
      const [across, down] = [{ ...box, width: 2 * width + this.apart }, { ...box, height: 2 * height + this.apart }]
      const room = (one) => Math.min(this.clientWidth / one.width, (this.clientHeight - FOOT) / one.height)
      this.toggleAttribute('data-down', room(down) > room(across))
      box = this.hasAttribute('data-down') ? down : across
    }
    this.stage.fit(box, { smooth, most: Math.max(1, 480 / Math.max(width, height)), pad: Math.min(56, this.clientWidth / 10), foot: FOOT })
  }

  get apart() {
    return APART * Math.max(this.#what.width, this.#what.height)
  }

  // show gives each picture what it is to show, when that is another.
  show() {
    const what = this.#what
    const scheme = this.dataset.ground === 'dark' ? 'dark' : 'light'
    const address = (one) => (one?.text ? addressOf(one.text, scheme) : typeof one === 'string' ? one : null)
    const give = (name, key, make) => {
      if (this.#shown[name] === key) return
      this.#shown[name] = key
      const src = key && make()
      this[name].hidden = !src
      if (src) this[name].src = src
    }
    give('before', address(what?.before), () => address(what.before))
    give('after', address(what?.after), () => address(what.after))
    give('marks', what?.marks ?? null, () => what.marks)
    if (this.#mode === 'lines') give('lines', what?.after?.text ? `${scheme} ${what.after.text}` : null, () => outlined(what.after.text, scheme))
    this.lay()
  }

  // lay puts them where the stage says, in the pixels of the screen, so that a drawing is sharp at any size.
  lay() {
    if (!this.paper || !this.#what) return
    const { x, y, zoom } = this.stage.at
    const { width, height } = this.#what
    const wide = width * zoom
    Object.assign(this.paper.style, { left: `${x}px`, top: `${y}px`, width: `${wide}px`, height: `${height * zoom}px` })
    this.paper.style.setProperty('--apart', `${this.apart * zoom}px`)
    this.toggleAttribute('data-large', zoom >= PIXELS && typeof this.#what.before === 'string')
    const line = this.at * this.clientWidth
    const share = Math.min(1, Math.max(0, (line - x) / (wide || 1))) * 100
    const wipe = this.#mode === 'wipe'
    this.before.style.clipPath = wipe ? `inset(0 ${100 - share}% 0 0)` : ''
    this.after.style.clipPath = wipe ? `inset(0 0 0 ${share}%)` : ''
    this.line.style.left = `${line}px`
    this.line.ariaValueNow = `${Math.round(this.at * 100)}`
    if (this.zoom !== zoom) {
      this.zoom = zoom
      this.dispatchEvent(new CustomEvent('zoom', { detail: { zoom } }))
    }
  }

  move(at) {
    this.at = Math.min(1, Math.max(0, at))
    this.lay()
  }

  pull(event) {
    if (event.button !== 0) return
    event.preventDefault()
    this.line.focus({ preventScroll: true })
    this.line.setPointerCapture(event.pointerId)
    const off = event.clientX - this.at * this.clientWidth
    const move = ({ clientX }) => this.move((clientX - off) / this.clientWidth)
    const up = () => this.line.removeEventListener('pointermove', move)
    this.line.addEventListener('pointermove', move)
    this.line.addEventListener('pointerup', up, { once: true })
    this.line.addEventListener('pointercancel', up, { once: true })
  }

  press(event) {
    const step = event.shiftKey ? 0.1 : 0.01
    const to = { ArrowLeft: this.at - step, ArrowDown: this.at - step, ArrowRight: this.at + step, ArrowUp: this.at + step, Home: 0, End: 1 }[event.key]
    if (to === undefined || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    event.stopPropagation()
    this.move(to)
  }
}
customElements.define('svg-compare', SvgCompare)
