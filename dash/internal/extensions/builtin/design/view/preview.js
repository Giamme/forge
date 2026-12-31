// preview.js: <design-view>, a small picture of a page of a board, or of one thing on it: a component among
// the assets, a board in the gallery. It is drawn once it comes into view.
import { isFull } from '../doc/framing.js'
import { FrameView } from './frame.js'

const STRIP = 6 // so many times as wide as high

let looking = null
const seen = () =>
  (looking ??= new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue
      looking.unobserve(target)
      target.there = true
      target.draw()
    }
  }))

customElements.define(
  'design-view',
  class extends HTMLElement {
    // what is {board, file, width, height, scheme, modes, key, guise, copy, wider, state, tall}: with a key, the picture is of that element,
    // guise is the variant that a component is seen as, copy says that the page holds a copy of one alone, and wider are widths to try where the element has no room at the first one.
    // state is one that something in it is in, {state, key}, and with tall the picture is as high as what it shows, up to so many px.
    set what(what) {
      this.of = what
      this.draw()
    }
    connectedCallback() {
      this.inert = true // its links and keys are drawn ones: a screen reader would name them inside of the key that it stands in
      if (this.there) this.draw()
      else seen().observe(this)
    }
    disconnectedCallback() {
      looking?.unobserve(this)
      this.view?.stop()
    }
    draw() {
      if (!this.there || !this.isConnected || !this.of?.board) return
      const { board, file, height, scheme, modes, key, guise = null, copy = false, wider = [] } = this.of
      let { width } = this.of
      if (!this.view) {
        this.host = this.appendChild(document.createElement('div'))
        this.view = new FrameView(this.host)
        this.view.moves = () => this.draw()
        // What an element throws past its page, a shadow, shows as well.
        this.host.toggleAttribute('data-open', !!key)
      }
      const said = [board.text(file), board.text('components.css')]
      const known = wider.length && this.found?.said.every((text, i) => text === said[i])
      if (known) width = this.found.width
      const draw = () => this.view.draw(board, file, { width, height, scheme, modes, guise, copy })
      draw()
      for (const next of known ? [] : wider) {
        if (next <= width || !isFull(this.view.el(key))) continue
        width = next
        draw()
      }
      this.found = { said, width }
      this.pose()
      // The page's ground goes on around it.
      if (key) this.style.background = getComputedStyle(this.view.paint).backgroundColor
      const box = (key && this.view.box(key)) || { x: 0, y: 0, width, height }
      if (!box.width || !box.height) return
      // One that is a strip, such as the header of a page, asks for a row of its own (design.css).
      this.toggleAttribute('data-strip', !!key && box.width > STRIP * box.height)
      const { tall = 0 } = this.of
      const pad = tall ? 20 : key ? 10 : 0
      if (tall) this.style.height = `${Math.ceil(Math.min(tall, box.height * Math.min(1, (this.clientWidth - 2 * pad) / box.width) + 2 * pad))}px`
      const [w, h] = [this.clientWidth - 2 * pad, this.clientHeight - 2 * pad]
      const scale = key ? Math.min(1, w / box.width, h / box.height) : w / box.width
      const x = (this.clientWidth - box.width * scale) / 2 - box.x * scale
      const y = key ? (this.clientHeight - box.height * scale) / 2 - box.y * scale : 0
      this.host.style.cssText = `position: absolute; top: 0; left: 0; width: ${width}px; height: ${height}px; transform-origin: 0 0; transform: translate(${x}px, ${y}px) scale(${scale})`
    }
    // pose has a thing in it be in a state, and what was so before no more.
    pose() {
      const { state = null } = this.of
      const [was, now] = [this.posed, state && `${state.state} ${state.key}`]
      if (was && was.as !== now) (was.off(), (this.posed = null))
      if (!state) return
      const el = this.view.el(state.key)
      if (state.state === 'disabled') el?.toggleAttribute('disabled', true)
      else this.view.pretend(state.key, state.state)
      this.posed = { as: now, off: () => (state.state === 'disabled' ? el?.toggleAttribute('disabled', false) : this.view.pretend(state.key, null)) }
    }
  },
)
