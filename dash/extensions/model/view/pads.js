// pads.js: the texture that a brush is just painting on, kept ready (paint/coats.js: pad). It is asked for as soon as the
// pointer is over the body, for the layer or the mask that the next stroke will go to; from then on a stroke changes the
// texture itself within a picture or two, on the body and laid flat. Until it is there a stroke shows as a coat
// (painting.js), and is put on the pad when that comes.
export class Pads {
  constructor(painting) {
    this.painting = painting
    this.now = null // { key, pad, scene }: pad is null while it is made, scene the one that it shows
    this.wrong = null // the key of one that cannot be, so that nobody asks for it again and again
  }

  get studio() {
    return this.painting.studio
  }

  // keyOf tells one place to paint from another: where it is, and how a layer there looks.
  keyOf({ look, path, mask }, how, stroke) {
    return JSON.stringify([this.painting.held.name, look, path, mask, mask ? null : how, stroke.kind ?? null])
  }

  // want has the pad made for where the next stroke goes, unless it is there. It answers it, or null while it is not.
  want(goal, how, stroke) {
    const { studio, now } = this
    if (!studio.coats.pad) return null
    const key = this.keyOf(goal, how, stroke)
    const { scene } = studio.doc
    if (now?.key === key && now.scene === scene) return now.pad
    if (this.wrong === `${key} ${studio.doc.steps?.at ?? ''}`) return null
    if (this.painting.stroke) return null
    this.close()
    const next = { key, pad: null, scene }
    this.now = next
    const { look, path, mask, fresh } = goal
    Promise.resolve(studio.coats.pad(scene, this.painting.held.name, { look, path, mask, ...(fresh ? { fresh: { kind: stroke.kind ?? 'strokes', ...how, strokes: [] } } : {}) })).then(
      (pad) => {
        if (this.now !== next) return pad.close()
        next.pad = pad
        this.painting.padded(pad)
        studio.stage.update()
        studio.flat?.look()
      },
      () => this.now === next && ((this.now = null), (this.wrong = `${key} ${studio.doc.steps?.at ?? ''}`)),
    )
    return null
  }

  // follows is told that the model says now what the pad shows: the stroke is written down.
  follows() {
    if (this.now) this.now.scene = this.studio.doc.scene
  }

  // look is asked before the view shows the scene: a pad of another one is no use any more.
  look() {
    if (this.now && !this.painting.stroke && this.now.scene !== this.studio.doc.scene) this.close()
  }

  close() {
    this.now?.pad?.close()
    this.now = null
  }
}
