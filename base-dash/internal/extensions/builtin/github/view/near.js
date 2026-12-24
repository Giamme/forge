// near.js: which things of a long column are near enough to be drawn. A change of three hundred files is two hundred
// thousand elements: those far from the window stand as empty space of their height, and are drawn as somebody comes
// near.
const BEYOND = 1500 // px above and below the window that are drawn too

export class Near {
  // draw is called when something came near or went.
  constructor(draw) {
    Object.assign(this, { draw, box: null, ids: new Set(), heights: new Map(), watched: new Set(), observer: null })
  }

  // has says whether to draw one. Where nothing can be watched, all of them are drawn.
  has = (id) => !globalThis.IntersectionObserver || this.ids.has(id)

  // room is the height it stands for while it is not drawn: the one it had, or else about so much.
  room = (id, about) => this.heights.get(id) ?? about

  // watch follows the children of a box, which have ids. It is called after each drawing.
  watch(box) {
    if (!globalThis.IntersectionObserver) return
    if (this.box !== box) {
      this.observer?.disconnect()
      Object.assign(this, { box, ids: new Set(), heights: new Map(), watched: new Set() })
      this.observer = box && new IntersectionObserver((entries) => this.saw(entries), { root: box, rootMargin: `${BEYOND}px 0px` })
    }
    if (!box) return
    for (const el of box.children) {
      if (this.watched.has(el)) continue
      this.watched.add(el)
      this.observer.observe(el)
    }
    for (const el of this.watched) {
      if (el.parentElement === box) continue
      this.observer.unobserve(el)
      this.watched.delete(el)
    }
  }

  saw(entries) {
    let changed = false
    for (const { target, isIntersecting, boundingClientRect } of entries) {
      const { id } = target
      if (isIntersecting === this.ids.has(id)) continue
      changed = true
      if (isIntersecting) this.ids.add(id)
      else {
        this.ids.delete(id)
        this.heights.set(id, boundingClientRect.height)
      }
    }
    if (changed) this.draw()
  }
}
