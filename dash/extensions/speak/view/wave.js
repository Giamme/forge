// wave.js: <speak-wave>, a sound as it looks: a row of bars, those that were heard brighter than the rest. A press on it
// answers where: the event seek, with detail {at}, from 0 to 1.
const WIDE = 2 // px of a bar
const STEP = 3.5 // and from one to the next
const LEAST = 0.08 // of the height, where it is silent

const NS = 'http://www.w3.org/2000/svg'

class Wave extends HTMLElement {
  #shape = []
  #share = 0
  #drawn = ''

  // shape is how loud it is, 0 to 255, in as many parts as one likes; full is how much of the width it takes, for a sound
  // that is still being made.
  set shape(shape) {
    this.#shape = shape
    this.draw()
  }
  get shape() {
    return this.#shape
  }

  // share is how much of it was heard, 0 to 1.
  set share(share) {
    this.#share = share
    this.style.setProperty('--heard', `${(100 - share * 100).toFixed(2)}%`)
  }
  get share() {
    return this.#share
  }

  connectedCallback() {
    if (!this.firstChild) {
      const all = document.createElementNS(NS, 'svg')
      all.setAttribute('aria-hidden', 'true')
      all.append(document.createElementNS(NS, 'path'))
      const heard = all.cloneNode(true)
      heard.classList.add('heard')
      this.append(all, heard)
    }
    this.sizes ??= new ResizeObserver(() => this.draw())
    this.sizes.observe(this)
    this.addEventListener('pointerdown', this)
  }

  disconnectedCallback() {
    this.sizes?.disconnect()
    this.removeEventListener('pointerdown', this)
  }

  handleEvent(event) {
    if (event.button || this.hasAttribute('still')) return
    const { left, width } = this.getBoundingClientRect()
    this.dispatchEvent(new CustomEvent('seek', { detail: { at: Math.min(1, Math.max(0, (event.clientX - left) / width)) } }))
  }

  draw() {
    const [width, height] = [this.clientWidth, this.clientHeight]
    if (!width || !height || !this.firstChild) return
    const d = bars(this.#shape, width, height)
    if (d === this.#drawn) return
    this.#drawn = d
    for (const path of this.querySelectorAll('path')) path.setAttribute('d', d)
  }
}

// bars draws a shape as a path of so many bars as have room: each as loud as the loudest of its part.
export function bars(shape, width, height) {
  const count = Math.max(1, Math.floor((width + STEP - WIDE) / STEP))
  let d = ''
  for (let i = 0; i < count; i++) {
    const [from, to] = [Math.floor((i * shape.length) / count), Math.max(Math.floor((i * shape.length) / count) + 1, Math.floor(((i + 1) * shape.length) / count))]
    let most = 0
    for (let k = from; k < to && k < shape.length; k++) most = Math.max(most, shape[k])
    // Speech lives in the upper half of the loudness: that half is what is shown.
    const loud = Math.max(LEAST, Math.max(0, (most / 255 - 0.45) / 0.55) ** 1.5)
    const high = Math.max(WIDE, loud * height)
    d += `M${(i * STEP + WIDE / 2).toFixed(1)} ${((height - high + WIDE) / 2).toFixed(1)}v${(high - WIDE + 0.01).toFixed(2)}`
  }
  return d
}

if (globalThis.customElements && !customElements.get('speak-wave')) customElements.define('speak-wave', Wave)
