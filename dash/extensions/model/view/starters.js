// starters.js: small pictures of what a new model can begin as. They are the same in every project, so they are drawn once
// and kept for all of them: one for the ground of each theme, until there is another version of Model.
import { STARTERS, starterOf } from '../starter/list.js'
import { Album } from './album.js'
import { idle } from './soon.js'

export class Starters {
  // version is Model's; picture draws a scene small (thumbs.js); draw is called when more are there.
  constructor(studio, { version = '', picture, draw }) {
    Object.assign(this, { studio, version, picture, changed: draw })
    this.list = STARTERS.map((one) => ({ ...one, src: null }))
    this.album = new Album(studio.bridge, 'starters', { scope: 'global', most: 4 * STARTERS.length })
    this.turn = 0
  }

  // begin shows those that are kept for the theme that shows, and draws the others. It is done when all are there.
  async begin() {
    const turn = ++this.turn
    await (this.kept ??= this.album.begin())
    if (turn !== this.turn) return
    const ground = this.studio.stage.painter?.colours.back
    const place = ({ id }) => `${id} ${ground}`
    for (const one of this.list) {
      const kept = this.album.of(place(one))
      one.src = kept?.key === this.version ? kept.src : null
    }
    this.changed()
    for (const one of this.list) {
      if (one.src) continue
      await this.moment()
      // Another theme has them drawn anew.
      if (turn !== this.turn || this.studio.stage.lost) return
      const { src = null } = await starterOf(one.id).then(this.picture).catch(() => ({}))
      if (turn !== this.turn) return
      if (src) this.album.put(place(one), { src, key: this.version })
      one.src = src
      this.changed()
    }
  }

  // moment comes when the wall shows and the page has nothing else to do.
  async moment() {
    while (this.studio.place !== 'wall') await new Promise((done) => setTimeout(done, 700))
    await new Promise(idle)
  }
}
