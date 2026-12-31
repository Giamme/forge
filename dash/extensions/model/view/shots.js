// shots.js: the small pictures of layers and of their masks, for the tree (layer-tree.js). They are made beside the page while
// nothing else is to be done; the one before stays until the next is there, so nothing flickers while somebody works.
import { idle } from './soon.js'

const SIZE = 48 // dots across

export class Shots {
  constructor(studio) {
    this.studio = studio
    this.known = new Map() // name, place and what of it -> { src, scene }: src is null while there is none yet
    this.queue = new Map() // the same of those that have to be made -> { place, mask }
    this.name = null
    this.works = false
  }

  // of is the picture of the layer at a place, or with mask of where that is, as an address: null until one is there.
  of(place, { mask = false } = {}) {
    const { studio } = this
    const { held } = studio.ways
    const { scene } = studio.doc
    if (this.name !== held.name) this.clear(held.name)
    const key = `${place.look ?? ''}/${place.path.join('.')}${mask ? ' mask' : ''}`
    const one = this.known.get(key)
    if (one?.scene !== scene) {
      this.queue.set(key, { place, mask })
      this.later()
    }
    return one?.src ?? null
  }

  clear(name = null) {
    this.name = name
    this.known.clear()
    this.queue.clear()
  }

  later() {
    if (this.works) return
    this.works = true
    idle(() => this.work().finally(() => (this.works = false)))
  }

  async work() {
    const { studio, queue } = this
    let more = false
    while (queue.size) {
      const { doc, ways, coats } = studio
      if (!doc || !ways.held) break
      if (ways.busy || ways.waits) {
        // While a hand paints the thread beside the page is for that.
        await new Promise((go) => setTimeout(go, 100))
        continue
      }
      const [key, { place, mask }] = queue.entries().next().value
      queue.delete(key)
      const { scene } = doc
      const { name } = this
      const was = this.known.get(key)
      const done = await coats.small(scene, name, { look: place.look, path: place.path, mask }, { size: SIZE }).catch(() => null)
      if (this.name !== name) continue
      const src = done === was?.done ? was.src : done && drawn(done)
      more ||= src !== was?.src
      this.known.set(key, { src, scene, done })
      if (more && !queue.size) studio.draw('panes')
    }
  }
}

function drawn({ size, data }) {
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
  canvas.getContext('2d').putImageData(new ImageData(data, size, size), 0, 0)
  return canvas.toDataURL()
}
