// door.js: between the pages of Imagine that somebody has open, in any window of the app, and the one that runs unseen,
// where the engines are and the library is written. Everything goes over the extension's bus as small messages; pictures
// go through the library's files.
//   {ask, from, call, data}          a page asks for something: draw, stop, star, kept, remove, back or stands
//   {to, call, value | wrong}        the answer to it
//   {tells: 'open'}                  the page that runs unseen is there from now on: what was asked before is asked again
//   {tells: 'now', orders}           what is being drawn, and what waits
//   {tells: 'picture', …}            a picture as it is becoming: {id, n, step, src}
//   {tells: 'wrong', …}              an order that came to nothing: {id, words, wrong}
// That the library has changed is told by the app, since its files have: files.changed.
const TOPIC = 'imagine'
const PATIENCE = 30_000 // ms that a page waits for an answer: with the app just started, the page that draws may come later
const HEARD = 200 // calls that it remembers

const say = (bridge, data) => bridge.bus.send({ topic: TOPIC, data }).catch(() => {}) // the window is closing

// Door is the side of the page that runs unseen.
export class Door {
  constructor(bridge, { room, library }) {
    Object.assign(this, { bridge, room, library })
    this.heard = [] // the calls that came: one that was asked again is done once
    bridge.on('bus.message', ({ topic, data }) => topic === TOPIC && data.ask && this.hear(data))
    say(bridge, { tells: 'open' })
  }

  async hear({ ask, from, call, data }) {
    const which = `${from} ${call}`
    if (this.heard.includes(which)) return
    this.heard = [...this.heard, which].slice(-HEARD)
    try {
      say(this.bridge, { to: from, call, value: (await this[`do_${ask}`]?.(data)) ?? null })
    } catch (error) {
      say(this.bridge, { to: from, call, wrong: error.message })
    }
  }

  // now tells every page what is being drawn.
  now = () => say(this.bridge, { tells: 'now', orders: this.room.orders.map(shown) })
  picture = (picture) => say(this.bridge, { tells: 'picture', ...picture })

  // Whether each engine can draw, and why not. It is asked here since this window may have another graphics card, or none.
  async do_stands() {
    const engines = await Promise.all(this.room.engines.map(async (one) => [one.id, await one.missing().catch((error) => error.message)]))
    return { engines: Object.fromEntries(engines), orders: this.room.orders.map(shown) }
  }

  do_draw(wanted) {
    const order = this.room.order(wanted)
    order.done.catch((error) => say(this.bridge, { tells: 'wrong', id: order.id, words: wanted.words, wrong: error.message })).finally(() => this.now())
    return order.id
  }

  do_stop = ({ id }) => this.room.stop(id)

  do_star = ({ refs, on }) => this.library.set(refs, (picture) => (picture.star = on))

  // kept notes that a picture is in a project now.
  do_kept = ({ ref, project, path }) => this.library.set([ref], (picture) => keptIn(picture, { project, path }))

  do_remove = ({ refs }) => this.library.remove(refs)

  do_back = () => this.library.back()
}

// keptIn notes where in a project a picture is.
export function keptIn(picture, { project, path }) {
  picture.kept = [...(picture.kept ?? []).filter((one) => one.project !== project || one.path !== path), { project, path }]
}

const shown = ({ id, words, look, width, height, count, engine, by, at, began, stage, n, step, steps, read, refs }) => ({ id, words, look, width, height, count, engine, by, at, began, stage, n, step, steps, read, refs })

// Bell is the side of a page that somebody has open: bell.ask('star', {refs, on}) answers what the other page says.
export class Bell {
  constructor(bridge, { hear = () => {}, patience = PATIENCE } = {}) {
    Object.assign(this, { bridge, patience })
    this.from = crypto.randomUUID()
    this.count = 0
    this.calls = new Map()
    bridge.on('bus.message', ({ topic, data }) => {
      if (topic !== TOPIC) return
      if (data.tells === 'open') for (const one of this.calls.values()) one.send()
      if (data.tells) hear(data)
      else if (data.to === this.from) this.answered(data)
    })
  }

  answered({ call, value, wrong }) {
    const one = this.calls.get(call)
    this.calls.delete(call)
    if (wrong) one?.stop(new Error(wrong))
    else one?.done(value)
  }

  ask(ask, data = {}) {
    const call = ++this.count
    return new Promise((done, stop) => {
      const timer = setTimeout(() => {
        this.calls.delete(call)
        stop(Object.assign(new Error('The part of Imagine that draws does not answer. Close it and open it again.'), { kind: 'silent' }))
      }, this.patience)
      const end = (how) => (value) => (clearTimeout(timer), how(value))
      const send = () => say(this.bridge, { ask, from: this.from, call, data })
      this.calls.set(call, { send, done: end(done), stop: end(stop) })
      send()
    })
  }
}
