// goodness.js: how good a light mesh is, as it is told beside it (about-flow.js): how many of its faces have four corners, which
// points have not four edges, and how far it lies from its sculpt. The first two are there at once; the last is found beside
// the page (geo/worker.js), with the same sums as the tool `flow` has.
import { pack } from '../geo/body.js'
import { packedIn } from '../geo/build.js'
import { rimOf } from './laying.js'
import { oddIn } from './meshing.js'

export class Goodness {
  constructor(studio) {
    this.studio = studio
    this.known = null // { key, of, faces, quads, fewer, more, corners, rims, far }: far is null while it is looked for
  }

  // look gives that of the mesh in a hand, or null while there is none.
  look(hand) {
    const { of, held, beneath, axes } = hand
    if (!of?.faces.length) return null
    const key = `${held.key}\n${beneath.key}\n${axes}`
    if (this.known?.key === key && this.known.of === of) return this.known
    const odd = oddIn(of)
    const own = { key, of, faces: of.faces.length, quads: of.faces.filter((face) => face.length === 4).length, fewer: odd.filter(([, many]) => many < 4).length, more: odd.filter(([, many]) => many > 4).length, corners: oddIn(of, { rims: true }).length, rims: rimOf(of).edges.length, far: null }
    this.known = own
    // What was laid just now is not made yet: it is looked at once it is.
    if (beneath.ground && !hand.ahead && of === held.body) this.measure(own, hand)
    return own
  }

  async measure(own, { of, held, beneath, axes }) {
    const { parts } = beneath.now() ?? {}
    if (!parts) return
    try {
      const { mean, most, at, own: near } = await this.studio.bench.measure(held.name, { light: pack(of), parts: parts.map(packedIn), mirror: axes })
      own.far = { mean, most, at, isOther: most > near * 1.5 }
    } catch (error) {
      if (error.name === 'AbortError') return
      own.wrong = error.message
    }
    if (this.known === own) this.studio.draw('panes')
  }
}
