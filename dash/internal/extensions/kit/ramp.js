// ramp.js: <fd-ramp>, the colours of a gradient on a bar, for a page that makes gradients. A stop is pulled along it, a
// press between two makes another there, and the keys do the same: the arrows move the one that has the focus (with
// Shift ten times as far), Enter puts one behind it, Delete takes it away.
//
//   import './~kit/ramp.js'
//   ramp.stops = [{ at: 0, color: '#ffffff' }, { at: 1, color: 'var(--ink)' }]
//   ramp.resolve = (color) => …                             what a var(--token) stands for, as with <fd-color>
//   ramp.addEventListener('change', ({ detail }) => …)      detail.value: the stops, as they follow each other
import { hex, rgba } from './controls.js'

const clamp = (value) => Math.min(1, Math.max(0, value))
const whole = (value) => Math.round(value * 100) / 100

// inOrder are stops as they follow each other; those of one place keep their order.
const inOrder = (stops) => stops.map((stop, i) => ({ stop, i })).sort((a, b) => a.stop.at - b.stop.at || a.i - b.i).map(({ stop }) => stop)

// colorAt is the colour a gradient has at a place, mixed as a browser does; what a token stands for, shows says.
export function colorAt(stops, at, shows = (color) => color) {
  const list = inOrder(stops)
  const next = list.findIndex((stop) => stop.at > at)
  const [a, b] = next < 0 ? [list.at(-1)] : next === 0 ? [list[0]] : [list[next - 1], list[next]]
  if (!b || a.color === b.color) return a.color
  const [from, to] = [a, b].map((stop) => rgba(shows(stop.color, stop)))
  if (!from || !to) return a.color
  const share = (at - a.at) / (b.at - a.at)
  const alpha = from[3] * (1 - share) + to[3] * share
  // What lets more through counts for less.
  return hex([...[0, 1, 2].map((i) => (alpha ? (from[i] * from[3] * (1 - share) + to[i] * to[3] * share) / alpha : from[i])), alpha])
}

class Ramp extends HTMLElement {
  static observedAttributes = ['label', 'disabled']
  #stops = []
  #at = 0
  #pulled = null // the stops while a hand has one of them
  #resolve = null
  #space = ''

