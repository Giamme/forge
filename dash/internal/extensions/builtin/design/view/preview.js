// preview.js: <design-view>, a small picture of a page of a board, or of one thing on it: a component among
// the assets, a board in the gallery. It is drawn once it comes into view.
import { FrameView } from './frame.js'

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
    // what is {board, file, width, height, scheme, key, guise}: with a key, the picture is of that element, and guise is
    // the variant that a component is seen as.
    set what(what) {
      this.of = what
      this.draw()
    }
    connectedCallback() {
      if (this.there) this.draw()
      else seen().observe(this)
    }
    disconnectedCallback() {
      looking?.unobserve(this)
      this.view?.stop()
    }
    draw() {
      if (!this.there || !this.isConnected || !this.of?.board) return
      const { board, file, width, height, scheme, key, guise = null } = this.of
      if (!this.view) {
        this.host = this.appendChild(document.createElement('div'))
        this.view = new FrameView(this.host)
        // What an element throws past its page, a shadow, shows as well.
        this.host.toggleAttribute('data-open', !!key)
      }
      this.view.draw(board, file, { width, height, scheme, guise })
      // The page's ground goes on around it.
      if (key) this.style.background = getComputedStyle(this.view.paint).backgroundColor
      const box = (key && this.view.box(key)) || { x: 0, y: 0, width, height }
      if (!box.width || !box.height) return
      const pad = key ? 10 : 0
      const [w, h] = [this.clientWidth - 2 * pad, this.clientHeight - 2 * pad]
      const scale = key ? Math.min(1, w / box.width, h / box.height) : w / box.width
      const x = (this.clientWidth - box.width * scale) / 2 - box.x * scale
      const y = key ? (this.clientHeight - box.height * scale) / 2 - box.y * scale : 0
      this.host.style.cssText = `position: absolute; top: 0; left: 0; width: ${width}px; height: ${height}px; transform-origin: 0 0; transform: translate(${x}px, ${y}px) scale(${scale})`
    }
  },
)
