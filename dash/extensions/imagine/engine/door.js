// door.js: what the pages of Imagine that somebody has open, in any window of the app, ask of the one that runs unseen, where
// the engines are and the library is written. The kit's background.js says how; pictures go through the library's files.
// What every page is told:
//   {tells: 'now', orders}   what is being drawn, and what waits
//   {tells: 'picture', …}    a picture as it is becoming: {id, n, step, src}
//   {tells: 'wrong', …}      an order that came to nothing: {id, words, wrong}
// That the library has changed is told by the app, since its files have: files.changed.
import { answers } from '../~kit/background.js'

export class Door {
  constructor(bridge, { room, library }) {
    Object.assign(this, { room, library })
    this.tell = answers(bridge, {
      stands: () => this.stands(),
      draw: (wanted) => this.draw(wanted),
      stop: ({ id }) => room.stop(id),
      star: ({ refs, on }) => library.set(refs, (picture) => (picture.star = on)),
      // That a picture is in a project now.
      kept: ({ ref, project, path }) => library.set([ref], (picture) => keptIn(picture, { project, path })),
      remove: ({ refs }) => library.remove(refs),
      back: () => library.back(),
    })
  }

  now = () => this.tell({ tells: 'now', orders: this.room.orders.map(shown) })
  picture = (picture) => this.tell({ tells: 'picture', ...picture })

  // Whether each engine can draw, and why not. It is asked here since this window may have another graphics card, or none.
  async stands() {
    const engines = await Promise.all(this.room.engines.map(async (one) => [one.id, await one.missing().catch((error) => error.message)]))
    return { engines: Object.fromEntries(engines), orders: this.room.orders.map(shown) }
  }

  // draw answers the order's id at once: what comes of it shows in the library.
  draw(wanted) {
    const order = this.room.order(wanted)
    order.done.catch((error) => this.tell({ tells: 'wrong', id: order.id, words: wanted.words, wrong: error.message })).finally(() => this.now())
    return order.id
  }
}

// keptIn notes where in a project a picture is.
export function keptIn(picture, { project, path }) {
  picture.kept = [...(picture.kept ?? []).filter((one) => one.project !== project || one.path !== path), { project, path }]
}

const shown = ({ id, words, look, width, height, count, engine, by, at, began, stage, n, step, steps, read, refs }) => ({ id, words, look, width, height, count, engine, by, at, began, stage, n, step, steps, read, refs })
