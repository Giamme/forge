// programs.js: the programs that a graphics card has for the pictures of a painter. three.js lets one go with the last
// material that needs it. Every small picture on the first page would then have its own made anew, and so would a model
// that is opened again, which takes many a card longer than to draw it. So they stay for the next one, until there are
// many more than a model needs.
import { BufferGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera } from '../vendor/three.js'

const MOST = 48
const PATIENT = 4000 // ms
const [NOTHING, NOBODY] = [new BufferGeometry(), new PerspectiveCamera()]

export class Programs {
  constructor(renderer) {
    this.renderer = renderer
    this.list = null // what is on the card, as three.js has it: another after the card was taken away
    this.made = 0 // how many were made so far, also those that are gone again
    this.kept = new Set() // the ones that were needed last stand at its end
  }

  get all() {
    return this.renderer.info.programs
  }

  // ready waits until the browser has made all that it was asked for. A card that was taken away may never say so: then a
  // picture goes on without.
  async ready(most = PATIENT) {
    const from = performance.now()
    while (this.all.some((one) => !one.isReady()) && performance.now() - from < most) await new Promise((done) => setTimeout(done, 10))
  }

  // keep is told that a picture was drawn, while its materials are still there.
  keep(most = MOST) {
    const { all } = this
    if (all !== this.list) this.kept.clear() // these are all new
    this.list = all
    for (const one of all) {
      if (!this.kept.has(one)) {
        one.usedTimes++ // it is needed here too, so three.js leaves it
        this.made++
      } else if (one.usedTimes < 2) continue // by nothing but this
      this.kept.delete(one)
      this.kept.add(one)
    }
    const old = []
    for (const one of this.kept) {
      if (this.kept.size <= most) break
      if (one.usedTimes > 1) continue
      this.kept.delete(one)
      old.push(one)
    }
    if (old.length) this.leave(old)
  }

  // leave has three.js itself let go of some, as it does when the last material goes that needs them: here one that was
  // made for that. It knows each by a key. One that was only taken off the card would be found by it again, and what is made
  // of the next material that needs the like would not be drawn at all.
  leave(old) {
    const last = new MeshBasicMaterial()
    this.renderer.compile(new Mesh(NOTHING, last), NOBODY)
    const { programs } = this.renderer.properties.get(last)
    for (const one of old) programs.set(one, one)
    last.dispose()
  }
}
