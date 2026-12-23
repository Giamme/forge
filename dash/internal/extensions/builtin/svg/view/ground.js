// ground.js: what one drawing lies on, light or dark: the ground that all of them are on, or the other one where more of
// it is seen there. A person who turns it sees it on the ground they asked for.
import { Drawing } from '../doc/drawing.js'
import { betterOn } from '../doc/inks.js'

const known = new WeakMap()
// betterFor is the ground, light or dark, on which more of a drawing is seen that is there as a text, such as a result;
// null where one is as good as the other.
export function betterFor(one) {
  if (!known.has(one)) known.set(one, betterOn(new Drawing(one.text)))
  return known.get(one)
}

export class Ground {
  constructor(studio) {
    this.studio = studio
    this.better = null // the ground that more of it is seen on, null where one is as good as the other
    this.stays = false // it is to be on the ground of all drawings, whatever it loses there
    this.of = null
  }

  // take says which drawing shows: better is what betterOn says of it, and of names it. The same one again stays on the
  // ground that somebody turned it to.
  take(better, of = null) {
    if (of !== this.of) this.stays = false
    Object.assign(this, { better, of })
  }

  get now() {
    const { studio, better, stays } = this
    return better && !stays ? better : studio.ground
  }

  // turn puts it on the other ground, and all drawings with it, but for one that was there by itself.
  turn() {
    const { studio, better } = this
    if (better && better !== studio.ground) this.stays = !this.stays
    else {
      studio.turn()
      this.stays = !!better && better !== studio.ground
    }
    studio.draw()
  }
}