  connectedCallback() {
    if (this.bar) return
    this.bar = document.createElement('div')
    this.bar.addEventListener('pointerdown', (event) => this.#press(event))
    this.bar.addEventListener('keydown', (event) => this.#key(event))
    this.bar.addEventListener('focusin', ({ target }) => !this.#pulled && this.#pick(this.#marks.indexOf(target)))
    this.append(this.bar)
    this.draw()
  }
  attributeChangedCallback() {
    this.draw()
  }

  // stops are {at, color}, at from 0 to 1; whatever else one holds stays with it. While one is pulled, the hand has the say.
  get stops() {
    return this.#pulled ?? this.#stops
  }
  set stops(stops) {
    this.#stops = stops ?? []
    this.draw()
  }
  // at is which of them is picked.
  get at() {
    return Math.min(this.#at, this.stops.length - 1)
  }
  set at(at) {
    if (this.#pulled) return // the hand has one, whatever the page counts meanwhile
    this.#at = Math.max(0, at)
    this.draw()
  }
  // resolve says what a stop's colour stands for, a var(--token) say: (color, stop) => a colour.
  get resolve() {
    return this.#resolve
  }
  set resolve(resolve) {
    this.#resolve = resolve
    this.draw()
  }
  // space is how a browser mixes them, as CSS says it: in oklab.
  get space() {
    return this.#space
  }
  set space(space) {
    this.#space = space ?? ''
    this.draw()
  }
  get disabled() {
    return this.hasAttribute('disabled')
  }
  set disabled(on) {
    this.toggleAttribute('disabled', !!on)
  }
  get #marks() {
    return [...this.bar.children]
  }
  get #least() {
    return Number(this.getAttribute('least') ?? 2)
  }
  #shows(stop) {
    return this.resolve?.(stop.color, stop) ?? stop.color
  }

  draw() {
    if (!this.bar) return
    const { stops, at } = this
    const label = this.getAttribute('label') ?? 'Colours'
    this.bar.setAttribute('role', 'group')
    this.bar.setAttribute('aria-label', label)
    const list = inOrder(stops).map((stop) => `${this.#shows(stop)} ${stop.at * 100}%`)
    this.bar.style.setProperty('--ramp', `linear-gradient(90deg${this.space ? ` ${this.space}` : ''}, ${(list.length > 1 ? list : [...list, ...list, 'transparent', 'transparent'].slice(0, 2)).join(', ')})`)
    while (this.bar.children.length > stops.length) this.bar.lastChild.remove()
    while (this.bar.children.length < stops.length) {
      const mark = document.createElement('button')
      mark.type = 'button'
      mark.setAttribute('role', 'slider')
      mark.setAttribute('aria-valuemin', '0')
      mark.setAttribute('aria-valuemax', '100')
      this.bar.append(mark)
    }
    for (const [i, mark] of this.#marks.entries()) {
      const share = Math.round(stops[i].at * 100)
      mark.style.left = `${clamp(stops[i].at) * 100}%`
      mark.style.setProperty('--of', this.#shows(stops[i]))
      mark.setAttribute('aria-label', `Colour ${i + 1} of ${stops.length}`)
      mark.setAttribute('aria-valuenow', share)
      mark.setAttribute('aria-valuetext', `${share} %, ${stops[i].color}`)
      mark.toggleAttribute('data-picked', i === at)
      if (this.disabled) mark.setAttribute('aria-disabled', 'true')
      else mark.removeAttribute('aria-disabled')
    }
  }

  #tell(name, value, more) {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, detail: { value, at: this.#at, ...more } }))
  }
  #pick(i) {
    if (i < 0 || i === this.#at) return
    this.#at = i
    this.draw()
    this.dispatchEvent(new CustomEvent('pick', { bubbles: true, detail: { value: i } }))
  }

  // #keep is what comes of a change: the stops in their order, with the same one picked.
  #keep(stops, picked) {
    const list = inOrder(stops)
    this.#at = Math.max(0, list.indexOf(picked))
    this.stops = list
    this.#marks[this.#at]?.focus({ preventScroll: true })
    this.#tell('change', list)
  }
  #add(at) {
    return { at, color: colorAt(this.stops, at, (_, stop) => this.#shows(stop)) }
  }
  // takeOut takes one away: the one that is picked, unless another is named.
  takeOut(i = this.at) {
    const { stops } = this
    if (this.disabled || stops.length <= this.#least) return
    const left = stops.filter((_, k) => k !== i)
    this.#keep(left, left[Math.min(i, left.length - 1)])
  }

  #press(event) {
    if (event.button !== 0) return
    const box = this.bar.getBoundingClientRect()
    const place = (e) => (e.clientX - box.left) / box.width
    const first = this.stops
    let i = this.#marks.indexOf(event.target)
    const fresh = i < 0
    if (this.disabled) return void this.#pick(i)
    // The browser would give the focus to what lies under the bar.
    event.preventDefault()
    const off = fresh ? 0 : first[i].at - place(event)
    if (fresh) i = first.length
    this.#pulled = fresh ? [...first, this.#add(whole(clamp(place(event))))] : first
    this.#pick(i)
    this.draw()
    const mark = this.#marks[i]
    mark.focus({ preventScroll: true })
    mark.setPointerCapture?.(event.pointerId)
    if (fresh) this.#tell('input', this.#pulled)
    const hand = new AbortController()
    const on = (target, type, work) => target.addEventListener(type, work, { signal: hand.signal, capture: true })
    const over = (kept) => {
      hand.abort()
      const now = this.#pulled
      this.#pulled = null
      if (now === first) return this.draw()
      if (kept) return this.#keep(now, now[i])
      this.#at = Math.min(this.#at, first.length - 1)
      this.stops = first
      return this.#tell('change', first, { back: true })
    }
    on(mark, 'pointermove', (e) => {
      const at = whole(clamp(place(e) + off))
      if (at === whole(this.#pulled[i].at)) return
      this.#pulled = this.#pulled.map((stop, k) => (k === i ? { ...stop, at } : stop))
      this.draw()
      this.#tell('input', this.#pulled)
    })
    on(mark, 'pointerup', () => over(true))
    on(mark, 'pointercancel', () => over(false))
    on(window, 'keydown', (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      over(false)
    })
  }

  #key(event) {
    const i = this.#marks.indexOf(event.target)
    if (i < 0 || this.disabled || this.#pulled || event.ctrlKey || event.metaKey || event.altKey) return
    const { stops } = this
    const by = event.shiftKey ? 0.1 : 0.01
    const { at } = stops[i]
    const to = { ArrowLeft: at - by, ArrowDown: at - by, ArrowRight: at + by, ArrowUp: at + by, Home: 0, End: 1 }[event.key]
    if (to !== undefined) {
      const next = { ...stops[i], at: whole(clamp(to)) }
      if (next.at !== at) this.#keep(stops.map((stop, k) => (k === i ? next : stop)), next)
    } else if (event.key === 'Enter') {
      // Half way to the next one, or to the one before where it is the last.
      const list = inOrder(stops)
      const near = list[list.indexOf(stops[i]) + 1] ?? list[list.indexOf(stops[i]) - 1]
      const fresh = this.#add(whole(near ? (at + near.at) / 2 : 1))
      this.#keep([...stops, fresh], fresh)
    } else if (/^(Delete|Backspace)$/.test(event.key)) this.takeOut(i)
    else return
    event.preventDefault()
    event.stopPropagation()
  }
}

if (!customElements.get('fd-ramp')) customElements.define('fd-ramp', Ramp)
