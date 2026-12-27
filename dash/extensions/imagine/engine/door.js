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
    // What is asked of the orders waits for those of the page before this one: what that page had not answered is asked of
    // this one as soon as it says that it is there, and it says so before it has read a thing.
    const then = (does) => async (what) => {
      await this.opened?.catch(() => {})
      return does(what)
    }
    this.tell = answers(bridge, {
      stands: then(() => this.stands()),
      draw: then((wanted) => this.follow(room.order(wanted, { lasts: true }))),
      goOn: then(({ id }) => this.follow(room.goOn(id))),
      stop: then(({ id }) => room.stop(id)),
      star: ({ refs, on }) => library.set(refs, (picture) => (picture.star = on)),
      // That a picture is in a project now.
      kept: ({ ref, project, path }) => library.set([ref], (picture) => keptIn(picture, { project, path })),
      remove: ({ refs }) => library.remove(refs),
      back: () => library.back(),
    })
  }

  now = () => this.tell({ tells: 'now', orders: this.room.orders.map(shown) })
  picture = (picture) => this.tell({ tells: 'picture', ...picture })

  // open reads the library, and goes on with what the page before this one was at.
  open() {
    this.opened = this.library.load().then(async () => (await this.room.takeUp()).forEach((order) => this.follow(order)))
    return this.opened
  }

  // Whether each engine can draw, and why not. It is asked here since this window may have another graphics card, or none.
  async stands() {
    const engines = await Promise.all(this.room.engines.map(async (one) => [one.id, await one.missing().catch((error) => error.message)]))
    return { engines: Object.fromEntries(engines), orders: this.room.orders.map(shown) }
  }

  // follow answers an order's id at once: what comes of it shows in the library, and what goes wrong is told.
  follow(order) {
    order?.done.catch((error) => this.tell({ tells: 'wrong', id: order.id, words: order.words, wrong: error.message })).finally(() => this.now())
    return order?.id ?? null
  }
}

// keptIn notes where in a project a picture is.
export function keptIn(picture, { project, path }) {
  picture.kept = [...(picture.kept ?? []).filter((one) => one.project !== project || one.path !== path), { project, path }]
}

const shown = ({ id, words, look, width, height, count, engine, by, at, began, stage, n, step, steps, read, refs }) => ({ id, words, look, width, height, count, engine, by, at, began, stage, n, step, steps, read, refs })
