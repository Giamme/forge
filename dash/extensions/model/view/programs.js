// programs.js: the programs that a graphics card has for the pictures of a painter. three.js lets one go with the last
// material that needs it. Every small picture on the first page would then have its own made anew, and so would a model
// that is opened again, which takes many a card longer than to draw it. So they stay for the next one, until there are
// many more than a model needs.
const MOST = 48

export class Programs {
  // info is the renderer's own list of what it has on the card.
  constructor(info) {
    this.info = info
    this.list = null
    this.made = 0 // how many were made so far, also those that are gone again
    this.kept = new Set() // the ones that were needed last stand at its end
  }

  // keep is told that a picture was drawn, while its materials are still there.
  keep(most = MOST) {
    const { programs } = this.info
    if (programs !== this.list) this.kept.clear() // the card was taken away: these are all new
    this.list = programs
    for (const one of programs) {
      if (!this.kept.has(one)) {
        one.usedTimes++ // it is needed here too, so three.js leaves it
        this.made++
      } else if (one.usedTimes < 2) continue // by nothing but this
      this.kept.delete(one)
      this.kept.add(one)
    }
    for (const one of this.kept) {
      if (this.kept.size <= most) break
      if (one.usedTimes > 1) continue
      this.kept.delete(one)
      programs.splice(programs.indexOf(one), 1)
      one.destroy()
    }
  }
}
