// pads.js: the texture that a brush is just painting on, kept ready (paint/live.js). It is asked for as soon as the pointer is
// over the body, for the layer or the mask that the next stroke will go to; from then on a stroke changes the texture itself
// within a picture or two, on the body and laid flat. Until it is there a stroke shows as a coat (painting.js), and is put
// on the pad when that comes.
export class Pads {
  constructor(painting) {
    this.painting = painting
    this.now = null // { key, pad }: pad is null while it is made
    this.wrong = null // { key, scene } of one that cannot be, so that nobody asks for it again and again
  }

  get studio() {
    return this.painting.studio
  }

  // keyOf tells one place to paint from another: where it is, and how a layer there looks.
  keyOf({ look, path, mask }, how, kind) {
    return JSON.stringify([this.painting.held.name, look, path, mask, mask ? null : how, kind])
  }

  // want has the pad made for where the next stroke goes, unless it is there. It answers it, or null while it is not.
  want(goal, how, kind = 'strokes') {
    const { studio, now, wrong } = this
    const { scene } = studio.doc
    const key = this.keyOf(goal, how, kind)
    if (now?.key === key && (!now.pad || (now.pad.sees && !now.pad.lost))) return now.pad
    if ((wrong?.key === key && wrong.scene === scene) || this.painting.stroke || !studio.coats.pad) return null
    this.close()
    const next = { key, pad: null }
    this.now = next
    const { look, path, mask, fresh } = goal
    studio.coats.pad(scene, this.painting.held.name, { ...(look === null ? {} : { look }), path, ...(mask ? { mask } : {}), ...(fresh ? { fresh: { kind, ...how } } : {}) }).then(
      (pad) => {
        if (this.now !== next) return pad.close()
        next.pad = pad
        pad.patched = (part) => studio.flat?.changed(part)
        this.painting.padded(pad)
        studio.draw()
      },
      (why) => this.now === next && Object.assign(this, { now: null, wrong: { key, scene, why } }),
    )
    return null
  }

  close() {
    this.now?.pad?.close()
    this.now = null
  }
}
